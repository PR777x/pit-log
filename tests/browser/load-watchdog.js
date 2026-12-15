// The slow-load check in startApp: what happens when your shows don't arrive.
// Run: node tests/browser/load-watchdog.js (after tools/release.sh builds app.min.js). Takes about a minute.
// 1. Connection slow, offline copy fine: says "Still loading…" with a Reload button, no reload, no safe mode.
//    Time with the app in the background doesn't count.
// 2. Offline copy stuck: logs why, switches to safe mode and reloads once; if shows still don't come, logs
//    "…even in safe mode" and shows "Still loading…" instead of reloading again.
const assert = require('assert'), fs = require('fs'), path = require('path'), os = require('os');
const run = require('./run.js');
const init = (name, js) => { const f = path.join(os.tmpdir(), 'pitlog-' + name + '.js'); fs.writeFileSync(f, js); return f; };
const errs = p => p.evaluate(() => JSON.parse(sessionStorage.getItem('__errs') || '[]'));
const hidden = `let H = false; window.__setHidden = v => { H = v; }; Object.defineProperty(document, 'hidden', { get: () => H, configurable: true });`;

(async () => {
  process.env.EXTRA_INIT = init('slow', `window.__HOLD_SHOWS = true; ${hidden}`);
  await run(async (p, shot) => {
    // Background for 12 s: nothing should happen.
    await p.evaluate(() => window.__setHidden(true)); await p.waitForTimeout(12000);
    assert.ok(!(await p.evaluate(() => /Still loading/.test(document.body.textContent))), 'background time counted');
    await p.evaluate(() => window.__setHidden(false)); await p.waitForTimeout(10500);
    await shot('load-slow');
    assert.ok(await p.evaluate(() => /Still loading/.test(document.body.textContent) && !!document.querySelector('[data-reloadapp]')), 'Still loading with Reload');
    assert.ok(!(await p.evaluate(() => localStorage.getItem('pitlog.dbSafe'))), 'no safe mode while the offline copy answers');
    assert.strictEqual((await errs(p)).length, 0, 'nothing logged yet');
    console.log('  ✓ slow connection: waits, no reload; background time not counted');
  });
  if (process.exitCode) return;
  // fixtures.js clears localStorage on every load; carry safe mode across the reload like a real browser would.
  const keepSafe = `{ const k = sessionStorage.getItem('__dbSafe'); if (k) localStorage.setItem('pitlog.dbSafe', k);
    addEventListener('beforeunload', () => { const v = localStorage.getItem('pitlog.dbSafe'); if (v) sessionStorage.setItem('__dbSafe', v); }); }`;
  process.env.EXTRA_INIT = init('stuck', `window.__HOLD_SHOWS = true; window.__CACHE_STUCK = true; ${keepSafe}`);
  await run(async (p, shot) => {
    await p.waitForTimeout(12000); // 10 s on screen + 2.5 s cache check, then the reload
    await p.waitForLoadState('load'); await p.waitForTimeout(1000);
    const e1 = await errs(p);
    assert.ok(e1.some(([m, w]) => /offline copy stuck, switched to safe mode/.test(m) && /cache stuck/.test(w)), 'logged the stuck copy: ' + JSON.stringify(e1));
    assert.ok(Number(await p.evaluate(() => localStorage.getItem('pitlog.dbSafe'))) > Date.now(), 'safe mode on for a day');
    await p.waitForTimeout(11000);
    const e2 = await errs(p);
    assert.ok(e2.some(([m, w]) => /even in safe mode/.test(m) && /safe mode/.test(w)), 'logged that safe mode did not help: ' + JSON.stringify(e2));
    assert.ok(await p.evaluate(() => /Still loading/.test(document.body.textContent)), 'Still loading shown, no second reload');
    await shot('load-stuck-safe');
    console.log('  ✓ stuck offline copy: logged, safe mode, one reload; safe mode failing is logged too');
  });
})();
