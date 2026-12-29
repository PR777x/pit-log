// Home for every kind of member, the top 5 stack, the area prompt, and the pages behind Home. Run: node home.js
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert'), CASE = process.argv[2];
const ALL = ['stack', 'solo', 'quiet', 'day1', 'philly', 'showday', 'noarea', 'spring'];
if (!CASE) { // one browser per kind of member
  const { spawnSync } = require('child_process'); let bad = 0;
  for (const c of ALL) { const f = path.join(os.tmpdir(), `pl-home-${c}.js`); fs.writeFileSync(f, `window.__CASE = ${JSON.stringify(c)};\n` + fs.readFileSync(__dirname + '/home-init.js', 'utf8'));
    const env = { ...process.env, EXTRA_INIT: f }; if (c === 'solo') env.PYMK = '1'; if (c === 'spring') env.PRE_INIT = __dirname + '/home-may.js';
    const r = spawnSync(process.execPath, [__filename, c], { env, stdio: 'inherit' }); if (r.status) bad = 1; }
  process.exit(bad);
}
require('./run.js')(async (p, shot) => {
  const has = s => p.evaluate(x => !!document.querySelector(x), s), text = s => p.evaluate(x => (document.querySelector(x) || {}).textContent || '', s), w = ms => p.waitForTimeout(ms), y = () => p.evaluate(() => Math.round(scrollY));
  const fits = async n => assert.ok(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), n + ' fits the phone');
  const order = () => p.evaluate(() => [...document.querySelectorAll('.home section')].map(x => x.className.split(' ')[0]));
  const december = await p.evaluate(() => [11, 0].includes(new Date().getMonth()));
  await w(1000); await shot('home-' + CASE); await fits(CASE);
  assert.ok((await p.$$('.hyou .hc')).length >= 3, 'always a few cards'); assert.ok(!/waiting on you/i.test(await text('.home')), 'no to-do counts');
  const top = () => p.evaluate(() => document.querySelector('.t5face[aria-pressed="true"]').lastChild.textContent);
  if (CASE === 'stack') {
    if (december) {
      assert.deepStrictEqual((await order()).slice(0, 5), ['t5st', 'hyou', 'hcrew', 'hrecap', 'hnew'], 'sections in order'); assert.ok(/3 are in/.test(await text('.t5st')));
      assert.strictEqual(await top(), 'Ash Vale'); const box = await p.evaluate(() => { document.querySelector('.t5deck').scrollIntoView({ block: 'center' }); const r = document.querySelector('.t5deck').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 180 }; });
      const swipe = async dx => { await p.mouse.move(box.x, box.y); await p.mouse.down(); await p.mouse.move(box.x + dx / 2, box.y); await p.mouse.move(box.x + dx, box.y); await p.mouse.up(); await w(420); };
      await swipe(-40); assert.strictEqual(await top(), 'Ash Vale', 'a small nudge springs back'); await swipe(-130); assert.strictEqual(await top(), 'Dana Quill', 'swiped on'); await swipe(130); assert.strictEqual(await top(), 'Bo Kerr', 'either way moves on');
      { const cdp = await p.context().newCDPSession(p), touch = (type, x, yy) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: yy }] }); // with a finger, a little crooked
        await touch('touchStart', box.x, box.y); for (let k = 1; k <= 8; k++) { await touch('touchMove', box.x - k * 18, box.y + k * 3); await w(16); } await touch('touchEnd'); await w(420); assert.strictEqual(await top(), 'You', 'finger swipe'); await p.click('[data-t5go="-1"]'); await w(100); assert.strictEqual(await top(), 'Bo Kerr'); }
      // A crew update lands while your finger is on the card: it stays where it is.
      await p.mouse.move(box.x, box.y); await p.mouse.down(); await p.mouse.move(box.x + 30, box.y); await p.evaluate(() => { window.__STORE['users/fr1'].name = 'Dana Q'; window.__fireAll(); }); await w(500);
      assert.ok(await p.evaluate(() => /translateX\(30px\)/.test(document.querySelector('.t5card[data-key="t5-fr3"]').style.transform)), 'card stays under your finger'); await p.mouse.up(); await w(350);
      await p.click('[data-t5go="1"]'); await w(420); assert.strictEqual(await top(), 'You'); assert.ok(/Your turn, Pat/.test(await text('.t5card[data-key="t5-me"]'))); await shot('home-stack-turn');
      await p.click('[data-t5go="1"]'); await w(420); assert.strictEqual(await top(), 'Ash Vale', 'round again'); await p.click('[data-t5go="-1"]'); await w(100); assert.strictEqual(await top(), 'You', 'and back');
      await p.click('[data-t5jump="fr1"]'); await w(350); assert.strictEqual(await top(), 'Dana Q'); assert.ok(/You too/.test(await text('.t5card[data-key="t5-fr1"]')) && /You were at/.test(await text('.t5card[data-key="t5-fr1"]')));
      await p.click('.t5card[data-key="t5-fr1"] [data-like]'); await w(300); assert.ok(await p.evaluate(() => Object.keys(window.__STORE).some(k => /^showLikes\/fr1__top5-\d{4}\/u\/me$/.test(k))), 'horns on a top 5');
      await p.click('.t5ctl [data-t5pick]'); await p.waitForSelector('.t5slot.on'); await p.click('[data-t5save]'); await w(500); assert.ok(/Edit/.test(await text('.t5card[data-key="t5-me"]'))); assert.ok(/4 are in/.test(await text('.t5st')));
      await p.click('[data-t5jump="fr1"]'); await w(300); await p.click('[data-t5deck]'); await p.waitForSelector('.t5match'); assert.ok(/You vs/.test(await text('#modalRoot'))); await p.click('[data-t5close]'); await w(300);
    }
    // Recap: everything on its own page, and back to the same spot.
    await p.evaluate(() => document.querySelector('.hrecap').scrollIntoView({ block: 'center' })); await w(200); const at = await y(); assert.ok(at > 200);
    await p.click('.hrecap .btn'); await p.waitForSelector('.hpage .hgrid'); await w(500); assert.strictEqual(await y(), 0, 'opens at the top'); await shot('home-recap'); await fits('recap');
    for (const t of ['Shows', 'Discover', 'Stats', 'Vault', 'Crew']) assert.ok(new RegExp(t).test(await text('.hgrid')), t); assert.ok(/tours for you/.test(await text('#hdisc')) && /average skulls/.test(await text('.hgrid')) && /Lately/.test(await text('.hgrid')));
    assert.ok(await has('#navHome.on'), 'Home stays lit'); await p.goBack(); await w(500); assert.ok(await has('.home')); assert.ok(Math.abs(await y() - at) < 60, `phone back returns to the same spot (${at} → ${await y()})`);
    await p.click('.hrecap .kpi'); await w(400); await p.click('[data-hback]'); await w(500); assert.ok(await has('.home') && Math.abs(await y() - at) < 60, 'so does ‹ Home');
    // Tags, and going two pages deep.
    await p.click('.hyou [data-hp="foryou"]'); await w(300); await shot('home-foryou'); await fits('for you'); assert.ok(/How was Imminence/.test(await text('.hpage'))); await p.click('.hr[data-hp="tags"]'); await w(300); await shot('home-tags'); await fits('tags');
    const n = (await p.$$('[data-tagyes]')).length; await p.click('[data-tagyes]'); await w(500); assert.ok((await p.$$('[data-tagyes]')).length === n - 1, 'answered here'); await p.goBack(); await w(300); assert.ok(/For you/.test(await text('.hh1'))); await p.goBack(); await w(300); assert.ok(await has('.home'));
    await p.click('.hyou [data-hplan="p1"]'); await p.waitForSelector('.hans'); await shot('home-whosin'); await fits("who's in"); await p.click('[data-hback]'); await w(300);
    await p.click('.hnew [data-hp="newshows"]'); await w(400); await shot('home-newshows'); await fits('just announced'); assert.ok(/within 100 mi/.test(await text('.hsub'))); await p.click('.hnr .ibtn'); await w(200); assert.ok(/Support 4/.test(await text('.hnr .iwrap.open .ipop')), 'who else is playing'); await fits('info button'); await shot('home-bill');
    assert.ok(await p.evaluate(() => { const r = document.querySelector('.iwrap.open .ipop').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= document.querySelector('nav.tabs').getBoundingClientRect().top; }), 'on screen'); await p.click('.hh1'); await w(150); assert.ok(!(await has('.iwrap.open')), 'closes');
    await p.click('.hadd'); await p.waitForSelector('#sheetRoot #f-venue'); assert.ok(await p.inputValue('#f-venue'), 'filled in from the listing'); await p.goBack(); await w(400);
  }
  if (CASE === 'solo') { assert.ok(/They were there too/.test(await text('.hcrew')) && /Mara Kent/.test(await text('.hcrew')) && /Share an invite/.test(await text('.hcrew'))); assert.ok(/Venues in/.test(await text('.hrecap'))); if (december) assert.ok(/then share the card/.test(await text('.t5st')) && !(await has('.t5faces'))); }
  if (CASE === 'quiet') { assert.ok(/Next for your crew/.test(await text('.hcrew')) && /You too/.test(await text('.hcrew'))); if (december) assert.ok(/Be the first in your crew/.test(await text('.t5st'))); }
  if (CASE === 'day1') {
    assert.ok(/Welcome, Sam/.test(await text('.hyou')) && !(await has('.t5st')) && !(await has('.hrecap'))); assert.ok(/Where do you catch shows/.test(await text('.hnew')));
    await p.fill('#hZip', '123'); await p.click('#hZipForm button'); assert.ok(/5-digit/.test(await text('#hZipMsg')));
    await p.fill('#hZip', '19446'); await p.click('#hZipForm button'); await p.waitForFunction(() => !document.querySelector('#hZipForm'), null, { timeout: 5000 }); assert.strictEqual(await p.evaluate(() => window.__STORE['users/me/prefs/home'].state), 'PA', 'area saved'); await w(600); assert.ok(await has('.hnew .hnr'), 'shows near you');
    await p.fill('#hFirstIn', 'Varials'); await p.click('#hFirst button'); await p.waitForSelector('.fnight', { timeout: 6000 }); assert.ok(/Which nights were you there/.test(await text('.first')), 'straight to the nights'); }
  if (CASE === 'philly') { await p.click('[data-hphilly]'); await p.waitForSelector('.hnew .hnr'); assert.ok(/New around Philly/.test(await text('.hnew')) && /Showing Philly until you pick/.test(await text('.hnew'))); assert.ok(!(await p.evaluate(() => window.__STORE['users/me/prefs/home'])), 'not saved as your area'); assert.ok(!/New York|Newark/.test(await text('.hnew')), 'only around Philly'); await shot('home-philly2');
    await p.click('#tab-shows'); await w(300); await p.click('#navHome'); await w(400); assert.ok(/New around Philly/.test(await text('.hnew')), 'remembered'); await p.click('.hphl button'); await p.waitForSelector('#haZip'); }
  if (CASE === 'showday') { assert.strictEqual((await order())[0], 'htonight'); assert.ok(await p.evaluate(() => document.querySelector('#next').hidden), 'one card for tonight'); assert.ok(!/How was it/.test(await text('.hyou')), "doesn't ask before the show"); if (december) assert.ok((await order()).indexOf('t5st') > (await order()).indexOf('hyou'), 'top 5 below tonight'); await p.click('[data-showday]'); await p.waitForSelector('.showday'); }
  if (CASE === 'noarea') { await p.evaluate(() => document.querySelector('#hArea').scrollIntoView()); assert.ok(await has('#hZip')); assert.ok(!(await p.evaluate(() => document.querySelector('#modalRoot').innerHTML)), 'no pop-up on Home'); }
  if (CASE === 'spring') { assert.ok(!(await has('.t5st'))); assert.ok(/How was Imminence/.test(await text('.hlead'))); await p.click('[data-hrate$="|4"]'); await w(300); assert.strictEqual(await p.evaluate(() => window.__STORE['users/me/shows/s0'].rating), 4); assert.ok(/Great night/.test(await text('.hlead'))); await shot('home-spring-rated');
    await p.click('#tab-shows'); await w(300); await p.click('#navHome'); await w(400); assert.ok(!/How was Imminence/.test(await text('.hlead')), 'moves on next time'); }
  console.log('  ✓ home:', CASE);
});
