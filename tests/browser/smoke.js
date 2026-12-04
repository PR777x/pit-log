// Smoke test for every main screen. Run: node tests/browser/smoke.js (after tools/release.sh builds app.min.js).
// Fails (exit 1) on any page error, a screen wider than the phone, or a missing key element.
const assert = require('assert');
require('./run.js')(async (p, shot) => {
  const wide = () => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  const has = sel => p.evaluate(s => !!document.querySelector(s), sel);
  const step = async (name, fn) => { await fn(); assert.ok(!(await wide()), name + ': screen is wider than the phone'); await shot(name); console.log('  ✓', name); };
  await step('home', async () => assert.ok(await has('.home, .kpis, #view')));
  await step('shows', async () => { await p.click('#tab-shows'); await p.waitForTimeout(400); await p.evaluate(() => document.querySelector('[data-lyear="all"]')?.click()); await p.waitForTimeout(300); assert.ok(await has('[data-open="s0"]')); });
  await step('show', async () => { await p.click('[data-open="s0"]'); await p.waitForTimeout(600); assert.ok(await has('#sheetRoot [data-editmode]')); });
  await step('setlist', async () => { await p.click('[data-getsetlist]'); await p.waitForTimeout(2500); assert.ok(await p.evaluate(() => !!(window.__STORE['users/me/shows/s0'].songs || {}).Imminence), 'setlist saved'); });
  await step('edit form', async () => { await p.click('[data-editmode]'); await p.waitForTimeout(400); assert.ok(await has('details.fsec')); await p.click('[data-close]').catch(() => p.goBack()); await p.waitForTimeout(400); });
  await step('discover tours', async () => { await p.click('#tab-disc'); await p.waitForTimeout(900); assert.ok(await has('.tourcard')); });
  await step('filters', async () => { await p.click('.dfbtn'); await p.waitForTimeout(300); assert.ok(await has('.dsheet')); await p.click('[data-fdone]'); await p.waitForTimeout(300); });
  await step('discover bands', async () => { await p.click('[data-dview="bands"]'); await p.waitForTimeout(600); assert.ok(await has('.bandcard')); });
  await step('discover past', async () => { await p.click('[data-dview="past"]'); await p.waitForTimeout(500); assert.ok(await has('#pq')); });
  await step('vault', async () => { await p.click('#tab-vault'); await p.waitForTimeout(500); });
  await step('stats all', async () => { await p.click('#tab-stats'); await p.waitForTimeout(400); await p.click('[data-statv="all"]'); await p.waitForTimeout(300); assert.ok(await p.evaluate(() => /Songs heard live/.test(document.body.innerText))); });
  await step('crew', async () => { await p.click('#tab-crew'); await p.waitForTimeout(500); });
  await step('activity', async () => { await p.click('#bellBtn'); await p.waitForTimeout(400); assert.ok(await has('.inbox')); });
  await step('settings', async () => { await p.click('#acct'); await p.click('[data-msettings]'); await p.waitForTimeout(400); assert.ok(await has('.setmenu')); });
  await step('band page', async () => { await p.evaluate(() => window.openBandForTest && 0); await p.click('#tab-disc'); await p.waitForTimeout(500); await p.click('[data-dview="bands"]'); await p.waitForTimeout(500);
    await p.click('.bandcard'); await p.waitForTimeout(900); assert.ok(await has('details.spoil:not([open])'), 'setlists hidden by default'); });
});
