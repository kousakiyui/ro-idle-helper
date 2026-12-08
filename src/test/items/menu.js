  let itemContextMenu=null;
  function closeItemContextMenu() {
    itemContextMenu?.remove();itemContextMenu=null;
  }
  document.addEventListener('contextmenu', event=>{
    closeItemContextMenu();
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
    const id=positiveId((grid && info && warehouseFavoriteRow(info)?.id) || listing?.id || row.dataset.roHoverId || [...ids][0] || (row.matches('li') && warehouseItemId(row)));
    const name=clean(listing?.name || info?.getAttribute('aria-label')?.replace(/的物品資訊$/,'') ||
      row.dataset.roHoverName || ITEM_NAME_CACHE.get(id));
    if(!id && !info)return;
    const menu=element('div');menu.setAttribute('role','menu');menu.setAttribute('aria-label',name || '物品操作');
    menu.style.cssText='position:fixed;z-index:2147483647;display:grid;gap:3px;padding:5px;max-width:95vw;max-height:90vh;overflow:auto;background:var(--roi-panel,#232735);color:var(--roi-text,#fff);border:1px solid var(--roi-edge,#555);border-radius:5px';
    const epoch=refineIdentityEpoch, actor=state.activeCharId, rowKey=getReactFiber(row)?.key;
    const add=(label,fn)=>{
      const b=element('button',label);b.type='button';b.className='xp-btn small';b.setAttribute('role','menuitem');
      b.onclick=async()=>{closeItemContextMenu();if(!visible(row) || epoch!==refineIdentityEpoch || actor!==state.activeCharId ||
          getReactFiber(row)?.key!==rowKey || (info && !row.contains(info)))return;
        try{await fn();}catch(error){alert(error.message);}};
      menu.append(b);
    };
    const field=row.closest('fieldset'),warehouse=grid || row.matches('li') && /^倉庫(?:\s*[（(]|$)/.test(clean(field?.querySelector(':scope > legend')?.textContent));
    if(state.menuMail !== false && warehouse && id){
      add('寄送「'+(name||'#'+id)+'」給…',()=>showWarehouseMail(row,false));
      const n=grid?Object.keys(getCommittedProps(grid,p=>p.label==='倉庫' && isPlainRecord(p.picked))?.picked || {}).length:field.querySelectorAll(':scope > ul > li input[type=checkbox]:checked').length;
      if(n)add('寄送已勾選的 '+n+' 項給…',()=>showWarehouseMail(row,true));
    }
    const action=(control,label)=>{if(control && !control.disabled && visible(control))add(label,()=>{if(control.isConnected && !control.disabled && row.contains(control))control.click();});};
    const search=row.querySelector('[data-roi-wh-pin-search],[data-roi-price-search],[data-act=find]');
    if(state.menuSearch !== false && search)action(search,'跨城查同款');
    else if(state.menuSearch !== false && name){
      const marketTab=[...document.querySelectorAll('nav[aria-label="主選單"] button')].find(b=>clean(b.textContent)==='攤位');
      if(marketTab || findTownSearchUI(true))add('跨城查同款',async()=>{
        if(!findTownSearchUI(true)){
          marketTab.click();
          await waitForUi(()=>findTownSearchUI(true),{timeout:3000,shouldAbort:()=>document.hidden || epoch!==refineIdentityEpoch});
        }
        if(epoch===refineIdentityEpoch && !document.hidden)await triggerNativeTownSearch(name,true);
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
    if(state.menuCopy !== false && name)add('複製名稱',()=>navigator.clipboard.writeText(name));
    if(state.menuCopy !== false && id)add('複製道具 ID',()=>navigator.clipboard.writeText(String(id)));
    if(!menu.childElementCount)return;
    event.preventDefault();document.body.append(menu);itemContextMenu=menu;
    menu.style.left=Math.max(0,Math.min(event.clientX,innerWidth-menu.offsetWidth))+'px';
    menu.style.top=Math.max(0,Math.min(event.clientY,innerHeight-menu.offsetHeight))+'px';
    menu.firstElementChild.focus({preventScroll:true});
  });
  document.addEventListener('pointerdown',e=>{if(itemContextMenu && !itemContextMenu.contains(e.target))closeItemContextMenu();},true);
  document.addEventListener('keydown',e=>{if(e.key==='Escape' && itemContextMenu){e.preventDefault();closeItemContextMenu();}},true);
  window.addEventListener('resize',closeItemContextMenu);
  window.addEventListener('pagehide',closeItemContextMenu);
