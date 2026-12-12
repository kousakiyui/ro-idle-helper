
  const rarePanels = new WeakMap(), rareKnownRoots = new Set(), rareLastMap = new WeakMap();
  let rareDiscoveryVersion = 0, rareRootCache = null;
  function invalidateRareRoots(record) {
    const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
    if (!target) return;
    const headers = 'fieldset,legend,h2,h3,h4,strong,b,[role="tabpanel"]';
    if (record.type === 'attributes') {
      if (['hidden','aria-hidden','inert'].includes(record.attributeName) || target.matches(headers) ||
          target.querySelector('fieldset,legend') || [...rareKnownRoots].some(root => target.contains(root))) rareDiscoveryVersion++;
      return;
    }
    if (target.closest('legend,h2,h3,h4,strong,b') ||
        (target.childElementCount <= 3 && isRareHeading(target.textContent))) { rareDiscoveryVersion++; return; }
    for (const node of [...(record.addedNodes || []), ...(record.removedNodes || [])]) {
      if (node.nodeType !== 1) continue;
      if (node.matches(headers) || node.querySelector(headers) ||
          (node.childElementCount <= 3 && isRareHeading(node.textContent)) ||
          [...rareKnownRoots].some(root => node.contains(root))) {
        rareDiscoveryVersion++;
        break;
      }
    }
  }
  function validateRareAutoMap(value) {
    if (typeof value !== 'boolean') throw Error('稀有掉落開關格式不符');
    return value;
  }
  let rareAutoMap = readValidatedSetting('roi-rare-auto-map-v1', validateRareAutoMap, true);
  function setRareAutoMap(enabled) {
    try { GM_setValue('roi-rare-auto-map-v1', validateRareAutoMap(enabled)); } catch { log("rare", "無法保存或讀取稀有掉落設定"); }
    applyRareAutoMap(enabled);
  }
  function applyRareAutoMap(enabled) {
    rareAutoMap = enabled;
    for (const root of rareKnownRoots) {
      rareLastMap.delete(root);
      if (!enabled) {
        const status = rarePanels.get(root)?.querySelector('[data-ro-rare-status]');
        if (status) status.textContent = '稀有掉落自動同步已關閉';
      }
    }
    readFiberForUi(refreshRareHelper);
    syncHudSettings();
  }
  const isRareHeading = (s) => /^必撿稀有掉落\s*\(\s*\d+\s*項\s*\)$/.test(clean(s));
  const isRareBoundary = (s) => /^不在這張地圖(?:的)?\s*[:：]?$/.test(clean(s));

  function findRareBoundary(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n; const matches = [];
    while ((n = walker.nextNode())) {
      if (isRareBoundary(n.textContent) && !n.parentElement?.closest('[data-ro-rare-helper]')) matches.push(n);
    }
    return matches.length === 1 ? matches[0] : null;
  }

  function findRareRoots() {
    for (const root of rareKnownRoots) if (!root.isConnected) rareKnownRoots.delete(root);
    if (rareRootCache?.version === rareDiscoveryVersion && rareRootCache.roots.every(root => root.isConnected)) {
      return rareRootCache.roots.filter(visible);
    }
    const found = new Set();
    let headings = [...document.querySelectorAll('legend,h2,h3,h4,strong,b')]
      .filter(h => h.childElementCount <= 3 && isRareHeading(h.textContent));
    if (!headings.length) headings = [...document.querySelectorAll('div,p,span')];
    for (const h of headings) {
      if (h.childElementCount > 3 || !isRareHeading(h.textContent) || !visible(h) || h.closest('[data-ro-rare-helper]') || h.querySelector('input')) continue;
      const field = h.closest('fieldset');
      let matched = false, parent = h.parentElement;
      for (let i = 0; parent && parent !== document.body && i < 6; i++, parent = parent.parentElement) {
        // 只需確認第二個勾選框存在，避免列舉整份道具清單。
        const inputs = parent.getElementsByTagName('input');
        let boxes = 0;
        for (let index = 0; inputs[index]; index++) {
          if (inputs[index].type === 'checkbox' && ++boxes === 2) break;
        }
        if (boxes === 2 || (boxes === 1 && findRareBoundary(parent))) {
          found.add(parent); matched = true; break;
        }
      }
      if (!matched && field && field.querySelector('input[type="checkbox"]')) found.add(field);
    }
    for (const r of rareKnownRoots) {
      if (!r.isConnected) { rareKnownRoots.delete(r); continue; }
      if (!found.has(r) && visible(r) && [...r.querySelectorAll('legend,h2,h3,h4,strong,b,div,p,span')].some((h) => h.childElementCount <= 3 && isRareHeading(h.textContent))) found.add(r);
    }
    const res = [...found].filter((r) => ![...found].some((o) => o !== r && r.contains(o)));
    res.forEach((r) => rareKnownRoots.add(r));
    rareRootCache = {version: rareDiscoveryVersion, roots: res};
    return res;
  }

  function scanRareItems(root) {
    const marker = findRareBoundary(root), items = [];
    if (!marker && clean(root.textContent).includes('不在這張地圖')) return null;
    for (const box of root.querySelectorAll('input[type="checkbox"]')) {
      if (box.closest('[data-ro-rare-helper]')) continue;
      const nativeLabel = box.closest('label') || [...(box.labels || [])][0];
      const name = clean(box.getAttribute('aria-label') || nativeLabel?.textContent || '');
      if (!name || name.length > 240 || /^(?:全選|全取消|必撿稀有掉落|自動撿取|優先撿取|沒有怪物攻擊)/.test(name)) continue;
      const pos = marker ? marker.compareDocumentPosition(box) : Node.DOCUMENT_POSITION_PRECEDING;
      const group = pos & Node.DOCUMENT_POSITION_FOLLOWING ? 'away' : pos & Node.DOCUMENT_POSITION_PRECEDING ? 'here' : null;
      if (!group) return null;
      items.push({ box, group });
    }
    return { items, marker };
  }

  function getRareContext(root) {
    // 只需已提交的上層設定，不必另建整份掉落物 Fiber 索引。
    const p = getCommittedProps(root, props => props.draft && typeof props.update === 'function' && Array.isArray(props.monsterIds));
    return p ? { p } : null;
  }

  function fastSelectRare(root, group, next) {
    const rs = scanRareItems(root);
    const statusSpan = rarePanels.get(root)?.querySelector('[data-ro-rare-status]');
    if (!rs) { if (statusSpan) statusSpan.textContent = '⚠️ 無法辨識本圖與其他地圖的掉落'; return false; }
    const actor = state.activeCharId;
    let changed = 0;
    const needsChange = r => (group === 'sync' || r.group === group) &&
      r.box.checked !== (group === 'sync' ? r.group === 'here' : next);
    let snapshot = rs;
    while (snapshot) {
      const { items, marker } = snapshot;
      if (!items.some(needsChange)) break;
      const work = group === 'sync' ? items.filter(r => r.group === 'away').concat(items.filter(r => r.group === 'here')) : items;
      const before = changed;
      for (const row of work) {
        const { box } = row;
        // 原生取消可直接刪列。僅當待處理節點被替換或分界移動，才提前重建快照。
        if (state.activeCharId !== actor || !root.isConnected || !root.contains(box) || (marker && (!root.contains(marker) ||
            !isRareBoundary(marker.textContent) ||
            Boolean(marker.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING) !== (row.group === 'away')))) break;
        if (!needsChange(row)) continue;
        if (changed >= rs.items.length + 5) break;
        if (box.disabled) {
          if (statusSpan) statusSpan.textContent = '⚠️ 有無法勾選的道具，請檢查清單';
          return false;
        }
        box.click();
        changed++;
        if (root.contains(box) && needsChange(row)) {
          if (statusSpan) statusSpan.textContent = '⚠️ 遊戲未接受勾選，請檢查清單';
          return false;
        }
      }
      if (!root.isConnected || state.activeCharId !== actor || changed === before) {
        if (statusSpan) statusSpan.textContent = '⚠️ 遊戲清單已變動，請重試';
        return false;
      }
      snapshot = scanRareItems(root);
    }
    if (!snapshot) {
      if (statusSpan) statusSpan.textContent = '⚠️ 無法辨識更新後的掉落清單';
      return false;
    }
    const rows = snapshot.items;
    const selected = rows.filter((r) => r.box.checked).length;
    if (statusSpan) statusSpan.textContent = `✅ 已調整 ${changed} 項，目前勾選 ${selected} 項；請按「套用設定」`;
    return true;
  }

  const rareHeadingXPath = '//text()[starts-with(normalize-space(.), "必撿稀有掉落") and not(ancestor::*[@id="ro-helper-hud"])]';
  function refreshRareHelper() {
    // 頁面沒有「必撿稀有掉落」文字時，略過整頁 div/span 掃描（原生 XPath 單次比對）。
    try {
      if (!(typeof rareKnownRoots !== 'undefined' && rareKnownRoots.size) &&
          ![...document.body.children].some((c) => !c.matches('#ro-helper-hud,#roi-helper-mvp-panel,#roi-item-hover-tooltip,script,style') && c.textContent.includes('必撿稀有掉落'))) return;
    } catch { log("rare", "無法保存或讀取稀有掉落設定"); }
    for (const root of findRareRoots()) {
      let panel = rarePanels.get(root);
      if (!panel?.isConnected || !root.contains(panel)) {
        panel = document.createElement('div');
        panel.dataset.roRareHelper = '';
        panel.style.cssText = 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:6px 0;padding:6px 10px;background:var(--roi-panel);border:1px solid var(--roi-edge-soft);border-left:3px solid var(--roi-info);border-radius:var(--roi-radius-sm);font-size:11.5px;box-shadow:0 2px 8px var(--roi-shadow);';
        const statusSpan = document.createElement('span');
        statusSpan.dataset.roRareStatus = ''; statusSpan.style.color = 'var(--roi-success)';
        statusSpan.textContent = rareAutoMap ? '稀有掉落自動同步已開啟' : '稀有掉落自動同步已關閉';
        panel.append(statusSpan);
        const h = [...root.querySelectorAll('legend,h2,h3,h4,strong,b,div,p,span')].find((e) => e.childElementCount <= 3 && isRareHeading(e.textContent));
        if (h?.parentElement === root) h.after(panel);
        else root.prepend(panel);
        rarePanels.set(root, panel);
      }
      if (rareAutoMap) {
        const context = getRareContext(root);
        if (context) {
          const mapSig = JSON.stringify([state.activeCharId, context.p.draft.lockMap, context.p.monsterIds]);
          if (rareLastMap.get(root) !== mapSig) {
            if (fastSelectRare(root, 'sync', true)) rareLastMap.set(root, mapSig);
          }
        }
      }
    }
  }
