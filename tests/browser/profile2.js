// A crew mate's profile: shows in order with a year on every date, one "together" number everywhere, the next night you're both at, bands you share.
// Run: node profile2.js (VIEW=360x740 for a small phone).
process.env.VIEW = process.env.VIEW || '412x860'; process.env.EXTRA_INIT = require('path').join(__dirname, 'profile2-init.js');
const assert = require('assert'), W = process.env.VIEW.split('x')[0];
require('./run.js')(async (p, shot) => {
  const w = ms => p.waitForTimeout(ms), step = async (n, f) => { await f(); console.log('  ✓ profile2 ' + W + ' ' + n); };
  const text = () => p.evaluate(() => document.querySelector('#view').innerText), has = async s => !!(await p.$(s)), d = n => p.evaluate(n => window.__d(n), n);
  const elsewhere = f => p.evaluate(s => { new Function('S', 'me', s)(window.__STORE, window.__STORE['users/me']); window.__fireAll(); }, f).then(() => w(450));
  const crew = async () => { await p.click('#tab-crew'); await w(250); const b = await p.$('[data-crewback]'); if (b) { await b.click(); await w(200); } };
  const friend = async (u, v) => { await crew(); await p.click(`[data-friend="${u}"]`); await w(450); if (v) { await p.click(`[data-crewview="${v}"]`); await w(200); } };
  const tile = l => p.evaluate(l => { const t = [...document.querySelectorAll('.tiles .tile')].find(x => x.querySelector('.lbl').textContent === l); return t && t.querySelector('.v').textContent; }, l);
  // The list as it reads: headings, then the shows under each.
  const list = () => p.evaluate(() => { const out = []; for (const x of document.querySelector('#view .list').children) x.classList.contains('month') ? out.push([x.innerText.replace(/\s+/g, ' ').trim()]) : x.matches('.ticket') && out[out.length - 1].push((x.dataset.fopen || '').split('|')[1] || x.querySelector('.venue').innerText.split(' ')[0]); return out; });
  const head = async n => { const [y, m] = (await d(n)).split('-').map(Number); return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1] + ' ' + y; }, year = async n => (await d(n)).slice(0, 4);
  const fits = async n => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), n + ': wider than the phone');
  const tall = async (sel, z = 1) => { const l = await p.$$eval(sel, l => l.map(x => x.getBoundingClientRect().height)); assert.ok(l.length && l.every(h => h >= 47.5), sel + ' at ' + z + ': ' + l); };

  await step('coming up first, then the past by month and year', async () => {
    await friend('fr1'); const l = await list(), ups = l.filter(g => /^Coming up/.test(g[0])), past = l.slice(ups.length);
    assert.deepStrictEqual(ups.flatMap(g => g.slice(1)), ['fst', 'tn', 'offn', 'f2'], JSON.stringify(l)); assert.strictEqual(ups[0][0], 'Coming up ' + await year(-1));
    assert.ok(past.every(g => /^[A-Z][a-z]{2} \d{4}$/.test(g[0])), JSON.stringify(past)); assert.ok(past.length >= 4 && past.find(g => g[0] === past[0][0])[1] === 'offp');
    for (const [id, n] of [['f1', -60], ['gi1', -301], ['gi2', -700]]) assert.ok(past.find(g => g.includes(id))[0] === await head(n), id); const chip = id => p.$eval(`[data-fopen="fr1|${id}"]`, x => (x.innerText.match(/You're going too|You were there/i) || [''])[0].toLowerCase()); assert.deepStrictEqual([await chip('tn'), await chip('f2'), await chip('f1'), await chip('offp'), await chip('offn')], ["you're going too", "you're going too", 'you were there', '', ''], 'tonight is still to come, and nobody was at a cancelled night'); await shot('p2-' + W + '-shows'); });
  await step('one number of nights together everywhere', async () => {
    // Imminence and Lacuna Coil (logged twice by you). Not tonight, not the one coming, not the cancelled ones.
    assert.strictEqual(await tile('Together'), '2'); await p.click('[data-crewview="together"]'); await w(200);
    const l = await list(), up = l.filter(g => /^Coming up together/.test(g[0])); assert.deepStrictEqual(up.flatMap(g => g.slice(1)), ['tn', 'f2'], JSON.stringify(l)); assert.deepStrictEqual(l.slice(up.length).flatMap(g => g.slice(1)), ['f0', 'f1']); await shot('p2-' + W + '-together');
    await crew(); const row = await p.innerText('[data-friend="fr1"]'); assert.ok(/ 2 together/.test(row) && /\n2$/.test(row.trim()), row);
    await p.click('#tab-shows'); await w(200); if (!(await has('[data-crewtoggle]'))) { await p.click('[data-fpanel]'); await w(150); } await p.click('[data-crewtoggle]'); await w(300); await p.click('#tab-stats'); await w(400);
    const st = await p.evaluate(() => [...document.querySelectorAll('.crewstat .row')].map(x => x.innerText.replace(/\s+/g, ' ')).find(t => /Dana Quill/.test(t))); assert.ok(/ 2 together/i.test(st), st);
    assert.ok(/Dana Quill · 2/.test(await p.innerText('.crewstat')), 'and the line above it'); });
  await step('next one together', async () => {
    await friend('fr1'); let c = await p.innerText('.nxtog'); assert.ok(/Tonight Band/.test(c) && /Secret Hall/.test(c) && /\nTonight$/.test(c.trim()) && /(Sun|Mon|Tue|Wed|Thu|Fri|Sat), [A-Z][a-z]{2} \d+, \d{4}/.test(c), c);
    assert.ok(/Next show[\s\S]*Running Fest/i.test(await text()), 'their next show is another night, so it stays'); await tall('.nxtog');
    await p.click('.nxtog'); await w(500); assert.ok(/Your plan/.test(await text()), 'opens your own show, which on the day is Show day');
    await elsewhere("delete S['users/fr1/shows/fst']"); await friend('fr1'); assert.ok(await has('.nxtog') && !/next show/i.test(await text()), 'the same night is not listed twice'); assert.ok(/last show\s+Called Off/i.test(await text()), 'last show is over');
    await elsewhere("S['users/me/shows/tn'].cancelled = { status: 'cancelled' }"); await friend('fr1'); c = await p.innerText('.nxtog'); assert.ok(/Insomnium/.test(c) && /In 14 days/.test(c), 'cancelled ones are skipped: ' + c);
    await elsewhere("S['users/fr1'].settings = { upcoming: 'private' }"); await friend('fr1'); assert.ok(!(await has('.nxtog')), 'they keep upcoming shows to themselves');
    await elsewhere("S['users/fr1'].settings = {}; me.settings = { ...me.settings, upcoming: 'family' }"); await friend('fr1'); assert.ok(!(await has('.nxtog')), 'you keep yours'); assert.ok(/next show/i.test(await text()));
    await elsewhere("me.settings = {}; delete S['users/me/shows/tn'].cancelled; S['users/me/shows/s3'].date = window.__d(1); S['users/fr1/shows/f2'].date = window.__d(1); S['users/me/shows/tn'].date = window.__d(-90)"); await friend('fr1'); assert.ok(/Insomnium[\s\S]*Tomorrow/.test(await p.innerText('.nxtog')));
    await elsewhere("S['users/fr1'].settings = { stats: 'private' }"); await friend('fr1'); assert.ok(!(await has('.tiles')) && await has('.nxtog'), 'private stats hide numbers, not the plan'); await elsewhere("S['users/fr1'].settings = {}"); await friend('none'); assert.ok(!(await has('.nxtog'))); });
  await step('shared bands open the band page', async () => {
    await friend('fr1', 'bands'); const l = await p.$$eval('.shband', l => l.map(x => x.textContent)); assert.strictEqual(l.filter(b => /ghost inside/i.test(b)).length, 1, l.join()); assert.strictEqual(String(l.length), await tile('Shared bands')); await tall('.shband');
    await p.click('.shband'); await w(400); assert.ok((await text()).includes(l[0]) && !(await has('.cvseg')), 'band page'); });
  await step('words', async () => {
    await friend('none'); let t = await text(); assert.ok(/Newt hasn't logged any shows yet/.test(t) && !/haven't/.test(t), t); await p.click('[data-crewview="media"]'); await w(150); assert.ok(/Newt hasn't added photos/.test(await text())); await p.click('[data-crewview="together"]'); await w(150); assert.ok(/No shows together yet/.test(await text())); await shot('p2-' + W + '-empty');
    await friend('fr1'); t = await text(); assert.ok(/latest 5-skull night/i.test(t) && /going since/i.test(t), t); await friend('big'); assert.ok(/favorite band/i.test(await text())); });
  await step('a long log draws in parts', async () => {
    await friend('big'); const n = () => p.$$eval('.list > .ticket', l => l.length); assert.strictEqual(await n(), 30); assert.ok(/^show more$/i.test((await p.innerText('[data-datemore]')).trim()), 'without saying how many'); await elsewhere("S['users/big'].bio = 'changed'"); assert.strictEqual(await n(), 30);
    await p.evaluate(() => document.querySelector('[data-datemore]').scrollIntoView()); await w(600); assert.strictEqual(await n(), 90, 'the rest comes as you scroll'); assert.ok(!(await has('[data-datemore]')));
    const y = await p.evaluate(() => scrollY); assert.ok(y > 1000, 'and you stay where you were: ' + y); await friend('fr1'); await friend('big'); assert.strictEqual(await n(), 30); });
  await step('a stranger’s public profile has the same headings', async () => {
    await p.click('#searchBtn'); await p.click('[data-smode="bands"]'); await p.fill('#sq', 'Zeal Test'); await w(900); await p.click('[data-sprof="x9"]'); await w(500); const l = await list();
    assert.deepStrictEqual(l[0], ['Coming up ' + await year(12), 'V1']); assert.deepStrictEqual(l.slice(1).flatMap(g => g.slice(1)), ['V2', 'V3', 'V4']); assert.ok(l.find(g => g.includes('V4'))[0] === await head(-400)); await fits('public profile'); await shot('p2-' + W + '-public'); });
  await elsewhere("S['users/me/shows/tn'].date = S['users/fr1/shows/tn'].date = window.__d(0)");
  for (const z of ['1', '0.8', '1.4']) await step('fits at ' + z * 100 + '% text', async () => { await elsewhere(`me.settings = { ...me.settings, textSize: '${z}' }`);
    for (const u of ['fr1', 'big', 'none']) { await friend(u); await fits(u); if (u === 'fr1') { await tall('.nxtog', z); await shot(`p2-${W}-crew-${z}`); } if (u === 'big') await shot(`p2-${W}-long-${z}`);
      for (const v of ['together', 'bands']) { await p.click(`[data-crewview="${v}"]`); await w(200); await fits(u + ' ' + v); if (v === 'bands' && u !== 'none') { await tall('.shband', z); await shot(`p2-${W}-bands-${u}-${z}`); } } }
    assert.ok(await p.$$eval('.tiles .tile .lbl', l => l.every(x => x.scrollWidth <= x.clientWidth + 1)), 'tile labels fit'); });
});
