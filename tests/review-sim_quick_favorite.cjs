const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const source = fs.readFileSync(process.argv[2], 'utf8');
async function check(modern) {
  const { window: w } = new JSDOM('<body><main><div><button title="背包、倉庫都只看 ★ 收藏的道具">★</button></div></main></body>', { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://ro-idle.app' });
  const d = w.document;
  Object.assign(w, { unsafeWindow: w, GM_getValue: (_, v) => v, GM_setValue() {}, GM_addValueChangeListener() {},
    ResizeObserver: class { observe() {} disconnect() {} }, IntersectionObserver: class { observe() {} disconnect() {} },
    fetch: async () => ({ ok: false, status: 503 }) });
  w.eval(source.replace(/\}\)\(\);\s*$/, 'window.refreshStars = refreshWarehouseFavorites;})();'));
  try {
    const root = { stateNode: {} }; root.stateNode.current = root;
    function fiber(el, props) { el.__reactFiber$demo = { stateNode: el, return: { memoizedProps: props, return: root } }; }
    const panel = d.querySelector('main');
    const stored = [{ sid: 12, itemId: 909 }, { sid: 13, itemId: 909 }];
    const guard = { fav: [] };
    fiber(panel.querySelector('button'), { view: { guard, stored } });
    panel.insertAdjacentHTML('beforeend', modern ? '<div role="group" aria-label="倉庫"></div><div role="region" aria-label="倉庫物品資訊"></div>' : '<fieldset><legend>倉庫</legend><ul></ul></fieldset>');
    let calls = 0;
    function renderControl(host, it) {
      host.querySelector('[data-native]')?.remove();
      const native = d.createElement('button');
      native.dataset.native = '';
      const sync = () => {
        const on = guard.fav.includes(it.itemId);
        native.textContent = on ? '★ 取消收藏' : '☆ 收藏';
        native.setAttribute('aria-pressed', String(on));
      };
      native.onclick = () => { calls++; guard.fav = guard.fav.length ? [] : [it.itemId]; sync(); };
      fiber(native, { st: it }); host.append(native); sync();
    }
    for (const it of stored) {
      const row = d.createElement(modern ? 'div' : 'li');
      panel.querySelector(modern ? '[role="group"]' : 'ul').append(row);
      const info = d.createElement('button');
      const expanded = modern ? 'aria-pressed' : 'aria-expanded';
      info.setAttribute('aria-label', '結晶 的物品資訊');
      info.setAttribute(expanded, 'false');
      fiber(info, modern ? { r: { key: it.sid, itemId: it.itemId }, onInfo() {} } : { it, onToggle() {} });
      info.onclick = () => {
        const wasOpen = info.getAttribute(expanded) === 'true';
        for (const other of panel.querySelectorAll('button[aria-label$="的物品資訊"]')) other.setAttribute(expanded,'false');
        panel.querySelector('[data-native]')?.remove();
        if (wasOpen) return;
        info.setAttribute(expanded, 'true');
        renderControl(modern ? panel.querySelector('[role="region"]') : row, it);
      };
      row.append(info);
    }
    w.refreshStars(); w.refreshStars();
    const buttons = [...panel.querySelectorAll('[data-roi-quick-favorite]')];
    assert.equal(buttons.length, 2);
    buttons[0].click(); buttons[0].click();
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(calls, 1); assert.deepEqual(buttons.map(b => b.textContent), ['★', '★']);
    const infos = [...panel.querySelectorAll('button[aria-label$="的物品資訊"]')];
    const attr = modern ? 'aria-pressed' : 'aria-expanded';
    assert.ok(infos.every(el => el.getAttribute(attr) === 'false'));
    assert.ok(!panel.querySelector('[data-roi-favorite-pending]'));
    infos[0].click();
    panel.querySelector('[data-native]').click(); w.refreshStars();
    assert.deepEqual(buttons.map(b => b.getAttribute('aria-pressed')), ['false', 'false']);
    buttons[1].click(); await new Promise(resolve => setTimeout(resolve, 10));
    buttons[1].click(); await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(calls, 4); assert.deepEqual(guard.fav, []);
    assert.equal(infos[0].getAttribute(attr),'true');
    assert.equal(infos[1].getAttribute(attr),'false');
    // React 切換物品時，取得原生按鈕到送出點擊之間可能重用同一塊詳情。
    buttons[1].click();
    const host = modern ? panel.querySelector('[role="region"]') : buttons[1].closest('li');
    renderControl(host, stored[0]);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(calls, 4);
    assert.deepEqual(guard.fav, []);
  } finally { w.dispatchEvent(new w.Event('pagehide')); w.close(); }
}
(async () => { await check(false); await check(true); console.log('PASS 倉庫兩版共用原生收藏，雙向同步、同種堆疊與連點保護'); })().catch(e => { console.error(e); process.exitCode = 1; });
