const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(process.argv[2],'utf8');
const body=source.slice(source.indexOf('  let refinePack = null, supplySession'),source.indexOf('  function mountSupplyControls()'));
const pack={items:new Map([[10,{name:'劍',category:'equipment',refineable:true,weaponType:'sword',weight:1}],[1,{name:'礦',weight:1}]]),
  refine:{weapon:{1:[{material:1,price:1,rate:100},{material:1,price:1,rate:60}]}},refineServices:{town:{}}};
function fixture(){
  const stored=new Map(), document=new EventTarget(), window=new EventTarget();
  const state={activeCharId:1}, messages=[], sent=[], host={isConnected:true};
  const s={character:{name:'A',sp:10,zeny:1000,skills:{WS_WEAPONREFINE:2}},inventory:[
    {uid:1,itemId:1,qty:10},{uid:10,itemId:10,qty:1,refine:0},{uid:11,itemId:10,qty:1,refine:0}],
    mapId:'town',weight:12,derived:{weightMax:100},equipment:{}};
  const context={document,window,state,performance,refineIdentityEpoch:1,hasActiveOperation:()=>false,confirm:()=>true,
    sleep:async()=>{},GM_getValue:(key,fallback)=>stored.get(key)??fallback,GM_setValue:(key,value)=>stored.set(key,structuredClone(value))};
  vm.createContext(context);vm.runInContext(body,context);
  context.pack=pack;vm.runInContext('refinePack=pack;',context);
  const view=()=>structuredClone({characterId:1,snapshot:s,commandRevision:sent.length});
  context.partyApiJson=async path=>path==='/api/storage'?{storage:{fees:{town:0},items:[]}}:view();
  return {context,document,window,state,s,host,stored,sent,messages,view};
}
async function skill({background=false,outcome='broken',leave=false,hidden=false,change=false,stop=false,preflight=false,pagehide=false}={}){
  const f=fixture(); const {context:c,s,sent,view}=f;
  let reads=0;
  c.partyApiJson=async()=>{
    reads++;
    if(outcome==='delayed' && sent.length===1 && reads>=4){
      s.inventory.find(x=>x.uid===10).refine=1;
      s.inventory.find(x=>x.itemId===1).qty--;
    }
    return view();
  };
  let sleepCalls=0;
  c.sleep=async()=>{
    sleepCalls++;
    if(preflight && sleepCalls===1)s.inventory=s.inventory.filter(x=>x.uid!==10);
    if(stop && sleepCalls===2)vm.runInContext('supplySession.stop=true',c);
  };
  c.partyCommand=async(_,cmd,revision)=>{
    assert.equal(revision,sent.length);
    sent.push(cmd);
    const item=s.inventory.find(x=>x.uid===cmd.uid), ore=s.inventory.find(x=>x.itemId===1);
    if(outcome==='delayed' && sent.length===1)return {ok:true};
    if(sent.length===1 && outcome==='broken'){s.inventory=s.inventory.filter(x=>x!==item);ore.qty--;s.character.sp=50;}
    else if(sent.length===1 && outcome==='failed'){ore.qty--;s.character.sp=50;}
    else if(outcome==='unknown'||outcome==='missingDirect'){
      if(outcome==='missingDirect'){s.inventory=s.inventory.filter(x=>x!==item);ore.qty--;}
      return {ok:true};
    }else{item.refine++;ore.qty--;}
    if(hidden)f.document.hidden=true;
    if(leave)f.host.isConnected=false;
    if(change)f.state.activeCharId=2;
    if(pagehide)f.window.dispatchEvent(new Event('pagehide'));
    return {ok:true,view:view()};
  };
  let error;
  try{await c.supplyRun({s:structuredClone(s),host:f.host},{skill:true,uids:[10,11],target:1,keepGoing:true,background},m=>f.messages.push(m));}catch(e){error=e;}
  assert.equal(vm.runInContext('supplySession',c),null);
  if(preflight){assert.ok(error);assert.equal(sent.length,0);return;}
  if(change||stop||pagehide||((hidden||leave)&&!background)||['unknown','missingDirect'].includes(outcome)){
    assert.ok(error);assert.equal(sent.length,1);
  }else{if(error)throw error;assert.equal(sent.length,2);}
  if(outcome==='broken' && !preflight)assert.ok(vm.runInContext('refineProgress.message',c).includes('損壞 1'));
  if(['unknown','missingDirect'].includes(outcome))assert.ok(reads<=7,'read recovery is bounded');
}
async function native(mode,malformed=false){
  const f=fixture(), c=f.context, s=f.s;
  c.partyCommand=async(_,cmd)=>{
    f.sent.push(cmd);
    assert.equal(cmd.scope,mode);
    const selected=mode==='one'?s.inventory.filter(x=>x.uid===cmd.uid):s.inventory.filter(x=>x.itemId===10 && x.refine<1);
    for(const item of selected)item.refine=1;
    return {ok:true,view:f.view(),refineTo:{target:1,attempts:selected.length,success:selected.length,
      broken:malformed?1:0,reached:selected.length,left:0,stop:'done'}};
  };
  const job=c.supplyRun({s:structuredClone(s),host:f.host},{source:'backpack',id:10,min:0,max:0,target:1,mode},()=>{});
  if(malformed)await assert.rejects(job,/回報與裝備/);else await job;
  assert.equal(f.sent.length,malformed?1:mode==='one'?2:1);
}
async function partialContinuation(stopReached=0){
  const f=fixture(),c=f.context,s=f.s;
  s.weight=88.8;s.inventory=s.inventory.filter(x=>x.itemId!==1);
  const storage={fees:{town:0},items:[{sid:1,itemId:1,qty:10}]};
  c.partyApiJson=async path=>path==='/api/storage'?{storage:structuredClone(storage)}:f.view();
  c.partyCommand=async(_,cmd)=>{
    f.sent.push(cmd);
    if(cmd.type==='storageWithdraw'){
      assert.equal(cmd.items[0].qty,1);
      s.inventory.push({uid:100+f.sent.length,itemId:1,qty:1});s.weight+=1;
      return {ok:true,view:f.view()};
    }
    assert.equal(cmd.scope,stopReached?'one':'same');
    assert.equal(s.inventory.filter(x=>x.itemId===1).length,1,'尚未補料不可送下一件');
    const targets=s.inventory.filter(x=>x.itemId===10 && x.refine<2 && (!stopReached || x.uid===cmd.uid));
    targets.sort((a,b)=>b.refine-a.refine);
    targets[0].refine++;s.inventory=s.inventory.filter(x=>x.itemId!==1);s.weight-=1;
    const left=targets.filter(x=>x.refine<2).length;
    return {ok:true,view:f.view(),refineTo:{target:2,attempts:1,success:1,broken:0,
      reached:targets.filter(x=>x.refine===2).length,left,stop:left?'material':'done'}};
  };
  await c.supplyRun({s:structuredClone(s),host:f.host},{id:10,min:0,max:0,target:2,source:'backpack',background:true,stopReached},()=>{});
  assert.equal(f.sent.filter(x=>x.type==='refineTo').length,4);
  assert.ok(s.inventory.filter(x=>x.itemId===10).every(x=>x.refine===2));
}
(async()=>{
  await skill();
  await skill({outcome:'failed'});
  await skill({leave:true,background:true});
  await skill({hidden:true,background:true});
  await skill({leave:true});
  await skill({hidden:true});
  await skill({change:true,background:true});
  await skill({pagehide:true,background:true});
  await skill({outcome:'delayed',background:true});
  await skill({stop:true,background:true});
  await skill({preflight:true,background:true});
  await skill({outcome:'unknown',background:true});
  await skill({outcome:'missingDirect',background:true});
  await native('same');await native('one');await native('same',true);
  await partialContinuation();
  await partialContinuation(2);
  {
    const f=fixture(), c=f.context;
    f.s.inventory[0].qty=1;
    c.partyCommand=async(_,cmd)=>{
      assert.equal(f.sent.length,0,'零進度不應重複提交');
      f.sent.push(cmd);
      return {view:f.view(),refineTo:{target:2,attempts:0,success:0,broken:0,reached:0,left:1,stop:'material'}};
    };
    await assert.rejects(c.supplyRun({s:f.s,host:f.host},{source:'backpack',id:10,min:0,max:0,target:2,stopReached:2},()=>{}),/未確認精煉進度/);
    assert.equal(f.sent.length,1);
  }
  {
    const f=fixture(), c=f.context, s=f.s;
    s.inventory.shift();
    s.inventory[0].refine=1;
    const stored={fees:{town:0},items:[{sid:1,itemId:1,qty:20}]};
    c.partyApiJson=async path=>path==='/api/storage'?{storage:stored}:f.view();
    c.partyCommand=async(_,cmd)=>{
      f.sent.push(cmd);
      if(cmd.type==='storageWithdraw') {
        assert.equal(cmd.items[0].qty,2,'應先替較低精煉值的武器領料');
        s.inventory.push({uid:40,itemId:1,qty:2});
      } else {
        assert.equal(cmd.uid,11);
        s.inventory=s.inventory.filter(x=>x.uid!==11);
        s.inventory.find(x=>x.itemId===1).qty--;
      }
      return {view:f.view()};
    };
    await c.supplyRun({s,host:f.host},{skill:true,uids:[10,11],target:2,repeat:true,keepGoing:true,restock:true,stopBroken:1},()=>{});
    assert.equal(f.sent.length,2);
  }
  console.log('PASS 逐件依可負擔件數補料、零進度停手、神工匠依輪流順序預領');
  // 封包只處理一件，損壞與達標是獨立上限；每件的多次升階不可當達標件數。
  for (const smith of [false,true]) for (const breakFirst of [false,true]) {
    const f=fixture(), c=f.context;
    let warning='',probes=0;
    c.confirm=text=>{warning=text;return true;};
    c.partyCommand=async(_,cmd)=>{
      assert.match(warning,/逐件精煉，達標 1 件或損壞 1 件即停/);
      assert.equal(cmd.uid,10);
      if(!smith) assert.equal(cmd.scope,'one');
      f.sent.push(cmd);
      const index=f.s.inventory.findIndex(x=>x.uid===cmd.uid);
      if(breakFirst) f.s.inventory.splice(index,1);
      else f.s.inventory[index].refine+=smith?1:2;
      f.s.inventory[0].qty-=smith||breakFirst?1:2;
      return {view:f.view(),refineTo:smith?undefined:{itemId:10,target:2,pieces:1,attempts:breakFirst?1:2,
        success:breakFirst?0:2,broken:Number(breakFirst),reached:Number(!breakFirst),left:0,stop:'done'}};
    };
    // 神工匠平均輪流，兩件同階，首件升級後剛好達標。
    if(smith && !breakFirst) f.s.inventory[1].refine=f.s.inventory[2].refine=1;
    const init=c.partyApiJson;
    c.partyApiJson=async path=>{if(path==='/api/storage')probes++;return init(path);};
    await c.supplyRun({s:f.s,host:f.host},{skill:smith,uids:[10,11],id:10,min:0,max:1,mode:'same',source:'backpack',
      target:2,keepGoing:true,repeat:true,stopReached:1,stopBroken:1},m=>f.messages.push(m));
    assert.equal(f.sent.length,1);assert.ok(probes<=1,'停手後不再領倉');
    assert.match(f.messages.at(-1),breakFirst?/已達損壞上限.*損壞 1、達標 0/:/已達目標件數.*損壞 0、達標 1/);
  }
  {
    const f=fixture(),c=f.context;
    f.s.inventory=[];
    const storage={fees:{town:0},items:[{sid:2,itemId:10,qty:1},{sid:3,itemId:10,qty:1},{sid:4,itemId:1,qty:20}]};
    c.partyApiJson=async path=>path==='/api/storage'?{storage}:f.view();
    c.partyCommand=async(_,cmd)=>{
      f.sent.push(cmd);
      if(cmd.type==='storageWithdraw'){
        assert.deepEqual(Array.from(cmd.items,x=>[x.sid,x.qty]),[[2,1],[4,1]]);
        f.s.inventory.push({uid:100,itemId:10,qty:1},{uid:101,itemId:1,qty:1});
        return {view:f.view()};
      }
      assert.equal(cmd.scope,'one');f.s.inventory[0].refine=1;
      return {view:f.view(),refineTo:{target:1,attempts:1,success:1,broken:0,reached:1,left:0,stop:'done'}};
    };
    const opts={id:10,min:0,max:0,target:1,source:'warehouse',mode:'same',stopReached:1};
    await assert.rejects(c.supplyRun({s:f.s,host:f.host},{...opts,stopBroken:-1},()=>{}),/停手件數/);
    await c.supplyRun({s:f.s,host:f.host},opts,()=>{});
    assert.equal(f.sent.length,2);
  }
  {
    const f=fixture(),c=f.context;
    c.partyCommand=async(_,cmd)=>{
      f.sent.push(cmd);
      f.s.inventory=f.s.inventory.filter(x=>x.uid!==cmd.uid);
      return {view:f.view(),refineTo:{target:1,attempts:1,success:0,broken:1,reached:0,left:0,stop:'done'}};
    };
    await c.supplyRun({s:f.s,host:f.host},{source:'backpack',mode:'same',id:10,min:0,max:0,target:1,stopBroken:2},m=>f.messages.push(m));
    assert.deepEqual(f.sent.map(x=>x.uid),[10,11]);
    assert.match(f.messages.at(-1),/損壞 2、達標 0/);
  }
  console.log('PASS 原生／神工匠停手上限、逐件確認、剩餘件數備料與進度統計');
  // 五把先各升一階；下一輪連爆四把，留下第五把在 +1。另組單件與未選同款均不參與。
  {
    const f=fixture(), c=f.context, inv=f.s.inventory;
    inv.splice(0,1);
    for (const uid of [12,13,14,15]) inv.push({uid,itemId:10,qty:1,refine:0});
    inv.push({uid:16,itemId:10,qty:1,refine:0,cards:[4001]});
    c.partyApiJson=async path=>path==='/api/storage'?{storage:{fees:{town:0},items:[{sid:9,itemId:1,qty:20}]}}:f.view();
    c.partyCommand=async(_,cmd)=>{
      f.sent.push(cmd);
      if(cmd.type==='storageWithdraw'){
        assert.equal(cmd.items[0].qty,10);
        inv.push({uid:1,itemId:1,qty:cmd.items[0].qty});
      }else{
        const item=inv.find(i=>i.uid===cmd.uid);
        if (item.refine===0) item.refine++;
        else inv.splice(inv.indexOf(item),1);
        inv.find(i=>i.itemId===1).qty--;
      }
      return {view:f.view()};
    };
    const opts={skill:true,keepOne:true,repeat:true,restock:true,keepGoing:true,target:2};
    await c.supplyRun({s:f.s,host:f.host},{...opts,uids:[10,11,12,13,14,16]},m=>f.messages.push(m));
    assert.deepEqual(f.sent.filter(x=>x.type==='refine').map(x=>x.uid),[10,11,12,13,14,10,11,12,13]);
    assert.equal(inv.find(i=>i.uid===14).refine,1);
    assert.equal(inv.find(i=>i.uid===16).refine,0);
    assert.match(f.messages.at(-1),/成功 5、損壞 4/);
    const sent=f.sent.length;
    await c.supplyRun({s:f.s,host:f.host},{...opts,uids:[14]},()=>{});
    assert.equal(f.sent.length,sent);
  }
  // 單件指名不會因為它是最高精煉就被排除；另一把已達標仍算存活。
  for (const singleUid of [10,null]) {
    const f=fixture(), c=f.context;
    f.s.inventory.find(x=>x.uid===10).refine=1;
    c.partyCommand=async(_,cmd)=>{
      f.sent.push(cmd.uid);
      f.s.inventory.find(x=>x.uid===cmd.uid).refine++;
      f.s.inventory[0].qty--;
      return {view:f.view()};
    };
    await c.supplyRun({s:f.s,host:f.host},{skill:true,keepOne:true,repeat:true,keepGoing:true,
      target:2,uids:[10,11],singleUid},()=>{});
    assert.deepEqual(f.sent,singleUid?[10]:[11,10,11]);
  }
  // 送出前另一把被移出背包：不得敲最後一把，也不重送。
  {
    const f=fixture(),c=f.context;
    c.sleep=async()=>{f.s.inventory=f.s.inventory.filter(x=>x.uid!==11);};
    c.partyCommand=async()=>{throw Error('不應送出精煉');};
    await assert.rejects(c.supplyRun({s:f.s,host:f.host},
      {skill:true,keepOne:true,repeat:true,keepGoing:true,target:2,uids:[10,11]},()=>{}),/數量或規格已變動/);
  }
  // 神工匠平均輪流衝目標：先拉齊最低精煉等級再輪流升至目標，不會各敲一次就停
  {
    const bf=fixture(), bc=bf.context, bs=bf.s;
    bs.inventory.find(x=>x.uid===10).refine=1;
    bs.inventory.find(x=>x.uid===11).refine=0;
    const gaps=[];
    bc.sleep=async ms=>{gaps.push(ms);};
    bc.partyCommand=async(_,cmd)=>{
      bf.sent.push(cmd);
      const item=bs.inventory.find(x=>x.uid===cmd.uid);
      item.refine++;
      bs.inventory.find(x=>x.itemId===1).qty--;
      return {ok:true,view:bf.view()};
    };
    await bc.supplyRun({s:structuredClone(bs),host:bf.host},{skill:true,uids:[10,11],target:2,repeat:true,keepGoing:true},()=>{});
    assert.deepEqual(bf.sent.map(x=>x.uid),[11,10,11]);
    assert.ok(bs.inventory.filter(x=>x.itemId===10).every(x=>x.refine===2));
    assert.ok(gaps.every(ms=>ms<=350),'command gap stays within 350ms');
  }
  // 神工匠一次領足目標所需礦石（不再每敲一次領一次）
  {
    const rf=fixture(), rc=rf.context, rs=rf.s;
    rs.inventory=rs.inventory.filter(x=>x.itemId!==1);
    rs.weight=2;
    const storage={fees:{town:0},items:[{sid:9,itemId:1,qty:10}]};
    rc.partyApiJson=async path=>path==='/api/storage'?{storage:structuredClone(storage)}:rf.view();
    rc.partyCommand=async(_,cmd)=>{
      rf.sent.push(cmd);
      if(cmd.type==='storageWithdraw'){
        const qty=cmd.items[0].qty;
        storage.items[0].qty-=qty;
        const ore=rs.inventory.find(x=>x.itemId===1);
        if(ore)ore.qty+=qty; else rs.inventory.push({uid:200+rf.sent.length,itemId:1,qty});
        rs.weight+=qty;
        return {ok:true,view:rf.view()};
      }
      const item=rs.inventory.find(x=>x.uid===cmd.uid);
      item.refine++;
      const ore=rs.inventory.find(x=>x.itemId===1);
      ore.qty--;rs.weight--;
      if(ore.qty<=0)rs.inventory=rs.inventory.filter(x=>x!==ore);
      return {ok:true,view:rf.view()};
    };
    await rc.supplyRun({s:structuredClone(rs),host:rf.host},{skill:true,uids:[10,11],target:2,repeat:true,restock:true,keepGoing:true},()=>{});
    const withdraws=rf.sent.filter(x=>x.type==='storageWithdraw');
    assert.equal(withdraws.length,1);
    assert.equal(withdraws[0].items[0].qty,4);
    assert.equal(rf.sent.filter(x=>x.type==='refine').length,4);
    assert.ok(rs.inventory.filter(x=>x.itemId===10).every(x=>x.refine===2));
  }
  // 神工匠負重不足一次領滿時，依負重 < 90% 分批領滿續敲
  {
    const wf=fixture(), wc=wf.context, ws=wf.s;
    ws.inventory=ws.inventory.filter(x=>x.itemId!==1);
    ws.weight=87.5; // 90% 上限為 90，最多只能再背 2 顆重 1 的礦（89.5 < 90）
    const storage={fees:{town:0},items:[{sid:9,itemId:1,qty:10}]};
    wc.partyApiJson=async path=>path==='/api/storage'?{storage:structuredClone(storage)}:wf.view();
    wc.partyCommand=async(_,cmd)=>{
      wf.sent.push(cmd);
      if(cmd.type==='storageWithdraw'){
        const qty=cmd.items[0].qty;
        storage.items[0].qty-=qty;
        ws.inventory.push({uid:300+wf.sent.length,itemId:1,qty});
        ws.weight+=qty;
        assert.ok(ws.weight<90);
        return {ok:true,view:wf.view()};
      }
      const item=ws.inventory.find(x=>x.uid===cmd.uid);
      item.refine++;
      const ore=ws.inventory.find(x=>x.itemId===1);
      ore.qty--;ws.weight--;
      if(ore.qty<=0)ws.inventory=ws.inventory.filter(x=>x!==ore);
      return {ok:true,view:wf.view()};
    };
    await wc.supplyRun({s:structuredClone(ws),host:wf.host},{skill:true,uids:[10,11],target:2,repeat:true,restock:true,keepGoing:true},()=>{});
    const withdraws=wf.sent.filter(x=>x.type==='storageWithdraw');
    assert.deepEqual(withdraws.map(w=>w.items[0].qty),[2,2]);
    assert.ok(ws.inventory.filter(x=>x.itemId===10).every(x=>x.refine===2));
  }
  // 遇 HTTP 429 立即安全停止並提示頻率限制
  {
    const lf=fixture(), lc=lf.context;
    lc.partyCommand=async()=>{const err=Error('Too Many Requests');err.status=429;err.code='RATE_LIMITED';throw err;};
    await assert.rejects(
      lc.supplyRun({s:structuredClone(lf.s),host:lf.host},{skill:true,uids:[10],target:1,keepGoing:true},()=>{}),
      /頻率限制/
    );
  }
  const cancelled=fixture();
  cancelled.context.confirm=()=>false;
  await cancelled.context.supplyRun({s:cancelled.s,host:cancelled.host},{id:10,min:0,max:0,target:1,source:'backpack'},()=>{});
  assert.match(vm.runInContext('refineProgress.message',cancelled.context),/已取消/);
  assert.equal(cancelled.sent.length,0);
  const f=fixture(),c=f.context;
  assert.equal(c.readRefinePreferences(1).background,false);
  c.saveRefinePreferences(1,{mode:'one',background:true});
  assert.equal(c.readRefinePreferences(1).mode,'one');
  assert.equal(c.readRefinePreferences(2).mode,'same');
  assert.equal(c.readRefinePreferences(2).background,false);
  assert.throws(()=>c.validateRefineProfiles({'1':{mode:'bad',background:true}}));
  f.stored.set('roi-refine-profiles-v1',{'1':{mode:'bad',background:'yes'}});
  assert.equal(c.readRefinePreferences(1).background,false);
  c.saveRefinePreferences(1,{mode:'same',background:true});
  assert.equal(c.readRefinePreferences(1).background,true);
  const storageSource=source.slice(source.indexOf('  function prepareBackupWrites('),source.indexOf('  function commitBackupWrites('));
  const prepare=new Function('validateRefineProfiles',
    'const checkDataTree=()=>{},isPlainRecord=x=>!!x&&typeof x==="object"&&!Array.isArray(x);'+
    'const validatePrefs=Object,validateWords=Object,validateWarehouse=Object,validateFavorites=Object,validatePriceOptions=Object;'+
    storageSource+';return prepareBackupWrites;')(c.validateRefineProfiles);
  const writes=prepare({format:'ro-idle-lean-backup',refineProfiles:{'1':{mode:'one',background:true}}});
  assert.equal(writes[0][0],'roi-refine-profiles-v1');
  assert.equal(writes[0][1]['1'].background,true);
  assert.throws(()=>prepare({format:'ro-idle-lean-backup',refineProfiles:{'1':{mode:'one',background:'yes'}}}));
  console.log('PASS 技能損壞與SP回復、未升階不重送、背景隱藏／卸載、前景停止、切角、唯讀確認上限、批量／逐件與角色偏好');
})().catch(error=>{console.error(error);process.exitCode=1});
