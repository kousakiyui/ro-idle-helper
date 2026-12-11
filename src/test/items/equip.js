  let equipEngine, equipLoading = false, equipRetryAt = 0, equipBusy = false;
  const equipSelector = '[data-roi-equip]';
  let confirmedEquip = null;
  function effectiveEquipment(native) {
    if (!confirmedEquip || (state.activeCharId && confirmedEquip.actor !== state.activeCharId) || confirmedEquip.epoch !== refineIdentityEpoch) {
      confirmedEquip = null;
      return native;
    }
    const equipment = {...native};
    for (const [slot, change] of confirmedEquip.slots) {
      if (native[slot] !== change.before) confirmedEquip.slots.delete(slot);
      else if (change.after == null) delete equipment[slot];
      else equipment[slot] = change.after;
    }
    if (!confirmedEquip.slots.size) confirmedEquip = null;
    return equipment;
  }
  function equipPlans(s, uid, rowDef) {
    if (!s?.equipment || s.activity === 'dead' || !Array.isArray(s.inventory)) return [];
    const stack = s.inventory.find(it => it.uid === uid);
    if (!stack || stack.broken || stack.unidentified) return [];
    const def = rowDef || PACK_ITEMS_MAP?.get(stack.itemId);
    const worn = Object.keys(s.equipment).find(slot => s.equipment[slot] === uid);
    if (worn) return [{cmd:{type:'unequip',slot:worn},slot:worn,replaced:[]}];
    if (def?.category !== 'equipment') return [];
    if (!equipEngine) {
      // 使用道具列本身的職業、等級與部位資料；複合換裝交由原生規則。
      const slot = def.slots?.[0];
      if (!['armor','garment','shoes'].includes(slot) || def.slots.length !== 1 ||
          !Number.isFinite(s.character.baseLv) || !Number.isFinite(def.equipLevel) ||
          s.character.baseLv < def.equipLevel || !(def.jobs === 'all' || Array.isArray(def.jobs) && def.jobs.includes(s.character.job))) return [];
      return [{cmd:{type:'equip',uid},slot,replaced:s.equipment[slot] ? [s.equipment[slot]] : []}];
    }
    const plans = [];
    for (const hand of [undefined, 'left']) {
      const result = equipEngine.ga(s.character,s.inventory,{...s.equipment},uid,hand);
      if (result.ok) plans.push({cmd:{type:'equip',uid,...(hand ? {hand} : {})},slot:result.slot,replaced:result.replaced});
    }
    const normal = plans[0];
    if (normal?.slot === 'accessory1' && s.equipment.accessory1 && s.equipment.accessory2) {
      plans.push({cmd:normal.cmd,slot:'accessory2',replaced:[s.equipment.accessory2],clear:'accessory2'});
    }
    return plans;
  }
  function refreshEquipButtons() {
    const active = new Set();
    const bag = state.quickEquip && !document.hidden && document.querySelector('input[aria-label="搜尋物品"]') && readBackpackContext();
    if (bag && (!equipEngine || !PACK_ITEMS_MAP) && !equipLoading && Date.now() >= equipRetryAt) {
      // 只載入已核對匯出介面的原生模組；改版時停用，避免誤判。
      const link = document.querySelector('link[rel="modulepreload"][href="/assets/pet-CIHikMQy.js"]');
      if (link) {
        equipLoading = true;
        equipRetryAt = Date.now() + 5000;
        Promise.allSettled([import(link.href),Promise.resolve().then(loadLootPack)]).then(([result]) => {
          const module = result.value || {};
          if (typeof module.ga === 'function' && module.ma) equipEngine = module;
          readFiberForUi(refreshEquipButtons);
        }).finally(() => { equipLoading = false; });
      }
    }
    const bagActor = bag && (snapshotCharacterId(bag.s) ||
      (bag.s.character.name === state.activeCharName && state.activeCharId));
    if (bag && bagActor && (!state.activeCharId || state.activeCharId === bagActor)) {
      const snapshot = {...bag.s, equipment:effectiveEquipment(bag.s.equipment || {})};
      for (const {uid,row,st,def} of bag.rows) {
        if (!st) continue;
        const plans = equipPlans(snapshot,uid,def);
        if (!plans.length) continue;
        const host = bag.modern ? row : row.cells[0];
        if (!host) continue;
        const signature = JSON.stringify([refineIdentityEpoch,bagActor,uid,plans]);
        let bar = host.querySelector(':scope > [data-roi-equip]');
        if (bar?.dataset.roiEquip !== signature) {
          bar?.remove();
          bar = document.createElement('span');
          bar.dataset.roiEquip = signature;
          const epoch = refineIdentityEpoch, actor = bagActor;
          const isCurrent = () => bar.isConnected && state.quickEquip && !document.hidden && epoch === refineIdentityEpoch && (!state.activeCharId || actor === state.activeCharId) &&
            String(getReactFiber(row)?.key) === String(uid);
          const add = (label,fn) => {
            const b = element('span',label);
            b.setAttribute('role','button'); b.tabIndex = 0;
            b.className = 'roi-btn roi-btn-sm';
            b.onkeydown = e => {
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); if (!e.repeat) b.click(); }
            };
            b.onclick = e => { e.stopPropagation(); e.preventDefault(); if (isCurrent() && !hasActiveOperation()) fn(); };
            bar.append(b);
          };
          const execute = async plan => {
            equipBusy = true;
            try {
              const read = () => partyApiJson('/api/characters/'+actor+'?deferCatchup=1');
              const remember = view => {
                if (epoch !== refineIdentityEpoch || (state.activeCharId && actor !== state.activeCharId) || +view?.characterId !== actor ||
                    !view.snapshot?.equipment || !Array.isArray(view.snapshot.inventory)) return false;
                const native = readFiberForUi(() => readBackpackContext(true))?.s;
                if (!native?.equipment || native.character.name !== bag.s.character.name) return false;
                const slots = new Map();
                const after = view.snapshot.equipment;
                for (const slot of new Set([...Object.keys(native.equipment),...Object.keys(after)])) {
                  if (native.equipment[slot] !== after[slot]) slots.set(slot,{before:native.equipment[slot],after:after[slot]});
                }
                confirmedEquip = {actor,epoch,slots};
                return true;
              };
              const current = await read();
              if (!isCurrent() || !remember(current) || !Number.isSafeInteger(current.commandRevision) ||
                  current.snapshot.inventory.find(it=>it.uid===uid)?.itemId !== st.itemId ||
                  !equipPlans(current.snapshot,uid,def).some(p=>JSON.stringify(p)===JSON.stringify(plan))) return;
              let revision = current.commandRevision;
              if (plan.clear) {
                const removed = await partyCommand(actor,{type:'unequip',slot:plan.clear},revision);
                const view = removed.view;
                remember(view);
                if (!isCurrent() || +view?.characterId !== actor || !Number.isSafeInteger(view.commandRevision) ||
                    !equipPlans(view.snapshot,uid,def).some(p=>p.slot===plan.slot && !p.replaced.length)) throw Error('請核對已卸下的飾品與空位');
                revision = view.commandRevision;
              }
              const result = await partyCommand(actor,plan.cmd,revision);
              if (!remember(result?.view) && epoch === refineIdentityEpoch && actor === state.activeCharId) {
                if (!remember(await read())) throw Error('尚未取得最新穿戴狀態');
              }
            } catch (error) { if (epoch === refineIdentityEpoch) alert('快速穿脫已停止，請核對背包。'+error.message); }
            finally { equipBusy = false; readFiberForUi(refreshEquipButtons); }
          };
          const verb = plans[0].cmd.type === 'equip' ? '裝備' : '卸下';
          add(verb, () => {
            if (bar.children.length > 1) { while (bar.children.length > 1) bar.lastChild.remove(); return; }
            const p = plans[0];
            if (plans.length === 1 && !p.replaced.some(id=>id !== snapshot.equipment[p.slot])) { void execute(p); return; }
            for (const choice of plans) {
              const names = choice.replaced.map(id=>PACK_ITEMS_MAP.get(bag.s.inventory.find(it=>it.uid===id)?.itemId)?.name || '#'+id);
              add((equipEngine?.ma[choice.slot] || choice.slot)+(names.length?'・換下 '+names.join('、'): '・空位'),()=>void execute(choice));
            }
          });
          host.prepend(bar);
        }
        active.add(bar);
      }
    }
    for (const bar of document.querySelectorAll(equipSelector)) if (!active.has(bar)) bar.remove();
  }
