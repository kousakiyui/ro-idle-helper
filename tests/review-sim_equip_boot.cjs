// 完整安裝檔冷啟動：不預先填入助手角色、遊戲規則模組或道具快取。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {JSDOM} = require('jsdom');
for(const classic of [false,true]){
const dom = new JSDOM(classic ? '<div id="root"><input aria-label="搜尋物品"><table class="xp-table"><thead><tr><th>回城賣</th><th>存倉</th></tr></thead><tbody></tbody></table></div>' : '<div id="root"><section role="tabpanel" aria-label="道具"><input aria-label="搜尋物品"><div><div><div role="listbox" aria-label="道具"></div><div role="region" aria-label="道具詳情"></div></div></div></section></div>',
  {url:'https://ro-idle.app',runScripts:'outside-only',pretendToBeVisual:true});
const w = dom.window, list=w.document.querySelector(classic?'tbody':'[role=listbox]');
w.HTMLElement.prototype.getClientRects=()=>[{}];
Object.assign(w,{unsafeWindow:w, GM_getValue:(_,v)=>v,GM_setValue(){},GM_addValueChangeListener(){},
  ResizeObserver:class {observe(){} disconnect(){}},IntersectionObserver:class {observe(){} disconnect(){}},
  fetch:async()=>({ok:false,status:503,text:async()=>'',json:async()=>({})})});
const slots=["armor","armor","armor","weapon","shield","accessory1","headTop","headMid","headLow","shoes","garment"];
const inventory=slots.map((_,i)=>i+1).map(uid=>({uid,itemId:2300+uid}));
const snap={mapId:'town',inventory,equipment:{armor:1},character:{id:1,name:'測試',job:'novice',baseLv:5,skills:{}}};
const root={stateNode:{}}; root.stateNode.current=root;
const items=inventory.map((st,i)=>({st,def:{id:st.itemId,name:'裝備',category:'equipment',slots:[slots[i]],equipLevel:i===2?99:1,jobs:'all'}}));
const anchor=classic?list.parentElement:list;
anchor.__reactFiber$test={stateNode:anchor,return:{memoizedState:{memoizedState:[items,[]]},memoizedProps:{label:'道具',items},return:{memoizedProps:{s:snap},return:root}}};
for(const st of inventory){const row=w.document.createElement(classic?'tr':'div');if(classic) row.innerHTML='<td><button>道具</button></td>';row.setAttribute('role','option');row.__reactFiber$test={key:String(st.uid),stateNode:row,return:anchor.__reactFiber$test};list.append(row);}
const observers=[];
w.MutationObserver=class extends w.MutationObserver {
 constructor(callback){super(callback);observers.push(this);}
};
try {
 w.eval(fs.readFileSync(process.argv[2],'utf8'));
 assert.deepEqual([...list.children].map(row=>row.querySelector('[data-roi-equip]')?.textContent),slots.map((_,i)=>i===0?'卸下':i===2?undefined:'裝備'));
 console.log('PASS 完整腳本冷啟動顯示穿脫，等級不足不顯示');
} finally {for(const observer of observers) observer.disconnect(); w.close();}
}
