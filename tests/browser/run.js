// Test helper: opens the real app (index.html + app.min.js) in a phone-sized browser, with Firebase swapped for
// the in-memory stand-in in fb.js and sample data from fixtures.js. Server calls get canned answers.
// node run.js <out-dir> [extraInitScriptFile] : opens the app with fixtures; exposes p, shot()
const { chromium, devices } = require('playwright'); const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '../..'), H = __dirname;
const OUT = process.env.OUT || path.join(H, 'out'); fs.mkdirSync(OUT, { recursive: true });
module.exports = async (body) => {
  const b = await chromium.launch(); const ctx = await b.newContext(process.env.DESKTOP ? { viewport: { width: Number(process.env.DESKTOP) || 1600, height: 1000 }, deviceScaleFactor: 1 } : { ...devices['Pixel 7'] }); const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
  await ctx.route('**/*', r => { const u = new URL(r.request().url());
    if (u.hostname === 'www.gstatic.com') return r.fulfill({ path: H + '/fb.js', contentType: 'text/javascript' });
    if (u.hostname === 'app.test') { const f = path.join(ROOT, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname)); return fs.existsSync(f) ? r.fulfill({ path: f }) : r.fulfill({ status: 404, body: '' }); }
    if (/cloudfunctions\.net/.test(u.hostname)) { let b = {}; try { b = JSON.parse(r.request().postData() || '{}'); } catch (_) {} global.CALLS = (global.CALLS || []).concat(b.action || '');
      const out = b.action === 'bandImages' ? { imgs: Object.fromEntries((b.bands || []).map(x => [x, /imminence|insomnium/i.test(x) ? 'brand/emblem-256.webp' : ''])), pending: 0 } : b.action === 'nightMatch' ? { night: /speed/i.test(b.band) && b.date === '2025-11-22' ? { date: '2025-11-22', lineup: ['Dying Wish', 'Knocked Loose', 'Speed'], venue: 'Union Transfer', city: 'Philadelphia, PA', tour: 'Fall Tour', url: '' } : null } : b.action === 'features' ? { setlist: true, admin: true } : b.action === 'adminReports' ? { reports: [{ id: 'r1', reason: 'Spam or fake account', note: 'sends requests to everyone', at: 1765000000000, count: 2, by: { uid: 'fr2', handle: 'crew2', name: 'Ash Vale' }, target: { uid: 'bad1', handle: 'spambot', name: 'Spam Bot', photo: '', suspended: false } }], suspended: [] } : b.action === 'adminAct' ? (global.ADMINACT = b, { ok: true }) : b.action === 'mbStatus' ? { linked: !!global.MBLINKED, at: 1765000000000 } : b.action === 'mbUnlink' ? (global.MBLINKED = false, { linked: false }) : b.action === 'setlistNearby' ? { near: { picks: [{ date: '2026-11-16', venue: 'Brooklyn Steel', city: 'Brooklyn, NY', tour: 'Fall Tour', songs: ['Lost Ones', 'Until Mourning Comes'], url: 'https://www.setlist.fm/x' }] } } : b.action === 'venueGeo' ? { pts: Object.fromEntries((b.venues || []).map((x, i) => [x.v + '|' + x.c, [39.9 + i / 50, -75.2 + i / 50, 0]])), pending: 0 } : b.action === 'recentSetlists' ? { recent: { last: { date: '2026-12-01', venue: 'Terminal 5', city: 'New York, NY', tour: 'Sleepless Empire', songs: ['Hosting the Shadow', 'Heaven\'s a Lie', 'Swamped'], url: 'u' }, top: [['Heaven\'s a Lie', 5], ['Swamped', 4], ['Nothing Stands in Our Way', 2]], of: 5, since: '2026-11-20' } } : b.action === 'setlistNight' ? (b.cacheOnly ? { sets: global.CACHED || {}, missing: [], unknown: b.bands } : (global.BUSY && global.BUSY-- ? null : { sets: { Imminence: { songs: ['Temptation', 'Erase'], url: 'https://www.setlist.fm/x' } }, missing: b.bands.filter(x => x !== 'Imminence') })) : { setlist: true };
      return out ? r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(out) }) : r.fulfill({ status: 429, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ error: 'setlist.fm is busy right now. Try again in a minute.' }) }); }
    if (u.hostname === 'cdnjs.cloudflare.com' && /leaflet\.js$/.test(u.pathname)) return r.fulfill({ path: H + '/leaflet-stub.js', contentType: 'text/javascript' });
    if (u.hostname === 'cdnjs.cloudflare.com' && /leaflet\.css$/.test(u.pathname)) return r.fulfill({ body: '', contentType: 'text/css' });
    if (/fonts\.(googleapis|gstatic)/.test(u.hostname)) return r.fulfill({ body: '' });
    return r.abort(); });
  await p.addInitScript({ path: H + '/fixtures.js' });
  const shot = n => p.screenshot({ path: OUT + '/' + n + '.png' });
  await p.goto('http://app.test/'); await p.waitForTimeout(2500);
  try { await body(p, shot); } catch (e) { errs.push('TEST: ' + e.message); }
  console.log(errs.length ? 'ERRORS: ' + errs.slice(0, 5).join(' | ') : 'ok'); await b.close(); if (errs.length) process.exitCode = 1;
};
