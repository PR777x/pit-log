// Desktop-width checks: the wide layouts kick in and nothing spills past the window. Run: DESKTOP=1440 node desktop.js
process.env.DESKTOP = process.env.DESKTOP || '1440';
const assert = require('assert');
require('./run.js')(async (p, shot) => {
  const has = s => p.$(s).then(Boolean), wide = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  const step = async (name, fn) => { await fn(); assert.ok(await wide(), name + ': wider than the window'); await shot('desktop-' + name); console.log('  ✓ desktop ' + name); };
  await p.waitForTimeout(1200);
  await step('home', async () => { const r = await p.evaluate(() => { const a = document.querySelector('.hside'), m = document.querySelector('.hmain'); return a && m ? [a.getBoundingClientRect().left, m.getBoundingClientRect().right] : null; });
    assert.ok(r && r[0] > r[1], 'recap and new shows sit to the right of your crew'); });
  await step('shows', async () => { await p.click('#tab-shows'); await p.waitForTimeout(600); assert.ok(await p.evaluate(() => getComputedStyle(document.querySelector('.list')).gridTemplateColumns.split(' ').length === 2), 'two columns of shows'); });
  await step('show panel', async () => { await p.click('[data-open="s0"]'); await p.waitForTimeout(700);
    const r = await p.evaluate(() => [document.querySelector('#sheetRoot .sheet').getBoundingClientRect().left, document.querySelector('.list').getBoundingClientRect().right]);
    assert.ok(r[0] >= r[1] - 1, 'show opens beside the list, not over it'); await p.keyboard.press('Escape'); await p.waitForTimeout(300); });
  await step('discover', async () => { await p.click('#tab-disc'); await p.waitForTimeout(900); assert.ok(await p.evaluate(() => getComputedStyle(document.querySelector('#dres')).gridTemplateColumns.split(' ').length >= 2), 'tour grid'); });
  await step('discover bands', async () => { await p.click('[data-dview="bands"]'); await p.waitForTimeout(600);
    assert.ok(await p.evaluate(() => document.querySelector('#bres .dchips').getBoundingClientRect().height < 80), 'band filter chips stay one short row');
    assert.ok(await p.evaluate(() => getComputedStyle(document.querySelector('#bres .bandlist')).gridTemplateColumns.split(' ').length >= 3), 'bands in columns'); });
  await step('discover past', async () => { await p.click('[data-dview="past"]'); await p.fill('#pq', 'Polaris'); await p.click('#pastForm [type=submit]'); await p.waitForSelector('#pres .tourcard');
    const r = await p.evaluate(() => [...document.querySelectorAll('#pres .tourcard')].map(c => c.getBoundingClientRect().width)); const w = await p.evaluate(() => document.querySelector('#pres').getBoundingClientRect().width);
    assert.ok(r.every(x => x > w - 2), 'each group runs the full width');
    await p.evaluate(() => scrollTo(0, 300)); await p.waitForTimeout(200);
    assert.ok(await p.evaluate(() => { const a = document.querySelector('header.hero h1.wm').getBoundingClientRect(), b = document.querySelector('.wrap>nav.tabs').getBoundingClientRect(); return Math.abs(a.top - b.top) < 2; }), 'logo and tabs stay in one row');
    await p.evaluate(() => scrollTo(0, 0)); });
  await step('stats', async () => { await p.click('#tab-stats'); await p.waitForTimeout(600); assert.ok(await p.evaluate(() => getComputedStyle(document.querySelector('.stats')).gridTemplateColumns.split(' ').length === 2), 'dashboard'); });
  await step('crew', async () => { await p.click('#tab-crew'); await p.waitForTimeout(400); await p.click('[data-friend="fr1"]'); await p.waitForTimeout(600);
    assert.ok(await has('.crewsplit .cslist [data-friend="fr1"].sel') && await has('#crewProf .crew'), 'list and profile side by side'); });
  console.log('desktop ok');
});
