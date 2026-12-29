// Search, leaving Edit profile, names, blocking and private stats: strangers with new and old search cards, and crew with long names.
{ const S = window.__STORE, d = n => { const x = new Date(); x.setDate(x.getDate() + n); return x.toLocaleDateString('en-CA'); }; window.__d = d;
  const st = (u, name, handle, more) => { S['users/' + u] = { name, handle, settings: {}, ...more }; S['handles/' + handle] = { uid: u }; };
  st('q1', 'Sam Rivera', 'pitfan_one'); st('q2', 'Cher', 'pitfan_two'); st('q3', 'Zoe Hidden', 'pitfan_three', { tagShow: 'handle' }); st('q4', 'Olde Cardholder', 'pitfan_four', { qName: 'olde cardholder' }); st('q5', 'Kept Out', 'pitfan_five', { settings: { searchable: 'crew' } });
  st('q6', 'Block Me', 'pitfan_six'); S['publicShows/q6_a'] = { ownerUid: 'q6', ownerHandle: 'pitfan_six', showId: 'a', date: d(-20), lineup: ['Zeal Test'], bandKeys: ['zealtest'], venue: 'V', city: 'C, PA' };
}
