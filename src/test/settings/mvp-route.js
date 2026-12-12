  // 地圖由遊戲的 mapRotation 執行。助手只編輯當前角色尚未套用的草稿。
  const routeSelect = 'select[aria-label="加入輪替的地圖"]';
  function nativeRouteControl() {
    const entries = [...document.querySelectorAll(routeSelect)].filter(visible);
    if (entries.length > 1) throw Error('有多個地圖輪替面板，請只保留一個');
    return entries[0];
  }

  function createMvpRoutePlanner({schedules, node, results, openRadar, closeRadar, isRadarOpen}) {
    const names = new Map();
    for (const maps of Object.values(schedules)) for (const [name,id] of maps) names.set(id,name);
    const details = node('details', null, 'mvp-rotation');
    const summary = node('summary');
    const title = node('span', '地圖輪替');
    const count = node('small');
    summary.append(title,count);
    const body = node('div', null, 'route-body');
    const actions = node('div', null, 'mvp-rotation-actions');
    const button = (text, action, label) => {
      const b = node('button',text);
      b.type = 'button';
      if (label) b.setAttribute('aria-label',label);
      b.onclick = () => { if (!busy) action(); };
      return b;
    };
    const status = node('div', null, 'route-message');
    status.setAttribute('role','status');
    function say(message, error = false) {
      status.textContent = message;
      status.dataset.error = String(error);
    }
    const list = node('ol',null,'mvp-rotation-list');
    const controls = node('div',null,'route-options');
    controls.innerHTML =
      '<label><input type="checkbox" data-flag="enabled">啟用輪替</label>' +
      '<label><input type="checkbox" data-flag="leaveAfterMvp">擊殺後換圖</label>' +
      '<label><input type="checkbox" data-flag="skipMvpDown">跳過重生中地圖</label>' +
      '<label><input type="checkbox" data-flag="bossWait">戰鬥中多等 <input type="number" data-time="bossWaitMin" min="0" max="60" aria-label="戰鬥延長分鐘"> 分</label>' +
      '<label><input type="checkbox" data-flag="stayForMvp">存活時多等 <input type="number" data-time="stayForMvpMin" min="1" max="120" aria-label="存活延長分鐘"> 分</label>';
    const defaults = () => ({enabled:true, maps:[], bossWait:true, bossWaitMin:10, leaveAfterMvp:true, stayForMvp:true, stayForMvpMin:10, skipMvpDown:true});
    let config = defaults(), allowed = new Map(), actor = null, epoch = -1, base = null, dirty = false, busy = false, revision = 0;
    let sourceName = '', shortcut;
    const load = button('讀取掛機設定', () => void transact('read'));
    const order = button('智慧排序', () => void transact('sort'));
    order.title = '依原生隊伍狀態排序，活著優先，再依重生倒數，未知保留原有相對順序';
    const save = button('填入原生草稿', () => void transact('write'));
    save.dataset.routeSave = '';
    actions.append(load, order, save);
    const tip = node('small','按下方「＋輪替」選圖。組隊由隊長帶隊，隊員掛機地圖需在清單內。填入後請按遊戲的「套用設定」。');
    body.append(actions,status,list,controls,tip);
    details.append(summary,body);
    results.before(details);
    controls.oninput = e => {
      const input = e.target;
      if (busy) return;
      if (input.dataset.flag) config[input.dataset.flag] = input.checked;
      if (input.dataset.time) config[input.dataset.time] = input.valueAsNumber;
      markEdited();
    };
    function markEdited() {
      dirty = true;
      say('已修改編排，尚未填入原生草稿');
    }
    function selectActor() {
      const current = positiveId(state.activeCharId);
      if (actor === current && epoch === refineIdentityEpoch) return;
      actor = current;
      epoch = refineIdentityEpoch;
      base = null;
      revision++;
      sourceName = '';
      if (shortcut) shortcut.querySelector('span').textContent = '開啟雷達選圖與排序';
      config = defaults();
      allowed.clear();
      dirty = false;
      say(current ? '新路線預設每圖 10 分鐘，可個別調整。已有輪替時會先合併預覽。' : '等待辨識目前角色', !current);
      paint();
    }
    function updateButton(b) {
      const selected = config.maps.some(m => m.mapId === b.dataset.routeMap);
      b.hidden = state.rotationEntry === false;
      b.disabled = busy || !actor;
      b.setAttribute('aria-pressed',String(selected));
      b.textContent = selected ? '✓ 輪替' : '＋輪替';
      b.title = (selected ? '從編排移除 ' : '加入地圖輪替 ') + b.dataset.routeMap;
    }
    function paint() {
      count.textContent = (sourceName ? sourceName + ' · ' : '') + config.maps.length + ' / 12 張';
      list.replaceChildren();
      for (const [i,stop] of config.maps.entries()) {
        const row = node('li');
        const info = allowed.get(stop.mapId);
        const name = names.get(stop.mapId) || info?.name || stop.mapId;
        const text = node('span', (i + 1) + '. ' + name);
        text.title = stop.mapId;
        const infoText = info?.tag || (base ? '無法加入' : '待讀取');
        const tag = node('small',infoText);
        if (info?.rank === 0) tag.dataset.alive = '';
        const minutes = node('input');
        minutes.type = 'number'; minutes.min = '1'; minutes.max = '600';
        minutes.setAttribute('aria-label',name + ' 停留分鐘');
        if (Number.isFinite(stop.minutes)) minutes.value = String(stop.minutes);
        minutes.oninput = () => { stop.minutes = minutes.valueAsNumber; markEdited(); };
        const move = delta => {
          config.maps.splice(i,1);
          if (delta) config.maps.splice(i+delta,0,stop);
          markEdited();
          paint();
        };
        const up = button('↑',()=>move(-1),name+' 往前');
        const down = button('↓',()=>move(1),name+' 往後');
        up.disabled = i === 0; down.disabled = i === config.maps.length-1;
        row.append(text,tag,minutes,'分',up,down,button('×',()=>move(0),'移除 '+name));
        list.append(row);
      }
      for (const input of controls.querySelectorAll('[data-flag]')) input.checked = config[input.dataset.flag];
      for (const input of controls.querySelectorAll('[data-time]')) {
        const n = config[input.dataset.time];
        input.value = Number.isFinite(n) ? String(n) : '';
      }
      for (const b of results.querySelectorAll('[data-route-map]')) updateButton(b);
    }
    function loadNative(editor, merge) {
      const r = editor.original;
      const native = r ? {
        enabled:r.enabled, maps:r.maps.map(m => ({...m})), bossWait:r.bossWait !== false, bossWaitMin:r.bossWaitMin ?? 10,
        leaveAfterMvp:!!r.leaveAfterMvp, stayForMvp:!!r.stayForMvp, stayForMvpMin:r.stayForMvpMin ?? 10, skipMvpDown:!!r.skipMvpDown
      } : defaults();
      const additions = merge ? config.maps.filter(m => !native.maps.some(n => n.mapId === m.mapId)) : [];
      if (native.maps.length + additions.length > 12) throw Error('合併後超過 12 張，請先移除幾張。原生草稿未變更');
      native.maps.push(...additions);
      config = native;
      sourceName = editor.name;
      base = editor.key;
      dirty = additions.length > 0;
      paint();
    }
    function readMounted() {
      selectActor();
      if (!actor || busy || dirty || !details.open) return;
      try {
        const select = nativeRouteControl();
        if (!select) return;
        const editor = routeEditor(select,actor);
        allowed = routeMapInfo(select,editor);
        loadNative(editor,false);
        say('已讀取本角草稿。新地圖每張預設 10 分鐘。');
      } catch (error) { say(error.message,true); }
    }
    function mapButton(id) {
      const b = button('',() => {
        selectActor();
        if (!actor || state.rotationEntry === false) return;
        details.open = true;
        readMounted();
        const index = config.maps.findIndex(m=>m.mapId===id);
        if (index >= 0) config.maps.splice(index,1);
        else if (config.maps.length >= 12) return say('輪替最多 12 張，請先移除一張',true);
        else config.maps.push({mapId:id, minutes:10});
        markEdited();
        paint();
        list.scrollTop = list.scrollHeight;
      });
      b.dataset.routeMap = id;
      updateButton(b);
      return b;
    }

    async function transact(action) {
      if (busy || state.rotationEntry === false) return;
      selectActor();
      if (!actor) return say('請先選擇角色',true);
      const ticket = revision;
      const abort = () => ticket !== revision || epoch !== refineIdentityEpoch || actor !== positiveId(state.activeCharId) ||
        document.hidden || !isRadarOpen() || !details.open || state.rotationEntry === false;
      const ensure = () => { if (abort()) throw Error('畫面或角色已變更，已取消'); };
      let submitted = false;
      try {
        if (action === 'read' && dirty && base !== null && !confirm('捨棄雷達內尚未填入的編排，重新讀取掛機設定？')) return;
        busy = true;
        body.inert = true;
        say('正在核對原生掛機設定…');
        const select = await openRouteSettings(abort);
        ensure();
        const editor = routeEditor(select,actor);
        const info = routeMapInfo(select,editor);
        if (action === 'read') {
          allowed = info;
          const merge = dirty && base === null && editor.original;
          if (base === null && dirty && !editor.original) {
            base = editor.key;
            sourceName = editor.name;
            paint();
          } else loadNative(editor,merge);
          return say(merge ? '已合併預覽，保留原生順序與選項。確認後可填入。' : '已讀取本角草稿，請核對輪替選項。');
        }
        if (base !== null && base !== editor.key) throw Error('原生輪替已被其他操作修改，請重新讀取後再編排');
        allowed = info;
        if (base === null && editor.original) {
          loadNative(editor,true);
          return say('已先合併原有輪替，保留原生分鐘數與開關。請核對後再操作。');
        }
        base = editor.key;
        sourceName = editor.name;
        if (action === 'sort') {
          if (config.maps.length < 2) return say('請先加入至少兩張地圖',true);
          const rank = m => info.get(m.mapId)?.rank ?? Infinity;
          config.maps.sort((a,b) => rank(a)-rank(b));
          dirty = true;
          paint();
          return say(config.maps.some(m=>Number.isFinite(rank(m))) ? '活著優先，再依重生倒數，未知排最後。請確認順序。' : '沒有可用的隊伍計時，保留原順序。');
        }
        const next = buildMvpRotation(config,info);
        ensure();
        const latest = routeEditor(select,actor);
        if (latest.key !== base || latest.name !== sourceName || nativeRouteControl() !== select) throw Error('掛機設定已變更，請重新讀取');
        const expected = JSON.stringify(next);
        if (expected !== base) {
          submitted = true;
          latest.props.update({mapRotation:next});
          // 只驗證已提交的 React 草稿。即使重繪逾時也不重送、不按「套用設定」。
          const confirmed = await waitForUi(() => {
            const el = nativeRouteControl();
            if (!el) return null;
            const current = routeEditor(el,actor);
            return current.name === sourceName && current.key === expected ? el : null;
          }, {root:document.getElementById('root') || document.body, shouldAbort:abort});
          ensure();
          if (!confirmed) throw Error('未確認草稿更新');
        }
        base = expected;
        dirty = false;
        syncRoute();
        if (shortcut) shortcut.querySelector('span').textContent = '已填入 ' + next.maps.length + ' 張，請按「套用設定」' + (next.enabled?'':'（輪替關閉）');
        say('已填入掛機設定，請按「套用設定」');
        closeRadar();
        nativeRouteControl()?.closest('fieldset')?.scrollIntoView?.({block:'center'});
      } catch (error) {
        if (ticket === revision) say(error.message + (submitted ? '，請檢查原生草稿，未重送' : ''),true);
      } finally {
        busy = false;
        body.inert = false;
        selectActor();
        paint();
      }
    }

    function openRoute() {
      if (state.rotationEntry === false) return;
      openRadar();
      details.open = true;
      readMounted();
      summary.focus({preventScroll:true});
    }
    details.ontoggle = () => { if (details.open) readMounted(); else revision++; };
    function syncRoute() {
      selectActor();
      const enabled = state.rotationEntry !== false;
      if (details.hidden === enabled) {
        details.hidden = !enabled;
        if (!enabled) { revision++; details.open = false; }
        for (const b of results.querySelectorAll('[data-route-map]')) updateButton(b);
      }
      const selectors = enabled ? [...document.querySelectorAll(routeSelect)].filter(visible) : [];
      const field = selectors.length === 1 && selectors[0].closest('fieldset');
      if (shortcut && (!field || shortcut.parentElement !== field)) { shortcut.remove(); shortcut = null; }
      if (!field || shortcut) return;
      shortcut = node('div');
      shortcut.dataset.roiSettingsTools = 'mvp-route';
      const edit = button('🧭 編排 MVP 輪替', openRoute);
      edit.className = 'xp-btn small';
      shortcut.append(edit,' ',node('span','開啟雷達選圖與排序'));
      const legend = field.querySelector(':scope > legend');
      if (legend) legend.after(shortcut);
      else field.prepend(shortcut);
    }
    syncRoute();
    return {openRoute, syncRoute, mapButton, selectActor, cancel:()=>{revision++;}};
  }
  function routeEditor(select, actor) {
    if (!actor || actor !== positiveId(state.activeCharId) || !visible(select)) throw Error('請確認目前角色與掛機設定');
    const target = [...document.querySelectorAll('select[aria-label="編輯哪隻角色的掛機設定"]')].filter(visible);
    const owner = getCommittedProps(select, p => p.characterId != null && p.snap?.character && typeof p.save === 'function');
    if (!owner || positiveId(owner.characterId) !== actor || target.some(el => positiveId(el.value) !== actor)) {
      throw Error('掛機設定的編輯角色與目前角色不符，請切回本角');
    }
    const props = getCommittedProps(select, p => typeof p.update === 'function' && typeof p.draft?.lockMap === 'string');
    if (!props) throw Error('讀不到原生地圖輪替草稿，請重新開啟掛機設定');
    const original = props.draft.mapRotation;
    const maps = original?.maps ?? [];
    if (original != null && (!Array.isArray(original.maps) || typeof original.enabled !== 'boolean' ||
        maps.length > 12 || new Set(maps.map(m => m?.mapId)).size !== maps.length ||
        maps.some(m => typeof m?.mapId !== 'string' || !m.mapId || !Number.isInteger(m.minutes) || m.minutes < 1 || m.minutes > 600))) {
      throw Error('原生輪替清單尚未填寫完整，請先檢查地圖及停留分鐘');
    }
    return {props, original, maps, key: JSON.stringify(original ?? null), name: owner.snap.character.name};
  }

  // 只走可見、可辨識的原生導覽。計時器是等待上限，不以固定秒數推定換頁完成。
  async function openRouteSettings(shouldAbort) {
    const clicked = new Set();
    let ended = false;
    const press = (key, selector, match) => {
      const buttons = [...document.querySelectorAll(selector)].filter(b => visible(b) && !b.disabled && match(b));
      if (buttons.length > 1) throw Error('有多個掛機設定入口，請先手動開啟「基本 → 地圖輪替」');
      if (!buttons.length) return false;
      if (!clicked.has(key)) {
        clicked.add(key);
        // waitForUi 先做首次檢查才掛監聽，避免漏掉原生按鈕同步完成的畫面更新。
        queueMicrotask(() => {
          if (!ended && !shouldAbort() && visible(buttons[0]) && !buttons[0].disabled && match(buttons[0])) buttons[0].click();
        });
      }
      return true;
    };
    const select = await waitForUi(expired => {
      const control = nativeRouteControl();
      if (control || expired) return control;
      if (press('expand','fieldset > legend button[aria-expanded="false"]', b => /^▶?\s*地圖輪替$/.test(clean(b.textContent)))) return null;
      if (press('basic','[role="tablist"][aria-label="OpenKore 設定檔"] button,[role="tabpanel"][aria-label="掛機設定"] nav[aria-label="設定分類"] button',
        b => clean(b.textContent) === '基本' && b.getAttribute('aria-selected') !== 'true' && b.getAttribute('aria-current') !== 'page')) return null;
      if (press('auto', 'nav[aria-label="主選單"] button,[role="tablist"][aria-label="冒險"] [role="tab"]',
        b => clean(b.firstChild?.textContent) === '掛機設定' && b.getAttribute('aria-selected') !== 'true' && b.getAttribute('aria-pressed') !== 'true')) return null;
      press('adventure','nav[aria-label="主選單"] button', b => b.getAttribute('aria-pressed') === 'false' &&
        /^冒險(?:Alt\+Q)?$/.test(clean(b.textContent).replace(/^[^\u4e00-\u9fff]+/, '')));
      return null;
    }, {root:document.getElementById('root') || document.body, timeout:4000, shouldAbort}).finally(()=>{ended=true;});
    if (!select) throw Error('請開啟「掛機設定 → 基本 → 地圖輪替」再重試，選圖已保留');
    return select;
  }

  function routeMapInfo(select, editor) {
    const available = new Map();
    const note = text => {
      if (/MVP 活著/.test(text)) return {rank:0, tag:'活著'};
      const minutes = [...text.matchAll(/(?:MVP 約|還有約)\s*(\d+)\s*分鐘/g)].map(m => Number(m[1]));
      if (minutes.length) return {rank:Math.min(...minutes), tag:'約 ' + Math.min(...minutes) + ' 分後'};
      if (text.includes('沒有 MVP')) return {rank:Infinity, tag:'一般地圖'};
      return {rank:Infinity, tag:text.includes('還沒開始計時') ? '尚未計時' : '時間未知'};
    };
    for (const opt of select.options) {
      if (!opt.value || opt.disabled || opt.closest('optgroup[disabled]')) continue;
      const text = clean(opt.textContent);
      available.set(opt.value,{name:text.split('・MVP ')[0], ...note(text)});
    }
    const rows = select.closest('fieldset')?.querySelectorAll('ol > li') ?? [];
    editor.maps.forEach(({mapId}, i) => {
      const row = rows[i];
      const label = row?.querySelector('input[aria-label$=" 待幾分鐘"]')?.getAttribute('aria-label');
      const timer = row?.querySelector('[aria-label^="MVP 狀態 "]');
      const known = timer?.getAttribute('aria-label') === 'MVP 狀態 ' + mapId;
      available.set(mapId,{ name:label?.replace(/ 待幾分鐘$/, '') || mapId, ...note(known ? clean(timer.textContent) : '') });
    });
    return available;
  }

  function buildMvpRotation(config, available) {
    const {maps,enabled,bossWait,bossWaitMin,leaveAfterMvp,stayForMvp,stayForMvpMin,skipMvpDown}=config;
    const int = (n,min,max) => Number.isInteger(n) && n >= min && n <= max;
    if (maps.length > 12 || (enabled && maps.length < 2)) throw Error('啟用輪替需 2～12 張不同地圖');
    if (new Set(maps.map(m=>m.mapId)).size !== maps.length) throw Error('同一張地圖只能加入一次');
    for (const m of maps) {
      if (!available.has(m.mapId)) throw Error('原生輪替不支援 ' + m.mapId + '，請移除這張地圖');
      if (!int(m.minutes,1,600)) throw Error('每張地圖的停留時間需為 1～600 分鐘的整數');
    }
    if (!int(bossWaitMin,0,60) || !int(stayForMvpMin,1,120)) throw Error('戰鬥延長需為 0～60 分鐘，存活延長需為 1～120 分鐘');
    return {enabled, maps:maps.map(({mapId,minutes})=>({mapId,minutes})),
      ...(!bossWait ? {bossWait:false} : {}), ...(bossWaitMin !== 10 ? {bossWaitMin} : {}),
      ...(leaveAfterMvp ? {leaveAfterMvp:true} : {}), ...(stayForMvp ? {stayForMvp:true} : {}),
      ...(stayForMvpMin !== 10 ? {stayForMvpMin} : {}), ...(skipMvpDown ? {skipMvpDown:true} : {})};
  }
