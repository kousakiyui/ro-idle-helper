
  function currentLootAutoControl() {
    const controls = [...document.querySelectorAll('[data-roi-loot-auto]')].filter(visible);
    return controls.length === 1 && !controls[0].disabled ? controls[0] : null;
  }

  const hudViewOptions = { full: '完整', compact: '精簡' };
  const hudColumnOptions = { auto: '自動', one: '單欄', two: '雙欄' };
  const hudViewKey = 'roi-hud-layout-v1';
  const hudLayout = { view: 'full', columns: 'auto' };
  try {
    const saved = JSON.parse(sessionStorage.getItem(hudViewKey) || 'null');
    if (Object.hasOwn(hudViewOptions, saved?.view)) hudLayout.view = saved.view;
    if (Object.hasOwn(hudColumnOptions, saved?.columns)) hudLayout.columns = saved.columns;
  } catch { log('hud', '無法讀取浮窗版型'); }

  const hudMetricPrefKey = () => hudLayout.view === 'compact' ? 'hudCompactMetrics' : 'hudMetrics';
  const hudOptions = (items) => Object.entries(items).map(([key, label]) => `<option value="${key}">${label}</option>`).join('');
  function orderHudRows(parent, rows) {
    rows.forEach((row, index) => {
      if (row !== parent.children[index]) parent.insertBefore(row, parent.children[index] ?? null);
    });
  }

  let renderedOldPins = null;
  function syncOldPins(pane) {
    const details = pane.querySelector('#roi-old-pins');
    const select = details.querySelector('select');
    if (renderedOldPins?.details === details && renderedOldPins.pins === state.whPins &&
        renderedOldPins.open === details.open) return;
    renderedOldPins = { details, pins: state.whPins, open: details.open };
    details.hidden = !Object.keys(state.whPins).length;
    if (!details.open || details.hidden) {
      select.replaceChildren();
      return;
    }
    const selected = select.value;
    select.replaceChildren(...Object.entries(state.whPins).map(([id, name]) => {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = name + ' (#' + id + ')';
      return option;
    }));
    if (Object.hasOwn(state.whPins, selected)) select.value = selected;
  }

  document.addEventListener('change', event => {
    const pane = document.querySelector('#pane-cfg.active');
    if (pane && !pane.contains(event.target)) queueMicrotask(() => syncHudSettings(true));
  });
  function mirrorTarget(input) {
    const selector = input.dataset.roMirror;
    if (selector === '#roi-mkt-favorites') return mktPanel.querySelector(selector);
    const controls = [...document.querySelectorAll(selector)];
    return controls.find(visible) || controls.find(el => !el.closest('[hidden]'));
  }

  function syncMirroredSettings(pane) {
    const rotationOptions = pane.querySelector('[data-ro-rotation-options]');
    if (rotationOptions) rotationOptions.hidden = state.rotationEntry === false;
    const owner = pane.querySelector('[data-ro-refine-owner]');
    const caption = '目前角色：' + state.activeCharName + '（開啟背包後可調整）';
    const idleOwner = pane.querySelector('[data-ro-idle-owner]');
    const idleCaption = '目前角色：' + state.activeCharName + '（開啟對應掛機設定後可調整）';
    if (idleOwner.textContent !== idleCaption) idleOwner.textContent = idleCaption;
    if (owner.textContent !== caption) owner.textContent = caption;
    for (const input of pane.querySelectorAll('[data-ro-mirror]')) {
      const original = mirrorTarget(input);
      const panel = original?.closest('[data-roi-supply]');
      const unavailable = !original || original.disabled || (input.dataset.roMirror !== '#roi-mkt-favorites' && !!original.closest('[hidden]')) ||
        !!panel && (panel.dataset.actor !== String(state.activeCharId) || !!supplySession);
      input.disabled = unavailable;
      if (input.tagName === 'SELECT') {
        const options = original ? [...original.options] : [];
        if (input.length !== options.length || options.some((o,i) => o.value !== input.options[i].value || o.text !== input.options[i].text || o.disabled !== input.options[i].disabled))
          input.replaceChildren(...options.map(o => o.cloneNode(true)));
        input.value = original?.value ?? '';
      } else input.checked = !!original?.checked;
    }
    for (const key of ['refineMaster','smithEntry']) pane.querySelector('[data-ro-pref="'+key+'"]').disabled = !!supplySession;
    pane.querySelector('[data-ro-pref="boxDeposit"]').disabled = !!document.querySelector('[data-box-autodeposit]:disabled');
  }
  let lastMirrorSyncAt = 0;
  let lastMetricOrderKey = '';
  function syncHudSettings(force = false) {
    const pane = document.querySelector('#pane-cfg.active');
    if (!pane) return;
    for (const input of pane.querySelectorAll('[data-ro-pref]')) input.checked = state[input.dataset.roPref];
    pane.querySelector('#c-hud-view').value = hudLayout.view;
    pane.querySelector('#c-hud-columns').value = hudLayout.columns;
    pane.querySelector('#c-hud-number').value = state.hudNumberFormat;
    const metricSettings = pane.querySelector('#roi-hud-metric-settings');
    const metrics = state[hudMetricPrefKey()];
    const orderKey = metrics.join(',');
    const positions = new Map(metrics.map((key, index) => [key, index]));
    const rows = [...metricSettings.children];
    for (const row of rows) {
      const index = positions.get(row.dataset.roMetricSetting);
      row.querySelector('input').checked = index !== undefined;
      const up = row.querySelector('[data-ro-metric-move="-1"]'), down = row.querySelector('[data-ro-metric-move="1"]');
      const first = index === undefined || index === 0, last = index === undefined || index === metrics.length - 1;
      if (up.disabled !== first) up.disabled = first;
      if (down.disabled !== last) down.disabled = last;
    }
    if (force || orderKey !== lastMetricOrderKey) {
      lastMetricOrderKey = orderKey;
      orderHudRows(metricSettings, rows.sort((a, b) =>
        (positions.get(a.dataset.roMetricSetting) ?? Infinity) - (positions.get(b.dataset.roMetricSetting) ?? Infinity)));
    }
    const now = performance.now();
    if (force || now - lastMirrorSyncAt >= 450) {
      lastMirrorSyncAt = now;
      syncMirroredSettings(pane);
    }
    syncOldPins(pane);
    pane.querySelector('#c-price-lock').checked = priceOptions.enabled;
    const priceThreshold = pane.querySelector('#c-price-threshold');
    if (priceThreshold && priceThreshold !== document.activeElement && priceThreshold.value !== String(priceOptions.threshold)) {
      priceThreshold.value = priceOptions.threshold;
    }
    pane.querySelector('#c-rare-sync').checked = rareAutoMap;
    const loot = currentLootAutoControl();
    const lootSwitch = pane.querySelector('#c-loot-sync');
    lootSwitch.checked = Boolean(loot?.checked);
    if (lootSwitch.disabled !== !loot) lootSwitch.disabled = !loot;
    pane.querySelector('#c-market-min').checked = mktPanel.querySelector('#roi-mkt-min').checked;
  }

  const hudSkillControls = 'button[aria-label$=" +1"], [role="region"][aria-label="技能點預覽"], [role="region"][aria-label="屬性點預覽"]';
  let hudFit = null, hudYield = null, hudSizeObserver = null, browserMenuObserver = null;
  function resizeHud() { hudFit?.(); }
  window.addEventListener('resize', resizeHud);
  window.addEventListener('pagehide', function releaseHud(event) {
    if (event.persisted) return;
    window.removeEventListener('pagehide', releaseHud);
    window.removeEventListener('resize', resizeHud);
    hudSizeObserver?.disconnect();
    browserMenuObserver?.disconnect();
    hudFit = hudYield = null;
  });
  function ensureHUD() {
    if (!document.body || document.getElementById('ro-helper-hud')) return;
    // 浮窗被移除後重建時，沿用同一份樣式並釋放舊的觀察器，避免重複 CSS 與監聽器累積。
    hudSizeObserver?.disconnect();
    browserMenuObserver?.disconnect();
    browserMenuObserver = null;
    const st = document.querySelector('style[data-roi-style]') || document.createElement('style');
    st.dataset.roiStyle = '';
    st.textContent = `
      /* 直接繼承遊戲的主題色，切換介面或夜間模式時由 CSS 自動跟隨。 */
      :root {
        --roi-surface:var(--face,#f8fafc); --roi-panel:var(--face-2,#eef2f7);
        --roi-inset:color-mix(in srgb,var(--roi-surface) 74%,var(--roi-panel));
        --roi-selected:var(--select-soft,#d3e0fb);
        --roi-hover:color-mix(in srgb,var(--roi-selected) 52%,var(--roi-panel));
        --roi-edge:var(--edge-mid,#b4c0da);
        --roi-edge-soft:color-mix(in srgb,var(--roi-edge) 55%,transparent);
        --roi-frame:var(--win-border,#7d8fbc);
        --roi-title:var(--title-2,#dbe4f5); --roi-title-text:var(--title-text,#1d2d5a);
        --roi-text:var(--text,#1b1b1b);
        --roi-muted:color-mix(in srgb,var(--roi-text) 72%,var(--roi-surface));
        --roi-info:#165587; --roi-warning:#854009; --roi-success:#136039;
        --roi-danger:#a5222d; --roi-damage:#9d2664; --roi-shadow:rgba(15,23,42,.18);
        --roi-info-soft:color-mix(in srgb,var(--roi-info) 13%,var(--roi-surface));
        --roi-warn-soft:color-mix(in srgb,var(--roi-warning) 14%,var(--roi-surface));
        --roi-ok-soft:color-mix(in srgb,var(--roi-success) 13%,var(--roi-surface));
        --roi-danger-soft:color-mix(in srgb,var(--roi-danger) 13%,var(--roi-surface));
        --roi-btn-bg:color-mix(in srgb,var(--roi-panel) 84%,var(--roi-selected));
        --roi-btn-primary:var(--roi-title); --roi-btn-primary-text:var(--roi-title-text);
        --roi-radius:10px; --roi-radius-sm:6px;
        --roi-sp-1:4px; --roi-sp-2:6px; --roi-sp-3:8px; --roi-sp-4:12px; --roi-sp-5:16px;
        --roi-fs-xs:11px; --roi-fs-sm:11.5px; --roi-fs-md:12px; --roi-fs-base:13px; --roi-fs-lg:14.5px;
        --roi-divider:color-mix(in srgb,var(--roi-edge) 45%,transparent);
        --roi-backdrop:rgba(15,23,42,.48);
        --roi-focus:2px solid var(--roi-info);
        --roi-z-hud:2147483645; --roi-z-panel:2147483646; --roi-z-overlay:2147483647;
        --roi-scheme:light; --roi-ref-glow:none;
        --roi-ref-4:#1e568f; --roi-ref-5:#136039; --roi-ref-6:#4d6318;
        --roi-ref-7:#7a5200; --roi-ref-8:#934307; --roi-ref-9:#a5222d; --roi-ref-10:#9b1740;
      }
      html:is(.night,[data-info-night]) {
        --roi-surface:var(--face,#1c212c); --roi-panel:var(--face-2,#242a37);
        --roi-inset:color-mix(in srgb,var(--roi-surface) 78%,#0b0e14);
        --roi-selected:var(--select-soft,#2f3d63);
        --roi-hover:color-mix(in srgb,var(--roi-selected) 58%,var(--roi-panel));
        --roi-edge:var(--edge-mid,#3d465c);
        --roi-edge-soft:color-mix(in srgb,var(--roi-edge) 58%,transparent);
        --roi-frame:var(--win-border,#4a5673);
        --roi-title:var(--title-2,#293145); --roi-title-text:var(--title-text,#dce4f7);
        --roi-text:var(--text,#e2e8f0);
        --roi-muted:color-mix(in srgb,var(--roi-text) 74%,var(--roi-surface));
        --roi-info:#93c5fd; --roi-warning:#fde047; --roi-success:#86efac;
        --roi-danger:#fda4af; --roi-damage:#f9a8d4; --roi-shadow:rgba(0,0,0,.55);
        --roi-info-soft:color-mix(in srgb,var(--roi-info) 16%,var(--roi-surface));
        --roi-warn-soft:color-mix(in srgb,var(--roi-warning) 16%,var(--roi-surface));
        --roi-ok-soft:color-mix(in srgb,var(--roi-success) 15%,var(--roi-surface));
        --roi-danger-soft:color-mix(in srgb,var(--roi-danger) 16%,var(--roi-surface));
        --roi-btn-bg:color-mix(in srgb,var(--roi-panel) 78%,var(--roi-selected));
        --roi-btn-primary:var(--roi-title); --roi-btn-primary-text:var(--roi-title-text);
        --roi-backdrop:rgba(8,11,18,.68);
        --roi-scheme:dark; --roi-ref-glow:0 0 5px color-mix(in srgb,currentColor 45%,transparent);
        --roi-ref-4:#93c5fd; --roi-ref-5:#6ee7b7; --roi-ref-6:#bef264;
        --roi-ref-7:#fde047; --roi-ref-8:#fdba74; --roi-ref-9:#fda4af; --roi-ref-10:#ff91ad;
      }
      #ro-helper-hud, #roi-helper-mvp-panel, [data-roi-party-move-dialog], [data-roi-dialog], .roi-dialog, .roi-context-menu { color-scheme:var(--roi-scheme); }
      dialog.roi-dialog::backdrop, dialog[data-roi-dialog]::backdrop, dialog[data-roi-party-move-dialog]::backdrop, dialog[data-roi-mail]::backdrop { background:var(--roi-backdrop); backdrop-filter:blur(2px); }
      .roi-btn:focus-visible, .ro-tab:focus-visible, #ro-min-btn:focus-visible, #ro-fab:focus-visible,
      .roi-input:focus-visible, .roi-select:focus-visible, .roi-disclosure > summary:focus-visible, .roi-chip:focus-visible,
      #pane-cfg :is(input,select,textarea):focus-visible, #pane-lot select:focus-visible { outline:var(--roi-focus); outline-offset:2px; }
      @media (prefers-reduced-motion:reduce) {
        .roi-btn, .ro-tab, .ro-char-row, .roi-chip, .roi-rf-chip, .roi-menu-item,
        .roi-disclosure > summary::before, [data-roi-supply] > summary::before { transition:none !important; }
      }
      .roi-toolbar { display:flex; flex-wrap:wrap; align-items:center; gap:var(--roi-sp-2); padding:var(--roi-sp-2) 10px; background:var(--roi-panel); border:1px solid var(--roi-edge-soft); border-left:3px solid var(--roi-info); border-radius:var(--roi-radius-sm); font-size:var(--roi-fs-sm); color:var(--roi-text); box-sizing:border-box; }
      .roi-toolbar-warn { border-left-color:var(--roi-warning); }
      .roi-disclosure { background:var(--roi-surface); border:1px solid var(--roi-edge-soft); border-radius:var(--roi-radius-sm); color:var(--roi-text); min-width:0; overflow:hidden; }
      .roi-disclosure > summary { display:flex; align-items:center; gap:var(--roi-sp-2); padding:var(--roi-sp-2) 10px; background:var(--roi-title); color:var(--roi-title-text); font-weight:700; font-size:var(--roi-fs-md); cursor:pointer; user-select:none; list-style:none; }
      .roi-disclosure > summary::-webkit-details-marker { display:none; }
      .roi-disclosure > summary::before { content:'▸'; display:inline-block; font-size:var(--roi-fs-xs); color:var(--roi-muted); transition:transform .15s ease; flex:none; }
      .roi-disclosure[open] > summary { border-bottom:1px solid var(--roi-edge-soft); }
      .roi-disclosure[open] > summary::before { transform:rotate(90deg); }
      .roi-btn { display:inline-flex; align-items:center; justify-content:center; gap:var(--roi-sp-1); min-height:26px; padding:4px 10px; border-radius:var(--roi-radius-sm); border:1px solid var(--roi-edge); background:var(--roi-btn-bg); color:var(--roi-text); font:inherit; font-size:var(--roi-fs-md); font-weight:600; line-height:1.25; cursor:pointer; transition:background .15s ease, border-color .15s ease, color .15s ease, transform .1s ease; }
      .roi-btn:hover { background:var(--roi-hover); border-color:var(--roi-frame); }
      .roi-btn:active { transform:translateY(0.5px); }
      .roi-btn:disabled { opacity:.55; cursor:not-allowed; }
      .roi-btn-sm { min-height:24px; padding:2px 7px; font-size:var(--roi-fs-xs); }
      .roi-btn-ghost { background:transparent; border-color:transparent; color:var(--roi-muted); }
      .roi-btn-ghost:hover { background:var(--roi-hover); border-color:var(--roi-edge-soft); color:var(--roi-text); }
      .roi-btn-primary { background:var(--roi-btn-primary); color:var(--roi-btn-primary-text); border-color:var(--roi-frame); }
      .roi-btn-primary:hover { background:color-mix(in srgb,var(--roi-btn-primary) 82%,var(--roi-selected)); }
      .roi-btn-warn { background:var(--roi-warn-soft); color:var(--roi-warning); border-color:color-mix(in srgb,var(--roi-warning) 45%,var(--roi-edge)); }
      .roi-btn-warn:hover { background:color-mix(in srgb,var(--roi-warning) 22%,var(--roi-surface)); }
      .roi-btn-ok { background:var(--roi-ok-soft); color:var(--roi-success); border-color:color-mix(in srgb,var(--roi-success) 45%,var(--roi-edge)); }
      .roi-btn-ok:hover { background:color-mix(in srgb,var(--roi-success) 22%,var(--roi-surface)); }
      .roi-btn-danger { background:var(--roi-danger-soft); color:var(--roi-danger); border-color:color-mix(in srgb,var(--roi-danger) 45%,var(--roi-edge)); }
      .roi-btn-danger:hover { background:color-mix(in srgb,var(--roi-danger) 22%,var(--roi-surface)); }
      .roi-chip { display:inline-flex; align-items:center; gap:var(--roi-sp-1); min-height:26px; padding:2px 9px; border-radius:999px; border:1px solid var(--roi-edge-soft); background:var(--roi-inset); color:var(--roi-text); font-size:var(--roi-fs-sm); line-height:1.35; white-space:nowrap; cursor:pointer; user-select:none; transition:background .15s ease, border-color .15s ease, color .15s ease; }
      .roi-chip:hover { border-color:var(--roi-edge); background:var(--roi-hover); }
      .roi-chip input[type="checkbox"] { margin:0; accent-color:var(--roi-info); cursor:pointer; }
      .roi-chip:has(input:checked), .roi-chip[aria-pressed="true"] { background:var(--roi-info-soft); border-color:color-mix(in srgb,var(--roi-info) 45%,var(--roi-edge)); color:var(--roi-info); font-weight:600; }
      .roi-pill { display:inline-flex; align-items:center; gap:var(--roi-sp-1); padding:1px 8px; border-radius:999px; background:var(--roi-inset); border:1px solid var(--roi-edge-soft); color:var(--roi-muted); font-size:var(--roi-fs-xs); font-weight:600; font-variant-numeric:tabular-nums; white-space:nowrap; }
      .roi-pill[data-tone="info"] { background:var(--roi-info-soft); border-color:color-mix(in srgb,var(--roi-info) 42%,var(--roi-edge-soft)); color:var(--roi-info); }
      .roi-pill[data-tone="ok"] { background:var(--roi-ok-soft); border-color:color-mix(in srgb,var(--roi-success) 42%,var(--roi-edge-soft)); color:var(--roi-success); }
      .roi-pill[data-tone="warn"] { background:var(--roi-warn-soft); border-color:color-mix(in srgb,var(--roi-warning) 42%,var(--roi-edge-soft)); color:var(--roi-warning); }
      .roi-pill[data-tone="danger"] { background:var(--roi-danger-soft); border-color:color-mix(in srgb,var(--roi-danger) 42%,var(--roi-edge-soft)); color:var(--roi-danger); }
      .roi-pill[data-tone="muted"] { background:var(--roi-inset); border-color:var(--roi-edge-soft); color:var(--roi-muted); }
      .roi-input, .roi-select { height:26px; box-sizing:border-box; padding:0 7px; border:1px solid var(--roi-edge); border-radius:5px; background:var(--roi-inset); color:var(--roi-text); font:inherit; font-size:var(--roi-fs-md); }
      .roi-input:disabled, .roi-select:disabled { opacity:.55; cursor:not-allowed; }
      dialog.roi-dialog { position:fixed; inset:0; margin:auto; padding:0; width:min(540px,calc(100vw - 24px)); max-height:86vh; max-height:86dvh; border:1px solid var(--roi-frame); border-radius:var(--roi-radius); background:var(--roi-surface); color:var(--roi-text); box-shadow:0 16px 48px var(--roi-shadow); font-size:var(--roi-fs-base); box-sizing:border-box; overflow:hidden; }
      dialog.roi-dialog[open] { display:flex; flex-direction:column; }
      .roi-dialog-head { display:flex; align-items:center; justify-content:space-between; gap:var(--roi-sp-3); padding:10px var(--roi-sp-5); background:var(--roi-title); color:var(--roi-title-text); border-bottom:1px solid var(--roi-edge); font-weight:700; font-size:var(--roi-fs-lg); flex:none; }
      .roi-dialog-body { flex:1 1 auto; min-height:0; overflow:auto; padding:var(--roi-sp-4) var(--roi-sp-5); display:flex; flex-direction:column; gap:var(--roi-sp-3); scrollbar-width:thin; }
      .roi-dialog-foot { display:flex; align-items:center; justify-content:flex-end; gap:var(--roi-sp-3); padding:10px var(--roi-sp-5); background:var(--roi-panel); border-top:1px solid var(--roi-edge-soft); flex:none; }
      .roi-status { margin:0; padding:var(--roi-sp-2) 10px; border-radius:var(--roi-radius-sm); background:var(--roi-info-soft); border:1px solid color-mix(in srgb,var(--roi-info) 30%,var(--roi-edge-soft)); color:var(--roi-info); font-size:var(--roi-fs-sm); line-height:1.4; }
      .roi-status[data-state="ok"], .roi-status[data-tone="ok"] { background:var(--roi-ok-soft); border-color:color-mix(in srgb,var(--roi-success) 38%,var(--roi-edge-soft)); color:var(--roi-success); }
      .roi-status[data-state="warn"], .roi-status[data-tone="warn"] { background:var(--roi-warn-soft); border-color:color-mix(in srgb,var(--roi-warning) 38%,var(--roi-edge-soft)); color:var(--roi-warning); }
      .roi-status[data-state="error"], .roi-status[data-tone="danger"] { background:var(--roi-danger-soft); border-color:color-mix(in srgb,var(--roi-danger) 38%,var(--roi-edge-soft)); color:var(--roi-danger); }
      .roi-status:empty { display:none; }
      .roi-context-menu { position:fixed; z-index:var(--roi-z-overlay); min-width:176px; max-width:min(280px,calc(100vw - 16px)); padding:var(--roi-sp-1); background:var(--roi-surface); color:var(--roi-text); border:1px solid var(--roi-frame); border-radius:var(--roi-radius-sm); box-shadow:0 10px 28px var(--roi-shadow); display:flex; flex-direction:column; gap:2px; font-size:var(--roi-fs-md); }
      .roi-menu-head { padding:var(--roi-sp-1) var(--roi-sp-3) var(--roi-sp-2); margin-bottom:2px; border-bottom:1px solid var(--roi-divider); color:var(--roi-title-text); font-weight:700; font-size:var(--roi-fs-sm); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      .roi-menu-item { display:flex; align-items:center; gap:var(--roi-sp-2); width:100%; min-height:26px; padding:var(--roi-sp-1) var(--roi-sp-3); border:0; border-radius:4px; background:transparent; color:var(--roi-text); font:inherit; font-size:var(--roi-fs-md); text-align:left; cursor:pointer; transition:background .12s ease, color .12s ease; }
      .roi-menu-item:hover { background:var(--roi-selected); color:var(--roi-title-text); }
      .roi-menu-item:focus-visible { outline:var(--roi-focus); outline-offset:-2px; background:var(--roi-selected); color:var(--roi-title-text); }
      .roi-menu-item:disabled { opacity:.5; cursor:not-allowed; }
      .roi-menu-sep { border-top:1px solid var(--roi-divider); margin-top:2px; padding-top:4px; }
      .roi-pm-list { max-height:46vh; overflow:auto; border:1px solid var(--roi-edge-soft); border-radius:var(--roi-radius-sm); padding:var(--roi-sp-2) 10px; background:var(--roi-inset); scrollbar-width:thin; }
      .roi-pm-row { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1.2fr) auto; align-items:center; gap:var(--roi-sp-2) var(--roi-sp-3); padding:5px 0; border-bottom:1px dashed var(--roi-divider); font-size:var(--roi-fs-md); }
      .roi-pm-row:last-child { border-bottom:0; }
      .roi-pm-who { font-weight:600; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .roi-pm-path { color:var(--roi-muted); min-width:0; overflow-wrap:anywhere; font-size:var(--roi-fs-sm); }
      @media (max-width:480px) {
        .roi-pm-row { grid-template-columns:minmax(0,1fr) auto; }
        .roi-pm-path { grid-column:1 / -1; order:2; }
      }
      .roi-loot-panel { flex-basis:100%; display:grid; grid-template-columns:minmax(56px,auto) minmax(0,1fr) auto; gap:var(--roi-sp-2); align-items:center; width:100%; margin-top:var(--roi-sp-2); box-shadow:0 2px 8px var(--roi-shadow); }
      select[aria-label="怪物控制：加入怪物"] optgroup[label="這張地圖"] > option,
      td.mc-name[data-roi-local-monster] { color:var(--roi-success); font-weight:bold; }
      td.mc-name[data-roi-local-monster]::after { content:"本圖"; font-size:.85em; margin-inline-start:.4em; }
      [data-roi-browse-hidden], [data-roi-native-fold] { display: none !important; }
      table[data-roi-town-results] { display: block; overflow: auto; }
      table[data-roi-town-results] > :is(thead, tbody) > tr > :first-child:not([colspan]) { width: 100%; }
      nav.xp-menubar[aria-label="主選單"],
      nav.xp-menubar[aria-label="主選單"] > .xp-menu-group { flex-wrap:wrap !important; min-width:0; max-width:100%; }
      nav.xp-menubar[aria-label="主選單"] .xp-menu-item { flex-shrink:0; white-space:nowrap; }
      @keyframes roi-stop-pulse { to { outline-offset:4px; outline-color:transparent; } }
      #ro-fab.roi-stop-alert { outline:3px solid var(--roi-danger); animation:roi-stop-pulse 1.2s ease-out infinite; }
      @media (prefers-reduced-motion:reduce) { #ro-fab.roi-stop-alert { animation:none; } }
      [data-roi-wh-pin-search] { flex:none; inline-size:16px; padding:0; border:0; background:transparent; color:inherit; line-height:1; cursor:pointer; }
      html:not([data-roi-money-off]) .roi-mc-text { color: var(--roi-mc) !important; font-weight: bold !important; font-variant-numeric: tabular-nums; }
      html:not([data-roi-money-off]):is(.night,[data-info-night]) .roi-mc-text { color: var(--roi-mn) !important; -webkit-text-fill-color: currentColor !important; }
      .roi-mkt-row:hover { background:var(--roi-info-soft) !important; }
      table.roi-market-table { width:100% !important; table-layout:fixed !important; }
      table.roi-market-table tr > [data-roi-market-col] { box-sizing:border-box !important; }
      table.roi-market-table tr > [data-roi-market-col="item"] { width:auto !important; }
      table.roi-market-table tr > [data-roi-market-col="price"] { position:relative !important; width:180px !important; padding-right:48px !important; text-align:right !important; white-space:nowrap !important; }
      table.roi-market-table tr > [data-roi-market-col="stock"] { width:65px !important; text-align:right !important; white-space:nowrap !important; }
      table.roi-market-table tr > [data-roi-market-col="input"] { width:85px !important; text-align:right !important; white-space:nowrap !important; }
      table.roi-market-table tr > [data-roi-market-col="input-stock"] { width:150px !important; text-align:right !important; white-space:nowrap !important; }
      table.roi-market-table tr > [data-roi-market-col^="input"] input[type="number"] { width:64px !important; max-width:100% !important; box-sizing:border-box !important; }
      table.roi-market-table td[data-roi-market-col="price"] > button[data-roi-price-search] { position:absolute; right:22px; top:50%; transform:translateY(-50%); width:21px; height:21px; padding:0; border:0; background:transparent; color:var(--roi-info) !important; font:14px sans-serif; cursor:pointer; }
      @media(max-width:600px) {
        table.roi-market-table tr > [data-roi-market-col="price"] { width:135px !important; }
        table.roi-market-table tr > [data-roi-market-col="stock"] { width:45px !important; }
        table.roi-market-table tr > [data-roi-market-col="input"] { width:65px !important; }
        table.roi-market-table tr > [data-roi-market-col="input-stock"] { width:110px !important; }
        table.roi-market-table tr > [data-roi-market-col^="input"] input[type="number"] { width:52px !important; }
      }
      li[data-roi-wh-locked] { background:linear-gradient(90deg,var(--roi-warn-soft),transparent 85%)!important; border-left-width:3px!important; border-left-style:solid!important; border-left-color:var(--roi-warning)!important; padding-left:4px!important; }
      button[data-roi-wh-badge="lock"] { background:var(--roi-warn-soft)!important; color:var(--roi-warning)!important; border:1px solid color-mix(in srgb,var(--roi-warning) 55%,var(--roi-edge))!important; border-radius:4px!important; padding:0 5px!important; margin:0 4px!important; font-size:11px!important; font-weight:bold!important; cursor:pointer!important; }
      button[data-roi-wh-badge="unlock"] { background:transparent!important; color:var(--roi-muted)!important; border:1px dashed var(--roi-edge)!important; border-radius:4px!important; padding:0 4px!important; margin:0 4px!important; font-size:11px!important; opacity:0.65; cursor:pointer!important; }
      [data-ro-ref-tier="4"]  { color: var(--roi-ref-4) !important; font-weight: 600 !important; }
      [data-ro-ref-tier="5"]  { color: var(--roi-ref-5) !important; font-weight: 600 !important; }
      [data-ro-ref-tier="6"]  { color: var(--roi-ref-6) !important; font-weight: 700 !important; }
      [data-ro-ref-tier="7"]  { color: var(--roi-ref-7) !important; font-weight: 700 !important; text-shadow: var(--roi-ref-glow) !important; }
      [data-ro-ref-tier="8"]  { color: var(--roi-ref-8) !important; font-weight: 800 !important; text-shadow: var(--roi-ref-glow) !important; }
      [data-ro-ref-tier="9"]  { color: var(--roi-ref-9) !important; font-weight: 800 !important; text-shadow: var(--roi-ref-glow) !important; }
      [data-ro-ref-tier="10"] { color: var(--roi-ref-10) !important; font-weight: 900 !important; text-shadow: var(--roi-ref-glow) !important; background: linear-gradient(90deg, rgba(255,45,85,0.22), rgba(250,204,21,0.18)) !important; border-radius: 4px !important; padding: 0 5px !important; border: 1px solid rgba(255,215,0,0.65) !important; }
      #ro-helper-hud { position:fixed; top:48px; right:14px; z-index:2147483646; font-family:system-ui,-apple-system,"Microsoft JhengHei",sans-serif; user-select:none; touch-action:none; }
      #ro-helper-hud[data-roi-hud-yield] { pointer-events:none; }
      #ro-helper-hud[data-roi-hud-yield] > #ro-hud-card { visibility:hidden; pointer-events:none; }
      #ro-helper-hud[data-roi-hud-yield] > #ro-fab { display:flex !important; position:fixed; left:var(--roi-hud-yield-x); top:var(--roi-hud-yield-y); pointer-events:auto; cursor:pointer !important; }
      li[data-roi-favorite-pending] > div, [data-roi-favorite-pending] > [role="region"][aria-label="倉庫物品資訊"] { display:none !important; }
      #ro-hud-card { background:var(--roi-surface); backdrop-filter:blur(10px); color:var(--roi-text); border:1px solid var(--roi-frame); border-radius:var(--roi-radius); box-sizing:border-box; width:min(360px,calc(100vw - 8px)); max-height:calc(100vh - 8px); max-height:calc(100dvh - 8px); box-shadow:0 12px 32px var(--roi-shadow); font-size:12px; line-height:1.45; overflow:auto; }
      #ro-drag { position:sticky; top:0; z-index:1; display:flex; justify-content:space-between; align-items:center; gap:8px; padding:8px 11px; background:var(--roi-title); border-bottom:1px solid var(--roi-edge); font-weight:700; font-size:12.5px; letter-spacing:.01em; color:var(--roi-title-text); cursor:move; }
      #ro-min-btn { background:color-mix(in srgb,var(--roi-title-text) 12%,transparent); color:var(--roi-title-text); border:1px solid color-mix(in srgb,var(--roi-title-text) 22%,transparent); border-radius:var(--roi-radius-sm); padding:2px 8px; cursor:pointer; font-weight:700; line-height:1.2; transition:background .15s ease; }
      #ro-min-btn:hover { background:color-mix(in srgb,var(--roi-title-text) 22%,transparent); }
      .ro-tabs { display:flex; gap:2px; padding:4px 6px 0; background:var(--roi-panel); border-bottom:1px solid var(--roi-edge); }
      .ro-tab { flex:1; text-align:center; padding:6px 4px 7px; cursor:pointer; color:var(--roi-muted); font-weight:600; font-size:11.5px; border-radius:6px 6px 0 0; border-bottom:2px solid transparent; transition:background .15s ease, color .15s ease, border-color .15s ease; white-space:nowrap; }
      .ro-tab:hover { color:var(--roi-text); background:var(--roi-hover); }
      .ro-tab.active { color:var(--roi-title-text); border-bottom-color:var(--roi-info); background:var(--roi-surface); font-weight:700; }
      .ro-pane { display:none; padding:10px 11px 11px; max-height:420px; overflow-y:auto; touch-action:pan-y; scrollbar-width:thin; }
      .ro-pane.active { display:block; }
      .ro-box { background:var(--roi-panel); border:1px solid var(--roi-edge-soft); border-radius:8px; padding:8px 10px; transition:border-color .15s ease; }
      #roi-hud-metrics .ro-box:hover { border-color:var(--roi-edge); }
      #roi-hud-metrics { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:6px; margin-bottom:8px; }
      #roi-hud-metrics[data-columns="one"] { grid-template-columns:minmax(0,1fr); }
      @media (max-width:420px) {
        #roi-hud-metrics[data-columns="auto"] { grid-template-columns:minmax(0,1fr); }
      }
      #roi-hud-metrics[data-view="compact"] { gap:5px; }
      #roi-hud-metrics[data-view="compact"] .ro-box { padding:5px 8px; }
      #roi-hud-metrics [data-roi-metric] { min-width:0; overflow-wrap:anywhere; }
      #roi-hud-metrics [data-roi-metric] > div { font-variant-numeric:tabular-nums; }
      .ro-char-bar { display:flex; justify-content:space-between; align-items:center; gap:8px; padding:0 2px 7px; margin-bottom:8px; border-bottom:1px solid var(--roi-edge-soft); font-size:11.5px; }
      .ro-char-row { display:flex; justify-content:space-between; align-items:center; gap:8px; background:var(--roi-panel); padding:7px 10px; border:1px solid var(--roi-edge-soft); border-left-width:3px; border-radius:7px; margin-bottom:6px; transition:border-color .15s ease, background .15s ease; }
      .ro-char-row:hover { background:var(--roi-hover); border-color:var(--roi-edge); }
      .ro-status-pill { flex:none; padding:2px 7px; border-radius:999px; font-size:11px; font-weight:700; white-space:nowrap; }
      #pane-lot fieldset.ro-box { margin:0 0 8px; display:grid; gap:6px; }
      #pane-lot fieldset.ro-box legend { color:var(--roi-title-text); font-weight:700; font-size:11.5px; padding:0 4px; }
      #pane-lot details { border:1px solid var(--roi-edge-soft); border-radius:6px; background:var(--roi-inset); padding:4px 7px; }
      #pane-lot details summary { cursor:pointer; font-weight:600; font-size:11.5px; color:var(--roi-text); }
      #u-mvp-combat { display:grid; gap:3px; font-size:11px; color:var(--roi-info); font-variant-numeric:tabular-nums; }
      #u-rlist, #u-llist { background:var(--roi-inset); padding:7px 9px; border-radius:7px; border:1px solid var(--roi-edge-soft); font-size:11.5px; scrollbar-width:thin; }
      [data-ro-metric-setting], #roi-char-filters { display:flex; align-items:center; gap:6px; }
      [data-ro-metric-setting] label { flex:1; min-width:0; }
      #roi-char-filters { flex-wrap:wrap; margin-bottom:8px; font-size:11.5px; color:var(--roi-muted); }
      #pane-cfg > details { min-inline-size:0; margin:0 0 6px; }
      #pane-cfg > details[open] > label { margin-block:5px; }
      #pane-cfg label:has([data-ro-mirror]:disabled) { opacity:.68; }
      #pane-cfg legend { color:var(--roi-title-text); font-weight:700; font-size:11.5px; padding:0 4px; }
      #pane-cfg label { display:flex; align-items:center; flex-wrap:wrap; gap:5px; font-size:11.5px; }
      #pane-cfg label > input { margin:0 3px 0 0; accent-color:var(--roi-info); }
      #pane-cfg input[type="number"], #pane-cfg select, #pane-lot select { color:var(--roi-text); background:var(--roi-inset); border:1px solid var(--roi-edge); border-radius:5px; padding:2px 6px; font:inherit; font-size:11.5px; }
      #pane-cfg input[type="number"] { width:7em; }
      [data-roi-supply] { background:var(--roi-surface); border:1px solid var(--roi-edge); border-radius:var(--roi-radius-sm); margin-bottom:8px; color:var(--roi-text); font-size:12px; color-scheme:var(--roi-scheme); min-height:0; overflow:auto; }
      [data-roi-supply] [hidden], [data-roi-refine-progress][hidden] { display:none !important; }
      [data-roi-supply] > summary { display:flex; align-items:center; gap:6px; padding:7px 10px; background:var(--roi-title); color:var(--roi-title-text); font-weight:700; font-size:12.5px; cursor:pointer; user-select:none; list-style:none; }
      [data-roi-supply] > summary::-webkit-details-marker { display:none; }
      [data-roi-supply] > summary::before { content:'▸'; display:inline-block; font-size:11px; color:var(--roi-muted); transition:transform .15s ease; }
      [data-roi-supply][open] { max-height:min(554px,60vh); max-height:min(554px,60dvh); scrollbar-gutter:stable; }
      [data-roi-supply][open] > summary { position:sticky; top:0; z-index:1; border-bottom:1px solid var(--roi-edge); }
      [data-roi-supply][open] > summary::before { transform:rotate(90deg); }
      .roi-rf-body { display:flex; flex-direction:column; gap:8px; padding:9px 10px; box-sizing:border-box; }
      .roi-rf-body > * { flex-shrink:0; }
      .roi-rf-section { background:var(--roi-panel); border:1px solid var(--roi-edge-soft); border-radius:var(--roi-radius-sm); padding:8px 10px; display:flex; flex-direction:column; gap:7px; }
      .roi-rf-head { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:6px 10px; padding-bottom:5px; border-bottom:1px solid var(--roi-edge-soft); }
      .roi-rf-title { display:inline-flex; align-items:center; gap:5px; font-weight:700; font-size:12px; color:var(--roi-title-text); }
      .roi-rf-head-meta { display:inline-flex; align-items:center; gap:6px; font-size:11.5px; color:var(--roi-muted); }
      .roi-rf-badge { display:inline-flex; align-items:center; padding:1px 8px; border-radius:999px; background:var(--roi-inset); border:1px solid var(--roi-edge-soft); color:var(--roi-muted); font-size:11px; font-weight:600; font-variant-numeric:tabular-nums; white-space:nowrap; }
      .roi-rf-badge[data-state="match"] { background:var(--roi-ok-soft); border-color:color-mix(in srgb,var(--roi-success) 42%,var(--roi-edge-soft)); color:var(--roi-success); }
      .roi-rf-badge[data-state="empty"] { background:var(--roi-warn-soft); border-color:color-mix(in srgb,var(--roi-warning) 42%,var(--roi-edge-soft)); color:var(--roi-warning); }
      .roi-rf-badge:empty { display:none; }
      .roi-rf-row { display:flex; flex-wrap:wrap; align-items:center; gap:6px 10px; }
      .roi-rf-range { display:inline-flex; align-items:center; gap:5px; white-space:nowrap; }
      .roi-rf-field { display:inline-flex; align-items:center; gap:5px; white-space:nowrap; }
      .roi-rf-lbl { color:var(--roi-muted); font-size:11.5px; font-weight:600; }
      .roi-rf-item-box { display:inline-flex; align-items:center; gap:5px; flex:1 1 170px; min-width:140px; }
      .roi-rf-item-box select { flex:1 1 auto; min-width:96px; }
      .roi-rf-icon { width:24px; height:24px; flex:none; object-fit:contain; border-radius:4px; background:var(--roi-inset); border:1px solid var(--roi-edge-soft); padding:1px; box-sizing:border-box; }
      .roi-rf-body :is(select, input[type="search"], input[type="number"]) { height:26px; box-sizing:border-box; padding:0 7px; border:1px solid var(--roi-edge); border-radius:5px; background:var(--roi-inset); color:var(--roi-text); font:inherit; font-size:12px; }
      .roi-rf-body :is(select, input[type="search"], input[type="number"]):focus-visible { outline:1.5px solid var(--roi-info); outline-offset:-1px; border-color:var(--roi-info); }
      .roi-rf-body input[type="search"] { flex:0 1 150px; min-width:110px; }
      .roi-rf-body input[type="number"] { width:44px; text-align:center; padding:0 3px; font-variant-numeric:tabular-nums; }
      .roi-rf-body [data-limits] input { width:66px; }
      .roi-rf-body [data-stop-hint][data-active="true"] { color:var(--roi-warning); }
      .roi-rf-body input[type="number"]:disabled { opacity:.5; cursor:not-allowed; }
      .roi-rf-body input[type="checkbox"] { margin:0; accent-color:var(--roi-info); cursor:pointer; }
      .roi-rf-chip { display:inline-flex; align-items:center; gap:4px; min-height:26px; padding:2px 9px; border-radius:999px; border:1px solid var(--roi-edge-soft); background:var(--roi-inset); color:var(--roi-text); font-size:11.5px; line-height:1.4; white-space:nowrap; cursor:pointer; user-select:none; transition:background .15s ease, border-color .15s ease, color .15s ease; }
      .roi-rf-chip:hover { border-color:var(--roi-edge); background:var(--roi-hover); }
      .roi-rf-chip:has(input:checked) { background:var(--roi-info-soft); border-color:color-mix(in srgb,var(--roi-info) 45%,var(--roi-edge)); color:var(--roi-info); font-weight:600; }
      .roi-rf-actions { position:sticky; bottom:0; z-index:1; display:flex; flex-wrap:wrap; align-items:center; gap:var(--roi-sp-2); padding:var(--roi-sp-2) 0 2px; background:var(--roi-panel); border-top:1px solid var(--roi-edge-soft); }
      .roi-rf-btn { padding:4px 10px; font-size:11.5px; }
      .roi-rf-status { padding:6px 9px; border-radius:6px; background:var(--roi-info-soft); border:1px solid color-mix(in srgb,var(--roi-info) 28%,var(--roi-edge-soft)); font-size:11.5px; color:var(--roi-info); line-height:1.4; }
      .roi-rf-status[data-state="error"] { background:var(--roi-danger-soft); border-color:color-mix(in srgb,var(--roi-danger) 38%,var(--roi-edge-soft)); color:var(--roi-danger); }
      .roi-rf-status:empty { display:none; }
      dialog[data-roi-mail] { position:fixed; inset:0; margin:auto; width:min(92vw,460px); max-height:88vh; padding:14px; border:1px solid var(--roi-edge); border-radius:10px; background:var(--roi-panel); color:var(--roi-text); box-sizing:border-box; }
      dialog[data-roi-mail].roi-dialog { padding:0; background:var(--roi-surface); border-color:var(--roi-frame); }
      dialog[data-roi-mail][open] { display:flex; flex-direction:column; gap:10px; }
      dialog[data-roi-mail].roi-dialog[open] { gap:0; }
      dialog[data-roi-mail] > div { overflow:auto; min-height:0; }
      dialog[data-roi-mail] label { display:grid; gap:3px; margin-bottom:6px; }
      dialog[data-roi-mail] ul { list-style:none; padding:0; }
      dialog[data-roi-mail] li { padding:4px; border-bottom:1px solid var(--roi-divider); }
      dialog[data-roi-mail] footer { display:flex; justify-content:flex-end; gap:6px; }
      dialog[data-roi-mail] > p { margin:0; max-height:18vh; overflow:auto; }
      #pane-cfg > details.roi-disclosure { padding:0; background:var(--roi-panel); }
      #pane-cfg > details.roi-disclosure > summary { padding:6px 10px; font-size:var(--roi-fs-md); }
      #pane-cfg > details.roi-disclosure[open] > summary { margin-bottom:6px; }
      #pane-cfg > details.roi-disclosure > :not(summary) { margin-inline:10px; }
      #pane-cfg > details.roi-disclosure > :last-child { margin-bottom:8px; }
      #c-settings-status:not(:empty) { margin-bottom:8px; }
      [data-roi-hammer] { margin-left:6px; padding:1px 6px; font-size:11.5px; line-height:1.25; }
      [data-roi-refine-progress] { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:6px 10px; border-top:1px solid var(--roi-edge); background:var(--roi-info-soft); font-size:11.5px; color:var(--roi-info); line-height:1.35; }
      [data-roi-refine-progress] > span { flex:1; min-width:0; overflow-wrap:anywhere; }
    `;
    if (!st.isConnected) document.head.appendChild(st);
    document.documentElement.toggleAttribute('data-roi-money-off', !state.moneyColor);

    const hud = document.createElement('div'); hud.id = 'ro-helper-hud';
    const initialMetrics = state[hudMetricPrefKey()];
    const metricKeys = [...new Set([...initialMetrics, ...Object.keys(hudMetricLabels)])];
    hud.innerHTML = `
      <div id="ro-fab" role="button" tabindex="0" aria-label="展開諾倫放置助手" style="display:${state.hudMin ? 'flex' : 'none'};width:44px;height:44px;border-radius:50%;background:var(--roi-title);border:1.5px solid var(--roi-frame);color:var(--roi-title-text);align-items:center;justify-content:center;font-size:20px;cursor:move;box-shadow:0 6px 20px var(--roi-shadow);" title="可拖曳移動｜點擊展開">⚡</div>
      <div id="ro-hud-card" style="display:${state.hudMin ? 'none' : 'block'};">
        <div id="ro-drag" title="按住可拖曳移動視窗">
          <span style="white-space:nowrap;">⚡ 諾倫助手 v3.6.8.7 測試版</span>
          <button id="ro-min-btn" type="button" aria-label="收合視窗" title="收合視窗">━</button>
        </div>
        <div class="ro-tabs" role="tablist" aria-label="助手分頁">
          <div class="ro-tab active" role="tab" tabindex="0" aria-selected="true" data-t="tel">📊 效率</div>
          <span data-roi-mvp-slot></span>
          <div class="ro-tab" role="tab" tabindex="0" aria-selected="false" data-t="chr">👥 分身</div>
          <div class="ro-tab" role="tab" tabindex="0" aria-selected="false" data-t="lot">🎒 掉寶</div>
          <div class="ro-tab" role="tab" tabindex="0" aria-selected="false" data-t="cfg">⚙️ 設定</div>
        </div>
        <div class="ro-pane active" id="pane-tel">
          <div class="ro-char-bar">
            <span>角色：<b id="u-name" style="color:var(--roi-info);">讀取中</b></span>
            <span id="u-time" style="color:var(--roi-success);font-weight:700;font-variant-numeric:tabular-nums;">⏱️ 00:00</span>
          </div>
          <div id="roi-craft-progress" class="roi-status" style="margin-bottom:8px;" hidden></div>
          <div id="roi-hud-metrics" data-view="${hudLayout.view}" data-columns="${hudLayout.columns}">
            ${metricKeys.map((key) => `<div class="ro-box" data-roi-metric="${key}" ${initialMetrics.includes(key) ? '' : 'hidden'}>
              <small style="color:var(--roi-muted);font-size:11px;" ${key === 'hitRate' ? 'title="只計已記錄起訖的交戰，從發現怪物到擊倒。搜尋與待機不計。"' : ''}>${hudMetricLabels[key]}</small>
              <div id="u-${key}" style="font-size:14px;font-weight:700;color:var(--roi-info);margin-top:2px;">0</div>
            </div>`).join('')}
          </div>
          <div style="display:flex;gap:6px;">
            <button id="b-pause" class="roi-btn roi-btn-warn" style="flex:1;">⏸️ 暫停監測</button>
            <button id="b-reset" class="roi-btn" style="flex:1;">🔄 歸零</button>
          </div>
        </div>
        <div class="ro-pane" id="pane-chr">
          <div class="ro-box" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <span style="color:var(--roi-muted);font-weight:600;">💰 帳號總 Zeny</span><b id="u-tzeny" style="color:var(--roi-warning);font-variant-numeric:tabular-nums;">待同步</b>
          </div>
          <div id="roi-char-filters">
            <label><input type="checkbox" data-ro-char-filter="charAttentionOnly"> 只看停止或異常</label>
            <label><input type="checkbox" data-ro-char-filter="charAttentionFirst"> 停止或異常置頂</label>
          </div>
          <div id="u-clist">同步中...</div>
        </div>
        <div class="ro-pane" id="pane-lot">
          <fieldset class="ro-box">
            <legend>MVP 紀錄（本次開頁）</legend>
            <label>查看首領 <select id="u-mvp-boss" class="xp-input"><option value="">全部 MVP</option></select></label>
            <div id="u-mvp-combat"></div>
            <details open><summary>MVP 戰鬥結果</summary><div id="u-mvp-battles" style="max-height:135px;overflow:auto;"></div></details>
            <details open><summary>MVP 掉落與獎勵</summary><div id="u-mvp-loot" style="max-height:135px;overflow:auto;"></div></details>
          </fieldset>
          <div id="u-rlist" style="margin-bottom:7px;max-height:80px;overflow:auto;color:var(--roi-warning);border-left:3px solid var(--roi-warning);">尚無稀有掉落...</div>
          <div id="u-llist" style="max-height:190px;overflow:auto;">尚無撿取紀錄...</div>
        </div>
        <div class="ro-pane" id="pane-cfg">

          <details class="ro-box roi-disclosure" data-ro-section="display"><summary>介面與提示</summary>
            <div data-roi-browser-menu hidden style="margin-bottom:8px;"></div>
            <label><input type="checkbox" data-ro-pref="itemHover"> 背包與倉庫物品懸浮提示</label>
            <label><input type="checkbox" data-ro-pref="marketHover"> 攤位商品懸浮提示</label>
            <label><input type="checkbox" data-ro-pref="moneyColor"> 金額分色</label>
            <label><input type="checkbox" data-ro-pref="sound"> 音效</label>
            <label><input type="checkbox" data-ro-pref="notify"> 桌面通知</label>
          <label title="未操作的視窗降低畫面更新頻率，精煉、搬運與警報照常運作"><input type="checkbox" data-ro-pref="smartPower"> 三開智慧節能模式</label>
          <label><input type="checkbox" data-ro-pref="hudAutoYield"> 技能加點時儀表盤自動讓位</label>
</details>
          <details class="ro-box roi-disclosure" data-ro-section="stats"><summary>戰鬥與分身統計</summary>
            <label><input type="checkbox" data-ro-pref="stopAlerts"> 分身停機通知</label>
            <label>此分頁版型 <select id="c-hud-view" class="xp-input">${hudOptions(hudViewOptions)}</select></label>
            <label>此分頁欄數 <select id="c-hud-columns" class="xp-input">${hudOptions(hudColumnOptions)}</select></label>
            <label>數字格式 <select id="c-hud-number" class="xp-input">${hudOptions(hudNumberFormats)}</select></label>
            <div id="roi-hud-metric-settings">
              ${Object.entries(hudMetricLabels).map(([key, label]) =>
                `<div data-ro-metric-setting="${key}">
                  <label><input type="checkbox" data-ro-metric-pref="${key}"> ${label}</label>
                  <button type="button" class="roi-btn" style="padding:2px 7px;font-size:11px;" aria-label="${label}上移" data-ro-metric-move="-1">↑</button>
                  <button type="button" class="roi-btn" style="padding:2px 7px;font-size:11px;" aria-label="${label}下移" data-ro-metric-move="1">↓</button>
                </div>`).join('')}
            </div>
          <label><input type="checkbox" data-ro-pref="charAttentionOnly"> 只看停止或異常</label>
            <label><input type="checkbox" data-ro-pref="charAttentionFirst"> 停止或異常置頂</label>
</details>
          <details class="ro-box roi-disclosure" data-ro-section="idle"><summary>掛機與怪物控制</summary><small data-ro-idle-owner></small>
            <label><input type="checkbox" id="c-rare-sync"> 隨地圖同步必撿稀有掉落</label>
            <label title="請先開啟該角色的道具與補給"><input type="checkbox" id="c-loot-sync"> 本角隨地圖自動設定戰利品（道具與補給開啟時）</label>
          <label>消耗品 <select data-ro-mirror="#roi-loot-category-consumable"></select></label>
            <label>裝備 <select data-ro-mirror="#roi-loot-category-equipment"></select></label>
            <label>卡片 <select data-ro-mirror="#roi-loot-category-card"></select></label>
            <label>其他 <select data-ro-mirror="#roi-loot-category-other"></select></label>
            <label>本角怪物同步 <select data-ro-mirror="[data-roi-mon-mode]"></select></label>
</details>
          <details class="ro-box roi-disclosure" data-ro-section="refine"><summary>背包與精煉</summary>
            <label><input type="checkbox" data-ro-pref="quickEquip"> 顯示背包列首快速穿脫按鈕</label>
            <label><input type="checkbox" data-ro-pref="smithEntry"> 顯示已學習的神工匠技能入口</label><label><input type="checkbox" data-ro-pref="refineMaster"> 顯示背包精煉大師與神工匠入口</label>
            <small data-ro-refine-owner></small><label>精煉處理方式 <select data-ro-mirror="[data-roi-supply] [data-refine-mode]"></select></label>
            <label>安全值以上用濃縮礦 <input type="checkbox" data-ro-mirror="[data-roi-supply] [data-rich]"></label>
            <label>背景續煉 <input type="checkbox" data-ro-mirror="[data-roi-supply] [data-roi-refine-background]"></label>
            <label>包含已穿戴 <input type="checkbox" data-ro-mirror="[data-roi-supply] [data-worn]"></label>
            <label>包含綁定 <input type="checkbox" data-ro-mirror="[data-roi-supply] [data-bound]"></label>
            <label>包含插卡 <input type="checkbox" data-ro-mirror="[data-roi-supply] [data-cards]"></label>
            <label>包含鍛造 <input type="checkbox" data-ro-mirror="[data-roi-supply] [data-forged]"></label>
            <label>神工匠技能模式 <select data-ro-mirror="[data-roi-supply] [data-mode]"></select></label>
            <label>神工匠背景補料 <input type="checkbox" data-ro-mirror="[data-roi-supply] [data-restock]"></label>
            <label>失敗繼續下一件 <input type="checkbox" data-ro-mirror="[data-roi-supply] [data-continue]"></label>
</details>
          <details class="ro-box roi-disclosure" data-ro-section="warehouse"><summary>倉庫與搬運</summary>
            <label><input type="checkbox" data-ro-pref="boxEntry"> 顯示連續開箱</label>
            <label><input type="checkbox" data-ro-pref="boxDeposit"> 開箱後自動存倉</label>
            <details id="roi-old-pins" hidden><summary>舊版倉庫自選</summary>
              <p>展開遊戲內的物品詳情，按「☆ 收藏」即可加入官方 ★ 分頁。下列為舊助手的本機清單。</p>
              <label><input type="checkbox" data-ro-pref="whProtectPins"> 清倉時保護這份舊清單</label>
              <select aria-label="舊版自選物品"></select>
              <button type="button" class="roi-btn" id="roi-remove-old-pin">從舊清單移除</button>
            </details>
            <label><input type="checkbox" data-ro-pref="whAutoEquipCard"> 舊版倉庫自動保護卡片、精煉或有洞裝備（新版依遊戲保護設定）</label>
            <label><input type="checkbox" id="c-price-lock"> 掛牌價自動保護</label>
            <label>保護門檻 <input type="number" id="c-price-threshold" min="1" max="1000000000000" step="1" value="${priceOptions.threshold}"> Zeny</label>
          <label><input type="checkbox" data-ro-pref="whProtect"> 倉庫助手保護</label>
            <label><input type="checkbox" data-ro-pref="quickFavorites"> 倉庫快捷收藏</label>
            <label><input type="checkbox" data-ro-pref="cartShortcut"> Ctrl／⌘ 快捷移入手推車</label>

          <div style="font-weight:700;color:var(--roi-title-text);margin-bottom:4px;font-size:11.5px;">🔒 自訂倉庫貴重保護詞 (由你決定)</div>
          <textarea id="i-words" rows="2" placeholder="例：布里刊, 亡者遺物, 神之金屬, 鋁" style="width:100%;box-sizing:border-box;background:var(--roi-inset);color:var(--roi-text);border:1px solid var(--roi-edge);border-radius:6px;padding:6px 8px;font:inherit;font-size:11.5px;user-select:text;"></textarea>
          <button id="b-save-words" class="roi-btn roi-btn-primary" style="width:100%;margin:6px 0 8px;">💾 儲存自訂貴重詞並套用至倉庫</button>
</details>
          <details class="ro-box roi-disclosure" data-ro-section="market"><summary>攤位與查價</summary>
            <label><input type="checkbox" data-ro-pref="marketCategories"> 顯示商品分類與比價</label>
            <label><input type="checkbox" data-ro-pref="marketAutoScan"> 進入市集自動掃描全市場</label>
            <label><input type="checkbox" data-ro-pref="marketHistory"> 記錄同規格最低掛牌價（本機 7 天）</label>
            <button type="button" class="roi-btn roi-btn-sm" data-clear-market-history>清除本機價格歷史</button>
            <label><input type="checkbox" data-ro-pref="marketQuickBuy"> 搜尋結果逐筆快速購買（核對品項與數量）</label>
            <label><input type="checkbox" data-ro-pref="townScroll"> 跨城查價結果超過五筆時捲動</label>
            <label><input type="checkbox" data-ro-pref="priceSearch"> 攤位價格旁顯示查價按鈕</label>
            <label><input type="checkbox" data-ro-pref="mktUpperFold"> 收折手推車、開攤及紀錄</label>
            <label><input type="checkbox" id="c-market-min"> 只顯示同規格最低價</label>
          <label>只看收藏 <input type="checkbox" data-ro-mirror="#roi-mkt-favorites"></label>
</details>
          <details class="ro-box roi-disclosure" data-ro-section="mvp"><summary>MVP 與隊伍</summary>
            <label><input type="checkbox" data-ro-pref="rotationEntry"> 顯示原生地圖輪替助手</label><label><input type="checkbox" data-ro-pref="mvpBadge"> MVP 重生時段提示</label>
            <label><input type="checkbox" data-ro-pref="mvpMergeRoster"> 合併同帳號分身紀錄</label>
            <label><input type="checkbox" data-ro-pref="partyMoveEntry"> 顯示隊伍換圖工具</label>
            <button type="button" class="roi-btn" data-ro-rotation-options>編排 MVP 地圖輪替</button>
</details>
          <details class="ro-box roi-disclosure" data-ro-section="menu"><summary>物品右鍵與寄送</summary>
            <label><input type="checkbox" data-ro-pref="itemMenu"> 使用物品右鍵選單</label>
            <label><input type="checkbox" data-ro-pref="menuMail"> 倉庫單件與批量寄送</label>
            <label><input type="checkbox" data-ro-pref="menuSearch"> 跨城查同款</label>
            <label><input type="checkbox" data-ro-pref="menuFavorite"> 收藏</label>
            <label><input type="checkbox" data-ro-pref="menuBox"> 開箱</label>
            <label><input type="checkbox" data-ro-pref="menuHammer"> 用神工匠精練</label>
            <label><input type="checkbox" data-ro-pref="menuBatch"> 勾選同種物品</label>
            <label><input type="checkbox" data-ro-pref="menuCopy"> 複製名稱與道具 ID</label>
</details>
          <details class="ro-box roi-disclosure" data-ro-section="backup"><summary>資料與備份</summary>
            <div style="display:flex;gap:6px;">
            <button id="b-exp-json" class="roi-btn" style="flex:1;">📤 匯出備份</button>
            <button id="b-imp-json" class="roi-btn" style="flex:1;">📥 匯入還原</button>
            <input type="file" id="i-imp-file" accept=".json" style="display:none;">
          </div>
          </details>
          <div id="c-settings-status" class="roi-status" data-state="warn" role="status"></div>

        </div>
      </div>
    `;
    hud.querySelector('#i-words').value = state.customProtectWords.join(', ');
    state.renderedLootRev = -1;
    document.body.appendChild(hud);
    const mvpSlot = hud.querySelector('[data-roi-mvp-slot]');
    if (mvpRadar) mvpSlot.replaceWith(mvpRadar.button);
    else mvpSlot.remove();

    function attachBrowserMenu() {
      const menu = document.getElementById('mgm-userscript-menu');
      const slot = hud.querySelector('[data-roi-browser-menu]');
      if (!menu || menu.parentElement === slot) return Boolean(menu);
      menu.style.cssText = 'position:relative;top:auto;right:auto;z-index:2;font:12px system-ui;color:var(--roi-text);';
      slot.append(menu);
      slot.hidden = false;
      return true;
    }
    if (!attachBrowserMenu()) {
      const observer = browserMenuObserver = new MutationObserver(() => {
        if (attachBrowserMenu()) { observer.disconnect(); if (browserMenuObserver === observer) browserMenuObserver = null; }
      });
      observer.observe(document.body, { childList: true });
    }

    let yieldDismissed = false;
    const intersects = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    function syncHudYield(hudRect) {
      if (document.hidden || !hud.isConnected) return;
      const controls = [...document.querySelectorAll(hudSkillControls)]
        .filter(el => visible(el) && getComputedStyle(el).visibility === 'visible');
      const rects = controls.map(el => el.getBoundingClientRect())
        .filter(rect => rect.right > 0 && rect.bottom > 0 && rect.left < innerWidth && rect.top < innerHeight &&
          rect.right > rect.left && rect.bottom > rect.top);
      if (!controls.length) yieldDismissed = false;
      if (state.hudAutoYield === false || state.hudMin || yieldDismissed || !rects.length ||
          !rects.some(rect => intersects(rect, hudRect ??= hud.getBoundingClientRect()))) {
        hud.removeAttribute('data-roi-hud-yield');
        return;
      }

      // Keep the card in layout so the original footprint remains measurable while yielded.
      const size = 50, edge = 4; // The floating button is 46px plus two 2px borders.
      const maxX = Math.max(0, innerWidth - size - edge);
      const maxY = Math.max(0, innerHeight - size - edge);
      const xs = [maxX, edge, ...rects.map(rect => rect.left - size)];
      const ys = [edge, maxY, ...rects.map(rect => rect.bottom)];
      let spot;
      for (const y of ys) {
        if (y < 0 || y > maxY) continue;
        const x = xs.find(x => x >= 0 && x <= maxX &&
          !rects.some(rect => intersects(rect, { left: x, top: y, right: x + size, bottom: y + size })));
        if (x !== undefined) { spot = { x, y }; break; }
      }
      const left = (spot?.x ?? maxX) + 'px', top = (spot?.y ?? 0) + 'px';
      if (hud.style.getPropertyValue('--roi-hud-yield-x') !== left) hud.style.setProperty('--roi-hud-yield-x', left);
      if (hud.style.getPropertyValue('--roi-hud-yield-y') !== top) hud.style.setProperty('--roi-hud-yield-y', top);
      hud.toggleAttribute('data-roi-hud-yield', true);
    }

    function clampHud(left, top, { width, height }) {
      const edge = 4;
      const maxLeft = innerWidth - width - edge;
      const maxTop = innerHeight - height - edge;
      return {
        left: Math.min(Math.max(0, maxLeft), Math.max(edge, left)),
        top: Math.min(Math.max(0, maxTop), Math.max(edge, top))
      };
    }

    function writeHudPosition({ left, top }) {
      hud.style.right = 'auto';
      hud.style.left = left + 'px';
      hud.style.top = top + 'px';
    }

    function fitHud() {
      if (!hud.isConnected || document.hidden) return;
      const rect = hud.getBoundingClientRect();
      const { left, top } = state.hudPos || {};
      const position = clampHud(Number.isFinite(left) ? left : innerWidth - rect.width - 14,
        Number.isFinite(top) ? top : 48, rect);
      syncHudYield({ ...position, right: position.left + rect.width, bottom: position.top + rect.height });
      writeHudPosition(position);
    }

    fitHud();
    hudFit = fitHud;
    hudYield = () => syncHudYield();
    hudSizeObserver = new ResizeObserver(fitHud);
    hudSizeObserver.observe(hud);

    const bindDrag = (handle, onClick) => {
      let dragging = false, moved = false, sx = 0, sy = 0, ox = 0, oy = 0;
      const finishDrag = (e, cancelled) => {
        if (!dragging) return;
        dragging = false;
        if (e && handle.hasPointerCapture?.(e.pointerId)) {
          try { handle.releasePointerCapture(e.pointerId); } catch {}
        }
        if (moved) {
          if (!hud.hasAttribute('data-roi-hud-yield')) { savePrefs(); syncHudYield(); }
        } else if (!cancelled && onClick) onClick();
      };
      handle.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button')) return;
        dragging = true; moved = false;
        const rect = hud.getBoundingClientRect();
        sx = e.clientX; sy = e.clientY; ox = rect.left; oy = rect.top;
        handle.setPointerCapture(e.pointerId);
      });
      handle.addEventListener('pointermove', (e) => {
        if (!dragging) return;
        const dx = e.clientX - sx, dy = e.clientY - sy;
        if (Math.abs(dx) > 4 || Math.abs(dy) > 4) moved = true;
        if (!moved || hud.hasAttribute('data-roi-hud-yield')) return;
        state.hudPos = clampHud(ox + dx, oy + dy, hud.getBoundingClientRect());
        writeHudPosition(state.hudPos);
      });
      handle.addEventListener('pointerup', (e) => finishDrag(e, false));
      handle.addEventListener('pointercancel', (e) => finishDrag(e, true));
      handle.addEventListener('lostpointercapture', (e) => finishDrag(e, true));
    };

    const setMin = (m) => {
      if (!m && hud.hasAttribute('data-roi-hud-yield')) {
        yieldDismissed = true;
        syncHudYield();
        return;
      }
      if (!m) {
        clearTransientCharAlerts();
        document.getElementById('ro-fab').classList.remove('roi-stop-alert');
      }
      state.hudMin = m; savePrefs();
      document.getElementById('ro-hud-card').style.display = m ? 'none' : 'block';
      document.getElementById('ro-fab').style.display = m ? 'flex' : 'none';
      fitHud();
    };
    const fabEl = document.getElementById('ro-fab');
    bindDrag(document.getElementById('ro-drag'), null);
    bindDrag(fabEl, () => setMin(false));
    fabEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setMin(false); }
    });
    document.getElementById('ro-min-btn').onclick = () => setMin(true);

    const activateTab = (t) => {
      hud.querySelectorAll('.ro-tab[data-t]').forEach((x) => {
        x.classList.remove('active');
        x.setAttribute('aria-selected', 'false');
      });
      hud.querySelectorAll('.ro-pane').forEach((x) => x.classList.remove('active'));
      t.classList.add('active');
      t.setAttribute('aria-selected', 'true');
      document.getElementById('pane-' + t.dataset.t).classList.add('active');
      if (t.dataset.t === 'cfg') syncHudSettings(true);
      if (t.dataset.t === 'lot') renderMvpHistory();
      if (t.dataset.t === 'chr') renderChars();
    };
    hud.querySelectorAll('.ro-tab[data-t]').forEach((t) => {
      t.onclick = () => activateTab(t);
      t.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activateTab(t); }
      });
    });

    const settings = hud.querySelector('#pane-cfg');
    for (const section of settings.querySelectorAll('[data-ro-section]')) {
      const key = 'roi-settings-open:' + section.dataset.roSection;
      try { section.open = sessionStorage.getItem(key) === '1'; } catch {}
      section.ontoggle = () => { try { sessionStorage.setItem(key, section.open ? '1' : '0'); } catch {} };
    }
    settings.querySelector('[data-ro-rotation-options]').onclick = () => mvpRadar?.openRoute();
    settings.addEventListener('change', event => {
        const input = event.target.closest('[data-ro-mirror]');
        if (!input) return;
        const original = mirrorTarget(input);
        if (original && !original.disabled && (input.dataset.roMirror === '#roi-mkt-favorites' || !original.closest('[hidden]')) &&
            (!original.closest('[data-roi-supply]') || !supplySession && original.closest('[data-roi-supply]').dataset.actor === String(state.activeCharId))) {
          if (input.type === 'checkbox') { if (input.checked !== original.checked) original.click(); }
          else { original.value = input.value; original.dispatchEvent(new Event('change', { bubbles:true })); }
        }
        syncHudSettings(true);
    });
    const settingsStatus = settings.querySelector('#c-settings-status');
    settings.querySelector('[data-clear-market-history]').onclick = () => {
      if (!confirm('確定清除這個瀏覽器的市場價格歷史？收藏與保護設定會保留。')) return;
      try {
        marketHistory.clear();
        renderMarketHistory();
        settingsStatus.textContent = '已清除市場價格歷史';
      } catch { settingsStatus.textContent = '瀏覽器未允許清除本機價格歷史'; }
    };
    const bossFilter = hud.querySelector('#u-mvp-boss');
    bossFilter.onchange = () => renderMvpHistory(true);
    for (const input of settings.querySelectorAll('[data-ro-metric-pref]')) {
      input.onchange = () => {
        const key = input.dataset.roMetricPref;
        const pref = hudMetricPrefKey();
        state[pref] = input.checked ? [...new Set([...state[pref], key])] : state[pref].filter(value => value !== key);
        savePrefs();
        updateHUD();
      };
    }
    for (const button of settings.querySelectorAll('[data-ro-metric-move]')) {
      button.onclick = () => {
        const pref = hudMetricPrefKey();
        const metrics = [...state[pref]];
        const row = button.closest('[data-ro-metric-setting]');
        const from = metrics.indexOf(row.dataset.roMetricSetting);
        const to = from + Number(button.dataset.roMetricMove);
        if (from < 0 || to < 0 || to >= metrics.length) return;
        [metrics[from], metrics[to]] = [metrics[to], metrics[from]];
        const hadFocus = document.activeElement === button;
        state[pref] = metrics;
        savePrefs();
        updateHUD();
        if (hadFocus) (button.disabled ? row.querySelector('button:not(:disabled)') : button)?.focus();
      };
    }
    for (const [key, options] of [['view', hudViewOptions], ['columns', hudColumnOptions]]) {
      settings.querySelector('#c-hud-' + key).onchange = ({ target }) => {
        if (!Object.hasOwn(options, target.value)) return;
        hudLayout[key] = target.value;
        try { sessionStorage.setItem(hudViewKey, JSON.stringify(hudLayout)); }
        catch { log('hud', '無法儲存浮窗版型'); }
        updateHUD();
      };
    }
    settings.querySelector('#c-hud-number').onchange = ({ target }) => {
      if (!Object.hasOwn(hudNumberFormats, target.value)) return;
      state.hudNumberFormat = target.value;
      savePrefs();
      updateHUD();
    };
    for (const input of hud.querySelectorAll('[data-ro-char-filter]')) {
      input.onchange = () => {
        state[input.dataset.roCharFilter] = input.checked;
        savePrefs();
        renderChars();
      };
    }
    for (const input of settings.querySelectorAll('[data-ro-pref]')) {
      input.onchange = () => {
        const key = input.dataset.roPref;
        state[key] = input.checked;
        savePrefs();
        if (key === 'itemHover' || key === 'marketHover') hideTooltip();
        if (key === 'moneyColor') {
          document.documentElement.toggleAttribute('data-roi-money-off', !state.moneyColor);
          if (state.moneyColor) alignAndColorizeNativeMarkets();
        }
        if (key === 'whProtectPins') refreshWarehouse();
        if (key === 'marketHistory') { renderMarketHistory(); renderMkt(); }
        if (key === 'whAutoEquipCard') refreshWarehouse(true);
        if (key === 'boxDeposit') {
          const original = document.querySelector('[data-box-autodeposit]');
          if (original && !original.disabled) original.checked = state.boxDeposit;
        }
        if (key.startsWith('charAttention')) renderChars();
        if (key === 'mvpMergeRoster' || key === 'mvpBadge' || key === 'rotationEntry') mvpRadar?.refreshPreferences();
        if (key === 'hudAutoYield') hudYield?.();
        if (['smartPower','quickEquip','partyMoveEntry','quickFavorites','refineMaster','whProtect','marketCategories','marketAutoScan','marketQuickBuy','townScroll','priceSearch','boxEntry','smithEntry'].includes(key)) runPageRouter();
        if (key === 'mktUpperFold') syncMktMount();
      };
    }
    const bindSetting = (id, apply) => {
      settings.querySelector('#' + id).onchange = (event) => {
        settingsStatus.textContent = '';
        try { apply(event.target); }
        catch (error) { settingsStatus.textContent = error.message; }
        syncHudSettings();
      };
    };
    const oldPins = settings.querySelector('#roi-old-pins');
    oldPins.ontoggle = () => syncOldPins(settings);
    oldPins.querySelector('button').onclick = () => {
      const id = oldPins.querySelector('select').value;
      removeLegacyWarehousePin(id);
    };
    bindSetting('c-price-lock', (input) => savePriceOptions({ enabled: input.checked }));
    bindSetting('c-price-threshold', (input) => {
      const threshold = Number(input.value);
      if (!validThreshold(threshold)) {
        input.value = priceOptions.threshold;
        throw Error('保護門檻請輸入 1 至 1 兆之間的整數');
      }
      try { savePriceOptions({ threshold }); }
      finally { input.value = priceOptions.threshold; }
    });
    bindSetting('c-rare-sync', (input) => setRareAutoMap(input.checked));
    bindSetting('c-loot-sync', (input) => {
      const control = currentLootAutoControl();
      if (control && control.checked !== input.checked) control.click();
    });
    bindSetting('c-market-min', (input) => {
      mktPanel.querySelector('#roi-mkt-min').checked = input.checked;
      renderMkt();
    });
    document.getElementById('b-save-words').onclick = () => {
      let words;
      try { words = validateWords(document.getElementById('i-words').value.split(/[,，、\n]/).map((s) => s.trim()).filter(Boolean)); }
      catch (error) { alert('⚠️ ' + error.message); return; }
      state.customProtectWords = words;
      try { GM_setValue('ro_custom_protect_words_v091', words); } catch { log("hud", "自訂貴重詞儲存失敗"); }
      refreshWarehouse(true);
      alert(`✅ 已更新自訂貴重詞 (${state.customProtectWords.length} 項)！`);
    };

    document.getElementById('b-exp-json').onclick = () => {
      const payload = {
        format: 'ro-idle-lean-backup', version: 1,
        prefs: readValidatedSetting('ro_lean_prefs_v091', validatePrefs, {}),
        words: state.customProtectWords,
        wh: { marks: state.whMarks, autoLocks: state.whAutoLocks, pins: state.whPins },
        priceOptions,
        refineProfiles: readValidatedSetting(refineProfileKey, validateRefineProfiles, {}),
        favs: [...mktFavs]
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ROIdle-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    const fileInp = document.getElementById('i-imp-file');
    document.getElementById('b-imp-json').onclick = () => fileInp.click();
    fileInp.onchange = async () => {
      try {
        const f = fileInp.files[0]; if (!f) return;
        if (!Number.isSafeInteger(f.size) || f.size < 1 || f.size > MAX_BACKUP_BYTES) throw Error('備份大小上限為 2 MB');
        const text = await f.text();
        if (fileInp.files[0] !== f) return;
        if (new TextEncoder().encode(text).length > MAX_BACKUP_BYTES) throw Error('備份大小上限為 2 MB');
        const writes = prepareBackupWrites(JSON.parse(text));
        commitBackupWrites(writes);
        alert('✅ 備份匯入成功，即將重新載入頁面！');
        location.reload();
      } catch (e) { alert('⚠️ 匯入失敗：' + e.message); }
    };

    const bPause = document.getElementById('b-pause');
    bPause.onclick = () => {
      if (!state.paused) { state.accMs += Date.now() - state.lastResumed; state.paused = true; bPause.textContent = '▶️ 繼續監測'; bPause.className = 'roi-btn roi-btn-ok'; }
      else { state.lastResumed = Date.now(); state.paused = false; bPause.textContent = '⏸️ 暫停監測'; bPause.className = 'roi-btn roi-btn-warn'; }
      combatHitMeter.interrupt(Date.now());
      updateHUD();
    };
    document.getElementById('b-reset').onclick = () => {
      combatHitMeter.reset();
      state.accMs = 0; state.lastResumed = Date.now(); state.kills = 0; state.bexp = 0; state.jexp = 0; state.dmgSum = 0; state.hits = 0; state.maxDmg = 0; state.damageTaken = 0; state.pickupQty = 0; state.missed = 0;
      state.loot = Object.create(null); state.lootRev++; state.renderedLootRev = -1;
      if (state.activeCharId) state.initZenyMap[state.activeCharId] = state.curZeny;
      document.getElementById('u-llist').innerHTML = '尚無撿取紀錄...';
      updateHUD();
    };
  }

  let hudRefs = null;
  function getHudRefs() {
    if (hudRefs && hudRefs.bexp?.isConnected) return hudRefs;
    const bexp = document.getElementById('u-bexp');
    if (!bexp) return null;
    hudRefs = {
      name: document.getElementById('u-name'),
      time: document.getElementById('u-time'),
      bexp,
      jexp: document.getElementById('u-jexp'),
      kph: document.getElementById('u-kph'),
      total: document.getElementById('u-total'),
      peak: document.getElementById('u-peak'),
      hits: document.getElementById('u-hits'),
      hitRate: document.getElementById('u-hitRate'),
      taken: document.getElementById('u-taken'),
      pickups: document.getElementById('u-pickups'),
      zeny: document.getElementById('u-zeny'),
      miss: document.getElementById('u-miss'),
      llist: document.getElementById('u-llist'),
      rlist: document.getElementById('u-rlist')
    };
    return hudRefs;
  }

  const fmt = (n) => n >= 1e8 ? (n / 1e8).toFixed(2) + '億' : n >= 1e4 ? (n / 1e4).toFixed(1) + '萬' : Math.round(n).toLocaleString();
  function formatHudNumber(value, format) {
    const absolute = Math.abs(value);
    const unit = format === 'auto' ? absolute >= 1e8 ? 'yi' : 'wan' : format;
    if (unit === 'yi' && absolute >= 1e8) return (value / 1e8).toFixed(2) + '億';
    if (unit === 'wan' && absolute >= 1e4) return (value / 1e4).toFixed(1) + '萬';
    return Math.round(value).toLocaleString('zh-TW');
  }

  function setHudText(el, value) {
    if (el && el.textContent !== value) el.textContent = value;
  }

  function updateHUD() {
    if (document.hidden || state.hudMin) return;
    syncHudSettings();
    const refs = getHudRefs();
    if (!refs) return;
    const monitoredMs = state.accMs + (state.paused ? 0 : Date.now() - state.lastResumed);
    const sec = Math.max(1, Math.floor(monitoredMs / 1000)), hrs = sec / 3600;
    const grid = document.getElementById('roi-hud-metrics');
    const metrics = state[hudMetricPrefKey()];
    if (grid.dataset.view !== hudLayout.view) grid.dataset.view = hudLayout.view;
    if (grid.dataset.columns !== hudLayout.columns) grid.dataset.columns = hudLayout.columns;
    if (refs.metrics !== metrics) {
      const cards = new Map([...grid.children].map((box) => [box.dataset.roiMetric, box]));
      const shown = new Set(metrics);
      for (const [key, box] of cards) {
        box.hidden = !shown.has(key);
      }
      orderHudRows(grid, metrics.map((key) => cards.get(key)).filter(Boolean));
      refs.metrics = metrics;
    }
    const number = (value) => formatHudNumber(value, state.hudNumberFormat);
    const progress = document.getElementById('roi-craft-progress');
    if (progress) {
      const message = Date.now() - state.craftProgressAt < 30000 && state.craftProgress ? '最近回報：' + state.craftProgress : '';
      if (progress.hidden !== !message) progress.hidden = !message;
      setHudText(progress, message);
    }
    setHudText(refs.name, state.activeCharName);
    setHudText(refs.time, `${state.paused ? '⏸️ ' : '⏱️ '}${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`);
    setHudText(refs.bexp, number(state.bexp / hrs));
    setHudText(refs.jexp, number(state.jexp / hrs));
    setHudText(refs.kph, `${number(state.kills / hrs)}/h (${number(state.kills)})`);
    setHudText(refs.total, number(state.dmgSum));
    setHudText(refs.peak, number(state.maxDmg));
    setHudText(refs.hits, number(state.hits));
    const combatRate = combatHitMeter.rate;
    setHudText(refs.hitRate, combatRate === null ? '—' : combatRate.toLocaleString('zh-TW', { maximumFractionDigits: 2 }) + ' 次/秒');
    setHudText(refs.taken, number(state.damageTaken));
    setHudText(refs.pickups, number(state.pickupQty));
    renderMvpHistory();
    const initZ = state.initZenyMap[state.activeCharId] ?? state.curZeny, diff = state.curZeny - initZ;
    const money = state.hudNumberFormat === 'auto' ? (value) => value.toLocaleString('zh-TW') : number;
    setHudText(refs.zeny, `${money(state.curZeny)} Z (${diff >= 0 ? '+' : ''}${money(diff)})`);
    setHudText(refs.miss, `${number(state.missed)} 次`);

    if (state.lootRev !== state.renderedLootRev) {
      state.renderedLootRev = state.lootRev;
      const lEntries = Object.entries(state.loot).sort((a, b) => b[1] - a[1]);
      if (lEntries.length) refs.llist.replaceChildren(...lEntries.map(([name, qty]) => {
        const row = element('div', null, 'display:flex;justify-content:space-between;border-bottom:1px dashed var(--roi-divider);padding:3px 0;');
        row.append(element('span', name), element('b', `×${qty}`, 'color:var(--roi-success)'));
        return row;
      }));
    }
    const list = refs.rlist;
    const pending = Math.min(state.rares.length, state.rareRev - Number(list.dataset.rev || 0));
    if (pending > 0) {
      if (!list.children.length) list.textContent = '';
      const rows = state.rares.slice(0, pending).map((line) => element('div', line));
      list.prepend(...rows);
      while (list.children.length > rareLimit) list.lastElementChild.remove();
      list.dataset.rev = state.rareRev;
    }
  }

  function renderMvpHistory(force = false) {
    const pane = document.querySelector('#pane-lot.active');
    if (!pane) return;
    const filter = pane.querySelector('#u-mvp-boss');
    const actor = state.activeCharId;
    const history = mvpBattleHistory.get(actor);
    const key = `${actor}/${history?.rev ?? 0}`;
    if (!force && filter.dataset.roiHistoryKey === key) return;
    const entries = history?.entries ?? [];
    const combat = history?.combat ?? new Map();
    const selected = filter.dataset.roiActor === String(actor) ? filter.value : '';
    if (filter.dataset.roiHistoryKey !== key) {
      const bosses = [...new Set([...entries.map(entry => entry.boss), ...combat.keys()])].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
      const names = ['', ...bosses];
      if (filter.options.length !== names.length || names.some((name, i) => filter.options[i]?.value !== name)) {
        filter.replaceChildren(new Option('全部 MVP', ''), ...bosses.map(boss => new Option(boss, boss)));
      }
      filter.value = bosses.includes(selected) ? selected : '';
      filter.dataset.roiActor = String(actor);
      filter.dataset.roiHistoryKey = key;
    }
    const summaries = [...combat].filter(([boss]) => !filter.value || boss === filter.value);
    const summary = pane.querySelector('#u-mvp-combat');
    summary.replaceChildren(...summaries.map(([boss, stats]) => element('div',
      `${boss} · 輸出 ${fmt(stats.damage)} · 傷害 ${fmt(stats.hits)} 次 · 承傷 ${fmt(stats.taken)}`)));
    const shown = entries.filter(entry => !filter.value || entry.boss === filter.value);
    const render = (id, rows, empty) => {
      const target = pane.querySelector(id);
      if (!rows.length) { target.textContent = empty; return; }
      target.replaceChildren(...rows.map(entry => element('div', entry.text)));
    };
    render('#u-mvp-battles', shown.filter(entry => entry.kind === 'battle'), '尚無 MVP 戰鬥結果');
    render('#u-mvp-loot', shown.filter(entry => entry.hasLoot), '尚無可辨識來源的 MVP 掉落');
  }

  function recordCharAlert(id, reason) {
    if (!id) return;
    if (state.charAlerts[id]?.reason !== '已停止掛機') state.charAlerts[id] = { reason, at: Date.now() };
    if (state.hudMin) document.getElementById('ro-fab')?.classList.add('roi-stop-alert');
  }
  function clearTransientCharAlerts(id, before = Infinity) {
    let changed = false;
    for (const [key, alert] of Object.entries(state.charAlerts)) {
      if ((id != null && String(id) !== key) || alert.reason === '已停止掛機' || alert.at > before) continue;
      delete state.charAlerts[key];
      changed = true;
    }
    if (changed) {
      if (!Object.keys(state.charAlerts).length) document.getElementById('ro-fab')?.classList.remove('roi-stop-alert');
      renderChars();
    }
  }
  let charMaps = null, charMapsRequested = false;
  function renderChars() {
    const box = document.getElementById('u-clist'); if (!box) return;
    if (!charMapsRequested && box.closest('.ro-pane.active') && state.chars.some((c) => c.mapId && !Object.hasOwn(TOWN_NAMES, c.mapId))) {
      charMapsRequested = true;
      Promise.resolve().then(loadLootPack).then((pack) => {
        charMaps = pack.maps;
        renderChars();
      }).catch(() => log('hud', '無法載入地圖名稱'));
    }
    for (const input of document.querySelectorAll('#roi-char-filters [data-ro-char-filter]')) {
      input.checked = state[input.dataset.roCharFilter];
    }
    const balance = (id) => Object.hasOwn(state.charZenyMap, id) && Number.isFinite(state.charZenyMap[id]) ? state.charZenyMap[id] : null;
    let sum = 0, pending = 0;
    for (const { id } of state.chars) {
      const value = balance(id);
      if (value === null) pending++;
      else sum += value;
    }
    document.getElementById('u-tzeny').textContent = !state.charRosterLoaded || (pending && pending === state.chars.length)
      ? '待同步' : sum.toLocaleString('zh-TW') + ' Z' + (pending ? `（${pending} 角待同步）` : '');
    const needsAttention = (c) => !c.running || Boolean(state.charAlerts[c.id]);
    const shown = state.charAttentionOnly ? state.chars.filter(needsAttention) : [...state.chars];
    if (state.charAttentionFirst) shown.sort((a, b) => Number(needsAttention(b)) - Number(needsAttention(a)));
    if (!shown.length) {
      box.textContent = state.charAttentionOnly && state.chars.length ? '目前沒有停止或異常的分身'
        : state.charRosterLoaded ? '沒有分身資料' : '同步中…';
      return;
    }
    box.replaceChildren(...shown.map((c) => {
      const row = element('div', null, `border-left-color:${c.running ? 'var(--roi-success)' : 'var(--roi-danger)'}`);
      row.className = 'ro-char-row';
      const detail = element('div');
      const map = charMaps?.get(c.mapId)?.name || (Object.hasOwn(TOWN_NAMES, c.mapId) && TOWN_NAMES[c.mapId]) || c.mapId || '—';
      const zeny = balance(c.id);
      const summary = element('div', `📍 ${map} ｜ 💰 ${zeny === null ? '待同步' : zeny.toLocaleString('zh-TW') + ' Z'}`, 'font-size:11px;color:var(--roi-muted);margin-top:2px;font-variant-numeric:tabular-nums;');
      if (c.mapId && c.mapId !== map) summary.title = c.mapId;
      detail.append(element('b', c.name), element('small', ` (Lv.${c.baseLv}/${c.jobLv})`, 'color:var(--roi-muted)'), summary);
      const alert = state.charAlerts[c.id];
      if (alert) {
        detail.append(element('small', '⚠ ' + alert.reason, 'color:var(--roi-danger);font-weight:600;'));
        if (alert.reason !== '已停止掛機') row.onclick = () => clearTransientCharAlerts(c.id);
      }
      const badge = element('b', c.running ? '🟢 掛機' : '🔴 停止', `color:${c.running ? 'var(--roi-success)' : 'var(--roi-danger)'};background:${c.running ? 'var(--roi-ok-soft)' : 'var(--roi-danger-soft)'}`);
      badge.className = 'ro-status-pill';
      row.append(detail, badge);
      return row;
    }));
  }
