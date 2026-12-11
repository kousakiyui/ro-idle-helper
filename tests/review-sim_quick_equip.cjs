const fs = require('node:fs');
const assert = require('node:assert/strict');
const {JSDOM} = require('jsdom');
const w = new JSDOM('<input aria-label="搜尋物品"><table><tbody></tbody></table>',{runScripts:'outside-only',pretendToBeVisual:true}).window;
const d=w.document,inventory=[{uid:8,itemId:1},{uid:9,itemId:1},{uid:10,itemId:2},{uid:11,itemId:3}];
const s={inventory,character:{name:'測試'},equipment:{armor:8}};
const rows=inventory.map(st=>{
  const row=d.querySelector('tbody').insertRow();row.insertCell().textContent='物品';
  row.dataset.uid=st.uid;return {row,uid:st.uid,st};
});
const server = structuredClone(s);
const calls=[];
Object.assign(w,{state:{quickEquip:true,activeCharId:1,activeCharName:'測試'},refineIdentityEpoch:1,
  snapshotCharacterId:s=>s.character.id,PACK_ITEMS_MAP:new Map([[1,{category:'equipment'}],[2,{category:'equipment'}],[3,{category:'material'}]]),
  getReactFiber:row=>({key:row.dataset.uid}),readBackpackContext:()=>({s,rows}),element:(tag,text)=>Object.assign(d.createElement(tag),{textContent:text}),
  readFiberForUi:f=>f(),partyApiJson:async()=>({characterId:1,commandRevision:1,snapshot:structuredClone(server)}),
  partyCommand:async(_,cmd)=>{calls.push(cmd);if(cmd.type==='unequip') delete server.equipment[cmd.slot]; else server.equipment.armor=cmd.uid;
    if (calls.length===4) return {view:{characterId:1,snapshot:{...structuredClone(server),equipment:{armor:9}}}};
    return calls.length===2 ? {} : {view:{characterId:1,snapshot:structuredClone(server)}};},alert:assert.fail});
const code=fs.readFileSync(require.resolve('../src/test/items/equip.js'),'utf8');
w.eval(code+`;equipEngine={ma:{armor:'鎧甲'},ga:(_,inv,eq,id,hand)=>inv.items.findIndex(stack=>stack.uid===id)>=0 && !hand && id!==10?{ok:true,slot:'armor',replaced:eq.armor?[eq.armor]:[]}:{ok:false}};window.refresh=refreshEquipButtons;window.hasActiveOperation=()=>equipBusy;`);
(async()=>{
 w.refresh();w.refresh();
 const buttons=()=>[...d.querySelectorAll('[data-roi-equip] > span')];
 assert.deepEqual(buttons().map(b=>b.textContent),['卸下','裝備']);
 buttons()[1].click();buttons()[1].click();await new Promise(r=>setTimeout(r,0));
 assert.equal(calls.length,1);assert.equal(calls[0].uid,9);assert.deepEqual(buttons().map(b=>b.textContent),['裝備','卸下']);
 buttons()[1].click();await new Promise(r=>setTimeout(r,0));w.refresh();
 assert.equal(calls[1].type,'unequip');assert.deepEqual(buttons().map(b=>b.textContent),['裝備','裝備']);
 buttons()[1].click();await new Promise(r=>setTimeout(r,0));
 assert.equal(calls[2].type,'equip');assert.equal(calls[2].uid,9);assert.equal(buttons()[1].textContent,'卸下');
 // 模擬背包仍顯示舊快照，直接在同一列卸下後再穿回。
 buttons()[1].click();await new Promise(r=>setTimeout(r,0));
 assert.equal(calls[3].type,'unequip');assert.equal(buttons()[1].textContent,'裝備');
 buttons()[1].click();await new Promise(r=>setTimeout(r,0));
 assert.equal(calls[4].uid,9);assert.equal(buttons()[1].textContent,'卸下');
 w.state.quickEquip=false;w.refresh();assert.equal(buttons().length,0);w.close();
 console.log('PASS 不可用裝備與材料無按鈕，同款 UID、連點、穿戴更新與設定關閉');
})().catch(err=>{console.error(err);process.exitCode=1;});
