// Extra tickets, show chat, cancelled shows, shows outside Ticketmaster, reporting one comment, and the first-shows flow.
process.env.EXTRA_INIT = process.env.EXTRA_INIT || require('path').join(__dirname, 'nights-init.js');
const assert = require('assert');
require('./run.js')(async (p, shot) => {
  const has = s => p.evaluate(x => !!document.querySelector(x), s), get = k => p.evaluate(x => window.__STORE[x], k), w = ms => p.waitForTimeout(ms);
  const fits = async n => assert.ok(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), n + ' fits the phone');
  const back = async () => { if (await has('#sheetRoot [data-close]')) await p.click('#sheetRoot [data-close]'); await w(300); };
  await w(1500);
  // Home: spare ticket and chat are up top; the feed says what happened.
  assert.ok(/has 1 extra ticket/.test(await p.textContent('.exhome')) && /GA floor/.test(await p.textContent('.exhome'))); assert.ok(await has('.chathome .chatrow.unread'), 'unread chat'); await shot('nights-home'); await fits('home');
  const feed = await p.textContent('.feed'); assert.ok(/has 1 extra ticket for/.test(feed) && /had a show cancelled/.test(feed), 'feed events'); assert.ok(!/is going to[^·]*·[^C]*Cancelled Band/.test(feed));
  // Ask for it, change your mind, ask again.
  await p.click('.excard'); await p.waitForSelector('#extrabox [data-exask]'); await p.click('[data-exask]'); await w(400); assert.ok(await get('ticketAsks/fr1__ex1/u/me'), 'ask saved'); assert.ok(await has('[data-exunask]')); await shot('nights-extra-theirs');
  await p.click('[data-exunask]'); await w(300); assert.ok(!(await get('ticketAsks/fr1__ex1/u/me')) && await has('[data-exask]'));
  // Report one comment.
  await p.waitForSelector('[data-crep]'); await p.click('[data-crep]'); await p.waitForSelector('#modalRoot .repq'); await p.click('[data-rgo]'); await w(400);
  assert.ok(await p.evaluate(() => Object.entries(window.__STORE).some(([k, v]) => k.startsWith('reports/') && v.path === 'showComments/fr1__ex1/c/k1' && v.target === 'fr1')), 'report points at the comment'); await back();
  // Offer your own.
  await p.click('#tab-shows'); await w(400); await p.evaluate(() => document.querySelector('[data-lyear="all"]')?.click()); await w(300);
  assert.ok(await p.evaluate(() => /Cancelled/.test(document.querySelector('[data-open="mine2"]').textContent) && !/Upcoming/.test(document.querySelector('[data-open="mine2"]').textContent)), 'cancelled chip');
  await p.click('[data-open="mine1"]'); await p.waitForSelector('[data-exnew]'); await p.click('[data-exnew]'); await p.click('[data-exn="1"]'); await p.fill('#exNote', 'Section 104'); await shot('nights-extra-modal'); await p.click('[data-exgo]'); await w(400);
  let ex = (await get('users/me/shows/mine1')).extra; assert.ok(ex.n === 2 && ex.note === 'Section 104' && ex.at && !ex.to.length); assert.ok(/offering 2 extra tickets/.test(await p.textContent('#extrabox')));
  await p.evaluate(() => { window.__STORE['ticketAsks/me__mine1/u/fr1'] = { uid: 'fr1', handle: 'dana', name: 'Dana' }; }); await back(); await p.click('[data-open="mine1"]'); await w(200);
  await p.evaluate(() => { document.querySelector('#extrabox'); }); if (!(await has('[data-exgive]'))) { await p.reload(); await w(2500); await p.evaluate(() => { window.__STORE['users/me/shows/mine1'].extra = { n: 2, note: 'Section 104', at: Date.now(), to: [] }; window.__STORE['ticketAsks/me__mine1/u/fr1'] = { uid: 'fr1', handle: 'dana', name: 'Dana' }; window.__fireAll(); }); await w(500); await back(); await p.click('#tab-shows'); await w(300); await p.evaluate(() => document.querySelector('[data-lyear="all"]')?.click()); await w(300); await p.click('[data-open="mine1"]'); }
  await p.waitForSelector('[data-exgive="fr1"]'); await shot('nights-extra-mine'); await p.click('[data-exgive="fr1"]'); await w(400); ex = (await get('users/me/shows/mine1')).extra; assert.ok(ex.n === 1 && ex.to[0] === 'fr1', 'given');
  // Chat from the show page: opened, then who's coming.
  await p.click('[data-chatopen="mine1"]'); await p.waitForSelector('#chform'); await p.waitForSelector('#modalRoot .wlist', { timeout: 6000 }); await shot('nights-chat-people'); await p.click('[data-cpx]'); await w(200);
  await p.fill('#chin', 'Meet at 6'); await p.click('#chform [type=submit]'); await w(400); assert.ok(await p.evaluate(() => Object.entries(window.__STORE).some(([k, v]) => k.startsWith('chats/cNew/m/') && v.text === 'Meet at 6' && v.uid === 'me'))); assert.ok(/Meet at 6/.test(await p.textContent('.chm.me')));
  await p.click('[data-chpin]'); await p.fill('#chpinT', 'Bar across the street at 5'); await p.click('[data-pingo]'); await w(400); assert.ok(/Bar across/.test(await p.textContent('.chpin.on'))); await shot('nights-chat'); await fits('chat');
  // The other chat: links work, markup doesn't, reading clears the badge, reporting and muting.
  await p.click('#bellBtn'); await w(400); assert.ok(/replied on their show/.test(await p.textContent('.actlist'))); await shot('nights-inbox'); await p.click('[data-chatgo="c1"]'); await p.waitForSelector('.chm .chb a');
  assert.strictEqual(await p.getAttribute('.chm .chb a', 'href'), 'https://example.org/x?a=1&b=2'); assert.ok(!(await has('.chb img')), 'no markup from messages'); assert.ok(/@zed_pit/.test(await p.textContent('.chn'))); assert.ok(/@dana added you/.test(await p.textContent('.chsys')));
  await w(300); assert.ok(((await get('users/me/prefs/chat')) || {}).seen.c1, 'marked read'); await p.click('.chb', { position: { x: 5, y: 5 } }); await p.waitForSelector('[data-chrep]'); await p.click('[data-chrep]'); await p.waitForSelector('#modalRoot .repq'); await p.click('[data-mclose]');
  await p.click('[data-chmute]'); await w(200); assert.strictEqual((await get('users/me/prefs/chat')).mute.c1, true);
  await p.click('[data-chpeople]'); await p.click('[data-chleave]'); await p.click('[data-chleave]'); await w(500); assert.ok(!(await has('#chform')) && !(await has('[data-chatgo="c1"]')), 'left');
  // Cancelled: on the page, still on, marked by hand.
  await p.click('#tab-shows'); await w(400); await p.click('[data-open="mine2"]'); await p.waitForSelector('.offbox'); assert.ok(!(await has('[data-chatopen]'))); await shot('nights-cancelled'); await p.click('[data-offkeep]'); await w(400); const m2 = await get('users/me/shows/mine2'); assert.ok(!m2.cancelled && m2.stillOn === 'cancelled'); await back();
  await p.click('[data-open="mine3"]'); await p.click('[data-offmark]'); await p.click('[data-offmark]'); await w(400); assert.strictEqual((await get('users/me/shows/mine3')).cancelled.src, 'me'); await back();
  const to = (await get('users/me/shows/mine4')).cancelled.to; await p.click('[data-open="mine4"]'); await p.waitForSelector('[data-offmove]'); await shot('nights-moved'); await p.click('[data-offmove]'); await w(400); const m4 = await get('users/me/shows/mine4'); assert.ok(m4.date === to && !m4.cancelled, 'moved to the new date'); await back();
  // Discover: a crew show Ticketmaster doesn't list.
  await p.click('#tab-disc'); await w(900); await p.evaluate(() => document.querySelector('[data-dmode="all"]').click()); await w(400); await p.fill('#dq', 'Basement'); await w(500); const dt = await p.textContent('#dres'); assert.ok(/Basement Band/.test(dt) && /Not on Ticketmaster\. From @/.test(dt), dt.slice(0, 200)); await shot('nights-discover'); await fits('discover');
  await p.click('#dres [data-dadd]'); await p.waitForSelector('#f-ticketUrl'); assert.strictEqual(await p.inputValue('#f-ticketUrl'), 'https://example.org/show'); await p.fill('#f-ticketUrl', 'javascript:alert(1)'); await p.click('[data-save]'); await w(600);
  assert.ok(await p.evaluate(() => Object.entries(window.__STORE).some(([k, v]) => k.startsWith('users/me/shows/') && (v.lineup || [])[0] === 'Basement Band' && v.ticketUrl === '')), 'only web links are kept'); await back();
  // A new crew member: typed names, most likely first; linking tags every show with one alert's worth of data; asked once.
  await p.click('#navHome'); await w(300); await p.evaluate(() => { const S = window.__STORE, mk = (id, date, ww) => { S['users/me/shows/' + id] = { date, lineup: ['Name Band ' + id], venue: 'TLA', city: 'Philadelphia, PA', wentWith: ww, photos: [], merch: [], rating: 3 }; };
    mk('n1', '2024-01-01', ['Bob', 'Zelda']); mk('n2', '2024-02-01', ['bob']); mk('n3', '2024-03-01', ['Zelda']); mk('n4', '2024-04-01', ['Zelda', 'Robbie']); S['users/newbie'] = { name: 'Robert Quill', handle: 'rquill', settings: {} }; S['friendRequests/me_newbie'] = { from: 'me', to: 'newbie', status: 'accepted', acceptedAt: new Date(), toName: 'Robert Quill', toHandle: 'rquill' }; window.__fireAll(); });
  await p.waitForSelector('.namebox', { timeout: 9000 }); await shot('nights-names'); const nm = await p.evaluate(() => [...document.querySelectorAll('.nmlist input')].map(i => i.value + (i.checked ? '*' : ''))); assert.ok(/^bob\*$/i.test(nm[0]) && nm[1] === 'Robbie' && nm.indexOf('Zelda') > 1, 'order: ' + nm);
  await p.check('.nmlist input[value="Robbie"]'); await p.click('[data-nmgo]'); await w(600); assert.ok(await p.evaluate(() => { const g = i => window.__STORE['users/me/shows/' + i]; return ['n1', 'n2', 'n4'].every(i => g(i).taggedUids[0] === 'newbie' && g(i).tagBulk.n === 3) && !g('n3').taggedUids && g('n4').tagBulk.lead && !g('n1').tagBulk.lead; }), 'tagged');
  assert.ok(((await get('users/me/prefs/names')) || {}).asked.newbie, 'asked once'); await p.click('[data-undo]'); await w(500); assert.strictEqual((await get('users/me/shows/n1')).taggedUids.length, 0, 'undo');
  // Looking back from Settings: likely matches first, one person after another.
  await p.evaluate(() => { const S = window.__STORE; S['users/me/shows/n5'] = { date: '2024-05-01', lineup: ['Band 5'], venue: 'TLA', city: 'Philadelphia, PA', wentWith: ['Dayna'], photos: [], merch: [], rating: 3 }; window.__fireAll(); const b = document.createElement('button'); b.dataset.setsec = 'crewnames'; b.id = 'tmpset'; document.body.appendChild(b); S.__x = 1; delete S.__x; });
  await p.click('#acct'); await w(300); await p.evaluate(() => { const b = document.querySelector('[data-settings]') || document.querySelector('[data-msettings]'); if (b) b.click(); }); await w(300); await p.evaluate(() => { (document.querySelector('.setmenu [data-setsec="crewnames"]')).click(); document.querySelector('#tmpset').remove(); }); await w(400);
  const cn = await p.textContent('.setscreen'); assert.ok(/Go through 2 likely matches/.test(cn) && /Maybe “Dayna”/.test(cn) && /Not matched yet:.*Zelda \(3\)/.test(cn), cn.slice(0, 400)); await shot('nights-crewnames'); await fits('crew names');
  await p.click('[data-nmall]'); await p.waitForSelector('.namebox [data-nmstop]'); const first = await p.textContent('.namebox h3'); await p.click('[data-nmgo]'); await p.waitForFunction(t => { const h = document.querySelector('.namebox h3'); return h && h.textContent !== t; }, first, { timeout: 5000 }); assert.ok(!(await has('[data-nmstop]'))); await p.click('[data-nmno]'); await w(700); assert.ok(!(await has('.namebox')));
  const cn2 = await p.textContent('.setscreen'); assert.ok(/“Bob”/.test(cn) && !/“Bob”/.test(cn2) && /Maybe “Robbie”/.test(cn2), cn2.slice(0, 300)); // the list is up to date after the last person
  // Already tagged on a show under another name: the two become one, with no new alert, and Undo puts both back.
  await p.evaluate(() => { const S = window.__STORE, uid = Object.keys(S).filter(k => /^users\/[^/]+$/.test(k) && S[k].name === 'Dana Quill')[0].split('/')[1]; window.__dana = uid;
    for (const i of ['d1', 'd2']) S['users/me/shows/' + i] = { date: '2024-06-0' + i[1], lineup: ['Band ' + i], venue: 'TLA', city: 'Philadelphia, PA', wentWith: ['danaq', 'Dayna', 'Zelda'], tagged: [{ name: 'danaq', uid }], taggedUids: [uid], photos: [], merch: [], rating: 3 }; window.__fireAll(); }); await w(400);
  await p.evaluate(() => document.querySelector('.setscreen [data-setsec=""]').click()); await w(200); await p.click('.setmenu [data-setsec="crewnames"]'); await w(300);
  await p.click(`[data-nmone="${await p.evaluate(() => window.__dana)}"]`); await p.waitForSelector('.namebox'); await p.check('.nmlist input[value="Dayna"]'); await p.click('[data-nmgo]'); await w(1000);
  let d1 = await get('users/me/shows/d1'); assert.deepStrictEqual([d1.wentWith, d1.tagged.length, d1.tagged[0].name], [['Dayna', 'Zelda'], 1, 'Dayna']); assert.ok(!d1.tagBulk, 'no alert for a tag they had');
  assert.ok(!/“Dayna”/.test(await p.textContent('.setscreen')), 'list updated'); assert.ok(/Matched "Dayna"/.test(await p.textContent('#toastRoot'))); await shot('nights-crewnames-done');
  await p.click('[data-undo]'); await w(500); d1 = await get('users/me/shows/d1'); assert.deepStrictEqual([d1.wentWith, d1.tagged[0].name], [['danaq', 'Dayna', 'Zelda'], 'danaq']);
  // First shows.
  await p.click('#navHome'); await w(300); await p.evaluate(() => { const b = document.createElement('button'); b.setAttribute('data-first', ''); document.body.appendChild(b); b.click(); b.remove(); }); await p.waitForSelector('#firstForm'); await shot('nights-first1');
  await p.fill('[data-fband="0"]', 'Varials'); await p.fill('[data-fvenue="0"]', 'union'); await p.click('#firstForm [type=submit]'); await p.waitForSelector('[data-fwide]'); assert.strictEqual(await p.locator('[data-fnight]').count(), 1, 'only the night at that venue'); await shot('nights-first-venue');
  await p.click('[data-fwide]'); await p.waitForFunction(() => document.querySelectorAll('[data-fnight]').length === 2); await p.click('[data-fback]'); assert.strictEqual(await p.inputValue('[data-fvenue="0"]'), 'union'); await p.fill('[data-fvenue="0"]', 'nowhere'); await p.fill('[data-fband="1"]', 'Polaris'); await p.click('#firstForm [type=submit]'); await p.waitForFunction(() => document.querySelectorAll('[data-fnight]').length >= 3, null, { timeout: 8000 });
  assert.ok(/No shows listed at “nowhere”/.test(await p.textContent('.first')), 'falls back to recent shows');
  await p.click('[data-fnight] >> nth=0'); await p.click('[data-fnight] >> nth=1'); assert.ok(/Add 2 shows/.test(await p.textContent('[data-fadd]'))); await shot('nights-first2'); await fits('first shows'); await p.click('[data-fadd]'); await p.waitForSelector('.first.done', { timeout: 8000 }); await shot('nights-first3');
  assert.ok(await p.evaluate(() => Object.values(window.__STORE).filter(v => v && v.source === 'setlist.fm').length >= 2), 'nights added');
  // Settings rows.
  await p.evaluate(() => { document.querySelector('#acct').click(); }); await w(200); await p.evaluate(() => { const b = document.createElement('button'); b.dataset.setsec = 'push'; document.body.appendChild(b); }); 
  console.log('  ✓ nights');
});
