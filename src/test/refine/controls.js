  function mountSupplyControls() {
    if(document.hidden || !document.querySelector('input[aria-label="搜尋物品"]')) return;
    const b=readFiberForUi(()=>readBackpackContext());
    if(!b) return;
    let panel=b.host.querySelector('[data-roi-supply]');
    if(panel && panel.dataset.actor!==String(state.activeCharId)) {panel.remove();panel=null;}
    if(!panel) {
      panel=document.createElement('details');
      panel.dataset.roiSupply='';
      panel.dataset.actor=String(state.activeCharId);
      panel.className='xp-sunken';
      panel.style.cssText='padding:6px 8px;margin-bottom:6px;';
      panel.innerHTML='<summary style="cursor:pointer;font-weight:bold;"></summary><div data-row-pick style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:6px;"><label style="display:inline-flex;align-items:center;gap:4px;">裝備 <select data-item></select></label><button type="button" data-load>讀取倉庫</button><span data-preview style="font-size:11.5px;color:var(--roi-muted);"></span></div><div data-row-run style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:5px;"><label>起始 +<input data-min type="number" min="0" max="9" value="0" size="2"></label> ～ <input aria-label="最高起始精煉" data-max type="number" min="0" max="9" value="9"><label>目標 +<input data-target type="number" min="1" max="10" value="6"></label><label><input type="checkbox" data-rich>安全值以上用濃縮礦</label><button type="button" data-start>領料並精煉</button><button type="button" data-stop>停止</button></div><div data-filters style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:4px;font-size:12px;"><span style="color:var(--roi-muted);">納入條件：</span><label><input type="checkbox" data-worn>包含已穿戴</label><label><input type="checkbox" data-bound>包含綁定</label><label><input type="checkbox" data-cards>包含插卡</label><label><input type="checkbox" data-forged>包含鍛造</label></div><div data-smith hidden style="margin-top:6px;"><b>神工匠武器精練</b> <select aria-label="技能模式" data-mode><option value="single">單件 +1</option><option value="round">所選輪流 +1</option><option value="target">所選衝到目標值</option></select> <label>目標 +<input type="number" data-sgoal min="1" max="10" value="7"></label> <label><input type="checkbox" data-restock checked>背景補料</label> <label><input type="checkbox" data-continue checked>失敗繼續下一件</label> <div data-list></div><button type="button" data-forge>開始技能精練</button></div><div role="status" style="margin-top:5px;font-size:12px;color:var(--roi-info);"></div>';
      const summary = panel.querySelector('summary');
      const star = document.createElement('span');
      star.textContent = '★';
      star.style.color = '#facc15';
      summary.append(star, ' 背包精煉大師');
      for(const el of panel.querySelectorAll('input[type=number]')) el.style.width='3.5em';
      for(const el of panel.querySelectorAll('button')) el.className='xp-btn small';
      b.host.prepend(panel);
      const get=k=>panel.querySelector('[data-'+k+']');
      const status=msg=>{panel.querySelector('[role=status]').textContent=msg;};
      const invoke=fn=>async()=>{try{await fn();}catch(error){status('已停止 · '+error.message);}};
      const preferences = readRefinePreferences(state.activeCharId);
      const mode = document.createElement('select');
      mode.setAttribute('aria-label','精煉處理方式');
      mode.append(new Option('原生批量','same'),new Option('逐件精煉','one'));
      mode.value = preferences.mode;
      const background = document.createElement('input');
      background.type='checkbox'; background.checked=preferences.background;
      background.dataset.roiRefineBackground='';
      const backgroundLabel=document.createElement('label');
      backgroundLabel.append(background,'背景續煉');
      const operationRow=document.createElement('div');
      operationRow.style.cssText='display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:5px;';
      operationRow.append(mode,backgroundLabel);
      get('row-run').before(operationRow);
      const savePreferences=()=>{
        if (panel.dataset.actor !== String(state.activeCharId)) return;
        if (supplySession) {
          mode.value=preferences.mode;
          background.checked=preferences.background;
          status('精煉進行中，請先停止再變更執行方式');
          return;
        }
        try {
          saveRefinePreferences(state.activeCharId,{mode:mode.value,background:background.checked});
          preferences.mode=mode.value;preferences.background=background.checked;
        } catch(error) {
          mode.value=preferences.mode;background.checked=preferences.background;
          status('偏好儲存失敗 · '+error.message);
        }
      };
      mode.onchange=savePreferences;background.onchange=savePreferences;
      const source = document.createElement('select');
      source.setAttribute('aria-label', '裝備來源');
      source.append(new Option('倉庫裝備', 'warehouse'), new Option('身上裝備（背包與已穿戴）', 'backpack'));
      const search = document.createElement('input');
      search.type = 'search';
      search.placeholder = '搜尋裝備名稱或 ID';
      search.setAttribute('aria-label', '搜尋精煉裝備');
      search.style.width = '11em';
      const icon = document.createElement('img');
      icon.width = icon.height = 24;
      icon.alt = '';
      icon.hidden = true;
      icon.style.verticalAlign = 'middle';
      get('item').parentElement.before(source, search, icon);
      let loadedItems = [], loadedWorn = null, availableIds = [], loadSeq = 0, activeSource = source.value;
      const readFilters = () => ({
        includeWorn: Boolean(get('worn')?.checked),
        includeBound: Boolean(get('bound')?.checked),
        includeCards: Boolean(get('cards')?.checked),
        includeForged: Boolean(get('forged')?.checked),
      });
      const updatePreview = () => {
        const preview = get('preview');
        const id = Number(get('item').value);
        if (!id || !loadedItems.length) { preview.textContent = ''; return; }
        const min = +get('min').value, max = +get('max').value, target = +get('target').value;
        const filters = readFilters();
        const matched = loadedItems.filter(x => x.itemId === id && refineFilterMatch(x, filters, loadedWorn) &&
          (x.refine || 0) >= min && (x.refine || 0) <= max && (x.refine || 0) < target);
        preview.textContent = matched.length ? `符合 ${matched.length} 件` : '目前範圍無符合裝備';
      };
      const renderChoices = () => {
        const previous = get('item').value;
        const query = search.value.trim().toLocaleLowerCase();
        const ids = availableIds.filter(id => String(id).includes(query) ||
          (refinePack?.items?.get(id)?.name || '').toLocaleLowerCase().includes(query));
        get('item').replaceChildren(...ids.map(id => new Option(refinePack?.items?.get(id)?.name || ('#' + id), id)));
        if (ids.some(id => String(id) === previous)) get('item').value = previous;
        get('item').dispatchEvent(new Event('change'));
      };
      const applyFilterChoices = (announce = false) => {
        if (!refinePack) return;
        const filters = readFilters();
        availableIds = [...new Set(loadedItems.filter(x => refineFilterMatch(x, filters, loadedWorn)).map(x => x.itemId))]
          .filter(id => refineSteps(refinePack, id).length);
        renderChoices();
        if (announce) status('可選 ' + availableIds.length + ' 種裝備');
      };
      search.oninput = renderChoices;
      for (const k of ['min', 'max', 'target']) get(k).oninput = updatePreview;
      for (const k of ['worn', 'bound', 'cards', 'forged']) {
        get(k).onchange = () => { if (!supplySession && loadedItems.length) applyFilterChoices(true); };
      }
      get('item').onchange = () => {
        const id = Number(get('item').value);
        icon.hidden = !id;
        if (id) icon.src = '/client/item/' + id + '.png';
        else icon.removeAttribute('src');
        updatePreview();
      };
      const loadChoices = invoke(async()=>{
        if (supplySession) throw Error('精煉進行中，請先停止');
        const seq = ++loadSeq, actor = state.activeCharId, epoch = refineIdentityEpoch, selectedSource = source.value;
        refinePack=await loadLootPack();
        const bag = readBackpackContext(true);
        const items = selectedSource === 'warehouse'
          ? ((await partyApiJson('/api/storage')).storage.items || [])
          : bag?.s.inventory;
        if (!items || seq !== loadSeq || supplySession || actor !== state.activeCharId || epoch !== refineIdentityEpoch ||
            source.value !== selectedSource || !panel.isConnected) return;
        loadedItems = items;
        loadedWorn = selectedSource === 'backpack' ? refineWornSet(bag?.s) : null;
        applyFilterChoices(true);
      });
      panel.addEventListener('toggle', () => {
        if (panel.open && !loadedItems.length && !supplySession) void loadChoices();
      });
      get('load').onclick = loadChoices;
      source.onchange = () => {
        if (supplySession) {
          source.value = activeSource;
          status('精煉進行中，請先停止');
          return;
        }
        activeSource = source.value;
        loadedItems = [];
        availableIds = [];
        renderChoices();
        get('load').textContent = source.value === 'warehouse' ? '讀取倉庫' : '重新讀取';
        get('start').textContent = source.value === 'warehouse' ? '領料並精煉' : '身上裝備精煉';
        void loadChoices();
      };
      get('stop').onclick=()=>{if(supplySession)supplySession.stop=true;};
      get('start').onclick=invoke(async()=>{
        const opts={mode:mode.value,background:background.checked,source:source.value,id:+get('item').value,min:+get('min').value,max:+get('max').value,target:+get('target').value,enriched:get('rich').checked,...readFilters()};
        if(!opts.id || ![opts.min,opts.max,opts.target].every(Number.isInteger) || opts.target<1 || opts.target>10 || opts.min<0 || opts.max>9 || opts.max<opts.min || opts.min>=opts.target) throw Error('請先讀取裝備並確認精煉範圍');
        await beginSupplyRun(readBackpackContext(true),opts,status);
      });
      panel.showSmith=async uid=>{
        refinePack=await loadLootPack();
        const current=readBackpackContext(true);
        if(!current || !panel.isConnected)return;
        const skill=current.s.character.skills?.WS_WEAPONREFINE || 0;
        const items=current.s.inventory.filter(x=>!x.locked && !x.unidentified && !x.broken && refinePack.items.get(x.itemId)?.weaponType!=null && (x.refine||0)<skill);
        if(!items.some(x=>x.uid===uid))return;
        panel.open=true;get('smith').hidden=false;
        const list=get('list');list.replaceChildren();
        for(const x of items) {
          const label=document.createElement('label'), cb=document.createElement('input');
          cb.type='checkbox';cb.value=x.uid;cb.checked=x.uid===uid;
          cb.dataset.spec=JSON.stringify([x.itemId,x.refine||0,x.cards||[],x.forged??null,!!x.bound]);
          cb.onclick=e=>{if(e.ctrlKey||e.metaKey)for(const other of list.querySelectorAll('input'))if(other.dataset.spec===cb.dataset.spec)other.checked=cb.checked;};
          label.append(cb,' +'+(x.refine||0)+' '+refinePack.items.get(x.itemId).name+' ');list.append(label);
        }
        get('forge').onclick=invoke(async()=>{
          const mode=get('mode').value, target=mode==='target'?+get('sgoal').value:skill;
          const uids=mode==='single'?[uid]:[...list.querySelectorAll('input:checked')].map(el=>+el.value);
          if(!uids.length || !Number.isInteger(target)||target<1||target>skill)throw Error('請確認武器與技能可達目標');
          await beginSupplyRun(readBackpackContext(true),{skill:true,background:background.checked,uids,target,repeat:mode==='target',restock:get('restock').checked,keepGoing:get('continue').checked},status);
        });
      };
    }
    const skill=b.s.character.skills?.WS_WEAPONREFINE || 0;
    syncRefineProgress();
    for(const r of b.rows){
      const container=b.modern?r.row:r.row.firstElementChild;
      if(!container)continue;
      const existing=container.querySelector('[data-roi-hammer]');
      if(!skill || r.cat!=='weapon'||!r.st||r.st.locked||r.st.unidentified||r.st.broken||(r.st.refine||0)>=skill){existing?.remove();continue;}
      if(existing?.dataset.roiHammer===String(r.uid))continue;
      existing?.remove();
      const hammer=document.createElement('button');hammer.type='button';hammer.className='xp-btn small';hammer.dataset.roiHammer=r.uid;
      hammer.textContent='🔨';hammer.title='神工匠武器精練';hammer.setAttribute('aria-label','神工匠精練 '+r.name);
      hammer.onclick=e=>{e.stopPropagation();panel.showSmith(r.uid).catch(err=>{panel.open=true;panel.querySelector('[role=status]').textContent=err.message;});};
      container.append(hammer);
    }
  }
