// The Admin entry survives a failed first "features" call: the app retries, and opening Settings re-checks.
process.env.FEAT_FAIL = process.env.FEAT_FAIL || '1';
const assert = require('assert');
require('./run.js')(async (p) => {
  await p.waitForTimeout(2500);
  assert.ok(global.CALLS.filter(c => c === 'features').length >= 1, 'asked once and failed');
  await p.evaluate(() => { const b = document.createElement('button'); b.setAttribute('data-settings', ''); document.body.appendChild(b); b.click(); b.remove(); }); await p.waitForTimeout(1500);
  assert.ok(await p.$('[data-admin]'), 'Admin is back after the retry');
  assert.strictEqual(await p.evaluate(() => localStorage.getItem('pitlog.adm')), 'me', 'remembered on this device');
  console.log('admin ok');
});
