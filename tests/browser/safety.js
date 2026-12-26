// Links and asks written by other accounts: only web links open, and only your crew can ask "Who's in?".
process.env.EXTRA_INIT = process.env.EXTRA_INIT || require('path').join(__dirname, 'safety-init.js');
const assert = require('assert');
require('./run.js')(async (p, shot) => {
  await p.waitForTimeout(1500);
  const bad = () => p.$$eval('a[href]', a => a.map(x => x.getAttribute('href')).filter(h => /^\s*javascript:/i.test(h)));
  assert.ok(!(await p.content()).includes('Stranger Danger Band'), 'no ask from a stranger on Home');
  await p.click('#tab-crew'); await p.waitForTimeout(400); await p.click('[data-friend="fr1"]'); await p.waitForTimeout(800);
  const open = p.locator('[data-open*="bad1"], [data-fopen*="bad1"], [data-fshow*="bad1"]').first(); assert.ok(await open.count(), 'the crew show is listed');
  await open.click(); await p.waitForTimeout(700); await shot('safety-show');
  assert.ok((await p.textContent('#sheetRoot')).includes('Script Link Band'), 'the show opened'); assert.deepStrictEqual(await bad(), [], 'no script links on the show');
  const dots = await p.$('[data-shmenu]'); assert.ok(dots, 'menu button'); await dots.click(); await p.waitForTimeout(300); assert.deepStrictEqual(await bad(), [], 'or in its menu');
});
