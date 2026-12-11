const assert = require('node:assert/strict');
const fs = require('node:fs');
const {JSDOM} = require('jsdom');
const w = new JSDOM('<fieldset><legend>搜尋所有城鎮的攤位</legend><form><input value="懷錶"><button>搜尋</button></form><table class="xp-table"><tbody><tr><td></td><td></td><td><input type="number" value="0"><button disabled>購買</button></td></tr></tbody></table><button>載入更多（再 50 筆）</button></fieldset>',{
  url:'https://ro-idle.app',runScripts:'outside-only',pretendToBeVisual:true
}).window;
const d=w.document,field=d.querySelector('fieldset'),row=d.querySelector('tr'),qty=row.querySelector('input'),native=row.querySelector('button');
const item={name:'懷錶',itemId:2601,qty:8,price:500,cartUid:80,slots:2,refine:7,cards:[4001]};
const shops=[{vendorId:12,mapId:'geffen',items:[{...item,itemId:701,cartUid:79,price:2},item]}];
let page={shops,params:{q:'懷錶'},next:50,truncated:true,maxDepth:200};
let fresh=item,answer='5',approve=true,notice='',more=0,hidden=false;
const orders=[];
Object.defineProperty(d,'hidden',{get:()=>hidden});
Object.assign(w,{unsafeWindow:w,AbortSignal,AbortController,GM_getValue:(k,v)=>k==='ro_lean_prefs_v091'?{marketAutoScan:false}:v,GM_setValue(){},GM_addValueChangeListener(){},
  MutationObserver:class {observe(){} disconnect(){}},ResizeObserver:class {observe(){} disconnect(){}},IntersectionObserver:class {observe(){} disconnect(){}},
  prompt:()=>answer,confirm:msg=>{notice=msg;return approve;},alert:msg=>{notice=msg;},
  fetch:async()=>({ok:true,json:async()=>({shops:[{...shops[0],items:[fresh]}]})})});
const root={stateNode:{}};root.stateNode.current=root;
const component={return:root,memoizedProps:{snap:{mapId:'geffen'},selfId:20,onBuy(){}},memoizedState:{get memoizedState(){return page;}}};
field.__reactFiber$test={stateNode:field,return:component};
row.__reactFiber$test={stateNode:row,return:{key:'12:80',return:component}};
const inputProps={type:'number',value:0,onChange(){}};
qty.__reactFiber$test={stateNode:qty,return:row.__reactFiber$test,memoizedProps:inputProps};
qty.oninput=()=>{inputProps.value=Number(qty.value);native.disabled=inputProps.value<1;};
native.onclick=()=>orders.push(inputProps.value);
field.lastChild.onclick=()=>more++;
const source=fs.readFileSync(process.argv[2],'utf8');
w.eval(source.replace(/\}\)\(\);\s*$/,'window.api={syncMktMount,state,stopMarketScan};})();'));
const click=()=>row.querySelector('[data-roi-buy]').click();
const settle=()=>new Promise(resolve=>setImmediate(resolve));
(async()=>{
  w.api.state.marketAutoScan=false;
  more=0;
  w.api.syncMktMount();
  click();click();await settle();
  assert.deepEqual(orders,[5]);assert.match(notice,/懷錶.*2601.*精煉 \+7.*2 洞.*4001/s);
  click();await settle();assert.deepEqual(orders,[5]);
  page={...page};w.api.syncMktMount();
  for (fresh of [{...item,itemId:701},{...item,slots:0},{...item,cards:[4002]},{...item,refine:5},{...item,price:600},{...item,qty:1}]) {
    click();await settle();assert.deepEqual(orders,[5]);assert.match(field.textContent,/無法核對/);
  }
  fresh=item;answer=null;click();await settle();assert.deepEqual(orders,[5]);
  item.qty=1;w.prompt=()=>{throw Error('單件不應詢問數量');};approve=false;click();await settle();assert.deepEqual(orders,[5]);
  approve=true;click();await settle();assert.deepEqual(orders,[5,1]);
  page={...page};more=0;hidden=true;
  w.api.syncMktMount();assert.equal(more,0);
  hidden=false;w.api.syncMktMount();w.api.syncMktMount();assert.equal(more,1);
  page={...page,next:100};w.api.syncMktMount();assert.equal(more,2);
  page={...page,next:200};w.api.syncMktMount();assert.equal(more,2);
  w.api.stopMarketScan();w.api.state.marketQuickBuy=false;w.api.syncMktMount();assert.equal(row.querySelector('[data-roi-buy]'),null);
  console.log('PASS 逐筆購買、同名不同 ID、洞數、精煉、插卡、堆疊、取消、連點及前景分頁上限');
})().catch(err=>{console.error(err);process.exitCode=1}).finally(()=>w.close());
