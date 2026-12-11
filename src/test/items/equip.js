  let equipEngine, equipLoading = false, equipBusy = false;
  const equipSelector = '[data-roi-equip]';
  function equipPlans(s, uid) {
    if (!s?.equipment || s.activity === 'dead' || !Array.isArray(s.inventory)) return [];
    const stack = s.inventory.find(it => it.uid === uid);
    if (!stack || stack.broken || stack.unidentified || PACK_ITEMS_MAP?.get(stack.itemId)?.category !== 'equipment') return [];
    const worn = Object.keys(s.equipment).find(slot => s.equipment[slot] === uid);
    if (worn) return [{cmd:{type:'unequip',slot:worn},slot:worn,replaced:[]}];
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
    if (bag && !equipEngine && !equipLoading) {
      // 只載入已核對匯出介面的原生模組；改版時停用，避免誤判。
      const link = document.querySelector('link[rel="modulepreload"][href="/assets/pet-CIHikMQy.js"]');
      if (link) {
        equipLoading = true;
        Promise.all([import(link.href),loadLootPack()]).then(([module]) => {
          if (typeof module.ga === 'function' && module.ma) equipEngine = module;
          readFiberForUi(refreshEquipButtons);
        }).catch(error => log('equip','無法載入裝備規則',error.message));
      }
    }
    if (bag && equipEngine && state.activeCharId && bag.s.character.name === state.activeCharName) {
      for (const {uid,row,st} of bag.rows) {
        if (!st) continue;
        const plans = equipPlans(bag.s,uid);
        if (!plans.length) continue;
        const host = bag.modern ? row : row.cells[0];
        if (!host) continue;
        const signature = JSON.stringify([refineIdentityEpoch,uid,plans]);
        let bar = host.querySelector(':scope > [data-roi-equip]');
        if (bar?.dataset.roiEquip !== signature) {
          bar?.remove();
          bar = document.createElement('span');
          bar.dataset.roiEquip = signature;
          const epoch = refineIdentityEpoch, actor = state.activeCharId;
          const isCurrent = () => bar.isConnected && state.quickEquip && !document.hidden && epoch === refineIdentityEpoch && actor === state.activeCharId &&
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
              const current = await partyApiJson('/api/characters/'+actor+'?deferCatchup=1');
              if (!isCurrent() || +current.characterId !== actor || !Number.isSafeInteger(current.commandRevision) ||
                  current.snapshot?.inventory?.find(it=>it.uid===uid)?.itemId !== st.itemId ||
                  !equipPlans(current.snapshot,uid).some(p=>JSON.stringify(p)===JSON.stringify(plan))) return;
              let revision = current.commandRevision;
              if (plan.clear) {
                const removed = await partyCommand(actor,{type:'unequip',slot:plan.clear},revision);
                const view = removed.view;
                if (!isCurrent() || +view?.characterId !== actor || !Number.isSafeInteger(view.commandRevision) ||
                    !equipPlans(view.snapshot,uid).some(p=>p.slot===plan.slot && !p.replaced.length)) throw Error('請核對已卸下的飾品與空位');
                revision = view.commandRevision;
              }
              await partyCommand(actor,plan.cmd,revision);
            } catch (error) { if (epoch === refineIdentityEpoch) alert('快速穿脫已停止，請核對背包。'+error.message); }
            finally { equipBusy = false; readFiberForUi(refreshEquipButtons); }
          };
          const verb = plans[0].cmd.type === 'equip' ? '裝備' : '卸下';
          add(verb, () => {
            if (bar.children.length > 1) { while (bar.children.length > 1) bar.lastChild.remove(); return; }
            const p = plans[0];
            if (plans.length === 1 && !p.replaced.some(id=>id !== bag.s.equipment[p.slot])) { void execute(p); return; }
            for (const choice of plans) {
              const names = choice.replaced.map(id=>PACK_ITEMS_MAP.get(bag.s.inventory.find(it=>it.uid===id)?.itemId)?.name || '#'+id);
              add((equipEngine.ma[choice.slot] || choice.slot)+(names.length?'・換下 '+names.join('、'): '・空位'),()=>void execute(choice));
            }
          });
          host.prepend(bar);
        }
        active.add(bar);
      }
    }
    for (const bar of document.querySelectorAll(equipSelector)) if (!active.has(bar)) bar.remove();
  }
