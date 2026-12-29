// The signed-out page: which form each button opens, sizes you can tap and read, pinch zoom on (and off again inside the app).
// Run: node signup.js (VIEW=360x740 for a small phone).
process.env.VIEW = process.env.VIEW || '412x860'; process.env.EXTRA_INIT = require('path').join(__dirname, 'signup-init.js');
const assert = require('assert'), W = process.env.VIEW.split('x')[0];
require('./run.js')(async (p, shot) => {
  const step = async (name, fn) => { await fn(); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), name + ': wider than the phone'); console.log('  ✓ signup ' + W + ' ' + name); };
  const mode = () => p.evaluate(() => ({ on: document.querySelector('[data-authmode][aria-pressed="true"]').dataset.authmode, go: document.querySelector('#emailGo').textContent,
    fields: [...document.querySelectorAll('#emailForm input')].filter(x => x.offsetParent).map(x => x.id).join(), forgot: !!document.querySelector('#forgotBtn').offsetParent }));
  const IN = { on: 'in', go: 'Sign in', fields: 'auEmail,auPass', forgot: true }, UP = { on: 'up', go: 'Create account', fields: 'auName,auHandle,auEmail,auPass,auPass2', forgot: false };
  // Same formula as WCAG contrast.
  const contrast = (a, b) => { const l = c => { const v = c.match(/[\d.]+/g).slice(0, 3).map(x => (x /= 255) <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; }; const [x, y] = [l(a), l(b)].sort((m, n) => n - m); return (x + .05) / (y + .05); };
  // Spread two fingers on the screen (real touch events, so the page's own rules decide whether it zooms).
  const cdp = await p.context().newCDPSession(p), zoomed = () => p.evaluate(() => visualViewport.scale);
  const spread = async () => { const at = d => [{ x: 200 - d, y: 400, id: 1 }, { x: 200 + d, y: 400, id: 2 }], send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    await send('touchStart', at(40)); for (let d = 50; d <= 150; d += 10) { await send('touchMove', at(d)); await p.waitForTimeout(16); } await send('touchEnd', []); await p.waitForTimeout(400); };
  const formShot = async n => { await p.evaluate(() => { document.activeElement.blur(); document.querySelector('#signinBtn').scrollIntoView({ block: 'start', behavior: 'instant' }); scrollBy(0, -90); }); await p.waitForTimeout(250); await shot('signup-' + W + '-' + n); };

  await step('opens signed out, on Sign in', async () => { assert.ok(await p.isVisible('#gate')); assert.deepStrictEqual(await mode(), IN); });
  await step('Start your log opens Create account', async () => { await p.tap('.lcta [data-goauth="up"]'); await p.waitForTimeout(1500); assert.deepStrictEqual(await mode(), UP);
    assert.strictEqual(await p.evaluate(() => document.activeElement.id), 'auName', 'ready to type your name'); assert.ok(await p.evaluate(() => { const r = document.querySelector('#auName').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), 'the form is on screen'); });
  await step('I already have one opens Sign in', async () => { await p.evaluate(() => scrollTo(0, 0)); await p.tap('.lcta [data-goauth="in"]'); await p.waitForTimeout(1500); assert.deepStrictEqual(await mode(), IN); });
  await step('header Sign in opens Sign in', async () => { await p.tap('[data-authmode="up"]'); assert.deepStrictEqual(await mode(), UP); await p.evaluate(() => scrollTo(0, 0)); await p.tap('.lnav [data-goauth="in"]'); await p.waitForTimeout(1500); assert.deepStrictEqual(await mode(), IN); });
  await step('Google button', async () => { assert.strictEqual((await p.textContent('#signinBtn')).trim(), 'Continue with Google');
    assert.ok(await p.evaluate(() => { const g = document.querySelector('#signinBtn .gmark'), s = g.querySelector('svg').getBoundingClientRect(); return getComputedStyle(g).backgroundColor === 'rgb(255, 255, 255)' && s.width === s.height && s.width >= 18; }), 'Google G on white, not stretched'); });
  for (const m of ['in', 'up']) await step('sizes and outlines, ' + (m === 'in' ? 'Sign in' : 'Create account'), async () => { await p.tap(`[data-authmode="${m}"]`); await p.waitForTimeout(150);
    const r = await p.evaluate(() => { const see = q => [...document.querySelectorAll(q)].filter(x => x.offsetParent), m = x => { const b = x.getBoundingClientRect(), c = getComputedStyle(x); return { t: x.id || x.textContent, h: b.height, w: b.width, l: b.left, r: b.right, font: parseFloat(c.fontSize), edge: c.borderTopColor, fill: c.backgroundColor, cut: x.scrollWidth > x.clientWidth + 1 }; };
      return { tap: see('#signinBtn, [data-authmode], #emailForm input, #emailGo, #forgotBtn').map(m), box: see('#emailForm input').map(m), lbl: see('#emailForm .lbl').map(m), seg: m(document.querySelector('.authseg')), form: m(document.querySelector('#emailForm')), page: getComputedStyle(document.body).backgroundColor }; });
    for (const x of r.tap) { assert.ok(x.h >= 48, x.t + ' is ' + x.h + 'px tall'); assert.ok(!x.cut, x.t + ' is cut off'); }
    for (const x of r.box) { assert.ok(x.font >= 16, x.t + ': iPhones zoom in on boxes under 16px'); assert.ok(contrast(x.edge, x.fill) >= 3 && contrast(x.edge, r.page) >= 3, x.t + ' outline is too faint'); }
    for (const x of r.lbl) assert.ok(x.font >= 15, x.t + ' label is small');
    assert.ok(contrast(r.seg.edge, r.page) >= 3, 'toggle outline is too faint'); assert.ok(Math.abs(r.seg.l - r.form.l) < 1.5 && Math.abs(r.seg.r - r.form.r) < 1.5, 'toggle is as wide as the form');
    await formShot(m === 'in' ? 'signin' : 'create'); });
  await step('still big enough at the smallest text size', async () => { const size = z => p.evaluate(z => { const r = document.documentElement.style; r.zoom = z; r.setProperty('--z', z || 1); }, z); await size('0.8');
    const hs = await p.evaluate(() => [...document.querySelectorAll('[data-authmode], #emailForm input')].filter(x => x.offsetParent).map(x => x.getBoundingClientRect().height)); await size(''); assert.ok(hs.every(h => h >= 47.5), 'heights ' + hs.join()); });
  await step('no build number on the page', async () => { assert.ok(!/build \d+/i.test(await p.evaluate(() => document.querySelector('#gate').innerText))); assert.ok(await p.evaluate(() => /app\.min\.js\?v=\d+/.test(document.documentElement.outerHTML)), 'still in the source, for the update check'); });
  await step('what you typed stays when you switch', async () => { await p.fill('#auEmail', 'a@test.com'); await p.tap('[data-authmode="in"]'); await p.tap('[data-authmode="up"]'); assert.strictEqual(await p.inputValue('#auEmail'), 'a@test.com');
    await p.tap('#emailGo'); assert.ok(/password/i.test(await p.textContent('#signinMsg')), 'says what is missing'); });
  await step('page zooms with two fingers', async () => { await p.evaluate(() => { document.activeElement.blur(); scrollTo(0, 0); }); await spread(); assert.ok(await zoomed() > 1.5, 'zoom is ' + await zoomed()); });
  await step('app opens at normal size and does not zoom', async () => { await p.evaluate(() => window.__signIn()); await p.waitForSelector('#appRoot:not([hidden])'); await p.waitForTimeout(1500);
    assert.ok(await zoomed() < 1.02, 'zoom left over from the front page: ' + await zoomed()); await spread(); assert.ok(await zoomed() < 1.02, 'app zoomed to ' + await zoomed()); await shot('signup-' + W + '-app'); });
  console.log('signup ok');
});
