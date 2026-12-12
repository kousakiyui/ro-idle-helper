// ==UserScript==
// @name         北歐神話：諾倫放置｜便利助手
// @namespace    local.ro-idle.warehouse-helper
// @version      3.7.0
// @description  查看掛機效率與 MVP 時刻，保護倉庫道具、跨城查價，並支援背包精煉、同帳號全隊換圖及背包整疊移入手推車。
// @match        https://ro-idle.app/*
// @run-at       document-idle
// @grant        unsafeWindow
// @grant        GM_getValue
// @grant        GM_addValueChangeListener
// @grant        GM_setValue
// @grant        GM_notification
// @downloadURL https://update.greasyfork.org/scripts/604952/RO%20Idle%20%E4%BE%BF%E5%88%A9%E5%8A%A9%E6%89%8B%EF%BD%9C%E5%80%89%E5%BA%AB%E4%BF%9D%E8%AD%B7%E8%88%87%E8%B7%A8%E5%9F%8E%E5%B8%82%E5%A0%B4.user.js
// @updateURL https://update.greasyfork.org/scripts/604952/RO%20Idle%20%E4%BE%BF%E5%88%A9%E5%8A%A9%E6%89%8B%EF%BD%9C%E5%80%89%E5%BA%AB%E4%BF%9D%E8%AD%B7%E8%88%87%E8%B7%A8%E5%9F%8E%E5%B8%82%E5%A0%B4.meta.js
// ==/UserScript==

(() => {
  'use strict';
  const MAX_BACKUP_BYTES = 2 * 1024 * 1024;
  function isPlainRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value) &&
      (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
  }
  function checkDataTree(value, depth = 0, budget = { keys: 0 }) {
    if (depth > 12 || (typeof value === 'string' && value.length > 16384)) throw Error('資料結構超過上限');
    if (value === null || typeof value !== 'object') return;
    if (!Array.isArray(value) && !isPlainRecord(value)) throw Error('資料物件格式不符');
    for (const key of Object.keys(value)) {
      if (++budget.keys > 30000 || ['__proto__', 'prototype', 'constructor'].includes(key)) throw Error('資料包含不安全欄位或超過上限');
      checkDataTree(value[key], depth + 1, budget);
    }
  }
  const hudMetricLabels = {
    bexp: 'Base EXP/h', jexp: 'Job EXP/h', kph: '擊殺 (累計)',
    zeny: '隨身 Zeny (本角淨變動)', miss: '漏撿', total: '總輸出', peak: '最高單次傷害',
    hits: '傷害次數（累計）', hitRate: '每秒傷害次數（交戰）', taken: '承受傷害', pickups: '一般撿取量'
  };
  const defaultHudMetrics = ['bexp', 'jexp', 'kph', 'zeny', 'miss'];
  const defaultCompactHudMetrics = ['kph', 'zeny'];
  const hudNumberFormats = { auto: '自動（萬／億）', wan: '以萬顯示', yi: '以億顯示', full: '完整數字' };

  function validatePrefs(value) {
    if (!isPlainRecord(value)) throw Error('偏好設定格式不符');
    const result = {};
    for (const key of ['sound', 'notify', 'moneyColor', 'itemHover', 'marketHover', 'whProtectPins', 'mvpMergeRoster', 'whProtect', 'stopAlerts', 'boxEntry', 'boxDeposit', 'marketCategories', 'marketAutoScan', 'marketHistory', 'marketQuickBuy', 'townScroll', 'priceSearch', 'smithEntry', 'rotationEntry', 'smartPower', 'hudAutoYield', 'quickEquip', 'cartShortcut', 'quickFavorites', 'refineMaster', 'partyMoveEntry', 'mvpBadge', 'itemMenu', 'menuMail', 'menuSearch', 'menuFavorite', 'menuBox', 'menuHammer', 'menuBatch', 'menuCopy', 'whAutoEquipCard', 'hudMin', 'mktUpperFold', 'charAttentionOnly', 'charAttentionFirst']) {
      if (!Object.hasOwn(value, key)) continue;
      if (typeof value[key] !== 'boolean') throw Error('偏好設定的 ' + key + ' 必須是開關');
      result[key] = value[key];
    }
    for (const key of ['hudMetrics', 'hudCompactMetrics']) {
      if (!Object.hasOwn(value, key)) continue;
      const metrics = value[key];
      if (!Array.isArray(metrics) || metrics.length > Object.keys(hudMetricLabels).length + 1 ||
          metrics.some(key => typeof key !== 'string' || (key !== 'dmg' && !Object.hasOwn(hudMetricLabels, key)))) throw Error('儀表盤欄位不符');
      const current = [...new Set(metrics.filter(metric => metric !== 'dmg'))];
      result[key] = !current.length && metrics.includes('dmg')
        ? [...(key === 'hudMetrics' ? defaultHudMetrics : defaultCompactHudMetrics)]
        : current;
    }
    if (Object.hasOwn(value, 'hudNumberFormat')) {
      if (typeof value.hudNumberFormat !== 'string' || !Object.hasOwn(hudNumberFormats, value.hudNumberFormat)) {
        throw Error('儀表盤數字格式不符');
      }
      result.hudNumberFormat = value.hudNumberFormat;
    }
    if (Object.hasOwn(value, 'hudPos')) {
      if (value.hudPos === null) result.hudPos = null;
      else {
        const pos = value.hudPos;
        if (!isPlainRecord(pos) || !['left', 'top'].every((key) => Number.isFinite(pos[key]) && Math.abs(pos[key]) <= 1e6)) {
          throw Error('浮窗位置格式不符');
        }
        result.hudPos = { left: pos.left, top: pos.top };
      }
    }
    return result;
  }
  function validateWords(value) {
    if (!Array.isArray(value) || value.length > 500 || value.some((word) => typeof word !== 'string' || word.length > 80)) {
      throw Error('貴重詞清單格式或長度不符');
    }
    return [...new Set(value.map((word) => word.trim()).filter(Boolean))];
  }
  function validateFavorites(value) {
    if (!Array.isArray(value) || value.length > 5000 || value.some((id) => !Number.isSafeInteger(id) || id <= 0 || id > 1e9)) {
      throw Error('收藏清單格式或長度不符');
    }
    return [...new Set(value)];
  }
  function validateWarehouse(value) {
    if (!isPlainRecord(value) || !isPlainRecord(value.marks) || !isPlainRecord(value.autoLocks)) throw Error('倉庫鎖定資料格式不符');
    const result = { marks: {}, autoLocks: {} };
    for (const field of ['marks', 'autoLocks']) {
      const entries = Object.entries(value[field]);
      if (entries.length > 5000) throw Error('倉庫鎖定資料超過上限');
      for (const [id, reason] of entries) {
        if (!/^[1-9]\d*$/.test(id) || Number(id) > 1e9) throw Error('倉庫道具 ID 格式不符');
        if (field === 'marks' ? !['lock', 'neutral'].includes(reason) : typeof reason !== 'string' || reason.length > 256) {
          throw Error('倉庫鎖定原因格式不符');
        }
        result[field][id] = reason;
      }
    }
    if (Object.hasOwn(value, 'pins')) {
      if (!isPlainRecord(value.pins)) throw Error('倉庫自選資料格式不符');
      const entries = Object.entries(value.pins);
      if (entries.length > 5000 || entries.some(([id, name]) =>
        !/^[1-9]\d*$/.test(id) || Number(id) > 1e9 || typeof name !== 'string' || !name.trim() || name.length > 160)) {
        throw Error('倉庫自選物品格式或數量不符');
      }
      result.pins = Object.fromEntries(entries);
    }
    return result;
  }
  function validatePriceOptions(value) {
    if (!isPlainRecord(value) || typeof value.enabled !== 'boolean' ||
        !Number.isSafeInteger(value.threshold) || value.threshold <= 0 || value.threshold > 1e12) throw Error('掛牌保護設定格式不符');
    return { enabled: value.enabled, threshold: value.threshold };
  }
  function readValidatedSetting(key, validate, fallback, json = false) {
    try {
      let value = GM_getValue(key, undefined);
      if (value === undefined) return fallback;
      if (json && typeof value === 'string') {
        if (value.length > MAX_BACKUP_BYTES) return fallback;
        value = JSON.parse(value);
      }
      checkDataTree(value);
      return validate(value);
    } catch { return fallback; }
  }
  // 遠端（其他分頁）送來的值與寫入前使用同一組驗證；JSON 字串先檢查大小再解析。
  function validateStoredValue(value, validate, json = false) {
    if (json && typeof value === 'string') {
      if (value.length > MAX_BACKUP_BYTES) throw Error('資料超過大小上限');
      value = JSON.parse(value);
    }
    checkDataTree(value);
    return validate(value);
  }
  // 讀取最新已存值（無效時改用 fallback）→ 只套用本頁的變更 → 驗證 → 寫入，避免整包覆寫其他分頁剛寫入的欄位。
  function updateStoredValue(key, validate, fallback, mutate, json = false) {
    const latest = readValidatedSetting(key, validate, fallback, json);
    const next = validate(mutate(latest));
    checkDataTree(next);
    GM_setValue(key, json ? JSON.stringify(next) : next);
    return next;
  }
  function validateLearnedItems(value) {
    if (!isPlainRecord(value) || Object.keys(value).length > 3500) throw Error('道具快取超過上限');
    const result = {};
    for (const [id, info] of Object.entries(value)) {
      if (!/^[1-9]\d*$/.test(id) || Number(id) > 1e9 || !isPlainRecord(info)) continue;
      const item = {};
      for (const key of ['name', 'desc']) {
        if (typeof info[key] === 'string' && info[key].length <= (key === 'name' ? 160 : 1200)) item[key] = info[key];
      }
      for (const key of ['atk', 'matk', 'def', 'weight', 'wLv']) {
        if (Number.isFinite(info[key]) && info[key] >= 0 && info[key] <= 1e6) item[key] = info[key];
      }
      result[id] = item;
    }
    return result;
  }
  function validateCategoryProfiles(value) {
    if (!isPlainRecord(value) || Object.keys(value).length > 128) throw Error('分類設定超過上限');
    const result = {};
    for (const [id, profile] of Object.entries(value)) {
      if (id.length > 80 || !isPlainRecord(profile) || typeof profile.enabled !== 'boolean' || !isPlainRecord(profile.modes)) throw Error('角色分類設定格式不符');
      const modes = {};
      for (const cat of ['consumable', 'equipment', 'card', 'other']) {
        if (!['off', 'store', 'priority', 'valuable'].includes(profile.modes[cat])) throw Error('道具分類處理方式不符');
        modes[cat] = profile.modes[cat];
      }
      const usedMapToggle = typeof profile.currentMap === 'string' && /^[\w-]{1,80}$/.test(profile.currentMap);
      result[id] = { enabled: profile.enabled || usedMapToggle, modes };
    }
    return result;
  }
  // 讀取用：略過格式不符的角色項目，保留其他角色；寫入前仍以嚴格版驗證。
  function salvageCategoryProfiles(value) {
    if (!isPlainRecord(value)) throw Error('分類設定格式不符');
    const result = {};
    for (const [id, profile] of Object.entries(value).slice(0, 128)) {
      try { Object.assign(result, validateCategoryProfiles({ [id]: profile })); } catch { /* Preserve other valid profiles. */ }
    }
    return result;
  }
  function prepareBackupWrites(data) {
    checkDataTree(data);
    if (!isPlainRecord(data) || !['ro-idle-lean-backup', 'ro-idle-helper-backup'].includes(data.format)) throw Error('備份格式不符');
    if (data.version !== undefined && data.version !== 1) throw Error('不支援此備份版本');
    if (data.settings !== undefined && !isPlainRecord(data.settings)) throw Error('舊版設定格式不符');
    const settings = data.settings ?? {}, writes = [];
    const add = (key, value, validate, json = false) => {
      if (value === undefined) return;
      const validatedValue = validate(value);
      writes.push([key, json ? JSON.stringify(validatedValue) : validatedValue]);
    };
    // 相同資料若同時出現在新舊欄位，兩份都須有效，寫入順序沿用舊版優先規則。
    for (const value of [data.prefs, settings.ro_lean_prefs_v091]) add('ro_lean_prefs_v091', value, validatePrefs);
    for (const value of [data.words, settings.ro_custom_protect_words_v091]) add('ro_custom_protect_words_v091', value, validateWords);
    for (let value of [data.wh, settings['warehouse-helper-v1']]) {
      if (typeof value === 'string') value = JSON.parse(value);
      add('warehouse-helper-v1', value, validateWarehouse, true);
    }
    for (const value of [data.favs, settings['roi-favorites-v1']]) add('roi-favorites-v1', value, validateFavorites);
    for (const value of [data.priceOptions, settings['warehouse-auto-protect-v1']]) add('warehouse-auto-protect-v1', value, validatePriceOptions);
    for (const value of [data.refineProfiles, settings['roi-refine-profiles-v1']]) {
      if (value !== undefined) add('roi-refine-profiles-v1', value, validateRefineProfiles);
    }
    return [...new Map(writes)];
  }
  function commitBackupWrites(writes) {
    const originals = new Map(writes.map(([key]) => [key, GM_getValue(key, undefined)]));
    const changed = [];
    try {
      for (const [key, value] of writes) { changed.push(key); GM_setValue(key, value); }
    } catch (error) {
      const failed = [];
      for (const key of changed.reverse()) {
        try { GM_setValue(key, originals.get(key)); } catch { failed.push(key); }
      }
      throw Error(failed.length ? '寫入失敗且部分設定無法還原，請檢查儲存權限' : '寫入失敗，已還原原設定');
    }
  }
  const page = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  if (page.top !== page.self) return;

  const TIMING = Object.freeze({
    // Network reuse, expiry and notification cadence in milliseconds.
    charPollInterval: 45000, charPollReuseMargin: 5000,
    notifyCooldown: 5000, notifyDuration: 5000,
    // Background UI, battle log and temporary character alerts.
    hudRefresh: 1500, charAlertExpiry: 600000, recentInteraction: 5000, pointerSample: 100,
    activeRouter: 160, visibleRouter: 300, idleRouter: 600, hiddenRouter: 700, textRouter: 1500,
    activeLogFlush: 120, idleLogFlush: 250, alertRenderGap: 250,
    // MVP background and render cadence.
    mvpCaptureGap: 1000, mvpBackground: 15000, mvpRender: 30000,
  });

  function debugEnabled() {
    try { return localStorage.getItem('roi-debug') === '1'; }
    catch { return false; }
  }

  function log(scope, ...details) {
    if (debugEnabled()) console.debug('[ROI ' + scope + ']', ...details);
  }

  function element(tag, content, style) {
    const node = document.createElement(tag);
    if (content != null) node.textContent = content;
    if (style) node.style.cssText = style;
    return node;
  }

  const rareLimit = 100;
  const nonAsciiRx = /[^\x20-\x7E]/;
  const clean = (s) => {
    const str = String(s || '');
    if (!str) return '';
    return (nonAsciiRx.test(str) ? str.normalize('NFKC') : str).replace(/\s+/g, ' ').trim();
  };
  const visible = (el) => Boolean(el && el.isConnected && !el.closest('[hidden],[inert],[aria-hidden="true"]') && el.getClientRects().length > 0);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const DAY_COLORS = ['#006d65', '#7900b8', '#243cc9', '#a74700', '#b40092', '#172dcc', '#006d20', '#bc2222', '#785800', '#b00057'];
  const NIGHT_COLORS = ['#00e5d0', '#d48aff', '#90a8ff', '#ffae3d', '#ff63df', '#87bcff', '#5fea83', '#ff7070', '#ffe05a', '#ff78b6'];

  function applyMoneyColor(el, numOrStr) {
    const digits = Math.max(1, String(numOrStr).replace(/[^\d]/g, '').replace(/^0+(?=\d)/, '').length);
    const dStr = String(digits);
    if (el.dataset.roiDigit === dStr && el.classList.contains('roi-mc-text')) return;
    const idx = Math.min(digits, DAY_COLORS.length) - 1;
    el.dataset.roiDigit = dStr;
    el.classList.add('roi-mc-text');
    el.style.setProperty('--roi-mc', DAY_COLORS[idx]);
    el.style.setProperty('--roi-mn', NIGHT_COLORS[idx]);
  }
  const getMoneyColorVars = (numOrStr) => {
    const digits = Math.max(1, String(numOrStr).replace(/[^\d]/g, '').replace(/^0+(?=\d)/, '').length);
    const idx = Math.min(digits, DAY_COLORS.length) - 1;
    return `--roi-mc:${DAY_COLORS[idx]};--roi-mn:${NIGHT_COLORS[idx]};`;
  };

  function roiPriceText(el) {
    if (!el.querySelector('[data-roi-price-search],[data-roi-browse-switch],[data-roi-upper-fold]')) return el.textContent;
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n, txt = '';
    while ((n = w.nextNode())) {
      if (!n.parentElement.closest('[data-roi-price-search],[data-roi-browse-switch],[data-roi-upper-fold]')) txt += n.textContent;
    }
    return txt;
  }

  const SLOTS_RAW = {
    1: '1119,1123,1146,1148,1157,1160,1175,1222,1245,1252,1255,1270,1306,1357,1360,1371,1376,1377,1387,1417,1420,1421,1422,1457,1463,1476,1513,1517,1524,1535,1552,1558,1561,1610,1618,1620,1629,1713,1714,1721,1730,1731,1732,1733,1737,1741,1809,1811,1815,1908,1909,1911,1957,1958,1960,1973,2000,2005,2102,2104,2106,2108,2113,2114,2115,2116,2123,2124,2125,2133,2138,2209,2217,2221,2225,2227,2229,2231,2233,2302,2304,2306,2308,2310,2311,2313,2315,2317,2318,2319,2320,2322,2324,2326,2329,2331,2333,2336,2340,2342,2345,2353,2355,2357,2364,2365,2366,2367,2402,2404,2406,2412,2416,2420,2421,2422,2424,2440,2502,2504,2506,2512,2513,2514,2515,2521,2524,2527,2528,2530,2531,2607,2621,2622,2624,2625,2626,2627,2628,2701,2702,2703,2716,2718,5093,5108,5119,5120,5123,5125,5141,5160,5162,5169,5171,5173,5174,5177,5243,5398,5399,13003,13008,13012,13015,13017,13404,13421,18539',
    2: '1110,1113,1120,1122,1126,1128,1147,1151,1154,1158,1162,1176,1210,1213,1216,1219,1226,1246,1250,1253,1284,1285,1311,1354,1358,1361,1375,1451,1454,1458,1460,1464,1507,1510,1514,1519,1551,1560,1564,1572,1573,1604,1607,1611,1622,1646,1707,1710,1715,1716,1723,1745,1803,1805,1810,1812,1903,1905,1952,1954,1972,13004,13013,13034,13405,16000,16001',
    3: '1101,1104,1107,1111,1114,1116,1125,1127,1152,1155,1189,1201,1204,1207,1211,1214,1217,1220,1251,1301,1351,1355,1401,1404,1407,1452,1455,1461,1501,1504,1508,1511,1520,1544,1550,1601,1605,1608,1701,1704,1708,1711,1801,1806,1818,1819,1820,1821,1901,1904,1906,1925,1950,13011,13027',
    4: '1105,1108,1117,1202,1205,1208,1264,1302,1352,1402,1405,1408,1502,1505,1602,1702,1705,1802,1822,1951,13035'
  };
  const SLOTS_MAP = new Map();
  for (const [s, ids] of Object.entries(SLOTS_RAW)) ids.split(',').forEach((id) => SLOTS_MAP.set(Number(id), Number(s)));

  const WLV_RAW = {
    1: '1101,1102,1104,1105,1107,1108,1116,1117,1201,1202,1204,1205,1207,1208,1301,1302,1401,1402,1404,1405,1407,1408,1501,1502,1504,1505,1601,1602,1701,1702,1704,1705,1901,1950,1951',
    2: '1110,1111,1113,1114,1122,1123,1125,1128,1151,1152,1154,1155,1210,1211,1213,1214,1216,1217,1219,1220,1250,1251,1351,1352,1354,1355,1451,1452,1454,1455,1460,1461,1507,1508,1510,1511,1519,1520,1550,1604,1605,1607,1608,1707,1708,1710,1711,1713,1715,1801,1802,1903,1904,1905,1906,1952,1954',
    4: '1124,1130,1131,1132,1133,1135,1136,1138,1140,1141,1163,1164,1165,1166,1167,1168,1170,1175,1176,1223,1228,1229,1230,1231,1232,1233,1234,1235,1236,1237,1239,1241,1242,1261,1262,1263,1265,1268,1269,1270,1304,1306,1307,1311,1363,1364,1365,1366,1370,1371,1375,1376,1377,1387,1413,1415,1417,1420,1421,1422,1466,1468,1469,1470,1471,1473,1474,1476,1477,1478,1523,1524,1525,1527,1535,1557,1559,1560,1572,1573,1613,1614,1616,1620,1625,1626,1629,1630,1646,1648,1720,1722,1724,1734,1737,1741,1745,1807,1814,1815,1911,1918,1920,1962,1964,1969,1970,1972,1973,2000,2001,2004,2005,13001,13002,13017,13027,13034,13035,16000,16001'
  };
  const WLV_MAP = new Map();
  for (const [lv, ids] of Object.entries(WLV_RAW)) ids.split(',').forEach((id) => WLV_MAP.set(Number(id), Number(lv)));

  const HEAD_SUB_RAW = {
    headMid: '2201,2203,2205,2212,2239,2242,2243,2263,2276,2286,2291,2296,5014,5043,5068,5074,5085,5104,5175',
    headLow: '2218,2241,2262,2265,2266,2267,2268,2269,2270,5004,5053,5096,5107,5113',
    'headTop+headMid': '2224,2225,5091,5092,5093,5094,5121,5169,5177,5243',
    'headMid+headLow': '2278,2281,2288,2292,2297,5005,5086,5087,5088,5089,5090,5176',
    'headTop+headMid+headLow': '2264,5046'
  };
  const HEAD_SUB_MAP = new Map();
  for (const [k, ids] of Object.entries(HEAD_SUB_RAW)) ids.split(',').forEach((id) => HEAD_SUB_MAP.set(Number(id), k));

  const ITEM_NAME_CACHE = new Map([[984, '神之金屬'], [985, '鋁'], [756, '神之金屬原石'], [757, '鋁原石'], [7054, '布里刊'], [934, '亡者遺物'], [7053, '賽依伐']]);

  const ITEM_DETAIL_DB = new Map();
  const isPollutedDesc = (s) => typeof s === 'string' && /(?:\bZeny\b|🔍|剩\s*\d+|購買\s*\()/.test(s);
  try {
    const savedDb = readValidatedSetting('roi_learned_item_db_v1', validateLearnedItems, {});
    let cleanedPolluted = false;
    for (const [k, v] of Object.entries(savedDb)) {
      const numId = Number(k);
      if (v && isPollutedDesc(v.desc)) {
        delete v.desc;
        cleanedPolluted = true;
      }
      ITEM_DETAIL_DB.set(numId, v);
      if (v?.name) ITEM_NAME_CACHE.set(numId, v.name);
    }
    if (cleanedPolluted) GM_setValue('roi_learned_item_db_v1', validateLearnedItems(Object.fromEntries(ITEM_DETAIL_DB)));
  } catch { log("items", "無法讀寫本機道具資料"); }
  let dbSaveTimer = null;
  function recordItemDetail(id, info) {
    const numId = Number(id);
    if (!numId || !info) return;
    const old = ITEM_DETAIL_DB.get(numId);
    let changed = !old;
    if (old) {
      for (const k of Object.keys(info)) {
        if (old[k] !== info[k]) { changed = true; break; }
      }
    }
    if (!changed) return;
    const merged = old ? { ...old, ...info } : { ...info };
    ITEM_DETAIL_DB.set(numId, merged);
    if (ITEM_DETAIL_DB.size > 3500) ITEM_DETAIL_DB.delete(ITEM_DETAIL_DB.keys().next().value);
    if (info.name) ITEM_NAME_CACHE.set(numId, info.name);
    if (!dbSaveTimer) {
      dbSaveTimer = setTimeout(() => {
        dbSaveTimer = null;
        try {
          // 與其他分頁已存的學習資料合併（本頁較新者優先），驗證後再寫入。
          updateStoredValue('roi_learned_item_db_v1', validateLearnedItems, {}, (latest) => {
            const merged = { ...latest };
            for (const [id, info] of ITEM_DETAIL_DB) merged[id] = { ...(merged[id] || {}), ...info };
            const ids = Object.keys(merged);
            for (const id of ids.slice(0, Math.max(0, ids.length - 3500))) if (!ITEM_DETAIL_DB.has(Number(id))) delete merged[id];
            const keep = Object.keys(merged);
            for (const id of keep.slice(0, Math.max(0, keep.length - 3500))) delete merged[id];
            return merged;
          });
        } catch { log("items", "無法讀寫本機道具資料"); }
      }, 2000);
    }
  }

  const TOWN_NAMES = {
    alberta: '艾爾貝塔', aldebaran: '艾爾帕蘭', amatsu: '天津町', ayothaya: '哎喲泰雅', comodo: '克魔島',
    einbech: '艾音貝赫', einbroch: '艾音布羅克', geffen: '吉芬', gonryun: '崑崙', hugel: '毀葛',
    izlude: '依斯魯得', lighthalzen: '里希塔樂', louyang: '龍之城', moc_ruins: '金字塔營地', morocc: '夢羅克',
    niflheim: '尼芙菲姆', pay_arche: '弓箭手村', payon: '斐揚', prontera: '普隆德拉', rachel: '拉赫',
    umbala: '汶巴拉', xmas: '薑餅城', yuno: '朱諾'
  };

  const SUB_LABELS = {
    '1hSword': '單手劍', '2hSword': '雙手劍', dagger: '短劍', katar: '拳刃', '1hAxe': '單手斧', '2hAxe': '雙手斧',
    '1hSpear': '單手矛', '2hSpear': '雙手矛', mace: '鈍器', book: '書', staff: '手杖', '2hStaff': '雙手杖',
    bow: '弓', knuckle: '拳套', instrument: '樂器', whip: '鞭子',
    headTop: '頭上', headMid: '頭中', headLow: '頭下', 'headTop+headMid': '頭上＋頭中', 'headMid+headLow': '頭中＋頭下', 'headTop+headMid+headLow': '頭上＋中＋下',
    armor: '鎧甲', shield: '副手盾牌', garment: '披肩', shoes: '鞋子', accessory: '飾品',
    other: '其他'
  };

  const CAT_SUBS = {
    weapon: ['1hSword', '2hSword', 'dagger', 'katar', 'bow', 'staff', '2hStaff', 'mace', '1hSpear', '2hSpear', '1hAxe', '2hAxe', 'knuckle', 'book', 'instrument', 'whip'],
    armor: ['headTop', 'headMid', 'headLow', 'headTop+headMid', 'headMid+headLow', 'headTop+headMid+headLow', 'armor', 'shield', 'garment', 'shoes', 'accessory']
  };

  function classifyItem(id, name = '') {
    const numId = Number(id);
    if (name) ITEM_NAME_CACHE.set(numId, name);
    if ((numId >= 4001 && numId <= 4999) || name.endsWith('卡片')) return { cat: 'card' };
    if (numId === 1116 || numId === 1117 || (numId >= 1150 && numId <= 1199)) return { cat: 'weapon', sub: '2hSword' };
    if ((numId >= 1100 && numId <= 1149) || (numId >= 13400 && numId <= 13499)) return { cat: 'weapon', sub: '1hSword' };
    if ((numId >= 1200 && numId <= 1249) || (numId >= 13000 && numId <= 13099)) return { cat: 'weapon', sub: 'dagger' };
    if (numId >= 1250 && numId <= 1299) return { cat: 'weapon', sub: 'katar' };
    if (numId >= 1300 && numId <= 1349) return { cat: 'weapon', sub: '1hAxe' };
    if (numId >= 1350 && numId <= 1399) return { cat: 'weapon', sub: '2hAxe' };
    if (numId === 1410 || numId === 1411 || (numId >= 1450 && numId <= 1499 && numId !== 1472 && numId !== 1473)) return { cat: 'weapon', sub: '2hSpear' };
    if (numId >= 1400 && numId <= 1449) return { cat: 'weapon', sub: '1hSpear' };
    if (numId === 1472 || numId === 1473 || (numId >= 2000 && numId <= 2099)) return { cat: 'weapon', sub: '2hStaff' };
    if ((numId >= 1500 && numId <= 1549) || (numId >= 16000 && numId <= 16099)) return { cat: 'weapon', sub: 'mace' };
    if (numId >= 1550 && numId <= 1599) return { cat: 'weapon', sub: 'book' };
    if (numId >= 1600 && numId <= 1699) return { cat: 'weapon', sub: 'staff' };
    if (numId >= 1700 && numId <= 1749) return { cat: 'weapon', sub: 'bow' };
    if (numId >= 1750 && numId <= 1799) return { cat: 'consumable', sub: 'other' };
    if (numId >= 1800 && numId <= 1899) return { cat: 'weapon', sub: 'knuckle' };
    if (numId >= 1900 && numId <= 1949) return { cat: 'weapon', sub: 'instrument' };
    if (numId >= 1950 && numId <= 1999) return { cat: 'weapon', sub: 'whip' };
    if (numId >= 2100 && numId <= 2199) return { cat: 'armor', sub: 'shield' };
    if ((numId >= 2200 && numId <= 2299) || (numId >= 5000 && numId <= 5999) || (numId >= 18500 && numId <= 18999)) return { cat: 'armor', sub: HEAD_SUB_MAP.get(numId) || 'headTop' };
    if (numId >= 2300 && numId <= 2399) return { cat: 'armor', sub: 'armor' };
    if (numId >= 2400 && numId <= 2499) return { cat: 'armor', sub: 'shoes' };
    if (numId >= 2500 && numId <= 2599) return { cat: 'armor', sub: 'garment' };
    if (numId >= 2600 && numId <= 2999) return { cat: 'armor', sub: 'accessory' };
    if ((numId >= 501 && numId <= 699) || (numId >= 12000 && numId <= 12300)) return { cat: 'consumable', sub: 'other' };
    return { cat: 'material', sub: 'other' };
  }

  function isStallContext(el) {
    if (!el) return false;
    if (el.closest('[data-roi-market-browser], table.roi-market-table')) return true;
    const fs = el.closest('fieldset');
    if (fs) {
      const leg = [...fs.children].find((c) => c.tagName === 'LEGEND');
      if (leg && /的攤位|搜尋所有城鎮的攤位|我的攤位/.test(clean(roiPriceText(leg)))) return true;
    }
    return false;
  }

  function applyRefineLevelColor(el, plus) {
    if (!el) return;
    if (plus >= 4) {
      const tier = String(Math.min(plus, 10));
      if (el.dataset.roRefTier !== tier) el.dataset.roRefTier = tier;
    } else if (el.dataset.roRefTier) {
      delete el.dataset.roRefTier;
    }
  }

  let cachedFiberKey = null;
  function getReactFiber(node) {
    if (!node) return null;
    if (cachedFiberKey && node[cachedFiberKey]) return node[cachedFiberKey];
    const k = Object.keys(node).find((key) => key.startsWith('__reactFiber$'));
    if (k) cachedFiberKey = k;
    return k ? node[k] : null;
  }

  function currentFiberRoot(node) {
    let f = getReactFiber(node);
    if (!f) return null;
    while (f.return) f = f.return;
    return f.stateNode?.current;
  }

  let gameDictScanned = false;
  let lastDictScanAt = 0;
  function tryLearnFromReactTree(rootEl) {
    if (gameDictScanned) return;
    const now = Date.now();
    if (now - lastDictScanAt < 5000) return;
    lastDictScanAt = now;
    const root = currentFiberRoot(rootEl || document.body.firstElementChild);
    if (!root) return;
    const stack = [root];
    let guard = 0;
    while (stack.length && ++guard < 40000) {
      const f = stack.pop();
      if (!f) continue;
      const p = f.memoizedProps;
      if (p && typeof p === 'object') {
        for (const val of Object.values(p)) {
          if (Array.isArray(val) && val.length > 50 && val[0]?.itemId && (val[0]?.name || val[0]?.atk != null || val[0]?.description)) {
            val.forEach((it) => {
              if (it?.itemId) {
                recordItemDetail(it.itemId, {
                  ...(it.name ? { name: clean(it.name) } : {}),
                  ...(it.atk != null ? { atk: Number(it.atk) } : {}),
                  ...(it.matk != null ? { matk: Number(it.matk) } : {}),
                  ...(it.def != null ? { def: Number(it.def) } : {}),
                  ...(it.weaponLevel != null ? { wLv: Number(it.weaponLevel) } : {}),
                  ...(it.weight != null ? { weight: Number(it.weight) } : {}),
                  ...(it.description || it.effect ? { desc: clean(it.description || it.effect) } : {})
                });
              }
            });
            gameDictScanned = true;
          }
        }
      }
      if (f.sibling) stack.push(f.sibling);
      if (f.child) stack.push(f.child);
    }
  }

  const annotatedRowSig = new WeakMap();
  const annotatedBoxSig = new WeakMap();

  function annotateAllRefinedEquipment() {
    tryLearnFromReactTree(document.querySelector('main, #root, table.xp-table, fieldset'));

    const bagRowMap = bagMemo?.val ? new Map(bagMemo.val.rows.map((x) => [x.row, x])) : null;
    for (const img of document.querySelectorAll('li img[src*="/client/item/"], table.xp-table tr img[src*="/client/item/"]')) {
      const row = img.closest('li, table.xp-table tr');
      if (!row || row.closest('#ro-helper-hud,#roi-helper-mvp-panel,[data-roi-market-browser]')) continue;
      const itemId = Number(img.getAttribute('src')?.match(/\/(\d+)\.png/)?.[1]);
      if (!itemId) continue;

      const nameEl = row.querySelector('button[aria-label$="的物品資訊"], a') || row.querySelector('td:first-child, span');
      if (!nameEl) continue;
      const rawTxt = clean(roiPriceText(nameEl));
      const inStall = isStallContext(row);
      const bRow = row.tagName === 'TR' && bagRowMap ? bagRowMap.get(row) : null;
      const stRef = bRow?.st;
      const preSig = `${itemId}|${rawTxt}|${inStall ? 1 : 0}|${stRef ? `${stRef.refine || 0}:${(stRef.cards || []).filter(Boolean).join(',')}` : ''}`;
      const cached = annotatedRowSig.get(row);
      if (cached && cached.sig === preSig && cached.nameEl === nameEl && row.dataset.roHoverId === String(itemId)) continue;

      const refM = rawTxt.match(/^\+\s*(\d+)\s+(.+)/);
      const baseName = (refM ? refM[2] : rawTxt).replace(/\s*\[\d+\].*$/, '').trim();
      if (baseName && !/^\d+$/.test(baseName)) ITEM_NAME_CACHE.set(itemId, baseName);

      let plus = refM ? Number(refM[1]) : 0;
      let cards = [];
      let cardsKnown = false;
      let extraStats = null;
      if (stRef) {
        plus = stRef.refine || plus;
        cards = (stRef.cards || []).filter(Boolean);
        cardsKnown = true;
        extraStats = stRef;
      }
      if (!cardsKnown && (inStall || row.tagName === 'LI' || row.tagName === 'TR')) {
        const { cat } = classifyItem(itemId);
        if (cat === 'weapon' || cat === 'armor') {
          const stack = readNearbyItemStack(row, itemId, plus);
          if (stack) {
            cards = stack.cards.filter(Boolean);
            cardsKnown = true;
            if (!extraStats) extraStats = stack;
          }
        }
      }
      if (extraStats && (extraStats.atk || extraStats.def || extraStats.matk || extraStats.weaponLevel || extraStats.description)) {
        recordItemDetail(itemId, {
          ...(extraStats.atk ? { atk: Number(extraStats.atk) } : {}),
          ...(extraStats.matk ? { matk: Number(extraStats.matk) } : {}),
          ...(extraStats.def ? { def: Number(extraStats.def) } : {}),
          ...(extraStats.weaponLevel ? { wLv: Number(extraStats.weaponLevel) } : {}),
          ...(extraStats.description ? { desc: clean(extraStats.description) } : {})
        });
      }

      const idStr = String(itemId);
      const plusStr = String(plus);
      if (row.dataset.roHoverId !== idStr) row.dataset.roHoverId = idStr;
      if (row.dataset.roHoverRefine !== plusStr) row.dataset.roHoverRefine = plusStr;
      if (row.dataset.roHoverName !== rawTxt) row.dataset.roHoverName = rawTxt;
      if (cardsKnown) {
        const cardsStr = cards.join(',');
        if (row.dataset.roHoverCards !== cardsStr) row.dataset.roHoverCards = cardsStr;
      } else if ('roHoverCards' in row.dataset) {
        delete row.dataset.roHoverCards;
      }

      if (!cached) row.querySelector('[data-ro-ref-annotated]')?.remove();
      applyRefineLevelColor(nameEl, inStall ? 0 : plus);
      annotatedRowSig.set(row, { sig: preSig, nameEl });
    }

    for (const box of document.querySelectorAll('.xp-sunken')) {
      if (box.closest('#ro-helper-hud,#roi-helper-mvp-panel,[data-roi-market-browser]')) continue;
      if (box.querySelector('table, ul, ol, input[type="number"], [data-roi-price-search]')) continue;
      const imgs = box.querySelectorAll('img[src*="/client/item/"]');
      const img = imgs[0];
      if (!img || imgs.length > 5 || img.closest('.xp-sunken') !== box) {
        applyRefineLevelColor(box.querySelector('[data-ro-ref-tier]'), 0);
        continue;
      }
      const itemId = Number(img.getAttribute('src')?.match(/\/(\d+)\.png/)?.[1]);
      if (!itemId) {
        applyRefineLevelColor(box.querySelector('[data-ro-ref-tier]'), 0);
        continue;
      }
      const rawBoxText = box.textContent || '';
      const inStall = isStallContext(box);
      const boxSig = `${itemId}|${rawBoxText.length}|${rawBoxText.slice(0, 48)}`;
      const fullBoxSig = `${boxSig}|${inStall ? 1 : 0}`;
      if (box.dataset.roBoxSig === boxSig && annotatedBoxSig.get(box) === fullBoxSig) continue;
      box.querySelector(':scope > [data-ro-detail-ref-badge]')?.remove();
      let lines;
      if (box.dataset.roBoxSig !== boxSig) {
        box.dataset.roBoxSig = boxSig;
        lines = (box.innerText || '').split('\n').map((l) => l.trim()).filter((l) => l && !/^(?:裝備|卸下|鎖定|解鎖|存入倉庫|存倉|回城賣|請忽克連|一鍵精煉|武器精練|關閉|⚡|🔍|剩\s*\d+|購買)/.test(l) && !/\bZeny\b/i.test(l));
        const txt = clean(lines.join(' '));
        const atkM = txt.match(/(?:攻擊力?|ATK)\s*[:：]?\s*(\d+)/i);
        const matkM = txt.match(/(?:魔攻|MATK)\s*[:：]?\s*(\d+)/i);
        const defM = txt.match(/(?:防禦力?|DEF)\s*[:：]?\s*(\d+)/i);
        const wLvM = txt.match(/武器等級\s*[:：]?\s*(\d)/);
        const wtM = txt.match(/重量\s*[:：]?\s*(\d+(?:\.\d+)?)/);
        const desc = lines.slice(1, 14).join('\n').slice(0, 600);
        recordItemDetail(itemId, {
          ...(atkM ? { atk: Number(atkM[1]) } : {}),
          ...(matkM ? { matk: Number(matkM[1]) } : {}),
          ...(defM ? { def: Number(defM[1]) } : {}),
          ...(wLvM ? { wLv: Number(wLvM[1]) } : {}),
          ...(wtM ? { weight: Number(wtM[1]) } : {}),
          ...(desc && !/(?:Zeny|🔍|剩\s*\d+)/i.test(desc) ? { desc } : {})
        });
      } else {
        lines = rawBoxText.split('\n').map((l) => l.trim()).filter(Boolean);
      }

      const titleM = (lines[0] || '').match(/^\+\s*(\d+)/);
      const plus = titleM ? Number(titleM[1]) : 0;
      const titleEl = !/[+＋]\s*[0-9０-９]/.test(rawBoxText) ? null : [...box.querySelectorAll('button, span, div, b, strong, p')].find(
        (el) => !el.children.length && !el.closest('button[data-ro-lock]') && /^\+\s*\d+/.test(clean(el.textContent))
      ) || [...box.querySelectorAll('button, span, div, b, strong, p')].find((el) =>
        !el.closest('button[data-ro-lock]') && [...el.childNodes].some((node) =>
          node.nodeType === Node.TEXT_NODE && /^\+\s*\d+/.test(clean(node.textContent))));
      applyRefineLevelColor(box, 0);
      applyRefineLevelColor(titleEl, inStall ? 0 : plus);
      annotatedBoxSig.set(box, fullBoxSig);
    }
  }

  function readNearbyItemStack(row, id, refine) {
    let fiber = getReactFiber(row);
    if (!fiber) return null;
    let root = fiber;
    while (root.return) root = root.return;
    if (root.stateNode?.current !== root) fiber = fiber.alternate;
    for (let depth = 0; fiber && depth < 8; depth++, fiber = fiber.return) {
      const props = fiber.memoizedProps;
      const stack = [props?.item, props?.stack, props].find((item) =>
        Number(item?.itemId) === id && Number(item.refine ?? 0) === refine && Array.isArray(item.cards));
      if (stack) return stack;
    }
    return null;
  }

  const fiberRouteMap = new WeakMap();
  class FiberTraversalTimeout extends Error {
    constructor() { super('介面讀取逾時，請稍後再試'); }
  }

  let fiberRetryScheduled = false;
  function createFiberScanBudget(host, attempts) {
    const deadline = performance.now() + 8;
    let visited = 0;
    return {
      step() {
        if ((++visited & 255) !== 0 || performance.now() < deadline) return;
        const retries = attempts.get(host) || 0;
        if (retries < 3) {
          attempts.set(host, retries + 1);
          if (!fiberRetryScheduled) {
            fiberRetryScheduled = true;
            requestAnimationFrame(() => {
              fiberRetryScheduled = false;
              runPageRouter();
            });
          }
        }
        throw new FiberTraversalTimeout();
      },
      complete() { attempts.delete(host); }
    };
  }
  const propsScanRetries = new WeakMap();
  const backpackScanRetries = new WeakMap();
  let refineIdentityEpoch = 0;
  const positiveId = (value) => (typeof value === 'number' || (typeof value === 'string' && /^[1-9]\d*$/.test(value))) &&
    Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
  const snapshotCharacterId = (s) => positiveId(s?.character?.id ?? s?.characterId ?? s?.character?.characterId);

  function readFiberForUi(read) {
    try { return read(); }
    catch (error) {
      if (!(error instanceof FiberTraversalTimeout)) throw error;
      return undefined;
    }
  }

  function getCommittedProps(el, matcher) {
    // 由 return 指標回推 child/sibling 路徑；任何一段對不上（樹正在變動）就不快取。
    const fiberRouteFrom = (top, node) => {
      const out = [];
      for (let guard = 0; node && node !== top; guard++) {
        const parent = node.return;
        if (!parent || guard > 80000) return null;
        let s = parent.child, k = 0;
        for (; s && s !== node; s = s.sibling) k++;
        if (!s) return null;
        for (let i = 0; i < k; i++) out.push('s');
        out.push('c');
        node = parent;
      }
      return node === top ? out.reverse() : null;
    };
    const root = currentFiberRoot(el);
    if (!root) return null;
    // DOM node fibers can point to the previous React tree; only use the committed branch.
    let direct = getReactFiber(el);
    let top = direct;
    while (top?.return) top = top.return;
    if (top !== root) direct = direct?.alternate;
    let committed = direct;
    while (committed?.return) committed = committed.return;
    if (committed === root && direct?.stateNode === el) {
      for (let node = direct; node; node = node.return) {
        if (node.memoizedProps && matcher(node.memoizedProps)) {
          // A committed DOM fiber already supplies the full ancestor path. Rebuilding its
          // sibling-index route on every settings read adds work without helping this fast path.
          return node.memoizedProps;
        }
      }
      return null;
    }
    const cachedRoute = fiberRouteMap.get(el);
    if (cachedRoute) {
      let node = root, found = null;
      for (const step of cachedRoute) {
        if (!node) break;
        const p = node.memoizedProps;
        if (step === 'c' && p && matcher(p)) found = p;
        node = step === 'c' ? node.child : node.sibling;
      }
      if (node?.stateNode === el) {
        if (node.memoizedProps && matcher(node.memoizedProps)) return node.memoizedProps;
        if (found) return found;
      }
    }
    const nodes = [root], founds = [null];
    let guard = 0;
    const budget = createFiberScanBudget(el, propsScanRetries);
    while (nodes.length && ++guard < 80000) {
      budget.step();
      const node = nodes.pop(), found = founds.pop();
      const p = node.memoizedProps;
      const next = p && matcher(p) ? p : found;
      if (node.stateNode === el) {
        budget.complete();
        const route = next ? fiberRouteFrom(root, node) : null;
        if (route) fiberRouteMap.set(el, route);
        return next;
      }
      if (node.sibling) { nodes.push(node.sibling); founds.push(found); }
      if (node.child) { nodes.push(node.child); founds.push(next); }
    }
    budget.complete();
    return null;
  }

  const plainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

  const state = {
    paused: false, accMs: 0, lastResumed: Date.now(),
    activeCharId: null, activeCharName: '讀取中...',
    initZenyMap: {}, curZeny: 0, chars: [], charZenyMap: {}, myCharIds: new Set(),
    kills: 0, bexp: 0, jexp: 0, dmgSum: 0, hits: 0, maxDmg: 0, damageTaken: 0, pickupQty: 0, hudMetrics: [...defaultHudMetrics],
    loot: Object.create(null), lootRev: 0, renderedLootRev: -1,
    rares: [], rareRev: 0,
    missed: 0,
    sound: false, notify: false, moneyColor: true, itemHover: true, marketHover: true,
    stopAlerts: true, boxEntry: true, boxDeposit: true, marketCategories: true, marketAutoScan: true, marketHistory: true, marketQuickBuy: true, townScroll: true, priceSearch: true, smithEntry: true, rotationEntry: true,
    smartPower: true, hudAutoYield: true, quickEquip: true, cartShortcut: true, quickFavorites: true, refineMaster: true, partyMoveEntry: true, mvpBadge: true, itemMenu: true, menuMail: true, menuSearch: true, menuFavorite: true, menuBox: true, menuHammer: true, menuBatch: true, menuCopy: true,
    whProtectPins: true, mvpMergeRoster: false, charAlerts: {}, whProtect: true, whAutoEquipCard: true,
    whMarks: {}, whAutoLocks: {}, customProtectWords: [],
    hudMin: false, hudPos: null, mktUpperFold: false,
    hudCompactMetrics: [...defaultCompactHudMetrics], hudNumberFormat: 'auto',
    charAttentionOnly: false, charAttentionFirst: false,
    processedLines: new WeakMap(), lastNotifyAt: 0
  };

  Object.assign(state, readValidatedSetting('ro_lean_prefs_v091', validatePrefs, {}));
  const loadedWh = readValidatedSetting('warehouse-helper-v1', validateWarehouse, { marks: {}, autoLocks: {} }, true);
  state.whMarks = loadedWh.marks;
  state.whAutoLocks = loadedWh.autoLocks;
  state.whPins = loadedWh.pins ?? {};
  state.customProtectWords = readValidatedSetting('ro_custom_protect_words_v091', validateWords, []);

  let applyingRemote = false;
  // 其他分頁寫入的值一律先通過與寫入前相同的驗證；無效即忽略，不改本頁狀態。
  function listenRemote(key, validate, apply, json = false) {
    if (typeof GM_addValueChangeListener !== 'function') return;
    GM_addValueChangeListener(key, (_key, _old, value, remote) => {
      if (remote !== true || value === undefined) return;
      let data;
      try { data = validateStoredValue(value, validate, json); }
      catch (error) { console.warn('便利助手忽略無效的跨分頁資料', key, error.message); return; }
      if (data == null) return;
      applyingRemote = true;
      try { apply(data); } catch (error) { console.warn('便利助手設定同步', key, error.message); }
      finally { applyingRemote = false; }
    });
  }
  function listenSharedSettings() {
    if (typeof GM_addValueChangeListener !== 'function') return;
    const listen = (key, apply, validate, json) => listenRemote(key, validate, apply, json);
    listen('warehouse-helper-v1', data => {
      applyWarehouseData(mergeWarehouseChanges(data));
      refreshWarehouse();
      syncHudSettings();
    }, validateWarehouse, true);
    listen('ro_custom_protect_words_v091', words => {
      state.customProtectWords = words;
      const input = document.querySelector('#i-words');
      if (input && document.activeElement !== input) input.value = state.customProtectWords.join(', ');
      refreshWarehouse(true);
    }, validateWords);
    listen('ro_lean_prefs_v091', value => {
      const { hudMin, hudPos, ...prefs } = value;
      Object.assign(state, prefs);
      for (const [key, v] of Object.entries(prefs)) prefsSynced.set(key, prefValueSig(v));
      document.documentElement.toggleAttribute('data-roi-money-off', !state.moneyColor);
      hideTooltip();
      refreshWarehouse();
      syncMktMount();
      mvpRadar?.refreshPreferences();
      syncHudSettings();
      if (Object.hasOwn(prefs, 'charAttentionOnly') || Object.hasOwn(prefs, 'charAttentionFirst')) renderChars();
    }, validatePrefs);
    listen(priceOptionKey, (options) => {
      priceOptions = options;
      refreshWarehouse();
      syncHudSettings();
    }, validatePriceOptions);
    listen('roi-favorites-v1', (favs) => {
      mktFavs = new Set(favs);
      renderMkt();
    }, validateFavorites);
    listen('roi-rare-auto-map-v1', (enabled) => applyRareAutoMap(enabled), validateRareAutoMap);
  }

  const prefKeys = ['sound', 'notify', 'moneyColor', 'itemHover', 'marketHover', 'whProtectPins', 'mvpMergeRoster', 'whProtect',
    'stopAlerts', 'boxEntry', 'boxDeposit', 'marketCategories', 'marketAutoScan', 'marketHistory', 'marketQuickBuy', 'townScroll', 'priceSearch', 'smithEntry', 'rotationEntry', 'smartPower', 'hudAutoYield', 'quickEquip', 'cartShortcut', 'quickFavorites', 'refineMaster', 'partyMoveEntry', 'mvpBadge', 'itemMenu', 'menuMail', 'menuSearch', 'menuFavorite', 'menuBox', 'menuHammer', 'menuBatch', 'menuCopy', 'whAutoEquipCard', 'hudMin', 'hudPos', 'mktUpperFold', 'hudMetrics', 'hudCompactMetrics',
    'hudNumberFormat', 'charAttentionOnly', 'charAttentionFirst'];
  const prefValueSig = (value) => JSON.stringify(value ?? null);
  // 本頁最後一次與已存值同步時的各欄位；儲存時只寫入與此不同（本頁改過）的欄位。
  const prefsSynced = new Map(prefKeys.map((key) => [key, prefValueSig(state[key])]));
  function savePrefs() {
    const changed = {};
    for (const key of prefKeys) if (prefValueSig(state[key]) !== prefsSynced.get(key)) changed[key] = state[key];
    if (!Object.keys(changed).length) return;
    try {
      updateStoredValue('ro_lean_prefs_v091', validatePrefs, {}, (latest) => ({ ...latest, ...changed }));
      for (const [key, value] of Object.entries(changed)) prefsSynced.set(key, prefValueSig(value));
    } catch (error) { console.warn('便利助手偏好設定儲存失敗', error); }
  }

  function findTownSearchUI(visibleOnly = false) {
    for (const f of document.querySelectorAll('fieldset')) {
      const leg = [...f.children].find((c) => c.tagName === 'LEGEND');
      if (!leg || clean(roiPriceText(leg)) !== '搜尋所有城鎮的攤位') continue;
      for (const form of f.querySelectorAll('form')) {
        const inp = form.querySelector('input[type="text"],input[type="search"],input:not([type])');
        const btn = [...form.querySelectorAll('button')].find((b) => clean(b.textContent) === '搜尋');
        if (inp && btn && (!visibleOnly || visible(inp))) return { form, input: inp, button: btn };
      }
    }
    return null;
  }

  let townResultsTable = null;
  let townResultsRows = [];
  function sizeTownSearchResults() {
    const table = townResultsTable;
    const last = townResultsRows.at(-1);
    if (!table?.isConnected || !table.contains(last)) return;
    const height = last.getBoundingClientRect().bottom - table.getBoundingClientRect().top + table.scrollTop;
    const maxHeight = height > 0 ? `${Math.ceil(height)}px` : '';
    if (table.style.maxHeight !== maxHeight) table.style.maxHeight = maxHeight;
  }
  const townResultsObserver = new ResizeObserver(sizeTownSearchResults);

  function refreshTownSearchResults(ui) {
    const table = state.townScroll === false ? null : ui?.form.closest('fieldset')?.querySelector(':scope > table.xp-table');
    const rows = table?.tBodies[0]?.rows;
    const visibleRows = [];
    let offers = 0;
    for (const row of rows || []) {
      // The game inserts a full-width equipment details row beneath an expanded offer.
      if (row.cells.length > 1 && ++offers === 6) break;
      visibleRows.push(row);
    }
    const next = offers === 6 && visible(table) ? table : null;
    if (next === townResultsTable && (!next || (visibleRows.length === townResultsRows.length &&
        visibleRows.every((row, i) => row === townResultsRows[i])))) return;

    townResultsObserver.disconnect();
    if (townResultsTable && townResultsTable !== next) {
      townResultsTable.removeAttribute('data-roi-town-results');
      townResultsTable.removeAttribute('tabindex');
      townResultsTable.removeAttribute('role');
      townResultsTable.removeAttribute('aria-label');
      townResultsTable.style.maxHeight = '';
    }
    if (next && (next !== townResultsTable || visibleRows[0] !== townResultsRows[0])) next.scrollTop = 0;
    townResultsTable = next;
    townResultsRows = next ? visibleRows : [];
    if (!next) return;
    next.setAttribute('data-roi-town-results', '');
    next.setAttribute('tabindex', '0');
    next.setAttribute('role', 'table');
    next.setAttribute('aria-label', '跨城搜尋結果');
    sizeTownSearchResults();
    if (next.tHead) townResultsObserver.observe(next.tHead);
    for (const row of visibleRows) townResultsObserver.observe(row);
  }

  document.addEventListener('submit', (event) => {
    if (townResultsTable?.isConnected && event.target === findTownSearchUI()?.form) {
      // React can reuse the first row when successive searches share a result.
      townResultsTable.scrollTop = 0;
    }
  }, true);

  let marketLookupSequence = 0;
  const assistantMarketQueries = new WeakMap();
  let submittingLookup = false;
  document.addEventListener('submit', event => {
    if (!submittingLookup && assistantMarketQueries.has(event.target)) {
      const input = event.target.querySelector('input:not([type]),input[type="text"],input[type="search"]');
      assistantMarketQueries.get(event.target).delete(input?.value.trim());
    }
  }, true);
  async function triggerNativeTownSearch(rawName, visibleOnly = false, specKey = null) {
    const baseName = specKey ? clean(rawName) : clean(rawName).replace(/（.*?）|\(.*?\)/g, '').replace(/^\+\s*\d+\s*/, '').replace(/\s*\[\d+\]\s*$/, '').trim();
    if (!baseName) return;
    const epoch = typeof refineIdentityEpoch === 'number' ? refineIdentityEpoch : 0;
    const sequence = ++marketLookupSequence;
    const stale = () => sequence !== marketLookupSequence || document.hidden || (typeof refineIdentityEpoch === 'number' && refineIdentityEpoch !== epoch);
    if (stale()) return;

    const target = findTownSearchUI(visibleOnly);
    if (target && !target.input.disabled) {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(target.input, baseName);
      target.input.dispatchEvent(new Event('input', { bubbles: true }));
      target.input.dispatchEvent(new Event('change', { bubbles: true }));
      for (let i = 0; i < 15; i++) {
        if (i) await sleep(40); else await Promise.resolve();
        if (stale() || !target.button.isConnected || !target.input.isConnected) return;
        if (!target.button.disabled) {
          target.input.scrollIntoView({ block: 'nearest' });
          let names = assistantMarketQueries.get(target.form);
          if (!names) assistantMarketQueries.set(target.form, names = new Set());
          names.add(baseName);
          submittingLookup = true;
          try { target.button.click(); } finally { submittingLookup = false; }
          if (mktView && mktPanel.isConnected) target.form.after(returnToCatalog);
          return;
        }
      }
    }
    if (stale()) return;
    const rows = [...document.querySelectorAll('table.xp-table tr')];
    const matchRow = rows.find((tr) => clean(tr.textContent).includes(baseName) && tr.querySelector('input[type="number"], button'));
    if (matchRow) {
      matchRow.scrollIntoView({ block: 'center', behavior: 'smooth' });
      matchRow.classList.add('roi-flash-highlight');
      setTimeout(() => { matchRow.classList.remove('roi-flash-highlight'); }, 3000);
    }
  }

  const amtRx = /^(\d+|\d{1,3}(?:,\d{3})+)(?:\s*(Zeny|Z|澤尼))?$/i;
  const headRx = /^(?:單價|價格|售價|賣價|收購價|總價|總額|金額|實收|稅|稅金)(?:\s*[（(]\s*(?:Zeny|Z|澤尼)\s*[）)])?$|^(?:Zeny|澤尼)$/i;

  function alignAndColorizeNativeMarkets() {
    const nativeMarketTableSig = (alignAndColorizeNativeMarkets._tableSig ??= new WeakMap());
    const nativeTownMoneySig = (alignAndColorizeNativeMarkets._townSig ??= new WeakMap());
    const tables = [...document.querySelectorAll('table.xp-table')];
    const hasTownSearch = tables.length ? Boolean(findTownSearchUI()) : false;
    const colorFlag = state.moneyColor ? '1' : '0';
    const searchFlag = state.priceSearch !== false ? '1' : '0';
    const townFlag = hasTownSearch ? '1' : '0';

    for (const table of tables) {
      const preSig = `${colorFlag}|${searchFlag}|${townFlag}|${table.rows.length}|${table.textContent}`;
      if (nativeMarketTableSig.get(table) === preSig) continue;

      let scope = table.parentElement, hasPurchase = false;
      for (let d = 0; scope && d < 3 && scope !== document.body; d++, scope = scope.parentElement) {
        if ([...scope.querySelectorAll('button')].some((b) => /^購買(?:$|\s*[（(])/.test(clean(b.textContent)))) { hasPurchase = true; break; }
      }
      if (hasPurchase) {
        const rs = [...table.rows].filter((r) => r.closest('table') === table && [...r.cells].some((c) => c.tagName === 'TD'));
        if (rs.length) {
          let shape = null;
          const layout = [];
          for (const r of rs) {
            const cells = [...r.cells];
            if (cells.length < 3 || cells.length > 4 || cells.some((c) => c.colSpan !== 1 || c.rowSpan !== 1)) { shape = null; break; }
            const item = cells.findIndex((c) => c.querySelector('img[src*="/client/item/"],button[aria-label$="的物品資訊"]'));
            const input = cells.findIndex((c) => c.querySelector('input[type="number"]'));
            const prices = cells.flatMap((c, i) => {
              const m = clean(roiPriceText(c)).match(amtRx);
              return m?.[2] && !c.querySelector('input,button:not([data-roi-price-search]),a') ? [i] : [];
            });
            if (item < 0 || input < 0 || prices.length !== 1 || new Set([item, input, prices[0]]).size !== 3) { shape = null; break; }
            const roles = cells.map((c, i) => i === item ? 'item' : i === input ? (cells.length === 3 ? 'input-stock' : 'input') : i === prices[0] ? 'price' : 'stock');
            const sig = roles.join(',');
            if (shape && sig !== shape) { shape = null; break; }
            shape = sig;
            cells.forEach((cell, i) => layout.push([cell, roles[i]]));
          }
          if (shape) {
            const headings = [...table.rows].filter((r) => r.closest('table') === table && [...r.cells].every((c) => c.tagName === 'TH'));
            const roles = shape.split(',');
            if (!headings.some((r) => r.cells.length !== roles.length)) {
              headings.forEach((r) => [...r.cells].forEach((cell, i) => layout.push([cell, roles[i]])));
            }
            if (!table.classList.contains('roi-market-table')) table.classList.add('roi-market-table');
            for (const [cell, role] of layout) {
              if (cell.dataset.roiMarketCol !== role) cell.dataset.roiMarketCol = role;
            }
          }
        }
      }

      const hdr = [...table.rows].find((r) => r.cells.length && [...r.cells].every((c) => c.tagName === 'TH'));
      const pCols = new Set(hdr ? [...hdr.cells].flatMap((c, i) => (headRx.test(clean(c.textContent)) ? [i] : [])) : []);

      for (const td of table.querySelectorAll('td')) {
        if (td.closest('table') !== table) continue;
        const plain = [...td.querySelectorAll('*')].every((el) => el.closest('[data-roi-price-search]') || el.tagName === 'SPAN');
        const val = plain ? clean(roiPriceText(td)).match(amtRx) : null;
        if (state.moneyColor && val && (val[2] || pCols.has(td.cellIndex))) {
          applyMoneyColor(td, val[1]);
        }
        if (state.priceSearch === false) td.querySelector('[data-roi-price-search]')?.remove();
        if (state.priceSearch !== false && hasTownSearch && td.dataset.roiMarketCol === 'price') {
          const row = td.closest('tr');
          const itemCell = [...row.cells].find((c) => c.dataset.roiMarketCol === 'item');
          const nameBtn = itemCell?.querySelector('button,a');
          const iName = clean(nameBtn?.textContent || '');
          if (iName) {
            let qBtn = td.querySelector('[data-roi-price-search]');
            if (!qBtn) {
              qBtn = document.createElement('button');
              qBtn.type = 'button'; qBtn.dataset.roiPriceSearch = ''; qBtn.textContent = '🔍';
              // React 重用同一列顯示其他商品時，點擊須搜尋目前的品名而非建立按鈕時的品名。
              qBtn.onclick = (e) => { e.preventDefault(); e.stopPropagation(); if (qBtn.dataset.roiPriceSearch) triggerNativeTownSearch(qBtn.dataset.roiPriceSearch); };
              td.appendChild(qBtn);
            }
            if (qBtn.dataset.roiPriceSearch !== iName) qBtn.dataset.roiPriceSearch = iName;
            if (qBtn.title !== `跨城搜尋：${iName}`) qBtn.title = `跨城搜尋：${iName}`;
          }
        }
      }

      nativeMarketTableSig.set(table, `${colorFlag}|${searchFlag}|${townFlag}|${table.rows.length}|${table.textContent}`);
    }

    if (state.moneyColor) {
      for (const leg of document.querySelectorAll('fieldset > legend')) {
        if (clean(roiPriceText(leg)) !== '搜尋所有城鎮的攤位') continue;
        const field = leg.parentElement;
        const tbl = field?.querySelector('table.xp-table');
        if (!tbl) continue;
        const sig = `${tbl.rows.length}|${tbl.textContent}`;
        if (nativeTownMoneySig.get(tbl) === sig) continue;
        for (const el of tbl.querySelectorAll('td :is(div,span,p,b,strong,small)')) {
          if (el.children.length || el.closest('button,a,input,select,[data-roi-price-search]')) continue;
          const v = clean(el.textContent).match(amtRx);
          if (v?.[2]) applyMoneyColor(el, v[1]);
        }
        nativeTownMoneySig.set(tbl, sig);
      }
    }
  }

  let sharedAudioCtx = null;
  const playTone = (freq, type, dur, delay = 0) => {
    if (!state.sound) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') sharedAudioCtx = new AudioCtx();
      if (sharedAudioCtx.state === 'suspended') sharedAudioCtx.resume().catch(() => {});
      const ctx = sharedAudioCtx;
      const osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = type; osc.frequency.setValueAtTime(freq, ctx.currentTime + delay);
      g.gain.setValueAtTime(0.12, ctx.currentTime + delay);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + dur);
      osc.connect(g); g.connect(ctx.destination);
      osc.start(ctx.currentTime + delay); osc.stop(ctx.currentTime + delay + dur);
    } catch {}
  };
  const alertUser = (title, text, isDanger = false) => {
    if (isDanger) { playTone(220, 'sawtooth', 0.2, 0); playTone(165, 'sawtooth', 0.3, 0.2); }
    else { playTone(880, 'sine', 0.15, 0); playTone(1318, 'triangle', 0.25, 0.15); }
    if (state.notify && Date.now() - state.lastNotifyAt > TIMING.notifyCooldown && typeof GM_notification === 'function') {
      state.lastNotifyAt = Date.now();
      GM_notification({ title, text, timeout: TIMING.notifyDuration });
    }
  };

  let foregroundMvpSnapshot = null;

  function applyCharRoster(characters, notify, previous = state.chars) {
    const prevRun = new Set(previous.filter(c => c.running).map(c => Number(c.id)));
    if (previous.length > 0) {
      const stopped = characters.filter((c) => !c.running && prevRun.has(Number(c.id)));
      for (const c of stopped) recordCharAlert(c.id, '已停止掛機');
      if (notify && state.stopAlerts !== false && stopped.length) alertUser('🚨 分身停機警告', `${stopped.map((c) => c.name).join('、')} 已停止掛機`, true);
    }
    state.chars = characters;
    state.myCharIds = new Set(characters.map((c) => Number(c.id)));
    state.charRosterLoaded = true;
    for (const c of characters) {
      if (c.running && state.charAlerts[c.id]?.reason === '已停止掛機') delete state.charAlerts[c.id];
    }
    for (const cache of [state.charZenyMap, state.initZenyMap, state.charAlerts]) {
      for (const id of Object.keys(cache)) {
        if (!state.myCharIds.has(Number(id))) delete cache[id];
      }
    }
    if (!Object.keys(state.charAlerts).length) document.getElementById('ro-fab')?.classList.remove('roi-stop-alert');
    renderChars();
  }

  function onApiData(url, text, foreground = true) {
    try {
      if (!text || text[0] !== '{') return;
      const path = String(url).replace(location.origin, '').split('?')[0];
      if (path !== '/api/characters' && !/^\/api\/characters\/\d+$/.test(path)) return;
      const d = JSON.parse(text);
      if (path === '/api/characters' && Array.isArray(d.characters) && d.characters.length <= 12) {
        nativeRosterIds = new Set(d.characters.map(c => Number(c.id)));
        // 原生名單比既有共享快取新，之後只接受更晚寫入的共享資料。
        lastSharedCharPollAt = Math.max(lastSharedCharPollAt, Date.now());
        applyCharRoster(d.characters, !canShareCharPoll());
        if (canShareCharPoll()) applySharedCharPoll(readSharedCharPoll());
      } else if (d.characterId && d.snapshot?.character) {
        const cid = Number(d.characterId);
        if (state.charRosterLoaded && !state.myCharIds.has(cid)) return;
        const ch = d.snapshot.character;
        if (foreground) {
          if (state.activeCharId !== cid) {
            combatHitMeter.reset();
            if (state.activeCharId != null) {
              clearQueuedCharacterLogs();
              state.dmgSum = state.hits = state.maxDmg = state.damageTaken = 0;
            }
            refineIdentityEpoch++;
            pageNet.events.dispatchEvent(new Event('ui-abort'));
          }
          state.activeCharId = cid;
          const batch = d.snapshot.craftBatch;
          state.craftProgressAt = Date.now();
          if (batch && Number.isSafeInteger(batch.remaining) && !batch.arrow && batch.itemId && !ITEM_NAME_CACHE.has(batch.itemId)) {
            ensurePackItemsLoaded();
          }
          state.craftProgress = batch && Number.isSafeInteger(batch.remaining)
            ? (batch.arrow ? '箭矢' : (ITEM_NAME_CACHE.get(batch.itemId) || '物品')) + '批次製作・剩 ' + batch.remaining + ' 次'
              + (batch.needSp > ch.sp ? '・等待 SP 回復' : '') : '';
          state.activeCharName = ch.name || d.name;
          foregroundMvpSnapshot = Array.isArray(d.snapshot.mvpLastKill) ? d.snapshot : null;
        }
        if (typeof ch.zeny === 'number') {
          if (state.initZenyMap[cid] === undefined) state.initZenyMap[cid] = ch.zeny;
          if (foreground) {
            state.curZeny = ch.zeny;
            localZenyAt.set(cid, Date.now());
          }
          state.charZenyMap[cid] = ch.zeny;
        }
        if (foreground && canShareCharPoll()) applySharedCharPoll(readSharedCharPoll());
        updateHUD(); renderChars();
      }
    } catch {}
  }

  const pollFetch = page.fetch.bind(page);
  let detailRequest = 0;
  // 頁面（遊戲）發出的 fetch 進行中／已完成數；腳本自己的輪詢走 pollFetch，不計入。
  // events：每個遊戲請求完成時發 'settled'（detail: path/method/status），全隊移動等流程用來取代固定等待。
  const pageNet = { inFlight: 0, settled: 0, events: new EventTarget() };

  try {
    const origFetch = page.fetch;
    if (origFetch) {
      page.fetch = async function (...args) {
        const u = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
        const path = u.replace(location.origin, '').split('?')[0];
        const isDetail = /^\/api\/characters\/\d+$/.test(path);
        const request = isDetail ? ++detailRequest : 0;
        const method = String(args[1]?.method || args[0]?.method || 'GET').toUpperCase();
        const storageAttempt = path === '/api/storage' && method === 'GET' && !warehouseRefreshAttempt?.claimed
          ? warehouseRefreshAttempt : null;
        if (storageAttempt) storageAttempt.claimed = true;
        pageNet.inFlight++;
        let res;
        try { res = await origFetch.apply(this, args); }
        finally {
          if (storageAttempt) {
            if (!res?.ok) finishWarehouseRefresh(storageAttempt, false);
            else {
              try {
                res.clone().json().then(body => finishWarehouseRefresh(storageAttempt, Array.isArray(body?.storage?.items)),
                  () => finishWarehouseRefresh(storageAttempt, false));
              } catch { finishWarehouseRefresh(storageAttempt, false); }
            }
          }
          pageNet.inFlight--; pageNet.settled++;
          try { pageNet.events.dispatchEvent(new CustomEvent('settled', { detail: { path, method, status: res?.status ?? 0 } })); } catch {}
        }
        if (path === '/api/characters' || isDetail) {
          try { res.clone().text().then((t) => { if (!isDetail || request === detailRequest) onApiData(u, t); }).catch(() => {}); } catch {}
        }
        return res;
      };
    }
  } catch {}

  const charPollKey = 'roi-char-poll-v1';
  const canShareCharPoll = () => typeof navigator.locks?.request === 'function' &&
    typeof GM_addValueChangeListener === 'function';
  let nativeRosterIds = null;
  let lastSharedCharPollAt = 0;
  let polledRoster = false;
  let charPollBusy = false;
  const charPollInterval = TIMING.charPollInterval;
  // 重用門檻須小於輪詢間隔，否則計時器準時觸發時會跳過自己上一輪的結果，實際週期變成 90 秒。
  const charPollReuseMs = charPollInterval - TIMING.charPollReuseMargin;
  const localZenyAt = new Map();

  function validateCharPoll(data) {
    if (!data || !Number.isSafeInteger(data.at) || data.at <= 0 || data.at > Date.now() ||
        !Array.isArray(data.characters) || data.characters.length > 12 ||
        !data.characters.every(c => c && positiveId(c.id) && typeof c.name === 'string' &&
          typeof c.running === 'boolean') || !isPlainRecord(data.zeny)) return null;
    return data;
  }

  function readSharedCharPoll() {
    try { return validateCharPoll(GM_getValue(charPollKey, null)); }
    catch { return null; }
  }

  function matchesCharAccount(characters) {
    if (nativeRosterIds) return characters.some(c => nativeRosterIds.has(Number(c.id)));
    return state.activeCharId != null && characters.some(c => Number(c.id) === state.activeCharId);
  }

  function applySharedCharPoll(data) {
    if (!data || data.at <= lastSharedCharPollAt || Date.now() - data.at >= 45000 ||
        !matchesCharAccount(data.characters)) return;
    lastSharedCharPollAt = data.at;
    applyCharRoster(data.characters, false);
    applyPollZeny(data);
  }

  function applyPollZeny({ at, characters, zeny }) {
    for (const { id } of characters) {
      const balance = zeny[id];
      if (!Number.isSafeInteger(balance) || balance < 0 || (localZenyAt.get(Number(id)) ?? 0) >= at) continue;
      // 本頁目前角色由前景 API／攤位快照維護 curZeny；輪詢值（deferCatchup）只寫清單會讓清單與儀表盤餘額互相跳動。
      if (Number(id) === state.activeCharId && localZenyAt.has(Number(id))) continue;
      state.charZenyMap[id] = balance;
      state.initZenyMap[id] ??= balance;
    }
    renderChars();
  }

  async function fetchCharPoll(allBalances = true) {
    const at = Date.now();
    const signal = globalThis.AbortSignal?.timeout?.(15000);
    const response = await pollFetch('/api/characters', { signal });
    if (!response.ok) return null;
    const { characters } = await response.json();
    const data = validateCharPoll({ at, characters, zeny: {} });
    if (!data) return null;
    const queue = characters.filter(c => allBalances || state.charZenyMap[c.id] === undefined);
    async function readBalances() {
      while (queue.length) {
        const id = Number(queue.shift().id);
        try {
          const response = await pollFetch(`/api/characters/${id}?deferCatchup=1`, { signal });
          if (!response.ok) continue;
          const detail = await response.json();
          const balance = detail.snapshot?.character?.zeny;
          if (Number(detail.characterId) === id && Number.isSafeInteger(balance) && balance >= 0) data.zeny[id] = balance;
        } catch {}
      }
    }
    await Promise.all(Array.from({ length: Math.min(3, queue.length) }, readBalances));
    return data;
  }

  async function pollChars() {
    if (document.hidden || charPollBusy) return;
    charPollBusy = true;
    try {
      if (canShareCharPoll()) {
        await navigator.locks.request('roi-leader', { ifAvailable: true }, async lock => {
          if (!lock || document.hidden) return;
          const previous = readSharedCharPoll();
          if (previous && Date.now() - previous.at < charPollReuseMs && matchesCharAccount(previous.characters)) {
            applySharedCharPoll(previous);
            return;
          }
          // 已驗證的名單和快取同帳號時才可跳過請求；未辨識角色讓原生 API 建立身分。
          if (previous && Date.now() - previous.at < charPollReuseMs && !nativeRosterIds && state.activeCharId == null) return;
          const data = await fetchCharPoll();
          if (!data) return;
          nativeRosterIds = new Set(data.characters.map(c => Number(c.id)));
          const sameAccount = previous?.characters.some(c => nativeRosterIds.has(Number(c.id)));
          // 只有最近兩輪內的共享名單可作為停機比較基準，避免重開頁面時把數小時前的狀態當成剛停機。
          const baseline = sameAccount && Date.now() - previous.at < charPollInterval * 2 ? previous.characters : state.chars;
          GM_setValue(charPollKey, data);
          lastSharedCharPollAt = data.at;
          applyCharRoster(data.characters, true, baseline);
          applyPollZeny(data);
        });
        return;
      }
      if (polledRoster && !document.hasFocus()) {
        let elapsed = Infinity;
        try { elapsed = Date.now() - Number(localStorage.getItem('roi-last-chars-poll-at')); } catch {}
        if (elapsed >= 0 && elapsed < 12000) return;
      }
      const data = await fetchCharPoll(false);
      if (!data) return;
      polledRoster = true;
      try { localStorage.setItem('roi-last-chars-poll-at', String(Date.now())); } catch {}
      applyCharRoster(data.characters, true);
      applyPollZeny(data);
    } catch {}
    finally { charPollBusy = false; }
  }

  const rxRareDrop = /(?:卡片|稀有)!/;
  const rxDangerLog = /戰鬥不能|已經死亡|超過負重.*停止/;
  const rxDmgLog = /對\s+(.+?)\s+造成(?:\s+\d+\s*段)?\s+([\d,]+)\s*點傷害/;
  const rxTakenLog = /對你造成\s*([\d,]+)\s*點傷害/;
  const logBody = (text) => text.replace(/^\[\d{1,2}:\d{2}(?::\d{2})?\]\s*/, '');
  const logNumber = (value) => {
    const number = Number(value?.replace(/,/g, ''));
    return Number.isSafeInteger(number) && number > 0 ? number : 0;
  };

  function readOutgoingDamage(body) {
    const hit = body.match(rxDmgLog);
    const target = hit?.[1].trim().replace(/^(?:\[反擊\]|\[範圍\])+/, '');
    if (!target || /^(?:生命體|寵物)/.test(body) || /^(?:你|生命體)$/.test(target)) return null;
    const damage = logNumber(hit[2]);
    return damage ? { target, damage } : null;
  }

  function createCombatHitMeter(startedAt = Date.now()) {
    const encounterStart = /^(?:發現\s+.+\s+Lv\.\d+|.+\s+Lv\.\d+\s+主動朝你衝過來)/;
    const encounterEnd = /^成功擊敗\s+/;
    const interrupted = /^(?:正在搜尋附近的怪物|已搜尋\s+\d+\s*秒仍找不到怪物|引怪中|略過\s+.+繼續尋找目標|瞬間移動|返回存檔點|前往|抵達|移動到|掛機開始|掛機停止)|已經死亡|戰鬥不能/;
    let active = null, lastId = -1, elapsed = 0, hits = 0;
    function interrupt(at) {
      active = null;
      startedAt = at;
    }
    return {
      record(body, event, dealtDamage) {
        if (!Number.isSafeInteger(event?.id) || event.id <= lastId ||
            !Number.isFinite(event.wall) || event.wall < startedAt) return;
        if (encounterStart.test(body)) {
          if (!active || body.startsWith('發現')) active = { at: event.wall, hits: 0 };
        } else if (interrupted.test(body)) {
          active = null;
        } else if (active && encounterEnd.test(body)) {
          const duration = event.wall - active.at;
          if (active.hits > 0 && duration > 0) {
            elapsed += duration;
            hits += active.hits;
          }
          active = null;
        } else if (active && dealtDamage && event.wall >= active.at) {
          active.hits++;
        } else return;
        lastId = event.id;
      },
      interrupt,
      reset(at = Date.now()) {
        interrupt(at);
        lastId = -1;
        elapsed = hits = 0;
      },
      get rate() { return elapsed ? hits * 1000 / elapsed : null; }
    };
  }
  const combatHitMeter = createCombatHitMeter();

  const mvpBattleHistory = new Map();
  const mvpHistoryLimit = 150;

  function classifyMvpLog(text, isKnownBoss) {
    const body = logBody(text);
    let match;
    if ((match = body.match(/^★\s*MVP!打倒了\s+(.+?):\s*MVP 經驗/))) {
      return { boss: clean(match[1]), kind: 'battle', hasLoot: body.includes('MVP 獎勵') };
    }
    if ((match = body.match(/^★?\s*(?:【MVP】|\[MVP\])你的隊伍在 .+? 搶到了 (.+?)!/))) {
      return { boss: clean(match[1]), kind: 'battle', hasLoot: /[,，]\s*獲得 /.test(body) };
    }
    if ((match = body.match(/^(?:【MVP】|\[MVP\]).+? 的 (.+?) 被別的隊伍搶走了/))) {
      return { boss: clean(match[1]), kind: 'battle', hasLoot: /[,，]\s*獲得 /.test(body) };
    }
    match = body.match(/^成功擊敗 (.+?)!$/);
    if (match && isKnownBoss(clean(match[1]))) return { boss: clean(match[1]), kind: 'battle', hasLoot: false };
    match = body.match(/^(?:\[隊伍分配\]\s*(?:.+? 擊敗的 )?)?(.+?) 掉落了(?:卡片[:：]|\s)/)
      || body.match(/^(?:◆◆ 撿到卡片:|◆ 稀有掉落!撿到).+?\(([^()]+)\)(?:\(必撿.*?\))?[。.!]*$/);
    if (match && isKnownBoss(clean(match[1]))) return { boss: clean(match[1]), kind: 'loot', hasLoot: true };
    return null;
  }

  function recordMvpLog(text, characterId, eventId) {
    if (!Number.isSafeInteger(characterId) || characterId <= 0) return;
    const known = name => mvpRadar?.isKnownBoss(name) ?? false;
    const body = logBody(text);
    const entry = classifyMvpLog(text, known);
    const hit = entry ? null : readOutgoingDamage(body);
    const taken = entry || hit ? null : body.match(/^(.+?)(?: 使用[^,，]+[,，])?\s*對你造成\s*([\d,]+)\s*點傷害/);
    const boss = entry?.boss ?? hit?.target ?? taken?.[1];
    if (!boss || boss.length > 80 || (!entry && !known(boss))) return;
    let history = mvpBattleHistory.get(characterId);
    if (!history) {
      if (mvpBattleHistory.size >= 12) mvpBattleHistory.delete(mvpBattleHistory.keys().next().value);
      history = { entries: [], seen: new Set(), combat: new Map(), rev: 0 };
      mvpBattleHistory.set(characterId, history);
    }
    if (eventId && history.seen.has(eventId)) return;
    if (eventId) {
      history.seen.add(eventId);
      if (history.seen.size > 600) history.seen.delete(history.seen.values().next().value);
    }
    if (entry) {
      history.entries.unshift({ ...entry, text: text.slice(0, 600) });
      if (history.entries.length > mvpHistoryLimit) history.entries.pop();
    } else {
      const summary = history.combat.get(boss) ?? { damage: 0, hits: 0, taken: 0 };
      if (hit) {
        summary.damage += hit.damage;
        summary.hits++;
      } else {
        summary.taken += logNumber(taken[2]);
      }
      history.combat.set(boss, summary);
    }
    history.rev++;
  }
  const rxExpLog = /獲得\s*Base EXP\s*([\d,]+)(?:\s*\(\s*\d+(?:\.\d+)?\s*%\s*\))?\s*\/\s*Job EXP\s*([\d,]+)/;
  const rxLootLog = /撿取物品\s*[:：]\s*(.+?)\s*[×xX*]\s*(\d+)/;
  function parseLog(t, historical = false, combatEvent = null) {
    if (state.paused) return;
    if (!historical) {
      const body = logBody(t);
      const damage = readOutgoingDamage(body)?.damage ?? 0;
      combatHitMeter.record(body, combatEvent, damage > 0);
      if (damage) {
        state.dmgSum += damage;
        state.hits++;
        state.maxDmg = Math.max(state.maxDmg, damage);
      }
      state.damageTaken += logNumber(body.match(rxTakenLog)?.[1]);
    }
    if (t.includes('成功擊敗')) state.kills++;
    const em = t.match(rxExpLog);
    if (em) { state.bexp += parseInt(em[1].replace(/,/g, ''), 10) || 0; state.jexp += parseInt(em[2].replace(/,/g, ''), 10) || 0; }
    const lm = t.match(rxLootLog);
    if (lm) {
      const name = lm[1].trim(), q = parseInt(lm[2], 10) || 1;
      state.pickupQty += q;
      state.loot[name] = (state.loot[name] || 0) + q;
      state.lootRev++;
    }
    if (t.includes('沒有撿起的物品消失了')) state.missed++;
  }

  const priceOptionKey = 'warehouse-auto-protect-v1';
  const savedPriceOptions = readValidatedSetting(priceOptionKey, validatePriceOptions, {});
  const validThreshold = (n) => Number.isSafeInteger(n) && n > 0 && n <= 1e12;
  let priceOptions = { enabled: savedPriceOptions?.enabled !== false,
    threshold: validThreshold(savedPriceOptions?.threshold) ? savedPriceOptions.threshold : 100000 };
  const priceEvidence = new Map();
  let evidenceExpires = Infinity;
  const stable = (v) =>
    Array.isArray(v)
      ? v.map(stable)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, stable(v[k])]),
          )
        : v;
  const protectionSpec = (i) =>
    JSON.stringify(
      stable(
        Object.fromEntries(
          Object.entries(i).filter(([k]) => !['itemId', 'name', 'price', 'qty', 'cartUid'].includes(k)),
        ),
      ),
    );

  function rebuildPriceEvidence() {
    priceEvidence.clear();
    evidenceExpires = Infinity;
    const rows = new Map(mktListings.map((r) => [r.key, r]));
    for (const [key, row] of mktCrossMap) {
      if (!rows.has(key) || rows.get(key).seen < row.seen) rows.set(key, row);
    }
    const now = Date.now();
    for (const r of rows.values()) {
      if (r.seen + 90000 <= now || !r.protectionSpec || r.vendorId == null || !Number.isSafeInteger(r.price) || r.price <= 0) continue;
      evidenceExpires = Math.min(evidenceExpires, r.seen + 90000);
      const id = String(r.id);
      if (!priceEvidence.has(id)) priceEvidence.set(id, { minimum: Infinity, groups: new Map(), sellers: 0 });
      const stats = priceEvidence.get(id);
      stats.minimum = Math.min(stats.minimum, r.price);
      if (!stats.groups.has(r.protectionSpec)) stats.groups.set(r.protectionSpec, new Set());
      const sellers = stats.groups.get(r.protectionSpec);
      sellers.add(String(r.vendorId));
      stats.sellers = Math.max(stats.sellers, sellers.size);
    }
  }
  // 只合併本次變更的欄位（enabled 或 threshold），不以本頁舊值覆寫其他分頁剛改的另一欄。
  // 原 Tampermonkey 選單的兩個指令已由儀表盤「設定」分頁的同一組控制項取代（同鍵、同驗證、即時生效）。
  function savePriceOptions(patch) {
    priceOptions = updateStoredValue(priceOptionKey, validatePriceOptions, priceOptions, (latest) => ({ ...latest, ...patch }));
    refreshWarehouse();
    syncHudSettings();
  }
  const instanceLockReasons = new Set(['自動保護：精煉裝備', '自動保護：有洞裝備', '自動保護：特殊/插卡']);
  const isStarProtected = (id) => Boolean(state.whProtectPins && Object.hasOwn(state.whPins, id));
  function hasWarehouseGuard(field) {
    const pane = field?.parentElement?.parentElement;
    return [...(pane?.querySelectorAll('button[aria-expanded]') || [])].some(button => button.textContent.includes('保護設定'));
  }
  function removeLegacyWarehousePin(id) {
    if (!Object.hasOwn(state.whPins, id) ||
        !confirm('從助手舊版自選移除「' + state.whPins[id] + '」？其他保護規則仍會生效。')) return false;
    if (state.whMarks[id] === 'neutral') setWarehouseEntry('marks', id, null);
    setWarehouseEntry('pins', id, null);
    renderedOldPins = null;
    const pane = document.querySelector('#pane-cfg');
    if (pane) syncOldPins(pane);
    refreshWarehouse();
    return true;
  }
  function getLockReason(id, name, text, li, usesNativeGuard = false) {
    const badge = li?.querySelector('span[aria-label][title*="不能手動賣給商店"], span[aria-label][title*="不能賣給商店"]');
    if (badge) return '遊戲保護：' + badge.getAttribute('aria-label');
    if (state.whMarks[id] === 'lock') return '手動上鎖';
    // ★ 優先於手動解除（neutral）：開啟「清倉排除自選」時，有 ★ 一律保護。
    if (isStarProtected(id)) return '舊版自選保護';
    if (state.whMarks[id] === 'neutral') return '';
    if (!(usesNativeGuard && state.whAutoLocks[id]?.startsWith('自動保護：')) && state.whAutoLocks[id] && !instanceLockReasons.has(state.whAutoLocks[id])) return state.whAutoLocks[id];
    if (!usesNativeGuard && state.whAutoEquipCard) {
      if (/卡片$/.test(name)) return '自動保護：卡片';
      if (Number(name.match(/^\+\s*(\d+)/)?.[1]) > 0) return '自動保護：精煉裝備';
      if (/\[[1-9]\d*\]/.test(name)) return '自動保護：有洞裝備';
      if (/(?:已插卡|鍛造|寵物蛋|神秘紫箱|老舊收集冊)/.test(text)) return '自動保護：特殊/插卡';
    }
    const kw = state.customProtectWords.find((w) => w && name.includes(w));
    if (kw) return `自訂貴重詞：「${kw}」`;
    if (!priceOptions.enabled) return '';
    if (Date.now() >= evidenceExpires) rebuildPriceEvidence();
    const stats = priceEvidence.get(String(id));
    return stats?.sellers >= 3 && stats.minimum >= priceOptions.threshold
      ? `已載入攤位普通同規格掛牌：${stats.sellers} 位賣家，最低 ${stats.minimum.toLocaleString('zh-TW')} Zeny；不代表成交價` : '';
  }

  let whSaveTimer = null;
  let whRetryUsed = false;
  const warehouseFields = { marks: 'whMarks', autoLocks: 'whAutoLocks', pins: 'whPins' };
  const pendingWhChanges = Object.fromEntries(Object.keys(warehouseFields).map(key => [key, new Map()]));

  function setWarehouseEntry(field, id, value) {
    const entries = state[warehouseFields[field]];
    if (value === null ? !Object.hasOwn(entries, id) : entries[id] === value) return;
    if (value === null) delete entries[id];
    else entries[id] = value;
    // 遠端刷新衍生的 autoLocks 只影響這次畫面。儲存時只合併本地差異。
    if (!applyingRemote) {
      whRetryUsed = false;
      pendingWhChanges[field].set(id, value);
      saveWarehouseSoon();
    }
  }

  function mergeWarehouseChanges(data) {
    for (const [field, changes] of Object.entries(pendingWhChanges)) {
      const entries = data[field] ??= {};
      for (const [id, value] of changes) {
        if (value === null) delete entries[id];
        else entries[id] = value;
      }
    }
    return data;
  }

  function applyWarehouseData(data) {
    for (const [field, key] of Object.entries(warehouseFields)) state[key] = data[field] || {};
  }

  function flushWarehouseSave({ sync = false } = {}) {
    if (whSaveTimer) { clearTimeout(whSaveTimer); whSaveTimer = null; }
    if (!Object.values(pendingWhChanges).some(changes => changes.size)) return;
    function persist() {
      // 等候鎖期間，卸載事件可能已經同步寫入。
      if (!Object.values(pendingWhChanges).some(changes => changes.size)) return;
      const raw = GM_getValue('warehouse-helper-v1', { marks: {}, autoLocks: {} });
      let latest;
      try { latest = validateWarehouse(typeof raw === 'string' ? JSON.parse(raw) : raw); }
      catch (error) {
        // 已存資料損毀時改以本頁已驗證的狀態為基底，避免待寫差異永遠無法落盤。
        console.warn('便利助手倉庫已存資料無效，改以本頁狀態覆寫', error);
        latest = { marks: { ...state.whMarks }, autoLocks: { ...state.whAutoLocks }, pins: { ...state.whPins } };
      }
      const merged = validateWarehouse(mergeWarehouseChanges(latest));
      GM_setValue('warehouse-helper-v1', JSON.stringify(merged));
      for (const changes of Object.values(pendingWhChanges)) changes.clear();
      applyWarehouseData(merged);
    }
    function failed(error) {
      console.warn('便利助手倉庫設定儲存失敗', error);
      if (whRetryUsed || whSaveTimer || !Object.values(pendingWhChanges).some(changes => changes.size)) return;
      whRetryUsed = true;
      whSaveTimer = setTimeout(flushWarehouseSave, 2000);
    }
    try {
      if (!sync && typeof navigator.locks?.request === 'function') {
        return navigator.locks.request('roi-wh-save-lock', persist).catch(failed);
      }
      persist();
    } catch (error) {
      failed(error);
    }
  }
  function saveWarehouseSoon() {
    if (!applyingRemote && !whSaveTimer) whSaveTimer = setTimeout(flushWarehouseSave, 400);
  }
  window.addEventListener('pagehide', () => flushWarehouseSave({ sync: true }));
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushWarehouseSave({ sync: true }); });

  function warehouseItemId(li) {
    const iconId = li?.querySelector('img[src*="/client/item/"]')?.getAttribute('src')?.match(/\/client\/item\/(\d+)\.png(?:[?#]|$)/)?.[1];
    if (iconId || !li) return iconId;

    // 舊版介面不渲染物品圖示。從已提交的倉庫列取得道具 ID。
    let row = getReactFiber(li);
    if (!row) return undefined;
    let root = row;
    while (root.return) root = root.return;
    if (!root.stateNode?.current) return undefined;
    if (root.stateNode.current !== root) row = row.alternate;
    const item = row?.child?.memoizedProps?.it;
    if (row?.stateNode !== li || row.key == null || item?.sid == null ||
        String(item.sid) !== row.key || !Number.isSafeInteger(item.itemId) || item.itemId < 1) return undefined;
    return String(item.itemId);
  }

  function warehouseTotal(field, action) {
    const buttons = [...field.querySelectorAll('button')].filter(b => b.closest('fieldset') === field);
    const counts = buttons.map(b => clean(b.textContent).match(/^(直接賣掉|取出|領出|存入)\s*(\d+)\s*項/))
      .filter(m => m && m[1] === action);
    return counts.length === 1 ? Number(counts[0][2]) : null;
  }

  function readSaleItems(field) {
    const usesNativeGuard = hasWarehouseGuard(field);
    const items = [];
    for (const cb of field.querySelectorAll('li input[type="checkbox"]:checked')) {
      const li = cb.closest('li'), id = warehouseItemId(li);
      const name = clean(li.querySelector('button[aria-label$="的物品資訊"]')?.textContent);
      const num = li.querySelector('input[type="number"]');
      const qty = num ? Number(num.value) : Number(clean(li.textContent).match(/×\s*([\d,]+)/)?.[1]?.replace(/,/g,''));
      if (!id || !name || !visible(li) || cb.disabled || !Number.isSafeInteger(qty) || qty < 1) throw Error('待售物品或數量無法核對。');
      if (getLockReason(id, name, clean(li.textContent), li, usesNativeGuard)) throw Error(name + ' 已上鎖，請先取消勾選。');
      items.push({id, name, qty});
    }
    if (!items.length || items.length !== warehouseTotal(field, '直接賣掉')) throw Error('待售清單與遊戲總項數不同，請清除其他分類的勾選，再分批出售。');
    return items;
  }

  // 背景指令直接呼叫 API；遊戲另有自己的倉庫快取，需由原生唯讀按鈕重讀。
  let pendingWarehouseRefresh = null;
  let warehouseRefreshAttempt = null;
  function finishWarehouseRefresh(attempt, confirmed) {
    if (!attempt || attempt !== warehouseRefreshAttempt) return;
    clearTimeout(attempt.timer);
    warehouseRefreshAttempt = null;
    const pending = pendingWarehouseRefresh;
    if (!pending) return;
    if (pending === attempt.pending && confirmed) {
      pendingWarehouseRefresh = null;
      return;
    }
    if (pending === attempt.pending && pending.attempts < 2) {
      // 讓失敗的原生讀取結束後再試一次；切角、隱藏及面板狀態仍由同一入口檢核。
      pending.retryAfter = Date.now() + 1000;
      setTimeout(() => {
        if (pendingWarehouseRefresh === pending) refreshNativeWarehouseIfNeeded();
      }, 1000);
    } else if (pending !== attempt.pending) queueMicrotask(refreshNativeWarehouseIfNeeded);
  }
  function markWarehouseChanged(actor, epoch) {
    if (actor !== Number(state.activeCharId) || epoch !== refineIdentityEpoch) return;
    if (warehouseRefreshAttempt && (warehouseRefreshAttempt.pending.actor !== actor || warehouseRefreshAttempt.pending.epoch !== epoch)) {
      clearTimeout(warehouseRefreshAttempt.timer);
      warehouseRefreshAttempt = null;
    }
    pendingWarehouseRefresh = { actor, epoch, attempts: 0, retryAfter: 0 };
    queueMicrotask(refreshNativeWarehouseIfNeeded);
  }
  function refreshNativeWarehouseIfNeeded() {
    const pending = pendingWarehouseRefresh;
    if (!pending) return;
    if (pending.actor !== Number(state.activeCharId) || pending.epoch !== refineIdentityEpoch) {
      pendingWarehouseRefresh = null;
      return;
    }
    if (warehouseRefreshAttempt || pending.attempts >= 2 || Date.now() < pending.retryAfter ||
        document.hidden || document.querySelector('dialog[open]')) return;
    const classic = [...document.querySelectorAll('fieldset > legend')].filter(legend =>
      /^倉庫(?:\s*[（(]|$)/.test(clean(legend.textContent))).map(legend => legend.parentElement);
    const grids = [...document.querySelectorAll('[role="group"][aria-label="倉庫"]')].map(grid => grid.parentElement);
    for (const panel of [...classic, ...grids]) {
      const refresh = [...panel.querySelectorAll('button')].find(button =>
        clean(button.textContent) === '重新整理' && visible(button) && !button.disabled &&
        [...button.parentElement.children].some(peer => peer.tagName === 'BUTTON' && /^(?:取出|領出)\s*\d+\s*項/.test(clean(peer.textContent))));
      if (!refresh) continue;
      pending.attempts++;
      const attempt = { pending, timer: null, claimed: false };
      warehouseRefreshAttempt = attempt;
      attempt.timer = setTimeout(() => finishWarehouseRefresh(attempt, false), 15000);
      try { refresh.click(); }
      catch { finishWarehouseRefresh(attempt, false); }
      return;
    }
  }
  let whSearchBusy = false;
  const warehouseRowSignatures = new WeakMap();
  function showWarehouseGuardNotice(field) {
    const key = 'roi-hide-warehouse-guard-notice-361';
    if (field.querySelector('[data-ro-guard-notice]') || GM_getValue(key, false) === true) return;
    const notice = document.createElement('aside');
    notice.dataset.roGuardNotice = '';
    notice.className = 'roi-status';
    notice.dataset.tone = 'info';
    notice.style.cssText = 'margin:4px 0;';
    notice.append('倉庫保護已更新。出售快選會略過遊戲標記為受保護的物品，也會保留助手自訂的鎖定。卡片、精煉裝備等保護規則可在遊戲的「保護設定」調整。 ');
    const label = document.createElement('label');
    label.style.cssText = 'display:inline-flex;align-items:center;gap:4px;cursor:pointer;white-space:nowrap;';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.onchange = () => {
      if (checkbox.checked) {
        GM_setValue(key, true);
        notice.remove();
      }
    };
    label.append(checkbox, ' 不再顯示這則提示');
    notice.append(label);
    field.querySelector(':scope > legend').after(notice);
  }

  function refreshWarehouse(rescanCustom = false) {
    const fields = [...document.querySelectorAll('fieldset')].filter((f) => {
      const leg = [...f.children].find((c) => c.tagName === 'LEGEND');
      return leg && /^倉庫(?:\s*[（(]|$)/.test(clean(leg.textContent)) && visible(f);
    });
    for (const f of fields) {
      showWarehouseGuardNotice(f);
      if (!state.whProtect) {
        f.querySelectorAll('[data-ro-wh-bar],[data-ro-lock],[data-roi-wh-pin-search]').forEach(el => el.remove());
        f.querySelectorAll('[data-roi-wh-locked]').forEach(el => el.removeAttribute('data-roi-wh-locked'));
        continue;
      }
      const usesNativeGuard = hasWarehouseGuard(f);
      let bar = f.querySelector('[data-ro-wh-bar]');
      if (!bar) {
        bar = document.createElement('div');
        bar.dataset.roWhBar = '';
        bar.className = 'roi-toolbar roi-toolbar-warn';
        bar.style.cssText = 'margin:4px 0 6px;';
        const mkBtn = (txt, fn, variant = '') => {
          const b = document.createElement('button');
          b.type = 'button'; b.className = variant ? `roi-btn ${variant}` : 'roi-btn'; b.textContent = txt;
          b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); fn(); };
          return b;
        };
        const stSpan = document.createElement('span');
        stSpan.dataset.roWhStatus = ''; stSpan.style.color = 'var(--roi-warning)';
        const getEpoch = () => (typeof refineIdentityEpoch === 'number' ? refineIdentityEpoch : 0);
        let selectBusy = false;
        const selectBtn = mkBtn('💰 勾選本頁未鎖定項目 (上限100)', async () => {
          if (selectBusy || selectBtn.disabled) return;
          const epoch = getEpoch();
          selectBusy = true;
          selectBtn.disabled = true;
          try {
            const usesNativeGuard = hasWarehouseGuard(f);
            const boxes = [...f.querySelectorAll('li input[type="checkbox"]')];
            const verb = clean(boxes.find(cb => visible(cb.closest('li')))?.getAttribute('aria-label')).split(' ')[0];
            let cnt = warehouseTotal(f, verb === '賣掉' ? '直接賣掉' : verb);
            if (cnt == null || cnt > 100) return;
            // 原生總數含其他分類。先檢查本頁已勾項目，再按原順序補足剩餘名額。
            const checked = boxes.filter(cb => cb.checked);
            if (checked.length > cnt) return;
            const ordered = checked.concat(boxes.filter(cb => !cb.checked));
            for (let i = 0; i < ordered.length; i++) {
              const reviewing = i < checked.length;
              if (!reviewing && cnt >= 100) break;
              if (i && i % 40 === 0) await sleep(0);
              const cb = ordered[i], li = cb.closest('li');
              if (getEpoch() !== epoch || document.hidden || !f.isConnected) return;
              if (!li || !f.contains(li) || cb.checked !== reviewing) return;
              if (cb.disabled || !visible(li)) continue;
              const currentVerb = clean(cb.getAttribute('aria-label')).split(' ')[0];
              if (currentVerb !== verb) return;
              const id = warehouseItemId(li);
              const name = clean(li.querySelector('button[aria-label$="的物品資訊"]')?.textContent);
              if (!id || !name || !li.isConnected) continue;
              if (getLockReason(id, name, clean(li.textContent), li, usesNativeGuard)) {
                if (cb.checked) {
                  cb.click();
                  if (cb.checked) return;
                  cnt--;
                }
                continue;
              }
              if (!cb.checked && cnt < 100) {
                cb.click();
                if (!cb.checked) return;
                if (++cnt % 15 === 0) {
                  await sleep(10);
                  if (getEpoch() !== epoch || document.hidden || !f.isConnected) return;
                }
              }
            }
          } finally {
            selectBusy = false;
            if (selectBtn.isConnected) selectBtn.disabled = false;
          }
        }, 'roi-btn-warn');
        bar.append(
          selectBtn,
          mkBtn('🔒 本頁全鎖', () => bulkWhLock(f, true)),
          mkBtn('🔓 本頁全解', () => bulkWhLock(f, false)),
          stSpan
        );
        f.insertBefore(bar, [...f.children].find((c) => c.tagName === 'UL') || null);
      }

      const list = f.querySelector(':scope > ul');
      if (!list) continue;
      for (const li of list.children) {
        // 只索引 DOM 參照；React 可重用同一列，身分、勾選與保護原因每次重讀。
        const cached = warehouseRowSignatures.get(li);
        const control = (node, selector) => node && li.contains(node) && node.matches(selector) ? node : li.querySelector(selector);
        const cb = control(cached?.cb, 'input[type="checkbox"]');
        const nameBtn = control(cached?.nameBtn, 'button[aria-label$="的物品資訊"]');
        if (!cb || !nameBtn) continue;
        const id = warehouseItemId(li);
        if (!id) continue;
        const name = clean(nameBtn.textContent), txt = clean(li.textContent);
        if (rescanCustom && !String(state.whAutoLocks[id] || '').startsWith('已載入攤位普通同規格掛牌') && state.whMarks[id] !== 'lock') setWarehouseEntry('autoLocks', id, null);
        if (instanceLockReasons.has(state.whAutoLocks[id])) { setWarehouseEntry('autoLocks', id, null); }
        const reason = getLockReason(id, name, txt, li, usesNativeGuard);
        if (reason && !reason.startsWith('遊戲保護：') && reason !== '舊版自選保護' && !instanceLockReasons.has(reason) && !state.whMarks[id] && !state.whAutoLocks[id]) { setWarehouseEntry('autoLocks', id, reason); }
        const saleChecked = reason && cb.checked && clean(cb.getAttribute('aria-label')).startsWith('賣掉 ');
        const signature = text => JSON.stringify([id, name, text, reason]);
        let search = control(cached?.search, '[data-roi-wh-pin-search]');
        let lBtn = control(cached?.lock, '[data-ro-lock]');
        if (!saleChecked && cached?.signature === signature(txt) &&
            (li.dataset.roiWhLocked !== undefined) === Boolean(reason) &&
            search === cached.search && lBtn === cached.lock && cb === cached.cb && nameBtn === cached.nameBtn &&
            lBtn.dataset.roiWhBadge === (reason ? 'lock' : 'unlock')) continue;
        if (!search) {
          search = document.createElement('button');
          search.type = 'button';
          search.textContent = '🔍';
          search.title = '跨城查價';
          search.dataset.roiWhPinSearch = '';
          search.onclick = async event => {
            event.preventDefault();
            event.stopPropagation();
            if (whSearchBusy) return;
            const epoch = typeof refineIdentityEpoch === 'number' ? refineIdentityEpoch : 0;
            const stale = () => document.hidden || (typeof refineIdentityEpoch === 'number' && refineIdentityEpoch !== epoch);
            whSearchBusy = true;
            try {
              const baseName = clean(li.querySelector('button[aria-label$="的物品資訊"]')?.textContent);
              if (!baseName) return;
              if (!findTownSearchUI(true)) {
                const tab = [...document.querySelectorAll('nav[aria-label="主選單"] button')].find(b => clean(b.textContent) === '攤位');
                if (!tab || tab.disabled) return;
                tab.click();
                if (typeof waitForUi === 'function') {
                  await waitForUi(() => findTownSearchUI(true), { timeout: 1500, shouldAbort: stale });
                } else {
                  for (let i = 0; i < 30 && !findTownSearchUI(true) && !stale(); i++) await sleep(50);
                }
              }
              if (!stale() && findTownSearchUI(true)) {
                syncMktMount();
                await triggerNativeTownSearch(baseName, true);
              }
            } finally { whSearchBusy = false; }
          };
          cb.after(search);
        }
        ITEM_NAME_CACHE.set(Number(id), name.replace(/^\+\d+\s*/, ''));
        const locked = Boolean(reason);
        if (saleChecked) cb.click();
        li.toggleAttribute('data-roi-wh-locked', locked);

        if (!lBtn) {
          lBtn = document.createElement('button');
          lBtn.type = 'button'; lBtn.dataset.roLock = id;
          lBtn.onclick = (e) => {
            e.preventDefault(); e.stopPropagation();
            const id = warehouseItemId(li);
            if (!id) return;
            const current = getLockReason(id, clean(li.querySelector('button[aria-label$="的物品資訊"]')?.textContent), clean(li.textContent), li, hasWarehouseGuard(f));
            if (current.startsWith('遊戲保護：')) { refreshWarehouse(); return; }
            if (current === '舊版自選保護') {
              if (removeLegacyWarehousePin(id)) {
                const status = f.querySelector('[data-ro-wh-status]');
                if (status) status.textContent = '已移除此物品的舊版自選，並重新核對保護規則。';
              }
              return;
            }
            const nowLocked = Boolean(current);
            setWarehouseEntry('marks', id, nowLocked ? (isStarProtected(id) ? null : 'neutral') : 'lock');
            if (nowLocked) setWarehouseEntry('autoLocks', id, null);
            refreshWarehouse();
          };
          li.insertBefore(lBtn, cb.nextSibling);
        }
        lBtn.dataset.roLock = id;
        lBtn.dataset.roiWhBadge = locked ? 'lock' : 'unlock';
        const lbl = reason === '舊版自選保護' ? '🔒 舊版自選' : locked ? '🔒 已鎖' : '🔓';
        if (lBtn.textContent !== lbl) lBtn.textContent = lbl;
        lBtn.disabled = reason.startsWith('遊戲保護：');
        lBtn.title = lBtn.disabled ? reason + '（請使用遊戲保護設定）' : locked ? `${name} (#${id})｜${reason}\n${reason === '舊版自選保護' ? '點擊移除此物品的舊版自選' : '點擊解鎖'}` : `點擊鎖定 ${name}`;
        warehouseRowSignatures.set(li, { signature: signature(clean(li.textContent)), cb, nameBtn, lock: lBtn, search });
      }
    }
  }

  function bulkWhLock(f, lock) {
    const visibleIds = [...new Set([...f.querySelectorAll('li')].filter(visible).map((li) => warehouseItemId(li)).filter(Boolean))];
    // 本頁全解略過舊版自選物品（★ 一律保護）；全鎖照常包含。
    const ids = lock ? visibleIds : visibleIds.filter((id) => !isStarProtected(id));
    const skippedStars = visibleIds.length - ids.length;
    const status = f.querySelector('[data-ro-wh-status]');
    if (!ids.length) { if (status && skippedStars) status.textContent = `本頁只有舊版自選物品，已略過 ${skippedStars} 種`; return; }
    if (!confirm(`確定將目前可見的 ${ids.length} 種物品全部${lock ? '上鎖' : '解鎖'}？${skippedStars ? `（略過 ${skippedStars} 種舊版自選物品）` : ''}`)) return;
    ids.forEach((id) => { setWarehouseEntry('marks', id, lock ? 'lock' : 'neutral'); if (!lock) setWarehouseEntry('autoLocks', id, null); });
    if (status && skippedStars) status.textContent = `已略過 ${skippedStars} 種舊版自選物品`;
    refreshWarehouse();
  }

  window.addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return;
    const caption = clean(e.target.closest('button,a')?.textContent);
    if (/^(?:換角色|切換角色|登出|登入)$/.test(caption)) {
      refineIdentityEpoch++;
      pageNet.events.dispatchEvent(new Event('ui-abort'));
    }
    const f = e.target.closest('fieldset');
    if (!f) return;
    const btn = e.target.closest('button');
    if (btn) {
      const cap = clean(btn.textContent);
      if (/^勾選這頁可以賣的/.test(cap)) {
        refreshWarehouse();
        requestAnimationFrame(() => requestAnimationFrame(() => refreshWarehouse()));
        return;
      }
      if (/^直接賣掉\s*\d+\s*項/.test(cap) && state.whProtect) {
        refreshWarehouse();
        if (!/^倉庫(?:\s*[（(]|$)/.test(clean(f.querySelector(':scope > legend')?.textContent))) return;
        try { readSaleItems(f); }
        catch (err) {
          e.preventDefault(); e.stopImmediatePropagation();
          const status = f.querySelector('[data-ro-wh-status]');
          if (status) status.textContent = err.message;
          return;
        }
      }
    }
    if (e.target instanceof HTMLInputElement && e.target.type === 'checkbox') {
      const li = e.target.closest('li');
      const itemId = warehouseItemId(li);
      const itemName = clean(li?.querySelector('button[aria-label$="的物品資訊"]')?.textContent);
      if (e.target.checked && itemId && state.whProtect && clean(e.target.getAttribute('aria-label')).startsWith('賣掉 ') &&
          getLockReason(itemId, itemName, clean(li.textContent), li, hasWarehouseGuard(f))) {
        e.preventDefault(); e.stopImmediatePropagation(); return;
      }
    }
  }, true);

  const WAREHOUSE_OPEN_BOXES = new Map([
    [603, '神秘箱子'],
    [644, '禮物箱'],
    [617, '神秘紫箱'],
    [616, '老舊收集冊'],
  ]);
  const WH_BOX_COMMAND_GAP_MS = 380;
  let whBoxOpenBusy = false;

  function diffBoxInventoryGains(beforeInv, afterInv) {
    const beforeMap = new Map();
    for (const st of beforeInv || []) {
      if (st && Number.isSafeInteger(st.uid)) beforeMap.set(st.uid, st.qty || 0);
    }
    const gains = [];
    for (const st of afterInv || []) {
      if (!st || !Number.isSafeInteger(st.uid)) continue;
      const prev = beforeMap.get(st.uid) ?? 0;
      const next = st.qty || 0;
      if (next > prev) {
        gains.push({
          uid: st.uid,
          itemId: st.itemId,
          qty: next - prev,
          refine: st.refine || 0,
          cards: Array.isArray(st.cards) ? st.cards : [],
          unidentified: Boolean(st.unidentified),
        });
      }
    }
    return gains;
  }

  function buildBoxDepositItems(pendingDeposit, inventory, equipment) {
    const equipped = new Set(Object.values(equipment || {}).filter(Boolean));
    const invMap = new Map((inventory || []).map((st) => [st.uid, st]));
    const items = [];
    for (const [uid, qty] of pendingDeposit) {
      if (equipped.has(uid)) continue;
      const live = invMap.get(uid);
      if (!live || !Number.isSafeInteger(live.qty) || live.qty <= 0) continue;
      const sendQty = Math.min(qty, live.qty);
      if (sendQty > 0) items.push({ uid, qty: sendQty });
    }
    return items;
  }

  function planBoxWithdrawBatch(storage, snapshot, itemId, wantedQty, pack, autoDeposit, storageSid) {
    if (!Array.isArray(storage?.items) || !isPlainRecord(storage.fees)) throw Error('無法確認倉庫庫存');
    const stacks = storage.items
      .filter((it) => it && (storageSid == null || it.sid === storageSid) && it.itemId === itemId && Number.isSafeInteger(it.sid) && it.sid > 0 && Number.isSafeInteger(it.qty) && it.qty > 0)
      .sort((a, b) => Number(Boolean(a.locked)) - Number(Boolean(b.locked)) || Number(Boolean(a.bound)) - Number(Boolean(b.bound)) || a.sid - b.sid);
    if (!stacks.length) return { items: [], totalQty: 0, fee: 0 };

    const fee = Object.hasOwn(storage.fees, snapshot.mapId) ? storage.fees[snapshot.mapId] : null;
    if (!Number.isSafeInteger(fee) || fee < 0 || snapshot.activity === 'dead') throw Error('目前不在可使用倉庫的城鎮或角色已死亡');
    if (!(snapshot.character?.zeny >= fee)) throw Error('Zeny 不足以支付倉庫費');

    const maxWeight = snapshot.derived?.weightMax;
    if (!Number.isFinite(snapshot.weight) || snapshot.weight < 0 ||
        !Number.isFinite(maxWeight) || maxWeight <= 0 || !Array.isArray(snapshot.inventory)) {
      throw Error('無法確認背包剩餘容量');
    }
    const freeSlots = 100 - snapshot.inventory.length;
    const rawWeight = pack?.items?.get(itemId)?.weight;
    const itemWeight = Number.isFinite(rawWeight) && rawWeight >= 0 ? rawWeight : 20;
    const itemUnits = Math.round(itemWeight * 10);
    // 預留 200 負重給開出來的物品，避免領完箱子就超重。
    const reserveUnits = 2000;
    let freeUnits = Math.round(maxWeight * 10) - Math.round(snapshot.weight * 10);
    const usableUnits = Math.max(freeUnits - reserveUnits, itemUnits);

    const canMergeStack = (it) => snapshot.inventory.some((st) =>
      st.itemId === it.itemId &&
      Boolean(st.locked) === Boolean(it.locked) &&
      Boolean(st.bound) === Boolean(it.bound) &&
      (st.expiresWallMs ?? 0) === (it.expiresWallMs ?? 0));

    // 若啟用自動存倉，每批最多領 20 個且預留至少 2 格（除非只剩 1 格且箱子可合併堆疊）。
    const batchCap = Math.min(wantedQty, autoDeposit ? 20 : 100);
    let remaining = batchCap;
    let slotsLeft = freeSlots;
    const picked = [];
    for (const st of stacks) {
      if (remaining <= 0) break;
      const merge = canMergeStack(st);
      // 至少需留 1 格給開出的物品（若箱子本身佔新格，至少需要 2 格；若只開 1 個且開完該格會釋出，1 格亦可）。
      const minSlotsNeeded = merge ? 1 : (remaining === 1 ? 1 : 2);
      if (slotsLeft < minSlotsNeeded) continue;
      if (freeUnits < itemUnits) break;
      const byWeight = itemUnits > 0 ? Math.max(1, Math.floor(usableUnits / itemUnits)) : st.qty;
      const byActualWeight = itemUnits > 0 ? Math.floor(freeUnits / itemUnits) : st.qty;
      const take = Math.min(remaining, st.qty, byWeight, byActualWeight);
      if (take < 1) continue;
      picked.push({ sid: st.sid, qty: take });
      remaining -= take;
      freeUnits -= take * itemUnits;
      if (!merge) slotsLeft--;
    }
    const totalQty = picked.reduce((sum, x) => sum + x.qty, 0);
    if (!totalQty) throw Error('背包格數或負重不足，請先整理背包後再試');
    return { items: picked, totalQty, fee };
  }

  function resolveBoxItemName(itemId, pack) {
    return pack?.items?.get(itemId)?.name || ITEM_NAME_CACHE.get(itemId) || WAREHOUSE_OPEN_BOXES.get(itemId) || `道具 #${itemId}`;
  }

  function resolveWarehouseActor(field) {
    if (positiveId(state.activeCharId)) return Number(state.activeCharId);
    if (typeof refineActor === 'function') {
      const id = readFiberForUi(() => refineActor({ table: field }));
      if (positiveId(id)) return Number(id);
    }
    return null;
  }

  async function runWarehouseBoxOpener(options) {
    const {
      characterId, itemId, storageSid, targetCount, autoDeposit = true, pack = null,
      isStopped = () => false, onProgress = () => {},
      apiJson = partyApiJson, sendCommand = partyCommand, wait = sleep,
      getEpoch = () => refineIdentityEpoch, getActiveCharId = () => state.activeCharId,
    } = options;

    if (!positiveId(characterId)) throw Error('無法確認目前角色 ID，請稍候或重新切換角色');
    if (!Number.isSafeInteger(targetCount) || targetCount < 1) throw Error('開箱數量必須大於 0');

    const startEpoch = getEpoch();
    const assertActor = () => {
      if (getEpoch() !== startEpoch || (getActiveCharId() != null && Number(getActiveCharId()) !== characterId)) {
        throw Error('偵測到角色切換，已停止開箱');
      }
    };

    const lootTotals = new Map();
    const pendingDeposit = new Map();
    let opened = 0;
    let deposited = 0;
    let lastCommandAt = -Infinity;
    let depositInFlight = false;

    const pace = async () => {
      const gap = WH_BOX_COMMAND_GAP_MS - (performance.now() - lastCommandAt);
      if (gap > 0) await wait(gap);
      assertActor();
    };

    const runCmd = async (command, rev) => {
      await pace();
      lastCommandAt = performance.now();
      const res = await sendCommand(characterId, command, rev);
      assertActor();
      if (!res?.view?.snapshot || !Number.isSafeInteger(res.view.commandRevision)) {
        throw Error('伺服器未回傳最新角色狀態，已停止以確保安全');
      }
      return { snap: res.view.snapshot, rev: res.view.commandRevision };
    };

    const recordGains = (gains) => {
      for (const g of gains) {
        pendingDeposit.set(g.uid, (pendingDeposit.get(g.uid) || 0) + g.qty);
        const key = `${g.itemId}:${g.refine}:${g.unidentified ? 1 : 0}`;
        const prev = lootTotals.get(key) || {
          itemId: g.itemId,
          name: resolveBoxItemName(g.itemId, pack),
          qty: 0,
          refine: g.refine,
          unidentified: g.unidentified,
        };
        prev.qty += g.qty;
        lootTotals.set(key, prev);
      }
    };

    const flushDeposit = async (snap, rev) => {
      const items = buildBoxDepositItems(pendingDeposit, snap.inventory, snap.equipment);
      if (!items.length) {
        pendingDeposit.clear();
        return { snap, rev };
      }
      onProgress({ phase: 'deposit', opened, targetCount, deposited, lootTotals });
      depositInFlight = true;
      const next = await runCmd({ type: 'storageDeposit', items }, rev);
      depositInFlight = false;
      const count = items.reduce((sum, x) => sum + x.qty, 0);
      deposited += count;
      pendingDeposit.clear();
      onProgress({ phase: 'deposited', opened, targetCount, deposited, lootTotals });
      return next;
    };

    assertActor();
    let { storage } = await apiJson('/api/storage');
    assertActor();
    let server = await apiJson(`/api/characters/${characterId}?deferCatchup=1`);
    assertActor();
    if (Number(server?.characterId) !== characterId || !server?.snapshot?.character || !Number.isSafeInteger(server.commandRevision)) {
      throw Error('無法讀取角色狀態，已停止開箱');
    }
    let snap = server.snapshot;
    let rev = server.commandRevision;
    let stopNote = '';

    try {
      while (opened < targetCount && !isStopped()) {
        assertActor();
        const remaining = targetCount - opened;
        const plan = planBoxWithdrawBatch(storage, snap, itemId, remaining, pack, autoDeposit, storageSid);
        if (!plan.totalQty) {
          stopNote = '倉庫箱子已全部領完';
          break;
        }

        const beforeWithdrawInv = snap.inventory;
        onProgress({ phase: 'withdraw', opened, targetCount, deposited, batchQty: plan.totalQty, lootTotals });
        ({ snap, rev } = await runCmd({ type: 'storageWithdraw', items: plan.items }, rev));

        const withdrawnGains = diffBoxInventoryGains(beforeWithdrawInv, snap.inventory).filter((g) => g.itemId === itemId);
        let boxesLeftInBatch = withdrawnGains.reduce((sum, g) => sum + g.qty, 0);
        if (boxesLeftInBatch <= 0) {
          throw Error('領倉後未在背包找到對應箱子，已停止');
        }
        // 紀錄每個被領出的箱子堆疊 uid 與數量，確保只開本批領出的箱子。
        const batchQueue = withdrawnGains.map((g) => ({ uid: g.uid, qty: g.qty }));

        for (const entry of batchQueue) {
          while (entry.qty > 0 && opened < targetCount && !isStopped()) {
            assertActor();
            const liveBox = snap.inventory.find((st) => st.uid === entry.uid && st.itemId === itemId && st.qty > 0);
            if (!liveBox) break;

            // 開箱可能新增一格物品，達到門檻時先存放本輪所得。
            const capacityReached = () => {
              const max = snap.derived?.weightMax;
              if (!Array.isArray(snap.inventory) || !Number.isFinite(snap.weight) ||
                  snap.weight < 0 || !Number.isFinite(max) || max <= 0) {
                throw Error('無法確認背包格數或負重，已停止開箱');
              }
              return snap.inventory.length >= 99 || snap.weight >= max * 0.9;
            };
            if (capacityReached()) {
              if (autoDeposit && pendingDeposit.size) {
                ({ snap, rev } = await flushDeposit(snap, rev));
              }
              if (capacityReached()) {
                stopNote = '背包格數或負重已達開箱上限，請整理背包';
                break;
              }
            }

            const prevInv = snap.inventory;
            onProgress({ phase: 'open', opened, targetCount, deposited, lootTotals });
            ({ snap, rev } = await runCmd({ type: 'useItem', uid: entry.uid }, rev));
            opened++;
            entry.qty--;
            boxesLeftInBatch--;

            const gains = diffBoxInventoryGains(prevInv, snap.inventory);
            recordGains(gains);
            onProgress({ phase: 'opened', opened, targetCount, deposited, lastGains: gains, lootTotals });
          }
          if (stopNote || isStopped()) break;
        }

        if (autoDeposit && pendingDeposit.size > 0 && !stopNote) {
          ({ snap, rev } = await flushDeposit(snap, rev));
        }
        if (stopNote || isStopped() || opened >= targetCount) break;

        // 下一批前重新抓取倉庫庫存。
        assertActor();
        ({ storage } = await apiJson('/api/storage'));
      }
    } finally {
      if (autoDeposit && pendingDeposit.size > 0 && !depositInFlight) {
        try {
          assertActor();
          ({ snap, rev } = await flushDeposit(snap, rev));
        } catch {}
      }
    }

    return { opened, deposited, stopped: isStopped(), stopNote, lootTotals };
  }

  function openWarehouseBoxDialog(field, itemId, fallbackName, fallbackStock, storageSid) {
    if (whBoxOpenBusy || supplySession) return;
    document.querySelector('[data-roi-wh-box-dialog]')?.remove();

    const dlg = document.createElement('dialog');
    dlg.dataset.roiWhBoxDialog = '';
    dlg.className = 'roi-dialog';
    const boxName = fallbackName || WAREHOUSE_OPEN_BOXES.get(itemId) || `箱子 #${itemId}`;
    const dialogEpoch = refineIdentityEpoch;
    const dialogActor = resolveWarehouseActor(field);
    const stock = Number.isSafeInteger(fallbackStock) && fallbackStock > 0 ? fallbackStock : 1;

    dlg.dataset.roiDialog = '';
    dlg.innerHTML = `
      <div class="roi-dialog-head"><strong data-box-title></strong></div>
      <div class="roi-dialog-body">
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:8px;">
          <span>倉庫現有 <b data-box-stock style="font-variant-numeric:tabular-nums;">${stock.toLocaleString('zh-TW')}</b> 個｜開啟數量：</span>
          <input type="number" data-box-qty class="roi-input" min="101" max="${stock}" value="101" style="width:78px;font-variant-numeric:tabular-nums;">
          <button type="button" class="roi-btn roi-btn-sm" data-box-preset="200"${stock < 200 ? ' disabled' : ''}>200</button>
          <button type="button" class="roi-btn roi-btn-sm" data-box-preset="500"${stock < 500 ? ' disabled' : ''}>500</button>
          <button type="button" class="roi-btn roi-btn-sm" data-box-preset="all">全部</button>
        </div>
        <label style="display:flex;align-items:center;gap:6px;margin-bottom:10px;cursor:pointer;">
          <input type="checkbox" data-box-autodeposit checked style="accent-color:var(--roi-info);"> 開完自動將獲得物品存回倉庫（不影響背包原有物品）
        </label>
        <div data-box-status role="status" class="roi-status" data-tone="info" style="margin-bottom:8px;">
          準備就緒：按下「開始開箱」會自動背景領箱、開箱並將開出的物品存回倉庫。
        </div>
        <div data-box-progress style="height:5px;border-radius:999px;background:var(--roi-inset);border:1px solid var(--roi-edge-soft);overflow:hidden;margin-bottom:10px;">
          <div data-box-progress-fill style="height:100%;width:0%;background:var(--roi-info);transition:width .18s ease;"></div>
        </div>
        <div data-box-loot style="max-height:36vh;overflow:auto;border:1px solid var(--roi-edge-soft);border-radius:var(--roi-radius-sm);padding:6px 10px;background:var(--roi-inset);font-size:12px;scrollbar-width:thin;">
          <span style="color:var(--roi-muted);">尚無開箱紀錄</span>
        </div>
      </div>
      <div class="roi-dialog-foot">
        <button type="button" class="roi-btn" data-box-close>關閉</button>
        <button type="button" class="roi-btn roi-btn-danger" data-box-stop style="display:none;">⏹ 停止</button>
        <button type="button" class="roi-btn roi-btn-primary" data-box-start>🚀 開始開箱</button>
      </div>
    `;
    document.body.appendChild(dlg);
    dlg.querySelector('[data-box-title]').textContent = `📦 倉庫直接開箱：${boxName}`;

    const qtyInput = dlg.querySelector('[data-box-qty]');
    const stockEl = dlg.querySelector('[data-box-stock]');
    const autoDepBox = dlg.querySelector('[data-box-autodeposit]');
    autoDepBox.checked = state.boxDeposit !== false;
    autoDepBox.onchange = () => { state.boxDeposit = autoDepBox.checked; savePrefs(); syncHudSettings(); };
    const statusEl = dlg.querySelector('[data-box-status]');
    const progressFill = dlg.querySelector('[data-box-progress-fill]');
    const lootEl = dlg.querySelector('[data-box-loot]');
    const closeBtn = dlg.querySelector('[data-box-close]');
    const stopBtn = dlg.querySelector('[data-box-stop]');
    const startBtn = dlg.querySelector('[data-box-start]');
    let currentStock = stock;
    let stopRequested = false;

    const renderLoot = (lootTotals) => {
      if (!lootTotals || !lootTotals.size) {
        lootEl.innerHTML = '<span style="color:var(--roi-muted);">尚無開箱紀錄</span>';
        return;
      }
      const rows = [...lootTotals.values()].sort((a, b) => {
        const aCard = /卡片$/.test(a.name) ? 1 : 0;
        const bCard = /卡片$/.test(b.name) ? 1 : 0;
        return bCard - aCard || b.qty - a.qty || a.itemId - b.itemId;
      });
      lootEl.replaceChildren();
      for (const item of rows) {
        const row = element('div', null, 'display:flex;justify-content:space-between;align-items:center;padding:3px 0;border-bottom:1px dashed var(--roi-divider);');
        const isCard = /卡片$/.test(item.name);
        const label = `${item.refine ? '+' + item.refine + ' ' : ''}${item.name}${item.unidentified ? ' (未鑑定)' : ''}`;
        const nameSpan = element('span', isCard ? `✨ ${label}` : label, isCard ? 'color:var(--roi-warning);font-weight:bold;' : '');
        const qtySpan = element('b', `×${item.qty.toLocaleString('zh-TW')}`, 'color:var(--roi-success);font-variant-numeric:tabular-nums;');
        row.append(nameSpan, qtySpan);
        lootEl.append(row);
      }
    };

    const syncPresets = (running) => {
      for (const btn of dlg.querySelectorAll('[data-box-preset]')) {
        const val = btn.dataset.boxPreset === 'all' ? 101 : Number(btn.dataset.boxPreset);
        btn.disabled = running || currentStock < val;
      }
    };

    for (const btn of dlg.querySelectorAll('[data-box-preset]')) {
      btn.onclick = () => {
        if (whBoxOpenBusy || supplySession) return;
        const val = btn.dataset.boxPreset === 'all' ? currentStock : Math.min(currentStock, Number(btn.dataset.boxPreset));
        qtyInput.value = String(Math.max(1, val));
      };
    }

    const setRunning = (running) => {
      whBoxOpenBusy = running;
      qtyInput.disabled = running;
      autoDepBox.disabled = running;
      syncPresets(running);
      startBtn.disabled = currentStock <= 100;
      startBtn.style.display = running ? 'none' : 'inline-flex';
      stopBtn.style.display = running ? 'inline-flex' : 'none';
      closeBtn.disabled = running;
    };

    stopBtn.onclick = () => {
      stopRequested = true;
      statusEl.dataset.tone = 'warn';
      statusEl.textContent = '⏹ 正在停止開箱並收尾…';
    };
    closeBtn.onclick = () => {
      if (whBoxOpenBusy || supplySession) return;
      dlg.close();
    };
    dlg.addEventListener('cancel', (e) => {
      if (whBoxOpenBusy) e.preventDefault();
    });
    dlg.addEventListener('close', () => dlg.remove());

    startBtn.onclick = async () => {
      if (whBoxOpenBusy || supplySession) return;
      const targetCount = Number(qtyInput.value);
      if (!Number.isSafeInteger(targetCount) || targetCount <= 100 || targetCount > currentStock) {
        statusEl.dataset.tone = 'warn';
        statusEl.textContent = '請輸入 101 至目前庫存的數量。單批最多 100 個可使用遊戲的「開箱」。';
        return;
      }
      const characterId = resolveWarehouseActor(field);
      if (!characterId || characterId !== dialogActor || refineIdentityEpoch !== dialogEpoch || !field.isConnected) {
        statusEl.dataset.tone = 'warn';
        statusEl.textContent = '⚠️ 無法確認目前角色 ID，請稍候再試';
        return;
      }

      stopRequested = false;
      setRunning(true);
      statusEl.dataset.tone = 'info';
      statusEl.textContent = '⏳ 正在載入道具資料並準備領箱…';
      if (progressFill) progressFill.style.width = '0%';

      let pack = refinePack || null;
      if (!pack && typeof loadLootPack === 'function') {
        try {
          pack = await loadLootPack();
          if (pack && !refinePack) refinePack = pack;
        } catch {}
      }

      let lootRendered = false;
      try {
        if (refineIdentityEpoch !== dialogEpoch || resolveWarehouseActor(field) !== characterId) throw Error('角色已變更，請重新開啟連續開箱');
        const result = await runWarehouseBoxOpener({
          storageSid,
          characterId,
          itemId,
          targetCount,
          autoDeposit: autoDepBox.checked,
          pack,
          isStopped: () => stopRequested,
          onProgress: (p) => {
            const label = p.phase === 'withdraw' ? `領取 ${p.batchQty} 個箱子中…`
              : p.phase === 'deposit' ? '將開出的物品存回倉庫中…'
              : `開箱中（${p.opened} / ${p.targetCount}）`;
            statusEl.textContent = `📦 ${label}${p.deposited ? `｜已自動存倉 ${p.deposited} 件` : ''}`;
            if (progressFill) {
              const pct = p.targetCount > 0 ? Math.min(100, Math.round((p.opened / p.targetCount) * 100)) : 0;
              progressFill.style.width = `${pct}%`;
            }
            if (p.phase === 'opened' || !lootRendered) {
              lootRendered = true;
              renderLoot(p.lootTotals);
            }
          },
        });
        currentStock = Math.max(0, currentStock - result.opened);
        stockEl.textContent = currentStock.toLocaleString('zh-TW');
        qtyInput.max = String(Math.max(1, currentStock));
        if (Number(qtyInput.value) > currentStock && currentStock > 0) qtyInput.value = String(currentStock);
        renderLoot(result.lootTotals);
        if (progressFill) progressFill.style.width = `${targetCount > 0 ? Math.min(100, Math.round((result.opened / targetCount) * 100)) : 100}%`;
        statusEl.dataset.tone = result.stopped || result.stopNote ? 'warn' : 'ok';
        const suffix = result.stopNote ? `（${result.stopNote}）` : result.stopped ? '（已手動停止）' : '';
        statusEl.textContent = `🎉 完成！共開啟 ${result.opened} 個【${boxName}】${result.deposited ? `，已自動存倉 ${result.deposited} 件` : ''}${suffix}`;
        if (!result.stopped && result.opened > 0) {
          alertUser('📦 倉庫開箱完成', `共開啟 ${result.opened} 個 ${boxName}${result.deposited ? `，已自動存倉 ${result.deposited} 件` : ''}`, false);
        }
      } catch (error) {
        statusEl.dataset.tone = 'danger';
        statusEl.textContent = `🛑 已停止：${error.message}`;
      } finally {
        setRunning(false);
      }
    };

    dlg.showModal();
  }

  function refreshWarehouseBoxOpener() {
    const nativeButtons = [...document.querySelectorAll('button.xp-btn.small')]
      .filter(button => button.textContent === '開箱…（一次開多個）');
    const active = new Set();
    const context = button => getCommittedProps(button, props =>
      WAREHOUSE_OPEN_BOXES.has(props.itemId) && positiveId(props.where?.sid) && Number.isSafeInteger(props.have));
    for (const native of nativeButtons) {
      const props = context(native);
      if (state.boxEntry === false || !props || props.have <= 100) continue;
      let button = native.nextElementSibling;
      if (!button?.hasAttribute('data-roi-wh-open-box')) {
        button = document.createElement('button');
        button.type = 'button';
        button.className = 'roi-btn roi-btn-warn';
        button.dataset.roiWhOpenBox = '';
        button.textContent = '連續開箱（超過 100 個）';
        button.onclick = () => {
          if (!native.isConnected || native.disabled || whBoxOpenBusy || supplySession) return;
          const current = context(native);
          if (current?.have > 100) openWarehouseBoxDialog(native, current.itemId, null, current.have, current.where.sid);
        };
        native.after(button);
      }
      button.disabled = native.disabled || whBoxOpenBusy || Boolean(supplySession);
      active.add(button);
    }
    for (const button of document.querySelectorAll('[data-roi-wh-open-box]')) {
      if (!active.has(button)) button.remove();
    }
  }

  const favoriteFilterSelector = 'button[title="背包、倉庫都只看 ★ 收藏的道具"]';
  let favoritePending = false;

  function warehouseFavoriteView(filter) {
    return getCommittedProps(filter, props => props.view?.guard && Array.isArray(props.view.stored))?.view;
  }

  function warehouseFavoriteRow(info) {
    const modern = info.closest('[role="group"][aria-label="倉庫"]');
    if (modern) {
      const props = getCommittedProps(info, p => typeof p.onInfo === 'function' && p.r?.key != null);
      return props && { sid: props.r.key, id: props.r.itemId, modern };
    }
    const props = getCommittedProps(info, p => p.it?.sid != null && typeof p.onToggle === 'function');
    return props && { sid: props.it.sid, id: props.it.itemId };
  }

  async function toggleWarehouseFavorite(button, info, filter) {
    if (favoritePending || button.disabled || !info.isConnected) return;
    const row = warehouseFavoriteRow(info);
    const view = warehouseFavoriteView(filter);
    if (!row || !view || !view.stored.some(it => it.sid === row.sid && it.itemId === row.id)) return;
    const previous = (view.guard.fav ?? []).includes(row.id);
    if (String(previous) !== button.getAttribute('aria-pressed')) {
      refreshWarehouseFavorites();
      return;
    }
    const epoch = refineIdentityEpoch;
    const stale = () => {
      if (!info.isConnected || !button.isConnected || !filter.isConnected || epoch !== refineIdentityEpoch) return true;
      const current = warehouseFavoriteRow(info);
      return current?.sid !== row.sid || current.id !== row.id;
    };
    const control = () => {
      const detail = row.modern
        ? row.modern.parentElement.querySelector(':scope > [role="region"][aria-label="倉庫物品資訊"]')
        : info.closest('li');
      return [...(detail?.querySelectorAll('button[aria-pressed]') ?? [])].find(el =>
        /^(☆ 收藏|★ 取消收藏)$/.test(clean(el.textContent)) &&
        getCommittedProps(el, p => p.st?.sid === row.sid && p.st.itemId === row.id));
    };
    const expanded = row.modern ? 'aria-pressed' : 'aria-expanded';
    const temporary = info.getAttribute(expanded) === 'false';
    const list = row.modern || info.closest('ul');
    const previousInfo = temporary && list?.querySelector('button[aria-label$="的物品資訊"][' + expanded + '="true"]');
    const previousRow = previousInfo && warehouseFavoriteRow(previousInfo);
    const mask = row.modern?.parentElement || info.closest('li');
    favoritePending = true;
    button.disabled = true;
    try {
      try {
        if (temporary) {
          mask.dataset.roiFavoritePending = '';
          info.click();
        }
        const native = await waitForUi(control, { shouldAbort: stale });
        if (!native || stale() || control() !== native || native.disabled || native.getAttribute('aria-pressed') !== String(previous)) return;
        native.click();
      } finally {
        try {
          if (temporary && !stale() && info.getAttribute(expanded) === 'true') {
            const old = previousInfo && previousInfo.isConnected && warehouseFavoriteRow(previousInfo);
            const restore = old && old.sid === previousRow?.sid && old.id === previousRow?.id ? previousInfo : info;
            restore.click();
            await waitForUi(() => info.getAttribute(expanded) !== 'true', { shouldAbort: stale });
          }
        } finally {
          if (temporary) delete mask.dataset.roiFavoritePending;
        }
      }
      await waitForUi(() => warehouseFavoriteView(filter)?.guard?.fav?.includes(row.id) === !previous, { shouldAbort: stale });
    } finally {
      favoritePending = false;
      if (button.isConnected) button.disabled = false;
      refreshWarehouseFavorites();
    }
  }

  const favoriteRowCache = new WeakMap();
  const favoriteBtnSig = new WeakMap();

  function refreshWarehouseFavorites() {
    if (state.quickFavorites === false) {
      document.querySelectorAll('[data-roi-quick-favorite]').forEach(button => button.remove());
      return;
    }
    for (const filter of document.querySelectorAll(favoriteFilterSelector)) {
      const panel = filter.parentElement?.parentElement;
      const view = warehouseFavoriteView(filter);
      if (!view || !panel) continue;
      const fav = new Set(view.guard.fav ?? []);
      const modern = panel.querySelector('[role="group"][aria-label="倉庫"]');
      const classic = [...panel.querySelectorAll('fieldset')].find(f =>
        /^倉庫(?:\s*[（(]|$)/.test(clean(f.querySelector(':scope > legend')?.textContent)));
      const list = modern || classic?.querySelector(':scope > ul');
      if (!list) continue;
      for (const info of list.querySelectorAll('button[aria-label$="的物品資訊"]')) {
        const label = info.getAttribute('aria-label') || '';
        const fiber = getReactFiber(info);
        const cached = favoriteRowCache.get(info);
        let row;
        if (cached && cached.fiber === fiber && cached.label === label && cached.stored === view.stored) {
          row = cached.row;
        } else {
          row = warehouseFavoriteRow(info);
          favoriteRowCache.set(info, { fiber, label, stored: view.stored, row });
        }
        if (!row?.id) continue;
        let button = info.nextElementSibling;
        if (!button?.hasAttribute('data-roi-quick-favorite')) {
          button = document.createElement('button');
          button.type = 'button';
          button.dataset.roiQuickFavorite = '';
          button.className = 'xp-btn small';
          if (modern && info.classList.contains('absolute')) {
            button.style.cssText = 'position:absolute;right:2px;bottom:2px;z-index:1;opacity:.88;border-radius:4px;padding:0 4px;line-height:1.2;';
          }
          button.onclick = event => {
            event.stopPropagation();
            void toggleWarehouseFavorite(button, info, filter).catch(error => log('warehouse', '快速收藏已停止', error.message));
          };
          info.after(button);
        }
        const selected = fav.has(row.id);
        const sig = (selected ? '1|' : '0|') + label;
        if (favoriteBtnSig.get(button) === sig) continue;
        favoriteBtnSig.set(button, sig);
        const icon = selected ? '★' : '☆';
        if (button.textContent !== icon) button.textContent = icon;
        button.setAttribute('aria-pressed', String(selected));
        button.style.color = selected ? 'var(--roi-warning)' : '';
        button.style.background = selected ? 'var(--roi-warn-soft)' : '';
        button.title = (selected ? '取消收藏' : '加入收藏') + '：' + label.replace(/\s*的物品資訊$/, '');
        button.setAttribute('aria-label', button.title);
      }
    }
  }

  const rarePanels = new WeakMap(), rareKnownRoots = new Set(), rareLastMap = new WeakMap();
  let rareDiscoveryVersion = 0, rareRootCache = null;
  function invalidateRareRoots(record) {
    const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
    if (!target) return;
    const headers = 'fieldset,legend,h2,h3,h4,strong,b,[role="tabpanel"]';
    if (record.type === 'attributes') {
      if (['hidden','aria-hidden','inert'].includes(record.attributeName) || target.matches(headers) ||
          target.querySelector('fieldset,legend') || [...rareKnownRoots].some(root => target.contains(root))) rareDiscoveryVersion++;
      return;
    }
    if (target.closest('legend,h2,h3,h4,strong,b') ||
        (target.childElementCount <= 3 && isRareHeading(target.textContent))) { rareDiscoveryVersion++; return; }
    for (const node of [...(record.addedNodes || []), ...(record.removedNodes || [])]) {
      if (node.nodeType !== 1) continue;
      if (node.matches(headers) || node.querySelector(headers) ||
          (node.childElementCount <= 3 && isRareHeading(node.textContent)) ||
          [...rareKnownRoots].some(root => node.contains(root))) {
        rareDiscoveryVersion++;
        break;
      }
    }
  }
  function validateRareAutoMap(value) {
    if (typeof value !== 'boolean') throw Error('稀有掉落開關格式不符');
    return value;
  }
  let rareAutoMap = readValidatedSetting('roi-rare-auto-map-v1', validateRareAutoMap, true);
  function setRareAutoMap(enabled) {
    try { GM_setValue('roi-rare-auto-map-v1', validateRareAutoMap(enabled)); } catch { log("rare", "無法保存或讀取稀有掉落設定"); }
    applyRareAutoMap(enabled);
  }
  function applyRareAutoMap(enabled) {
    rareAutoMap = enabled;
    for (const root of rareKnownRoots) {
      rareLastMap.delete(root);
      if (!enabled) {
        const status = rarePanels.get(root)?.querySelector('[data-ro-rare-status]');
        if (status) status.textContent = '稀有掉落自動同步已關閉';
      }
    }
    readFiberForUi(refreshRareHelper);
    syncHudSettings();
  }
  const isRareHeading = (s) => /^必撿稀有掉落\s*\(\s*\d+\s*項\s*\)$/.test(clean(s));
  const isRareBoundary = (s) => /^不在這張地圖(?:的)?\s*[:：]?$/.test(clean(s));

  function findRareBoundary(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n; const matches = [];
    while ((n = walker.nextNode())) {
      if (isRareBoundary(n.textContent) && !n.parentElement?.closest('[data-ro-rare-helper]')) matches.push(n);
    }
    return matches.length === 1 ? matches[0] : null;
  }

  function findRareRoots() {
    for (const root of rareKnownRoots) if (!root.isConnected) rareKnownRoots.delete(root);
    if (rareRootCache?.version === rareDiscoveryVersion && rareRootCache.roots.every(root => root.isConnected)) {
      return rareRootCache.roots.filter(visible);
    }
    const found = new Set();
    let headings = [...document.querySelectorAll('legend,h2,h3,h4,strong,b')]
      .filter(h => h.childElementCount <= 3 && isRareHeading(h.textContent));
    if (!headings.length) headings = [...document.querySelectorAll('div,p,span')];
    for (const h of headings) {
      if (h.childElementCount > 3 || !isRareHeading(h.textContent) || !visible(h) || h.closest('[data-ro-rare-helper]') || h.querySelector('input')) continue;
      const field = h.closest('fieldset');
      let matched = false, parent = h.parentElement;
      for (let i = 0; parent && parent !== document.body && i < 6; i++, parent = parent.parentElement) {
        // 只需確認第二個勾選框存在，避免列舉整份道具清單。
        const inputs = parent.getElementsByTagName('input');
        let boxes = 0;
        for (let index = 0; inputs[index]; index++) {
          if (inputs[index].type === 'checkbox' && ++boxes === 2) break;
        }
        if (boxes === 2 || (boxes === 1 && findRareBoundary(parent))) {
          found.add(parent); matched = true; break;
        }
      }
      if (!matched && field && field.querySelector('input[type="checkbox"]')) found.add(field);
    }
    for (const r of rareKnownRoots) {
      if (!r.isConnected) { rareKnownRoots.delete(r); continue; }
      if (!found.has(r) && visible(r) && [...r.querySelectorAll('legend,h2,h3,h4,strong,b,div,p,span')].some((h) => h.childElementCount <= 3 && isRareHeading(h.textContent))) found.add(r);
    }
    const res = [...found].filter((r) => ![...found].some((o) => o !== r && r.contains(o)));
    res.forEach((r) => rareKnownRoots.add(r));
    rareRootCache = {version: rareDiscoveryVersion, roots: res};
    return res;
  }

  function scanRareItems(root) {
    const marker = findRareBoundary(root), items = [];
    if (!marker && clean(root.textContent).includes('不在這張地圖')) return null;
    for (const box of root.querySelectorAll('input[type="checkbox"]')) {
      if (box.closest('[data-ro-rare-helper]')) continue;
      const nativeLabel = box.closest('label') || [...(box.labels || [])][0];
      const name = clean(box.getAttribute('aria-label') || nativeLabel?.textContent || '');
      if (!name || name.length > 240 || /^(?:全選|全取消|必撿稀有掉落|自動撿取|優先撿取|沒有怪物攻擊)/.test(name)) continue;
      const pos = marker ? marker.compareDocumentPosition(box) : Node.DOCUMENT_POSITION_PRECEDING;
      const group = pos & Node.DOCUMENT_POSITION_FOLLOWING ? 'away' : pos & Node.DOCUMENT_POSITION_PRECEDING ? 'here' : null;
      if (!group) return null;
      items.push({ box, group });
    }
    return { items, marker };
  }

  function getRareContext(root) {
    // 只需已提交的上層設定，不必另建整份掉落物 Fiber 索引。
    const p = getCommittedProps(root, props => props.draft && typeof props.update === 'function' && Array.isArray(props.monsterIds));
    return p ? { p } : null;
  }

  function fastSelectRare(root, group, next) {
    const rs = scanRareItems(root);
    const statusSpan = rarePanels.get(root)?.querySelector('[data-ro-rare-status]');
    if (!rs) { if (statusSpan) statusSpan.textContent = '⚠️ 無法辨識本圖與其他地圖的掉落'; return false; }
    const actor = state.activeCharId;
    let changed = 0;
    const needsChange = r => (group === 'sync' || r.group === group) &&
      r.box.checked !== (group === 'sync' ? r.group === 'here' : next);
    let snapshot = rs;
    while (snapshot) {
      const { items, marker } = snapshot;
      if (!items.some(needsChange)) break;
      const work = group === 'sync' ? items.filter(r => r.group === 'away').concat(items.filter(r => r.group === 'here')) : items;
      const before = changed;
      for (const row of work) {
        const { box } = row;
        // 原生取消可直接刪列。僅當待處理節點被替換或分界移動，才提前重建快照。
        if (state.activeCharId !== actor || !root.isConnected || !root.contains(box) || (marker && (!root.contains(marker) ||
            !isRareBoundary(marker.textContent) ||
            Boolean(marker.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING) !== (row.group === 'away')))) break;
        if (!needsChange(row)) continue;
        if (changed >= rs.items.length + 5) break;
        if (box.disabled) {
          if (statusSpan) statusSpan.textContent = '⚠️ 有無法勾選的道具，請檢查清單';
          return false;
        }
        box.click();
        changed++;
        if (root.contains(box) && needsChange(row)) {
          if (statusSpan) statusSpan.textContent = '⚠️ 遊戲未接受勾選，請檢查清單';
          return false;
        }
      }
      if (!root.isConnected || state.activeCharId !== actor || changed === before) {
        if (statusSpan) statusSpan.textContent = '⚠️ 遊戲清單已變動，請重試';
        return false;
      }
      snapshot = scanRareItems(root);
    }
    if (!snapshot) {
      if (statusSpan) statusSpan.textContent = '⚠️ 無法辨識更新後的掉落清單';
      return false;
    }
    const rows = snapshot.items;
    const selected = rows.filter((r) => r.box.checked).length;
    if (statusSpan) statusSpan.textContent = `✅ 已調整 ${changed} 項，目前勾選 ${selected} 項；請按「套用設定」`;
    return true;
  }

  const rareHeadingXPath = '//text()[starts-with(normalize-space(.), "必撿稀有掉落") and not(ancestor::*[@id="ro-helper-hud"])]';
  function refreshRareHelper() {
    // 頁面沒有「必撿稀有掉落」文字時，略過整頁 div/span 掃描（原生 XPath 單次比對）。
    try {
      if (!(typeof rareKnownRoots !== 'undefined' && rareKnownRoots.size) &&
          ![...document.body.children].some((c) => !c.matches('#ro-helper-hud,#roi-helper-mvp-panel,#roi-item-hover-tooltip,script,style') && c.textContent.includes('必撿稀有掉落'))) return;
    } catch { log("rare", "無法保存或讀取稀有掉落設定"); }
    for (const root of findRareRoots()) {
      let panel = rarePanels.get(root);
      if (!panel?.isConnected || !root.contains(panel)) {
        panel = document.createElement('div');
        panel.dataset.roRareHelper = '';
        panel.style.cssText = 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:6px 0;padding:6px 10px;background:var(--roi-panel);border:1px solid var(--roi-edge-soft);border-left:3px solid var(--roi-info);border-radius:var(--roi-radius-sm);font-size:11.5px;box-shadow:0 2px 8px var(--roi-shadow);';
        const statusSpan = document.createElement('span');
        statusSpan.dataset.roRareStatus = ''; statusSpan.style.color = 'var(--roi-success)';
        statusSpan.textContent = rareAutoMap ? '稀有掉落自動同步已開啟' : '稀有掉落自動同步已關閉';
        panel.append(statusSpan);
        const h = [...root.querySelectorAll('legend,h2,h3,h4,strong,b,div,p,span')].find((e) => e.childElementCount <= 3 && isRareHeading(e.textContent));
        if (h?.parentElement === root) h.after(panel);
        else root.prepend(panel);
        rarePanels.set(root, panel);
      }
      if (rareAutoMap) {
        const context = getRareContext(root);
        if (context) {
          const mapSig = JSON.stringify([state.activeCharId, context.p.draft.lockMap, context.p.monsterIds]);
          if (rareLastMap.get(root) !== mapSig) {
            if (fastSelectRare(root, 'sync', true)) rareLastMap.set(root, mapSig);
          }
        }
      }
    }
  }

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
  let bagMemo = null;
  const bagFastMiss = new WeakMap();

  function findModernBackpack(input) {
    const panel = input.closest('[role="tabpanel"][aria-label="道具"]');
    if (!panel || panel.querySelector('[role="region"][aria-label="多選販售"]')) return null;
    const list = uniqueVisible(panel, '[role="listbox"][aria-label="道具"], [role="group"][aria-label="道具"]');
    const detail = uniqueVisible(panel, '[role="region"][aria-label="道具詳情"]');
    const anchor = list?.parentElement?.parentElement;
    const host = anchor?.parentElement;
    return list && detail && host && list.parentElement === detail.parentElement ? { list, detail, anchor, host } : null;
  }

  function readModernBackpack(view, force = false) {
    const { list, detail, anchor, host } = view;
    const tree = currentFiberRoot(list);
    if (!tree) return null;
    if (!force && bagMemo?.tree === tree && bagMemo.table === list && bagMemo.val.host.isConnected) return bagMemo.val;
    const props = getCommittedProps(list, (p) => p.label === '道具' && Array.isArray(p.items));
    if (!props || !props.items.every((item) => Number.isSafeInteger(item?.st?.uid))) return null;
    let fiber = getReactFiber(list);
    let top = fiber;
    while (top?.return) top = top.return;
    if (top !== tree) fiber = fiber?.alternate;

    // 道具列來自同一份原生背包快照。只讀取清單祖先的已提交 Hook，
    // 避免從其他浮動面板或未提交的 React 更新取得另一個角色。
    const matchesInventory = snap => snap?.character && Array.isArray(snap.inventory) &&
      typeof snap.mapId === 'string' && props.items.every(({st}) => snap.inventory.includes(st));
    const owner = getCommittedProps(list, p => matchesInventory(p.s) || matchesInventory(p.snap));
    let s = [owner?.s, owner?.snap].find(matchesInventory);
    for (let depth = 0; !s && fiber && depth < 40; depth++, fiber = fiber.return) {
      if (typeof fiber.type !== 'function') continue;
      for (let hook = fiber.memoizedState, count = 0; hook && count < 100; hook = hook.next, count++) {
        const snap = hook.memoizedState;
        if (!snap?.character || !Array.isArray(snap.inventory) || typeof snap.mapId !== 'string') continue;
        const inventory = new Set(snap.inventory);
        if (props.items.every(({ st }) => inventory.has(st))) { s = snap; break; }
      }
    }
    if (!s) return null;
    const entries = new Map(props.items.map(({ st, def }) => [st.uid, { st, def }]));
    const rows = [];
    for (const row of list.querySelectorAll(':scope > [role="option"], :scope > button[aria-selected]')) {
      const rowFiber = getReactFiber(row);
      if (!/^\d+$/.test(rowFiber?.key || '')) continue;
      const uid = Number(rowFiber.key);
      const entry = entries.get(uid);
      if (!entry || !visible(row)) continue;
      const name = clean(entry.def?.name || row.textContent).replace(/^\+\d+\s*/, '');
      rows.push({ uid, row, button: row, st: entry.st, def:entry.def, name, ...classifyItem(entry.st.itemId, name) });
    }
    const val = { host, anchor, table: list, detail, modern: true, s, rows };
    bagMemo = { tree, table: list, val };
    return val;
  }

  function readBackpackContext(force = false) {
    const inputs = [...document.querySelectorAll('input[aria-label="搜尋物品"]')].filter(visible);
    if (inputs.length !== 1) return null;
    const modern = findModernBackpack(inputs[0]);
    if (modern) return readModernBackpack(modern, force);
    if (inputs[0].closest('[role="tabpanel"][aria-label="道具"]')) return null;
    let host = inputs[0].parentElement;
    while (host && host !== document.body && !host.querySelector('table.xp-table')) host = host.parentElement;
    const table = host?.querySelector('table.xp-table');
    const tableText = table?.textContent || '';
    if (!tableText.includes('回城賣') || !tableText.includes('存倉')) return null;
    const tree = currentFiberRoot(table);
    if (!tree) return null;
    if (!force && bagMemo?.tree === tree && bagMemo.table === table && bagMemo.val.host.isConnected) return bagMemo.val;

    const rowNodes = new Set(table.querySelectorAll('tbody > tr')), rows = [], snaps = [];
    const validSnap = (s) => s?.character && Array.isArray(s.inventory) && typeof s.mapId === 'string';
    const props = bagFastMiss.get(table) === tree ? null : getCommittedProps(table, (p) => validSnap(p?.s) || validSnap(p?.snap));
    const localSnap = props?.s || props?.snap;
    if (validSnap(localSnap)) {
      const localRows = [...rowNodes].map((row) => {
        const fiber = getReactFiber(row);
        return /^\d+$/.test(fiber?.key || '') ? { uid: Number(fiber.key), row } : null;
      });
      if (localRows.every(Boolean)) { snaps.push(localSnap); rows.push(...localRows); }
    }
    if (!snaps.length) {
      const stack = [tree];
      let guard = 0;
      const budget = createFiberScanBudget(table, backpackScanRetries);
      while (stack.length && ++guard < 80000) {
        budget.step();
        const f = stack.pop(); if (!f) continue;
        if (rowNodes.has(f.stateNode) && /^\d+$/.test(f.key || '')) rows.push({ uid: Number(f.key), row: f.stateNode });
        const p = f.memoizedProps;
        for (const s of [p?.s, p?.snap]) if (validSnap(s) && !snaps.includes(s)) snaps.push(s);
        if (typeof f.type === 'function') {
          for (let h = f.memoizedState; h && typeof h === 'object'; h = h.next) {
            if (validSnap(h.memoizedState) && !snaps.includes(h.memoizedState)) snaps.push(h.memoizedState);
          }
        }
        if (f.sibling) stack.push(f.sibling);
        if (f.child) stack.push(f.child);
      }
      budget.complete();
      if (!stack.length && snaps.length) bagFastMiss.set(table, tree);
    }
    const s = snaps[0];
    if (!s) return null;
    rows.sort((a, b) => a.row.rowIndex - b.row.rowIndex);
    const invMap = new Map(s.inventory.map((st) => [st.uid, st]));
    // 舊版表格的清單元件把 {st, def} 保存在 useMemo；使用同一堆疊物件配對。
    const rowDefs = new Map();
    let owner = getReactFiber(table), top = owner;
    while (top?.return) top = top.return;
    if (top !== tree) owner = owner?.alternate;
    for (; owner && !rowDefs.size; owner = owner.return) {
      for (let hook = owner.memoizedState; hook; hook = hook.next) {
        const entries = hook.memoizedState?.[0];
        if (!Array.isArray(entries) || !entries[0]?.def) continue;
        for (const entry of entries) {
          if (entry?.st && entry.def?.id === entry.st.itemId && invMap.get(entry.st.uid) === entry.st)
            rowDefs.set(entry.st.uid, entry.def);
        }
      }
    }
    const val = {
      host, table, s,
      rows: rows.map((r) => {
        const st = invMap.get(r.uid);
        const nameBtn = r.row.querySelector('td button');
        const cleanName = clean(nameBtn?.textContent || '').replace(/^\+\d+\s*/, '');
        const cInfo = st ? classifyItem(st.itemId, cleanName) : { cat: 'other', sub: 'other' };
        return { ...r, st, def:rowDefs.get(r.uid), name: cleanName || `裝備#${st?.itemId}`, cat: cInfo.cat, sub: cInfo.sub };
      })
    };
    bagMemo = { tree, table, val };
    return val;
  }

  const uniqueVisible = (root, selector, match = () => true) => {
    const candidates = [...root.querySelectorAll(selector)].filter((el) => visible(el) && match(el));
    return candidates.length === 1 ? candidates[0] : null;
  };
  let refinePack = null, supplySession = null;
  let refineProgress = null;
  const shownRefineResults = new WeakMap();
  const refineProfileKey = 'roi-refine-profiles-v1';
  function validateRefineProfiles(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length > 200) throw Error('精煉偏好格式不符');
    const result = {};
    for (const [id, prefs] of Object.entries(value)) {
      if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)) || !prefs ||
          !['same', 'one'].includes(prefs.mode) || typeof prefs.background !== 'boolean') throw Error('精煉角色偏好格式不符');
      result[id] = {mode: prefs.mode, background: prefs.background};
    }
    return result;
  }
  function readRefinePreferences(actor) {
    let profiles = {};
    try { if (typeof GM_getValue === 'function') profiles = validateRefineProfiles(GM_getValue(refineProfileKey, {})); } catch { profiles = {}; }
    return profiles[String(actor)] || {mode: 'same', background: false};
  }
  function saveRefinePreferences(actor, preferences) {
    let profiles;
    try { profiles = validateRefineProfiles(GM_getValue(refineProfileKey, {})); }
    catch { profiles = {}; }
    profiles[String(actor)] = preferences;
    GM_setValue(refineProfileKey, validateRefineProfiles(profiles));
  }
  function syncRefineProgress() {
    if (document.hidden) return;
    const panel = document.querySelector('[data-roi-supply]');
    panel?.syncRefineLock?.(supplySession);
    const startBtn = panel?.querySelector('[data-start]');
    if (startBtn && startBtn.disabled !== Boolean(supplySession)) startBtn.disabled = Boolean(supplySession);
    const previous = document.querySelector('[data-roi-refine-progress]');
    if (!refineProgress || Number(state.activeCharId) !== refineProgress.actor) {
      if (previous && !previous.hidden) previous.hidden = true;
      return;
    }
    if (previous?.hidden) previous.hidden = false;
    const running = Boolean(supplySession && supplySession.actor === refineProgress.actor);
    const status = panel?.querySelector('[role="status"]');
    // 已結束的進度只在新掛載的背包顯示一次，避免路由更新蓋掉新一輪的輸入提示。
    if (status && (running || shownRefineResults.get(status) !== refineProgress)) {
      if (!running) shownRefineResults.set(status,refineProgress);
      if (status.textContent !== refineProgress.message) status.textContent = refineProgress.message;
      if (running) { if (status.dataset.state !== 'running') status.dataset.state = 'running'; }
      else if (/^已停止|^偏好儲存失敗/.test(refineProgress.message)) status.dataset.state = 'error';
      else delete status.dataset.state;
    }
    const card = document.getElementById('ro-hud-card');
    if (!card) return;
    let box = card.querySelector('[data-roi-refine-progress]');
    if (!box) {
      box = document.createElement('div');
      box.dataset.roiRefineProgress = '';
      const text = document.createElement('span'), stop = document.createElement('button'), close = document.createElement('button');
      text.setAttribute('role', 'status');
      stop.type = 'button'; stop.className = 'roi-btn roi-btn-danger roi-rf-btn'; stop.textContent = '停止精煉';
      stop.dataset.roiRefineStop = '';
      stop.onclick = () => {
        if (supplySession?.actor === Number(state.activeCharId)) supplySession.stop = true;
      };
      close.type = 'button'; close.className = 'roi-btn roi-btn-ghost roi-rf-btn'; close.textContent = '×';
      close.title = '關閉精煉進度'; close.setAttribute('aria-label', '關閉精煉進度');
      close.dataset.roiRefineDismiss = '';
      close.onclick = () => {
        if (supplySession && supplySession.actor === refineProgress?.actor) return;
        refineProgress = null;
        syncRefineProgress();
      };
      box.append(text, stop, close);
      card.append(box);
    }
    const text = box.querySelector('span');
    if (text.textContent !== refineProgress.message) text.textContent = refineProgress.message;
    if (running && box.dataset.state !== 'running') box.dataset.state = 'running';
    else if (!running && box.dataset.state) delete box.dataset.state;
    const stopBtn = box.querySelector('[data-roi-refine-stop]') || box.querySelector('button');
    const closeBtn = box.querySelector('[data-roi-refine-dismiss]');
    if (stopBtn && stopBtn.hidden === running) stopBtn.hidden = !running;
    if (closeBtn && closeBtn.hidden !== running) closeBtn.hidden = running;
  }
  const REFINE_SPEC_IGNORE = new Set(['uid', 'sid', 'qty', 'locked', 'sellOk']);
  function refineCanonicalJson(v) {
    if (Array.isArray(v)) return '[' + v.map(refineCanonicalJson).join(',') + ']';
    if (v && typeof v === 'object') {
      return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort()
        .map(k => JSON.stringify(k) + ':' + refineCanonicalJson(v[k])).join(',') + '}';
    }
    return JSON.stringify(v);
  }
  function refineSpecKey(item) {
    const normalized = { ...item, refine: 0, cards: item.cards ?? [] };
    for (const k of REFINE_SPEC_IGNORE) delete normalized[k];
    return refineCanonicalJson(normalized);
  }
  function refineSpecLabel(item, pack) {
    const tags = [];
    if (item.bound) tags.push('綁定');
    if (item.forged) tags.push('鍛造');
    const cards = (item.cards || []).filter(Boolean);
    if (cards.length) {
      const names = cards.map(c => pack?.items?.get(c)?.name || ('#' + c));
      tags.push('插卡:' + names.join('/'));
    }
    return tags.length ? tags.join('·') : '一般規格';
  }
  function refineWornSet(snapshot) {
    return new Set(Object.values(snapshot?.equipment || {}).filter(v => typeof v === 'number'));
  }
  function refineFilterMatch(item, filters = {}, wornSet = null) {
    if (!item || item.locked || item.broken || item.unidentified) return false;
    if (!filters.includeWorn && wornSet?.has(item.uid)) return false;
    if (!filters.includeBound && item.bound) return false;
    if (!filters.includeCards && item.cards?.some(Boolean)) return false;
    if (!filters.includeForged && item.forged) return false;
    return true;
  }
  const plainRefineItem = x => refineFilterMatch(x);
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
  function groupRefineItems(items, pack) {
    const map = new Map();
    for (const item of items) {
      const key = refineSpecKey(item);
      let group = map.get(key);
      if (!group) {
        group = { specKey: key, label: refineSpecLabel(item, pack), items: [] };
        map.set(key, group);
      }
      group.items.push(item);
    }
    return [...map.values()];
  }
  function findRefineBatchConflicts(snapshot, groupItems, options) {
    if (!groupItems.length) return { anchor: null, nativeTargets: [], conflicts: [] };
    const wornSet = refineWornSet(snapshot);
    const includeWorn = Boolean(options.includeWorn);
    const anchor = (!includeWorn && groupItems.find(x => !wornSet.has(x.uid))) || groupItems[0];
    const specKey = refineSpecKey(anchor);
    const selectedUids = new Set(groupItems.map(x => x.uid));
    const nativeTargets = (snapshot.inventory || []).filter(x =>
      refineSpecKey(x) === specKey &&
      (includeWorn || !wornSet.has(x.uid)) &&
      !x.locked && !x.broken && !x.unidentified &&
      (x.refine || 0) < options.target
    );
    const conflicts = nativeTargets.filter(x => !selectedUids.has(x.uid));
    return { anchor, nativeTargets, conflicts };
  }
  function formatRefineConflicts(conflicts, pack, wornSet) {
    return conflicts.map(x => {
      const name = pack?.items?.get(x.itemId)?.name || ('#' + x.itemId);
      const worn = wornSet?.has(x.uid) ? '[已穿戴]' : '';
      return `+${x.refine || 0} ${name}${worn}(#${x.uid})`;
    }).join('、');
  }
  function supplyPlan(pack, storage, s, id, min, max, target, enriched, skillOre = null, source = 'warehouse', filters = {}) {
    const rows = storage.items || [];
    if (!Number.isFinite(s.weight) || s.weight < 0 || !(s.derived?.weightMax > 0) || s.activity === 'dead') throw Error('無法核對負重或活動狀態');
    const fee = storage.fees?.[s.mapId];
    const hasStorageFee = Number.isFinite(fee) && fee >= 0;
    if (source !== 'backpack' && !hasStorageFee) throw Error('目前地圖無法領倉');
    const inv = s.inventory || [], steps = refineSteps(pack, id), wornSet = refineWornSet(s);
    const weight = item => {
      const w = pack.items.get(item)?.weight;
      if (!Number.isFinite(w) || w < 0) throw Error('缺少物品重量');
      return Math.round(w * 10);
    };
    function addCost(item, needs, price) {
      let nextPrice = price;
      for (let i = item.refine || 0; i < target; i++) {
        const normal = steps[i], step = enriched && normal?.rate < 100 && normal.enriched ? normal.enriched : normal;
        if (!Number.isInteger(step?.material) || !Number.isFinite(step.price ?? normal?.price)) throw Error('無法確認逐階精煉材料或費用');
        needs.set(step.material, (needs.get(step.material) || 0) + 1);
        nextPrice += step.price ?? normal.price;
      }
      return nextPrice;
    }
    // 同一份倉庫快照只篩選一次各種礦石。保持倉位次序，僅對最後採用的組合分組。
    const oreStacks = new Map();
    const inventoryStacks = new Set(inv.map(x => JSON.stringify([x.itemId, !!x.locked, !!x.bound, x.expiresWallMs ?? 0])));
    function finalize(batch) {
      if (!batch) return null;
      const { equipment, incoming } = batch;
      const added = new Set(incoming);
      return { ...batch, existing: equipment.filter(item => !added.has(item)), groups: groupRefineItems(equipment, pack) };
    }
    function fit(incoming, allEquipment, needs, price) {
      if (incoming.some(x => !Number.isSafeInteger(x.sid) || x.sid <= 0)) return null;
      const picks = incoming.map(x => ({ sid: x.sid, qty: 1 }));
      let units = Math.round(s.weight * 10) + incoming.length * weight(id), slots = inv.length + incoming.length;
      const stacks = new Set(inventoryStacks);
      for (const [ore, count] of needs) {
        if (!oreStacks.has(ore)) {
          const have = inv.filter(x => x.itemId === ore).reduce((n, x) => n + x.qty, 0);
          oreStacks.set(ore, { have, rows: null });
        }
        const stock = oreStacks.get(ore);
        let left = count - stock.have;
        if (left <= 0) continue;
        stock.rows ??= rows.filter(x => x.itemId === ore && !x.locked && Number.isSafeInteger(x.sid) &&
          x.sid > 0 && Number.isSafeInteger(x.qty) && x.qty > 0);
        for (const x of stock.rows) {
          if (left <= 0) break;
          const qty = Math.min(left, x.qty), key = JSON.stringify([ore, false, !!x.bound, x.expiresWallMs ?? 0]);
          picks.push({ sid: x.sid, qty });
          if (!stacks.has(key)) { stacks.add(key); slots++; }
          units += qty * weight(ore); left -= qty;
        }
        if (left > 0) return null;
      }
      if (picks.length && !hasStorageFee) return null;
      if (!(units < s.derived?.weightMax * 9) || slots > 100 || !(price + (picks.length ? fee : 0) <= s.character.zeny) || picks.length > 100) return null;
      return { equipment: allEquipment, incoming, needs, price, picks };
    }
    if (skillOre) return finalize(fit([], [], new Map([[skillOre, 1]]), 0));

    const existing = inv.filter(x => x.itemId === id && refineFilterMatch(x, filters, wornSet) &&
      (((x.refine || 0) >= min && (x.refine || 0) <= max) || filters.continuingUids?.has(x.uid)) && (x.refine || 0) < target)
      .sort((a, b) => (b.refine || 0) - (a.refine || 0) || a.uid - b.uid)
      .slice(0, filters.maxItems ?? Infinity);

    if (source === 'backpack') {
      if (!existing.length) return null;
      // 身上模式依原生同規格分組納入；若整組礦石因負重／庫存／費用一次裝不下，改自動退回可承受的部分礦石量分批領料續煉。
      const specGroups = groupRefineItems(existing, pack);
      let best = null, chosen = [], needs = new Map(), price = 0;
      for (const g of specGroups) {
        const nextNeeds = new Map(needs);
        let nextPrice = price;
        for (const x of g.items) nextPrice = addCost(x, nextNeeds, nextPrice);
        const batch = fit([], [...chosen, ...g.items], nextNeeds, nextPrice);
        if (!batch) break;
        best = batch; chosen = [...chosen, ...g.items]; needs = nextNeeds; price = nextPrice;
      }
      if (best) return finalize(best);
      const firstGroup = specGroups[0];
      for (let k = firstGroup.items.length - 1; k >= 1; k--) {
        const partNeeds = new Map();
        let partPrice = 0;
        for (let idx = 0; idx < k; idx++) partPrice = addCost(firstGroup.items[idx], partNeeds, partPrice);
        // 逐件時只排入本次備妥材料的裝備，下一件留到重算庫存後再發指令。
        const partialBatch = fit([], filters.perItem ? firstGroup.items.slice(0,k) : firstGroup.items, partNeeds, partPrice);
        if (partialBatch) return finalize({ ...partialBatch, partial: true });
      }
      // 單件多階一次裝不下時，退回至少先領 1 階材料（讓原版 refineTo 先煉完這階再續領）。
      const lead = firstGroup.items[0];
      const stepIdx = lead.refine || 0;
      const normal = steps[stepIdx], step = enriched && normal?.rate < 100 && normal.enriched ? normal.enriched : normal;
      if (Number.isInteger(step?.material) && Number.isFinite(step.price ?? normal?.price)) {
        const oneStep = fit([], filters.perItem ? [lead] : firstGroup.items, new Map([[step.material, 1]]), step.price ?? normal.price);
        if (oneStep) return finalize({ ...oneStep, partial: true });
      }
      return null;
    }

    // 倉庫模式：先納入背包中已符合條件的裝備，再逐件加入倉庫裝備並重算完整批量材料、負重與格數。
    const warehouseCandidates = rows.filter(x => x.itemId === id && refineFilterMatch(x, filters, null) &&
      (x.refine || 0) >= min && (x.refine || 0) <= max && (x.refine || 0) < target)
      .sort((a, b) => (b.refine || 0) - (a.refine || 0) || a.sid - b.sid);
    let needs = new Map(), price = 0;
    for (const x of existing) price = addCost(x, needs, price);
    let best = existing.length ? fit([], [...existing], new Map(needs), price) : null;
    if (existing.length && !best) return null;
    const incoming = [];
    for (const x of warehouseCandidates) {
      if (existing.length + incoming.length >= filters.maxItems) break;
      const nextNeeds = new Map(needs);
      const nextPrice = addCost(x, nextNeeds, price);
      const nextIncoming = [...incoming, x];
      const batch = fit(nextIncoming, [...existing, ...nextIncoming], nextNeeds, nextPrice);
      if (!batch) break;
      best = batch; incoming.push(x); needs = nextNeeds; price = nextPrice;
    }
    return finalize(best);
  }
  function skillRestockNeeds(pack, s, queue, finished, opts) {
    const needs = new Map();
    const byUid = new Map((s.inventory || []).map(item => [item.uid, item]));
    const ability = s.character.skills?.WS_WEAPONREFINE || 0;
    for (const uid of queue) {
      if (finished.has(uid)) continue;
      const item = byUid.get(uid);
      if (!item || item.locked || item.broken || item.unidentified) continue;
      const def = pack.items.get(item.itemId);
      if (def?.weaponType == null) continue;
      const level = item.refine || 0;
      const cap = opts.repeat ? Math.min(opts.target, ability) : Math.min(level + 1, opts.target, ability);
      if (level >= cap) continue;
      const steps = refineSteps(pack, item.itemId);
      for (let lv = level; lv < cap; lv++) {
        const oreId = steps[lv]?.material;
        if (Number.isInteger(oreId)) needs.set(oreId, (needs.get(oreId) || 0) + 1);
      }
    }
    const missing = new Map();
    const inv = s.inventory || [];
    for (const [oreId, count] of needs) {
      const have = inv.filter(x => x.itemId === oreId).reduce((n, x) => n + x.qty, 0);
      if (count > have) missing.set(oreId, count - have);
    }
    return missing;
  }
  function skillRestockPlan(pack, storage, s, queue, finished, opts, priorityOre = null) {
    if (!Number.isFinite(s.weight) || s.weight < 0 || !(s.derived?.weightMax > 0) || s.activity === 'dead') throw Error('無法核對負重或活動狀態');
    const missing = skillRestockNeeds(pack, s, queue, finished, opts);
    if (!missing.size) return { picks: [], missing };
    const fee = storage.fees?.[s.mapId];
    if (!Number.isFinite(fee) || fee < 0 || fee > s.character.zeny) return null;
    const rows = storage.items || [], inv = s.inventory || [];
    const weight = item => {
      const w = pack.items.get(item)?.weight;
      if (!Number.isFinite(w) || w < 0) throw Error('缺少物品重量');
      return Math.round(w * 10);
    };
    const entries = [...missing.entries()];
    if (priorityOre != null) {
      entries.sort((a, b) => (a[0] === priorityOre ? -1 : b[0] === priorityOre ? 1 : 0));
    }
    let units = Math.round(s.weight * 10), slots = inv.length;
    const limitUnits = s.derived.weightMax * 9;
    const stacks = new Set(inv.map(x => JSON.stringify([x.itemId, !!x.locked, !!x.bound, x.expiresWallMs ?? 0])));
    const picks = [];
    for (const [oreId, lack] of entries) {
      const w = weight(oreId);
      let left = lack;
      for (const x of rows) {
        if (left <= 0 || picks.length >= 100) break;
        if (x.itemId !== oreId || x.locked || !Number.isSafeInteger(x.sid) || x.sid <= 0 || !Number.isSafeInteger(x.qty) || x.qty <= 0) continue;
        const key = JSON.stringify([oreId, false, !!x.bound, x.expiresWallMs ?? 0]);
        const needNewSlot = !stacks.has(key);
        if (needNewSlot && slots + 1 > 100) continue;
        let maxTake = Math.min(left, x.qty);
        if (w > 0) {
          const room = limitUnits - units;
          if (room <= 0) break;
          let byWeight = Math.floor(room / w);
          while (byWeight > 0 && !(units + byWeight * w < limitUnits)) byWeight--;
          maxTake = Math.min(maxTake, byWeight);
        }
        if (maxTake <= 0) break;
        picks.push({ sid: x.sid, qty: maxTake });
        if (needNewSlot) { stacks.add(key); slots++; }
        units += maxTake * w;
        left -= maxTake;
      }
    }
    return picks.length ? { picks, missing } : null;
  }
  function supplyDiagnose(pack, storage, s, id, min, max, target, enriched, source = 'warehouse', filters = {}) {
    const inv = s.inventory || [], rows = storage.items || [], wornSet = refineWornSet(s);
    const steps = refineSteps(pack, id);
    const existing = inv.filter(x => x.itemId === id && refineFilterMatch(x, filters, wornSet) &&
      (x.refine || 0) >= min && (x.refine || 0) <= max && (x.refine || 0) < target);
    const whItems = source === 'backpack' ? [] : rows.filter(x => x.itemId === id && refineFilterMatch(x, filters, null) &&
      (x.refine || 0) >= min && (x.refine || 0) <= max && (x.refine || 0) < target);
    const sample = existing[0] || whItems[0];
    if (!sample) return '目前條件下沒有可精煉的目標裝備';
    let extraOreUnits = 0, extraOreSlots = 0, minStepPrice = 0;
    const bagOreLeft = new Map();
    for (let i = sample.refine || 0; i < target; i++) {
      const normal = steps[i], step = enriched && normal?.rate < 100 && normal.enriched ? normal.enriched : normal;
      const oreId = step?.material;
      minStepPrice += step?.price ?? normal?.price ?? 0;
      if (!Number.isInteger(oreId)) continue;
      if (!bagOreLeft.has(oreId)) bagOreLeft.set(oreId, inv.filter(x => x.itemId === oreId).reduce((n, x) => n + x.qty, 0));
      const inBag = bagOreLeft.get(oreId);
      const inWh = rows.filter(x => x.itemId === oreId && !x.locked && x.qty > 0).reduce((n, x) => n + x.qty, 0);
      if (inBag + inWh < 1) return `背包與倉庫皆缺少「${pack.items.get(oreId)?.name || ('#' + oreId)}」`;
      if (inBag > 0) bagOreLeft.set(oreId, inBag - 1);
      else {
        extraOreUnits += Math.round((pack.items.get(oreId)?.weight || 0) * 10);
        if (!inv.some(x => x.itemId === oreId)) extraOreSlots++;
      }
    }
    const needWithdraw = (source !== 'backpack' && !existing.length) || extraOreUnits > 0;
    const fee = storage.fees?.[s.mapId];
    if (needWithdraw && (!Number.isFinite(fee) || fee < 0)) return '目前地圖無法領倉';
    const extraUnits = (source !== 'backpack' && !existing.length ? Math.round((pack.items.get(id)?.weight || 0) * 10) : 0) + extraOreUnits;
    if (!(Math.round(s.weight * 10) + extraUnits < s.derived?.weightMax * 9)) {
      const pct = ((s.weight / s.derived.weightMax) * 100).toFixed(1);
      return `負重已達 90% 上限（目前 ${pct}%，領取後將超過 90%）`;
    }
    if (inv.length + (source !== 'backpack' && !existing.length ? 1 : 0) + extraOreSlots > 100) return '背包格數已滿（上限 100 格）';
    const minCost = minStepPrice + (needWithdraw ? fee : 0);
    if (minCost > s.character.zeny) return `Zeny 不足（至少需 ${minCost.toLocaleString('zh-TW')} Zeny）`;
    return '剩餘庫存、負重、格數或費用不足一組';
  }
  function supplyRefineCommand(item, options, _snapshot, pack = refinePack) {
    const scope = options.scope || 'same';
    const command = { type: 'refineTo', scope, uid: item.uid, target: options.target };
    const safe = pack ? refineSafeLimit(pack, item.itemId) : 0;
    // Match native refineTo wire format: omit disabled optional flags; includeWorn only when scope==='same' && enabled.
    if (scope === 'same' && options.includeWorn) command.includeWorn = true;
    if (options.target > safe) {
      command.overSafe = true;
      if (options.enriched) command.enriched = true;
    }
    return command;
  }
  function refineStopLimits({stopReached = 0, stopBroken = 0}) {
    if (![stopReached, stopBroken].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 9999)) {
      throw Error('停手件數請填 0～9999 的整數，留空或 0 代表不限');
    }
    const note = [stopReached && '達標 ' + stopReached + ' 件', stopBroken && '損壞 ' + stopBroken + ' 件']
      .filter(Boolean).join('或');
    return { stopReached, stopBroken, note };
  }
  async function supplyRun(ctx, opts, status) {
    if (!ctx || hasActiveOperation()) throw Error('其他操作進行中');
    const limits = refineStopLimits(opts);
    // 原生 same 一次會處理整組，收到回執時已無法在指定件數停下來。
    if (limits.note && !opts.skill) opts = { ...opts, mode: 'one' };
    const limitWarning = limits.note ? '\n本輪逐件精煉，' + limits.note + '即停手。' : '';
    const actor = Number(state.activeCharId), epoch = refineIdentityEpoch, map = ctx.s.mapId, name = ctx.s.character.name;
    const session = { stop: false, actor, epoch, background: opts.background === true, pageLeft: false, limits };
    const foregroundHost = session.background ? null : ctx.host;
    ctx = null;
    supplySession = session;
    const publish = session.background ? null : status;
    status = message => {
      refineProgress = {actor, message: session.background && !session.stop ? '背景續煉中 · '+message : message};
      // Keep the last progress independent of a React-owned backpack panel.
      if (publish && Number(state.activeCharId) === actor && foregroundHost.isConnected) publish(refineProgress.message);
      if (typeof document.querySelector === 'function') syncRefineProgress();
    };
    const halt = () => { if (document.hidden && !session.background) session.stop = true; };
    const leave = () => { session.pageLeft = true; session.stop = true; };
    document.addEventListener('visibilitychange', halt);
    if (typeof window !== 'undefined') window.addEventListener('pagehide', leave);
    let view, sentAt = -Infinity, lastDirect = false;
    const survivingSpecs = new Map(), survivorsPerSpec = new Map();
    const isLastSurvivor = uid => survivorsPerSpec.get(survivingSpecs.get(uid)) === 1;
    const minCommandGapMs = 350;
    const check = () => {
      if (!actor || session.stop || session.pageLeft || (!session.background && (document.hidden || !foregroundHost.isConnected)) ||
          epoch !== refineIdentityEpoch || actor !== Number(state.activeCharId)) throw Error('角色、頁面已切換或已停止');
    };
    const accept = (v, enforceActive = true) => {
      if (enforceActive) check();
      if (+v?.characterId !== actor || v.snapshot?.character?.name !== name || v.snapshot.mapId !== map || !Number.isSafeInteger(v.commandRevision)) throw Error('無法核對角色與地圖');
      view = v; return v.snapshot;
    };
    const read = async (enforceActive = true) => accept(await partyApiJson('/api/characters/' + actor + '?deferCatchup=1'), enforceActive);
    const commandRaw = async cmd => {
      const beforeWait = view.snapshot;
      const targetBefore = beforeWait.inventory.find(item => item.uid === cmd.uid);
      const targetSignature = snapshot => {
        const seed = snapshot.inventory.find(item => item.uid === cmd.uid);
        if (!seed) return null;
        const selected = cmd.type === 'refineTo' && cmd.scope === 'same'
          ? findRefineBatchConflicts(snapshot, [seed], cmd).nativeTargets : [seed];
        return selected.map(item => [item.uid, item.refine || 0, refineSpecKey(item), !!item.locked])
          .sort((a,b) => a[0] - b[0]).map(item => JSON.stringify(item)).join('|');
      };
      const signature = targetBefore ? targetSignature(beforeWait) : null;
      const waitStarted = performance.now();
      await sleep(Math.max(0, minCommandGapMs - waitStarted + sentAt));
      check();
      const sleptMs = performance.now() - waitStarted;
      // 首發指令、背景分頁、未取得直接快照或休眠逾時時重讀權威狀態；前景連續敲裝可沿用剛回傳的快照以減少請求數並避免觸發限流。
      const needPreflightRead = sentAt === -Infinity || !lastDirect || document.hidden || sleptMs > 1200;
      const ready = needPreflightRead ? await read() : view.snapshot;
      if (survivingSpecs.size && needPreflightRead) {
        const intact = ready.inventory.filter(item => survivingSpecs.has(item.uid) && !item.broken &&
          refineSpecKey(item) === survivingSpecs.get(item.uid));
        if (intact.length !== survivingSpecs.size) throw Error('本輪武器數量或規格已變動，請重新確認');
      }
      if (cmd.skill && isLastSurvivor(cmd.uid)) throw Error('同規格僅剩最後 1 件，已保留');
      if (cmd.type === 'storageWithdraw') {
        if (ready.weight > beforeWait.weight || ready.inventory.length > beforeWait.inventory.length) {
          throw Error('領倉前背包容量已變動，請重新計算本批');
        }
      } else if (!targetBefore || !signature || targetSignature(ready) !== signature) {
        throw Error('精煉前目標裝備或原生批量範圍已變動，已停止');
      }
      sentAt = performance.now();
      const quantitiesBefore = new Map();
      for (const item of ready.inventory) quantitiesBefore.set(item.itemId, (quantitiesBefore.get(item.itemId) || 0) + item.qty);
      const phase = cmd.type === 'storageWithdraw' ? '領倉' : '精煉';
      status('等待伺服器回應 · ' + phase + ' +' + opts.target + '｜' + summaryText());
      let res;
      try {
        res = await partyCommand(actor, cmd, view.commandRevision);
      } catch (error) {
        if (error?.status === 429 || error?.code === 'RATE_LIMITED') {
          throw Error(phase + '觸發系統頻率限制，已停止以避免警示');
        }
        throw Error(phase + '失敗 · ' + error.message + '；請核對背包與倉庫後再啟動');
      }
      // 已送出的伺服器批量必須等待並確認回應結果；切角／停止／隱藏改於記錄本批結果後中止下一批。
      const direct = Boolean(res.view?.characterId && res.view?.snapshot);
      lastDirect = direct;
      const snapshot = !direct
        ? await read(false)
        : accept(res.view, false);
      return { snapshot, quantitiesBefore, refineTo: res.refineTo || null, direct, response: res };
    };
    const command = async cmd => {
      const { snapshot } = await commandRaw(cmd);
      check();
      return snapshot;
    };
    const totals = { success: 0, broken: 0, reached: 0, attempts: 0 };
    const filters = {
      perItem: opts.mode === 'one',
      includeWorn: Boolean(opts.includeWorn),
      includeBound: Boolean(opts.includeBound),
      includeCards: Boolean(opts.includeCards),
      includeForged: Boolean(opts.includeForged),
    };
    const summaryText = (left = 0) =>
      `成功 ${totals.success}、損壞 ${totals.broken}、達標 ${totals.reached}` + (left > 0 ? `、待處理 ${left} 件` : '') +
      (totals.attempts ? ' · 已精煉 ' + totals.attempts + ' 次' : '') +
      (limits.note ? ' · ' + limits.note + '即停' : '');
    const remainingItems = () => Math.min(
      limits.stopReached ? limits.stopReached - totals.reached : Infinity,
      limits.stopBroken ? limits.stopBroken - totals.broken : Infinity
    );
    const reachedLimit = () => {
      if (remainingItems() > 0) return false;
      const reason = limits.stopBroken && totals.broken >= limits.stopBroken ? '已達損壞上限' : '已達目標件數';
      status('已完成 · ' + reason + '，已停手｜' + summaryText());
      return true;
    };
    try {
      status('正在準備精煉');
      let s = await read();
      if (!opts.skill) {
        if (!refinePack.refineServices?.[map]) throw Error('目前城鎮沒有精煉服務');
        let confirmed = false;
        const continuingTargets = new Map();
        while (true) {
          check();
          const { storage } = await partyApiJson('/api/storage');
          s = await read();
          for (const [uid, spec] of continuingTargets) {
            const item = s.inventory.find(x => x.uid === uid);
            if (!item || refineSpecKey(item) !== spec || !refineFilterMatch(item, filters, refineWornSet(s))) {
              throw Error('待續煉裝備已變動，已停止');
            }
          }
          filters.continuingUids = new Set(continuingTargets.keys());
          // 只為下一次可能停手前的件數備料，不先把整倉同款領出。
          filters.maxItems = remainingItems();
          const batch = supplyPlan(refinePack, storage, s, opts.id, opts.min, opts.max, opts.target, opts.enriched, null, opts.source, filters);
          if (!batch) {
            const reason = supplyDiagnose(refinePack, storage, s, opts.id, opts.min, opts.max, opts.target, opts.enriched, opts.source, filters);
            status(`已完成｜${summaryText()}；${reason}`);
            return;
          }
          // 先以目前背包預檢所有即將處理的規格群組是否會與原版 scope='same' 衝突（避免白領倉）。
          const wornSet = refineWornSet(s);
          if (opts.mode !== 'one') {
            const existing = new Set(batch.existing);
            const conflicts = new Map();
            for (const item of s.inventory) {
              if (existing.has(item) || item.itemId !== opts.id || item.locked || item.broken || item.unidentified ||
                  (!filters.includeWorn && wornSet.has(item.uid)) || (item.refine || 0) >= opts.target) continue;
              const key = refineSpecKey(item);
              if (!conflicts.has(key)) conflicts.set(key, []);
              conflicts.get(key).push(item);
            }
            for (const g of batch.groups) {
              const specConflicts = conflicts.get(g.specKey);
              if (specConflicts) {
                throw Error(`原生批量會額外納入未選裝備（${g.label}）：${formatRefineConflicts(specConflicts, refinePack, wornSet)}；請調整條件、起始範圍或先上鎖`);
              }
            }
          }
          if (!confirmed) {
            const ore = [...batch.needs].map(([id, n]) => refinePack.items.get(id).name + ' ×' + n).join('、');
            const specSummary = batch.groups.map(g => `${g.label} ×${g.items.length}`).join('；');
            const feeNote = batch.picks.length ? '（領倉另計費）' : '';
            const partialNote = batch.partial ? '（依負重與庫存分批自動補料）' : '';
            const method = opts.mode === 'one' ? '逐件' : '批量';
            const sourceLabel = opts.source === 'backpack' ? method+'精煉身上裝備 ' : '循環領取並'+method+'精煉 ';
            if (!confirm(`${sourceLabel}${refinePack.items.get(opts.id).name} 衝到 +${opts.target}。${limitWarning}\n本批共 ${batch.equipment.length} 件（${specSummary}），需 ${ore}、最多 ${batch.price} Zeny${feeNote}${partialNote}。超過安全值可能損壞。繼續？`)) {
              session.stop = true; status('已取消精煉'); return;
            }
            confirmed = true;
          }
          const before = new Set(s.inventory.map(x => x.uid));
          if (batch.picks.length) s = await command({ type: 'storageWithdraw', items: batch.picks });
          const existingUids = new Set(batch.existing.map(x => x.uid));
          const postWorn = refineWornSet(s);
          const fresh = s.inventory.filter(x => x.itemId === opts.id &&
            (existingUids.has(x.uid) || (opts.source !== 'backpack' && !before.has(x.uid))))
            .sort((a, b) => (b.refine || 0) - (a.refine || 0) || a.uid - b.uid);
          if (fresh.length !== batch.equipment.length || fresh.some(x => !refineFilterMatch(x, filters, postWorn)) ||
              fresh.map(x => x.refine || 0).sort((a, b) => a - b).join() !== batch.equipment.map(x => x.refine || 0).sort((a, b) => a - b).join()) {
            throw Error('領取裝備與預覽不符');
          }
          for (const [id, n] of batch.needs) {
            if (s.inventory.filter(x => x.itemId === id).reduce((a, x) => a + x.qty, 0) < n) throw Error('材料尚未入帳');
          }

          const groups = opts.mode === 'one'
            ? fresh.map(item => ({label: refineSpecLabel(item, refinePack), items: [item]}))
            : groupRefineItems(fresh, refinePack);
          if (batch.partial) for (const item of fresh) continuingTargets.set(item.uid, refineSpecKey(item));
          let replenishNeeded = false;
          for (const group of groups) {
            const groupUids = new Set(group.items.map(x => x.uid));
            while (true) {
              check();
              const activeItems = s.inventory.filter(x => groupUids.has(x.uid) && (x.refine || 0) < opts.target)
                .sort((a, b) => (b.refine || 0) - (a.refine || 0) || a.uid - b.uid);
              if (!activeItems.length) break;
              const { anchor, conflicts } = opts.mode === 'one'
                ? {anchor: activeItems[0], conflicts: []}
                : findRefineBatchConflicts(s, activeItems, { ...opts, ...filters });
              if (conflicts.length) {
                throw Error(`原生批量會額外納入未選裝備（${group.label}）：${formatRefineConflicts(conflicts, refinePack, refineWornSet(s))}；已停止該組`);
              }
              const beforeActive = new Map(activeItems.map(x => [x.uid, x.refine || 0]));
              const { snapshot, refineTo } = await commandRaw(supplyRefineCommand(anchor, { ...opts, ...filters, scope: opts.mode || 'same' }, s));
              s = snapshot;

              let left = 0, stepBroken = 0, stepReached = 0, stepSuccess = 0;
              for (const [uid, prevPlus] of beforeActive) {
                const now = s.inventory.find(y => y.uid === uid);
                if (!now) stepBroken++;
                else {
                  const cur = now.refine || 0;
                  if (cur > prevPlus) stepSuccess += cur - prevPlus;
                  if (cur >= opts.target) stepReached++;
                  else left++;
                }
              }
              if (refineTo) {
                if (refineTo.target !== opts.target || (refineTo.itemId != null && refineTo.itemId !== opts.id) ||
                    (refineTo.pieces != null && refineTo.pieces !== beforeActive.size) ||
                    !['done','cap','material','zeny','broke','error'].includes(refineTo.stop) ||
                    ![refineTo.attempts,refineTo.success,refineTo.broken,refineTo.reached,refineTo.left]
                      .every(n => Number.isSafeInteger(n) && n >= 0) ||
                    refineTo.success + refineTo.broken > refineTo.attempts || refineTo.broken !== stepBroken ||
                    refineTo.reached !== stepReached || refineTo.left !== left) {
                  throw Error('原版精煉回報與裝備結果不符，請核對本批裝備');
                }
                totals.attempts += refineTo.attempts || 0;
                totals.success += refineTo.success ?? stepSuccess;
                totals.broken += refineTo.broken ?? stepBroken;
                totals.reached += refineTo.reached ?? stepReached;
                if (Number.isInteger(refineTo.left)) left = refineTo.left;
              } else {
                if (stepBroken) throw Error('缺少原版損壞回報，請核對本批裝備');
                totals.success += stepSuccess;
                totals.broken += stepBroken;
                totals.reached += stepReached;
              }
              for (const uid of continuingTargets.keys()) {
                const item = s.inventory.find(x => x.uid === uid);
                if (!item || (item.refine || 0) >= opts.target) continuingTargets.delete(uid);
              }
              status((opts.mode === 'one' ? '逐件精煉' : '批量精煉') + '｜' + summaryText(left));
              check();
              if (refineTo?.stop === 'error') throw Error(refineTo.reason || '精煉未完成');
              if (reachedLimit()) return;

              if (refineTo?.stop === 'cap') {
                if (stepSuccess + stepBroken === 0) throw Error('批量上限回報未確認進度，已停止');
                check();
                continue;
              }
              if (refineTo?.stop === 'material') {
                if (opts.source === 'backpack' && batch.partial && left > 0) {
                  if (!stepSuccess && !stepBroken && beforeActive.size === left) {
                    throw Error('補料後仍未確認精煉進度，已停止以免重複領取');
                  }
                  check();
                  replenishNeeded = true;
                  break;
                }
                throw Error(`材料不足（${refineTo.reason || '礦石已用完'}）`);
              }
              if (refineTo?.stop === 'zeny') throw Error(`Zeny 不足（${refineTo.reason || '費用不足'}）`);
              if (refineTo?.stop === 'broke') throw Error('裝備損壞並依規則停止');
              if (left > 0) throw Error('精煉結果不明或部分完成，請核對費用、材料與裝備資格');
              check();
              break;
            }
            if (replenishNeeded) break;
          }
        }
      }
      const selected = new Set(opts.uids);
      if (opts.keepOne) {
        for (const item of s.inventory) {
          if (!selected.has(item.uid) || item.broken) continue;
          const spec = refineSpecKey(item);
          survivingSpecs.set(item.uid, spec);
          survivorsPerSpec.set(spec, (survivorsPerSpec.get(spec) || 0) + 1);
        }
        if (survivingSpecs.size !== selected.size) throw Error('選取武器已變動，請重新確認');
      }
      const queue = [...selected].filter(uid => !isLastSurvivor(uid) && (opts.singleUid == null || opts.singleUid === uid));
      if (!queue.length) { status('已完成 · 同規格僅剩最後 1 件，已保留'); return; }
      const reserveNote = opts.keepOne ? '同規格武器一起精練，剩最後 1 件時停手。' : '';
      const smithDesc = opts.repeat
        ? `神工匠平均輪流精煉 ${queue.length} 件武器衝到 +${opts.target}`
        : `神工匠精煉 ${queue.length} 件武器（各 +1 次即停）`;
      if (!confirm(reserveNote + smithDesc + '，失敗可能損壞裝備與插卡。' + limitWarning + '繼續？')) {
        session.stop = true; status('已取消精煉'); return;
      }
      const finished = new Set();
      const restockAll = async (priorityOre = null) => {
        if (!opts.restock) return;
        let nextQueue = queue;
        if (opts.repeat && queue.length > remainingItems()) {
          const levels = new Map(s.inventory.map(item=>[item.uid,item.refine || 0]));
          nextQueue = [...queue].sort((a,b)=>(levels.get(a) ?? -1)-(levels.get(b) ?? -1));
        }
        nextQueue = nextQueue.slice(0, remainingItems());
        const missing = skillRestockNeeds(refinePack, s, nextQueue, finished, opts);
        if (!missing.size) return;
        const { storage } = await partyApiJson('/api/storage');
        s = await read();
        const plan = skillRestockPlan(refinePack, storage, s, nextQueue, finished, opts, priorityOre);
        if (plan?.picks.length) s = await command({ type: 'storageWithdraw', items: plan.picks });
      };
      await restockAll();
      while (queue.length) {
        let pickIndex = 0;
        if (opts.repeat && queue.length > 1) {
          const byUid = new Map(s.inventory.map(item => [item.uid, item]));
          let minRefine = Infinity;
          for (let i = 0; i < queue.length; i++) {
            const candidate = byUid.get(queue[i]);
            const lv = candidate ? (candidate.refine || 0) : -1;
            if (lv < minRefine) { minRefine = lv; pickIndex = i; }
          }
        }
        const [uid] = queue.splice(pickIndex, 1), item = s.inventory.find(x => x.uid === uid);
        if (finished.has(uid)) continue;
        if (!item) throw Error('背包已找不到選取的武器，請重新開啟武器清單');
        if (item.locked || item.broken || item.unidentified) throw Error('選取武器已鎖定、損壞或未鑑定，請重新確認');
        const level = item.refine || 0, ability = s.character.skills?.WS_WEAPONREFINE || 0;
        if (level >= opts.target || level >= ability) continue;
        const def = refinePack.items.get(item.itemId), ore = refineSteps(refinePack, item.itemId)[level]?.material;
        if (def?.weaponType == null || !ore) throw Error('技能或材料規則不足');
        const qty = () => s.inventory.filter(x => x.itemId === ore).reduce((n, x) => n + x.qty, 0);
        if (!qty() && opts.restock) {
          const { storage } = await partyApiJson('/api/storage'); s = await read();
          const plan = skillRestockPlan(refinePack, storage, s, [uid, ...queue].slice(0, remainingItems()), finished, opts, ore);
          if (plan?.picks.length) s = await command({ type: 'storageWithdraw', items: plan.picks });
        }
        if (!qty()) throw Error('精煉材料不足');
        const expectedSpec = refineSpecKey(item);
        const readyItem = s.inventory.find(x => x.uid === uid);
        if (!readyItem || readyItem.locked || readyItem.broken || readyItem.unidentified ||
            (readyItem.refine || 0) !== level || refineSpecKey(readyItem) !== expectedSpec) {
          throw Error('補料後武器規格或精煉值已變動，請重新確認');
        }
        const receipt = await commandRaw({ type: 'refine', uid, skill: true });
        const before = receipt.quantitiesBefore.get(ore) || 0;
        s = receipt.snapshot;
        let outcome = classifySkillRefine(s, uid, expectedSpec, level, ore, before, receipt.direct);
        for (let attempt = 0; outcome === 'unknown' && attempt < 3; attempt++) {
          check();
          await sleep(150);
          check();
          s = await read();
          outcome = classifySkillRefine(s, uid, expectedSpec, level, ore, before, false);
        }
        const result = s.inventory.find(x => x.uid === uid);
        if (outcome !== 'unknown') totals.attempts++;
        if (outcome === 'success') {
          totals.success++;
          if (result.refine >= opts.target) totals.reached++;
          else if (opts.repeat) queue.push(uid);
        } else {
          if (outcome === 'unknown') throw Error('精煉結果不明 · 未能確認指令回應、目標 UID 與材料消耗，已停止且不重送');
          finished.add(uid);
          if (outcome === 'broken') {
            totals.broken++;
            if (opts.keepOne) {
              const spec = survivingSpecs.get(uid);
              survivingSpecs.delete(uid);
              survivorsPerSpec.set(spec, survivorsPerSpec.get(spec) - 1);
              // 已達標或本輪已敲過且仍在背包的武器，也算倖存件。
              for (let i = queue.length - 1; i >= 0; i--) {
                if (isLastSurvivor(queue[i])) queue.splice(i, 1);
              }
            }
          }
        }
        check();
        if (reachedLimit()) return;
        if (outcome !== 'success' && !opts.keepGoing) throw Error('武器精煉失敗');
        status('神工匠 +' + opts.target + '｜' + summaryText(queue.length));
      }
      const lastCount = [...survivorsPerSpec.values()].filter(count => count === 1).length;
      status('已完成 · ' + (lastCount ? '保留最後武器 ' + lastCount + ' 件' : '所選武器已處理完畢') + ' · ' + summaryText());
    } catch (error) {
      session.stop = true;
      status('已停止 · '+error.message+' · '+summaryText());
      throw error;
    } finally {
      document.removeEventListener('visibilitychange', halt);
      if (typeof window !== 'undefined') window.removeEventListener('pagehide', leave);
      supplySession = null;
      if (refineProgress?.actor === actor && !session.stop) {
        const message = refineProgress.message.replace(/^背景續煉中 · /,'');
        refineProgress.message = message.startsWith('已完成') ? message : '已完成 · '+message;
      }
      if (typeof document.querySelector === 'function') syncRefineProgress();
    }
  }

  function beginSupplyRun(context, options, status) {
    if (!context || hasActiveOperation()) throw Error('其他操作進行中');
    if (!options.background) return supplyRun(context, options, status);
    // The background promise owns the work. Its completion never retains a detached panel.
    void supplyRun(context, options, null).catch(error => {
      if (typeof log === 'function') log('refine', '背景精煉已停止', error.message);
    });
  }

  function classifySkillRefine(snapshot, uid, spec, level, ore, before, direct) {
    const current = snapshot.inventory.find(item => item.uid === uid);
    const quantity = snapshot.inventory.filter(item => item.itemId === ore).reduce((sum,item) => sum + item.qty,0);
    if (current && refineSpecKey(current) !== spec) return 'unknown';
    if (current && current.refine === level + 1) return 'success';
    // A successful command's complete snapshot and consumed ore identify a destroyed UID.
    // Later generic reads cannot prove where a missing item went.
    if (!current && direct && quantity < before) return 'broken';
    if (current && (current.refine || 0) <= level && quantity < before) return 'failed';
    return 'unknown';
  }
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

  function waitForUi(check, options = {}) {
    const { root = document.body, timeout = 2400, shouldAbort = () => false } = options;
    return new Promise((resolve, reject) => {
      let observer, timer, queued = false, done = false;
      function finish(error, value) {
        done = true;
        observer?.disconnect();
        clearTimeout(timer);
        pageNet.events.removeEventListener('settled', schedule);
        pageNet.events.removeEventListener('ui-abort', schedule);
        document.removeEventListener('visibilitychange', schedule);
        if (error) reject(error);
        else resolve(value);
      }
      function inspect(expired = false) {
        if (done) return;
        try {
          if (shouldAbort() || document.hidden) throw Error('角色已變更或流程已停止');
          const result = check(expired);
          if (result || expired) finish(null, result || null);
        } catch (error) { finish(error); }
      }
      function schedule() {
        if (queued || done) return;
        queued = true;
        queueMicrotask(() => { queued = false; inspect(); });
      }
      inspect();
      if (done) return;
      try {
        if (root) {
          observer = new MutationObserver(schedule);
          observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true });
        }
        pageNet.events.addEventListener('settled', schedule);
        pageNet.events.addEventListener('ui-abort', schedule);
        document.addEventListener('visibilitychange', schedule);
        timer = setTimeout(() => inspect(true), timeout);
      } catch (error) { finish(error); }
    });
  }

  function waitForCartView(read, root, shouldAbort) {
    return waitForUi(read, { root, shouldAbort });
  }

  let cartShortcutBusy = false;
  async function putStackInCart(root, inventoryTab, cartTab, stack) {
    const cartField = () => uniqueVisible(root, 'fieldset', (field) =>
      /^手推車(?:[ (]|$)/.test(clean(field.querySelector(':scope > legend')?.textContent)));
    const actor = state.activeCharId, epoch = refineIdentityEpoch;
    const shouldAbort = () => state.activeCharId !== actor || refineIdentityEpoch !== epoch;
    const viewRoot = root === document ? document.body : root;
    let box, submitted = false;
    cartShortcutBusy = true;
    try {
      cartTab.click();
      const section = root !== document && await waitForCartView(() => uniqueVisible(root, 'nav[aria-label="設定分類"] button',
        (button) => clean(button.textContent) === '手推車'), viewRoot, shouldAbort);
      if (document.hidden || shouldAbort()) throw Error('角色已變更或流程已停止');
      if (section && section.getAttribute('aria-current') !== 'page') section.click();

      const field = await waitForCartView(cartField, viewRoot, shouldAbort);
      if (!field || document.hidden || shouldAbort()) throw Error('找不到原版手推車介面');
      const selected = () => [...field.querySelectorAll('input[type="checkbox"][aria-label^="放入 "]:checked')];
      if (selected().length) throw Error('手推車已有勾選項目，請先完成原本的操作');
      box = uniqueVisible(field, 'input[type="checkbox"][aria-label^="放入 "]',
        (input) => getReactFiber(input.closest('li'))?.key === String(stack.uid));
      const props = box && getCommittedProps(box, (p) => p.snap?.cart && Array.isArray(p.snap.inventory));
      const item = props?.snap.inventory.find((item) => item.uid === stack.uid);
      if (!box || box.disabled || item?.itemId !== stack.itemId || item.qty !== stack.qty || item.locked
          || props.snap.activity === 'dead') throw Error('目前無法將這疊物品放入手推車');

      box.click();
      const submit = await waitForCartView(() => field.isConnected && selected().length === 1 && selected()[0] === box
        && (stack.qty === 1 || Number(box.closest('li')?.querySelector('input[type="number"]')?.value) === stack.qty)
        && uniqueVisible(field, 'button', (button) => !button.disabled && /^放入\s+1\s+項$/.test(clean(button.textContent))), field, shouldAbort);
      if (!submit?.isConnected || submit.disabled || document.hidden || shouldAbort()) throw Error('找不到原版「放入 1 項」按鈕');
      submitted = true;
      submit.click();
      // Return only after the backpack stack disappeared. The native cart shows errors.
      const moved = await waitForCartView(() => field.isConnected && !box.isConnected, viewRoot, shouldAbort);
      if (moved && !document.hidden && !shouldAbort() && inventoryTab.isConnected && visible(inventoryTab)) inventoryTab.click();
    } catch (error) {
      if (!submitted && !document.hidden && !shouldAbort() && box?.isConnected && box.checked && !box.disabled) box.click();
      if (!submitted && !document.hidden && !shouldAbort() && inventoryTab.isConnected && visible(inventoryTab) && cartField()) inventoryTab.click();
      alert(error.message);
    } finally {
      cartShortcutBusy = false;
    }
  }

  document.addEventListener('click', (event) => {
    if (state.cartShortcut === false || event.button !== 0 || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
    const target = event.target;
    if (!(target instanceof Element) || target.closest('[data-roi-equip]')) return;
    const modern = target.closest('[role="listbox"][aria-label="道具"] [role="option"], [role="group"][aria-label="道具"] button[aria-selected]');
    const tabPanel = modern?.closest('[role="tabpanel"][aria-label="道具"]');
    const classic = target.closest('table.xp-table tbody tr');
    const backpack = !modern && classic ? readFiberForUi(() => readBackpackContext()) : null;
    const row = backpack?.rows.find((entry) => entry.row === classic && target.closest('button') === classic.querySelector('td button'));
    if ((!tabPanel || !modern) && !row) return;
    const uid = Number(getReactFiber(modern)?.key);
    const itemList = modern && readFiberForUi(() => getCommittedProps(modern, (props) =>
      props.label === '道具' && Array.isArray(props.items)));
    const stack = row?.st ?? itemList?.items.find((entry) => entry.st?.uid === uid)?.st;
    if (!stack) return;

    const root = tabPanel?.parentElement ?? document;
    const buttons = tabPanel ? '[role="tablist"][aria-label="背包"] button[role="tab"]' : '.xp-menu-item';
    const cartTab = uniqueVisible(root, buttons, (button) => clean(button.textContent) === (tabPanel ? '手推車與攤位' : '攤位'));
    const inventoryTab = uniqueVisible(root, buttons, (button) => clean(button.textContent) === (tabPanel ? '道具' : '背包'));
    if (!cartTab || !inventoryTab || cartTab.disabled || stack.locked
        || (backpack && (!backpack.s.cart || backpack.s.vend || Object.values(backpack.s.equipment ?? {}).includes(stack.uid)))) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    if (!supplySession && !cartShortcutBusy) void putStackInCart(root, inventoryTab, cartTab, stack);
  }, true);
  // 只記完整全市場掃描的同規格最低掛牌價。歷史不得參與出售保護、購買核對或補足局部掃描。
  function createMarketHistory() {
    const key = 'roi-market-price-history-v1';
    const keepMs = 7 * 86400000, repeatMs = 6 * 3600000;
    const maxSpecs = 2000, maxPoints = 32, maxChars = 512 * 1024;
    let cache = null, memoryOnly = false;
    const validKey = k => typeof k === 'string' && k.length <= 512 && /^[1-9]\d*\|\[/.test(k);
    const fresh = (p, now) => Array.isArray(p) && p.length === 2 &&
      Number.isSafeInteger(p[0]) && p[0] > now - keepMs && p[0] <= now &&
      Number.isSafeInteger(p[1]) && p[1] > 0;
    function load(now) {
      if (cache) return cache;
      cache = new Map();
      let raw;
      try { raw = localStorage.getItem(key); }
      catch { memoryOnly = true; return cache; }
      if (!raw || raw.length > maxChars) return cache;
      let rows;
      try { rows = JSON.parse(raw); } catch { return cache; }
      if (!Array.isArray(rows) || rows.length > maxSpecs) return cache;
      for (const entry of rows) {
        if (!Array.isArray(entry) || !validKey(entry[0]) || !Array.isArray(entry[1]) || entry[1].length > maxPoints) continue;
        const points = entry[1].filter(p => fresh(p,now));
        if (points.length && points.every((p,i)=>!i || p[0]>=points[i-1][0])) cache.set(entry[0],points);
      }
      return cache;
    }
    function record(rows, now, favorites) {
      const data = load(now), current = new Map();
      for (const row of rows) {
        const k = row.specKey;
        if (validKey(k) && Number.isSafeInteger(row.price) && row.price > 0 && row.price < (current.get(k) ?? Infinity)) {
          current.set(k,row.price);
        }
      }
      let changed = false;
      for (const [k,points] of data) {
        if (points[0][0] > now - keepMs && points.at(-1)[0] <= now) continue;
        const kept = points.filter(p=>fresh(p,now));
        if (kept.length) data.set(k,kept); else data.delete(k);
        changed = true;
      }
      const favorite = k => favorites.has(Number(k.slice(0,k.indexOf('|'))));
      // 先保留在售收藏與既有規格，超大市場不因分頁順序變動反覆汰換歷史。
      let entries = [...current];
      if (entries.length > maxSpecs) {
        entries.sort(([a],[b])=>Number(favorite(b))-Number(favorite(a)) || Number(data.has(b))-Number(data.has(a)));
        entries.length = maxSpecs;
      }
      for (const [k,price] of entries) {
        const points = data.get(k) || [], last = points.at(-1);
        if (last && last[1] === price && now-last[0] < repeatMs) continue;
        points.push([now,price]);
        if (points.length > maxPoints) points.shift();
        data.set(k,points);
        changed = true;
      }
      if (!changed) return;
      const sorted = [...data].sort(([a,p],[b,q])=>Number(favorite(b))-Number(favorite(a)) ||
        Number(current.has(b))-Number(current.has(a)) || q.at(-1)[0]-p.at(-1)[0]);
      const keep = new Map(), chunks = [];
      let chars = 2;
      for (const entry of sorted) {
        if (keep.size === maxSpecs) break;
        const json = JSON.stringify(entry);
        if (chars+json.length+1 > maxChars) continue;
        chunks.push(json); chars+=json.length+1;
        keep.set(entry[0],entry[1]);
      }
      cache = keep;
      if (!memoryOnly) {
        try { localStorage.setItem(key,'[' + chunks.join(',') + ']'); }
        catch { memoryOnly = true; }
      }
    }
    return {
      record, key, get memoryOnly(){return memoryOnly;},
      get(k,now=Date.now()){return (load(now).get(k)||[]).filter(p=>fresh(p,now));},
      invalidate(){if (!memoryOnly) cache = null;},
      clear(){cache = new Map();localStorage.removeItem(key);memoryOnly = false;}
    };
  }

  const marketHistory = createMarketHistory();
  let openMarketHistory = null, marketHistoryView = '';
  function renderMarketHistory() {
    const box = mktPanel.querySelector('#roi-mkt-history');
    if (!openMarketHistory || !state.marketHistory) {
      openMarketHistory = null;
      marketHistoryView = '';
      if (!box.hidden) { box.hidden = true; box.replaceChildren(); }
      return;
    }
    const {specKey,name} = openMarketHistory;
    const points = marketHistory.get(specKey);
    const signature = JSON.stringify([specKey,name,points,marketHistory.memoryOnly]);
    if (signature === marketHistoryView && !box.hidden) return;
    marketHistoryView = signature;
    const title = element('div',null,'display:flex;align-items:center;gap:6px;flex-wrap:wrap');
    title.append(element('b',name+' · 同規格最低掛牌價','flex:1;min-width:110px;overflow-wrap:anywhere'));
    const close = element('button','關閉');
    close.className = 'roi-btn roi-btn-sm'; close.type='button';
    close.onclick=()=>{openMarketHistory=null;renderMarketHistory();};
    title.append(close);
    box.hidden=false;
    box.replaceChildren(title);
    if (!points.length) {
      box.append(element('div','尚無歷史。完成全市場掃描後才會記錄，同城與關鍵字查詢不列入。'));
      return;
    }
    const prices = points.map(p=>p[1]), lo = Math.min(...prices), hi = Math.max(...prices);
    const recent = prices.at(-1), previous = prices.reverse().find(p=>p!==recent);
    const diff = previous == null ? '' : ' · 較前價 '+(recent>previous?'↑':'↓')+Math.abs(recent-previous).toLocaleString()+' Z';
    box.append(element('div','最近 '+recent.toLocaleString()+' Z'+diff+' · 低 '+lo.toLocaleString()+' / 高 '+hi.toLocaleString()+' Z'));
    const list = element('ol',null,'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,205px),1fr));gap:3px 9px;max-height:125px;overflow:auto;list-style:none;margin:5px 0;padding:0');
    const stamp = new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
    for (const [at,price] of points.reverse()) {
      const row = element('li',null,'display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px;padding:3px 6px;border-radius:3px;font-variant-numeric:tabular-nums');
      const percent = hi === lo ? 100 : Math.round(100*(price-lo)/(hi-lo));
      row.style.background = 'linear-gradient(to right,var(--roi-info-soft) '+percent+'%,transparent '+percent+'%)';
      row.append(element('small',stamp.format(at)),element('b',price.toLocaleString()+' Z'));
      list.append(row);
    }
    box.append(list,element('small','台北時間 · 近 7 天最多 32 筆，改價即記，同價每 6 小時記一次。掛牌價不代表成交價。'+
      (marketHistory.memoryOnly?' 儲存空間不足或受限，僅保留於本頁。':'')));
  }

  let mktView = true;
  let marketSessionHost = null;
  let mktListings = [], mktCrossMap = new Map(), mktPrevPrices = new Map(), mktKeyMap = new Map();
  let mktFavs = new Set(readValidatedSetting('roi-favorites-v1', validateFavorites, []));
  const mktPanel = document.createElement('fieldset');
  mktPanel.className = 'xp-group'; mktPanel.dataset.roiMarketBrowser = ''; mktPanel.style.cssText = 'grid-column:1/-1;min-width:0;'; mktPanel.hidden = true;
  if (!document.querySelector('style[data-roi-market-style]')) {
    const mktStyle = document.createElement('style');
    mktStyle.dataset.roiMarketStyle = '';
    mktStyle.textContent = `
      #roi-mkt-rows { container:roi-prices / inline-size; }
      .roi-mkt-head, .roi-mkt-row { display:grid; grid-template-columns:minmax(0,1fr) 205px 66px 140px; gap:6px; padding:6px 10px; align-items:center; font-size:12px; }
      .roi-mkt-head { position:sticky; top:0; z-index:1; background:var(--roi-panel); border-bottom:1px solid var(--roi-edge); color:var(--roi-muted); font-size:11px; font-weight:700; }
      .roi-mkt-row { border-bottom:1px solid var(--roi-divider); }
      .roi-mkt-row > :nth-child(2), .roi-mkt-row > :nth-child(3) { font-variant-numeric:tabular-nums; }
      .roi-mkt-row > :nth-child(2) { display:flex; align-items:center; justify-content:flex-end; flex-wrap:wrap; gap:3px 0; min-width:0; }
      @container roi-prices (max-width:680px) {
        .roi-mkt-head { display:none; }
        .roi-mkt-row { grid-template-columns:minmax(0,1fr) minmax(0,205px); row-gap:4px; }
        .roi-mkt-row > :nth-child(1) { grid-column:1; }
        .roi-mkt-row > :nth-child(2) { grid-column:2; grid-row:1; }
        .roi-mkt-row > :nth-child(3) { grid-column:2; grid-row:2; font-size:11px; color:var(--roi-muted); }
        .roi-mkt-row > :nth-child(4) { grid-column:1; grid-row:2; font-size:11px; }
      }
      @container roi-prices (max-width:400px) {
        .roi-mkt-row { grid-template-columns:1fr auto; }
        .roi-mkt-row > :nth-child(1) { grid-column:1 / -1; }
        .roi-mkt-row > :nth-child(2) { grid-column:1; grid-row:2; justify-content:flex-start; }
        .roi-mkt-row > :nth-child(4) { grid-column:1 / -1; grid-row:3; }
      }
      #roi-mkt-tabs [aria-pressed="true"] { background:var(--roi-selected); border-color:var(--roi-frame); color:var(--roi-title-text); font-weight:700; }
      fieldset[data-roi-vending-search] { order:-2;grid-column:1 / -1; }
      [data-roi-market-browser] { order:-1; }
      #roi-mkt-history { margin:6px 0; padding:8px; border:1px solid var(--roi-edge); border-radius:var(--roi-radius-sm); background:var(--roi-panel); font-size:12px; line-height:1.55; }
      #roi-mkt-history[hidden] { display:none; }
      [data-roi-search-buy] > input[type=number], [data-roi-search-buy] > button:not([data-roi-buy]) { display:none !important; }
      .roi-market-help { margin:4px 0 10px;color:var(--roi-muted);font-size:12px; }
      .roi-market-tools { display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:8px; }
      #roi-mkt-q { flex:1 1 13em;min-width:0; }
      [data-roi-browse-switch] { display:inline-flex;flex-wrap:wrap;gap:4px;margin-inline-start:6px; }
      [data-roi-browse-switch] [aria-pressed="true"] { font-weight:bold;background:var(--roi-selected);border-color:var(--roi-frame); }
      .roi-flash-highlight { outline:2px solid var(--roi-warning) !important; background:var(--roi-warn-soft) !important; }
    `;
    (document.head || document.documentElement).append(mktStyle);
  }

  const upperFoldBtn = document.createElement('button');
  upperFoldBtn.type = 'button'; upperFoldBtn.className = 'xp-btn small'; upperFoldBtn.dataset.roiUpperFold = ''; upperFoldBtn.style.marginLeft = '8px';
  upperFoldBtn.onclick = () => { state.mktUpperFold = !state.mktUpperFold; savePrefs(); syncMktMount(); };

  const tooltip = document.createElement('div');
  tooltip.id = 'roi-item-hover-tooltip';
  tooltip.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;display:none;width:320px;box-sizing:border-box;max-width:calc(100vw - 12px);max-height:calc(100vh - 12px);overflow:auto;overscroll-behavior:contain;overflow-wrap:anywhere;background:var(--roi-surface);color:var(--roi-text);border:1px solid var(--roi-frame);border-radius:var(--roi-radius);padding:11px 13px;box-shadow:0 12px 28px var(--roi-shadow);font-size:12px;line-height:1.45;contain:layout style;will-change:transform;';
  document.body.appendChild(tooltip);
  let hoverPoint = null;
  let tooltipVisible = false;
  let tooltipSize = null;
  let tooltipScrollable = false;
  let isScrollingPage = false;
  let scrollIdleTimer = null;
  let hoverRafId = 0;
  let pendingHoverEvent = null;

  function hideTooltip() {
    if (!tooltipVisible) return;
    tooltipVisible = false;
    tooltip.style.display = 'none';
    lastHoveredTarget = null;
  }

  function positionTooltip(recalcSize = false) {
    if (!hoverPoint || !tooltipVisible) return;
    if (recalcSize || !tooltipSize) {
      const rect = tooltip.getBoundingClientRect();
      tooltipSize = { width: rect.width, height: rect.height };
      tooltipScrollable = tooltip.scrollHeight > tooltip.clientHeight + 1;
      tooltip.style.pointerEvents = tooltipScrollable ? 'auto' : 'none';
    }
    const { x, y } = hoverPoint;
    const { width, height } = tooltipSize;
    const edge = 6;
    const place = (point, size, space) => {
      const after = point + 12;
      const preferred = after + size <= space - edge ? after : point - 12 - size;
      return Math.max(edge, Math.min(space - edge - size, preferred));
    };
    const left = Math.round(place(x, width, innerWidth));
    const top = Math.round(place(y, height, innerHeight));
    tooltip.style.transform = `translate3d(${left}px,${top}px,0)`;
  }

  function showTooltip(e) {
    hoverPoint = { x: e.clientX, y: e.clientY };
    if (!tooltipVisible) {
      tooltipVisible = true;
      tooltip.style.display = 'block';
    }
    if (tooltipScrollable) tooltip.scrollTop = 0;
    positionTooltip(true);
  }

  window.addEventListener('resize', () => {
    tooltipSize = null;
    positionTooltip(true);
  }, { passive: true });
  window.addEventListener('scroll', (e) => {
    if (tooltip.contains(e.target instanceof Node ? e.target : null)) return;
    isScrollingPage = true;
    clearTimeout(scrollIdleTimer);
    scrollIdleTimer = setTimeout(() => { isScrollingPage = false; }, 110);
    if (hoverRafId) { cancelAnimationFrame(hoverRafId); hoverRafId = 0; pendingHoverEvent = null; }
    hideTooltip();
  }, { capture: true, passive: true });

  const CAT_TABS = { all: '全部', card: '🃏 卡片', weapon: '🗡️ 武器', armor: '🛡️ 防具/飾品', consumable: '🧪 消耗品', material: '🪨 材料' };

  const descLinesCache = new Map();
  function formatItemDescLines(rawDesc, currentRefine = 0) {
    if (!rawDesc) return [];
    const cacheKey = `${currentRefine}|${Array.isArray(rawDesc) ? rawDesc.join('\n') : rawDesc}`;
    const cached = descLinesCache.get(cacheKey);
    if (cached) return cached;
    const chunks = Array.isArray(rawDesc)
      ? rawDesc.map((x) => clean(x))
      : String(rawDesc).split(/\r?\n|\s*｜\s*/).map((x) => clean(x));
    const lines = [];
    for (const chunk of chunks) {
      if (!chunk) continue;
      const parts = chunk.split(/(?=精煉\s*\+\s*\d+\s*[:：])/).map((s) => s.trim()).filter(Boolean);
      for (const part of parts) {
        const metaMatch = part.match(/^([^:：]+?,(?:武器等級|防禦力?|攻擊力?)[^:：]*?)(?:\s+((?:STR|AGI|VIT|INT|DEX|LUK|ATK|MATK|DEF|MDEF|HIT|FLEE|CRI|ASPD|HP|SP|MaxHP|MaxSP|精煉|對|受到|物理|魔法|技能|攻擊|施法|詠唱|移動|無視|不會|可使用|裝備).*))?$/i);
        if (metaMatch && !/^精煉\s*\+/.test(part)) {
          const baseSpec = metaMatch[1].split(',').map((s) => s.trim()).filter(Boolean).join(' ｜ ');
          if (baseSpec) lines.push({ text: baseSpec, type: 'meta' });
          if (metaMatch[2]) {
            const subEffects = metaMatch[2].split(/(?=(?:STR|AGI|VIT|INT|DEX|LUK|MaxHP|MaxSP|ATK|MATK|DEF|MDEF|HIT|FLEE|CRI|ASPD)\s*[+-]\s*\d+%?)/g).map((s) => s.trim()).filter(Boolean);
            for (const eff of subEffects) lines.push({ text: eff, type: 'effect' });
          }
          continue;
        }
        const refMatch = part.match(/^精煉\s*\+\s*(\d+)\s*[:：]\s*(.+)$/);
        if (refMatch) {
          const lvl = Number(refMatch[1]);
          const body = refMatch[2].trim();
          lines.push({
            text: `精煉 +${lvl}：${body}`,
            type: 'refine',
            refineLv: lvl,
            active: currentRefine > 0 && currentRefine >= lvl
          });
          continue;
        }
        lines.push({ text: part, type: 'effect' });
      }
    }
    if (descLinesCache.size > 600) descLinesCache.clear();
    descLinesCache.set(cacheKey, lines);
    return lines;
  }

  function renderDescBlock(container, rawDesc, currentRefine = 0, baseColor = 'var(--roi-text)', fontSize = '11px') {
    const items = formatItemDescLines(rawDesc, currentRefine);
    if (!items.length) return;
    const list = element('div', null, `display:flex;flex-direction:column;gap:3px;font-size:${fontSize};line-height:1.45;`);
    for (const item of items) {
      if (item.type === 'meta') {
        const metaEl = element('div', `📋 ${item.text}`, 'color:var(--roi-info);font-size:10.5px;padding-bottom:3px;margin-bottom:1px;border-bottom:1px dashed var(--roi-divider);');
        list.append(metaEl);
      } else if (item.type === 'refine') {
        const isCur = currentRefine > 0 && currentRefine === item.refineLv;
        const row = element(
          'div',
          `${isCur ? '▶ ' : '• '}${item.text}`,
          isCur
            ? 'color:var(--roi-warning);font-weight:bold;background:var(--roi-warn-soft);padding:2px 6px;border-radius:4px;border-left:2px solid var(--roi-warning);'
            : item.active
              ? 'color:var(--roi-success);padding-left:4px;'
              : 'color:var(--roi-muted);padding-left:4px;'
        );
        list.append(row);
      } else {
        list.append(element('div', `• ${item.text}`, `color:${baseColor};padding-left:2px;`));
      }
    }
    container.append(list);
  }

  function resolveItemMeta(numId) {
    const dbInfo = ITEM_DETAIL_DB.get(numId) || {};
    const packItem = PACK_ITEMS_MAP?.get(numId);
    if (!packItem) return dbInfo;
    const rawDesc = packItem.description ?? packItem.effect ?? packItem.desc ?? '';
    const descText = Array.isArray(rawDesc) ? rawDesc.map(clean).filter(Boolean).join('\n') : clean(rawDesc);
    const slotCount = Array.isArray(packItem.slots)
      ? (typeof packItem.cardSlots === 'number' ? packItem.cardSlots : undefined)
      : (typeof packItem.slots === 'number' ? packItem.slots : packItem.cardSlots);
    return {
      name: dbInfo.name || (packItem.name ? clean(packItem.name) : undefined),
      atk: dbInfo.atk ?? (packItem.atk != null ? Number(packItem.atk) : undefined),
      matk: dbInfo.matk ?? (packItem.matk != null ? Number(packItem.matk) : undefined),
      def: dbInfo.def ?? (packItem.def != null ? Number(packItem.def) : undefined),
      mdef: dbInfo.mdef ?? (packItem.mdef != null ? Number(packItem.mdef) : undefined),
      wLv: dbInfo.wLv ?? (packItem.weaponLevel != null ? Number(packItem.weaponLevel) : undefined),
      weight: dbInfo.weight ?? (packItem.weight != null ? Number(packItem.weight) : undefined),
      reqLv: dbInfo.reqLv ?? (packItem.equipLevel ?? packItem.requiredLevel),
      cardSlots: slotCount,
      desc: descText || (!isPollutedDesc(dbInfo.desc) ? dbInfo.desc : undefined)
    };
  }

  function populateRichTooltip(data) {
    ensurePackItemsLoaded();
    const numId = Number(data.id);
    const { cat, sub } = classifyItem(numId, data.base || '');
    const dbInfo = resolveItemMeta(numId);
    const slots = data.slots ?? dbInfo.cardSlots ?? SLOTS_MAP.get(numId) ?? 0;
    const cards = (data.cards || []).filter(Boolean);
    const nodes = [];

    const hasCards = cards.length > 0;
    const isRefined = (data.refine || 0) > 0;
    tooltip.style.borderColor = hasCards ? 'var(--roi-warning)' : isRefined ? 'var(--roi-info)' : 'var(--roi-frame)';
    const header = element('div', null, 'display:flex;align-items:center;gap:9px;border-bottom:1px solid var(--roi-divider);padding-bottom:8px;margin-bottom:8px;');
    const iconWrap = element('div', null, `position:relative;width:34px;height:34px;display:flex;align-items:center;justify-content:center;background:var(--roi-panel);border-radius:8px;border:1px solid ${hasCards ? 'var(--roi-warning)' : isRefined ? 'var(--roi-info)' : 'var(--roi-edge-soft)'};flex-shrink:0;`);
    const icon = element('img', null, 'width:26px;height:26px;object-fit:contain;');
    icon.src = `/client/item/${numId}.png`;
    iconWrap.append(icon);
    const titleBox = element('div', null, 'min-width:0;flex:1;');
    const titleLine = element('div', data.name || data.base || dbInfo.name || `道具 #${numId}`, `font-weight:bold;font-size:13.5px;color:${hasCards ? 'var(--roi-warning)' : isRefined ? 'var(--roi-info)' : 'var(--roi-text)'};line-height:1.3;`);
    titleLine.append(element('small', ` #${numId}`, 'color:var(--roi-muted);font-weight:normal;'));
    const subLine = element('div', null, 'display:flex;flex-wrap:wrap;align-items:center;gap:4px;font-size:11px;color:var(--roi-muted);margin-top:2px;');
    const typePill = element('span', SUB_LABELS[sub] || CAT_TABS[cat] || cat, 'background:var(--roi-warn-soft);color:var(--roi-warning);border:1px solid color-mix(in srgb,var(--roi-warning) 40%,var(--roi-edge));padding:0 5px;border-radius:4px;font-weight:bold;');
    subLine.append(typePill);
    const wLv = dbInfo.wLv || (cat === 'weapon' ? WLV_MAP.get(numId) : null);
    if (wLv) subLine.append(element('span', `Lv.${wLv}武器`, 'color:var(--roi-text);'));
    if (dbInfo.reqLv) subLine.append(element('span', `需求Lv.${dbInfo.reqLv}`, 'color:var(--roi-muted);'));
    if (dbInfo.weight != null) subLine.append(element('span', `重量 ${dbInfo.weight}`, 'color:var(--roi-muted);'));
    titleBox.append(titleLine, subLine);
    header.append(iconWrap, titleBox);
    nodes.push(header);

    if (dbInfo.atk || dbInfo.matk || dbInfo.def || dbInfo.mdef || dbInfo.desc || data.rawSpecText) {
      const statBox = element('div', null, 'background:var(--roi-panel);padding:7px 9px;border-radius:7px;margin-bottom:7px;border:1px solid var(--roi-edge-soft);font-size:11.5px;');
      const statParts = [
        dbInfo.atk ? `⚔️ ATK ${dbInfo.atk}` : '',
        dbInfo.matk ? `🔮 MATK ${dbInfo.matk}` : '',
        dbInfo.def ? `🛡️ DEF ${dbInfo.def}` : '',
        dbInfo.mdef ? `✨ MDEF ${dbInfo.mdef}` : ''
      ].filter(Boolean);
      if (statParts.length) statBox.append(element('div', statParts.join(' ｜ '), 'color:var(--roi-text);font-weight:bold;margin-bottom:5px;'));
      if (dbInfo.desc) renderDescBlock(statBox, dbInfo.desc, Number(data.refine) || 0, 'var(--roi-text)', '11px');
      if (data.rawSpecText) statBox.append(element('div', `✨ ${data.rawSpecText}`, 'color:var(--roi-success);font-size:11px;margin-top:4px;padding-top:3px;border-top:1px dashed var(--roi-divider);'));
      nodes.push(statBox);
    }

    const maxSlots = Math.max(slots, cards.length);
    if (maxSlots > 0 && data.cardsKnown === false) {
      nodes.push(element('div', `💎 插槽 ${maxSlots} 洞（目前清單未提供插卡明細）`, 'font-size:11px;color:var(--roi-info);margin-bottom:6px;'));
    }
    if (maxSlots > 0 && data.cardsKnown !== false) {
      const cardBox = element('div', null, 'background:var(--roi-panel);padding:7px 9px;border-radius:7px;border:1px solid color-mix(in srgb,var(--roi-warning) 40%,var(--roi-edge));margin-bottom:7px;');
      const cardHeader = element('div', null, 'display:flex;justify-content:space-between;align-items:center;font-size:11px;color:var(--roi-warning);margin-bottom:5px;font-weight:bold;');
      cardHeader.append(
        element('span', `💎 卡片插槽 (${cards.length} / ${maxSlots})`),
        element('span', cards.length ? '已插卡強化' : '尚未插卡', `font-size:10px;padding:1px 5px;border-radius:4px;background:${cards.length ? 'var(--roi-warn-soft)' : 'var(--roi-inset)'};color:${cards.length ? 'var(--roi-warning)' : 'var(--roi-muted)'};`)
      );
      cardBox.append(cardHeader);
      for (let idx = 0; idx < maxSlots; idx++) {
        const cid = cards[idx];
        if (cid) {
          const cInfo = resolveItemMeta(cid);
          const cName = cInfo.name || ITEM_NAME_CACHE.get(cid) || `卡片 #${cid}`;
          const cRow = element('div', null, `display:flex;align-items:flex-start;gap:6px;padding:4px 0;${idx ? 'border-top:1px dashed var(--roi-divider);' : ''}`);
          const cIcon = element('img', null, 'width:18px;height:18px;object-fit:contain;margin-top:1px;flex-shrink:0;');
          cIcon.src = `/client/item/${cid}.png`;
          const cDetail = element('div', null, 'flex:1;min-width:0;');
          const cTitle = element('div', cName, 'font-weight:bold;color:var(--roi-warning);font-size:11.5px;');
          cDetail.append(cTitle);
          if (cInfo.desc) {
            const cDescWrap = element('div', null, 'margin-top:2px;');
            renderDescBlock(cDescWrap, cInfo.desc, 0, 'var(--roi-success)', '10.5px');
            cDetail.append(cDescWrap);
          } else {
            cDetail.append(element('div', '（卡片效果說明尚未載入）', 'color:var(--roi-muted);font-size:10px;margin-top:1px;'));
          }
          cRow.append(cIcon, cDetail);
          cardBox.append(cRow);
        } else {
          const emptyRow = element('div', null, `display:flex;align-items:center;gap:6px;padding:3px 0;color:var(--roi-muted);font-size:11px;${idx ? 'border-top:1px dashed var(--roi-divider);' : ''}`);
          emptyRow.append(element('span', '◇', 'color:var(--roi-muted);'), element('span', `空插槽 [${idx + 1}]（未插卡）`));
          cardBox.append(emptyRow);
        }
      }
      nodes.push(cardBox);
    }

    if (data.price) {
      const foot = element('div', null, 'display:flex;justify-content:space-between;align-items:center;gap:8px;padding-top:6px;border-top:1px solid var(--roi-divider);font-size:11px;color:var(--roi-muted);');
      const sellerText = `🏪 ${data.seller || '露天攤位'}${data.city ? ` (${TOWN_NAMES[data.city] || data.city})` : ''}`;
      const priceText = data.qty && data.qty > 1
        ? `單價 ${data.price.toLocaleString()} Z × ${data.qty} = ${(data.price * data.qty).toLocaleString()} Z`
        : `售價 ${data.price.toLocaleString()} Z`;
      foot.append(
        element('span', sellerText, 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'),
        element('b', priceText, 'color:var(--roi-success);white-space:nowrap;')
      );
      nodes.push(foot);
    }

    tooltip.replaceChildren(...nodes);
  }

  mktPanel.innerHTML = `
    <legend class="legend" id="roi-mkt-leg">露天市集 </legend>
    <p class="roi-market-help">要使用遊戲原本的攤位頁，請點上方「原生攤位」。</p>
    <div class="roi-market-tools">
      <input type="search" id="roi-mkt-q" class="roi-input" aria-label="篩選已載入的商品或插卡" placeholder="搜尋商品或插卡名稱">
      <select id="roi-mkt-sort" class="roi-select" aria-label="商品排序"><option value="asc">價格低到高</option><option value="desc">價格高到低</option><option value="name">名稱</option></select>
      <label class="roi-chip"><input type="checkbox" id="roi-mkt-all"> 全市場（每輪完成 15 秒後更新）</label>
      <label class="roi-chip"><input type="checkbox" id="roi-mkt-min" checked> 同規格最低</label>
      <label class="roi-chip"><input type="checkbox" id="roi-mkt-favorites"> 只看收藏</label>
      <label class="roi-chip" title="比較兩輪完整全市場掃描，顯示新增、改價與庫存變動"><input type="checkbox" id="roi-mkt-delta" disabled> 只看變動</label>
    </div>
    <div role="group" aria-label="商品分區" id="roi-mkt-tabs" style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px;"></div>
    <label id="roi-mkt-sub-wrap" style="display:inline-flex;align-items:center;gap:6px;margin-bottom:6px;font-size:12px;" hidden>細分類 <select id="roi-mkt-sub" class="roi-select"></select></label>
    <div id="roi-mkt-scan-status"></div>
    <div id="roi-mkt-history" hidden role="region" aria-label="同規格價格歷史"></div>
    <div id="roi-mkt-status" class="roi-status" data-tone="info" style="margin-bottom:6px;">目前城鎮攤位快照｜指到裝備可看精煉加成與插卡詳情，點 🔍 可切回原生購買</div>
    <div id="roi-mkt-rows" style="max-height:60vh;overflow:auto;border:1px solid var(--roi-edge);border-radius:var(--roi-radius-sm);background:var(--roi-surface);color:var(--roi-text);"></div>
  `;

  const mktRowsBox = mktPanel.querySelector('#roi-mkt-rows');
  const marketTabs = mktPanel.querySelector('#roi-mkt-tabs');
  const marketSub = mktPanel.querySelector('#roi-mkt-sub');
  const marketQuery = mktPanel.querySelector('#roi-mkt-q');
  const marketSort = mktPanel.querySelector('#roi-mkt-sort');
  const marketCollator = new Intl.Collator('zh-Hant');
  let marketCategory = 'all';
  for (const [id, label] of Object.entries(CAT_TABS)) {
    const button = element('button', label);
    button.type = 'button';
    button.className = 'roi-chip';
    button.dataset.cid = id;
    button.onclick = () => {
      marketCategory = id;
      marketSub.value = 'all';
      renderMkt();
    };
    marketTabs.append(button);
  }
  marketQuery.oninput = renderMkt;
  marketSort.onchange = marketSub.onchange = renderMkt;
  for (const checkbox of mktPanel.querySelectorAll('input[type="checkbox"]')) checkbox.onchange = renderMkt;

  const allMarket = mktPanel.querySelector('#roi-mkt-all');
  const deltaMarket = mktPanel.querySelector('#roi-mkt-delta');
  window.addEventListener('storage', event => {
    if (event.key !== marketHistory.key && event.key !== null) return;
    marketHistory.invalidate();
    if (openMarketHistory && !mktPanel.hidden) renderMarketHistory();
  });
  const scanStatus = mktPanel.querySelector('#roi-mkt-scan-status');
  let marketSnapshot = null, scanController = null, scanTimer = 0, scanRetryAt = 0;
  let lastScanComplete = false, marketHasDelta = false;
  let scanOfferCache = new Map();
  let marketPage = 0, marketFilterKey = '';
  const scanVisible = () => allMarket.checked && !document.hidden && mktPanel.isConnected && !mktPanel.hidden;

  function stopMarketScan() {
    clearTimeout(scanTimer);
    scanTimer = 0;
    scanController?.abort();
    scanController = null;
  }

  function scheduleMarketScan(delay = 0) {
    if (!scanVisible() || scanController || scanTimer) return;
    scanTimer = setTimeout(() => {
      scanTimer = 0;
      if (scanVisible()) void scanMarket();
    }, Math.max(delay, scanRetryAt - Date.now()));
  }

  // 伺服器回傳整頁。每輪仍依權威清單移除已下架商品，只重新解析有變動的掛牌。
  function diffMarketOffers(offers, seen, complete) {
    const next = new Map(), cache = new Map();
    const compare = complete && lastScanComplete;
    let added = 0, repriced = 0, restocked = 0;
    for (const [key, shop] of offers) {
      const item = shop.items[0];
      const stamp = JSON.stringify([shop.mapId, shop.vendorName, item, listingSlots(item),
        item.cards?.map(id => ITEM_NAME_CACHE.get(id))]);
      const old = scanOfferCache.get(key);
      let row;
      if (old?.stamp === stamp && !old.row.changeTag) {
        row = old.row;
      } else {
        row = old?.stamp === stamp ? {...old.row} : parseShopData([shop], '', null, seen, 'scan')[0];
        const prev = compare && marketSnapshot.get(row.key);
        const tags = [];
        if (compare && !prev) { added++; tags.push('新增'); }
        if (prev && prev.price !== row.price) { repriced++; tags.push('原 ' + prev.price.toLocaleString()); }
        if (prev && prev.qty !== row.qty) { restocked++; tags.push('原剩 ' + prev.qty); }
        row.changeTag = tags.length ? ' (' + tags.join('、') + ')' : '';
      }
      cache.set(key,{stamp,row});
      next.set(row.key,row);
    }
    const removed = compare ? marketSnapshot.size - next.size + added : 0;
    const changes = compare ? ' · 新增 ' + added + '、下架 ' + removed + '、改價 ' + repriced + '、庫存變動 ' + restocked : '';
    return {cache,next,compare,changes};
  }

  let marketReadAfter = 0;
  async function readMarketPage(params, signal) {
    if (Date.now() < scanRetryAt) throw Error('官方查詢冷卻中');
    const response = await pollFetch('/api/vending?' + new URLSearchParams(params), {
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]), cache:'no-store', credentials:'same-origin'
    });
    const retry = response.headers?.get('Retry-After');
    if (response.status === 429 || retry) {
      const ms = retry && /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now();
      scanRetryAt = Math.max(scanRetryAt, Date.now() + (Number.isFinite(ms) ? Math.max(1000,ms) : 60000));
    }
    if (!response.ok) throw Error('HTTP ' + response.status);
    const page = await response.json();
    // 背景查詢串行。伺服器提供剩餘額度與重設秒數時，均攤可用額度。
    const remaining = response.headers?.get('RateLimit-Remaining');
    const reset = response.headers?.get('RateLimit-Reset');
    const gap = remaining != null && reset != null && /^\d+$/.test(remaining) && /^\d+$/.test(reset)
      ? Math.ceil(Number(reset) * 1000 / Math.max(1,Number(remaining))) : 0;
    marketReadAfter = Date.now() + gap;
    if (remaining === '0' && gap > 0) scanRetryAt = Math.max(scanRetryAt,marketReadAfter);
    return page;
  }

  async function scanMarket() {
    const controller = new AbortController();
    scanController = controller;
    const signal = controller.signal;
    const offers = new Map();
    const capped = new Set();
    let delay = 15000;
    async function readPage(params, city = '') {
      signal.throwIfAborted();
      const wait = marketReadAfter - Date.now();
      if (wait > 0) await sleep(wait);
      signal.throwIfAborted();
      const page = await readMarketPage(params, signal);
      signal.throwIfAborted();
      if (!Array.isArray(page?.shops)) throw Error('攤位資料格式異常');
      let count = 0;
      for (const shop of page.shops) {
        if (!Array.isArray(shop?.items) || shop.vendorId == null) throw Error('攤位資料不完整');
        count += shop.items.length;
        const mapId = shop.mapId || city;
        if (!city && !capped.has(mapId)) continue;
        for (const item of shop.items) {
          if (item?.cartUid == null || !Number.isSafeInteger(item.itemId) || item.itemId <= 0 ||
              (item.cards != null && !Array.isArray(item.cards)) || !Number.isSafeInteger(item.price) || item.price <= 0 ||
              !Number.isSafeInteger(item.qty) || item.qty <= 0) throw Error('掛牌資料不完整');
          offers.set(shop.vendorId + '|' + item.cartUid, {vendorId:shop.vendorId, vendorName:shop.vendorName, mapId, items:[item]});
        }
      }
      return {page, count};
    }
    try {
      const pack = await Promise.resolve().then(loadLootPack).catch(() => null);
      const cities = new Set(Object.keys(TOWN_NAMES));
      for (const map of pack?.maps?.values() || []) if (map.type === 'town') cities.add(map.id);
      for (const city of cities) {
        signal.throwIfAborted();
        scanStatus.textContent = '掃描中：' + (TOWN_NAMES[city] || city);
        const {page} = await readPage({mapId:city}, city);
        if (page.truncated || page.total > page.shops.length) capped.add(city);
      }
      let partial = false;
      if (capped.size) {
        const kinds = [...(findTownSearchUI()?.form.querySelector('select[aria-label="種類"]')?.options || [])]
          .map(option => option.value).filter(Boolean);
        if (!kinds.length) kinds.push('card','weapon','armor','accessory','consumable','ammo','material','pet','etc');
        for (const kind of new Set(kinds)) {
          let offset = 0;
          for (;;) {
            scanStatus.textContent = '正在補查跨城商品，第 ' + (offset + 1) + ' 筆起';
            const {page,count} = await readPage(offset ? {kind,offset} : {kind});
            offset += count;
            if (!page.truncated || offset >= page.total) {
              if (Number.isSafeInteger(page.total) && offset < page.total) partial = true;
              break;
            }
            if (!count || !Number.isSafeInteger(page.maxDepth) || offset >= page.maxDepth) { partial = true; break; }
          }
        }
      }
      signal.throwIfAborted();
      const seen = Date.now();
      if (partial && lastScanComplete) {
        scanStatus.textContent = '部分結果（官方查詢上限），保留上次完整掛牌與價格歷史。';
        return;
      }
      const {cache,next,compare,changes} = diffMarketOffers(offers,seen,!partial);
      scanOfferCache = cache;
      marketHasDelta = compare;
      lastScanComplete = !partial;
      marketSnapshot = next;
      if (!partial && state.marketHistory) marketHistory.record(next.values(),seen,mktFavs);
      scanStatus.textContent = (partial ? '部分結果（官方查詢上限）' : '已掃描 ' + cities.size + ' 個城鎮') +
        ' · ' + next.size + ' 筆掛牌 · ' + new Date(seen).toLocaleTimeString() + changes;
      renderMkt();
    } catch (err) {
      if (!signal.aborted) {
        delay = 60000;
        scanStatus.textContent = '更新未完成（' + err.message + '），稍後重試。' + (marketSnapshot ? '顯示上次結果。' : '');
      }
    } finally {
      if (scanController === controller) {
        scanController = null;
        scheduleMarketScan(delay);
      }
    }
  }

  allMarket.onchange = () => {
    state.marketAutoScan = allMarket.checked;
    savePrefs();
    syncHudSettings();
    stopMarketScan();
    marketPage = 0;
    if (allMarket.checked) {
      mktPanel.querySelector('#roi-mkt-min').checked = true;
      scanStatus.textContent = '等待更新';
      scheduleMarketScan();
    } else scanStatus.textContent = '';
    renderMkt();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopMarketScan();
    else scheduleMarketScan();
  });

  // 讀取官方已提交的搜尋結果。換關鍵字及載入更多都會產生新的結果物件。
  function nativeMarketResult(field) {
    if (!field) return null;
    let fiber = getReactFiber(field);
    let root = fiber;
    while (root?.return) root = root.return;
    if (!root?.stateNode?.current) return null;
    if (root.stateNode.current !== root) fiber = fiber.alternate;
    if (fiber?.stateNode !== field) return null;
    for (; fiber; fiber = fiber.return) {
      if (!fiber.memoizedProps?.snap || typeof fiber.memoizedProps.onBuy !== 'function') continue;
      for (let hook = fiber.memoizedState; hook; hook = hook.next) {
        const result = hook.memoizedState;
        if (Array.isArray(result?.shops) && typeof result.params?.q === 'string') return result;
      }
    }
    return null;
  }

  const advancedSearchPages = new WeakSet();
  const submittedListings = new WeakMap();
  const searchRowOffers = new WeakMap();
  let enhancedSearchField = null, purchasePending = false;
  const nativePurchaseControls = new Map();
  const purchaseNotice = element('div');
  purchaseNotice.setAttribute('role','status');

  function restoreSearchControls() {
    for (const [cell, control] of nativePurchaseControls) {
      cell.removeAttribute('data-roi-search-buy');
      control.remove();
    }
    nativePurchaseControls.clear();
    purchaseNotice.remove();
    enhancedSearchField = null;
  }

  function rowOfferKey(row) {
    let fiber = getReactFiber(row), root = fiber;
    while (root?.return) root = root.return;
    if (!root?.stateNode?.current) return null;
    if (root.stateNode.current !== root) fiber = fiber?.alternate;
    if (fiber?.stateNode !== row) return null;
    for (; fiber; fiber = fiber.return) {
      if (/^\d+:\d+$/.test(String(fiber.key))) return String(fiber.key);
    }
    return null;
  }

  function snapshotOffers(result) {
    let offers = searchRowOffers.get(result);
    if (offers) return offers;
    offers = new Map();
    for (const shop of result.shops) for (const item of shop.items || []) {
      const key = shop.vendorId + ':' + item.cartUid;
      if (!offers.has(key)) offers.set(key,{shop,item});
    }
    searchRowOffers.set(result,offers);
    return offers;
  }

  function listingSlots(item) {
    const def = PACK_ITEMS_MAP?.get(item.itemId);
    return [item.slots,item.cardSlots,def?.cardSlots,SLOTS_MAP.get(item.itemId)].find(Number.isSafeInteger);
  }

  function describeListing(item) {
    const def = PACK_ITEMS_MAP?.get(item.itemId);
    const types = {equipment:'裝備',etc:'雜物',material:'材料',consumable:'消耗品',card:'卡片',ammo:'彈藥'};
    const category = types[def?.category] || def?.category || '類別未確認';
    const cards = (item.cards || []).filter(Boolean).map(id=>PACK_ITEMS_MAP?.get(id)?.name || ITEM_NAME_CACHE.get(id) || '#'+id);
    const slots = listingSlots(item);
    return [item.name+'（'+category+'，ID '+item.itemId+'）',
      '精煉 +'+(item.refine || 0),slots == null ? '洞數未提供' : slots+' 洞',
      cards.length ? '插卡：'+cards.join('、') : '無插卡',
      item.forged ? '鍛造' : '',item.unidentified ? '未鑑定' : '',item.broken ? '損壞' : ''].filter(Boolean).join(' ｜ ');
  }

  function syncSearchPurchases(field,result) {
    if (enhancedSearchField !== field || (!state.marketQuickBuy && nativePurchaseControls.size)) restoreSearchControls();
    if (!field || !result || document.hidden) return;
    enhancedSearchField = field;
    if (result.truncated && result.next > 0 && result.next < result.maxDepth &&
        !advancedSearchPages.has(result) && !purchasePending && Date.now() >= Math.max(scanRetryAt,marketReadAfter)) {
      const more = [...field.children].find(el=>el.tagName==='BUTTON' && /^載入更多/.test(clean(el.textContent)));
      const form = field.querySelector('form');
      if (more && !more.disabled && !form?.querySelector('button')?.disabled &&
          form?.querySelector('input')?.value.trim() === result.params.q.trim()) {
        advancedSearchPages.add(result);
        more.click();
      }
    }
    if (!state.marketQuickBuy) return;
    const offers = snapshotOffers(result);
    for (const [cell,button] of nativePurchaseControls) {
      if (field.contains(cell) && button.isConnected && offers.has(rowOfferKey(cell.parentElement)) && cell.querySelector('input[type=number]')) continue;
      cell.removeAttribute('data-roi-search-buy'); button.remove(); nativePurchaseControls.delete(cell);
    }
    for (const input of field.querySelectorAll(':scope > table input[type=number]')) {
      const cell = input.closest('td'), row = cell?.parentElement;
      if (!row || nativePurchaseControls.has(cell) || !offers.has(rowOfferKey(row))) continue;
      const native = [...cell.children].find(el=>el.tagName==='BUTTON' && clean(el.textContent)==='購買');
      if (!native) continue;
      const button = element('button','購買');
      button.type = 'button'; button.className = native.className; button.dataset.roiBuy = '';
      button.onclick = () => void buySelectedListing(field,cell,button);
      cell.setAttribute('data-roi-search-buy',''); cell.append(button); nativePurchaseControls.set(cell,button);
    }
  }

  async function buySelectedListing(field,cell,button) {
    if (purchasePending || !state.marketQuickBuy || document.hidden) return;
    const result = nativeMarketResult(field), row = cell.parentElement, key = rowOfferKey(row);
    if (submittedListings.get(result)?.has(key)) return;
    const offer = result && snapshotOffers(result).get(key);
    const context = () => getCommittedProps(field,p=>p.snap?.mapId && positiveId(p.selfId) && typeof p.onBuy==='function');
    const actor = context();
    if (!offer || !actor || actor.snap.mapId !== offer.shop.mapId || Number(actor.selfId)===Number(offer.shop.vendorId)) return;
    const {item,shop} = offer;
    if (!positiveId(item.itemId) || !positiveId(item.cartUid) || !Number.isSafeInteger(item.qty) || item.qty<1 || !Number.isSafeInteger(item.price) || item.price<1) return;
    const signature = marketSpec(item), epoch = refineIdentityEpoch;
    const description = describeListing(item);
    const label = description+'\n'+(shop.vendorName || '#'+shop.vendorId)+' · 單價 '+item.price.toLocaleString()+' Z';
    let qty = 1;
    if (item.qty > 1) {
      const answer = window.prompt(label+'\n購買數量（1～'+item.qty+'）','1');
      if (answer == null) return;
      qty = Number(answer.trim());
      if (!/^\d+$/.test(answer.trim()) || !Number.isSafeInteger(qty) || qty<1 || qty>item.qty) { window.alert('請輸入庫存範圍內的正整數'); return; }
    }
    if (!Number.isSafeInteger(qty*item.price)) return;
    const plainSingle = item.qty===1 && PACK_ITEMS_MAP?.get(item.itemId)?.category==='consumable' &&
      !item.refine && !(item.cards || []).some(Boolean) && !item.forged && !item.unidentified && !item.broken &&
      item.price < priceOptions.threshold && !result.truncated &&
      ![...snapshotOffers(result).values()].some(other=>other.item.name===item.name &&
        (other.item.itemId!==item.itemId || marketSpec(other.item)!==signature));
    if (!plainSingle && !window.confirm(label+'\n買 '+qty+' 件，共 '+(qty*item.price).toLocaleString()+' Z？')) return;
    const current = () => button.isConnected && !document.hidden && state.marketQuickBuy && state.marketCategories &&
      epoch===refineIdentityEpoch && context()?.selfId===actor.selfId && context()?.snap.mapId===shop.mapId && rowOfferKey(row)===key;
    purchasePending = true; button.disabled = true;
    try {
      const signal = new AbortController().signal;
      const page = await readMarketPage({mapId:shop.mapId},signal);
      if (!current()) return;
      const selectedItem = data => data.shops?.find(s=>s.vendorId===shop.vendorId && (!s.mapId || s.mapId===shop.mapId))?.items?.find(i=>i.cartUid===item.cartUid);
      let fresh = selectedItem(page);
      if (!fresh && page.truncated) {
        let offset = 0;
        while (current()) {
          const wait = marketReadAfter - Date.now();
          if (wait > 0) await sleep(wait);
          if (!current()) return;
          const part = await readMarketPage(offset ? {q:item.name,offset} : {q:item.name},signal);
          fresh = selectedItem(part);
          const count = part.shops?.reduce((sum,s)=>sum+s.items.length,0);
          if (fresh || !part.truncated || !count || !Number.isSafeInteger(part.maxDepth)) break;
          offset += count;
          if (offset >= part.maxDepth || offset >= part.total) break;
        }
      }
      if (!current()) return;
      if (!fresh || fresh.itemId!==item.itemId || fresh.price!==item.price || (!Number.isSafeInteger(fresh.qty) || fresh.qty<qty) || marketSpec(fresh)!==signature)
        throw Error('無法核對這筆掛牌的商品、規格、價格或庫存，請重新搜尋。');
      const input = cell.querySelector('input[type=number]');
      const native = [...cell.children].find(el=>el!==button && el.tagName==='BUTTON' && clean(el.textContent)==='購買');
      if (!input || !native) throw Error('購買欄位已更新，請重新搜尋。');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,String(qty));
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.dispatchEvent(new Event('change',{bubbles:true}));
      await Promise.resolve();
      if (!current()) return;
      const latest = nativeMarketResult(field);
      const displayed = latest && snapshotOffers(latest).get(key)?.item;
      const props = getCommittedProps(input,p=>p.type==='number' && typeof p.onChange==='function');
      if (!native.isConnected || native.disabled || Number(props?.value)!==qty || !displayed ||
          displayed.itemId!==item.itemId || displayed.price!==item.price || displayed.qty<qty || marketSpec(displayed)!==signature)
        throw Error('遊戲尚未確認數量或掛牌已變更，請再試一次。');
      if (!submittedListings.has(latest)) submittedListings.set(latest,new Set());
      submittedListings.get(latest).add(key);
      native.click();
      purchaseNotice.textContent = '已送出這筆購買，請查看遊戲回覆。';
    } catch (error) { purchaseNotice.textContent = error.message; }
    finally {
      purchasePending = false; button.disabled = false;
      if (field.isConnected && !document.hidden && purchaseNotice.textContent) field.querySelector('form')?.after(purchaseNotice);
    }
  }

  let lastNativeResult = null;
  function syncNativeOffers(result) {
    if (result === lastNativeResult) return false;
    lastNativeResult = result;
    const rows = parseShopData(result?.shops || [], '', null, Date.now(), 'cross');
    mktCrossMap = new Map(rows.map(row => [row.key, row]));
    rebuildPriceEvidence();
    return true;
  }

  function marketSpec(i, slots = listingSlots(i) ?? 0, cards = (i.cards || []).filter(Boolean)) {
    return JSON.stringify([i.refine || 0, slots, cards, stable(i.forged ?? null), i.element ?? null, i.starCrumbs ?? 0, stable(i.options ?? null), !!i.unidentified, !!i.broken]);
  }

  function parseShopData(shops, defaultCity, selfId, seenTime = Date.now(), srcType = 'local') {
    const out = [];
    for (const s of shops) {
      if (!s?.items || (selfId != null && String(s.vendorId) === String(selfId))) continue;
      for (const i of s.items) {
        if (!i.qty || !i.price) continue;
        const base = clean(i.name) || `道具 #${i.itemId}`;
        const { cat, sub } = classifyItem(i.itemId, base);
        const slots = listingSlots(i) ?? 0;
        const cards = (i.cards || []).filter(Boolean);
        if (i.atk || i.def || i.matk || i.weaponLevel || i.description) {
          recordItemDetail(i.itemId, {
            ...(i.atk ? { atk: Number(i.atk) } : {}),
            ...(i.matk ? { matk: Number(i.matk) } : {}),
            ...(i.def ? { def: Number(i.def) } : {}),
            ...(i.weaponLevel ? { wLv: Number(i.weaponLevel) } : {}),
            ...(i.description ? { desc: clean(i.description) } : {})
          });
        }
        const extraTags = [
          i.forged ? '鍛造武器' : '',
          i.element ? `屬性:${i.element}` : '',
          i.starCrumbs ? `星星角×${i.starCrumbs}` : '',
          i.options ? (Array.isArray(i.options) ? i.options.join('、') : String(i.options)) : ''
        ].filter(Boolean).join(' ｜ ');

        const cNames = cards.map((c) => ITEM_NAME_CACHE.get(c) || `卡片#${c}`);
        const full = `${i.refine ? '+' + i.refine + ' ' : ''}${base}${slots ? ` [${slots}]` : ''}${cNames.length ? ` (${cNames.join('、')})` : ''}`;
        const spec = marketSpec(i,slots,cards);
        const key = `${s.vendorId}|${i.cartUid}|${i.itemId}|${spec}`;
        const oldPrice = mktPrevPrices.get(key);
        const changeTag = oldPrice === undefined ? '' : oldPrice !== i.price ? ` (原 ${oldPrice.toLocaleString()})` : '';
        if (srcType !== 'scan') {
          mktPrevPrices.delete(key);
          mktPrevPrices.set(key, i.price);
          if (mktPrevPrices.size > 20000) mktPrevPrices.delete(mktPrevPrices.keys().next().value);
        }
        out.push({
          id: i.itemId, refine: i.refine || 0, slots, cards, cNames, base, name: full, lower: full.toLowerCase(),
          cat, sub, price: i.price, qty: i.qty, seller: clean(s.vendorName) || `#${s.vendorId}`,
          city: s.mapId || defaultCity, seen: seenTime, source: srcType, changeTag, rawSpecText: extraTags,
          vendorId: s.vendorId, protectionSpec: i.refine || cards.length || i.forged || i.unidentified || i.broken ? null : protectionSpec(i),
          specKey: `${i.itemId}|${spec}`, key
        });
      }
    }
    return out;
  }

  let localSnapshot = null;
  function updateLocalListings(p) {
    if (!p) {
      if (!localSnapshot) return false;
      localSnapshot = null;
      mktListings = [];
      rebuildPriceEvidence();
      return true;
    }
    const city = p.snap.mapId;
    if (localSnapshot?.shops === p.shops && localSnapshot.city === city && localSnapshot.selfId === p.selfId) return false;
    mktListings = parseShopData(p.shops, city, p.selfId, Date.now(), 'local');
    rebuildPriceEvidence();
    localSnapshot = { shops: p.shops, city, selfId: p.selfId };
    return true;
  }

  // 只保留目前這一頁，跨查詢仍以同一攤主、推車 UID、完整規格和畫面內容核對。
  let marketRowCache = new Map(), marketStatusKey = '';
  function renderMkt() {
    if (mktPanel.hidden) return;
    if (openMarketHistory) renderMarketHistory();
    deltaMarket.disabled = !allMarket.checked || !marketHasDelta;
    if (deltaMarket.disabled) deltaMarket.checked = false;
    mktKeyMap = allMarket.checked && marketSnapshot ? marketSnapshot : lastNativeResult ? mktCrossMap : new Map(mktListings.map(row => [row.key, row]));
    let pool = [...mktKeyMap.values()];
    const statusText = allMarket.checked ? (marketSnapshot ? '' : '全市場更新中，先顯示已載入掛牌。') : lastNativeResult
      ? '官方跨城搜尋已載入 ' + pool.length + ' 筆掛牌' + (lastNativeResult.truncated ? '。可在原生搜尋載入更多。' : '')
      : '目前城鎮掛牌。可在原生跨城搜尋輸入條件後比較。';
    if (mktPanel.querySelector('#roi-mkt-min').checked) {
      const best = new Map();
      pool.forEach((r) => { if (!best.has(r.specKey) || r.price < best.get(r.specKey).price) best.set(r.specKey, r); });
      pool = [...best.values()];
    }
    const onlyFavorites = mktPanel.querySelector('#roi-mkt-favorites').checked;
    if (deltaMarket.checked) pool = pool.filter(row => !!row.changeTag);
    const query = marketQuery.value.trim().toLowerCase();
    pool = pool.filter(row => (!onlyFavorites || mktFavs.has(row.id)) && (!query || row.lower.includes(query) ||
      row.cards.some(id => ITEM_NAME_CACHE.get(id)?.toLowerCase().includes(query))));
    const counts = new Map();
    for (const row of pool) counts.set(row.cat, (counts.get(row.cat) || 0) + 1);
    for (const button of marketTabs.children) {
      const id = button.dataset.cid;
      const text = CAT_TABS[id] + ' (' + (id === 'all' ? pool.length : counts.get(id) || 0) + ')';
      if (button.textContent !== text) button.textContent = text;
      const pressed = String(id === marketCategory);
      if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
    }
    const subs = CAT_SUBS[marketCategory];
    marketSub.parentElement.hidden = !subs;
    if (marketSub.dataset.category !== marketCategory) {
      marketSub.replaceChildren(new Option('全部', 'all'), ...(subs || []).map(id => new Option(SUB_LABELS[id], id)));
      marketSub.dataset.category = marketCategory;
    }
    const order = marketSort.value;
    const shown = pool.filter(row => (marketCategory === 'all' || row.cat === marketCategory) &&
        (!subs || marketSub.value === 'all' || row.sub === marketSub.value))
      .sort((a, b) => Number(mktFavs.has(b.id)) - Number(mktFavs.has(a.id)) ||
        (order === 'name' ? marketCollator.compare(a.name, b.name) : order === 'desc' ? b.price - a.price : a.price - b.price));
    const filterKey = JSON.stringify([allMarket.checked,query,marketCategory,marketSub.value,order,onlyFavorites,deltaMarket.checked,mktPanel.querySelector('#roi-mkt-min').checked]);
    if (filterKey !== marketFilterKey) marketPage = 0;
    marketFilterKey = filterKey;
    const pages = Math.ceil(shown.length / 120);
    marketPage = Math.max(0, Math.min(marketPage, pages - 1));
    const nextStatusKey = JSON.stringify([statusText,marketPage,shown.length]);
    const status = mktPanel.querySelector('#roi-mkt-status');
    if (marketStatusKey !== nextStatusKey) status.textContent = statusText;
    if (pages > 1 && marketStatusKey !== nextStatusKey) {
      for (const [step,label] of [[-1,'上一頁'],[1,'下一頁']]) {
        const button = element('button',label);
        button.type = 'button';
        button.disabled = marketPage + step < 0 || marketPage + step >= pages;
        button.onclick = () => { marketPage += step; renderMkt(); mktRowsBox.scrollTop = 0; };
        status.append(button);
      }
      status.append(' 第 ' + (marketPage + 1) + ' / ' + pages + ' 頁，共 ' + shown.length + ' 筆');
    }
    marketStatusKey = nextStatusKey;
    const nextRows = new Map();
    const pageRows = shown.slice(marketPage * 120, (marketPage + 1) * 120);
    const rows = pageRows.map((r) => {
      const age = Math.floor((Date.now() - r.seen) / 60000);
      const src = r.source === 'cross' ? `·搜尋${age < 1 ? '剛剛' : age + '分前'}` : '';
      const favorite = mktFavs.has(r.id);
      const town = TOWN_NAMES[r.city] || r.city;
      const signature = JSON.stringify([r.key, r.id, r.name, r.refine, r.cards.length, r.changeTag,
        r.price, r.qty, r.seller, town, src, favorite, state.marketHistory]);
      const cached = marketRowCache.get(r.key);
      if (cached?.signature === signature && cached.row.parentElement === mktRowsBox) {
        nextRows.set(r.key,cached);
        return cached.row;
      }
      const row = element('div');
      row.className = 'roi-mkt-row';
      row.dataset.rkey = r.key;
      const item = element('span', null, 'display:flex;align-items:center;gap:5px;min-width:0;flex-wrap:wrap');
      const fav = element('button', favorite ? '★' : '☆', favorite ? 'color:var(--roi-warning)' : '');
      fav.type = 'button'; fav.className = 'roi-btn roi-btn-sm'; fav.dataset.act = 'fav';
      const img = element('img', null, 'width:21px;height:21px;object-fit:contain');
      img.src = `/client/item/${r.id}.png`; img.loading = 'lazy';
      const clip = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
      const name = element('span', r.name, `${clip};font-weight:${r.refine || r.cards.length ? 'bold' : 'normal'};color:${r.cards.length ? 'var(--roi-warning)' : r.refine ? 'var(--roi-info)' : 'inherit'}`);
      item.append(fav, img, name);
      if (r.changeTag) item.append(element('small', r.changeTag, 'color:var(--roi-warning)'));
      const price = element('span', null, 'text-align:right;white-space:nowrap');
      const money = element('span', r.price.toLocaleString() + ' Z', getMoneyColorVars(r.price));
      money.className = 'roi-mc-text';
      const find = element('button', '🔍', 'margin-left:4px');
      find.type = 'button'; find.className = 'roi-btn roi-btn-sm'; find.dataset.act = 'find'; find.title = '查詢這項商品的跨城攤位'; find.setAttribute('aria-label','跨城查價：'+r.name);
      price.append(money);
      if (state.marketHistory) {
        const history = element('button','歷史','margin-left:4px');
        history.type = 'button'; history.className = 'roi-btn roi-btn-sm'; history.dataset.act = 'history';
        history.title = '查看同規格最低掛牌價'; history.setAttribute('aria-label','價格歷史：'+r.name);
        price.append(history);
      }
      price.append(find);
      const seller = element('span', r.seller, clip);
      seller.append(element('small', ` (${town}${src})`, 'color:var(--roi-info)'));
      row.append(item, price, element('span', '剩 ' + r.qty, 'text-align:right'), seller);
      nextRows.set(r.key, { signature, row });
      return row;
    });
    marketRowCache = nextRows;
    if (!rows.length) {
      const empty = deltaMarket.checked ? '這一輪沒有符合條件的變動' : '無符合商品';
      if (mktRowsBox.textContent !== empty) mktRowsBox.replaceChildren(element('div',empty,'padding:16px;text-align:center;color:var(--roi-muted)'));
      return;
    }
    let head = mktRowsBox.firstElementChild;
    if (!head?.classList.contains('roi-mkt-head')) {
      head = element('div');
      head.className = 'roi-mkt-head';
      head.append(element('span','商品'),element('span','單價','text-align:right'),
        element('span','庫存','text-align:right'),element('span','攤主與城鎮'));
      mktRowsBox.replaceChildren(head,...rows);
      return;
    }
    const selected = mktRowsBox.contains(document.activeElement) ? document.activeElement : null;
    const focusedKey = selected?.closest('[data-rkey]')?.dataset.rkey;
    const kept = new Set(rows);
    const top = mktRowsBox.scrollTop;
    for (const row of [...mktRowsBox.children]) if (row !== head && !kept.has(row)) {
      if (row === lastHoveredTarget) hideTooltip();
      row.remove();
    }
    let cursor = head.nextElementSibling;
    for (const row of rows) {
      if (row === cursor) cursor = cursor.nextElementSibling;
      else mktRowsBox.insertBefore(row,cursor);
    }
    if (focusedKey && document.activeElement !== selected) {
      const target = nextRows.get(focusedKey)?.row;
      [...(target?.querySelectorAll('[data-act]') || [])].find(b=>b.dataset.act===selected.dataset.act)?.focus({preventScroll:true});
    }
    if (mktRowsBox.scrollTop !== top) mktRowsBox.scrollTop = top;
  }

  let lastHoveredTarget = null;
  let marketLookupCache = null;
  let marketLookupRef = null;
  function getMarketLookup() {
    if (marketLookupCache && marketLookupRef?.listings === mktListings && marketLookupRef?.cross === mktCrossMap) {
      return marketLookupCache;
    }
    const map = new Map();
    const pushItem = (item) => {
      const k = `${item.id}|${item.refine}|${Number(item.price)}`;
      let arr = map.get(k);
      if (!arr) { arr = []; map.set(k, arr); }
      arr.push(item);
    };
    for (const item of mktListings) pushItem(item);
    for (const item of mktCrossMap.values()) pushItem(item);
    marketLookupCache = map;
    marketLookupRef = { listings: mktListings, cross: mktCrossMap };
    return map;
  }

  function processHoverEvent(e) {
    if (isScrollingPage) return;
    const target = e.target;
    if (!(target instanceof Element)) return;
    if (tooltip.contains(target)) return;

    const mktRow = target.closest('[data-rkey]');
    if (mktRow) {
      if (!state.marketHover) return hideTooltip();
      if (lastHoveredTarget === mktRow && tooltipVisible) {
        hoverPoint = { x: e.clientX, y: e.clientY };
        positionTooltip(false);
        return;
      }
      const r = mktKeyMap.get(mktRow.dataset.rkey);
      if (r) {
        lastHoveredTarget = mktRow;
        populateRichTooltip(r);
        showTooltip(e);
        return;
      }
    }

    const natRow = target.closest('[data-ro-hover-id]');
    if (natRow && (target.closest('img, button[aria-label$="的物品資訊"], a, td') || natRow.closest('table.roi-market-table'))) {
      if ((!state.itemHover || !state.marketHover) && !(isStallContext(natRow) ? state.marketHover : state.itemHover)) return hideTooltip();
      if (lastHoveredTarget === natRow && tooltipVisible) {
        hoverPoint = { x: e.clientX, y: e.clientY };
        positionTooltip(false);
        return;
      }
      lastHoveredTarget = natRow;
      const id = Number(natRow.dataset.roHoverId);
      const refine = Number(natRow.dataset.roHoverRefine) || 0;
      const cards = natRow.dataset.roHoverCards ? natRow.dataset.roHoverCards.split(',').map(Number).filter(Boolean) : [];
      const rawName = natRow.dataset.roHoverName || ITEM_NAME_CACHE.get(id) || `道具 #${id}`;
      const priceCell = natRow.querySelector('[data-roi-market-col="price"]');
      const priceText = priceCell ? clean(roiPriceText(priceCell)) : '';
      const priceMatch = priceText.match(amtRx);
      const price = priceMatch ? Number(priceMatch[1].replace(/,/g, '')) : undefined;
      const cardsKnown = natRow.dataset.roHoverCards !== undefined;

      const stack = readNearbyItemStack(natRow, id, refine);
      const stackCards = Array.isArray(stack?.cards) ? stack.cards.filter(Boolean) : null;

      let matches = [];
      if (price !== undefined && (natRow.closest('table.roi-market-table') || isStallContext(natRow))) {
        const candidates = getMarketLookup().get(`${id}|${refine}|${price}`) || [];
        if (candidates.length > 1) {
          const stripped = rawName.replace(/^\+\s*\d+\s*/, '').replace(/\s*\[\d+\].*$/, '').trim();
          const names = candidates.filter((item) => clean(item.name) === rawName || clean(item.base) === stripped);
          matches = names.length ? names : candidates;
        } else {
          matches = candidates;
        }
      }
      const listing = matches[0];
      const consistent = Boolean(listing && (matches.length === 1 || matches.every((item) => item.specKey === listing.specKey)));

      const finalCards = stackCards ?? (cardsKnown ? cards : consistent ? listing.cards : []);
      const finalCardsKnown = stackCards !== null || cardsKnown || consistent;
      const finalSlots = stack?.slots ?? (matches.length && (matches.length === 1 || matches.every((item) => item.slots === listing.slots)) ? listing.slots : undefined);
      const extraTags = stack ? [
        stack.forged ? '鍛造武器' : '',
        stack.element ? `屬性:${stack.element}` : '',
        stack.starCrumbs ? `星星角×${stack.starCrumbs}` : '',
        stack.options ? (Array.isArray(stack.options) ? stack.options.join('、') : String(stack.options)) : ''
      ].filter(Boolean).join(' ｜ ') : (consistent ? listing?.rawSpecText : '');

      populateRichTooltip({
        id,
        refine,
        price,
        qty: consistent ? listing?.qty : undefined,
        seller: consistent ? listing?.seller : undefined,
        city: consistent ? listing?.city : undefined,
        name: rawName,
        base: rawName.replace(/^\+\s*\d+\s*/, ''),
        slots: finalSlots,
        cards: finalCards,
        cardsKnown: finalCardsKnown,
        rawSpecText: extraTags
      });
      showTooltip(e);
      return;
    }
    hideTooltip();
  }

  document.addEventListener('mouseover', (e) => {
    if (isScrollingPage) return;
    pendingHoverEvent = e;
    if (hoverRafId) return;
    hoverRafId = requestAnimationFrame(() => {
      hoverRafId = 0;
      const ev = pendingHoverEvent;
      pendingHoverEvent = null;
      if (ev) processHoverEvent(ev);
    });
  }, { passive: true });

  mktRowsBox.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]'); if (!btn) return;
    const r = mktKeyMap.get(btn.closest('[data-rkey]')?.dataset.rkey); if (!r) return;
    if (btn.dataset.act === 'fav') {
      const adding = !mktFavs.has(r.id);
      try {
        mktFavs = new Set(updateStoredValue('roi-favorites-v1', validateFavorites, [...mktFavs], (latest) => {
          const next = new Set(latest);
          if (adding) next.add(r.id); else next.delete(r.id);
          return [...next];
        }));
      } catch (error) { log('market', '收藏儲存失敗', error.name); }
      renderMkt();
    } else if (btn.dataset.act === 'history' && state.marketHistory) {
      openMarketHistory = openMarketHistory?.specKey === r.specKey ? null : {specKey:r.specKey,name:r.name};
      hideTooltip();
      renderMarketHistory();
    } else if (btn.dataset.act === 'find') {
      lookupRowKey = r.key;
      triggerNativeTownSearch(r.base, false, r.specKey);
    }
  });

  let lookupRowKey = null;
  const returnToCatalog = element('button','返回分類繼續逛');
  returnToCatalog.type = 'button';
  returnToCatalog.className = 'xp-btn small';
  returnToCatalog.onclick = () => {
    const row = lookupRowKey && [...mktRowsBox.children].find(el => el.dataset.rkey === lookupRowKey)?.querySelector('[data-act="find"]');
    const target = row || marketQuery;
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'center'});
    returnToCatalog.remove();
  };
  const mktSwitch = document.createElement('span');
  mktSwitch.dataset.roiBrowseSwitch = '';
  mktSwitch.setAttribute('role','group');
  mktSwitch.setAttribute('aria-label','攤位瀏覽方式');
  const bNat = element('button','原生攤位');
  const bCat = element('button','商品分類與比價');
  for (const button of [bCat,bNat]) {
    button.type = 'button';
    button.className = 'xp-btn small';
    button.onclick = () => {
      mktView = button === bCat;
      returnToCatalog.remove();
      syncMktMount();
    };
    mktSwitch.append(button);
  }

  function findCityVendingFieldset() {
    return [...document.querySelectorAll('fieldset')].find((f) => {
      if (f === mktPanel || f.closest('[hidden],[inert],[aria-hidden="true"]') || !visible(f.parentElement)) return false;
      if (!visible(f) && !f.hasAttribute('data-roi-browse-hidden')) return false;
      const legTxt = clean(roiPriceText([...f.children].find((e) => e.tagName === 'LEGEND') || document.createElement('span')));
      return /的攤位/.test(legTxt) && !/^(?:搜尋|我的攤位)/.test(legTxt);
    });
  }

  // 攤位元件的 props.snap 可能是較早 render 留下的舊快照（元件未重繪時同一物件會一直被讀到）。
  // 每個快照物件只在第一次被看到時套用一次，舊快照不會在每次路由時把較新的 API 餘額改回去。
  const seenBalanceSnapshots = new WeakSet();
  function syncMarketBalance(snapshot, actorId) {
    if (!snapshot || typeof snapshot !== 'object' || seenBalanceSnapshots.has(snapshot)) return;
    seenBalanceSnapshots.add(snapshot);
    const character = snapshot?.character;
    const id = snapshotCharacterId(snapshot) ?? positiveId(actorId);
    const ownerMatches = id ? id === state.activeCharId :
      Boolean(character?.name && character.name === state.activeCharName &&
        state.chars.filter(c => c.name === character.name).length === 1 &&
        state.chars.some(c => Number(c.id) === state.activeCharId && c.name === character.name));
    const balance = character?.zeny;
    if (!state.activeCharId || !ownerMatches || !Number.isSafeInteger(balance) || balance < 0) return;
    if (state.curZeny === balance && state.charZenyMap[state.activeCharId] === balance) return;
    state.initZenyMap[state.activeCharId] ??= balance;
    state.curZeny = balance;
    localZenyAt.set(state.activeCharId, Date.now());
    state.charZenyMap[state.activeCharId] = balance;
    updateHUD();
    renderChars();
  }

  function syncMktMount() {
    const historyChanged = mktPanel.dataset.history !== String(state.marketHistory);
    if (historyChanged) mktPanel.dataset.history = String(state.marketHistory);
    ensurePackItemsLoaded();
    refreshTownSearchResults(findTownSearchUI());
    const allFields = [...document.querySelectorAll('fieldset')].filter((f) => f !== mktPanel);
    const searchField = allFields.find((f) => !f.closest('[hidden],[inert],[aria-hidden="true"]') && clean(roiPriceText([...f.children].find((e) => e.tagName === 'LEGEND') || document.createElement('span'))).startsWith('搜尋所有城鎮的攤位'));

    if (searchField) {
      if (state.marketCategories && !searchField.hasAttribute('data-roi-vending-search')) searchField.setAttribute('data-roi-vending-search','');
      const upperFields = allFields.filter((f) => f.parentElement === searchField.parentElement && /^(?:手推車|開攤|我的攤位|賣出紀錄)/.test(clean([...f.children].find((e) => e.tagName === 'LEGEND')?.textContent)));

      upperFields.forEach((f) => { if (state.mktUpperFold) f.setAttribute('data-roi-native-fold', ''); else f.removeAttribute('data-roi-native-fold'); });
      const sLeg = [...searchField.children].find((e) => e.tagName === 'LEGEND');
      if (upperFields.length && sLeg) {
        if (upperFoldBtn.parentElement !== sLeg) sLeg.appendChild(upperFoldBtn);
        const label = state.mktUpperFold ? '展開手推車／開攤／紀錄' : '收折手推車／開攤／紀錄';
        if (upperFoldBtn.textContent !== label) upperFoldBtn.textContent = label;
      }
    } else {
      document.querySelectorAll('[data-roi-native-fold]').forEach((el) => el.removeAttribute('data-roi-native-fold'));
    }

    const cf = findCityVendingFieldset();
    const host = cf || searchField;
    if (!host || state.marketCategories === false) {
      stopMarketScan();
      restoreSearchControls();
      document.querySelectorAll('[data-roi-vending-search]').forEach(field=>field.removeAttribute('data-roi-vending-search'));
      marketSessionHost = null;
      returnToCatalog.remove();
      mktSwitch.remove();
      mktPanel.hidden = true;
      mktPanel.remove();
      document.querySelectorAll('[data-roi-browse-hidden]').forEach((el) => el.removeAttribute('data-roi-browse-hidden'));
      return;
    }
    for (const previous of document.querySelectorAll('[data-roi-browse-hidden]')) if (previous !== cf) previous.removeAttribute('data-roi-browse-hidden');
    if (!marketSessionHost?.isConnected) {
      mktView = true;
      mktPanel.querySelector('#roi-mkt-min').checked = true;
      marketLookupSequence++;
      returnToCatalog.remove();
    }
    if (allMarket.checked !== state.marketAutoScan) {
      allMarket.checked = state.marketAutoScan;
      scanStatus.textContent = allMarket.checked ? '等待更新' : '';
      stopMarketScan();
      renderMkt();
    }
    marketSessionHost = host;
    const anchor = searchField || host;
    if (mktPanel.previousElementSibling !== anchor) anchor.after(mktPanel);
    for (const button of [bCat,bNat]) {
      const pressed = String((button === bCat) === mktView);
      if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed',pressed);
    }
    const opening = mktView && mktPanel.hidden;
    mktPanel.hidden = !mktView;
    if (scanVisible()) scheduleMarketScan(); else stopMarketScan();
    if (mktView && cf) { if (!cf.hasAttribute('data-roi-browse-hidden')) cf.setAttribute('data-roi-browse-hidden', ''); }
    else cf?.removeAttribute('data-roi-browse-hidden');
    const leg = mktView ? mktPanel.querySelector('#roi-mkt-leg') : [...anchor.children].find((e) => e.tagName === 'LEGEND');
    if (leg && mktSwitch.parentElement !== leg) leg.appendChild(mktSwitch);
    const nativeResult = nativeMarketResult(searchField);
    syncSearchPurchases(searchField,nativeResult);
    // 放大鏡使用遊戲自己的查價表單，回應與分頁只屬於該次查價。
    const lookupNames = assistantMarketQueries.get(searchField?.querySelector('form'));
    const lookupResult = lookupNames?.size && (!nativeResult || lookupNames.has(nativeResult.params.q.trim()));
    const changed = !lookupResult && syncNativeOffers(nativeResult);
    const p = cf && readFiberForUi(() => getCommittedProps(cf, (x) => Array.isArray(x.shops) && x.snap?.mapId));
    if (p === undefined) { if (opening || changed) renderMkt(); return; }
    syncMarketBalance(p?.snap, p?.characterId);
    if ((updateLocalListings(p) || opening || changed || historyChanged) && mktView) renderMkt();
  }

  function currentLootAutoControl() {
    const controls = [...document.querySelectorAll('[data-roi-loot-auto]')].filter(visible);
    return controls.length === 1 && !controls[0].disabled ? controls[0] : null;
  }

  const hudViewOptions = { full: '完整', compact: '精簡' };
  const hudColumnOptions = { auto: '自動', one: '單欄', two: '雙欄' };
  const hudViewKey = 'roi-hud-layout-v1';
  const hudLayout = { view: 'full', columns: 'auto' };
  try {
    const saved = JSON.parse(sessionStorage.getItem(hudViewKey) || 'null');
    if (Object.hasOwn(hudViewOptions, saved?.view)) hudLayout.view = saved.view;
    if (Object.hasOwn(hudColumnOptions, saved?.columns)) hudLayout.columns = saved.columns;
  } catch { log('hud', '無法讀取浮窗版型'); }

  const hudMetricPrefKey = () => hudLayout.view === 'compact' ? 'hudCompactMetrics' : 'hudMetrics';
  const hudOptions = (items) => Object.entries(items).map(([key, label]) => `<option value="${key}">${label}</option>`).join('');
  function orderHudRows(parent, rows) {
    rows.forEach((row, index) => {
      if (row !== parent.children[index]) parent.insertBefore(row, parent.children[index] ?? null);
    });
  }

  let renderedOldPins = null;
  function syncOldPins(pane) {
    const details = pane.querySelector('#roi-old-pins');
    const select = details.querySelector('select');
    if (renderedOldPins?.details === details && renderedOldPins.pins === state.whPins &&
        renderedOldPins.open === details.open) return;
    renderedOldPins = { details, pins: state.whPins, open: details.open };
    details.hidden = !Object.keys(state.whPins).length;
    if (!details.open || details.hidden) {
      select.replaceChildren();
      return;
    }
    const selected = select.value;
    select.replaceChildren(...Object.entries(state.whPins).map(([id, name]) => {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = name + ' (#' + id + ')';
      return option;
    }));
    if (Object.hasOwn(state.whPins, selected)) select.value = selected;
  }

  document.addEventListener('change', event => {
    const pane = document.querySelector('#pane-cfg.active');
    if (pane && !pane.contains(event.target)) queueMicrotask(() => syncHudSettings(true));
  });
  function mirrorTarget(input) {
    const selector = input.dataset.roMirror;
    if (selector === '#roi-mkt-favorites') return mktPanel.querySelector(selector);
    const controls = [...document.querySelectorAll(selector)];
    return controls.find(visible) || controls.find(el => !el.closest('[hidden]'));
  }

  function syncMirroredSettings(pane) {
    const rotationOptions = pane.querySelector('[data-ro-rotation-options]');
    if (rotationOptions) rotationOptions.hidden = state.rotationEntry === false;
    const owner = pane.querySelector('[data-ro-refine-owner]');
    const caption = '目前角色：' + state.activeCharName + '（開啟背包後可調整）';
    const idleOwner = pane.querySelector('[data-ro-idle-owner]');
    const idleCaption = '目前角色：' + state.activeCharName + '（開啟對應掛機設定後可調整）';
    if (idleOwner.textContent !== idleCaption) idleOwner.textContent = idleCaption;
    if (owner.textContent !== caption) owner.textContent = caption;
    for (const input of pane.querySelectorAll('[data-ro-mirror]')) {
      const original = mirrorTarget(input);
      const panel = original?.closest('[data-roi-supply]');
      const unavailable = !original || original.disabled || (input.dataset.roMirror !== '#roi-mkt-favorites' && !!original.closest('[hidden]')) ||
        !!panel && (panel.dataset.actor !== String(state.activeCharId) || !!supplySession);
      input.disabled = unavailable;
      if (input.tagName === 'SELECT') {
        const options = original ? [...original.options] : [];
        if (input.length !== options.length || options.some((o,i) => o.value !== input.options[i].value || o.text !== input.options[i].text || o.disabled !== input.options[i].disabled))
          input.replaceChildren(...options.map(o => o.cloneNode(true)));
        input.value = original?.value ?? '';
      } else input.checked = !!original?.checked;
    }
    for (const key of ['refineMaster','smithEntry']) pane.querySelector('[data-ro-pref="'+key+'"]').disabled = !!supplySession;
    pane.querySelector('[data-ro-pref="boxDeposit"]').disabled = !!document.querySelector('[data-box-autodeposit]:disabled');
  }
  let lastMirrorSyncAt = 0;
  let lastMetricOrderKey = '';
  function syncHudSettings(force = false) {
    const pane = document.querySelector('#pane-cfg.active');
    if (!pane) return;
    for (const input of pane.querySelectorAll('[data-ro-pref]')) input.checked = state[input.dataset.roPref];
    pane.querySelector('#c-hud-view').value = hudLayout.view;
    pane.querySelector('#c-hud-columns').value = hudLayout.columns;
    pane.querySelector('#c-hud-number').value = state.hudNumberFormat;
    const metricSettings = pane.querySelector('#roi-hud-metric-settings');
    const metrics = state[hudMetricPrefKey()];
    const orderKey = metrics.join(',');
    const positions = new Map(metrics.map((key, index) => [key, index]));
    const rows = [...metricSettings.children];
    for (const row of rows) {
      const index = positions.get(row.dataset.roMetricSetting);
      row.querySelector('input').checked = index !== undefined;
      const up = row.querySelector('[data-ro-metric-move="-1"]'), down = row.querySelector('[data-ro-metric-move="1"]');
      const first = index === undefined || index === 0, last = index === undefined || index === metrics.length - 1;
      if (up.disabled !== first) up.disabled = first;
      if (down.disabled !== last) down.disabled = last;
    }
    if (force || orderKey !== lastMetricOrderKey) {
      lastMetricOrderKey = orderKey;
      orderHudRows(metricSettings, rows.sort((a, b) =>
        (positions.get(a.dataset.roMetricSetting) ?? Infinity) - (positions.get(b.dataset.roMetricSetting) ?? Infinity)));
    }
    const now = performance.now();
    if (force || now - lastMirrorSyncAt >= 450) {
      lastMirrorSyncAt = now;
      syncMirroredSettings(pane);
    }
    syncOldPins(pane);
    pane.querySelector('#c-price-lock').checked = priceOptions.enabled;
    const priceThreshold = pane.querySelector('#c-price-threshold');
    if (priceThreshold && priceThreshold !== document.activeElement && priceThreshold.value !== String(priceOptions.threshold)) {
      priceThreshold.value = priceOptions.threshold;
    }
    pane.querySelector('#c-rare-sync').checked = rareAutoMap;
    const loot = currentLootAutoControl();
    const lootSwitch = pane.querySelector('#c-loot-sync');
    lootSwitch.checked = Boolean(loot?.checked);
    if (lootSwitch.disabled !== !loot) lootSwitch.disabled = !loot;
    pane.querySelector('#c-market-min').checked = mktPanel.querySelector('#roi-mkt-min').checked;
  }

  const hudSkillControls = 'button[aria-label$=" +1"], [role="region"][aria-label="技能點預覽"], [role="region"][aria-label="屬性點預覽"]';
  let hudFit = null, hudYield = null, hudSizeObserver = null, browserMenuObserver = null;
  function resizeHud() { hudFit?.(); }
  window.addEventListener('resize', resizeHud);
  window.addEventListener('pagehide', function releaseHud(event) {
    if (event.persisted) return;
    window.removeEventListener('pagehide', releaseHud);
    window.removeEventListener('resize', resizeHud);
    hudSizeObserver?.disconnect();
    browserMenuObserver?.disconnect();
    hudFit = hudYield = null;
  });
  function ensureHUD() {
    if (!document.body || document.getElementById('ro-helper-hud')) return;
    // 浮窗被移除後重建時，沿用同一份樣式並釋放舊的觀察器，避免重複 CSS 與監聽器累積。
    hudSizeObserver?.disconnect();
    browserMenuObserver?.disconnect();
    browserMenuObserver = null;
    const st = document.querySelector('style[data-roi-style]') || document.createElement('style');
    st.dataset.roiStyle = '';
    st.textContent = `
      /* 直接繼承遊戲的主題色，切換介面或夜間模式時由 CSS 自動跟隨。 */
      :root {
        --roi-surface:var(--face,#f8fafc); --roi-panel:var(--face-2,#eef2f7);
        --roi-inset:color-mix(in srgb,var(--roi-surface) 74%,var(--roi-panel));
        --roi-selected:var(--select-soft,#d3e0fb);
        --roi-hover:color-mix(in srgb,var(--roi-selected) 52%,var(--roi-panel));
        --roi-edge:var(--edge-mid,#b4c0da);
        --roi-edge-soft:color-mix(in srgb,var(--roi-edge) 55%,transparent);
        --roi-frame:var(--win-border,#7d8fbc);
        --roi-title:var(--title-2,#dbe4f5); --roi-title-text:var(--title-text,#1d2d5a);
        --roi-text:var(--text,#1b1b1b);
        --roi-muted:color-mix(in srgb,var(--roi-text) 72%,var(--roi-surface));
        --roi-info:#165587; --roi-warning:#854009; --roi-success:#136039;
        --roi-danger:#a5222d; --roi-damage:#9d2664; --roi-shadow:rgba(15,23,42,.18);
        --roi-info-soft:color-mix(in srgb,var(--roi-info) 13%,var(--roi-surface));
        --roi-warn-soft:color-mix(in srgb,var(--roi-warning) 14%,var(--roi-surface));
        --roi-ok-soft:color-mix(in srgb,var(--roi-success) 13%,var(--roi-surface));
        --roi-danger-soft:color-mix(in srgb,var(--roi-danger) 13%,var(--roi-surface));
        --roi-btn-bg:color-mix(in srgb,var(--roi-panel) 84%,var(--roi-selected));
        --roi-btn-primary:var(--roi-title); --roi-btn-primary-text:var(--roi-title-text);
        --roi-radius:10px; --roi-radius-sm:6px;
        --roi-sp-1:4px; --roi-sp-2:6px; --roi-sp-3:8px; --roi-sp-4:12px; --roi-sp-5:16px;
        --roi-fs-xs:11px; --roi-fs-sm:11.5px; --roi-fs-md:12px; --roi-fs-base:13px; --roi-fs-lg:14.5px;
        --roi-divider:color-mix(in srgb,var(--roi-edge) 45%,transparent);
        --roi-backdrop:rgba(15,23,42,.48);
        --roi-focus:2px solid var(--roi-info);
        --roi-z-hud:2147483645; --roi-z-panel:2147483646; --roi-z-overlay:2147483647;
        --roi-scheme:light; --roi-ref-glow:none;
        --roi-ref-4:#1e568f; --roi-ref-5:#136039; --roi-ref-6:#4d6318;
        --roi-ref-7:#7a5200; --roi-ref-8:#934307; --roi-ref-9:#a5222d; --roi-ref-10:#9b1740;
      }
      html:is(.night,[data-info-night]) {
        --roi-surface:var(--face,#1c212c); --roi-panel:var(--face-2,#242a37);
        --roi-inset:color-mix(in srgb,var(--roi-surface) 78%,#0b0e14);
        --roi-selected:var(--select-soft,#2f3d63);
        --roi-hover:color-mix(in srgb,var(--roi-selected) 58%,var(--roi-panel));
        --roi-edge:var(--edge-mid,#3d465c);
        --roi-edge-soft:color-mix(in srgb,var(--roi-edge) 58%,transparent);
        --roi-frame:var(--win-border,#4a5673);
        --roi-title:var(--title-2,#293145); --roi-title-text:var(--title-text,#dce4f7);
        --roi-text:var(--text,#e2e8f0);
        --roi-muted:color-mix(in srgb,var(--roi-text) 74%,var(--roi-surface));
        --roi-info:#93c5fd; --roi-warning:#fde047; --roi-success:#86efac;
        --roi-danger:#fda4af; --roi-damage:#f9a8d4; --roi-shadow:rgba(0,0,0,.55);
        --roi-info-soft:color-mix(in srgb,var(--roi-info) 16%,var(--roi-surface));
        --roi-warn-soft:color-mix(in srgb,var(--roi-warning) 16%,var(--roi-surface));
        --roi-ok-soft:color-mix(in srgb,var(--roi-success) 15%,var(--roi-surface));
        --roi-danger-soft:color-mix(in srgb,var(--roi-danger) 16%,var(--roi-surface));
        --roi-btn-bg:color-mix(in srgb,var(--roi-panel) 78%,var(--roi-selected));
        --roi-btn-primary:var(--roi-title); --roi-btn-primary-text:var(--roi-title-text);
        --roi-backdrop:rgba(8,11,18,.68);
        --roi-scheme:dark; --roi-ref-glow:0 0 5px color-mix(in srgb,currentColor 45%,transparent);
        --roi-ref-4:#93c5fd; --roi-ref-5:#6ee7b7; --roi-ref-6:#bef264;
        --roi-ref-7:#fde047; --roi-ref-8:#fdba74; --roi-ref-9:#fda4af; --roi-ref-10:#ff91ad;
      }
      #ro-helper-hud, #roi-helper-mvp-panel, [data-roi-party-move-dialog], [data-roi-dialog], .roi-dialog, .roi-context-menu { color-scheme:var(--roi-scheme); }
      dialog.roi-dialog::backdrop, dialog[data-roi-dialog]::backdrop, dialog[data-roi-party-move-dialog]::backdrop, dialog[data-roi-mail]::backdrop { background:var(--roi-backdrop); backdrop-filter:blur(2px); }
      .roi-btn:focus-visible, .ro-tab:focus-visible, #ro-min-btn:focus-visible, #ro-fab:focus-visible,
      .roi-input:focus-visible, .roi-select:focus-visible, .roi-disclosure > summary:focus-visible, .roi-chip:focus-visible,
      #pane-cfg :is(input,select,textarea):focus-visible, #pane-lot select:focus-visible { outline:var(--roi-focus); outline-offset:2px; }
      @media (prefers-reduced-motion:reduce) {
        .roi-btn, .ro-tab, .ro-char-row, .roi-chip, .roi-rf-chip, .roi-menu-item,
        .roi-disclosure > summary::before, [data-roi-supply] > summary::before { transition:none !important; }
      }
      .roi-toolbar { display:flex; flex-wrap:wrap; align-items:center; gap:var(--roi-sp-2); padding:var(--roi-sp-2) 10px; background:var(--roi-panel); border:1px solid var(--roi-edge-soft); border-left:3px solid var(--roi-info); border-radius:var(--roi-radius-sm); font-size:var(--roi-fs-sm); color:var(--roi-text); box-sizing:border-box; }
      .roi-toolbar-warn { border-left-color:var(--roi-warning); }
      .roi-disclosure { background:var(--roi-surface); border:1px solid var(--roi-edge-soft); border-radius:var(--roi-radius-sm); color:var(--roi-text); min-width:0; overflow:hidden; }
      .roi-disclosure > summary { display:flex; align-items:center; gap:var(--roi-sp-2); padding:var(--roi-sp-2) 10px; background:var(--roi-title); color:var(--roi-title-text); font-weight:700; font-size:var(--roi-fs-md); cursor:pointer; user-select:none; list-style:none; }
      .roi-disclosure > summary::-webkit-details-marker { display:none; }
      .roi-disclosure > summary::before { content:'▸'; display:inline-block; font-size:var(--roi-fs-xs); color:var(--roi-muted); transition:transform .15s ease; flex:none; }
      .roi-disclosure[open] > summary { border-bottom:1px solid var(--roi-edge-soft); }
      .roi-disclosure[open] > summary::before { transform:rotate(90deg); }
      .roi-btn { display:inline-flex; align-items:center; justify-content:center; gap:var(--roi-sp-1); min-height:26px; padding:4px 10px; border-radius:var(--roi-radius-sm); border:1px solid var(--roi-edge); background:var(--roi-btn-bg); color:var(--roi-text); font:inherit; font-size:var(--roi-fs-md); font-weight:600; line-height:1.25; cursor:pointer; transition:background .15s ease, border-color .15s ease, color .15s ease, transform .1s ease; }
      .roi-btn:hover { background:var(--roi-hover); border-color:var(--roi-frame); }
      .roi-btn:active { transform:translateY(0.5px); }
      .roi-btn:disabled { opacity:.55; cursor:not-allowed; }
      .roi-btn-sm { min-height:24px; padding:2px 7px; font-size:var(--roi-fs-xs); }
      .roi-btn-ghost { background:transparent; border-color:transparent; color:var(--roi-muted); }
      .roi-btn-ghost:hover { background:var(--roi-hover); border-color:var(--roi-edge-soft); color:var(--roi-text); }
      .roi-btn-primary { background:var(--roi-btn-primary); color:var(--roi-btn-primary-text); border-color:var(--roi-frame); }
      .roi-btn-primary:hover { background:color-mix(in srgb,var(--roi-btn-primary) 82%,var(--roi-selected)); }
      .roi-btn-warn { background:var(--roi-warn-soft); color:var(--roi-warning); border-color:color-mix(in srgb,var(--roi-warning) 45%,var(--roi-edge)); }
      .roi-btn-warn:hover { background:color-mix(in srgb,var(--roi-warning) 22%,var(--roi-surface)); }
      .roi-btn-ok { background:var(--roi-ok-soft); color:var(--roi-success); border-color:color-mix(in srgb,var(--roi-success) 45%,var(--roi-edge)); }
      .roi-btn-ok:hover { background:color-mix(in srgb,var(--roi-success) 22%,var(--roi-surface)); }
      .roi-btn-danger { background:var(--roi-danger-soft); color:var(--roi-danger); border-color:color-mix(in srgb,var(--roi-danger) 45%,var(--roi-edge)); }
      .roi-btn-danger:hover { background:color-mix(in srgb,var(--roi-danger) 22%,var(--roi-surface)); }
      .roi-chip { display:inline-flex; align-items:center; gap:var(--roi-sp-1); min-height:26px; padding:2px 9px; border-radius:999px; border:1px solid var(--roi-edge-soft); background:var(--roi-inset); color:var(--roi-text); font-size:var(--roi-fs-sm); line-height:1.35; white-space:nowrap; cursor:pointer; user-select:none; transition:background .15s ease, border-color .15s ease, color .15s ease; }
      .roi-chip:hover { border-color:var(--roi-edge); background:var(--roi-hover); }
      .roi-chip input[type="checkbox"] { margin:0; accent-color:var(--roi-info); cursor:pointer; }
      .roi-chip:has(input:checked), .roi-chip[aria-pressed="true"] { background:var(--roi-info-soft); border-color:color-mix(in srgb,var(--roi-info) 45%,var(--roi-edge)); color:var(--roi-info); font-weight:600; }
      .roi-pill { display:inline-flex; align-items:center; gap:var(--roi-sp-1); padding:1px 8px; border-radius:999px; background:var(--roi-inset); border:1px solid var(--roi-edge-soft); color:var(--roi-muted); font-size:var(--roi-fs-xs); font-weight:600; font-variant-numeric:tabular-nums; white-space:nowrap; }
      .roi-pill[data-tone="info"] { background:var(--roi-info-soft); border-color:color-mix(in srgb,var(--roi-info) 42%,var(--roi-edge-soft)); color:var(--roi-info); }
      .roi-pill[data-tone="ok"] { background:var(--roi-ok-soft); border-color:color-mix(in srgb,var(--roi-success) 42%,var(--roi-edge-soft)); color:var(--roi-success); }
      .roi-pill[data-tone="warn"] { background:var(--roi-warn-soft); border-color:color-mix(in srgb,var(--roi-warning) 42%,var(--roi-edge-soft)); color:var(--roi-warning); }
      .roi-pill[data-tone="danger"] { background:var(--roi-danger-soft); border-color:color-mix(in srgb,var(--roi-danger) 42%,var(--roi-edge-soft)); color:var(--roi-danger); }
      .roi-pill[data-tone="muted"] { background:var(--roi-inset); border-color:var(--roi-edge-soft); color:var(--roi-muted); }
      .roi-input, .roi-select { height:26px; box-sizing:border-box; padding:0 7px; border:1px solid var(--roi-edge); border-radius:5px; background:var(--roi-inset); color:var(--roi-text); font:inherit; font-size:var(--roi-fs-md); }
      .roi-input:disabled, .roi-select:disabled { opacity:.55; cursor:not-allowed; }
      dialog.roi-dialog { position:fixed; inset:0; margin:auto; padding:0; width:min(540px,calc(100vw - 24px)); max-height:86vh; max-height:86dvh; border:1px solid var(--roi-frame); border-radius:var(--roi-radius); background:var(--roi-surface); color:var(--roi-text); box-shadow:0 16px 48px var(--roi-shadow); font-size:var(--roi-fs-base); box-sizing:border-box; overflow:hidden; }
      dialog.roi-dialog[open] { display:flex; flex-direction:column; }
      .roi-dialog-head { display:flex; align-items:center; justify-content:space-between; gap:var(--roi-sp-3); padding:10px var(--roi-sp-5); background:var(--roi-title); color:var(--roi-title-text); border-bottom:1px solid var(--roi-edge); font-weight:700; font-size:var(--roi-fs-lg); flex:none; }
      .roi-dialog-body { flex:1 1 auto; min-height:0; overflow:auto; padding:var(--roi-sp-4) var(--roi-sp-5); display:flex; flex-direction:column; gap:var(--roi-sp-3); scrollbar-width:thin; }
      .roi-dialog-foot { display:flex; align-items:center; justify-content:flex-end; gap:var(--roi-sp-3); padding:10px var(--roi-sp-5); background:var(--roi-panel); border-top:1px solid var(--roi-edge-soft); flex:none; }
      .roi-status { margin:0; padding:var(--roi-sp-2) 10px; border-radius:var(--roi-radius-sm); background:var(--roi-info-soft); border:1px solid color-mix(in srgb,var(--roi-info) 30%,var(--roi-edge-soft)); color:var(--roi-info); font-size:var(--roi-fs-sm); line-height:1.4; }
      .roi-status[data-state="ok"], .roi-status[data-tone="ok"] { background:var(--roi-ok-soft); border-color:color-mix(in srgb,var(--roi-success) 38%,var(--roi-edge-soft)); color:var(--roi-success); }
      .roi-status[data-state="warn"], .roi-status[data-tone="warn"] { background:var(--roi-warn-soft); border-color:color-mix(in srgb,var(--roi-warning) 38%,var(--roi-edge-soft)); color:var(--roi-warning); }
      .roi-status[data-state="error"], .roi-status[data-tone="danger"] { background:var(--roi-danger-soft); border-color:color-mix(in srgb,var(--roi-danger) 38%,var(--roi-edge-soft)); color:var(--roi-danger); }
      .roi-status:empty { display:none; }
      .roi-context-menu { position:fixed; z-index:var(--roi-z-overlay); min-width:176px; max-width:min(280px,calc(100vw - 16px)); padding:var(--roi-sp-1); background:var(--roi-surface); color:var(--roi-text); border:1px solid var(--roi-frame); border-radius:var(--roi-radius-sm); box-shadow:0 10px 28px var(--roi-shadow); display:flex; flex-direction:column; gap:2px; font-size:var(--roi-fs-md); }
      .roi-menu-head { padding:var(--roi-sp-1) var(--roi-sp-3) var(--roi-sp-2); margin-bottom:2px; border-bottom:1px solid var(--roi-divider); color:var(--roi-title-text); font-weight:700; font-size:var(--roi-fs-sm); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      .roi-menu-item { display:flex; align-items:center; gap:var(--roi-sp-2); width:100%; min-height:26px; padding:var(--roi-sp-1) var(--roi-sp-3); border:0; border-radius:4px; background:transparent; color:var(--roi-text); font:inherit; font-size:var(--roi-fs-md); text-align:left; cursor:pointer; transition:background .12s ease, color .12s ease; }
      .roi-menu-item:hover { background:var(--roi-selected); color:var(--roi-title-text); }
      .roi-menu-item:focus-visible { outline:var(--roi-focus); outline-offset:-2px; background:var(--roi-selected); color:var(--roi-title-text); }
      .roi-menu-item:disabled { opacity:.5; cursor:not-allowed; }
      .roi-menu-sep { border-top:1px solid var(--roi-divider); margin-top:2px; padding-top:4px; }
      .roi-pm-list { max-height:46vh; overflow:auto; border:1px solid var(--roi-edge-soft); border-radius:var(--roi-radius-sm); padding:var(--roi-sp-2) 10px; background:var(--roi-inset); scrollbar-width:thin; }
      .roi-pm-row { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1.2fr) auto; align-items:center; gap:var(--roi-sp-2) var(--roi-sp-3); padding:5px 0; border-bottom:1px dashed var(--roi-divider); font-size:var(--roi-fs-md); }
      .roi-pm-row:last-child { border-bottom:0; }
      .roi-pm-who { font-weight:600; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .roi-pm-path { color:var(--roi-muted); min-width:0; overflow-wrap:anywhere; font-size:var(--roi-fs-sm); }
      @media (max-width:480px) {
        .roi-pm-row { grid-template-columns:minmax(0,1fr) auto; }
        .roi-pm-path { grid-column:1 / -1; order:2; }
      }
      .roi-loot-panel { flex-basis:100%; display:grid; grid-template-columns:minmax(56px,auto) minmax(0,1fr) auto; gap:var(--roi-sp-2); align-items:center; width:100%; margin-top:var(--roi-sp-2); box-shadow:0 2px 8px var(--roi-shadow); }
      select[aria-label="怪物控制：加入怪物"] optgroup[label="這張地圖"] > option,
      td.mc-name[data-roi-local-monster] { color:var(--roi-success); font-weight:bold; }
      td.mc-name[data-roi-local-monster]::after { content:"本圖"; font-size:.85em; margin-inline-start:.4em; }
      [data-roi-browse-hidden], [data-roi-native-fold] { display: none !important; }
      table[data-roi-town-results] { display: block; overflow: auto; }
      table[data-roi-town-results] > :is(thead, tbody) > tr > :first-child:not([colspan]) { width: 100%; }
      nav.xp-menubar[aria-label="主選單"],
      nav.xp-menubar[aria-label="主選單"] > .xp-menu-group { flex-wrap:wrap !important; min-width:0; max-width:100%; }
      nav.xp-menubar[aria-label="主選單"] .xp-menu-item { flex-shrink:0; white-space:nowrap; }
      @keyframes roi-stop-pulse { to { outline-offset:4px; outline-color:transparent; } }
      #ro-fab.roi-stop-alert { outline:3px solid var(--roi-danger); animation:roi-stop-pulse 1.2s ease-out infinite; }
      @media (prefers-reduced-motion:reduce) { #ro-fab.roi-stop-alert { animation:none; } }
      [data-roi-wh-pin-search] { flex:none; inline-size:16px; padding:0; border:0; background:transparent; color:inherit; line-height:1; cursor:pointer; }
      html:not([data-roi-money-off]) .roi-mc-text { color: var(--roi-mc) !important; font-weight: bold !important; font-variant-numeric: tabular-nums; }
      html:not([data-roi-money-off]):is(.night,[data-info-night]) .roi-mc-text { color: var(--roi-mn) !important; -webkit-text-fill-color: currentColor !important; }
      .roi-mkt-row:hover { background:var(--roi-info-soft) !important; }
      table.roi-market-table { width:100% !important; table-layout:fixed !important; }
      table.roi-market-table tr > [data-roi-market-col] { box-sizing:border-box !important; }
      table.roi-market-table tr > [data-roi-market-col="item"] { width:auto !important; }
      table.roi-market-table tr > [data-roi-market-col="price"] { position:relative !important; width:180px !important; padding-right:48px !important; text-align:right !important; white-space:nowrap !important; }
      table.roi-market-table tr > [data-roi-market-col="stock"] { width:65px !important; text-align:right !important; white-space:nowrap !important; }
      table.roi-market-table tr > [data-roi-market-col="input"] { width:85px !important; text-align:right !important; white-space:nowrap !important; }
      table.roi-market-table tr > [data-roi-market-col="input-stock"] { width:150px !important; text-align:right !important; white-space:nowrap !important; }
      table.roi-market-table tr > [data-roi-market-col^="input"] input[type="number"] { width:64px !important; max-width:100% !important; box-sizing:border-box !important; }
      table.roi-market-table td[data-roi-market-col="price"] > button[data-roi-price-search] { position:absolute; right:22px; top:50%; transform:translateY(-50%); width:21px; height:21px; padding:0; border:0; background:transparent; color:var(--roi-info) !important; font:14px sans-serif; cursor:pointer; }
      @media(max-width:600px) {
        table.roi-market-table tr > [data-roi-market-col="price"] { width:135px !important; }
        table.roi-market-table tr > [data-roi-market-col="stock"] { width:45px !important; }
        table.roi-market-table tr > [data-roi-market-col="input"] { width:65px !important; }
        table.roi-market-table tr > [data-roi-market-col="input-stock"] { width:110px !important; }
        table.roi-market-table tr > [data-roi-market-col^="input"] input[type="number"] { width:52px !important; }
      }
      li[data-roi-wh-locked] { background:linear-gradient(90deg,var(--roi-warn-soft),transparent 85%)!important; border-left-width:3px!important; border-left-style:solid!important; border-left-color:var(--roi-warning)!important; padding-left:4px!important; }
      button[data-roi-wh-badge="lock"] { background:var(--roi-warn-soft)!important; color:var(--roi-warning)!important; border:1px solid color-mix(in srgb,var(--roi-warning) 55%,var(--roi-edge))!important; border-radius:4px!important; padding:0 5px!important; margin:0 4px!important; font-size:11px!important; font-weight:bold!important; cursor:pointer!important; }
      button[data-roi-wh-badge="unlock"] { background:transparent!important; color:var(--roi-muted)!important; border:1px dashed var(--roi-edge)!important; border-radius:4px!important; padding:0 4px!important; margin:0 4px!important; font-size:11px!important; opacity:0.65; cursor:pointer!important; }
      [data-ro-ref-tier="4"]  { color: var(--roi-ref-4) !important; font-weight: 600 !important; }
      [data-ro-ref-tier="5"]  { color: var(--roi-ref-5) !important; font-weight: 600 !important; }
      [data-ro-ref-tier="6"]  { color: var(--roi-ref-6) !important; font-weight: 700 !important; }
      [data-ro-ref-tier="7"]  { color: var(--roi-ref-7) !important; font-weight: 700 !important; text-shadow: var(--roi-ref-glow) !important; }
      [data-ro-ref-tier="8"]  { color: var(--roi-ref-8) !important; font-weight: 800 !important; text-shadow: var(--roi-ref-glow) !important; }
      [data-ro-ref-tier="9"]  { color: var(--roi-ref-9) !important; font-weight: 800 !important; text-shadow: var(--roi-ref-glow) !important; }
      [data-ro-ref-tier="10"] { color: var(--roi-ref-10) !important; font-weight: 900 !important; text-shadow: var(--roi-ref-glow) !important; background: linear-gradient(90deg, rgba(255,45,85,0.22), rgba(250,204,21,0.18)) !important; border-radius: 4px !important; padding: 0 5px !important; border: 1px solid rgba(255,215,0,0.65) !important; }
      #ro-helper-hud { position:fixed; top:48px; right:14px; z-index:2147483646; font-family:system-ui,-apple-system,"Microsoft JhengHei",sans-serif; user-select:none; touch-action:none; }
      #ro-helper-hud[data-roi-hud-yield] { pointer-events:none; }
      #ro-helper-hud[data-roi-hud-yield] > #ro-hud-card { visibility:hidden; pointer-events:none; }
      #ro-helper-hud[data-roi-hud-yield] > #ro-fab { display:flex !important; position:fixed; left:var(--roi-hud-yield-x); top:var(--roi-hud-yield-y); pointer-events:auto; cursor:pointer !important; }
      li[data-roi-favorite-pending] > div, [data-roi-favorite-pending] > [role="region"][aria-label="倉庫物品資訊"] { display:none !important; }
      #ro-hud-card { background:var(--roi-surface); backdrop-filter:blur(10px); color:var(--roi-text); border:1px solid var(--roi-frame); border-radius:var(--roi-radius); box-sizing:border-box; width:min(360px,calc(100vw - 8px)); max-height:calc(100vh - 8px); max-height:calc(100dvh - 8px); box-shadow:0 12px 32px var(--roi-shadow); font-size:12px; line-height:1.45; overflow:auto; }
      #ro-drag { position:sticky; top:0; z-index:1; display:flex; justify-content:space-between; align-items:center; gap:8px; padding:8px 11px; background:var(--roi-title); border-bottom:1px solid var(--roi-edge); font-weight:700; font-size:12.5px; letter-spacing:.01em; color:var(--roi-title-text); cursor:move; }
      #ro-min-btn { background:color-mix(in srgb,var(--roi-title-text) 12%,transparent); color:var(--roi-title-text); border:1px solid color-mix(in srgb,var(--roi-title-text) 22%,transparent); border-radius:var(--roi-radius-sm); padding:2px 8px; cursor:pointer; font-weight:700; line-height:1.2; transition:background .15s ease; }
      #ro-min-btn:hover { background:color-mix(in srgb,var(--roi-title-text) 22%,transparent); }
      .ro-tabs { display:flex; gap:2px; padding:4px 6px 0; background:var(--roi-panel); border-bottom:1px solid var(--roi-edge); }
      .ro-tab { flex:1; text-align:center; padding:6px 4px 7px; cursor:pointer; color:var(--roi-muted); font-weight:600; font-size:11.5px; border-radius:6px 6px 0 0; border-bottom:2px solid transparent; transition:background .15s ease, color .15s ease, border-color .15s ease; white-space:nowrap; }
      .ro-tab:hover { color:var(--roi-text); background:var(--roi-hover); }
      .ro-tab.active { color:var(--roi-title-text); border-bottom-color:var(--roi-info); background:var(--roi-surface); font-weight:700; }
      .ro-pane { display:none; padding:10px 11px 11px; max-height:420px; overflow-y:auto; touch-action:pan-y; scrollbar-width:thin; }
      .ro-pane.active { display:block; }
      .ro-box { background:var(--roi-panel); border:1px solid var(--roi-edge-soft); border-radius:8px; padding:8px 10px; transition:border-color .15s ease; }
      #roi-hud-metrics .ro-box:hover { border-color:var(--roi-edge); }
      #roi-hud-metrics { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:6px; margin-bottom:8px; }
      #roi-hud-metrics[data-columns="one"] { grid-template-columns:minmax(0,1fr); }
      @media (max-width:420px) {
        #roi-hud-metrics[data-columns="auto"] { grid-template-columns:minmax(0,1fr); }
      }
      #roi-hud-metrics[data-view="compact"] { gap:5px; }
      #roi-hud-metrics[data-view="compact"] .ro-box { padding:5px 8px; }
      #roi-hud-metrics [data-roi-metric] { min-width:0; overflow-wrap:anywhere; }
      #roi-hud-metrics [data-roi-metric] > div { font-variant-numeric:tabular-nums; }
      .ro-char-bar { display:flex; justify-content:space-between; align-items:center; gap:8px; padding:0 2px 7px; margin-bottom:8px; border-bottom:1px solid var(--roi-edge-soft); font-size:11.5px; }
      .ro-char-row { display:flex; justify-content:space-between; align-items:center; gap:8px; background:var(--roi-panel); padding:7px 10px; border:1px solid var(--roi-edge-soft); border-left-width:3px; border-radius:7px; margin-bottom:6px; transition:border-color .15s ease, background .15s ease; }
      .ro-char-row:hover { background:var(--roi-hover); border-color:var(--roi-edge); }
      .ro-status-pill { flex:none; padding:2px 7px; border-radius:999px; font-size:11px; font-weight:700; white-space:nowrap; }
      #pane-lot fieldset.ro-box { margin:0 0 8px; display:grid; gap:6px; }
      #pane-lot fieldset.ro-box legend { color:var(--roi-title-text); font-weight:700; font-size:11.5px; padding:0 4px; }
      #pane-lot details { border:1px solid var(--roi-edge-soft); border-radius:6px; background:var(--roi-inset); padding:4px 7px; }
      #pane-lot details summary { cursor:pointer; font-weight:600; font-size:11.5px; color:var(--roi-text); }
      #u-mvp-combat { display:grid; gap:3px; font-size:11px; color:var(--roi-info); font-variant-numeric:tabular-nums; }
      #u-rlist, #u-llist { background:var(--roi-inset); padding:7px 9px; border-radius:7px; border:1px solid var(--roi-edge-soft); font-size:11.5px; scrollbar-width:thin; }
      [data-ro-metric-setting], #roi-char-filters { display:flex; align-items:center; gap:6px; }
      [data-ro-metric-setting] label { flex:1; min-width:0; }
      #roi-char-filters { flex-wrap:wrap; margin-bottom:8px; font-size:11.5px; color:var(--roi-muted); }
      #pane-cfg > details { min-inline-size:0; margin:0 0 6px; }
      #pane-cfg > details[open] > label { margin-block:5px; }
      #pane-cfg label:has([data-ro-mirror]:disabled) { opacity:.68; }
      #pane-cfg legend { color:var(--roi-title-text); font-weight:700; font-size:11.5px; padding:0 4px; }
      #pane-cfg label { display:flex; align-items:center; flex-wrap:wrap; gap:5px; font-size:11.5px; }
      #pane-cfg label > input { margin:0 3px 0 0; accent-color:var(--roi-info); }
      #pane-cfg input[type="number"], #pane-cfg select, #pane-lot select { color:var(--roi-text); background:var(--roi-inset); border:1px solid var(--roi-edge); border-radius:5px; padding:2px 6px; font:inherit; font-size:11.5px; }
      #pane-cfg input[type="number"] { width:7em; }
      [data-roi-supply] { background:var(--roi-surface); border:1px solid var(--roi-edge); border-radius:var(--roi-radius-sm); margin-bottom:8px; color:var(--roi-text); font-size:12px; color-scheme:var(--roi-scheme); min-height:0; overflow:auto; }
      [data-roi-supply] [hidden], [data-roi-refine-progress][hidden] { display:none !important; }
      [data-roi-supply] > summary { display:flex; align-items:center; gap:6px; padding:7px 10px; background:var(--roi-title); color:var(--roi-title-text); font-weight:700; font-size:12.5px; cursor:pointer; user-select:none; list-style:none; }
      [data-roi-supply] > summary::-webkit-details-marker { display:none; }
      [data-roi-supply] > summary::before { content:'▸'; display:inline-block; font-size:11px; color:var(--roi-muted); transition:transform .15s ease; }
      [data-roi-supply][open] { max-height:min(554px,60vh); max-height:min(554px,60dvh); scrollbar-gutter:stable; }
      [data-roi-supply][open] > summary { position:sticky; top:0; z-index:1; border-bottom:1px solid var(--roi-edge); }
      [data-roi-supply][open] > summary::before { transform:rotate(90deg); }
      .roi-rf-body { display:flex; flex-direction:column; gap:8px; padding:9px 10px; box-sizing:border-box; }
      .roi-rf-body > * { flex-shrink:0; }
      .roi-rf-section { background:var(--roi-panel); border:1px solid var(--roi-edge-soft); border-radius:var(--roi-radius-sm); padding:8px 10px; display:flex; flex-direction:column; gap:7px; }
      .roi-rf-head { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:6px 10px; padding-bottom:5px; border-bottom:1px solid var(--roi-edge-soft); }
      .roi-rf-title { display:inline-flex; align-items:center; gap:5px; font-weight:700; font-size:12px; color:var(--roi-title-text); }
      .roi-rf-head-meta { display:inline-flex; align-items:center; gap:6px; font-size:11.5px; color:var(--roi-muted); }
      .roi-rf-badge { display:inline-flex; align-items:center; padding:1px 8px; border-radius:999px; background:var(--roi-inset); border:1px solid var(--roi-edge-soft); color:var(--roi-muted); font-size:11px; font-weight:600; font-variant-numeric:tabular-nums; white-space:nowrap; }
      .roi-rf-badge[data-state="match"] { background:var(--roi-ok-soft); border-color:color-mix(in srgb,var(--roi-success) 42%,var(--roi-edge-soft)); color:var(--roi-success); }
      .roi-rf-badge[data-state="empty"] { background:var(--roi-warn-soft); border-color:color-mix(in srgb,var(--roi-warning) 42%,var(--roi-edge-soft)); color:var(--roi-warning); }
      .roi-rf-badge:empty { display:none; }
      .roi-rf-row { display:flex; flex-wrap:wrap; align-items:center; gap:6px 10px; }
      .roi-rf-range { display:inline-flex; align-items:center; gap:5px; white-space:nowrap; }
      .roi-rf-field { display:inline-flex; align-items:center; gap:5px; white-space:nowrap; }
      .roi-rf-lbl { color:var(--roi-muted); font-size:11.5px; font-weight:600; }
      .roi-rf-item-box { display:inline-flex; align-items:center; gap:5px; flex:1 1 170px; min-width:140px; }
      .roi-rf-item-box select { flex:1 1 auto; min-width:96px; }
      .roi-rf-icon { width:24px; height:24px; flex:none; object-fit:contain; border-radius:4px; background:var(--roi-inset); border:1px solid var(--roi-edge-soft); padding:1px; box-sizing:border-box; }
      .roi-rf-body :is(select, input[type="search"], input[type="number"]) { height:26px; box-sizing:border-box; padding:0 7px; border:1px solid var(--roi-edge); border-radius:5px; background:var(--roi-inset); color:var(--roi-text); font:inherit; font-size:12px; }
      .roi-rf-body :is(select, input[type="search"], input[type="number"]):focus-visible { outline:1.5px solid var(--roi-info); outline-offset:-1px; border-color:var(--roi-info); }
      .roi-rf-body input[type="search"] { flex:0 1 150px; min-width:110px; }
      .roi-rf-body input[type="number"] { width:44px; text-align:center; padding:0 3px; font-variant-numeric:tabular-nums; }
      .roi-rf-body [data-limits] input { width:66px; }
      .roi-rf-body [data-stop-hint][data-active="true"] { color:var(--roi-warning); }
      .roi-rf-body input[type="number"]:disabled { opacity:.5; cursor:not-allowed; }
      .roi-rf-body input[type="checkbox"] { margin:0; accent-color:var(--roi-info); cursor:pointer; }
      .roi-rf-chip { display:inline-flex; align-items:center; gap:4px; min-height:26px; padding:2px 9px; border-radius:999px; border:1px solid var(--roi-edge-soft); background:var(--roi-inset); color:var(--roi-text); font-size:11.5px; line-height:1.4; white-space:nowrap; cursor:pointer; user-select:none; transition:background .15s ease, border-color .15s ease, color .15s ease; }
      .roi-rf-chip:hover { border-color:var(--roi-edge); background:var(--roi-hover); }
      .roi-rf-chip:has(input:checked) { background:var(--roi-info-soft); border-color:color-mix(in srgb,var(--roi-info) 45%,var(--roi-edge)); color:var(--roi-info); font-weight:600; }
      .roi-rf-actions { position:sticky; bottom:0; z-index:1; display:flex; flex-wrap:wrap; align-items:center; gap:var(--roi-sp-2); padding:var(--roi-sp-2) 0 2px; background:var(--roi-panel); border-top:1px solid var(--roi-edge-soft); }
      .roi-rf-btn { padding:4px 10px; font-size:11.5px; }
      .roi-rf-status { padding:6px 9px; border-radius:6px; background:var(--roi-info-soft); border:1px solid color-mix(in srgb,var(--roi-info) 28%,var(--roi-edge-soft)); font-size:11.5px; color:var(--roi-info); line-height:1.4; }
      .roi-rf-status[data-state="error"] { background:var(--roi-danger-soft); border-color:color-mix(in srgb,var(--roi-danger) 38%,var(--roi-edge-soft)); color:var(--roi-danger); }
      .roi-rf-status:empty { display:none; }
      dialog[data-roi-mail] { position:fixed; inset:0; margin:auto; width:min(92vw,460px); max-height:88vh; padding:14px; border:1px solid var(--roi-edge); border-radius:10px; background:var(--roi-panel); color:var(--roi-text); box-sizing:border-box; }
      dialog[data-roi-mail].roi-dialog { padding:0; background:var(--roi-surface); border-color:var(--roi-frame); }
      dialog[data-roi-mail][open] { display:flex; flex-direction:column; gap:10px; }
      dialog[data-roi-mail].roi-dialog[open] { gap:0; }
      dialog[data-roi-mail] > div { overflow:auto; min-height:0; }
      dialog[data-roi-mail] label { display:grid; gap:3px; margin-bottom:6px; }
      dialog[data-roi-mail] ul { list-style:none; padding:0; }
      dialog[data-roi-mail] li { padding:4px; border-bottom:1px solid var(--roi-divider); }
      dialog[data-roi-mail] footer { display:flex; justify-content:flex-end; gap:6px; }
      dialog[data-roi-mail] > p { margin:0; max-height:18vh; overflow:auto; }
      #pane-cfg > details.roi-disclosure { padding:0; background:var(--roi-panel); }
      #pane-cfg > details.roi-disclosure > summary { padding:6px 10px; font-size:var(--roi-fs-md); }
      #pane-cfg > details.roi-disclosure[open] > summary { margin-bottom:6px; }
      #pane-cfg > details.roi-disclosure > :not(summary) { margin-inline:10px; }
      #pane-cfg > details.roi-disclosure > :last-child { margin-bottom:8px; }
      #c-settings-status:not(:empty) { margin-bottom:8px; }
      [data-roi-hammer] { margin-left:6px; padding:1px 6px; font-size:11.5px; line-height:1.25; }
      [data-roi-refine-progress] { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:6px 10px; border-top:1px solid var(--roi-edge); background:var(--roi-info-soft); font-size:11.5px; color:var(--roi-info); line-height:1.35; }
      [data-roi-refine-progress] > span { flex:1; min-width:0; overflow-wrap:anywhere; }
    `;
    if (!st.isConnected) document.head.appendChild(st);
    document.documentElement.toggleAttribute('data-roi-money-off', !state.moneyColor);

    const hud = document.createElement('div'); hud.id = 'ro-helper-hud';
    const initialMetrics = state[hudMetricPrefKey()];
    const metricKeys = [...new Set([...initialMetrics, ...Object.keys(hudMetricLabels)])];
    hud.innerHTML = `
      <div id="ro-fab" role="button" tabindex="0" aria-label="展開諾倫放置助手" style="display:${state.hudMin ? 'flex' : 'none'};width:44px;height:44px;border-radius:50%;background:var(--roi-title);border:1.5px solid var(--roi-frame);color:var(--roi-title-text);align-items:center;justify-content:center;font-size:20px;cursor:move;box-shadow:0 6px 20px var(--roi-shadow);" title="可拖曳移動｜點擊展開">⚡</div>
      <div id="ro-hud-card" style="display:${state.hudMin ? 'none' : 'block'};">
        <div id="ro-drag" title="按住可拖曳移動視窗">
          <span style="white-space:nowrap;">⚡ 諾倫助手 v3.7.0</span>
          <button id="ro-min-btn" type="button" aria-label="收合視窗" title="收合視窗">━</button>
        </div>
        <div class="ro-tabs" role="tablist" aria-label="助手分頁">
          <div class="ro-tab active" role="tab" tabindex="0" aria-selected="true" data-t="tel">📊 效率</div>
          <span data-roi-mvp-slot></span>
          <div class="ro-tab" role="tab" tabindex="0" aria-selected="false" data-t="chr">👥 分身</div>
          <div class="ro-tab" role="tab" tabindex="0" aria-selected="false" data-t="lot">🎒 掉寶</div>
          <div class="ro-tab" role="tab" tabindex="0" aria-selected="false" data-t="cfg">⚙️ 設定</div>
        </div>
        <div class="ro-pane active" id="pane-tel">
          <div class="ro-char-bar">
            <span>角色：<b id="u-name" style="color:var(--roi-info);">讀取中</b></span>
            <span id="u-time" style="color:var(--roi-success);font-weight:700;font-variant-numeric:tabular-nums;">⏱️ 00:00</span>
          </div>
          <div id="roi-craft-progress" class="roi-status" style="margin-bottom:8px;" hidden></div>
          <div id="roi-hud-metrics" data-view="${hudLayout.view}" data-columns="${hudLayout.columns}">
            ${metricKeys.map((key) => `<div class="ro-box" data-roi-metric="${key}" ${initialMetrics.includes(key) ? '' : 'hidden'}>
              <small style="color:var(--roi-muted);font-size:11px;" ${key === 'hitRate' ? 'title="只計已記錄起訖的交戰，從發現怪物到擊倒。搜尋與待機不計。"' : ''}>${hudMetricLabels[key]}</small>
              <div id="u-${key}" style="font-size:14px;font-weight:700;color:var(--roi-info);margin-top:2px;">0</div>
            </div>`).join('')}
          </div>
          <div style="display:flex;gap:6px;">
            <button id="b-pause" class="roi-btn roi-btn-warn" style="flex:1;">⏸️ 暫停監測</button>
            <button id="b-reset" class="roi-btn" style="flex:1;">🔄 歸零</button>
          </div>
        </div>
        <div class="ro-pane" id="pane-chr">
          <div class="ro-box" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <span style="color:var(--roi-muted);font-weight:600;">💰 帳號總 Zeny</span><b id="u-tzeny" style="color:var(--roi-warning);font-variant-numeric:tabular-nums;">待同步</b>
          </div>
          <div id="roi-char-filters">
            <label><input type="checkbox" data-ro-char-filter="charAttentionOnly"> 只看停止或異常</label>
            <label><input type="checkbox" data-ro-char-filter="charAttentionFirst"> 停止或異常置頂</label>
          </div>
          <div id="u-clist">同步中...</div>
        </div>
        <div class="ro-pane" id="pane-lot">
          <fieldset class="ro-box">
            <legend>MVP 紀錄（本次開頁）</legend>
            <label>查看首領 <select id="u-mvp-boss" class="xp-input"><option value="">全部 MVP</option></select></label>
            <div id="u-mvp-combat"></div>
            <details open><summary>MVP 戰鬥結果</summary><div id="u-mvp-battles" style="max-height:135px;overflow:auto;"></div></details>
            <details open><summary>MVP 掉落與獎勵</summary><div id="u-mvp-loot" style="max-height:135px;overflow:auto;"></div></details>
          </fieldset>
          <div id="u-rlist" style="margin-bottom:7px;max-height:80px;overflow:auto;color:var(--roi-warning);border-left:3px solid var(--roi-warning);">尚無稀有掉落...</div>
          <div id="u-llist" style="max-height:190px;overflow:auto;">尚無撿取紀錄...</div>
        </div>
        <div class="ro-pane" id="pane-cfg">

          <details class="ro-box roi-disclosure" data-ro-section="display"><summary>介面與提示</summary>
            <div data-roi-browser-menu hidden style="margin-bottom:8px;"></div>
            <label><input type="checkbox" data-ro-pref="itemHover"> 背包與倉庫物品懸浮提示</label>
            <label><input type="checkbox" data-ro-pref="marketHover"> 攤位商品懸浮提示</label>
            <label><input type="checkbox" data-ro-pref="moneyColor"> 金額分色</label>
            <label><input type="checkbox" data-ro-pref="sound"> 音效</label>
            <label><input type="checkbox" data-ro-pref="notify"> 桌面通知</label>
          <label title="未操作的視窗降低畫面更新頻率，精煉、搬運與警報照常運作"><input type="checkbox" data-ro-pref="smartPower"> 三開智慧節能模式</label>
          <label><input type="checkbox" data-ro-pref="hudAutoYield"> 技能加點時儀表盤自動讓位</label>
</details>
          <details class="ro-box roi-disclosure" data-ro-section="stats"><summary>戰鬥與分身統計</summary>
            <label><input type="checkbox" data-ro-pref="stopAlerts"> 分身停機通知</label>
            <label>此分頁版型 <select id="c-hud-view" class="xp-input">${hudOptions(hudViewOptions)}</select></label>
            <label>此分頁欄數 <select id="c-hud-columns" class="xp-input">${hudOptions(hudColumnOptions)}</select></label>
            <label>數字格式 <select id="c-hud-number" class="xp-input">${hudOptions(hudNumberFormats)}</select></label>
            <div id="roi-hud-metric-settings">
              ${Object.entries(hudMetricLabels).map(([key, label]) =>
                `<div data-ro-metric-setting="${key}">
                  <label><input type="checkbox" data-ro-metric-pref="${key}"> ${label}</label>
                  <button type="button" class="roi-btn" style="padding:2px 7px;font-size:11px;" aria-label="${label}上移" data-ro-metric-move="-1">↑</button>
                  <button type="button" class="roi-btn" style="padding:2px 7px;font-size:11px;" aria-label="${label}下移" data-ro-metric-move="1">↓</button>
                </div>`).join('')}
            </div>
          <label><input type="checkbox" data-ro-pref="charAttentionOnly"> 只看停止或異常</label>
            <label><input type="checkbox" data-ro-pref="charAttentionFirst"> 停止或異常置頂</label>
</details>
          <details class="ro-box roi-disclosure" data-ro-section="idle"><summary>掛機與怪物控制</summary><small data-ro-idle-owner></small>
            <label><input type="checkbox" id="c-rare-sync"> 隨地圖同步必撿稀有掉落</label>
            <label title="請先開啟該角色的道具與補給"><input type="checkbox" id="c-loot-sync"> 本角隨地圖自動設定戰利品（道具與補給開啟時）</label>
          <label>消耗品 <select data-ro-mirror="#roi-loot-category-consumable"></select></label>
            <label>裝備 <select data-ro-mirror="#roi-loot-category-equipment"></select></label>
            <label>卡片 <select data-ro-mirror="#roi-loot-category-card"></select></label>
            <label>其他 <select data-ro-mirror="#roi-loot-category-other"></select></label>
            <label>本角怪物同步 <select data-ro-mirror="[data-roi-mon-mode]"></select></label>
</details>
          <details class="ro-box roi-disclosure" data-ro-section="refine"><summary>背包與精煉</summary>
            <label><input type="checkbox" data-ro-pref="quickEquip"> 顯示背包列首快速穿脫按鈕</label>
            <label><input type="checkbox" data-ro-pref="smithEntry"> 顯示已學習的神工匠技能入口</label><label><input type="checkbox" data-ro-pref="refineMaster"> 顯示背包精煉大師與神工匠入口</label>
            <small data-ro-refine-owner></small><label>精煉處理方式 <select data-ro-mirror="[data-roi-supply] [data-refine-mode]"></select></label>
            <label>安全值以上用濃縮礦 <input type="checkbox" data-ro-mirror="[data-roi-supply] [data-rich]"></label>
            <label>背景續煉 <input type="checkbox" data-ro-mirror="[data-roi-supply] [data-roi-refine-background]"></label>
            <label>包含已穿戴 <input type="checkbox" data-ro-mirror="[data-roi-supply] [data-worn]"></label>
            <label>包含綁定 <input type="checkbox" data-ro-mirror="[data-roi-supply] [data-bound]"></label>
            <label>包含插卡 <input type="checkbox" data-ro-mirror="[data-roi-supply] [data-cards]"></label>
            <label>包含鍛造 <input type="checkbox" data-ro-mirror="[data-roi-supply] [data-forged]"></label>
            <label>神工匠技能模式 <select data-ro-mirror="[data-roi-supply] [data-mode]"></select></label>
            <label>神工匠背景補料 <input type="checkbox" data-ro-mirror="[data-roi-supply] [data-restock]"></label>
            <label>失敗繼續下一件 <input type="checkbox" data-ro-mirror="[data-roi-supply] [data-continue]"></label>
</details>
          <details class="ro-box roi-disclosure" data-ro-section="warehouse"><summary>倉庫與搬運</summary>
            <label><input type="checkbox" data-ro-pref="boxEntry"> 顯示連續開箱</label>
            <label><input type="checkbox" data-ro-pref="boxDeposit"> 開箱後自動存倉</label>
            <details id="roi-old-pins" hidden><summary>舊版倉庫自選</summary>
              <p>展開遊戲內的物品詳情，按「☆ 收藏」即可加入官方 ★ 分頁。下列為舊助手的本機清單。</p>
              <label><input type="checkbox" data-ro-pref="whProtectPins"> 清倉時保護這份舊清單</label>
              <select aria-label="舊版自選物品"></select>
              <button type="button" class="roi-btn" id="roi-remove-old-pin">從舊清單移除</button>
            </details>
            <label><input type="checkbox" data-ro-pref="whAutoEquipCard"> 舊版倉庫自動保護卡片、精煉或有洞裝備（新版依遊戲保護設定）</label>
            <label><input type="checkbox" id="c-price-lock"> 掛牌價自動保護</label>
            <label>保護門檻 <input type="number" id="c-price-threshold" min="1" max="1000000000000" step="1" value="${priceOptions.threshold}"> Zeny</label>
          <label><input type="checkbox" data-ro-pref="whProtect"> 倉庫助手保護</label>
            <label><input type="checkbox" data-ro-pref="quickFavorites"> 倉庫快捷收藏</label>
            <label><input type="checkbox" data-ro-pref="cartShortcut"> Ctrl／⌘ 快捷移入手推車</label>

          <div style="font-weight:700;color:var(--roi-title-text);margin-bottom:4px;font-size:11.5px;">🔒 自訂倉庫貴重保護詞 (由你決定)</div>
          <textarea id="i-words" rows="2" placeholder="例：布里刊, 亡者遺物, 神之金屬, 鋁" style="width:100%;box-sizing:border-box;background:var(--roi-inset);color:var(--roi-text);border:1px solid var(--roi-edge);border-radius:6px;padding:6px 8px;font:inherit;font-size:11.5px;user-select:text;"></textarea>
          <button id="b-save-words" class="roi-btn roi-btn-primary" style="width:100%;margin:6px 0 8px;">💾 儲存自訂貴重詞並套用至倉庫</button>
</details>
          <details class="ro-box roi-disclosure" data-ro-section="market"><summary>攤位與查價</summary>
            <label><input type="checkbox" data-ro-pref="marketCategories"> 顯示商品分類與比價</label>
            <label><input type="checkbox" data-ro-pref="marketAutoScan"> 進入市集自動掃描全市場</label>
            <label><input type="checkbox" data-ro-pref="marketHistory"> 記錄同規格最低掛牌價（本機 7 天）</label>
            <button type="button" class="roi-btn roi-btn-sm" data-clear-market-history>清除本機價格歷史</button>
            <label><input type="checkbox" data-ro-pref="marketQuickBuy"> 搜尋結果逐筆快速購買（核對品項與數量）</label>
            <label><input type="checkbox" data-ro-pref="townScroll"> 跨城查價結果超過五筆時捲動</label>
            <label><input type="checkbox" data-ro-pref="priceSearch"> 攤位價格旁顯示查價按鈕</label>
            <label><input type="checkbox" data-ro-pref="mktUpperFold"> 收折手推車、開攤及紀錄</label>
            <label><input type="checkbox" id="c-market-min"> 只顯示同規格最低價</label>
          <label>只看收藏 <input type="checkbox" data-ro-mirror="#roi-mkt-favorites"></label>
</details>
          <details class="ro-box roi-disclosure" data-ro-section="mvp"><summary>MVP 與隊伍</summary>
            <label><input type="checkbox" data-ro-pref="rotationEntry"> 顯示原生地圖輪替助手</label><label><input type="checkbox" data-ro-pref="mvpBadge"> MVP 重生時段提示</label>
            <label><input type="checkbox" data-ro-pref="mvpMergeRoster"> 合併同帳號分身紀錄</label>
            <label><input type="checkbox" data-ro-pref="partyMoveEntry"> 顯示隊伍換圖工具</label>
            <button type="button" class="roi-btn" data-ro-rotation-options>編排 MVP 地圖輪替</button>
</details>
          <details class="ro-box roi-disclosure" data-ro-section="menu"><summary>物品右鍵與寄送</summary>
            <label><input type="checkbox" data-ro-pref="itemMenu"> 使用物品右鍵選單</label>
            <label><input type="checkbox" data-ro-pref="menuMail"> 倉庫單件與批量寄送</label>
            <label><input type="checkbox" data-ro-pref="menuSearch"> 跨城查同款</label>
            <label><input type="checkbox" data-ro-pref="menuFavorite"> 收藏</label>
            <label><input type="checkbox" data-ro-pref="menuBox"> 開箱</label>
            <label><input type="checkbox" data-ro-pref="menuHammer"> 用神工匠精練</label>
            <label><input type="checkbox" data-ro-pref="menuBatch"> 勾選同種物品</label>
            <label><input type="checkbox" data-ro-pref="menuCopy"> 複製名稱與道具 ID</label>
</details>
          <details class="ro-box roi-disclosure" data-ro-section="backup"><summary>資料與備份</summary>
            <div style="display:flex;gap:6px;">
            <button id="b-exp-json" class="roi-btn" style="flex:1;">📤 匯出備份</button>
            <button id="b-imp-json" class="roi-btn" style="flex:1;">📥 匯入還原</button>
            <input type="file" id="i-imp-file" accept=".json" style="display:none;">
          </div>
          </details>
          <div id="c-settings-status" class="roi-status" data-state="warn" role="status"></div>

        </div>
      </div>
    `;
    hud.querySelector('#i-words').value = state.customProtectWords.join(', ');
    state.renderedLootRev = -1;
    document.body.appendChild(hud);
    const mvpSlot = hud.querySelector('[data-roi-mvp-slot]');
    if (mvpRadar) mvpSlot.replaceWith(mvpRadar.button);
    else mvpSlot.remove();

    function attachBrowserMenu() {
      const menu = document.getElementById('mgm-userscript-menu');
      const slot = hud.querySelector('[data-roi-browser-menu]');
      if (!menu || menu.parentElement === slot) return Boolean(menu);
      menu.style.cssText = 'position:relative;top:auto;right:auto;z-index:2;font:12px system-ui;color:var(--roi-text);';
      slot.append(menu);
      slot.hidden = false;
      return true;
    }
    if (!attachBrowserMenu()) {
      const observer = browserMenuObserver = new MutationObserver(() => {
        if (attachBrowserMenu()) { observer.disconnect(); if (browserMenuObserver === observer) browserMenuObserver = null; }
      });
      observer.observe(document.body, { childList: true });
    }

    let yieldDismissed = false;
    const intersects = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    function syncHudYield(hudRect) {
      if (document.hidden || !hud.isConnected) return;
      const controls = [...document.querySelectorAll(hudSkillControls)]
        .filter(el => visible(el) && getComputedStyle(el).visibility === 'visible');
      const rects = controls.map(el => el.getBoundingClientRect())
        .filter(rect => rect.right > 0 && rect.bottom > 0 && rect.left < innerWidth && rect.top < innerHeight &&
          rect.right > rect.left && rect.bottom > rect.top);
      if (!controls.length) yieldDismissed = false;
      if (state.hudAutoYield === false || state.hudMin || yieldDismissed || !rects.length ||
          !rects.some(rect => intersects(rect, hudRect ??= hud.getBoundingClientRect()))) {
        hud.removeAttribute('data-roi-hud-yield');
        return;
      }

      // Keep the card in layout so the original footprint remains measurable while yielded.
      const size = 50, edge = 4; // The floating button is 46px plus two 2px borders.
      const maxX = Math.max(0, innerWidth - size - edge);
      const maxY = Math.max(0, innerHeight - size - edge);
      const xs = [maxX, edge, ...rects.map(rect => rect.left - size)];
      const ys = [edge, maxY, ...rects.map(rect => rect.bottom)];
      let spot;
      for (const y of ys) {
        if (y < 0 || y > maxY) continue;
        const x = xs.find(x => x >= 0 && x <= maxX &&
          !rects.some(rect => intersects(rect, { left: x, top: y, right: x + size, bottom: y + size })));
        if (x !== undefined) { spot = { x, y }; break; }
      }
      const left = (spot?.x ?? maxX) + 'px', top = (spot?.y ?? 0) + 'px';
      if (hud.style.getPropertyValue('--roi-hud-yield-x') !== left) hud.style.setProperty('--roi-hud-yield-x', left);
      if (hud.style.getPropertyValue('--roi-hud-yield-y') !== top) hud.style.setProperty('--roi-hud-yield-y', top);
      hud.toggleAttribute('data-roi-hud-yield', true);
    }

    function clampHud(left, top, { width, height }) {
      const edge = 4;
      const maxLeft = innerWidth - width - edge;
      const maxTop = innerHeight - height - edge;
      return {
        left: Math.min(Math.max(0, maxLeft), Math.max(edge, left)),
        top: Math.min(Math.max(0, maxTop), Math.max(edge, top))
      };
    }

    function writeHudPosition({ left, top }) {
      hud.style.right = 'auto';
      hud.style.left = left + 'px';
      hud.style.top = top + 'px';
    }

    function fitHud() {
      if (!hud.isConnected || document.hidden) return;
      const rect = hud.getBoundingClientRect();
      const { left, top } = state.hudPos || {};
      const position = clampHud(Number.isFinite(left) ? left : innerWidth - rect.width - 14,
        Number.isFinite(top) ? top : 48, rect);
      syncHudYield({ ...position, right: position.left + rect.width, bottom: position.top + rect.height });
      writeHudPosition(position);
    }

    fitHud();
    hudFit = fitHud;
    hudYield = () => syncHudYield();
    hudSizeObserver = new ResizeObserver(fitHud);
    hudSizeObserver.observe(hud);

    const bindDrag = (handle, onClick) => {
      let dragging = false, moved = false, sx = 0, sy = 0, ox = 0, oy = 0;
      const finishDrag = (e, cancelled) => {
        if (!dragging) return;
        dragging = false;
        if (e && handle.hasPointerCapture?.(e.pointerId)) {
          try { handle.releasePointerCapture(e.pointerId); } catch {}
        }
        if (moved) {
          if (!hud.hasAttribute('data-roi-hud-yield')) { savePrefs(); syncHudYield(); }
        } else if (!cancelled && onClick) onClick();
      };
      handle.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button')) return;
        dragging = true; moved = false;
        const rect = hud.getBoundingClientRect();
        sx = e.clientX; sy = e.clientY; ox = rect.left; oy = rect.top;
        handle.setPointerCapture(e.pointerId);
      });
      handle.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        const dx = e.clientX - sx, dy = e.clientY - sy;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
        if (!moved || hud.hasAttribute('data-roi-hud-yield')) return;
        state.hudPos = clampHud(ox + dx, oy + dy, hud.getBoundingClientRect());
        writeHudPosition(state.hudPos);
      });
      handle.addEventListener('pointerup', (e) => finishDrag(e, false));
      handle.addEventListener('pointercancel', (e) => finishDrag(e, true));
      handle.addEventListener('lostpointercapture', (e) => finishDrag(e, true));
    };

    const setMin = (m) => {
      if (!m && hud.hasAttribute('data-roi-hud-yield')) {
        yieldDismissed = true;
        syncHudYield();
        return;
      }
      if (!m) {
        clearTransientCharAlerts();
        document.getElementById('ro-fab').classList.remove('roi-stop-alert');
      }
      state.hudMin = m; savePrefs();
      document.getElementById('ro-hud-card').style.display = m ? 'none' : 'block';
      document.getElementById('ro-fab').style.display = m ? 'flex' : 'none';
      fitHud();
    };
    const fabEl = document.getElementById('ro-fab');
    bindDrag(document.getElementById('ro-drag'), null);
    bindDrag(fabEl, () => setMin(false));
    fabEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setMin(false); }
    });
    document.getElementById('ro-min-btn').onclick = () => setMin(true);

    const activateTab = (t) => {
      hud.querySelectorAll('.ro-tab[data-t]').forEach((x) => {
        x.classList.remove('active');
        x.setAttribute('aria-selected', 'false');
      });
      hud.querySelectorAll('.ro-pane').forEach((x) => x.classList.remove('active'));
      t.classList.add('active');
      t.setAttribute('aria-selected', 'true');
      document.getElementById('pane-' + t.dataset.t).classList.add('active');
      if (t.dataset.t === 'cfg') syncHudSettings(true);
      if (t.dataset.t === 'lot') renderMvpHistory();
      if (t.dataset.t === 'chr') renderChars();
    };
    hud.querySelectorAll('.ro-tab[data-t]').forEach((t) => {
      t.onclick = () => activateTab(t);
      t.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activateTab(t); }
      });
    });

    const settings = hud.querySelector('#pane-cfg');
    for (const section of settings.querySelectorAll('[data-ro-section]')) {
      const key = 'roi-settings-open:' + section.dataset.roSection;
      try { section.open = sessionStorage.getItem(key) === '1'; } catch {}
      section.ontoggle = () => { try { sessionStorage.setItem(key, section.open ? '1' : '0'); } catch {} };
    }
    settings.querySelector('[data-ro-rotation-options]').onclick = () => mvpRadar?.openRoute();
    settings.addEventListener('change', event => {
        const input = event.target.closest('[data-ro-mirror]');
        if (!input) return;
        const original = mirrorTarget(input);
        if (original && !original.disabled && (input.dataset.roMirror === '#roi-mkt-favorites' || !original.closest('[hidden]')) &&
            (!original.closest('[data-roi-supply]') || !supplySession && original.closest('[data-roi-supply]').dataset.actor === String(state.activeCharId))) {
          if (input.type === 'checkbox') { if (input.checked !== original.checked) original.click(); }
          else { original.value = input.value; original.dispatchEvent(new Event('change', { bubbles:true })); }
        }
        syncHudSettings(true);
    });
    const settingsStatus = settings.querySelector('#c-settings-status');
    settings.querySelector('[data-clear-market-history]').onclick = () => {
      if (!confirm('確定清除這個瀏覽器的市場價格歷史？收藏與保護設定會保留。')) return;
      try {
        marketHistory.clear();
        renderMarketHistory();
        settingsStatus.textContent = '已清除市場價格歷史';
      } catch { settingsStatus.textContent = '瀏覽器未允許清除本機價格歷史'; }
    };
    const bossFilter = hud.querySelector('#u-mvp-boss');
    bossFilter.onchange = () => renderMvpHistory(true);
    for (const input of settings.querySelectorAll('[data-ro-metric-pref]')) {
      input.onchange = () => {
        const key = input.dataset.roMetricPref;
        const pref = hudMetricPrefKey();
        state[pref] = input.checked ? [...new Set([...state[pref], key])] : state[pref].filter(value => value !== key);
        savePrefs();
        updateHUD();
      };
    }
    for (const button of settings.querySelectorAll('[data-ro-metric-move]')) {
      button.onclick = () => {
        const pref = hudMetricPrefKey();
        const metrics = [...state[pref]];
        const row = button.closest('[data-ro-metric-setting]');
        const from = metrics.indexOf(row.dataset.roMetricSetting);
        const to = from + Number(button.dataset.roMetricMove);
        if (from < 0 || to < 0 || to >= metrics.length) return;
        [metrics[from], metrics[to]] = [metrics[to], metrics[from]];
        const hadFocus = document.activeElement === button;
        state[pref] = metrics;
        savePrefs();
        updateHUD();
        if (hadFocus) (button.disabled ? row.querySelector('button:not(:disabled)') : button)?.focus();
      };
    }
    for (const [key, options] of [['view', hudViewOptions], ['columns', hudColumnOptions]]) {
      settings.querySelector('#c-hud-' + key).onchange = ({ target }) => {
        if (!Object.hasOwn(options, target.value)) return;
        hudLayout[key] = target.value;
        try { sessionStorage.setItem(hudViewKey, JSON.stringify(hudLayout)); }
        catch { log('hud', '無法儲存浮窗版型'); }
        updateHUD();
      };
    }
    settings.querySelector('#c-hud-number').onchange = ({ target }) => {
      if (!Object.hasOwn(hudNumberFormats, target.value)) return;
      state.hudNumberFormat = target.value;
      savePrefs();
      updateHUD();
    };
    for (const input of hud.querySelectorAll('[data-ro-char-filter]')) {
      input.onchange = () => {
        state[input.dataset.roCharFilter] = input.checked;
        savePrefs();
        renderChars();
      };
    }
    for (const input of settings.querySelectorAll('[data-ro-pref]')) {
      input.onchange = () => {
        const key = input.dataset.roPref;
        state[key] = input.checked;
        savePrefs();
        if (key === 'itemHover' || key === 'marketHover') hideTooltip();
        if (key === 'moneyColor') {
          document.documentElement.toggleAttribute('data-roi-money-off', !state.moneyColor);
          if (state.moneyColor) alignAndColorizeNativeMarkets();
        }
        if (key === 'whProtectPins') refreshWarehouse();
        if (key === 'marketHistory') { renderMarketHistory(); renderMkt(); }
        if (key === 'whAutoEquipCard') refreshWarehouse(true);
        if (key === 'boxDeposit') {
          const original = document.querySelector('[data-box-autodeposit]');
          if (original && !original.disabled) original.checked = state.boxDeposit;
        }
        if (key.startsWith('charAttention')) renderChars();
        if (key === 'mvpMergeRoster' || key === 'mvpBadge' || key === 'rotationEntry') mvpRadar?.refreshPreferences();
        if (key === 'hudAutoYield') hudYield?.();
        if (['smartPower','quickEquip','partyMoveEntry','quickFavorites','refineMaster','whProtect','marketCategories','marketAutoScan','marketQuickBuy','townScroll','priceSearch','boxEntry','smithEntry'].includes(key)) runPageRouter();
        if (key === 'mktUpperFold') syncMktMount();
      };
    }
    const bindSetting = (id, apply) => {
      settings.querySelector('#' + id).onchange = (event) => {
        settingsStatus.textContent = '';
        try { apply(event.target); }
        catch (error) { settingsStatus.textContent = error.message; }
        syncHudSettings();
      };
    };
    const oldPins = settings.querySelector('#roi-old-pins');
    oldPins.ontoggle = () => syncOldPins(settings);
    oldPins.querySelector('button').onclick = () => {
      const id = oldPins.querySelector('select').value;
      removeLegacyWarehousePin(id);
    };
    bindSetting('c-price-lock', (input) => savePriceOptions({ enabled: input.checked }));
    bindSetting('c-price-threshold', (input) => {
      const threshold = Number(input.value);
      if (!validThreshold(threshold)) {
        input.value = priceOptions.threshold;
        throw Error('保護門檻請輸入 1 至 1 兆之間的整數');
      }
      try { savePriceOptions({ threshold }); }
      finally { input.value = priceOptions.threshold; }
    });
    bindSetting('c-rare-sync', (input) => setRareAutoMap(input.checked));
    bindSetting('c-loot-sync', (input) => {
      const control = currentLootAutoControl();
      if (control && control.checked !== input.checked) control.click();
    });
    bindSetting('c-market-min', (input) => {
      mktPanel.querySelector('#roi-mkt-min').checked = input.checked;
      renderMkt();
    });
    document.getElementById('b-save-words').onclick = () => {
      let words;
      try { words = validateWords(document.getElementById('i-words').value.split(/[,，、\n]/).map((s) => s.trim()).filter(Boolean)); }
      catch (error) { alert('⚠️ ' + error.message); return; }
      state.customProtectWords = words;
      try { GM_setValue('ro_custom_protect_words_v091', words); } catch { log("hud", "自訂貴重詞儲存失敗"); }
      refreshWarehouse(true);
      alert(`✅ 已更新自訂貴重詞 (${state.customProtectWords.length} 項)！`);
    };

    document.getElementById('b-exp-json').onclick = () => {
      const payload = {
        format: 'ro-idle-lean-backup', version: 1,
        prefs: readValidatedSetting('ro_lean_prefs_v091', validatePrefs, {}),
        words: state.customProtectWords,
        wh: { marks: state.whMarks, autoLocks: state.whAutoLocks, pins: state.whPins },
        priceOptions,
        refineProfiles: readValidatedSetting(refineProfileKey, validateRefineProfiles, {}),
        favs: [...mktFavs]
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ROIdle-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    const fileInp = document.getElementById('i-imp-file');
    document.getElementById('b-imp-json').onclick = () => fileInp.click();
    fileInp.onchange = async () => {
      try {
        const f = fileInp.files[0]; if (!f) return;
        if (!Number.isSafeInteger(f.size) || f.size < 1 || f.size > MAX_BACKUP_BYTES) throw Error('備份大小上限為 2 MB');
        const text = await f.text();
        if (fileInp.files[0] !== f) return;
        if (new TextEncoder().encode(text).length > MAX_BACKUP_BYTES) throw Error('備份大小上限為 2 MB');
        const writes = prepareBackupWrites(JSON.parse(text));
        commitBackupWrites(writes);
        alert('✅ 備份匯入成功，即將重新載入頁面！');
        location.reload();
      } catch (e) { alert('⚠️ 匯入失敗：' + e.message); }
    };

    const bPause = document.getElementById('b-pause');
    bPause.onclick = () => {
      if (!state.paused) { state.accMs += Date.now() - state.lastResumed; state.paused = true; bPause.textContent = '▶️ 繼續監測'; bPause.className = 'roi-btn roi-btn-ok'; }
      else { state.lastResumed = Date.now(); state.paused = false; bPause.textContent = '⏸️ 暫停監測'; bPause.className = 'roi-btn roi-btn-warn'; }
      combatHitMeter.interrupt(Date.now());
      updateHUD();
    };
    document.getElementById('b-reset').onclick = () => {
      combatHitMeter.reset();
      state.accMs = 0; state.lastResumed = Date.now(); state.kills = 0; state.bexp = 0; state.jexp = 0; state.dmgSum = 0; state.hits = 0; state.maxDmg = 0; state.damageTaken = 0; state.pickupQty = 0; state.missed = 0;
      state.loot = Object.create(null); state.lootRev++; state.renderedLootRev = -1;
      if (state.activeCharId) state.initZenyMap[state.activeCharId] = state.curZeny;
      document.getElementById('u-llist').innerHTML = '尚無撿取紀錄...';
      updateHUD();
    };
  }

  let hudRefs = null;
  function getHudRefs() {
    if (hudRefs && hudRefs.bexp?.isConnected) return hudRefs;
    const bexp = document.getElementById('u-bexp');
    if (!bexp) return null;
    hudRefs = {
      name: document.getElementById('u-name'),
      time: document.getElementById('u-time'),
      bexp,
      jexp: document.getElementById('u-jexp'),
      kph: document.getElementById('u-kph'),
      total: document.getElementById('u-total'),
      peak: document.getElementById('u-peak'),
      hits: document.getElementById('u-hits'),
      hitRate: document.getElementById('u-hitRate'),
      taken: document.getElementById('u-taken'),
      pickups: document.getElementById('u-pickups'),
      zeny: document.getElementById('u-zeny'),
      miss: document.getElementById('u-miss'),
      llist: document.getElementById('u-llist'),
      rlist: document.getElementById('u-rlist')
    };
    return hudRefs;
  }

  const fmt = (n) => n >= 1e8 ? (n / 1e8).toFixed(2) + '億' : n >= 1e4 ? (n / 1e4).toFixed(1) + '萬' : Math.round(n).toLocaleString();
  function formatHudNumber(value, format) {
    const absolute = Math.abs(value);
    const unit = format === 'auto' ? absolute >= 1e8 ? 'yi' : 'wan' : format;
    if (unit === 'yi' && absolute >= 1e8) return (value / 1e8).toFixed(2) + '億';
    if (unit === 'wan' && absolute >= 1e4) return (value / 1e4).toFixed(1) + '萬';
    return Math.round(value).toLocaleString('zh-TW');
  }

  function setHudText(el, value) {
    if (el && el.textContent !== value) el.textContent = value;
  }

  function updateHUD() {
    if (document.hidden || state.hudMin) return;
    syncHudSettings();
    const refs = getHudRefs();
    if (!refs) return;
    const monitoredMs = state.accMs + (state.paused ? 0 : Date.now() - state.lastResumed);
    const sec = Math.max(1, Math.floor(monitoredMs / 1000)), hrs = sec / 3600;
    const grid = document.getElementById('roi-hud-metrics');
    const metrics = state[hudMetricPrefKey()];
    if (grid.dataset.view !== hudLayout.view) grid.dataset.view = hudLayout.view;
    if (grid.dataset.columns !== hudLayout.columns) grid.dataset.columns = hudLayout.columns;
    if (refs.metrics !== metrics) {
      const cards = new Map([...grid.children].map((box) => [box.dataset.roiMetric, box]));
      const shown = new Set(metrics);
      for (const [key, box] of cards) {
        box.hidden = !shown.has(key);
      }
      orderHudRows(grid, metrics.map((key) => cards.get(key)).filter(Boolean));
      refs.metrics = metrics;
    }
    const number = (value) => formatHudNumber(value, state.hudNumberFormat);
    const progress = document.getElementById('roi-craft-progress');
    if (progress) {
      const message = Date.now() - state.craftProgressAt < 30000 && state.craftProgress ? '最近回報：' + state.craftProgress : '';
      if (progress.hidden !== !message) progress.hidden = !message;
      setHudText(progress, message);
    }
    setHudText(refs.name, state.activeCharName);
    setHudText(refs.time, `${state.paused ? '⏸️ ' : '⏱️ '}${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`);
    setHudText(refs.bexp, number(state.bexp / hrs));
    setHudText(refs.jexp, number(state.jexp / hrs));
    setHudText(refs.kph, `${number(state.kills / hrs)}/h (${number(state.kills)})`);
    setHudText(refs.total, number(state.dmgSum));
    setHudText(refs.peak, number(state.maxDmg));
    setHudText(refs.hits, number(state.hits));
    const combatRate = combatHitMeter.rate;
    setHudText(refs.hitRate, combatRate === null ? '—' : combatRate.toLocaleString('zh-TW', { maximumFractionDigits: 2 }) + ' 次/秒');
    setHudText(refs.taken, number(state.damageTaken));
    setHudText(refs.pickups, number(state.pickupQty));
    renderMvpHistory();
    const initZ = state.initZenyMap[state.activeCharId] ?? state.curZeny, diff = state.curZeny - initZ;
    const money = state.hudNumberFormat === 'auto' ? (value) => value.toLocaleString('zh-TW') : number;
    setHudText(refs.zeny, `${money(state.curZeny)} Z (${diff >= 0 ? '+' : ''}${money(diff)})`);
    setHudText(refs.miss, `${number(state.missed)} 次`);

    if (state.lootRev !== state.renderedLootRev) {
      state.renderedLootRev = state.lootRev;
      const lEntries = Object.entries(state.loot).sort((a, b) => b[1] - a[1]);
      if (lEntries.length) refs.llist.replaceChildren(...lEntries.map(([name, qty]) => {
        const row = element('div', null, 'display:flex;justify-content:space-between;border-bottom:1px dashed var(--roi-divider);padding:3px 0;');
        row.append(element('span', name), element('b', `×${qty}`, 'color:var(--roi-success)'));
        return row;
      }));
    }
    const list = refs.rlist;
    const pending = Math.min(state.rares.length, state.rareRev - Number(list.dataset.rev || 0));
    if (pending > 0) {
      if (!list.children.length) list.textContent = '';
      const rows = state.rares.slice(0, pending).map((line) => element('div', line));
      list.prepend(...rows);
      while (list.children.length > rareLimit) list.lastElementChild.remove();
      list.dataset.rev = state.rareRev;
    }
  }

  function renderMvpHistory(force = false) {
    const pane = document.querySelector('#pane-lot.active');
    if (!pane) return;
    const filter = pane.querySelector('#u-mvp-boss');
    const actor = state.activeCharId;
    const history = mvpBattleHistory.get(actor);
    const key = `${actor}/${history?.rev ?? 0}`;
    if (!force && filter.dataset.roiHistoryKey === key) return;
    const entries = history?.entries ?? [];
    const combat = history?.combat ?? new Map();
    const selected = filter.dataset.roiActor === String(actor) ? filter.value : '';
    if (filter.dataset.roiHistoryKey !== key) {
      const bosses = [...new Set([...entries.map(entry => entry.boss), ...combat.keys()])].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
      const names = ['', ...bosses];
      if (filter.options.length !== names.length || names.some((name, i) => filter.options[i]?.value !== name)) {
        filter.replaceChildren(new Option('全部 MVP', ''), ...bosses.map(boss => new Option(boss, boss)));
      }
      filter.value = bosses.includes(selected) ? selected : '';
      filter.dataset.roiActor = String(actor);
      filter.dataset.roiHistoryKey = key;
    }
    const summaries = [...combat].filter(([boss]) => !filter.value || boss === filter.value);
    const summary = pane.querySelector('#u-mvp-combat');
    summary.replaceChildren(...summaries.map(([boss, stats]) => element('div',
      `${boss} · 輸出 ${fmt(stats.damage)} · 傷害 ${fmt(stats.hits)} 次 · 承傷 ${fmt(stats.taken)}`)));
    const shown = entries.filter(entry => !filter.value || entry.boss === filter.value);
    const render = (id, rows, empty) => {
      const target = pane.querySelector(id);
      if (!rows.length) { target.textContent = empty; return; }
      target.replaceChildren(...rows.map(entry => element('div', entry.text)));
    };
    render('#u-mvp-battles', shown.filter(entry => entry.kind === 'battle'), '尚無 MVP 戰鬥結果');
    render('#u-mvp-loot', shown.filter(entry => entry.hasLoot), '尚無可辨識來源的 MVP 掉落');
  }

  function recordCharAlert(id, reason) {
    if (!id) return;
    if (state.charAlerts[id]?.reason !== '已停止掛機') state.charAlerts[id] = { reason, at: Date.now() };
    if (state.hudMin) document.getElementById('ro-fab')?.classList.add('roi-stop-alert');
  }
  function clearTransientCharAlerts(id, before = Infinity) {
    let changed = false;
    for (const [key, alert] of Object.entries(state.charAlerts)) {
      if ((id != null && String(id) !== key) || alert.reason === '已停止掛機' || alert.at > before) continue;
      delete state.charAlerts[key];
      changed = true;
    }
    if (changed) {
      if (!Object.keys(state.charAlerts).length) document.getElementById('ro-fab')?.classList.remove('roi-stop-alert');
      renderChars();
    }
  }
  let charMaps = null, charMapsRequested = false;
  function renderChars() {
    const box = document.getElementById('u-clist'); if (!box) return;
    if (!charMapsRequested && box.closest('.ro-pane.active') && state.chars.some((c) => c.mapId && !Object.hasOwn(TOWN_NAMES, c.mapId))) {
      charMapsRequested = true;
      Promise.resolve().then(loadLootPack).then((pack) => {
        charMaps = pack.maps;
        renderChars();
      }).catch(() => log('hud', '無法載入地圖名稱'));
    }
    for (const input of document.querySelectorAll('#roi-char-filters [data-ro-char-filter]')) {
      input.checked = state[input.dataset.roCharFilter];
    }
    const balance = (id) => Object.hasOwn(state.charZenyMap, id) && Number.isFinite(state.charZenyMap[id]) ? state.charZenyMap[id] : null;
    let sum = 0, pending = 0;
    for (const { id } of state.chars) {
      const value = balance(id);
      if (value === null) pending++;
      else sum += value;
    }
    document.getElementById('u-tzeny').textContent = !state.charRosterLoaded || (pending && pending === state.chars.length)
      ? '待同步' : sum.toLocaleString('zh-TW') + ' Z' + (pending ? `（${pending} 角待同步）` : '');
    const needsAttention = (c) => !c.running || Boolean(state.charAlerts[c.id]);
    const shown = state.charAttentionOnly ? state.chars.filter(needsAttention) : [...state.chars];
    if (state.charAttentionFirst) shown.sort((a, b) => Number(needsAttention(b)) - Number(needsAttention(a)));
    if (!shown.length) {
      box.textContent = state.charAttentionOnly && state.chars.length ? '目前沒有停止或異常的分身'
        : state.charRosterLoaded ? '沒有分身資料' : '同步中…';
      return;
    }
    box.replaceChildren(...shown.map((c) => {
      const row = element('div', null, `border-left-color:${c.running ? 'var(--roi-success)' : 'var(--roi-danger)'}`);
      row.className = 'ro-char-row';
      const detail = element('div');
      const map = charMaps?.get(c.mapId)?.name || (Object.hasOwn(TOWN_NAMES, c.mapId) && TOWN_NAMES[c.mapId]) || c.mapId || '—';
      const zeny = balance(c.id);
      const summary = element('div', `📍 ${map} ｜ 💰 ${zeny === null ? '待同步' : zeny.toLocaleString('zh-TW') + ' Z'}`, 'font-size:11px;color:var(--roi-muted);margin-top:2px;font-variant-numeric:tabular-nums;');
      if (c.mapId && c.mapId !== map) summary.title = c.mapId;
      detail.append(element('b', c.name), element('small', ` (Lv.${c.baseLv}/${c.jobLv})`, 'color:var(--roi-muted)'), summary);
      const alert = state.charAlerts[c.id];
      if (alert) {
        detail.append(element('small', '⚠ ' + alert.reason, 'color:var(--roi-danger);font-weight:600;'));
        if (alert.reason !== '已停止掛機') row.onclick = () => clearTransientCharAlerts(c.id);
      }
      const badge = element('b', c.running ? '🟢 掛機' : '🔴 停止', `color:${c.running ? 'var(--roi-success)' : 'var(--roi-danger)'};background:${c.running ? 'var(--roi-ok-soft)' : 'var(--roi-danger-soft)'}`);
      badge.className = 'ro-status-pill';
      row.append(detail, badge);
      return row;
    }));
  }

  let lastInteractionAt = -Infinity;
  // ===== 全隊（同帳號）移到此地圖 =====
  // 指令與遊戲相同：POST /api/characters/{id}/commands {commandId, command}，同源 cookie + x-ro-client 標頭。
  // 「停止」要等那一場打完才生效（10 秒～數分鐘），所以等待改由隊伍資料判定，不用固定時間。
  const partyMapIdRx = /^[a-z0-9_]{1,40}$/i;
  class PartyMoveError extends Error {
    constructor(message, status = 0, code = '') { super(message); this.status = status; this.code = code; }
  }
  function validatePartyView(value) {
    const id = (v) => Number.isSafeInteger(v) && v > 0;
    if (!isPlainRecord(value)) throw Error('隊伍資料格式不符');
    const party = value.party;
    if (party === null || party === undefined) return { party: null, own: [] };
    if (!isPlainRecord(party) || !id(party.id) || !Array.isArray(party.members) || party.members.length > 12) throw Error('隊伍資料格式不符');
    const members = party.members.map((m) => {
      if (!isPlainRecord(m) || !id(m.id) || typeof m.name !== 'string' || m.name.length > 40 || typeof m.running !== 'boolean' ||
          typeof m.mapId !== 'string' || !partyMapIdRx.test(m.mapId)) throw Error('隊員資料格式不符');
      return { id: m.id, name: m.name, mapId: m.mapId, running: m.running, baseLv: Number.isSafeInteger(m.baseLv) ? m.baseLv : null, job: typeof m.job === 'string' ? m.job.slice(0, 40) : '' };
    });
    const own = (Array.isArray(value.own) ? value.own : []).slice(0, 12).flatMap((o) => (
      isPlainRecord(o) && id(o.id) && (o.partyId === null || id(o.partyId)) ? [{ id: o.id, partyId: o.partyId, vending: o.vending === true }] : []));
    return { party: { id: party.id, leaderId: id(party.leaderId) ? party.leaderId : null, members }, own };
  }
  function planPartyMove(view, me, target) {
    if (!partyMapIdRx.test(target || '')) throw Error('沒有選擇有效的地圖');
    if (!view.party) throw Error('目前角色沒有隊伍');
    const own = new Map(view.own.filter((o) => o.partyId === view.party.id).map((o) => [o.id, o]));
    const meMember = view.party.members.find((m) => m.id === me);
    if (!meMember) throw Error('隊伍資料裡找不到目前角色');
    const rows = view.party.members.map((m) => {
      const self = m.id === me;
      const ours = self || own.has(m.id);
      const vending = ours && own.get(m.id)?.vending === true;
      return { ...m, self, ours, vending, move: ours && !vending };
    });
    const movers = rows.filter((r) => r.move);
    if (!movers.some((r) => r.self)) throw Error('目前角色擺攤中，無法移動');
    if (new Set(movers.map((r) => r.id)).size !== movers.length) throw Error('本帳號隊員名單有重複角色');
    return { me, target, rows, movers, partyId: view.party.id };
  }
  // deps：getParty()、command(id, cmd)、applyOwnMap(target)、kicks（EventTarget，遊戲有請求完成或戰鬥日誌時發 'settled'／'kick'）
  //       onStatus(text)、limits {stopWaitMs, verifyMs, minGapMs, heartbeatMs}
  function createPartyMoveRunner(deps) {
    const L = { stopWaitMs: 180000, verifyMs: 30000, minGapMs: 2500, heartbeatMs: 10000, catchupMs: 180000, retryMs: 5000, ...deps.limits };
    let cancelled = false;
    const names = new Map();
    let allowedIds = null;
    const label = (id) => names.get(id) || `#${id}`;
    const isRateLimit = (e) => e?.status === 429 || e?.code === 'RATE_LIMITED';
    let inFlight = 0, maxInFlight = 0;
    async function send(id, command, revision) {
      if (cancelled) throw new PartyMoveError('已取消');
      if (allowedIds && !allowedIds.has(id)) throw new PartyMoveError('角色不在本帳號的移動名單');
      deps.checkActor?.();
      inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
      try { return await deps.command(id, command, revision); }
      catch (e) { throw e instanceof PartyMoveError ? new PartyMoveError(`${label(id)}：${e.message}`, e.status, e.code) : new PartyMoveError(`${label(id)}：${e?.message || e}`); }
      finally { inFlight--; }
    }
    // 事件驅動等待：遊戲請求完成、戰鬥日誌、指令回應都會「踢」一下，重抓隊伍資料（至少間隔 minGapMs）；
    // 完全沒有事件時每 heartbeatMs 補抓一次；超過 timeoutMs 失敗。所有計時器與監聽在結束時清除。
    function waitParty(check, timeoutMs, describe, read = deps.getParty) {
      return new Promise((resolve, reject) => {
        const started = Date.now();
        let done = false, fetching = false, lastFetch = 0, gapTimer = 0, beatTimer = 0, limitTimer = 0, last = null;
        const finish = (fn, v) => {
          if (done) return; done = true;
          clearTimeout(gapTimer); clearTimeout(beatTimer); clearTimeout(limitTimer);
          deps.kicks?.removeEventListener('settled', kick); deps.kicks?.removeEventListener('kick', kick);
          cancelHook = null; fn(v);
        };
        const fetchNow = async () => {
          if (done || fetching) return;
          fetching = true; lastFetch = Date.now();
          clearTimeout(beatTimer);
          try {
            last = await read();
            if (done) return;
            const r = check(last);
            if (r) return finish(resolve, last);
            deps.onStatus?.(describe(last, Math.round((Date.now() - started) / 1000)));
          } catch (e) {
            if (isRateLimit(e)) return finish(reject, new PartyMoveError('讀取隊伍資料被限流：' + e.message, e.status, e.code));
            if (e?.code === 'PARTY_CHANGED' || e?.code === 'ACTOR_CHANGED' || cancelled) return finish(reject, e);
          } finally {
            fetching = false;
            if (!done) beatTimer = setTimeout(fetchNow, L.heartbeatMs);
          }
        };
        function kick() {
          if (done || fetching || gapTimer) return;
          const wait = lastFetch + L.minGapMs - Date.now();
          if (wait <= 0) void fetchNow();
          else gapTimer = setTimeout(() => { gapTimer = 0; void fetchNow(); }, wait);
        }
        cancelHook = () => finish(reject, new PartyMoveError('已取消'));
        deps.kicks?.addEventListener('settled', kick); deps.kicks?.addEventListener('kick', kick);
        limitTimer = setTimeout(() => finish(reject, new PartyMoveError(`等候逾時（${Math.round(timeoutMs / 1000)} 秒）：` + describe(last || { party: null }, Math.round(timeoutMs / 1000)))), timeoutMs);
        void fetchNow();
      });
    }
    let cancelHook = null;
    async function run(plan) {
      for (const r of plan.rows) names.set(r.id, r.self ? `${r.name}（你）` : r.name);
      const ids = plan.movers.map((r) => r.id);
      const expected = new Set(ids);
      allowedIds = expected;
      const stopped = [];
      let moved = false, last = null;
      const byId = (view, id) => view?.party?.members.find((r) => r.id === id);
      const describe = (view, check) => ids.filter((id) => !check(byId(view, id))).map(label).join('、');
      const atTarget = (row) => row?.mapId === plan.target;
      const arrived = (row) => atTarget(row) && row.running;
      const isStopped = (row) => row?.running === false;
      const read = async (allowCancelled = false) => {
        if (cancelled && !allowCancelled) throw new PartyMoveError('已取消');
        deps.checkActor?.();
        const view = await deps.getParty();
        deps.checkActor?.();
        if (cancelled && !allowCancelled) throw new PartyMoveError('已取消');
        // 外帳號隊員可以自由進出，驗證範圍始終是原生 own 名單裡可移動的同隊角色。
        const owns = new Map(view.own.filter((r) => r.partyId === plan.partyId).map((r) => [r.id, r]));
        const members = view.party?.members.filter((r) =>
          (r.id === plan.me || owns.has(r.id)) && !owns.get(r.id)?.vending) ?? [];
        if (view.party?.id !== plan.partyId || members.length !== ids.length ||
            new Set(members.map((r) => r.id)).size !== ids.length || members.some((r) => !expected.has(r.id))) {
          throw new PartyMoveError('本帳號的隊伍名單或擺攤狀態已變更', 0, 'PARTY_CHANGED');
        }
        last = view;
        return view;
      };
      const waitAll = (check, timeout, message) => waitParty(
        (v) => ids.every((id) => check(byId(v, id))), timeout,
        (v) => message + describe(v, check), read
      );
      const retryCatchup = async (id, attempt, alreadyDone = () => false) => {
        const deadline = Date.now() + L.catchupMs;
        for (;;) {
          deps.checkActor?.();
          if (cancelled) throw new PartyMoveError('已取消');
          try { return await attempt(); }
          catch (error) {
            if (error.status === 429 || error.code !== 'BUSY_CATCHING_UP') throw error;
            if (Date.now() + L.retryMs > deadline) throw new PartyMoveError(label(id) + '：等待補算逾時');
            deps.onStatus?.('等待補算：' + label(id));
            // 只有伺服器明確拒絕的請求才會重試，並保留補算時間。
            await new Promise((resolve, reject) => {
              const timer = setTimeout(() => { cancelHook = null; resolve(); }, L.retryMs);
              cancelHook = () => {
                clearTimeout(timer);
                cancelHook = null;
                reject(new PartyMoveError('已取消'));
              };
            });
            await read();
            const row = byId(last, id);
            if (alreadyDone(row)) return;
          }
        }
      };
      const details = (view) => ids.map((id) => {
        const row = byId(view, id);
        return `${arrived(row) ? '✅' : '⚠️'} ${label(id)}：${row ? row.mapId + (row.running ? ' 掛機中' : '（已停止）') : '狀態尚未確認'}`;
      });
      try {
        const current = await read();
        if (ids.every((id) => arrived(byId(current, id)))) {
          return { ok: true, lines: details(current), maxInFlight };
        }
        for (const id of ids.filter((id) => byId(current, id).running)) {
          deps.onStatus?.('停止掛機：' + label(id));
          await retryCatchup(id, () => send(id, { type: 'stop' }), isStopped);
          stopped.push(id);
        }
        await waitAll(isStopped, L.stopWaitMs, '等待打完這場：');
        moved = true; // 套用即使回應逾時也可能已生效，不能自動使用原設定重啟。
        deps.onStatus?.('套用掛機地圖…');
        await retryCatchup(plan.me, () => deps.applyOwnMap(plan.target, send));
        // 跟隨原生「全隊開始」：當前角色用已套用的地圖，其他分身先前往該圖。
        for (const id of [plan.me, ...ids.filter((id) => id !== plan.me)]) {
          const row = byId(await read(), id);
          if (arrived(row)) continue;
          if (!isStopped(row)) throw new PartyMoveError(label(id) + '：已在其他地圖掛機');
          if (id !== plan.me && !atTarget(row)) {
            deps.onStatus?.('切換地圖：' + label(id));
            await retryCatchup(id, () => send(id, { type: 'selectMap', mapId: plan.target }), atTarget);
            await waitParty((view) => atTarget(byId(view, id)), L.verifyMs, () => '等待確認抵達：' + label(id), read);
          }
          deps.onStatus?.('開始掛機：' + label(id));
          await retryCatchup(id, () => send(id, { type: 'start' }), arrived);
        }
        const final = await waitAll(arrived, L.verifyMs, '等待確認目標地圖掛機：');
        return { ok: true, lines: details(final), maxInFlight };
      } catch (error) {
        const lines = ['🛑 ' + error.message];
        const mayRead = !isRateLimit(error) && !['PARTY_CHANGED', 'ACTOR_CHANGED'].includes(error.code);
        if (!moved && stopped.length && mayRead) {
          // 取消只撤回尚未換圖的停機。成員變動或限流時不再送出指令。
          try {
            const latest = await read(true);
            const wasCancelled = cancelled;
            cancelled = false;
            try {
              for (const id of stopped.filter((id) => isStopped(byId(latest, id)))) await send(id, { type: 'start' });
            } finally { cancelled = wasCancelled; }
          } catch (e) { lines.push('⚠️ 無法確認已停角色都恢復掛機：' + e.message); }
        }
        if (mayRead) {
          try { await read(true); } catch { last = null; }
        }
        if (!moved && stopped.length && mayRead && last) {
          for (const id of stopped) {
            if (byId(last, id)?.running) lines.push('ℹ️ ' + label(id) + '：已送出停止，請確認打完這場後的狀態');
          }
        }
        if (moved || stopped.length) lines.push(...details(mayRead ? last : null));
        return { ok: false, error, lines, maxInFlight };
      }
    }

    return { run, cancel() { cancelled = true; cancelHook?.(); }, get maxInFlight() { return maxInFlight; } };
  }

  let partyMoveActive = null;
  const partyMapGroup = () => [...document.querySelectorAll('[role="group"][aria-label="掛機地圖"]')].find(visible) || null;
  function partyCommandId() {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }
  // 與遊戲相同的請求方式：同源 cookie；POST 帶 content-type 與 x-ro-client。走 pollFetch，不計入 pageNet。
  async function partyApiJson(path, init = {}) {
    const res = await pollFetch(path, { credentials: 'same-origin', cache: 'no-store', ...init,
      signal: globalThis.AbortSignal?.timeout?.(init.method === 'POST' ? 30000 : 15000) });
    const text = await res.text();
    let body = {};
    try { body = text ? JSON.parse(text) : {}; } catch { throw new PartyMoveError(`伺服器回應格式不正確（HTTP ${res.status}）`, res.status, 'INVALID_RESPONSE'); }
    if (!res.ok) throw new PartyMoveError(String(body?.error?.message || `請求失敗（HTTP ${res.status}）`).slice(0, 200), res.status, String(body?.error?.code || 'HTTP_' + res.status));
    return body;
  }
  async function partyCommand(id, command, expectedCommandRevision) {
    if (!Number.isSafeInteger(id) || id <= 0) throw new PartyMoveError('角色編號不正確');
    const epoch = refineIdentityEpoch;
    const body = await partyApiJson(`/api/characters/${id}/commands`, { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-ro-client': '1' },
      body: JSON.stringify({ commandId: partyCommandId(), command, expectedCommandRevision }) });
    if (body?.ok !== true) throw new PartyMoveError('伺服器沒有確認這個指令', 200, 'NOT_OK');
    if (command.type === 'storageWithdraw' || command.type === 'storageDeposit') markWarehouseChanged(id, epoch);
    pageNet.events.dispatchEvent(new Event('kick'));
    return body;
  }
  function partySelectedMap(group) {
    const picker = readFiberForUi(() => getCommittedProps(group, (p) =>
      p.label === '掛機地圖' && typeof p.value === 'string'));
    if (picker && partyMapIdRx.test(picker.value)) return picker.value;
    const pressed = [...group.querySelectorAll('button[aria-pressed="true"]')].filter(visible);
    const id = pressed.length === 1 ? getReactFiber(pressed[0])?.key : null;
    return typeof id === 'string' && partyMapIdRx.test(id) ? id : '';
  }
  function partyMapNames(group) {
    for (let f = getReactFiber(group); f; f = f.return) {
      const p = f.memoizedProps;
      if (p?.label === '掛機地圖' && Array.isArray(p.maps)) {
        return new Map(p.maps.filter((m) => typeof m?.id === 'string' && typeof m.name === 'string').map((m) => [m.id, m.name]));
      }
    }
    return new Map();
  }
  function showPartyMoveDialog(plan, mapNames, signal) {
    const mapLabel = (id) => mapNames.get(id) ? `${mapNames.get(id)}（${id}）` : id;
    return new Promise((resolve) => {
      const opener = document.activeElement;
      const dlg = document.createElement('dialog');
      dlg.className = 'roi-dialog';
      dlg.dataset.roiPartyMoveDialog = '';
      const head = element('div', `🚩 全隊移到 ${mapLabel(plan.target)}`);
      head.className = 'roi-dialog-head';
      const body = element('div');
      body.className = 'roi-dialog-body';
      const list = element('div');
      list.className = 'roi-pm-list';
      for (const r of plan.rows) {
        const row = element('div');
        row.className = 'roi-pm-row';
        const who = `${r.name}${r.self ? '（你）' : ''}${r.baseLv ? ` Lv${r.baseLv}` : ''}`;
        const st = !r.ours ? '非本帳號，不動' : r.vending ? '擺攤中，不動' : r.running ? '掛機中 → 停止後移動' : '停止 → 移動';
        const whoEl = element('span', who); whoEl.className = 'roi-pm-who';
        const pathEl = element('span', `${mapLabel(r.mapId)} → ${r.move ? mapLabel(plan.target) : '—'}`); pathEl.className = 'roi-pm-path';
        const pill = element('b', st); pill.className = 'roi-pill'; pill.dataset.tone = r.move ? 'ok' : 'muted';
        row.append(whoEl, pathEl, pill);
        list.append(row);
      }
      const hint = element('div', '等待本帳號隊員停止掛機後，會切換到目標地圖並重新開始掛機。', 'font-size:var(--roi-fs-md);color:var(--roi-muted);');
      body.append(list, hint);
      const btns = element('div');
      btns.className = 'roi-dialog-foot';
      const cancel = element('button', '取消'); cancel.type = 'button'; cancel.className = 'roi-btn';
      const ok = element('button', '確定移動'); ok.type = 'button'; ok.className = 'roi-btn roi-btn-primary';
      btns.append(cancel, ok);
      dlg.append(head, body, btns);
      let confirmed = false, done = false;
      // Esc 會觸發 close；按鈕直接收尾。任何路徑都只移除一次、只回覆一次。
      const finish = () => {
        if (done) return;
        done = true;
        signal.removeEventListener('abort', finish);
        if (dlg.open && typeof dlg.close === 'function') dlg.close();
        dlg.remove();
        if (opener?.isConnected) opener.focus?.({ preventScroll: true });
        resolve(confirmed);
      };
      if (signal.aborted) return finish();
      signal.addEventListener('abort', finish, { once: true });
      dlg.addEventListener('close', finish);
      cancel.onclick = finish;
      ok.onclick = () => { confirmed = true; finish(); };
      document.body.appendChild(dlg);
      if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
    });
  }
  async function partyApplyTravelMap(me, target, send) {
    const path = `/api/characters/${me}?deferCatchup=1`;
    const read = async () => {
      const view = await partyApiJson(path);
      if (Number(view?.characterId) !== me || !isPlainRecord(view.snapshot?.config) ||
          typeof view.snapshot.config.lockMap !== 'string') throw Error('讀不到目前角色的掛機設定');
      return view;
    };
    const view = await read();
    if (view.snapshot.config.lockMap === target) return;
    if (view.running !== false || !Number.isSafeInteger(view.commandRevision)) throw Error('無法確認角色已停止或設定版本，已中止套用');
    await send(me, { type: 'updateConfig', config: { ...view.snapshot.config, lockMap: target } }, view.commandRevision);
    if ((await read()).snapshot.config.lockMap !== target) throw Error('伺服器尚未確認套用掛機地圖');
  }

  async function startSharedPartyMove(target, onStatus, onActive, confirmMove) {
    if (hasActiveOperation() || document.hidden) throw Error('有其他助手操作進行中，請稍後再試');
    if (!partyMapIdRx.test(target)) throw Error('地圖編號無效');
    const me = Number(state.activeCharId), epoch = refineIdentityEpoch;
    if (!Number.isSafeInteger(me) || me <= 0) throw Error('還不知道目前角色，請稍候再試');
    let cancelled = false, pageLeft = false, runner;
    const confirmation = confirmMove && new AbortController();
    const cancel = () => { cancelled = true; confirmation?.abort(); runner?.cancel(); };
    const onLeave = () => { pageLeft = true; cancel(); };
    const checkActor = () => {
      if (pageLeft || Number(state.activeCharId) !== me || refineIdentityEpoch !== epoch || cartShortcutBusy) {
        throw new PartyMoveError('角色已切換或頁面已離開，已停止移動', 0, 'ACTOR_CHANGED');
      }
    };
    partyMoveActive = { cancel };
    try {
      window.addEventListener('pagehide', onLeave);
      onActive(cancel);
      const run = async () => {
        const snapshot = await partyApiJson(`/api/characters/${me}?deferCatchup=1`);
        checkActor();
        if (Number(snapshot?.characterId) !== me || !snapshot?.snapshot?.character) throw Error('無法確認目前角色狀態');
        if (snapshot.snapshot.vend) throw Error('目前角色擺攤中，無法全隊移動');
        const getParty = async () => validatePartyView(await partyApiJson(`/api/characters/${me}/party`));
        const view = await getParty();
        checkActor();
        if (cancelled) throw Error('已取消');
        const plan = planPartyMove(view, me, target);
        if (confirmMove && !await confirmMove(plan, confirmation.signal)) {
          return { ok: false, cancelled: true, lines: [] };
        }
        checkActor();
        if (cancelled) throw Error('已取消');
        runner = createPartyMoveRunner({
          getParty, command: partyCommand, kicks: pageNet.events, onStatus, checkActor,
          applyOwnMap: (target, send) => partyApplyTravelMap(me, target, send)
        });
        return runner.run(plan);
      };
      onStatus('正在核對隊伍…');
      if (typeof navigator.locks?.request !== 'function') return await run();
      return await navigator.locks.request('roi-mvp-party-travel', { ifAvailable: true }, (lock) => {
        if (!lock) throw Error('另一個分頁正在移動隊伍');
        if (cancelled) throw Error('已取消');
        return run();
      });
    } finally {
      window.removeEventListener('pagehide', onLeave);
      partyMoveActive = null;
      onActive(null);
    }
  }

  async function startPartyMove(bar) {
    const status = bar.querySelector('[data-roi-party-move-status]');
    const btn = bar.querySelector('[data-roi-party-move]');
    const stopBtn = bar.querySelector('[data-roi-party-move-cancel]');
    const out = bar.querySelector('[data-roi-party-move-result]');
    if (btn.disabled || partyMoveActive || document.hidden) return;
    btn.disabled = true;
    out.replaceChildren();
    delete out.dataset.state;
    try {
      const group = partyMapGroup();
      if (!group) throw Error('請先開啟掛機設定的地圖選單');
      const target = partySelectedMap(group);
      if (!target) throw Error('讀不到掛機設定選的地圖，請在地圖選單點選一張地圖後再試');
      const mapNames = partyMapNames(group);
      const result = await startSharedPartyMove(target,
        (text) => { status.textContent = text; },
        (cancel) => {
          stopBtn.hidden = !cancel;
          stopBtn.onclick = cancel;
        },
        (plan, signal) => {
          status.textContent = '請在視窗中確認';
          return showPartyMoveDialog(plan, mapNames, signal);
        });
      if (result.cancelled) { status.textContent = '已取消'; return; }
      status.textContent = result.ok ? '🎉 全隊移動完成' : '⚠️ 全隊移動沒有全部完成，請看下方明細';
      out.dataset.state = result.ok ? 'ok' : 'warn';
      for (const line of result.lines) out.append(element('div', line));
      alertUser(result.ok ? '🚩 全隊移動完成' : '⚠️ 全隊移動未完成', result.lines.slice(0, 6).join('\n'), !result.ok);
    } catch (e) {
      status.textContent = '⚠️ ' + (e?.message || e);
    } finally {
      btn.disabled = false; stopBtn.hidden = true;
    }
  }
  function syncPartyMoveBar() {
    const bars = [...document.querySelectorAll('[data-roi-party-move-bar]')];
    const group = partyMapGroup();
    if (!group || state.partyMoveEntry === false) { if (!partyMoveActive) bars.forEach((b) => b.remove()); return; }
    let bar = bars.shift();
    bars.forEach((b) => b.remove());
    if (!bar) {
      bar = element('div', null, 'margin:6px 0;');
      bar.className = 'roi-toolbar';
      bar.dataset.roiPartyMoveBar = '';
      const btn = element('button', '🚩 全隊移到此地圖'); btn.type = 'button'; btn.className = 'roi-btn roi-btn-sm'; btn.dataset.roiPartyMove = '';
      btn.title = '把同隊的自己角色停止、換到這張地圖，再一起開始掛機';
      const stop = element('button', '取消'); stop.type = 'button'; stop.className = 'roi-btn roi-btn-sm roi-btn-danger'; stop.dataset.roiPartyMoveCancel = ''; stop.hidden = true;
      const status = element('span', null, 'color:var(--roi-info)'); status.dataset.roiPartyMoveStatus = '';
      const out = element('div', null, 'flex-basis:100%;'); out.className = 'roi-status'; out.dataset.roiPartyMoveResult = '';
      btn.onclick = () => { void startPartyMove(bar); };
      bar.append(btn, stop, status, out);
    }
    if (group.nextElementSibling !== bar) group.after(bar);
  }

  const hasActiveOperation = () => whSearchBusy || equipBusy || warehouseMailBusy || !!supplySession || cartShortcutBusy || whBoxOpenBusy || partyMoveActive !== null;
  const isActiveWindow = () => hasActiveOperation() ||
    (!document.hidden && (document.hasFocus() || performance.now() - lastInteractionAt <= TIMING.recentInteraction));

  function trackRouterInteraction() {
    if (document.hidden) return;
    const now = performance.now();
    if (now - lastInteractionAt < TIMING.pointerSample) return;
    const waking = now - lastInteractionAt > TIMING.recentInteraction;
    lastInteractionAt = now;
    if (waking && state.smartPower && (uiTimer || slowTimer)) {
      clearTimeout(slowTimer); slowTimer = null;
      clearTimeout(uiTimer);
      uiTimer = setTimeout(flushRouterChanges, TIMING.activeRouter);
    }
  }

  for (const event of ['pointermove', 'keydown', 'pointerdown']) {
    document.addEventListener(event, trackRouterInteraction, { passive: true, capture: true });
  }

  function routerDelay() {
    if (isActiveWindow()) return TIMING.activeRouter;
    if (document.hidden) return TIMING.hiddenRouter;
    return state.smartPower ? TIMING.idleRouter : TIMING.visibleRouter;
  }
  const logSnapshots = [];
  let logTimer = null;
  let lastAlertRender = -Infinity;
  let alertRenderTimer = null;
  function renderLogAlertChars() {
    if (alertRenderTimer !== null) return;
    const remaining = TIMING.alertRenderGap - (performance.now() - lastAlertRender);
    if (remaining > 0) {
      alertRenderTimer = setTimeout(() => {
        alertRenderTimer = null;
        lastAlertRender = performance.now();
        renderChars();
      }, remaining);
      return;
    }
    lastAlertRender = performance.now();
    renderChars();
  }
  function flushLogBatch(size) {
    for (const { text, historical, combatEvent } of logSnapshots.splice(0, size)) parseLog(text, historical, combatEvent);
  }
  function scheduleLogBatch() {
    if (logTimer !== null || !logSnapshots.length) return;
    logTimer = setTimeout(() => {
      logTimer = null;
      flushLogBatch(document.hidden ? 800 : 200);
      scheduleLogBatch();
    }, isActiveWindow() ? TIMING.activeLogFlush : TIMING.idleLogFlush);
  }
  function queueLogLine(line, historical = false) {
    if (!line) return;
    const text = clean(line.textContent);
    if (!text || state.processedLines.get(line) === text) return;
    state.processedLines.set(line, text);
    let combatEvent = null;
    if (!historical) {
      const gameLog = getReactFiber(line)?.return?.memoizedProps?.l;
      if (Number.isSafeInteger(gameLog?.id) && Number.isFinite(gameLog.wall) &&
          typeof gameLog.text === 'string' && gameLog.text.trim() && text.endsWith(clean(gameLog.text))) {
        combatEvent = { id: gameLog.id, wall: gameLog.wall };
      }
      const eventId = combatEvent ? `${combatEvent.wall}/${combatEvent.id}` : null;
      recordMvpLog(text, state.activeCharId, eventId);
    }
    if (rxRareDrop.test(text)) {
      state.rares.unshift(`[${new Date().toLocaleTimeString()}] ✨ ${text}`);
      if (state.rares.length > rareLimit) state.rares.pop();
      state.rareRev++;
      alertUser('✨ 稀有掉落', text, false);
    }
    if (rxDangerLog.test(text)) {
      recordCharAlert(state.activeCharId, text.includes('負重') ? '負重停止' : '戰鬥不能');
      renderLogAlertChars();
      alertUser('⚠️ 掛機異常', text, true);
    }
    if (state.paused) return;
    if (logSnapshots.length >= 2000) flushLogBatch(document.hidden ? 800 : 200);
    logSnapshots.push({ text, historical, combatEvent });
    scheduleLogBatch();
  }
  function clearQueuedCharacterLogs() {
    // 警報及稀有紀錄已在讀取舊角色文字時寫入；此處只清理待計統計。
    clearTimeout(logTimer);
    logTimer = null;
    logSnapshots.length = 0;
  }

  let lastRouterAt = 0;
  const pendingAreas = new Set();
  function flushRouterChanges() {
    uiTimer = slowTimer = null;
    const areas = new Set(pendingAreas);
    pendingAreas.clear();
    if (state.smartPower && document.hidden && !hasActiveOperation()) {
      // 隱藏時保留擊殺資料，畫面由 visibilitychange 完整重建。
      mvpRadar?.syncFromStats();
      return;
    }
    runPageRouter(areas);
  }

  function runPageRouter(areas) {
    // 開機、切回前景、設定變更及未辨識的面板切換走完整更新。
    const full = !(areas instanceof Set) || areas.has('all') || hasActiveOperation();
    const needs = area => full || areas.has(area);
    if (needs('settings')) lastRouterAt = Date.now();
    if (needs('bag')) readFiberForUi(refreshEquipButtons);
    refreshNativeWarehouseIfNeeded();
    if (needs('settings')) readFiberForUi(refreshRareHelper);
    const refreshAnnotations = !document.hidden || hasActiveOperation();
    if (needs('market') && refreshAnnotations && document.querySelector('table.xp-table')) alignAndColorizeNativeMarkets();
    const legends = full || areas.has('craft') || areas.has('warehouse') || areas.has('market') || areas.has('settings')
      ? [...document.querySelectorAll('fieldset > legend')].map(legend => {
        const title = clean(legend.textContent);
        if (needs('craft') && (title === '製作' || title === '製作箭矢')) mountCraftPlanner(legend.parentElement, title === '製作箭矢');
        return title;
      }) : [];
    if (needs('settings') && (
      document.querySelector([lootItemGroupSelector, lootOpenKoreSelector, monsterSelectSelector].join(',')) ||
      rareKnownRoots.size > 0 ||
      legends.some((t) => /^必撿稀有掉落/.test(t))
    )) readFiberForUi(mountSettingsTools);
    if (needs('bag')) readFiberForUi(mountSupplyControls);
    if (needs('settings')) readFiberForUi(syncPartyMoveBar);
    if (needs('settings')) mvpRadar?.syncRoute?.();
    if ((needs('warehouse') || needs('bag')) && document.querySelector(favoriteFilterSelector)) readFiberForUi(refreshWarehouseFavorites);
    if (needs('warehouse') && legends.some((t) => /^倉庫/.test(t))) { readFiberForUi(refreshWarehouse); readFiberForUi(refreshWarehouseBoxOpener); }
    if (needs('market') && (legends.some((t) => /的攤位/.test(t)) || mktPanel.isConnected || townResultsTable)) readFiberForUi(syncMktMount);
    if (refreshAnnotations && (needs('bag') || needs('warehouse') || needs('market') || needs('items'))) readFiberForUi(annotateAllRefinedEquipment);
    if (full || areas.size !== 1 || !areas.has('status')) syncHudSettings();
    if (needs('bag')) syncRefineProgress();
    mvpRadar?.syncFromStats();
    hudYield?.();
  }

  let uiTimer = null;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    clearTimeout(uiTimer);
    clearTimeout(slowTimer);
    pendingAreas.clear();
    uiTimer = slowTimer = null;
    runPageRouter();
    if (canShareCharPoll()) void pollChars();
  });
  const ROUTER_TEXT_SCOPE = 'fieldset,table,legend,.xp-sunken,[role="dialog"],select,label';
  const ROUTER_SLOW_DELAY = TIMING.textRouter;
  let slowTimer = null;
  function routeArea(el, textOnly) {
    const field = el.closest('fieldset');
    if (el.closest('legend')) return 'all';
    const heading = field?.firstElementChild;
    const title = heading?.tagName === 'LEGEND' ? clean(heading.textContent) : '';
    if (/^倉庫/.test(title)) return 'warehouse';
    if (/^背包/.test(title)) return 'bag';
    if (/攤位|露天/.test(title) || el.closest('table.roi-market-table')) return 'market';
    if (/^製作/.test(title)) return 'craft';
    if (/^(必撿稀有掉落|怪物控制|掛機設定|道具設定)|^[▼▶]?\s*地圖輪替$/.test(title) || el.closest('[role="tabpanel"][aria-label="道具"]')) return 'settings';
    if (textOnly && /^(角色$|地點與戰況$|戰鬥訊息$)/.test(title)) return 'status';
    if (textOnly && el.closest('.xp-sunken')) return 'items';
    return 'all';
  }
  new MutationObserver((records) => {
    let domChanged = false, slowChanged = false, sawLog = false;
    for (const r of records) {
      const el = r.target.nodeType === 1 ? r.target : r.target.parentElement;
      if (!el || !el.isConnected || el.closest('#ro-helper-hud,#roi-helper-mvp-panel,#roi-item-hover-tooltip,[data-roi-market-browser],[data-ro-wh-bar],[data-roi-wh-open-box],[data-roi-wh-box-dialog],[data-ro-rare-helper],[data-roi-settings-tools],[data-roi-supply],[data-roi-price-search],[data-roi-upper-fold],[data-roi-party-move-bar],[data-roi-party-move-dialog],[data-roi-craft-planner],[data-roi-mail],[data-ro-guard-notice],[data-roi-quick-favorite],[data-roi-item-menu]')) continue;
      if (el.closest('.log-window')) {
        sawLog = true;
        if (r.type === 'characterData' || r.type === 'childList') queueLogLine(el.closest('.log-line'));
        r.addedNodes.forEach((n) => {
          if (n.nodeType !== 1) return;
          if (n.matches?.('.log-line')) queueLogLine(n);
          n.querySelectorAll?.('.log-line').forEach(line => queueLogLine(line));
        });
        continue;
      }
      invalidateRareRoots(r);
      if (r.type === 'attributes' && !el.matches('fieldset') && !el.querySelector('fieldset') &&
          !el.matches(hudSkillControls) && !el.querySelector(hudSkillControls) &&
          !el.matches('[role="tabpanel"][aria-label="道具"]') && !el.querySelector('[role="tabpanel"][aria-label="道具"]')) continue;
      if (r.type === 'childList') r.addedNodes.forEach((n) => {
        if (n.nodeType !== 1) return;
        n.querySelectorAll?.('.log-window .log-line').forEach(line => queueLogLine(line));
      });
      // 純文字變動且不在需處理的容器內：改走慢速通道，避免倒數計時、HP 等文字每 160ms 觸發整頁路由。
      const textOnly = r.type === 'characterData' ||
        (r.type === 'childList' && [...r.addedNodes, ...r.removedNodes].every(n => n.nodeType === 3));
      if (textOnly && !el.closest(ROUTER_TEXT_SCOPE)) {
        pendingAreas.add(isRareHeading(el.textContent) ? 'settings' : 'status');
        slowChanged = true;
        continue;
      }
      if (!pendingAreas.has('all')) pendingAreas.add(routeArea(el, textOnly));
      domChanged = true;
    }
    // 全隊移動等待中：戰鬥日誌有新行代表伺服器狀態在推進，提醒等待器重抓隊伍資料（有最小間隔）。
    if (sawLog && partyMoveActive) pageNet.events.dispatchEvent(new Event('kick'));
    if (domChanged && !uiTimer) {
      clearTimeout(slowTimer); slowTimer = null;
      uiTimer = setTimeout(flushRouterChanges, routerDelay());
    } else if (slowChanged && !uiTimer && !slowTimer) {
      slowTimer = setTimeout(flushRouterChanges, ROUTER_SLOW_DELAY);
    }
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes:true, attributeFilter:['hidden','aria-hidden','inert','class','style'] });

  // MVP 雷達（個人 MVP 時刻表）：融入儀表盤頂部與分頁，點選視窗外畫面自動關閉（儀表盤保留）
  function createMvpSchedule() {
    const schedules = {"俄塞里斯":[["夢羅克金字塔 4樓","moc_pryd04",3600000,600000]],"巴風特":[["普隆德拉迷宮森林 3樓","prt_maze03",7200000,600000]],"死靈":[["吉芬地下密穴 3樓","gef_dun02",7200000,600000]],"蜂后":[["妙勒妙勒尼山脈北區 04","mjolnir_04",7200000,600000]],"黃金蟲":[["普隆德拉地下水道 4樓","prt_sewb4",3600000,600000]],"獸人英雄":[["吉芬原野 02","gef_fild02",86400000,600000],["西邊 獸人村","gef_fild14",3600000,600000]],"海盜之王":[["艾爾貝塔沈船 2樓","treasure02",7200000,600000]],"虎王":[["斐揚森林 11","pay_fild11",7200000,600000]],"蟻后":[["夢羅克螞蟻地獄密穴 2樓","anthell02",7200000,600000]],"月夜貓":[["斐揚洞穴 5樓(廢村)","pay_dun04",3600000,600000]],"法老王":[["夢羅克人面獅身像 地下 5樓","in_sphinx5",3600000,600000]],"皮里恩":[["蘇克拉特沙漠 17","moc_fild17",7200000,600000]],"獸人酋長":[["獸人村","gef_fild10",7200000,600000]],"冰暴騎士":[["薑餅城玩具分類場","xmas_dun02",3600000,600000]],"卡崙":[["薑餅城原野","xmas_fild01",7200000,600000]],"黑暗之王":[["克雷斯特漢姆古城 地下公墓","gl_chyard",3600000,600000]],"烏龜將軍":[["舊良宮","tur_dun04",3600000,600000]],"死靈騎士":[["尼芙菲姆 鬼峽谷","nif_fild02",7980000,0]],"德古拉男爵":[["吉芬地下密穴 2樓","gef_dun01",3600000,600000]],"墨蛇君":[["崑崙武陵道院","gon_dun03",5650000,600000]],"元靈武士":[["天津町 地下神舍","ama_dun03",5460000,600000]],"古埃及王":[["夢羅克金字塔 地下 2樓","moc_pryd06",3600000,600000]],"塔奧群卡":[["克魔島西邊洞穴加露","beach_dun",18000000,600000]],"RSX-0806":[["艾音貝赫礦山 2樓","ein_dun02",7500000,600000]],"白素貞":[["龍之城審良宮","lou_dun03",7000000,600000]],"騎士領主 賽依連":[["活體實驗研究所 地下 3樓","lhz_dun03",6000000,1800000]],"十字刺客 艾勒梅斯":[["活體實驗研究所 地下 3樓","lhz_dun03",6000000,1800000]],"神工匠 哈沃得":[["活體實驗研究所 地下 3樓","lhz_dun03",6000000,1800000]],"神官 瑪嘉雷特":[["活體實驗研究所 地下 3樓","lhz_dun03",6000000,1800000]],"神射手 迪文":[["活體實驗研究所 地下 3樓","lhz_dun03",6000000,1800000]],"超魔導師 凱特莉娜":[["活體實驗研究所 地下 3樓","lhz_dun03",6000000,1800000]],"闇●劍士 賽尼亞":[["活體實驗研究所 地下 2樓","lhz_dun02",7200000,600000]],"貝思波":[["優配擂斯中心部","jupe_core",7200000,600000]],"嗒妮小姐":[["哎喲泰雅 古神殿內部","ayo_dun02",25200000,600000]],"迪塔勒泰晤勒斯":[["毀葛深淵湖水 地下洞穴 3樓","abyss_03",10800000,600000]],"齊爾-D-01":[["機械娃娃工廠 2樓","kh_dun02",7200000,3600000]],"蘭特克力斯":[["毀葛奧丁神殿北區","odin_tem03",28800000,600000]],"幽暗夢魘":[["拉赫神殿聖域二樓中區","ra_san05",18000000,600000]],"阿特羅斯":[["拉赫歐茲峽谷 02","ra_fild02",14400000,600000],["拉赫 伊達平原 03","ra_fild03",10800000,600000],["拉赫 阿巫敦拉草原 04","ra_fild04",18000000,600000]],"伊夫利特":[["菲音斯 托爾火山洞穴 3樓","thor_v03",39600000,600000]],"墮落大神官 悉潘":[["無名島修道院 地下1樓","abbey02",7200000,600000]],"詛咒蠅王":[["無名島修道院 地下2樓","abbey03",43200000,600000]],"青冠龍":[["莫斯科森林最深處","mosk_dun03",7200000,600000]]};
    const format = new Intl.DateTimeFormat('zh-TW', {
      timeZone: 'Asia/Taipei', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    });
    const formatTimeOnly = new Intl.DateTimeFormat('zh-TW', {
      timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    });

    function readMinute(text, now) {
      const line = text.normalize('NFKC').trim();
      const match = line.match(/最後一次擊殺:\s*(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})$/)
        || line.match(/打倒過\s*\(\s*(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})\s*\)\s*,\s*隊伍現在遇不到/);
      if (!match) return null;
      const [, month, day, hour, minute] = match.map(Number);
      if (hour > 23 || minute > 59) return null;
      const taipeiNow = new Date(now + 8 * 3600000);
      const year = taipeiNow.getUTCFullYear();
      let nearest = null;
      for (const y of [year, year - 1, year + 1]) {
        const local = new Date(Date.UTC(y, month - 1, day, hour, minute));
        const time = local.getTime() - 8 * 3600000;
        if (local.getUTCMonth() !== month - 1 || local.getUTCDate() !== day || time > now + 300000) continue;
        if (nearest === null || Math.abs(time - now) < Math.abs(nearest - now)) nearest = time;
      }
      return nearest;
    }

    function node(tag, text, className) {
      const el = document.createElement(tag);
      if (text != null) el.textContent = text;
      if (className) el.className = className;
      return el;
    }

    function formatDuration(ms) {
      const totalMin = Math.max(1, Math.ceil(ms / 60000));
      if (totalMin < 60) return totalMin + ' 分';
      const h = Math.floor(totalMin / 60);
      const m = totalMin % 60;
      return m ? `${h} 小時 ${m} 分` : `${h} 小時`;
    }

    function formatRange(start, end) {
      const s = format.format(start);
      const eFull = format.format(end);
      return s.slice(0, 5) === eFull.slice(0, 5)
        ? `${s} ～ ${formatTimeOnly.format(end)}`
        : `${s} ～ ${eFull}`;
    }

    const monsterIds = {"俄塞里斯":1038,"巴風特":1039,"死靈":1046,"蜂后":1059,"黃金蟲":1086,"獸人英雄":1087,"海盜之王":1112,"虎王":1115,"蟻后":1147,"月夜貓":1150,"法老王":1157,"皮里恩":1159,"獸人酋長":1190,"冰暴騎士":1251,"卡崙":1252,"黑暗之王":1272,"烏龜將軍":1312,"死靈騎士":1373,"德古拉男爵":1389,"墨蛇君":1418,"元靈武士":1492,"古埃及王":1511,"塔奧群卡":1583,"RSX-0806":1623,"白素貞":1630,"騎士領主 賽依連":1646,"十字刺客 艾勒梅斯":1647,"神工匠 哈沃得":1648,"神官 瑪嘉雷特":1649,"神射手 迪文":1650,"超魔導師 凱特莉娜":1651,"闇●劍士 賽尼亞":1658,"貝思波":1685,"嗒妮小姐":1688,"迪塔勒泰晤勒斯":1719,"齊爾-D-01":1734,"蘭特克力斯":1751,"幽暗夢魘":1768,"阿特羅斯":1785,"伊夫利特":1832,"墮落大神官 悉潘":1871,"詛咒蠅王":1874,"青冠龍":1885};
    const frames = new Map();
    async function drawPortrait(canvas) {
      const id = canvas.dataset.monster;
      try {
        if (!frames.has(id)) frames.set(id, fetch('/client/mob/'+id+'.json')
          .then(async response => {
            if (!response.ok) throw Error();
            const frame = (await response.json()).stand.frames[0];
            if (!Array.isArray(frame) || frame.length < 4 || !frame.slice(0,4).every(Number.isFinite) || frame[2] <= 0 || frame[3] <= 0) throw Error();
            return frame;
          }).catch(error => { frames.delete(id); throw error; }));
        const [x,y,w,h] = await frames.get(id);
        if (!canvas.isConnected || !isRadarOpen()) { if (canvas.isConnected) portraits.observe(canvas); return; }
        const image = new Image();
        image.src = '/client/mob/'+id+'.png';
        await image.decode();
        const ctx = canvas.getContext('2d');
        const scale = Math.min(2, (canvas.width-8)/w, (canvas.height-8)/h);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(image,x,y,w,h,(canvas.width-w*scale)/2,(canvas.height-h*scale)/2,w*scale,h*scale);
      } catch {
        if (canvas.isConnected) canvas.parentElement?.replaceChildren(node('small','圖片暫缺','no-portrait'));
      }
    }

    const style = node('style', `
      #roi-helper-mvp-open {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 4px;
        border: 0;
        border-bottom: 2px solid transparent;
        background: transparent;
      }
      #roi-helper-mvp-open:hover,
      #roi-helper-mvp-open[aria-expanded="true"] {
        border-bottom-color: var(--roi-info);
        color: var(--roi-title-text);
        background: var(--roi-surface);
      }
      #roi-helper-mvp-open .badge {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 16px;
        height: 16px;
        padding: 0 4px;
        border-radius: 999px;
        background: var(--roi-warn-soft);
        color: var(--roi-warning);
        border: 1px solid color-mix(in srgb, var(--roi-warning) 45%, transparent);
        font-size: 10.5px;
        font-weight: 800;
        font-variant-numeric: tabular-nums;
      }
      #roi-helper-mvp-open .badge:empty { display: none; }

      #roi-helper-mvp-panel {
        position: fixed;
        inset: 0;
        margin: auto;
        z-index: 2147483647;
        box-sizing: border-box;
        width: min(920px, calc(100vw - 24px));
        height: fit-content;
        max-height: 84vh;
        max-height: 84dvh;
        padding: 0;
        background: var(--roi-surface);
        backdrop-filter: blur(10px);
        color: var(--roi-text);
        border: 1px solid var(--roi-frame);
        border-radius: var(--roi-radius);
        box-shadow: 0 18px 48px var(--roi-shadow);
        font: 13px/1.45 system-ui, -apple-system, "Microsoft JhengHei", sans-serif;
        overflow: hidden;
      }
      #roi-helper-mvp-panel:not([open]) { display: none; }
      #roi-helper-mvp-panel[open] { display: flex; flex-direction: column; }

      #roi-helper-mvp-panel button {
        border: 1px solid var(--roi-edge);
        background: var(--roi-btn-bg);
        color: var(--roi-text);
        border-radius: var(--roi-radius-sm);
        padding: 5px 11px;
        font: inherit;
        font-weight: 600;
        cursor: pointer;
        transition: background .15s ease, border-color .15s ease, color .15s ease;
      }
      #roi-helper-mvp-panel button:hover {
        background: var(--roi-hover);
        border-color: var(--roi-frame);
      }
      #roi-helper-mvp-panel button:focus-visible,
      #roi-helper-mvp-open:focus-visible,
      #roi-helper-mvp-panel input:focus-visible {
        outline: 2px solid var(--roi-info);
        outline-offset: 2px;
      }

      #roi-helper-mvp-panel header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 11px 16px;
        background: var(--roi-title);
        border-bottom: 1px solid var(--roi-edge);
      }
      #roi-helper-mvp-panel .title-wrap {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      #roi-helper-mvp-panel .title-row {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      #roi-helper-mvp-panel h2 {
        margin: 0;
        color: var(--roi-title-text);
        font-size: 15.5px;
        font-weight: 750;
        letter-spacing: .01em;
      }
      #roi-helper-mvp-panel .header-actions {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-shrink: 0;
      }
      #roi-helper-mvp-panel .btn-ghost {
        background: color-mix(in srgb, var(--roi-title-text) 10%, transparent);
        border-color: color-mix(in srgb, var(--roi-title-text) 24%, transparent);
        color: var(--roi-title-text);
      }
      #roi-helper-mvp-panel .btn-ghost:hover {
        background: color-mix(in srgb, var(--roi-title-text) 20%, transparent);
      }

      #roi-helper-mvp-panel .toolbar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 9px 16px;
        background: var(--roi-panel);
        border-bottom: 1px solid var(--roi-edge-soft);
        font-size: 12.5px;
      }
      #roi-helper-mvp-panel .toolbar label {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        color: var(--roi-text);
        cursor: pointer;
      }
      #roi-helper-mvp-panel .toolbar input[type="checkbox"],
      #roi-helper-mvp-panel .mvp-rotation input[type="checkbox"] {
        accent-color: var(--roi-info);
      }
      #roi-helper-mvp-panel .filters {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      #roi-helper-mvp-panel .filter-chip {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 10px;
        border-radius: 999px;
        border: 1px solid var(--roi-edge-soft);
        background: var(--roi-surface);
        color: var(--roi-muted);
        font-size: 12px;
        font-weight: 600;
        white-space: nowrap;
      }
      #roi-helper-mvp-panel .filter-chip:hover {
        border-color: var(--roi-frame);
        color: var(--roi-text);
      }
      #roi-helper-mvp-panel .filter-chip[aria-pressed="true"] {
        background: var(--roi-selected);
        border-color: var(--roi-frame);
        color: var(--roi-title-text);
        font-weight: 700;
      }
      #roi-helper-mvp-panel .filter-chip .count {
        padding: 0 5px;
        border-radius: 999px;
        background: var(--roi-panel);
        color: var(--roi-muted);
        font-size: 11px;
        font-variant-numeric: tabular-nums;
      }
      #roi-helper-mvp-panel .filter-chip[aria-pressed="true"] .count {
        background: var(--roi-surface);
        color: var(--roi-info);
      }

      #roi-helper-mvp-panel .search-wrap {
        position: relative;
        flex: 1 1 200px;
        max-width: 260px;
      }
      #roi-helper-mvp-panel .search-input {
        width: 100%;
        box-sizing: border-box;
        padding: 5px 28px 5px 10px;
        border: 1px solid var(--roi-edge);
        border-radius: var(--roi-radius-sm);
        background: var(--roi-inset);
        color: var(--roi-text);
        font: inherit;
        font-size: 12.5px;
      }
      #roi-helper-mvp-panel .search-input::placeholder { color: var(--roi-muted); }
      #roi-helper-mvp-panel .search-clear {
        position: absolute;
        right: 4px;
        top: 50%;
        transform: translateY(-50%);
        padding: 1px 6px;
        border: none;
        background: transparent;
        color: var(--roi-muted);
        font-size: 14px;
        line-height: 1;
      }
      #roi-helper-mvp-panel .search-clear:hover {
        background: transparent;
        color: var(--roi-text);
      }

      #roi-helper-mvp-panel .mvp-rotation {
        padding: 7px 16px;
        background: var(--roi-inset);
        border-bottom: 1px solid var(--roi-edge-soft);
        font-size: 12.5px;
      }
      #roi-helper-mvp-panel .mvp-rotation > summary {
        display: flex;
        align-items: center;
        gap: 6px;
        cursor: pointer;
        font-weight: 700;
        color: var(--roi-title-text);
        user-select: none;
        list-style: none;
      }
      #roi-helper-mvp-panel .mvp-rotation > summary::-webkit-details-marker { display: none; }
      #roi-helper-mvp-panel .mvp-rotation > summary::before {
        content: '▸';
        display: inline-block;
        font-size: 11px;
        color: var(--roi-muted);
        transition: transform .15s ease;
      }
      #roi-helper-mvp-panel .mvp-rotation[open] > summary::before { transform: rotate(90deg); }
      #roi-helper-mvp-panel .mvp-rotation[hidden], #roi-helper-mvp-panel button[hidden] { display:none; }
      #roi-helper-mvp-panel .route-body {
        display:grid; gap:7px; max-height:min(36vh,310px); overflow:auto; overscroll-behavior:contain; padding-top:6px;
      }
      #roi-helper-mvp-panel .mvp-rotation-list { list-style:none; margin:0; padding:0; display:grid; gap:3px; }
      #roi-helper-mvp-panel .mvp-rotation-list:empty { display:none; }
      #roi-helper-mvp-panel .mvp-rotation-list li {
        display:flex; gap:6px; align-items:center; padding:4px 6px; background:var(--roi-surface); border-radius:5px;
      }
      #roi-helper-mvp-panel .mvp-rotation-list li > span { flex:1; min-width:0; overflow-wrap:anywhere; }
      #roi-helper-mvp-panel .mvp-rotation-list li > small { max-width:6em; }
      #roi-helper-mvp-panel .mvp-rotation-list button, #roi-helper-mvp-panel [data-route-map] { padding:3px 7px; white-space:nowrap; }
      #roi-helper-mvp-panel [data-route-map][aria-pressed="true"], #roi-helper-mvp-panel [data-route-save] {
        background:var(--roi-selected); border-color:var(--roi-frame); color:var(--roi-title-text);
      }
      #roi-helper-mvp-panel .route-body input[type="number"] {
        width:58px; box-sizing:border-box; padding:3px; border-radius:4px; background:var(--roi-inset); border:1px solid var(--roi-edge); color:var(--roi-text);
      }
      #roi-helper-mvp-panel .route-options, #roi-helper-mvp-panel .mvp-rotation-actions { display:flex; flex-wrap:wrap; align-items:center; gap:6px 12px; }
      #roi-helper-mvp-panel .route-options label { display:inline-flex; align-items:center; gap:4px; }
      #roi-helper-mvp-panel .route-message { color:var(--roi-info); }
      #roi-helper-mvp-panel .route-message[data-error="true"] { color:var(--roi-danger); }
      #roi-helper-mvp-panel .mvp-rotation-list [data-alive] { color:var(--roi-success); }
      #roi-helper-mvp-panel .route-body[inert] { opacity:.75; }
      @media (max-width:520px), (max-height:550px) {
        #roi-helper-mvp-panel[open] { overflow:auto; }
        #roi-helper-mvp-panel[open] > * { flex-shrink:0; }
        #roi-helper-mvp-panel[open] main { min-height:145px; max-height:48vh; }
        #roi-helper-mvp-panel .mvp-rotation { padding:6px 8px; }
        #roi-helper-mvp-panel .mvp-rotation-list li { flex-wrap:wrap; gap:4px; }
        #roi-helper-mvp-panel .mvp-rotation-list li > span { min-width:90px; }
      }
      #roi-helper-mvp-panel small { color: var(--roi-muted); font-size: 12px; }

      #roi-helper-mvp-panel main {
        padding: 14px 16px;
        overflow: auto;
        overscroll-behavior: contain;
        display: flex;
        flex-direction: column;
        gap: 14px;
        scrollbar-width: thin;
      }
      #roi-helper-mvp-panel .notice-bar {
        margin: 0;
        padding: 8px 12px;
        border-radius: 8px;
        background: var(--roi-panel);
        border: 1px solid var(--roi-edge-soft);
        color: var(--roi-text);
        font-size: 12px;
      }
      #roi-helper-mvp-panel .notice-bar.warn {
        background: var(--roi-warn-soft);
        border-color: color-mix(in srgb, var(--roi-warning) 45%, var(--roi-edge));
        color: var(--roi-warning);
      }

      #roi-helper-mvp-panel .group-section {
        display: flex;
        flex-direction: column;
        gap: 9px;
      }
      #roi-helper-mvp-panel .group-header {
        display: flex;
        align-items: center;
        gap: 8px;
        padding-bottom: 5px;
        border-bottom: 1px solid var(--roi-edge-soft);
        color: var(--roi-text);
        font-size: 12.5px;
        font-weight: 700;
        letter-spacing: .02em;
      }
      #roi-helper-mvp-panel .group-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        flex-shrink: 0;
      }
      #roi-helper-mvp-panel .group-dot.window { background: var(--roi-warning); box-shadow: 0 0 6px color-mix(in srgb, var(--roi-warning) 55%, transparent); }
      #roi-helper-mvp-panel .group-dot.upcoming { background: var(--roi-info); }
      #roi-helper-mvp-panel .group-dot.passed { background: var(--roi-success); }
      #roi-helper-mvp-panel .group-dot.unknown { background: var(--roi-muted); }
      #roi-helper-mvp-panel .group-count {
        color: var(--roi-muted);
        font-size: 11.5px;
        font-weight: 500;
      }

      #roi-helper-mvp-panel .cards-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 360px), 1fr));
        gap: 10px;
        align-items: stretch;
      }

      #roi-helper-mvp-panel article.mvp-card {
        position: relative;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        gap: 9px;
        padding: 11px 12px 11px 13px;
        background: var(--roi-panel);
        border: 1px solid var(--roi-edge-soft);
        border-left-width: 3.5px;
        border-radius: 9px;
        transition: border-color .15s ease, background .15s ease;
      }
      #roi-helper-mvp-panel article.mvp-card:hover {
        border-color: var(--roi-frame);
      }
      #roi-helper-mvp-panel article.mvp-card[data-state="window"] {
        border-left-color: var(--roi-warning);
      }
      #roi-helper-mvp-panel article.mvp-card[data-state="upcoming"] {
        border-left-color: var(--roi-info);
      }
      #roi-helper-mvp-panel article.mvp-card[data-state="passed"] {
        border-left-color: var(--roi-success);
      }
      #roi-helper-mvp-panel article.mvp-card[data-state="unknown"] {
        border-left-color: var(--roi-edge);
        opacity: .9;
      }

      #roi-helper-mvp-panel .boss-head {
        display: flex;
        align-items: center;
        gap: 11px;
      }
      #roi-helper-mvp-panel .portrait {
        flex: 0 0 60px;
        height: 60px;
        display: grid;
        place-items: center;
        border: 1px solid var(--roi-edge-soft);
        border-radius: 8px;
        background: var(--roi-inset);
        overflow: hidden;
      }
      #roi-helper-mvp-panel canvas {
        width: 60px;
        height: 60px;
        image-rendering: pixelated;
      }
      #roi-helper-mvp-panel .no-portrait {
        color: var(--roi-muted);
        font-size: 11px;
      }
      #roi-helper-mvp-panel .boss-info {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      #roi-helper-mvp-panel .boss-title-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      #roi-helper-mvp-panel h3 {
        margin: 0;
        color: var(--roi-text);
        font-size: 15px;
        font-weight: 700;
        letter-spacing: .01em;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      #roi-helper-mvp-panel .status-pill {
        flex-shrink: 0;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
        background: var(--roi-surface);
        color: var(--roi-muted);
        border: 1px solid var(--roi-edge-soft);
      }
      #roi-helper-mvp-panel .status-pill[data-state="window"] {
        background: var(--roi-warn-soft);
        border-color: color-mix(in srgb, var(--roi-warning) 45%, transparent);
        color: var(--roi-warning);
      }
      #roi-helper-mvp-panel .status-pill[data-state="upcoming"] {
        background: var(--roi-info-soft);
        border-color: color-mix(in srgb, var(--roi-info) 45%, transparent);
        color: var(--roi-info);
      }
      #roi-helper-mvp-panel .status-pill[data-state="passed"] {
        background: var(--roi-ok-soft);
        border-color: color-mix(in srgb, var(--roi-success) 45%, transparent);
        color: var(--roi-success);
      }

      #roi-helper-mvp-panel .kill-meta {
        display: flex;
        align-items: center;
        gap: 6px;
        color: var(--roi-muted);
        font-size: 11.5px;
        font-variant-numeric: tabular-nums;
      }
      #roi-helper-mvp-panel .source-tag {
        padding: 1px 6px;
        border-radius: 4px;
        background: var(--roi-info-soft);
        color: var(--roi-info);
        font-size: 10.5px;
        font-weight: 600;
      }

      #roi-helper-mvp-panel .maps-list {
        display: flex;
        flex-direction: column;
        gap: 7px;
        padding-top: 8px;
        border-top: 1px solid var(--roi-edge-soft);
      }
      #roi-helper-mvp-panel .multi-map-hint {
        color: var(--roi-muted);
        font-size: 11px;
      }
      #roi-helper-mvp-panel .map-row {
        display: flex;
        flex-direction: column;
        gap: 5px;
        padding: 7px 9px;
        border-radius: 7px;
        background: var(--roi-surface);
        border: 1px solid var(--roi-edge-soft);
      }
      #roi-helper-mvp-panel .map-top {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      #roi-helper-mvp-panel .map-btn {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 4px 9px;
        background: var(--roi-panel);
        border-color: var(--roi-edge);
        color: var(--roi-text);
        font-size: 12px;
        font-weight: 600;
        text-align: left;
      }
      #roi-helper-mvp-panel .map-btn:hover {
        background: var(--roi-selected);
        border-color: var(--roi-frame);
        color: var(--roi-title-text);
      }
      #roi-helper-mvp-panel .map-btn::after {
        content: '前往 ›';
        color: var(--roi-info);
        font-size: 11px;
        font-weight: 600;
      }
      #roi-helper-mvp-panel .interval-tag {
        color: var(--roi-muted);
        font-size: 11px;
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
      }
      #roi-helper-mvp-panel .window-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 12px;
      }
      #roi-helper-mvp-panel .window-label {
        color: var(--roi-muted);
        font-size: 11.5px;
      }
      #roi-helper-mvp-panel .time {
        color: var(--roi-warning);
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }
      #roi-helper-mvp-panel .progress-track {
        height: 4px;
        border-radius: 999px;
        background: var(--roi-inset);
        overflow: hidden;
      }
      #roi-helper-mvp-panel .progress-fill {
        height: 100%;
        border-radius: 999px;
        background: var(--roi-info);
      }
      #roi-helper-mvp-panel .progress-fill[data-state="window"] { background: var(--roi-warning); }
      #roi-helper-mvp-panel .progress-fill[data-state="passed"] { background: var(--roi-success); }

      #roi-helper-mvp-panel .empty-state {
        padding: 28px 16px;
        text-align: center;
        color: var(--roi-muted);
        background: var(--roi-panel);
        border: 1px dashed var(--roi-edge);
        border-radius: 9px;
      }

      #roi-helper-mvp-panel .mvp-travel {
        display: grid;
        gap: 6px;
        padding: 0 16px;
        font-size: 12px;
      }
      #roi-helper-mvp-panel .mvp-travel:has([role="status"]:not(:empty)) {
        padding: 8px 16px;
        background: var(--roi-inset);
        border-top: 1px solid var(--roi-edge-soft);
      }
      #roi-helper-mvp-panel footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 9px 16px;
        background: var(--roi-panel);
        border-top: 1px solid var(--roi-edge-soft);
      }
      @media (prefers-reduced-motion: reduce) {
        #roi-helper-mvp-panel button, #roi-helper-mvp-panel article.mvp-card, #roi-helper-mvp-panel .mvp-rotation > summary::before { transition: none; }
      }

      @media (max-width: 560px) {
        #roi-helper-mvp-panel .toolbar { flex-flow: column nowrap; align-items: stretch; padding:7px 8px; gap:6px; }
        #roi-helper-mvp-panel .filters { display:grid; grid-template-columns:repeat(auto-fit,minmax(72px,1fr)); gap:3px; }
        #roi-helper-mvp-panel .filter-chip { justify-content:center; padding:4px 1px; gap:3px; }
        #roi-helper-mvp-panel .search-wrap { flex:none; min-width:0; max-width:none; }
        #roi-helper-mvp-panel .map-top { flex-wrap: wrap; }
      }
    `);
    document.head.append(style);

    const open = document.createElement('button');
    open.id = 'roi-helper-mvp-open';
    open.type = 'button';
    open.className = 'ro-tab';
    open.setAttribute('aria-expanded', 'false');
    open.setAttribute('aria-controls', 'roi-helper-mvp-panel');
    open.title = '開啟／收合 MVP 雷達（開啟時點視窗外畫面可自動關閉）';
    const openLabel = node('span', '🧭 MVP');
    const openBadge = node('span', '', 'badge');
    openBadge.title = '目前處於預估重生時段的 MVP 數量';
    open.append(openLabel, openBadge);

    const panel = document.createElement('div');
    panel.id = 'roi-helper-mvp-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'false');
    panel.setAttribute('aria-labelledby', 'roi-helper-mvp-title');
    panel.hidden = true;

    const isRadarOpen = () => !panel.hidden && panel.hasAttribute('open');

    const title = node('h2', '🧭 個人 MVP 雷達');
    title.id = 'roi-helper-mvp-title';
    const meta = node('small', '');
    const titleRow = node('div', null, 'title-row');
    titleRow.append(title);
    const titleWrap = node('div', null, 'title-wrap');
    titleWrap.append(titleRow, meta);

    const refresh = node('button', '重新整理');
    refresh.type = 'button';
    const close = node('button', '關閉', 'btn-ghost');
    close.type = 'button';

    let refreshTimer;
    function closeRadar(returnFocus = false) {
      if (!isRadarOpen()) return;
      route.cancel();
      renderKey = '';
      panel.removeAttribute('open');
      panel.hidden = true;
      open.setAttribute('aria-expanded', 'false');
      clearInterval(refreshTimer);
      portraits.disconnect();
      if (returnFocus && open.isConnected) open.focus({ preventScroll: true });
    }

    close.onclick = () => closeRadar(true);

    const headerActions = node('div', null, 'header-actions');
    headerActions.append(refresh, close);
    const header = document.createElement('header');
    header.append(titleWrap, headerActions);

    let activeFilter = 'all';
    let searchQuery = '';
    const filterDefs = [
      ['all', '全部'],
      ['ready', '可挑戰'],
      ['upcoming', '即將重生'],
      ['recorded', '有紀錄']
    ];
    const filterBar = node('div', null, 'filters');
    const filterButtons = new Map();
    for (const [key, label] of filterDefs) {
      const btn = node('button', null, 'filter-chip');
      btn.type = 'button';
      btn.setAttribute('aria-pressed', key === activeFilter ? 'true' : 'false');
      const txt = node('span', label);
      const cnt = node('span', '0', 'count');
      btn.append(txt, cnt);
      btn.onclick = () => {
        activeFilter = key;
        for (const [k, b] of filterButtons) {
          b.setAttribute('aria-pressed', k === activeFilter ? 'true' : 'false');
        }
        render(latestData || capture());
      };
      filterButtons.set(key, btn);
      filterBar.append(btn);
    }

    const searchWrap = node('div', null, 'search-wrap');
    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'search-input';
    searchInput.placeholder = '搜尋 MVP 或地圖名稱 / ID…';
    searchInput.setAttribute('aria-label', '搜尋 MVP 或地圖');
    const searchClear = node('button', '×', 'search-clear');
    searchClear.type = 'button';
    searchClear.title = '清除搜尋';
    searchClear.hidden = true;
    searchInput.addEventListener('input', () => {
      searchQuery = searchInput.value.trim().toLowerCase();
      searchClear.hidden = !searchQuery;
      render(latestData || capture());
    });
    searchClear.onclick = () => {
      searchInput.value = '';
      searchQuery = '';
      searchClear.hidden = true;
      searchInput.focus();
      render(latestData || capture());
    };
    searchWrap.append(searchInput, searchClear);

    const toolbar = node('div', null, 'toolbar');
    const mergeLabel = document.createElement('label');
    const mergeSwitch = document.createElement('input');
    mergeSwitch.type = 'checkbox';
    mergeSwitch.checked = state.mvpMergeRoster;
    mergeSwitch.onchange = () => {
      state.mvpMergeRoster = mergeSwitch.checked;
      savePrefs();
      refreshPreferences();
    };
    mergeLabel.append(mergeSwitch, ' 合併同帳號分身紀錄');
    toolbar.append(filterBar, mergeLabel, searchWrap);

    const results = document.createElement('main');
    const footer = document.createElement('footer');
    footer.append(
      node('small', '台北時間 (UTC+8) · 點選視窗外畫面自動關閉'),
      node('small', '「前往」單次移動同帳號隊員，擺攤角色略過')
    );

    const portraits = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting && isRadarOpen()) {
        portraits.unobserve(entry.target);
        drawPortrait(entry.target);
      }
    }, { root: results });

    const travelStatus = node('div');
    travelStatus.setAttribute('role', 'status');
    const travelCancel = node('button', '取消同帳號移動');
    travelCancel.type = 'button';
    travelCancel.hidden = true;
    const travelResults = node('div');
    travelResults.style.cssText = 'max-height:22vh;overflow:auto;';
    const travel = node('section', null, 'mvp-travel');
    travel.append(travelStatus, travelResults, travelCancel);
    panel.append(header, toolbar, results, travel, footer);
    document.body.append(panel);

    function nativeProfileName() {
      const menu = document.querySelector('nav.xp-menubar[aria-label="主選單"]');
      return menu?.parentElement?.querySelector(':scope > .xp-title .caption')
        ?.textContent.match(/-\s*\[([^\]]+)\]/)?.[1].trim() || '';
    }

    function currentSnapshot(expectedName) {
      const root = document.getElementById('root');
      if (!root) return null;
      const key = Object.keys(root).find(k => k.startsWith('__reactContainer$'));
      const stack = [root[key]?.stateNode?.current];
      let identity = null;
      for (let steps = 0; stack.length && steps < 4000; steps++) {
        const fiber = stack.pop();
        if (!fiber) continue;
        const props = fiber.memoizedProps;
        for (const snap of [props?.data?.s, props?.snap, props?.s]) {
          const name = typeof snap?.character?.name === 'string' ? snap.character.name.trim() : '';
          if (!name || (expectedName && name !== expectedName)) continue;
          if (Array.isArray(snap.mvpLastKill)) return snap;
          if (snap.mapId != null) identity ??= snap;
        }
        if (fiber.sibling) stack.push(fiber.sibling);
        if (fiber.child) stack.push(fiber.child);
      }
      return identity;
    }

    function timestamp(value) {
      if (typeof value !== 'number' && typeof value !== 'string') return null;
      const at = typeof value === 'number' ? value : Date.parse(value);
      return Number.isFinite(at) && at > 0 && Number.isFinite(new Date(at).getTime()) ? at : null;
    }

    const visibleIgnoringAria = el => el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
    let navigating = false;
    async function chooseMap(map, id) {
      if (navigating) return;
      navigating = true;
      travelResults.replaceChildren();
      travelStatus.textContent = '同帳號前往 ' + map + '…';
      try {
        const result = await startSharedPartyMove(id, (message) => {
          travelStatus.textContent = map + ' · ' + message;
        }, (cancel) => {
          travelCancel.hidden = !cancel;
          travelCancel.onclick = cancel;
        });
        travelStatus.textContent = result.ok ? '同帳號隊員已抵達 ' + map + ' 並開始掛機' : '同帳號移動未完成 · ' + map;
        for (const line of result.lines) travelResults.append(node('div', line));
      } catch (error) {
        travelStatus.textContent = '無法移動同帳號隊員 · ' + error.message;
      } finally { navigating = false; }
    }

    const cacheRoot = 'ro-idle.mvp.v1/';
    const profileKey = cacheRoot + 'last-profile';
    const memory = new Map();
    const savedKillsCache = new Map();
    const mvpChangeKey = 'roi-mvp-record-change-v1';
    let lastProfile = '';
    let storageFailed = false;
    try { lastProfile = sessionStorage.getItem(profileKey) || ''; } catch { log("mvp", "無法取得或同步本機 MVP 設定"); }

    function prefixFor(profile) {
      return cacheRoot + encodeURIComponent(profile) + '/';
    }

    function mvpBossName(name) {
      const trimmed = name.trim();
      return /^詛咒蠅王?(?:\s*[/／]\s*詛咒蠅王?)?$/.test(trimmed) ? '詛咒蠅王' : trimmed;
    }

    function remember(profile, name, at) {
      const key = prefixFor(profile) + name;
      const previous = memory.get(key) || 0;
      if (at <= previous) return;
      let newest = at;
      try {
        const stored = timestamp(Number(localStorage.getItem(key))) || 0;
        newest = Math.max(stored, at);
        if (at > stored) {
          localStorage.setItem(key, String(at));
          if (typeof GM_addValueChangeListener === 'function') {
            try { GM_setValue(mvpChangeKey, validateMvpChange({ key, at })); } catch { log("mvp", "無法取得或同步本機 MVP 設定"); }
          }
        }
      } catch { storageFailed = true; }
      memory.set(key, newest);
      savedKillsCache.delete(profile);
    }
    function savedKills(profile) {
      if (savedKillsCache.has(profile)) return savedKillsCache.get(profile);
      const prefix = prefixFor(profile);
      const kills = new Map();
      function merge(key, at) {
        if (!key?.startsWith(prefix) || !at) return;
        const name = mvpBossName(key.slice(prefix.length));
        kills.set(name, Math.max(kills.get(name) || 0, at));
      }
      for (const [key, at] of memory) merge(key, at);
      try {
        for (let n = 0; n < localStorage.length; n++) {
          const key = localStorage.key(n);
          if (key?.startsWith(prefix)) merge(key, timestamp(Number(localStorage.getItem(key))));
        }
      } catch { storageFailed = true; }
      if (savedKillsCache.size >= 32) savedKillsCache.delete(savedKillsCache.keys().next().value);
      savedKillsCache.set(profile, kills);
      return kills;
    }

    function validateMvpChange(value) {
      if (!isPlainRecord(value) || typeof value.key !== 'string' || value.key.length > 512 ||
          !value.key.startsWith(cacheRoot) || value.key === profileKey || !timestamp(value.at)) throw Error('MVP 變更訊號格式不符');
      return { key: value.key, at: value.at };
    }
    function invalidateSavedKills(key) {
      if (typeof key !== 'string' || !key.startsWith(cacheRoot) || key === profileKey) return;
      memory.delete(key);
      for (const profile of savedKillsCache.keys()) {
        if (key.startsWith(prefixFor(profile))) savedKillsCache.delete(profile);
      }
    }
    window.addEventListener('storage', event => {
      if (event.storageArea !== localStorage) return;
      if (event.key === null) { memory.clear(); savedKillsCache.clear(); }
      else invalidateSavedKills(event.key);
    });
    listenRemote(mvpChangeKey, validateMvpChange, (change) => invalidateSavedKills(change.key));

    let lastBackgroundAt = -Infinity;
    let latestData;
    let serverRecords = null, serverReadBusy = false, serverReadAt = -Infinity, serverRetryAt = 0;
    let serverReadError = '';
    async function refreshServerRecords(force = false) {
      const actor = Number(state.activeCharId), epoch = refineIdentityEpoch;
      if (!(actor > 0) || document.hidden || serverReadBusy || performance.now() < serverRetryAt ||
          (!force && performance.now() - serverReadAt < TIMING.mvpBackground)) return;
      serverReadBusy = true;
      serverReadAt = performance.now();
      try {
        const result = await partyApiJson('/api/characters/' + actor + '?deferCatchup=1');
        if (Number(state.activeCharId) !== actor || refineIdentityEpoch !== epoch) return;
        const snapshot = result?.snapshot;
        if (Number(result?.characterId) !== actor || typeof snapshot?.character?.name !== 'string' || !snapshot.character.name.trim() || !snapshot.mapId ||
            !Array.isArray(snapshot.mvpLastKill) || snapshot.mvpLastKill.some(entry =>
              !entry || typeof entry.name !== 'string' || (!entry.noMvp && entry.at != null && !timestamp(entry.at)))) {
          throw Error('伺服器討伐紀錄尚未完整');
        }
        serverRecords = { actor, epoch, snapshot };
        serverReadError = '';
        const data = capture();
        if (isRadarOpen()) render(data);
      } catch (error) {
        if (Number(state.activeCharId) !== actor || refineIdentityEpoch !== epoch) return;
        if (error?.status === 429 || error?.code === 'RATE_LIMITED') {
          serverRetryAt = performance.now() + 60000;
          serverReadError = '讀取討伐紀錄觸發限流，暫停查詢 1 分鐘。';
        } else {
          serverReadError = '即時討伐紀錄更新失敗，正在顯示先前紀錄 · ' + error.message;
        }
        if (isRadarOpen()) render(capture());
      } finally { serverReadBusy = false; }
    }
    const findStatsList = () => [...document.querySelectorAll('ul[aria-label="MVP 最後一次擊殺"]')]
      .find((list) => visibleIgnoringAria(list) && !list.closest('[hidden],[inert],[aria-hidden="true"]'));
    function capture(list = findStatsList()) {
      const nativeName = nativeProfileName();
      const fgName = foregroundMvpSnapshot?.character?.name?.trim() || '';
      const api = fgName && (!nativeName || fgName === nativeName) ? foregroundMvpSnapshot : null;
      const snap = api ? null : currentSnapshot(nativeName);
      const profile = nativeName || api?.character?.name?.trim() || snap?.character?.name?.trim() || '';
      if (profile && profile !== lastProfile) {
        lastProfile = profile;
        serverReadError = '';
        try { sessionStorage.setItem(profileKey, profile); } catch { log("mvp", "無法取得或同步本機 MVP 設定"); }
      }
      const live = new Map();
      function record(name, at) {
        if (typeof name !== 'string' || !name || !at) return;
        const boss = mvpBossName(name);
        if (!boss) return;
        live.set(boss, Math.max(live.get(boss) || 0, at));
        if (profile) remember(profile, boss, at);
      }
      if (list) {
        const now = Date.now();
        for (const row of list.children) {
          const name = row.children[0]?.textContent.trim();
          if (name && !/未變身[，,]\s*沒有 MVP/.test(name)) {
            record(name, readMinute(row.children[1]?.textContent || '', now));
          }
        }
      }
      for (const records of [api?.mvpLastKill, snap?.mvpLastKill]) {
        if (!Array.isArray(records)) continue;
        for (const entry of records) {
          if (!entry?.noMvp) record(entry?.name, timestamp(entry?.at));
        }
      }
      for (const source of [api, snap]) recordMapSnapshot(profile, source, live);
      const field = list?.closest('fieldset');
      if (profile && field?.querySelector('legend')?.textContent.trim() === '地點與戰況') {
        const mapRow = [...field.querySelectorAll('span')].find(el => el.textContent.trim() === '地圖')?.parentElement;
        const place = mapRow?.lastElementChild?.textContent.replace(/\s/g, '');
        for (const row of list.children) {
          const boss = mvpBossName(row.children[0]?.textContent || '');
          const map = schedules[boss]?.find(m => m[0].replace(/\s/g, '') === place);
          const at = readMinute(row.children[1]?.textContent || '', Date.now());
          if (map && at && !ambiguousMapTime(profile, boss, map[1], at))
            remember(profile, mapKey(boss, map[1]), at);
        }
      }
      const authoritative = serverRecords?.actor === Number(state.activeCharId) &&
        serverRecords.epoch === refineIdentityEpoch && serverRecords.snapshot.character.name.trim() === profile
        ? serverRecords.snapshot : null;
      if (authoritative) {
        // Fresh authenticated data wins over another character's saved history and old Fiber props,
        // without regressing a newer live kill received from foreground API/Fiber during the 15s refresh window.
        for (const entry of authoritative.mvpLastKill) {
          if (entry.noMvp) continue;
          const boss = mvpBossName(entry.name), at = timestamp(entry.at);
          if (!boss || !at) continue;
          live.set(boss, Math.max(live.get(boss) || 0, at));
          remember(profile, boss, at);
          const id = entry.mapId ?? authoritative.mapId;
          if (schedules[boss]?.some(map => map[1] === id) &&
              (entry.mapId || !ambiguousMapTime(profile, boss, id, at))) {
            const key = mapKey(boss, id);
            live.set(key, Math.max(live.get(key) || 0, at));
            remember(profile, key, at);
          }
        }
      }
      latestData = {profile, live, hasList:Boolean(list) || Array.isArray(snap?.mvpLastKill) || Boolean(api) || Boolean(authoritative)};
      updateFloatingBadge(latestData);
      return latestData;
    }

    function mapKey(boss, id) { return boss + '@' + id; }
    // Native text reports only minutes. An unattributed repeat from a different map
    // cannot confirm a second kill within the same displayed minute.
    function ambiguousMapTime(profile, boss, id, at) {
      const maps = schedules[boss];
      if (!maps || maps.length < 2) return false;
      const kills = savedKills(profile);
      return maps.some(map => map[1] !== id &&
        Math.floor(kills.get(mapKey(boss, map[1])) / 60000) === Math.floor(at / 60000));
    }
    function mapTime(kills, boss, id) {
      return kills.get(mapKey(boss, id)) ?? (schedules[boss]?.length === 1 ? kills.get(boss) : undefined);
    }
    function recordMapSnapshot(profile, snap, live) {
      if (!profile || snap?.character?.name?.trim() !== profile || !Array.isArray(snap.mvpLastKill)) return;
      for (const entry of snap.mvpLastKill) {
        if (entry?.noMvp || typeof entry?.name !== 'string') continue;
        const boss = mvpBossName(entry.name), at = timestamp(entry.at);
        const id = entry.mapId || snap.mapId;
        if (!at || !id || !schedules[boss]?.some(map => map[1] === id)) continue;
        if (!entry.mapId && ambiguousMapTime(profile, boss, id, at)) continue;
        const key = mapKey(boss, id);
        live.set(key, Math.max(at, live.get(key) || 0));
        remember(profile, key, at);
      }
    }
    function bossTiming(name, maps, kills, now) {
      if (!maps.length) return evaluateBoss(name, kills.get(name), [], now);
      const order = ['window', 'passed', 'upcoming', 'unknown'];
      return maps.map(map => evaluateBoss(name, mapTime(kills, name, map[1]), [map], now))
        .sort((a,b) => order.indexOf(a.state) - order.indexOf(b.state) || a.sortTime - b.sortTime)[0];
    }
    function evaluateBoss(name, at, maps, now) {
      const known = Number.isFinite(at);
      if (!known || !maps?.length) {
        return { state: 'unknown', sortTime: Infinity, badgeText: '時間未知' };
      }
      let hasWindow = false;
      let earliestUpcoming = Infinity;
      let latestPassed = -Infinity;
      for (const [, , base, variance] of maps) {
        if (base == null) continue;
        const start = at + base;
        const end = start + (variance || 0);
        if (now >= start && now <= end) hasWindow = true;
        else if (now < start) earliestUpcoming = Math.min(earliestUpcoming, start);
        else latestPassed = Math.max(latestPassed, end);
      }
      if (hasWindow) {
        return { state: 'window', sortTime: 0, badgeText: '重生時段中' };
      }
      if (Number.isFinite(earliestUpcoming)) {
        return {
          state: 'upcoming',
          sortTime: earliestUpcoming,
          badgeText: '約 ' + formatDuration(earliestUpcoming - now) + '後'
        };
      }
      if (latestPassed > -Infinity) {
        return { state: 'passed', sortTime: -latestPassed, badgeText: '已過預估時段' };
      }
      return { state: 'unknown', sortTime: Infinity, badgeText: '時間未知' };
    }

    function displayKills(owner, live) {
      const kills = new Map(owner ? savedKills(owner) : undefined);
      const sources = new Map();
      if (state.mvpMergeRoster && owner && state.chars.some(c => c.name === owner)) {
        for (const c of state.chars) {
          if (!c.name || c.name === owner) continue;
          for (const [name, at] of savedKills(c.name)) {
            if (at <= (kills.get(name) || 0)) continue;
            kills.set(name, at);
            sources.set(name, c.name);
          }
        }
      }
      for (const [name, at] of live) {
        kills.set(name, at);
        sources.delete(name);
      }
      return { kills, sources };
    }
    function refreshPreferences() {
      route.syncRoute();
      mergeSwitch.checked = state.mvpMergeRoster;
      if (isRadarOpen()) render();
      else if (latestData) updateFloatingBadge(latestData);
    }
    function updateFloatingBadge(data) {
      if (!data) return;
      const now = Date.now();
      const { profile, live, hasList } = data;
      const historical = !profile && !hasList && lastProfile;
      const owner = profile || historical;
      const { kills } = displayKills(owner, live);
      let windowCount = 0;
      for (const [name, maps] of Object.entries(schedules)) {
        const info = bossTiming(name, maps, kills, now);
        if (info.state === 'window') windowCount++;
      }
      const text = state.mvpBadge !== false && windowCount > 0 ? String(windowCount) : '';
      if (openBadge.textContent !== text) openBadge.textContent = text;
    }

    function captureBackground() {
      void refreshServerRecords();
      const now = performance.now();
      if (now - lastBackgroundAt >= TIMING.mvpCaptureGap) {
        capture();
        lastBackgroundAt = now;
      }
      return latestData;
    }

    let lastStatsList, lastStatsText = '', lastStatsProfile = '';
    function syncFromStats() {
      const list = findStatsList();
      const text = list?.textContent || '';
      const profile = nativeProfileName();
      if (list === lastStatsList && text === lastStatsText && profile === lastStatsProfile) return;
      lastStatsList = list;
      lastStatsText = text;
      lastStatsProfile = profile;
      const data = capture(list);
      if (isRadarOpen()) render(data);
    }

    let renderKey = '';
    function render(data = capture()) {
      route.selectActor();
      const scrollTop = isRadarOpen() ? results.scrollTop : 0;
      const focused = document.activeElement;
      const focusedBoss = focused?.closest?.('article')?.querySelector('h3')?.textContent;
      const focusedMap = focused?.title;
      const now = Date.now();
      const { profile, live, hasList } = data;
      const historical = !profile && !hasList && lastProfile;
      const owner = profile || historical;
      const { kills, sources } = displayKills(owner, live);

      const key = JSON.stringify([Math.floor(now / TIMING.mvpRender), owner, profile, hasList, searchQuery, activeFilter,
        state.rotationEntry, serverReadError, storageFailed, [...kills], [...live], [...sources]]);
      if (renderKey === key && results.childElementCount) return;
      renderKey = key;
      portraits.disconnect();
      results.replaceChildren();
      if (serverReadError) results.append(node('p', serverReadError, 'notice-bar warn'));
      results.append(node('p', '即時紀錄以伺服器回應為準；尚未讀取的地圖顯示各角色本機快取，歷史筆數可能不同。', 'notice-bar'));

      meta.textContent = historical
        ? `角色：${owner}（本機離線紀錄）`
        : `${profile || '未辨識角色'} · 更新於 ${format.format(now)}`;

      if (historical) {
        results.append(node('p', `目前畫面未載入角色快照，以下顯示「${owner}」在本機保存的擊殺時間。`, 'notice-bar'));
      } else if (!profile && hasList) {
        results.append(node('p', '目前無法辨識角色名稱；開啟一次「統計」分頁即可依角色自動保存紀錄。', 'notice-bar'));
      } else if (!hasList && !kills.size) {
        results.append(node('p', '等待目前角色的地點與戰況紀錄。', 'notice-bar'));
      }
      if (storageFailed) {
        results.append(node('p', '瀏覽器目前無法寫入 localStorage，重新整理網頁後紀錄可能不會保留。', 'notice-bar warn'));
      }

      const allNames = [...new Set([...[...kills.keys()].filter(key => !key.includes('@')), ...Object.keys(schedules)])];
      const items = allNames.map(name => {
        const maps = Object.hasOwn(schedules, name) ? schedules[name] : [];
        let at, sourceKey = name;
        if (maps.length) {
          for (const map of maps) {
            const t = mapTime(kills, name, map[1]);
            if (Number.isFinite(t) && (!Number.isFinite(at) || t > at)) {
              at = t;
              sourceKey = kills.has(mapKey(name, map[1])) ? mapKey(name, map[1]) : name;
            }
          }
          if (!Number.isFinite(at) && maps.length === 1) at = kills.get(name);
        } else {
          at = kills.get(name);
        }
        const evalInfo = bossTiming(name, maps, kills, now);
        return { name, at, sourceKey, maps, ...evalInfo };
      });

      const counts = {
        all: items.length,
        ready: items.filter(i => i.state === 'window' || i.state === 'passed').length,
        upcoming: items.filter(i => i.state === 'upcoming').length,
        recorded: items.filter(i => Number.isFinite(i.at)).length
      };
      for (const [key, btn] of filterButtons) {
        btn.querySelector('.count').textContent = String(counts[key] ?? 0);
      }

      const filtered = items.filter(item => {
        if (activeFilter === 'ready' && item.state !== 'window' && item.state !== 'passed') return false;
        if (activeFilter === 'upcoming' && item.state !== 'upcoming') return false;
        if (activeFilter === 'recorded' && !Number.isFinite(item.at)) return false;
        if (searchQuery) {
          const hitName = item.name.toLowerCase().includes(mvpBossName(searchQuery));
          const hitMap = item.maps.some(([m, id]) => m.toLowerCase().includes(searchQuery) || id.toLowerCase().includes(searchQuery));
          if (!hitName && !hitMap) return false;
        }
        return true;
      });

      if (!filtered.length) {
        results.append(node('div', '沒有符合目前篩選或搜尋條件的 MVP。', 'empty-state'));
        results.scrollTop = 0;
        return;
      }

      const groups = [
        { key: 'window', label: '預估重生時段中（建議立即前往）', list: [] },
        { key: 'upcoming', label: '即將進入重生時段', list: [] },
        { key: 'passed', label: '已過預估時段（可能已重生或未被擊殺）', list: [] },
        { key: 'unknown', label: '尚無擊殺紀錄', list: [] }
      ];
      const groupMap = Object.fromEntries(groups.map(g => [g.key, g]));
      for (const item of filtered) {
        groupMap[item.state].list.push(item);
      }
      for (const g of groups) {
        g.list.sort((a, b) => a.sortTime - b.sortTime || a.name.localeCompare(b.name, 'zh-Hant'));
      }

      for (const g of groups) {
        if (!g.list.length) continue;
        const section = node('section', null, 'group-section');
        const gHeader = node('div', null, 'group-header');
        gHeader.append(
          node('span', null, `group-dot ${g.key}`),
          node('span', g.label),
          node('span', `(${g.list.length})`, 'group-count')
        );
        const grid = node('div', null, 'cards-grid');

        for (const { name, at, sourceKey, maps, state, badgeText } of g.list) {
          const known = Number.isFinite(at);
          const missing = !kills.has(name) && hasList;
          const card = document.createElement('article');
          card.className = 'mvp-card';
          card.dataset.state = state;

          const head = node('div', null, 'boss-head');
          if (Object.hasOwn(monsterIds, name)) {
            const portrait = node('div', null, 'portrait');
            const canvas = document.createElement('canvas');
            canvas.setAttribute('aria-hidden', 'true');
            canvas.width = canvas.height = 128;
            canvas.dataset.monster = monsterIds[name];
            portrait.append(canvas);
            head.append(portrait);
            portraits.observe(canvas);
          }

          const info = node('div', null, 'boss-info');
          const titleLine = node('div', null, 'boss-title-row');
          const pill = node('span', known ? badgeText : (missing ? '清單無紀錄' : '時間未知'), 'status-pill');
          pill.dataset.state = state;
          titleLine.append(node('h3', name), pill);

          const killMeta = node('div', null, 'kill-meta');
          if (known) {
            const isLive = live.get(sourceKey) === at || live.get(name) === at;
            const sourceName = sources.get(sourceKey) ?? sources.get(name);
            killMeta.append(
              node('span', (isLive ? '最後擊殺 ' : '上次紀錄 ') + format.format(at)),
              node('span', sourceName ? '快取 · ' + sourceName : isLive ? '即時' : '快取', 'source-tag')
            );
          } else {
            killMeta.append(node('span', missing ? '目前清單無擊殺紀錄' : '尚未讀取到擊殺時間'));
          }
          info.append(titleLine, killMeta);
          head.append(info);
          card.append(head);

          if (!maps?.length) {
            card.append(node('small', '官方地圖表未列出出沒地圖與重生間隔。'));
            grid.append(card);
            continue;
          }

          const mapsList = node('div', null, 'maps-list');
          if (maps.length > 1 && known) {
            mapsList.append(node('div', '多張候選地圖（請對照實際擊殺地點）', 'multi-map-hint'));
          }

          for (const [map, id, base, variance] of maps) {
            const row = node('div', null, 'map-row');
            const top = node('div', null, 'map-top');
            const place = node('button', map, 'map-btn');
            place.type = 'button';
            place.title = '同帳號前往 ' + id;
            place.onclick = () => chooseMap(map, id);

            const intervalText = base == null
              ? '間隔未知'
              : `${Math.round(base / 60000)}${variance ? '～' + Math.round((base + variance) / 60000) : ''} 分`;
            top.append(place, route.mapButton(id), node('span', intervalText, 'interval-tag'));
            row.append(top);

            if (focusedBoss === name && focusedMap === place.title) {
              place.focus({ preventScroll: true });
            }

            const at = mapTime(kills, name, id);
            if (Number.isFinite(at) && base != null) {
              const start = at + base;
              const end = start + (variance || 0);
              const mapState = now < start ? 'upcoming' : (now <= end ? 'window' : 'passed');

              const winRow = node('div', null, 'window-row');
              const labelText = mapState === 'upcoming'
                ? `約 ${formatDuration(start - now)}後進入`
                : (mapState === 'window' ? '重生時段中' : '已過預估時段');
              const timeEl = node('span', formatRange(start, end), 'time');
              timeEl.setAttribute('aria-label', '預估重生 ' + timeEl.textContent);
              winRow.append(node('span', labelText, 'window-label'), timeEl);
              row.append(winRow);

              const track = node('div', null, 'progress-track');
              const fill = node('div', null, 'progress-fill');
              fill.dataset.state = mapState;
              const ratio = end > at ? Math.max(0, Math.min(1, (now - at) / (end - at))) : 1;
              fill.style.width = Math.round(ratio * 100) + '%';
              track.append(fill);
              row.append(track);
            }

            mapsList.append(row);
          }

          card.append(mapsList);
          grid.append(card);
        }

        section.append(gHeader, grid);
        results.append(section);
      }

      results.scrollTop = scrollTop;
    }

    function draggable(el, handle) {
      const key = el.id + '-position-v1';
      let saved, drag, suppress = false;
      try { saved = JSON.parse(localStorage.getItem(key)); } catch { log("mvp", "無法取得或同步本機 MVP 設定"); }
      function place(x,y) {
        const rect = el.getBoundingClientRect();
        Object.assign(el.style, {margin:'0',right:'auto',bottom:'auto',
          left:Math.max(0, Math.min(x,innerWidth-rect.width))+'px',
          top:Math.max(0, Math.min(y,innerHeight-rect.height))+'px'});
      }
      function restore() {
        if (el.getClientRects().length && saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) place(saved.x,saved.y);
      }
      Object.assign(handle.style,{touchAction:'none',cursor:'grab',userSelect:'none'});
      handle.title='拖曳調整位置';
      handle.addEventListener('pointerdown',e=>{
        if (!e.isPrimary || e.button!==0 || (handle!==el && e.target.closest('button,input'))) return;
        const r=el.getBoundingClientRect();
        drag={id:e.pointerId,x:e.clientX,y:e.clientY,left:r.left,top:r.top};
        suppress=false;
        handle.setPointerCapture(e.pointerId);
      });
      handle.addEventListener('pointermove',e=>{
        if (drag?.id!==e.pointerId) return;
        const dx=e.clientX-drag.x, dy=e.clientY-drag.y;
        if (!suppress && Math.hypot(dx,dy)<5) return;
        suppress=true;
        place(drag.left+dx,drag.top+dy);
      });
      handle.addEventListener('lostpointercapture',()=>{
        if (drag && suppress) {
          const r=el.getBoundingClientRect(); saved={x:r.left,y:r.top};
          try {localStorage.setItem(key,JSON.stringify(saved));} catch { log("mvp", "無法取得或同步本機 MVP 設定"); }
        }
        drag=null;
      });
      handle.addEventListener('click',e=>{
        if (suppress && e.detail) { e.preventDefault();e.stopImmediatePropagation(); }
        suppress=false;
      },true);
      window.addEventListener('resize',restore);
      restore();return restore;
    }

    const positionPanel = draggable(panel, header);
    // 編排行數、篩選結果改變高度時，也要限制已拖曳的位置。
    if (typeof ResizeObserver === 'function') new ResizeObserver(positionPanel).observe(panel);
    function openRadar() {
      if (isRadarOpen()) return;
      void refreshServerRecords();
      panel.hidden = false;
      panel.setAttribute('open', '');
      open.setAttribute('aria-expanded', 'true');
      render();
      positionPanel();
      if (!document.activeElement || !panel.contains(document.activeElement)) {
        searchInput.focus({ preventScroll: true });
      }
      clearInterval(refreshTimer);
      refreshTimer = window.setInterval(() => {
        if (isRadarOpen() && !document.hidden) render(captureBackground());
      }, TIMING.mvpRender);
    }
    function toggleRadar() {
      if (isRadarOpen()) closeRadar();
      else openRadar();
    }

    open.onclick = (e) => {
      e.stopPropagation();
      toggleRadar();
    };
    refresh.onclick = () => { void refreshServerRecords(true); render(); };

    document.addEventListener('pointerdown', (e) => {
      if (!isRadarOpen()) return;
      const target = e.target;
      if (!(target instanceof Element)) return;
      if (panel.contains(target) || open.contains(target)) return;
      closeRadar();
    }, true);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isRadarOpen()) closeRadar(true);
    });

    const route = createMvpRoutePlanner({schedules, node, results, openRadar, closeRadar, isRadarOpen});
    captureBackground();
    window.setInterval(() => { if (!document.hidden) captureBackground(); }, TIMING.mvpBackground);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) captureBackground(); });
    window.addEventListener('pagehide', captureBackground);
    document.addEventListener('click', event => {
      const control = event.target.closest?.('button, [role="tab"], a');
      if (control && !control.closest('#ro-helper-hud') && !panel.contains(control) && /掛機設定|尋找怪物|切換角色|回城|地圖/.test(control.textContent)) captureBackground();
    }, true);
    const knownBosses = new Set(Object.keys(schedules).map(clean));
    return { button: open, syncFromStats, refreshPreferences, openRoute:route.openRoute, syncRoute:route.syncRoute, isKnownBoss: name => knownBosses.has(name) };
  }
  // Read the currently mounted recipes so character skills and native limits stay authoritative.
  function mountCraftPlanner(field, arrows) {
    if (field.querySelector('[data-roi-craft-planner]')) return;
    const panel = document.createElement('details');
    panel.dataset.roiCraftPlanner = '';
    panel.className = 'roi-disclosure';
    panel.style.cssText = 'margin:6px 0;';
    const summary = element('summary', '製作規劃');
    const body = document.createElement('div');
    body.style.cssText = 'display:grid;gap:8px;padding:8px 10px;';
    const filterRow = document.createElement('div');
    filterRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;align-items:center;';
    const search = document.createElement('input');
    search.type = 'search';
    search.className = 'roi-input';
    search.placeholder = '找材料或成品';
    search.setAttribute('aria-label', '搜尋製作配方');
    search.style.cssText = 'flex:0 1 160px;min-width:120px;';
    const choices = document.createElement('select');
    choices.className = 'roi-select';
    choices.setAttribute('aria-label', '選擇製作配方');
    choices.style.cssText = 'flex:1 1 200px;min-width:0;';
    filterRow.append(search, choices);
    const actionRow = document.createElement('div');
    actionRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;align-items:center;';
    const amount = document.createElement('input');
    amount.type = 'number';
    amount.className = 'roi-input';
    amount.min = '1';
    amount.value = '1';
    amount.style.cssText = 'width:76px;font-variant-numeric:tabular-nums;';
    const label = element('label', arrows ? '預計新增箭矢 ' : '預計嘗試次數 ');
    label.style.cssText = 'display:inline-flex;align-items:center;gap:6px;font-size:12px;';
    label.append(amount);
    const unit = document.createElement('select');
    unit.className = 'roi-select';
    unit.setAttribute('aria-label', '箭矢目標單位');
    if (arrows) {
      unit.append(new Option('支', '1'), new Option('組（每組 500 支）', '500'));
      label.append(unit);
    }
    const status = element('p', '');
    status.className = 'roi-status';
    status.setAttribute('role', 'status');
    status.style.cssText = 'margin:0;';
    const setStatus = (msg, tone = '') => {
      status.textContent = msg;
      if (tone) status.dataset.tone = tone;
      else delete status.dataset.tone;
    };
    const apply = element('button', '填入遊戲製作欄');
    apply.type = 'button';
    apply.className = 'roi-btn roi-btn-primary';
    const recipes = () => {
      const options = [];
      const query = search.value.trim().toLowerCase();
      for (const row of field.querySelectorAll('ul > li')) {
        const name = row.querySelector('b')?.textContent.trim();
        const description = row.querySelector('span.flex-1')?.textContent || '';
        if (!name) continue;
        const outputs = arrows ? [...(description.split('→')[1] || '').matchAll(/(?:^|、)\s*([^、]+?)\s*×\s*(\d+)/g)] : [];
        const add = (product, yieldCount) => {
          const text = arrows ? name + ' → ' + product : name;
          if (yieldCount > 0 && (!query || text.toLowerCase().includes(query))) options.push({text, row, yieldCount, name, product});
        };
        if (arrows) outputs.forEach(match => add(match[1].trim(), Number(match[2])));
        else add(name, 1);
      }
      return options;
    };
    const refresh = () => {
      const previous = choices.value;
      choices.replaceChildren(...recipes().map(item => new Option(item.text, item.text)));
      if ([...choices.options].some(option => option.value === previous)) choices.value = previous;
      setStatus(choices.length ? '' : '目前沒有符合的製作配方。', choices.length ? '' : 'muted');
    };
    panel.ontoggle = () => { if (panel.open) refresh(); };
    search.oninput = refresh;
    apply.onclick = () => {
      const matches = recipes().filter(item => item.text === choices.value);
      if (matches.length !== 1) { refresh(); setStatus('請重新選擇目前的配方。', 'warn'); return; }
      const {row, yieldCount} = matches[0];
      const goal = amount.valueAsNumber * (arrows ? Number(unit.value) : 1);
      if (!Number.isSafeInteger(amount.valueAsNumber) || !Number.isSafeInteger(goal) || goal < 1) { setStatus('請輸入正整數。', 'warn'); return; }
      const count = Math.ceil(goal / yieldCount);
      const inputs = [...row.querySelectorAll('input[type="number"][aria-label]')];
      const withinMax = input => !input.max || count <= Number(input.max);
      const target = inputs.find(input => !input.disabled && /批次(?:數量|次數)$/.test(input.getAttribute('aria-label')) && withinMax(input))
        || inputs.find(input => !input.disabled && /(?:數量|次數)$/.test(input.getAttribute('aria-label')) && withinMax(input));
      if (!target) { setStatus('超出目前可填數量，請調低目標或確認材料與 SP。', 'warn'); return; }
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(target, String(count));
      target.dispatchEvent(new Event('input', {bubbles:true}));
      target.dispatchEvent(new Event('change', {bubbles:true}));
      target.focus();
      setStatus('已填入 ' + count + ' 次' + (arrows ? '，預計新增 ' + count * yieldCount + ' 支所選箭矢' : '') + '。請核對遊戲欄位與倉庫選項後開始製作。', 'ok');
    };
    const lookup = element('button', arrows ? '跨城查材料' : '跨城查成品');
    lookup.type = 'button';
    lookup.className = 'roi-btn';
    lookup.onclick = async () => {
      const matches = recipes().filter(item => item.text === choices.value);
      if (matches.length !== 1) { refresh(); return; }
      const name = matches[0].name;
      const epoch = refineIdentityEpoch;
      const stale = () => epoch !== refineIdentityEpoch || document.hidden;
      lookup.disabled = true;
      try {
        if (!findTownSearchUI(true)) {
          const tab = [...document.querySelectorAll('nav[aria-label="主選單"] button')].find(button => clean(button.textContent) === '攤位');
          if (!tab || tab.disabled) { setStatus('目前無法開啟攤位。', 'warn'); return; }
          tab.click();
          const ready = await waitForUi(() => findTownSearchUI(true), {timeout:3000, shouldAbort:stale});
          if (!ready && !stale()) { setStatus('開啟攤位搜尋逾時，請稍後再試。', 'warn'); return; }
        }
        if (!stale() && findTownSearchUI(true)) await triggerNativeTownSearch(name, true);
      } catch (error) { log('craft', '跨城查價中止', error.message); setStatus('跨城查價失敗：' + error.message, 'warn'); }
      finally { lookup.disabled = false; }
    };
    actionRow.append(label, apply, lookup);
    body.append(filterRow, actionRow, status);
    panel.append(summary, body);
    field.querySelector(':scope > legend').after(panel);
  }
  let equipEngine, equipLoading = false, equipRetryAt = 0, equipBusy = false;
  const equipSelector = '[data-roi-equip]';
  let confirmedEquip = null;
  function effectiveEquipment(native) {
    if (!confirmedEquip || (state.activeCharId && confirmedEquip.actor !== state.activeCharId) || confirmedEquip.epoch !== refineIdentityEpoch) {
      confirmedEquip = null;
      return native;
    }
    const equipment = {...native};
    for (const [slot, change] of confirmedEquip.slots) {
      if (native[slot] !== change.before) confirmedEquip.slots.delete(slot);
      else if (change.after == null) delete equipment[slot];
      else equipment[slot] = change.after;
    }
    if (!confirmedEquip.slots.size) confirmedEquip = null;
    return equipment;
  }
  function equipPlans(s, uid, rowDef) {
    if (!s?.equipment || s.activity === 'dead' || !Array.isArray(s.inventory)) return [];
    const stack = s.inventory.find(it => it.uid === uid);
    if (!stack || stack.broken || stack.unidentified) return [];
    const def = rowDef || PACK_ITEMS_MAP?.get(stack.itemId);
    const worn = Object.keys(s.equipment).find(slot => s.equipment[slot] === uid);
    if (worn) return [{cmd:{type:'unequip',slot:worn},slot:worn,replaced:[]}];
    if (def?.category !== 'equipment') return [];
    const plans = [];
    if (equipEngine) {
      for (const hand of [undefined, 'left']) {
        const result = equipEngine.ga(s.character,{items:s.inventory},{...s.equipment},uid,hand);
        if (result.ok) plans.push({cmd:{type:'equip',uid,...(hand ? {hand} : {})},slot:result.slot,replaced:result.replaced});
      }
    } else {
      const ch = s.character, slots = def.slots;
      if (!Array.isArray(slots) || !slots.length || !Number.isFinite(ch.baseLv) ||
          ch.baseLv < (def.equipLevel ?? 0) || !(def.jobs === 'all' || Array.isArray(def.jobs) && def.jobs.includes(ch.job))) return [];
      let slot = slots[0];
      if (slot === 'accessory1' || slot === 'accessory2')
        slot = s.equipment.accessory1 && !s.equipment.accessory2 ? 'accessory2' : 'accessory1';
      const twoHanded = type => ['2hSword','2hSpear','2hAxe','2hMace','2hStaff','bow','katar'].includes(type);
      const replaced = new Set([s.equipment[slot]].filter(Boolean));
      for (const [other, wornUid] of Object.entries(s.equipment)) {
        if (!wornUid || other === slot) continue;
        const wornItem = s.inventory.find(it=>it.uid===wornUid);
        const wornDef = s.quickDefs?.get(wornItem?.itemId) || PACK_ITEMS_MAP?.get(wornItem?.itemId);
        if (slot === 'weapon' && other === 'shield' && twoHanded(def.weaponType) ||
            slot === 'shield' && other === 'weapon' && (!wornDef || twoHanded(wornDef.weaponType)) ||
            slot.startsWith('head') && other.startsWith('head') && (!wornDef || wornDef.slots?.some(part=>slots.includes(part)))) replaced.add(wornUid);
      }
      plans.push({cmd:{type:'equip',uid},slot,replaced:[...replaced]});
    }
    const normal = plans[0];
    if (normal?.slot === 'accessory1' && s.equipment.accessory1 && s.equipment.accessory2) {
      plans.push({cmd:normal.cmd,slot:'accessory2',replaced:[s.equipment.accessory2],clear:'accessory2'});
    }
    return plans;
  }
  function refreshEquipButtons() {
    const active = new Set();
    const bag = state.quickEquip && !document.hidden && document.querySelector('input[aria-label="搜尋物品"]') && readBackpackContext();
    if (bag && (!equipEngine || !PACK_ITEMS_MAP) && !equipLoading && Date.now() >= equipRetryAt) {
      // 只載入已核對匯出介面的原生模組；改版時停用，避免誤判。
      const link = document.querySelector('link[rel="modulepreload"][href="/assets/pet-CIHikMQy.js"]');
      if (link || (!PACK_ITEMS_MAP && document.querySelector('link[rel="modulepreload"][href^="/assets/pack-"]'))) {
        equipLoading = true;
        equipRetryAt = Date.now() + 5000;
        Promise.allSettled([link ? import(link.href) : null,Promise.resolve().then(loadLootPack)]).then(([result]) => {
          const module = result.value || {};
          if (typeof module.ga === 'function' && module.ma) equipEngine = module;
          readFiberForUi(refreshEquipButtons);
        }).finally(() => { equipLoading = false; });
      }
    }
    const bagActor = bag && (snapshotCharacterId(bag.s) ||
      (bag.s.character.name === state.activeCharName && state.activeCharId));
    if (bag && bagActor && (!state.activeCharId || state.activeCharId === bagActor)) {
      const quickDefs = new Map(bag.rows.filter(r=>r.def).map(r=>[r.st.itemId,r.def]));
      const snapshot = {...bag.s,quickDefs, equipment:effectiveEquipment(bag.s.equipment || {})};
      for (const {uid,row,st,def} of bag.rows) {
        if (!st) continue;
        const plans = equipPlans(snapshot,uid,def);
        if (!plans.length) continue;
        const host = bag.modern ? row : row.cells[0];
        if (!host) continue;
        const signature = JSON.stringify([refineIdentityEpoch,bagActor,uid,plans]);
        let bar = host.querySelector(':scope > [data-roi-equip]');
        if (bar?.dataset.roiEquip !== signature) {
          bar?.remove();
          bar = document.createElement('span');
          bar.dataset.roiEquip = signature;
          const epoch = refineIdentityEpoch, actor = bagActor;
          const isCurrent = () => bar.isConnected && state.quickEquip && !document.hidden && epoch === refineIdentityEpoch && (!state.activeCharId || actor === state.activeCharId) &&
            String(getReactFiber(row)?.key) === String(uid);
          const add = (label,fn) => {
            const b = element('span',label);
            b.setAttribute('role','button'); b.tabIndex = 0;
            b.className = 'roi-btn roi-btn-sm';
            b.onkeydown = e => {
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); if (!e.repeat) b.click(); }
            };
            b.onclick = e => { e.stopPropagation(); e.preventDefault(); if (isCurrent() && !hasActiveOperation()) fn(); };
            bar.append(b);
          };
          const execute = async plan => {
            equipBusy = true;
            try {
              const read = () => partyApiJson('/api/characters/'+actor+'?deferCatchup=1');
              const remember = view => {
                if (epoch !== refineIdentityEpoch || (state.activeCharId && actor !== state.activeCharId) || +view?.characterId !== actor ||
                    !view.snapshot?.equipment || !Array.isArray(view.snapshot.inventory)) return false;
                const native = readFiberForUi(() => readBackpackContext(true))?.s;
                if (!native?.equipment || native.character.name !== bag.s.character.name) return false;
                const slots = new Map();
                const after = view.snapshot.equipment;
                for (const slot of new Set([...Object.keys(native.equipment),...Object.keys(after)])) {
                  if (native.equipment[slot] !== after[slot]) slots.set(slot,{before:native.equipment[slot],after:after[slot]});
                }
                confirmedEquip = {actor,epoch,slots};
                return true;
              };
              const current = await read();
              if (!isCurrent() || !remember(current) || !Number.isSafeInteger(current.commandRevision) ||
                  current.snapshot.inventory.find(it=>it.uid===uid)?.itemId !== st.itemId ||
                  !equipPlans({...current.snapshot,quickDefs},uid,def).some(p=>JSON.stringify(p)===JSON.stringify(plan))) return;
              let revision = current.commandRevision;
              if (plan.clear) {
                const removed = await partyCommand(actor,{type:'unequip',slot:plan.clear},revision);
                const view = removed.view;
                remember(view);
                if (!isCurrent() || +view?.characterId !== actor || !Number.isSafeInteger(view.commandRevision) ||
                    !equipPlans({...view.snapshot,quickDefs},uid,def).some(p=>p.slot===plan.slot && !p.replaced.length)) throw Error('請核對已卸下的飾品與空位');
                revision = view.commandRevision;
              }
              const result = await partyCommand(actor,plan.cmd,revision);
              const confirmsAction = view => {
                const equipment = view?.snapshot?.equipment;
                if (!equipment) return false;
                return plan.cmd.type === 'equip' ? equipment[plan.slot] === uid : equipment[plan.slot] !== uid;
              };
              if (epoch === refineIdentityEpoch && (!state.activeCharId || actor === state.activeCharId)) {
                const view = confirmsAction(result?.view) ? result.view : await read();
                if (!remember(view) || !confirmsAction(view)) throw Error('尚未確認最新穿戴狀態');
              }
            } catch (error) { if (epoch === refineIdentityEpoch) alert('快速穿脫已停止，請核對背包。'+error.message); }
            finally { equipBusy = false; readFiberForUi(refreshEquipButtons); }
          };
          const verb = plans[0].cmd.type === 'equip' ? '裝備' : '卸下';
          add(verb, () => {
            if (bar.children.length > 1) { while (bar.children.length > 1) bar.lastChild.remove(); return; }
            const p = plans[0];
            if (plans.length === 1 && !p.replaced.some(id=>id !== snapshot.equipment[p.slot])) { void execute(p); return; }
            for (const choice of plans) {
              const names = choice.replaced.map(id=>(quickDefs.get(bag.s.inventory.find(it=>it.uid===id)?.itemId) || PACK_ITEMS_MAP?.get(bag.s.inventory.find(it=>it.uid===id)?.itemId))?.name || '#'+id);
              add((equipEngine?.ma[choice.slot] || choice.slot)+(names.length?'・換下 '+names.join('、'): '・空位'),()=>void execute(choice));
            }
          });
          host.prepend(bar);
        }
        active.add(bar);
      }
    }
    for (const bar of document.querySelectorAll(equipSelector)) if (!active.has(bar)) bar.remove();
  }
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

  function planWarehouseMail(rows, snapshot, pack, attachmentLimit) {
    const capacity = snapshot.derived?.weightMax * 0.9 - snapshot.weight;
    const slots = Math.min(attachmentLimit, 100 - snapshot.inventory.length);
    if (!Number.isFinite(capacity) || capacity <= 0 || slots < 1) throw Error('背包剩餘格數或負重不足');
    // 相同滿載批次只記一次，預覽大量材料時不建立逐封清單。
    const runs = [];
    let parts = [], weight = 0;
    const flush = () => {
      if (parts.length) runs.push({parts, repeat:1});
      parts = []; weight = 0;
    };
    for (const row of rows) {
      let left = row.qty;
      const unit = pack.items.get(row.id)?.weight;
      if (!Number.isSafeInteger(left) || left < 1 || !Number.isFinite(unit) || unit < 0)
        throw Error('數量或負重資料不足');
      const fits = free => unit === 0 ? left : Math.min(left, Math.ceil(free / unit) - 1);
      if (fits(capacity) < 1) throw Error(row.name + '：目前連一件也無法領出');
      while (left > 0) {
        const qty = fits(capacity - weight);
        if (qty < 1 || parts.length >= slots) { flush(); continue; }
        if (!parts.length && qty < left) {
          const repeat = Math.floor(left / qty);
          runs.push({parts:[{...row, qty}], repeat});
          left -= repeat * qty;
        } else {
          parts.push({...row, qty});
          weight += unit * qty;
          left -= qty;
        }
      }
    }
    flush();
    return runs;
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
    return entries.map(({row,qty})=>mailRow(row,qty));
  }

  function mailRow(row,qty,knownVisible = false) {
    const info=row.querySelector('button[aria-label$="的物品資訊"]');
    const name=clean(info?.getAttribute('aria-label')?.replace(/的物品資訊$/,''));
    const readIdentity=()=>info ? warehouseFavoriteRow(info) : null;
    const initial=readIdentity();
    const sid=positiveId(initial?.sid ?? getReactFiber(row)?.key), id=Number(initial?.id ?? warehouseItemId(row));
    const checkRow = (isVisible, cur) => {
      if (!isVisible || !sid || !id || !name || positiveId(cur?.sid ?? getReactFiber(row)?.key)!==sid ||
          Number(cur?.id ?? warehouseItemId(row))!==id) throw Error('倉庫列已變動，請重新選取');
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
        if (data.guard.lock?.includes(row.id) || item?.locked) throw Error(row.name+'：遊戲已上鎖，請先在遊戲解除鎖定再寄送');
        if(!item || item.itemId!==row.id || !def || def.noTrade || item.bound ||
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
      const candidates=grid
        ? [...grid.querySelectorAll('button[aria-label$="的物品資訊"]')].map(info=>info.parentElement)
        : field.querySelectorAll(':scope > ul > li');
      const stacks=initial.stacks;
      const eligible=(row,item,data)=>item && item.itemId===row.id && data.pack.items.has(row.id) &&
        !data.pack.items.get(row.id).noTrade && !item.locked && !item.bound && !data.guard.lock?.includes(row.id) && positiveId(item.qty);
      for(const candidate of candidates){
        if(!visible(candidate))continue;
        try{
          const row=mailRow(candidate,1,true);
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
      let available=choiceOptions.size;
      function markChoice(sid, taken){
        const option=choiceOptions.get(sid);
        if(!option || option.disabled===taken)return;
        option.hidden=taken;
        option.disabled=taken;
        available+=taken ? -1 : 1;
      }
      function updateSelection(){
        picker.disabled=available===0 || (!batch && rows.length>=limit);
        send.disabled=!rows.length;
        status.textContent='已選 '+rows.length+' 項，每封上限 '+limit+' 項；核對時依負重計算封數與費用';
      }
      picker.onchange=()=>{
        const row=choices.get(Number(picker.value));
        picker.selectedIndex=0;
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
          rows.splice(index,1);entry.remove();markChoice(row.sid,false);updateSelection();
        };
        entry.append(nameSpan,units,all,remove);list.append(entry);row.units=units;markChoice(row.sid,true);
      }
      for(const row of rows)appendRow(row);
      footer.prepend(back,send);updateSelection();
      send.onclick=async()=>{
        if(running || hasActiveOperation() || !rows.length)return;
        let current = [];
        const delivered = new Map();
        let sent=0,phase='尚未領倉',started=false;
        try {
          check();const dest=to.value.trim();
          if(!dest || state.chars.some(c=>c.name===dest))throw Error('請輸入不同帳號且互為好友的角色');
          for(const r of rows){r.qty=r.units.valueAsNumber;r.verify();if(!positiveId(r.qty)||r.qty>Number(r.units.max))throw Error('數量超出庫存');}
          const runs = planWarehouseMail(rows, view.snapshot, initial.pack, limit);
          const letters = runs.reduce((n, run) => n + run.repeat, 0), cost = letters * (mail.fee + 2*townFee);
          if (!Number.isSafeInteger(cost) || cost > view.snapshot.character.zeny) throw Error('分封寄送費用超過餘額');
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
          for (const {parts:chunk, repeat} of runs) for (let part = 0; part < repeat; part++) {
            current = chunk;
            phase = '本封尚未領倉';
            guard();const data=await load();guard();
            const s=data.view.snapshot;
            if(s.mapId!==view.snapshot.mapId || data.townFee!==townFee || data.mail.fee!==mail.fee || data.mail.maxItems!==mail.maxItems ||
                !(s.character.zeny>=(letters-sent)*(mail.fee+2*townFee)))throw Error('地圖、費用或餘額已變動');
            let weight=0;
            for(const r of chunk){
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
            for (const r of chunk) delivered.set(r.sid, (delivered.get(r.sid) || 0) + r.qty);
            current = [];
            sent++;phase='本封已寄出';status.textContent='已寄 '+sent+' / '+letters+' 封';
            if(sent===1)GM_setValue(key,[dest,...recent().filter(n=>n!==dest)].slice(0,8));
          }
        }catch(error){
          const names=items=>items.map(r=>r.name+' ×'+r.qty).join('、');
          const remaining = rows.map(r => ({name:r.name, qty:r.qty-(delivered.get(r.sid)||0)-
            (current.find(part=>part.sid===r.sid)?.qty||0)})).filter(r=>r.qty>0);
          status.textContent=['已寄 '+sent+' 封', phase+(current.length?'：'+names(current):''), remaining.length?'尚未處理：'+names(remaining):'', error.message].filter(Boolean).join(' · ');
        }
        finally{if(running){running=warehouseMailBusy=false;close.textContent='關閉';if(!started)for(const el of dlg.querySelectorAll('input,select,button'))el.disabled=false;}}
      };
    } catch(error){status.textContent=error.message;}
  }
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

  let mvpRadar;
  if (!location.pathname.startsWith('/info')) {
    try {
      mvpRadar = createMvpSchedule();
    } catch (error) {
      log('mvp', '時刻表初始化失敗', error.name);
    }
  }

  document.querySelectorAll('.log-window .log-line').forEach(line => queueLogLine(line, true));
  listenSharedSettings();
  if (canShareCharPoll()) listenRemote(charPollKey, validateCharPoll, applySharedCharPoll);
  window.addEventListener('focus', runPageRouter);
  // Remove the previous version's classes from nodes left in the live page.
  const oldRowClass = ['ro', 'wh', 'locked'].join('-');
  const oldBadgeClasses = ['lock', 'unlock'].map(kind => ['ro', 'badge', kind].join('-'));
  document.querySelectorAll(`li.${oldRowClass}`).forEach(row => row.classList.remove(oldRowClass));
  document.querySelectorAll('button[data-ro-lock]').forEach(button => button.classList.remove(...oldBadgeClasses));
  ensureHUD(); pollChars(); runPageRouter();
  let lastHudTick = -Infinity;
  setInterval(() => {
    clearTransientCharAlerts(null, Date.now() - TIMING.charAlertExpiry);
    if (document.hidden) return;
    const now = performance.now();
    if (state.smartPower && !isActiveWindow() && now - lastHudTick < TIMING.hudRefresh * 1.8) return;
    lastHudTick = now;
    ensureHUD(); updateHUD();
    if (Date.now() - lastRouterAt > 1200) readFiberForUi(refreshRareHelper);
    const itemGroup = document.querySelector(lootItemGroupSelector);
    const lootAnchor = document.querySelector(lootOpenKoreSelector) ?? itemGroup;
    if (lootAnchor) lootSyncPanels.get(lootAnchor)?.(itemGroup);
  }, TIMING.hudRefresh);
  setInterval(pollChars, charPollInterval);
})();
