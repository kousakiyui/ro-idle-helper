const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const source = fs.readFileSync(process.argv[2], 'utf8');
const dom = new JSDOM('<body></body>', { url: 'https://ro-idle.app', runScripts: 'outside-only', pretendToBeVisual: true });
const w = dom.window, d = w.document;
const requests = [];
Object.assign(w, {
  unsafeWindow: w,
  fetch: async url => { requests.push(String(url)); return { ok: false, status: 503 }; },
  GM_getValue: (key, def) => key === "ro_lean_prefs_v091" ? {marketAutoScan:false} : def, GM_setValue() {}, GM_addValueChangeListener() {},
  ResizeObserver: class { observe() {} disconnect() {} },
  IntersectionObserver: class { observe() {} disconnect() {} }
});
w.eval(source.replace(/\}\)\(\);\s*$/, 'window.api = {syncMktMount, refreshWarehouseBoxOpener, runWarehouseBoxOpener};})();'));
function attachFiber(el, props, result) {
  const root = { stateNode: {} };
  root.stateNode.current = root;
  const component = { memoizedProps: props, memoizedState: { memoizedState: result }, return: root };
  el.__reactFiber$test = { stateNode: el, return: component };
  return component;
}
async function run() {
  const field = d.createElement('fieldset');
  field.innerHTML = '<legend>搜尋所有城鎮的攤位</legend><form><input><button>搜尋</button></form>';
  d.body.append(field);
  const item = { itemId: 1101, name: '短劍', qty: 1, price: 100, cartUid: 1 };
  const offers = (...items) => ({ params: { q: '劍' }, shops: [{ vendorId: 7, items }] });
  const component = attachFiber(field, { snap: {}, onBuy() {} }, offers(item, { ...item, price: 200, cartUid: 2 }, { ...item, price: 300, cartUid: 3, forged: { element: 'fire' } }));
  w.api.syncMktMount();
  if (d.querySelector('[data-roi-market-browser]').hidden) field.querySelector('[data-roi-browse-switch]').lastChild.click();
  const rows = () => [...d.querySelectorAll('.roi-mkt-row')];
  assert.equal(rows().length, 2);
  assert.match(rows()[0].textContent, /100 Z/);
  assert.match(rows()[1].textContent, /300 Z/);
  const firstRow = rows()[0];
  d.querySelector('#roi-mkt-q').dispatchEvent(new w.Event('input'));
  assert.equal(rows()[0], firstRow, '相同商品保留現有列');
  rows()[0].querySelector('[data-act="fav"]').click();
  assert.equal(rows()[0].querySelector('[data-act="fav"]').textContent, '★');
  component.memoizedState.memoizedState = offers(item, { ...item, itemId: 909, name: '結晶', price: 1, cartUid: 4 });
  w.api.syncMktMount();
  assert.match(rows()[0].textContent, /短劍/);
  d.querySelector('#roi-mkt-favorites').click();
  assert.equal(rows().length, 1);
  component.memoizedState.memoizedState = offers();
  w.api.syncMktMount();
  assert.equal(rows().length, 0);
  assert.equal(requests.some(url => url.includes('/api/vending')), false);
  console.log('PASS 官方搜尋換頁、空結果、同規格最低價、鍛造差異及收藏優先，無助手查價請求');

  d.querySelector('#roi-mkt-favorites').click();
  const category = id => d.querySelector('#roi-mkt-tabs [data-cid="' + id + '"]').click();
  const set = (id, value, event = 'change') => {
    const el = d.getElementById(id);
    el.value = value;
    el.dispatchEvent(new w.Event(event, { bubbles: true }));
  };
  const card = { ...item, itemId: 4001, name: '波利卡片', cartUid: 3 };
  const shield = { ...item, itemId: 2101, name: '圓盾', cartUid: 4 };
  const dagger = { ...item, itemId: 1201, name: '短刀', cartUid: 5, cards: [4001], price: 300 };
  component.memoizedState.memoizedState = offers(item, shield, dagger, card);
  w.api.syncMktMount();
  category('weapon');
  set('roi-mkt-sub', 'dagger');
  set('roi-mkt-q', '波利', 'input');
  assert.equal(rows().length, 1);
  assert.match(rows()[0].textContent, /短刀/);
  d.querySelector('#roi-mkt-favorites').click();
  assert.equal(rows().length, 0);
  d.querySelector('#roi-mkt-favorites').click();
  set('roi-mkt-q', '', 'input');
  category('armor');
  assert.equal(d.querySelector('#roi-mkt-sub').value, 'all');
  set('roi-mkt-sub', 'shield');
  assert.equal(rows().length, 1);
  assert.match(rows()[0].textContent, /圓盾/);
  category('all');
  set('roi-mkt-sort', 'desc');
  assert.match(rows()[0].textContent, /短劍/); // 收藏置頂
  assert.match(rows()[1].textContent, /短刀/); // 剩餘掛牌按價高至低
  assert.equal(requests.some(url => url.includes('/api/vending')), false);
  console.log('PASS 分區與細分類、插卡搜尋、收藏交集、價格排序及切換分類重設');

  if (d.querySelector('.roi-market-help')) {
    assert.equal(d.querySelector('[data-roi-market-browser]').previousElementSibling, field);
    const nativeMode = d.querySelector('[data-roi-browse-switch] button:last-child');
    nativeMode.click();
    w.api.syncMktMount();
    assert.equal(d.querySelector('[data-roi-market-browser]').hidden,true);
    d.querySelector('[data-roi-browse-switch] button:first-child').click();
    const form = field.querySelector('form');
    w.HTMLElement.prototype.scrollIntoView = () => {};
    form.addEventListener('submit',event=>{
      event.preventDefault();
      component.memoizedState.memoizedState = {...offers(dagger),params:{q:form.querySelector('input').value}};
      w.api.syncMktMount();
    });
    const before = rows().map(row=>row.dataset.rkey);
    rows()[1].querySelector('[data-act=find]').click();
    await new Promise(resolve=>w.setTimeout(resolve,100));
    assert.equal(form.querySelector('input').value,'短刀');
    assert.deepEqual(rows().map(row=>row.dataset.rkey),before);
    assert.equal(d.querySelector('[data-roi-market-browser]').hidden,false);
    assert.equal(form.nextElementSibling.textContent,'返回分類繼續逛');
    form.nextElementSibling.click();
    assert.equal(d.activeElement,rows()[1].querySelector('[data-act=find]'));
    assert.equal(d.querySelector('#roi-mkt-sort').value,'desc');
    nativeMode.click();
    field.remove();
    w.api.syncMktMount();
    d.body.append(field);
    w.api.syncMktMount();
    assert.equal(d.querySelector('[data-roi-market-browser]').hidden,false);
    console.log('PASS 預設分類、原生切換、單品查價後回到原列、重進攤位預設分類');
  }

  const native = d.createElement('button');
  native.className = 'xp-btn small'; native.textContent = '開箱…（一次開多個）'; d.body.append(native);
  const props = { itemId: 644, where: { sid: 11 }, have: 100 };
  attachFiber(native, props);
  const enhanced = () => d.querySelector('[data-roi-wh-open-box]');
  w.api.refreshWarehouseBoxOpener();
  assert.equal(enhanced(), null);
  props.have++;
  w.api.refreshWarehouseBoxOpener(); w.api.refreshWarehouseBoxOpener();
  assert.equal(d.querySelectorAll('[data-roi-wh-open-box]').length, 1);
  native.disabled = true;
  w.api.refreshWarehouseBoxOpener();
  assert.equal(enhanced().disabled, true);
  props.have--;
  w.api.refreshWarehouseBoxOpener();
  assert.equal(enhanced(), null);

  let stock = 101, rev = 0;
  const inventory = [{ uid: 5, itemId: 644, qty: 3 }, { uid: 9, itemId: 909, qty: 7 }];
  const snapshot = () => ({ inventory: structuredClone(inventory), character: { zeny: 100 }, mapId: 'town', weight: 0, derived: { weightMax: 1000 }, equipment: {} });
  const batches = [];
  const result = await w.api.runWarehouseBoxOpener({
    itemId: 644, characterId: 1, storageSid: 11, targetCount: 101, wait: async () => {},
    pack: { items: new Map([[644, { weight: 0 }]]) },
    apiJson: async url => url === '/api/storage'
      ? { storage: { fees: w.JSON.parse('{"town":0}'), items: [{ sid: 1, itemId: 644, qty: 999 }, { sid: 11, itemId: 644, qty: stock }] } }
      : { characterId: 1, snapshot: snapshot(), commandRevision: rev },
    sendCommand: async (_, cmd, revision) => {
      assert.equal(revision, rev);
      if (cmd.type === 'storageWithdraw') {
        assert.equal(cmd.items.length, 1);
        assert.equal(cmd.items[0].sid, 11);
        const qty = cmd.items[0].qty;
        stock -= qty; inventory[0].qty += qty; batches.push(qty);
      } else if (cmd.type === 'useItem') {
        assert.equal(cmd.uid, 5); inventory[0].qty--; inventory[1].qty++;
      } else {
        assert.equal(cmd.type, 'storageDeposit');
        assert.equal(cmd.items.length, 1); assert.equal(cmd.items[0].uid, 9);
        inventory[1].qty -= cmd.items[0].qty;
      }
      return { view: { commandRevision: ++rev, snapshot: snapshot() } };
    }
  });
  assert.deepEqual(batches, [20, 20, 20, 20, 20, 1]);
  assert.equal(result.opened, 101); assert.equal(result.deposited, 101);
  assert.deepEqual(inventory.map(item => item.qty), [3, 7]);
  console.log('PASS 原生 100 個與助手 101 個分界、停用狀態、指定堆疊、分批與原背包數量保留');
}
run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => { w.dispatchEvent(new w.Event('pagehide')); w.close(); });
