// Smoke test for every main screen. Run: node tests/browser/smoke.js (after tools/release.sh builds app.min.js).
// Fails (exit 1) on any page error, a screen wider than the phone, or a missing key element.
const assert = require('assert');
require('./run.js')(async (p, shot) => {
  const wide = () => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  const has = sel => p.evaluate(s => !!document.querySelector(s), sel);
  const step = async (name, fn) => { await fn(); assert.ok(!(await wide()), name + ': screen is wider than the phone'); await shot(name); console.log('  ✓', name); };
  await step('home', async () => { assert.ok(await has('.home, .kpis, #view')); await p.waitForTimeout(800);
    assert.ok(await has('.otd [data-otd="s9"]'), 'on this day card'); assert.ok(await has('.plans [data-planans="p1|going"]'), "who's in card");
    assert.ok(await p.evaluate(() => /10th show/.test(document.querySelector('.fmile')?.textContent || '')), 'feed milestone'); });
  await step('answer plan', async () => { await p.click('[data-planans="p1|going"]'); await p.waitForTimeout(400);
    assert.strictEqual(await p.evaluate(() => window.__STORE['plans/p1'].answers.me), 'going'); assert.ok(await has('[data-planadd="p1"]'), 'offer to add after Going'); });
  await step('shows', async () => { await p.click('#tab-shows'); await p.waitForTimeout(400); await p.evaluate(() => document.querySelector('[data-lyear="all"]')?.click()); await p.waitForTimeout(300); assert.ok(await has('[data-open="s0"]')); });
  await step('show', async () => { await p.click('[data-open="s0"]'); await p.waitForTimeout(600); assert.ok(await has('#sheetRoot [data-editmode]')); assert.ok(await has('.dupoffer [data-duptag="s0"]'), 'went together offer'); });
  await step('went together', async () => { await p.click('[data-duptag="s0"]'); await p.waitForTimeout(500);
    assert.ok(await p.evaluate(() => (window.__STORE['users/me/shows/s0'].taggedUids || []).includes('fr1')), 'tagged'); assert.ok(!(await has('.dupoffer')), 'offer gone'); });
  await step('setlist', async () => { const sum = await p.$('details.slwrap > summary'); if (sum) { assert.ok(!(await p.evaluate(() => document.querySelector('details.slwrap').open)), 'collapsed by default'); await sum.click(); } await p.click('[data-getsetlist]'); await p.waitForTimeout(2500); assert.ok(await p.evaluate(() => !!(window.__STORE['users/me/shows/s0'].songs || {}).Imminence), 'setlist saved'); assert.ok(await has('.vset a.song[href*="open.spotify.com/search"]'), 'songs link to Spotify'); assert.ok(await has('[data-copyset]')); assert.ok(await p.evaluate(() => document.querySelector('details.slwrap').open), 'open right after fetching'); });
  await step('setlist from another night', async () => { await p.click('[data-slnear="Dying Wish"]'); await p.waitForTimeout(500); assert.ok(await has('#modalRoot [data-slnuse="0"]'));
    await p.click('[data-slnuse="0"]'); await p.waitForTimeout(500); const sh = await p.evaluate(() => window.__STORE['users/me/shows/s0']);
    assert.deepStrictEqual(sh.songs['Dying Wish'], ['Lost Ones', 'Until Mourning Comes']); assert.strictEqual(sh.slFrom['Dying Wish'].date, '2026-11-16'); assert.ok(await has('.vset .ibtn'), 'info icon'); assert.ok(!(await p.isVisible('.ipop'))); await p.click('.vset .ibtn'); assert.ok(await p.isVisible('.ipop a[href*="setlist.fm"]'), 'tap shows details');
    assert.ok(await has('.slmiss a[href*="setlist.fm"]'), 'still points to setlist.fm for the rest'); });
  await step('edit form', async () => { await p.click('[data-editmode]'); await p.waitForTimeout(400); assert.ok(await has('details.fsec')); await p.click('[data-close]').catch(() => p.goBack()); await p.waitForTimeout(400); });
  await step('discover tours', async () => { await p.click('#tab-disc'); await p.waitForTimeout(900); assert.ok(await has('.tourcard')); });
  await step('ask who', async () => { await p.evaluate(() => document.querySelector('[data-dtoggle]')?.click()); await p.waitForTimeout(300); await p.click('[data-dwho]'); await p.waitForTimeout(300);
    assert.ok(await has('#modalRoot .wlist input')); await p.click('#modalRoot .wlist input'); await p.click('[data-wasend]'); await p.waitForTimeout(400);
    assert.ok(await p.evaluate(() => Object.entries(window.__STORE).some(([k, v]) => k.startsWith('plans/') && v.by === 'me' && v.crew.includes('fr1'))), 'ask saved'); });
  await step('filters', async () => { await p.click('.dfbtn'); await p.waitForTimeout(300); assert.ok(await has('.dsheet')); await p.click('[data-fdone]'); await p.waitForTimeout(300); });
  await step('discover bands', async () => { await p.click('[data-dview="bands"]'); await p.waitForTimeout(600); assert.ok(await has('.bandcard')); });
  await step('discover past', async () => { await p.click('[data-dview="past"]'); await p.waitForTimeout(500); assert.ok(await has('#pq')); });
  await step('vault', async () => { await p.click('#tab-vault'); await p.waitForTimeout(500); });
  await step('stats all', async () => { await p.click('#tab-stats'); await p.waitForTimeout(400); await p.click('[data-statv="all"]'); await p.waitForTimeout(300); assert.ok(await p.evaluate(() => /Songs heard live/.test(document.body.innerText))); });
  await step('venue map', async () => { await p.click('[data-statv="map"]'); await p.waitForTimeout(800); assert.ok(await has('#vmap.fake-map'));
    assert.ok(await p.evaluate(() => window.__MARKERS >= 3), 'venues on the map'); assert.ok(await p.evaluate(() => /on the map/.test(document.querySelector('#vmapmsg').textContent))); });
  await step('crew', async () => { await p.click('#tab-crew'); await p.waitForTimeout(500); });
  await step('activity', async () => { await p.click('#bellBtn'); await p.waitForTimeout(400); assert.ok(await has('.inbox')); });
  await step('settings', async () => { await p.click('#acct'); await p.click('[data-msettings]'); await p.waitForTimeout(400); assert.ok(await has('.setmenu')); });
  await step('band page', async () => { await p.evaluate(() => window.openBandForTest && 0); await p.click('#tab-disc'); await p.waitForTimeout(500); await p.click('[data-dview="bands"]'); await p.waitForTimeout(500);
    await p.click('.bandcard'); await p.waitForTimeout(900); assert.ok(await has('details.spoil:not([open])'), 'setlists hidden by default'); });
});
