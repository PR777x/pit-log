// Where the app gets a crew mate from: the card the server keeps for the crew (users/{uid}/meta/crewCard), or the account record while
// there's no card or the rules don't know it yet. Same screens and the same privacy either way, and nothing private while it loads.
process.env.EXTRA_INIT = require('path').join(__dirname, 'crewcard-init.js');
const assert = require('assert'), run = require('./run.js');
const open = async (name, nocard, init, body) => { process.env.NOCARD = nocard; process.env.CARD_INIT = init || '';
  await run(async (p, shot) => { const w = ms => p.waitForTimeout(ms);
    const t = { p, w, shot, text: () => p.evaluate(() => document.querySelector('#view').innerText), on: k => p.evaluate(k => window.__ON[k] || 0, k), read: k => p.evaluate(k => window.__READ.has(k), k),
      change: (f, ms = 450) => p.evaluate(s => { new Function('S', s)(window.__STORE); window.__fireAll(); }, f).then(() => w(ms)),
      list: async () => { await p.click('#tab-crew'); await w(250); const b = await p.$('[data-crewback]'); if (b) { await b.click(); await w(200); } return t.text(); },
      friend: async u => { await t.list(); await p.click(`[data-friend="${u}"]`); await w(450); return t.text(); },
      // Redraws of what's on the screen while f runs.
      drawn: async f => { await p.evaluate(() => { window.__N = 0; window.__MO = new MutationObserver(l => { window.__N += l.length; }); window.__MO.observe(document.querySelector('#view'), { childList: true, subtree: true, attributes: true, characterData: true }); }); await f(); return p.evaluate(() => { window.__MO.disconnect(); return window.__N; }); } };
    await body(t); console.log('  ✓ crew card: ' + name); }); if (process.exitCode) process.exit(1); };
const CARD = 'users/cc1/meta/crewCard', REC = 'users/cc1', numbers = /BANDS SEEN|GOING SINCE/i;
// What a crew mate looks like, whichever way they came in: their own name, everything on their profile, and their privacy choices, live.
const same = async t => { let x = await t.list(); assert.ok(/Remy Vance/.test(x) && !/Old Remy/.test(x), 'their name as it is now'); assert.ok(/Keeps their stats private/.test(x));
  x = await t.friend('cc1'); assert.ok(/Doom and coffee/.test(x) && /Mare/.test(x) && /Ohm/.test(x) && /The Hall/.test(x) && /keeps their stats private/.test(x) && !numbers.test(x), x.slice(0, 300)); assert.ok(await t.p.$('.pcover[style*="cover.jpg"]') && await t.p.$('img.av[src*="remy.jpg"]')); assert.ok(!(await t.p.$('#view .skulls')), 'ratings are private');
  await t.change("S['users/cc1'].settings = { ratings: 'private' }"); assert.ok(numbers.test(await t.text()), 'stats opened up'); await t.change("S['users/cc1'].settings = { stats: 'family' }"); x = await t.text(); assert.ok(!numbers.test(x) && /keeps their stats private/.test(x), 'and closed again, while you look');
  await t.change("S['users/cc1'].bio = 'Sludge now'"); assert.ok(/Sludge now/.test(await t.text())); await t.change("Object.assign(S['users/cc1'], { bio: 'Doom and coffee', settings: { stats: 'private', ratings: 'private' } })");
  await t.p.click('#navHome'); await t.w(400); await t.p.click('#tab-crew'); await t.w(200); assert.ok(!/OWNER-ONLY/.test(await t.p.content())); };
(async () => {
  await open('there from the start: the account record is never read', '', '', async t => { await same(t); assert.ok(!(await t.read(REC)) && !(await t.read('users/cc2')) && await t.on(CARD) === 1);
    assert.ok(!(await t.p.evaluate(() => JSON.stringify(window.__crewCard(window.__STORE['users/cc1'])))).includes('OWNER-ONLY'));
    // Something only its owner sees changes: nothing happens on a crew mate's phone.
    await t.friend('cc1'); assert.strictEqual(await t.drawn(() => t.change("S['users/cc1'].bucket = ['Another']; S['users/cc1'].seenBuild = 200", 700)), 0);
    // Removed from the crew: it stops listening.
    await t.change("delete S['friendRequests/cc1_me']"); assert.strictEqual(await t.on(CARD), 0); });
  await open('not made yet: the account record, and over to the card when it turns up', '1', '', async t => { await same(t); assert.deepStrictEqual([await t.on(CARD), await t.on(REC)], [1, 1]);
    await t.friend('cc1'); assert.strictEqual(await t.drawn(() => t.change('window.__NOCARD = false', 900)), 0, 'the same person: nothing is redrawn'); assert.deepStrictEqual([await t.on(CARD), await t.on(REC)], [1, 0], 'the record is let go'); await same(t);
    // From here on it goes by the card alone; if cards are taken away again, by the record.
    await t.change("S['users/cc1/meta/crewCard'] = { name: 'Remy Vance', handle: 'remyv', bio: 'From the card', settings: { stats: 'private' } }"); assert.ok(/From the card/.test(await t.friend('cc1'))); await t.change("delete S['users/cc1/meta/crewCard']; window.__NOCARD = true"); assert.ok(/Doom and coffee/.test(await t.text()) && await t.on(REC) === 1); });
  await open('refused by older rules: the account record, no error', 'refused', '', async t => { await same(t); assert.strictEqual(await t.on(REC), 1); assert.ok(!(await t.p.evaluate(() => Object.keys(window.__STORE).some(k => k.startsWith('errors/')))), 'nothing to report'); });
  await open('slow, with a copy from before on the phone: that copy, right away', '', 'window.__WAIT = /crewCard/; window.__CACHED = /^users\\/[^/]+$/;', async t => { let x = await t.list(); assert.ok(/Remy Vance/.test(x) && !/Old Remy/.test(x) && /Keeps their stats private/.test(x), x.slice(0, 400)); assert.ok(await t.p.$('img.av[src*="remy.jpg"]')); assert.strictEqual(await t.on(REC), 0);
    await t.friend('cc1'); assert.strictEqual(await t.drawn(() => t.change('window.__WAIT = null', 900)), 0); await same(t); });
  await open('slow, nothing on the phone: no numbers until their settings are known', '', 'window.__WAIT = /crewCard/;', async t => { let x = await t.list(); assert.ok(/Old Remy/.test(x) && /Loading/.test(x) && !/3 shows/.test(x), 'the name on the request'); x = await t.friend('cc1'); assert.ok(!numbers.test(x), 'not shown as if they were public'); await t.p.click('#navHome'); await t.w(300);
    await t.change('window.__WAIT = null', 700); await same(t); });
  await open('record closed before the card was made: no numbers, and right again when it comes', '1', 'window.__REFUSE = /^users\\/cc\\d$/;', async t => { let x = await t.list(); assert.ok(/Old Remy/.test(x) && !/3 shows/.test(x)); await t.change('window.__NOCARD = false', 700); await same(t); assert.strictEqual(await t.on(REC), 0); });
})();
