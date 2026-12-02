
  // Match by inventory item ID so this works with classic icons hidden and unidentified items.
  document.addEventListener('click', (event) => {
    const source = event.target;
    if (event.button !== 0 || !(event.ctrlKey || event.metaKey) || event.defaultPrevented
        || !(source instanceof HTMLInputElement) || source.disabled
        || !source.matches('input[type="checkbox"][aria-label^="放入 "]')) return;

    const field = source.closest('fieldset');
    const legend = clean(field?.querySelector(':scope > legend')?.textContent);
    if (!/^手推車(?:[ (]|$)/.test(legend)) return;
    const list = source.closest('ul');
    if (!list || !field.contains(list)) return;
    const selector = 'input[type="checkbox"][aria-label^="放入 "]';
    const snapshot = readFiberForUi(() => getCommittedProps(source, (props) => props.snap?.cart && Array.isArray(props.snap.inventory)))?.snap;
    if (!snapshot || snapshot.vend) return;

    const items = new Map(snapshot.inventory.map((item) => [String(item.uid), item.itemId]));
    const itemIdFor = (box) => items.get(getReactFiber(box.closest('li'))?.key);
    const itemId = itemIdFor(source);
    if (!itemId) return;
    const next = source.checked;
    const countSelected = () => list.querySelectorAll(selector + ':checked').length;
    if (next && countSelected() > 100) {
      event.preventDefault();
      return;
    }

    setTimeout(() => {
      if (event.defaultPrevented || !visible(list) || !list.contains(source) || source.disabled
          || source.checked !== next || itemIdFor(source) !== itemId) return;
      for (const box of list.querySelectorAll(selector)) {
        if (next && countSelected() >= 100) break;
        if (box === source || box.disabled || box.checked === next || !visible(box) || itemIdFor(box) !== itemId) continue;
        box.click();
      }
    }, 0);
  }, true);

  const tradeGroupSelector = 'input[type="checkbox"][aria-label^="交易 "]';
  const guildGroupSelector = 'input[type="checkbox"][aria-label^="選擇 "]';

  function nativeSelectionKey(box) {
    return positiveId(getReactFiber(box.closest('li'))?.key);
  }

  function nativeSelectionBoxes(list, selector) {
    return [...list.querySelectorAll(selector)].filter((box) => box.closest('ul') === list);
  }

  function readTradeSelection(list) {
    return readFiberForUi(() => getCommittedProps(list, (props) =>
      props.trade?.status === 'open' &&
      (positiveId(props.trade.id) || /^[\w-]{1,80}$/.test(typeof props.trade.id === 'string' ? props.trade.id : '')) &&
      Array.isArray(props.snap?.inventory) && typeof props.call === 'function'));
  }

  function readGuildSelection(list) {
    if (!['背包', '公會倉庫'].includes(list.getAttribute('aria-label'))) return null;
    const panel = readFiberForUi(() => getCommittedProps(list, (props) =>
      typeof props.title === 'string' && /^公會倉庫[（(]/.test(props.title)));
    if (!panel) return null;
    return readFiberForUi(() => getCommittedProps(list, (props) =>
      props.label === list.getAttribute('aria-label') && Array.isArray(props.items) &&
      isPlainRecord(props.picked) && typeof props.onChange === 'function'));
  }

  document.addEventListener('click', (event) => {
    const source = event.target;
    if (event.button !== 0 || !(event.ctrlKey || event.metaKey) || event.defaultPrevented ||
        !(source instanceof HTMLInputElement) || source.disabled) return;
    const trade = source.matches(tradeGroupSelector);
    if (!trade && !source.matches(guildGroupSelector)) return;
    const list = source.closest('ul');
    const key = nativeSelectionKey(source);
    if (!list || !key || !visible(list)) return;
    const next = source.checked;
    const epoch = refineIdentityEpoch;
    const stillCurrent = () => !document.hidden && epoch === refineIdentityEpoch &&
      visible(list) && list.contains(source) && nativeSelectionKey(source) === key;

    if (trade) {
      const initial = readTradeSelection(list);
      const itemId = initial?.snap.inventory.find((item) => item.uid === key)?.itemId;
      if (!positiveId(itemId) || initial.busy) return;
      const tradeId = initial.trade.id;
      queueMicrotask(() => {
        if (event.defaultPrevented || !stillCurrent() || source.checked !== next) return;
        const current = readTradeSelection(list);
        if (!current || current.busy || current.trade.id !== tradeId) return;
        const items = new Map(current.snap.inventory.map((item) => [item.uid, item.itemId]));
        if (items.get(key) !== itemId) return;
        const boxes = nativeSelectionBoxes(list, tradeGroupSelector);
        let room = 10 - boxes.filter((box) => box.checked).length;
        for (const box of boxes) {
          if (next && room <= 0) break;
          if (box === source || box.disabled || !visible(box) || box.checked === next ||
              items.get(nativeSelectionKey(box)) !== itemId) continue;
          box.click();
          if (next) room--;
        }
      });
      return;
    }

    const initial = readGuildSelection(list);
    const itemId = initial?.items.find((item) => item.key === key)?.itemId;
    if (!positiveId(itemId)) return;
    // Native guild checkboxes replace the whole draft. Commit one complete selection
    // so consecutive toggles cannot overwrite each other with an older render.
    event.preventDefault();
    event.stopImmediatePropagation();
    queueMicrotask(() => {
      if (!stillCurrent()) return;
      const current = readGuildSelection(list);
      if (!current || current.onChange !== initial.onChange ||
          current.items.find((item) => item.key === key)?.itemId !== itemId) return;
      const picked = { ...current.picked };
      const limit = current.max;
      if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 0)) return;
      let room = limit === undefined ? Infinity : limit - Object.keys(picked).length;
      const byKey = new Map(current.items.map((item) => [item.key, item]));
      const boxes = nativeSelectionBoxes(list, guildGroupSelector);
      // Give the clicked item the first available slot.
      for (const box of [source, ...boxes.filter((box) => box !== source)]) {
        const rowKey = nativeSelectionKey(box);
        const item = byKey.get(rowKey);
        if (box.disabled || !visible(box) || item?.itemId !== itemId || Object.hasOwn(picked, rowKey) === next) continue;
        if (!next) delete picked[rowKey];
        else if (room > 0 && Number.isSafeInteger(item.qty) && item.qty > 0) {
          picked[rowKey] = item.qty;
          room--;
        }
      }
      current.onChange(picked);
    });
  }, true);
