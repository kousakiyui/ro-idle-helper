  // 只記完整全市場掃描的同規格最低掛牌價。歷史不得參與出售保護、購買核對或補足局部掃描。
  function createMarketHistory() {
    const key = 'roi-market-price-history-v1';
    const keepMs = 7 * 86400000, repeatMs = 6 * 3600000;
    const maxSpecs = 2000, maxPoints = 32, maxChars = 512 * 1024;
    let cache = null, memoryOnly = false;
    const validKey = k => typeof k === 'string' && k.length <= 512 && /^[1-9]\d*\|\[/.test(k);
    const fresh = (p, now) => Array.isArray(p) && p.length === 2 &&
      Number.isSafeInteger(p[0]) && p[0] > now - keepMs && p[0] <= now &&
      Number.isSafeInteger(p[1]) && p[1] > 0;
    function load(now) {
      if (cache) return cache;
      cache = new Map();
      let raw;
      try { raw = localStorage.getItem(key); }
      catch { memoryOnly = true; return cache; }
      if (!raw || raw.length > maxChars) return cache;
      let rows;
      try { rows = JSON.parse(raw); } catch { return cache; }
      if (!Array.isArray(rows) || rows.length > maxSpecs) return cache;
      for (const entry of rows) {
        if (!Array.isArray(entry) || !validKey(entry[0]) || !Array.isArray(entry[1]) || entry[1].length > maxPoints) continue;
        const points = entry[1].filter(p => fresh(p,now));
        if (points.length && points.every((p,i)=>!i || p[0]>=points[i-1][0])) cache.set(entry[0],points);
      }
      return cache;
    }
    function record(rows, now, favorites) {
      const data = load(now), current = new Map();
      for (const row of rows) {
        const k = row.specKey;
        if (validKey(k) && Number.isSafeInteger(row.price) && row.price > 0 && row.price < (current.get(k) ?? Infinity)) {
          current.set(k,row.price);
        }
      }
      let changed = false;
      for (const [k,points] of data) {
        if (points[0][0] > now - keepMs && points.at(-1)[0] <= now) continue;
        const kept = points.filter(p=>fresh(p,now));
        if (kept.length) data.set(k,kept); else data.delete(k);
        changed = true;
      }
      const favorite = k => favorites.has(Number(k.slice(0,k.indexOf('|'))));
      // 先保留在售收藏與既有規格，超大市場不因分頁順序變動反覆汰換歷史。
      let entries = [...current];
      if (entries.length > maxSpecs) {
        entries.sort(([a],[b])=>Number(favorite(b))-Number(favorite(a)) || Number(data.has(b))-Number(data.has(a)));
        entries.length = maxSpecs;
      }
      for (const [k,price] of entries) {
        const points = data.get(k) || [], last = points.at(-1);
        if (last && last[1] === price && now-last[0] < repeatMs) continue;
        points.push([now,price]);
        if (points.length > maxPoints) points.shift();
        data.set(k,points);
        changed = true;
      }
      if (!changed) return;
      const sorted = [...data].sort(([a,p],[b,q])=>Number(favorite(b))-Number(favorite(a)) ||
        Number(current.has(b))-Number(current.has(a)) || q.at(-1)[0]-p.at(-1)[0]);
      const keep = new Map(), chunks = [];
      let chars = 2;
      for (const entry of sorted) {
        if (keep.size === maxSpecs) break;
        const json = JSON.stringify(entry);
        if (chars+json.length+1 > maxChars) continue;
        chunks.push(json); chars+=json.length+1;
        keep.set(entry[0],entry[1]);
      }
      cache = keep;
      if (!memoryOnly) {
        try { localStorage.setItem(key,'[' + chunks.join(',') + ']'); }
        catch { memoryOnly = true; }
      }
    }
    return {
      record, key, get memoryOnly(){return memoryOnly;},
      get(k,now=Date.now()){return (load(now).get(k)||[]).filter(p=>fresh(p,now));},
      invalidate(){if (!memoryOnly) cache = null;},
      clear(){cache = new Map();localStorage.removeItem(key);memoryOnly = false;}
    };
  }

  const marketHistory = createMarketHistory();
  let openMarketHistory = null, marketHistoryView = '';
  function renderMarketHistory() {
    const box = mktPanel.querySelector('#roi-mkt-history');
    if (!openMarketHistory || !state.marketHistory) {
      openMarketHistory = null;
      marketHistoryView = '';
      if (!box.hidden) { box.hidden = true; box.replaceChildren(); }
      return;
    }
    const {specKey,name} = openMarketHistory;
    const points = marketHistory.get(specKey);
    const signature = JSON.stringify([specKey,name,points,marketHistory.memoryOnly]);
    if (signature === marketHistoryView && !box.hidden) return;
    marketHistoryView = signature;
    const title = element('div',null,'display:flex;align-items:center;gap:6px;flex-wrap:wrap');
    title.append(element('b',name+' · 同規格最低掛牌價','flex:1;min-width:110px;overflow-wrap:anywhere'));
    const close = element('button','關閉');
    close.className = 'roi-btn roi-btn-sm'; close.type='button';
    close.onclick=()=>{openMarketHistory=null;renderMarketHistory();};
    title.append(close);
    box.hidden=false;
    box.replaceChildren(title);
    if (!points.length) {
      box.append(element('div','尚無歷史。完成全市場掃描後才會記錄，同城與關鍵字查詢不列入。'));
      return;
    }
    const prices = points.map(p=>p[1]), lo = Math.min(...prices), hi = Math.max(...prices);
    const recent = prices.at(-1), previous = prices.reverse().find(p=>p!==recent);
    const diff = previous == null ? '' : ' · 較前價 '+(recent>previous?'↑':'↓')+Math.abs(recent-previous).toLocaleString()+' Z';
    box.append(element('div','最近 '+recent.toLocaleString()+' Z'+diff+' · 低 '+lo.toLocaleString()+' / 高 '+hi.toLocaleString()+' Z'));
    const list = element('ol',null,'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,205px),1fr));gap:3px 9px;max-height:125px;overflow:auto;list-style:none;margin:5px 0;padding:0');
    const stamp = new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
    for (const [at,price] of points.reverse()) {
      const row = element('li',null,'display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px;padding:3px 6px;border-radius:3px;font-variant-numeric:tabular-nums');
      const percent = hi === lo ? 100 : Math.round(100*(price-lo)/(hi-lo));
      row.style.background = 'linear-gradient(to right,var(--roi-info-soft) '+percent+'%,transparent '+percent+'%)';
      row.append(element('small',stamp.format(at)),element('b',price.toLocaleString()+' Z'));
      list.append(row);
    }
    box.append(list,element('small','台北時間 · 近 7 天最多 32 筆，改價即記，同價每 6 小時記一次。掛牌價不代表成交價。'+
      (marketHistory.memoryOnly?' 儲存空間不足或受限，僅保留於本頁。':'')));
  }
