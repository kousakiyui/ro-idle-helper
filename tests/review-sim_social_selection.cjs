const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');

const source = fs.readFileSync(process.argv[2], 'utf8');
const { window: w } = new JSDOM('<body></body>', {
  url: 'https://ro-idle.app/', pretendToBeVisual: true, runScripts: 'outside-only'
});
const errors = [];
w.addEventListener('error', e => errors.push(e.message));
Object.assign(w, {
  unsafeWindow: w,
  ResizeObserver: class { observe() {} disconnect() {} },
  IntersectionObserver: class { observe() {} disconnect() {} },
  fetch: async () => ({ ok: false, status: 503 }),
  GM_getValue: (_, fallback) => fallback,
  GM_setValue() {}, GM_addValueChangeListener() {}, GM_notification() {}
});
w.eval(source);

async function checkSelection(title, verb, modifier) {
  const field = w.document.createElement('fieldset');
  field.innerHTML = '<legend></legend><ul></ul>';
  field.querySelector('legend').textContent = title;
  w.document.body.append(field);
  const list = field.querySelector('ul');
  for (let i = 0; i < 3; i++) {
    const li = w.document.createElement('li');
    li.innerHTML = '<img src="/client/item/909.png"><input type="checkbox">';
    li.lastChild.setAttribute('aria-label', verb + ' 測試物品');
    list.append(li);
  }
  const [first, same, different] = list.querySelectorAll('input');
  let clicks = 0;
  list.addEventListener('click', e => {
    clicks++;
    if (e.target === first && e[modifier]) same.checked = first.checked;
  });
  first.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true, [modifier]: true }));
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(clicks, 1);
  assert.deepEqual([first.checked, same.checked, different.checked], [true, true, false]);
  field.remove();
}
(async () => {
  for (const modifier of ['ctrlKey', 'metaKey']) {
    for (const [title, verb] of [['交易', '交易'], ['公會倉庫', '選擇'], ['倉庫', '取出'], ['手推車', '放入']]) {
      await checkSelection(title, verb, modifier);
    }
  }
  const field = w.document.createElement('fieldset');
  field.innerHTML = `<legend>倉庫</legend><ul><li><img src="/client/item/909.png">
    <input type="checkbox" aria-label="賣掉 杰勒比結晶">
    <button aria-label="杰勒比結晶的物品資訊">杰勒比結晶</button> ×30</li></ul>
    <button type="button" id="sale">直接賣掉 1 項</button>`;
  w.document.body.append(field);
  for (const el of [field, ...field.querySelectorAll('*')]) el.getClientRects = () => [{}];
  const sale = field.querySelector('#sale');
  const box = field.querySelector('input');
  let sales = 0;
  sale.addEventListener('click', () => sales++);
  box.checked = true;
  sale.click();
  assert.equal(sales, 1);
  assert.equal(field.querySelector('[data-roi-wh-sale-review]'), null);
  field.querySelector('[data-ro-lock]').click();
  box.checked = true;
  sale.click();
  assert.equal(sales, 1);
  assert.match(field.querySelector('[data-ro-wh-status]').textContent, /已上鎖|勾選|清單/);
  console.log('PASS 可售物品只送出一次原生操作，助手上鎖物品阻擋出售');
  assert.deepEqual(errors, []);
  console.log('PASS 四種清單的 Ctrl／⌘ 操作均只觸發一次原生點擊');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => { w.dispatchEvent(new w.Event('pagehide')); w.close(); });
