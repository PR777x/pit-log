// Landing page screenshots: the real app with the owner's real shows (band, venue, date, tour, ratings).
// Run after tools/release.sh: EXTRA_INIT=<init script that loads the shows> VIEW=360x613 OUT=<dir> node tools/landing-shots.js
const path = require('path');
require(path.resolve(__dirname, '../tests/browser/run.js'))(async (p, shot) => {
  const go = async (sel, wait = 600) => { await p.click(sel); await p.waitForTimeout(wait); };
  const top = () => p.evaluate(() => window.scrollTo(0, 0));
  await go('#tab-shows'); await p.click('[data-lyear="2025"]').catch(() => {}); await p.waitForTimeout(500); await top(); await shot('shows');
  await p.click('[data-lyear="all"]').catch(() => {});
  await p.evaluate(() => { const t = [...document.querySelectorAll('.ticket:not(.upcoming)')].find(x => /skull/i.test(x.innerHTML)) || document.querySelector('.ticket:not(.upcoming)'); t && t.click(); }); await p.waitForTimeout(900); await shot('night');
  await p.click('[data-close]').catch(() => {}); await p.waitForTimeout(400);
  await p.click('[data-sview="cal"]').catch(() => {}); await p.waitForTimeout(600); await top(); await shot('calendar');
  await p.click('[data-sview="list"]').catch(() => {});
  await go('#tab-stats'); await top(); await shot('stats');
  await go('#tab-disc', 1200); await top(); await shot('discover');
  await go('#tab-crew'); await top(); await shot('crew');
  await go('#acct'); await p.click('text=View my profile'); await p.waitForTimeout(700); await p.evaluate(() => { const b = document.querySelector('#bk-in') || document.querySelector('.bucket'); b && b.scrollIntoView({ block: 'center' }); }); await p.waitForTimeout(300); await shot('bucket');
  await p.evaluate(() => window.scrollTo(0, 0)); await go('#addBtn', 900); await p.locator('.lu-in').first().fill('Knocked Loose').catch(() => {}); await p.waitForTimeout(1200); await shot('add');
});
