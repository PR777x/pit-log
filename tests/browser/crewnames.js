// How people are named: the name they typed in the crew, their own pick everywhere else.
const assert = require('assert'); process.env.EXTRA_INIT = require('path').join(__dirname, 'names-init.js');
require('./run.js')(async (p, shot) => {
  const w = ms => p.waitForTimeout(ms), text = s => p.evaluate(x => (document.querySelector(x) || {}).innerText || '', s);
  // I had picked username: told once, and it's remembered.
  await p.waitForSelector('#modalRoot [data-nnok]', { timeout: 15000 }); assert.ok(!/Savannah/.test(await p.evaluate(() => { document.querySelector('#tab-crew').click(); const t = document.querySelector('#view').innerText; document.querySelector('#navHome').click(); return t; })), 'not read while the accept is saving'); assert.ok(/Your crew will see your name/.test(await text('#modalRoot')) && /will now see Pat Reeves, exactly as you typed it/.test(await text('#modalRoot')) && !/first name/.test(await text('#modalRoot'))); await shot('nm-note'); 
  const crew = async () => { await p.click('#tab-crew'); await w(500); return text('#view'); };
  await p.evaluate(() => { delete window.__STORE['friendRequests/nmS_me'].__saving; window.__STORE['friendRequests/nmS_me'].__wait = 1; }); // saved now; the next write anywhere tells the app
  await p.click('#modalRoot [data-nnok]'); await w(500);
  assert.ok(await p.evaluate(() => window.__STORE['users/me'].nameNote > 0));
  assert.ok(/Savannah/.test(await crew()), 'shows up once the accept has saved');
  // Top 5 faces: a long username stays inside its own column.
  await p.click('#navHome'); await w(700); const fc = await p.$$eval('.t5face', l => l.map(b => { const r = b.getBoundingClientRect(), n = b.lastElementChild.getBoundingClientRect(); return { t: b.lastElementChild.innerText.trim(), ok: n.left >= r.left - 1 && n.right <= r.right + 1, x: Math.round(r.left), w: Math.round(r.width) }; }));
  assert.ok(fc.some(f => f.t === "@merchbabe") && await p.evaluate(() => parseFloat(getComputedStyle(document.querySelector(".t5nm")).fontSize)) < 16 && fc.every(f => f.ok && f.w === fc[0].w), JSON.stringify(fc)); await p.evaluate(() => document.querySelector('.t5faces').scrollIntoView({ block: 'center' })); await shot('nm-faces');
  await p.click('#tab-shows'); await w(700); await p.evaluate(() => { const b = document.createElement('button'); b.setAttribute('data-open', 'nm1'); document.body.appendChild(b); b.click(); b.remove(); }); await w(900);
  if (!(await p.$('#vj-crew .svd[open]'))) await p.click('#vj-crew .svd > summary'); await w(200);
  const chips = await p.$$eval('#vj-crew .svwho > *', l => l.map(x => [x.innerText.replace(/ · waiting|›/g, '').trim(), x.dataset.crewp || '']));
  assert.deepStrictEqual(chips.sort((a, b) => a[1].localeCompare(b[1])), [['Cousin Ed', ''], ['Zelda Rosen', 'nmA'], ['Zelda Mills', 'nmB'], ['Roxanne Vandal', 'nmC'], ['@merchbabe', 'nmD'], ['Oscar Ghoul', 'nmE'], ['@noname', 'nmF'], ['@outsider', 'nmX'], ['Dana P.', 'nmY']]);
  assert.ok(!/Secret|Parker/.test(await text('#sheetRoot')), 'typed names of people outside the crew never show');
  assert.ok(await p.$$eval('#vj-crew .svpn', l => l.every(x => x.getBoundingClientRect().height >= 44))); await p.evaluate(() => document.querySelector('#vj-crew').scrollIntoView()); await shot('nm-who');
  // Tapping a name opens their profile.
  await p.click('#vj-crew [data-crewp="nmC"]'); await w(700); assert.ok(!(await p.$('#sheetRoot .svp')) && /@roxanne/.test(await text('#view')), 'profile opens'); await shot('nm-profile');
  // Share images use what each person picked, never the crew name.
  const drawn = await p.evaluate(async () => { const o = [], f = CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText = function (t, ...a) { o.push(String(t)); return f.call(this, t, ...a); }; window.__drawn = o; const b = document.createElement('button'); b.setAttribute('data-open', 'nm1'); document.body.appendChild(b); b.click(); b.remove(); return 1; });
  await w(700); await p.click('#sheetRoot [data-share]'); await w(3500); const img = (await p.evaluate(() => window.__drawn)).join(' '); assert.ok(/I WENT WITH/.test(img) && /Zelda R\./.test(img) && !/Secret|Parker|Merch\b|Ozzie/.test(img), img);
  console.log('crewnames ok');
});
