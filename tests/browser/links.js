// The December 26 alert and email (./?go=gift) land on a search of upcoming shows; adding one takes a tap, and the add form is the way out.
const assert = require('assert'); process.env.EXTRA_INIT = require('path').join(__dirname, 'links-init.js');
require('./run.js')(async (p, shot) => {
  await p.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { go: './?go=gift' } })));
  await p.waitForSelector('.giftnote'); await p.waitForSelector('.dcard, [data-gkey]', { timeout: 8000 }); await p.waitForTimeout(400);
  assert.strictEqual(await p.evaluate(() => document.activeElement.id), 'dq', 'ready to type'); assert.strictEqual(await p.getAttribute('[data-dmode="all"]', 'aria-pressed'), 'true', 'searches every tour');
  assert.ok(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), 'fits'); await shot('go-gift');
  // New tour date alerts: one band, or everything on your lists; and a setting for each kind of band.
  const tap = go => p.evaluate(g => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { go: g } })), go);
  await tap('./?go=disc&b=Insomnium'); await p.waitForTimeout(700); assert.strictEqual(await p.inputValue('#dq'), 'Insomnium'); await tap('./?go=disc&m=mine'); await p.waitForTimeout(500); assert.strictEqual(await p.getAttribute('[data-dmode="mine"]', 'aria-pressed'), 'true');
  await p.click('#acct'); await p.click('[data-msettings]'); await p.waitForTimeout(400); await p.click('[data-setsec="push"]'); await p.waitForTimeout(400);
  const vals = () => p.evaluate(() => ['datesBucket', 'datesFollow', 'datesSeen'].map(k => document.querySelector(`[data-setting="${k}"]`).value)); assert.deepStrictEqual(await vals(), ['now', 'week', 'week']);
  await p.selectOption('[data-setting="datesSeen"]', 'off'); await p.waitForTimeout(400); assert.strictEqual((await vals())[2], 'off'); assert.strictEqual(await p.evaluate(() => window.__STORE['users/me'].settings.datesSeen), 'off'); await shot('settings-dates');
  await p.click('[data-setsec=""]'); await p.click('[data-setsec="notify"]'); await p.waitForTimeout(300); assert.strictEqual(await p.inputValue('[data-setting="emailDates"]'), 'on'); await p.evaluate(() => document.querySelector('[data-setting="emailDates"]').scrollIntoView({ block: 'center' })); await shot('settings-email-dates');
  await p.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { go: './?go=gift' } }))); await p.waitForTimeout(500);
  await p.click('[data-giftadd]'); await p.waitForSelector('#sheetRoot input'); console.log('links ok');
});
