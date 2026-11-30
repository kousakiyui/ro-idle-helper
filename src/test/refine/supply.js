  let refinePack = null, supplySession = null;
  const plainRefineItem = x => !x.locked && !x.bound && !x.broken && !x.unidentified && !x.forged && !x.cards?.some(Boolean);
  function refineSteps(pack, id) {
    const def = pack.items.get(id);
    if (def?.category !== 'equipment' || def.noRefine || !def.refineable) return [];
    return (def.weaponType != null ? pack.refine.weapon[def.weaponLevel || 1] : pack.refine.armor) || [];
  }
  function supplyPlan(pack, storage, s, id, min, max, target, enriched, skillOre = null) {
    const rows = storage.items;
    if (!Number.isFinite(s.weight) || s.weight < 0 || !(s.derived?.weightMax > 0) || s.activity === 'dead') throw Error('無法核對負重或活動狀態');
    const fee = storage.fees?.[s.mapId];
    if (!Number.isFinite(fee) || fee < 0) throw Error('目前地圖無法領倉');
    const inv = s.inventory, steps = refineSteps(pack,id);
    const candidates = rows.filter(x => x.itemId === id && plainRefineItem(x) &&
      (x.refine || 0) >= min && (x.refine || 0) <= max && (x.refine || 0) < target)
      .sort((a,b) => (b.refine || 0) - (a.refine || 0) || a.sid-b.sid);
    const weight = item => {
      const w = pack.items.get(item)?.weight;
      if (!Number.isFinite(w) || w < 0) throw Error('缺少物品重量');
      return Math.round(w*10);
    };
    function fit(equipment, needs, price) {
      const picks = equipment.map(x => ({sid:x.sid,qty:1}));
      let units = Math.round(s.weight*10) + equipment.length*weight(id), slots = inv.length + equipment.length;
      const stacks = new Set(inv.map(x => JSON.stringify([x.itemId,!!x.locked,!!x.bound,x.expiresWallMs ?? 0])));
      for (const [ore,count] of needs) {
        let left = count - inv.filter(x => x.itemId === ore).reduce((n,x)=>n+x.qty,0);
        for (const x of rows) {
          if (left <= 0) break;
          if (x.itemId !== ore || x.locked) continue;
          const qty = Math.min(left,x.qty), key = JSON.stringify([ore,false,!!x.bound,x.expiresWallMs ?? 0]);
          picks.push({sid:x.sid,qty});
          if (!stacks.has(key)) { stacks.add(key); slots++; }
          units += qty*weight(ore); left -= qty;
        }
        if (left > 0) return null;
      }
      if (!(units < s.derived?.weightMax*9) || slots > 100 || !(price+fee <= s.character.zeny) || picks.length > 100) return null;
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
      const res=await partyCommand(actor,cmd,view.commandRevision);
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
          const batch=supplyPlan(refinePack,storage,s,opts.id,opts.min,opts.max,opts.target,opts.enriched);
          if (!batch) {status('已處理 '+count+' 件；剩餘庫存、負重、格數或費用不足一組');return;}
          if (!confirmed) {
            const ore=[...batch.needs].map(([id,n])=>refinePack.items.get(id).name+' ×'+n).join('、');
            if (!confirm('循環領取 '+refinePack.items.get(opts.id).name+' 衝到 +'+opts.target+'。本批 '+batch.equipment.length+' 件，需 '+ore+'、最多 '+batch.price+' Zeny（另計領倉費）。超過安全值可能損壞。繼續？')) return;
            confirmed=true;
          }
          const before=new Set(s.inventory.map(x=>x.uid));
          s=await command({type:'storageWithdraw',items:batch.picks});
          const fresh=s.inventory.filter(x=>!before.has(x.uid)&&x.itemId===opts.id);
          if (fresh.length!==batch.equipment.length || fresh.some(x=>!plainRefineItem(x)) ||
              fresh.map(x=>x.refine||0).sort().join()!==batch.equipment.map(x=>x.refine||0).sort().join()) throw Error('領取裝備與預覽不符');
          for(const [id,n] of batch.needs) if(s.inventory.filter(x=>x.itemId===id).reduce((a,x)=>a+x.qty,0)<n) throw Error('材料尚未入帳');
          for(const x of fresh) {
            s=await command({type:'refineTo',scope:'one',uid:x.uid,target:opts.target,overSafe:true,enriched:opts.enriched});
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
