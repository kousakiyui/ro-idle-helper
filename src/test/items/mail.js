  // Keep refine level as part of mail identity, including when two stacks have the same name.
  function mailSpec(item) {
    return JSON.stringify([item.refine || 0, refineSpecKey(item)]);
  }

  function mailAttachments(rows, before, after) {
    const needed = new Map(), previous = new Map(before.map(item => [item.uid, item]));
    for (const row of rows) needed.set(row.spec, (needed.get(row.spec) || 0) + row.qty);
    const attachments = [];
    for (const item of after) {
      const spec = mailSpec(item);
      if (!needed.has(spec)) continue;
      const old = previous.get(item.uid);
      if (old && mailSpec(old) !== spec) throw Error('背包物品規格變動，請核對已領物品');
      const gain = item.qty - (old?.qty || 0);
      if (!gain) continue;
      if (!Number.isSafeInteger(gain) || gain < 0 || gain > needed.get(spec) || item.locked || item.bound)
        throw Error('無法唯一確認領出數量，請核對背包');
      needed.set(spec, needed.get(spec) - gain);
      attachments.push({uid:item.uid, qty:gain});
    }
    if ([...needed.values()].some(Boolean) || !attachments.length) throw Error('領出物品尚未完整入帳');
    return attachments;
  }

  function mailSelection(li, batch) {
    const field = li.closest('fieldset');
    const grid=li.closest('[role="group"][aria-label="倉庫"]');
    let entries;
    if(grid){
      const props=getCommittedProps(grid,p=>p.label==='倉庫' && Array.isArray(p.rows) && isPlainRecord(p.picked));
      if(!props || props.disabled)throw Error('目前無法操作倉庫');
      if (!batch) {
        const info = li.querySelector('button[aria-label$="的物品資訊"]');
        if (!info || !visible(info) || warehouseFavoriteRow(info)?.sid == null) throw Error('目前無法操作倉庫');
        entries = [{row: li, qty: 1}];
      } else {
        const visibleRows = new Map();
        for (const info of grid.querySelectorAll('button[aria-label$="的物品資訊"]')) {
          if (!visible(info)) continue;
          const sid = warehouseFavoriteRow(info)?.sid;
          if (sid == null) continue;
          const key = String(sid);
          visibleRows.set(key, visibleRows.has(key) ? null : info.parentElement);
        }
        entries = Object.entries(props.picked).map(([key, qty]) => {
          const row = visibleRows.get(key);
          if (!row) throw Error('勾選物品無法核對，請清除後重新選取');
          return {row, qty};
        });
      }
    }else{
      const checked=[...field.querySelectorAll(':scope > ul > li input[type="checkbox"]:checked')];
      if(batch && (!checked.length || checked.some(box=>!visible(box.closest('li'))) ||
        !['直接賣掉','取出','領出'].some(action=>warehouseTotal(field,action)===checked.length)))
        throw Error('請先清除其他分類的勾選，再選擇要寄送的物品');
      entries=(batch?checked.map(box=>box.closest('li')):[li]).map(row=>{
        const input=row.querySelector('input[type="number"]');
        return {row,qty:batch && input?Number(input.value):batch?null:1};
      });
    }
    if(!entries.length)throw Error('請先勾選物品');
    const usesGuard = grid ? true : hasWarehouseGuard(field);
    return entries.map(({row,qty})=>mailRow(row,qty,grid,field,usesGuard));
  }

  function mailRow(row,qty,grid,field,usesGuard = grid ? true : hasWarehouseGuard(field),knownVisible = false) {
    const info=row.querySelector('button[aria-label$="的物品資訊"]');
    const name=clean(info?.getAttribute('aria-label')?.replace(/的物品資訊$/,''));
    const readIdentity=()=>info ? warehouseFavoriteRow(info) : null;
    const initial=readIdentity();
    const sid=positiveId(initial?.sid ?? getReactFiber(row)?.key), id=Number(initial?.id ?? warehouseItemId(row));
    const checkRow = (isVisible, cur) => {
      if (!isVisible || !sid || !id || !name || positiveId(cur?.sid ?? getReactFiber(row)?.key)!==sid ||
          Number(cur?.id ?? warehouseItemId(row))!==id) throw Error('倉庫列已變動，請重新選取');
      const reason = getLockReason(id,name,clean(row.textContent),row,usesGuard);
      if(reason) throw Error(name+'：'+reason);
    };
    checkRow(knownVisible || visible(row), initial);
    const verify = () => checkRow(visible(row), readIdentity());
    return {sid,id,name,verify,qty};
  }

  let warehouseMailBusy=false;
  async function showWarehouseMail(li,batch) {
    if (hasActiveOperation() || document.querySelector('[data-roi-mail]')) return;
    const actor=positiveId(state.activeCharId), epoch=refineIdentityEpoch, rows=mailSelection(li,batch);
    const check=()=>{
      if(!actor || actor!==positiveId(state.activeCharId) || epoch!==refineIdentityEpoch || document.hidden)
        throw Error('角色或頁面已切換');
    };
    check();
    const path='/api/characters/'+actor;
    const read=()=>partyApiJson(path+'?deferCatchup=1');
    const load=async()=> {
      const [view,{storage},mail,pack,{guard}]=await Promise.all([read(),partyApiJson('/api/storage'),partyApiJson(path+'/mail'),loadLootPack(),partyApiJson('/api/account/item-guard')]);
      check();
      const townFee=storage?.fees?.[view.snapshot?.mapId];
      if (!isPlainRecord(guard) || (guard.lock!=null && !Array.isArray(guard.lock)) || +view.characterId!==actor || !Number.isSafeInteger(view.commandRevision) || !Number.isSafeInteger(townFee) || townFee<0 ||
          !Number.isSafeInteger(mail.fee) || mail.fee<0 || !positiveId(mail.maxItems)) throw Error('無法確認城鎮、倉庫或寄送費用');
      const stacks = new Map();
      for (const item of storage.items) {
        if (stacks.has(item.sid)) throw Error('倉庫資料重複，請重新整理');
        stacks.set(item.sid, item);
      }
      return {view,storage,stacks,mail,pack,townFee,guard};
    };
    const dlg=document.createElement('dialog');
    dlg.dataset.roiMail='';
    dlg.className='roi-dialog';
    const status=element('p','正在讀取倉庫與寄送規則'), close=element('button','關閉');
    status.className='roi-status';
    status.setAttribute('role','status');
    close.type='button';
    close.className='roi-btn';
    const head=element('div'), body=element('div'), footer=element('footer'), title=element('strong','倉庫寄送');
    head.className='roi-dialog-head';
    body.className='roi-dialog-body';
    footer.className='roi-dialog-foot';
    head.append(title);
    dlg.setAttribute('aria-label','倉庫寄送');
    let running=false, stop=false;
    close.onclick=()=>{if(running){stop=true;status.textContent='等待目前操作結束';}else dlg.close();};
    dlg.oncancel=e=>{if(running){e.preventDefault();close.click();}};
    dlg.onclose=()=>{dlg.remove();refreshNativeWarehouseIfNeeded();};
    footer.append(close);dlg.append(head,body,status,footer);document.body.append(dlg);dlg.showModal();
    try {
      const initial=await load();
      if(!dlg.open)return;
      const {view,mail,townFee}=initial;
      const validateStack=(row,data)=>{
        const item=data.stacks.get(row.sid), def=data.pack.items.get(row.id);
        if(data.guard.lock?.includes(row.id) || !item || item.itemId!==row.id || !def || def.noTrade || item.locked || item.bound ||
            !positiveId(item.qty) || (row.spec && row.spec!==mailSpec(item))) throw Error(row.name+' 無法寄送或庫存已變動');
        return item;
      };
      const key='roi-mail-recipients:'+actor;
      const recent=()=>{const saved=GM_getValue(key,[]);return Array.isArray(saved)?saved.filter(n=>typeof n==='string' && n.length<=40).slice(0,8):[];};
      const to=document.createElement('input');to.placeholder='收件角色全名（互為好友）';to.maxLength=40;to.className='roi-input';
      const friends=element('select'), contactLabel=element('label','選擇好友'), manual=element('label','收件角色');
      friends.className='roi-select';
      friends.append(element('option','請選擇好友'));friends.options[0].value='';
      contactLabel.style.cssText='display:grid;gap:4px;font-size:12px;';
      manual.style.cssText='display:grid;gap:4px;font-size:12px;';
      const recipientRow=element('div');
      recipientRow.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;margin-bottom:8px;';
      const list=element('ul'), send=element('button','核對並寄送'), review=element('div'), back=element('button','返回修改');
      list.style.cssText='list-style:none;margin:0;padding:0;display:grid;gap:6px;';
      send.type='button'; send.className='roi-btn roi-btn-primary';
      back.type='button'; back.className='roi-btn';
      const editor=element('div');
      contactLabel.append(friends);manual.append(to);recipientRow.append(contactLabel,manual);editor.append(recipientRow,list);body.append(editor,review);
      back.hidden=true;review.hidden=true;
      friends.onchange=()=>{to.value=friends.value;};
      to.oninput=()=>{friends.value=to.value;};
      void partyApiJson(path+'/social').then(data=>{
        check();if(!dlg.open)return;
        const names=[...new Set((Array.isArray(data?.friends)?data.friends:[]).filter(f=>f.mutual===true && typeof f.name==='string').map(f=>f.name))];
        const history=recent();
        const ordered=[...history.filter(n=>names.includes(n)),...names.filter(n=>!history.includes(n)).sort((a,b)=>a.localeCompare(b,'zh-Hant'))];
        for(const name of ordered){const option=element('option',name);option.value=name;friends.append(option);}
        if(!ordered.length) friends.options[0].text='沒有互為好友的角色，可手動輸入';
      }).catch(()=>{friends.options[0].text='好友清單暫時無法讀取，可手動輸入';});
      back.onclick=()=>{review.hidden=back.hidden=true;editor.hidden=false;send.textContent='核對並寄送';};
      const limit=Number(mail.maxItems);
      const picker=element('select'), pickerLabel=element('label','加選同頁倉庫物品');
      picker.className='roi-select';
      pickerLabel.style.cssText='display:grid;gap:4px;font-size:12px;margin-bottom:8px;';
      pickerLabel.append(picker);editor.insertBefore(pickerLabel,list);
      const choices=new Map();
      const grid=li.closest('[role="group"][aria-label="倉庫"]');
      const field=li.closest('fieldset');
      const usesGuard=grid ? true : hasWarehouseGuard(field);
      const candidates=grid
        ? [...grid.querySelectorAll('button[aria-label$="的物品資訊"]')].map(info=>info.parentElement)
        : field.querySelectorAll(':scope > ul > li');
      const stacks=new Map(initial.storage.items.map(item=>[item.sid,item]));
      const eligible=(row,item,data)=>item && item.itemId===row.id && data.pack.items.has(row.id) &&
        !data.pack.items.get(row.id).noTrade && !item.locked && !item.bound && !data.guard.lock?.includes(row.id) && positiveId(item.qty);
      for(const candidate of candidates){
        if(!visible(candidate))continue;
        try{
          const row=mailRow(candidate,1,grid,field,usesGuard,true);
          const item=stacks.get(row.sid);
          if(eligible(row,item,initial)) choices.set(row.sid,row);
        }catch{ /* 排除隱藏、受保護或無法辨識的物品列。 */ }
      }
      const placeholderOption=element('option','選擇要加入的物品');
      placeholderOption.value='';
      const choiceOptions=new Map();
      const pickerFrag=document.createDocumentFragment();
      pickerFrag.append(placeholderOption);
      for(const [sid,row] of choices){
        const item=stacks.get(sid);
        const option=element('option',row.name+'（庫存 '+item.qty+'，倉位 #'+sid+'）');
        option.value=String(sid);
        choiceOptions.set(sid,option);
        pickerFrag.append(option);
      }
      picker.replaceChildren(pickerFrag);
      function updateSelection(){
        const selected=new Set(rows.map(r=>r.sid));
        let available=0;
        for(const [sid,option] of choiceOptions){
          const taken=selected.has(sid);
          option.hidden=taken;
          option.disabled=taken;
          if(!taken)available++;
        }
        picker.value='';
        picker.disabled=available===0 || (!batch && rows.length>=limit);
        send.disabled=!rows.length;
        const letters=Math.ceil(rows.length/limit);
        status.textContent='已選 '+rows.length+' 項，每封上限 '+limit+' 項 · '+letters+' 封，共 '+letters*(mail.fee+2*townFee)+' Zeny';
      }
      picker.onchange=()=>{
        const row=choices.get(Number(picker.value));
        if(!row || rows.some(r=>r.sid===row.sid) || (!batch && rows.length>=limit))return;
        try{
          check();row.verify();row.qty=1;appendRow(row);rows.push(row);updateSelection();
        }catch(error){status.textContent=error.message;}
      };
      function appendRow(row){
        const item=validateStack(row,initial);row.spec=mailSpec(item);row.qty??=item.qty;
        const entry=element('li');
        entry.style.cssText='display:grid;grid-template-columns:minmax(0,1fr) 68px auto auto;gap:6px;align-items:center;padding:4px 8px;background:var(--roi-inset);border:1px solid var(--roi-edge-soft);border-radius:var(--roi-radius-sm);';
        const nameSpan=element('span',row.name);
        nameSpan.title=row.name;
        nameSpan.style.cssText='overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;';
        const units=document.createElement('input');units.type='number';units.className='roi-input';units.min='1';units.max=String(item.qty);units.value=String(row.qty);units.style.cssText='width:100%;font-variant-numeric:tabular-nums;';
        const all=element('button','整疊');all.type='button';all.className='roi-btn roi-btn-sm';all.onclick=()=>{units.value=String(item.qty);};
        const remove=element('button','移除');remove.type='button';remove.className='roi-btn roi-btn-danger roi-btn-sm';
        remove.onclick=()=>{
          const index=rows.indexOf(row);
          if(index<0)return;
          rows.splice(index,1);entry.remove();updateSelection();
        };
        entry.append(nameSpan,units,all,remove);list.append(entry);row.units=units;
      }
      for(const row of rows)appendRow(row);
      footer.prepend(back,send);updateSelection();
      send.onclick=async()=>{
        if(running || hasActiveOperation() || !rows.length)return;
        const letters=Math.ceil(rows.length/limit), cost=letters*(mail.fee+2*townFee);
        let sent=0,phase='尚未領倉',started=false;
        try {
          check();const dest=to.value.trim();
          if(!dest || state.chars.some(c=>c.name===dest))throw Error('請輸入不同帳號且互為好友的角色');
          for(const r of rows){r.qty=r.units.valueAsNumber;r.verify();if(!positiveId(r.qty)||r.qty>Number(r.units.max))throw Error('數量超出庫存');}
          if(review.hidden){
            const summaryCard=element('div');
            summaryCard.style.cssText='display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:6px;padding:8px 10px;margin-bottom:8px;background:var(--roi-panel);border:1px solid var(--roi-edge-soft);border-radius:var(--roi-radius-sm);font-size:12.5px;';
            summaryCard.append(element('strong','寄給「'+dest+'」'),element('span',letters+' 封 · 共 '+cost.toLocaleString('zh-TW')+' Zeny'));
            const reviewList=element('div');
            reviewList.style.cssText='max-height:36vh;overflow:auto;display:grid;gap:4px;padding:6px 8px;margin-bottom:8px;background:var(--roi-inset);border:1px solid var(--roi-edge-soft);border-radius:var(--roi-radius-sm);font-size:12px;';
            for(const r of rows){
              const line=element('div');
              line.style.cssText='display:flex;justify-content:space-between;gap:8px;padding:2px 0;border-bottom:1px dashed var(--roi-divider);';
              line.append(element('span',r.name),element('b','× '+r.qty));
              reviewList.append(line);
            }
            const warn=element('p','⚠️ '+letters+' 封，共 '+cost+' Zeny。寄出後無法撤回。');
            warn.className='roi-status';
            warn.dataset.tone='warn';
            warn.style.cssText='margin:0;';
            review.replaceChildren(summaryCard,reviewList,warn);
            editor.hidden=true;review.hidden=back.hidden=false;send.textContent='確認寄出';return;
          }
          running=warehouseMailBusy=true;
          for(const el of dlg.querySelectorAll('input,select,button'))el.disabled=el!==close;
          close.textContent='停止後續寄送';
          const guard=()=>{check();if(stop)throw Error('已手動停止');};
          const chunks=[];
          for(let i=0;i<rows.length;i+=limit)chunks.push(rows.slice(i,i+limit));
          for(const chunk of chunks){
            guard();const data=await load();guard();
            const s=data.view.snapshot;
            if(s.mapId!==view.snapshot.mapId || data.townFee!==townFee || data.mail.fee!==mail.fee || data.mail.maxItems!==mail.maxItems ||
                !(s.character.zeny>=(letters-sent)*(mail.fee+2*townFee)))throw Error('地圖、費用或餘額已變動');
            let weight=0;
            for(const r of chunk){
              if(getLockReason(r.id,r.name,r.name,null,true))throw Error(r.name+' 目前受到保護');
              const item=validateStack(r,data),w=data.pack.items.get(r.id).weight;
              if(item.qty<r.qty || !Number.isFinite(w)||w<0)throw Error('庫存或負重資料不足');
              weight+=w*r.qty;
            }
            if(!(s.weight+weight<s.derived?.weightMax*0.9) || s.inventory.length+chunk.length>100)throw Error('背包剩餘格數或負重不足，請減少寄送數量');
            phase='領倉已送出，請核對背包';started=true;
            const withdrawal=await partyCommand(actor,{type:'storageWithdraw',items:chunk.map(r=>({sid:r.sid,qty:r.qty}))},data.view.commandRevision);
            phase='已領未寄';guard();
            const next=withdrawal.view;
            if(+next?.characterId!==actor || next.snapshot?.mapId!==s.mapId || !Number.isSafeInteger(next.commandRevision))throw Error('缺少領倉確認快照');
            const attachments=mailAttachments(chunk,s.inventory,next.snapshot.inventory);
            if(attachments.some(a=>!((typeof a.uid==='string' && a.uid.length>0) || positiveId(a.uid))) || attachments.length>limit || attachments.some(a=>Object.values(next.snapshot.equipment||{}).includes(a.uid)))throw Error('附件超過上限或已穿戴');
            guard();phase='寄件已送出，請核對寄件匣';
            await partyCommand(actor,{type:'mailSend',to:dest,note:'',items:attachments},next.commandRevision);
            sent++;phase='本封已寄出';status.textContent='已寄 '+sent+' / '+letters+' 封';
            if(sent===1)GM_setValue(key,[dest,...recent().filter(n=>n!==dest)].slice(0,8));
          }
        }catch(error){
          const names=items=>items.map(r=>r.name+' ×'+r.qty).join('、');
          const done=rows.slice(0,sent*limit), current=rows.slice(sent*limit,(sent+1)*limit);
          const remaining=rows.slice((sent+1)*limit);
          status.textContent=['已寄 '+sent+' 封'+(done.length?'（'+names(done)+'）':''),
            phase+(current.length?'：'+names(current):''),remaining.length?'尚未處理：'+names(remaining):'',error.message].filter(Boolean).join(' · ');
        }
        finally{if(running){running=warehouseMailBusy=false;close.textContent='關閉';if(!started)for(const el of dlg.querySelectorAll('input,select,button'))el.disabled=false;}}
      };
    } catch(error){status.textContent=error.message;}
  }
