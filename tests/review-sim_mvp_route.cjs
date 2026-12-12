const fs = require('node:fs');
const assert = require('node:assert/strict');
const {JSDOM} = require('jsdom');
const src = fs.readFileSync(process.argv[2],'utf8').replace(/\}\)\(\);\s*$/, 'page.helper={state, runPageRouter, mvpRadar, buildMvpRotation, switchActor(){refineIdentityEpoch++;state.activeCharId=2}};})();');
const tick = () => new Promise(r=>setImmediate(r));

function mount() {
  const dom = new JSDOM('<!doctype html><body><div id="root"></div></body>',{url:'https://ro-idle.app/',pretendToBeVisual:true,runScripts:'outside-only'});
  const w=dom.window,d=w.document,errors=[],observers=[],writes=[],posts=[];
  w.addEventListener('error',e=>errors.push(e.message));
  w.MutationObserver=class extends w.MutationObserver {constructor(cb){super(cb);observers.push(this);}};
  w.Element.prototype.getClientRects=function(){return this.closest('[hidden]')?[]:[{width:40,height:25}];};
  Object.assign(w,{unsafeWindow:w,GM_getValue:(_,v)=>v,GM_setValue(){},GM_addValueChangeListener(){},GM_notification(){},
    ResizeObserver:class{observe(){}disconnect(){}},IntersectionObserver:class{observe(){}unobserve(){}disconnect(){}},
    confirm:()=>true,fetch:async(url,init={})=>{
      if(init.method && init.method!=='GET') posts.push(url);
      const data=String(url).endsWith('/api/characters')?{characters:[{id:1,name:'甲'}]}:
        {characterId:1,snapshot:{mapId:'prt_fild01',character:{name:'甲'},mvpLastKill:[]}};
      return {ok:true,status:200,json:async()=>data,text:async()=>JSON.stringify(data)};
    }});
  w.eval(src);
  w.helper.state.activeCharId=1;
  const root=d.querySelector('#root'),panel=d.querySelector('#roi-helper-mvp-panel');
  const get=sel=>panel.querySelector(sel);
  const clickMap=id=>get('[data-route-map="'+id+'"]').click();
  const rows=()=>[...panel.querySelectorAll('.mvp-rotation-list li')];
  const action=title=>[...panel.querySelectorAll('.mvp-rotation-actions button')].find(b=>b.textContent===title).click();
  d.querySelector('#roi-helper-mvp-open').click();
  const editor={characterId:1,snap:{character:{name:'甲'}},save(){throw Error('不准套用設定');}};
  const props={draft:{lockMap:'prt_fild01',rarePickup:[1],autoStorage:{items:[7]}},
    update(patch){
      assert.deepEqual(Object.keys(patch),['mapRotation']);
      writes.push(structuredClone(patch));
      w.queueMicrotask(()=>{
        props.draft={...props.draft,...patch};
        root.querySelector('fieldset')?.setAttribute('data-committed',String(writes.length));
      });
    }};
  function native(parent=root) {
    const field=d.createElement('fieldset');
    field.innerHTML='<legend>▼ 地圖輪替</legend><ol></ol><select aria-label="加入輪替的地圖">'+
      '<option value="">＋加入地圖</option><option value="ra_fild02">甲圖・MVP 約 15 分鐘後重生</option>'+
      '<option value="ra_fild03">乙圖・MVP 活著</option><option value="lhz_dun03">同圖・MVP 還沒開始計時</option></select>';
    const select=field.querySelector('select');
    const tree={stateNode:{}}; tree.stateNode.current=tree;
    const ancestor={memoizedProps:editor,return:tree};
    select.__reactFiber$sim={stateNode:select,return:{memoizedProps:props,return:ancestor}};
    parent.append(field);
    return field;
  }
  return {w,d,root,panel,get,action,native,rows,clickMap,props,editor,writes,posts,
    async close(){await tick();for(const observer of observers)observer.disconnect();w.close();assert.deepEqual(errors,[]);assert.deepEqual(posts,[]);}};
}

(async()=>{
  {
    const f=mount();
    try {
      const {root,get,clickMap,rows,action,writes,props}=f;
      const article=get('article');
      get('input[type="search"]').dispatchEvent(new f.w.Event('input'));
      assert.equal(get('article'),article,'相同搜尋不重建整個雷達');
      clickMap('ra_fild02');clickMap('ra_fild03');clickMap('lhz_dun03');
      const linked=f.panel.querySelectorAll('[data-route-map="lhz_dun03"]');
      assert.ok(linked.length>1 && [...linked].every(b=>b.getAttribute('aria-pressed')==='true'));
      assert.equal(rows().length,3,'同圖多王限制一張');
      root.innerHTML='<nav aria-label="主選單"><button>掛機設定</button></nav>';
      root.querySelector('button').onclick=()=>{
        root.innerHTML='<div role="tablist" aria-label="OpenKore 設定檔"><button role="tab">基本</button></div>';
        root.querySelector('button').onclick=()=>{
          root.innerHTML='<fieldset><legend><button aria-expanded="false">▶ 地圖輪替</button></legend></fieldset>';
          root.querySelector('button').onclick=()=>{root.replaceChildren();f.native();};
        };
      };
      action('智慧排序');await tick();
      assert.equal(rows()[0].querySelector('span').title,'ra_fild03');
      assert.equal(rows()[1].querySelector('span').title,'ra_fild02');
      assert.match(rows()[2].textContent,/尚未計時/);
      const input=rows()[0].querySelector('input');
      input.value='600';input.dispatchEvent(new f.w.Event('input'));
      action('填入原生草稿');action('填入原生草稿');await tick();
      assert.equal(writes.length,1);
      assert.deepEqual(writes[0].mapRotation,{enabled:true,maps:[{mapId:'ra_fild03',minutes:600},{mapId:'ra_fild02',minutes:10},{mapId:'lhz_dun03',minutes:10}],
        leaveAfterMvp:true,stayForMvp:true,skipMvpDown:true});
      assert.deepEqual(props.draft.rarePickup,[1]);assert.equal(props.draft.lockMap,'prt_fild01');
      assert.match(root.querySelector('[data-roi-settings-tools="mvp-route"]').textContent,/請按「套用設定」/);
      assert.equal(f.panel.hidden,true);
      console.log('PASS 輪替 · 舊介面與 OpenKore 展開、同圖多王去重、分圖倒數排序、草稿只更新一次，無移動或套用命令');
    } finally {await f.close();}
  }
  {
    const f=mount();
    try {
      const {root,clickMap,action,props,writes,rows}=f;
      clickMap('ra_fild02');
      props.draft.mapRotation={enabled:false,maps:[{mapId:'ordinary',minutes:25}],bossWait:false,bossWaitMin:5};
      root.innerHTML='<nav aria-label="主選單"><button aria-pressed="false">冒險<kbd>Alt+Q</kbd></button></nav>';
      root.querySelector('button').onclick=()=>{
        root.innerHTML='<div role="tablist" aria-label="冒險"><button role="tab">掛機設定</button></div>';
        root.querySelector('button').onclick=()=>{
          root.innerHTML='<div role="tabpanel" aria-label="掛機設定"><nav aria-label="設定分類"><button>基本</button></nav></div>';
          root.querySelector('button').onclick=()=>{f.native();};
        };
      };
      action('填入原生草稿');await tick();
      assert.equal(writes.length,0);assert.equal(rows().length,2);
      assert.equal(rows()[0].querySelector('input').value,'25');
      assert.equal(f.get('[data-flag="enabled"]').checked,false);
      action('填入原生草稿');await tick();
      assert.equal(writes.length,1);
      assert.deepEqual(writes[0].mapRotation,{enabled:false,maps:[{mapId:'ordinary',minutes:25},{mapId:'ra_fild02',minutes:10}],bossWait:false,bossWaitMin:5});
      console.log('PASS 輪替 · 新介面冒險與基本分類、先合併再預覽，保留既有非 MVP 地圖與停用狀態');
    } finally {await f.close();}
  }
  {
    const f=mount();
    try {
      const {root,clickMap,action,props,writes,editor,get,rows}=f;
      const field=f.native();f.w.helper.runPageRouter();f.w.helper.runPageRouter();
      assert.equal(field.querySelectorAll('[data-roi-settings-tools="mvp-route"]').length,1);
      clickMap('ra_fild02');
      action('填入原生草稿');await tick();
      assert.match(get('.route-message').textContent,/2～12/);
      clickMap('ra_fild03');
      const invalid=rows()[0].querySelector('input');invalid.value='601';invalid.dispatchEvent(new f.w.Event('input'));
      action('填入原生草稿');await tick();assert.match(get('.route-message').textContent,/1～600/);
      rows()[0].querySelector('input').value='1';rows()[0].querySelector('input').dispatchEvent(new f.w.Event('input'));
      clickMap('moc_pryd04');action('填入原生草稿');await tick();
      assert.match(get('.route-message').textContent,/不支援/);clickMap('moc_pryd04');
      editor.characterId=2;action('填入原生草稿');await tick();
      assert.match(get('.route-message').textContent,/編輯角色/);editor.characterId=1;
      props.draft.mapRotation={enabled:false,maps:[]};
      action('填入原生草稿');await tick();
      assert.match(get('.route-message').textContent,/其他操作/);
      const maps=[...new Set([...f.panel.querySelectorAll('[data-route-map]')].map(x=>x.dataset.routeMap))];
      for(const id of maps.filter(id=>!['ra_fild02','ra_fild03'].includes(id)).slice(0,11)) clickMap(id);
      assert.equal(rows().length,12);
      assert.equal(writes.length,0);
      root.replaceChildren();
      f.w.helper.switchActor();f.w.helper.runPageRouter();assert.equal(rows().length,0);
      f.w.helper.state.rotationEntry=false;f.w.helper.mvpRadar.refreshPreferences();
      assert.ok(get('.mvp-rotation').hidden && get('[data-route-map]').hidden);
      console.log('PASS 輪替 · 1/12/13 張及時間範圍、未支援地圖、編輯其他角色、草稿衝突、切角清空、工具開關');
    } finally {await f.close();}
  }
  {
    const f=mount();
    try {
      f.clickMap('ra_fild02');f.clickMap('ra_fild03');f.native();
      f.action('填入原生草稿');f.w.helper.switchActor();await tick();
      assert.equal(f.writes.length,0,'切角後不得更新舊草稿');
      console.log('PASS 輪替 · 等待中切換角色，不提交到新角色');
    } finally {await f.close();}
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
