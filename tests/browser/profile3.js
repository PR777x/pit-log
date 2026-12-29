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
});
