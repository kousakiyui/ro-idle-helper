// 比較兩份可讀腳本在相同倉庫列與選取範圍的批次解析時間。
const fs = require('node:fs');
const {performance} = require('node:perf_hooks');
const {JSDOM} = require('jsdom');
const grid = new JSDOM('<div role="group" aria-label="倉庫"></div>').window.document.querySelector('div');
grid.innerHTML = Array.from({length:1000}, (_, i) => '<div><button aria-label="道具的物品資訊" data-sid="'+(i+1)+'"></button></div>').join('');
const picked = Object.fromEntries(Array.from({length:100}, (_, i) => [901+i, 1]));
for (const path of process.argv.slice(2)) {
  const src = fs.readFileSync(path,'utf8');
  const selection = src.slice(src.indexOf('  function mailSelection('), src.indexOf('  function mailRow('));
  const fn = new Function('getCommittedProps','warehouseFavoriteRow','visible','mailRow',selection+';return mailSelection;')(
    () => ({picked}), info => ({sid:info.dataset.sid}), el => el.isConnected, row => Number(row.firstChild.dataset.sid));
  const times = [];
  for (let i=0;i<12;i++) {
    const start = performance.now(), result = fn(grid.firstChild,true);
    times.push(performance.now()-start);
    require('node:assert/strict').deepEqual(result,Object.keys(picked).map(Number));
  }
  console.log(path,times.slice(2).sort((a,b)=>a-b)[5].toFixed(2),'ms');
}
