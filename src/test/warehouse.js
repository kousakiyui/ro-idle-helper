
  const priceOptionKey = 'warehouse-auto-protect-v1';
  const savedPriceOptions = readValidatedSetting(priceOptionKey, validatePriceOptions, {});
  const validThreshold = (n) => Number.isSafeInteger(n) && n > 0 && n <= 1e12;
  let priceOptions = { enabled: savedPriceOptions?.enabled !== false,
    threshold: validThreshold(savedPriceOptions?.threshold) ? savedPriceOptions.threshold : 100000 };
  const priceEvidence = new Map();
  let evidenceExpires = Infinity;
  const stable = (v) =>
    Array.isArray(v)
      ? v.map(stable)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, stable(v[k])]),
          )
        : v;
  const protectionSpec = (i) =>
    JSON.stringify(
      stable(
        Object.fromEntries(
          Object.entries(i).filter(([k]) => !['itemId', 'name', 'price', 'qty', 'cartUid'].includes(k)),
        ),
      ),
    );

  function rebuildPriceEvidence() {
    priceEvidence.clear();
    evidenceExpires = Infinity;
    const rows = new Map(mktListings.map((r) => [r.key, r]));
    for (const [key, row] of mktCrossMap) {
      if (!rows.has(key) || rows.get(key).seen < row.seen) rows.set(key, row);
    }
    const now = Date.now();
    for (const r of rows.values()) {
      if (r.seen + 90000 <= now || !r.protectionSpec || r.vendorId == null || !Number.isSafeInteger(r.price) || r.price <= 0) continue;
      evidenceExpires = Math.min(evidenceExpires, r.seen + 90000);
      const id = String(r.id);
      if (!priceEvidence.has(id)) priceEvidence.set(id, { minimum: Infinity, groups: new Map(), sellers: 0 });
      const stats = priceEvidence.get(id);
      stats.minimum = Math.min(stats.minimum, r.price);
      if (!stats.groups.has(r.protectionSpec)) stats.groups.set(r.protectionSpec, new Set());
      const sellers = stats.groups.get(r.protectionSpec);
      sellers.add(String(r.vendorId));
      stats.sellers = Math.max(stats.sellers, sellers.size);
    }
  }
  // 只合併本次變更的欄位（enabled 或 threshold），不以本頁舊值覆寫其他分頁剛改的另一欄。
  // 原 Tampermonkey 選單的兩個指令已由儀表盤「設定」分頁的同一組控制項取代（同鍵、同驗證、即時生效）。
  function savePriceOptions(patch) {
    priceOptions = updateStoredValue(priceOptionKey, validatePriceOptions, priceOptions, (latest) => ({ ...latest, ...patch }));
    refreshWarehouse();
    syncHudSettings();
  }
  const instanceLockReasons = new Set(['自動保護：精煉裝備', '自動保護：有洞裝備', '自動保護：特殊/插卡']);
  const isStarProtected = (id) => Boolean(state.whProtectPins && Object.hasOwn(state.whPins, id));
  function hasWarehouseGuard(field) {
    const pane = field?.parentElement?.parentElement;
    return [...(pane?.querySelectorAll('button[aria-expanded]') || [])].some(button => button.textContent.includes('保護設定'));
  }
  function removeLegacyWarehousePin(id) {
    if (!Object.hasOwn(state.whPins, id) ||
        !confirm('從助手舊版自選移除「' + state.whPins[id] + '」？其他保護規則仍會生效。')) return false;
    if (state.whMarks[id] === 'neutral') setWarehouseEntry('marks', id, null);
    setWarehouseEntry('pins', id, null);
    renderedOldPins = null;
    const pane = document.querySelector('#pane-cfg');
    if (pane) syncOldPins(pane);
    refreshWarehouse();
    return true;
  }
  function getLockReason(id, name, text, li, usesNativeGuard = false) {
    const badge = li?.querySelector('span[aria-label][title*="不能手動賣給商店"], span[aria-label][title*="不能賣給商店"]');
    if (badge) return '遊戲保護：' + badge.getAttribute('aria-label');
    if (state.whMarks[id] === 'lock') return '手動上鎖';
    // ★ 優先於手動解除（neutral）：開啟「清倉排除自選」時，有 ★ 一律保護。
    if (isStarProtected(id)) return '舊版自選保護';
    if (state.whMarks[id] === 'neutral') return '';
    if (!(usesNativeGuard && state.whAutoLocks[id]?.startsWith('自動保護：')) && state.whAutoLocks[id] && !instanceLockReasons.has(state.whAutoLocks[id])) return state.whAutoLocks[id];
    if (!usesNativeGuard && state.whAutoEquipCard) {
      if (/卡片$/.test(name)) return '自動保護：卡片';
      if (Number(name.match(/^\+\s*(\d+)/)?.[1]) > 0) return '自動保護：精煉裝備';
      if (/\[[1-9]\d*\]/.test(name)) return '自動保護：有洞裝備';
      if (/(?:已插卡|鍛造|寵物蛋|神秘紫箱|老舊收集冊)/.test(text)) return '自動保護：特殊/插卡';
    }
    const kw = state.customProtectWords.find((w) => w && name.includes(w));
    if (kw) return `自訂貴重詞：「${kw}」`;
    if (!priceOptions.enabled) return '';
    if (Date.now() >= evidenceExpires) rebuildPriceEvidence();
    const stats = priceEvidence.get(String(id));
    return stats?.sellers >= 3 && stats.minimum >= priceOptions.threshold
      ? `已載入攤位普通同規格掛牌：${stats.sellers} 位賣家，最低 ${stats.minimum.toLocaleString('zh-TW')} Zeny；不代表成交價` : '';
  }

  let whSaveTimer = null;
  let whRetryUsed = false;
  const warehouseFields = { marks: 'whMarks', autoLocks: 'whAutoLocks', pins: 'whPins' };
  const pendingWhChanges = Object.fromEntries(Object.keys(warehouseFields).map(key => [key, new Map()]));

  function setWarehouseEntry(field, id, value) {
    const entries = state[warehouseFields[field]];
    if (value === null ? !Object.hasOwn(entries, id) : entries[id] === value) return;
    if (value === null) delete entries[id];
    else entries[id] = value;
    // 遠端刷新衍生的 autoLocks 只影響這次畫面。儲存時只合併本地差異。
    if (!applyingRemote) {
      whRetryUsed = false;
      pendingWhChanges[field].set(id, value);
      saveWarehouseSoon();
    }
  }

  function mergeWarehouseChanges(data) {
    for (const [field, changes] of Object.entries(pendingWhChanges)) {
      const entries = data[field] ??= {};
      for (const [id, value] of changes) {
        if (value === null) delete entries[id];
        else entries[id] = value;
      }
    }
    return data;
  }

  function applyWarehouseData(data) {
    for (const [field, key] of Object.entries(warehouseFields)) state[key] = data[field] || {};
  }

  function flushWarehouseSave({ sync = false } = {}) {
    if (whSaveTimer) { clearTimeout(whSaveTimer); whSaveTimer = null; }
    if (!Object.values(pendingWhChanges).some(changes => changes.size)) return;
    function persist() {
      // 等候鎖期間，卸載事件可能已經同步寫入。
      if (!Object.values(pendingWhChanges).some(changes => changes.size)) return;
      const raw = GM_getValue('warehouse-helper-v1', { marks: {}, autoLocks: {} });
      let latest;
      try { latest = validateWarehouse(typeof raw === 'string' ? JSON.parse(raw) : raw); }
      catch (error) {
        // 已存資料損毀時改以本頁已驗證的狀態為基底，避免待寫差異永遠無法落盤。
        console.warn('便利助手倉庫已存資料無效，改以本頁狀態覆寫', error);
        latest = { marks: { ...state.whMarks }, autoLocks: { ...state.whAutoLocks }, pins: { ...state.whPins } };
      }
      const merged = validateWarehouse(mergeWarehouseChanges(latest));
      GM_setValue('warehouse-helper-v1', JSON.stringify(merged));
      for (const changes of Object.values(pendingWhChanges)) changes.clear();
      applyWarehouseData(merged);
    }
    function failed(error) {
      console.warn('便利助手倉庫設定儲存失敗', error);
      if (whRetryUsed || whSaveTimer || !Object.values(pendingWhChanges).some(changes => changes.size)) return;
      whRetryUsed = true;
      whSaveTimer = setTimeout(flushWarehouseSave, 2000);
    }
    try {
      if (!sync && typeof navigator.locks?.request === 'function') {
        return navigator.locks.request('roi-wh-save-lock', persist).catch(failed);
      }
      persist();
    } catch (error) {
      failed(error);
    }
  }
  function saveWarehouseSoon() {
    if (!applyingRemote && !whSaveTimer) whSaveTimer = setTimeout(flushWarehouseSave, 400);
  }
  window.addEventListener('pagehide', () => flushWarehouseSave({ sync: true }));
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushWarehouseSave({ sync: true }); });

  function warehouseItemId(li) {
    const iconId = li?.querySelector('img[src*="/client/item/"]')?.getAttribute('src')?.match(/\/client\/item\/(\d+)\.png(?:[?#]|$)/)?.[1];
    if (iconId || !li) return iconId;

    // 舊版介面不渲染物品圖示。從已提交的倉庫列取得道具 ID。
    let row = getReactFiber(li);
    if (!row) return undefined;
    let root = row;
    while (root.return) root = root.return;
    if (!root.stateNode?.current) return undefined;
    if (root.stateNode.current !== root) row = row.alternate;
    const item = row?.child?.memoizedProps?.it;
    if (row?.stateNode !== li || row.key == null || item?.sid == null ||
        String(item.sid) !== row.key || !Number.isSafeInteger(item.itemId) || item.itemId < 1) return undefined;
    return String(item.itemId);
  }

  function warehouseTotal(field, action) {
    const buttons = [...field.querySelectorAll('button')].filter(b => b.closest('fieldset') === field);
    const counts = buttons.map(b => clean(b.textContent).match(/^(直接賣掉|取出|領出|存入)\s*(\d+)\s*項/))
      .filter(m => m && m[1] === action);
    return counts.length === 1 ? Number(counts[0][2]) : null;
  }

  function readSaleItems(field) {
    const usesNativeGuard = hasWarehouseGuard(field);
    const items = [];
    for (const cb of field.querySelectorAll('li input[type="checkbox"]:checked')) {
      const li = cb.closest('li'), id = warehouseItemId(li);
      const name = clean(li.querySelector('button[aria-label$="的物品資訊"]')?.textContent);
      const num = li.querySelector('input[type="number"]');
      const qty = num ? Number(num.value) : Number(clean(li.textContent).match(/×\s*([\d,]+)/)?.[1]?.replace(/,/g,''));
      if (!id || !name || !visible(li) || cb.disabled || !Number.isSafeInteger(qty) || qty < 1) throw Error('待售物品或數量無法核對。');
      if (getLockReason(id, name, clean(li.textContent), li, usesNativeGuard)) throw Error(name + ' 已上鎖，請先取消勾選。');
      items.push({id, name, qty});
    }
    if (!items.length || items.length !== warehouseTotal(field, '直接賣掉')) throw Error('待售清單與遊戲總項數不同，請清除其他分類的勾選，再分批出售。');
    return items;
  }

  // 背景指令直接呼叫 API；遊戲另有自己的倉庫快取，需由原生唯讀按鈕重讀。
  let pendingWarehouseRefresh = null;
  let warehouseRefreshAttempt = null;
  function finishWarehouseRefresh(attempt, confirmed) {
    if (!attempt || attempt !== warehouseRefreshAttempt) return;
    clearTimeout(attempt.timer);
    warehouseRefreshAttempt = null;
    const pending = pendingWarehouseRefresh;
    if (!pending) return;
    if (pending === attempt.pending && confirmed) {
      pendingWarehouseRefresh = null;
      return;
    }
    if (pending === attempt.pending && pending.attempts < 2) {
      // 讓失敗的原生讀取結束後再試一次；切角、隱藏及面板狀態仍由同一入口檢核。
      pending.retryAfter = Date.now() + 1000;
      setTimeout(() => {
        if (pendingWarehouseRefresh === pending) refreshNativeWarehouseIfNeeded();
      }, 1000);
    } else if (pending !== attempt.pending) queueMicrotask(refreshNativeWarehouseIfNeeded);
  }
  function markWarehouseChanged(actor, epoch) {
    if (actor !== Number(state.activeCharId) || epoch !== refineIdentityEpoch) return;
    if (warehouseRefreshAttempt && (warehouseRefreshAttempt.pending.actor !== actor || warehouseRefreshAttempt.pending.epoch !== epoch)) {
      clearTimeout(warehouseRefreshAttempt.timer);
      warehouseRefreshAttempt = null;
    }
    pendingWarehouseRefresh = { actor, epoch, attempts: 0, retryAfter: 0 };
    queueMicrotask(refreshNativeWarehouseIfNeeded);
  }
  function refreshNativeWarehouseIfNeeded() {
    const pending = pendingWarehouseRefresh;
    if (!pending) return;
    if (pending.actor !== Number(state.activeCharId) || pending.epoch !== refineIdentityEpoch) {
      pendingWarehouseRefresh = null;
      return;
    }
    if (warehouseRefreshAttempt || pending.attempts >= 2 || Date.now() < pending.retryAfter ||
        document.hidden || document.querySelector('dialog[open]')) return;
    const classic = [...document.querySelectorAll('fieldset > legend')].filter(legend =>
      /^倉庫(?:\s*[（(]|$)/.test(clean(legend.textContent))).map(legend => legend.parentElement);
    const grids = [...document.querySelectorAll('[role="group"][aria-label="倉庫"]')].map(grid => grid.parentElement);
    for (const panel of [...classic, ...grids]) {
      const refresh = [...panel.querySelectorAll('button')].find(button =>
        clean(button.textContent) === '重新整理' && visible(button) && !button.disabled &&
        [...button.parentElement.children].some(peer => peer.tagName === 'BUTTON' && /^(?:取出|領出)\s*\d+\s*項/.test(clean(peer.textContent))));
      if (!refresh) continue;
      pending.attempts++;
      const attempt = { pending, timer: null, claimed: false };
      warehouseRefreshAttempt = attempt;
      attempt.timer = setTimeout(() => finishWarehouseRefresh(attempt, false), 15000);
      try { refresh.click(); }
      catch { finishWarehouseRefresh(attempt, false); }
      return;
    }
  }
  let whSearchBusy = false;
  const warehouseRowSignatures = new WeakMap();
  function showWarehouseGuardNotice(field) {
    const key = 'roi-hide-warehouse-guard-notice-361';
    if (field.querySelector('[data-ro-guard-notice]') || GM_getValue(key, false) === true) return;
    const notice = document.createElement('aside');
    notice.dataset.roGuardNotice = '';
    notice.className = 'roi-status';
    notice.dataset.tone = 'info';
    notice.style.cssText = 'margin:4px 0;';
    notice.append('倉庫保護已更新。出售快選會略過遊戲標記為受保護的物品，也會保留助手自訂的鎖定。卡片、精煉裝備等保護規則可在遊戲的「保護設定」調整。 ');
    const label = document.createElement('label');
    label.style.cssText = 'display:inline-flex;align-items:center;gap:4px;cursor:pointer;white-space:nowrap;';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.onchange = () => {
      if (checkbox.checked) {
        GM_setValue(key, true);
        notice.remove();
      }
    };
    label.append(checkbox, ' 不再顯示這則提示');
    notice.append(label);
    field.querySelector(':scope > legend').after(notice);
  }

  function refreshWarehouse(rescanCustom = false) {
    const fields = [...document.querySelectorAll('fieldset')].filter((f) => {
      const leg = [...f.children].find((c) => c.tagName === 'LEGEND');
      return leg && /^倉庫(?:\s*[（(]|$)/.test(clean(leg.textContent)) && visible(f);
    });
    for (const f of fields) {
      showWarehouseGuardNotice(f);
      if (!state.whProtect) {
        f.querySelectorAll('[data-ro-wh-bar],[data-ro-lock],[data-roi-wh-pin-search]').forEach(el => el.remove());
        f.querySelectorAll('[data-roi-wh-locked]').forEach(el => el.removeAttribute('data-roi-wh-locked'));
        continue;
      }
      const usesNativeGuard = hasWarehouseGuard(f);
      let bar = f.querySelector('[data-ro-wh-bar]');
      if (!bar) {
        bar = document.createElement('div');
        bar.dataset.roWhBar = '';
        bar.className = 'roi-toolbar roi-toolbar-warn';
        bar.style.cssText = 'margin:4px 0 6px;';
        const mkBtn = (txt, fn, variant = '') => {
          const b = document.createElement('button');
          b.type = 'button'; b.className = variant ? `roi-btn ${variant}` : 'roi-btn'; b.textContent = txt;
          b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); fn(); };
          return b;
        };
        const stSpan = document.createElement('span');
        stSpan.dataset.roWhStatus = ''; stSpan.style.color = 'var(--roi-warning)';
        const getEpoch = () => (typeof refineIdentityEpoch === 'number' ? refineIdentityEpoch : 0);
        let selectBusy = false;
        const selectBtn = mkBtn('💰 勾選本頁未鎖定項目 (上限100)', async () => {
          if (selectBusy || selectBtn.disabled) return;
          const epoch = getEpoch();
          selectBusy = true;
          selectBtn.disabled = true;
          try {
            const usesNativeGuard = hasWarehouseGuard(f);
            const boxes = [...f.querySelectorAll('li input[type="checkbox"]')];
            const verb = clean(boxes.find(cb => visible(cb.closest('li')))?.getAttribute('aria-label')).split(' ')[0];
            let cnt = warehouseTotal(f, verb === '賣掉' ? '直接賣掉' : verb);
            if (cnt == null || cnt > 100) return;
            // 原生總數含其他分類。先檢查本頁已勾項目，再按原順序補足剩餘名額。
            const checked = boxes.filter(cb => cb.checked);
            if (checked.length > cnt) return;
            const ordered = checked.concat(boxes.filter(cb => !cb.checked));
            for (let i = 0; i < ordered.length; i++) {
              const reviewing = i < checked.length;
              if (!reviewing && cnt >= 100) break;
              if (i && i % 40 === 0) await sleep(0);
              const cb = ordered[i], li = cb.closest('li');
              if (getEpoch() !== epoch || document.hidden || !f.isConnected) return;
              if (!li || !f.contains(li) || cb.checked !== reviewing) return;
              if (cb.disabled || !visible(li)) continue;
              const currentVerb = clean(cb.getAttribute('aria-label')).split(' ')[0];
              if (currentVerb !== verb) return;
              const id = warehouseItemId(li);
              const name = clean(li.querySelector('button[aria-label$="的物品資訊"]')?.textContent);
              if (!id || !name || !li.isConnected) continue;
              if (getLockReason(id, name, clean(li.textContent), li, usesNativeGuard)) {
                if (cb.checked) {
                  cb.click();
                  if (cb.checked) return;
                  cnt--;
                }
                continue;
              }
              if (!cb.checked && cnt < 100) {
                cb.click();
                if (!cb.checked) return;
                if (++cnt % 15 === 0) {
                  await sleep(10);
                  if (getEpoch() !== epoch || document.hidden || !f.isConnected) return;
                }
              }
            }
          } finally {
            selectBusy = false;
            if (selectBtn.isConnected) selectBtn.disabled = false;
          }
        }, 'roi-btn-warn');
        bar.append(
          selectBtn,
          mkBtn('🔒 本頁全鎖', () => bulkWhLock(f, true)),
          mkBtn('🔓 本頁全解', () => bulkWhLock(f, false)),
          stSpan
        );
        f.insertBefore(bar, [...f.children].find((c) => c.tagName === 'UL') || null);
      }

      const list = f.querySelector(':scope > ul');
      if (!list) continue;
      for (const li of list.children) {
        // 只索引 DOM 參照；React 可重用同一列，身分、勾選與保護原因每次重讀。
        const cached = warehouseRowSignatures.get(li);
        const control = (node, selector) => node && li.contains(node) && node.matches(selector) ? node : li.querySelector(selector);
        const cb = control(cached?.cb, 'input[type="checkbox"]');
        const nameBtn = control(cached?.nameBtn, 'button[aria-label$="的物品資訊"]');
        if (!cb || !nameBtn) continue;
        const id = warehouseItemId(li);
        if (!id) continue;
        const name = clean(nameBtn.textContent), txt = clean(li.textContent);
        if (rescanCustom && !String(state.whAutoLocks[id] || '').startsWith('已載入攤位普通同規格掛牌') && state.whMarks[id] !== 'lock') setWarehouseEntry('autoLocks', id, null);
        if (instanceLockReasons.has(state.whAutoLocks[id])) { setWarehouseEntry('autoLocks', id, null); }
        const reason = getLockReason(id, name, txt, li, usesNativeGuard);
        if (reason && !reason.startsWith('遊戲保護：') && reason !== '舊版自選保護' && !instanceLockReasons.has(reason) && !state.whMarks[id] && !state.whAutoLocks[id]) { setWarehouseEntry('autoLocks', id, reason); }
        const saleChecked = reason && cb.checked && clean(cb.getAttribute('aria-label')).startsWith('賣掉 ');
        const signature = text => JSON.stringify([id, name, text, reason]);
        let search = control(cached?.search, '[data-roi-wh-pin-search]');
        let lBtn = control(cached?.lock, '[data-ro-lock]');
        if (!saleChecked && cached?.signature === signature(txt) &&
            (li.dataset.roiWhLocked !== undefined) === Boolean(reason) &&
            search === cached.search && lBtn === cached.lock && cb === cached.cb && nameBtn === cached.nameBtn &&
            lBtn.dataset.roiWhBadge === (reason ? 'lock' : 'unlock')) continue;
        if (!search) {
          search = document.createElement('button');
          search.type = 'button';
          search.textContent = '🔍';
          search.title = '跨城查價';
          search.dataset.roiWhPinSearch = '';
          search.onclick = async event => {
            event.preventDefault();
            event.stopPropagation();
            if (whSearchBusy) return;
            const epoch = typeof refineIdentityEpoch === 'number' ? refineIdentityEpoch : 0;
            const stale = () => document.hidden || (typeof refineIdentityEpoch === 'number' && refineIdentityEpoch !== epoch);
            whSearchBusy = true;
            try {
              const baseName = clean(li.querySelector('button[aria-label$="的物品資訊"]')?.textContent);
              if (!baseName) return;
              if (!findTownSearchUI(true)) {
                const tab = [...document.querySelectorAll('nav[aria-label="主選單"] button')].find(b => clean(b.textContent) === '攤位');
                if (!tab || tab.disabled) return;
                tab.click();
                if (typeof waitForUi === 'function') {
                  await waitForUi(() => findTownSearchUI(true), { timeout: 1500, shouldAbort: stale });
                } else {
                  for (let i = 0; i < 30 && !findTownSearchUI(true) && !stale(); i++) await sleep(50);
                }
              }
              if (!stale() && findTownSearchUI(true)) {
                syncMktMount();
                await triggerNativeTownSearch(baseName, true);
              }
            } finally { whSearchBusy = false; }
          };
          cb.after(search);
        }
        ITEM_NAME_CACHE.set(Number(id), name.replace(/^\+\d+\s*/, ''));
        const locked = Boolean(reason);
        if (saleChecked) cb.click();
        li.toggleAttribute('data-roi-wh-locked', locked);

        if (!lBtn) {
          lBtn = document.createElement('button');
          lBtn.type = 'button'; lBtn.dataset.roLock = id;
          lBtn.onclick = (e) => {
            e.preventDefault(); e.stopPropagation();
            const id = warehouseItemId(li);
            if (!id) return;
            const current = getLockReason(id, clean(li.querySelector('button[aria-label$="的物品資訊"]')?.textContent), clean(li.textContent), li, hasWarehouseGuard(f));
            if (current.startsWith('遊戲保護：')) { refreshWarehouse(); return; }
            if (current === '舊版自選保護') {
              if (removeLegacyWarehousePin(id)) {
                const status = f.querySelector('[data-ro-wh-status]');
                if (status) status.textContent = '已移除此物品的舊版自選，並重新核對保護規則。';
              }
              return;
            }
            const nowLocked = Boolean(current);
            setWarehouseEntry('marks', id, nowLocked ? (isStarProtected(id) ? null : 'neutral') : 'lock');
            if (nowLocked) setWarehouseEntry('autoLocks', id, null);
            refreshWarehouse();
          };
          li.insertBefore(lBtn, cb.nextSibling);
        }
        lBtn.dataset.roLock = id;
        lBtn.dataset.roiWhBadge = locked ? 'lock' : 'unlock';
        const lbl = reason === '舊版自選保護' ? '🔒 舊版自選' : locked ? '🔒 已鎖' : '🔓';
        if (lBtn.textContent !== lbl) lBtn.textContent = lbl;
        lBtn.disabled = reason.startsWith('遊戲保護：');
        lBtn.title = lBtn.disabled ? reason + '（請使用遊戲保護設定）' : locked ? `${name} (#${id})｜${reason}\n${reason === '舊版自選保護' ? '點擊移除此物品的舊版自選' : '點擊解鎖'}` : `點擊鎖定 ${name}`;
        warehouseRowSignatures.set(li, { signature: signature(clean(li.textContent)), cb, nameBtn, lock: lBtn, search });
      }
    }
  }

  function bulkWhLock(f, lock) {
    const visibleIds = [...new Set([...f.querySelectorAll('li')].filter(visible).map((li) => warehouseItemId(li)).filter(Boolean))];
    // 本頁全解略過舊版自選物品（★ 一律保護）；全鎖照常包含。
    const ids = lock ? visibleIds : visibleIds.filter((id) => !isStarProtected(id));
    const skippedStars = visibleIds.length - ids.length;
    const status = f.querySelector('[data-ro-wh-status]');
    if (!ids.length) { if (status && skippedStars) status.textContent = `本頁只有舊版自選物品，已略過 ${skippedStars} 種`; return; }
    if (!confirm(`確定將目前可見的 ${ids.length} 種物品全部${lock ? '上鎖' : '解鎖'}？${skippedStars ? `（略過 ${skippedStars} 種舊版自選物品）` : ''}`)) return;
    ids.forEach((id) => { setWarehouseEntry('marks', id, lock ? 'lock' : 'neutral'); if (!lock) setWarehouseEntry('autoLocks', id, null); });
    if (status && skippedStars) status.textContent = `已略過 ${skippedStars} 種舊版自選物品`;
    refreshWarehouse();
  }

  window.addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return;
    const caption = clean(e.target.closest('button,a')?.textContent);
    if (/^(?:換角色|切換角色|登出|登入)$/.test(caption)) {
      refineIdentityEpoch++;
      pageNet.events.dispatchEvent(new Event('ui-abort'));
    }
    const f = e.target.closest('fieldset');
    if (!f) return;
    const btn = e.target.closest('button');
    if (btn) {
      const cap = clean(btn.textContent);
      if (/^勾選這頁可以賣的/.test(cap)) {
        refreshWarehouse();
        requestAnimationFrame(() => requestAnimationFrame(() => refreshWarehouse()));
        return;
      }
      if (/^直接賣掉\s*\d+\s*項/.test(cap) && state.whProtect) {
        refreshWarehouse();
        if (!/^倉庫(?:\s*[（(]|$)/.test(clean(f.querySelector(':scope > legend')?.textContent))) return;
        try { readSaleItems(f); }
        catch (err) {
          e.preventDefault(); e.stopImmediatePropagation();
          const status = f.querySelector('[data-ro-wh-status]');
          if (status) status.textContent = err.message;
          return;
        }
      }
    }
    if (e.target instanceof HTMLInputElement && e.target.type === 'checkbox') {
      const li = e.target.closest('li');
      const itemId = warehouseItemId(li);
      const itemName = clean(li?.querySelector('button[aria-label$="的物品資訊"]')?.textContent);
      if (e.target.checked && itemId && state.whProtect && clean(e.target.getAttribute('aria-label')).startsWith('賣掉 ') &&
          getLockReason(itemId, itemName, clean(li.textContent), li, hasWarehouseGuard(f))) {
        e.preventDefault(); e.stopImmediatePropagation(); return;
      }
    }
  }, true);

  const WAREHOUSE_OPEN_BOXES = new Map([
    [603, '神秘箱子'],
    [644, '禮物箱'],
    [617, '神秘紫箱'],
    [616, '老舊收集冊'],
  ]);
  const WH_BOX_COMMAND_GAP_MS = 380;
  let whBoxOpenBusy = false;

  function diffBoxInventoryGains(beforeInv, afterInv) {
    const beforeMap = new Map();
    for (const st of beforeInv || []) {
      if (st && Number.isSafeInteger(st.uid)) beforeMap.set(st.uid, st.qty || 0);
    }
    const gains = [];
    for (const st of afterInv || []) {
      if (!st || !Number.isSafeInteger(st.uid)) continue;
      const prev = beforeMap.get(st.uid) ?? 0;
      const next = st.qty || 0;
      if (next > prev) {
        gains.push({
          uid: st.uid,
          itemId: st.itemId,
          qty: next - prev,
          refine: st.refine || 0,
          cards: Array.isArray(st.cards) ? st.cards : [],
          unidentified: Boolean(st.unidentified),
        });
      }
    }
    return gains;
  }

  function buildBoxDepositItems(pendingDeposit, inventory, equipment) {
    const equipped = new Set(Object.values(equipment || {}).filter(Boolean));
    const invMap = new Map((inventory || []).map((st) => [st.uid, st]));
    const items = [];
    for (const [uid, qty] of pendingDeposit) {
      if (equipped.has(uid)) continue;
      const live = invMap.get(uid);
      if (!live || !Number.isSafeInteger(live.qty) || live.qty <= 0) continue;
      const sendQty = Math.min(qty, live.qty);
      if (sendQty > 0) items.push({ uid, qty: sendQty });
    }
    return items;
  }

  function planBoxWithdrawBatch(storage, snapshot, itemId, wantedQty, pack, autoDeposit, storageSid) {
    if (!Array.isArray(storage?.items) || !isPlainRecord(storage.fees)) throw Error('無法確認倉庫庫存');
    const stacks = storage.items
      .filter((it) => it && (storageSid == null || it.sid === storageSid) && it.itemId === itemId && Number.isSafeInteger(it.sid) && it.sid > 0 && Number.isSafeInteger(it.qty) && it.qty > 0)
      .sort((a, b) => Number(Boolean(a.locked)) - Number(Boolean(b.locked)) || Number(Boolean(a.bound)) - Number(Boolean(b.bound)) || a.sid - b.sid);
    if (!stacks.length) return { items: [], totalQty: 0, fee: 0 };

    const fee = Object.hasOwn(storage.fees, snapshot.mapId) ? storage.fees[snapshot.mapId] : null;
    if (!Number.isSafeInteger(fee) || fee < 0 || snapshot.activity === 'dead') throw Error('目前不在可使用倉庫的城鎮或角色已死亡');
    if (!(snapshot.character?.zeny >= fee)) throw Error('Zeny 不足以支付倉庫費');

    const maxWeight = snapshot.derived?.weightMax;
    if (!Number.isFinite(snapshot.weight) || snapshot.weight < 0 ||
        !Number.isFinite(maxWeight) || maxWeight <= 0 || !Array.isArray(snapshot.inventory)) {
      throw Error('無法確認背包剩餘容量');
    }
    const freeSlots = 100 - snapshot.inventory.length;
    const rawWeight = pack?.items?.get(itemId)?.weight;
    const itemWeight = Number.isFinite(rawWeight) && rawWeight >= 0 ? rawWeight : 20;
    const itemUnits = Math.round(itemWeight * 10);
    // 預留 200 負重給開出來的物品，避免領完箱子就超重。
    const reserveUnits = 2000;
    let freeUnits = Math.round(maxWeight * 10) - Math.round(snapshot.weight * 10);
    const usableUnits = Math.max(freeUnits - reserveUnits, itemUnits);

    const canMergeStack = (it) => snapshot.inventory.some((st) =>
      st.itemId === it.itemId &&
      Boolean(st.locked) === Boolean(it.locked) &&
      Boolean(st.bound) === Boolean(it.bound) &&
      (st.expiresWallMs ?? 0) === (it.expiresWallMs ?? 0));

    // 若啟用自動存倉，每批最多領 20 個且預留至少 2 格（除非只剩 1 格且箱子可合併堆疊）。
    const batchCap = Math.min(wantedQty, autoDeposit ? 20 : 100);
    let remaining = batchCap;
    let slotsLeft = freeSlots;
    const picked = [];
    for (const st of stacks) {
      if (remaining <= 0) break;
      const merge = canMergeStack(st);
      // 至少需留 1 格給開出的物品（若箱子本身佔新格，至少需要 2 格；若只開 1 個且開完該格會釋出，1 格亦可）。
      const minSlotsNeeded = merge ? 1 : (remaining === 1 ? 1 : 2);
      if (slotsLeft < minSlotsNeeded) continue;
      if (freeUnits < itemUnits) break;
      const byWeight = itemUnits > 0 ? Math.max(1, Math.floor(usableUnits / itemUnits)) : st.qty;
      const byActualWeight = itemUnits > 0 ? Math.floor(freeUnits / itemUnits) : st.qty;
      const take = Math.min(remaining, st.qty, byWeight, byActualWeight);
      if (take < 1) continue;
      picked.push({ sid: st.sid, qty: take });
      remaining -= take;
      freeUnits -= take * itemUnits;
      if (!merge) slotsLeft--;
    }
    const totalQty = picked.reduce((sum, x) => sum + x.qty, 0);
    if (!totalQty) throw Error('背包格數或負重不足，請先整理背包後再試');
    return { items: picked, totalQty, fee };
  }

  function resolveBoxItemName(itemId, pack) {
    return pack?.items?.get(itemId)?.name || ITEM_NAME_CACHE.get(itemId) || WAREHOUSE_OPEN_BOXES.get(itemId) || `道具 #${itemId}`;
  }

  function resolveWarehouseActor(field) {
    if (positiveId(state.activeCharId)) return Number(state.activeCharId);
    if (typeof refineActor === 'function') {
      const id = readFiberForUi(() => refineActor({ table: field }));
      if (positiveId(id)) return Number(id);
    }
    return null;
  }

  async function runWarehouseBoxOpener(options) {
    const {
      characterId, itemId, storageSid, targetCount, autoDeposit = true, pack = null,
      isStopped = () => false, onProgress = () => {},
      apiJson = partyApiJson, sendCommand = partyCommand, wait = sleep,
      getEpoch = () => refineIdentityEpoch, getActiveCharId = () => state.activeCharId,
    } = options;

    if (!positiveId(characterId)) throw Error('無法確認目前角色 ID，請稍候或重新切換角色');
    if (!Number.isSafeInteger(targetCount) || targetCount < 1) throw Error('開箱數量必須大於 0');

    const startEpoch = getEpoch();
    const assertActor = () => {
      if (getEpoch() !== startEpoch || (getActiveCharId() != null && Number(getActiveCharId()) !== characterId)) {
        throw Error('偵測到角色切換，已停止開箱');
      }
    };

    const lootTotals = new Map();
    const pendingDeposit = new Map();
    let opened = 0;
    let deposited = 0;
    let lastCommandAt = -Infinity;
    let depositInFlight = false;

    const pace = async () => {
      const gap = WH_BOX_COMMAND_GAP_MS - (performance.now() - lastCommandAt);
      if (gap > 0) await wait(gap);
      assertActor();
    };

    const runCmd = async (command, rev) => {
      await pace();
      lastCommandAt = performance.now();
      const res = await sendCommand(characterId, command, rev);
      assertActor();
      if (!res?.view?.snapshot || !Number.isSafeInteger(res.view.commandRevision)) {
        throw Error('伺服器未回傳最新角色狀態，已停止以確保安全');
      }
      return { snap: res.view.snapshot, rev: res.view.commandRevision };
    };

    const recordGains = (gains) => {
      for (const g of gains) {
        pendingDeposit.set(g.uid, (pendingDeposit.get(g.uid) || 0) + g.qty);
        const key = `${g.itemId}:${g.refine}:${g.unidentified ? 1 : 0}`;
        const prev = lootTotals.get(key) || {
          itemId: g.itemId,
          name: resolveBoxItemName(g.itemId, pack),
          qty: 0,
          refine: g.refine,
          unidentified: g.unidentified,
        };
        prev.qty += g.qty;
        lootTotals.set(key, prev);
      }
    };

    const flushDeposit = async (snap, rev) => {
      const items = buildBoxDepositItems(pendingDeposit, snap.inventory, snap.equipment);
      if (!items.length) {
        pendingDeposit.clear();
        return { snap, rev };
      }
      onProgress({ phase: 'deposit', opened, targetCount, deposited, lootTotals });
      depositInFlight = true;
      const next = await runCmd({ type: 'storageDeposit', items }, rev);
      depositInFlight = false;
      const count = items.reduce((sum, x) => sum + x.qty, 0);
      deposited += count;
      pendingDeposit.clear();
      onProgress({ phase: 'deposited', opened, targetCount, deposited, lootTotals });
      return next;
    };

    assertActor();
    let { storage } = await apiJson('/api/storage');
    assertActor();
    let server = await apiJson(`/api/characters/${characterId}?deferCatchup=1`);
    assertActor();
    if (Number(server?.characterId) !== characterId || !server?.snapshot?.character || !Number.isSafeInteger(server.commandRevision)) {
      throw Error('無法讀取角色狀態，已停止開箱');
    }
    let snap = server.snapshot;
    let rev = server.commandRevision;
    let stopNote = '';

    try {
      while (opened < targetCount && !isStopped()) {
        assertActor();
        const remaining = targetCount - opened;
        const plan = planBoxWithdrawBatch(storage, snap, itemId, remaining, pack, autoDeposit, storageSid);
        if (!plan.totalQty) {
          stopNote = '倉庫箱子已全部領完';
          break;
        }

        const beforeWithdrawInv = snap.inventory;
        onProgress({ phase: 'withdraw', opened, targetCount, deposited, batchQty: plan.totalQty, lootTotals });
        ({ snap, rev } = await runCmd({ type: 'storageWithdraw', items: plan.items }, rev));

        const withdrawnGains = diffBoxInventoryGains(beforeWithdrawInv, snap.inventory).filter((g) => g.itemId === itemId);
        let boxesLeftInBatch = withdrawnGains.reduce((sum, g) => sum + g.qty, 0);
        if (boxesLeftInBatch <= 0) {
          throw Error('領倉後未在背包找到對應箱子，已停止');
        }
        // 紀錄每個被領出的箱子堆疊 uid 與數量，確保只開本批領出的箱子。
        const batchQueue = withdrawnGains.map((g) => ({ uid: g.uid, qty: g.qty }));

        for (const entry of batchQueue) {
          while (entry.qty > 0 && opened < targetCount && !isStopped()) {
            assertActor();
            const liveBox = snap.inventory.find((st) => st.uid === entry.uid && st.itemId === itemId && st.qty > 0);
            if (!liveBox) break;

            // 開箱可能新增一格物品，達到門檻時先存放本輪所得。
            const capacityReached = () => {
              const max = snap.derived?.weightMax;
              if (!Array.isArray(snap.inventory) || !Number.isFinite(snap.weight) ||
                  snap.weight < 0 || !Number.isFinite(max) || max <= 0) {
                throw Error('無法確認背包格數或負重，已停止開箱');
              }
              return snap.inventory.length >= 99 || snap.weight >= max * 0.9;
            };
            if (capacityReached()) {
              if (autoDeposit && pendingDeposit.size) {
                ({ snap, rev } = await flushDeposit(snap, rev));
              }
              if (capacityReached()) {
                stopNote = '背包格數或負重已達開箱上限，請整理背包';
                break;
              }
            }

            const prevInv = snap.inventory;
            onProgress({ phase: 'open', opened, targetCount, deposited, lootTotals });
            ({ snap, rev } = await runCmd({ type: 'useItem', uid: entry.uid }, rev));
            opened++;
            entry.qty--;
            boxesLeftInBatch--;

            const gains = diffBoxInventoryGains(prevInv, snap.inventory);
            recordGains(gains);
            onProgress({ phase: 'opened', opened, targetCount, deposited, lastGains: gains, lootTotals });
          }
          if (stopNote || isStopped()) break;
        }

        if (autoDeposit && pendingDeposit.size > 0 && !stopNote) {
          ({ snap, rev } = await flushDeposit(snap, rev));
        }
        if (stopNote || isStopped() || opened >= targetCount) break;

        // 下一批前重新抓取倉庫庫存。
        assertActor();
        ({ storage } = await apiJson('/api/storage'));
      }
    } finally {
      if (autoDeposit && pendingDeposit.size > 0 && !depositInFlight) {
        try {
          assertActor();
          ({ snap, rev } = await flushDeposit(snap, rev));
        } catch {}
      }
    }

    return { opened, deposited, stopped: isStopped(), stopNote, lootTotals };
  }

  function openWarehouseBoxDialog(field, itemId, fallbackName, fallbackStock, storageSid) {
    if (whBoxOpenBusy || supplySession) return;
    document.querySelector('[data-roi-wh-box-dialog]')?.remove();

    const dlg = document.createElement('dialog');
    dlg.dataset.roiWhBoxDialog = '';
    dlg.className = 'roi-dialog';
    const boxName = fallbackName || WAREHOUSE_OPEN_BOXES.get(itemId) || `箱子 #${itemId}`;
    const dialogEpoch = refineIdentityEpoch;
    const dialogActor = resolveWarehouseActor(field);
    const stock = Number.isSafeInteger(fallbackStock) && fallbackStock > 0 ? fallbackStock : 1;

    dlg.dataset.roiDialog = '';
    dlg.innerHTML = `
      <div class="roi-dialog-head"><strong data-box-title></strong></div>
      <div class="roi-dialog-body">
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:8px;">
          <span>倉庫現有 <b data-box-stock style="font-variant-numeric:tabular-nums;">${stock.toLocaleString('zh-TW')}</b> 個｜開啟數量：</span>
          <input type="number" data-box-qty class="roi-input" min="101" max="${stock}" value="101" style="width:78px;font-variant-numeric:tabular-nums;">
          <button type="button" class="roi-btn roi-btn-sm" data-box-preset="200"${stock < 200 ? ' disabled' : ''}>200</button>
          <button type="button" class="roi-btn roi-btn-sm" data-box-preset="500"${stock < 500 ? ' disabled' : ''}>500</button>
          <button type="button" class="roi-btn roi-btn-sm" data-box-preset="all">全部</button>
        </div>
        <label style="display:flex;align-items:center;gap:6px;margin-bottom:10px;cursor:pointer;">
          <input type="checkbox" data-box-autodeposit checked style="accent-color:var(--roi-info);"> 開完自動將獲得物品存回倉庫（不影響背包原有物品）
        </label>
        <div data-box-status role="status" class="roi-status" data-tone="info" style="margin-bottom:8px;">
          準備就緒：按下「開始開箱」會自動背景領箱、開箱並將開出的物品存回倉庫。
        </div>
        <div data-box-progress style="height:5px;border-radius:999px;background:var(--roi-inset);border:1px solid var(--roi-edge-soft);overflow:hidden;margin-bottom:10px;">
          <div data-box-progress-fill style="height:100%;width:0%;background:var(--roi-info);transition:width .18s ease;"></div>
        </div>
        <div data-box-loot style="max-height:36vh;overflow:auto;border:1px solid var(--roi-edge-soft);border-radius:var(--roi-radius-sm);padding:6px 10px;background:var(--roi-inset);font-size:12px;scrollbar-width:thin;">
          <span style="color:var(--roi-muted);">尚無開箱紀錄</span>
        </div>
      </div>
      <div class="roi-dialog-foot">
        <button type="button" class="roi-btn" data-box-close>關閉</button>
        <button type="button" class="roi-btn roi-btn-danger" data-box-stop style="display:none;">⏹ 停止</button>
        <button type="button" class="roi-btn roi-btn-primary" data-box-start>🚀 開始開箱</button>
      </div>
    `;
    document.body.appendChild(dlg);
    dlg.querySelector('[data-box-title]').textContent = `📦 倉庫直接開箱：${boxName}`;

    const qtyInput = dlg.querySelector('[data-box-qty]');
    const stockEl = dlg.querySelector('[data-box-stock]');
    const autoDepBox = dlg.querySelector('[data-box-autodeposit]');
    autoDepBox.checked = state.boxDeposit !== false;
    autoDepBox.onchange = () => { state.boxDeposit = autoDepBox.checked; savePrefs(); syncHudSettings(); };
    const statusEl = dlg.querySelector('[data-box-status]');
    const progressFill = dlg.querySelector('[data-box-progress-fill]');
    const lootEl = dlg.querySelector('[data-box-loot]');
    const closeBtn = dlg.querySelector('[data-box-close]');
    const stopBtn = dlg.querySelector('[data-box-stop]');
    const startBtn = dlg.querySelector('[data-box-start]');
    let currentStock = stock;
    let stopRequested = false;

    const renderLoot = (lootTotals) => {
      if (!lootTotals || !lootTotals.size) {
        lootEl.innerHTML = '<span style="color:var(--roi-muted);">尚無開箱紀錄</span>';
        return;
      }
      const rows = [...lootTotals.values()].sort((a, b) => {
        const aCard = /卡片$/.test(a.name) ? 1 : 0;
        const bCard = /卡片$/.test(b.name) ? 1 : 0;
        return bCard - aCard || b.qty - a.qty || a.itemId - b.itemId;
      });
      lootEl.replaceChildren();
      for (const item of rows) {
        const row = element('div', null, 'display:flex;justify-content:space-between;align-items:center;padding:3px 0;border-bottom:1px dashed var(--roi-divider);');
        const isCard = /卡片$/.test(item.name);
        const label = `${item.refine ? '+' + item.refine + ' ' : ''}${item.name}${item.unidentified ? ' (未鑑定)' : ''}`;
        const nameSpan = element('span', isCard ? `✨ ${label}` : label, isCard ? 'color:var(--roi-warning);font-weight:bold;' : '');
        const qtySpan = element('b', `×${item.qty.toLocaleString('zh-TW')}`, 'color:var(--roi-success);font-variant-numeric:tabular-nums;');
        row.append(nameSpan, qtySpan);
        lootEl.append(row);
      }
    };

    const syncPresets = (running) => {
      for (const btn of dlg.querySelectorAll('[data-box-preset]')) {
        const val = btn.dataset.boxPreset === 'all' ? 101 : Number(btn.dataset.boxPreset);
        btn.disabled = running || currentStock < val;
      }
    };

    for (const btn of dlg.querySelectorAll('[data-box-preset]')) {
      btn.onclick = () => {
        if (whBoxOpenBusy || supplySession) return;
        const val = btn.dataset.boxPreset === 'all' ? currentStock : Math.min(currentStock, Number(btn.dataset.boxPreset));
        qtyInput.value = String(Math.max(1, val));
      };
    }

    const setRunning = (running) => {
      whBoxOpenBusy = running;
      qtyInput.disabled = running;
      autoDepBox.disabled = running;
      syncPresets(running);
      startBtn.disabled = currentStock <= 100;
      startBtn.style.display = running ? 'none' : 'inline-flex';
      stopBtn.style.display = running ? 'inline-flex' : 'none';
      closeBtn.disabled = running;
    };

    stopBtn.onclick = () => {
      stopRequested = true;
      statusEl.dataset.tone = 'warn';
      statusEl.textContent = '⏹ 正在停止開箱並收尾…';
    };
    closeBtn.onclick = () => {
      if (whBoxOpenBusy || supplySession) return;
      dlg.close();
    };
    dlg.addEventListener('cancel', (e) => {
      if (whBoxOpenBusy) e.preventDefault();
    });
    dlg.addEventListener('close', () => dlg.remove());

    startBtn.onclick = async () => {
      if (whBoxOpenBusy || supplySession) return;
      const targetCount = Number(qtyInput.value);
      if (!Number.isSafeInteger(targetCount) || targetCount <= 100 || targetCount > currentStock) {
        statusEl.dataset.tone = 'warn';
        statusEl.textContent = '請輸入 101 至目前庫存的數量。單批最多 100 個可使用遊戲的「開箱」。';
        return;
      }
      const characterId = resolveWarehouseActor(field);
      if (!characterId || characterId !== dialogActor || refineIdentityEpoch !== dialogEpoch || !field.isConnected) {
        statusEl.dataset.tone = 'warn';
        statusEl.textContent = '⚠️ 無法確認目前角色 ID，請稍候再試';
        return;
      }

      stopRequested = false;
      setRunning(true);
      statusEl.dataset.tone = 'info';
      statusEl.textContent = '⏳ 正在載入道具資料並準備領箱…';
      if (progressFill) progressFill.style.width = '0%';

      let pack = refinePack || null;
      if (!pack && typeof loadLootPack === 'function') {
        try {
          pack = await loadLootPack();
          if (pack && !refinePack) refinePack = pack;
        } catch {}
      }

      let lootRendered = false;
      try {
        if (refineIdentityEpoch !== dialogEpoch || resolveWarehouseActor(field) !== characterId) throw Error('角色已變更，請重新開啟連續開箱');
        const result = await runWarehouseBoxOpener({
          storageSid,
          characterId,
          itemId,
          targetCount,
          autoDeposit: autoDepBox.checked,
          pack,
          isStopped: () => stopRequested,
          onProgress: (p) => {
            const label = p.phase === 'withdraw' ? `領取 ${p.batchQty} 個箱子中…`
              : p.phase === 'deposit' ? '將開出的物品存回倉庫中…'
              : `開箱中（${p.opened} / ${p.targetCount}）`;
            statusEl.textContent = `📦 ${label}${p.deposited ? `｜已自動存倉 ${p.deposited} 件` : ''}`;
            if (progressFill) {
              const pct = p.targetCount > 0 ? Math.min(100, Math.round((p.opened / p.targetCount) * 100)) : 0;
              progressFill.style.width = `${pct}%`;
            }
            if (p.phase === 'opened' || !lootRendered) {
              lootRendered = true;
              renderLoot(p.lootTotals);
            }
          },
        });
        currentStock = Math.max(0, currentStock - result.opened);
        stockEl.textContent = currentStock.toLocaleString('zh-TW');
        qtyInput.max = String(Math.max(1, currentStock));
        if (Number(qtyInput.value) > currentStock && currentStock > 0) qtyInput.value = String(currentStock);
        renderLoot(result.lootTotals);
        if (progressFill) progressFill.style.width = `${targetCount > 0 ? Math.min(100, Math.round((result.opened / targetCount) * 100)) : 100}%`;
        statusEl.dataset.tone = result.stopped || result.stopNote ? 'warn' : 'ok';
        const suffix = result.stopNote ? `（${result.stopNote}）` : result.stopped ? '（已手動停止）' : '';
        statusEl.textContent = `🎉 完成！共開啟 ${result.opened} 個【${boxName}】${result.deposited ? `，已自動存倉 ${result.deposited} 件` : ''}${suffix}`;
        if (!result.stopped && result.opened > 0) {
          alertUser('📦 倉庫開箱完成', `共開啟 ${result.opened} 個 ${boxName}${result.deposited ? `，已自動存倉 ${result.deposited} 件` : ''}`, false);
        }
      } catch (error) {
        statusEl.dataset.tone = 'danger';
        statusEl.textContent = `🛑 已停止：${error.message}`;
      } finally {
        setRunning(false);
      }
    };

    dlg.showModal();
  }

  function refreshWarehouseBoxOpener() {
    const nativeButtons = [...document.querySelectorAll('button.xp-btn.small')]
      .filter(button => button.textContent === '開箱…（一次開多個）');
    const active = new Set();
    const context = button => getCommittedProps(button, props =>
      WAREHOUSE_OPEN_BOXES.has(props.itemId) && positiveId(props.where?.sid) && Number.isSafeInteger(props.have));
    for (const native of nativeButtons) {
      const props = context(native);
      if (state.boxEntry === false || !props || props.have <= 100) continue;
      let button = native.nextElementSibling;
      if (!button?.hasAttribute('data-roi-wh-open-box')) {
        button = document.createElement('button');
        button.type = 'button';
        button.className = 'roi-btn roi-btn-warn';
        button.dataset.roiWhOpenBox = '';
        button.textContent = '連續開箱（超過 100 個）';
        button.onclick = () => {
          if (!native.isConnected || native.disabled || whBoxOpenBusy || supplySession) return;
          const current = context(native);
          if (current?.have > 100) openWarehouseBoxDialog(native, current.itemId, null, current.have, current.where.sid);
        };
        native.after(button);
      }
      button.disabled = native.disabled || whBoxOpenBusy || Boolean(supplySession);
      active.add(button);
    }
    for (const button of document.querySelectorAll('[data-roi-wh-open-box]')) {
      if (!active.has(button)) button.remove();
    }
  }
