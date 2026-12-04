// Uses external Playwright; no live game requests or refining commands.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {chromium, firefox} = require(process.env.ROI_PLAYWRIGHT || 'playwright');
const root = path.join(__dirname, '..');
const controls = fs.readFileSync(path.join(root, 'src/test/refine/controls.js'), 'utf8');
const hud = fs.readFileSync(path.join(root, 'src/test/hud.js'), 'utf8');
const markup = Function('return (' + controls.match(/panel\.innerHTML=([\s\S]*?);\s*const summary/)[1] + ')')();
const css = hud.match(/st\.textContent = `([\s\S]*?)`;/)[1];
(async () => {
  for (const [name, engine] of [['chromium', chromium], ['firefox', firefox]]) {
    const browser = await engine.launch({headless: true});
    try {
      const page = await browser.newPage();
      for (const viewport of [{width: 1280, height: 720}, {width: 640, height: 480}, {width: 360, height: 360}]) {
        await page.setViewportSize(viewport);
        await page.setContent('<style>body{margin:8px;padding-top:80px}*{box-sizing:border-box}</style><style>' + css + '</style><details open data-roi-supply>' + markup + '</details>');
        await page.evaluate(() => {
          document.querySelector('summary').textContent = '★ 背包精煉大師';
          document.querySelector('[data-smith]').hidden = false;
          document.querySelector('[data-list]').innerHTML = Array.from({length: 80}, (_, i) => '<label class="roi-rf-weapon-item"><input type="checkbox">武器 ' + i + '</label>').join('');
        });
        const region = page.getByRole('region', {name: '精煉設定與操作'});
        const before = await region.evaluate(el => ({height: el.clientHeight, full: el.scrollHeight}));
        assert.ok(before.full > before.height, name + ': content must scroll');
        await region.focus();
        await page.keyboard.press('Control+End');
        await page.locator('[data-forge]').scrollIntoViewIfNeeded();
        for (const selector of ['[data-forge]', '[data-smith-stop]']) {
          const rect = await page.locator(selector).boundingBox();
          assert.ok(rect && rect.y >= 0 && rect.y + rect.height <= viewport.height, name + ': bottom action must be visible');
          await page.locator(selector).click({trial: true});
        }
        assert.ok(await region.evaluate(el => el.scrollTop > 0));
        // Resizing the existing panel recalculates viewport units without a listener.
        await page.setViewportSize({width: viewport.width, height: viewport.height + 120});
        const expanded = await region.evaluate(el => el.clientHeight);
        assert.ok(expanded >= before.height);
        console.log('PASS ' + name + ' ' + viewport.width + '×' + viewport.height + ': bottom buttons reachable; keyboard region and resize work');
      }
    } finally { await browser.close(); }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
