// Profile tests: a show tonight, typed and tagged names, a long band name, a crew mate with a picture and a short bio.
{ const S = window.__STORE, d = n => { const x = new Date(); x.setDate(x.getDate() + n); return x.toLocaleDateString('en-CA'); };
  window.__d = d;
  Object.assign(S['users/me'], { bio: 'Old bio', favVenue: 'Reverb', bucket: ['Gojira', 'Pallbearer', 'The World Is a Beautiful Place & I Am No Longer Afraid to D', 'Averyveryveryveryverylongbandnamewithoutanyspacesinitatallok'], settings: {} });
  S['users/me/shows/tn'] = { date: d(0), lineup: ['Tonight Band'], venue: 'Secret Hall', city: 'Philadelphia, PA', photos: [], merch: [] };
  S['users/me/shows/fst'] = { date: d(-1), endDate: d(1), fest: true, festName: 'Running Fest', lineup: ['Fest X', 'Fest Y'], watched: ['Fest X'], venue: 'Field', city: 'Reading, PA', photos: [], merch: [] };
  Object.assign(S['users/me/shows/s1'], { wentWith: ['Typed Person', 'Dana'], tagged: [{ name: 'Dana', uid: 'fr1' }], taggedUids: ['fr1'], notes: 'n' });
  Object.assign(S['users/fr1'], { coverURL: 'brand/og.jpg', photoURL: 'brand/emblem-256.webp', bio: 'Short bio.' }); }
