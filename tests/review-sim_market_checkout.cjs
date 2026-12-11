const assert = require('node:assert/strict');
const fs = require('node:fs');
const {JSDOM} = require('jsdom');
const w = new JSDOM('<fieldset><legend>搜尋所有城鎮的攤位</legend><form><input value="紅水"><button>搜尋</button></form></fieldset>', {
  url:'https://ro-idle.app',runScripts:'outside-only',pretendToBeVisual:true
}).window;
const d=w.document, field=d.querySelector('fieldset'), form=d.querySelector('form');
let price=80, stock=1, city='geffen';
const orders=[];
function page(){
  const item={itemId:501,name:'紅水',qty:stock,price,cartUid:8};
  return {params:{q:'紅水',order:'asc'},shops:[
    {vendorId:12,mapId:'geffen',items:[{...item,price:200}]},
    {vendorId:13,mapId:city,items:[item]}]};
}
Object.assign(w,{unsafeWindow:w,AbortController,AbortSignal,
  GM_getValue:(k,v)=>k==='ro_lean_prefs_v091'?{marketAutoScan:false}:v,GM_setValue(){},GM_addValueChangeListener(){},
  MutationObserver:class {observe(){} disconnect(){}},ResizeObserver:class {observe(){} disconnect(){}},
  IntersectionObserver:class {observe(){} disconnect(){}},
  fetch:async url=>({ok:true,json:async()=>page()})});
const root={stateNode:{}};root.stateNode.current=root;
const component={return:root,memoizedProps:{snap:{mapId:'geffen'},selfId:20,onBuy:(id,items)=>orders.push([id,...items])},
  memoizedState:{memoizedState:null}};
field.__reactFiber$test={stateNode:field,return:component};
const source=fs.readFileSync(process.argv[2],'utf8');
w.eval(source.replace(/\}\)\(\);\s*$/, 'window.syncMarket=syncMktMount;})();'));
form.addEventListener('submit',e=>{
  e.preventDefault();component.memoizedState.memoizedState=page();w.syncMarket();
});
function search(){form.querySelector('button').click();}
const confirm=()=>[...field.querySelectorAll('button')].find(b=>b.textContent.startsWith('確認購買'));
const settle=()=>new Promise(resolve=>setImmediate(resolve));
(async()=>{
  w.syncMarket();search();
  assert.equal(field.querySelector('input[type=number]'),null);
  assert.match(confirm().textContent,/80 Z/);
  assert.equal(orders.length,0);
  const buy=confirm();buy.click();buy.click();await settle();
  assert.equal(orders.length,1);assert.equal(orders[0][0],13);assert.equal(orders[0][1].qty,1);
  stock=4;search();const qty=field.querySelector('input[type=number]');
  qty.value=3;qty.dispatchEvent(new w.Event('input'));assert.match(confirm().textContent,/240 Z/);
  price++;confirm().click();await settle();
  assert.equal(orders.length,1);assert.match(field.textContent,/掛牌或庫存已變更/);
  search();field.querySelector('input[type=number]').value=2;confirm().click();
  assert.equal(orders.length,1);assert.match(confirm().textContent,/162 Z/);confirm().click();await settle();
  assert.equal(orders[1][1].qty,2);
  city='payon';search();assert.equal(confirm(),undefined);assert.match(field.textContent,/請至斐揚購買/);
  console.log('PASS 同規格最低、單件與堆疊、確認前零交易、連點只送一次、改價中止、外城只提示');
})().catch(err=>{console.error(err);process.exitCode=1}).finally(()=>w.close());
