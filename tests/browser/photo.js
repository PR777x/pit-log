// Opening a photo on a slow connection: the small copy is there at once, then the full one takes its place.
const assert = require('assert'), fs = require('fs'), path = require('path'); process.env.EXTRA_INIT = path.join(__dirname, 'photo-init.js');
const PIC = fs.readFileSync(path.join(__dirname, '../../brand/og.jpg'));
require('./run.js')(async (p, shot) => {
  const w = ms => p.waitForTimeout(ms), asked = [], img = () => p.evaluate(() => { const i = document.querySelector('.lbimg img'), r = i.getBoundingClientRect(); return { src: i.getAttribute('src'), lq: i.classList.contains('lq'), nw: i.naturalWidth, w: Math.round(r.width), h: Math.round(r.height), wait: i.parentNode.classList.contains('wait') }; });
  await p.route('**/__ph/**', async r => { const u = r.request().url(); asked.push(u.split('/').pop()); if (/bad/.test(u)) return r.abort(); if (/full/.test(u)) await new Promise(z => setTimeout(z, 1500)); await r.fulfill({ status: 200, contentType: 'image/jpeg', headers: { 'cache-control': 'max-age=600' }, body: PIC }).catch(() => {}); });
  await p.click('#tab-shows'); await w(600); await p.evaluate(() => { const b = document.createElement('button'); b.setAttribute('data-open', 'ph1'); document.body.appendChild(b); b.click(); b.remove(); }); await w(900);
  await p.click('.svstrip .mt >> nth=0'); await w(100); const a = await img(); assert.ok(/th1/.test(a.src) && a.lq && a.nw > 0 && a.w > 300, 'small copy at once: ' + JSON.stringify(a)); await w(450); assert.ok((await img()).wait, 'spinner when it takes a while'); await shot('photo-wait');
  await p.waitForFunction(() => /full1/.test(document.querySelector('.lbimg img').getAttribute('src')), null, { timeout: 5000 }); const b = await img(); assert.ok(!b.lq && !b.wait && b.nw > 0); assert.ok(Math.abs(a.w - b.w) < 3, 'no jump in width'); await shot('photo-full');
  await w(1900); assert.ok(asked.includes('full2.png'), 'the next one is already loading'); await p.click('[data-lbnext]'); await w(60); const c = await img(); assert.ok(/full2/.test(c.src) && !c.lq, 'next is instant: ' + JSON.stringify(c));
  assert.strictEqual(asked.filter(x => x === 'full1.png').length, 1, 'fetched once'); await p.click('[data-lbnext]'); await w(500); const d = await img(); assert.ok(/th3/.test(d.src) && !d.wait, 'keeps the small copy when the full one fails'); await p.click('[data-lbclose]');
  console.log('photo ok');
});
