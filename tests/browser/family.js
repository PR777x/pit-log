// Crew Family on a new show: ticked by default (they get a copy); unticked keeps it out of their log.
process.env.EXTRA_INIT = process.env.EXTRA_INIT || require('path').join(__dirname, 'family-init.js');
const assert = require('assert');
require('./run.js')(async (p, shot) => {
  const theirs = band => p.evaluate(b => Object.entries(window.__STORE).filter(([k, v]) => k.startsWith('users/fr2/shows/') && (v.lineup || [])[0] === b).length, band);
  await p.waitForTimeout(2500);
  const add = async (band, untick) => {
    await p.click('#addBtn'); await p.waitForSelector('#f-date'); await p.fill('#f-date', '2025-03-03'); await p.fill('.lu-in', band); await p.fill('#f-venue', 'Reverb');
    await p.waitForSelector('[data-famshare="fr2"]'); assert.ok(await p.isChecked('[data-famshare="fr2"]'), 'family ticked by default');
    if (untick) { await p.uncheck('[data-famshare="fr2"]'); await shot('family-untick'); }
    await p.click('[data-save]'); await p.waitForTimeout(600); if (await p.$('#sheetRoot [data-close]')) await p.click('#sheetRoot [data-close]'); await p.waitForTimeout(3500);
  };
  await add('Solo Night Band', true); assert.strictEqual(await theirs('Solo Night Band'), 0, 'unticked: no copy in their log');
  await add('Family Night Band', false); assert.strictEqual(await theirs('Family Night Band'), 1, 'ticked: copied to their log');
  // Discover → Past shows multi-add: the same tick in the bar.
  const mine = () => p.evaluate(() => Object.keys(window.__STORE).filter(k => k.startsWith('users/me/shows/')).length);
  const fr2n = () => p.evaluate(() => Object.keys(window.__STORE).filter(k => k.startsWith('users/fr2/shows/')).length);
  await p.click('#tab-disc'); await p.click('[data-dview="past"]'); await p.fill('#pq', 'Polaris'); await p.click('#pastForm [type=submit]'); await p.waitForSelector('#pres .tourcard');
  await p.waitForFunction(() => document.querySelectorAll('[data-psel]').length >= 2, null, { timeout: 8000 });
  const ticks = await p.$$eval('[data-psel]', a => a.length); assert.ok(ticks >= 2, 'two nights to pick: ' + ticks);
  const m0 = await mine(), f0 = await fr2n();
  await p.click('[data-psel] >> nth=0'); await p.waitForSelector('#pselbar [data-pfam="fr2"]'); assert.ok(await p.isChecked('#pselbar [data-pfam="fr2"]'), 'family ticked by default in the bar');
  await p.uncheck('#pselbar [data-pfam="fr2"]'); await shot('family-pselbar'); await p.click('[data-paddsel]');
  await p.waitForFunction(() => !document.querySelector('#pselbar'), null, { timeout: 8000 }); await p.waitForTimeout(3500);
  assert.strictEqual(await mine(), m0 + 1, 'added to your log'); assert.strictEqual(await fr2n(), f0, 'unticked: not added to theirs');
  await p.click('[data-psel] >> nth=0'); await p.waitForSelector('#pselbar'); assert.ok(!(await p.isChecked('#pselbar [data-pfam="fr2"]')), 'untick remembered while you keep adding');
  await p.check('#pselbar [data-pfam="fr2"]'); await p.click('[data-paddsel]'); await p.waitForFunction(() => !document.querySelector('#pselbar'), null, { timeout: 8000 }); await p.waitForTimeout(3500);
  assert.strictEqual(await fr2n(), f0 + 1, 'ticked: copied to theirs');
  // A crew member's show: ⋯ instead of Share; "Add to my shows" copies the night, not their personal bits.
  await p.click('#tab-crew'); await p.waitForTimeout(400); await p.click('[data-friend="fr1"]'); await p.waitForTimeout(600);
  await p.evaluate(() => document.querySelector('[data-fopen="fr1|f9"]')?.click()); await p.waitForSelector('#sheetRoot [data-shmenu]');
  assert.ok(!(await p.$('#sheetRoot [data-share]')), 'no Share on their show');
  await p.click('[data-shmenu]'); await p.waitForSelector('.shpop [data-copyshow]'); await shot('friend-menu');
  await p.click('.shpop [data-copyshow]'); await p.waitForSelector('[data-save]');
  const form = await p.evaluate(() => ({ bands: [...document.querySelectorAll('.lu-in')].map(x => x.value).filter(Boolean), venue: document.querySelector('#f-venue').value, crew: document.querySelector('#f-crew').value }));
  assert.deepStrictEqual(form.bands, ['Bullet for My Valentine', 'Asking Alexandria', 'Cane Hill']); assert.strictEqual(form.venue, 'Starland Ballroom'); assert.strictEqual(form.crew, '', 'not their crew');
  await p.click('[data-save]'); await p.waitForTimeout(1500);
  const copy = await p.evaluate(() => Object.entries(window.__STORE).find(([k, v]) => k.startsWith('users/me/shows/') && (v.lineup || [])[0] === 'Bullet for My Valentine')?.[1]);
  assert.ok(copy, 'saved to your log'); assert.ok(!copy.rating && !copy.pit && !(copy.wentWith || []).length && !(copy.photos || []).length && !copy.notes && !(copy.tagged || []).length, 'none of their ratings, crew, tags, notes or photos');
  assert.strictEqual(copy.tour, 'Venom'); assert.ok(copy.songs && copy.songs['Bullet for My Valentine'], 'setlist comes along'); assert.ok(!copy.posterFrom, 'no helper field saved');
  console.log('copy show ok');
  console.log('family ok');
});
