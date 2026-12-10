const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');

const source = fs.readFileSync(process.argv[2], 'utf8');
const read = (start, end) => source.slice(source.indexOf(start), source.indexOf(end));
const production = read('  function readMonsterRules(', '  const itemIds =')
  + read('  const lootSyncPanels = ', '  let bagMemo = null;');
const dom = new JSDOM('<div role="tablist" aria-label="OpenKore 設定檔"></div><div><select aria-label="怪物控制：加入怪物"></select></div>', { pretendToBeVisual: true });
const { document } = dom.window;
const original = [
  { monsterId: 30, action: 'priority', minHp: 75, siegeWeight: 2 },
  { monsterId: 10, action: 'lure', escape: 'sight', minSp: 20 }
];
const initial = {
  lockMap: 'a',
  monsterRules: original,
  targets: { blacklist: [40], whitelist: [99] },
  escape: { dangerMonsters: [50], danger: 'teleport' }
};
const changes = [];
const props = {
  draft: initial,
  mapMonsters: [10, 50, 60, { id: '60' }, 70],
  update(patch) {
    changes.push(patch);
    this.draft = { ...this.draft, ...patch };
  }
};
const host = document.querySelector('select').parentElement;
let characterId = 1;
const settings = new Map();
const positiveId = (value) => /^[1-9]\d*$/.test(String(value)) ? Number(value) : null;
const env = {
  document,
  element(tag, text = '') { const el = document.createElement(tag); el.textContent = text; return el; },
  getCommittedProps(node, match) {
    if (!node?.isConnected) return null;
    const editor = { characterId, snap: { character: { name: '角色' } } };
    const shelf = { children: [{ props: { title: '怪物控制', children: [{ props }, { props: { draft: props.draft, part: 'monsters' } }] } }] };
    const ancestors = node.matches('[role="tablist"]') ? [shelf, editor] : [props, editor];
    return ancestors.find(match) || null;
  },
  getReactFiber: el => el.testFiber,
  positiveId,
  snapshotCharacterId: (snapshot) => positiveId(snapshot?.character?.id),
  plainObject: (value) => !!value && typeof value === 'object',
  validateCategoryProfiles: (value) => value,
  GM_getValue: (_key, fallback) => fallback,
  readValidatedSetting: (key, validate, fallback) => settings.has(key) ? validate(settings.get(key)) : fallback,
  GM_setValue: (key, value) => settings.set(key, value),
  FiberTraversalTimeout: class extends Error {},
  log: (_scope, error) => { throw error; }
};
const mount = new Function(...Object.keys(env), production + 'return mountSettingsTools;')(...Object.values(env));
const message = () => document.querySelector('[data-roi-mon-status]').textContent;
const mode = () => document.querySelector('[data-roi-mon-mode]');
const choose = (value) => {
  assert.equal(mode().disabled, false);
  mode().value = value;
  mode().dispatchEvent(new dom.window.Event('change'));
};

function check(label, run) {
  run();
  console.log('PASS ' + label);
}

try {
  const override = document.createElement('div');
  override.setAttribute('aria-label', '依地圖另外設定 1');
  override.innerHTML = '<select aria-label="怪物控制：加入怪物"></select>';
  document.body.prepend(override);
  mount();
  assert.equal(override.querySelector('[data-roi-mon-mode]'), null);
  check('編輯器有角色 ID 但快照無 ID 時仍可選模式，預設關閉', () => {
    assert.equal(mode().value, 'off');
    assert.equal(mode().disabled, false);
    assert.deepEqual([...mode().options].map((option) => option.value), ['off', 'add', 'replace']);
    assert.ok(!document.querySelector('[data-roi-mon-auto]'));
    assert.equal(changes.length, 0);
  });
  check('只改本圖攻擊，保留外圖、逃生、門檻與原始草稿', () => {
    const apply = [...host.querySelectorAll('button')].find(b => b.textContent === '套用到本圖草稿');
    props.draft.lockMap = 'b';
    apply.click();
    assert.equal(changes.length, 0);
    props.draft.lockMap = 'a';
    apply.click();
    assert.deepEqual(props.draft.monsterRules[0], original[0]);
    assert.deepEqual(props.draft.monsterRules[1], {...original[1], action:'defend'});
    assert.deepEqual(props.draft.monsterRules[2], {monsterId:50, action:'defend', escape:'sight'});
    assert.deepEqual(props.draft.targets, initial.targets);
    assert.equal(original[1].action, 'lure');
    apply.click();
    assert.equal(changes.length, 1);
    props.draft = initial;
    changes.length = 0;
  });
  check('關閉同步時會依設定地圖標示名稱，保留個別控制與草稿', () => {
    const table = document.createElement('table');
    table.className = 'mc-table';
    table.innerHTML = '<tbody>' + [10, 30].map(() => '<tr><td class="mc-name">同名怪 Lv10</td><td><select><option>優先打</option></select></td></tr>').join('') + '</tbody>';
    host.prepend(table);
    const [first, second] = table.rows;
    first.testFiber = { key: '10' }; second.testFiber = { key: '30' };
    const individual = first.querySelector('select');
    const marked = row => row.cells[0].hasAttribute('data-roi-local-monster');
    const previous = props.mapMonsters;
    mount();
    assert.ok(marked(first) && !marked(second));
    table.tBodies[0].prepend(second);
    props.mapMonsters = [{ monsterId: 30 }];
    mount();
    assert.ok(!marked(first) && marked(second));
    props.mapMonsters = undefined;
    mount();
    assert.ok(!marked(first) && !marked(second));
    assert.equal(first.querySelector('select'), individual);
    assert.equal(individual.value, '優先打');
    assert.equal(changes.length, 0);
    props.mapMonsters = previous;
    table.remove();
  });
  check('新版怪物控制按立即補齊可讀取目標地圖，同步關閉時亦可手動更新', () => {
    const button = [...host.querySelectorAll('button')].find(el => el.textContent === '立即補齊本圖怪物');
    button.click();
    assert.match(message(), /新增 2 隻/);
    assert.deepEqual(props.draft.monsterRules.slice(-2).map(row => row.monsterId), [60, 70]);
    props.draft = initial;
    changes.length = 0;
  });
  check('新增模式只追加缺少的本圖怪物，保留異圖、條件和舊版規則', () => {
    choose('add');
    assert.equal(changes.length, 1);
    assert.equal(settings.get('roi-monster-auto-map-v1:1'), 'add');
    assert.deepEqual(props.draft.monsterRules, [
      ...original,
      { monsterId: 40, action: 'defend' },
      { monsterId: 50, action: 'attack', escape: 'sight' },
      { monsterId: 60, action: 'attack' },
      { monsterId: 70, action: 'attack' }
    ]);
    assert.deepEqual(props.draft.targets, { blacklist: [], whitelist: [99] });
    assert.deepEqual(props.draft.escape, { dangerMonsters: [], danger: 'teleport' });
    mount();
    assert.equal(changes.length, 1);
  });
  check('只留本圖模式會移除外圖怪物，即使本圖已全部設定也會處理', () => {
    choose('replace');
    assert.equal(changes.length, 2);
    assert.deepEqual(props.draft.monsterRules, [
      original[1], { monsterId: 50, action: 'attack', escape: 'sight' },
      { monsterId: 60, action: 'attack' }, { monsterId: 70, action: 'attack' }
    ]);
    assert.match(message(), /移除 2 隻非本圖怪物/);
    assert.equal(settings.get('roi-monster-auto-map-v1:1'), 'replace');
  });
  check('OpenKore 切到其他頁後仍能換圖，使用新圖清單並保留重疊規則', () => {
    host.remove();
    props.draft.lockMap = 'b';
    props.mapMonsters = [10, 80];
    mount();
    mount();
    assert.equal(changes.length, 3);
    assert.deepEqual(props.draft.monsterRules, [original[1], { monsterId: 80, action: 'attack' }]);
    const replacementHost = document.body.appendChild(document.createElement('div'));
    replacementHost.innerHTML = '<select aria-label="怪物控制：加入怪物"></select>';
    mount();
    assert.equal(mode().value, 'replace');
    assert.equal(document.querySelectorAll('[data-roi-mon-mode]').length, 1);
    assert.equal(changes.length, 3);
  });
  check('地圖清單為空、無法確認或超過上限時維持原草稿', () => {
    props.draft.lockMap = 'c';
    props.mapMonsters = [80, null];
    mount();
    assert.match(message(), /無法確認本圖怪物清單/);
    props.mapMonsters = [];
    mount();
    assert.match(message(), /目前地圖沒有可同步的怪物/);
    props.draft.lockMap = 'd';
    props.mapMonsters = Array.from({ length: 201 }, (_, i) => 1000 + i);
    mount();
    assert.match(message(), /200 隻上限/);
    assert.equal(changes.length, 3);
  });
  check('切到其他角色載入該角色選項，舊版開關自動沿用新增模式', () => {
    characterId = 2;
    props.draft = { ...initial };
    props.mapMonsters = [10, 80];
    mount();
    assert.equal(mode().value, 'off');
    assert.equal(changes.length, 3);
    settings.set('roi-monster-auto-map-v1:3', true);
    characterId = 3;
    mount();
    assert.equal(mode().value, 'add');
    assert.equal(changes.length, 4);
    assert.deepEqual(props.draft.monsterRules.map((rule) => rule.monsterId), [30, 10, 40, 50, 80]);
  });
  check('同圖手動補齊只新增缺項、重按不重寫，自動模式保持原選擇', () => {
    for (const value of ['off', 'replace']) {
      choose(value);
      props.draft.monsterRules = [original[0], original[1]];
      const count = changes.length;
      const button = [...document.querySelectorAll('button')].find(b => b.textContent === '立即補齊本圖怪物');
      button.click();
      button.click();
      assert.equal(changes.length, count + 1);
      assert.deepEqual(props.draft.monsterRules, [original[0], original[1], { monsterId: 80, action: 'attack' }]);
      assert.equal(settings.get('roi-monster-auto-map-v1:3'), value);
      assert.equal(mode().value, value);
    }
  });
  check('八種批次按鈕獨立套用動作與逃生，保留順序及其他條件', () => {
    const toolbar = document.querySelector('[data-roi-mon-modes]');
    assert.equal(document.querySelectorAll('[data-roi-mon-modes]').length, 1);
    const buttons = [...toolbar.querySelectorAll('[role=group] button')];
    assert.equal(buttons.length, 8);
    props.draft = initial;
    for (const [index, action] of ['attack', 'priority', 'defend', 'lure'].entries()) {
      buttons[index].click();
      assert.ok(props.draft.monsterRules.every(rule => rule.action === action));
      assert.deepEqual(props.draft.monsterRules.map(rule => rule.monsterId), [30, 10, 40, 50]);
      assert.equal(props.draft.monsterRules[0].minHp, 75);
      assert.equal(props.draft.monsterRules[1].escape, 'sight');
      assert.equal(props.draft.monsterRules[3].escape, 'sight');
    }
    for (const [index, escape] of [undefined, 'sight', 'attacked', 'afterTarget'].entries()) {
      buttons[index + 4].click();
      assert.ok(props.draft.monsterRules.every(rule => rule.escape === escape && rule.action === 'lure'));
      assert.equal(props.draft.monsterRules[1].minSp, 20);
      assert.deepEqual(props.draft.targets.whitelist, [99]);
      assert.equal(props.draft.escape.danger, 'teleport');
    }
    const count = changes.length;
    buttons[7].click();
    assert.equal(changes.length, count);
    props.draft = { ...props.draft, monsterRules: [] };
    buttons[0].click();
    assert.equal(changes.length, count);
    assert.match(toolbar.querySelector('[role="status"]').textContent, /請先加入怪物/);
  });
} finally {
  dom.window.close();
}
