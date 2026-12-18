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
    await p.click('[data-save]'); await p.waitForTimeout(400); await p.keyboard.press('Escape'); await p.waitForTimeout(3500);
  };
  await add('Solo Night Band', true); assert.strictEqual(await theirs('Solo Night Band'), 0, 'unticked: no copy in their log');
  await add('Family Night Band', false); assert.strictEqual(await theirs('Family Night Band'), 1, 'ticked: copied to their log');
  console.log('family ok');
});
