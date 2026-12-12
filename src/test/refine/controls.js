  function mountSupplyControls() {
    if (state.refineMaster === false && !supplySession) {
      document.querySelectorAll('[data-roi-supply],[data-roi-hammer]').forEach(el => el.remove());
      return;
    }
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
            '<div class="roi-rf-row" data-smith hidden>' +
              '<label class="roi-rf-field"><span class="roi-rf-lbl">模式</span><select aria-label="技能模式" data-mode><option value="target">平均輪流衝目標</option><option value="round">所選各精煉 1 次即停</option><option value="single">單件 +1（僅一次）</option></select></label>' +
              '<label class="roi-rf-chip"><input type="checkbox" data-restock checked>背景補料</label>' +
              '<label class="roi-rf-chip"><input type="checkbox" data-continue checked>失敗繼續下一件</label>' +
              '<label class="roi-rf-chip" title="本輪同規格武器都可精練；損壞到只剩一把時停手"><input type="checkbox" data-keep-one>同規格剩最後 1 件時停手</label>' +
            '</div>' +
            '<div class="roi-rf-row" data-limits>' +
              '<span class="roi-rf-lbl">自動停手</span>' +
              '<label class="roi-rf-field">達標<input data-stop-reached type="number" min="0" max="9999" step="1" inputmode="numeric" placeholder="不限">件</label>' +
              '<label class="roi-rf-field">損壞<input data-stop-broken type="number" min="0" max="9999" step="1" inputmode="numeric" placeholder="不限">件</label>' +
              '<span class="roi-rf-lbl" data-stop-hint>留空或 0 不限，任一條件達成即停</span>' +
            '</div>' +
            '<div class="roi-rf-actions">' +
              '<button type="button" class="roi-btn roi-btn-primary roi-rf-btn" data-start>領料並精煉</button>' +
              '<button type="button" class="roi-btn roi-btn-danger roi-rf-btn" data-stop>停止</button>' +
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
        else if (supplySession) el.dataset.state = 'running';
        else delete el.dataset.state;
      };
      const invoke=fn=>async()=>{
        try { await fn(); }
        catch(error) {
          const message='已停止 · '+error.message;
          if (!panel.querySelector('[role=status]').textContent.startsWith(message+' · ')) status(message, true);
        }
      };
      const preferences = readRefinePreferences(state.activeCharId);
      const mode = get('refine-mode');
      mode.value = preferences.mode;
      const background = get('roi-refine-background');
      background.checked = preferences.background;
      let currentMode = mode.value, hammerUid = null, smithSeq = 0;
      const readLimits=()=>{
        const value = el => el.validity.badInput ? NaN : Number(el.value);
        return refineStopLimits({stopReached:value(get('stop-reached')),stopBroken:value(get('stop-broken'))});
      };
      const updateLimits=()=>{
        const hint = get('stop-hint');
        try {
          const {note}=readLimits();
          hint.textContent=note ? (mode.value==='same'?'本輪自動改為逐件，':'逐件精煉，') + note + '即停' : '留空或 0 不限，任一條件達成即停';
          hint.dataset.active=String(!!note);
        } catch(error) {
          hint.textContent=error.message;
          hint.dataset.active='true';
        }
      };
      get('stop-reached').oninput=get('stop-broken').oninput=updateLimits;
      const savePreferences=()=>{
        if (panel.dataset.actor !== String(state.activeCharId)) return;
        if (supplySession) {
          mode.value=currentMode;
          background.checked=preferences.background;
          status('精煉進行中，請先停止再變更執行方式');
          return;
        }
        try {
          const nativeMode = mode.value==='smith' ? preferences.mode : mode.value;
          saveRefinePreferences(state.activeCharId,{mode:nativeMode,background:background.checked});
          preferences.mode=nativeMode;preferences.background=background.checked;
        } catch(error) {
          mode.value=currentMode;background.checked=preferences.background;
          status('偏好儲存失敗 · '+error.message);
        }
      };
      background.onchange=savePreferences;
      const source = get('source');
      let lockedFor;
      panel.syncRefineLock=session=>{
        if (lockedFor===session) return;
        lockedFor=session;
        for (const control of panel.querySelectorAll('input,select,[data-load]')) {
          control.disabled=!!session || (control===source && mode.value==='smith');
        }
        get('stop').disabled=!session || session.actor!==Number(panel.dataset.actor);
        if (session?.actor===Number(panel.dataset.actor) && session.limits) {
          get('stop-reached').value=session.limits.stopReached || '';
          get('stop-broken').value=session.limits.stopBroken || '';
          updateLimits();
        }
      };
      const search = get('search');
      const icon = panel.querySelector('.roi-rf-icon');
      let loadedItems = [], loadedWorn = null, availableIds = [], loadSeq = 0, activeSource = source.value;
      // 僅供預覽。實際精煉仍以最新背包及倉庫快照核對。
      const levelsById = new Map();
      let shownChoices = [];
      const readFilters = () => ({
        includeWorn: Boolean(get('worn')?.checked),
        includeBound: Boolean(get('bound')?.checked),
        includeCards: Boolean(get('cards')?.checked),
        includeForged: Boolean(get('forged')?.checked),
      });
      const updatePreview = () => {
        const preview = get('preview');
        const id = Number(get('item').value);
        if (!id || !loadedItems.length) {
          preview.textContent = get('item').title;
          if (preview.textContent) preview.dataset.state = 'empty';
          else delete preview.dataset.state;
          return;
        }
        const min = +get('min').value, max = +get('max').value, target = +get('target').value;
        let count = 0;
        for (const [level, qty] of levelsById.get(id) ?? []) {
          if (level >= min && level <= max && level < target) count += qty;
        }
        const message = count ? `符合 ${count} 件` : '目前範圍無符合裝備';
        if (preview.textContent !== message) preview.textContent = message;
        preview.dataset.state = count ? 'match' : 'empty';
      };
      const renderChoices = () => {
        const previous = get('item').value;
        const query = search.value.trim().toLocaleLowerCase();
        const ids = availableIds.filter(entry => entry.id.includes(query) || entry.key.includes(query));
        if (ids.length !== shownChoices.length || ids.some((entry, i) => entry !== shownChoices[i])) {
          get('item').replaceChildren(...ids.map(entry => new Option(entry.name, entry.id)));
          if (ids.some(entry => entry.id === previous)) get('item').value = previous;
          shownChoices = ids;
        }
        const emptyNote = !ids.length && loadedItems.length ? (query ? '找不到符合關鍵字的裝備' : '無可精煉裝備') : '';
        get('item').title = emptyNote;
        get('item').dispatchEvent(new Event('change'));
      };
      const applyFilterChoices = (announce = false) => {
        if (!refinePack) return;
        const filters = readFilters();
        levelsById.clear();
        for (const item of loadedItems) {
          if (!refineFilterMatch(item, filters, loadedWorn)) continue;
          const id = item.itemId, level = item.refine || 0;
          if (!levelsById.has(id)) levelsById.set(id, new Map());
          const levels = levelsById.get(id);
          levels.set(level, (levels.get(level) || 0) + 1);
        }
        availableIds = [...levelsById.keys()]
          .filter(id => refineSteps(refinePack, id).length && (mode.value!=='smith' || refinePack.items.get(id)?.weaponType!=null))
          .map(id => {
            const name = refinePack.items.get(id).name || ('#' + id);
            return { id: String(id), name, key: name.toLocaleLowerCase() };
          });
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
        if (id) {
          const src = '/client/item/' + id + '.png';
          if (icon.getAttribute('src') !== src) icon.src = src;
        }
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
      const stopRun = () => {
        if (supplySession?.actor === Number(panel.dataset.actor) && supplySession.actor === Number(state.activeCharId)) {
          supplySession.stop = true;
          status('停止中，等待已送出的操作回覆');
        }
      };
      get('stop').onclick = stopRun;
      const applyMethod = async () => {
        const smith = mode.value==='smith';
        updateLimits();
        currentMode=mode.value;
        get('smith').hidden=!smith;
        get('rich').closest('label').hidden=smith;
        source.disabled=smith;
        if(smith) {
          source.value=activeSource='backpack';
          get('load').textContent='重新讀取';
          get('start').textContent='開始神工匠精練';
          get('target').max=String(readBackpackContext(true)?.s.character.skills?.WS_WEAPONREFINE || 1);
          if(+get('target').value>+get('target').max) get('target').value=get('target').max;
          loadedItems=[]; availableIds=[]; renderChoices();
          await loadChoices();
        } else {
          get('target').max='10';
          get('start').textContent=source.value==='warehouse'?'領料並精煉':'身上裝備精煉';
          applyFilterChoices();
        }
      };
      mode.onchange=invoke(async()=>{
        if(supplySession) {mode.value=currentMode;status('精煉進行中，請先停止再變更執行方式');return;}
        savePreferences();
        await applyMethod();
      });
      panel.setSmithSkill=skill=>{
        const option=mode.querySelector('option[value="smith"]');
        if (state.smithEntry === false && !supplySession) skill=0;
        if(skill>0 && !option) mode.append(new Option('神工匠武器精練','smith'));
        if(!skill && option) {
          option.remove();
          if(currentMode==='smith') {mode.value=preferences.mode;void applyMethod();}
        }
      };
      get('start').onclick=invoke(async()=>{
        if(supplySession) return;
        const {stopReached,stopBroken,note}=readLimits();
        const opts={mode:mode.value,background:background.checked,source:source.value,id:+get('item').value,min:+get('min').value,max:+get('max').value,target:+get('target').value,enriched:get('rich').checked,...readFilters()};
        if(note && opts.mode==='same') opts.mode='one';
        opts.stopReached=stopReached;
        opts.stopBroken=stopBroken;
        if(!opts.id || ![opts.min,opts.max,opts.target].every(Number.isInteger) || opts.target<1 || opts.target>10 || opts.min<0 || opts.max>9 || opts.max<opts.min || opts.min>=opts.target) throw Error('請先讀取裝備並確認精煉範圍');
        const bag=readBackpackContext(true);
        if(!bag || panel.dataset.actor!==String(state.activeCharId) || !panel.isConnected) throw Error('無法確認目前角色');
        const startBtn=get('start');
        if(mode.value==='smith') {
          const skill=bag.s.character.skills?.WS_WEAPONREFINE || 0;
          if(!skill || opts.target>skill || refinePack?.items.get(opts.id)?.weaponType==null)
            throw Error('請確認武器與技能可達目標');
          const worn=refineWornSet(bag.s);
          const uids=bag.s.inventory.filter(x=>x.itemId===opts.id && refineFilterMatch(x,opts,worn) &&
            (x.refine||0)>=opts.min && (x.refine||0)<=opts.max && (x.refine||0)<opts.target).map(x=>x.uid);
          if(!uids.length) throw Error('目前背包沒有符合條件的武器');
          const strategy=get('mode').value;
          const singleUid=strategy==='single' ? (uids.includes(hammerUid)?hammerUid:uids[0]) : null;
          startBtn.disabled=true;
          try {
            await beginSupplyRun(bag,{skill:true,background:opts.background,uids,singleUid,stopReached,stopBroken,keepOne:get('keep-one').checked,
              target:opts.target,repeat:strategy==='target',restock:get('restock').checked,keepGoing:get('continue').checked},status);
          } finally {
            startBtn.disabled=Boolean(supplySession);
          }
        } else {
          startBtn.disabled=true;
          try {
            await beginSupplyRun(bag,opts,status);
          } finally {
            startBtn.disabled=Boolean(supplySession);
          }
        }
      });
      panel.showSmith=async uid=>{
        if(supplySession) throw Error('精煉進行中，請先停止');
        const bag=readBackpackContext(true);
        const item=bag?.s.inventory.find(x=>x.uid===uid);
        const skill=bag?.s.character.skills?.WS_WEAPONREFINE || 0;
        if(!item || !skill) return;
        const seq=++smithSeq;
        hammerUid=uid; search.value=''; mode.value='smith'; source.value=activeSource='backpack'; panel.open=true;
        await applyMethod();
        if(seq!==smithSeq || supplySession || !panel.isConnected || panel.dataset.actor!==String(state.activeCharId) || mode.value!=='smith')return;
        if(+get('target').value<=(item.refine||0)) get('target').value=String(Math.min(skill,(item.refine||0)+1));
        get('item').value=String(item.itemId);
        get('item').dispatchEvent(new Event('change'));
        if(!get('item').value) status('這把武器未符合目前的納入條件');
      };
    }
    const skill=b.s.character.skills?.WS_WEAPONREFINE || 0;
    panel.setSmithSkill(skill);
    syncRefineProgress();
    for(const r of b.rows){
      const container=b.modern?r.row:r.row.firstElementChild;
      if(!container)continue;
      const existing=container.querySelector('[data-roi-hammer]');
      if(!skill || r.cat!=='weapon'||!r.st||r.st.locked||r.st.unidentified||r.st.broken||(r.st.refine||0)>=skill){existing?.remove();continue;}
      if (state.smithEntry === false && !supplySession) { existing?.remove(); continue; }
      if(existing?.dataset.roiHammer===String(r.uid))continue;
      existing?.remove();
      const hammer=document.createElement('button');hammer.type='button';hammer.className='roi-btn';hammer.dataset.roiHammer=r.uid;
      hammer.textContent='🔨';hammer.title='神工匠武器精練';hammer.setAttribute('aria-label','神工匠精練 '+r.name);
      hammer.onclick=e=>{e.stopPropagation();panel.showSmith(r.uid).catch(err=>{panel.open=true;panel.querySelector('[role=status]').textContent=err.message;});};
      container.append(hammer);
    }
  }
