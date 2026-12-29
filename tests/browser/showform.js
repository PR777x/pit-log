// Leaving a show you're typing in: Back, the ‹ Back button, Cancel and Escape ask first, on a new show and on an edit.
// Run: node showform.js (VIEW=360x740 for a small phone). Sample data: profile2-init.js.
process.env.VIEW = process.env.VIEW || '412x860'; process.env.EXTRA_INIT = require('path').join(__dirname, 'profile2-init.js');
const assert = require('assert'), W = process.env.VIEW.split('x')[0];
require('./run.js')(async (p, shot) => {
  const w = ms => p.waitForTimeout(ms), step = async (n, f) => { await f(); console.log('  ✓ showform ' + W + ' ' + n); }, has = async s => !!(await p.$(s)), val = s => p.$eval(s, x => x.value), tab = () => p.evaluate(() => document.body.dataset.tab);
  const back = async () => { await p.goBack({ waitUntil: 'commit' }).catch(() => {}); await w(250); }, ask = () => has('.leaveask'), form = () => has('#f-date'), store = k => p.evaluate(k => window.__STORE[k], k), mine = () => p.evaluate(() => Object.keys(window.__STORE).filter(k => /^users\/me\/shows\//.test(k)).length);
  const press = async t => { await p.evaluate(t => { const b = document.createElement('button'); b.setAttribute(...t); document.body.appendChild(b); b.click(); b.remove(); }, t); await w(400); }, open = id => press(['data-open', id]), add = async () => { await p.click('#addBtn'); await w(300); assert.ok(await form()); };
  const go = { back, close: () => p.click('#sheetRoot [data-close]'), esc: () => p.keyboard.press('Escape'), cancel: () => p.click('#sheetRoot [data-viewmode]') };
  const n0 = await mine();
  await p.click('#tab-shows'); await w(400);

  await step('nothing typed: closes at once, one Back is one screen', async () => {
    for (const how of ['back', 'close', 'esc']) { await add(); await go[how](); await w(250); assert.ok(!(await form()) && !(await ask()), how); assert.strictEqual(await tab(), 'shows', how); }
    for (const how of ['back', 'close', 'esc', 'cancel']) { await open('s1'); await p.click('#sheetRoot [data-editmode]'); await w(300); assert.ok(await form()); await go[how](); await w(250); assert.ok(!(await form()) && !(await ask()), 'edit ' + how); if (await has('#sheetRoot .sheet')) await go.close(); await w(250); assert.strictEqual(await tab(), 'shows', 'edit ' + how); }
    await back(); assert.notStrictEqual(await tab(), 'shows', 'and Back still leaves the tab'); await p.click('#tab-shows'); await w(300); });

  await step('a new show: every way out asks, and what you typed stays', async () => {
    await add(); await p.click('#f-venue'); await p.keyboard.type('Basement'); await w(60); await p.fill('.lu-in', 'Test Band'); await p.click('.lu-in'); await p.keyboard.press('End');
    for (const how of ['back', 'close', 'esc']) { await go[how](); await w(250); assert.ok(await ask() && await form(), how); assert.ok(/isn't in your log yet/.test(await p.innerText('.leaveask'))); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); if (how === 'back') await shot('sf-' + W + '-leave');
      await p.click('[data-lvkeep]'); await w(150); assert.ok(!(await ask())); assert.strictEqual(await val('#f-venue'), 'Basement', how); assert.strictEqual(await val('.lu-in'), 'Test Band', how); assert.ok(await p.evaluate(() => document.activeElement === document.querySelector('.lu-in')), 'back in the band row, ' + how); }
    await p.click('#f-venue'); await p.keyboard.press('End'); await back(); await back(); assert.ok(!(await ask()) && await form(), 'Back on the question goes back to the form'); await p.keyboard.type(' East'); assert.strictEqual(await val('#f-venue'), 'Basement East', 'the cursor is where it was');
    for (let i = 0; i < 9; i++) { await back(); assert.ok(await form(), 'still there after Back ' + i); } if (!(await ask())) await back();
    await p.keyboard.press('Tab'); await p.keyboard.press('Tab'); await p.keyboard.press('Tab'); assert.ok(await p.evaluate(() => !!document.activeElement.closest('.leaveask')), 'Tab stays on the question');
    await p.click('[data-lvgo]'); await w(300); assert.ok(!(await form()) && !(await ask())); assert.strictEqual(await tab(), 'shows'); assert.strictEqual(await mine(), n0); assert.ok(await p.evaluate(() => !document.querySelector('#sheetRoot').inert && !document.querySelector('#modalRoot').inert));
    await add(); assert.strictEqual(await val('#f-venue'), '', 'a new one starts empty'); await back(); assert.ok(!(await form())); await back(); assert.notStrictEqual(await tab(), 'shows', 'one Back, one screen'); await p.click('#tab-shows'); await w(300); });

  await step('an edit: ratings and folded parts count too, typing it back doesn’t', async () => {
    await open('s1'); await p.click('#sheetRoot [data-editmode]'); await w(300); const was = JSON.stringify(await store('users/me/shows/s1')), v0 = await val('#f-venue');
    await p.fill('#f-venue', v0 + 'x'); await go.cancel(); await w(100); assert.ok(await ask()); await p.click('[data-lvkeep]'); await p.fill('#f-venue', v0); await go.cancel(); await w(200); assert.ok(!(await ask()) && !(await form()), 'back as it was: no question');
    await p.click('#sheetRoot [data-editmode]'); await w(300); await p.evaluate(() => document.querySelectorAll('#sheetRoot details').forEach(x => { x.open = true; })); await p.fill('#f-notes', 'Lost a shoe'); await go.cancel(); await w(100); assert.ok(await ask() && /changes to this show/.test(await p.innerText('.leaveask'))); await p.click('[data-lvgo]'); await w(300); assert.ok(!(await form()) && await has('#sheetRoot .sheet'), 'Cancel goes to the show itself');
    await p.click('#sheetRoot [data-editmode]'); await w(300); await p.click('#sheetRoot [data-rate="' + ((await store('users/me/shows/s1')).rating === 2 ? 4 : 2) + '"]'); await w(100); await back(); assert.ok(await ask(), 'a rating'); await p.click('[data-lvgo]'); await w(300); assert.ok(!(await has('#sheetRoot .sheet')));
    assert.strictEqual(JSON.stringify(await store('users/me/shows/s1')), was, 'nothing was written'); });

  await step('saving doesn’t ask, and Back works after it', async () => {
    await open('s1'); await p.click('#sheetRoot [data-editmode]'); await w(300); await p.evaluate(() => document.querySelectorAll('#sheetRoot details').forEach(x => { x.open = true; })); await p.fill('#f-notes', 'Kept'); await p.click('#sheetRoot [data-save]'); await w(500); assert.ok(!(await ask()) && !(await form())); assert.strictEqual((await store('users/me/shows/s1')).notes, 'Kept');
    if (await has('#modalRoot .modal')) await back(); if (await has('#sheetRoot .sheet')) await back(); assert.ok(!(await has('#sheetRoot .sheet')) && !(await ask())); assert.strictEqual(await tab(), 'shows');
    await add(); await p.fill('.lu-in', 'Saved Band'); await p.click('#sheetRoot [data-save]'); await w(600); assert.ok(!(await ask()) && !(await form())); assert.strictEqual(await mine(), n0 + 1); if (await has('#modalRoot .modal')) await back(); await back(); assert.strictEqual(await tab(), 'shows'); });

  const S1 = 'users/me/shows/s1', edit = async id => { await open(id); await p.click('#sheetRoot [data-editmode]'); await w(300); await p.evaluate(() => document.querySelectorAll('#sheetRoot details').forEach(x => { x.open = true; })); }, there = (id, f) => p.evaluate(([id, f]) => { new Function('s', f)(window.__STORE['users/me/shows/' + id]); window.__fireAll(); }, [id, f]).then(() => w(300)), saveIt = async () => { await p.click('#sheetRoot [data-save]'); await w(500); }, shut = async () => { if (await has('#modalRoot .modal')) await back(); if (await has('#sheetRoot .sheet')) await go.close(); await w(200); };
  await step('the same show on two phones: both changes stay', async () => {
    const bill = (await store(S1)).lineup; await edit('s1'); await there('s1', "s.lineup = s.lineup.concat('Late Opener'); s.tour = 'Other Phone Tour'; s.rating = 3; s.bandRatings = { 'Late Opener': 5 }; s.wentWith = (s.wentWith || []).concat('Typed There')"); const other = JSON.stringify(await store(S1));
    await saveIt(); assert.strictEqual(JSON.stringify(await store(S1)), other, 'nothing changed here, so nothing is written'); await shut();
    await edit('s1'); await there('s1', "s.lineup = s.lineup.filter(b => b !== 'Late Opener').concat('Second Opener'); s.city = 'Elsewhere, PA'; s.bandRatings = { 'Second Opener': 4 }"); await p.click('#sheetRoot [data-addband]'); await w(150); const rows = await p.$$('.lu-in'); await rows[rows.length - 1].fill('Typed Here'); await p.fill('#f-notes', 'From this phone'); await saveIt();
    const x = await store(S1); assert.deepStrictEqual(x.lineup, [...bill, 'Typed Here', 'Second Opener']); assert.strictEqual(x.tour, 'Other Phone Tour'); assert.strictEqual(x.city, 'Elsewhere, PA'); assert.strictEqual(x.notes, 'From this phone'); assert.strictEqual(x.rating, 3); assert.deepStrictEqual(x.bandRatings, { 'Second Opener': 4 }); assert.ok(x.wentWith.includes('Typed There')); assert.ok(/Second Opener/.test(await p.innerText('#sheetRoot')), 'and the show on screen has both'); await shut();
    await edit('s1'); await there('s1', "s.notes = 'Theirs'"); await p.fill('#f-notes', 'Mine'); await p.click('#sheetRoot [data-save]'); await w(200); assert.ok(/changed somewhere else too/.test(await p.innerText('#toastRoot'))); assert.strictEqual((await store(S1)).notes, 'Mine'); await w(300); await shut();
    await edit('s1'); const date = (await store(S1)).date; await there('s1', "s.cancelled = { status: 'cancelled' }"); await p.fill('#f-date', await p.evaluate(() => window.__d(-3))); await saveIt(); assert.strictEqual((await store(S1)).cancelled, null, 'moved to a new date: on again'); await shut(); await there('s1', `s.date = '${date}'`); });

  await step('a slow save: Save works again, and the question too', async () => {
    const hold = () => p.evaluate(() => { window.__hold = new Promise(r => { window.__go = r; }); }), let_ = async () => { await p.evaluate(() => { window.__go(); window.__hold = null; }); await w(400); };
    await edit('s1'); await p.fill('#f-notes', 'one'); await hold(); await p.click('#sheetRoot [data-save]'); await w(100); assert.ok(await p.isDisabled('#sheetRoot [data-save]')); await go.cancel(); await w(200); await let_(); assert.strictEqual((await store(S1)).notes, 'one');
    if (await has('#modalRoot .modal')) await back(); await shut(); await edit('s1'); assert.ok(!(await p.isDisabled('#sheetRoot [data-save]')), 'Save is on'); await p.fill('#f-notes', 'two'); await go.close(); await w(150); assert.ok(await ask(), 'and it asks'); await p.click('[data-lvgo]'); await w(300); });

  await step('a past show added while another is being edited leaves that one alone', async () => {
    await p.click('#tab-disc'); await w(400); await p.click('[data-dview="past"]'); await p.fill('#pq', 'Polaris'); await p.click('#pastForm [type=submit]'); await p.waitForSelector('#pres .tourcard'); await p.evaluate(() => { const b = document.querySelector('#pres [data-ptoggle]'); if (b && !document.querySelector('#pres [data-padd]')) b.click(); }); await w(300); const at = await p.$eval('#pres [data-padd]', x => x.dataset.padd);
    await edit('s1'); await p.fill('#f-notes', 'keep me'); const songs = JSON.stringify((await store(S1)).songs || null); await press(['data-padd', at]); await p.waitForSelector('.leaveask', { timeout: 9000 }); await p.click('[data-lvkeep]'); await saveIt(); const x = await store(S1); assert.strictEqual(x.notes, 'keep me'); assert.strictEqual(JSON.stringify(x.songs || null), songs, 'its own setlist'); await shut();
    await press(['data-padd', at]); await p.waitForSelector('#f-date', { timeout: 9000 }); assert.strictEqual(await val('.lu-in') !== '', true); await go.close(); await w(200); assert.ok(!(await ask()), 'filled in for you is not typed'); await p.click('#tab-shows'); await w(300); });

  await step('going somewhere else from the form asks, and then goes there', async () => {
    await add(); await p.fill('.lu-in', 'Typed Band'); await p.click('[data-godisc="past"]'); await w(200); assert.ok(await ask()); await p.click('[data-lvkeep]'); assert.strictEqual(await val('.lu-in'), 'Typed Band'); await open('s2'); assert.ok(await ask(), 'another show'); await p.click('[data-lvgo]'); await w(400); assert.ok(!(await form()) && await has('#sheetRoot .sheet')); await go.close(); await w(200);
    await add(); await p.fill('.lu-in', 'Typed Band'); await p.click('[data-godisc="past"]'); await w(200); await p.click('[data-lvgo]'); await w(400); assert.strictEqual(await tab(), 'disc'); assert.ok(!(await form())); });

  await step('a tab opens at its top, and Shows finds a festival by name', async () => {
    await p.click('#tab-shows'); await w(300); await p.evaluate(() => window.scrollTo(0, 400)); await w(100); await p.click('#tab-stats'); await w(300); assert.ok(await p.evaluate(() => window.scrollY) < 5);
    await p.evaluate(() => { Object.assign(window.__STORE['users/me/shows/s2'], { fest: true, festName: 'Mudfield Weekender' }); window.__fireAll(); }); await p.click('#tab-shows'); await w(400); await p.fill('#q', 'mudfield'); await w(500); assert.deepStrictEqual(await p.$$eval('#view [data-open]', l => [...new Set(l.map(x => x.dataset.open))]), ['s2']); });
});
