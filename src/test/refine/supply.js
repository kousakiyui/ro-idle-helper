  let refinePack = null, supplySession = null;
  const plainRefineItem = x => !x.locked && !x.bound && !x.broken && !x.unidentified && !x.forged && !x.cards?.some(Boolean);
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
  function supplyPlan(pack, storage, s, id, min, max, target, enriched, skillOre = null, source = 'warehouse') {
    const rows = storage.items;
    if (!Number.isFinite(s.weight) || s.weight < 0 || !(s.derived?.weightMax > 0) || s.activity === 'dead') throw Error('無法核對負重或活動狀態');
    const fee = storage.fees?.[s.mapId];
    const hasStorageFee = Number.isFinite(fee) && fee >= 0;
    if (source !== 'backpack' && !hasStorageFee) throw Error('目前地圖無法領倉');
    const inv = s.inventory, steps = refineSteps(pack,id);
    const equipmentSource = source === 'backpack' ? inv : rows;
    const candidates = equipmentSource.filter(x => x.itemId === id && plainRefineItem(x) &&
      (x.refine || 0) >= min && (x.refine || 0) <= max && (x.refine || 0) < target)
      .sort((a,b) => (b.refine || 0) - (a.refine || 0) || (a.sid ?? a.uid ?? 0) - (b.sid ?? b.uid ?? 0));
    const weight = item => {
      const w = pack.items.get(item)?.weight;
      if (!Number.isFinite(w) || w < 0) throw Error('缺少物品重量');
      return Math.round(w*10);
    };
    function fit(equipment, needs, price) {
      const incoming = source === 'backpack' ? [] : equipment;
      if (incoming.some(x => !Number.isSafeInteger(x.sid) || x.sid <= 0)) return null;
      const picks = incoming.map(x => ({sid:x.sid,qty:1}));
      let units = Math.round(s.weight*10) + incoming.length*weight(id), slots = inv.length + incoming.length;
      const stacks = new Set(inv.map(x => JSON.stringify([x.itemId,!!x.locked,!!x.bound,x.expiresWallMs ?? 0])));
      for (const [ore,count] of needs) {
        let left = count - inv.filter(x => x.itemId === ore).reduce((n,x)=>n+x.qty,0);
        for (const x of rows) {
          if (left <= 0) break;
          if (x.itemId !== ore || x.locked || !Number.isSafeInteger(x.sid) || x.sid <= 0 || !Number.isSafeInteger(x.qty) || x.qty <= 0) continue;
          const qty = Math.min(left,x.qty), key = JSON.stringify([ore,false,!!x.bound,x.expiresWallMs ?? 0]);
          picks.push({sid:x.sid,qty});
          if (!stacks.has(key)) { stacks.add(key); slots++; }
          units += qty*weight(ore); left -= qty;
        }
        if (left > 0) return null;
      }
      if (picks.length && !hasStorageFee) return null;
      if (!(units < s.derived?.weightMax*9) || slots > 100 || !(price+(picks.length ? fee : 0) <= s.character.zeny) || picks.length > 100) return null;
      return {equipment,needs,price,picks};
    }
    if (skillOre) return fit([],new Map([[skillOre,1]]),0);
    let best=null, needs=new Map(), price=0;
    for (const x of candidates) {
      for (let i=x.refine || 0;i<target;i++) {
        const normal=steps[i], step=enriched && normal?.rate < 100 && normal.enriched ? normal.enriched : normal;
        if (!Number.isInteger(step?.material) || !Number.isFinite(step.price ?? normal?.price)) throw Error('無法確認逐階精煉材料或費用');
        needs.set(step.material,(needs.get(step.material)||0)+1);
        price+=step.price ?? normal.price;
      }
      const batch=fit([...(best?.equipment || []),x],new Map(needs),price);
      if (!batch) break;
      best=batch;
    }
    return best;
  }
  function supplyRefineCommand(item, options, _snapshot, pack = refinePack) {
    const command = {type:'refineTo', scope:'one', uid:item.uid, target:options.target};
    const safe = pack ? refineSafeLimit(pack, item.itemId) : 0;
    // Match native refineTo wire format: omit disabled optional flags, and omit includeWorn when scope === 'one'.
    if (options.target > safe) {
      command.overSafe = true;
      if (options.enriched) command.enriched = true;
    }
    return command;
  }
  async function supplyRun(ctx, opts, status) {
    if (!ctx || hasActiveOperation()) throw Error('其他操作進行中');
    const actor=Number(state.activeCharId), epoch=refineIdentityEpoch, map=ctx.s.mapId, name=ctx.s.character.name;
    const session={stop:false};
    supplySession=session;
    const halt=()=>{if(document.hidden) session.stop=true;};
    document.addEventListener('visibilitychange',halt);
    let view, sentAt=-Infinity;
    const check=()=>{
      if (!actor || session.stop || document.hidden || !ctx.host.isConnected || epoch!==refineIdentityEpoch || actor!==Number(state.activeCharId)) throw Error('角色、頁面已切換或已停止');
    };
    const accept=v=>{
      check();
      if (+v?.characterId!==actor || v.snapshot?.character?.name!==name || v.snapshot.mapId!==map || !Number.isSafeInteger(v.commandRevision)) throw Error('無法核對角色與地圖');
      view=v; return v.snapshot;
    };
    const read=async()=>accept(await partyApiJson('/api/characters/'+actor+'?deferCatchup=1'));
    const command=async cmd=>{
      await sleep(Math.max(0,1000-performance.now()+sentAt)); check(); sentAt=performance.now();
      const phase = cmd.type === 'storageWithdraw' ? '領倉' : '精煉';
      status('正在'+phase+'…');
      let res;
      try {
        res=await partyCommand(actor,cmd,view.commandRevision);
      } catch (error) {
        throw Error(phase+'失敗 · '+error.message+'；請核對背包與倉庫後再啟動');
      }
      check();
      // Some command responses omit the complete character view. Read it once without resubmitting.
      if (!res.view?.characterId || !res.view?.snapshot) return read();
      return accept(res.view);
    };
    let count=0;
    try {
      let s=await read();
      if (!opts.skill) {
        if (!refinePack.refineServices?.[map]) throw Error('目前城鎮沒有精煉服務');
        let confirmed=false;
        while(true) {
          const {storage}=await partyApiJson('/api/storage'); s=await read();
          const batch=supplyPlan(refinePack,storage,s,opts.id,opts.min,opts.max,opts.target,opts.enriched,null,opts.source);
          if (!batch) {status('已處理 '+count+' 件；剩餘庫存、負重、格數或費用不足一組');return;}
          if (!confirmed) {
            const ore=[...batch.needs].map(([id,n])=>refinePack.items.get(id).name+' ×'+n).join('、');
            const feeNote = batch.picks.length ? '（領倉另計費）' : '';
            if (!confirm((opts.source === 'backpack' ? '精煉身上裝備 ' : '循環領取 ')+refinePack.items.get(opts.id).name+' 衝到 +'+opts.target+'。本批 '+batch.equipment.length+' 件，需 '+ore+'、最多 '+batch.price+' Zeny'+feeNote+'。超過安全值可能損壞。繼續？')) return;
            confirmed=true;
          }
          const before=new Set(s.inventory.map(x=>x.uid));
          if (batch.picks.length) s=await command({type:'storageWithdraw',items:batch.picks});
          const selectedUids = new Set(batch.equipment.map(x => x.uid));
          const fresh=s.inventory.filter(x=>x.itemId===opts.id && (opts.source === 'backpack' ? selectedUids.has(x.uid) : !before.has(x.uid)))
            .sort((a,b)=>(b.refine||0)-(a.refine||0) || a.uid-b.uid);
          if (fresh.length!==batch.equipment.length || fresh.some(x=>!plainRefineItem(x)) ||
              fresh.map(x=>x.refine||0).sort((a,b)=>a-b).join()!==batch.equipment.map(x=>x.refine||0).sort((a,b)=>a-b).join()) throw Error('領取裝備與預覽不符');
          for(const [id,n] of batch.needs) if(s.inventory.filter(x=>x.itemId===id).reduce((a,x)=>a+x.qty,0)<n) throw Error('材料尚未入帳');
          for(const x of fresh) {
            s=await command(supplyRefineCommand(x,opts,s));
            const item=s.inventory.find(y=>y.uid===x.uid);
            if(item && (item.refine||0)<opts.target) throw Error('精煉部分完成，請核對費用與裝備資格');
            status('已處理 '+(++count)+' 件');
          }
        }
      }
      if (!confirm('神工匠精煉 '+opts.uids.length+' 件武器，失敗可能損壞裝備與插卡。繼續？')) return;
      const queue=[...opts.uids];
      while(queue.length) {
        const uid=queue.shift(), item=s.inventory.find(x=>x.uid===uid);
        if(!item || item.locked || item.broken || item.unidentified) throw Error('選取武器已變動');
        const level=item.refine || 0, ability=s.character.skills?.WS_WEAPONREFINE || 0;
        if(level>=opts.target || level>=ability) continue;
        const def=refinePack.items.get(item.itemId), ore=refineSteps(refinePack,item.itemId)[level]?.material;
        if(def?.weaponType==null || !ore || !(s.character.sp>=5)) throw Error('技能、SP 或材料規則不足');
        const qty=()=>s.inventory.filter(x=>x.itemId===ore).reduce((n,x)=>n+x.qty,0);
        if(!qty() && opts.restock) {
          const {storage}=await partyApiJson('/api/storage');s=await read();
          const plan=supplyPlan(refinePack,storage,s,item.itemId,0,0,1,false,ore);
          if(plan?.picks.length) s=await command({type:'storageWithdraw',items:plan.picks});
        }
        if(!qty()) throw Error('精煉材料不足');
        const before=qty(), sp=s.character.sp;
        s=await command({type:'refine',uid,skill:true});
        const result=s.inventory.find(x=>x.uid===uid);
        if(result && result.refine===level+1) {
          if(opts.repeat && result.refine<opts.target) queue.push(uid);
        } else {
          if(!(qty()<before && s.character.sp<=sp-5) || (result && (result.refine||0)>level)) throw Error('精煉結果不明');
          if(!opts.keepGoing) throw Error('武器精煉失敗');
        }
        status('已處理 '+(++count)+' 次');
      }
    } finally {
      document.removeEventListener('visibilitychange',halt);
      supplySession=null;
    }
  }
