// How people are named: first names in the crew, their own pick everywhere else.
const assert = require('assert'); process.env.EXTRA_INIT = require('path').join(__dirname, 'names-init.js');
require('./run.js')(async (p, shot) => {
  const w = ms => p.waitForTimeout(ms), text = s => p.evaluate(x => (document.querySelector(x) || {}).innerText || '', s);
  // I had picked username: told once, and it's remembered.
  await p.waitForSelector('#modalRoot [data-nnok]', { timeout: 15000 }); assert.ok(/Your crew will see your first name/.test(await text('#modalRoot'))); await shot('nm-note'); await p.click('#modalRoot [data-nnok]'); await w(300);
  assert.ok(await p.evaluate(() => window.__STORE['users/me'].nameNote > 0));
  await p.click('#tab-shows'); await w(700); await p.evaluate(() => { const b = document.createElement('button'); b.setAttribute('data-open', 'nm1'); document.body.appendChild(b); b.click(); b.remove(); }); await w(900);
  if (!(await p.$('#vj-crew .svd[open]'))) await p.click('#vj-crew .svd > summary'); await w(200);
  const chips = await p.$$eval('#vj-crew .svwho > *', l => l.map(x => [x.innerText.replace(/ · waiting|›/g, '').trim(), x.dataset.crewp || '']));
  assert.deepStrictEqual(chips.sort((a, b) => a[1].localeCompare(b[1])), [['Cousin Ed', ''], ['Carly R.', 'nmA'], ['Carly M.', 'nmB'], ['Stacie', 'nmC'], ['@merchbabe', 'nmD'], ['Gill', 'nmE'], ['@noname', 'nmF'], ['@outsider', 'nmX'], ['Dana P.', 'nmY']]);
  assert.ok(!/Secret|Parker/.test(await text('#sheetRoot')), 'typed names of people outside the crew never show');
  assert.ok(await p.$$eval('#vj-crew .svpn', l => l.every(x => x.getBoundingClientRect().height >= 44))); await p.evaluate(() => document.querySelector('#vj-crew').scrollIntoView()); await shot('nm-who');
  // Tapping a name opens their profile.
  await p.click('#vj-crew [data-crewp="nmC"]'); await w(700); assert.ok(!(await p.$('#sheetRoot .svp')) && /@stacie/.test(await text('#view')), 'profile opens'); await shot('nm-profile');
  // Share images use what each person picked, never the crew name.
  const drawn = await p.evaluate(async () => { const o = [], f = CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText = function (t, ...a) { o.push(String(t)); return f.call(this, t, ...a); }; window.__drawn = o; const b = document.createElement('button'); b.setAttribute('data-open', 'nm1'); document.body.appendChild(b); b.click(); b.remove(); return 1; });
  await w(700); await p.click('#sheetRoot [data-share]'); await w(3500); const img = (await p.evaluate(() => window.__drawn)).join(' '); assert.ok(/I WENT WITH/.test(img) && /Carly R\./.test(img) && !/Secret|Parker|Merch\b|Gilly/.test(img), img);
  console.log('crewnames ok');
});
