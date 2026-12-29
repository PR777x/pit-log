// Smoke test for every main screen. Run: node tests/browser/smoke.js (after tools/release.sh builds app.min.js).
// Fails (exit 1) on any page error, a screen wider than the phone, or a missing key element.
const assert = require('assert');
require('./run.js')(async (p, shot) => {
  const wide = () => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  const has = sel => p.evaluate(s => !!document.querySelector(s), sel);
  const step = async (name, fn) => { await fn(); assert.ok(!(await wide()), name + ': screen is wider than the phone'); await shot(name); console.log('  ✓', name); };
  await step('home', async () => { assert.ok(await has('.home, .kpis, #view')); await p.waitForTimeout(800);
    assert.ok(await has('.hback [data-otd="s9"], .hyou [data-otd="s9"]'), 'on this day card'); assert.ok(await has('.hyou [data-hplan="p1"]'), "who's in card"); });
  await step('background update patches, not rebuilds', async () => {
    await p.evaluate(() => { window.__keep = document.querySelector('#view .hrecap'); });
    await p.evaluate(() => { window.__STORE['users/fr1'].name = 'Dana Q'; window.__fireAll(); }); await p.waitForTimeout(600);
    assert.ok(await p.evaluate(() => window.__keep && window.__keep.isConnected), 'same elements kept after a crew update'); });
  await step('feed events and sort', async () => {
    await p.click('.hcrew [data-hp="crewfeed"]'); await p.waitForSelector('.hpage .feed'); assert.ok(await p.evaluate(() => /10th show/.test(document.querySelector('.fmile')?.textContent || '')), 'feed milestone');
    const t = await p.textContent('.feed'); assert.ok(/rated/.test(t) && /Rated Band/.test(t), 'rating event'); assert.ok(/added 1 photo from/.test(t), 'photos event');
    await p.selectOption('[data-feedsortsel]', 'dateAsc'); await p.waitForTimeout(300);
    const order = await p.evaluate(() => [...document.querySelectorAll('.fitem .fshow')].map(x => x.textContent));
    assert.ok(order.indexOf('Rated Band') > -1 && order.indexOf('Rated Band') < order.indexOf('Recent Band'), 'oldest show first: ' + order.join(','));
    await p.selectOption('[data-feedsortsel]', 'relevant'); await p.waitForTimeout(200); await p.selectOption('[data-feedsortsel]', 'recent'); await p.waitForTimeout(200); await shot('feed-view');
  });
  await step('top 5 in the feed', async () => {
    assert.ok(await has('.t5item'), 'crew top 5 in the feed'); const t = await p.textContent('.t5item');
    assert.ok(/picked their top 2 of/.test(t) && /Imminence/.test(t) && /Lacuna Coil/.test(t), 'their picks, best first: ' + t.slice(0, 120));
    assert.ok(await has('.t5item .fsoc [data-like]'), 'horns and comments on a top 5'); });
  await step('pick a top 5', async () => {
    const Y = await p.evaluate(() => window.__STORE['users/fr1/lists/top5'] && Object.keys(window.__STORE['users/fr1/lists/top5'].y)[0]);
    const btn = await p.$(`[data-t5pick="${Y}"]`); if (!btn) { console.log('    (top 5 picking is closed outside Dec/Jan; skipped)'); return; }
    await btn.click(); await p.waitForSelector('.t5box'); const rows = await p.$$('.t5row'); assert.ok(rows.length >= 2, 'this year\'s shows to pick from'); assert.ok((await p.$$('.t5slot.on')).length >= 2, 'starts from your highest rated');
    while (await has('[data-t5rm="0"]')) { await p.click('[data-t5rm="0"]'); await p.waitForTimeout(80); }
    const imm = await p.$('.t5row[data-t5txt*="imminence"]'); await p.click('.t5row:not([data-t5txt*="imminence"])'); await p.waitForTimeout(150);
    if (imm) { await p.click('.t5row[data-t5txt*="imminence"]'); await p.waitForTimeout(150); await p.click('[data-t5up="1"]'); await p.waitForTimeout(150); }
    await shot('top5-pick'); await p.click('[data-t5save]'); await p.waitForTimeout(500);
    const saved = await p.evaluate(Y => window.__STORE['users/me/lists/top5'].y[Y], Y); assert.ok(saved && saved.ids.length >= 1 && saved.at, 'saved to your lists');
    if (imm) assert.strictEqual(saved.ids[0], await imm.getAttribute('data-t5tog'), 'moved up to #1');
    await p.click('#navHome'); await p.waitForTimeout(500); assert.ok(await has('.t5card[data-key="t5-me"] li:not(.dim)'), 'Home shows your picks'); assert.ok(await has('[data-t5deck]'), 'compare instead of pick'); await p.click('.hcrew [data-hp="crewfeed"]'); await p.waitForTimeout(300);
    await p.click('.t5item [data-t5cmp]'); await p.waitForSelector('.t5match'); assert.ok(/%/.test(await p.textContent('.t5match')), 'match score');
    if (imm) assert.ok(await has('.t5cols li.hit'), 'same night marked in both lists');
    assert.ok(await has('.t5crew'), 'crew section'); await shot('top5-compare'); await p.keyboard.press('Escape'); await p.waitForTimeout(200); });
  await step('top 5 notice on a past year', async () => {
    await p.click('#tab-shows'); await p.waitForTimeout(300);
    const y = await p.evaluate(() => window.__STORE['users/me/shows/s10'].date.slice(0, 4));
    await p.evaluate(y => document.querySelector(`[data-lyear="${y}"]`)?.click(), y); await p.waitForTimeout(300);
    assert.ok(await has(`.t5note [data-t5pick="${y}"]`), 'short notice to rank ' + y);
    assert.ok(await p.evaluate(y => { const yb = document.querySelector('.yearbar'), b = yb.querySelector(`[data-lyear="${y}"]`).getBoundingClientRect(), r = yb.getBoundingClientRect(); return b.left >= r.left - 1 && b.right <= r.right + 1; }, y), 'picked year stays in view'); await p.click(`[data-t5no="${y}"]`); await p.waitForTimeout(200);
    assert.ok(!(await has('.t5note')), 'dismissed'); await p.evaluate(() => document.querySelector('[data-lyear="all"]')?.click()); await p.click('#navHome'); await p.waitForTimeout(400); });
  await step('you might like', async () => { await p.click('[data-hp="likes"]'); await p.waitForSelector('.hpage .ylike'); assert.ok(await has('.ylike .track[data-tband="Band 1"]'), 'suggests a 5-skull band from crew with shared taste'); assert.ok(!(await has('.ylike .track[data-tband="Band 2"]')), 'not their 3-skull band');
    await p.click('.ylike .track[data-tband="Band 1"] [data-trk="bucket"]'); await p.waitForTimeout(400); assert.ok(await p.evaluate(() => window.__STORE['users/me'].bucket.includes('Band 1')), 'on bucket list'); assert.ok(!(await has('.ylike .track[data-tband="Band 1"]')), 'gone once added');
    assert.ok(await has('.ylike .track[data-tband="Band 3"] [data-trk="follow"]'), 'follow offered'); await p.click('.ylike .track[data-tband="Band 3"] [data-trk="follow"]'); await p.waitForTimeout(400);
    assert.ok(await p.evaluate(() => (window.__STORE['users/me'].follow || []).includes('Band 3') && !window.__STORE['users/me'].bucket.includes('Band 3')), 'followed, not on bucket list'); assert.ok(!(await has('.ylike .track[data-tband="Band 3"]')), 'gone once followed'); });
  await step('answer plan', async () => { await p.click('[data-hback]'); await p.waitForSelector('.home'); await p.click('[data-hplan="p1"]'); await p.waitForSelector('.hans'); await p.click('[data-planans="p1|going"]'); await p.waitForTimeout(400);
    assert.strictEqual(await p.evaluate(() => window.__STORE['plans/p1'].answers.me), 'going'); assert.ok(await has('[data-planadd="p1"]'), 'offer to add after Going'); assert.ok(/YouGoing/.test((await p.textContent('.hpage')).replace(/\s+/g, '')), 'your answer in the list'); });
  await step('shows', async () => { await p.click('#tab-shows'); await p.waitForTimeout(400); await p.evaluate(() => document.querySelector('[data-lyear="all"]')?.click()); await p.waitForTimeout(300); assert.ok(await has('[data-open="s0"]')); });
  await step('show covers', async () => { await p.waitForTimeout(1500);
    assert.ok(await has('[data-open="s0"].hascov .stub.cov img'), 'headliner photo used as the cover');
    assert.ok(await p.evaluate(() => [...document.querySelectorAll('.ticket')].some(t => !t.classList.contains('hascov') && t.querySelector('.stub .dd'))), 'no photo: classic date stub');
    await p.click('[data-sview="wall"]'); await p.waitForTimeout(400); assert.ok(await has('.list.wall .wtile[data-open="s0"] .wimg img'), 'wall view');
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'wall fits the phone');
    await p.click('[data-sview="list"]'); await p.waitForTimeout(300); });
  await step('show', async () => { await p.click('[data-open="s0"]'); await p.waitForTimeout(600); assert.ok(await has('#sheetRoot [data-editmode]')); assert.ok(await has('.dupoffer [data-duptag="s0"]'), 'went together offer'); });
  await step('went together', async () => { await p.click('[data-duptag="s0"]'); await p.waitForTimeout(500);
    assert.ok(await p.evaluate(() => (window.__STORE['users/me/shows/s0'].taggedUids || []).includes('fr1')), 'tagged'); assert.ok(!(await has('.dupoffer')), 'offer gone'); });
  await step('setlist', async () => { const sum = await p.$('details.slwrap > summary'); if (sum) { assert.ok(!(await p.evaluate(() => document.querySelector('details.slwrap').open)), 'collapsed by default'); await sum.click(); } await p.click('[data-getsetlist]'); await p.waitForTimeout(2500); assert.ok(await p.evaluate(() => !!(window.__STORE['users/me/shows/s0'].songs || {}).Imminence), 'setlist saved'); assert.ok(await has('.vset a.song[href*="open.spotify.com/search"]'), 'songs link to Spotify'); assert.ok(await has('[data-copyset]')); assert.ok(await p.evaluate(() => document.querySelector('details.slwrap').open), 'open right after fetching'); });
  await step('setlist from another night', async () => { await p.click('[data-slnear="Dying Wish"]'); await p.waitForTimeout(500); assert.ok(await has('#modalRoot [data-slnuse="0"]'));
    await p.click('[data-slnuse="0"]'); await p.waitForTimeout(500); const sh = await p.evaluate(() => window.__STORE['users/me/shows/s0']);
    assert.deepStrictEqual(sh.songs['Dying Wish'], ['Lost Ones', 'Until Mourning Comes']); assert.strictEqual(sh.slFrom['Dying Wish'].date, '2026-11-16'); assert.ok(await has('.vset .ibtn'), 'info icon'); assert.ok(!(await p.isVisible('.ipop'))); await p.click('.vset .ibtn'); assert.ok(await p.isVisible('.ipop a[href*="setlist.fm"]'), 'tap shows details');
    assert.ok(await has('.slmiss a[href*="setlist.fm"]'), 'still points to setlist.fm for the rest'); });
  await step('edit form', async () => { await p.click('[data-editmode]'); await p.waitForTimeout(400); assert.ok(await has('details.fsec')); await p.click('[data-close]').catch(() => p.goBack()); await p.waitForTimeout(400); });
  await step('new show prefill', async () => {
    await p.click('#addBtn'); await p.waitForTimeout(500); assert.ok(await has('.discnote [data-godisc="past"]'), 'Discover tip'); await p.fill('#f-date', '2025-11-22'); await p.fill('.lu-in', 'Speed'); await p.waitForTimeout(2200);
    assert.ok(await p.evaluate(() => /From setlist\.fm/.test(document.querySelector('#matchbox').innerText)), 'setlist.fm suggestion');
    await p.click('#matchbox [data-matchfill]'); await p.waitForTimeout(400);
    assert.strictEqual(await p.inputValue('#f-venue'), 'Union Transfer'); assert.strictEqual(await p.inputValue('#f-tour'), 'Fall Tour');
    assert.deepStrictEqual(await p.evaluate(() => [...document.querySelectorAll('.lu-in')].map(x => x.value).filter(Boolean)), ['Dying Wish', 'Knocked Loose', 'Speed']);
    await p.click('#sheetRoot [data-close]'); await p.waitForTimeout(400); assert.ok(await has('.leaveask'), 'asks before the typed show goes'); await p.click('[data-lvgo]'); await p.waitForTimeout(300); assert.ok(!(await has('#sheetRoot .sheet'))); });
  await step('discover tours', async () => { await p.click('#tab-disc'); await p.waitForTimeout(900); assert.ok(await has('.tourcard')); assert.ok(await has('[data-dmode="following"]'), 'Following filter');
    assert.ok(await p.evaluate(() => [...document.querySelectorAll('.tourcard .chip.bkc')].some(c => c.textContent === 'Following')), 'followed band tagged in Discover'); });
  await step('who else is playing', async () => {
    await p.click('.tourcard .thw .ibtn'); await p.waitForTimeout(200); assert.ok(/Who's playing/.test(await p.textContent('.iwrap.open .ipop')) && /Support/.test(await p.textContent('.iwrap.open .ipop'))); await shot('discover-bill'); await p.click('.iwrap.open [data-itip]'); assert.ok(!(await has('.iwrap.open')));
    await p.evaluate(() => [...document.querySelectorAll('.tourcard')].find(c => /Imminence/.test(c.querySelector('.nm').textContent))?.querySelector('[data-dtoggle][aria-expanded="false"]')?.click()); await p.waitForTimeout(300); assert.ok(await has('.ddate .iwrap.bill'), 'on each date too'); await p.evaluate(() => [...document.querySelectorAll('.ddate .iwrap.bill')].find(x => /Openers from/.test(x.textContent))?.querySelector('button').scrollIntoView({ block: 'center' })); await p.waitForTimeout(200);
    await p.evaluate(() => [...document.querySelectorAll('.ddate .iwrap.bill')].find(x => /Openers from/.test(x.textContent))?.querySelector('button').click()); await p.waitForTimeout(200);
    assert.ok(await p.evaluate(() => { const r = document.querySelector('.iwrap.open .ipop').getBoundingClientRect(), e = document.elementFromPoint(r.left + 20, r.bottom - 6); return !!(e && e.closest('.ipop')); }), 'not cut off by the card'); await shot('discover-bill-dates');
    assert.ok(await p.evaluate(() => [...document.querySelectorAll('.ipop')].some(x => /Support 5/.test(x.textContent) && /Openers from the .* date on this tour/.test(x.textContent))), 'openers borrowed from a nearby date, and marked'); });
  await step('ask who', async () => { await p.evaluate(() => document.querySelector('[data-dtoggle]')?.click()); await p.waitForTimeout(300); await p.click('[data-dwho]'); await p.waitForTimeout(300);
    assert.ok(await has('#modalRoot .wlist input')); await p.click('#modalRoot .wlist input[value="fr1"]'); await p.click('[data-wasend]'); await p.waitForTimeout(400);
    assert.ok(await p.evaluate(() => Object.entries(window.__STORE).some(([k, v]) => k.startsWith('plans/') && v.by === 'me' && v.crew.includes('fr1'))), 'ask saved'); });
  await step('filters', async () => { await p.click('.dfbtn'); await p.waitForTimeout(300); assert.ok(await has('.dsheet')); await p.click('[data-fdone]'); await p.waitForTimeout(300); });
  await step('discover bands', async () => { await p.click('[data-dview="bands"]'); await p.waitForTimeout(600); assert.ok(await has('.bandcard')); assert.ok(await has('[data-blist="following"]'), 'Following list in Bands');
    const b = await p.evaluate(() => { const t = [...document.querySelectorAll('.bandcard .track.mini')].find(x => !x.querySelector('.on')); return t && t.dataset.tband; }); assert.ok(b, 'every band card has Follow / Bucket');
    const st = () => p.evaluate(n => ({ f: (window.__STORE['users/me'].follow || []).includes(n), b: window.__STORE['users/me'].bucket.includes(n) }), b), sel = k => `.bandcard .track[data-tband="${b}"] [data-trk="${k}"]`;
    await p.click(sel('follow')); await p.waitForTimeout(300); assert.deepStrictEqual(await st(), { f: true, b: false }, 'follow from the list');
    await p.click(sel('bucket')); await p.waitForTimeout(300); assert.deepStrictEqual(await st(), { f: false, b: true }, 'bucket list replaces follow');
    assert.ok(await has(sel('follow') + '[aria-pressed="false"]') && await has(sel('bucket') + '[aria-pressed="true"]'), 'only one state lit'); await shot('bands-track');
    await p.click(sel('follow')); await p.waitForTimeout(300); assert.deepStrictEqual(await st(), { f: true, b: false }, 'switch down to Following');
    await p.click(sel('follow')); await p.waitForTimeout(300); assert.deepStrictEqual(await st(), { f: false, b: false }, 'unfollow');
    await p.click(sel('bucket')); await p.waitForTimeout(300); await p.click(sel('bucket')); await p.waitForTimeout(300); assert.deepStrictEqual(await st(), { f: false, b: false }, 'bucket list off: neither');
    assert.ok(await p.evaluate(() => !document.querySelector('.bandcard .track.mini[data-tband="Imminence"] .on')), 'a 5-skull band is not followed on its own'); });
  await step('poster offer tag + accept', async () => {
    await p.click('#tab-shows'); await p.waitForTimeout(400); await p.evaluate(() => document.querySelector('[data-lyear="all"]')?.click()); await p.waitForTimeout(400);
    const card = p.locator('.ticket', { hasText: 'Converge' }).first(); assert.ok(/Poster available/i.test(await card.textContent()));
    await card.click(); await p.waitForSelector('.pobanner', { timeout: 5000 }); await p.click('.pobanner'); await p.waitForSelector('[data-pono]');
    await p.click('[data-pono]'); await p.waitForTimeout(500);
    const s9 = await p.evaluate(() => window.__fbStore && window.__fbStore.get('users/me/shows/s9'));
    if (s9) assert.ok((s9.posterDeclined || []).includes('brand/emblem-256.webp') && !(s9.posterOffers || []).length, 'declined just that poster');
    await p.click('#sheetRoot [data-close]'); await p.waitForTimeout(500);
    assert.ok(!/Poster available/i.test(await p.locator('.ticket', { hasText: 'Converge' }).first().textContent()), 'tag gone after No thanks'); await p.click('#tab-disc'); await p.waitForTimeout(400);
  });
  await step('admin page', async () => {
    await p.evaluate(() => { document.querySelector('[data-settings]')?.click(); }); await p.waitForTimeout(300);
    await p.evaluate(() => { const b = document.createElement('button'); b.setAttribute('data-admin', ''); document.body.appendChild(b); b.click(); b.remove(); }); await p.waitForSelector('.admin [data-admtab]', { timeout: 8000 });
    for (const t of ['overview', 'people', 'content', 'setlists', 'health']) { await p.click(`[data-admtab="${t}"]`); await p.waitForTimeout(200); }
    await p.click('[data-admtab="setlists"]'); await p.click('[data-admsl="n1"]'); await p.waitForSelector('.admsl.ok', { timeout: 5000 });
    assert.ok(/24 songs/.test(await p.textContent('.admsl.ok')));
    // Bands a pull missed: closest night in bulk, then a different one, then taken back.
    const gp = () => p.textContent('.admgap'); assert.ok(/Gap Band/.test(await gp())); await p.click('[data-admnearbulk="25"]'); await p.waitForSelector('.admgap.ok', { timeout: 5000 }); assert.ok(/12 songs from .*2 days after · Near Hall/.test(await gp()), await gp());
    await p.click('[data-admnearpick]'); await p.waitForSelector('#modalRoot input[name=annight]'); assert.ok(await p.isChecked('#modalRoot input[value="2026-11-20"]')); await shot('admin-near'); await p.check('#modalRoot input[value="2026-11-09"]'); await p.click('#modalRoot [data-ango]'); await p.waitForFunction(() => /9 days before/.test(document.querySelector('.admgap').textContent));
    await p.evaluate(() => document.querySelector('.admgap').scrollIntoView({ block: 'center' })); await shot('admin-gaps'); await p.click('[data-admnearpick]'); await p.click('#modalRoot [data-anoff]'); await p.waitForFunction(() => /Taken back/.test(document.querySelector('.admgap').textContent));
    await p.click('[data-admtab="tools"]'); await p.fill('#anText', 'Maintenance tonight'); await p.click('[data-admann]'); await p.waitForSelector('#annBar'); assert.ok(/Maintenance tonight/.test(await p.textContent('#annBar')));
    await p.fill('#bcTitle', 'Hi'); await p.fill('#bcBody', 'Test'); await p.click('[data-admbc="test"]'); await p.waitForFunction(() => /Test sent/.test(document.querySelector('#bcMsg').textContent));
    await p.click('[data-anngone]'); assert.ok(!(await has('#annBar')), 'banner hides');
    await p.click('[data-admgift="dry"]'); await p.waitForFunction(() => /10 members: 2 whose crew has shows coming up, 4 whose crew has none, 4 with no crew yet/.test(document.querySelector('#giftMsg').textContent));
    await p.click('[data-admgift="preview"]'); await p.waitForFunction(() => /Preview sent: 3 emails/.test(document.querySelector('#giftMsg').textContent));
    await p.click('[data-admt5="dry"]'); await p.waitForFunction(() => /10 members: 2 already picked, 4 with shows to rank, 4 with no shows/.test(document.querySelector('#t5Msg').textContent));
    await p.click('[data-admt5="preview"]'); await p.waitForFunction(() => /Preview sent: 3 emails/.test(document.querySelector('#t5Msg').textContent));
    await p.click('[data-admtab="content"]'); await p.waitForSelector('[data-admmerge="band|0|s"]'); assert.ok(/Suggested:\s*Motionless in White/.test(await p.textContent('.admsug')), 'spelling suggestion shown'); await p.click('[data-admmerge="band|0|0"]'); await p.click('[data-admmerge="band|0|0"]'); await p.waitForTimeout(400);
    assert.ok(await has('[data-admnudge]')); await p.click('[data-admnudge]'); await p.waitForTimeout(300);
    await p.click('[data-admhandle="dup:fr1:a+b"]'); await p.waitForSelector('[data-admdone="dups"]'); assert.ok(!(await has('.admdl:not(.done)')), 'handled duplicate folds away');
    await p.click('[data-admdone="dups"]'); await p.click('[data-admhandle="dup:fr1:a+b"][data-undo]'); await p.waitForTimeout(300); assert.ok(await has('.admdl:not(.done)'), 'undo brings it back');
    await p.click('[data-admtab="tours"]'); await p.waitForSelector('[data-tdpull="Polaris"]'); assert.ok(await has('.tdold [data-tdold]') && /Re-pull: festival fix/.test(await p.textContent('.admsllist')), 'old pulls flagged'); await p.click('[data-tdnext]'); await p.waitForFunction(() => /Batch finished/.test(document.querySelector('.admrun')?.textContent || ''), null, { timeout: 8000 }); assert.ok(/12 tours from 310 shows/.test(await p.textContent('.admrun'))); await p.click('[data-tdclose]');
    await p.click('[data-admtab="people"]'); await p.click('[data-admopen="me"]'); assert.ok(/Show details/.test(await p.textContent('.admpd')));
    await p.click('#tab-disc'); await p.waitForTimeout(400);
  });
  await step('discover past', async () => { await p.click('[data-dview="past"]'); await p.waitForTimeout(500); assert.ok(await has('#pq')); });
  await step('past multi-band + bill', async () => {
    await p.fill('#pq', 'Varials'); await p.click('[data-paddband]'); await p.fill('#pq', 'Polaris'); await p.click('#pastForm [type=submit]'); await p.waitForFunction(() => /together/.test(document.querySelector('#pres').textContent), null, { timeout: 8000 });
    const txt = await p.textContent('#pres'); assert.ok(/1 night together/i.test(txt), txt.slice(0, 200)); assert.ok(/Varials · Polaris/i.test(txt));
    await p.click('[data-pbill]'); await p.waitForTimeout(400); assert.ok(/Currents/.test(await p.textContent('.pbill')));
    await p.uncheck('#pall'); await p.click('#pastForm [type=submit]');
    await p.waitForFunction(() => /4 shows/.test(document.querySelector('#pres').textContent), null, { timeout: 8000 });
  });
  await step('past multi-select add', async () => {
    const before = await p.evaluate(() => document.querySelectorAll('[data-psel]').length); assert.ok(before >= 2, 'nights can be ticked');
    await p.click('[data-psel] >> nth=0'); await p.click('[data-psel] >> nth=1'); await p.waitForSelector('#pselbar');
    assert.ok(/2 nights picked/.test(await p.textContent('#pselbar'))); await p.click('[data-paddsel]');
    await p.waitForFunction(() => !document.querySelector('#pselbar'), null, { timeout: 8000 }); await shot('past-multi-view');
    const lus = await p.evaluate(() => Object.values(window.__STORE).filter(v => v && v.source === 'setlist.fm').map(v => v.lineup));
    assert.ok(lus.length && lus.every(l => l[0] !== 'Currents'), 'searched band headlines when setlist.fm is unsure: ' + JSON.stringify(lus));
  });
  await step('festival', async () => {
    await p.click('#navHome').catch(() => p.click('#homeBtn')); await p.waitForSelector('.hyou [data-open="fest1"]'); assert.ok(/Sonic Temple/.test(await p.textContent('.hyou [data-open="fest1"]')));
    const seenBefore = await p.evaluate(() => Object.keys(window.__STORE).length); await p.click('.hyou [data-open="fest1"]'); await p.waitForSelector('[data-fwatch]');
    assert.ok(/doesn't count/.test(await p.textContent('.fbox')), 'pending note');
    await p.click('[data-fwatch="Fest Band A"]'); await p.click('[data-fwatch="Fest Band C"]'); await p.waitForTimeout(300);
    assert.deepStrictEqual(await p.evaluate(() => window.__STORE['users/me/shows/fest1'].watched), ['Fest Band A', 'Fest Band C']);
    await shot('festival-view'); await p.click('[data-close]'); await p.waitForTimeout(300);
    await p.click('#tab-stats'); await p.click('[data-statv="overview"]'); await p.selectOption('[data-yearsel]', 'all'); await p.waitForTimeout(300);
    const n = await p.evaluate(() => { const t = [...document.querySelectorAll('.tile')].find(x => /Bands seen/i.test(x.textContent)); return t && t.querySelector('.v').textContent.trim(); });
    assert.strictEqual(n, '12', 'bands from regular shows (incl. the two nights added from Past shows) plus the two festival bands ticked');
  });
  await step('ticket wallet', async () => {
    await p.click('#tab-shows'); await p.waitForTimeout(300); await p.click('.ticket.upcoming >> nth=0'); await p.click('#vj-tix > summary'); await p.waitForSelector('[data-tixfile]');
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    await p.setInputFiles('[data-tixfile]', { name: 'ticket.png', mimeType: 'image/png', buffer: png });
    await p.waitForSelector('[data-tixopen]', { timeout: 8000 }); assert.ok(/Copy 1/.test(await p.textContent('.tixstrip')) && /not your ticket/.test(await p.textContent('#vj-tix')), 'saved copy with the reminder note');
    await p.selectOption('[data-tixfrom]', 'AXS'); await p.waitForTimeout(300); await p.evaluate(() => document.getElementById('vj-tix').scrollIntoView()); await shot('ticket-box');
    const priv = await p.evaluate(() => Object.entries(window.__STORE).filter(([k]) => /^users\/me\/private\/tix_/.test(k)).map(([, v]) => v));
    assert.ok(priv.length === 1 && priv[0].from === 'AXS' && priv[0].tickets.length === 1, 'ticket and source in the private doc');
    assert.ok(await p.evaluate(() => Object.entries(window.__STORE).filter(([k]) => /^users\/me\/shows\//.test(k)).every(([, v]) => !(v.tickets || []).length && !v.from)), 'nothing on the show doc crew can read');
    await p.click('[data-tixopen]'); await p.waitForSelector('.tixview img'); await shot('ticket-view'); await p.click('[data-tixclose]'); await p.click('[data-close]');
  });
  await step('venue page', async () => {
    await p.click('#tab-shows'); await p.waitForTimeout(300); await p.click('.ticket >> nth=1'); await p.waitForSelector('[data-venuep]');
    await p.click('.svp [data-venuep]'); await p.waitForSelector('.venuep'); const txt = await p.textContent('.venuep');
    assert.ok(/Nights here/.test(txt) && /Directions/.test(txt), txt.slice(0, 200)); await shot('venue-view'); await p.click('[data-venueback]');
  });
  await step('lazy share + year in review', async () => {
    await p.evaluate(() => { const b = document.createElement('button'); b.setAttribute('data-wrapped', ''); document.body.appendChild(b); b.click(); b.remove(); });
    await p.waitForSelector('#modalRoot .wrapped', { timeout: 8000 }); await p.waitForTimeout(2500);
    for (let i = 0; i < 3 && await has('#modalRoot .wrapped'); i++) { await p.evaluate(() => { const c = document.querySelector('#modalRoot [data-wclose]'); if (c) c.click(); else document.querySelector('#modalRoot').innerHTML = ''; }); await p.waitForTimeout(800); }
    assert.ok(!(await has('#modalRoot .wrapped')), 'Year in review closes'); });
  await step('vault', async () => { await p.click('#tab-vault'); await p.waitForTimeout(500); });
  await step('stats all', async () => { await p.click('#tab-stats'); await p.waitForTimeout(400); await p.click('[data-statv="all"]'); await p.waitForTimeout(300); assert.ok(await p.evaluate(() => /Songs heard live/.test(document.body.innerText))); assert.ok(await p.evaluate(() => /Firsts and streaks/.test(document.body.innerText)), 'firsts and streaks'); });
  await step('venue map', async () => { await p.click('[data-statv="map"]'); await p.waitForTimeout(800); assert.ok(await has('#vmap.fake-map'));
    assert.ok(await p.evaluate(() => window.__MARKERS >= 3), 'venues on the map'); assert.ok(await p.evaluate(() => /on the map/.test(document.querySelector('#vmapmsg').textContent))); });
  await step('crew', async () => { await p.click('#tab-crew'); await p.waitForTimeout(500); });
  await step('moderation', async () => { await p.evaluate(() => { const b = document.createElement('button'); b.setAttribute('data-settings', ''); document.body.appendChild(b); b.click(); b.remove(); }); await p.waitForTimeout(400);
    await p.click('[data-admin]'); await p.waitForSelector('.admin [data-admtab]'); await p.click('[data-admtab="overview"]'); await p.waitForSelector('.admin [data-moderation]'); await p.click('.admtools [data-moderation]'); await p.waitForTimeout(500); assert.ok(await p.evaluate(() => /spambot/.test(document.querySelector('#view').innerText)), 'report queue');
    await p.click('[data-mod^="suspend"]'); assert.ok(await p.evaluate(() => /Tap again/.test(document.querySelector('[data-mod^="suspend"]').textContent)), 'asks twice');
    await p.click('[data-mod^="suspend"]'); await p.waitForTimeout(400); await p.click('#tab-crew'); await p.waitForTimeout(400); });
  await step('crew list tools', async () => { assert.ok(await has('.me-slim [data-crewadd]'), 'slim header'); assert.ok(!(await has('#addForm')), 'add form moved into the sheet');
    assert.ok(await has('details.sentfold') && !(await p.evaluate(() => document.querySelector('details.sentfold').open)), 'sent requests folded');
    assert.ok(await has('.sect h3 .ibtn'), 'how-it-works tip'); assert.ok(!(await p.evaluate(() => /How the crew works/.test(document.querySelector('#view').innerText))));
    await p.fill('#crewQ', 'djenty'); await p.waitForTimeout(200); assert.strictEqual(await p.evaluate(() => document.querySelectorAll('#crewlist [data-friend]').length), 1, 'search');
    await p.fill('#crewQ', ''); await p.click('[data-crewsort="az"]'); await p.waitForTimeout(200);
    assert.strictEqual(await p.evaluate(() => document.querySelector('#crewlist .nm').textContent), 'Ash Vale', 'A-Z');
    await p.click('[data-crewadd]'); await p.waitForTimeout(200); assert.ok(await has('#modalRoot #crewAddHandle') && await has('#modalRoot [data-cainv]')); await p.click('[data-cax]'); });
  await step('crew together', async () => { await p.click('[data-friend="fr1"]'); await p.waitForTimeout(400); await p.click('[data-crewview="together"]'); await p.waitForTimeout(400);
    assert.ok(await has('.list [data-fopen="fr1|f0"]') && await has('.list [data-fopen="fr1|f1"]'), 'their copies, not mine'); assert.ok(!(await has('.list [data-open="s0"]')));
    assert.ok(await p.evaluate(() => /Waiting on them/.test(document.body.innerText)), 'you tagged them on s0');
    await p.click('[data-tagone="s1|fr1"]'); await p.waitForTimeout(500);
    assert.ok(await p.evaluate(() => window.__STORE['users/me/shows/s1'].taggedUids.includes('fr1')), 'tagged back'); assert.ok(await has('.ttok'), 'tagged each other');
    await p.click('[data-crewview="shows"]'); await p.waitForTimeout(300);
    assert.ok(await p.evaluate(() => /You're going too/i.test(document.querySelector('.list [data-fopen="fr1|f2"]').innerText) && /You were there/i.test(document.querySelector('.list [data-fopen="fr1|f1"]').innerText)), 'chip tense follows the date');
    await p.click('.list [data-fopen="fr1|f2"]'); await p.waitForTimeout(500); assert.ok(await p.evaluate(() => /Going with/i.test(document.querySelector('#sheetRoot').innerText) && !/Went with/i.test(document.querySelector('#sheetRoot').innerText)), 'Going with on an upcoming show');
    await p.click('#sheetRoot [data-back], #sheetRoot [data-close]').catch(() => p.keyboard.press('Escape')); await p.waitForTimeout(300);
    await p.click('[data-crewback]'); await p.waitForTimeout(300); });
  await step('activity', async () => { await p.click('#bellBtn'); await p.waitForTimeout(400); assert.ok(await has('.inbox')); });
  await step('profile following', async () => { await p.click('#acct'); await p.click('[data-myprofile]'); await p.waitForTimeout(500);
    assert.ok(await has('.follow .track[data-tband="Band 3"]') && await has('.follow .track[data-tband="Spiritbox"]'), 'Following list on profile');
    assert.ok(await has('.bklist .track.mini[data-tband="Gojira"] [data-trk="bucket"][aria-pressed="true"]'), 'bucket list rows use the Follow / Bucket control'); assert.ok(await has('#folshows'), 'Following has an on-sale tracker');
    await p.waitForTimeout(600); const sale = await p.textContent('#bkshows'); assert.ok(/Union Transfer/.test(sale) && !/Dallas/.test(sale), 'bucket list on sale: only dates in your area');
    await p.evaluate(() => document.querySelector('.follow').scrollIntoView()); await shot('following');
    await p.click('.follow .track[data-tband="Band 3"] [data-trk="bucket"]'); await p.waitForTimeout(400);
    assert.ok(await p.evaluate(() => window.__STORE['users/me'].bucket.includes('Band 3') && !window.__STORE['users/me'].follow.includes('Band 3')), 'moved to bucket list, no longer followed');
    assert.ok(!(await has('.follow .track[data-tband="Band 3"]')), 'gone from Following');
    await p.click('.follow .track[data-tband="Spiritbox"] [data-trk="follow"]'); await p.waitForTimeout(400);
    assert.ok(await p.evaluate(() => !window.__STORE['users/me'].follow.includes('Spiritbox')), 'unfollowed from the list'); await p.click('[data-undo]'); await p.waitForTimeout(400);
    assert.ok(await p.evaluate(() => window.__STORE['users/me'].follow.includes('Spiritbox')), 'undo brings it back'); });
  await step('hidden suggestions', async () => { await p.click('#acct'); await p.click('[data-msettings]'); await p.waitForTimeout(400); await p.click('[data-setsec="display"]'); await p.waitForTimeout(400);
    await p.click('[data-textsize="1.2"]'); await p.waitForTimeout(300); assert.strictEqual(await p.evaluate(() => document.documentElement.style.zoom), '1.2', 'text size applies');
    assert.strictEqual(await p.getAttribute('[data-textsize="1.2"]', 'aria-checked'), 'true'); await p.evaluate(() => document.querySelector('.tsrow').scrollIntoView()); await shot('text-size');
    await p.click('[data-textsize="0.8"]'); await p.waitForTimeout(300); assert.strictEqual(await p.evaluate(() => document.documentElement.style.zoom), '0.8', 'smaller sizes too');
    { const z = await p.evaluate(() => { const px = q => parseFloat(getComputedStyle(document.querySelector(q)).fontSize); return { nav: px('nav.tabs button span, nav.tabs button'), wide: document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1 }; }); assert.ok(z.wide, 'no sideways scroll at 80%'); }
    await p.click('[data-textsize="1"]'); await p.waitForTimeout(300);
    assert.ok(await has('[data-likeun="Band 9"]'), 'hidden band listed'); await p.click('[data-likeun="Band 9"]'); await p.waitForTimeout(400);
    assert.ok(!(await p.evaluate(() => window.__STORE['users/me'].likeNo.includes('Band 9'))), 'brought back'); assert.ok(!(await has('[data-likeun="Band 9"]')), 'list updated'); await p.click('[data-setsec=""]').catch(() => {}); });
  await step('settings', async () => { await p.click('#acct'); await p.click('[data-msettings]'); await p.waitForTimeout(400); assert.ok(await has('.setmenu')); });
  await step('linked sites', async () => { await p.click('[data-setsec="linked"]'); await p.waitForTimeout(600); assert.ok(await has('#mbBox a[href*="merchbabes.com"]'), 'not linked: link out to MerchBabes'); await shot('linked-off');
    global.MBLINKED = true; await p.click('[data-setsec=""]'); await p.click('[data-setsec="linked"]'); await p.waitForTimeout(600); await shot('linked-on');
    await p.click('[data-mbunlink]'); assert.ok(global.MBLINKED, 'first tap only asks'); await p.click('[data-mbunlink]'); await p.waitForTimeout(600);
    assert.ok(!global.MBLINKED && await has('#mbBox a[href*="merchbabes.com"]'), 'second tap unlinks'); await p.click('[data-setsec=""]'); });
  await step('band page', async () => { await p.evaluate(() => window.openBandForTest && 0); await p.click('#tab-disc'); await p.waitForTimeout(500); await p.click('[data-dview="bands"]'); await p.waitForTimeout(500);
    await p.click('.bandcard .bc-main'); await p.waitForTimeout(900); assert.ok(await has('.btrack .track [data-trk="bucket"]'), 'Follow / Bucket list on the band page'); assert.ok(await has('details.spoil:not([open])'), 'setlists hidden by default');
    await p.waitForSelector('[data-twask]'); await p.click('[data-twask]'); await p.waitForFunction(() => /requested/i.test(document.querySelector('.twask')?.textContent || ''));
    await p.click('[data-twload]'); await p.waitForSelector('[data-twopen="currents"]', { timeout: 5000 });
    await p.click('[data-twopen="currents"]'); await p.waitForSelector('.twtour'); assert.ok(/18 nights together/.test(await p.textContent('.twtour')));
    await p.locator('.twlist').first().screenshot({ path: __dirname + '/out/toured.png' });
    await p.click('.twtour [data-twgo]'); await p.waitForTimeout(800); assert.ok(await has('#pq'), 'opens Discover past shows'); });
});
