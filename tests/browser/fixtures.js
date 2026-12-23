(() => { const S = window.__STORE = {}; try { localStorage.clear(); } catch (_) {}
  const d = n => { const x = new Date(); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
  S["users/me"] = { name: "Pat Reeves", handle: "patpit", seenBuild: 999, settings: {}, bucket: ["Gojira", "Pallbearer"], follow: ["Spiritbox"], likeNo: ["Band 9"], welcomed: true };
  S["handles/patpit"] = { uid: "me" };
  // Bucket list "On sale now": one date inside Pat's area (Lansdale, 100 mi) and one far away (Dallas).
  S["catalog/pb1"] = { date: d(50), lineup: ["Pallbearer"], venue: "Union Transfer", city: "Philadelphia, PA", lat: 39.96, lng: -75.15, url: "", bandKeys: ["pallbearer"], status: "onsale" };
  S["catalog/pb2"] = { date: d(55), lineup: ["Pallbearer"], venue: "South Side Ballroom", city: "Dallas, TX", lat: 32.77, lng: -96.79, url: "", bandKeys: ["pallbearer"], status: "onsale" };
  S["users/me/prefs/home"] = { zip: "19446", lat: 40.24, lng: -75.28, state: "PA", place: "Lansdale", radius: 100 };
  const shows = [["Imminence", "The Fillmore Philadelphia", "Philadelphia, PA", -17], ["Lacuna Coil", "Reverb", "Reading, PA", -60], ["Knocked Loose", "Union Transfer", "Philadelphia, PA", -120], ["Insomnium", "Reverb", "Reading, PA", 14]];
  shows.forEach(([b, v, c, n], i) => S["users/me/shows/s" + i] = { date: d(n), lineup: i === 0 ? [b, "Dying Wish", "Gaerea"] : [b], venue: v, city: c, rating: n < 0 ? 4 : 0, photos: [], merch: [], ...(n < 0 ? { songs: { [b]: ["Heaven's a Lie", "Swamped", "Intro (tape)", "Song " + i] } } : {}) });
  // Build 136: a past festival nobody has marked yet (counts toward nothing until bands are ticked)
  S["users/me/shows/fest1"] = { date: d(-40), endDate: d(-38), fest: true, festName: "Sonic Temple", lineup: ["Fest Band A", "Fest Band B", "Fest Band C"], bandDay: { "Fest Band A": d(-40), "Fest Band C": d(-39) }, venue: "Historic Crew Stadium", city: "Columbus, OH", photos: [], merch: [] };
  // Build 86: a crew member (10th show = a feed milestone, same night as s0 = "went together" offer), a Who's in? ask, an On this day show
  S["users/fr1"] = { name: "Dana Quill", handle: "djenty", settings: {} };
  S["friendRequests/fr1_me"] = { from: "fr1", to: "me", status: "accepted", fromName: "Dana Quill", fromHandle: "djenty", toName: "Pat Reeves", toHandle: "patpit" };
  for (let i = 1; i < 9; i++) S["users/fr1/shows/old" + i] = { date: d(-400 - i * 20), lineup: ["Band " + i], venue: "Somewhere", city: "Philadelphia, PA", rating: i === 1 || i === 3 ? 5 : i === 2 ? 3 : 0 };
  S["users/fr1/shows/f1"] = { date: d(-60), lineup: ["Lacuna Coil"], venue: "Reverb", city: "Reading, PA", rating: 2, tagged: [{ name: "Pat", uid: "me" }], taggedUids: ["me"], wentWith: ["Pat"] };
  S["users/fr1/shows/f2"] = { date: d(14), lineup: ["Insomnium"], venue: "Reverb", city: "Reading, PA", tagged: [{ name: "Pat", uid: "me" }], taggedUids: ["me"], wentWith: ["Pat"] };
  // Build 137: feed events (a rating added later, photos added, a show from two days ago)
  S["users/fr3/shows/fe1"] = { date: d(-200), lineup: ["Rated Band"], venue: "Union Transfer", city: "Philadelphia, PA", rating: 4.5, ratedAt: Date.now() - 600e3 };
  S["users/fr3/shows/fe2"] = { date: d(-2), lineup: ["Recent Band"], venue: "Reverb", city: "Reading, PA", photos: [{ url: "http://img.test/p.jpg", type: "image" }], photosAt: Date.now() - 1200e3 };
  S["users/fr1/shows/f0"] = { date: d(-17), lineup: ["Imminence", "Dying Wish"], venue: "The Fillmore Philadelphia", city: "Philadelphia, PA", rating: 5, addedAt: Date.now() - 3600e3 };
  // fr1 ranked a top 5 for this year: the Imminence night (same night as one of yours) and Lacuna Coil.
  S["users/fr1/lists/top5"] = { y: { [d(-17).slice(0, 4)]: { ids: ["f0", "f1"], at: Date.now() - 1800e3 } } };
  for (let i = 2; i <= 9; i++) { S["users/fr" + i] = { name: ["", "", "Ash Vale", "Bo Kerr", "Cy Moss", "Dee Rook", "Eli Fenn", "Fay Dorn", "Gus Pike", "Hal Wren"][i], handle: "crew" + i, settings: {} };
    S[`friendRequests/fr${i}_me`] = { from: "fr" + i, to: "me", status: "accepted" }; }
  S["friendRequests/me_lex"] = { from: "me", to: "lex", status: "pending", toName: "Lexy", toHandle: "vampylexx" };
  // fr1's short show index (the server keeps this), so crew data loads light; fr2+ have none and load in full.
  { const ix = {}; for (const [k, v] of Object.entries(S)) { const m = k.match(/^users\/fr1\/shows\/(.+)$/); if (!m) continue;
      const { photos, merch, notes, ...rest } = v; ix[m[1]] = { ...rest, ...(photos && photos.length ? { np: photos.length } : {}) }; }
    S["users/fr1/meta/showIndex"] = { v: 1, s: ix, at: Date.now() }; }
  S["plans/p1"] = { by: "fr1", byHandle: "djenty", byName: "Dana Quill", date: d(21), venue: "Starland Ballroom", city: "Sayreville, NJ", lineup: ["Gojira"], tour: "", url: "", crew: ["fr1", "me"], answers: { fr1: "going" } };
  const ago = new Date(); ago.setFullYear(ago.getFullYear() - 2);
  const loc = x => x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0");
  S["users/me/shows/s9"] = { date: loc(ago), lineup: ["Converge"], venue: "Union Transfer", city: "Philadelphia, PA", rating: 4.5, photos: [], merch: [], posterOffers: [{ url: "brand/emblem-256.webp", from: "fr1", handle: "djenty", fromShow: "x", date: loc(ago), venue: "Union Transfer", at: 1 }] };
  { const o = new Date(ago); o.setDate(o.getDate() - 20); S["users/me/shows/s10"] = { date: loc(o), lineup: ["Old Band"], venue: "Reverb", city: "Reading, PA", photos: [], merch: [] }; } // a second show that year, for the top 5 notice
  const C = { "Philadelphia, PA": [39.95, -75.16], "Reading, PA": [40.33, -75.93], "New York, NY": [40.75, -73.99], "San Francisco, CA": [37.77, -122.42], "Newark, NJ": [40.73, -74.17] };
  const rows = []; const bands = [["Gojira", "Fortitude Tour"], ["Lacuna Coil", "Sleepless Empire"], ["Knocked Loose", ""], ["Spiritbox", "Tsunami Sea Tour"], ["Nu Metal Values Tribute Festival: Vote Durst", ""], ["Imminence", "Axis Mundi"]];
  bands.forEach(([b, t], i) => [["Reverb", "Reading, PA"], ["The Fillmore", "Philadelphia, PA"], ["Terminal 5", "New York, NY"], ["Prudential Center", "Newark, NJ"]].forEach(([v, y], j) => { if ((i + j) % 2) return; const c = C[y]; rows.push({ i: "e" + i + j, d: d(20 + i * 7 + j), h: "19:00", l: i === 5 && j === 1 ? [b] : [b, "Support " + i], /* one Imminence date only names the headliner */ c: 0, v, y, t, u: "https://tix", g: i % 2 ? "Rock" : "Metal", s: "", f: i === 4 ? d(-1) : "", o: "", a: c[0], n: c[1] }); }));
  const m = d(40).slice(0, 7); const byS = {}; rows.forEach(r => { const st = r.y.slice(-2); (byS[st] = byS[st] || []).push(r); });
  S["catalogMeta/months"] = { list: [{ m, n: rows.length, st: Object.fromEntries(Object.entries(byS).map(([k, v]) => [k, v.length])) }] };
  for (const [st, list] of Object.entries(byS)) S["catalogMonths/" + m + "_" + st] = { data: JSON.stringify(list.map(r => ({ ...r, d: m + r.d.slice(7) }))) };
})();
