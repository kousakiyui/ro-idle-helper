const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');

const source = fs.readFileSync(process.argv[2], 'utf8');
const start = source.indexOf('  const tradeGroupSelector');
const end = source.indexOf('\n  }, true);', start) + '\n  }, true);'.length;
assert.ok(start >= 0 && end > start);
const { window } = new JSDOM('<body></body>', { pretendToBeVisual: true, runScripts: 'outside-only' });
const { document } = window;
window.eval(`
  let refineIdentityEpoch = 0;
  const positiveId = v => Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : null;
  const getReactFiber = row => row?.fiber;
  const readFiberForUi = read => read();
  const getCommittedProps = (el, matcher) => el.props.find(matcher);
  const isPlainRecord = value => !!value && Object.getPrototypeOf(value) === Object.prototype;
  const visible = el => el.isConnected && !el.closest('[hidden]');
  window.switchActor = () => { refineIdentityEpoch++; };
  ${source.slice(start, end)}
`);
const inputEvent = (box, modifier) => box.dispatchEvent(new window.MouseEvent('click', {
  button: 0, bubbles: true, cancelable: true, ...modifier
}));
const flush = () => new Promise(queueMicrotask);
function fixture(items, type, label = '背包', max, picked = {}) {
  const list = document.createElement('ul');
  list.setAttribute('aria-label', label);
  document.body.append(list);
  const boxes = items.map((item) => {
    const row = document.createElement('li');
    row.fiber = { key: String(item.key) };
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = Object.hasOwn(picked, item.key);
    box.disabled = item.disabled || false;
    box.setAttribute('aria-label', type === 'trade' ? '交易 同名物品' : '選擇 同名物品');
    row.append(box);
    list.append(row);
    return box;
  });
  let saves = 0;
  const onChange = (next) => {
    saves++;
    list.props[0].picked = next;
    items.forEach(({ key }, i) => { boxes[i].checked = Object.hasOwn(next, key); });
  };
  const nativePicked = new window.Object();
  Object.assign(nativePicked, picked);
  list.props = type === 'trade'
    ? [{ trade: { id: 514, status: 'open' }, snap: { inventory: items.map(({ key, itemId }) => ({ uid: key, itemId })) }, call() { throw Error('快選不可提交交易'); } }]
    : [{ label, max, items, picked: nativePicked, onChange }, { title: type === 'guild' ? '公會倉庫（5 / 100 格）' : '其他面板' }];
  return { list, boxes, get saves() { return saves; } };
}

(async () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({ key: i + 1, itemId: i === 1 ? 999 : 100, qty: 4 }));
  const trade = fixture(rows, 'trade');
  trade.boxes[2].disabled = true;
  inputEvent(trade.boxes[0], { ctrlKey: true });
  await flush();
  assert.equal(trade.boxes.filter(box => box.checked).length, 10);
  assert.equal(trade.boxes[1].checked, false);
  assert.equal(trade.boxes[2].checked, false);
  inputEvent(trade.boxes[0], { metaKey: true });
  await flush();
  assert.equal(trade.boxes.filter(box => box.checked).length, 0);
  console.log('PASS 交易 Ctrl／⌘ 按 itemId 批次勾選及取消，遵守 10 項與停用限制');

  const limited = fixture(rows, 'trade');
  limited.boxes[0].click();
  assert.equal(limited.boxes.filter(box => box.checked).length, 1);
  inputEvent(limited.boxes[3], { ctrlKey: true });
  limited.list.props[0].trade.id++;
  await flush();
  assert.equal(limited.boxes.filter(box => box.checked).length, 2);
  console.log('PASS 一般交易勾選維持單選，交易改變時取消後續批次操作');

  const guild = fixture(rows.slice(0, 5), 'guild', '公會倉庫', 3, { 2: 1, 4: 2 });
  inputEvent(guild.boxes[0], { metaKey: true });
  await flush();
  assert.equal(guild.saves, 1);
  assert.deepEqual({ ...guild.list.props[0].picked }, { 1: 4, 2: 1, 4: 2 });
  inputEvent(guild.boxes[0], { ctrlKey: true });
  await flush();
  assert.deepEqual({ ...guild.list.props[0].picked }, { 2: 1 });
  console.log('PASS 公會取出保留原有數量，依剩餘額度批次勾選，同 ID 可一次取消');

  const deposit = fixture(rows.slice(0, 4), 'guild');
  inputEvent(deposit.boxes[0], { ctrlKey: true });
  await flush();
  assert.deepEqual({ ...deposit.list.props[0].picked }, { 1: 4, 3: 4, 4: 4 });
  const unrelated = fixture(rows.slice(0, 4), 'other');
  inputEvent(unrelated.boxes[0], { ctrlKey: true });
  await flush();
  assert.equal(unrelated.saves, 0);
  inputEvent(deposit.boxes[0], { ctrlKey: true });
  window.switchActor();
  await flush();
  assert.equal(deposit.saves, 1);
  console.log('PASS 公會存入支援同類快選，其他「選擇」清單與切角後的操作各自隔離');
})().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => window.close());
