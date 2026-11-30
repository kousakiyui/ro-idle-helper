const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');

const source = fs.readFileSync(process.argv[2], 'utf8');
const runner = 'applyOwnMap: (target, send) => partyApplyTravelMap(me, target, send)';
assert.ok(source.includes(runner), '找不到 MVP 使用的移動流程');
const script = source.replace(runner, runner + ', limits: { stopWaitMs: 280, verifyMs: 180, minGapMs: 5, heartbeatMs: 12, retryMs: 15, catchupMs: 80 }')
  .replace(/\}\)\(\);\s*$/, 'page.roiTestTravel = { state, setActor(id) { state.activeCharId = id; } };\n})();');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const target = 'moc_pryd04';

// Live party records must override even newer history from a merged alternate character.
{
  const body = source.slice(source.indexOf('    function displayKills('), source.indexOf('    function refreshPreferences()'));
  const histories = {
    A: new Map([['古埃及王', 100], ['阿特羅斯@ra_fild02', 100]]),
    B: new Map([['古埃及王', 900], ['阿特羅斯@ra_fild02', 900], ['蜂后', 700]])
  };
  const display = new Function('state', 'savedKills', body + '; return displayKills;')(
    { mvpMergeRoster: true, chars: [{ name: 'A' }, { name: 'B' }] }, name => histories[name]);
  const data = display('A', new Map([['古埃及王', 500], ['阿特羅斯@ra_fild02', 500]]));
  assert.equal(data.kills.get('古埃及王'), 500);
  assert.equal(data.kills.get('阿特羅斯@ra_fild02'), 500);
  assert.equal(data.kills.get('蜂后'), 700);
  assert.equal(data.sources.has('古埃及王'), false);
  assert.equal(histories.B.get('古埃及王'), 900);
  console.log('PASS 即時隊伍紀錄優先於分身歷史快取，其他地圖歷史保留且來源不被改寫');
}
// recordMapSnapshot supports entry.mapId even when different from snap.mapId.
{
  const body = source.slice(source.indexOf('    function mapKey('), source.indexOf('    function bossTiming('));
  const saved = [];
  const live = new Map();
  const fn = new Function('schedules', 'mvpBossName', 'timestamp', 'savedKills', 'remember', body + '; return recordMapSnapshot;')(
    { 阿特羅斯: [['圖2', 'ra_fild02', 100, 10], ['圖3', 'ra_fild03', 100, 10]] },
    n => n.trim(),
    v => (typeof v === 'number' && v > 0 ? v : null),
    () => new Map(),
    (profile, key, at) => saved.push([profile, key, at])
  );
  fn('甲', { character: { name: '甲' }, mapId: 'ra_fild02', mvpLastKill: [{ name: '阿特羅斯', at: 123456, mapId: 'ra_fild03' }] }, live);
  assert.equal(live.get('阿特羅斯@ra_fild03'), 123456);
  assert.deepEqual(saved, [['甲', '阿特羅斯@ra_fild03', 123456]]);
  console.log('PASS recordMapSnapshot 支援 entry.mapId 與目前地圖不同時正確分圖紀錄');
}
// Unkilled MVP entry (at: null) is valid in rotation & server refresh, while malformed at is rejected.
{
  assert.ok(source.includes('!entry.noMvp && entry.at != null && !timestamp(entry.at)'), '應允許未擊殺的 at: null 條目');
  assert.ok(source.includes('live.set(boss, Math.max(live.get(boss) || 0, at))'), '伺服器快取不得覆蓋更新的即時擊殺時間');
  assert.ok(source.includes('refreshServerRecords(true)'), '手動重新整理應略過 15 秒節流');
  console.log('PASS MVP 伺服器紀錄容許未擊殺條目、不倒退即時時間、手動重整可立即更新');
}

function fixture(options) {
  const dom = new JSDOM('<!doctype html><body><div id="root"></div></body>', {
    url: 'https://ro-idle.app/', pretendToBeVisual: true, runScripts: 'outside-only'
  });
  const w = dom.window, d = w.document;
  const observers = new Set();
  w.MutationObserver = class extends w.MutationObserver {
    constructor(callback) { super(callback); observers.add(this); }
  };
  const errors = [];
  w.addEventListener('error', (event) => errors.push(event.message));
  w.Element.prototype.getClientRects = function () { return this.closest('[hidden]') ? [] : [{ width: 1, height: 1 }]; };
  const players = [
    { id: 1, name: '隊長', mapId: 'prt_fild01', running: true },
    { id: 2, name: '隊員甲', mapId: 'prt_fild01', running: true },
    { id: 3, name: '隊員乙', mapId: 'pay_fild01', running: false }
  ];
  if (options.arrived) for (const player of players) { player.mapId = target; player.running = true; }
  const foreignIds = new Set(options.onlySelf ? [2, 3] : options.foreign ? [3] : []);
  const vendors = new Set(options.vending ? [3] : []);
  for (const player of players) if (foreignIds.has(player.id) || vendors.has(player.id)) player.running = true;
  const own = () => players.filter(p => p.id !== 1 && !foreignIds.has(p.id))
    .map(p => ({ id: p.id, partyId: 19, vending: vendors.has(p.id) }));
  const canMove = (id) => !foreignIds.has(id) && !vendors.has(id);
  const sent = [], ids = new Set(), pending = new Map();
  let inFlight = 0, cutoff;
  const res = (status, body) => ({ ok: status < 400, status, text: async () => JSON.stringify(body), json: async () => body });
  Object.assign(w, {
    unsafeWindow: w, GM_getValue: (_, val) => val, GM_setValue() {}, GM_addValueChangeListener() {}, GM_notification() {},
    ResizeObserver: class { observe() {} disconnect() {} },
    IntersectionObserver: class { observe() {} unobserve() {} disconnect() {} }
  });
  const checks = [];
  let commandRevision = 4;
  let config = { lockMap: players[0].mapId, rarePickup: [9], autoStorage: { enabled: true, items: [2] } };
  let catchup = options.catchup ?? 0;
  w.fetch = async (url, init = {}) => {
    const path = new URL(String(url), w.location.href).pathname;
    if (path === '/api/characters') return res(200, { characters: players.filter(p => !foreignIds.has(p.id)) });
    if (path === '/api/characters/1/party') {
      for (const [id, deadline] of pending) {
        if (Date.now() >= deadline) {
          players.find(p => p.id === id).running = false;
          pending.delete(id);
        }
      }
      const members = players.filter(p => !(options.leftParty || options.foreignLeaves) || sent.length === 0 || p.id !== 3);
      return res(200, { party: { id: 19, members }, own: own() });
    }
    const match = path.match(/^\/api\/characters\/(\d+)(\/commands)?$/);
    if (!match) return res(404, {});
    const player = players.find(p => p.id === Number(match[1]));
    if (!match[2]) return res(200, { characterId: player.id, running: player.running, commandRevision, snapshot: { character: { name: player.name, zeny: 10 }, mapId: player.mapId, vend: false, config } });
    const { command, commandId, expectedCommandRevision } = JSON.parse(init.body);
    checks.push(canMove(player.id) && init.method === 'POST' && init.credentials === 'same-origin' && !ids.has(commandId));
    ids.add(commandId);
    inFlight++;
    checks.push(inFlight === 1);
    try {
      sent.push([player.id, command.type, command.mapId]);
      if (options.cancel && command.type === 'updateConfig') {
        const cancel = [...d.querySelectorAll('#roi-helper-mvp-panel button')].find(b => b.textContent === '取消同帳號移動');
        assert.ok(cancel && !cancel.hidden);
        cancel.click();
      }
      await pause(1);
      if (options.switchActor && sent.length === 1) w.roiTestTravel.setActor(2);
      if (command.type === 'stop') {
        pending.set(player.id, Date.now() + (player.id === 1 ? 16 : 35));
      }
      if (command.type === 'updateConfig') {
        checks.push(players.filter(p => canMove(p.id)).every(p => !p.running) && player.id === 1 && expectedCommandRevision === commandRevision);
        checks.push(JSON.stringify(command.config) === JSON.stringify({ ...config, lockMap: target }));
        if (options.applyIgnored) return res(200, { ok: true });
        config = command.config;
        commandRevision++;
      }
      if (command.type === 'selectMap') {
        checks.push(!player.running && config.lockMap === target && command.mapId === target);
        if (options.rateLimit && player.id === 2) {
          cutoff = sent.length;
          return res(429, { error: { code: 'RATE_LIMITED', message: '請求太頻繁' } });
        }
        if (!(options.ignored && player.id === 3)) player.mapId = command.mapId;
      }
      if (command.type === 'start') {
        checks.push(config.lockMap === target && (player.id === 1 || player.mapId === target));
        if (player.id === 2 && catchup-- > 0) {
          return res(409, { error: { code: 'BUSY_CATCHING_UP', message: '等待補算' } });
        }
        if (player.id === 1) player.mapId = config.lockMap;
        player.running = true;
        if (options.wrongAfterStart && player.id === 3) player.mapId = 'prt_fild01';
      }
      return res(200, { ok: true });
    } finally { inFlight--; }
  };
  if (options.rotation) {
    const fetch = w.fetch;
    w.fetch = async (url, init) => {
      const response = await fetch(url, init);
      if (!/\/api\/characters\/1\?/.test(String(url))) return response;
      const data = await response.json();
      Object.assign(data.snapshot, options.rotation(data.snapshot.mapId));
      return res(200, data);
    };
    w.navigator.locks = { request: async (_, opts, fn) => fn({}) };
  }
  w.eval(options.rotation ? script.replace('setTimeout(done, 10000)', 'setTimeout(done, 10)') : script);
  const state = w.roiTestTravel.state;
  state.activeCharId = 1;
  state.myCharIds = new w.Set(options.staleRoster ? [1] : [1, 2, 3]);
  d.querySelector('#roi-helper-mvp-open').click();
  const panel = d.querySelector('#roi-helper-mvp-panel');
  const button = panel.querySelector('button[title="同帳號前往 moc_pryd04"]');
  assert.ok(button, 'MVP 地圖按鈕不存在');
  const travel = panel.querySelector('section:has(button[hidden]) [role="status"]')?.parentElement;
  assert.ok(travel, 'MVP 移動狀態列不存在');
  return {
    panel, players, w,
    async clickAndWait() {
      button.click();
      button.click();
      const status = travel.querySelector('[role="status"]');
      for (let i = 0; i < 140 && !/^(同帳號隊員已抵達|同帳號移動未完成|無法移動同帳號隊員)/.test(status.textContent); i++) await pause(5);
      assert.match(status.textContent, /^(同帳號隊員已抵達|同帳號移動未完成|無法移動同帳號隊員)/);
      assert.ok(travel.querySelector('button').hidden, '流程結束後已收起取消按鈕');
      assert.deepEqual(errors, []);
      assert.ok(checks.every(Boolean), '請求順序、節流或目標不符');
      return { text: travel.textContent, sent, players, cutoff };
    },
    async close() {
      await pause(10);
      w.dispatchEvent(new w.Event('pagehide'));
      for (const observer of observers) observer.disconnect();
      w.close();
    }
  };
}

async function scenario(options, label, verify) {
  const sim = fixture(options);
  try { verify(await sim.clickAndWait()); console.log('PASS ' + label); }
  finally { await sim.close(); }
}
(async () => {
  let records = {}, reads = 0;
  const rotate = fixture({ rotation: () => { reads++; return records; } });
  try {
    const choices = [...rotate.panel.querySelectorAll('details label')];
    const targets = choices.filter(el => el.textContent.includes('阿特羅斯')).slice(0, 2);
    assert.equal(targets.length, 2);
    targets.forEach(el => { el.querySelector('input').checked = true; });
    rotate.panel.querySelector('details button').click();
    async function until(check) {
      for (let i = 0; i < 200 && !check(); i++) await pause(5);
      assert.ok(check());
    }
    await until(() => reads >= 2);
    assert.equal(rotate.players[0].mapId, 'prt_fild01');
    records = { mvpLastKill: [] };
    await until(() => rotate.panel.querySelector('details [role=status]').textContent.includes('等待確認擊殺'));
    assert.ok(rotate.players.every(p => p.mapId === 'ra_fild02'));
    await pause(35);
    assert.ok(rotate.players.every(p => p.mapId === 'ra_fild02'));
    records = { mvpLastKill: [{ name: '阿特羅斯', at: Date.now() }] };
    await until(() => rotate.players.every(p => p.mapId === 'ra_fild03' && p.running));
    await pause(35);
    const keys = Object.keys(rotate.w.localStorage);
    assert.ok(keys.some(k => k.endsWith('阿特羅斯@ra_fild02')));
    assert.ok(!keys.some(k => k.endsWith('阿特羅斯@ra_fild03')));
    rotate.panel.querySelector('details button').click();
    console.log('PASS 缺資料等待、未擊殺留圖、確認後全隊前往下一圖、同名 MVP 分圖計時');
  } finally { await rotate.close(); }
  await scenario({}, '點 MVP 地圖一次，三名隊員都停止、換圖並在指定地圖開始掛機', r => {
    assert.match(r.text, /同帳號隊員已抵達/);
    assert.deepEqual(r.sent.map(([id, type]) => id + ':' + type), [
      '1:stop', '2:stop', '1:updateConfig', '1:start', '2:selectMap', '2:start', '3:selectMap', '3:start'
    ]);
    assert.ok(r.players.every(p => p.mapId === target && p.running));
  });
  await scenario({ arrived: true }, '全隊已在指定圖掛機時只確認狀態，不重送任何指令', r => {
    assert.match(r.text, /同帳號隊員已抵達/);
    assert.equal(r.sent.length, 0);
  });
  await scenario({ cancel: true }, '送出套用後取消，停止後續指令', r => {
    assert.match(r.text, /同帳號移動未完成.*已取消/);
    assert.equal(r.sent.some(([, type]) => type === 'start'), false);
  });
  for (const [options, label] of [
    [{ foreign: true }, '混合隊伍只處理本帳號，外帳號不需停止也不收任何命令'],
    [{ foreign: true, foreignLeaves: true }, '外帳號中途離隊不影響本帳號換圖'],
    [{ vending: true }, '本帳號分身擺攤時跳過該角色，其他同帳號隊員照常完成'],
    [{ foreign: true, staleRoster: true }, '以伺服器 own 名單確認分身，舊快取不影響名單']
  ]) {
    await scenario(options, label, r => {
      assert.match(r.text, /同帳號隊員已抵達/);
      assert.ok(r.sent.length > 0 && r.sent.every(([id]) => id !== 3));
      assert.ok(r.players.slice(0, 2).every(p => p.mapId === target && p.running));
      assert.deepEqual(r.players[2], { id: 3, name: '隊員乙', mapId: 'pay_fild01', running: true });
    });
  }
  await scenario({ onlySelf: true }, '混隊若只有目前角色屬於本帳號，只移動此角色', r => {
    assert.match(r.text, /同帳號隊員已抵達/);
    assert.deepEqual(r.sent.map(([id, type]) => id + ':' + type), ['1:stop', '1:updateConfig', '1:start']);
    assert.ok(r.players.slice(1).every(p => p.mapId !== target && p.running));
  });
  await scenario({ ignored: true }, '換圖回成功但有隊員未抵達，該隊員不會開始掛機', r => {
    assert.match(r.text, /同帳號移動未完成.*等待確認抵達：隊員乙/);
    assert.equal(r.sent.some(([id, type]) => id === 3 && type === 'start'), false);
  });
  await scenario({ applyIgnored: true }, '套用掛機地圖未入帳，不送出任何啟動', r => {
    assert.match(r.text, /伺服器尚未確認套用掛機地圖/);
    assert.ok(r.sent.every(([, type]) => type === 'stop' || type === 'updateConfig'));
  });
  await scenario({ catchup: 2 }, '補算明確拒絕兩次後重試，最後三名都到目標圖掛機', r => {
    assert.match(r.text, /同帳號隊員已抵達/);
    assert.equal(r.sent.filter(([id, type]) => id === 2 && type === 'start').length, 3);
    assert.ok(r.players.every(p => p.mapId === target && p.running));
  });
  await scenario({ catchup: 100 }, '補算長時間未完成會停止並顯示卡住的隊員', r => {
    assert.match(r.text, /隊員甲：等待補算逾時/);
    assert.equal(r.sent.some(([id, type]) => id === 3 && type === 'start'), false);
  });
  await scenario({ wrongAfterStart: true }, '有隊員開始後回舊圖，逐人驗證不會報全隊完成', r => {
    assert.match(r.text, /同帳號移動未完成.*⚠️ 隊員乙：prt_fild01/);
  });
  await scenario({ rateLimit: true }, '換圖遭限流後不再送指令', r => {
    assert.match(r.text, /同帳號移動未完成.*請求太頻繁/);
    assert.equal(r.sent.length, r.cutoff);
  });
  await scenario({ switchActor: true }, '換角停止後續操作', r => {
    assert.match(r.text, /同帳號移動未完成.*角色已切換/);
    assert.equal(r.sent.length, 1);
  });
  await scenario({ leftParty: true }, '隊員離隊後不再換圖或重新開始', r => {
    assert.match(r.text, /同帳號移動未完成.*隊伍名單/);
    assert.ok(r.sent.every(([, type]) => type === 'stop'));
  });
})().catch(e => { console.error(e); process.exitCode = 1; });
