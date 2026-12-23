// Band logos and backgrounds: lists, Shows covers, the band's page and the admin Bands tab.
const assert = require('assert'), BA = require('./bandart-stub.js'), path = require('path');
require('./run.js')(async (p, shot) => {
  const w = ms => p.waitForTimeout(ms), text = s => p.evaluate(x => (document.querySelector(x) || {}).innerText || '', s), fits = async n => assert.ok(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), n + ' fits');
  // Shows: a poster always wins; without one the logo, whole, on a tile it can be read against.
  await p.click('#tab-shows'); await w(1500);
  const cov = () => p.evaluate(() => [...document.querySelectorAll('.ticket')].map(t => ({ h: t.querySelector('.head').textContent, c: (t.querySelector('.stub') || {}).className, src: ((t.querySelector('.cimg') || {}).src || '').slice(0, 40) })));
  const c = await cov(); assert.ok(c.some(x => /lgc/.test(x.c) && /data:image\/svg/.test(x.src)), 'a show without a poster has the logo: ' + JSON.stringify(c.slice(0, 6)));
  const posters = await p.evaluate(() => Object.entries(window.__STORE).filter(([k, v]) => /users\/me\/shows/.test(k) && v.poster).map(([, v]) => v.lineup[0])); for (const h of posters) for (const x of c.filter(x => x.h === h)) assert.ok(!/lgc/.test(x.c) || c.filter(y => y.h === h).length > 1, 'poster first for ' + h);
  await shot('shows-logos'); await fits('shows'); await p.click('[data-sview="wall"]').catch(() => {}); await w(300); await shot('shows-logos-wall'); await p.click('[data-sview="list"]').catch(() => {});
  // The band's page
  await p.evaluate(() => { const b = document.createElement('button'); b.setAttribute('data-bandp', 'Dying Wish'); document.body.appendChild(b); b.click(); b.remove(); }); await p.waitForSelector('.blogo img', { timeout: 6000 }); await w(300); assert.ok(await p.$('.blogo.t-bone')); assert.ok(/Logo: J\. Doe, CC BY-SA 4\.0, Wikimedia Commons/.test(await text('.bcred')) && /take it down/.test(await text('.bcred')), await text('.bcred')); await shot('band-logo'); await fits('band');
  await p.evaluate(() => document.querySelector('.bcred').scrollIntoView({ block: 'center' })); await w(200); await shot('band-credit');
  // Admin
  await p.click('[data-admbandgo]'); await p.waitForSelector('.abedit', { timeout: 8000 }); assert.strictEqual(await p.inputValue('#abq'), 'Dying Wish'); await w(200); assert.ok(await p.evaluate(() => { const r = document.querySelector('.abedit').getBoundingClientRect(); return r.top < innerHeight * .6; }), 'opens at that band'); await shot('admin-band-one'); await fits('admin band');
  await p.click('[data-abf="nologo"]'); await w(200); const rows = await p.evaluate(() => [...document.querySelectorAll('#abList .slr')].map(r => r.innerText)); assert.ok(/Varials/.test(rows[0]) && /no logo/i.test(rows[0]) && rows.length === 40, rows[0]); await shot('admin-bands'); await fits('admin bands');
  await p.click('[data-abmore]'); await w(100); assert.strictEqual((await p.$$('#abList .slr')).length, 51);
  await p.click('[data-abopen="varials"]'); await p.setInputFiles('[data-abfile="logo|varials"]', path.resolve(__dirname, '../../brand/og.jpg')); await p.waitForSelector('.cropback'); await w(300); await shot('admin-crop'); await p.click('[data-cback="#ece4d4"]'); await w(100); await shot('admin-crop-light'); await p.click('.cropmodal .btn.red'); await p.waitForSelector('#abFrom'); await shot('admin-form'); await fits('form');
  await p.click('[data-absave]'); await w(200); assert.strictEqual(BA.calls.length, 0, 'needs to know where it is from');
  await p.fill('#abNote', 'Email from their manager'); await p.selectOption('#abFrom', 'other'); await w(100); assert.ok(await p.$('.abwarn')); assert.strictEqual(await p.inputValue('#abNote'), 'Email from their manager', 'keeps what was typed'); await p.selectOption('#abFrom', 'permission');
  await p.click('[data-absave]'); await w(900); const s = BA.calls[0]; assert.ok(s && s.op === 'set' && s.kind === 'logo' && s.from === 'permission' && /^users\/me\/bandart-[a-z0-9]+\.jpg$/.test(s.path) && s.note === 'Email from their manager', JSON.stringify(s));
  await w(300); assert.ok(/Yours/.test(await text('.abslot')), await text('.abslot')); await p.click('[data-abdown="logo|varials"]'); await p.fill('#abWhy', 'Their label asked'); await shot('admin-takedown'); await p.click('[data-abdo="takedown|logo|varials"]'); await w(500); assert.strictEqual(BA.calls[1].why, 'Their label asked'); assert.ok(/Taken down/.test(await text('.abslot')) && /Their label asked/.test(await text('.abedit')));
  await p.click('[data-admtab="overview"]'); await w(500); assert.ok(/51 of 53 bands have no logo/.test(await text('.admatt'))); await shot('admin-overview-logos'); console.log('bandart ok');
});
