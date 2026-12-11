const assert = require('node:assert/strict');
const fs = require('node:fs');
const {JSDOM} = require('jsdom');
const w = new JSDOM('<fieldset><legend>搜尋所有城鎮的攤位</legend><form><input><button>搜尋</button></form></fieldset>', {
  url:'https://ro-idle.app',runScripts:'outside-only',pretendToBeVisual:true
}).window;
const d = w.document;
const calls = [];
let turn = 0;
function shop(qty,price,mapId='geffen') {
  return {vendorId:7,mapId,items:Array.from({length:qty},(_,i)=>({itemId:501,cartUid:i+1,name:'紅水',qty:1,price}))};
}
Object.assign(w,{unsafeWindow:w,AbortController,AbortSignal,MutationObserver:class {observe(){} disconnect(){} takeRecords(){return []}},GM_getValue:(_,v)=>v,GM_setValue(){},GM_addValueChangeListener(){},
  ResizeObserver:class {observe(){} disconnect(){}},IntersectionObserver:class {observe(){} disconnect(){}},
  fetch:async url=>{
    const p = new URL(String(url),w.location).searchParams;
    calls.push(String(url));
    if(turn===2) return {ok:false,status:429,headers:new Headers({'Retry-After':'120'})};
    let body = {shops:[]};
    if(p.get('mapId')==='geffen') body={shops:[shop(turn ? 1 : 120,turn ? 99 : 101)],truncated:!turn};
    if(p.get('kind')==='consumable') {
      const offset=p.get('offset');
      const listing=shop(offset?1:120,101);
      if(offset) listing.items[0].cartUid=121;
      body={shops:[listing],truncated:!offset,total:121,maxDepth:500};
    }
    return {ok:true,json:async()=>body};
  }});
const code=fs.readFileSync(process.argv[2],'utf8');
w.eval(code.replace(/\}\)\(\);\s*$/, `window.marketTest={syncMktMount,scanMarket,stopMarketScan,get retry(){return scanRetryAt}};})();`));
const nativeTimer=w.setTimeout.bind(w);
let nextRound=null, hidden=false;
Object.defineProperty(d,'hidden',{get:()=>hidden});
w.setTimeout=(f,ms,...args)=>{
  if(ms===15000) nextRound=f;
  return nativeTimer(f,ms,...args);
};
(async()=>{
  const test=w.marketTest;
  test.syncMktMount();
  assert.equal(d.querySelector('[data-roi-market-browser]').hidden,false);
  const check=d.querySelector('#roi-mkt-all');
  assert.equal(check.checked,true);
  const min = d.querySelector("#roi-mkt-min");
  assert.equal(min.checked,true);
  min.click();
  test.stopMarketScan();
  await test.scanMarket();
  assert.ok(calls.some(url=>url.includes('offset=120')));
  assert.match(d.querySelector('#roi-mkt-scan-status').textContent,/121 筆掛牌/);
  assert.equal(d.querySelectorAll('.roi-mkt-row').length,120);
  d.querySelector('#roi-mkt-status button:last-child').click();
  assert.equal(d.querySelectorAll('.roi-mkt-row').length,1);
  assert.equal(typeof nextRound,'function');
  hidden=true;d.dispatchEvent(new w.Event('visibilitychange'));
  const before=calls.length;
  nextRound();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls.length,before);
  hidden=false;d.dispatchEvent(new w.Event('visibilitychange'));
  turn++;
  test.stopMarketScan();await test.scanMarket();
  assert.match(d.querySelector("#roi-mkt-scan-status").textContent,/下架 120、改價 1/);
  assert.match(d.querySelector('.roi-mkt-row').textContent,/原 101/);
  assert.match(d.querySelector('.roi-mkt-row').textContent,/99 Z/);
  assert.equal(d.querySelectorAll('.roi-mkt-row').length,1);
  turn++;
  test.stopMarketScan();await test.scanMarket();
  assert.match(d.querySelector('#roi-mkt-scan-status').textContent,/HTTP 429/);
  assert.ok(test.retry-Date.now()>119000);
  assert.match(d.querySelector('.roi-mkt-row').textContent,/99 Z/);
  check.click();assert.equal(d.querySelectorAll('.roi-mkt-row').length,0);
  console.log('PASS 全城掃描、截斷補頁、去重、展示第 121 筆、下架、改價與限流保留快照');
})().catch(error=>{console.error(error);process.exitCode=1}).finally(()=>w.close());
