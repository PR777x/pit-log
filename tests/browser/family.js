// Crew Family on a new show: ticked by default (they get a copy); unticked keeps it out of their log.
process.env.EXTRA_INIT = process.env.EXTRA_INIT || require('path').join(__dirname, 'family-init.js');
const assert = require('assert');
require('./run.js')(async (p, shot) => {
  const theirs = band => p.evaluate(b => Object.entries(window.__STORE).filter(([k, v]) => k.startsWith('users/fr2/shows/') && (v.lineup || [])[0] === b).length, band);
  await p.waitForTimeout(2500);
  const add = async (band, untick, date = '2025-03-03') => {
    await p.click('#addBtn'); await p.waitForSelector('#f-date'); await p.fill('#f-date', date); await p.fill('.lu-in', band); await p.fill('#f-venue', 'Reverb');
    await p.waitForSelector('[data-famshare="fr2"]'); assert.ok(await p.isChecked('[data-famshare="fr2"]'), 'family ticked by default');
    if (untick) { await p.uncheck('[data-famshare="fr2"]'); await shot('family-untick'); }
    await p.click('[data-save]'); await p.waitForTimeout(600); if (await p.$('#sheetRoot [data-close]')) await p.click('#sheetRoot [data-close]'); await p.waitForTimeout(3500);
  };
  await add('Solo Night Band', true); assert.strictEqual(await theirs('Solo Night Band'), 0, 'unticked: no copy in their log');
  await add('Family Night Band', false); assert.strictEqual(await theirs('Family Night Band'), 1, 'ticked: copied to their log');
  // Two phones open: the other one shares the show in the middle of this one doing it. One copy, and both agree on the link.
  const mineOf = band => p.evaluate(b => Object.entries(window.__STORE).find(([k, v]) => k.startsWith('users/me/shows/') && (v.lineup || [])[0] === b)?.[1], band);
  await p.evaluate(() => { window.__meanwhile = S => { const [k, s] = Object.entries(S).find(([k, v]) => k.startsWith('users/me/shows/') && (v.lineup || [])[0] === 'Two Phone Band'); window.__hit = 1;
    S['users/fr2/shows/Lother'] = { date: s.date, lineup: s.lineup, venue: s.venue, city: s.city, tour: '', addedBy: 'me', linkId: 'Lother', addedAt: 1 }; S[k] = { ...s, linkId: 'Lother', familySynced: ['fr2'] }; }; });
  await add('Two Phone Band', false); assert.ok(await p.evaluate(() => window.__hit), 'the other phone got in between'); assert.strictEqual(await theirs('Two Phone Band'), 1, 'one copy in their log'); assert.strictEqual((await mineOf('Two Phone Band')).linkId, 'Lother');
  // The other phone shared it and they said "Not mine" straight away: this phone doesn't put it back.
  await p.evaluate(() => { window.__meanwhile = S => { const k = Object.keys(S).find(k => k.startsWith('users/me/shows/') && (S[k].lineup || [])[0] === 'Not Mine Band'); S[k] = { ...S[k], linkId: 'Lnm', familySynced: ['fr2'] }; }; });
  await add('Not Mine Band', false); assert.strictEqual(await theirs('Not Mine Band'), 0, 'not put back');
  // One show the server turns down doesn't hold up the rest.
  await p.evaluate(() => { window.__refuse = /^users\/fr2\/shows\/Lrefused/; window.__STORE['users/me/shows/zz1'] = { date: '2024-01-02', lineup: ['Refused Band'], venue: 'Reverb', linkId: 'Lrefused', addedAt: 1 }; });
  await add('After Refused Band', false, '2025-03-09'); assert.strictEqual(await theirs('Refused Band'), 0); assert.strictEqual(await theirs('After Refused Band'), 1, 'the next one still arrives');
  // This phone still has their list from before (a copy that isn't there any more): it makes one, and doesn't call it shared without.
  await p.evaluate(() => { const S = window.__STORE, k = 'users/fr2/shows/Lstale'; S[k] = { date: '2024-02-03', lineup: ['Stale Band'], venue: 'Reverb', linkId: 'Lstale', addedBy: 'me', addedAt: 1 }; window.__fireAll(); }); await p.waitForTimeout(300);
  await p.evaluate(() => { const S = window.__STORE; window.__meanwhile = S => { delete S['users/fr2/shows/Lstale']; window.__hit2 = 1; }; S['users/me/shows/zz2'] = { date: '2024-02-03', lineup: ['Stale Band'], venue: 'Reverb', linkId: 'Lstale', addedAt: 1 }; });
  await add('After Stale Band', false, '2025-03-10'); assert.strictEqual(await theirs('Stale Band'), 1, 'made again'); assert.ok(await p.evaluate(() => window.__hit2 && window.__STORE['users/fr2/shows/Lstale'].wentWith), 'and it is a new one'); assert.deepStrictEqual((await mineOf('Stale Band')).familySynced, ['fr2']);
  // A save that never comes back doesn't stop the sharing for good.
  await p.evaluate(() => { const S = window.__STORE; S['users/me/shows/zz3'] = { date: '2024-04-04', lineup: ['Hanging Band'], venue: 'Reverb', addedAt: 1 }; window.__hold = new Promise(() => {}); window.__fireAll(); }); await p.waitForTimeout(2500); await p.evaluate(() => { window.__hold = null; });
  await p.waitForFunction(() => Object.entries(window.__STORE).filter(([k, v]) => k.startsWith('users/fr2/shows/') && (v.lineup || [])[0] === 'Hanging Band').length === 1 && (window.__STORE['users/me/shows/zz3'].familySynced || []).includes('fr2'), null, { timeout: 29000 });
  // A show that came from a third person's log is only passed on once you've said yes to it, or done something with it.
  await p.evaluate(() => { const S = window.__STORE, c = (id, x) => { S['users/me/shows/' + id] = { date: '2021-05-05', lineup: ['Third ' + id], venue: id, addedBy: 'fr1', linkId: id, addedAt: 1, ...x }; }; c('t1'); c('t2', { familyOk: true }); c('t3', { rating: 4 }); window.__fireAll(); }); await p.waitForTimeout(3500);
  assert.deepStrictEqual([await theirs('Third t1'), await theirs('Third t2'), await theirs('Third t3')], [0, 1, 1]); await p.evaluate(() => { for (const id of ['t1', 't2', 't3']) { delete window.__STORE['users/me/shows/' + id]; delete window.__STORE['users/fr2/shows/' + id]; } window.__fireAll(); });
  // Two shows of mine at one place on one day: both reach them.
  await add('Early Show Band', false, '2025-03-11'); await add('Late Show Band', false, '2025-03-11'); assert.deepStrictEqual([await theirs('Early Show Band'), await theirs('Late Show Band')], [1, 1]); assert.notStrictEqual((await mineOf('Early Show Band')).linkId, (await mineOf('Late Show Band')).linkId);
  await p.evaluate(() => { window.__refuse = null; delete window.__STORE['users/me/shows/zz1']; });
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
  // "Not mine, remove it" on the show's own page takes it out (it used to do nothing), and "Yes, keep it" keeps it.
  await p.evaluate(() => { const S = window.__STORE; for (const id of ['n1', 'n2']) S['users/me/shows/' + id] = { date: '2022-02-02', lineup: ['Page ' + id], venue: id, addedBy: 'fr2', linkId: id, addedAt: 1 }; window.__fireAll(); }); if (await p.$('#sheetRoot [data-close]')) await p.click('#sheetRoot [data-close]'); await p.waitForTimeout(300);
  for (const [id, b] of [['n1', 'data-famnot'], ['n2', 'data-famyes']]) { await p.evaluate(id => { const b = document.createElement('button'); b.setAttribute('data-open', id); document.body.appendChild(b); b.click(); b.remove(); }, id); await p.waitForSelector(`#sheetRoot .fampend [${b}]`); await p.click(`#sheetRoot .fampend [${b}]`); await p.waitForTimeout(400); if (await p.$('#sheetRoot [data-close]')) await p.click('#sheetRoot [data-close]'); await p.waitForTimeout(300); }
  assert.deepStrictEqual(await p.evaluate(() => ['n1', 'n2'].map(id => (window.__STORE['users/me/shows/' + id] || {}).familyOk)), [undefined, true]); assert.ok(!(await p.evaluate(() => 'users/me/shows/n1' in window.__STORE)), 'gone from your log'); await p.evaluate(() => { delete window.__STORE['users/me/shows/n2']; window.__fireAll(); });
  // Leaving: says what goes and what stays before you do, lets you go through them first, and changes nothing until the second tap.
  await p.evaluate(() => { const S = window.__STORE, c = (id, x) => { S['users/me/shows/' + id] = { date: '2023-0' + (Object.keys(S).length % 8 + 1) + '-11', lineup: ['Their ' + id], venue: 'Union Transfer', addedBy: 'fr2', linkId: id, addedAt: 1, rating: 0, photos: [], poster: null, miles: 3, ...x }; };
    c('q1'); c('q2', { songs: { a: ['b'] }, setlistUrl: 'https://s' }); c('q3', { rating: 4 }); c('q4', { familyOk: true }); c('q5'); window.__fireAll(); });
  await p.evaluate(() => { window.__fireAll(); }); if (await p.$('#sheetRoot [data-close]')) await p.click('#sheetRoot [data-close]'); await p.waitForTimeout(300);
  await p.click('#tab-crew'); await p.waitForTimeout(400); if (await p.$('[data-crewback]')) await p.click('[data-crewback]'); await p.click('[data-friend="fr2"]'); await p.waitForSelector('[data-famleave]');
  // They left while your change was on its way: the copy was taken out, and what you typed brings it back as yours.
  await p.evaluate(() => { const b = document.createElement('button'); b.setAttribute('data-open', 'q5'); document.body.appendChild(b); b.click(); b.remove(); }); await p.waitForSelector('#sheetRoot [data-editmode]'); await p.click('#sheetRoot [data-editmode]'); await p.waitForSelector('#f-notes', { state: 'attached' });
  await p.evaluate(() => { const n = document.querySelector('#f-notes'); n.closest('details') && (n.closest('details').open = true); n.value = 'Best night'; n.dispatchEvent(new Event('input', { bubbles: true })); window.__hold = new Promise(f => { window.__go = f; }); }); await p.click('#sheetRoot [data-save]'); await p.waitForTimeout(200);
  await p.evaluate(() => { delete window.__STORE['users/me/shows/q5']; window.__go(); window.__hold = null; }); await p.waitForTimeout(500); const q5 = await p.evaluate(() => window.__STORE['users/me/shows/q5']); assert.ok(q5 && q5.notes === 'Best night' && q5.ownEdit > 1 && q5.linkId === 'q5' && q5.lineup[0] === 'Their q5', 'back, whole, with the note: ' + JSON.stringify(q5));
  await p.evaluate(() => { delete window.__STORE['users/me/shows/q5']; window.__fireAll(); }); if (await p.$('#sheetRoot [data-close]')) await p.click('#sheetRoot [data-close]'); await p.waitForTimeout(300); await p.click('#tab-crew'); await p.waitForTimeout(400); if (!(await p.$('[data-famleave]'))) { await p.click('[data-friend="fr2"]'); await p.waitForSelector('[data-famleave]'); }
  assert.ok(!(await p.$('.famwhat')), 'nothing said until you tap'); await p.click('[data-famleave]'); await p.waitForSelector('.famwhat');
  const said = await p.textContent('.famwhat'); assert.match(said, /^2 shows from .+'s log that you never answered go out of yours\. Shows you kept, rated or added anything to stay\. Their log works the same way\./); await shot('family-leave');
  const st = () => p.evaluate(() => Object.entries(window.__STORE).find(([k]) => /^friendRequests\/.*fr2/.test(k))[1].family); assert.strictEqual(await st(), 'active', 'one tap changes nothing');
  await p.click('.famwhat [data-famreview]'); await p.waitForSelector('.famrev'); assert.strictEqual(await p.$$eval('.famrow', a => a.length), 3, 'the ones waiting for an answer'); await p.click('[data-fy="q1"]'); await p.waitForTimeout(300); await p.click('.famrev [data-mclose]'); await p.waitForTimeout(500);
  assert.match(await p.textContent('.famwhat'), /^1 show from .+ goes out of yours/, 'the count follows your answer');
  // Block and Remove say the same on the page (not in a message that's cut off), one first tap at a time.
  await p.click('[data-block="fr2"]'); await p.waitForTimeout(300); assert.match(await p.textContent('[data-blocknote="fr2"]'), /^1 show from .+ goes out of yours/); assert.match(await p.textContent('[data-block="fr2"]'), /^Tap again/); assert.strictEqual(await p.textContent('[data-famleave]'), 'Leave Crew Family'); await shot('family-block');
  await p.click('[data-unfriend]'); await p.waitForTimeout(300); assert.strictEqual(await p.$$eval('.famwhat', a => a.length), 1); assert.match(await p.textContent('[data-block="fr2"]'), /^Block/); assert.match(await p.textContent('[data-unfriend]'), /^Tap again/);
  await p.click('[data-famleave]'); await p.waitForTimeout(300); assert.strictEqual(await p.textContent('[data-unfriend]'), 'Remove from crew'); assert.strictEqual(await p.$$eval('.famwhat', a => a.length), 1);
  await p.click('[data-famleave]'); await p.waitForTimeout(400); assert.strictEqual(await st(), 'off'); assert.match(await p.textContent('#toastRoot'), /^You left Crew Family\. Taking 1 show out of your log…$/);
  assert.ok(await p.evaluate(() => ['q1', 'q2', 'q3', 'q4'].every(id => window.__STORE['users/me/shows/' + id])), 'the app itself deletes nothing: the server does');
  console.log('family ok');
});
