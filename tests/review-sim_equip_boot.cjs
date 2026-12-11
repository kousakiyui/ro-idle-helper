// 完整安裝檔冷啟動：不預先填入助手角色、遊戲規則模組或道具快取。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {JSDOM} = require('jsdom');
const dom = new JSDOM('<div id="root"><section role="tabpanel" aria-label="道具"><input aria-label="搜尋物品"><div><div><div role="listbox" aria-label="道具"></div><div role="region" aria-label="道具詳情"></div></div></div></section></div>',
  {url:'https://ro-idle.app',runScripts:'outside-only',pretendToBeVisual:true});
const w = dom.window, list=w.document.querySelector('[role=listbox]');
w.HTMLElement.prototype.getClientRects=()=>[{}];
Object.assign(w,{unsafeWindow:w, GM_getValue:(_,v)=>v,GM_setValue(){},GM_addValueChangeListener(){},
  ResizeObserver:class {observe(){} disconnect(){}},IntersectionObserver:class {observe(){} disconnect(){}},
  fetch:async()=>({ok:false,status:503,text:async()=>'',json:async()=>({})})});
const inventory=[1,2,3].map(uid=>({uid,itemId:2300+uid}));
const snap={mapId:'town',inventory,equipment:{armor:1},character:{id:1,name:'測試',job:'novice',baseLv:5,skills:{}}};
const root={stateNode:{}}; root.stateNode.current=root;
const items=inventory.map((st,i)=>({st,def:{id:st.itemId,name:'裝備',category:'equipment',slots:['armor'],equipLevel:i===2?99:1,jobs:'all'}}));
list.__reactFiber$test={stateNode:list,return:{memoizedProps:{label:'道具',items},return:{memoizedProps:{s:snap},return:root}}};
for(const st of inventory){const row=w.document.createElement('div');row.setAttribute('role','option');row.__reactFiber$test={key:String(st.uid),stateNode:row,return:list.__reactFiber$test};list.append(row);}
const observers=[];
w.MutationObserver=class extends w.MutationObserver {
 constructor(callback){super(callback);observers.push(this);}
};
try {
 w.eval(fs.readFileSync(process.argv[2],'utf8'));
 assert.deepEqual([...list.children].map(row=>row.querySelector('[data-roi-equip]')?.textContent),['卸下','裝備',undefined]);
 console.log('PASS 完整腳本冷啟動顯示穿脫，等級不足不顯示');
} finally {for(const observer of observers) observer.disconnect(); w.close();}
