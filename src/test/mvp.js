
  // MVP 雷達（個人 MVP 時刻表）：融入儀表盤頂部與分頁，點選視窗外畫面自動關閉（儀表盤保留）
  function createMvpSchedule() {
    const schedules = {"俄塞里斯":[["夢羅克金字塔 4樓","moc_pryd04",3600000,600000]],"巴風特":[["普隆德拉迷宮森林 3樓","prt_maze03",7200000,600000]],"死靈":[["吉芬地下密穴 3樓","gef_dun02",7200000,600000]],"蜂后":[["妙勒妙勒尼山脈北區 04","mjolnir_04",7200000,600000]],"黃金蟲":[["普隆德拉地下水道 4樓","prt_sewb4",3600000,600000]],"獸人英雄":[["吉芬原野 02","gef_fild02",86400000,600000],["西邊 獸人村","gef_fild14",3600000,600000]],"海盜之王":[["艾爾貝塔沈船 2樓","treasure02",7200000,600000]],"虎王":[["斐揚森林 11","pay_fild11",7200000,600000]],"蟻后":[["夢羅克螞蟻地獄密穴 2樓","anthell02",7200000,600000]],"月夜貓":[["斐揚洞穴 5樓(廢村)","pay_dun04",3600000,600000]],"法老王":[["夢羅克人面獅身像 地下 5樓","in_sphinx5",3600000,600000]],"皮里恩":[["蘇克拉特沙漠 17","moc_fild17",7200000,600000]],"獸人酋長":[["獸人村","gef_fild10",7200000,600000]],"冰暴騎士":[["薑餅城玩具分類場","xmas_dun02",3600000,600000]],"卡崙":[["薑餅城原野","xmas_fild01",7200000,600000]],"黑暗之王":[["克雷斯特漢姆古城 地下公墓","gl_chyard",3600000,600000]],"烏龜將軍":[["舊良宮","tur_dun04",3600000,600000]],"死靈騎士":[["尼芙菲姆 鬼峽谷","nif_fild02",7980000,0]],"德古拉男爵":[["吉芬地下密穴 2樓","gef_dun01",3600000,600000]],"墨蛇君":[["崑崙武陵道院","gon_dun03",5650000,600000]],"元靈武士":[["天津町 地下神舍","ama_dun03",5460000,600000]],"古埃及王":[["夢羅克金字塔 地下 2樓","moc_pryd06",3600000,600000]],"塔奧群卡":[["克魔島西邊洞穴加露","beach_dun",18000000,600000]],"RSX-0806":[["艾音貝赫礦山 2樓","ein_dun02",7500000,600000]],"白素貞":[["龍之城審良宮","lou_dun03",7000000,600000]],"騎士領主 賽依連":[["活體實驗研究所 地下 3樓","lhz_dun03",6000000,1800000]],"十字刺客 艾勒梅斯":[["活體實驗研究所 地下 3樓","lhz_dun03",6000000,1800000]],"神工匠 哈沃得":[["活體實驗研究所 地下 3樓","lhz_dun03",6000000,1800000]],"神官 瑪嘉雷特":[["活體實驗研究所 地下 3樓","lhz_dun03",6000000,1800000]],"神射手 迪文":[["活體實驗研究所 地下 3樓","lhz_dun03",6000000,1800000]],"超魔導師 凱特莉娜":[["活體實驗研究所 地下 3樓","lhz_dun03",6000000,1800000]],"闇●劍士 賽尼亞":[["活體實驗研究所 地下 2樓","lhz_dun02",7200000,600000]],"貝思波":[["優配擂斯中心部","jupe_core",7200000,600000]],"嗒妮小姐":[["哎喲泰雅 古神殿內部","ayo_dun02",25200000,600000]],"迪塔勒泰晤勒斯":[["毀葛深淵湖水 地下洞穴 3樓","abyss_03",10800000,600000]],"齊爾-D-01":[["機械娃娃工廠 2樓","kh_dun02",7200000,3600000]],"蘭特克力斯":[["毀葛奧丁神殿北區","odin_tem03",28800000,600000]],"幽暗夢魘":[["拉赫神殿聖域二樓中區","ra_san05",18000000,600000]],"阿特羅斯":[["拉赫歐茲峽谷 02","ra_fild02",14400000,600000],["拉赫 伊達平原 03","ra_fild03",10800000,600000],["拉赫 阿巫敦拉草原 04","ra_fild04",18000000,600000]],"伊夫利特":[["菲音斯 托爾火山洞穴 3樓","thor_v03",39600000,600000]],"墮落大神官 悉潘":[["無名島修道院 地下1樓","abbey02",7200000,600000]],"詛咒蠅王":[["無名島修道院 地下2樓","abbey03",43200000,600000]],"青冠龍":[["莫斯科森林最深處","mosk_dun03",7200000,600000]]};
    const format = new Intl.DateTimeFormat('zh-TW', {
      timeZone: 'Asia/Taipei', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    });
    const formatTimeOnly = new Intl.DateTimeFormat('zh-TW', {
      timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    });

    function readMinute(text, now) {
      const line = text.normalize('NFKC').trim();
      const match = line.match(/最後一次擊殺:\s*(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})$/)
        || line.match(/打倒過\s*\(\s*(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})\s*\)\s*,\s*隊伍現在遇不到/);
      if (!match) return null;
      const [, month, day, hour, minute] = match.map(Number);
      if (hour > 23 || minute > 59) return null;
      const taipeiNow = new Date(now + 8 * 3600000);
      const year = taipeiNow.getUTCFullYear();
      let nearest = null;
      for (const y of [year, year - 1, year + 1]) {
        const local = new Date(Date.UTC(y, month - 1, day, hour, minute));
        const time = local.getTime() - 8 * 3600000;
        if (local.getUTCMonth() !== month - 1 || local.getUTCDate() !== day || time > now + 300000) continue;
        if (nearest === null || Math.abs(time - now) < Math.abs(nearest - now)) nearest = time;
      }
      return nearest;
    }

    function node(tag, text, className) {
      const el = document.createElement(tag);
      if (text != null) el.textContent = text;
      if (className) el.className = className;
      return el;
    }

    function formatDuration(ms) {
      const totalMin = Math.max(1, Math.ceil(ms / 60000));
      if (totalMin < 60) return totalMin + ' 分';
      const h = Math.floor(totalMin / 60);
      const m = totalMin % 60;
      return m ? `${h} 小時 ${m} 分` : `${h} 小時`;
    }

    function formatRange(start, end) {
      const s = format.format(start);
      const eFull = format.format(end);
      return s.slice(0, 5) === eFull.slice(0, 5)
        ? `${s} ～ ${formatTimeOnly.format(end)}`
        : `${s} ～ ${eFull}`;
    }

    const monsterIds = {"俄塞里斯":1038,"巴風特":1039,"死靈":1046,"蜂后":1059,"黃金蟲":1086,"獸人英雄":1087,"海盜之王":1112,"虎王":1115,"蟻后":1147,"月夜貓":1150,"法老王":1157,"皮里恩":1159,"獸人酋長":1190,"冰暴騎士":1251,"卡崙":1252,"黑暗之王":1272,"烏龜將軍":1312,"死靈騎士":1373,"德古拉男爵":1389,"墨蛇君":1418,"元靈武士":1492,"古埃及王":1511,"塔奧群卡":1583,"RSX-0806":1623,"白素貞":1630,"騎士領主 賽依連":1646,"十字刺客 艾勒梅斯":1647,"神工匠 哈沃得":1648,"神官 瑪嘉雷特":1649,"神射手 迪文":1650,"超魔導師 凱特莉娜":1651,"闇●劍士 賽尼亞":1658,"貝思波":1685,"嗒妮小姐":1688,"迪塔勒泰晤勒斯":1719,"齊爾-D-01":1734,"蘭特克力斯":1751,"幽暗夢魘":1768,"阿特羅斯":1785,"伊夫利特":1832,"墮落大神官 悉潘":1871,"詛咒蠅王":1874,"青冠龍":1885};
    const frames = new Map();
    async function drawPortrait(canvas) {
      const id = canvas.dataset.monster;
      try {
        if (!frames.has(id)) frames.set(id, fetch('/client/mob/'+id+'.json')
          .then(async response => {
            if (!response.ok) throw Error();
            const frame = (await response.json()).stand.frames[0];
            if (!Array.isArray(frame) || frame.length < 4 || !frame.slice(0,4).every(Number.isFinite) || frame[2] <= 0 || frame[3] <= 0) throw Error();
            return frame;
          }).catch(error => { frames.delete(id); throw error; }));
        const [x,y,w,h] = await frames.get(id);
        if (!canvas.isConnected || !isRadarOpen()) { if (canvas.isConnected) portraits.observe(canvas); return; }
        const image = new Image();
        image.src = '/client/mob/'+id+'.png';
        await image.decode();
        const ctx = canvas.getContext('2d');
        const scale = Math.min(2, (canvas.width-8)/w, (canvas.height-8)/h);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(image,x,y,w,h,(canvas.width-w*scale)/2,(canvas.height-h*scale)/2,w*scale,h*scale);
      } catch {
        if (canvas.isConnected) canvas.parentElement?.replaceChildren(node('small','圖片暫缺','no-portrait'));
      }
    }

    const style = node('style', `
      #roi-helper-mvp-open {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 4px;
        border: 0;
        border-bottom: 2px solid transparent;
        background: transparent;
      }
      #roi-helper-mvp-open:hover,
      #roi-helper-mvp-open[aria-expanded="true"] {
        border-bottom-color: var(--roi-info);
        color: var(--roi-title-text);
        background: var(--roi-surface);
      }
      #roi-helper-mvp-open .badge {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 16px;
        height: 16px;
        padding: 0 4px;
        border-radius: 999px;
        background: var(--roi-warn-soft);
        color: var(--roi-warning);
        border: 1px solid color-mix(in srgb, var(--roi-warning) 45%, transparent);
        font-size: 10.5px;
        font-weight: 800;
        font-variant-numeric: tabular-nums;
      }
      #roi-helper-mvp-open .badge:empty { display: none; }

      #roi-helper-mvp-panel {
        position: fixed;
        inset: 0;
        margin: auto;
        z-index: 2147483647;
        box-sizing: border-box;
        width: min(920px, calc(100vw - 24px));
        height: fit-content;
        max-height: 84vh;
        max-height: 84dvh;
        padding: 0;
        background: var(--roi-surface);
        backdrop-filter: blur(10px);
        color: var(--roi-text);
        border: 1px solid var(--roi-frame);
        border-radius: var(--roi-radius);
        box-shadow: 0 18px 48px var(--roi-shadow);
        font: 13px/1.45 system-ui, -apple-system, "Microsoft JhengHei", sans-serif;
        overflow: hidden;
      }
      #roi-helper-mvp-panel:not([open]) { display: none; }
      #roi-helper-mvp-panel[open] { display: flex; flex-direction: column; }

      #roi-helper-mvp-panel button {
        border: 1px solid var(--roi-edge);
        background: var(--roi-btn-bg);
        color: var(--roi-text);
        border-radius: var(--roi-radius-sm);
        padding: 5px 11px;
        font: inherit;
        font-weight: 600;
        cursor: pointer;
        transition: background .15s ease, border-color .15s ease, color .15s ease;
      }
      #roi-helper-mvp-panel button:hover {
        background: var(--roi-hover);
        border-color: var(--roi-frame);
      }
      #roi-helper-mvp-panel button:focus-visible,
      #roi-helper-mvp-open:focus-visible,
      #roi-helper-mvp-panel input:focus-visible {
        outline: 2px solid var(--roi-info);
        outline-offset: 2px;
      }

      #roi-helper-mvp-panel header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 11px 16px;
        background: var(--roi-title);
        border-bottom: 1px solid var(--roi-edge);
      }
      #roi-helper-mvp-panel .title-wrap {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
      }
      #roi-helper-mvp-panel .title-row {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      #roi-helper-mvp-panel h2 {
        margin: 0;
        color: var(--roi-title-text);
        font-size: 15.5px;
        font-weight: 750;
        letter-spacing: .01em;
      }
      #roi-helper-mvp-panel .header-actions {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-shrink: 0;
      }
      #roi-helper-mvp-panel .btn-ghost {
        background: color-mix(in srgb, var(--roi-title-text) 10%, transparent);
        border-color: color-mix(in srgb, var(--roi-title-text) 24%, transparent);
        color: var(--roi-title-text);
      }
      #roi-helper-mvp-panel .btn-ghost:hover {
        background: color-mix(in srgb, var(--roi-title-text) 20%, transparent);
      }

      #roi-helper-mvp-panel .toolbar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 9px 16px;
        background: var(--roi-panel);
        border-bottom: 1px solid var(--roi-edge-soft);
        font-size: 12.5px;
      }
      #roi-helper-mvp-panel .toolbar label {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        color: var(--roi-text);
        cursor: pointer;
      }
      #roi-helper-mvp-panel .toolbar input[type="checkbox"],
      #roi-helper-mvp-panel .mvp-rotation input[type="checkbox"] {
        accent-color: var(--roi-info);
      }
      #roi-helper-mvp-panel .filters {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      #roi-helper-mvp-panel .filter-chip {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 10px;
        border-radius: 999px;
        border: 1px solid var(--roi-edge-soft);
        background: var(--roi-surface);
        color: var(--roi-muted);
        font-size: 12px;
        font-weight: 600;
        white-space: nowrap;
      }
      #roi-helper-mvp-panel .filter-chip:hover {
        border-color: var(--roi-frame);
        color: var(--roi-text);
      }
      #roi-helper-mvp-panel .filter-chip[aria-pressed="true"] {
        background: var(--roi-selected);
        border-color: var(--roi-frame);
        color: var(--roi-title-text);
        font-weight: 700;
      }
      #roi-helper-mvp-panel .filter-chip .count {
        padding: 0 5px;
        border-radius: 999px;
        background: var(--roi-panel);
        color: var(--roi-muted);
        font-size: 11px;
        font-variant-numeric: tabular-nums;
      }
      #roi-helper-mvp-panel .filter-chip[aria-pressed="true"] .count {
        background: var(--roi-surface);
        color: var(--roi-info);
      }

      #roi-helper-mvp-panel .search-wrap {
        position: relative;
        flex: 1 1 200px;
        max-width: 260px;
      }
      #roi-helper-mvp-panel .search-input {
        width: 100%;
        box-sizing: border-box;
        padding: 5px 28px 5px 10px;
        border: 1px solid var(--roi-edge);
        border-radius: var(--roi-radius-sm);
        background: var(--roi-inset);
        color: var(--roi-text);
        font: inherit;
        font-size: 12.5px;
      }
      #roi-helper-mvp-panel .search-input::placeholder { color: var(--roi-muted); }
      #roi-helper-mvp-panel .search-clear {
        position: absolute;
        right: 4px;
        top: 50%;
        transform: translateY(-50%);
        padding: 1px 6px;
        border: none;
        background: transparent;
        color: var(--roi-muted);
        font-size: 14px;
        line-height: 1;
      }
      #roi-helper-mvp-panel .search-clear:hover {
        background: transparent;
        color: var(--roi-text);
      }

      #roi-helper-mvp-panel .mvp-rotation {
        padding: 7px 16px;
        background: var(--roi-inset);
        border-bottom: 1px solid var(--roi-edge-soft);
        font-size: 12.5px;
      }
      #roi-helper-mvp-panel .mvp-rotation > summary {
        display: flex;
        align-items: center;
        gap: 6px;
        cursor: pointer;
        font-weight: 700;
        color: var(--roi-title-text);
        user-select: none;
        list-style: none;
      }
      #roi-helper-mvp-panel .mvp-rotation > summary::-webkit-details-marker { display: none; }
      #roi-helper-mvp-panel .mvp-rotation > summary::before {
        content: '▸';
        display: inline-block;
        font-size: 11px;
        color: var(--roi-muted);
        transition: transform .15s ease;
      }
      #roi-helper-mvp-panel .mvp-rotation[open] > summary::before { transform: rotate(90deg); }
      #roi-helper-mvp-panel .mvp-rotation-list {
        max-height: 24vh;
        overflow: auto;
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
        gap: 4px 10px;
        margin: 8px 0;
        padding: 8px;
        background: var(--roi-surface);
        border: 1px solid var(--roi-edge-soft);
        border-radius: var(--roi-radius-sm);
        scrollbar-width: thin;
      }
      #roi-helper-mvp-panel .mvp-rotation-list label {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 2px 4px;
        border-radius: 4px;
        cursor: pointer;
      }
      #roi-helper-mvp-panel .mvp-rotation-list label:hover {
        background: var(--roi-hover);
      }
      #roi-helper-mvp-panel .mvp-rotation-actions {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
      }

      #roi-helper-mvp-panel small { color: var(--roi-muted); font-size: 12px; }

      #roi-helper-mvp-panel main {
        padding: 14px 16px;
        overflow: auto;
        overscroll-behavior: contain;
        display: flex;
        flex-direction: column;
        gap: 14px;
        scrollbar-width: thin;
      }
      #roi-helper-mvp-panel .notice-bar {
        margin: 0;
        padding: 8px 12px;
        border-radius: 8px;
        background: var(--roi-panel);
        border: 1px solid var(--roi-edge-soft);
        color: var(--roi-text);
        font-size: 12px;
      }
      #roi-helper-mvp-panel .notice-bar.warn {
        background: var(--roi-warn-soft);
        border-color: color-mix(in srgb, var(--roi-warning) 45%, var(--roi-edge));
        color: var(--roi-warning);
      }

      #roi-helper-mvp-panel .group-section {
        display: flex;
        flex-direction: column;
        gap: 9px;
      }
      #roi-helper-mvp-panel .group-header {
        display: flex;
        align-items: center;
        gap: 8px;
        padding-bottom: 5px;
        border-bottom: 1px solid var(--roi-edge-soft);
        color: var(--roi-text);
        font-size: 12.5px;
        font-weight: 700;
        letter-spacing: .02em;
      }
      #roi-helper-mvp-panel .group-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        flex-shrink: 0;
      }
      #roi-helper-mvp-panel .group-dot.window { background: var(--roi-warning); box-shadow: 0 0 6px color-mix(in srgb, var(--roi-warning) 55%, transparent); }
      #roi-helper-mvp-panel .group-dot.upcoming { background: var(--roi-info); }
      #roi-helper-mvp-panel .group-dot.passed { background: var(--roi-success); }
      #roi-helper-mvp-panel .group-dot.unknown { background: var(--roi-muted); }
      #roi-helper-mvp-panel .group-count {
        color: var(--roi-muted);
        font-size: 11.5px;
        font-weight: 500;
      }

      #roi-helper-mvp-panel .cards-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(100%, 360px), 1fr));
        gap: 10px;
        align-items: stretch;
      }

      #roi-helper-mvp-panel article.mvp-card {
        position: relative;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        gap: 9px;
        padding: 11px 12px 11px 13px;
        background: var(--roi-panel);
        border: 1px solid var(--roi-edge-soft);
        border-left-width: 3.5px;
        border-radius: 9px;
        transition: border-color .15s ease, background .15s ease;
      }
      #roi-helper-mvp-panel article.mvp-card:hover {
        border-color: var(--roi-frame);
      }
      #roi-helper-mvp-panel article.mvp-card[data-state="window"] {
        border-left-color: var(--roi-warning);
      }
      #roi-helper-mvp-panel article.mvp-card[data-state="upcoming"] {
        border-left-color: var(--roi-info);
      }
      #roi-helper-mvp-panel article.mvp-card[data-state="passed"] {
        border-left-color: var(--roi-success);
      }
      #roi-helper-mvp-panel article.mvp-card[data-state="unknown"] {
        border-left-color: var(--roi-edge);
        opacity: .9;
      }

      #roi-helper-mvp-panel .boss-head {
        display: flex;
        align-items: center;
        gap: 11px;
      }
      #roi-helper-mvp-panel .portrait {
        flex: 0 0 60px;
        height: 60px;
        display: grid;
        place-items: center;
        border: 1px solid var(--roi-edge-soft);
        border-radius: 8px;
        background: var(--roi-inset);
        overflow: hidden;
      }
      #roi-helper-mvp-panel canvas {
        width: 60px;
        height: 60px;
        image-rendering: pixelated;
      }
      #roi-helper-mvp-panel .no-portrait {
        color: var(--roi-muted);
        font-size: 11px;
      }
      #roi-helper-mvp-panel .boss-info {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      #roi-helper-mvp-panel .boss-title-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      #roi-helper-mvp-panel h3 {
        margin: 0;
        color: var(--roi-text);
        font-size: 15px;
        font-weight: 700;
        letter-spacing: .01em;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      #roi-helper-mvp-panel .status-pill {
        flex-shrink: 0;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
        background: var(--roi-surface);
        color: var(--roi-muted);
        border: 1px solid var(--roi-edge-soft);
      }
      #roi-helper-mvp-panel .status-pill[data-state="window"] {
        background: var(--roi-warn-soft);
        border-color: color-mix(in srgb, var(--roi-warning) 45%, transparent);
        color: var(--roi-warning);
      }
      #roi-helper-mvp-panel .status-pill[data-state="upcoming"] {
        background: var(--roi-info-soft);
        border-color: color-mix(in srgb, var(--roi-info) 45%, transparent);
        color: var(--roi-info);
      }
      #roi-helper-mvp-panel .status-pill[data-state="passed"] {
        background: var(--roi-ok-soft);
        border-color: color-mix(in srgb, var(--roi-success) 45%, transparent);
        color: var(--roi-success);
      }

      #roi-helper-mvp-panel .kill-meta {
        display: flex;
        align-items: center;
        gap: 6px;
        color: var(--roi-muted);
        font-size: 11.5px;
        font-variant-numeric: tabular-nums;
      }
      #roi-helper-mvp-panel .source-tag {
        padding: 1px 6px;
        border-radius: 4px;
        background: var(--roi-info-soft);
        color: var(--roi-info);
        font-size: 10.5px;
        font-weight: 600;
      }

      #roi-helper-mvp-panel .maps-list {
        display: flex;
        flex-direction: column;
        gap: 7px;
        padding-top: 8px;
        border-top: 1px solid var(--roi-edge-soft);
      }
      #roi-helper-mvp-panel .multi-map-hint {
        color: var(--roi-muted);
        font-size: 11px;
      }
      #roi-helper-mvp-panel .map-row {
        display: flex;
        flex-direction: column;
        gap: 5px;
        padding: 7px 9px;
        border-radius: 7px;
        background: var(--roi-surface);
        border: 1px solid var(--roi-edge-soft);
      }
      #roi-helper-mvp-panel .map-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      #roi-helper-mvp-panel .map-btn {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 4px 9px;
        background: var(--roi-panel);
        border-color: var(--roi-edge);
        color: var(--roi-text);
        font-size: 12px;
        font-weight: 600;
        text-align: left;
      }
      #roi-helper-mvp-panel .map-btn:hover {
        background: var(--roi-selected);
        border-color: var(--roi-frame);
        color: var(--roi-title-text);
      }
      #roi-helper-mvp-panel .map-btn::after {
        content: '同帳號前往 ›';
        color: var(--roi-info);
        font-size: 11px;
        font-weight: 600;
      }
      #roi-helper-mvp-panel .interval-tag {
        color: var(--roi-muted);
        font-size: 11px;
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
      }
      #roi-helper-mvp-panel .window-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        font-size: 12px;
      }
      #roi-helper-mvp-panel .window-label {
        color: var(--roi-muted);
        font-size: 11.5px;
      }
      #roi-helper-mvp-panel .time {
        color: var(--roi-warning);
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }
      #roi-helper-mvp-panel .progress-track {
        height: 4px;
        border-radius: 999px;
        background: var(--roi-inset);
        overflow: hidden;
      }
      #roi-helper-mvp-panel .progress-fill {
        height: 100%;
        border-radius: 999px;
        background: var(--roi-info);
      }
      #roi-helper-mvp-panel .progress-fill[data-state="window"] { background: var(--roi-warning); }
      #roi-helper-mvp-panel .progress-fill[data-state="passed"] { background: var(--roi-success); }

      #roi-helper-mvp-panel .empty-state {
        padding: 28px 16px;
        text-align: center;
        color: var(--roi-muted);
        background: var(--roi-panel);
        border: 1px dashed var(--roi-edge);
        border-radius: 9px;
      }

      #roi-helper-mvp-panel .mvp-travel {
        display: grid;
        gap: 6px;
        padding: 0 16px;
        font-size: 12px;
      }
      #roi-helper-mvp-panel .mvp-travel:has([role="status"]:not(:empty)) {
        padding: 8px 16px;
        background: var(--roi-inset);
        border-top: 1px solid var(--roi-edge-soft);
      }
      #roi-helper-mvp-panel footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 9px 16px;
        background: var(--roi-panel);
        border-top: 1px solid var(--roi-edge-soft);
      }
      @media (prefers-reduced-motion: reduce) {
        #roi-helper-mvp-panel button, #roi-helper-mvp-panel article.mvp-card, #roi-helper-mvp-panel .mvp-rotation > summary::before { transition: none; }
      }

      @media (max-width: 560px) {
        #roi-helper-mvp-panel .toolbar { flex-direction: column; align-items: stretch; }
        #roi-helper-mvp-panel .filters { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; }
        #roi-helper-mvp-panel .filters::-webkit-scrollbar { display: none; }
        #roi-helper-mvp-panel .filter-chip { flex-shrink: 0; }
        #roi-helper-mvp-panel .search-wrap { max-width: none; }
        #roi-helper-mvp-panel .map-top { flex-wrap: wrap; }
      }
    `);
    document.head.append(style);

    const open = document.createElement('button');
    open.id = 'roi-helper-mvp-open';
    open.type = 'button';
    open.className = 'ro-tab';
    open.setAttribute('aria-expanded', 'false');
    open.setAttribute('aria-controls', 'roi-helper-mvp-panel');
    open.title = '開啟／收合 MVP 雷達（開啟時點視窗外畫面可自動關閉）';
    const openLabel = node('span', '🧭 MVP');
    const openBadge = node('span', '', 'badge');
    openBadge.title = '目前處於預估重生時段的 MVP 數量';
    open.append(openLabel, openBadge);

    const panel = document.createElement('div');
    panel.id = 'roi-helper-mvp-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'false');
    panel.setAttribute('aria-labelledby', 'roi-helper-mvp-title');
    panel.hidden = true;

    const isRadarOpen = () => !panel.hidden && panel.hasAttribute('open');

    const title = node('h2', '🧭 個人 MVP 雷達');
    title.id = 'roi-helper-mvp-title';
    const meta = node('small', '');
    const titleRow = node('div', null, 'title-row');
    titleRow.append(title);
    const titleWrap = node('div', null, 'title-wrap');
    titleWrap.append(titleRow, meta);

    const refresh = node('button', '重新整理');
    refresh.type = 'button';
    const close = node('button', '關閉', 'btn-ghost');
    close.type = 'button';

    let refreshTimer;
    function closeRadar(returnFocus = false) {
      if (!isRadarOpen()) return;
      panel.removeAttribute('open');
      panel.hidden = true;
      open.setAttribute('aria-expanded', 'false');
      clearInterval(refreshTimer);
      portraits.disconnect();
      if (returnFocus && open.isConnected) open.focus({ preventScroll: true });
    }

    close.onclick = () => closeRadar(true);

    const headerActions = node('div', null, 'header-actions');
    headerActions.append(refresh, close);
    const header = document.createElement('header');
    header.append(titleWrap, headerActions);

    let activeFilter = 'all';
    let searchQuery = '';
    const filterDefs = [
      ['all', '全部'],
      ['ready', '可挑戰'],
      ['upcoming', '即將重生'],
      ['recorded', '有紀錄']
    ];
    const filterBar = node('div', null, 'filters');
    const filterButtons = new Map();
    for (const [key, label] of filterDefs) {
      const btn = node('button', null, 'filter-chip');
      btn.type = 'button';
      btn.setAttribute('aria-pressed', key === activeFilter ? 'true' : 'false');
      const txt = node('span', label);
      const cnt = node('span', '0', 'count');
      btn.append(txt, cnt);
      btn.onclick = () => {
        activeFilter = key;
        for (const [k, b] of filterButtons) {
          b.setAttribute('aria-pressed', k === activeFilter ? 'true' : 'false');
        }
        render(latestData || capture());
      };
      filterButtons.set(key, btn);
      filterBar.append(btn);
    }

    const searchWrap = node('div', null, 'search-wrap');
    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'search-input';
    searchInput.placeholder = '搜尋 MVP 或地圖名稱 / ID…';
    searchInput.setAttribute('aria-label', '搜尋 MVP 或地圖');
    const searchClear = node('button', '×', 'search-clear');
    searchClear.type = 'button';
    searchClear.title = '清除搜尋';
    searchClear.hidden = true;
    searchInput.addEventListener('input', () => {
      searchQuery = searchInput.value.trim().toLowerCase();
      searchClear.hidden = !searchQuery;
      render(latestData || capture());
    });
    searchClear.onclick = () => {
      searchInput.value = '';
      searchQuery = '';
      searchClear.hidden = true;
      searchInput.focus();
      render(latestData || capture());
    };
    searchWrap.append(searchInput, searchClear);

    const toolbar = node('div', null, 'toolbar');
    const mergeLabel = document.createElement('label');
    const mergeSwitch = document.createElement('input');
    mergeSwitch.type = 'checkbox';
    mergeSwitch.checked = state.mvpMergeRoster;
    mergeSwitch.onchange = () => {
      state.mvpMergeRoster = mergeSwitch.checked;
      savePrefs();
      refreshPreferences();
    };
    mergeLabel.append(mergeSwitch, ' 合併同帳號分身紀錄');
    toolbar.append(filterBar, mergeLabel, searchWrap);

    const results = document.createElement('main');
    const footer = document.createElement('footer');
    footer.append(
      node('small', '台北時間 (UTC+8) · 點選視窗外畫面自動關閉'),
      node('small', '點擊地圖讓本帳號同隊角色前往，擺攤角色略過')
    );

    const portraits = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting && isRadarOpen()) {
        portraits.unobserve(entry.target);
        drawPortrait(entry.target);
      }
    }, { root: results });

    const travelStatus = node('div');
    travelStatus.setAttribute('role', 'status');
    const travelCancel = node('button', '取消同帳號移動');
    travelCancel.type = 'button';
    travelCancel.hidden = true;
    const travelResults = node('div');
    travelResults.style.cssText = 'max-height:22vh;overflow:auto;';
    const travel = node('section', null, 'mvp-travel');
    travel.append(travelStatus, travelResults, travelCancel);
    panel.append(header, toolbar, results, travel, footer);
    document.body.append(panel);

    function nativeProfileName() {
      const menu = document.querySelector('nav.xp-menubar[aria-label="主選單"]');
      return menu?.parentElement?.querySelector(':scope > .xp-title .caption')
        ?.textContent.match(/-\s*\[([^\]]+)\]/)?.[1].trim() || '';
    }

    function currentSnapshot(expectedName) {
      const root = document.getElementById('root');
      if (!root) return null;
      const key = Object.keys(root).find(k => k.startsWith('__reactContainer$'));
      const stack = [root[key]?.stateNode?.current];
      let identity = null;
      for (let steps = 0; stack.length && steps < 4000; steps++) {
        const fiber = stack.pop();
        if (!fiber) continue;
        const props = fiber.memoizedProps;
        for (const snap of [props?.data?.s, props?.snap, props?.s]) {
          const name = typeof snap?.character?.name === 'string' ? snap.character.name.trim() : '';
          if (!name || (expectedName && name !== expectedName)) continue;
          if (Array.isArray(snap.mvpLastKill)) return snap;
          if (snap.mapId != null) identity ??= snap;
        }
        if (fiber.sibling) stack.push(fiber.sibling);
        if (fiber.child) stack.push(fiber.child);
      }
      return identity;
    }

    function timestamp(value) {
      if (typeof value !== 'number' && typeof value !== 'string') return null;
      const at = typeof value === 'number' ? value : Date.parse(value);
      return Number.isFinite(at) && at > 0 && Number.isFinite(new Date(at).getTime()) ? at : null;
    }

    const visibleIgnoringAria = el => el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
    let navigating = false;
    async function chooseMap(map, id) {
      if (navigating) return;
      navigating = true;
      travelResults.replaceChildren();
      travelStatus.textContent = '同帳號前往 ' + map + '…';
      try {
        const result = await startSharedPartyMove(id, (message) => {
          travelStatus.textContent = map + ' · ' + message;
        }, (cancel) => {
          travelCancel.hidden = !cancel;
          travelCancel.onclick = cancel;
        });
        travelStatus.textContent = result.ok ? '同帳號隊員已抵達 ' + map + ' 並開始掛機' : '同帳號移動未完成 · ' + map;
        for (const line of result.lines) travelResults.append(node('div', line));
      } catch (error) {
        travelStatus.textContent = '無法移動同帳號隊員 · ' + error.message;
      } finally { navigating = false; }
    }

    const cacheRoot = 'ro-idle.mvp.v1/';
    const profileKey = cacheRoot + 'last-profile';
    const memory = new Map();
    const savedKillsCache = new Map();
    const mvpChangeKey = 'roi-mvp-record-change-v1';
    let lastProfile = '';
    let storageFailed = false;
    try { lastProfile = sessionStorage.getItem(profileKey) || ''; } catch { log("mvp", "無法取得或同步本機 MVP 設定"); }

    function prefixFor(profile) {
      return cacheRoot + encodeURIComponent(profile) + '/';
    }

    function mvpBossName(name) {
      const trimmed = name.trim();
      return /^詛咒蠅王?(?:\s*[/／]\s*詛咒蠅王?)?$/.test(trimmed) ? '詛咒蠅王' : trimmed;
    }

    function remember(profile, name, at) {
      const key = prefixFor(profile) + name;
      const previous = memory.get(key) || 0;
      if (at <= previous) return;
      let newest = at;
      try {
        const stored = timestamp(Number(localStorage.getItem(key))) || 0;
        newest = Math.max(stored, at);
        if (at > stored) {
          localStorage.setItem(key, String(at));
          if (typeof GM_addValueChangeListener === 'function') {
            try { GM_setValue(mvpChangeKey, validateMvpChange({ key, at })); } catch { log("mvp", "無法取得或同步本機 MVP 設定"); }
          }
        }
      } catch { storageFailed = true; }
      memory.set(key, newest);
      savedKillsCache.delete(profile);
    }
    function savedKills(profile) {
      if (savedKillsCache.has(profile)) return savedKillsCache.get(profile);
      const prefix = prefixFor(profile);
      const kills = new Map();
      function merge(key, at) {
        if (!key?.startsWith(prefix) || !at) return;
        const name = mvpBossName(key.slice(prefix.length));
        kills.set(name, Math.max(kills.get(name) || 0, at));
      }
      for (const [key, at] of memory) merge(key, at);
      try {
        for (let n = 0; n < localStorage.length; n++) {
          const key = localStorage.key(n);
          if (key?.startsWith(prefix)) merge(key, timestamp(Number(localStorage.getItem(key))));
        }
      } catch { storageFailed = true; }
      if (savedKillsCache.size >= 32) savedKillsCache.delete(savedKillsCache.keys().next().value);
      savedKillsCache.set(profile, kills);
      return kills;
    }

    function validateMvpChange(value) {
      if (!isPlainRecord(value) || typeof value.key !== 'string' || value.key.length > 512 ||
          !value.key.startsWith(cacheRoot) || value.key === profileKey || !timestamp(value.at)) throw Error('MVP 變更訊號格式不符');
      return { key: value.key, at: value.at };
    }
    function invalidateSavedKills(key) {
      if (typeof key !== 'string' || !key.startsWith(cacheRoot) || key === profileKey) return;
      memory.delete(key);
      for (const profile of savedKillsCache.keys()) {
        if (key.startsWith(prefixFor(profile))) savedKillsCache.delete(profile);
      }
    }
    window.addEventListener('storage', event => {
      if (event.storageArea !== localStorage) return;
      if (event.key === null) { memory.clear(); savedKillsCache.clear(); }
      else invalidateSavedKills(event.key);
    });
    listenRemote(mvpChangeKey, validateMvpChange, (change) => invalidateSavedKills(change.key));

    let lastBackgroundAt = -Infinity;
    let latestData;
    let serverRecords = null, serverReadBusy = false, serverReadAt = -Infinity;
    let serverReadError = '';
    async function refreshServerRecords(force = false) {
      const actor = Number(state.activeCharId), epoch = refineIdentityEpoch;
      if (!(actor > 0) || document.hidden || serverReadBusy || (!force && performance.now() - serverReadAt < 15000)) return;
      serverReadBusy = true;
      serverReadAt = performance.now();
      try {
        const result = await partyApiJson('/api/characters/' + actor + '?deferCatchup=1');
        if (Number(state.activeCharId) !== actor || refineIdentityEpoch !== epoch) return;
        const snapshot = result?.snapshot;
        if (Number(result?.characterId) !== actor || !snapshot?.character?.name || !snapshot.mapId ||
            !Array.isArray(snapshot.mvpLastKill) || snapshot.mvpLastKill.some(entry =>
              !entry || typeof entry.name !== 'string' || (!entry.noMvp && entry.at != null && !timestamp(entry.at)))) {
          throw Error('伺服器討伐紀錄尚未完整');
        }
        serverRecords = { actor, epoch, snapshot };
        serverReadError = '';
        const data = capture();
        if (isRadarOpen()) render(data);
      } catch (error) {
        serverReadError = '即時討伐紀錄更新失敗，正在顯示先前紀錄 · ' + error.message;
      } finally { serverReadBusy = false; }
    }
    const findStatsList = () => [...document.querySelectorAll('ul[aria-label="MVP 最後一次擊殺"]')]
      .find((list) => visibleIgnoringAria(list) && !list.closest('[hidden],[inert],[aria-hidden="true"]'));
    function capture(list = findStatsList()) {
      const nativeName = nativeProfileName();
      const fgName = foregroundMvpSnapshot?.character?.name?.trim() || '';
      const api = fgName && (!nativeName || fgName === nativeName) ? foregroundMvpSnapshot : null;
      const snap = api ? null : currentSnapshot(nativeName);
      const profile = nativeName || api?.character?.name?.trim() || snap?.character?.name?.trim() || '';
      if (profile && profile !== lastProfile) {
        lastProfile = profile;
        serverReadError = '';
        try { sessionStorage.setItem(profileKey, profile); } catch { log("mvp", "無法取得或同步本機 MVP 設定"); }
      }
      const live = new Map();
      function record(name, at) {
        if (typeof name !== 'string' || !name || !at) return;
        const boss = mvpBossName(name);
        if (!boss) return;
        live.set(boss, Math.max(live.get(boss) || 0, at));
        if (profile) remember(profile, boss, at);
      }
      if (list) {
        const now = Date.now();
        for (const row of list.children) {
          const name = row.children[0]?.textContent.trim();
          if (name && !/未變身[，,]\s*沒有 MVP/.test(name)) {
            record(name, readMinute(row.children[1]?.textContent || '', now));
          }
        }
      }
      for (const records of [api?.mvpLastKill, snap?.mvpLastKill]) {
        if (!Array.isArray(records)) continue;
        for (const entry of records) {
          if (!entry?.noMvp) record(entry?.name, timestamp(entry?.at));
        }
      }
      for (const source of [api, snap]) recordMapSnapshot(profile, source, live);
      const field = list?.closest('fieldset');
      if (profile && field?.querySelector('legend')?.textContent.trim() === '地點與戰況') {
        const mapRow = [...field.querySelectorAll('span')].find(el => el.textContent.trim() === '地圖')?.parentElement;
        const place = mapRow?.lastElementChild?.textContent.replace(/\s/g, '');
        for (const row of list.children) {
          const boss = mvpBossName(row.children[0]?.textContent || '');
          const map = schedules[boss]?.find(m => m[0].replace(/\s/g, '') === place);
          const at = readMinute(row.children[1]?.textContent || '', Date.now());
          if (map && at && !ambiguousMapTime(profile, boss, map[1], at))
            remember(profile, mapKey(boss, map[1]), at);
        }
      }
      const authoritative = serverRecords?.actor === Number(state.activeCharId) &&
        serverRecords.epoch === refineIdentityEpoch && serverRecords.snapshot.character.name.trim() === profile
        ? serverRecords.snapshot : null;
      if (authoritative) {
        // Fresh authenticated data wins over another character's saved history and old Fiber props,
        // without regressing a newer live kill received from foreground API/Fiber during the 15s refresh window.
        for (const entry of authoritative.mvpLastKill) {
          if (entry.noMvp) continue;
          const boss = mvpBossName(entry.name), at = timestamp(entry.at);
          if (!boss || !at) continue;
          live.set(boss, Math.max(live.get(boss) || 0, at));
          remember(profile, boss, at);
          const id = entry.mapId ?? authoritative.mapId;
          if (schedules[boss]?.some(map => map[1] === id) &&
              (entry.mapId || !ambiguousMapTime(profile, boss, id, at))) {
            const key = mapKey(boss, id);
            live.set(key, Math.max(live.get(key) || 0, at));
            remember(profile, key, at);
          }
        }
      }
      latestData = {profile, live, hasList:Boolean(list) || Array.isArray(snap?.mvpLastKill) || Boolean(api) || Boolean(authoritative)};
      updateFloatingBadge(latestData);
      return latestData;
    }

    function mapKey(boss, id) { return boss + '@' + id; }
    // Native text reports only minutes. An unattributed repeat from a different map
    // cannot confirm a second kill within the same displayed minute.
    function ambiguousMapTime(profile, boss, id, at) {
      const maps = schedules[boss];
      if (!maps || maps.length < 2) return false;
      const kills = savedKills(profile);
      return maps.some(map => map[1] !== id &&
        Math.floor(kills.get(mapKey(boss, map[1])) / 60000) === Math.floor(at / 60000));
    }
    function mapTime(kills, boss, id) {
      return kills.get(mapKey(boss, id)) ?? (schedules[boss]?.length === 1 ? kills.get(boss) : undefined);
    }
    function recordMapSnapshot(profile, snap, live) {
      if (!profile || snap?.character?.name?.trim() !== profile || !Array.isArray(snap.mvpLastKill)) return;
      for (const entry of snap.mvpLastKill) {
        if (entry?.noMvp || typeof entry?.name !== 'string') continue;
        const boss = mvpBossName(entry.name), at = timestamp(entry.at);
        const id = entry.mapId || snap.mapId;
        if (!at || !id || !schedules[boss]?.some(map => map[1] === id)) continue;
        if (!entry.mapId && ambiguousMapTime(profile, boss, id, at)) continue;
        const key = mapKey(boss, id);
        live.set(key, Math.max(at, live.get(key) || 0));
        remember(profile, key, at);
      }
    }
    function bossTiming(name, maps, kills, now) {
      if (!maps.length) return evaluateBoss(name, kills.get(name), [], now);
      const order = ['window', 'passed', 'upcoming', 'unknown'];
      return maps.map(map => evaluateBoss(name, mapTime(kills, name, map[1]), [map], now))
        .sort((a,b) => order.indexOf(a.state) - order.indexOf(b.state) || a.sortTime - b.sortTime)[0];
    }
    function evaluateBoss(name, at, maps, now) {
      const known = Number.isFinite(at);
      if (!known || !maps?.length) {
        return { state: 'unknown', sortTime: Infinity, badgeText: '時間未知' };
      }
      let hasWindow = false;
      let earliestUpcoming = Infinity;
      let latestPassed = -Infinity;
      for (const [, , base, variance] of maps) {
        if (base == null) continue;
        const start = at + base;
        const end = start + (variance || 0);
        if (now >= start && now <= end) hasWindow = true;
        else if (now < start) earliestUpcoming = Math.min(earliestUpcoming, start);
        else latestPassed = Math.max(latestPassed, end);
      }
      if (hasWindow) {
        return { state: 'window', sortTime: 0, badgeText: '重生時段中' };
      }
      if (Number.isFinite(earliestUpcoming)) {
        return {
          state: 'upcoming',
          sortTime: earliestUpcoming,
          badgeText: '約 ' + formatDuration(earliestUpcoming - now) + '後'
        };
      }
      if (latestPassed > -Infinity) {
        return { state: 'passed', sortTime: -latestPassed, badgeText: '已過預估時段' };
      }
      return { state: 'unknown', sortTime: Infinity, badgeText: '時間未知' };
    }

    function displayKills(owner, live) {
      const kills = new Map(owner ? savedKills(owner) : undefined);
      const sources = new Map();
      if (state.mvpMergeRoster && owner && state.chars.some(c => c.name === owner)) {
        for (const c of state.chars) {
          if (!c.name || c.name === owner) continue;
          for (const [name, at] of savedKills(c.name)) {
            if (at <= (kills.get(name) || 0)) continue;
            kills.set(name, at);
            sources.set(name, c.name);
          }
        }
      }
      for (const [name, at] of live) {
        kills.set(name, at);
        sources.delete(name);
      }
      return { kills, sources };
    }
    function refreshPreferences() {
      const rotation = panel.querySelector('.mvp-rotation');
      if (rotation) rotation.hidden = state.rotationEntry === false && !rotation.dataset.running;
      mergeSwitch.checked = state.mvpMergeRoster;
      if (isRadarOpen()) render();
      else if (latestData) updateFloatingBadge(latestData);
    }
    function updateFloatingBadge(data) {
      if (!data) return;
      const now = Date.now();
      const { profile, live, hasList } = data;
      const historical = !profile && !hasList && lastProfile;
      const owner = profile || historical;
      const { kills } = displayKills(owner, live);
      let windowCount = 0;
      for (const [name, maps] of Object.entries(schedules)) {
        const info = bossTiming(name, maps, kills, now);
        if (info.state === 'window') windowCount++;
      }
      const text = state.mvpBadge !== false && windowCount > 0 ? String(windowCount) : '';
      if (openBadge.textContent !== text) openBadge.textContent = text;
    }

    function captureBackground() {
      void refreshServerRecords();
      const now = performance.now();
      if (now - lastBackgroundAt >= TIMING.mvpCaptureGap) {
        capture();
        lastBackgroundAt = now;
      }
      return latestData;
    }

    let lastStatsList, lastStatsText = '', lastStatsProfile = '';
    function syncFromStats() {
      const list = findStatsList();
      const text = list?.textContent || '';
      const profile = nativeProfileName();
      if (list === lastStatsList && text === lastStatsText && profile === lastStatsProfile) return;
      lastStatsList = list;
      lastStatsText = text;
      lastStatsProfile = profile;
      const data = capture(list);
      if (isRadarOpen()) render(data);
    }

    function render(data = capture()) {
      const scrollTop = isRadarOpen() ? results.scrollTop : 0;
      const focused = document.activeElement;
      const focusedBoss = focused?.closest?.('article')?.querySelector('h3')?.textContent;
      const focusedMap = focused?.title;
      portraits.disconnect();
      results.replaceChildren();

      const now = Date.now();
      const { profile, live, hasList } = data;
      const historical = !profile && !hasList && lastProfile;
      const owner = profile || historical;
      const { kills, sources } = displayKills(owner, live);

      if (serverReadError) results.append(node('p', serverReadError, 'notice-bar warn'));
      results.append(node('p', '即時紀錄以伺服器回應為準；尚未讀取的地圖顯示各角色本機快取，歷史筆數可能不同。', 'notice-bar'));

      meta.textContent = historical
        ? `角色：${owner}（本機離線紀錄）`
        : `${profile || '未辨識角色'} · 更新於 ${format.format(now)}`;

      if (historical) {
        results.append(node('p', `目前畫面未載入角色快照，以下顯示「${owner}」在本機保存的擊殺時間。`, 'notice-bar'));
      } else if (!profile && hasList) {
        results.append(node('p', '目前無法辨識角色名稱；開啟一次「統計」分頁即可依角色自動保存紀錄。', 'notice-bar'));
      } else if (!hasList && !kills.size) {
        results.append(node('p', '等待目前角色的地點與戰況紀錄。', 'notice-bar'));
      }
      if (storageFailed) {
        results.append(node('p', '瀏覽器目前無法寫入 localStorage，重新整理網頁後紀錄可能不會保留。', 'notice-bar warn'));
      }

      const allNames = [...new Set([...[...kills.keys()].filter(key => !key.includes('@')), ...Object.keys(schedules)])];
      const items = allNames.map(name => {
        const maps = Object.hasOwn(schedules, name) ? schedules[name] : [];
        let at, sourceKey = name;
        if (maps.length) {
          for (const map of maps) {
            const t = mapTime(kills, name, map[1]);
            if (Number.isFinite(t) && (!Number.isFinite(at) || t > at)) {
              at = t;
              sourceKey = kills.has(mapKey(name, map[1])) ? mapKey(name, map[1]) : name;
            }
          }
          if (!Number.isFinite(at) && maps.length === 1) at = kills.get(name);
        } else {
          at = kills.get(name);
        }
        const evalInfo = bossTiming(name, maps, kills, now);
        return { name, at, sourceKey, maps, ...evalInfo };
      });

      const counts = {
        all: items.length,
        ready: items.filter(i => i.state === 'window' || i.state === 'passed').length,
        upcoming: items.filter(i => i.state === 'upcoming').length,
        recorded: items.filter(i => Number.isFinite(i.at)).length
      };
      for (const [key, btn] of filterButtons) {
        btn.querySelector('.count').textContent = String(counts[key] ?? 0);
      }

      const filtered = items.filter(item => {
        if (activeFilter === 'ready' && item.state !== 'window' && item.state !== 'passed') return false;
        if (activeFilter === 'upcoming' && item.state !== 'upcoming') return false;
        if (activeFilter === 'recorded' && !Number.isFinite(item.at)) return false;
        if (searchQuery) {
          const hitName = item.name.toLowerCase().includes(mvpBossName(searchQuery));
          const hitMap = item.maps.some(([m, id]) => m.toLowerCase().includes(searchQuery) || id.toLowerCase().includes(searchQuery));
          if (!hitName && !hitMap) return false;
        }
        return true;
      });

      if (!filtered.length) {
        results.append(node('div', '沒有符合目前篩選或搜尋條件的 MVP。', 'empty-state'));
        results.scrollTop = 0;
        return;
      }

      const groups = [
        { key: 'window', label: '預估重生時段中（建議立即前往）', list: [] },
        { key: 'upcoming', label: '即將進入重生時段', list: [] },
        { key: 'passed', label: '已過預估時段（可能已重生或未被擊殺）', list: [] },
        { key: 'unknown', label: '尚無擊殺紀錄', list: [] }
      ];
      const groupMap = Object.fromEntries(groups.map(g => [g.key, g]));
      for (const item of filtered) {
        groupMap[item.state].list.push(item);
      }
      for (const g of groups) {
        g.list.sort((a, b) => a.sortTime - b.sortTime || a.name.localeCompare(b.name, 'zh-Hant'));
      }

      for (const g of groups) {
        if (!g.list.length) continue;
        const section = node('section', null, 'group-section');
        const gHeader = node('div', null, 'group-header');
        gHeader.append(
          node('span', null, `group-dot ${g.key}`),
          node('span', g.label),
          node('span', `(${g.list.length})`, 'group-count')
        );
        const grid = node('div', null, 'cards-grid');

        for (const { name, at, sourceKey, maps, state, badgeText } of g.list) {
          const known = Number.isFinite(at);
          const missing = !kills.has(name) && hasList;
          const card = document.createElement('article');
          card.className = 'mvp-card';
          card.dataset.state = state;

          const head = node('div', null, 'boss-head');
          if (Object.hasOwn(monsterIds, name)) {
            const portrait = node('div', null, 'portrait');
            const canvas = document.createElement('canvas');
            canvas.setAttribute('aria-hidden', 'true');
            canvas.width = canvas.height = 128;
            canvas.dataset.monster = monsterIds[name];
            portrait.append(canvas);
            head.append(portrait);
            portraits.observe(canvas);
          }

          const info = node('div', null, 'boss-info');
          const titleLine = node('div', null, 'boss-title-row');
          const pill = node('span', known ? badgeText : (missing ? '清單無紀錄' : '時間未知'), 'status-pill');
          pill.dataset.state = state;
          titleLine.append(node('h3', name), pill);

          const killMeta = node('div', null, 'kill-meta');
          if (known) {
            const isLive = live.get(sourceKey) === at || live.get(name) === at;
            const sourceName = sources.get(sourceKey) ?? sources.get(name);
            killMeta.append(
              node('span', (isLive ? '最後擊殺 ' : '上次紀錄 ') + format.format(at)),
              node('span', sourceName ? '快取 · ' + sourceName : isLive ? '即時' : '快取', 'source-tag')
            );
          } else {
            killMeta.append(node('span', missing ? '目前清單無擊殺紀錄' : '尚未讀取到擊殺時間'));
          }
          info.append(titleLine, killMeta);
          head.append(info);
          card.append(head);

          if (!maps?.length) {
            card.append(node('small', '官方地圖表未列出出沒地圖與重生間隔。'));
            grid.append(card);
            continue;
          }

          const mapsList = node('div', null, 'maps-list');
          if (maps.length > 1 && known) {
            mapsList.append(node('div', '多張候選地圖（請對照實際擊殺地點）', 'multi-map-hint'));
          }

          for (const [map, id, base, variance] of maps) {
            const row = node('div', null, 'map-row');
            const top = node('div', null, 'map-top');
            const place = node('button', map, 'map-btn');
            place.type = 'button';
            place.title = '同帳號前往 ' + id;
            place.onclick = () => chooseMap(map, id);

            const intervalText = base == null
              ? '間隔未知'
              : `${Math.round(base / 60000)}${variance ? '～' + Math.round((base + variance) / 60000) : ''} 分`;
            top.append(place, node('span', intervalText, 'interval-tag'));
            row.append(top);

            if (focusedBoss === name && focusedMap === place.title) {
              place.focus({ preventScroll: true });
            }

            const at = mapTime(kills, name, id);
            if (Number.isFinite(at) && base != null) {
              const start = at + base;
              const end = start + (variance || 0);
              const mapState = now < start ? 'upcoming' : (now <= end ? 'window' : 'passed');

              const winRow = node('div', null, 'window-row');
              const labelText = mapState === 'upcoming'
                ? `約 ${formatDuration(start - now)}後進入`
                : (mapState === 'window' ? '重生時段中' : '已過預估時段');
              const timeEl = node('span', formatRange(start, end), 'time');
              timeEl.setAttribute('aria-label', '預估重生 ' + timeEl.textContent);
              winRow.append(node('span', labelText, 'window-label'), timeEl);
              row.append(winRow);

              const track = node('div', null, 'progress-track');
              const fill = node('div', null, 'progress-fill');
              fill.dataset.state = mapState;
              const ratio = end > at ? Math.max(0, Math.min(1, (now - at) / (end - at))) : 1;
              fill.style.width = Math.round(ratio * 100) + '%';
              track.append(fill);
              row.append(track);
            }

            mapsList.append(row);
          }

          card.append(mapsList);
          grid.append(card);
        }

        section.append(gHeader, grid);
        results.append(section);
      }

      results.scrollTop = scrollTop;
    }

    function draggable(el, handle) {
      const key = el.id + '-position-v1';
      let saved, drag, suppress = false;
      try { saved = JSON.parse(localStorage.getItem(key)); } catch { log("mvp", "無法取得或同步本機 MVP 設定"); }
      function place(x,y) {
        const rect = el.getBoundingClientRect();
        Object.assign(el.style, {margin:'0',right:'auto',bottom:'auto',
          left:Math.max(0, Math.min(x,innerWidth-rect.width))+'px',
          top:Math.max(0, Math.min(y,innerHeight-rect.height))+'px'});
      }
      function restore() {
        if (el.getClientRects().length && saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) place(saved.x,saved.y);
      }
      Object.assign(handle.style,{touchAction:'none',cursor:'grab',userSelect:'none'});
      handle.title='拖曳調整位置';
      handle.addEventListener('pointerdown',e=>{
        if (!e.isPrimary || e.button!==0 || (handle!==el && e.target.closest('button,input'))) return;
        const r=el.getBoundingClientRect();
        drag={id:e.pointerId,x:e.clientX,y:e.clientY,left:r.left,top:r.top};
        suppress=false;
        handle.setPointerCapture(e.pointerId);
      });
      handle.addEventListener('pointermove',e=>{
        if (drag?.id!==e.pointerId) return;
        const dx=e.clientX-drag.x, dy=e.clientY-drag.y;
        if (!suppress && Math.hypot(dx,dy)<5) return;
        suppress=true;
        place(drag.left+dx,drag.top+dy);
      });
      handle.addEventListener('lostpointercapture',()=>{
        if (drag && suppress) {
          const r=el.getBoundingClientRect(); saved={x:r.left,y:r.top};
          try {localStorage.setItem(key,JSON.stringify(saved));} catch { log("mvp", "無法取得或同步本機 MVP 設定"); }
        }
        drag=null;
      });
      handle.addEventListener('click',e=>{
        if (suppress && e.detail) { e.preventDefault();e.stopImmediatePropagation(); }
        suppress=false;
      },true);
      window.addEventListener('resize',restore);
      restore();return restore;
    }

    const positionPanel = draggable(panel, header);
    function openRadar() {
      if (isRadarOpen()) return;
      void refreshServerRecords();
      panel.hidden = false;
      panel.setAttribute('open', '');
      open.setAttribute('aria-expanded', 'true');
      render();
      positionPanel();
      if (!document.activeElement || !panel.contains(document.activeElement)) {
        searchInput.focus({ preventScroll: true });
      }
      clearInterval(refreshTimer);
      refreshTimer = window.setInterval(() => {
        if (isRadarOpen() && !document.hidden) render(captureBackground());
      }, TIMING.mvpRender);
    }
    function toggleRadar() {
      if (isRadarOpen()) closeRadar();
      else openRadar();
    }

    open.onclick = (e) => {
      e.stopPropagation();
      toggleRadar();
    };
    refresh.onclick = () => { void refreshServerRecords(true); render(); };

    document.addEventListener('pointerdown', (e) => {
      if (!isRadarOpen()) return;
      const target = e.target;
      if (!(target instanceof Element)) return;
      if (panel.contains(target) || open.contains(target)) return;
      closeRadar();
    }, true);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isRadarOpen()) closeRadar(true);
    });

    // One controller owns the entire rotation, including the interval between party moves.
    function mountRotation() {
      const details = node('details', null, 'mvp-rotation'), options = node('div', null, 'mvp-rotation-list');
      details.hidden = state.rotationEntry === false;
      details.append(node('summary', '自動輪替 MVP'), options);
      const choices = [];
      for (const [boss, maps] of Object.entries(schedules)) {
        for (const [place, id, delay] of maps) {
          if (!(delay > 0)) continue;
          const label = node('label'), box = node('input');
          box.type = 'checkbox';
          box.dataset.roRotationTarget = String(choices.length + 1);
          label.append(box, boss + ' · ' + place);
          options.append(label);
          choices.push({ boss, id, place, delay, box });
        }
      }
      const actions = node('div', null, 'mvp-rotation-actions');
      const control = node('button', '開始輪替', 'roi-btn roi-btn-primary'), status = node('span');
      control.type = 'button';
      status.setAttribute('role', 'status');
      status.style.color = 'var(--roi-info)';
      actions.append(control, status);
      details.append(actions);
      toolbar.after(details);
      let running = null;
      function stop() {
        running?.abort();
      }
      window.addEventListener('pagehide', stop);
      async function run(signal, selected) {
        const actor = Number(state.activeCharId), epoch = refineIdentityEpoch;
        if (!(actor > 0)) throw Error('無法確認目前角色');
        let profile = '', index = 0, target = null, prior = 0, departed = 0;
        function check() {
          if (signal.aborted || epoch !== refineIdentityEpoch || Number(state.activeCharId) !== actor)
            throw Error('已停止或角色已切換');
        }
        while (true) {
          check();
          const view = await partyApiJson('/api/characters/' + actor + '?deferCatchup=1');
          check();
          const snap = view?.snapshot, name = snap?.character?.name?.trim();
          if (Number(view?.characterId) !== actor || !name || (profile && profile !== name))
            throw Error('無法核對目前角色');
          profile = name;
          const live = new Map();
          if (!snap.mapId || !Array.isArray(snap.mvpLastKill) || snap.mvpLastKill.some(entry =>
            !entry || typeof entry.name !== 'string' || (!entry.noMvp && entry.at != null && !timestamp(entry.at)))) {
            status.textContent = '等待完整地點與戰況紀錄';
          } else {
            recordMapSnapshot(profile, snap, live);
            if (target) {
              if (snap.mapId !== target.id) throw Error('目前地圖與輪替目標不同');
              const at = live.get(mapKey(target.boss, target.id));
              if (at && at > prior && at >= departed) {
                status.textContent = '已確認擊殺 ' + target.boss + ' · ' + target.place;
                target = null;
              } else if (at && at < departed && Date.now() < at + target.delay) {
                status.textContent = target.place + ' 已有討伐紀錄，等待重生';
                target = null;
              } else status.textContent = '等待確認擊殺 ' + target.boss + ' · ' + target.place;
            }
            if (!target && !document.hidden) {
              const kills = savedKills(profile);
              for (let offset = 0; offset < selected.length; offset++) {
                const n = (index + offset) % selected.length, choice = selected[n];
                const at = mapTime(kills, choice.boss, choice.id) || 0;
                if (at && Date.now() < at + choice.delay) continue;
                target = choice;
                index = (n + 1) % selected.length;
                prior = at;
                departed = Date.now();
                const result = await startSharedPartyMove(choice.id, message => {
                  status.textContent = choice.place + ' · ' + message;
                }, cancel => {
                  if (cancel) signal.addEventListener('abort', cancel, { once:true });
                  else if (cancelTravel) signal.removeEventListener('abort', cancelTravel);
                  cancelTravel = cancel;
                });
                check();
                if (!result.ok) throw Error('全隊移動未完成 · ' + result.lines.join('／'));
                status.textContent = '已抵達 ' + choice.place + '，等待確認擊殺';
                break;
              }
              if (!target) status.textContent = '所選地圖尚未進入重生時段';
            }
          }
          await new Promise(resolve => {
            const done = () => { clearTimeout(timer); signal.removeEventListener('abort', done); resolve(); };
            const timer = setTimeout(done, 10000);
            signal.addEventListener('abort', done, { once:true });
          });
        }
      }
      let cancelTravel = null;
      control.onclick = async () => {
        if (running) { stop(); return; }
        const selected = choices.filter(c => c.box.checked);
        if (!selected.length) { status.textContent = '請先勾選目標'; return; }
        if (!navigator.locks?.request) { status.textContent = '此瀏覽器無法鎖定輪替分頁'; return; }
        const session = new AbortController();
        running = session;
        details.dataset.running = '1';
        control.textContent = '停止輪替';
        choices.forEach(c => { c.box.disabled = true; });
        try {
          await navigator.locks.request('roi-mvp-rotation', { ifAvailable:true }, lock => {
            if (!lock) throw Error('另一個分頁正在輪替');
            return run(session.signal, selected);
          });
        } catch (error) { status.textContent = '輪替停止 · ' + error.message; }
        finally {
          running = null;
          cancelTravel = null;
          delete details.dataset.running;
          details.hidden = state.rotationEntry === false;
          control.textContent = '開始輪替';
          choices.forEach(c => { c.box.disabled = false; });
        }
      };
    }
    mountRotation();
    captureBackground();
    window.setInterval(() => { if (!document.hidden) captureBackground(); }, TIMING.mvpBackground);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) captureBackground(); });
    window.addEventListener('pagehide', captureBackground);
    document.addEventListener('click', event => {
      const control = event.target.closest?.('button, [role="tab"], a');
      if (control && !control.closest('#ro-helper-hud') && !panel.contains(control) && /掛機設定|尋找怪物|切換角色|回城|地圖/.test(control.textContent)) captureBackground();
    }, true);
    const knownBosses = new Set(Object.keys(schedules).map(clean));
    return { button: open, syncFromStats, refreshPreferences, isKnownBoss: name => knownBosses.has(name) };
  }
