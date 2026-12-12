
  let mktView = true;
  let marketSessionHost = null;
  let mktListings = [], mktCrossMap = new Map(), mktPrevPrices = new Map(), mktKeyMap = new Map();
  let mktFavs = new Set(readValidatedSetting('roi-favorites-v1', validateFavorites, []));
  const mktPanel = document.createElement('fieldset');
  mktPanel.className = 'xp-group'; mktPanel.dataset.roiMarketBrowser = ''; mktPanel.style.cssText = 'grid-column:1/-1;min-width:0;'; mktPanel.hidden = true;
  if (!document.querySelector('style[data-roi-market-style]')) {
    const mktStyle = document.createElement('style');
    mktStyle.dataset.roiMarketStyle = '';
    mktStyle.textContent = `
      #roi-mkt-rows { container:roi-prices / inline-size; }
      .roi-mkt-head, .roi-mkt-row { display:grid; grid-template-columns:minmax(0,1fr) 205px 66px 140px; gap:6px; padding:6px 10px; align-items:center; font-size:12px; }
      .roi-mkt-head { position:sticky; top:0; z-index:1; background:var(--roi-panel); border-bottom:1px solid var(--roi-edge); color:var(--roi-muted); font-size:11px; font-weight:700; }
      .roi-mkt-row { border-bottom:1px solid var(--roi-divider); }
      .roi-mkt-row > :nth-child(2), .roi-mkt-row > :nth-child(3) { font-variant-numeric:tabular-nums; }
      .roi-mkt-row > :nth-child(2) { display:flex; align-items:center; justify-content:flex-end; flex-wrap:wrap; gap:3px 0; min-width:0; }
      @container roi-prices (max-width:680px) {
        .roi-mkt-head { display:none; }
        .roi-mkt-row { grid-template-columns:minmax(0,1fr) minmax(0,205px); row-gap:4px; }
        .roi-mkt-row > :nth-child(1) { grid-column:1; }
        .roi-mkt-row > :nth-child(2) { grid-column:2; grid-row:1; }
        .roi-mkt-row > :nth-child(3) { grid-column:2; grid-row:2; font-size:11px; color:var(--roi-muted); }
        .roi-mkt-row > :nth-child(4) { grid-column:1; grid-row:2; font-size:11px; }
      }
      @container roi-prices (max-width:400px) {
        .roi-mkt-row { grid-template-columns:1fr auto; }
        .roi-mkt-row > :nth-child(1) { grid-column:1 / -1; }
        .roi-mkt-row > :nth-child(2) { grid-column:1; grid-row:2; justify-content:flex-start; }
        .roi-mkt-row > :nth-child(4) { grid-column:1 / -1; grid-row:3; }
      }
      #roi-mkt-tabs [aria-pressed="true"] { background:var(--roi-selected); border-color:var(--roi-frame); color:var(--roi-title-text); font-weight:700; }
      fieldset[data-roi-vending-search] { order:-2;grid-column:1 / -1; }
      [data-roi-market-browser] { order:-1; }
      #roi-mkt-history { margin:6px 0; padding:8px; border:1px solid var(--roi-edge); border-radius:var(--roi-radius-sm); background:var(--roi-panel); font-size:12px; line-height:1.55; }
      #roi-mkt-history[hidden] { display:none; }
      [data-roi-search-buy] > input[type=number], [data-roi-search-buy] > button:not([data-roi-buy]) { display:none !important; }
      .roi-market-help { margin:4px 0 10px;color:var(--roi-muted);font-size:12px; }
      .roi-market-tools { display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:8px; }
      #roi-mkt-q { flex:1 1 13em;min-width:0; }
      [data-roi-browse-switch] { display:inline-flex;flex-wrap:wrap;gap:4px;margin-inline-start:6px; }
      [data-roi-browse-switch] [aria-pressed="true"] { font-weight:bold;background:var(--roi-selected);border-color:var(--roi-frame); }
      .roi-flash-highlight { outline:2px solid var(--roi-warning) !important; background:var(--roi-warn-soft) !important; }
    `;
    (document.head || document.documentElement).append(mktStyle);
  }

  const upperFoldBtn = document.createElement('button');
  upperFoldBtn.type = 'button'; upperFoldBtn.className = 'xp-btn small'; upperFoldBtn.dataset.roiUpperFold = ''; upperFoldBtn.style.marginLeft = '8px';
  upperFoldBtn.onclick = () => { state.mktUpperFold = !state.mktUpperFold; savePrefs(); syncMktMount(); };

  const tooltip = document.createElement('div');
  tooltip.id = 'roi-item-hover-tooltip';
  tooltip.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;display:none;width:320px;box-sizing:border-box;max-width:calc(100vw - 12px);max-height:calc(100vh - 12px);overflow:auto;overscroll-behavior:contain;overflow-wrap:anywhere;background:var(--roi-surface);color:var(--roi-text);border:1px solid var(--roi-frame);border-radius:var(--roi-radius);padding:11px 13px;box-shadow:0 12px 28px var(--roi-shadow);font-size:12px;line-height:1.45;contain:layout style;will-change:transform;';
  document.body.appendChild(tooltip);
  let hoverPoint = null;
  let tooltipVisible = false;
  let tooltipSize = null;
  let tooltipScrollable = false;
  let isScrollingPage = false;
  let scrollIdleTimer = null;
  let hoverRafId = 0;
  let pendingHoverEvent = null;

  function hideTooltip() {
    if (!tooltipVisible) return;
    tooltipVisible = false;
    tooltip.style.display = 'none';
    lastHoveredTarget = null;
  }

  function positionTooltip(recalcSize = false) {
    if (!hoverPoint || !tooltipVisible) return;
    if (recalcSize || !tooltipSize) {
      const rect = tooltip.getBoundingClientRect();
      tooltipSize = { width: rect.width, height: rect.height };
      tooltipScrollable = tooltip.scrollHeight > tooltip.clientHeight + 1;
      tooltip.style.pointerEvents = tooltipScrollable ? 'auto' : 'none';
    }
    const { x, y } = hoverPoint;
    const { width, height } = tooltipSize;
    const edge = 6;
    const place = (point, size, space) => {
      const after = point + 12;
      const preferred = after + size <= space - edge ? after : point - 12 - size;
      return Math.max(edge, Math.min(space - edge - size, preferred));
    };
    const left = Math.round(place(x, width, innerWidth));
    const top = Math.round(place(y, height, innerHeight));
    tooltip.style.transform = `translate3d(${left}px,${top}px,0)`;
  }

  function showTooltip(e) {
    hoverPoint = { x: e.clientX, y: e.clientY };
    if (!tooltipVisible) {
      tooltipVisible = true;
      tooltip.style.display = 'block';
    }
    if (tooltipScrollable) tooltip.scrollTop = 0;
    positionTooltip(true);
  }

  window.addEventListener('resize', () => {
    tooltipSize = null;
    positionTooltip(true);
  }, { passive: true });
  window.addEventListener('scroll', (e) => {
    if (tooltip.contains(e.target instanceof Node ? e.target : null)) return;
    isScrollingPage = true;
    clearTimeout(scrollIdleTimer);
    scrollIdleTimer = setTimeout(() => { isScrollingPage = false; }, 110);
    if (hoverRafId) { cancelAnimationFrame(hoverRafId); hoverRafId = 0; pendingHoverEvent = null; }
    hideTooltip();
  }, { capture: true, passive: true });

  const CAT_TABS = { all: '全部', card: '🃏 卡片', weapon: '🗡️ 武器', armor: '🛡️ 防具/飾品', consumable: '🧪 消耗品', material: '🪨 材料' };

  const descLinesCache = new Map();
  function formatItemDescLines(rawDesc, currentRefine = 0) {
    if (!rawDesc) return [];
    const cacheKey = `${currentRefine}|${Array.isArray(rawDesc) ? rawDesc.join('\n') : rawDesc}`;
    const cached = descLinesCache.get(cacheKey);
    if (cached) return cached;
    const chunks = Array.isArray(rawDesc)
      ? rawDesc.map((x) => clean(x))
      : String(rawDesc).split(/\r?\n|\s*｜\s*/).map((x) => clean(x));
    const lines = [];
    for (const chunk of chunks) {
      if (!chunk) continue;
      const parts = chunk.split(/(?=精煉\s*\+\s*\d+\s*[:：])/).map((s) => s.trim()).filter(Boolean);
      for (const part of parts) {
        const metaMatch = part.match(/^([^:：]+?,(?:武器等級|防禦力?|攻擊力?)[^:：]*?)(?:\s+((?:STR|AGI|VIT|INT|DEX|LUK|ATK|MATK|DEF|MDEF|HIT|FLEE|CRI|ASPD|HP|SP|MaxHP|MaxSP|精煉|對|受到|物理|魔法|技能|攻擊|施法|詠唱|移動|無視|不會|可使用|裝備).*))?$/i);
        if (metaMatch && !/^精煉\s*\+/.test(part)) {
          const baseSpec = metaMatch[1].split(',').map((s) => s.trim()).filter(Boolean).join(' ｜ ');
          if (baseSpec) lines.push({ text: baseSpec, type: 'meta' });
          if (metaMatch[2]) {
            const subEffects = metaMatch[2].split(/(?=(?:STR|AGI|VIT|INT|DEX|LUK|MaxHP|MaxSP|ATK|MATK|DEF|MDEF|HIT|FLEE|CRI|ASPD)\s*[+-]\s*\d+%?)/g).map((s) => s.trim()).filter(Boolean);
            for (const eff of subEffects) lines.push({ text: eff, type: 'effect' });
          }
          continue;
        }
        const refMatch = part.match(/^精煉\s*\+\s*(\d+)\s*[:：]\s*(.+)$/);
        if (refMatch) {
          const lvl = Number(refMatch[1]);
          const body = refMatch[2].trim();
          lines.push({
            text: `精煉 +${lvl}：${body}`,
            type: 'refine',
            refineLv: lvl,
            active: currentRefine > 0 && currentRefine >= lvl
          });
          continue;
        }
        lines.push({ text: part, type: 'effect' });
      }
    }
    if (descLinesCache.size > 600) descLinesCache.clear();
    descLinesCache.set(cacheKey, lines);
    return lines;
  }

  function renderDescBlock(container, rawDesc, currentRefine = 0, baseColor = 'var(--roi-text)', fontSize = '11px') {
    const items = formatItemDescLines(rawDesc, currentRefine);
    if (!items.length) return;
    const list = element('div', null, `display:flex;flex-direction:column;gap:3px;font-size:${fontSize};line-height:1.45;`);
    for (const item of items) {
      if (item.type === 'meta') {
        const metaEl = element('div', `📋 ${item.text}`, 'color:var(--roi-info);font-size:10.5px;padding-bottom:3px;margin-bottom:1px;border-bottom:1px dashed var(--roi-divider);');
        list.append(metaEl);
      } else if (item.type === 'refine') {
        const isCur = currentRefine > 0 && currentRefine === item.refineLv;
        const row = element(
          'div',
          `${isCur ? '▶ ' : '• '}${item.text}`,
          isCur
            ? 'color:var(--roi-warning);font-weight:bold;background:var(--roi-warn-soft);padding:2px 6px;border-radius:4px;border-left:2px solid var(--roi-warning);'
            : item.active
              ? 'color:var(--roi-success);padding-left:4px;'
              : 'color:var(--roi-muted);padding-left:4px;'
        );
        list.append(row);
      } else {
        list.append(element('div', `• ${item.text}`, `color:${baseColor};padding-left:2px;`));
      }
    }
    container.append(list);
  }

  function resolveItemMeta(numId) {
    const dbInfo = ITEM_DETAIL_DB.get(numId) || {};
    const packItem = PACK_ITEMS_MAP?.get(numId);
    if (!packItem) return dbInfo;
    const rawDesc = packItem.description ?? packItem.effect ?? packItem.desc ?? '';
    const descText = Array.isArray(rawDesc) ? rawDesc.map(clean).filter(Boolean).join('\n') : clean(rawDesc);
    const slotCount = Array.isArray(packItem.slots)
      ? (typeof packItem.cardSlots === 'number' ? packItem.cardSlots : undefined)
      : (typeof packItem.slots === 'number' ? packItem.slots : packItem.cardSlots);
    return {
      name: dbInfo.name || (packItem.name ? clean(packItem.name) : undefined),
      atk: dbInfo.atk ?? (packItem.atk != null ? Number(packItem.atk) : undefined),
      matk: dbInfo.matk ?? (packItem.matk != null ? Number(packItem.matk) : undefined),
      def: dbInfo.def ?? (packItem.def != null ? Number(packItem.def) : undefined),
      mdef: dbInfo.mdef ?? (packItem.mdef != null ? Number(packItem.mdef) : undefined),
      wLv: dbInfo.wLv ?? (packItem.weaponLevel != null ? Number(packItem.weaponLevel) : undefined),
      weight: dbInfo.weight ?? (packItem.weight != null ? Number(packItem.weight) : undefined),
      reqLv: dbInfo.reqLv ?? (packItem.equipLevel ?? packItem.requiredLevel),
      cardSlots: slotCount,
      desc: descText || (!isPollutedDesc(dbInfo.desc) ? dbInfo.desc : undefined)
    };
  }

  function populateRichTooltip(data) {
    ensurePackItemsLoaded();
    const numId = Number(data.id);
    const { cat, sub } = classifyItem(numId, data.base || '');
    const dbInfo = resolveItemMeta(numId);
    const slots = data.slots ?? dbInfo.cardSlots ?? SLOTS_MAP.get(numId) ?? 0;
    const cards = (data.cards || []).filter(Boolean);
    const nodes = [];

    const hasCards = cards.length > 0;
    const isRefined = (data.refine || 0) > 0;
    tooltip.style.borderColor = hasCards ? 'var(--roi-warning)' : isRefined ? 'var(--roi-info)' : 'var(--roi-frame)';
    const header = element('div', null, 'display:flex;align-items:center;gap:9px;border-bottom:1px solid var(--roi-divider);padding-bottom:8px;margin-bottom:8px;');
    const iconWrap = element('div', null, `position:relative;width:34px;height:34px;display:flex;align-items:center;justify-content:center;background:var(--roi-panel);border-radius:8px;border:1px solid ${hasCards ? 'var(--roi-warning)' : isRefined ? 'var(--roi-info)' : 'var(--roi-edge-soft)'};flex-shrink:0;`);
    const icon = element('img', null, 'width:26px;height:26px;object-fit:contain;');
    icon.src = `/client/item/${numId}.png`;
    iconWrap.append(icon);
    const titleBox = element('div', null, 'min-width:0;flex:1;');
    const titleLine = element('div', data.name || data.base || dbInfo.name || `道具 #${numId}`, `font-weight:bold;font-size:13.5px;color:${hasCards ? 'var(--roi-warning)' : isRefined ? 'var(--roi-info)' : 'var(--roi-text)'};line-height:1.3;`);
    titleLine.append(element('small', ` #${numId}`, 'color:var(--roi-muted);font-weight:normal;'));
    const subLine = element('div', null, 'display:flex;flex-wrap:wrap;align-items:center;gap:4px;font-size:11px;color:var(--roi-muted);margin-top:2px;');
    const typePill = element('span', SUB_LABELS[sub] || CAT_TABS[cat] || cat, 'background:var(--roi-warn-soft);color:var(--roi-warning);border:1px solid color-mix(in srgb,var(--roi-warning) 40%,var(--roi-edge));padding:0 5px;border-radius:4px;font-weight:bold;');
    subLine.append(typePill);
    const wLv = dbInfo.wLv || (cat === 'weapon' ? WLV_MAP.get(numId) : null);
    if (wLv) subLine.append(element('span', `Lv.${wLv}武器`, 'color:var(--roi-text);'));
    if (dbInfo.reqLv) subLine.append(element('span', `需求Lv.${dbInfo.reqLv}`, 'color:var(--roi-muted);'));
    if (dbInfo.weight != null) subLine.append(element('span', `重量 ${dbInfo.weight}`, 'color:var(--roi-muted);'));
    titleBox.append(titleLine, subLine);
    header.append(iconWrap, titleBox);
    nodes.push(header);

    if (dbInfo.atk || dbInfo.matk || dbInfo.def || dbInfo.mdef || dbInfo.desc || data.rawSpecText) {
      const statBox = element('div', null, 'background:var(--roi-panel);padding:7px 9px;border-radius:7px;margin-bottom:7px;border:1px solid var(--roi-edge-soft);font-size:11.5px;');
      const statParts = [
        dbInfo.atk ? `⚔️ ATK ${dbInfo.atk}` : '',
        dbInfo.matk ? `🔮 MATK ${dbInfo.matk}` : '',
        dbInfo.def ? `🛡️ DEF ${dbInfo.def}` : '',
        dbInfo.mdef ? `✨ MDEF ${dbInfo.mdef}` : ''
      ].filter(Boolean);
      if (statParts.length) statBox.append(element('div', statParts.join(' ｜ '), 'color:var(--roi-text);font-weight:bold;margin-bottom:5px;'));
      if (dbInfo.desc) renderDescBlock(statBox, dbInfo.desc, Number(data.refine) || 0, 'var(--roi-text)', '11px');
      if (data.rawSpecText) statBox.append(element('div', `✨ ${data.rawSpecText}`, 'color:var(--roi-success);font-size:11px;margin-top:4px;padding-top:3px;border-top:1px dashed var(--roi-divider);'));
      nodes.push(statBox);
    }

    const maxSlots = Math.max(slots, cards.length);
    if (maxSlots > 0 && data.cardsKnown === false) {
      nodes.push(element('div', `💎 插槽 ${maxSlots} 洞（目前清單未提供插卡明細）`, 'font-size:11px;color:var(--roi-info);margin-bottom:6px;'));
    }
    if (maxSlots > 0 && data.cardsKnown !== false) {
      const cardBox = element('div', null, 'background:var(--roi-panel);padding:7px 9px;border-radius:7px;border:1px solid color-mix(in srgb,var(--roi-warning) 40%,var(--roi-edge));margin-bottom:7px;');
      const cardHeader = element('div', null, 'display:flex;justify-content:space-between;align-items:center;font-size:11px;color:var(--roi-warning);margin-bottom:5px;font-weight:bold;');
      cardHeader.append(
        element('span', `💎 卡片插槽 (${cards.length} / ${maxSlots})`),
        element('span', cards.length ? '已插卡強化' : '尚未插卡', `font-size:10px;padding:1px 5px;border-radius:4px;background:${cards.length ? 'var(--roi-warn-soft)' : 'var(--roi-inset)'};color:${cards.length ? 'var(--roi-warning)' : 'var(--roi-muted)'};`)
      );
      cardBox.append(cardHeader);
      for (let idx = 0; idx < maxSlots; idx++) {
        const cid = cards[idx];
        if (cid) {
          const cInfo = resolveItemMeta(cid);
          const cName = cInfo.name || ITEM_NAME_CACHE.get(cid) || `卡片 #${cid}`;
          const cRow = element('div', null, `display:flex;align-items:flex-start;gap:6px;padding:4px 0;${idx ? 'border-top:1px dashed var(--roi-divider);' : ''}`);
          const cIcon = element('img', null, 'width:18px;height:18px;object-fit:contain;margin-top:1px;flex-shrink:0;');
          cIcon.src = `/client/item/${cid}.png`;
          const cDetail = element('div', null, 'flex:1;min-width:0;');
          const cTitle = element('div', cName, 'font-weight:bold;color:var(--roi-warning);font-size:11.5px;');
          cDetail.append(cTitle);
          if (cInfo.desc) {
            const cDescWrap = element('div', null, 'margin-top:2px;');
            renderDescBlock(cDescWrap, cInfo.desc, 0, 'var(--roi-success)', '10.5px');
            cDetail.append(cDescWrap);
          } else {
            cDetail.append(element('div', '（卡片效果說明尚未載入）', 'color:var(--roi-muted);font-size:10px;margin-top:1px;'));
          }
          cRow.append(cIcon, cDetail);
          cardBox.append(cRow);
        } else {
          const emptyRow = element('div', null, `display:flex;align-items:center;gap:6px;padding:3px 0;color:var(--roi-muted);font-size:11px;${idx ? 'border-top:1px dashed var(--roi-divider);' : ''}`);
          emptyRow.append(element('span', '◇', 'color:var(--roi-muted);'), element('span', `空插槽 [${idx + 1}]（未插卡）`));
          cardBox.append(emptyRow);
        }
      }
      nodes.push(cardBox);
    }

    if (data.price) {
      const foot = element('div', null, 'display:flex;justify-content:space-between;align-items:center;gap:8px;padding-top:6px;border-top:1px solid var(--roi-divider);font-size:11px;color:var(--roi-muted);');
      const sellerText = `🏪 ${data.seller || '露天攤位'}${data.city ? ` (${TOWN_NAMES[data.city] || data.city})` : ''}`;
      const priceText = data.qty && data.qty > 1
        ? `單價 ${data.price.toLocaleString()} Z × ${data.qty} = ${(data.price * data.qty).toLocaleString()} Z`
        : `售價 ${data.price.toLocaleString()} Z`;
      foot.append(
        element('span', sellerText, 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'),
        element('b', priceText, 'color:var(--roi-success);white-space:nowrap;')
      );
      nodes.push(foot);
    }

    tooltip.replaceChildren(...nodes);
  }

  mktPanel.innerHTML = `
    <legend class="legend" id="roi-mkt-leg">露天市集 </legend>
    <p class="roi-market-help">要使用遊戲原本的攤位頁，請點上方「原生攤位」。</p>
    <div class="roi-market-tools">
      <input type="search" id="roi-mkt-q" class="roi-input" aria-label="篩選已載入的商品或插卡" placeholder="搜尋商品或插卡名稱">
      <select id="roi-mkt-sort" class="roi-select" aria-label="商品排序"><option value="asc">價格低到高</option><option value="desc">價格高到低</option><option value="name">名稱</option></select>
      <label class="roi-chip"><input type="checkbox" id="roi-mkt-all"> 全市場（每輪完成 15 秒後更新）</label>
      <label class="roi-chip"><input type="checkbox" id="roi-mkt-min" checked> 同規格最低</label>
      <label class="roi-chip"><input type="checkbox" id="roi-mkt-favorites"> 只看收藏</label>
      <label class="roi-chip" title="比較兩輪完整全市場掃描，顯示新增、改價與庫存變動"><input type="checkbox" id="roi-mkt-delta" disabled> 只看變動</label>
    </div>
    <div role="group" aria-label="商品分區" id="roi-mkt-tabs" style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px;"></div>
    <label id="roi-mkt-sub-wrap" style="display:inline-flex;align-items:center;gap:6px;margin-bottom:6px;font-size:12px;" hidden>細分類 <select id="roi-mkt-sub" class="roi-select"></select></label>
    <div id="roi-mkt-scan-status"></div>
    <div id="roi-mkt-history" hidden role="region" aria-label="同規格價格歷史"></div>
    <div id="roi-mkt-status" class="roi-status" data-tone="info" style="margin-bottom:6px;">目前城鎮攤位快照｜指到裝備可看精煉加成與插卡詳情，點 🔍 可切回原生購買</div>
    <div id="roi-mkt-rows" style="max-height:60vh;overflow:auto;border:1px solid var(--roi-edge);border-radius:var(--roi-radius-sm);background:var(--roi-surface);color:var(--roi-text);"></div>
  `;

  const mktRowsBox = mktPanel.querySelector('#roi-mkt-rows');
  const marketTabs = mktPanel.querySelector('#roi-mkt-tabs');
  const marketSub = mktPanel.querySelector('#roi-mkt-sub');
  const marketQuery = mktPanel.querySelector('#roi-mkt-q');
  const marketSort = mktPanel.querySelector('#roi-mkt-sort');
  const marketCollator = new Intl.Collator('zh-Hant');
  let marketCategory = 'all';
  for (const [id, label] of Object.entries(CAT_TABS)) {
    const button = element('button', label);
    button.type = 'button';
    button.className = 'roi-chip';
    button.dataset.cid = id;
    button.onclick = () => {
      marketCategory = id;
      marketSub.value = 'all';
      renderMkt();
    };
    marketTabs.append(button);
  }
  marketQuery.oninput = renderMkt;
  marketSort.onchange = marketSub.onchange = renderMkt;
  for (const checkbox of mktPanel.querySelectorAll('input[type="checkbox"]')) checkbox.onchange = renderMkt;

  const allMarket = mktPanel.querySelector('#roi-mkt-all');
  const deltaMarket = mktPanel.querySelector('#roi-mkt-delta');
  window.addEventListener('storage', event => {
    if (event.key !== marketHistory.key && event.key !== null) return;
    marketHistory.invalidate();
    if (openMarketHistory && !mktPanel.hidden) renderMarketHistory();
  });
  const scanStatus = mktPanel.querySelector('#roi-mkt-scan-status');
  let marketSnapshot = null, scanController = null, scanTimer = 0, scanRetryAt = 0;
  let lastScanComplete = false, marketHasDelta = false;
  let scanOfferCache = new Map();
  let marketPage = 0, marketFilterKey = '';
  const scanVisible = () => allMarket.checked && !document.hidden && mktPanel.isConnected && !mktPanel.hidden;

  function stopMarketScan() {
    clearTimeout(scanTimer);
    scanTimer = 0;
    scanController?.abort();
    scanController = null;
  }

  function scheduleMarketScan(delay = 0) {
    if (!scanVisible() || scanController || scanTimer) return;
    scanTimer = setTimeout(() => {
      scanTimer = 0;
      if (scanVisible()) void scanMarket();
    }, Math.max(delay, scanRetryAt - Date.now()));
  }

  // 伺服器回傳整頁。每輪仍依權威清單移除已下架商品，只重新解析有變動的掛牌。
  function diffMarketOffers(offers, seen, complete) {
    const next = new Map(), cache = new Map();
    const compare = complete && lastScanComplete;
    let added = 0, repriced = 0, restocked = 0;
    for (const [key, shop] of offers) {
      const item = shop.items[0];
      const stamp = JSON.stringify([shop.mapId, shop.vendorName, item, listingSlots(item),
        item.cards?.map(id => ITEM_NAME_CACHE.get(id))]);
      const old = scanOfferCache.get(key);
      let row;
      if (old?.stamp === stamp && !old.row.changeTag) {
        row = old.row;
      } else {
        row = old?.stamp === stamp ? {...old.row} : parseShopData([shop], '', null, seen, 'scan')[0];
        const prev = compare && marketSnapshot.get(row.key);
        const tags = [];
        if (compare && !prev) { added++; tags.push('新增'); }
        if (prev && prev.price !== row.price) { repriced++; tags.push('原 ' + prev.price.toLocaleString()); }
        if (prev && prev.qty !== row.qty) { restocked++; tags.push('原剩 ' + prev.qty); }
        row.changeTag = tags.length ? ' (' + tags.join('、') + ')' : '';
      }
      cache.set(key,{stamp,row});
      next.set(row.key,row);
    }
    const removed = compare ? marketSnapshot.size - next.size + added : 0;
    const changes = compare ? ' · 新增 ' + added + '、下架 ' + removed + '、改價 ' + repriced + '、庫存變動 ' + restocked : '';
    return {cache,next,compare,changes};
  }

  let marketReadAfter = 0;
  async function readMarketPage(params, signal) {
    if (Date.now() < scanRetryAt) throw Error('官方查詢冷卻中');
    const response = await pollFetch('/api/vending?' + new URLSearchParams(params), {
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]), cache:'no-store', credentials:'same-origin'
    });
    const retry = response.headers?.get('Retry-After');
    if (response.status === 429 || retry) {
      const ms = retry && /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now();
      scanRetryAt = Math.max(scanRetryAt, Date.now() + (Number.isFinite(ms) ? Math.max(1000,ms) : 60000));
    }
    if (!response.ok) throw Error('HTTP ' + response.status);
    const page = await response.json();
    // 背景查詢串行。伺服器提供剩餘額度與重設秒數時，均攤可用額度。
    const remaining = response.headers?.get('RateLimit-Remaining');
    const reset = response.headers?.get('RateLimit-Reset');
    const gap = remaining != null && reset != null && /^\d+$/.test(remaining) && /^\d+$/.test(reset)
      ? Math.ceil(Number(reset) * 1000 / Math.max(1,Number(remaining))) : 0;
    marketReadAfter = Date.now() + gap;
    if (remaining === '0' && gap > 0) scanRetryAt = Math.max(scanRetryAt,marketReadAfter);
    return page;
  }

  async function scanMarket() {
    const controller = new AbortController();
    scanController = controller;
    const signal = controller.signal;
    const offers = new Map();
    const capped = new Set();
    let delay = 15000;
    async function readPage(params, city = '') {
      signal.throwIfAborted();
      const wait = marketReadAfter - Date.now();
      if (wait > 0) await sleep(wait);
      signal.throwIfAborted();
      const page = await readMarketPage(params, signal);
      signal.throwIfAborted();
      if (!Array.isArray(page?.shops)) throw Error('攤位資料格式異常');
      let count = 0;
      for (const shop of page.shops) {
        if (!Array.isArray(shop?.items) || shop.vendorId == null) throw Error('攤位資料不完整');
        count += shop.items.length;
        const mapId = shop.mapId || city;
        if (!city && !capped.has(mapId)) continue;
        for (const item of shop.items) {
          if (item?.cartUid == null || !Number.isSafeInteger(item.itemId) || item.itemId <= 0 ||
              (item.cards != null && !Array.isArray(item.cards)) || !Number.isSafeInteger(item.price) || item.price <= 0 ||
              !Number.isSafeInteger(item.qty) || item.qty <= 0) throw Error('掛牌資料不完整');
          offers.set(shop.vendorId + '|' + item.cartUid, {vendorId:shop.vendorId, vendorName:shop.vendorName, mapId, items:[item]});
        }
      }
      return {page, count};
    }
    try {
      const pack = await Promise.resolve().then(loadLootPack).catch(() => null);
      const cities = new Set(Object.keys(TOWN_NAMES));
      for (const map of pack?.maps?.values() || []) if (map.type === 'town') cities.add(map.id);
      for (const city of cities) {
        signal.throwIfAborted();
        scanStatus.textContent = '掃描中：' + (TOWN_NAMES[city] || city);
        const {page} = await readPage({mapId:city}, city);
        if (page.truncated || page.total > page.shops.length) capped.add(city);
      }
      let partial = false;
      if (capped.size) {
        const kinds = [...(findTownSearchUI()?.form.querySelector('select[aria-label="種類"]')?.options || [])]
          .map(option => option.value).filter(Boolean);
        if (!kinds.length) kinds.push('card','weapon','armor','accessory','consumable','ammo','material','pet','etc');
        for (const kind of new Set(kinds)) {
          let offset = 0;
          for (;;) {
            scanStatus.textContent = '正在補查跨城商品，第 ' + (offset + 1) + ' 筆起';
            const {page,count} = await readPage(offset ? {kind,offset} : {kind});
            offset += count;
            if (!page.truncated || offset >= page.total) {
              if (Number.isSafeInteger(page.total) && offset < page.total) partial = true;
              break;
            }
            if (!count || !Number.isSafeInteger(page.maxDepth) || offset >= page.maxDepth) { partial = true; break; }
          }
        }
      }
      signal.throwIfAborted();
      const seen = Date.now();
      if (partial && lastScanComplete) {
        scanStatus.textContent = '部分結果（官方查詢上限），保留上次完整掛牌與價格歷史。';
        return;
      }
      const {cache,next,compare,changes} = diffMarketOffers(offers,seen,!partial);
      scanOfferCache = cache;
      marketHasDelta = compare;
      lastScanComplete = !partial;
      marketSnapshot = next;
      if (!partial && state.marketHistory) marketHistory.record(next.values(),seen,mktFavs);
      scanStatus.textContent = (partial ? '部分結果（官方查詢上限）' : '已掃描 ' + cities.size + ' 個城鎮') +
        ' · ' + next.size + ' 筆掛牌 · ' + new Date(seen).toLocaleTimeString() + changes;
      renderMkt();
    } catch (err) {
      if (!signal.aborted) {
        delay = 60000;
        scanStatus.textContent = '更新未完成（' + err.message + '），稍後重試。' + (marketSnapshot ? '顯示上次結果。' : '');
      }
    } finally {
      if (scanController === controller) {
        scanController = null;
        scheduleMarketScan(delay);
      }
    }
  }

  allMarket.onchange = () => {
    state.marketAutoScan = allMarket.checked;
    savePrefs();
    syncHudSettings();
    stopMarketScan();
    marketPage = 0;
    if (allMarket.checked) {
      mktPanel.querySelector('#roi-mkt-min').checked = true;
      scanStatus.textContent = '等待更新';
      scheduleMarketScan();
    } else scanStatus.textContent = '';
    renderMkt();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopMarketScan();
    else scheduleMarketScan();
  });

  // 讀取官方已提交的搜尋結果。換關鍵字及載入更多都會產生新的結果物件。
  function nativeMarketResult(field) {
    if (!field) return null;
    let fiber = getReactFiber(field);
    let root = fiber;
    while (root?.return) root = root.return;
    if (!root?.stateNode?.current) return null;
    if (root.stateNode.current !== root) fiber = fiber.alternate;
    if (fiber?.stateNode !== field) return null;
    for (; fiber; fiber = fiber.return) {
      if (!fiber.memoizedProps?.snap || typeof fiber.memoizedProps.onBuy !== 'function') continue;
      for (let hook = fiber.memoizedState; hook; hook = hook.next) {
        const result = hook.memoizedState;
        if (Array.isArray(result?.shops) && typeof result.params?.q === 'string') return result;
      }
    }
    return null;
  }

  const advancedSearchPages = new WeakSet();
  const submittedListings = new WeakMap();
  const searchRowOffers = new WeakMap();
  let enhancedSearchField = null, purchasePending = false;
  const nativePurchaseControls = new Map();
  const purchaseNotice = element('div');
  purchaseNotice.setAttribute('role','status');

  function restoreSearchControls() {
    for (const [cell, control] of nativePurchaseControls) {
      cell.removeAttribute('data-roi-search-buy');
      control.remove();
    }
    nativePurchaseControls.clear();
    purchaseNotice.remove();
    enhancedSearchField = null;
  }

  function rowOfferKey(row) {
    let fiber = getReactFiber(row), root = fiber;
    while (root?.return) root = root.return;
    if (!root?.stateNode?.current) return null;
    if (root.stateNode.current !== root) fiber = fiber?.alternate;
    if (fiber?.stateNode !== row) return null;
    for (; fiber; fiber = fiber.return) {
      if (/^\d+:\d+$/.test(String(fiber.key))) return String(fiber.key);
    }
    return null;
  }

  function snapshotOffers(result) {
    let offers = searchRowOffers.get(result);
    if (offers) return offers;
    offers = new Map();
    for (const shop of result.shops) for (const item of shop.items || []) {
      const key = shop.vendorId + ':' + item.cartUid;
      if (!offers.has(key)) offers.set(key,{shop,item});
    }
    searchRowOffers.set(result,offers);
    return offers;
  }

  function listingSlots(item) {
    const def = PACK_ITEMS_MAP?.get(item.itemId);
    return [item.slots,item.cardSlots,def?.cardSlots,SLOTS_MAP.get(item.itemId)].find(Number.isSafeInteger);
  }

  function describeListing(item) {
    const def = PACK_ITEMS_MAP?.get(item.itemId);
    const types = {equipment:'裝備',etc:'雜物',material:'材料',consumable:'消耗品',card:'卡片',ammo:'彈藥'};
    const category = types[def?.category] || def?.category || '類別未確認';
    const cards = (item.cards || []).filter(Boolean).map(id=>PACK_ITEMS_MAP?.get(id)?.name || ITEM_NAME_CACHE.get(id) || '#'+id);
    const slots = listingSlots(item);
    return [item.name+'（'+category+'，ID '+item.itemId+'）',
      '精煉 +'+(item.refine || 0),slots == null ? '洞數未提供' : slots+' 洞',
      cards.length ? '插卡：'+cards.join('、') : '無插卡',
      item.forged ? '鍛造' : '',item.unidentified ? '未鑑定' : '',item.broken ? '損壞' : ''].filter(Boolean).join(' ｜ ');
  }

  function syncSearchPurchases(field,result) {
    if (enhancedSearchField !== field || (!state.marketQuickBuy && nativePurchaseControls.size)) restoreSearchControls();
    if (!field || !result || document.hidden) return;
    enhancedSearchField = field;
    if (result.truncated && result.next > 0 && result.next < result.maxDepth &&
        !advancedSearchPages.has(result) && !purchasePending && Date.now() >= Math.max(scanRetryAt,marketReadAfter)) {
      const more = [...field.children].find(el=>el.tagName==='BUTTON' && /^載入更多/.test(clean(el.textContent)));
      const form = field.querySelector('form');
      if (more && !more.disabled && !form?.querySelector('button')?.disabled &&
          form?.querySelector('input')?.value.trim() === result.params.q.trim()) {
        advancedSearchPages.add(result);
        more.click();
      }
    }
    if (!state.marketQuickBuy) return;
    const offers = snapshotOffers(result);
    for (const [cell,button] of nativePurchaseControls) {
      if (field.contains(cell) && button.isConnected && offers.has(rowOfferKey(cell.parentElement)) && cell.querySelector('input[type=number]')) continue;
      cell.removeAttribute('data-roi-search-buy'); button.remove(); nativePurchaseControls.delete(cell);
    }
    for (const input of field.querySelectorAll(':scope > table input[type=number]')) {
      const cell = input.closest('td'), row = cell?.parentElement;
      if (!row || nativePurchaseControls.has(cell) || !offers.has(rowOfferKey(row))) continue;
      const native = [...cell.children].find(el=>el.tagName==='BUTTON' && clean(el.textContent)==='購買');
      if (!native) continue;
      const button = element('button','購買');
      button.type = 'button'; button.className = native.className; button.dataset.roiBuy = '';
      button.onclick = () => void buySelectedListing(field,cell,button);
      cell.setAttribute('data-roi-search-buy',''); cell.append(button); nativePurchaseControls.set(cell,button);
    }
  }

  async function buySelectedListing(field,cell,button) {
    if (purchasePending || !state.marketQuickBuy || document.hidden) return;
    const result = nativeMarketResult(field), row = cell.parentElement, key = rowOfferKey(row);
    if (submittedListings.get(result)?.has(key)) return;
    const offer = result && snapshotOffers(result).get(key);
    const context = () => getCommittedProps(field,p=>p.snap?.mapId && positiveId(p.selfId) && typeof p.onBuy==='function');
    const actor = context();
    if (!offer || !actor || actor.snap.mapId !== offer.shop.mapId || Number(actor.selfId)===Number(offer.shop.vendorId)) return;
    const {item,shop} = offer;
    if (!positiveId(item.itemId) || !positiveId(item.cartUid) || !Number.isSafeInteger(item.qty) || item.qty<1 || !Number.isSafeInteger(item.price) || item.price<1) return;
    const signature = marketSpec(item), epoch = refineIdentityEpoch;
    const description = describeListing(item);
    const label = description+'\n'+(shop.vendorName || '#'+shop.vendorId)+' · 單價 '+item.price.toLocaleString()+' Z';
    let qty = 1;
    if (item.qty > 1) {
      const answer = window.prompt(label+'\n購買數量（1～'+item.qty+'）','1');
      if (answer == null) return;
      qty = Number(answer.trim());
      if (!/^\d+$/.test(answer.trim()) || !Number.isSafeInteger(qty) || qty<1 || qty>item.qty) { window.alert('請輸入庫存範圍內的正整數'); return; }
    }
    if (!Number.isSafeInteger(qty*item.price)) return;
    const plainSingle = item.qty===1 && PACK_ITEMS_MAP?.get(item.itemId)?.category==='consumable' &&
      !item.refine && !(item.cards || []).some(Boolean) && !item.forged && !item.unidentified && !item.broken &&
      item.price < priceOptions.threshold && !result.truncated &&
      ![...snapshotOffers(result).values()].some(other=>other.item.name===item.name &&
        (other.item.itemId!==item.itemId || marketSpec(other.item)!==signature));
    if (!plainSingle && !window.confirm(label+'\n買 '+qty+' 件，共 '+(qty*item.price).toLocaleString()+' Z？')) return;
    const current = () => button.isConnected && !document.hidden && state.marketQuickBuy && state.marketCategories &&
      epoch===refineIdentityEpoch && context()?.selfId===actor.selfId && context()?.snap.mapId===shop.mapId && rowOfferKey(row)===key;
    purchasePending = true; button.disabled = true;
    try {
      const signal = new AbortController().signal;
      const page = await readMarketPage({mapId:shop.mapId},signal);
      if (!current()) return;
      const selectedItem = data => data.shops?.find(s=>s.vendorId===shop.vendorId && (!s.mapId || s.mapId===shop.mapId))?.items?.find(i=>i.cartUid===item.cartUid);
      let fresh = selectedItem(page);
      if (!fresh && page.truncated) {
        let offset = 0;
        while (current()) {
          const wait = marketReadAfter - Date.now();
          if (wait > 0) await sleep(wait);
          if (!current()) return;
          const part = await readMarketPage(offset ? {q:item.name,offset} : {q:item.name},signal);
          fresh = selectedItem(part);
          const count = part.shops?.reduce((sum,s)=>sum+s.items.length,0);
          if (fresh || !part.truncated || !count || !Number.isSafeInteger(part.maxDepth)) break;
          offset += count;
          if (offset >= part.maxDepth || offset >= part.total) break;
        }
      }
      if (!current()) return;
      if (!fresh || fresh.itemId!==item.itemId || fresh.price!==item.price || (!Number.isSafeInteger(fresh.qty) || fresh.qty<qty) || marketSpec(fresh)!==signature)
        throw Error('無法核對這筆掛牌的商品、規格、價格或庫存，請重新搜尋。');
      const input = cell.querySelector('input[type=number]');
      const native = [...cell.children].find(el=>el!==button && el.tagName==='BUTTON' && clean(el.textContent)==='購買');
      if (!input || !native) throw Error('購買欄位已更新，請重新搜尋。');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,String(qty));
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.dispatchEvent(new Event('change',{bubbles:true}));
      await Promise.resolve();
      if (!current()) return;
      const latest = nativeMarketResult(field);
      const displayed = latest && snapshotOffers(latest).get(key)?.item;
      const props = getCommittedProps(input,p=>p.type==='number' && typeof p.onChange==='function');
      if (!native.isConnected || native.disabled || Number(props?.value)!==qty || !displayed ||
          displayed.itemId!==item.itemId || displayed.price!==item.price || displayed.qty<qty || marketSpec(displayed)!==signature)
        throw Error('遊戲尚未確認數量或掛牌已變更，請再試一次。');
      if (!submittedListings.has(latest)) submittedListings.set(latest,new Set());
      submittedListings.get(latest).add(key);
      native.click();
      purchaseNotice.textContent = '已送出這筆購買，請查看遊戲回覆。';
    } catch (error) { purchaseNotice.textContent = error.message; }
    finally {
      purchasePending = false; button.disabled = false;
      if (field.isConnected && !document.hidden && purchaseNotice.textContent) field.querySelector('form')?.after(purchaseNotice);
    }
  }

  let lastNativeResult = null;
  function syncNativeOffers(result) {
    if (result === lastNativeResult) return false;
    lastNativeResult = result;
    const rows = parseShopData(result?.shops || [], '', null, Date.now(), 'cross');
    mktCrossMap = new Map(rows.map(row => [row.key, row]));
    rebuildPriceEvidence();
    return true;
  }

  function marketSpec(i, slots = listingSlots(i) ?? 0, cards = (i.cards || []).filter(Boolean)) {
    return JSON.stringify([i.refine || 0, slots, cards, stable(i.forged ?? null), i.element ?? null, i.starCrumbs ?? 0, stable(i.options ?? null), !!i.unidentified, !!i.broken]);
  }

  function parseShopData(shops, defaultCity, selfId, seenTime = Date.now(), srcType = 'local') {
    const out = [];
    for (const s of shops) {
      if (!s?.items || (selfId != null && String(s.vendorId) === String(selfId))) continue;
      for (const i of s.items) {
        if (!i.qty || !i.price) continue;
        const base = clean(i.name) || `道具 #${i.itemId}`;
        const { cat, sub } = classifyItem(i.itemId, base);
        const slots = listingSlots(i) ?? 0;
        const cards = (i.cards || []).filter(Boolean);
        if (i.atk || i.def || i.matk || i.weaponLevel || i.description) {
          recordItemDetail(i.itemId, {
            ...(i.atk ? { atk: Number(i.atk) } : {}),
            ...(i.matk ? { matk: Number(i.matk) } : {}),
            ...(i.def ? { def: Number(i.def) } : {}),
            ...(i.weaponLevel ? { wLv: Number(i.weaponLevel) } : {}),
            ...(i.description ? { desc: clean(i.description) } : {})
          });
        }
        const extraTags = [
          i.forged ? '鍛造武器' : '',
          i.element ? `屬性:${i.element}` : '',
          i.starCrumbs ? `星星角×${i.starCrumbs}` : '',
          i.options ? (Array.isArray(i.options) ? i.options.join('、') : String(i.options)) : ''
        ].filter(Boolean).join(' ｜ ');

        const cNames = cards.map((c) => ITEM_NAME_CACHE.get(c) || `卡片#${c}`);
        const full = `${i.refine ? '+' + i.refine + ' ' : ''}${base}${slots ? ` [${slots}]` : ''}${cNames.length ? ` (${cNames.join('、')})` : ''}`;
        const spec = marketSpec(i,slots,cards);
        const key = `${s.vendorId}|${i.cartUid}|${i.itemId}|${spec}`;
        const oldPrice = mktPrevPrices.get(key);
        const changeTag = oldPrice === undefined ? '' : oldPrice !== i.price ? ` (原 ${oldPrice.toLocaleString()})` : '';
        if (srcType !== 'scan') {
          mktPrevPrices.delete(key);
          mktPrevPrices.set(key, i.price);
          if (mktPrevPrices.size > 20000) mktPrevPrices.delete(mktPrevPrices.keys().next().value);
        }
        out.push({
          id: i.itemId, refine: i.refine || 0, slots, cards, cNames, base, name: full, lower: full.toLowerCase(),
          cat, sub, price: i.price, qty: i.qty, seller: clean(s.vendorName) || `#${s.vendorId}`,
          city: s.mapId || defaultCity, seen: seenTime, source: srcType, changeTag, rawSpecText: extraTags,
          vendorId: s.vendorId, protectionSpec: i.refine || cards.length || i.forged || i.unidentified || i.broken ? null : protectionSpec(i),
          specKey: `${i.itemId}|${spec}`, key
        });
      }
    }
    return out;
  }

  let localSnapshot = null;
  function updateLocalListings(p) {
    if (!p) {
      if (!localSnapshot) return false;
      localSnapshot = null;
      mktListings = [];
      rebuildPriceEvidence();
      return true;
    }
    const city = p.snap.mapId;
    if (localSnapshot?.shops === p.shops && localSnapshot.city === city && localSnapshot.selfId === p.selfId) return false;
    mktListings = parseShopData(p.shops, city, p.selfId, Date.now(), 'local');
    rebuildPriceEvidence();
    localSnapshot = { shops: p.shops, city, selfId: p.selfId };
    return true;
  }

  // 只保留目前這一頁，跨查詢仍以同一攤主、推車 UID、完整規格和畫面內容核對。
  let marketRowCache = new Map(), marketStatusKey = '';
  function renderMkt() {
    if (mktPanel.hidden) return;
    if (openMarketHistory) renderMarketHistory();
    deltaMarket.disabled = !allMarket.checked || !marketHasDelta;
    if (deltaMarket.disabled) deltaMarket.checked = false;
    mktKeyMap = allMarket.checked && marketSnapshot ? marketSnapshot : lastNativeResult ? mktCrossMap : new Map(mktListings.map(row => [row.key, row]));
    let pool = [...mktKeyMap.values()];
    const statusText = allMarket.checked ? (marketSnapshot ? '' : '全市場更新中，先顯示已載入掛牌。') : lastNativeResult
      ? '官方跨城搜尋已載入 ' + pool.length + ' 筆掛牌' + (lastNativeResult.truncated ? '。可在原生搜尋載入更多。' : '')
      : '目前城鎮掛牌。可在原生跨城搜尋輸入條件後比較。';
    if (mktPanel.querySelector('#roi-mkt-min').checked) {
      const best = new Map();
      pool.forEach((r) => { if (!best.has(r.specKey) || r.price < best.get(r.specKey).price) best.set(r.specKey, r); });
      pool = [...best.values()];
    }
    const onlyFavorites = mktPanel.querySelector('#roi-mkt-favorites').checked;
    if (deltaMarket.checked) pool = pool.filter(row => !!row.changeTag);
    const query = marketQuery.value.trim().toLowerCase();
    pool = pool.filter(row => (!onlyFavorites || mktFavs.has(row.id)) && (!query || row.lower.includes(query) ||
      row.cards.some(id => ITEM_NAME_CACHE.get(id)?.toLowerCase().includes(query))));
    const counts = new Map();
    for (const row of pool) counts.set(row.cat, (counts.get(row.cat) || 0) + 1);
    for (const button of marketTabs.children) {
      const id = button.dataset.cid;
      const text = CAT_TABS[id] + ' (' + (id === 'all' ? pool.length : counts.get(id) || 0) + ')';
      if (button.textContent !== text) button.textContent = text;
      const pressed = String(id === marketCategory);
      if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
    }
    const subs = CAT_SUBS[marketCategory];
    marketSub.parentElement.hidden = !subs;
    if (marketSub.dataset.category !== marketCategory) {
      marketSub.replaceChildren(new Option('全部', 'all'), ...(subs || []).map(id => new Option(SUB_LABELS[id], id)));
      marketSub.dataset.category = marketCategory;
    }
    const order = marketSort.value;
    const shown = pool.filter(row => (marketCategory === 'all' || row.cat === marketCategory) &&
        (!subs || marketSub.value === 'all' || row.sub === marketSub.value))
      .sort((a, b) => Number(mktFavs.has(b.id)) - Number(mktFavs.has(a.id)) ||
        (order === 'name' ? marketCollator.compare(a.name, b.name) : order === 'desc' ? b.price - a.price : a.price - b.price));
    const filterKey = JSON.stringify([allMarket.checked,query,marketCategory,marketSub.value,order,onlyFavorites,deltaMarket.checked,mktPanel.querySelector('#roi-mkt-min').checked]);
    if (filterKey !== marketFilterKey) marketPage = 0;
    marketFilterKey = filterKey;
    const pages = Math.ceil(shown.length / 120);
    marketPage = Math.max(0, Math.min(marketPage, pages - 1));
    const nextStatusKey = JSON.stringify([statusText,marketPage,shown.length]);
    const status = mktPanel.querySelector('#roi-mkt-status');
    if (marketStatusKey !== nextStatusKey) status.textContent = statusText;
    if (pages > 1 && marketStatusKey !== nextStatusKey) {
      for (const [step,label] of [[-1,'上一頁'],[1,'下一頁']]) {
        const button = element('button',label);
        button.type = 'button';
        button.disabled = marketPage + step < 0 || marketPage + step >= pages;
        button.onclick = () => { marketPage += step; renderMkt(); mktRowsBox.scrollTop = 0; };
        status.append(button);
      }
      status.append(' 第 ' + (marketPage + 1) + ' / ' + pages + ' 頁，共 ' + shown.length + ' 筆');
    }
    marketStatusKey = nextStatusKey;
    const nextRows = new Map();
    const pageRows = shown.slice(marketPage * 120, (marketPage + 1) * 120);
    const rows = pageRows.map((r) => {
      const age = Math.floor((Date.now() - r.seen) / 60000);
      const src = r.source === 'cross' ? `·搜尋${age < 1 ? '剛剛' : age + '分前'}` : '';
      const favorite = mktFavs.has(r.id);
      const town = TOWN_NAMES[r.city] || r.city;
      const signature = JSON.stringify([r.key, r.id, r.name, r.refine, r.cards.length, r.changeTag,
        r.price, r.qty, r.seller, town, src, favorite, state.marketHistory]);
      const cached = marketRowCache.get(r.key);
      if (cached?.signature === signature && cached.row.parentElement === mktRowsBox) {
        nextRows.set(r.key,cached);
        return cached.row;
      }
      const row = element('div');
      row.className = 'roi-mkt-row';
      row.dataset.rkey = r.key;
      const item = element('span', null, 'display:flex;align-items:center;gap:5px;min-width:0;flex-wrap:wrap');
      const fav = element('button', favorite ? '★' : '☆', favorite ? 'color:var(--roi-warning)' : '');
      fav.type = 'button'; fav.className = 'roi-btn roi-btn-sm'; fav.dataset.act = 'fav';
      const img = element('img', null, 'width:21px;height:21px;object-fit:contain');
      img.src = `/client/item/${r.id}.png`; img.loading = 'lazy';
      const clip = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
      const name = element('span', r.name, `${clip};font-weight:${r.refine || r.cards.length ? 'bold' : 'normal'};color:${r.cards.length ? 'var(--roi-warning)' : r.refine ? 'var(--roi-info)' : 'inherit'}`);
      item.append(fav, img, name);
      if (r.changeTag) item.append(element('small', r.changeTag, 'color:var(--roi-warning)'));
      const price = element('span', null, 'text-align:right;white-space:nowrap');
      const money = element('span', r.price.toLocaleString() + ' Z', getMoneyColorVars(r.price));
      money.className = 'roi-mc-text';
      const find = element('button', '🔍', 'margin-left:4px');
      find.type = 'button'; find.className = 'roi-btn roi-btn-sm'; find.dataset.act = 'find'; find.title = '查詢這項商品的跨城攤位'; find.setAttribute('aria-label','跨城查價：'+r.name);
      price.append(money);
      if (state.marketHistory) {
        const history = element('button','歷史','margin-left:4px');
        history.type = 'button'; history.className = 'roi-btn roi-btn-sm'; history.dataset.act = 'history';
        history.title = '查看同規格最低掛牌價'; history.setAttribute('aria-label','價格歷史：'+r.name);
        price.append(history);
      }
      price.append(find);
      const seller = element('span', r.seller, clip);
      seller.append(element('small', ` (${town}${src})`, 'color:var(--roi-info)'));
      row.append(item, price, element('span', '剩 ' + r.qty, 'text-align:right'), seller);
      nextRows.set(r.key, { signature, row });
      return row;
    });
    marketRowCache = nextRows;
    if (!rows.length) {
      const empty = deltaMarket.checked ? '這一輪沒有符合條件的變動' : '無符合商品';
      if (mktRowsBox.textContent !== empty) mktRowsBox.replaceChildren(element('div',empty,'padding:16px;text-align:center;color:var(--roi-muted)'));
      return;
    }
    let head = mktRowsBox.firstElementChild;
    if (!head?.classList.contains('roi-mkt-head')) {
      head = element('div');
      head.className = 'roi-mkt-head';
      head.append(element('span','商品'),element('span','單價','text-align:right'),
        element('span','庫存','text-align:right'),element('span','攤主與城鎮'));
      mktRowsBox.replaceChildren(head,...rows);
      return;
    }
    const selected = mktRowsBox.contains(document.activeElement) ? document.activeElement : null;
    const focusedKey = selected?.closest('[data-rkey]')?.dataset.rkey;
    const kept = new Set(rows);
    const top = mktRowsBox.scrollTop;
    for (const row of [...mktRowsBox.children]) if (row !== head && !kept.has(row)) {
      if (row === lastHoveredTarget) hideTooltip();
      row.remove();
    }
    let cursor = head.nextElementSibling;
    for (const row of rows) {
      if (row === cursor) cursor = cursor.nextElementSibling;
      else mktRowsBox.insertBefore(row,cursor);
    }
    if (focusedKey && document.activeElement !== selected) {
      const target = nextRows.get(focusedKey)?.row;
      [...(target?.querySelectorAll('[data-act]') || [])].find(b=>b.dataset.act===selected.dataset.act)?.focus({preventScroll:true});
    }
    if (mktRowsBox.scrollTop !== top) mktRowsBox.scrollTop = top;
  }

  let lastHoveredTarget = null;
  let marketLookupCache = null;
  let marketLookupRef = null;
  function getMarketLookup() {
    if (marketLookupCache && marketLookupRef?.listings === mktListings && marketLookupRef?.cross === mktCrossMap) {
      return marketLookupCache;
    }
    const map = new Map();
    const pushItem = (item) => {
      const k = `${item.id}|${item.refine}|${Number(item.price)}`;
      let arr = map.get(k);
      if (!arr) { arr = []; map.set(k, arr); }
      arr.push(item);
    };
    for (const item of mktListings) pushItem(item);
    for (const item of mktCrossMap.values()) pushItem(item);
    marketLookupCache = map;
    marketLookupRef = { listings: mktListings, cross: mktCrossMap };
    return map;
  }

  function processHoverEvent(e) {
    if (isScrollingPage) return;
    const target = e.target;
    if (!(target instanceof Element)) return;
    if (tooltip.contains(target)) return;

    const mktRow = target.closest('[data-rkey]');
    if (mktRow) {
      if (!state.marketHover) return hideTooltip();
      if (lastHoveredTarget === mktRow && tooltipVisible) {
        hoverPoint = { x: e.clientX, y: e.clientY };
        positionTooltip(false);
        return;
      }
      const r = mktKeyMap.get(mktRow.dataset.rkey);
      if (r) {
        lastHoveredTarget = mktRow;
        populateRichTooltip(r);
        showTooltip(e);
        return;
      }
    }

    const natRow = target.closest('[data-ro-hover-id]');
    if (natRow && (target.closest('img, button[aria-label$="的物品資訊"], a, td') || natRow.closest('table.roi-market-table'))) {
      if ((!state.itemHover || !state.marketHover) && !(isStallContext(natRow) ? state.marketHover : state.itemHover)) return hideTooltip();
      if (lastHoveredTarget === natRow && tooltipVisible) {
        hoverPoint = { x: e.clientX, y: e.clientY };
        positionTooltip(false);
        return;
      }
      lastHoveredTarget = natRow;
      const id = Number(natRow.dataset.roHoverId);
      const refine = Number(natRow.dataset.roHoverRefine) || 0;
      const cards = natRow.dataset.roHoverCards ? natRow.dataset.roHoverCards.split(',').map(Number).filter(Boolean) : [];
      const rawName = natRow.dataset.roHoverName || ITEM_NAME_CACHE.get(id) || `道具 #${id}`;
      const priceCell = natRow.querySelector('[data-roi-market-col="price"]');
      const priceText = priceCell ? clean(roiPriceText(priceCell)) : '';
      const priceMatch = priceText.match(amtRx);
      const price = priceMatch ? Number(priceMatch[1].replace(/,/g, '')) : undefined;
      const cardsKnown = natRow.dataset.roHoverCards !== undefined;

      const stack = readNearbyItemStack(natRow, id, refine);
      const stackCards = Array.isArray(stack?.cards) ? stack.cards.filter(Boolean) : null;

      let matches = [];
      if (price !== undefined && (natRow.closest('table.roi-market-table') || isStallContext(natRow))) {
        const candidates = getMarketLookup().get(`${id}|${refine}|${price}`) || [];
        if (candidates.length > 1) {
          const stripped = rawName.replace(/^\+\s*\d+\s*/, '').replace(/\s*\[\d+\].*$/, '').trim();
          const names = candidates.filter((item) => clean(item.name) === rawName || clean(item.base) === stripped);
          matches = names.length ? names : candidates;
        } else {
          matches = candidates;
        }
      }
      const listing = matches[0];
      const consistent = Boolean(listing && (matches.length === 1 || matches.every((item) => item.specKey === listing.specKey)));

      const finalCards = stackCards ?? (cardsKnown ? cards : consistent ? listing.cards : []);
      const finalCardsKnown = stackCards !== null || cardsKnown || consistent;
      const finalSlots = stack?.slots ?? (matches.length && (matches.length === 1 || matches.every((item) => item.slots === listing.slots)) ? listing.slots : undefined);
      const extraTags = stack ? [
        stack.forged ? '鍛造武器' : '',
        stack.element ? `屬性:${stack.element}` : '',
        stack.starCrumbs ? `星星角×${stack.starCrumbs}` : '',
        stack.options ? (Array.isArray(stack.options) ? stack.options.join('、') : String(stack.options)) : ''
      ].filter(Boolean).join(' ｜ ') : (consistent ? listing?.rawSpecText : '');

      populateRichTooltip({
        id,
        refine,
        price,
        qty: consistent ? listing?.qty : undefined,
        seller: consistent ? listing?.seller : undefined,
        city: consistent ? listing?.city : undefined,
        name: rawName,
        base: rawName.replace(/^\+\s*\d+\s*/, ''),
        slots: finalSlots,
        cards: finalCards,
        cardsKnown: finalCardsKnown,
        rawSpecText: extraTags
      });
      showTooltip(e);
      return;
    }
    hideTooltip();
  }

  document.addEventListener('mouseover', (e) => {
    if (isScrollingPage) return;
    pendingHoverEvent = e;
    if (hoverRafId) return;
    hoverRafId = requestAnimationFrame(() => {
      hoverRafId = 0;
      const ev = pendingHoverEvent;
      pendingHoverEvent = null;
      if (ev) processHoverEvent(ev);
    });
  }, { passive: true });

  mktRowsBox.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]'); if (!btn) return;
    const r = mktKeyMap.get(btn.closest('[data-rkey]')?.dataset.rkey); if (!r) return;
    if (btn.dataset.act === 'fav') {
      const adding = !mktFavs.has(r.id);
      try {
        mktFavs = new Set(updateStoredValue('roi-favorites-v1', validateFavorites, [...mktFavs], (latest) => {
          const next = new Set(latest);
          if (adding) next.add(r.id); else next.delete(r.id);
          return [...next];
        }));
      } catch (error) { log('market', '收藏儲存失敗', error.name); }
      renderMkt();
    } else if (btn.dataset.act === 'history' && state.marketHistory) {
      openMarketHistory = openMarketHistory?.specKey === r.specKey ? null : {specKey:r.specKey,name:r.name};
      hideTooltip();
      renderMarketHistory();
    } else if (btn.dataset.act === 'find') {
      lookupRowKey = r.key;
      triggerNativeTownSearch(r.base, false, r.specKey);
    }
  });

  let lookupRowKey = null;
  const returnToCatalog = element('button','返回分類繼續逛');
  returnToCatalog.type = 'button';
  returnToCatalog.className = 'xp-btn small';
  returnToCatalog.onclick = () => {
    const row = lookupRowKey && [...mktRowsBox.children].find(el => el.dataset.rkey === lookupRowKey)?.querySelector('[data-act="find"]');
    const target = row || marketQuery;
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'center'});
    returnToCatalog.remove();
  };
  const mktSwitch = document.createElement('span');
  mktSwitch.dataset.roiBrowseSwitch = '';
  mktSwitch.setAttribute('role','group');
  mktSwitch.setAttribute('aria-label','攤位瀏覽方式');
  const bNat = element('button','原生攤位');
  const bCat = element('button','商品分類與比價');
  for (const button of [bCat,bNat]) {
    button.type = 'button';
    button.className = 'xp-btn small';
    button.onclick = () => {
      mktView = button === bCat;
      returnToCatalog.remove();
      syncMktMount();
    };
    mktSwitch.append(button);
  }

  function findCityVendingFieldset() {
    return [...document.querySelectorAll('fieldset')].find((f) => {
      if (f === mktPanel || f.closest('[hidden],[inert],[aria-hidden="true"]') || !visible(f.parentElement)) return false;
      if (!visible(f) && !f.hasAttribute('data-roi-browse-hidden')) return false;
      const legTxt = clean(roiPriceText([...f.children].find((e) => e.tagName === 'LEGEND') || document.createElement('span')));
      return /的攤位/.test(legTxt) && !/^(?:搜尋|我的攤位)/.test(legTxt);
    });
  }

  // 攤位元件的 props.snap 可能是較早 render 留下的舊快照（元件未重繪時同一物件會一直被讀到）。
  // 每個快照物件只在第一次被看到時套用一次，舊快照不會在每次路由時把較新的 API 餘額改回去。
  const seenBalanceSnapshots = new WeakSet();
  function syncMarketBalance(snapshot, actorId) {
    if (!snapshot || typeof snapshot !== 'object' || seenBalanceSnapshots.has(snapshot)) return;
    seenBalanceSnapshots.add(snapshot);
    const character = snapshot?.character;
    const id = snapshotCharacterId(snapshot) ?? positiveId(actorId);
    const ownerMatches = id ? id === state.activeCharId :
      Boolean(character?.name && character.name === state.activeCharName &&
        state.chars.filter(c => c.name === character.name).length === 1 &&
        state.chars.some(c => Number(c.id) === state.activeCharId && c.name === character.name));
    const balance = character?.zeny;
    if (!state.activeCharId || !ownerMatches || !Number.isSafeInteger(balance) || balance < 0) return;
    if (state.curZeny === balance && state.charZenyMap[state.activeCharId] === balance) return;
    state.initZenyMap[state.activeCharId] ??= balance;
    state.curZeny = balance;
    localZenyAt.set(state.activeCharId, Date.now());
    state.charZenyMap[state.activeCharId] = balance;
    updateHUD();
    renderChars();
  }

  function syncMktMount() {
    const historyChanged = mktPanel.dataset.history !== String(state.marketHistory);
    if (historyChanged) mktPanel.dataset.history = String(state.marketHistory);
    ensurePackItemsLoaded();
    refreshTownSearchResults(findTownSearchUI());
    const allFields = [...document.querySelectorAll('fieldset')].filter((f) => f !== mktPanel);
    const searchField = allFields.find((f) => !f.closest('[hidden],[inert],[aria-hidden="true"]') && clean(roiPriceText([...f.children].find((e) => e.tagName === 'LEGEND') || document.createElement('span'))).startsWith('搜尋所有城鎮的攤位'));

    if (searchField) {
      if (state.marketCategories && !searchField.hasAttribute('data-roi-vending-search')) searchField.setAttribute('data-roi-vending-search','');
      const upperFields = allFields.filter((f) => f.parentElement === searchField.parentElement && /^(?:手推車|開攤|我的攤位|賣出紀錄)/.test(clean([...f.children].find((e) => e.tagName === 'LEGEND')?.textContent)));

      upperFields.forEach((f) => { if (state.mktUpperFold) f.setAttribute('data-roi-native-fold', ''); else f.removeAttribute('data-roi-native-fold'); });
      const sLeg = [...searchField.children].find((e) => e.tagName === 'LEGEND');
      if (upperFields.length && sLeg) {
        if (upperFoldBtn.parentElement !== sLeg) sLeg.appendChild(upperFoldBtn);
        const label = state.mktUpperFold ? '展開手推車／開攤／紀錄' : '收折手推車／開攤／紀錄';
        if (upperFoldBtn.textContent !== label) upperFoldBtn.textContent = label;
      }
    } else {
      document.querySelectorAll('[data-roi-native-fold]').forEach((el) => el.removeAttribute('data-roi-native-fold'));
    }

    const cf = findCityVendingFieldset();
    const host = cf || searchField;
    if (!host || state.marketCategories === false) {
      stopMarketScan();
      restoreSearchControls();
      document.querySelectorAll('[data-roi-vending-search]').forEach(field=>field.removeAttribute('data-roi-vending-search'));
      marketSessionHost = null;
      returnToCatalog.remove();
      mktSwitch.remove();
      mktPanel.hidden = true;
      mktPanel.remove();
      document.querySelectorAll('[data-roi-browse-hidden]').forEach((el) => el.removeAttribute('data-roi-browse-hidden'));
      return;
    }
    for (const previous of document.querySelectorAll('[data-roi-browse-hidden]')) if (previous !== cf) previous.removeAttribute('data-roi-browse-hidden');
    if (!marketSessionHost?.isConnected) {
      mktView = true;
      mktPanel.querySelector('#roi-mkt-min').checked = true;
      marketLookupSequence++;
      returnToCatalog.remove();
    }
    if (allMarket.checked !== state.marketAutoScan) {
      allMarket.checked = state.marketAutoScan;
      scanStatus.textContent = allMarket.checked ? '等待更新' : '';
      stopMarketScan();
      renderMkt();
    }
    marketSessionHost = host;
    const anchor = searchField || host;
    if (mktPanel.previousElementSibling !== anchor) anchor.after(mktPanel);
    for (const button of [bCat,bNat]) {
      const pressed = String((button === bCat) === mktView);
      if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed',pressed);
    }
    const opening = mktView && mktPanel.hidden;
    mktPanel.hidden = !mktView;
    if (scanVisible()) scheduleMarketScan(); else stopMarketScan();
    if (mktView && cf) { if (!cf.hasAttribute('data-roi-browse-hidden')) cf.setAttribute('data-roi-browse-hidden', ''); }
    else cf?.removeAttribute('data-roi-browse-hidden');
    const leg = mktView ? mktPanel.querySelector('#roi-mkt-leg') : [...anchor.children].find((e) => e.tagName === 'LEGEND');
    if (leg && mktSwitch.parentElement !== leg) leg.appendChild(mktSwitch);
    const nativeResult = nativeMarketResult(searchField);
    syncSearchPurchases(searchField,nativeResult);
    // 放大鏡使用遊戲自己的查價表單，回應與分頁只屬於該次查價。
    const lookupNames = assistantMarketQueries.get(searchField?.querySelector('form'));
    const lookupResult = lookupNames?.size && (!nativeResult || lookupNames.has(nativeResult.params.q.trim()));
    const changed = !lookupResult && syncNativeOffers(nativeResult);
    const p = cf && readFiberForUi(() => getCommittedProps(cf, (x) => Array.isArray(x.shops) && x.snap?.mapId));
    if (p === undefined) { if (opening || changed) renderMkt(); return; }
    syncMarketBalance(p?.snap, p?.characterId);
    if ((updateLocalListings(p) || opening || changed || historyChanged) && mktView) renderMkt();
  }
