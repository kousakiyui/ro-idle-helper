const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(process.argv[2], 'utf8');
const start = source.indexOf('  let refinePack = null, supplySession');
const end = source.indexOf('  function mountSupplyControls()', start);
assert.ok(start > 0 && end > start);
const pack = { items:new Map([[10,{category:'equipment',refineable:true,weaponType:'sword',weight:5,name:'劍'}],[1,{weight:1,name:'礦'}],[2,{weight:1,name:'濃縮礦'}]]),
  refineServices:{town:{}},refine:{weapon:{1:[{rate:100,material:1,price:1},{rate:60,material:1,price:2,enriched:{material:2,price:3}}]}} };
const ctx = {pack, performance, document:new EventTarget(), confirm:()=>true, sleep:async()=>{},state:{activeCharId:1}, refineIdentityEpoch:1, hasActiveOperation:()=>false};
vm.createContext(ctx);vm.runInContext(source.slice(start,end)+';refinePack=pack;',ctx);
const gear = {sid:5,itemId:10,qty:1};
const storage={fees:{town:1},items:[gear,{...gear,sid:6},{...gear,sid:7,locked:true},{sid:3,itemId:1,qty:4},{sid:4,itemId:2,qty:4}]};
const snap={character:{name:'A',zeny:100,sp:10,skills:{WS_WEAPONREFINE:2}},inventory:[{uid:1,itemId:1,qty:1}],equipment:{},mapId:'town',weight:77,derived:{weightMax:100}};
const plan=(s)=>ctx.supplyPlan(pack,storage,s,10,0,1,2,true);
assert.equal(plan(snap).equipment.length,1);
assert.equal(plan({...snap,weight:76.9}).equipment.length,2);
assert.equal(plan({...snap,weight:84}),null);
assert.equal(plan({...snap,inventory:Array.from({length:99},()=>snap.inventory[0])}),null);
assert.equal(plan({...snap,character:{zeny:4}}),null);
assert.deepEqual(Array.from(plan(snap).picks,p=>p.sid),[5,4]);
const owned = {...snap, inventory:[...snap.inventory,{uid:99,itemId:10,qty:1}]};
const ownedPlan = ctx.supplyPlan(pack,storage,owned,10,0,1,2,true,null,'backpack');
assert.equal(ownedPlan.equipment[0].uid,99);
assert.deepEqual(Array.from(ownedPlan.picks,p=>p.sid),[4]);
assert.equal(ctx.supplyRefineCommand({uid:99},{target:2,enriched:false},owned).enriched,undefined);
assert.equal(ctx.supplyRefineCommand({uid:99},{target:2,enriched:true},owned).enriched,true);
assert.equal(ctx.supplyRefineCommand({uid:99},{target:2},{equipment:{weapon:99}}).includeWorn,true);
async function scenario(skill, outcome, sourceType = 'warehouse', enriched = true){
  const s=structuredClone(snap), wh=structuredClone(storage), commands=[];
  wh.items=wh.items.filter(x=>x.sid!==6);
  if(skill)s.inventory.push({uid:90,itemId:10,qty:1});
  if(sourceType === 'backpack') s.inventory.push({uid:91,itemId:10,qty:1});
  const view=()=>({characterId:1,snapshot:s,commandRevision:commands.length});
  ctx.partyApiJson=async path=>path==='/api/storage'?{storage:wh}:view();
  ctx.partyCommand=async(_,cmd)=>{
    if (cmd.type === 'refineTo') {
      assert.equal(cmd.scope,'one');
      assert.equal(cmd.target,2);
      assert.ok(!Object.hasOwn(cmd,'enriched') || cmd.enriched === true,'optional flag must match native wire format');
    }
    commands.push(cmd.type);
    if(cmd.type==='storageWithdraw'){
      for(const p of cmd.items){const x=wh.items.find(y=>y.sid===p.sid);s.inventory.push({...x,uid:100+x.sid,qty:p.qty});x.qty-=p.qty;}
      wh.items=wh.items.filter(x=>x.qty);
    }else{
      const x=s.inventory.find(y=>y.uid===cmd.uid);
      if(outcome==='hidden')ctx.document.hidden=true;
      else if(outcome==='break'){s.inventory=s.inventory.filter(y=>y!==x);s.character.sp-=5;s.inventory[0].qty--;}
      else if(outcome!=='unknown')x.refine=skill?1:2;
    }
    return {view:view()};
  };
  const op=ctx.supplyRun({s,host:{isConnected:true}},skill?{skill:true,uids:[90],target:1,keepGoing:true}:{source:sourceType,id:10,min:0,max:1,target:2,enriched},()=>{});
  if(['hidden','unknown'].includes(outcome)) await assert.rejects(op);else await op;
  ctx.document.hidden=false;
  assert.deepEqual(commands,skill?['refine']:['storageWithdraw','refineTo']);
}
(async()=>{await scenario(false,'ok');await scenario(false,'ok','warehouse',false);await scenario(false,'ok','backpack',false); for(const result of ['ok','unknown','break','hidden'])await scenario(true,result);
console.log('PASS 全組重量、材料殘量、濃縮礦、格數、費用、背景領料、指定 UID、技能精煉與停止');})().catch(e=>{console.error(e);process.exitCode=1});
