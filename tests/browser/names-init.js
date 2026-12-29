// Names (Build 174): two Zeldas, someone who picked username, someone with no name, and a tag of someone outside the crew.
{ const S = window.__STORE, d = n => { const x = new Date(); x.setDate(x.getDate() + n); return x.toLocaleDateString('en-CA'); };
  const F = { nmA: ['Zelda Rosen', 'zelda_r'], nmB: ['Zelda Mills', 'zelda_m'], nmC: ['Roxanne Vandal', 'roxanne'], nmD: ['Mer Chan', 'merchbabe', { tagShow: 'handle' }], nmE: ['Oscar Ghoul', 'ghoulishoscars', { tagShow: 'handle', nameNote: 5 }], nmF: ['', 'noname'] };
  for (const [u, [name, handle, x]] of Object.entries(F)) { S['users/' + u] = { name, handle, settings: {}, ...x }; S['friendRequests/me_' + u] = { from: 'me', to: u, status: 'accepted', uids: ['me', u] }; }
  S['users/nmX'] = { name: '', handle: 'outsider', settings: {} }; S['users/nmY'] = { name: 'Dana P.', handle: 'dana', settings: {} };
  // Just accepted, still saving: nothing of theirs may be read yet.
  S['users/nmS'] = { name: 'Savannah Late', handle: 'savlate', settings: {} }; S['friendRequests/nmS_me'] = { from: 'nmS', to: 'me', status: 'accepted', uids: ['me', 'nmS'], fromHandle: 'savlate', __saving: true };
  const yr = d(-40).slice(0, 4); S['users/nmD/shows/td'] = { date: d(-40), lineup: ['Names Band'], venue: 'Hall', city: 'Reading, PA', rating: 5 }; S['users/nmA/shows/ta'] = { ...S['users/nmD/shows/td'] };
  S['users/nmD/lists/top5'] = { y: { [yr]: { ids: ['td'], at: 9 } } }; S['users/nmA/lists/top5'] = { y: { [yr]: { ids: ['ta'], at: 8 } } };
  const T = [['Zelda R', 'nmA'], ['ZeldaM', 'nmB'], ['Rox', 'nmC'], ['Merch', 'nmD'], ['Ozzie', 'nmE'], ['Nobody', 'nmF'], ['Secret Realname', 'nmX'], ['Dana Parker', 'nmY']];
  S['users/me/shows/nm1'] = { date: d(-40), lineup: ['Names Band'], venue: 'Hall', city: 'Reading, PA', photos: [], merch: [], wentWith: [...T.map(t => t[0]), 'Cousin Ed'], tagged: T.map(([name, uid]) => ({ name, uid })), taggedUids: T.map(t => t[1]) };
  Object.assign(S['users/me'], { tagShow: 'handle' }); }
