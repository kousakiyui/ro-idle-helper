  let itemContextMenu=null, itemContextTrigger=null;
  function closeItemContextMenu(restoreFocus = false) {
    const trigger = restoreFocus ? itemContextTrigger : null;
    itemContextMenu?.remove();
    itemContextMenu=null;
    itemContextTrigger=null;
    if (trigger?.isConnected && typeof trigger.focus === 'function') {
      try { trigger.focus({ preventScroll: true }); } catch {}
    }
  }
  const safeReadMenuFiber = (fn) => (typeof readFiberForUi === 'function' ? readFiberForUi(fn) : fn());
  document.addEventListener('contextmenu', event=>{
    closeItemContextMenu(false);
    const target=event.target;
    if(state.itemMenu === false || !(target instanceof Element) || event.shiftKey || event.defaultPrevented ||
       target.closest('input:not([type=checkbox]),select,textarea,[contenteditable=true],dialog'))return;
    const infoSelector='button[aria-label$="的物品資訊"]';
    const grid=target.closest('[role="group"][aria-label="倉庫"]');
    let tile=target;
    while(grid && tile && tile!==grid && !tile.querySelector(infoSelector))tile=tile.parentElement;
    const row=(grid && tile!==grid && tile) || target.closest('[data-rkey],[data-ro-hover-id],li,tr') ||
      target.closest(infoSelector)?.parentElement || target.closest('img[src*="/client/item/"]');
    if(!row || !visible(row))return;
    const listing=row.dataset.rkey && mktKeyMap.get(row.dataset.rkey);
    const info=row.matches(infoSelector)?row:row.querySelector(infoSelector);
    const images=row.matches('img')?[row]:[...row.querySelectorAll('img[src*="/client/item/"]')];
    const ids=new Set(images.map(img=>positiveId(img.getAttribute('src')?.match(/\/client\/item\/(\d+)\.png/)?.[1])).filter(Boolean));
    if(ids.size>1 && !listing)return;
    const favRow=grid && info ? safeReadMenuFiber(()=>warehouseFavoriteRow(info)) : null;
    const id=positiveId(favRow?.id || listing?.id || row.dataset.roHoverId || [...ids][0] || (row.matches('li') && warehouseItemId(row)));
    const name=clean(listing?.name || info?.getAttribute('aria-label')?.replace(/的物品資訊$/,'') ||
      row.dataset.roHoverName || ITEM_NAME_CACHE.get(id));
    if(!id && !info)return;
    const menu=element('div');
    menu.dataset.roiItemMenu='';
    menu.className='roi-context-menu';
    menu.setAttribute('role','menu');
    menu.setAttribute('aria-label',name || '物品操作');
    menu.style.cssText='position:fixed;z-index:2147483647;';
    const headText = name && id ? `${name} #${id}` : name || (id ? `#${id}` : '');
    if (headText) {
      const head = element('div', headText);
      head.className = 'roi-menu-head';
      menu.append(head);
    }
    const epoch=refineIdentityEpoch, actor=state.activeCharId, rowKey=getReactFiber(row)?.key;
    let itemCount=0;
    const add=(label,fn,separated=false)=>{
      const b=element('button',label);b.type='button';b.className='roi-menu-item';b.setAttribute('role','menuitem');
      if (separated && itemCount > 0) b.style.cssText='border-top:1px solid var(--roi-divider);margin-top:2px;padding-top:6px;';
      b.onclick=async()=>{closeItemContextMenu(false);if(!visible(row) || epoch!==refineIdentityEpoch || actor!==state.activeCharId ||
          getReactFiber(row)?.key!==rowKey || (info && !row.contains(info)))return;
        try{await fn();}catch(error){alert(error.message);}};
      menu.append(b);
      itemCount++;
    };
    const field=row.closest('fieldset'),warehouse=grid || row.matches('li') && /^倉庫(?:\s*[（(]|$)/.test(clean(field?.querySelector(':scope > legend')?.textContent));
    if(state.menuMail !== false && warehouse && id){
      add('寄送「'+(name||'#'+id)+'」給…',()=>showWarehouseMail(row,false));
      const pickedProps=grid ? safeReadMenuFiber(()=>getCommittedProps(grid,p=>p.label==='倉庫' && isPlainRecord(p.picked))) : null;
      const n=grid?Object.keys(pickedProps?.picked || {}).length:field.querySelectorAll(':scope > ul > li input[type=checkbox]:checked').length;
      if(n)add('寄送已勾選的 '+n+' 項給…',()=>showWarehouseMail(row,true));
    }
    const action=(control,label)=>{if(control && !control.disabled && visible(control))add(label,()=>{if(control.isConnected && !control.disabled && row.contains(control))control.click();});};
    const search=row.querySelector('[data-roi-wh-pin-search],[data-roi-price-search],[data-act=find]');
    if(state.menuSearch !== false && search)action(search,'跨城查同款');
    else if(state.menuSearch !== false && name){
      const marketTab=[...document.querySelectorAll('nav[aria-label="主選單"] button')].find(b=>clean(b.textContent)==='攤位');
      if((marketTab && !marketTab.disabled) || findTownSearchUI(true))add('跨城查同款',async()=>{
        if(!findTownSearchUI(true)){
          if(!marketTab || marketTab.disabled || !marketTab.isConnected)return;
          marketTab.click();
          await waitForUi(()=>findTownSearchUI(true),{timeout:3000,shouldAbort:()=>document.hidden || epoch!==refineIdentityEpoch});
        }
        if(epoch===refineIdentityEpoch && !document.hidden && findTownSearchUI(true))await triggerNativeTownSearch(name,true);
      });
    }
    const fav=row.querySelector('[data-roi-quick-favorite],[data-act=fav]');
    if(state.menuFavorite !== false) action(fav,fav?.title || (fav?.textContent==='★'?'取消收藏':'加入收藏'));
    if(state.menuBox !== false) action(row.querySelector('[data-roi-wh-open-box]'),'開箱');
    if(state.menuHammer !== false) action(row.querySelector('[data-roi-hammer]'),'用神工匠精練');
    const box=row.querySelector('input[type=checkbox]');
    if(state.menuBatch !== false && box && !box.disabled && /^(交易 |放入 |選擇 )/.test(box.getAttribute('aria-label')||'')) {
      add(box.checked?'取消勾選同種物品':'勾選同種物品',()=>box.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true,ctrlKey:true})));
    }
    let copySeparated = true;
    if(state.menuCopy !== false && name){add('複製名稱',()=>navigator.clipboard.writeText(name),copySeparated);copySeparated=false;}
    if(state.menuCopy !== false && id)add('複製道具 ID',()=>navigator.clipboard.writeText(String(id)),copySeparated);
    if(!itemCount)return;
    event.preventDefault();
    itemContextTrigger = target.closest('button,a,input,select,[tabindex]') || document.activeElement;
    document.body.append(menu);itemContextMenu=menu;
    menu.style.left=Math.max(0,Math.min(event.clientX,innerWidth-menu.offsetWidth))+'px';
    menu.style.top=Math.max(0,Math.min(event.clientY,innerHeight-menu.offsetHeight))+'px';
    menu.querySelector('[role="menuitem"]')?.focus({preventScroll:true});
  });
  document.addEventListener('pointerdown',e=>{if(itemContextMenu && !itemContextMenu.contains(e.target))closeItemContextMenu(false);},true);
  document.addEventListener('keydown',e=>{
    if(!itemContextMenu)return;
    if(e.key==='Escape'){e.preventDefault();closeItemContextMenu(true);return;}
    if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
    const items=[...itemContextMenu.querySelectorAll('[role="menuitem"]')];
    if(!items.length)return;
    e.preventDefault();
    const cur=items.indexOf(document.activeElement);
    const next=e.key==='Home'?0:e.key==='End'?items.length-1:e.key==='ArrowDown'?(cur+1+items.length)%items.length:(cur<=0?items.length-1:cur-1);
    items[next].focus({preventScroll:true});
  },true);
  window.addEventListener('resize',()=>closeItemContextMenu(false));
  window.addEventListener('pagehide',()=>closeItemContextMenu(false));
