const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(process.argv[2], 'utf8');
const start = source.indexOf('  let refinePack = null, supplySession');
const end = source.indexOf('  function mountSupplyControls()', start);
assert.ok(start > 0 && end > start);
const pack = {
  items: new Map([
    [10, { category: 'equipment', refineable: true, weaponType: 'sword', weight: 5, name: '劍' }],
    [1, { weight: 1, name: '礦' }],
    [2, { weight: 1, name: '濃縮礦' }],
    [4001, { name: '波利卡片' }],
    [4002, { name: '瘋兔卡片' }],
  ]),
  refineServices: { town: {} },
  refine: { weapon: { 1: [{ rate: 100, material: 1, price: 1 }, { rate: 60, material: 1, price: 2, enriched: { material: 2, price: 3 } }] } }
};
const ctx = {
  pack, performance, document: new EventTarget(), confirm: () => true, sleep: async () => {},
  state: { activeCharId: 1 }, refineIdentityEpoch: 1, hasActiveOperation: () => false
};
vm.createContext(ctx);
vm.runInContext(source.slice(start, end) + ';refinePack=pack;', ctx);

const gear = { sid: 5, itemId: 10, qty: 1 };
const storage = {
  fees: { town: 1 },
  items: [
    gear,
    { ...gear, sid: 6 },
    { ...gear, sid: 7, locked: true },
    { sid: 3, itemId: 1, qty: 10 },
    { sid: 4, itemId: 2, qty: 10 }
  ]
};
const snap = {
  character: { name: 'A', zeny: 100, sp: 10, skills: { WS_WEAPONREFINE: 2 } },
  inventory: [{ uid: 1, itemId: 1, qty: 1 }],
  equipment: {},
  mapId: 'town',
  weight: 77,
  derived: { weightMax: 100 }
};

// 1. 負重 <90%、格數 <=100、費用與 0 數量過濾
const plan = (s, filters = {}) => ctx.supplyPlan(pack, storage, s, 10, 0, 1, 2, true, null, 'warehouse', filters);
assert.equal(plan(snap).equipment.length, 1);
assert.equal(plan({ ...snap, weight: 76.9 }).equipment.length, 2);
assert.equal(plan({ ...snap, weight: 84 }), null);
assert.equal(plan({ ...snap, inventory: Array.from({ length: 99 }, () => snap.inventory[0]) }), null);
assert.equal(plan({ ...snap, character: { zeny: 4 } }), null);
assert.deepEqual(Array.from(plan(snap).picks, p => p.sid), [5, 4]);
const zeroOreStorage = { fees: { town: 1 }, items: [gear, { sid: 30, itemId: 2, qty: 0 }, { sid: 4, itemId: 2, qty: 4 }] };
assert.deepEqual(Array.from(ctx.supplyPlan(pack, zeroOreStorage, snap, 10, 0, 1, 2, true).picks, p => p.sid), [5, 4]);

// 2. 身上模式不重算裝備重量/格數、無需領倉時免查倉庫費、按條件篩選已穿戴/綁定/插卡/鍛造
const ownedSingle = { ...snap, inventory: [...snap.inventory, { uid: 99, itemId: 10, qty: 1 }] };
assert.deepEqual(Array.from(ctx.supplyPlan(pack, storage, ownedSingle, 10, 0, 1, 2, true, null, 'backpack').picks, p => p.sid), [4]);
const ownedMulti = {
  ...snap,
  weight: 85,
  inventory: [
    ...snap.inventory,
    { uid: 99, itemId: 10, qty: 1 },
    { uid: 98, itemId: 10, qty: 1 },
    { uid: 97, itemId: 10, qty: 1, bound: true },
    { uid: 96, itemId: 10, qty: 1, cards: [4001] },
    { uid: 95, itemId: 10, qty: 1, forged: { element: 'fire' } },
  ],
  equipment: { weapon: 98 }
};
// 預設不含已穿戴/綁定/插卡/鍛造：只選 uid 99
assert.deepEqual(Array.from(ctx.supplyPlan(pack, storage, ownedMulti, 10, 0, 1, 2, true, null, 'backpack', {}).equipment, x => x.uid), [99]);
// 開啟全部條件：依原生同規格分組（普通[98,99]、綁定[97]、插卡[96]、鍛造[95]）
const allOwned = ctx.supplyPlan(pack, storage, { ...ownedMulti, weight: 50 }, 10, 0, 1, 2, true, null, 'backpack',
  { includeWorn: true, includeBound: true, includeCards: true, includeForged: true });
assert.equal(allOwned.equipment.length, 5);
assert.equal(allOwned.groups.length, 4);
const noFeeOwned = ctx.supplyPlan(pack, { fees: {}, items: [] },
  { ...ownedSingle, inventory: [{ uid: 1, itemId: 1, qty: 2 }, { uid: 2, itemId: 2, qty: 2 }, { uid: 99, itemId: 10, qty: 1 }] },
  10, 0, 1, 2, true, null, 'backpack');
assert.equal(noFeeOwned.equipment.length, 1);
assert.equal(noFeeOwned.picks.length, 0);

// 3. 原生 refineTo 旗標對齊（scope:'same'、includeWorn、overSafe、enriched）
const safeCmd = ctx.supplyRefineCommand({ uid: 99, itemId: 10 }, { target: 1, enriched: true, includeWorn: false }, ownedSingle);
assert.equal(safeCmd.scope, 'same');
assert.equal(Object.hasOwn(safeCmd, 'overSafe'), false);
assert.equal(Object.hasOwn(safeCmd, 'enriched'), false);
assert.equal(Object.hasOwn(safeCmd, 'includeWorn'), false);
const richWornCmd = ctx.supplyRefineCommand({ uid: 99, itemId: 10 }, { target: 2, enriched: true, includeWorn: true }, ownedMulti);
assert.equal(richWornCmd.scope, 'same');
assert.equal(richWornCmd.overSafe, true);
assert.equal(richWornCmd.enriched, true);
assert.equal(richWornCmd.includeWorn, true);

// 4. 衝突偵測：起始精煉範圍外的同規格裝備須被檢出並阻擋
const conflictSnap = {
  ...snap,
  inventory: [
    { uid: 1, itemId: 1, qty: 5 },
    { uid: 10, itemId: 10, qty: 1, refine: 1 }, // 在 min=1..1 範圍內
    { uid: 11, itemId: 10, qty: 1, refine: 0 }, // 範圍外但同規格
  ]
};
const conflictCheck = ctx.findRefineBatchConflicts(conflictSnap, [conflictSnap.inventory[1]], { target: 2, includeWorn: false });
assert.deepEqual(Array.from(conflictCheck.conflicts, x => x.uid), [11]);

// 5. 完整流程模擬：
//    (a) 倉庫模式多件同規格只送一次 scope:'same' 批量指令（含背包既有同規格合併）
//    (b) 500 次上限 stop:'cap' 確認後自動續送下一批直到完成
//    (c) 衝突阻擋不送出領倉也不送出精煉
//    (d) 不同插卡規格拆成兩次批量指令
//    (e) 切頁/停止時等待已送出批量回應，且不送下一批
//    (f) 神工匠單次技能精煉維持相容
async function runBatchScenario(mode) {
  const s = structuredClone({ ...snap, weight: 50 });
  const wh = structuredClone(storage);
  const commands = [];
  const statuses = [];
  if (mode === 'warehouse_merge') {
    s.inventory.push({ uid: 80, itemId: 10, qty: 1, refine: 0 }); // 背包已有 1 件，倉庫還有 2 件 (sid 5, 6)
  } else if (mode === 'cap_continue') {
    s.inventory.push({ uid: 80, itemId: 10, qty: 1, refine: 0 }, { uid: 81, itemId: 10, qty: 1, refine: 0 });
    wh.items = wh.items.filter(x => x.itemId !== 10);
  } else if (mode === 'conflict') {
    s.inventory.push({ uid: 80, itemId: 10, qty: 1, refine: 1 }, { uid: 81, itemId: 10, qty: 1, refine: 0 });
    wh.items = wh.items.filter(x => x.itemId !== 10);
  } else if (mode === 'multi_spec') {
    s.inventory.push(
      { uid: 80, itemId: 10, qty: 1, cards: [4001] },
      { uid: 81, itemId: 10, qty: 1, cards: [4001] },
      { uid: 82, itemId: 10, qty: 1, cards: [4002] },
    );
    wh.items = wh.items.filter(x => x.itemId !== 10);
  } else if (mode === 'cap_stop_hidden') {
    s.inventory.push({ uid: 80, itemId: 10, qty: 1, refine: 0 }, { uid: 81, itemId: 10, qty: 1, refine: 0 });
    wh.items = wh.items.filter(x => x.itemId !== 10);
  } else if (mode === 'backpack_partial_weight') {
    // 背包已有 3 件 +1 劍，目前負重 87/100（90% 上限=90，剩 <3 負重，一次最多只能領 2 個濃縮礦，不能一次領 3 個）。
    s.weight = 87;
    s.inventory.push(
      { uid: 80, itemId: 10, qty: 1, refine: 1 },
      { uid: 81, itemId: 10, qty: 1, refine: 1 },
      { uid: 82, itemId: 10, qty: 1, refine: 1 },
    );
    wh.items = wh.items.filter(x => x.itemId !== 10);
  }

  let capHit = false;
  const view = () => ({ characterId: 1, snapshot: s, commandRevision: commands.length });
  ctx.partyApiJson = async path => path === '/api/storage' ? { storage: wh } : view();
  ctx.partyCommand = async (_, cmd) => {
    commands.push(cmd);
    if (cmd.type === 'storageWithdraw') {
      for (const p of cmd.items) {
        const x = wh.items.find(y => y.sid === p.sid);
        s.inventory.push({ ...x, uid: 100 + x.sid + commands.length * 10, qty: p.qty });
        s.weight += p.qty * (pack.items.get(x.itemId)?.weight || 0);
        x.qty -= p.qty;
      }
      wh.items = wh.items.filter(x => x.qty);
      return { ok: true, view: view() };
    }
    if (cmd.type === 'refineTo') {
      assert.equal(cmd.scope, 'same');
      const anchor = s.inventory.find(y => y.uid === cmd.uid);
      const spec = ctx.refineSpecKey(anchor);
      const targets = s.inventory.filter(y => ctx.refineSpecKey(y) === spec && (y.refine || 0) < cmd.target);
      if ((mode === 'cap_continue' || mode === 'cap_stop_hidden') && !capHit) {
        capHit = true;
        targets[0].refine = cmd.target;
        if (mode === 'cap_stop_hidden') ctx.document.hidden = true;
        return {
          ok: true,
          view: view(),
          refineTo: { target: cmd.target, pieces: targets.length, attempts: 500, success: 2, broken: 0, reached: 1, left: targets.length - 1, stop: 'cap' }
        };
      }
      if (mode === 'backpack_partial_weight') {
        const oreStack = s.inventory.find(y => y.itemId === 2);
        const canDo = Math.min(targets.length, oreStack?.qty || 0);
        for (let i = 0; i < canDo; i++) targets[i].refine = cmd.target;
        if (oreStack) {
          oreStack.qty -= canDo;
          s.weight -= canDo;
          if (oreStack.qty <= 0) s.inventory.splice(s.inventory.indexOf(oreStack), 1);
        }
        const left = targets.length - canDo;
        return {
          ok: true,
          view: view(),
          refineTo: { target: cmd.target, pieces: targets.length, attempts: canDo, success: canDo, broken: 0, reached: canDo, left, stop: left > 0 ? 'material' : 'done' }
        };
      }
      for (const t of targets) t.refine = cmd.target;
      return {
        ok: true,
        view: view(),
        refineTo: { target: cmd.target, pieces: targets.length, attempts: targets.length * 2, success: targets.length * 2, broken: 0, reached: targets.length, left: 0, stop: 'done' }
      };
    }
    throw Error('unexpected cmd ' + cmd.type);
  };

  const opts = mode === 'conflict'
    ? { source: 'backpack', id: 10, min: 1, max: 1, target: 2, enriched: true }
    : mode === 'multi_spec'
      ? { source: 'backpack', id: 10, min: 0, max: 1, target: 2, enriched: true, includeCards: true }
      : mode === 'backpack_partial_weight'
        ? { source: 'backpack', id: 10, min: 0, max: 9, target: 2, enriched: true }
        : { source: mode === 'warehouse_merge' ? 'warehouse' : 'backpack', id: 10, min: 0, max: 1, target: 2, enriched: true };

  const op = ctx.supplyRun({ s, host: { isConnected: true } }, opts, m => statuses.push(m));
  if (mode === 'conflict' || mode === 'cap_stop_hidden') await assert.rejects(op);
  else await op;
  ctx.document.hidden = false;

  const refineCmds = commands.filter(c => c.type === 'refineTo');
  if (mode === 'warehouse_merge') {
    assert.equal(refineCmds.length, 1, '3 件同規格裝備（背包1+倉庫2）只送 1 次批量 refineTo');
    assert.equal(s.inventory.filter(x => x.itemId === 10 && x.refine === 2).length, 3);
  } else if (mode === 'cap_continue') {
    assert.equal(refineCmds.length, 2, '遇到 500 次上限後重算並續送第 2 批');
    assert.equal(s.inventory.filter(x => x.itemId === 10 && x.refine === 2).length, 2);
  } else if (mode === 'conflict') {
    assert.equal(commands.length, 0, '偵測範圍外同規格衝突時不得送出領倉或精煉');
  } else if (mode === 'multi_spec') {
    assert.equal(refineCmds.length, 2, '兩種插卡規格各送 1 次批量 refineTo');
    assert.equal(s.inventory.filter(x => x.itemId === 10 && x.refine === 2).length, 3);
  } else if (mode === 'cap_stop_hidden') {
    assert.equal(refineCmds.length, 1, '頁面隱藏後確認已送出批次結果並停止，不再續送第 2 批');
    assert.ok(statuses.some(m => /達標 1/.test(m)), '必須先記錄已送出批次的回傳結果');
  } else if (mode === 'backpack_partial_weight') {
    assert.equal(refineCmds.length, 2, '身上裝備負重逼近 90% 時應自動分兩批補料續煉完成');
    assert.equal(s.inventory.filter(x => x.itemId === 10 && x.refine === 2).length, 3);
  }
}

async function runSkillScenario(outcome) {
  const s = structuredClone(snap), wh = structuredClone(storage), commands = [];
  s.inventory.push({ uid: 90, itemId: 10, qty: 1 });
  const view = () => ({ characterId: 1, snapshot: s, commandRevision: commands.length });
  ctx.partyApiJson = async path => path === '/api/storage' ? { storage: wh } : view();
  ctx.partyCommand = async (_, cmd) => {
    commands.push(cmd.type);
    const x = s.inventory.find(y => y.uid === cmd.uid);
    if (outcome === 'hidden') ctx.document.hidden = true;
    else if (outcome === 'break') { s.inventory = s.inventory.filter(y => y !== x); s.character.sp -= 5; s.inventory[0].qty--; }
    else if (outcome !== 'unknown') x.refine = 1;
    return { view: view() };
  };
  const op = ctx.supplyRun({ s, host: { isConnected: true } }, { skill: true, uids: [90], target: 1, keepGoing: true }, () => {});
  if (['hidden', 'unknown'].includes(outcome)) await assert.rejects(op); else await op;
  ctx.document.hidden = false;
  assert.deepEqual(commands, ['refine']);
}

async function verifySmithQueue() {
  const s = structuredClone(snap), calls = [], messages = [];
  s.inventory[0].qty = 20;
  s.inventory.push({uid:'A',itemId:10,qty:1},{uid:'B',itemId:10,qty:1},{uid:2,itemId:2,qty:20});
  const view = () => ({ characterId:1, snapshot:structuredClone(s), commandRevision:calls.length });
  ctx.partyApiJson = async () => view();
  ctx.partyCommand = async (_, cmd) => {
    calls.push(cmd.uid);
    const item = s.inventory.find(x => x.uid === cmd.uid);
    const ore = ctx.refineSteps(pack, item.itemId)[item.refine || 0].material;
    s.inventory.find(x => x.itemId === ore).qty--;
    if (cmd.uid === 'A') s.inventory = s.inventory.filter(x => x !== item);
    else item.refine = (item.refine || 0) + 1;
    return {view:view()};
  };
  await ctx.supplyRun({s,host:{isConnected:true}}, {skill:true,uids:['A','B'],target:2,repeat:true,keepGoing:true}, msg => messages.push(msg));
  assert.deepEqual(calls,['A','B','B']);
  assert.match(messages.at(-1), /成功 2、損壞 1、達標 1/);
}

(async () => {
  for (const mode of ['warehouse_merge', 'cap_continue', 'conflict', 'multi_spec', 'cap_stop_hidden', 'backpack_partial_weight']) {
    await runBatchScenario(mode);
  }
  assert.match(ctx.supplyDiagnose(pack, { fees: { town: 1 }, items: [] }, ownedSingle, 10, 0, 1, 2, true, 'backpack', {}), /缺少「濃縮礦」/);
  assert.match(ctx.supplyDiagnose(pack, storage, { ...ownedSingle, weight: 89.5 }, 10, 0, 1, 2, true, 'backpack', {}), /負重已達 90%/);
  await verifySmithQueue();
  for (const outcome of ['ok', 'unknown', 'break', 'hidden']) {
    await runSkillScenario(outcome);
  }
  console.log('PASS 批量 scope=same、條件篩選、衝突阻擋、分組、500次續跑、停止確認與神工匠相容');
})().catch(e => { console.error(e); process.exitCode = 1; });
