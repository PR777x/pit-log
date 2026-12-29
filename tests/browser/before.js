process.env.EXTRA_INIT = require('path').join(__dirname, 'signup-init.js'); const W = process.env.VIEW.split('x')[0];
require('./run.js')(async (p, shot) => { for (const [m, n] of [['in', 'signin'], ['up', 'create']]) { await p.tap(`[data-authmode="${m}"]`);
  await p.evaluate(() => { document.activeElement.blur(); document.querySelector('#signinBtn').scrollIntoView({ block: 'start', behavior: 'instant' }); scrollBy(0, -90); }); await p.waitForTimeout(300); await shot('before-' + W + '-' + n); } });
