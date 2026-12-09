  // Read the currently mounted recipes so character skills and native limits stay authoritative.
  function mountCraftPlanner(field, arrows) {
    if (field.querySelector('[data-roi-craft-planner]')) return;
    const panel = document.createElement('details');
    panel.dataset.roiCraftPlanner = '';
    const summary = element('summary', '製作規劃');
    const search = document.createElement('input');
    search.placeholder = '找材料或成品';
    search.setAttribute('aria-label', '搜尋製作配方');
    const choices = document.createElement('select');
    choices.setAttribute('aria-label', '選擇製作配方');
    const amount = document.createElement('input');
    amount.type = 'number';
    amount.min = '1';
    amount.value = '1';
    const label = element('label', arrows ? '預計新增箭矢 ' : '預計嘗試次數 ');
    label.append(amount);
    const unit = document.createElement('select');
    unit.setAttribute('aria-label', '箭矢目標單位');
    if (arrows) {
      unit.append(new Option('支', '1'), new Option('組（每組 500 支）', '500'));
      label.append(unit);
    }
    const status = element('p', '');
    status.setAttribute('role', 'status');
    const apply = element('button', '填入遊戲製作欄');
    apply.type = 'button';
    const recipes = () => {
      const options = [];
      for (const row of field.querySelectorAll('ul > li')) {
        const name = row.querySelector('b')?.textContent.trim();
        const description = row.querySelector('span.flex-1')?.textContent || '';
        if (!name) continue;
        const outputs = arrows ? [...(description.split('→')[1] || '').matchAll(/(?:^|、)\s*([^、]+?)\s*×\s*(\d+)/g)] : [];
        const add = (product, yieldCount) => {
          const text = arrows ? name + ' → ' + product : name;
          if (yieldCount > 0 && text.includes(search.value.trim())) options.push({text, row, yieldCount, name, product});
        };
        if (arrows) outputs.forEach(match => add(match[1].trim(), Number(match[2])));
        else add(name, 1);
      }
      return options;
    };
    const refresh = () => {
      const previous = choices.value;
      choices.replaceChildren(...recipes().map(item => new Option(item.text, item.text)));
      if ([...choices.options].some(option => option.value === previous)) choices.value = previous;
      status.textContent = choices.length ? '' : '目前沒有符合的製作配方。';
    };
    panel.ontoggle = () => { if (panel.open) refresh(); };
    search.oninput = refresh;
    apply.onclick = () => {
      const matches = recipes().filter(item => item.text === choices.value);
      if (matches.length !== 1) { refresh(); status.textContent = '請重新選擇目前的配方。'; return; }
      const {row, yieldCount} = matches[0];
      const goal = amount.valueAsNumber * (arrows ? Number(unit.value) : 1);
      if (!Number.isSafeInteger(amount.valueAsNumber) || !Number.isSafeInteger(goal) || goal < 1) { status.textContent = '請輸入正整數。'; return; }
      const count = Math.ceil(goal / yieldCount);
      const inputs = [...row.querySelectorAll('input[type="number"][aria-label]')];
      const target = inputs.find(input => !input.disabled && /批次(?:數量|次數)$/.test(input.getAttribute('aria-label')) && count <= Number(input.max))
        || inputs.find(input => !input.disabled && /(?:數量|次數)$/.test(input.getAttribute('aria-label')) && count <= Number(input.max));
      if (!target) { status.textContent = '超出目前可填數量，請調低目標或確認材料與 SP。'; return; }
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(target, String(count));
      target.dispatchEvent(new Event('input', {bubbles:true}));
      target.focus();
      status.textContent = '已填入 ' + count + ' 次' + (arrows ? '，預計新增 ' + count * yieldCount + ' 支所選箭矢' : '') + '。請核對遊戲欄位與倉庫選項後開始製作。';
    };
    const lookup = element('button', arrows ? '跨城查材料' : '跨城查成品');
    lookup.type = 'button';
    lookup.onclick = async () => {
      const matches = recipes().filter(item => item.text === choices.value);
      if (matches.length !== 1) { refresh(); return; }
      const name = matches[0].name;
      const epoch = refineIdentityEpoch;
      const stale = () => epoch !== refineIdentityEpoch || document.hidden;
      lookup.disabled = true;
      try {
        if (!findTownSearchUI(true)) {
          const tab = [...document.querySelectorAll('nav[aria-label="主選單"] button')].find(button => clean(button.textContent) === '攤位');
          if (!tab || tab.disabled) { status.textContent = '目前無法開啟攤位。'; return; }
          tab.click();
          await waitForUi(() => findTownSearchUI(true), {timeout:3000, shouldAbort:stale});
        }
        if (!stale() && findTownSearchUI(true)) await triggerNativeTownSearch(name, true);
      } catch (error) { log('craft', '跨城查價中止', error.message); }
      finally { lookup.disabled = false; }
    };
    panel.append(summary, search, choices, label, apply, lookup, status);
    field.querySelector(':scope > legend').after(panel);
  }
