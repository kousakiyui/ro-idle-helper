  let refinePack = null, supplySession = null;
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
    function fit(incoming, allEquipment, needs, price) {
      if (incoming.some(x => !Number.isSafeInteger(x.sid) || x.sid <= 0)) return null;
      const picks = incoming.map(x => ({ sid: x.sid, qty: 1 }));
      let units = Math.round(s.weight * 10) + incoming.length * weight(id), slots = inv.length + incoming.length;
      const stacks = new Set(inv.map(x => JSON.stringify([x.itemId, !!x.locked, !!x.bound, x.expiresWallMs ?? 0])));
      for (const [ore, count] of needs) {
        let left = count - inv.filter(x => x.itemId === ore).reduce((n, x) => n + x.qty, 0);
        for (const x of rows) {
          if (left <= 0) break;
          if (x.itemId !== ore || x.locked || !Number.isSafeInteger(x.sid) || x.sid <= 0 || !Number.isSafeInteger(x.qty) || x.qty <= 0) continue;
          const qty = Math.min(left, x.qty), key = JSON.stringify([ore, false, !!x.bound, x.expiresWallMs ?? 0]);
          picks.push({ sid: x.sid, qty });
          if (!stacks.has(key)) { stacks.add(key); slots++; }
          units += qty * weight(ore); left -= qty;
        }
        if (left > 0) return null;
      }
      if (picks.length && !hasStorageFee) return null;
      if (!(units < s.derived?.weightMax * 9) || slots > 100 || !(price + (picks.length ? fee : 0) <= s.character.zeny) || picks.length > 100) return null;
      const groups = groupRefineItems(allEquipment, pack);
      return { equipment: allEquipment, incoming, existing: allEquipment.filter(x => !incoming.includes(x)), groups, needs, price, picks };
    }
    if (skillOre) return fit([], [], new Map([[skillOre, 1]]), 0);

    const existing = inv.filter(x => x.itemId === id && refineFilterMatch(x, filters, wornSet) &&
      (x.refine || 0) >= min && (x.refine || 0) <= max && (x.refine || 0) < target)
      .sort((a, b) => (b.refine || 0) - (a.refine || 0) || a.uid - b.uid);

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
      if (best) return best;
      const firstGroup = specGroups[0];
      for (let k = firstGroup.items.length - 1; k >= 1; k--) {
        const partNeeds = new Map();
        let partPrice = 0;
        for (let idx = 0; idx < k; idx++) partPrice = addCost(firstGroup.items[idx], partNeeds, partPrice);
        const partialBatch = fit([], firstGroup.items, partNeeds, partPrice);
        if (partialBatch) return { ...partialBatch, partial: true };
      }
      // 單件多階一次裝不下時，退回至少先領 1 階材料（讓原版 refineTo 先煉完這階再續領）。
      const lead = firstGroup.items[0];
      const stepIdx = lead.refine || 0;
      const normal = steps[stepIdx], step = enriched && normal?.rate < 100 && normal.enriched ? normal.enriched : normal;
      if (Number.isInteger(step?.material) && Number.isFinite(step.price ?? normal?.price)) {
        const oneStep = fit([], firstGroup.items, new Map([[step.material, 1]]), step.price ?? normal.price);
        if (oneStep) return { ...oneStep, partial: true };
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
      const nextNeeds = new Map(needs);
      const nextPrice = addCost(x, nextNeeds, price);
      const nextIncoming = [...incoming, x];
      const batch = fit(nextIncoming, [...existing, ...nextIncoming], nextNeeds, nextPrice);
      if (!batch) break;
      best = batch; incoming.push(x); needs = nextNeeds; price = nextPrice;
    }
    return best;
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
  async function supplyRun(ctx, opts, status) {
    if (!ctx || hasActiveOperation()) throw Error('其他操作進行中');
    const actor = Number(state.activeCharId), epoch = refineIdentityEpoch, map = ctx.s.mapId, name = ctx.s.character.name;
    const session = { stop: false };
    supplySession = session;
    const halt = () => { if (document.hidden) session.stop = true; };
    document.addEventListener('visibilitychange', halt);
    let view, sentAt = -Infinity;
    const check = () => {
      if (!actor || session.stop || document.hidden || !ctx.host.isConnected || epoch !== refineIdentityEpoch || actor !== Number(state.activeCharId)) throw Error('角色、頁面已切換或已停止');
    };
    const accept = (v, enforceActive = true) => {
      if (enforceActive) check();
      if (+v?.characterId !== actor || v.snapshot?.character?.name !== name || v.snapshot.mapId !== map || !Number.isSafeInteger(v.commandRevision)) throw Error('無法核對角色與地圖');
      view = v; return v.snapshot;
    };
    const read = async (enforceActive = true) => accept(await partyApiJson('/api/characters/' + actor + '?deferCatchup=1'), enforceActive);
    const commandRaw = async cmd => {
      await sleep(Math.max(0, 1000 - performance.now() + sentAt));
      check();
      sentAt = performance.now();
      const phase = cmd.type === 'storageWithdraw' ? '領倉' : '精煉';
      status('正在' + phase + '…');
      let res;
      try {
        res = await partyCommand(actor, cmd, view.commandRevision);
      } catch (error) {
        throw Error(phase + '失敗 · ' + error.message + '；請核對背包與倉庫後再啟動');
      }
      // 已送出的伺服器批量必須等待並確認回應結果；切角／停止／隱藏改於記錄本批結果後中止下一批。
      const snapshot = (!res.view?.characterId || !res.view?.snapshot)
        ? await read(false)
        : accept(res.view, false);
      return { snapshot, refineTo: res.refineTo || null };
    };
    const command = async cmd => {
      const { snapshot } = await commandRaw(cmd);
      check();
      return snapshot;
    };
    let count = 0;
    const totals = { success: 0, broken: 0, reached: 0, attempts: 0 };
    const filters = {
      includeWorn: Boolean(opts.includeWorn),
      includeBound: Boolean(opts.includeBound),
      includeCards: Boolean(opts.includeCards),
      includeForged: Boolean(opts.includeForged),
    };
    const summaryText = (left = 0) =>
      `成功 ${totals.success}、損壞 ${totals.broken}、達標 ${totals.reached}` + (left > 0 ? `、剩餘 ${left} 件` : '');
    try {
      let s = await read();
      if (!opts.skill) {
        if (!refinePack.refineServices?.[map]) throw Error('目前城鎮沒有精煉服務');
        let confirmed = false;
        while (true) {
          check();
          const { storage } = await partyApiJson('/api/storage');
          s = await read();
          const batch = supplyPlan(refinePack, storage, s, opts.id, opts.min, opts.max, opts.target, opts.enriched, null, opts.source, filters);
          if (!batch) {
            const reason = supplyDiagnose(refinePack, storage, s, opts.id, opts.min, opts.max, opts.target, opts.enriched, opts.source, filters);
            status(`已完成｜${summaryText()}；${reason}`);
            return;
          }
          // 先以目前背包預檢所有即將處理的規格群組是否會與原版 scope='same' 衝突（避免白領倉）。
          const wornSet = refineWornSet(s);
          for (const g of batch.groups) {
            const existingInGroup = g.items.filter(x => batch.existing.includes(x));
            const existingUids = new Set(existingInGroup.map(x => x.uid));
            const specConflicts = (s.inventory || []).filter(x =>
              refineSpecKey(x) === g.specKey &&
              (filters.includeWorn || !wornSet.has(x.uid)) &&
              !x.locked && !x.broken && !x.unidentified &&
              (x.refine || 0) < opts.target &&
              !existingUids.has(x.uid)
            );
            if (specConflicts.length) {
              throw Error(`原生批量會額外納入未選裝備（${g.label}）：${formatRefineConflicts(specConflicts, refinePack, wornSet)}；請調整條件、起始範圍或先上鎖`);
            }
          }
          if (!confirmed) {
            const ore = [...batch.needs].map(([id, n]) => refinePack.items.get(id).name + ' ×' + n).join('、');
            const specSummary = batch.groups.map(g => `${g.label} ×${g.items.length}`).join('；');
            const feeNote = batch.picks.length ? '（領倉另計費）' : '';
            const partialNote = batch.partial ? '（依負重與庫存分批自動補料）' : '';
            const sourceLabel = opts.source === 'backpack' ? '批量精煉身上裝備 ' : '循環領取並批量精煉 ';
            if (!confirm(`${sourceLabel}${refinePack.items.get(opts.id).name} 衝到 +${opts.target}。\n本批共 ${batch.equipment.length} 件（${specSummary}），需 ${ore}、最多 ${batch.price} Zeny${feeNote}${partialNote}。超過安全值可能損壞。繼續？`)) return;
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

          const groups = groupRefineItems(fresh, refinePack);
          for (const group of groups) {
            const groupUids = new Set(group.items.map(x => x.uid));
            while (true) {
              check();
              const activeItems = s.inventory.filter(x => groupUids.has(x.uid) && (x.refine || 0) < opts.target)
                .sort((a, b) => (b.refine || 0) - (a.refine || 0) || a.uid - b.uid);
              if (!activeItems.length) break;
              const { anchor, conflicts } = findRefineBatchConflicts(s, activeItems, { ...opts, ...filters });
              if (conflicts.length) {
                throw Error(`原生批量會額外納入未選裝備（${group.label}）：${formatRefineConflicts(conflicts, refinePack, refineWornSet(s))}；已停止該組`);
              }
              const beforeActive = new Map(activeItems.map(x => [x.uid, x.refine || 0]));
              const { snapshot, refineTo } = await commandRaw(supplyRefineCommand(anchor, { ...opts, ...filters, scope: 'same' }, s));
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
                totals.attempts += refineTo.attempts || 0;
                totals.success += refineTo.success ?? stepSuccess;
                totals.broken += refineTo.broken ?? stepBroken;
                totals.reached += refineTo.reached ?? stepReached;
                if (Number.isInteger(refineTo.left)) left = refineTo.left;
              } else {
                totals.success += stepSuccess;
                totals.broken += stepBroken;
                totals.reached += stepReached;
              }
              count += stepReached + stepBroken;
              status(`批量精煉｜${summaryText(left)}`);

              if (refineTo?.stop === 'cap') {
                check();
                continue;
              }
              if (refineTo?.stop === 'material') {
                if (opts.source === 'backpack' && batch.partial && left > 0) {
                  check();
                  break;
                }
                throw Error(`材料不足（${refineTo.reason || '礦石已用完'}）｜${summaryText(left)}`);
              }
              if (refineTo?.stop === 'zeny') throw Error(`Zeny 不足（${refineTo.reason || '費用不足'}）｜${summaryText(left)}`);
              if (refineTo?.stop === 'broke') throw Error(`裝備損壞並依規則停止｜${summaryText(left)}`);
              if (refineTo?.stop === 'error') throw Error(`${refineTo.reason || '精煉未完成'}｜${summaryText(left)}`);
              if (left > 0) throw Error(`精煉結果不明或部分完成｜${summaryText(left)}，請核對費用、材料與裝備資格`);
              check();
              break;
            }
          }
        }
      }
      if (!confirm('神工匠精煉 ' + opts.uids.length + ' 件武器，失敗可能損壞裝備與插卡。繼續？')) return;
      const queue = [...opts.uids];
      while (queue.length) {
        const uid = queue.shift(), item = s.inventory.find(x => x.uid === uid);
        if (!item || item.locked || item.broken || item.unidentified) throw Error('選取武器已變動');
        const level = item.refine || 0, ability = s.character.skills?.WS_WEAPONREFINE || 0;
        if (level >= opts.target || level >= ability) continue;
        const def = refinePack.items.get(item.itemId), ore = refineSteps(refinePack, item.itemId)[level]?.material;
        if (def?.weaponType == null || !ore || !(s.character.sp >= 5)) throw Error('技能、SP 或材料規則不足');
        const qty = () => s.inventory.filter(x => x.itemId === ore).reduce((n, x) => n + x.qty, 0);
        if (!qty() && opts.restock) {
          const { storage } = await partyApiJson('/api/storage'); s = await read();
          const plan = supplyPlan(refinePack, storage, s, item.itemId, 0, 0, 1, false, ore);
          if (plan?.picks.length) s = await command({ type: 'storageWithdraw', items: plan.picks });
        }
        if (!qty()) throw Error('精煉材料不足');
        const before = qty(), sp = s.character.sp;
        s = await command({ type: 'refine', uid, skill: true });
        const result = s.inventory.find(x => x.uid === uid);
        if (result && result.refine === level + 1) {
          if (opts.repeat && result.refine < opts.target) queue.push(uid);
        } else {
          if (!(qty() < before && s.character.sp <= sp - 5) || (result && (result.refine || 0) > level)) throw Error('精煉結果不明');
          if (!opts.keepGoing) throw Error('武器精煉失敗');
        }
        status('已處理 ' + (++count) + ' 次');
      }
    } finally {
      document.removeEventListener('visibilitychange', halt);
      supplySession = null;
    }
  }
