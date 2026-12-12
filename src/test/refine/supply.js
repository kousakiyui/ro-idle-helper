  let refinePack = null, supplySession = null;
  let refineProgress = null;
  const shownRefineResults = new WeakMap();
  const refineProfileKey = 'roi-refine-profiles-v1';
  function validateRefineProfiles(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length > 200) throw Error('精煉偏好格式不符');
    const result = {};
    for (const [id, prefs] of Object.entries(value)) {
      if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)) || !prefs ||
          !['same', 'one'].includes(prefs.mode) || typeof prefs.background !== 'boolean') throw Error('精煉角色偏好格式不符');
      result[id] = {mode: prefs.mode, background: prefs.background};
    }
    return result;
  }
  function readRefinePreferences(actor) {
    let profiles = {};
    try { if (typeof GM_getValue === 'function') profiles = validateRefineProfiles(GM_getValue(refineProfileKey, {})); } catch { profiles = {}; }
    return profiles[String(actor)] || {mode: 'same', background: false};
  }
  function saveRefinePreferences(actor, preferences) {
    let profiles;
    try { profiles = validateRefineProfiles(GM_getValue(refineProfileKey, {})); }
    catch { profiles = {}; }
    profiles[String(actor)] = preferences;
    GM_setValue(refineProfileKey, validateRefineProfiles(profiles));
  }
  function syncRefineProgress() {
    if (document.hidden) return;
    const panel = document.querySelector('[data-roi-supply]');
    panel?.syncRefineLock?.(supplySession);
    const startBtn = panel?.querySelector('[data-start]');
    if (startBtn && startBtn.disabled !== Boolean(supplySession)) startBtn.disabled = Boolean(supplySession);
    const previous = document.querySelector('[data-roi-refine-progress]');
    if (!refineProgress || Number(state.activeCharId) !== refineProgress.actor) {
      if (previous && !previous.hidden) previous.hidden = true;
      return;
    }
    if (previous?.hidden) previous.hidden = false;
    const running = Boolean(supplySession && supplySession.actor === refineProgress.actor);
    const status = panel?.querySelector('[role="status"]');
    // 已結束的進度只在新掛載的背包顯示一次，避免路由更新蓋掉新一輪的輸入提示。
    if (status && (running || shownRefineResults.get(status) !== refineProgress)) {
      if (!running) shownRefineResults.set(status,refineProgress);
      if (status.textContent !== refineProgress.message) status.textContent = refineProgress.message;
      if (running) { if (status.dataset.state !== 'running') status.dataset.state = 'running'; }
      else if (/^已停止|^偏好儲存失敗/.test(refineProgress.message)) status.dataset.state = 'error';
      else delete status.dataset.state;
    }
    const card = document.getElementById('ro-hud-card');
    if (!card) return;
    let box = card.querySelector('[data-roi-refine-progress]');
    if (!box) {
      box = document.createElement('div');
      box.dataset.roiRefineProgress = '';
      const text = document.createElement('span'), stop = document.createElement('button'), close = document.createElement('button');
      text.setAttribute('role', 'status');
      stop.type = 'button'; stop.className = 'roi-btn roi-btn-danger roi-rf-btn'; stop.textContent = '停止精煉';
      stop.dataset.roiRefineStop = '';
      stop.onclick = () => {
        if (supplySession?.actor === Number(state.activeCharId)) supplySession.stop = true;
      };
      close.type = 'button'; close.className = 'roi-btn roi-btn-ghost roi-rf-btn'; close.textContent = '×';
      close.title = '關閉精煉進度'; close.setAttribute('aria-label', '關閉精煉進度');
      close.dataset.roiRefineDismiss = '';
      close.onclick = () => {
        if (supplySession && supplySession.actor === refineProgress?.actor) return;
        refineProgress = null;
        syncRefineProgress();
      };
      box.append(text, stop, close);
      card.append(box);
    }
    const text = box.querySelector('span');
    if (text.textContent !== refineProgress.message) text.textContent = refineProgress.message;
    if (running && box.dataset.state !== 'running') box.dataset.state = 'running';
    else if (!running && box.dataset.state) delete box.dataset.state;
    const stopBtn = box.querySelector('[data-roi-refine-stop]') || box.querySelector('button');
    const closeBtn = box.querySelector('[data-roi-refine-dismiss]');
    if (stopBtn && stopBtn.hidden === running) stopBtn.hidden = !running;
    if (closeBtn && closeBtn.hidden !== running) closeBtn.hidden = running;
  }
  const REFINE_SPEC_IGNORE = new Set(['uid', 'sid', 'qty', 'locked', 'sellOk']);
  function refineCanonicalJson(v) {
    if (Array.isArray(v)) return '[' + v.map(refineCanonicalJson).join(',') + ']';
    if (v && typeof v === 'object') {
      return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort()
        .map(k => JSON.stringify(k) + ':' + refineCanonicalJson(v[k])).join(',') + '}';
    }
    return JSON.stringify(v);
  }
  function refineSpecKey(item) {
    const normalized = { ...item, refine: 0, cards: item.cards ?? [] };
    for (const k of REFINE_SPEC_IGNORE) delete normalized[k];
    return refineCanonicalJson(normalized);
  }
  function refineSpecLabel(item, pack) {
    const tags = [];
    if (item.bound) tags.push('綁定');
    if (item.forged) tags.push('鍛造');
    const cards = (item.cards || []).filter(Boolean);
    if (cards.length) {
      const names = cards.map(c => pack?.items?.get(c)?.name || ('#' + c));
      tags.push('插卡:' + names.join('/'));
    }
    return tags.length ? tags.join('·') : '一般規格';
  }
  function refineWornSet(snapshot) {
    return new Set(Object.values(snapshot?.equipment || {}).filter(v => typeof v === 'number'));
  }
  function refineFilterMatch(item, filters = {}, wornSet = null) {
    if (!item || item.locked || item.broken || item.unidentified) return false;
    if (!filters.includeWorn && wornSet?.has(item.uid)) return false;
    if (!filters.includeBound && item.bound) return false;
    if (!filters.includeCards && item.cards?.some(Boolean)) return false;
    if (!filters.includeForged && item.forged) return false;
    return true;
  }
  const plainRefineItem = x => refineFilterMatch(x);
  function refineSteps(pack, id) {
    const def = pack.items.get(id);
    if (def?.category !== 'equipment' || def.noRefine || !def.refineable) return [];
    return (def.weaponType != null ? pack.refine.weapon[def.weaponLevel || 1] : pack.refine.armor) || [];
  }
  function refineSafeLimit(pack, id) {
    const steps = refineSteps(pack, id);
    const unsafeAt = steps.findIndex((st) => st.rate < 100);
    return unsafeAt < 0 ? steps.length : unsafeAt;
  }
  function groupRefineItems(items, pack) {
    const map = new Map();
    for (const item of items) {
      const key = refineSpecKey(item);
      let group = map.get(key);
      if (!group) {
        group = { specKey: key, label: refineSpecLabel(item, pack), items: [] };
        map.set(key, group);
      }
      group.items.push(item);
    }
    return [...map.values()];
  }
  function findRefineBatchConflicts(snapshot, groupItems, options) {
    if (!groupItems.length) return { anchor: null, nativeTargets: [], conflicts: [] };
    const wornSet = refineWornSet(snapshot);
    const includeWorn = Boolean(options.includeWorn);
    const anchor = (!includeWorn && groupItems.find(x => !wornSet.has(x.uid))) || groupItems[0];
    const specKey = refineSpecKey(anchor);
    const selectedUids = new Set(groupItems.map(x => x.uid));
    const nativeTargets = (snapshot.inventory || []).filter(x =>
      refineSpecKey(x) === specKey &&
      (includeWorn || !wornSet.has(x.uid)) &&
      !x.locked && !x.broken && !x.unidentified &&
      (x.refine || 0) < options.target
    );
    const conflicts = nativeTargets.filter(x => !selectedUids.has(x.uid));
    return { anchor, nativeTargets, conflicts };
  }
  function formatRefineConflicts(conflicts, pack, wornSet) {
    return conflicts.map(x => {
      const name = pack?.items?.get(x.itemId)?.name || ('#' + x.itemId);
      const worn = wornSet?.has(x.uid) ? '[已穿戴]' : '';
      return `+${x.refine || 0} ${name}${worn}(#${x.uid})`;
    }).join('、');
  }
  function supplyPlan(pack, storage, s, id, min, max, target, enriched, skillOre = null, source = 'warehouse', filters = {}) {
    const rows = storage.items || [];
    if (!Number.isFinite(s.weight) || s.weight < 0 || !(s.derived?.weightMax > 0) || s.activity === 'dead') throw Error('無法核對負重或活動狀態');
    const fee = storage.fees?.[s.mapId];
    const hasStorageFee = Number.isFinite(fee) && fee >= 0;
    if (source !== 'backpack' && !hasStorageFee) throw Error('目前地圖無法領倉');
    const inv = s.inventory || [], steps = refineSteps(pack, id), wornSet = refineWornSet(s);
    const weight = item => {
      const w = pack.items.get(item)?.weight;
      if (!Number.isFinite(w) || w < 0) throw Error('缺少物品重量');
      return Math.round(w * 10);
    };
    function addCost(item, needs, price) {
      let nextPrice = price;
      for (let i = item.refine || 0; i < target; i++) {
        const normal = steps[i], step = enriched && normal?.rate < 100 && normal.enriched ? normal.enriched : normal;
        if (!Number.isInteger(step?.material) || !Number.isFinite(step.price ?? normal?.price)) throw Error('無法確認逐階精煉材料或費用');
        needs.set(step.material, (needs.get(step.material) || 0) + 1);
        nextPrice += step.price ?? normal.price;
      }
      return nextPrice;
    }
    // 同一份倉庫快照只篩選一次各種礦石。保持倉位次序，僅對最後採用的組合分組。
    const oreStacks = new Map();
    const inventoryStacks = new Set(inv.map(x => JSON.stringify([x.itemId, !!x.locked, !!x.bound, x.expiresWallMs ?? 0])));
    function finalize(batch) {
      if (!batch) return null;
      const { equipment, incoming } = batch;
      const added = new Set(incoming);
      return { ...batch, existing: equipment.filter(item => !added.has(item)), groups: groupRefineItems(equipment, pack) };
    }
    function fit(incoming, allEquipment, needs, price) {
      if (incoming.some(x => !Number.isSafeInteger(x.sid) || x.sid <= 0)) return null;
      const picks = incoming.map(x => ({ sid: x.sid, qty: 1 }));
      let units = Math.round(s.weight * 10) + incoming.length * weight(id), slots = inv.length + incoming.length;
      const stacks = new Set(inventoryStacks);
      for (const [ore, count] of needs) {
        if (!oreStacks.has(ore)) {
          const have = inv.filter(x => x.itemId === ore).reduce((n, x) => n + x.qty, 0);
          oreStacks.set(ore, { have, rows: null });
        }
        const stock = oreStacks.get(ore);
        let left = count - stock.have;
        if (left <= 0) continue;
        stock.rows ??= rows.filter(x => x.itemId === ore && !x.locked && Number.isSafeInteger(x.sid) &&
          x.sid > 0 && Number.isSafeInteger(x.qty) && x.qty > 0);
        for (const x of stock.rows) {
          if (left <= 0) break;
          const qty = Math.min(left, x.qty), key = JSON.stringify([ore, false, !!x.bound, x.expiresWallMs ?? 0]);
          picks.push({ sid: x.sid, qty });
          if (!stacks.has(key)) { stacks.add(key); slots++; }
          units += qty * weight(ore); left -= qty;
        }
        if (left > 0) return null;
      }
      if (picks.length && !hasStorageFee) return null;
      if (!(units < s.derived?.weightMax * 9) || slots > 100 || !(price + (picks.length ? fee : 0) <= s.character.zeny) || picks.length > 100) return null;
      return { equipment: allEquipment, incoming, needs, price, picks };
    }
    if (skillOre) return finalize(fit([], [], new Map([[skillOre, 1]]), 0));

    const existing = inv.filter(x => x.itemId === id && refineFilterMatch(x, filters, wornSet) &&
      (((x.refine || 0) >= min && (x.refine || 0) <= max) || filters.continuingUids?.has(x.uid)) && (x.refine || 0) < target)
      .sort((a, b) => (b.refine || 0) - (a.refine || 0) || a.uid - b.uid)
      .slice(0, filters.maxItems ?? Infinity);

    if (source === 'backpack') {
      if (!existing.length) return null;
      // 身上模式依原生同規格分組納入；若整組礦石因負重／庫存／費用一次裝不下，改自動退回可承受的部分礦石量分批領料續煉。
      const specGroups = groupRefineItems(existing, pack);
      let best = null, chosen = [], needs = new Map(), price = 0;
      for (const g of specGroups) {
        const nextNeeds = new Map(needs);
        let nextPrice = price;
        for (const x of g.items) nextPrice = addCost(x, nextNeeds, nextPrice);
        const batch = fit([], [...chosen, ...g.items], nextNeeds, nextPrice);
        if (!batch) break;
        best = batch; chosen = [...chosen, ...g.items]; needs = nextNeeds; price = nextPrice;
      }
      if (best) return finalize(best);
      const firstGroup = specGroups[0];
      for (let k = firstGroup.items.length - 1; k >= 1; k--) {
        const partNeeds = new Map();
        let partPrice = 0;
        for (let idx = 0; idx < k; idx++) partPrice = addCost(firstGroup.items[idx], partNeeds, partPrice);
        // 逐件時只排入本次備妥材料的裝備，下一件留到重算庫存後再發指令。
        const partialBatch = fit([], filters.perItem ? firstGroup.items.slice(0,k) : firstGroup.items, partNeeds, partPrice);
        if (partialBatch) return finalize({ ...partialBatch, partial: true });
      }
      // 單件多階一次裝不下時，退回至少先領 1 階材料（讓原版 refineTo 先煉完這階再續領）。
      const lead = firstGroup.items[0];
      const stepIdx = lead.refine || 0;
      const normal = steps[stepIdx], step = enriched && normal?.rate < 100 && normal.enriched ? normal.enriched : normal;
      if (Number.isInteger(step?.material) && Number.isFinite(step.price ?? normal?.price)) {
        const oneStep = fit([], filters.perItem ? [lead] : firstGroup.items, new Map([[step.material, 1]]), step.price ?? normal.price);
        if (oneStep) return finalize({ ...oneStep, partial: true });
      }
      return null;
    }

    // 倉庫模式：先納入背包中已符合條件的裝備，再逐件加入倉庫裝備並重算完整批量材料、負重與格數。
    const warehouseCandidates = rows.filter(x => x.itemId === id && refineFilterMatch(x, filters, null) &&
      (x.refine || 0) >= min && (x.refine || 0) <= max && (x.refine || 0) < target)
      .sort((a, b) => (b.refine || 0) - (a.refine || 0) || a.sid - b.sid);
    let needs = new Map(), price = 0;
    for (const x of existing) price = addCost(x, needs, price);
    let best = existing.length ? fit([], [...existing], new Map(needs), price) : null;
    if (existing.length && !best) return null;
    const incoming = [];
    for (const x of warehouseCandidates) {
      if (existing.length + incoming.length >= filters.maxItems) break;
      const nextNeeds = new Map(needs);
      const nextPrice = addCost(x, nextNeeds, price);
      const nextIncoming = [...incoming, x];
      const batch = fit(nextIncoming, [...existing, ...nextIncoming], nextNeeds, nextPrice);
      if (!batch) break;
      best = batch; incoming.push(x); needs = nextNeeds; price = nextPrice;
    }
    return finalize(best);
  }
  function skillRestockNeeds(pack, s, queue, finished, opts) {
    const needs = new Map();
    const byUid = new Map((s.inventory || []).map(item => [item.uid, item]));
    const ability = s.character.skills?.WS_WEAPONREFINE || 0;
    for (const uid of queue) {
      if (finished.has(uid)) continue;
      const item = byUid.get(uid);
      if (!item || item.locked || item.broken || item.unidentified) continue;
      const def = pack.items.get(item.itemId);
      if (def?.weaponType == null) continue;
      const level = item.refine || 0;
      const cap = opts.repeat ? Math.min(opts.target, ability) : Math.min(level + 1, opts.target, ability);
      if (level >= cap) continue;
      const steps = refineSteps(pack, item.itemId);
      for (let lv = level; lv < cap; lv++) {
        const oreId = steps[lv]?.material;
        if (Number.isInteger(oreId)) needs.set(oreId, (needs.get(oreId) || 0) + 1);
      }
    }
    const missing = new Map();
    const inv = s.inventory || [];
    for (const [oreId, count] of needs) {
      const have = inv.filter(x => x.itemId === oreId).reduce((n, x) => n + x.qty, 0);
      if (count > have) missing.set(oreId, count - have);
    }
    return missing;
  }
  function skillRestockPlan(pack, storage, s, queue, finished, opts, priorityOre = null) {
    if (!Number.isFinite(s.weight) || s.weight < 0 || !(s.derived?.weightMax > 0) || s.activity === 'dead') throw Error('無法核對負重或活動狀態');
    const missing = skillRestockNeeds(pack, s, queue, finished, opts);
    if (!missing.size) return { picks: [], missing };
    const fee = storage.fees?.[s.mapId];
    if (!Number.isFinite(fee) || fee < 0 || fee > s.character.zeny) return null;
    const rows = storage.items || [], inv = s.inventory || [];
    const weight = item => {
      const w = pack.items.get(item)?.weight;
      if (!Number.isFinite(w) || w < 0) throw Error('缺少物品重量');
      return Math.round(w * 10);
    };
    const entries = [...missing.entries()];
    if (priorityOre != null) {
      entries.sort((a, b) => (a[0] === priorityOre ? -1 : b[0] === priorityOre ? 1 : 0));
    }
    let units = Math.round(s.weight * 10), slots = inv.length;
    const limitUnits = s.derived.weightMax * 9;
    const stacks = new Set(inv.map(x => JSON.stringify([x.itemId, !!x.locked, !!x.bound, x.expiresWallMs ?? 0])));
    const picks = [];
    for (const [oreId, lack] of entries) {
      const w = weight(oreId);
      let left = lack;
      for (const x of rows) {
        if (left <= 0 || picks.length >= 100) break;
        if (x.itemId !== oreId || x.locked || !Number.isSafeInteger(x.sid) || x.sid <= 0 || !Number.isSafeInteger(x.qty) || x.qty <= 0) continue;
        const key = JSON.stringify([oreId, false, !!x.bound, x.expiresWallMs ?? 0]);
        const needNewSlot = !stacks.has(key);
        if (needNewSlot && slots + 1 > 100) continue;
        let maxTake = Math.min(left, x.qty);
        if (w > 0) {
          const room = limitUnits - units;
          if (room <= 0) break;
          let byWeight = Math.floor(room / w);
          while (byWeight > 0 && !(units + byWeight * w < limitUnits)) byWeight--;
          maxTake = Math.min(maxTake, byWeight);
        }
        if (maxTake <= 0) break;
        picks.push({ sid: x.sid, qty: maxTake });
        if (needNewSlot) { stacks.add(key); slots++; }
        units += maxTake * w;
        left -= maxTake;
      }
    }
    return picks.length ? { picks, missing } : null;
  }
  function supplyDiagnose(pack, storage, s, id, min, max, target, enriched, source = 'warehouse', filters = {}) {
    const inv = s.inventory || [], rows = storage.items || [], wornSet = refineWornSet(s);
    const steps = refineSteps(pack, id);
    const existing = inv.filter(x => x.itemId === id && refineFilterMatch(x, filters, wornSet) &&
      (x.refine || 0) >= min && (x.refine || 0) <= max && (x.refine || 0) < target);
    const whItems = source === 'backpack' ? [] : rows.filter(x => x.itemId === id && refineFilterMatch(x, filters, null) &&
      (x.refine || 0) >= min && (x.refine || 0) <= max && (x.refine || 0) < target);
    const sample = existing[0] || whItems[0];
    if (!sample) return '目前條件下沒有可精煉的目標裝備';
    let extraOreUnits = 0, extraOreSlots = 0, minStepPrice = 0;
    const bagOreLeft = new Map();
    for (let i = sample.refine || 0; i < target; i++) {
      const normal = steps[i], step = enriched && normal?.rate < 100 && normal.enriched ? normal.enriched : normal;
      const oreId = step?.material;
      minStepPrice += step?.price ?? normal?.price ?? 0;
      if (!Number.isInteger(oreId)) continue;
      if (!bagOreLeft.has(oreId)) bagOreLeft.set(oreId, inv.filter(x => x.itemId === oreId).reduce((n, x) => n + x.qty, 0));
      const inBag = bagOreLeft.get(oreId);
      const inWh = rows.filter(x => x.itemId === oreId && !x.locked && x.qty > 0).reduce((n, x) => n + x.qty, 0);
      if (inBag + inWh < 1) return `背包與倉庫皆缺少「${pack.items.get(oreId)?.name || ('#' + oreId)}」`;
      if (inBag > 0) bagOreLeft.set(oreId, inBag - 1);
      else {
        extraOreUnits += Math.round((pack.items.get(oreId)?.weight || 0) * 10);
        if (!inv.some(x => x.itemId === oreId)) extraOreSlots++;
      }
    }
    const needWithdraw = (source !== 'backpack' && !existing.length) || extraOreUnits > 0;
    const fee = storage.fees?.[s.mapId];
    if (needWithdraw && (!Number.isFinite(fee) || fee < 0)) return '目前地圖無法領倉';
    const extraUnits = (source !== 'backpack' && !existing.length ? Math.round((pack.items.get(id)?.weight || 0) * 10) : 0) + extraOreUnits;
    if (!(Math.round(s.weight * 10) + extraUnits < s.derived?.weightMax * 9)) {
      const pct = ((s.weight / s.derived.weightMax) * 100).toFixed(1);
      return `負重已達 90% 上限（目前 ${pct}%，領取後將超過 90%）`;
    }
    if (inv.length + (source !== 'backpack' && !existing.length ? 1 : 0) + extraOreSlots > 100) return '背包格數已滿（上限 100 格）';
    const minCost = minStepPrice + (needWithdraw ? fee : 0);
    if (minCost > s.character.zeny) return `Zeny 不足（至少需 ${minCost.toLocaleString('zh-TW')} Zeny）`;
    return '剩餘庫存、負重、格數或費用不足一組';
  }
  function supplyRefineCommand(item, options, _snapshot, pack = refinePack) {
    const scope = options.scope || 'same';
    const command = { type: 'refineTo', scope, uid: item.uid, target: options.target };
    const safe = pack ? refineSafeLimit(pack, item.itemId) : 0;
    // Match native refineTo wire format: omit disabled optional flags; includeWorn only when scope==='same' && enabled.
    if (scope === 'same' && options.includeWorn) command.includeWorn = true;
    if (options.target > safe) {
      command.overSafe = true;
      if (options.enriched) command.enriched = true;
    }
    return command;
  }
  function refineStopLimits({stopReached = 0, stopBroken = 0}) {
    if (![stopReached, stopBroken].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 9999)) {
      throw Error('停手件數請填 0～9999 的整數，留空或 0 代表不限');
    }
    const note = [stopReached && '達標 ' + stopReached + ' 件', stopBroken && '損壞 ' + stopBroken + ' 件']
      .filter(Boolean).join('或');
    return { stopReached, stopBroken, note };
  }
  async function supplyRun(ctx, opts, status) {
    if (!ctx || hasActiveOperation()) throw Error('其他操作進行中');
    const limits = refineStopLimits(opts);
    // 原生 same 一次會處理整組，收到回執時已無法在指定件數停下來。
    if (limits.note && !opts.skill) opts = { ...opts, mode: 'one' };
    const limitWarning = limits.note ? '\n本輪逐件精煉，' + limits.note + '即停手。' : '';
    const actor = Number(state.activeCharId), epoch = refineIdentityEpoch, map = ctx.s.mapId, name = ctx.s.character.name;
    const session = { stop: false, actor, epoch, background: opts.background === true, pageLeft: false, limits };
    const foregroundHost = session.background ? null : ctx.host;
    ctx = null;
    supplySession = session;
    const publish = session.background ? null : status;
    status = message => {
      refineProgress = {actor, message: session.background && !session.stop ? '背景續煉中 · '+message : message};
      // Keep the last progress independent of a React-owned backpack panel.
      if (publish && Number(state.activeCharId) === actor && foregroundHost.isConnected) publish(refineProgress.message);
      if (typeof document.querySelector === 'function') syncRefineProgress();
    };
    const halt = () => { if (document.hidden && !session.background) session.stop = true; };
    const leave = () => { session.pageLeft = true; session.stop = true; };
    document.addEventListener('visibilitychange', halt);
    if (typeof window !== 'undefined') window.addEventListener('pagehide', leave);
    let view, sentAt = -Infinity, lastDirect = false;
    const survivingSpecs = new Map(), survivorsPerSpec = new Map();
    const isLastSurvivor = uid => survivorsPerSpec.get(survivingSpecs.get(uid)) === 1;
    const minCommandGapMs = 350;
    const check = () => {
      if (!actor || session.stop || session.pageLeft || (!session.background && (document.hidden || !foregroundHost.isConnected)) ||
          epoch !== refineIdentityEpoch || actor !== Number(state.activeCharId)) throw Error('角色、頁面已切換或已停止');
    };
    const accept = (v, enforceActive = true) => {
      if (enforceActive) check();
      if (+v?.characterId !== actor || v.snapshot?.character?.name !== name || v.snapshot.mapId !== map || !Number.isSafeInteger(v.commandRevision)) throw Error('無法核對角色與地圖');
      view = v; return v.snapshot;
    };
    const read = async (enforceActive = true) => accept(await partyApiJson('/api/characters/' + actor + '?deferCatchup=1'), enforceActive);
    const commandRaw = async cmd => {
      const beforeWait = view.snapshot;
      const targetBefore = beforeWait.inventory.find(item => item.uid === cmd.uid);
      const targetSignature = snapshot => {
        const seed = snapshot.inventory.find(item => item.uid === cmd.uid);
        if (!seed) return null;
        const selected = cmd.type === 'refineTo' && cmd.scope === 'same'
          ? findRefineBatchConflicts(snapshot, [seed], cmd).nativeTargets : [seed];
        return selected.map(item => [item.uid, item.refine || 0, refineSpecKey(item), !!item.locked])
          .sort((a,b) => a[0] - b[0]).map(item => JSON.stringify(item)).join('|');
      };
      const signature = targetBefore ? targetSignature(beforeWait) : null;
      const waitStarted = performance.now();
      await sleep(Math.max(0, minCommandGapMs - waitStarted + sentAt));
      check();
      const sleptMs = performance.now() - waitStarted;
      // 首發指令、背景分頁、未取得直接快照或休眠逾時時重讀權威狀態；前景連續敲裝可沿用剛回傳的快照以減少請求數並避免觸發限流。
      const needPreflightRead = sentAt === -Infinity || !lastDirect || document.hidden || sleptMs > 1200;
      const ready = needPreflightRead ? await read() : view.snapshot;
      if (survivingSpecs.size && needPreflightRead) {
        const intact = ready.inventory.filter(item => survivingSpecs.has(item.uid) && !item.broken &&
          refineSpecKey(item) === survivingSpecs.get(item.uid));
        if (intact.length !== survivingSpecs.size) throw Error('本輪武器數量或規格已變動，請重新確認');
      }
      if (cmd.skill && isLastSurvivor(cmd.uid)) throw Error('同規格僅剩最後 1 件，已保留');
      if (cmd.type === 'storageWithdraw') {
        if (ready.weight > beforeWait.weight || ready.inventory.length > beforeWait.inventory.length) {
          throw Error('領倉前背包容量已變動，請重新計算本批');
        }
      } else if (!targetBefore || !signature || targetSignature(ready) !== signature) {
        throw Error('精煉前目標裝備或原生批量範圍已變動，已停止');
      }
      sentAt = performance.now();
      const quantitiesBefore = new Map();
      for (const item of ready.inventory) quantitiesBefore.set(item.itemId, (quantitiesBefore.get(item.itemId) || 0) + item.qty);
      const phase = cmd.type === 'storageWithdraw' ? '領倉' : '精煉';
      status('等待伺服器回應 · ' + phase + ' +' + opts.target + '｜' + summaryText());
      let res;
      try {
        res = await partyCommand(actor, cmd, view.commandRevision);
      } catch (error) {
        if (error?.status === 429 || error?.code === 'RATE_LIMITED') {
          throw Error(phase + '觸發系統頻率限制，已停止以避免警示');
        }
        throw Error(phase + '失敗 · ' + error.message + '；請核對背包與倉庫後再啟動');
      }
      // 已送出的伺服器批量必須等待並確認回應結果；切角／停止／隱藏改於記錄本批結果後中止下一批。
      const direct = Boolean(res.view?.characterId && res.view?.snapshot);
      lastDirect = direct;
      const snapshot = !direct
        ? await read(false)
        : accept(res.view, false);
      return { snapshot, quantitiesBefore, refineTo: res.refineTo || null, direct, response: res };
    };
    const command = async cmd => {
      const { snapshot } = await commandRaw(cmd);
      check();
      return snapshot;
    };
    const totals = { success: 0, broken: 0, reached: 0, attempts: 0 };
    const filters = {
      perItem: opts.mode === 'one',
      includeWorn: Boolean(opts.includeWorn),
      includeBound: Boolean(opts.includeBound),
      includeCards: Boolean(opts.includeCards),
      includeForged: Boolean(opts.includeForged),
    };
    const summaryText = (left = 0) =>
      `成功 ${totals.success}、損壞 ${totals.broken}、達標 ${totals.reached}` + (left > 0 ? `、待處理 ${left} 件` : '') +
      (totals.attempts ? ' · 已精煉 ' + totals.attempts + ' 次' : '') +
      (limits.note ? ' · ' + limits.note + '即停' : '');
    const remainingItems = () => Math.min(
      limits.stopReached ? limits.stopReached - totals.reached : Infinity,
      limits.stopBroken ? limits.stopBroken - totals.broken : Infinity
    );
    const reachedLimit = () => {
      if (remainingItems() > 0) return false;
      const reason = limits.stopBroken && totals.broken >= limits.stopBroken ? '已達損壞上限' : '已達目標件數';
      status('已完成 · ' + reason + '，已停手｜' + summaryText());
      return true;
    };
    try {
      status('正在準備精煉');
      let s = await read();
      if (!opts.skill) {
        if (!refinePack.refineServices?.[map]) throw Error('目前城鎮沒有精煉服務');
        let confirmed = false;
        const continuingTargets = new Map();
        while (true) {
          check();
          const { storage } = await partyApiJson('/api/storage');
          s = await read();
          for (const [uid, spec] of continuingTargets) {
            const item = s.inventory.find(x => x.uid === uid);
            if (!item || refineSpecKey(item) !== spec || !refineFilterMatch(item, filters, refineWornSet(s))) {
              throw Error('待續煉裝備已變動，已停止');
            }
          }
          filters.continuingUids = new Set(continuingTargets.keys());
          // 只為下一次可能停手前的件數備料，不先把整倉同款領出。
          filters.maxItems = remainingItems();
          const batch = supplyPlan(refinePack, storage, s, opts.id, opts.min, opts.max, opts.target, opts.enriched, null, opts.source, filters);
          if (!batch) {
            const reason = supplyDiagnose(refinePack, storage, s, opts.id, opts.min, opts.max, opts.target, opts.enriched, opts.source, filters);
            status(`已完成｜${summaryText()}；${reason}`);
            return;
          }
          // 先以目前背包預檢所有即將處理的規格群組是否會與原版 scope='same' 衝突（避免白領倉）。
          const wornSet = refineWornSet(s);
          if (opts.mode !== 'one') {
            const existing = new Set(batch.existing);
            const conflicts = new Map();
            for (const item of s.inventory) {
              if (existing.has(item) || item.itemId !== opts.id || item.locked || item.broken || item.unidentified ||
                  (!filters.includeWorn && wornSet.has(item.uid)) || (item.refine || 0) >= opts.target) continue;
              const key = refineSpecKey(item);
              if (!conflicts.has(key)) conflicts.set(key, []);
              conflicts.get(key).push(item);
            }
            for (const g of batch.groups) {
              const specConflicts = conflicts.get(g.specKey);
              if (specConflicts) {
                throw Error(`原生批量會額外納入未選裝備（${g.label}）：${formatRefineConflicts(specConflicts, refinePack, wornSet)}；請調整條件、起始範圍或先上鎖`);
              }
            }
          }
          if (!confirmed) {
            const ore = [...batch.needs].map(([id, n]) => refinePack.items.get(id).name + ' ×' + n).join('、');
            const specSummary = batch.groups.map(g => `${g.label} ×${g.items.length}`).join('；');
            const feeNote = batch.picks.length ? '（領倉另計費）' : '';
            const partialNote = batch.partial ? '（依負重與庫存分批自動補料）' : '';
            const method = opts.mode === 'one' ? '逐件' : '批量';
            const sourceLabel = opts.source === 'backpack' ? method+'精煉身上裝備 ' : '循環領取並'+method+'精煉 ';
            if (!confirm(`${sourceLabel}${refinePack.items.get(opts.id).name} 衝到 +${opts.target}。${limitWarning}\n本批共 ${batch.equipment.length} 件（${specSummary}），需 ${ore}、最多 ${batch.price} Zeny${feeNote}${partialNote}。超過安全值可能損壞。繼續？`)) {
              session.stop = true; status('已取消精煉'); return;
            }
            confirmed = true;
          }
          const before = new Set(s.inventory.map(x => x.uid));
          if (batch.picks.length) s = await command({ type: 'storageWithdraw', items: batch.picks });
          const existingUids = new Set(batch.existing.map(x => x.uid));
          const postWorn = refineWornSet(s);
          const fresh = s.inventory.filter(x => x.itemId === opts.id &&
            (existingUids.has(x.uid) || (opts.source !== 'backpack' && !before.has(x.uid))))
            .sort((a, b) => (b.refine || 0) - (a.refine || 0) || a.uid - b.uid);
          if (fresh.length !== batch.equipment.length || fresh.some(x => !refineFilterMatch(x, filters, postWorn)) ||
              fresh.map(x => x.refine || 0).sort((a, b) => a - b).join() !== batch.equipment.map(x => x.refine || 0).sort((a, b) => a - b).join()) {
            throw Error('領取裝備與預覽不符');
          }
          for (const [id, n] of batch.needs) {
            if (s.inventory.filter(x => x.itemId === id).reduce((a, x) => a + x.qty, 0) < n) throw Error('材料尚未入帳');
          }

          const groups = opts.mode === 'one'
            ? fresh.map(item => ({label: refineSpecLabel(item, refinePack), items: [item]}))
            : groupRefineItems(fresh, refinePack);
          if (batch.partial) for (const item of fresh) continuingTargets.set(item.uid, refineSpecKey(item));
          let replenishNeeded = false;
          for (const group of groups) {
            const groupUids = new Set(group.items.map(x => x.uid));
            while (true) {
              check();
              const activeItems = s.inventory.filter(x => groupUids.has(x.uid) && (x.refine || 0) < opts.target)
                .sort((a, b) => (b.refine || 0) - (a.refine || 0) || a.uid - b.uid);
              if (!activeItems.length) break;
              const { anchor, conflicts } = opts.mode === 'one'
                ? {anchor: activeItems[0], conflicts: []}
                : findRefineBatchConflicts(s, activeItems, { ...opts, ...filters });
              if (conflicts.length) {
                throw Error(`原生批量會額外納入未選裝備（${group.label}）：${formatRefineConflicts(conflicts, refinePack, refineWornSet(s))}；已停止該組`);
              }
              const beforeActive = new Map(activeItems.map(x => [x.uid, x.refine || 0]));
              const { snapshot, refineTo } = await commandRaw(supplyRefineCommand(anchor, { ...opts, ...filters, scope: opts.mode || 'same' }, s));
              s = snapshot;

              let left = 0, stepBroken = 0, stepReached = 0, stepSuccess = 0;
              for (const [uid, prevPlus] of beforeActive) {
                const now = s.inventory.find(y => y.uid === uid);
                if (!now) stepBroken++;
                else {
                  const cur = now.refine || 0;
                  if (cur > prevPlus) stepSuccess += cur - prevPlus;
                  if (cur >= opts.target) stepReached++;
                  else left++;
                }
              }
              if (refineTo) {
                if (refineTo.target !== opts.target || (refineTo.itemId != null && refineTo.itemId !== opts.id) ||
                    (refineTo.pieces != null && refineTo.pieces !== beforeActive.size) ||
                    !['done','cap','material','zeny','broke','error'].includes(refineTo.stop) ||
                    ![refineTo.attempts,refineTo.success,refineTo.broken,refineTo.reached,refineTo.left]
                      .every(n => Number.isSafeInteger(n) && n >= 0) ||
                    refineTo.success + refineTo.broken > refineTo.attempts || refineTo.broken !== stepBroken ||
                    refineTo.reached !== stepReached || refineTo.left !== left) {
                  throw Error('原版精煉回報與裝備結果不符，請核對本批裝備');
                }
                totals.attempts += refineTo.attempts || 0;
                totals.success += refineTo.success ?? stepSuccess;
                totals.broken += refineTo.broken ?? stepBroken;
                totals.reached += refineTo.reached ?? stepReached;
                if (Number.isInteger(refineTo.left)) left = refineTo.left;
              } else {
                if (stepBroken) throw Error('缺少原版損壞回報，請核對本批裝備');
                totals.success += stepSuccess;
                totals.broken += stepBroken;
                totals.reached += stepReached;
              }
              for (const uid of continuingTargets.keys()) {
                const item = s.inventory.find(x => x.uid === uid);
                if (!item || (item.refine || 0) >= opts.target) continuingTargets.delete(uid);
              }
              status((opts.mode === 'one' ? '逐件精煉' : '批量精煉') + '｜' + summaryText(left));
              check();
              if (refineTo?.stop === 'error') throw Error(refineTo.reason || '精煉未完成');
              if (reachedLimit()) return;

              if (refineTo?.stop === 'cap') {
                if (stepSuccess + stepBroken === 0) throw Error('批量上限回報未確認進度，已停止');
                check();
                continue;
              }
              if (refineTo?.stop === 'material') {
                if (opts.source === 'backpack' && batch.partial && left > 0) {
                  if (!stepSuccess && !stepBroken && beforeActive.size === left) {
                    throw Error('補料後仍未確認精煉進度，已停止以免重複領取');
                  }
                  check();
                  replenishNeeded = true;
                  break;
                }
                throw Error(`材料不足（${refineTo.reason || '礦石已用完'}）`);
              }
              if (refineTo?.stop === 'zeny') throw Error(`Zeny 不足（${refineTo.reason || '費用不足'}）`);
              if (refineTo?.stop === 'broke') throw Error('裝備損壞並依規則停止');
              if (left > 0) throw Error('精煉結果不明或部分完成，請核對費用、材料與裝備資格');
              check();
              break;
            }
            if (replenishNeeded) break;
          }
        }
      }
      const selected = new Set(opts.uids);
      if (opts.keepOne) {
        for (const item of s.inventory) {
          if (!selected.has(item.uid) || item.broken) continue;
          const spec = refineSpecKey(item);
          survivingSpecs.set(item.uid, spec);
          survivorsPerSpec.set(spec, (survivorsPerSpec.get(spec) || 0) + 1);
        }
        if (survivingSpecs.size !== selected.size) throw Error('選取武器已變動，請重新確認');
      }
      const queue = [...selected].filter(uid => !isLastSurvivor(uid) && (opts.singleUid == null || opts.singleUid === uid));
      if (!queue.length) { status('已完成 · 同規格僅剩最後 1 件，已保留'); return; }
      const reserveNote = opts.keepOne ? '同規格武器一起精練，剩最後 1 件時停手。' : '';
      const smithDesc = opts.repeat
        ? `神工匠平均輪流精煉 ${queue.length} 件武器衝到 +${opts.target}`
        : `神工匠精煉 ${queue.length} 件武器（各 +1 次即停）`;
      if (!confirm(reserveNote + smithDesc + '，失敗可能損壞裝備與插卡。' + limitWarning + '繼續？')) {
        session.stop = true; status('已取消精煉'); return;
      }
      const finished = new Set();
      const restockAll = async (priorityOre = null) => {
        if (!opts.restock) return;
        let nextQueue = queue;
        if (opts.repeat && queue.length > remainingItems()) {
          const levels = new Map(s.inventory.map(item=>[item.uid,item.refine || 0]));
          nextQueue = [...queue].sort((a,b)=>(levels.get(a) ?? -1)-(levels.get(b) ?? -1));
        }
        nextQueue = nextQueue.slice(0, remainingItems());
        const missing = skillRestockNeeds(refinePack, s, nextQueue, finished, opts);
        if (!missing.size) return;
        const { storage } = await partyApiJson('/api/storage');
        s = await read();
        const plan = skillRestockPlan(refinePack, storage, s, nextQueue, finished, opts, priorityOre);
        if (plan?.picks.length) s = await command({ type: 'storageWithdraw', items: plan.picks });
      };
      await restockAll();
      while (queue.length) {
        let pickIndex = 0;
        if (opts.repeat && queue.length > 1) {
          const byUid = new Map(s.inventory.map(item => [item.uid, item]));
          let minRefine = Infinity;
          for (let i = 0; i < queue.length; i++) {
            const candidate = byUid.get(queue[i]);
            const lv = candidate ? (candidate.refine || 0) : -1;
            if (lv < minRefine) { minRefine = lv; pickIndex = i; }
          }
        }
        const [uid] = queue.splice(pickIndex, 1), item = s.inventory.find(x => x.uid === uid);
        if (finished.has(uid)) continue;
        if (!item) throw Error('背包已找不到選取的武器，請重新開啟武器清單');
        if (item.locked || item.broken || item.unidentified) throw Error('選取武器已鎖定、損壞或未鑑定，請重新確認');
        const level = item.refine || 0, ability = s.character.skills?.WS_WEAPONREFINE || 0;
        if (level >= opts.target || level >= ability) continue;
        const def = refinePack.items.get(item.itemId), ore = refineSteps(refinePack, item.itemId)[level]?.material;
        if (def?.weaponType == null || !ore) throw Error('技能或材料規則不足');
        const qty = () => s.inventory.filter(x => x.itemId === ore).reduce((n, x) => n + x.qty, 0);
        if (!qty() && opts.restock) {
          const { storage } = await partyApiJson('/api/storage'); s = await read();
          const plan = skillRestockPlan(refinePack, storage, s, [uid, ...queue].slice(0, remainingItems()), finished, opts, ore);
          if (plan?.picks.length) s = await command({ type: 'storageWithdraw', items: plan.picks });
        }
        if (!qty()) throw Error('精煉材料不足');
        const expectedSpec = refineSpecKey(item);
        const readyItem = s.inventory.find(x => x.uid === uid);
        if (!readyItem || readyItem.locked || readyItem.broken || readyItem.unidentified ||
            (readyItem.refine || 0) !== level || refineSpecKey(readyItem) !== expectedSpec) {
          throw Error('補料後武器規格或精煉值已變動，請重新確認');
        }
        const receipt = await commandRaw({ type: 'refine', uid, skill: true });
        const before = receipt.quantitiesBefore.get(ore) || 0;
        s = receipt.snapshot;
        let outcome = classifySkillRefine(s, uid, expectedSpec, level, ore, before, receipt.direct);
        for (let attempt = 0; outcome === 'unknown' && attempt < 3; attempt++) {
          check();
          await sleep(150);
          check();
          s = await read();
          outcome = classifySkillRefine(s, uid, expectedSpec, level, ore, before, false);
        }
        const result = s.inventory.find(x => x.uid === uid);
        if (outcome !== 'unknown') totals.attempts++;
        if (outcome === 'success') {
          totals.success++;
          if (result.refine >= opts.target) totals.reached++;
          else if (opts.repeat) queue.push(uid);
        } else {
          if (outcome === 'unknown') throw Error('精煉結果不明 · 未能確認指令回應、目標 UID 與材料消耗，已停止且不重送');
          finished.add(uid);
          if (outcome === 'broken') {
            totals.broken++;
            if (opts.keepOne) {
              const spec = survivingSpecs.get(uid);
              survivingSpecs.delete(uid);
              survivorsPerSpec.set(spec, survivorsPerSpec.get(spec) - 1);
              // 已達標或本輪已敲過且仍在背包的武器，也算倖存件。
              for (let i = queue.length - 1; i >= 0; i--) {
                if (isLastSurvivor(queue[i])) queue.splice(i, 1);
              }
            }
          }
        }
        check();
        if (reachedLimit()) return;
        if (outcome !== 'success' && !opts.keepGoing) throw Error('武器精煉失敗');
        status('神工匠 +' + opts.target + '｜' + summaryText(queue.length));
      }
      const lastCount = [...survivorsPerSpec.values()].filter(count => count === 1).length;
      status('已完成 · ' + (lastCount ? '保留最後武器 ' + lastCount + ' 件' : '所選武器已處理完畢') + ' · ' + summaryText());
    } catch (error) {
      session.stop = true;
      status('已停止 · '+error.message+' · '+summaryText());
      throw error;
    } finally {
      document.removeEventListener('visibilitychange', halt);
      if (typeof window !== 'undefined') window.removeEventListener('pagehide', leave);
      supplySession = null;
      if (refineProgress?.actor === actor && !session.stop) {
        const message = refineProgress.message.replace(/^背景續煉中 · /,'');
        refineProgress.message = message.startsWith('已完成') ? message : '已完成 · '+message;
      }
      if (typeof document.querySelector === 'function') syncRefineProgress();
    }
  }

  function beginSupplyRun(context, options, status) {
    if (!context || hasActiveOperation()) throw Error('其他操作進行中');
    if (!options.background) return supplyRun(context, options, status);
    // The background promise owns the work. Its completion never retains a detached panel.
    void supplyRun(context, options, null).catch(error => {
      if (typeof log === 'function') log('refine', '背景精煉已停止', error.message);
    });
  }

  function classifySkillRefine(snapshot, uid, spec, level, ore, before, direct) {
    const current = snapshot.inventory.find(item => item.uid === uid);
    const quantity = snapshot.inventory.filter(item => item.itemId === ore).reduce((sum,item) => sum + item.qty,0);
    if (current && refineSpecKey(current) !== spec) return 'unknown';
    if (current && current.refine === level + 1) return 'success';
    // A successful command's complete snapshot and consumed ore identify a destroyed UID.
    // Later generic reads cannot prove where a missing item went.
    if (!current && direct && quantity < before) return 'broken';
    if (current && (current.refine || 0) <= level && quantity < before) return 'failed';
    return 'unknown';
  }
