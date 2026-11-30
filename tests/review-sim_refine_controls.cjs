const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const script = fs.readFileSync(process.argv[2], 'utf8');
const start = script.indexOf('  function mountSupplyControls()');
// Extract the function by its next source module boundary.
const source = fs.readFileSync(require('node:path').join(__dirname, '../src/test/refine/controls.js'), 'utf8');
assert.ok(start > 0 && script.includes(source.trim()));
const dom = new JSDOM('<div id="bag"><input aria-label="搜尋物品"></div>', { runScripts:'outside-only', pretendToBeVisual:true });
const w = dom.window;
const items = new Map([[10,{name:'長劍'}],[11,{name:'短劍'}],[12,{name:'身上盔甲'}]]);
const context = {host:w.document.querySelector('#bag'),rows:[],s:{inventory:[{uid:1,itemId:12}],character:{skills:{}}}};
Object.assign(w, {
  readFiberForUi:fn=>fn(), readBackpackContext:()=>context, state:{activeCharId:1}, refineIdentityEpoch:1,
  refinePack:{items}, supplySession:null, plainRefineItem:()=>true, refineSteps:()=>[{}],
  loadLootPack:async()=>({items}), partyApiJson:async()=>({storage:{items:[{itemId:10},{itemId:11}]}})
});
w.eval(source+';mountSupplyControls();');
const tick = ()=>new Promise(resolve=>setImmediate(resolve));
(async()=>{
  const panel = w.document.querySelector('[data-roi-supply]');
  assert.match(panel.querySelector('summary').textContent,/★ 背包精煉大師/);
  assert.ok(/facc15|250,\s*204,\s*21/i.test(panel.querySelector('summary span').style.color));
  panel.querySelector('[data-load]').click(); await tick();
  const select = panel.querySelector('[data-item]');
  assert.equal(select.options.length,2);
  const search = panel.querySelector('input[type=search]');
  search.value='長';search.dispatchEvent(new w.Event('input'));
  assert.equal(select.options.length,1);
  assert.equal(select.value,'10');
  assert.match(panel.querySelector('img').src,/\/client\/item\/10.png$/);
  search.value='11';search.dispatchEvent(new w.Event('input'));
  assert.equal(select.options.length,1);
  assert.equal(select.value,'11');
  assert.match(panel.querySelector('img').src,/\/client\/item\/11.png$/);
  search.value='不存在';search.dispatchEvent(new w.Event('input'));
  assert.equal(select.options.length,0);
  assert.ok(panel.querySelector('img').hidden);
  search.value='';
  const origin = panel.querySelector('[aria-label="裝備來源"]');
  origin.value='backpack';origin.dispatchEvent(new w.Event('change'));await tick();
  assert.equal(select.value,'12');
  assert.equal(panel.querySelector('[data-start]').textContent,'身上裝備精煉');
  // 進行中切換來源不得清空下拉清單
  w.supplySession = { stop: false };
  origin.value='warehouse';origin.dispatchEvent(new w.Event('change'));await tick();
  assert.equal(origin.value,'backpack');
  assert.equal(select.value,'12');
  w.supplySession = null;
  // min >= target 須攔截
  panel.querySelector('[data-min]').value='6';
  panel.querySelector('[data-target]').value='6';
  panel.querySelector('[data-start]').click(); await tick();
  assert.match(panel.querySelector('[role=status]').textContent,/精煉範圍/);
  // 非同步讀取途中切角不得寫入舊結果
  let releaseStorage;
  w.partyApiJson = () => new Promise(resolve => { releaseStorage = resolve; });
  origin.value='warehouse';origin.dispatchEvent(new w.Event('change'));
  await tick();
  w.state.activeCharId = 2;
  releaseStorage({storage:{items:[{itemId:10}]}});
  await tick();
  assert.equal(select.options.length,0);
  w.state.activeCharId = 1;
  w.eval('mountSupplyControls();');
  assert.equal(w.document.querySelectorAll('[data-roi-supply]').length,1);
  console.log('PASS 星號入口、名稱與ID搜尋、空結果、裝備圖示、身上來源、切角防護與重複掛載');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>w.close());
