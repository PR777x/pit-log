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
    await add(); await p.click('#f-venue'); await p.keyboard.type('Basement'); await w(60); await p.fill('.lu-in', 'Test Band'); await p.click('#f-venue'); await p.keyboard.press('End');
    for (const how of ['back', 'close', 'esc']) { await go[how](); await w(250); assert.ok(await ask() && await form(), how); assert.ok(/isn't in your log yet/.test(await p.innerText('.leaveask'))); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); if (how === 'back') await shot('sf-' + W + '-leave');
      await p.click('[data-lvkeep]'); await w(150); assert.ok(!(await ask())); assert.strictEqual(await val('#f-venue'), 'Basement', how); assert.strictEqual(await val('.lu-in'), 'Test Band', how); }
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

  await step('going somewhere else from the form asks, and then goes there', async () => {
    await add(); await p.fill('.lu-in', 'Typed Band'); await p.click('[data-godisc="past"]'); await w(200); assert.ok(await ask()); await p.click('[data-lvkeep]'); assert.strictEqual(await val('.lu-in'), 'Typed Band'); await open('s2'); assert.ok(await ask(), 'another show'); await p.click('[data-lvgo]'); await w(400); assert.ok(!(await form()) && await has('#sheetRoot .sheet')); await go.close(); await w(200);
    await add(); await p.fill('.lu-in', 'Typed Band'); await p.click('[data-godisc="past"]'); await w(200); await p.click('[data-lvgo]'); await w(400); assert.strictEqual(await tab(), 'disc'); assert.ok(!(await form())); });

  await step('a tab opens at its top, and Shows finds a festival by name', async () => {
    await p.click('#tab-shows'); await w(300); await p.evaluate(() => window.scrollTo(0, 400)); await w(100); await p.click('#tab-stats'); await w(300); assert.ok(await p.evaluate(() => window.scrollY) < 5);
    await p.evaluate(() => { Object.assign(window.__STORE['users/me/shows/s2'], { fest: true, festName: 'Mudfield Weekender' }); window.__fireAll(); }); await p.click('#tab-shows'); await w(400); await p.fill('#q', 'mudfield'); await w(500); assert.deepStrictEqual(await p.$$eval('#view [data-open]', l => [...new Set(l.map(x => x.dataset.open))]), ['s2']); });
});
