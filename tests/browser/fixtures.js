(() => { const S = window.__STORE = {}; try { localStorage.clear(); } catch (_) {}
  const d = n => { const x = new Date(); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
  S["users/me"] = { name: "Pat Reeves", handle: "patpit", seenBuild: 999, settings: {}, bucket: ["Gojira"], welcomed: true };
  S["handles/patpit"] = { uid: "me" };
  S["users/me/prefs/home"] = { zip: "19446", lat: 40.24, lng: -75.28, state: "PA", place: "Lansdale", radius: 100 };
  const shows = [["Imminence", "The Fillmore Philadelphia", "Philadelphia, PA", -17], ["Lacuna Coil", "Reverb", "Reading, PA", -60], ["Knocked Loose", "Union Transfer", "Philadelphia, PA", -120], ["Insomnium", "Reverb", "Reading, PA", 14]];
  shows.forEach(([b, v, c, n], i) => S["users/me/shows/s" + i] = { date: d(n), lineup: i === 0 ? [b, "Dying Wish", "Gaerea"] : [b], venue: v, city: c, rating: n < 0 ? 4 : 0, photos: [], merch: [], ...(n < 0 ? { songs: { [b]: ["Heaven's a Lie", "Swamped", "Intro (tape)", "Song " + i] } } : {}) });
  const C = { "Philadelphia, PA": [39.95, -75.16], "Reading, PA": [40.33, -75.93], "New York, NY": [40.75, -73.99], "San Francisco, CA": [37.77, -122.42], "Newark, NJ": [40.73, -74.17] };
  const rows = []; const bands = [["Gojira", "Fortitude Tour"], ["Lacuna Coil", "Sleepless Empire"], ["Knocked Loose", ""], ["Spiritbox", "Tsunami Sea Tour"], ["Nu Metal Values Tribute Festival: Vote Durst", ""], ["Imminence", "Axis Mundi"]];
  bands.forEach(([b, t], i) => [["Reverb", "Reading, PA"], ["The Fillmore", "Philadelphia, PA"], ["Terminal 5", "New York, NY"], ["Prudential Center", "Newark, NJ"]].forEach(([v, y], j) => { if ((i + j) % 2) return; const c = C[y]; rows.push({ i: "e" + i + j, d: d(20 + i * 7 + j), h: "19:00", l: [b, "Support " + i], c: 0, v, y, t, u: "https://tix", g: i % 2 ? "Rock" : "Metal", s: "", f: i === 4 ? d(-1) : "", o: "", a: c[0], n: c[1] }); }));
  const m = d(40).slice(0, 7); const byS = {}; rows.forEach(r => { const st = r.y.slice(-2); (byS[st] = byS[st] || []).push(r); });
  S["catalogMeta/months"] = { list: [{ m, n: rows.length, st: Object.fromEntries(Object.entries(byS).map(([k, v]) => [k, v.length])) }] };
  for (const [st, list] of Object.entries(byS)) S["catalogMonths/" + m + "_" + st] = { data: JSON.stringify(list.map(r => ({ ...r, d: m + r.d.slice(7) }))) };
})();
