// 倉庫列 WeakMap 簽名略過後的出售保護：被略過的列若被勾成「賣掉」仍須取消。
const fs = require('fs'); const path = require('path');
const { JSDOM } = require(path.join(__dirname, 'node_modules/jsdom'));
const src = fs.readFileSync(process.argv[2], 'utf8');
function slice(name) { const m = new RegExp('(?:async )?function ' + name + '\\(').exec(src); if (!m) throw Error(name);
  let i = src.indexOf('{', m.index + src.slice(m.index).indexOf(')')), d = 0, j = i;
  for (; j < src.length; j++) { if (src[j] == '{') d++; else if (src[j] == '}') { d--; if (!d) break; } } return src.slice(m.index, j + 1); }
const dom = new JSDOM(`<body><fieldset id="wh"><legend>倉庫</legend><ul>
  <li><img src="/client/item/4001.png"><input type="checkbox" aria-label="賣掉 波利卡片"><button aria-label="波利卡片的物品資訊">波利卡片</button></li>
  <li><img src="/client/item/909.png"><input type="checkbox" aria-label="賣掉 杰勒比結晶"><button aria-label="杰勒比結晶的物品資訊">杰勒比結晶</button> ×30</li>
</ul></fieldset></body>`, { pretendToBeVisual: true });
const { document } = dom.window;
const state = { whProtect: true, whProtectPins: true, whSaleReview: true, whAutoEquipCard: true, whMarks: {}, whAutoLocks: {}, whPins: {}, customProtectWords: [] };
const saved = new Map();
const env = { GM_getValue: (key, fallback) => saved.get(key) ?? fallback, GM_setValue: (key, value) => saved.set(key, value), document, state, getReactFiber: row => row.testFiber, clean: s => String(s || '').normalize('NFKC').replace(/\s+/g, ' ').trim(),
  visible: el => Boolean(el && el.isConnected), instanceLockReasons: new Set(['自動保護：精煉裝備', '自動保護：有洞裝備', '自動保護：特殊/插卡']),
  priceOptions: { enabled: false }, ITEM_NAME_CACHE: new Map(), syncWarehouseCustomView() {}, setWarehouseSaleReview() {},
  savePrefs() {}, syncHudSettings() {}, findTownSearchUI: () => null, syncMktMount() {}, triggerNativeTownSearch() {}, sleep: () => Promise.resolve(),
  warehouseTotal: () => selectedCount, setWarehouseEntry(field, id, v) { const k = { marks: 'whMarks', autoLocks: 'whAutoLocks', pins: 'whPins' }[field]; if (v === null) delete state[k][id]; else state[k][id] = v; } };
let selectedCount = 1;
const body = ['showWarehouseGuardNotice', 'hasWarehouseGuard', 'refreshWarehouse', 'getLockReason', 'warehouseItemId', 'readSaleItems'].map(slice).join('\n');
const pre = /warehouseRowSignatures/.test(src) ? 'const warehouseRowSignatures = new WeakMap(); let whSearchBusy = false;' : 'let whSearchBusy = false;';
// 3.5.1.2 起 getLockReason 依賴 isStarProtected（單行 const），一併取出。
const starLine = (/^\s*const isStarProtected = .*$/m.exec(src) || [''])[0];
const api = new Function(...Object.keys(env), pre + starLine + body + '\nreturn { refreshWarehouse, readSaleItems };')(...Object.values(env));
const [card, gem] = document.querySelectorAll('li input[type=checkbox]');
let ok = true; const check = (label, cond) => { console.log((cond ? 'PASS ' : 'FAIL ') + label); ok &&= cond; };
api.refreshWarehouse();
check('首輪：卡片自動上鎖', card.closest('li').hasAttribute('data-roi-wh-locked'));
{
const cardRow = card.closest('li');
const lookup = cardRow.querySelector.bind(cardRow);
let controlReads = 0;
cardRow.querySelector = selector => {
  if (/^(input|button|\[data-ro)/.test(selector)) controlReads++;
  return lookup(selector);
};
api.refreshWarehouse();                       // 第二輪：簽名相同 → 略過
check('倉庫穩定列不重查四個控制項', controlReads === 0);
lookup('[data-ro-lock]').remove();
lookup('[data-roi-wh-pin-search]').remove();
api.refreshWarehouse();
check('原生重繪後重建遺失的鎖與查價鈕', lookup('[data-ro-lock]')?.dataset.roiWhBadge === 'lock' && !!lookup('[data-roi-wh-pin-search]'));
delete cardRow.querySelector;
}
card.checked = true;                          // 原生勾選（property 變更，無 DOM mutation，簽名不變）
api.refreshWarehouse();
check('簽名未變的鎖定列被勾「賣掉」→ 仍被取消', card.checked === false);
gem.checked = true; api.refreshWarehouse();
check('未鎖定列的勾選保持', gem.checked === true);
state.whMarks['909'] = 'lock'; api.refreshWarehouse();   // 跨頁同步改鎖（DOM 不變）
check('遠端改為鎖定（DOM 未變）→ 已勾選的賣掉被取消並標鎖', gem.checked === false && gem.closest('li').hasAttribute('data-roi-wh-locked'));
const gemRow = gem.closest('li');
const style = document.createElement('style');
const highlightRule = src.match(/li\[data-roi-wh-locked\] \{[^}]+\}/g) || [];
check('倉庫高亮只有一條樣式規則', highlightRule.length === 1);
style.textContent = highlightRule.join(''); document.head.append(style);
gemRow.className = '';
check('React 清空 class 後依然高亮（未重跑刷新）', gemRow.dataset.roiWhLocked === '' &&
  dom.window.getComputedStyle(gemRow).borderLeftWidth === '3px');
check('鎖定按鈕使用 data 狀態', gemRow.querySelector('[data-ro-lock]').dataset.roiWhBadge === 'lock');
document.querySelector('[data-ro-wh-bar] button').click();
check('React 清空 class 後批次勾選仍排除鎖定列', !gem.checked);
// 舊版倉庫沒有圖示。DOM 仍指向舊 Fiber 時，應使用已提交的列。
gemRow.querySelector('img').remove();
delete state.whMarks['909'];
const oldRoot = { stateNode: {} };
const currentRoot = { stateNode: oldRoot.stateNode };
oldRoot.stateNode.current = currentRoot;
const item = { sid: 'stack-1', itemId: 909 };
gemRow.testFiber = { return: oldRoot, child: { memoizedProps: { it: { ...item, itemId: 4001 } } },
  alternate: { stateNode: gemRow, key: item.sid, return: currentRoot, child: { memoizedProps: { it: item } } } };
gem.checked = true;
const sale = document.createElement('button');
sale.textContent = '直接賣掉 1 項';
const readSale = () => api.readSaleItems(document.querySelector('#wh'), sale);
const reviewed = readSale()[0];
check('舊版無圖示：從已提交的倉庫列核對物品與數量', reviewed.id === '909' && reviewed.qty === 30);
const saleError = () => { try { readSale(); } catch (error) { return error.message; } };
state.whMarks['909'] = 'lock';
check('舊版無圖示：上鎖道具仍阻擋出售', saleError()?.includes('已上鎖'));
delete state.whMarks['909'];
const quantity = document.createElement('input');
quantity.type = 'number';
quantity.value = '31.5';
gemRow.append(quantity);
check('舊版無圖示：無效數量仍阻擋出售', saleError()?.includes('無法核對'));
quantity.remove();
item.sid = 'other-stack';
check('舊版無圖示：倉庫列識別不一致時阻擋出售', saleError()?.includes('無法核對'));
const settings = document.createElement('button');
settings.setAttribute('aria-expanded', 'false');
settings.textContent = '🛡 保護設定';
document.body.prepend(settings);
const cardRow = card.closest('li');
const badge = document.createElement('span');
badge.title = '卡片：不能手動賣給商店或丟棄';
badge.setAttribute('aria-label', '卡片');
cardRow.append(badge);
state.whMarks['4001'] = 'neutral';
document.querySelector('[data-ro-wh-bar] button').click();
check('原生保護即時優先於本地解鎖，快選略過', !card.checked);
api.refreshWarehouse();
check('原生保護顯示為已鎖', cardRow.querySelector('[data-ro-lock]').disabled);
badge.remove();
delete state.whMarks['4001'];
document.querySelector('[data-ro-wh-bar] button').click();
check('原生取消卡片保護後立即可快選，舊快取不干擾', card.checked);
const field = cardRow.closest('fieldset');
check('首次進入與多次刷新只顯示一則保護提示', field.querySelectorAll('[data-ro-guard-notice]').length === 1);
const freshField = () => {
  const next = field.cloneNode(false);
  next.append(field.querySelector('legend').cloneNode(true));
  document.body.replaceChildren(next);
  api.refreshWarehouse();
  return next;
};
const reopened = freshField();
check('未勾選時再次進入仍顯示提示', !!reopened.querySelector('[data-ro-guard-notice]'));
reopened.querySelector('[data-ro-guard-notice] input').click();
check('勾選後立即收起，再次進入也不顯示', !reopened.querySelector('[data-ro-guard-notice]') && !freshField().querySelector('[data-ro-guard-notice]'));
(async () => {
  const panel = document.querySelector('#wh');
  const ul = document.createElement('ul');
  panel.append(ul);
  const row = id => '<li><img src="/client/item/' + id + '.png"><input type="checkbox" aria-label="賣掉 礦石"><button aria-label="礦石的物品資訊">礦石</button></li>';
  ul.innerHTML = row(984).repeat(1299) + row(985);
  const boxes = ul.querySelectorAll('input');
  boxes[1299].checked = true;
  state.whMarks['985'] = 'lock';
  selectedCount = 100; // 另有 99 項在其他分類
  let reads = 0;
  for (const li of ul.children) {
    const lookup = li.querySelector.bind(li);
    li.querySelector = selector => { reads++; return lookup(selector); };
  }
  const select = panel.querySelector('[data-ro-wh-bar] button');
  select.click();
  await new Promise(setImmediate);
  console.log('1300 列滿額快選，列內查詢次數', reads);
  check('滿額時先排除尾端已鎖項目，再補足第一件，保留其他分類名額',
    !select.disabled && !boxes[1299].checked && boxes[0].checked && ul.querySelectorAll(':checked').length === 1);
  check('滿額後不逐列查詢剩餘物品', reads < 20);
  boxes[0].checked = false;
  selectedCount = 0;
  select.click();
  await new Promise(setImmediate);
  check('空選取從頭勾到 100 項即停止', !select.disabled && boxes[99].checked &&
    !boxes[100].checked && ul.querySelectorAll(':checked').length === 100);
  selectedCount = 100;
  state.whMarks['984'] = 'lock';
  boxes[0].addEventListener('click', event => event.preventDefault(), { once:true });
  select.click();
  await new Promise(setImmediate);
  check('原生拒絕取消時停止，不釋放名額', !select.disabled && boxes[0].checked && ul.querySelectorAll(':checked').length === 100);
  console.log(ok ? 'ALL PASS' : 'SOME FAIL');
  if (!ok) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
