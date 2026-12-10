
  function readMonsterRules(draft) {
    const { monsterRules = [], targets, escape } = draft;
    const rules = monsterRules.map((rule) => ({ ...rule }));
    const ids = new Set(rules.map((rule) => rule.monsterId));
    for (const [list, action] of [[targets.blacklist, 'defend'], [escape.dangerMonsters, 'attack']]) {
      for (const monsterId of list) {
        if (ids.has(monsterId)) continue;
        ids.add(monsterId);
        rules.push(action === 'defend' ? { monsterId, action } : { monsterId, action, escape: 'sight' });
      }
    }
    return rules;
  }

  const itemIds = (list) => Array.isArray(list)
    ? [...new Set(list.map((item) => Number(item?.itemId ?? item?.id ?? item)).filter((id) => Number.isSafeInteger(id) && id > 0))]
    : [];
  const listItems = (rule) => itemIds(Array.isArray(rule) ? rule : rule?.items);
  const storageRule = (rule) => ({
    enabled: false, abovePercent: 70, ...(Array.isArray(rule) ? {} : rule), items: listItems(rule)
  });

  function lootSupplyIds(draft) {
    return new Set([
      ...itemIds(draft.restock), ...itemIds(draft.townBuy), ...itemIds(draft.cureItems),
      ...itemIds(draft.autoBuy?.potions), ...itemIds(draft.autoBuy?.gems), ...itemIds([draft.autoBuy?.arrows?.itemId]),
      ...[draft.hpPotion, draft.spPotion, draft.buffPotion].flatMap((rule) => [...listItems(rule), ...itemIds([rule?.itemId])])
    ]);
  }

  let lootPack;
  let PACK_ITEMS_MAP = null;
  function ensurePackItemsLoaded() {
    if (PACK_ITEMS_MAP) return;
    try { void loadLootPack().catch(() => log("loot", "無法預載掉落資料")); } catch { log("loot", "無法開始預載掉落資料"); }
  }
  function loadLootPack() {
    const link = document.querySelector('link[rel="modulepreload"][href^="/assets/pack-"]');
    if (!link) throw Error('找不到遊戲的地圖資料');
    lootPack ??= import(link.href).then((module) => {
      const pack = Object.values(module).find((value) => Array.isArray(value?.maps) && Array.isArray(value.monsters) && Array.isArray(value.items));
      if (!pack) throw Error('無法辨識遊戲的地圖資料');
      const itemsMap = new Map(pack.items.map((item) => [item.id, item]));
      PACK_ITEMS_MAP = itemsMap;
      for (const it of pack.items) {
        if (it?.id && it.name && !ITEM_NAME_CACHE.has(it.id)) ITEM_NAME_CACHE.set(it.id, clean(it.name));
      }
      return {
        maps: new Map(pack.maps.map((map) => [map.id, map])),
        monsters: new Map([...(pack.summons ?? []), ...pack.monsters].map((monster) => [monster.id, monster])),
        items: itemsMap,
        refineServices: pack.refineServices,
        refine: pack.refine
      };
    }).catch((error) => { lootPack = null; throw error; });
    return lootPack;
  }

  function getMapLoot(pack, mapId) {
    const map = pack.maps.get(mapId);
    if (!map || !Array.isArray(map.spawns)) throw Error('找不到目前掛機地圖的掉落資料');
    const pending = [...map.spawns, ...(map.timed ?? [])].map((spawn) => spawn.monsterId);
    const seen = new Set(), loot = new Map();
    for (const id of pending) {
      if (seen.has(id)) continue;
      seen.add(id);
      const monster = pack.monsters.get(id);
      if (!monster) continue;
      for (const skill of monster.skills ?? []) {
        if (skill.skill === 'NPC_METAMORPHOSIS') pending.push(...(skill.vals ?? []));
      }
      // 道具設定的「本圖掉落」使用怪物的一般掉落清單。
      for (const drop of monster.drops ?? []) {
        const item = pack.items.get(drop?.itemId);
        if (item) loot.set(item.id, item.name);
      }
    }
    return loot;
  }

  const lootSyncPanels = new WeakMap();
  const lootItemGroupSelector = '[role="group"][aria-label="道具設定的複製與匯出匯入"]';
  const lootOpenKoreSelector = '[role="tablist"][aria-label="OpenKore 設定檔"]';
  const monsterSyncPanels = new WeakMap();
  const monsterSelectSelector = 'select[aria-label="怪物控制：加入怪物"]';
  const monsterSyncModes = {
    off: '關閉自動同步',
    add: '自動新增本地圖怪物',
    replace: '自動換成只有本地圖怪物'
  };
  const lootModes = ['off', 'store', 'valuable'];
  const lootOres = new Set([984, 985, 756, 757, 1010, 1011]);
  const isValuableLoot = (id, name = '') => classifyItem(id, name).cat === 'card' || lootOres.has(id)
    || state.whMarks[id] === 'lock' || state.customProtectWords.some((word) => word && name.includes(word));

  const lootCategoryLabels = { consumable: '消耗品', equipment: '裝備', card: '卡片', other: '其他' };
  const lootCategoryModes = {
    off: '保留原設定', store: '全部存倉', priority: '優先撿取＋存倉', valuable: '僅貴重物優先撿取＋存倉'
  };

  function lootCategory(id, name, pack) {
    const item = pack.items.get(id);
    if (item?.category === 'card') return 'card';
    if (item?.category === 'equipment') return 'equipment';
    if (item?.category === 'consumable') return 'consumable';
    const cat = classifyItem(id, name).cat;
    return cat === 'weapon' || cat === 'armor' ? 'equipment'
      : cat === 'card' || cat === 'consumable' ? cat : 'other';
  }

  function buildCategoryLootPatch(draft, loot, pack, modes) {
    const storage = storageRule(draft.autoStorage);
    const priority = listItems(draft.lootPriority);
    const configured = new Set([
      ...storage.items, ...priority, ...listItems(draft.autoSell), ...listItems(draft.lootFilter),
      ...lootSupplyIds(draft)
    ]);
    const stored = [], prioritized = [];
    const counts = Object.fromEntries(Object.keys(lootCategoryLabels).map((cat) => [cat, 0]));
    let preserved = 0;
    for (const [id, name] of loot) {
      const category = lootCategory(id, name, pack);
      const mode = modes[category];
      if (mode === 'off' || !Object.hasOwn(lootCategoryModes, mode)) continue;
      if (mode === 'valuable' && !isValuableLoot(id, name)) continue;
      if (configured.has(id)) {
        preserved++;
        continue;
      }
      counts[category]++;
      stored.push(id);
      if (mode === 'priority' || mode === 'valuable') prioritized.push(id);
    }
    if ((stored.length && storage.items.length + stored.length > 2000)
      || (prioritized.length && priority.length + prioritized.length > 500)) {
      throw Error('分類設定會超過存倉或優先撿取上限，請縮小範圍');
    }
    const patch = {};
    if (stored.length) {
      patch.autoStorage = { ...storage, items: [...storage.items, ...stored] };
    }
    if (prioritized.length) {
      const rule = draft.lootPriority;
      patch.lootPriority = { ...(Array.isArray(rule) ? {} : rule), items: [...priority, ...prioritized] };
    }
    return { patch, counts, added: stored.length, preserved };
  }

  function readOpenKoreSection(anchor, title, match) {
    if (!anchor) return null;
    const section = (props) => {
      if (!Array.isArray(props?.children)) return null;
      const content = props.children.find(child => child?.props?.title === title)?.props.children;
      const children = Array.isArray(content) ? content : [content];
      return children.find(child => match(child?.props))?.props ?? null;
    };
    return section(getCommittedProps(anchor, props => Boolean(section(props))));
  }

  const isMonsterDraft = (props) => typeof props?.update === 'function' && props.draft?.targets && props.draft?.escape;

  function markLocalMonsterNames(select) {
    const cells = select.parentElement?.querySelectorAll('table.mc-table > tbody > tr > td.mc-name');
    if (!cells?.length) return;
    const editor = getCommittedProps(select, isMonsterDraft);
    const monsters = editor?.mapMonsters;
    const ids = new Set(Array.isArray(monsters)
      ? monsters.map(entry => positiveId(entry?.id ?? entry?.monsterId ?? entry)).filter(Boolean)
      : []);
    for (const cell of cells) {
      // 遊戲以 monsterId 作為列的 React key，同名與調整順序都不影響判別。
      const id = positiveId(getReactFiber(cell.parentElement)?.key);
      cell.toggleAttribute('data-roi-local-monster', ids.has(id));
    }
  }

  function buildMonsterSyncPatch(draft, ids, mode) {
    if (!ids.length) return { message: '目前地圖沒有可同步的怪物，草稿未變更' };
    const rules = readMonsterRules(draft);
    const mapIds = new Set(ids);
    const retained = mode === 'replace' ? rules.filter((rule) => mapIds.has(Number(rule.monsterId))) : rules;
    const existing = new Set(retained.map((rule) => Number(rule.monsterId)));
    const missing = ids.filter((id) => !existing.has(id));
    const removed = rules.length - retained.length;
    if (!missing.length && !removed) return { message: '本圖怪物都已設定，草稿未變更' };
    if (retained.length + missing.length > 200) {
      return { message: '同步會超過 200 隻上限，草稿未變更' };
    }
    return {
      patch: {
        monsterRules: [...retained, ...missing.map((monsterId) => ({ monsterId, action: 'attack' }))],
        targets: { ...draft.targets, blacklist: [] },
        escape: { ...draft.escape, dangerMonsters: [] }
      },
      message: `新增 ${missing.length} 隻，保留 ${retained.length} 隻${removed ? `，移除 ${removed} 隻非本圖怪物` : ''}，請按「套用設定」`
    };
  }

  function createMonsterSyncPanel(anchor, openKore) {
    const syncBar = element('div', null, 'margin-bottom:6px;');
    syncBar.className = 'roi-toolbar';
    syncBar.dataset.roiMonSyncBar = '';
    const select = element('select');
    select.className = 'xp-input roi-select';
    select.dataset.roiMonMode = '';
    select.disabled = true;
    for (const [value, text] of Object.entries(monsterSyncModes)) {
      const option = element('option', text);
      option.value = value;
      select.append(option);
    }
    const label = element('label', '同步本圖怪物 ', 'display:inline-flex;align-items:center;gap:6px;');
    label.append(select);
    const addNow = element('button', '立即補齊本圖怪物');
    addNow.type = 'button';
    addNow.className = 'roi-btn roi-btn-sm';
    const status = element('span');
    status.className = 'roi-status';
    status.dataset.roiMonStatus = '';
    status.setAttribute('role', 'status');
    syncBar.append(label, addNow, status);
    const validateMode = (value) => {
      if (typeof value === 'boolean') return value ? 'add' : 'off';
      if (typeof value !== 'string' || !Object.hasOwn(monsterSyncModes, value)) throw Error('怪物同步模式格式不符');
      return value;
    };
    const settingKey = (id) => 'roi-monster-auto-map-v1:' + id;
    const target = () => {
      const visibleEditor = syncBar.isConnected && syncBar.parentElement?.querySelector(monsterSelectSelector);
      return visibleEditor || openKore || anchor.querySelector(monsterSelectSelector);
    };
    const readActor = (node) => {
      const context = node && getCommittedProps(node, (props) => props.snap?.character &&
        (positiveId(props.characterId) || snapshotCharacterId(props.snap)));
      return positiveId(context?.characterId) || snapshotCharacterId(context?.snap);
    };
    let boundId = null, mode = 'off', lastMap = null;
    const sync = (node, manual = false) => {
      if (!node || (!manual && mode === 'off') || document.hidden) return;
      const props = (node !== openKore && getCommittedProps(node, isMonsterDraft)) ||
        readOpenKoreSection(openKore, '怪物控制', isMonsterDraft);
      const map = props?.draft.lockMap;
      if (!map) {
        if (manual) status.textContent = '無法確認目標地圖，草稿未變更';
        return;
      }
      if (!manual && map === lastMap) return;
      const raw = props.mapMonsters;
      const ids = Array.isArray(raw) && raw.map((entry) => positiveId(entry?.id ?? entry?.monsterId ?? entry));
      if (!ids || ids.includes(null)) {
        if (status.textContent !== '無法確認本圖怪物清單，草稿未變更') status.textContent = '無法確認本圖怪物清單，草稿未變更';
        return;
      }
      const { message, patch } = buildMonsterSyncPatch(props.draft, [...new Set(ids)], manual ? 'add' : mode);
      if (patch) props.update(patch);
      if (!manual) lastMap = map;
      status.textContent = message;
      return patch ? 'updated' : undefined;
    };
    const tick = (host) => {
      if (host && syncBar.parentElement !== host) host.prepend(syncBar);
      try {
        const node = target();
        const id = readActor(node);
        select.disabled = addNow.disabled = id === null;
        if (id !== boundId) {
          boundId = id;
          mode = id === null ? 'off' : readValidatedSetting(settingKey(id), validateMode, 'off');
          select.value = mode;
          lastMap = null;
          status.textContent = '';
        }
        if (id === null && host && !status.textContent) status.textContent = '尚未讀到正在編輯的角色';
        return sync(node);
      } catch (error) {
        if (!(error instanceof FiberTraversalTimeout)) log('monster', error);
      }
    };
    addNow.onclick = () => {
      try {
        const node = target();
        const id = readActor(node);
        if (id === null || id !== boundId) { tick(); return; }
        sync(node, true);
      } catch (error) {
        status.textContent = error.message;
      }
    };
    select.onchange = () => {
      try {
        const node = target();
        const id = readActor(node);
        if (id === null || id !== boundId) { tick(); return; }
        const next = validateMode(select.value);
        GM_setValue(settingKey(id), next);
        mode = next;
        lastMap = null;
        if (mode === 'off') status.textContent = '已關閉怪物自動同步';
        else sync(node);
      } catch (error) {
        select.value = mode;
        status.textContent = error.message;
      }
    };
    return tick;
  }

  function mountSettingsTools() {
    const itemGroup = document.querySelector(lootItemGroupSelector);
    const openKore = document.querySelector(lootOpenKoreSelector);
    const lootAnchor = openKore ?? itemGroup;
    if (lootAnchor && !lootSyncPanels.has(lootAnchor)) {
      const box = document.createElement('div');
      box.className = 'roi-toolbar roi-loot-panel';
      box.dataset.roiSettingsTools = '';
      const status = document.createElement('span');
      status.className = 'roi-status';
      status.setAttribute('role', 'status');
      const setStatus = (text, tone = '') => {
        status.textContent = text;
        if (tone) status.dataset.state = tone;
        else delete status.dataset.state;
      };
      const isDraft = (x) => typeof x?.update === 'function' && x.draft && x.snap?.character;
      const getProps = () => {
        // OpenKore 切離道具頁時會卸載面板，設定容器仍持有這一版草稿的道具區 props。
        const section = readOpenKoreSection(openKore, '道具設定', isDraft);
        const group = openKore ? document.querySelector(lootItemGroupSelector) : lootAnchor;
        const p = section || (group && getCommittedProps(group, isDraft));
        if (!p) throw Error('無法讀取設定草稿');
        return p;
      };
      const settingsKey = 'roi-loot-category-map-v1';
      const selects = new Map(), counters = new Map();
      const auto = element('input');
      auto.type = 'checkbox';
      auto.dataset.roiLootAuto = '';
      auto.disabled = true;
      const autoLabel = element('label', '隨地圖自動設定 ');
      autoLabel.style.gridColumn = '1 / -1';
      autoLabel.prepend(auto);
      box.append(autoLabel);
      let boundCharacter = null, preferences = null, lastAutoKey = null, request = 0;
      const characterKey = (p) => String(p.snap.character.id ?? p.snap.character.name);
      const getPreferences = (key) => {
        const all = readValidatedSetting(settingsKey, validateCategoryProfiles, {});
        const saved = plainObject(all) && plainObject(all[key]) ? all[key] : null;
        const legacy = GM_getValue('roi-loot-auto-map', 'off');
        const legacyMode = lootModes.includes(legacy) ? legacy : 'off';
        const modes = Object.fromEntries(Object.keys(lootCategoryLabels).map((cat) => [
          cat, saved && Object.hasOwn(lootCategoryModes, saved.modes?.[cat]) ? saved.modes[cat] : legacyMode
        ]));
        return { enabled: saved ? saved.enabled === true : legacyMode !== 'off', modes };
      };
      const bindCharacter = (p) => {
        const key = characterKey(p);
        auto.disabled = false;
        if (boundCharacter === key) return;
        boundCharacter = key;
        preferences = getPreferences(key);
        auto.checked = preferences.enabled;
        for (const [cat, select] of selects) select.value = preferences.modes[cat];
        for (const counter of counters.values()) counter.textContent = '—';
        lastAutoKey = null;
        request++;
      };
      const saveSettings = (prefs) => {
        const all = readValidatedSetting(settingsKey, salvageCategoryProfiles, {});
        const next = plainObject(all) ? { ...all } : {};
        next[boundCharacter] = prefs;
        GM_setValue(settingsKey, validateCategoryProfiles(next));
        preferences = prefs;
        lastAutoKey = null;
        request++;
      };
      const sync = async (before) => {
        let pendingKey = null, token = null;
        try {
          const id = boundCharacter, mapId = before.draft.lockMap;
          const modes = { ...preferences.modes };
          pendingKey = JSON.stringify([id, mapId, modes]);
          if (!preferences.enabled || !mapId || pendingKey === lastAutoKey) return;
          token = ++request;
          lastAutoKey = pendingKey;
          setStatus('讀取本圖掉落…');
          const pack = await loadLootPack();
          if (token !== request || !lootAnchor.isConnected) return;
          const current = getProps();
          if (characterKey(current) !== id || current.draft.lockMap !== mapId) {
            lastAutoKey = null;
            return;
          }
          const loot = getMapLoot(pack, mapId);
          const result = buildCategoryLootPatch(current.draft, loot, pack, modes);
          if (result.added) current.update(result.patch);
          for (const [cat, count] of Object.entries(result.counts)) counters.get(cat).textContent = count + ' 種';
          const summary = `新增 ${result.added} 種，保留既有設定 ${result.preserved} 種`;
          const storageNote = result.patch.autoStorage?.enabled === false ? '（回城存倉目前關閉）' : '';
          setStatus(result.added ? summary + '，請按「套用設定」' + storageNote : summary, 'ok');
        } catch (error) {
          if (token !== null && (token !== request || !lootAnchor.isConnected)) return;
          if (error instanceof FiberTraversalTimeout && pendingKey === lastAutoKey) lastAutoKey = null;
          setStatus('⚠️ ' + error.message, 'error');
        }
      };
      for (const [cat, label] of Object.entries(lootCategoryLabels)) {
        const select = element('select');
        select.className = 'xp-input roi-select';
        select.style.cssText = 'width:100%;min-width:0;max-width:100%';
        select.setAttribute('aria-label', label + '自動設定');
        for (const [value, text] of Object.entries(lootCategoryModes)) {
          const option = element('option', text); option.value = value; select.append(option);
        }
        const counter = element('span', '—');
        counter.className = 'roi-pill';
        counters.set(cat, counter); selects.set(cat, select);
        const categoryLabel = element('label', label);
        select.id = 'roi-loot-category-' + cat;
        categoryLabel.htmlFor = select.id;
        box.append(categoryLabel, select, counter);
        select.onchange = () => {
          try {
            const p = getProps();
            if (characterKey(p) !== boundCharacter) { bindCharacter(p); return; }
            saveSettings({ ...preferences, modes: { ...preferences.modes, [cat]: select.value } });
            if (preferences.enabled) void sync(p);
          } catch (error) {
            select.value = preferences.modes[cat];
            setStatus('⚠️ ' + error.message, 'error');
          }
        };
      }
      auto.onchange = () => {
        try {
          const p = getProps();
          if (characterKey(p) !== boundCharacter) { bindCharacter(p); return; }
          saveSettings({ ...preferences, enabled: auto.checked });
          if (preferences.enabled) void sync(p);
          else setStatus('已關閉自動設定');
        } catch (error) {
          auto.checked = preferences?.enabled === true;
          setStatus('⚠️ ' + error.message, 'error');
        }
      };
      const note = element('span', '只設定本圖掉落中尚未設定的道具。', 'grid-column:1 / -1;color:var(--roi-muted)');
      status.style.gridColumn = '1 / -1';
      box.append(note, status);
      const tick = (group) => {
        if (group && box.parentElement !== group) group.append(box);
        try {
          const p = getProps();
          bindCharacter(p);
          if (preferences.enabled) void sync(p);
        } catch (error) {
          if (!(error instanceof FiberTraversalTimeout)) auto.disabled = true;
        }
      };
      lootSyncPanels.set(lootAnchor, tick);
    }

    const monsterSelects = document.querySelectorAll(monsterSelectSelector);
    for (const select of monsterSelects) markLocalMonsterNames(select);
    // 分圖覆寫也會掛載同款編輯器，其怪物清單屬於覆寫範圍。
    const monSel = [...monsterSelects].find(select => !select.closest('[aria-label^="依地圖另外設定"]'));
    const monHost = monSel?.parentElement;
    const monAnchor = openKore ?? monHost;
    if (monHost && !monHost.querySelector('[data-roi-mon-modes]')) {
      const toolbar = element('div', '', 'display:grid;gap:6px;margin-top:6px;width:100%;');
      toolbar.className = 'roi-toolbar';
      toolbar.dataset.roiMonModes = '';
      toolbar.dataset.roiSettingsTools = '';
      const status = element('span');
      status.className = 'roi-status';
      status.setAttribute('role', 'status');
      const setModeStatus = (text, tone = '') => {
        status.textContent = text;
        if (tone) status.dataset.state = tone;
        else delete status.dataset.state;
      };
      const applyMode = (field, value, label) => {
        try {
          const editor = getCommittedProps(monHost.querySelector(monsterSelectSelector), isMonsterDraft);
          if (!editor) { setModeStatus('無法讀取怪物設定草稿', 'warn'); return; }
          const { targets, escape } = editor.draft;
          const rules = readMonsterRules(editor.draft);
          if (!rules.length) { setModeStatus('請先加入怪物', 'warn'); return; }
          if (rules.length > 200) { setModeStatus('超過 200 隻上限，草稿未變更', 'warn'); return; }
          if (rules.every(rule => (rule[field] ?? '') === value)) {
            setModeStatus('全部已是「' + label + '」');
            return;
          }
          for (const rule of rules) {
            if (value) rule[field] = value;
            else delete rule[field];
          }
          editor.update({ monsterRules: rules, targets: { ...targets, blacklist: [] }, escape: { ...escape, dangerMonsters: [] } });
          setModeStatus('已將 ' + rules.length + ' 隻怪物設為「' + label + '」，請按「套用設定」', 'ok');
        } catch (error) {
          setModeStatus(error.message, 'error');
        }
      };
      const addGroup = (field, title, modes) => {
        const row = element('div', '', 'display:flex;gap:4px;flex-wrap:wrap;align-items:center');
        row.setAttribute('role', 'group');
        row.setAttribute('aria-label', title);
        row.append(element('span', title, 'min-width:56px;font-weight:600;color:var(--roi-muted);'));
        for (const [value, label] of modes) {
          const button = element('button', label);
          button.type = 'button';
          button.className = 'roi-btn roi-btn-sm';
          button.onclick = () => applyMode(field, value, label);
          row.append(button);
        }
        toolbar.append(row);
      };
      const attackModes = [
        ['attack', '主動打'], ['priority', '優先打'], ['defend', '被打才還手'], ['lure', '引怪']
      ];
      const localRow = element('div');
      const localAction = element('select');
      localAction.className = 'xp-input roi-select';
      localAction.setAttribute('aria-label', '本圖攻擊方式');
      for (const [value, label] of attackModes) {
        const option = element('option', value === 'defend' ? '不主動打（被打才還手）' : label);
        option.value = value;
        localAction.append(option);
      }
      localAction.value = 'defend';
      const applyLocal = element('button', '套用到本圖草稿');
      applyLocal.type = 'button';
      applyLocal.className = 'roi-btn roi-btn-sm';
      const scope = element('span');
      scope.dataset.roiAttackMap = '';
      localRow.append(scope, localAction, applyLocal);
      toolbar.append(localRow);
      applyLocal.onclick = () => {
        try {
          const editor = getCommittedProps(monHost.querySelector(monsterSelectSelector), isMonsterDraft);
          const map = editor?.draft.lockMap;
          const key = localAction.value;
          const raw = editor?.mapMonsters;
          if (!map || map !== scope.dataset.map || !Array.isArray(raw) || !attackModes.some(([value]) => value === key)) {
            setModeStatus('請確認目標地圖後再套用，草稿未變更', 'warn'); return;
          }
          const ids = new Set(raw.map(entry => positiveId(entry?.id ?? entry?.monsterId ?? entry)));
          if (ids.has(null)) { setModeStatus('無法確認本圖怪物，草稿未變更', 'warn'); return; }
          const draft = editor.draft;
          const rules = readMonsterRules(draft);
          const local = rules.filter(rule => ids.has(Number(rule.monsterId)));
          const changed = local.filter(rule => rule.action !== key);
          if (changed.length) {
            const edits = new Set(changed.map(rule => Number(rule.monsterId)));
            // 維持原有順序，只搬移本次改動的舊格式規則。
            const originals = draft.monsterRules || [];
            const known = new Set(originals.map(rule => Number(rule.monsterId)));
            const monsterRules = originals.map(rule => edits.has(Number(rule.monsterId)) ? {...rule, action:key} : rule);
            for (const rule of changed) if (!known.has(Number(rule.monsterId))) monsterRules.push({...rule, action:key});
            if (monsterRules.length > 200) { setModeStatus('超過 200 隻上限，草稿未變更', 'warn'); return; }
            editor.update({monsterRules,
              targets:{...draft.targets, blacklist:draft.targets.blacklist.filter(id => !edits.has(Number(id)))},
              escape:{...draft.escape, dangerMonsters:draft.escape.dangerMonsters.filter(id => !edits.has(Number(id)))}});
          }
          setModeStatus('本圖已列入 ' + local.length + ' 種，修改 ' + changed.length + ' 種' + (changed.length ? '，請按「套用設定」' : '，草稿未變更'));
        } catch (error) { setModeStatus(error.message, 'error'); }
      };
      addGroup('action', '全部怪物動作', attackModes);
      addGroup('escape', '批次逃生', [
        ['', '不逃'], ['sight', '看到就逃'], ['attacked', '被打才逃'], ['afterTarget', '被打時先打完目標再逃']
      ]);
      toolbar.append(status);
      monHost.append(toolbar);
    }
    const scope = monHost?.querySelector('[data-roi-attack-map]');
    if (scope) {
      const map = getCommittedProps(monSel, isMonsterDraft)?.draft.lockMap || '';
      if (scope.dataset.map !== map) {
        scope.dataset.map = map;
        scope.textContent = '本圖攻擊方式（' + (map || '地圖待確認') + '） ';
      }
    }
    if (monAnchor && !monsterSyncPanels.has(monAnchor)) {
      monsterSyncPanels.set(monAnchor, createMonsterSyncPanel(monAnchor, openKore));
    }
    // 怪物自動同步也會更新同一份草稿，等原生提交這次變動後再補道具。
    if (monsterSyncPanels.get(monAnchor)?.(monHost) !== 'updated') lootSyncPanels.get(lootAnchor)?.(itemGroup);
  }
