// What counts as seen: tonight, a festival that's running, a past one, cancelled nights, a band twice on one bill, and copies of a crew mate's festival.
{ const S = window.__STORE, d = n => { const x = new Date(); x.setDate(x.getDate() + n); return x.toLocaleDateString('en-CA'); }, sh = (n, lineup, venue, more) => ({ date: d(n), lineup, venue, city: 'Philadelphia, PA', photos: [], merch: [], ...more }), me = 'users/me/shows/', fr = 'users/fr1/shows/';
  window.__d = d;
  Object.assign(S, {
    [me + 'ton']: sh(0, ['Masto Test', 'Tonight Opener'], 'Secret Hall'), [me + 'masto']: sh(-30, ['Masto Test'], 'Secret Hall', { rating: 5 }),
    [me + 'offc']: sh(5, ['Called Off'], 'TLA', { cancelled: { status: 'cancelled' } }), [me + 'offp']: sh(-6, ['Called Off'], 'TLA', { cancelled: { status: 'cancelled' } }),
    [me + 'twice']: sh(-10, ['Echo Twice', 'Other Band', 'The Echo Twice'], 'TLA'),
    [me + 'iron']: sh(-200, ['Conv Test', 'Neur Test', 'Goj Test', 'Conv Test'], 'River Field', { endDate: d(-198), fest: true, festName: 'Iron River Fest', watched: ['Conv Test', 'Goj Test'], rating: 5 }),
    [me + 'run']: sh(-1, ['Doom A', 'Doom B'], 'Ice Field', { endDate: d(1), fest: true, festName: 'Winter Doom Fest', watched: ['Doom A'] }),
    [fr + 'ton']: sh(0, ['Masto Test'], 'Secret Hall'), [fr + 'mfest']: sh(-300, ['Mud A', 'Mud B', 'Mud C'], 'Mud Farm', { endDate: d(-299), fest: true, festName: 'Mud Fest', watched: ['Mud B'], rating: 4, notes: 'theirs', bandDay: { 'Mud C': d(-299) }, tagged: [{ name: 'Pat', uid: 'me' }], taggedUids: ['me'], wentWith: ['Pat'], addedAt: Date.now() }),
    [fr + 'ffest']: sh(40, ['Far A', 'Far B'], 'Far Farm', { endDate: d(42), fest: true, festName: 'Far Fest', watched: ['Far A'], addedAt: Date.now() }), [fr + 'pend']: sh(-90, ['Pen A', 'Pen B'], 'Pen Park', { fest: true, festName: 'Pending Fest' }),
    'users/x9': { name: 'Zed Q.', handle: 'zedq', settings: {} } });
  Reflect.deleteProperty(S, 'users/fr1/meta/showIndex');
  const pub = (id, n, more) => { S['publicShows/x9_' + id] = { ownerUid: 'x9', ownerHandle: 'zedq', showId: id, date: d(n), venue: 'V ' + id, city: 'C, PA', ...more }; };
  pub('zf', -70, { lineup: ['Zeal One', 'Zeal Two', 'Zeal Three'], bandKeys: ['zealone', 'zealtwo', 'zealthree'], fest: true, festName: 'Zeal Fest', endDate: d(-68), watched: ['Zeal Two'] }); pub('zo', -100, { lineup: ['Zeal Two'], bandKeys: ['zealtwo'] }); pub('zu', 30, { lineup: ['Zeal One'], bandKeys: ['zealone'] });
}
