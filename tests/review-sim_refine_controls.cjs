const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const script = fs.readFileSync(process.argv[2], 'utf8');
const start = script.indexOf('  function mountSupplyControls()');
const source = fs.readFileSync(require('node:path').join(__dirname, '../src/test/refine/controls.js'), 'utf8');
const supplySource = fs.readFileSync(require('node:path').join(__dirname, '../src/test/refine/supply.js'), 'utf8');
assert.ok(start > 0 && script.includes(source.trim()));
const dom = new JSDOM('<div id="bag"><input aria-label="搜尋物品"></div>', { runScripts: 'outside-only', pretendToBeVisual: true });
const w = dom.window;
const items = new Map([
  [10, { category: 'equipment', refineable: true, weaponType: 'sword', name: '長劍' }],
  [11, { category: 'equipment', refineable: true, weaponType: 'dagger', name: '短劍' }],
  [12, { category: 'equipment', refineable: true, name: '身上盔甲' }],
  [13, { category: 'equipment', refineable: true, name: '綁定斗篷' }],
  [14, { category: 'equipment', refineable: true, name: '插卡戰靴' }],
  [15, { category: 'equipment', refineable: true, weaponType: 'sword', name: '鍛造大劍' }],
  [16, { category: 'equipment', refineable: true, name: '穿戴盾牌' }],
]);
const pack = { items, refine: { armor: [{ rate: 100, material: 1, price: 1 }], weapon: { 1: [{ rate: 100, material: 1, price: 1 }] } } };
const context = {
  host: w.document.querySelector('#bag'),
  rows: [],
  s: {
    inventory: [
      { uid: 1, itemId: 12 },
      { uid: 2, itemId: 13, bound: true },
      { uid: 3, itemId: 14, cards: [4001] },
      { uid: 4, itemId: 15, forged: { element: 'fire' } },
      { uid: 5, itemId: 16 },
      { uid: 6, itemId: 12, locked: true },
    ],
    equipment: { shield: 5 },
    character: { skills: {} }
  }
};
const preferenceStore = new Map();
Object.assign(w, {
  GM_getValue:(key,fallback)=>preferenceStore.get(key)??fallback,
  GM_setValue:(key,value)=>preferenceStore.set(key,value),
  readFiberForUi: fn => fn(),
  readBackpackContext: () => context,
  state: { activeCharId: 1 },
  refineIdentityEpoch: 1,
  loadLootPack: async () => pack,
  partyApiJson: async () => ({ storage: { items: [{ sid: 1, itemId: 10 }, { sid: 2, itemId: 11 }] } })
});
w.eval(supplySource + '\n' + source + ';window.__setSupplySession=v=>{supplySession=v;};window.__getSupplySession=()=>supplySession;window.__progress=v=>{refineProgress=v;syncRefineProgress();};mountSupplyControls();');
const tick = () => new Promise(resolve => setImmediate(resolve));
(async () => {
  const panel = w.document.querySelector('[data-roi-supply]');
  const scrollRegion = panel.querySelector('[role="region"][aria-label="精煉設定與操作"]');
  assert.equal(scrollRegion.tabIndex, 0);
  assert.ok(scrollRegion.contains(panel.querySelector('[data-start]')));
  assert.equal(panel.querySelector('option[value="smith"]'),null);
  assert.match(panel.querySelector('summary').textContent, /★ 背包精煉大師/);
  assert.ok(/facc15|250,\s*204,\s*21/i.test(panel.querySelector('summary span').style.color));
  // 4 個條件勾選框預設全部關閉
  for (const k of ['worn', 'bound', 'cards', 'forged']) {
    const box = panel.querySelector(`[data-${k}]`);
    assert.ok(box && box.type === 'checkbox' && box.checked === false);
  }
  panel.querySelector('[data-load]').click(); await tick();
  const select = panel.querySelector('[data-item]');
  assert.equal(select.options.length, 2);
  const search = panel.querySelector('input[type=search]');
  const originalApi = w.partyApiJson;
  let reads = 0;
  const stock = Array.from({ length: 1300 }, (_, i) => ({
    sid: i + 1, get itemId() { reads++; return i % 2 ? 11 : 10; }, refine: i % 10
  }));
  w.partyApiJson = async () => ({ storage: { items: stock } });
  panel.querySelector('[data-load]').click(); await tick();
  reads = 0;
  const target = panel.querySelector('[data-target]');
  const oldTarget = target.value;
  for (let i = 1; i <= 10; i++) {
    target.value = String(i);
    target.dispatchEvent(new w.Event('input'));
    assert.equal(panel.querySelector('[data-preview]').textContent, '符合 ' + (Math.ceil(i / 2) * 130) + ' 件');
  }
  console.log('1300 件調整目標 10 次，讀取物品 ID 次數', reads);
  assert.equal(reads, 0);
  target.value = oldTarget;
  w.partyApiJson = originalApi;
  panel.querySelector('[data-load]').click(); await tick();
  search.value = '長'; search.dispatchEvent(new w.Event('input'));
  const firstOption = select.firstChild;
  search.value = '長劍'; search.dispatchEvent(new w.Event('input'));
  assert.equal(select.firstChild, firstOption);
  assert.equal(panel.querySelector('[data-preview]').textContent, '符合 1 件');
  assert.equal(select.options.length, 1);
  assert.equal(select.value, '10');
  assert.match(panel.querySelector('img').src, /\/client\/item\/10.png$/);
  search.value = '11'; search.dispatchEvent(new w.Event('input'));
  assert.equal(select.options.length, 1);
  assert.equal(select.value, '11');
  assert.match(panel.querySelector('img').src, /\/client\/item\/11.png$/);
  search.value = '不存在'; search.dispatchEvent(new w.Event('input'));
  assert.equal(panel.querySelector('[data-preview]').textContent, '找不到符合關鍵字的裝備');
  assert.equal(select.options.length, 0);
  assert.ok(panel.querySelector('img').hidden);
  search.value = '';
  const origin = panel.querySelector('[aria-label="裝備來源"]');
  origin.value = 'backpack'; origin.dispatchEvent(new w.Event('change')); await tick();
  // 預設全關：只顯示普通未穿戴的身上盔甲 (12)
  assert.deepEqual([...select.options].map(o => o.value), ['12']);
  assert.equal(panel.querySelector('[data-start]').textContent, '身上裝備精煉');
  // 依序開啟 包含已穿戴 / 綁定 / 插卡 / 鍛造
  for (const [k, expected] of [
    ['worn', ['12', '16']],
    ['bound', ['12', '13', '16']],
    ['cards', ['12', '13', '14', '16']],
    ['forged', ['12', '13', '14', '15', '16']],
  ]) {
    const cb = panel.querySelector(`[data-${k}]`);
    cb.checked = true; cb.dispatchEvent(new w.Event('change'));
    assert.deepEqual([...select.options].map(o => o.value), expected);
  }
  // 進行中切換來源不得清空下拉清單
  w.__setSupplySession({ stop: false });
  origin.value = 'warehouse'; origin.dispatchEvent(new w.Event('change')); await tick();
  assert.equal(origin.value, 'backpack');
  assert.equal(select.options.length, 5);
  w.__setSupplySession(null);
  // min >= target 須攔截
  panel.querySelector('[data-min]').value = '6';
  panel.querySelector('[data-target]').value = '6';
  panel.querySelector('[data-start]').click(); await tick();
  assert.match(panel.querySelector('[role=status]').textContent, /精煉範圍/);
  // 非同步讀取途中切角不得寫入舊結果
  let releaseStorage;
  w.partyApiJson = () => new Promise(resolve => { releaseStorage = resolve; });
  origin.value = 'warehouse'; origin.dispatchEvent(new w.Event('change'));
  await tick();
  w.state.activeCharId = 2;
  releaseStorage({ storage: { items: [{ sid: 1, itemId: 10 }] } });
  await tick();
  assert.equal(select.options.length, 0);
  w.state.activeCharId = 1;
  w.eval('mountSupplyControls();');
  assert.equal(w.document.querySelectorAll('[data-roi-supply]').length, 1);
  const method=panel.querySelector('[aria-label="精煉處理方式"]');
  const background=panel.querySelector('[data-roi-refine-background]');
  assert.equal(method.value,'same');assert.equal(background.checked,false);
  method.value='one';method.dispatchEvent(new w.Event('change'));
  background.checked=true;background.dispatchEvent(new w.Event('change'));
  w.__setSupplySession({actor:1,background:true,stop:false});
  const card=w.document.createElement('div');card.id='ro-hud-card';w.document.body.append(card);
  w.__progress({actor:1,message:'背景續煉中 · 成功 1'});
  assert.equal(panel.querySelector('[data-stop-broken]').disabled,true);
  assert.equal(panel.querySelector('[data-stop]').disabled,false);
  const replacement=w.document.createElement('div');replacement.innerHTML='<input aria-label="搜尋物品">';
  context.host.replaceWith(replacement);context.host=replacement;
  w.eval('mountSupplyControls();');
  const remounted=w.document.querySelector('[data-roi-supply]');
  assert.equal(remounted.querySelector('[aria-label="精煉處理方式"]').value,'one');
  assert.equal(remounted.querySelector('[data-roi-refine-background]').checked,true);
  assert.match(remounted.querySelector('[role=status]').textContent,/背景續煉中/);
  card.querySelector('button').click();
  assert.equal(w.__getSupplySession().stop,true);
  w.__setSupplySession(null);w.state.activeCharId=2;
  w.eval('mountSupplyControls();');
  assert.equal(w.document.querySelector('[data-roi-refine-background]').checked,false);
  assert.equal(card.querySelector('[data-roi-refine-progress]').hidden,true);
  // 神工匠武器精練介面：開關、已選計數、目標永遠可編輯、改目標自動切平均輪流衝目標、全選／清除、停止與收合
  w.state.activeCharId=1;
  context.s.character.skills={WS_WEAPONREFINE:7};
  context.s.inventory.push({uid:20,itemId:10,refine:2},{uid:'weapon-021',itemId:11,refine:3});
  w.eval('mountSupplyControls();');
  const smithPanel=w.document.querySelector('[data-roi-supply]');
  await smithPanel.showSmith(20);
  assert.equal(smithPanel.querySelector('[data-refine-mode]').value,'smith');
  assert.equal(smithPanel.querySelector('[data-item]').value,'10');
  assert.equal(smithPanel.querySelector('[data-source]').disabled,true);
  assert.equal(smithPanel.querySelector('[data-smith]').hidden,false);
  const keepOne=smithPanel.querySelector('[data-keep-one]');
  assert.equal(keepOne.checked,false);
  keepOne.checked=true;
  context.s.inventory.push({uid:'second',itemId:10,refine:4},{uid:'carded',itemId:10,cards:[4001]},
    {uid:'already',itemId:10,refine:6},{uid:'locked',itemId:10,locked:true});
  let selected;
  w.beginSupplyRun=async (_,options)=>{assert.equal(options.keepOne,true);selected=Array.from(options.uids);};
  await smithPanel.querySelector('[data-start]').onclick();
  assert.deepEqual(selected,[20,'second']);
  const methodSelect=smithPanel.querySelector('[data-refine-mode]');
  methodSelect.value='same'; await methodSelect.onchange();
  assert.equal(smithPanel.querySelector('[data-source]').disabled,false);
  assert.equal(smithPanel.querySelector('[data-smith]').hidden,true);
  assert.ok(keepOne.closest('[hidden]'));
  let nativeOptions;
  w.beginSupplyRun=async (_,options)=>{nativeOptions=options;};
  await smithPanel.querySelector('[data-start]').onclick();
  assert.equal(nativeOptions.mode,'same');
  assert.equal(nativeOptions.keepOne,undefined);
  const reached=smithPanel.querySelector('[data-stop-reached]'),broken=smithPanel.querySelector('[data-stop-broken]');
  reached.value='1'; reached.dispatchEvent(new w.Event('input'));
  assert.match(smithPanel.querySelector('[data-stop-hint]').textContent,/自動改為逐件.*達標 1 件/);
  broken.value='2';
  await smithPanel.querySelector('[data-start]').onclick();
  assert.equal(nativeOptions.mode,'one');assert.equal(nativeOptions.stopBroken,2);assert.equal(nativeOptions.stopReached,1);
  assert.equal(methodSelect.value,'same','單次停手不修改原偏好');
  nativeOptions=null;broken.value='0.5';
  w.__progress({actor:1,message:'已完成 · 前一輪'});
  await smithPanel.querySelector('[data-start]').onclick();
  w.eval('mountSupplyControls();');
  assert.equal(nativeOptions,null);assert.match(smithPanel.querySelector('[role=status]').textContent,/停手件數/);
  reached.value='';broken.value='0';
  await smithPanel.querySelector('[data-start]').onclick();
  assert.equal(nativeOptions.mode,'same');
  console.log('PASS 星號入口、條件勾選、名稱與ID搜尋、空結果、裝備圖示、身上來源、切角防護、重複掛載與神工匠介面');
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => w.close());
