
  const favoriteFilterSelector = 'button[title="背包、倉庫都只看 ★ 收藏的道具"]';
  let favoritePending = false;

  function warehouseFavoriteView(filter) {
    return getCommittedProps(filter, props => props.view?.guard && Array.isArray(props.view.stored))?.view;
  }

  function warehouseFavoriteRow(info) {
    const modern = info.closest('[role="group"][aria-label="倉庫"]');
    if (modern) {
      const props = getCommittedProps(info, p => typeof p.onInfo === 'function' && p.r?.key != null);
      return props && { sid: props.r.key, id: props.r.itemId, modern };
    }
    const props = getCommittedProps(info, p => p.it?.sid != null && typeof p.onToggle === 'function');
    return props && { sid: props.it.sid, id: props.it.itemId };
  }

  async function toggleWarehouseFavorite(button, info, filter) {
    if (favoritePending || button.disabled || !info.isConnected) return;
    const row = warehouseFavoriteRow(info);
    const view = warehouseFavoriteView(filter);
    if (!row || !view || !view.stored.some(it => it.sid === row.sid && it.itemId === row.id)) return;
    const previous = (view.guard.fav ?? []).includes(row.id);
    if (String(previous) !== button.getAttribute('aria-pressed')) {
      refreshWarehouseFavorites();
      return;
    }
    const epoch = refineIdentityEpoch;
    const stale = () => {
      if (!info.isConnected || !button.isConnected || !filter.isConnected || epoch !== refineIdentityEpoch) return true;
      const current = warehouseFavoriteRow(info);
      return current?.sid !== row.sid || current.id !== row.id;
    };
    const control = () => {
      const detail = row.modern
        ? row.modern.parentElement.querySelector(':scope > [role="region"][aria-label="倉庫物品資訊"]')
        : info.closest('li');
      return [...(detail?.querySelectorAll('button[aria-pressed]') ?? [])].find(el =>
        /^(☆ 收藏|★ 取消收藏)$/.test(clean(el.textContent)) &&
        getCommittedProps(el, p => p.st?.sid === row.sid && p.st.itemId === row.id));
    };
    const expanded = row.modern ? 'aria-pressed' : 'aria-expanded';
    const temporary = info.getAttribute(expanded) === 'false';
    const list = row.modern || info.closest('ul');
    const previousInfo = temporary && list?.querySelector('button[aria-label$="的物品資訊"][' + expanded + '="true"]');
    const previousRow = previousInfo && warehouseFavoriteRow(previousInfo);
    const mask = row.modern?.parentElement || info.closest('li');
    favoritePending = true;
    button.disabled = true;
    try {
      try {
        if (temporary) {
          mask.dataset.roiFavoritePending = '';
          info.click();
        }
        const native = await waitForUi(control, { shouldAbort: stale });
        if (!native || stale() || control() !== native || native.disabled || native.getAttribute('aria-pressed') !== String(previous)) return;
        native.click();
      } finally {
        try {
          if (temporary && !stale() && info.getAttribute(expanded) === 'true') {
            const old = previousInfo && previousInfo.isConnected && warehouseFavoriteRow(previousInfo);
            const restore = old && old.sid === previousRow?.sid && old.id === previousRow?.id ? previousInfo : info;
            restore.click();
            await waitForUi(() => info.getAttribute(expanded) !== 'true', { shouldAbort: stale });
          }
        } finally {
          if (temporary) delete mask.dataset.roiFavoritePending;
        }
      }
      await waitForUi(() => warehouseFavoriteView(filter)?.guard?.fav?.includes(row.id) === !previous, { shouldAbort: stale });
    } finally {
      favoritePending = false;
      if (button.isConnected) button.disabled = false;
      refreshWarehouseFavorites();
    }
  }

  const favoriteRowCache = new WeakMap();
  const favoriteBtnSig = new WeakMap();

  function refreshWarehouseFavorites() {
    if (state.quickFavorites === false) {
      document.querySelectorAll('[data-roi-quick-favorite]').forEach(button => button.remove());
      return;
    }
    for (const filter of document.querySelectorAll(favoriteFilterSelector)) {
      const panel = filter.parentElement?.parentElement;
      const view = warehouseFavoriteView(filter);
      if (!view || !panel) continue;
      const fav = new Set(view.guard.fav ?? []);
      const modern = panel.querySelector('[role="group"][aria-label="倉庫"]');
      const classic = [...panel.querySelectorAll('fieldset')].find(f =>
        /^倉庫(?:\s*[（(]|$)/.test(clean(f.querySelector(':scope > legend')?.textContent)));
      const list = modern || classic?.querySelector(':scope > ul');
      if (!list) continue;
      for (const info of list.querySelectorAll('button[aria-label$="的物品資訊"]')) {
        const label = info.getAttribute('aria-label') || '';
        const fiber = getReactFiber(info);
        const cached = favoriteRowCache.get(info);
        let row;
        if (cached && cached.fiber === fiber && cached.label === label && cached.stored === view.stored) {
          row = cached.row;
        } else {
          row = warehouseFavoriteRow(info);
          favoriteRowCache.set(info, { fiber, label, stored: view.stored, row });
        }
        if (!row?.id) continue;
        let button = info.nextElementSibling;
        if (!button?.hasAttribute('data-roi-quick-favorite')) {
          button = document.createElement('button');
          button.type = 'button';
          button.dataset.roiQuickFavorite = '';
          button.className = 'xp-btn small';
          if (modern && info.classList.contains('absolute')) {
            button.style.cssText = 'position:absolute;right:2px;bottom:2px;z-index:1;opacity:.88;border-radius:4px;padding:0 4px;line-height:1.2;';
          }
          button.onclick = event => {
            event.stopPropagation();
            void toggleWarehouseFavorite(button, info, filter).catch(error => log('warehouse', '快速收藏已停止', error.message));
          };
          info.after(button);
        }
        const selected = fav.has(row.id);
        const sig = (selected ? '1|' : '0|') + label;
        if (favoriteBtnSig.get(button) === sig) continue;
        favoriteBtnSig.set(button, sig);
        const icon = selected ? '★' : '☆';
        if (button.textContent !== icon) button.textContent = icon;
        button.setAttribute('aria-pressed', String(selected));
        button.style.color = selected ? 'var(--roi-warning)' : '';
        button.style.background = selected ? 'var(--roi-warn-soft)' : '';
        button.title = (selected ? '取消收藏' : '加入收藏') + '：' + label.replace(/\s*的物品資訊$/, '');
        button.setAttribute('aria-label', button.title);
      }
    }
  }
