  // Read the currently mounted recipes so character skills and native limits stay authoritative.
  function mountCraftPlanner(field, arrows) {
    if (field.querySelector('[data-roi-craft-planner]')) return;
    const panel = document.createElement('details');
    panel.dataset.roiCraftPlanner = '';
    panel.className = 'roi-disclosure';
    panel.style.cssText = 'margin:6px 0;';
    const summary = element('summary', '製作規劃');
    const body = document.createElement('div');
    body.style.cssText = 'display:grid;gap:8px;padding:8px 10px;';
    const filterRow = document.createElement('div');
    filterRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;align-items:center;';
    const search = document.createElement('input');
    search.type = 'search';
    search.className = 'roi-input';
    search.placeholder = '找材料或成品';
    search.setAttribute('aria-label', '搜尋製作配方');
    search.style.cssText = 'flex:0 1 160px;min-width:120px;';
    const choices = document.createElement('select');
    choices.className = 'roi-select';
    choices.setAttribute('aria-label', '選擇製作配方');
    choices.style.cssText = 'flex:1 1 200px;min-width:0;';
    filterRow.append(search, choices);
    const actionRow = document.createElement('div');
    actionRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;align-items:center;';
    const amount = document.createElement('input');
    amount.type = 'number';
    amount.className = 'roi-input';
    amount.min = '1';
    amount.value = '1';
    amount.style.cssText = 'width:76px;font-variant-numeric:tabular-nums;';
    const label = element('label', arrows ? '預計新增箭矢 ' : '預計嘗試次數 ');
    label.style.cssText = 'display:inline-flex;align-items:center;gap:6px;font-size:12px;';
    label.append(amount);
    const unit = document.createElement('select');
    unit.className = 'roi-select';
    unit.setAttribute('aria-label', '箭矢目標單位');
    if (arrows) {
      unit.append(new Option('支', '1'), new Option('組（每組 500 支）', '500'));
      label.append(unit);
    }
    const status = element('p', '');
    status.className = 'roi-status';
    status.setAttribute('role', 'status');
    status.style.cssText = 'margin:0;';
    const setStatus = (msg, tone = '') => {
      status.textContent = msg;
      if (tone) status.dataset.tone = tone;
      else delete status.dataset.tone;
    };
    const apply = element('button', '填入遊戲製作欄');
    apply.type = 'button';
    apply.className = 'roi-btn roi-btn-primary';
    const recipes = () => {
      const options = [];
      const query = search.value.trim().toLowerCase();
      for (const row of field.querySelectorAll('ul > li')) {
        const name = row.querySelector('b')?.textContent.trim();
        const description = row.querySelector('span.flex-1')?.textContent || '';
        if (!name) continue;
        const outputs = arrows ? [...(description.split('→')[1] || '').matchAll(/(?:^|、)\s*([^、]+?)\s*×\s*(\d+)/g)] : [];
        const add = (product, yieldCount) => {
          const text = arrows ? name + ' → ' + product : name;
          if (yieldCount > 0 && (!query || text.toLowerCase().includes(query))) options.push({text, row, yieldCount, name, product});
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
      setStatus(choices.length ? '' : '目前沒有符合的製作配方。', choices.length ? '' : 'muted');
    };
    panel.ontoggle = () => { if (panel.open) refresh(); };
    search.oninput = refresh;
    apply.onclick = () => {
      const matches = recipes().filter(item => item.text === choices.value);
      if (matches.length !== 1) { refresh(); setStatus('請重新選擇目前的配方。', 'warn'); return; }
      const {row, yieldCount} = matches[0];
      const goal = amount.valueAsNumber * (arrows ? Number(unit.value) : 1);
      if (!Number.isSafeInteger(amount.valueAsNumber) || !Number.isSafeInteger(goal) || goal < 1) { setStatus('請輸入正整數。', 'warn'); return; }
      const count = Math.ceil(goal / yieldCount);
      const inputs = [...row.querySelectorAll('input[type="number"][aria-label]')];
      const withinMax = input => !input.max || count <= Number(input.max);
      const target = inputs.find(input => !input.disabled && /批次(?:數量|次數)$/.test(input.getAttribute('aria-label')) && withinMax(input))
        || inputs.find(input => !input.disabled && /(?:數量|次數)$/.test(input.getAttribute('aria-label')) && withinMax(input));
      if (!target) { setStatus('超出目前可填數量，請調低目標或確認材料與 SP。', 'warn'); return; }
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(target, String(count));
      target.dispatchEvent(new Event('input', {bubbles:true}));
      target.dispatchEvent(new Event('change', {bubbles:true}));
      target.focus();
      setStatus('已填入 ' + count + ' 次' + (arrows ? '，預計新增 ' + count * yieldCount + ' 支所選箭矢' : '') + '。請核對遊戲欄位與倉庫選項後開始製作。', 'ok');
    };
    const lookup = element('button', arrows ? '跨城查材料' : '跨城查成品');
    lookup.type = 'button';
    lookup.className = 'roi-btn';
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
          if (!tab || tab.disabled) { setStatus('目前無法開啟攤位。', 'warn'); return; }
          tab.click();
          const ready = await waitForUi(() => findTownSearchUI(true), {timeout:3000, shouldAbort:stale});
          if (!ready && !stale()) { setStatus('開啟攤位搜尋逾時，請稍後再試。', 'warn'); return; }
        }
        if (!stale() && findTownSearchUI(true)) await triggerNativeTownSearch(name, true);
      } catch (error) { log('craft', '跨城查價中止', error.message); setStatus('跨城查價失敗：' + error.message, 'warn'); }
      finally { lookup.disabled = false; }
    };
    actionRow.append(label, apply, lookup);
    body.append(filterRow, actionRow, status);
    panel.append(summary, body);
    field.querySelector(':scope > legend').after(panel);
  }
