const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
const source=fs.readFileSync(process.argv[2],'utf8');
const units=['mail','menu'].map(name=>fs.readFileSync(require('node:path').join(__dirname,'../src/test/items',name+'.js'),'utf8'));
units.forEach(unit=>assert.ok(source.includes(unit.trim())));
async function run(scenario){
  const w=new JSDOM('<main><fieldset><legend>倉庫</legend><ul></ul></fieldset><input id="edit"></main>',{runScripts:'outside-only',url:'https://ro-idle.app'}).window;
  const d=w.document, storage={fees:{town:5},items:[{sid:1,itemId:20,refine:2,qty:2},{sid:2,itemId:20,refine:4,qty:1}]};
  const snap={mapId:'town',inventory:[{uid:9,itemId:20,refine:2,qty:4}],equipment:{},weight:1,derived:{weightMax:100},character:{zeny:1000}};
  if(scenario==='heavy'){storage.items[0].qty=20000;snap.derived.weightMax=10000;}
  let rev=0;const calls=[], mem=new Map(), view=()=>structuredClone({characterId:1,commandRevision:rev,snapshot:snap});
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;this.onclose();};
  Object.defineProperty(d,'hidden',{value:false});
  Object.assign(w,{visible:el=>!!el?.isConnected && !el.hidden,clean:v=>String(v||'').trim(),positiveId:v=>Number.isSafeInteger(+v)&&+v>0?+v:null,
    getReactFiber:el=>({key:el?.dataset.sid}),warehouseItemId:r=>r.dataset.id,warehouseFavoriteRow:()=>null,
    getLockReason:()=> '遊戲保護：★ 收藏',hasWarehouseGuard:()=>true,warehouseTotal:(_,act)=>act==='取出'?(scenario==='hidden'?3:2):null,
    isPlainRecord:v=>!!v&&typeof v==='object'&&!Array.isArray(v),element:(tag,text)=>{let el=d.createElement(tag);el.textContent=text||'';return el;},
    findTownSearchUI:()=>null,ITEM_NAME_CACHE:new Map(),refineSpecKey:x=>String(x.itemId),state:{activeCharId:1,chars:[{id:1,name:'自己'}]},
    refineIdentityEpoch:1,hasActiveOperation:()=>false,GM_getValue:(k,v)=>mem.get(k)??v,GM_setValue:(k,v)=>mem.set(k,v),
    loadLootPack:async()=>({items:new Map([[20,{weight:1}]])}),confirm:()=>scenario!=='cancel',alert:()=>{},
    partyApiJson:async p=>p.endsWith('/social')?{friends:[{name:'好友',mutual:true},{name:'單向',mutual:false}]}:p.endsWith('/mail')?{fee:2,maxItems:scenario==="add"?2:1}:p.endsWith('item-guard')?{guard:{fav:[20]}}:p.endsWith('/storage')?{storage}:view(),
    partyCommand:async(_,cmd)=>{
      calls.push(cmd);
      if(cmd.type==='storageWithdraw'){
        for(const {sid,qty} of cmd.items){
        const it=storage.items.find(i=>i.sid===sid);
        let x=snap.inventory.find(i=>i.refine===it.refine);
        if(!x)snap.inventory.push(x={uid:10,itemId:20,refine:it.refine,qty:0});
        x.qty+=qty;it.qty-=qty;}rev++;
        if(scenario==='switch')w.refineIdentityEpoch++;
        return {view:view()};
      }
      if(scenario==='timeout'||(scenario==='partial' && calls.length===4))throw Error('逾時');
      snap.inventory.find(i=>i.uid===cmd.items[0].uid).qty-=cmd.items[0].qty;
      rev++;return {ok:true};
    }});
  for(const it of storage.items)d.querySelector('ul').insertAdjacentHTML('beforeend','<li data-id="20" data-sid="'+it.sid+'"><button aria-label="武器 的物品資訊">武器</button><input type="checkbox" checked><input type="number" value="1"></li>');
  if(scenario==='modern'){
    const main=d.querySelector('main');const grid=d.createElement('div');grid.setAttribute('role','group');grid.setAttribute('aria-label','倉庫');main.prepend(grid);
    for(const it of storage.items){const tile=d.createElement('div');tile.dataset.sid=it.sid;tile.dataset.id=it.itemId;
      tile.innerHTML='<button aria-label="武器 的物品資訊">ⓘ</button>';grid.append(tile);}
    w.getCommittedProps=()=>({label:'倉庫',rows:storage.items,picked:{1:1,2:1}});
    w.warehouseFavoriteRow=el=>({sid:+el.parentElement.dataset.sid,id:20});
  }
  try{
    w.eval(units.join('\n')+';window.mailTest=showWarehouseMail;');
    const clickRight=el=>el.dispatchEvent(new w.MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
    assert.equal(clickRight(d.querySelector('#edit')),true);
    w.state.itemMenu=false;assert.equal(clickRight(d.querySelector('li button')),true);w.state.itemMenu=true;
    assert.equal(clickRight(d.querySelector(scenario==='modern'?'[role=group] button':'li button')),false);
    const menu=d.querySelector('[role=menu]');assert.doesNotMatch(menu.textContent,/查看物品資訊/);assert.match(menu.textContent,/寄送已勾選的 2 項/);
    d.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(menu.isConnected,false);
    if(scenario==='hidden'){await assert.rejects(w.mailTest(d.querySelector('li'),true));return;}
    await w.mailTest(d.querySelector(scenario==='modern'?'[role=group] > div':'li'),!['single','add'].includes(scenario));
    const dialog=d.querySelector('dialog');
    await Promise.resolve();
    const pick=dialog.querySelector('select');assert.equal(pick.value,'');assert.equal(pick.options.length,2);
    const extra=dialog.querySelectorAll('select')[1];
    if(scenario==='single')assert.equal(extra.disabled,true);
    if(scenario==='add'){
      assert.equal(extra.disabled,false);
      extra.value='2';extra.onchange();
      assert.equal(extra.disabled,true);
      assert.equal(extra.value,'');
      assert.ok(extra.options[2].disabled && extra.options[2].hidden);
      dialog.querySelector('li:last-child button:last-child').click();
      assert.ok(!extra.disabled && !extra.options[2].disabled && !extra.options[2].hidden);
      extra.value='2';extra.onchange();
      assert.match(dialog.textContent,/已選 2 項，每封上限 2 項/);
    }
    if(scenario==='heavy') dialog.querySelector('input[type=number]').value='20000';
    pick.value='好友';pick.onchange();
    await [...dialog.querySelectorAll('button')].find(b=>b.textContent==='核對並寄送').onclick();
    assert.equal(calls.length,0);
    if(scenario==='heavy') assert.match(dialog.textContent,/4 封，共 48 Zeny/);
    if(scenario==='cancel'){[...dialog.querySelectorAll('button')].find(b=>b.textContent==='返回修改').click();assert.equal(dialog.querySelector('input').value,'好友');return;}
    await [...dialog.querySelectorAll('button')].find(b=>b.textContent==='確認寄出').onclick();
    if(scenario==='switch'){assert.equal(calls.length,1);return;}
    if(scenario==='partial')assert.match(dialog.textContent,/已寄 1 封.*核對寄件匣/);
    const sent=calls.filter(c=>c.type==='mailSend');
    if(scenario==='heavy'){
      assert.deepEqual(sent.map(c=>c.items[0].qty),[8998,8998,2004,1]);
      assert.equal(storage.items[0].qty,0);assert.equal(snap.inventory[0].qty,4);return;
    }
    if(scenario==='add'){
      assert.equal(calls.length,2);
      assert.deepEqual(JSON.parse(JSON.stringify(sent[0].items)),[{uid:9,qty:1},{uid:10,qty:1}]);return;
    }
    assert.deepEqual(JSON.parse(JSON.stringify(sent[0].items)),[{uid:9,qty:1}]);
    if(scenario==='timeout'||scenario==='single')assert.equal(calls.length,2);
    else {assert.equal(calls.length,4);assert.deepEqual(JSON.parse(JSON.stringify(sent[1].items)),[{uid:10,qty:1}]);}
  }finally{w.close();}
}
async function verifyWarehouseRefresh(){
  const w=new JSDOM('<button id="other">重新整理</button>',{runScripts:'outside-only',pretendToBeVisual:true}).window;
  const d=w.document;
  try {
    const code=source.slice(source.indexOf('  let pendingWarehouseRefresh'),source.indexOf('  let whSearchBusy'));
    Object.assign(w,{state:{activeCharId:1},refineIdentityEpoch:4,visible:b=>b.isConnected,clean:v=>v.trim()});
    const hook=source.slice(source.indexOf('  const pollFetch ='),source.indexOf('  const charPollKey'));
    const command=source.slice(source.indexOf('  async function partyCommand('),source.indexOf('  function partySelectedMap'));
    const timers=new Map(), reads=[], writes=[];
    let now=0,seq=0;
    w.Date.now=()=>now;
    w.setTimeout=(fn,delay)=>{timers.set(++seq,{fn,delay});return seq;};
    w.clearTimeout=id=>timers.delete(id);
    function tick(delay){
      now+=delay;
      for(const [id,timer] of [...timers])if(timer.delay===delay){timers.delete(id);timer.fn();}
    }
    Object.assign(w,{page:w,fetch:()=>new Promise(resolve=>reads.push(resolve)),
      partyCommandId:()=>1,partyApiJson:async(path,opts)=>{writes.push(JSON.parse(opts.body).command.type);return {ok:true};}});
    w.eval(code+hook+command+';window.withdraw=()=>partyCommand(1,{type:"storageWithdraw"},1);window.route=refreshNativeWarehouseIfNeeded;');
    const settle=async(status,payload)=>{reads.shift()({status,ok:status===200,clone:()=>({json:async()=>payload})});await new Promise(setImmediate);};
    d.querySelector('#other').onclick=()=>assert.fail('不可刷新其他面板');
    for(const modern of [false,true]){
      const panel=d.createElement(modern?'div':'fieldset');
      panel.innerHTML=(modern?'<div role="group" aria-label="倉庫"></div>':'<legend>倉庫（3 格）</legend>')+
        '<div><button>取出 0 項</button><button>重新整理</button></div>';
      d.body.append(panel);
      panel.lastChild.lastChild.onclick=()=>void w.fetch('/api/storage');
      const dialog=d.createElement('dialog');dialog.open=true;d.body.append(dialog);
      writes.length=0;
      await w.withdraw();assert.equal(reads.length,0);
      dialog.remove();w.route();w.route();assert.equal(reads.length,1);
      await settle(modern?200:503,{});w.route();assert.equal(reads.length,0);
      tick(1000);w.route();assert.equal(reads.length,1);
      await settle(200,{storage:{items:[]}});tick(15000);w.route();
      assert.equal(reads.length,0);assert.deepEqual(writes,['storageWithdraw']);
      await w.withdraw();await settle(503,{});tick(1000);await settle(503,{});
      tick(1000);w.route();assert.equal(reads.length,0,'第二次失敗應停止自動重試');
      await w.withdraw();await settle(503,{});w.refineIdentityEpoch++;tick(1000);
      assert.equal(reads.length,0,'切角後不重試');
      panel.remove();
    }
  }finally{w.close();}
}
(async()=>{await verifyWarehouseRefresh();for(const s of ['heavy','add','single','batch','hidden','switch','cancel','timeout','partial','modern'])await run(s);console.log('PASS 右鍵範圍、單件與批量分封、異規格、合併堆疊、取消、隱藏勾選、切角與不明結果不重送');})().catch(e=>{console.error(e);process.exitCode=1;});
