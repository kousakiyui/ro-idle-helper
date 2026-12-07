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
      panel.innerHTML=
        '<summary></summary>' +
        '<div class="roi-rf-body" tabindex="0" role="region" aria-label="精煉設定與操作">' +
          '<section class="roi-rf-section" data-general>' +
            '<div class="roi-rf-head">' +
              '<span class="roi-rf-title">裝備精煉</span>' +
              '<div class="roi-rf-head-meta"><span class="roi-rf-badge" data-preview></span></div>' +
            '</div>' +
            '<div class="roi-rf-row" data-row-pick>' +
              '<select aria-label="裝備來源" data-source><option value="warehouse">倉庫裝備</option><option value="backpack">身上裝備（背包與已穿戴）</option></select>' +
              '<input type="search" data-search placeholder="搜尋裝備名稱或 ID" aria-label="搜尋精煉裝備">' +
              '<div class="roi-rf-item-box"><img class="roi-rf-icon" width="24" height="24" alt="" hidden><select data-item aria-label="選擇裝備"></select></div>' +
              '<button type="button" class="roi-btn roi-rf-btn" data-load>讀取倉庫</button>' +
            '</div>' +
            '<div class="roi-rf-row" data-row-run>' +
              '<span class="roi-rf-range"><label class="roi-rf-field"><span class="roi-rf-lbl">起始</span>+<input data-min type="number" min="0" max="9" value="0"></label>' +
              '<span aria-hidden="true">～</span>' +
              '+<input aria-label="最高起始精煉" data-max type="number" min="0" max="9" value="9"></span>' +
              '<label class="roi-rf-field"><span class="roi-rf-lbl">目標</span>+<input data-target type="number" min="1" max="10" value="6"></label>' +
              '<label class="roi-rf-field"><span class="roi-rf-lbl">方式</span><select aria-label="精煉處理方式" data-refine-mode><option value="same">原生批量</option><option value="one">逐件精煉</option></select></label>' +
              '<label class="roi-rf-chip"><input type="checkbox" data-rich>安全值以上用濃縮礦</label>' +
              '<label class="roi-rf-chip"><input type="checkbox" data-roi-refine-background>背景續煉</label>' +
            '</div>' +
            '<div class="roi-rf-row" data-filters>' +
              '<span class="roi-rf-lbl">納入條件</span>' +
              '<label class="roi-rf-chip"><input type="checkbox" data-worn>包含已穿戴</label>' +
              '<label class="roi-rf-chip"><input type="checkbox" data-bound>包含綁定</label>' +
              '<label class="roi-rf-chip"><input type="checkbox" data-cards>包含插卡</label>' +
              '<label class="roi-rf-chip"><input type="checkbox" data-forged>包含鍛造</label>' +
            '</div>' +
            '<div class="roi-rf-actions">' +
              '<button type="button" class="roi-btn roi-btn-primary roi-rf-btn" data-start>領料並精煉</button>' +
              '<button type="button" class="roi-btn roi-btn-danger roi-rf-btn" data-stop>停止</button>' +
            '</div>' +
          '</section>' +
          '<section class="roi-rf-section" data-smith hidden>' +
            '<div class="roi-rf-head">' +
              '<span class="roi-rf-title">🔨 神工匠武器精練</span>' +
              '<div class="roi-rf-head-meta">' +
                '<span class="roi-rf-badge" data-smith-count></span>' +
                '<span>Ctrl+點擊同規格全選</span>' +
                '<button type="button" class="roi-btn roi-rf-btn" data-smith-close aria-label="收合神工匠精練">收合</button>' +
              '</div>' +
            '</div>' +
            '<div class="roi-rf-row">' +
              '<label class="roi-rf-field"><span class="roi-rf-lbl">模式</span><select aria-label="技能模式" data-mode><option value="target">平均輪流衝目標</option><option value="round">所選各精煉 1 次即停</option><option value="single">單件 +1（僅一次）</option></select></label>' +
              '<label class="roi-rf-field"><span class="roi-rf-lbl">目標</span>+<input type="number" data-sgoal min="1" max="10" value="7"></label>' +
              '<label class="roi-rf-chip"><input type="checkbox" data-restock checked>背景補料</label>' +
              '<label class="roi-rf-chip"><input type="checkbox" data-continue checked>失敗繼續下一件</label>' +
            '</div>' +
            '<div class="roi-rf-weapon-list" data-list></div>' +
            '<div class="roi-rf-actions">' +
              '<button type="button" class="roi-btn roi-btn-primary roi-rf-btn" data-forge>開始技能精練</button>' +
              '<button type="button" class="roi-btn roi-btn-danger roi-rf-btn" data-smith-stop>停止</button>' +
              '<button type="button" class="roi-btn roi-rf-btn" data-smith-all>全選</button>' +
              '<button type="button" class="roi-btn roi-rf-btn" data-smith-clear>清除</button>' +
            '</div>' +
          '</section>' +
          '<div class="roi-rf-status" role="status"></div>' +
        '</div>';
      const summary = panel.querySelector('summary');
      const star = document.createElement('span');
      star.textContent = '★';
      star.style.color = '#facc15';
      star.style.textShadow = '0 1px 1px rgba(0,0,0,.35)';
      summary.append(star, ' 背包精煉大師');
      b.host.prepend(panel);
      const get=k=>panel.querySelector('[data-'+k+']');
      const status=(msg, isError = false)=>{
        const el = panel.querySelector('[role=status]');
        el.textContent = msg;
        if (isError || /^已停止|^偏好儲存失敗/.test(String(msg))) el.dataset.state = 'error';
        else delete el.dataset.state;
      };
      const invoke=fn=>async()=>{try{await fn();}catch(error){status('已停止 · '+error.message, true);}};
      const preferences = readRefinePreferences(state.activeCharId);
      const mode = get('refine-mode');
      mode.value = preferences.mode;
      const background = get('roi-refine-background');
      background.checked = preferences.background;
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
      const source = get('source');
      const search = get('search');
      const icon = panel.querySelector('.roi-rf-icon');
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
        if (!id || !loadedItems.length) { preview.textContent = ''; delete preview.dataset.state; return; }
        const min = +get('min').value, max = +get('max').value, target = +get('target').value;
        const filters = readFilters();
        const matched = loadedItems.filter(x => x.itemId === id && refineFilterMatch(x, filters, loadedWorn) &&
          (x.refine || 0) >= min && (x.refine || 0) <= max && (x.refine || 0) < target);
        preview.textContent = matched.length ? `符合 ${matched.length} 件` : '目前範圍無符合裝備';
        preview.dataset.state = matched.length ? 'match' : 'empty';
      };
      const renderChoices = () => {
        const previous = get('item').value;
        const query = search.value.trim().toLocaleLowerCase();
        const ids = availableIds.filter(id => String(id).includes(query) ||
          (refinePack?.items?.get(id)?.name || '').toLocaleLowerCase().includes(query));
        get('item').replaceChildren(...ids.map(id => new Option(refinePack?.items?.get(id)?.name || ('#' + id), id)));
        const emptyNote = !ids.length && loadedItems.length ? (query ? '找不到符合關鍵字的裝備' : '無可精煉裝備') : '';
        get('item').title = emptyNote;
        if (emptyNote) {
          const preview = get('preview');
          preview.textContent = emptyNote;
          preview.dataset.state = 'empty';
        }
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
      const stopRun = () => { if (supplySession) supplySession.stop = true; };
      get('stop').onclick = stopRun;
      get('smith-stop').onclick = stopRun;
      get('smith-close').onclick = () => { get('smith').hidden = true; };
      const syncSmithControls = () => {
        const list = get('list');
        const total = list.querySelectorAll('input').length;
        const checked = list.querySelectorAll('input:checked').length;
        get('smith-count').textContent = total ? `已選 ${checked} / ${total} 件` : '';
      };
      get('mode').onchange = syncSmithControls;
      get('sgoal').oninput = () => {
        if (get('mode').value !== 'target') get('mode').value = 'target';
      };
      get('smith-all').onclick = () => {
        for (const el of get('list').querySelectorAll('input')) el.checked = true;
        syncSmithControls();
      };
      get('smith-clear').onclick = () => {
        for (const el of get('list').querySelectorAll('input')) el.checked = false;
        syncSmithControls();
      };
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
        const sgoal=get('sgoal');
        sgoal.max=String(skill);
        if(+sgoal.value>skill) sgoal.value=String(skill);
        const list=get('list');list.replaceChildren();
        const weaponUids=new Map();
        for(const x of items) {
          const label=document.createElement('label'), cb=document.createElement('input');
          const lv=document.createElement('span'), name=document.createElement('span');
          const itemName=refinePack.items.get(x.itemId).name;
          label.className='roi-rf-weapon-item';
          label.title='+'+(x.refine||0)+' '+itemName;
          cb.type='checkbox';cb.value=x.uid;cb.checked=x.uid===uid;
          weaponUids.set(cb,x.uid);
          cb.dataset.spec=JSON.stringify([x.itemId,x.refine||0,x.cards||[],x.forged??null,!!x.bound]);
          cb.onclick=e=>{
            if(e.ctrlKey||e.metaKey)for(const other of list.querySelectorAll('input'))if(other.dataset.spec===cb.dataset.spec)other.checked=cb.checked;
            syncSmithControls();
          };
          lv.className='roi-rf-weapon-lv';lv.textContent='+'+(x.refine||0);
          name.className='roi-rf-weapon-name';name.textContent=itemName;
          label.append(cb,lv,name);list.append(label);
        }
        syncSmithControls();
        get('forge').onclick=invoke(async()=>{
          const smode=get('mode').value, target=smode==='target'?+get('sgoal').value:skill;
          const uids=smode==='single'?[uid]:[...list.querySelectorAll('input:checked')].map(el=>weaponUids.get(el));
          if(!uids.length || !Number.isInteger(target)||target<1||target>skill)throw Error('請確認武器與技能可達目標');
          await beginSupplyRun(readBackpackContext(true),{skill:true,background:background.checked,uids,target,repeat:smode==='target',restock:get('restock').checked,keepGoing:get('continue').checked},status);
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
      const hammer=document.createElement('button');hammer.type='button';hammer.className='roi-btn';hammer.dataset.roiHammer=r.uid;
      hammer.textContent='🔨';hammer.title='神工匠武器精練';hammer.setAttribute('aria-label','神工匠精練 '+r.name);
      hammer.onclick=e=>{e.stopPropagation();panel.showSmith(r.uid).catch(err=>{panel.open=true;panel.querySelector('[role=status]').textContent=err.message;});};
      container.append(hammer);
    }
  }
