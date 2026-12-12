const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const src = require('node:fs').readFileSync(process.argv[2], 'utf8');
const dom = new JSDOM('<body><main id="root"></main></body>', {
  url: 'https://ro-idle.app/', runScripts: 'outside-only', pretendToBeVisual: true
});
const w = dom.window, d = w.document, root = d.querySelector('main');
const observers = [], Base = w.MutationObserver;
let hidden = false;
Object.defineProperty(d, 'hidden', { get: () => hidden });
d.hasFocus = () => false;
Object.assign(w, {
  unsafeWindow: w, GM_getValue: (_, fallback) => fallback, GM_setValue() {}, GM_notification() {}, GM_addValueChangeListener() {},
  MutationObserver: class extends Base { constructor(fn) { super(fn); observers.push(this); } },
  ResizeObserver: class { observe() {} disconnect() {} }, IntersectionObserver: class { observe() {} disconnect() {} unobserve() {} },
  fetch: async () => ({ ok: false, status: 503, text: async () => '', json: async () => ({}) })
});
try {
  w.eval(src.replace(/\}\)\(\);\s*$/, `
    const hits = { rare: 0, bag: 0, items: 0 };
    refreshRareHelper = () => hits.rare++;
    mountSupplyControls = () => hits.bag++;
    annotateAllRefinedEquipment = () => hits.items++;
    window.test = { state, hits, fastSelectRare, getRareContext, routerDelay, TIMING, queueLogLine,
      busy(on) { equipBusy = on; },
      route(el) { pendingAreas.add(routeArea(el, true)); flushRouterChanges(); }
    };
  })();`));
  const a = w.test, t = a.TIMING;
  assert.equal(a.state.smartPower, true);
  assert.ok(d.querySelector('[data-ro-pref="smartPower"]'));
  assert.equal(a.routerDelay(), t.idleRouter);
  a.state.smartPower = false;
  assert.equal(a.routerDelay(), t.visibleRouter);
  a.state.smartPower = true;
  d.dispatchEvent(new w.Event('pointerdown'));
  assert.equal(a.routerDelay(), t.activeRouter);
  root.innerHTML = '<fieldset><legend>背包</legend><span></span></fieldset>';
  const span = root.querySelector('span');
  a.route(span);
  assert.equal(a.hits.bag, 1);
  assert.equal(a.hits.rare, 0);
  hidden = true;
  a.route(span);
  assert.equal(a.hits.bag, 1);
  assert.equal(a.routerDelay(), t.hiddenRouter);
  span.textContent = '稀有! 波利卡片!';
  a.queueLogLine(span);
  assert.ok(a.state.rares[0].includes('波利卡片'));
  a.busy(true);
  assert.equal(a.routerDelay(), t.activeRouter);
  a.route(span);
  assert.equal(a.hits.bag, 2);
  a.busy(false);
  hidden = false;
  d.dispatchEvent(new w.Event('visibilitychange'));
  assert.equal(a.hits.bag, 3);
  assert.equal(a.hits.rare, 2);
  console.log('PASS 智慧節能開關、局部刷新、背景警報、執行中全速與前景補刷新');

  const tree = { stateNode: {}, get child() { throw Error('不應全樹搜尋'); } };
  tree.stateNode.current = tree;
  const parent = { return: tree, memoizedProps: { draft: {}, update() {}, monsterIds: [1] } };
  root.__reactFiber$test = { stateNode: root, return: parent };
  assert.equal(a.getRareContext(root).p, parent.memoizedProps);
  parent.memoizedProps = { ...parent.memoizedProps, monsterIds: [2] };
  assert.equal(a.getRareContext(root).p.monsterIds[0], 2);
  console.log('PASS 稀有掉落使用當前 Fiber 上層，草稿更新不讀舊值');

  const label = '<label><input type="checkbox">物品</label>';
  root.innerHTML = label.repeat(650) + '<div>不在這張地圖：</div>' + label.repeat(650);
  const boxes = [...root.querySelectorAll('input')];
  for (const box of boxes.slice(650)) {
    box.checked = true;
    box.onclick = () => box.parentElement.remove();
  }
  let scans = 0;
  const query = root.querySelectorAll.bind(root);
  root.querySelectorAll = selector => { if (selector.includes('checkbox')) scans++; return query(selector); };
  assert.equal(a.fastSelectRare(root, 'sync', true), true);
  assert.equal(query('input:checked').length, 650);
  assert.equal(scans, 2);
  console.log('PASS 1300 項同步、取消即移除，完整勾選掃描 2 次');
  root.innerHTML = label.repeat(3);
  root.querySelector('input').onclick = () => root.lastElementChild.outerHTML = label;
  assert.equal(a.fastSelectRare(root, 'sync', true), true);
  assert.equal(query('input:checked').length, 3);
  root.innerHTML = label.repeat(2);
  root.querySelector('input').onclick = () => a.state.activeCharId = 123;
  assert.equal(a.fastSelectRare(root, 'sync', true), false);
  assert.equal(query('input:checked').length, 1);
  console.log('PASS 重繪後重新掃描、切角立即停止');
} finally {
  observers.forEach(o => o.disconnect());
  w.close();
}
