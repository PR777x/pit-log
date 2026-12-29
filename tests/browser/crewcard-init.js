// Crew card tests: Remy hides stats and ratings and has everything on the record; Quinn picked username and hasn't been told about names yet.
// The names on the crew requests are old ones, so a test can tell what a screen is going by. OWNER-ONLY: must never be on a crew mate's card.
{ const S = window.__STORE, no = "OWNER-ONLY", d = n => { const x = new Date(); x.setDate(x.getDate() + n); return x.toLocaleDateString('en-CA'); };
  Object.assign(S, {
    'users/cc1': { name: 'Remy Vance', handle: 'remyv', photoURL: 'http://img.test/remy.jpg', coverURL: 'http://img.test/cover.jpg', bio: 'Doom and coffee', favBands: ['Mare', 'Ohm'], favVenue: 'The Hall', tagYes: ['me|s1'], interested: [{ k: 'k1', n: no, u: no }],
      settings: { stats: 'private', ratings: 'private', tz: no, textSize: no }, bucket: [no], follow: [no], likeNo: [no], hiddenTours: [no], pushOn: true, seenBuild: 183 },
    'friendRequests/cc1_me': { from: 'cc1', to: 'me', status: 'accepted', fromName: 'Old Remy', fromHandle: 'remyv', toHandle: 'patpit' },
    'users/cc2': { name: 'Quinn Secret', handle: 'quietone', tagShow: 'handle', settings: {} }, 'friendRequests/cc2_me': { from: 'cc2', to: 'me', status: 'accepted', fromName: '', fromHandle: 'quietone', toHandle: 'patpit' } });
  for (let i = 0; i < 3; i++) S['users/cc1/shows/r' + i] = { date: d(-20 - i * 30), lineup: ['Remy Band ' + i], venue: 'The Hall', city: 'C, PA', photos: [], merch: [], rating: 5 };
  S['users/cc2/shows/q0'] = { date: d(-9), lineup: ['Quiet Band'], venue: 'The Hall', city: 'C, PA', photos: [], merch: [], addedAt: Date.now() - 9e5 }; }
