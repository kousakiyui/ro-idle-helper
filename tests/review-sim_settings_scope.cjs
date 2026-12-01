const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
const source=fs.readFileSync(process.argv[2],'utf8');
const rare=fs.readFileSync(require('node:path').join(__dirname,'../src/test/rare.js'),'utf8');
const dom=new JSDOM('<body><main></main></body>',{url:'https://ro-idle.app/',runScripts:'outside-only',pretendToBeVisual:true});
const w=dom.window,d=w.document;
w.Element.prototype.getClientRects=function(){return this.closest('[hidden]')?[]:[{}];};
Object.assign(w,{readValidatedSetting:()=>false,clean:s=>(s||'').replace(/\s+/g,' ').trim(),log(){},visible:el=>!!el?.getClientRects().length});
w.eval(rare+';window.__rareTest={findRareRoots,refreshRareHelper,invalidateRareRoots,roots:rareKnownRoots};');
const api=w.__rareTest;
function field(){const f=d.createElement('fieldset');f.innerHTML='<legend>必撿稀有掉落 (1300 項)</legend>'+
  Array.from({length:1300},(_,i)=>'<label><input type="checkbox"><span>道具 '+i+'</span></label>').join('');return f;}
let f=field();d.querySelector('main').append(f);
assert.equal(api.findRareRoots().length,1);
let scans=0;
const original=d.querySelectorAll.bind(d);
d.querySelectorAll=selector=>{if(selector.includes('legend,h2'))scans++;return original(selector);};
for(let i=0;i<20;i++)assert.equal(api.findRareRoots()[0],f);
assert.equal(scans,0,'unchanged page does not rediscover 1300 item roots');
f.querySelector('label span').textContent='道具更新';
api.invalidateRareRoots({type:'characterData',target:f.querySelector('label span').firstChild});
api.findRareRoots();assert.equal(scans,0);
const observer=new w.MutationObserver(()=>{});observer.observe(d.body,{childList:true,subtree:true,attributes:true});
api.refreshRareHelper();observer.takeRecords();
for(let i=0;i<10;i++)api.refreshRareHelper();
assert.equal(observer.takeRecords().length,0,'unchanged helper rendering settles');
f.hidden=true;api.invalidateRareRoots({type:'attributes',attributeName:'hidden',target:f});
assert.equal(api.findRareRoots().length,0);
f.hidden=false;api.invalidateRareRoots({type:'attributes',attributeName:'hidden',target:f});
assert.equal(api.findRareRoots().length,1);
f.remove();assert.equal(api.findRareRoots().length,0);assert.equal(api.roots.size,0);
f=field();d.querySelector('main').append(f);
api.invalidateRareRoots({type:'childList',target:d.querySelector('main'),addedNodes:[f],removedNodes:[]});
assert.equal(api.findRareRoots().length,1);
observer.disconnect();w.close();
console.log('PASS 1300道具區塊快取、文字變動不重掃、重繪收斂、隱藏／恢復／卸載／重新掛載');

const whole=new JSDOM('<body><div id="root"></div></body>',{url:'https://ro-idle.app/',runScripts:'outside-only',pretendToBeVisual:true});
const window=whole.window;
const observers=new Set(), NativeObserver=window.MutationObserver;
window.MutationObserver=class extends NativeObserver{constructor(callback){super(callback);observers.add(this);}};
Object.assign(window,{unsafeWindow:window,GM_getValue:(_,fallback)=>fallback,GM_setValue(){},GM_notification(){},GM_addValueChangeListener(){},
  ResizeObserver:class{observe(){}disconnect(){}},IntersectionObserver:class{observe(){}disconnect(){}unobserve(){}},
  fetch:async()=>({ok:false,status:503,text:async()=>'',json:async()=>({})})});
window.eval(source.replace(/\}\)\(\);\s*$/,'window.__isolation=()=>{let updated=false;refreshRareHelper=()=>{throw new FiberTraversalTimeout();};mountSupplyControls=()=>{updated=true;};runPageRouter();return updated;};})();'));
assert.ok(window.__isolation(),'one timed-out module must not abort unrelated UI updates');
for(const observer of observers)observer.disconnect();
window.close();
console.log('PASS 個別 Fiber 逾時不阻斷其他工具');
