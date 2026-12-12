
  const hasActiveOperation = () => whSearchBusy || equipBusy || warehouseMailBusy || !!supplySession || cartShortcutBusy || whBoxOpenBusy || partyMoveActive !== null;
  const isActiveWindow = () => hasActiveOperation() ||
    (!document.hidden && (document.hasFocus() || performance.now() - lastInteractionAt <= TIMING.recentInteraction));

  function trackRouterInteraction() {
    if (document.hidden) return;
    const now = performance.now();
    if (now - lastInteractionAt < TIMING.pointerSample) return;
    const waking = now - lastInteractionAt > TIMING.recentInteraction;
    lastInteractionAt = now;
    if (waking && state.smartPower && (uiTimer || slowTimer)) {
      clearTimeout(slowTimer); slowTimer = null;
      clearTimeout(uiTimer);
      uiTimer = setTimeout(flushRouterChanges, TIMING.activeRouter);
    }
  }

  for (const event of ['pointermove', 'keydown', 'pointerdown']) {
    document.addEventListener(event, trackRouterInteraction, { passive: true, capture: true });
  }

  function routerDelay() {
    if (isActiveWindow()) return TIMING.activeRouter;
    if (document.hidden) return TIMING.hiddenRouter;
    return state.smartPower ? TIMING.idleRouter : TIMING.visibleRouter;
  }
  const logSnapshots = [];
  let logTimer = null;
  let lastAlertRender = -Infinity;
  let alertRenderTimer = null;
  function renderLogAlertChars() {
    if (alertRenderTimer !== null) return;
    const remaining = TIMING.alertRenderGap - (performance.now() - lastAlertRender);
    if (remaining > 0) {
      alertRenderTimer = setTimeout(() => {
        alertRenderTimer = null;
        lastAlertRender = performance.now();
        renderChars();
      }, remaining);
      return;
    }
    lastAlertRender = performance.now();
    renderChars();
  }
  function flushLogBatch(size) {
    for (const { text, historical, combatEvent } of logSnapshots.splice(0, size)) parseLog(text, historical, combatEvent);
  }
  function scheduleLogBatch() {
    if (logTimer !== null || !logSnapshots.length) return;
    logTimer = setTimeout(() => {
      logTimer = null;
      flushLogBatch(document.hidden ? 800 : 200);
      scheduleLogBatch();
    }, isActiveWindow() ? TIMING.activeLogFlush : TIMING.idleLogFlush);
  }
  function queueLogLine(line, historical = false) {
    if (!line) return;
    const text = clean(line.textContent);
    if (!text || state.processedLines.get(line) === text) return;
    state.processedLines.set(line, text);
    let combatEvent = null;
    if (!historical) {
      const gameLog = getReactFiber(line)?.return?.memoizedProps?.l;
      if (Number.isSafeInteger(gameLog?.id) && Number.isFinite(gameLog.wall) &&
          typeof gameLog.text === 'string' && gameLog.text.trim() && text.endsWith(clean(gameLog.text))) {
        combatEvent = { id: gameLog.id, wall: gameLog.wall };
      }
      const eventId = combatEvent ? `${combatEvent.wall}/${combatEvent.id}` : null;
      recordMvpLog(text, state.activeCharId, eventId);
    }
    if (rxRareDrop.test(text)) {
      state.rares.unshift(`[${new Date().toLocaleTimeString()}] ✨ ${text}`);
      if (state.rares.length > rareLimit) state.rares.pop();
      state.rareRev++;
      alertUser('✨ 稀有掉落', text, false);
    }
    if (rxDangerLog.test(text)) {
      recordCharAlert(state.activeCharId, text.includes('負重') ? '負重停止' : '戰鬥不能');
      renderLogAlertChars();
      alertUser('⚠️ 掛機異常', text, true);
    }
    if (state.paused) return;
    if (logSnapshots.length >= 2000) flushLogBatch(document.hidden ? 800 : 200);
    logSnapshots.push({ text, historical, combatEvent });
    scheduleLogBatch();
  }
  function clearQueuedCharacterLogs() {
    // 警報及稀有紀錄已在讀取舊角色文字時寫入；此處只清理待計統計。
    clearTimeout(logTimer);
    logTimer = null;
    logSnapshots.length = 0;
  }

  let lastRouterAt = 0;
  const pendingAreas = new Set();
  function flushRouterChanges() {
    uiTimer = slowTimer = null;
    const areas = new Set(pendingAreas);
    pendingAreas.clear();
    if (state.smartPower && document.hidden && !hasActiveOperation()) {
      // 隱藏時保留擊殺資料，畫面由 visibilitychange 完整重建。
      mvpRadar?.syncFromStats();
      return;
    }
    runPageRouter(areas);
  }

  function runPageRouter(areas) {
    // 開機、切回前景、設定變更及未辨識的面板切換走完整更新。
    const full = !(areas instanceof Set) || areas.has('all') || hasActiveOperation();
    const needs = area => full || areas.has(area);
    if (needs('settings')) lastRouterAt = Date.now();
    if (needs('bag')) readFiberForUi(refreshEquipButtons);
    refreshNativeWarehouseIfNeeded();
    if (needs('settings')) readFiberForUi(refreshRareHelper);
    const refreshAnnotations = !document.hidden || hasActiveOperation();
    if (needs('market') && refreshAnnotations && document.querySelector('table.xp-table')) alignAndColorizeNativeMarkets();
    const legends = full || areas.has('craft') || areas.has('warehouse') || areas.has('market') || areas.has('settings')
      ? [...document.querySelectorAll('fieldset > legend')].map(legend => {
        const title = clean(legend.textContent);
        if (needs('craft') && (title === '製作' || title === '製作箭矢')) mountCraftPlanner(legend.parentElement, title === '製作箭矢');
        return title;
      }) : [];
    if (needs('settings') && (
      document.querySelector([lootItemGroupSelector, lootOpenKoreSelector, monsterSelectSelector].join(',')) ||
      rareKnownRoots.size > 0 ||
      legends.some((t) => /^必撿稀有掉落/.test(t))
    )) readFiberForUi(mountSettingsTools);
    if (needs('bag')) readFiberForUi(mountSupplyControls);
    if (needs('settings')) readFiberForUi(syncPartyMoveBar);
    if (needs('settings')) mvpRadar?.syncRoute?.();
    if ((needs('warehouse') || needs('bag')) && document.querySelector(favoriteFilterSelector)) readFiberForUi(refreshWarehouseFavorites);
    if (needs('warehouse') && legends.some((t) => /^倉庫/.test(t))) { readFiberForUi(refreshWarehouse); readFiberForUi(refreshWarehouseBoxOpener); }
    if (needs('market') && (legends.some((t) => /的攤位/.test(t)) || mktPanel.isConnected || townResultsTable)) readFiberForUi(syncMktMount);
    if (refreshAnnotations && (needs('bag') || needs('warehouse') || needs('market') || needs('items'))) readFiberForUi(annotateAllRefinedEquipment);
    if (full || areas.size !== 1 || !areas.has('status')) syncHudSettings();
    if (needs('bag')) syncRefineProgress();
    mvpRadar?.syncFromStats();
    hudYield?.();
  }

  let uiTimer = null;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    clearTimeout(uiTimer);
    clearTimeout(slowTimer);
    pendingAreas.clear();
    uiTimer = slowTimer = null;
    runPageRouter();
    if (canShareCharPoll()) void pollChars();
  });
  const ROUTER_TEXT_SCOPE = 'fieldset,table,legend,.xp-sunken,[role="dialog"],select,label';
  const ROUTER_SLOW_DELAY = TIMING.textRouter;
  let slowTimer = null;
  function routeArea(el, textOnly) {
    const field = el.closest('fieldset');
    if (el.closest('legend')) return 'all';
    const heading = field?.firstElementChild;
    const title = heading?.tagName === 'LEGEND' ? clean(heading.textContent) : '';
    if (/^倉庫/.test(title)) return 'warehouse';
    if (/^背包/.test(title)) return 'bag';
    if (/攤位|露天/.test(title) || el.closest('table.roi-market-table')) return 'market';
    if (/^製作/.test(title)) return 'craft';
    if (/^(必撿稀有掉落|怪物控制|掛機設定|道具設定)|^[▼▶]?\s*地圖輪替$/.test(title) || el.closest('[role="tabpanel"][aria-label="道具"]')) return 'settings';
    if (textOnly && /^(角色$|地點與戰況$|戰鬥訊息$)/.test(title)) return 'status';
    if (textOnly && el.closest('.xp-sunken')) return 'items';
    return 'all';
  }
  new MutationObserver((records) => {
    let domChanged = false, slowChanged = false, sawLog = false;
    for (const r of records) {
      const el = r.target.nodeType === 1 ? r.target : r.target.parentElement;
      if (!el || !el.isConnected || el.closest('#ro-helper-hud,#roi-helper-mvp-panel,#roi-item-hover-tooltip,[data-roi-market-browser],[data-ro-wh-bar],[data-roi-wh-open-box],[data-roi-wh-box-dialog],[data-ro-rare-helper],[data-roi-settings-tools],[data-roi-supply],[data-roi-price-search],[data-roi-upper-fold],[data-roi-party-move-bar],[data-roi-party-move-dialog],[data-roi-craft-planner],[data-roi-mail],[data-ro-guard-notice],[data-roi-quick-favorite],[data-roi-item-menu]')) continue;
      if (el.closest('.log-window')) {
        sawLog = true;
        if (r.type === 'characterData' || r.type === 'childList') queueLogLine(el.closest('.log-line'));
        r.addedNodes.forEach((n) => {
          if (n.nodeType !== 1) return;
          if (n.matches?.('.log-line')) queueLogLine(n);
          n.querySelectorAll?.('.log-line').forEach(line => queueLogLine(line));
        });
        continue;
      }
      invalidateRareRoots(r);
      if (r.type === 'attributes' && !el.matches('fieldset') && !el.querySelector('fieldset') &&
          !el.matches(hudSkillControls) && !el.querySelector(hudSkillControls) &&
          !el.matches('[role="tabpanel"][aria-label="道具"]') && !el.querySelector('[role="tabpanel"][aria-label="道具"]')) continue;
      if (r.type === 'childList') r.addedNodes.forEach((n) => {
        if (n.nodeType !== 1) return;
        n.querySelectorAll?.('.log-window .log-line').forEach(line => queueLogLine(line));
      });
      // 純文字變動且不在需處理的容器內：改走慢速通道，避免倒數計時、HP 等文字每 160ms 觸發整頁路由。
      const textOnly = r.type === 'characterData' ||
        (r.type === 'childList' && [...r.addedNodes, ...r.removedNodes].every(n => n.nodeType === 3));
      if (textOnly && !el.closest(ROUTER_TEXT_SCOPE)) {
        pendingAreas.add(isRareHeading(el.textContent) ? 'settings' : 'status');
        slowChanged = true;
        continue;
      }
      if (!pendingAreas.has('all')) pendingAreas.add(routeArea(el, textOnly));
      domChanged = true;
    }
    // 全隊移動等待中：戰鬥日誌有新行代表伺服器狀態在推進，提醒等待器重抓隊伍資料（有最小間隔）。
    if (sawLog && partyMoveActive) pageNet.events.dispatchEvent(new Event('kick'));
    if (domChanged && !uiTimer) {
      clearTimeout(slowTimer); slowTimer = null;
      uiTimer = setTimeout(flushRouterChanges, routerDelay());
    } else if (slowChanged && !uiTimer && !slowTimer) {
      slowTimer = setTimeout(flushRouterChanges, ROUTER_SLOW_DELAY);
    }
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes:true, attributeFilter:['hidden','aria-hidden','inert','class','style'] });
