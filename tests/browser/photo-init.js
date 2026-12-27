// Three crew-style photos with small copies. The full files are served slowly by the test.
{ const x = new Date(); x.setDate(x.getDate() - 30); const it = n => ({ url: `/__ph/full${n}.png`, id: `/__ph/full${n}.png`, type: 'image', bands: [], thumb: `/__ph/th${n}.png` });
  window.__STORE['users/me/shows/ph1'] = { date: x.toLocaleDateString('en-CA'), lineup: ['Photo Band'], venue: 'Hall', city: 'Reading, PA', photos: [it(1), it(2), { ...it(3), url: '/__ph/bad.png', id: '/__ph/bad.png' }], merch: [], wentWith: [] }; }
