// Crew mate's profile tests: tonight and a running festival, cancelled nights, a night logged twice, one band spelled three ways,
// a crew mate with a very long name and 90 shows, one with none, and a stranger with public shows.
{ const S = window.__STORE, d = n => { const x = new Date(); x.setDate(x.getDate() + n); return x.toLocaleDateString('en-CA'); }, sh = (n, lineup, venue, more) => ({ date: d(n), lineup, venue, city: 'Philadelphia, PA', photos: [], merch: [], ...more });
  window.__d = d; const me = 'users/me/shows/', fr = 'users/fr1/shows/', off = { cancelled: { status: 'cancelled' } };
  Object.assign(S, {
    [me + 'tn']: sh(0, ['Tonight Band'], 'Secret Hall', { notes: 'my copy' }), [fr + 'tn']: sh(0, ['Tonight Band'], 'Secret Hall'),
    [me + 'offp']: sh(-3, ['Called Off'], 'TLA', off), [fr + 'offp']: sh(-3, ['Called Off'], 'TLA'),
    [me + 'offn']: sh(2, ['Called Off Too'], 'TLA'), [fr + 'offn']: sh(2, ['Called Off Too'], 'TLA', off),
    [me + 's1b']: sh(-60, ['Lacuna Coil', 'Opener'], 'Reverb Reading'),
    [fr + 'fst']: sh(-1, ['Fest X'], 'Field', { endDate: d(1), fest: true, festName: 'Running Fest', watched: ['Fest X'] }),
    [me + 'gi']: sh(-300, ['The Ghost Inside'], 'TLA'), [fr + 'gi1']: sh(-301, ['Ghost Inside'], 'Union Transfer', { rating: 5 }), [fr + 'gi2']: sh(-700, ['GHOST INSIDE'], 'Mann Center'),
    'users/big': { name: 'Bartholomewmaximilian Featherstonehaugh Cholmondeley', handle: 'averyverylonghandle_', bio: 'x', favBands: ['Only One'], settings: {} }, 'friendRequests/big_me': { from: 'big', to: 'me', status: 'accepted', fromHandle: 'averyverylonghandle_', toHandle: 'patpit' },
    'users/none': { name: 'Newt', handle: 'newt', settings: {} }, 'friendRequests/none_me': { from: 'none', to: 'me', status: 'accepted', fromHandle: 'newt', toHandle: 'patpit' },
    'users/x9': { name: 'Zed Q.', handle: 'zedq', settings: {} } });
  for (let i = 0; i < 90; i++) S['users/big/shows/b' + i] = sh(-10 - i * 9, ['Big Band ' + i % 7, 'Averyveryveryveryverylongbandnamewithoutanyspacesinitatallok'], 'Hall ' + i % 5, { rating: i % 6 });
  S[me + 'ln'] = sh(-500, ['Averyveryveryveryverylongbandnamewithoutanyspacesinitatallok'], 'Elsewhere');
  for (const [i, n] of [[1, 12], [2, -30], [3, -31], [4, -400]]) S['publicShows/x9_p' + i] = { ownerUid: 'x9', ownerHandle: 'zedq', showId: 'p' + i, date: d(n), lineup: ['Zeal Test'], bandKeys: ['zealtest'], venue: 'V' + i, city: 'C, PA' };
}
