// Optional real browser smoke tests with an isolated game-shaped fixture; no live requests.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {chromium,firefox} = require(process.env.ROI_PLAYWRIGHT || 'playwright');
const script=fs.readFileSync(process.argv[2] || 'ro-idle-helper.test.user.js','utf8')
  .replace(/\}\)\(\);\s*$/, 'window.helper = {state, syncMktMount, scanMarket, stopMarketScan, runPageRouter};})();');

async function check(browser, name, viewport) {
  const page = await browser.newPage({viewport});
  const errors=[],writes=[];
  page.setDefaultTimeout(4500);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    const req=route.request(), url=new URL(req.url());
    if(req.method()!=='GET') writes.push(req.method());
    if(req.resourceType()==='document')return route.fulfill({contentType:'text/html; charset=utf-8',body:
      '<!doctype html><style>*{box-sizing:border-box}body{margin:8px;font:14px system-ui}fieldset{min-width:0;margin:0;padding:6px}</style><div id="root"><fieldset><legend>搜尋所有城鎮的攤位</legend><form><input><button>搜尋</button></form></fieldset></div>'});
    const data = url.pathname==='/api/vending' ? {shops:url.searchParams.get('mapId')==='geffen' ? [
      {vendorId:1,vendorName:'跨城商人',mapId:'geffen',items:[
        {itemId:1101,cartUid:3,name:'有洞的超長名稱魔法短劍',price:12345678901,qty:1,refine:10,cards:[4001,4002]},
        {itemId:501,cartUid:4,name:'紅色藥水',price:35,qty:5000}
      ]}] : []}
      : url.pathname==='/api/characters' ? {characters:[{id:1,name:'甲'}]}
      : {characterId:1,snapshot:{mapId:'prt_fild01',character:{name:'甲'},mvpLastKill:[]}};
    return route.fulfill({contentType:'application/json',json:data});
  });
  await page.goto('https://ro-idle.app/',{waitUntil:'networkidle'});
  await page.evaluate(()=>{
    Object.assign(window,{unsafeWindow:window, GM_getValue:(_,v)=>v, GM_setValue(){}, GM_addValueChangeListener(){}, GM_notification(){}});
  });
  await page.addScriptTag({content:script});
  await page.evaluate(async()=>{
    const t=window.helper;
    t.state.activeCharId=1;
    t.syncMktMount();t.stopMarketScan();
    await t.scanMarket();t.stopMarketScan();
    document.querySelector('#ro-helper-hud')?.style.setProperty('display','none','important');
    document.querySelector('#ro-fab')?.style.setProperty('display','none','important');
  });
  const rows=page.locator('.roi-mkt-row');
  assert.equal(await rows.count(),2);
  for (const width of viewport.width>1000 ? [1100,520,315] : [viewport.width-16]) {
    await page.locator('#root').evaluate((el,w)=>el.style.width=w+'px',width);
    const layout=await rows.evaluateAll(nodes=>nodes.map(n=>{
      const stack=[...n.children],price=stack[1],qty=stack[2];
      const button=price.querySelector('[data-act=find]').getBoundingClientRect();
      const q=qty.getBoundingClientRect(),box=n.closest('#roi-mkt-rows');
      return {overBy:box.scrollWidth-box.clientWidth, price:price.scrollWidth-price.clientWidth,
        collides:button.right>q.left+1 && button.left<q.right-1 && button.bottom>q.top+1 && button.top<q.bottom-1};
    }));
    assert.ok(layout.every(x=>x.overBy<=1 && x.price<=1 && !x.collides),name+' market '+width+'px '+JSON.stringify(layout));
  }
  await rows.last().locator('[data-act=history]').click();
  const history=page.locator('#roi-mkt-history');
  assert.match(await history.innerText(),/同規格最低掛牌價/);
  assert.match(await history.innerText(),/12,345,678,901/);
  assert.ok(await history.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await history.locator('button').click();
  assert.ok(await history.isHidden());
  await page.evaluate(()=>{
    const root=document.getElementById('root');
    root.style.width='auto';
    root.innerHTML='<fieldset><legend>▼ 地圖輪替</legend><ol></ol><select aria-label="加入輪替的地圖"><option value="ra_fild02">甲圖・MVP 約 15 分鐘後重生</option><option value="ra_fild03">乙圖・MVP 活著</option></select></fieldset>';
    const select=root.querySelector('select');
    const editor={characterId:1,snap:{character:{name:'甲'}},save(){throw Error('不應儲存原生設定');}};
    const props={draft:{lockMap:'prt_fild01',untouched:true},update(patch){
      window.saved=patch;
      props.draft={...props.draft,...patch};
      select.dataset.revision='1';
    }};
    const tree={stateNode:{}};
    tree.stateNode.current=tree;
    select.__reactFiber$sim={stateNode:select,return:{memoizedProps:props,return:{memoizedProps:editor,return:tree}}};
    helper.runPageRouter();
  });
  await page.locator('[data-roi-settings-tools="mvp-route"] button').click();
  const radar=page.locator('#roi-helper-mvp-panel');
  const search=radar.locator('input[type=search]');
  assert.ok(await radar.locator('.search-wrap').evaluate(el=>el.clientHeight<60),'搜尋列不應佔掉整個輪替區');
  await search.fill('阿特羅斯');
  for (const id of ['ra_fild02','ra_fild03']) {
    await radar.locator('[data-route-map="'+id+'"]').first().click();
  }
  await radar.locator('.mvp-rotation-actions').getByText('智慧排序').click();
  const minutes=radar.locator('.mvp-rotation-list input');
  assert.equal(await minutes.count(),2);
  await minutes.first().fill('21');
  const size=await radar.evaluate(d=>[d,...d.querySelectorAll('.route-body,main')].map(el=>el.scrollWidth-el.clientWidth));
  if (size.some(n=>n>1)) {
    const overflow=await radar.evaluate(el=>{
      const edge=el.getBoundingClientRect().left+el.clientWidth+1;
      return [...el.querySelectorAll('*')].filter(n=>n.getBoundingClientRect().right>edge+1)
        .map(n=>[n.tagName,n.className,n.clientWidth,n.clientHeight]).slice(0,10);
    });
    assert.fail(name+' radar horizontal overflow '+size+' '+JSON.stringify(overflow));
  }
  await radar.locator('[data-route-save]').click();
  await radar.waitFor({state:'hidden'});
  const result=await page.evaluate(()=>window.saved);
  assert.deepEqual(Object.keys(result),['mapRotation']);
  assert.deepEqual(result.mapRotation.maps,[{mapId:'ra_fild03',minutes:21},{mapId:'ra_fild02',minutes:10}]);
  assert.deepEqual(errors,[]);
  assert.deepEqual(writes,[]);
  console.log('PASS '+name+' '+viewport.width+'×'+viewport.height+' 市集價格與歷史、MVP 輪替智慧排序、僅填入草稿');
  await page.close();
}

(async()=>{
  for (const [name, engine] of [['chromium',chromium],['firefox',firefox]]) {
    const browser=await engine.launch({headless:true});
    try {
      for (const viewport of [{width:1280,height:800},{width:520,height:370},{width:360,height:640}]) {
        await check(browser,name,viewport);
      }
    } finally { await browser.close(); }
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
