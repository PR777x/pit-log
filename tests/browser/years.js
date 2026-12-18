// Shows list for an account with 5+ years of shows: ‹ year › stepper, drop-down picker, years with no shows left out,
// Clear all, and the "one list, all years" setting with year breaks.
process.env.EXTRA_INIT = process.env.EXTRA_INIT || require('path').join(__dirname, 'years-init.js');
const assert = require('assert');
require('./run.js')(async (p, shot) => {
  const has = sel => p.$(sel).then(Boolean), txt = sel => p.textContent(sel);
  await p.waitForTimeout(900); await p.click('#tab-shows'); await p.waitForSelector('.ystep');
  const cur = String(new Date().getFullYear());
  assert.ok((await txt('.ysy')).includes(cur), 'starts on this year');
  assert.ok(!(await has('.yearbar')), 'chips replaced by the stepper');
  await p.click('.ystep .ysa:first-child'); await p.waitForTimeout(200);
  const ys = await p.evaluate(() => [...new Set(Object.entries(window.__STORE).filter(([k]) => /^users\/me\/shows\//.test(k)).map(([, v]) => +v.date.slice(0, 4)))].sort((a, b) => b - a));
  const after = ys[ys.indexOf(+cur) + 1]; assert.ok((await txt('.ysy')).includes(String(after)), `‹ goes to the previous year with shows (${after})`);
  await p.click('[data-ypick]'); await p.waitForSelector('.ydrop'); await shot('years-drop');
  const offered = await p.$$eval('.ydrop [data-lyear]', a => a.map(b => +b.dataset.lyear));
  assert.deepStrictEqual(offered, ys, 'drop-down offers only years with shows');
  assert.ok(!offered.includes(2011) && !offered.includes(2008), 'empty years left out');
  await p.click('.ydrop [data-lyear="2010"]'); await p.waitForTimeout(200);
  assert.ok(!(await has('.ydrop')), 'drop-down closes after picking'); assert.ok((await txt('.ysy')).includes('2010'), 'picked year shown');
  assert.ok(/Miss May I/.test(await txt('#view .list')), 'list filtered to 2010');
  await p.click('.ystep .ysa:first-child'); await p.waitForTimeout(200); assert.ok((await txt('.ysy')).includes('2009'), '‹ from 2010 skips to 2009');
  await p.click('.ystep .ysa:nth-child(3)'); await p.waitForTimeout(200); assert.ok((await txt('.ysy')).includes('2010'), '› back to 2010, skipping nothing');
  await p.click('.ystep .ysa:nth-child(3)'); await p.waitForTimeout(200); assert.ok((await txt('.ysy')).includes('2016'), '› skips 2011–2015');
  await p.fill('#q', 'Thorn'); await p.waitForTimeout(400);
  assert.ok(await has('.fchips [data-fclear]'), 'Clear all next to the filters'); await shot('years-chips');
  await p.click('.fchips [data-fclear]'); await p.waitForTimeout(300);
  assert.ok((await txt('.ysy')).includes(cur) && !(await p.inputValue('#q')), 'Clear all resets year and search');
  await p.click('[data-ypick]'); await p.waitForSelector('.ydrop'); await p.click('.fbar'); await p.waitForTimeout(200); assert.ok(!(await has('.ydrop')), 'tap elsewhere closes the drop-down');
  await p.click('[data-fpanel]'); await p.waitForSelector('[data-yearscroll]'); await p.check('[data-yearscroll]'); await p.waitForTimeout(400);
  assert.ok(!(await has('.ystep')), 'one-list mode hides the year control');
  const breaks = await p.$$eval('.yearbreak b', a => a.map(b => b.textContent)); assert.ok(breaks.includes('2010') && breaks.includes('2006') && breaks.length === ys.length, 'a break at each year: ' + breaks.join(','));
  assert.ok(/2 shows/.test(await txt('#yb-2006')), 'year break counts its shows');
  await shot('years-onelist');
  await p.uncheck('[data-yearscroll]'); await p.waitForTimeout(300); assert.ok(await has('.ystep'), 'stepper back');
  console.log('years ok');
});
