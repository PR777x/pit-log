// Names (Build 174): two Carlys, someone who picked username, someone with no name, and a tag of someone outside the crew.
{ const S = window.__STORE, d = n => { const x = new Date(); x.setDate(x.getDate() + n); return x.toLocaleDateString('en-CA'); };
  const F = { nmA: ['Carly Rosen', 'carly_r'], nmB: ['Carly Mills', 'carly_m'], nmC: ['Stacie Bacon', 'stacie'], nmD: ['Mer Chan', 'merchbabe', { tagShow: 'handle' }], nmE: ['Gill Dead', 'livingdeadgill', { tagShow: 'handle', nameNote: 5 }], nmF: ['', 'noname'] };
  for (const [u, [name, handle, x]] of Object.entries(F)) { S['users/' + u] = { name, handle, settings: {}, ...x }; S['friendRequests/me_' + u] = { from: 'me', to: u, status: 'accepted', uids: ['me', u] }; }
  S['users/nmX'] = { name: '', handle: 'outsider', settings: {} }; S['users/nmY'] = { name: 'Dana P.', handle: 'dana', settings: {} };
  const T = [['Carly R', 'nmA'], ['CarlyM', 'nmB'], ['Stace', 'nmC'], ['Merch', 'nmD'], ['Gilly', 'nmE'], ['Nobody', 'nmF'], ['Secret Realname', 'nmX'], ['Dana Parker', 'nmY']];
  S['users/me/shows/nm1'] = { date: d(-40), lineup: ['Names Band'], venue: 'Hall', city: 'Reading, PA', photos: [], merch: [], wentWith: [...T.map(t => t[0]), 'Cousin Ed'], tagged: T.map(([name, uid]) => ({ name, uid })), taggedUids: T.map(t => t[1]) };
  Object.assign(S['users/me'], { tagShow: 'handle' }); }
