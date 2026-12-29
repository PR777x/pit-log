// Finding people without giving their name away, leaving Edit profile, names as typed, blocking, private stats, and buttons big enough at small text.
// Run: node profile3.js (VIEW=360x740 for a small phone).
process.env.VIEW = process.env.VIEW || '412x860'; process.env.EXTRA_INIT = require('path').join(__dirname, 'profile3-init.js');
const assert = require('assert'), W = process.env.VIEW.split('x')[0], sha = b => [...require('crypto').createHash('sha256').update(Buffer.from(b)).digest()];
require('./run.js')(async (p, shot) => {
  const w = ms => p.waitForTimeout(ms), step = async (n, f) => { await f(); console.log('  ✓ profile3 ' + W + ' ' + n); };
  const text = (s = '#view') => p.evaluate(s => (document.querySelector(s) || {}).innerText || '', s), has = async s => !!(await p.$(s)), mine = () => p.evaluate(() => window.__STORE['users/me']);
  const elsewhere = f => p.evaluate(s => { new Function('S', 'me', s)(window.__STORE, window.__STORE['users/me']); window.__fireAll(); }, f).then(() => w(400));
  const fits = async n => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), n + ': wider than the phone');
  const profile = async () => { await p.click('#acct'); await w(200); await p.click('#modalRoot [data-myprofile]'); await w(400); };
  // Hashing needs https in a browser, and the test page isn't: lend it Node's.
  await p.exposeFunction('__sha', b => sha(b)); await p.evaluate(() => Object.defineProperty(crypto, 'subtle', { configurable: true, value: { digest: async (_, b) => new Uint8Array(await window.__sha([...new Uint8Array(b)])).buffer } }));

  // 1. Search
  const find = async q => { if (!(await has('#sq'))) { await p.click('#searchBtn'); await w(200); } await p.click('[data-smode="people"]'); await p.fill('#sq', q); await w(700); return p.$$eval('#sres [data-sprof]', l => l.map(x => x.dataset.sprof).filter(u => /^q/.test(u))); };
  await step('a stranger’s last name is only found whole', async () => {
    for (const q of ['sam', 'Sam R', 'Sam R.', '  SAM   r. ', 'Sam Rivera', 'sam  rivera ', '@pitfan_one']) assert.deepStrictEqual(await find(q), ['q1'], q);
    for (const q of ['Sam Ri', 'sam river', 'rivera', 'Sam Riverra']) assert.deepStrictEqual(await find(q), [], q); assert.ok(/whole name/.test(await text())); await shot('p3-' + W + '-nobody'); });
  await step('one word, username only, an old card, and not at all', async () => {
    assert.deepStrictEqual(await find('Cher'), ['q2']); assert.deepStrictEqual(await find('zoe hidden'), []); assert.deepStrictEqual(await find('zoe'), []); assert.deepStrictEqual(await find('pitfan_three'), ['q3']);
    for (const q of ['olde', 'olde card', 'Olde Cardholder']) assert.deepStrictEqual(await find(q), ['q4'], 'old card: ' + q); assert.deepStrictEqual(await find('Kept Out'), []); assert.deepStrictEqual(await find('.'), []); assert.deepStrictEqual(await find('. .'), []); });

  // 2. Leaving Edit profile
  const back = async () => { await p.goBack({ waitUntil: 'commit' }).catch(() => {}); await w(250); }, ask = () => has('.leaveask'), form = () => has('#pf-name'), tab = () => p.evaluate(() => document.body.dataset.tab), edit = async () => { await p.click('[data-editprofile]'); await w(200); };
  const val = s => p.$eval(s, x => x.value), focus = () => p.evaluate(() => document.activeElement.id);
  await step('nothing changed: closes at once, and Back still goes where it did', async () => {
    await p.click('#navHome'); await w(300); await profile(); for (const how of ['back', 'esc', 'cancel', 'outside']) { await edit(); if (how === 'back') await back(); else if (how === 'esc') await p.keyboard.press('Escape'); else if (how === 'cancel') await p.click('[data-pcancel]'); else await p.mouse.click(4, 4); await w(250); assert.ok(!(await form()) && !(await ask()), how); assert.strictEqual(await tab(), 'me', how); }
    await back(); assert.strictEqual(await tab(), 'home', 'back to Home'); });
  await step('Back asks, Back again keeps what was typed', async () => {
    await profile(); await edit(); await p.click('#pf-bio'); await p.keyboard.type('Barricade'); await back(); assert.ok(await ask() && await form()); await fits('question'); await shot('p3-' + W + '-leave');
    await back(); assert.ok(!(await ask()) && await form()); assert.strictEqual(await val('#pf-bio'), 'Barricade'); assert.strictEqual(await focus(), 'pf-bio'); await p.keyboard.type(' life'); assert.strictEqual(await val('#pf-bio'), 'Barricade life', 'the cursor is where it was');
    for (let i = 0; i < 9; i++) { await back(); assert.ok(await form(), 'still there after Back ' + i); } if (!(await ask())) await back(); await p.click('[data-lvkeep]'); await w(200); assert.ok(!(await ask()) && await val('#pf-bio') === 'Barricade life' && await focus() === 'pf-bio');
    await back(); await p.click('[data-lvgo]'); await w(300); assert.ok(!(await form()) && !(await ask())); assert.strictEqual(await tab(), 'me'); assert.ok(!(await mine()).bio); await back(); assert.strictEqual(await tab(), 'home', 'one Back, one screen'); });
  await step('Escape, Cancel and a tap outside ask too', async () => {
    await profile(); await edit(); await p.selectOption('#pf-tagshow', 'handle'); await p.keyboard.press('Escape'); await w(150); assert.ok(await ask()); await p.keyboard.press('Escape'); await w(150); assert.ok(!(await ask()) && await form());
    await p.click('[data-pcancel]'); assert.ok(await ask()); await p.mouse.click(4, 4); await w(150); assert.ok(!(await ask()) && await form(), 'a tap beside the question keeps editing'); await p.mouse.click(4, 4); assert.ok(await ask()); await p.click('[data-lvgo]'); await w(250); assert.ok(!(await form()) && (await mine()).tagShow === undefined);
    await edit(); await p.fill('#pf-handle', 'newhandle'); await p.click('[data-pcancel]'); assert.ok(await ask(), 'username'); await p.click('[data-lvkeep]'); await p.fill('#pf-handle', 'patpit'); await p.fill('#pf-bio', '  '); await p.click('[data-pcancel]'); await w(150); assert.ok(!(await form()), 'put back as it was: nothing to ask'); });
  const pic = async () => { await p.setInputFiles('#avatarFile', require('path').join(__dirname, '../../brand/emblem-256.webp')); await p.waitForSelector('.cropmodal [data-cok]'); }, gone = () => p.evaluate(() => window.__deleted || []);
  await step('a picture that was picked, or is still uploading, isn’t lost', async () => {
    await edit(); await pic(); await back(); assert.ok(!(await has('.cropmodal')) && await form() && !(await ask()), 'Back closes the picture frame only');
    await p.evaluate(() => { window.__upload = new Promise(r => { window.__uploaded = r; }); }); await pic(); await p.click('[data-cok]'); await w(300); assert.ok(/Uploading/.test(await text('#modalRoot')) && await p.$eval('[data-psave]', b => b.disabled));
    await p.click('#pf-venue'); await p.keyboard.type('Reverb'); await back(); assert.ok(/still uploading/.test(await text('.leaveask'))); await p.evaluate(() => window.__uploaded()); await w(300); assert.ok(await ask() && await val('#pf-venue') === 'Reverb', 'typed while it uploaded'); assert.ok(!/uploading/i.test(await text('#modalRoot')));
    await p.click('[data-lvkeep]'); assert.ok(/img\.test/.test(await p.getAttribute('.avedit img', 'src'))); await p.click('[data-pcancel]'); await p.click('[data-lvgo]'); await w(300); assert.strictEqual((await gone()).filter(x => /avatar-/.test(x)).length, 1, 'the unsaved picture is removed'); assert.ok(!(await mine()).photoURL);
    // Left while it was uploading: it's removed once it lands, and nothing pops up.
    await edit(); await p.evaluate(() => { window.__upload = new Promise(r => { window.__uploaded = r; }); }); await pic(); await p.click('[data-cok]'); await w(300); await p.click('[data-pcancel]'); await p.click('[data-lvgo]'); await w(100); await p.evaluate(() => window.__uploaded()); await w(300); assert.strictEqual((await gone()).filter(x => /avatar-/.test(x)).length, 2); assert.ok(!(await form()) && !(await mine()).photoURL); });
  await step('a save on its way isn’t cut off', async () => {
    await edit(); await p.fill('#pf-bio', 'Saved bio'); await p.evaluate(() => { window.__hold = new Promise(r => { window.__go = r; }); }); await p.click('[data-psave]'); await w(100); await back(); assert.ok(await form() && !(await ask()) && /Still saving/.test(await text('#toastRoot'))); await p.click('[data-psave]', { force: true }).catch(() => {});
    await p.evaluate(() => { window.__go(); window.__hold = null; }); await w(400); assert.ok(!(await form())); assert.strictEqual((await mine()).bio, 'Saved bio'); assert.strictEqual(await tab(), 'me'); await back(); assert.strictEqual(await tab(), 'home'); });
});
