// Requires an externally installed Playwright with Firefox and Chromium engines.
const fs = require('node:fs');
const {execFileSync} = require('node:child_process');
const {firefox, chromium} = require(process.env.ROI_PLAYWRIGHT || 'playwright');
const after = fs.readFileSync(process.argv[2] || 'ro-idle-helper.test.user.js','utf8');
const before = execFileSync('git',['show','9a9264d:ro-idle-helper.test.user.js'],{encoding:'utf8',maxBuffer:8*1024*1024});
function instrument(source) {
  for (const [name, metric] of [['runPageRouter','router'],['getCommittedProps','fiber']]) {
    source = source.replace('function '+name+'(', 'function '+name+'Measured(');
    source = source.replace('function '+name+'Measured(', 'function '+name+'(...args) { const start=performance.now(); try{return '+name+'Measured(...args);} finally{window.__metrics.'+metric+'Calls++;window.__metrics.'+metric+'Ms+=performance.now()-start;} }\nfunction '+name+'Measured(');
  }
  return source.replace(/\}\)\(\);\s*$/, 'window.__runRouter=runPageRouter;window.__rare=refreshRareHelper;window.__find=findRareRoots;})();');
}
function html(mode) {
  const items = Array.from({length:1300},(_,i)=>'<label><input type="checkbox">道具 '+i+'<span> 0.01%</span></label>').join('');
  return '<!doctype html><meta charset="utf-8"><div id="root"><main><fieldset><legend>掛機設定 '+mode+'</legend>'+
    '<input id="typing" aria-label="搜尋設定"><nav '+(mode==='OpenKore'?'role="tablist" aria-label="OpenKore 設定檔"':'')+'>'+mode+'</nav>'+
    '<div role="group" aria-label="道具設定的複製與匯出匯入"></div>'+
    '<fieldset><legend>必撿稀有掉落 (1300 項)</legend>'+items+'</fieldset></fieldset></main></div>';
}
(async()=>{
  const results=[];
  for (const [engineName, engine] of [['firefox',firefox],['chromium',chromium]]) {
    const browser=await engine.launch({headless:true});
    try {
      for(const mode of ['簡易','進階','OpenKore']) {
        for(const [version,script] of [['before',before],['after',after]]) {
          const page=await browser.newPage();
          const errors=[];
          page.on('pageerror',error=>errors.push(error.message));
          await page.route('https://ro-idle.app/**',route=>{
            if(route.request().resourceType()==='document')return route.fulfill({contentType:'text/html; charset=utf-8',body:html(mode)});
            return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({characters:[]})});
          });
          await page.goto('https://ro-idle.app/');
          await page.evaluate(()=>{
            window.__metrics={routerCalls:0,routerMs:0,fiberCalls:0,fiberMs:0,discoveries:0,mutations:0,ownMutations:0};
            const query=Document.prototype.querySelectorAll;
            Document.prototype.querySelectorAll=function(selector){
              if(selector==='legend,h2,h3,h4,strong,b,div,p,span'||selector==='legend,h2,h3,h4,strong,b')window.__metrics.discoveries++;
              return query.call(this,selector);
            };
            const Native=window.MutationObserver;
            window.MutationObserver=class extends Native{
              constructor(callback){super((records,obs)=>{
                window.__metrics.mutations+=records.length;
                window.__metrics.ownMutations+=records.filter(r=>(r.target.nodeType===1?r.target:r.target.parentElement)?.closest('#ro-helper-hud,[data-ro-rare-helper],[data-roi-settings-tools]')).length;
                callback(records,obs);
              });}
            };
            window.unsafeWindow=window;
            const draft={lockMap:'test',targets:{blacklist:[]},escape:{dangerMonsters:[]}};
            const props={draft,snap:{character:{id:1,name:'效能測試'}},update(){}};
            for(const anchor of document.querySelectorAll('[role="group"],[role="tablist"]')){
              const root={memoizedProps:null,return:null,child:null};
              root.stateNode={current:root};
              const parent={memoizedProps:anchor.getAttribute('role')==='tablist'
                ? {children:[{props:{title:'道具設定',children:{props}}}]} : props,return:root,child:null};
              root.child=parent;
              let previous=null;
              for(let i=0;i<1300;i++){
                const fiber={return:parent,memoizedProps:{},sibling:null,child:null,stateNode:i===1299?anchor:null};
                if(previous)previous.sibling=fiber;else parent.child=fiber;
                previous=fiber;
              }
              anchor.__reactFiber$benchmark=previous;
            }
            window.GM_getValue=(key,fallback)=>key==='roi-rare-auto-map-v1'?false:fallback;
            window.GM_setValue=()=>{};window.GM_addValueChangeListener=()=>{};window.GM_notification=()=>{};
          });
          await page.addScriptTag({content:instrument(script)});
          await page.waitForTimeout(250);
          const measurements=await page.evaluate(()=>{
            window.__rare();
            if (![...document.querySelectorAll('legend')].some(el=>el.textContent==='必撿稀有掉落 (1300 項)')) throw Error('fixture content missing');
            const samples=[];
            const discoveryStart=window.__metrics.discoveries;
            for(let i=0;i<15;i++){const start=performance.now();window.__runRouter();samples.push(performance.now()-start);}
            return {samples,repeatDiscoveries:window.__metrics.discoveries-discoveryStart,...window.__metrics};
          });
          const start=Date.now();
          await page.locator('#typing').fill('測試輸入');
          await page.locator('#typing').press('End');
          await page.mouse.wheel(0,500);
          if(await page.locator('#typing').inputValue()!=='測試輸入')throw Error('typing failed');
          measurements.inputMs=Date.now()-start;
          if(errors.length)throw Error(errors.join('\n'));
          measurements.samples.sort((a,b)=>a-b);
          measurements.medianMs=Number(measurements.samples[7].toFixed(2));
          delete measurements.samples;
          if (version==='after' && measurements.repeatDiscoveries!==0) throw Error('unchanged settings rediscovered rare roots');
          if (version==='before' && measurements.repeatDiscoveries!==15) throw Error('baseline discovery path was not exercised');
          results.push({engine:engineName,browserVersion:browser.version(),mode,version,...measurements});
          await page.close();
        }
      }
    }finally{await browser.close();}
  }
  console.log(JSON.stringify(results,null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
