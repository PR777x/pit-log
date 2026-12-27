// setlist.fm: look up a show's real setlist, and import someone's "attended" list.
// Needs a free API key (setlist.fm -> API) saved as the SETLISTFM_API_KEY secret.
const API = "https://api.setlist.fm/rest/1.0";
// setlist.fm allows about 2 requests a second. Calls from this server are spaced out, and a "too many
// requests" answer is retried after a short wait instead of failing (that was the "works on the 2nd tap" bug).
const SPACING = 600; let nextSlot = 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function slot(){ const now = Date.now(), at = Math.max(now, nextSlot); nextSlot = at + SPACING; if (at > now) await sleep(at - now); }
/* Every setlist.fm call goes through here, so the server can count them all (the key's allowance is shared by
   every feature). The daily allowance is 1,440 calls; past it setlist.fm answers 429 "Limit Exceeded" until its
   day rolls over (midnight UTC), so that isn't retried. */
const DAILY = 1440; let hook = null;
const onCall = fn => { hook = fn; };
const dailyMsg = "setlist.fm's daily limit is used up (1,440 calls a day, shared by every feature). It resets at midnight UTC (7 PM Eastern).";
async function get(key, path, fetchImpl = fetch, opts = {}){
  const wait = opts.sleep || sleep;
  for (let attempt = 0; ; attempt++) {
    if (!opts.sleep) await slot();
    const r = await fetchImpl(API + path, { headers: { "x-api-key": key, Accept: "application/json", "Accept-Language": "en" } });
    let daily = false;
    if (r.status === 429) { try { daily = /limit exceeded/i.test(await r.clone().text()); } catch (_) {} }
    if (hook) { try { hook(r.status, daily); } catch (_) {} }
    if (daily) { const e = new Error(dailyMsg); e.status = 429; e.daily = true; throw e; }
    if (r.status === 404) return null;
    if (r.status === 429 && attempt < 3) { await wait(1200 * (attempt + 1)); continue; }
    if (!r.ok) { const e = new Error(r.status === 429 ? "setlist.fm is busy, try again in a minute" : `setlist.fm error ${r.status}`); e.status = r.status === 429 ? 429 : 502; throw e; }
    return r.json();
  }
}
const iso = d => { const [dd, mm, yy] = String(d || "").split("-"); return yy && mm && dd ? `${yy}-${mm}-${dd}` : ""; };
const dmy = isoDate => { const [y, m, d] = String(isoDate).split("-"); return `${d}-${m}-${y}`; };
function mapSetlist(x){
  const v = x.venue || {}, c = v.city || {};
  const songs = [];
  for (const set of ((x.sets || {}).set || [])) for (const s of (set.song || [])) if (s && s.name) songs.push(s.name + (s.tape ? " (tape)" : ""));
  return { id: x.id, date: iso(x.eventDate), artist: (x.artist || {}).name || "", venue: v.name || "", city: [c.name, c.stateCode || (c.country || {}).code].filter(Boolean).join(", "),
    tour: (x.tour || {}).name || "", songs, url: x.url || "", encore: ((x.sets || {}).set || []).some(t => t && t.encore) };
}
async function findSetlist(key, artist, date, fetchImpl, opts){
  if (!artist || !/^\d{4}-\d{2}-\d{2}$/.test(date)) { const e = new Error("need a band and a date"); e.status = 400; throw e; }
  const j = await get(key, `/search/setlists?artistName=${encodeURIComponent(artist)}&date=${dmy(date)}&p=1`, fetchImpl, opts);
  const list = ((j && j.setlist) || []).map(mapSetlist).filter(s => s.songs.length);
  return { setlist: list[0] || null };
}
async function attended(key, username, fetchImpl, pause = ms => new Promise(r => setTimeout(r, ms))){
  if (!/^[\w.-]{2,40}$/.test(username)) { const e = new Error("that doesn't look like a setlist.fm username"); e.status = 400; throw e; }
  const out = [];
  for (let p = 1; p <= 20; p++) {
    const j = await get(key, `/user/${encodeURIComponent(username)}/attended?p=${p}`, fetchImpl);
    if (!j) { if (p === 1) { const e = new Error("no setlist.fm user with that name (or their attended list is private)"); e.status = 404; throw e; } break; }
    out.push(...(j.setlist || []).map(mapSetlist));
    if (p * (j.itemsPerPage || 20) >= (j.total || 0)) break;
    await pause(550); // setlist.fm allows about 2 requests a second
  }
  // group sets from the same night (one per band) into one show
  const shows = new Map();
  for (const s of out) {
    const k = s.date + "|" + s.venue.toLowerCase();
    const g = shows.get(k) || { date: s.date, venue: s.venue, city: s.city, tour: "", bands: [], songs: {} }; shows.set(k, g);
    if (s.artist && !g.bands.includes(s.artist)) g.bands.push(s.artist);
    if (s.tour && !g.tour) g.tour = s.tour;
    if (s.songs.length) g.songs[s.artist] = s.songs;
  }
  return { shows: [...shows.values()].sort((a, b) => b.date.localeCompare(a.date)) };
}
// ---- Past shows finder (Discover -> Past shows) ----
const normName = b => String(b || "").toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, "");
// Pick the artist people mean: exact name match first (setlist.fm "relevance" can rank a tribute act higher).
async function findArtist(key, name, fetchImpl){
  const j = await get(key, `/search/artists?artistName=${encodeURIComponent(name)}&sort=relevance&p=1`, fetchImpl);
  const list = (j && j.artist) || [];
  const want = normName(name);
  return list.find(a => normName(a.name) === want) || list[0] || null;
}
/* A night with a big bill (or a festival name) is a festival day, not a tour stop: everyone at the venue isn't a tour partner. */
const FEST_RE = /\b(festival|fest)\b/i;
const festNight = sets => sets.length && (new Set(sets.map(x => normName(x.artist))).size > 6 || sets.some(x => FEST_RE.test(x.venue) || FEST_RE.test(x.tour)));
function mapPast(x){
  const v = x.venue || {}, c = v.city || {}, songs = ((x.sets || {}).set || []).reduce((n, s) => n + ((s.song || []).length), 0);
  return { id: x.id, date: iso(x.eventDate), artist: (x.artist || {}).name || "", venue: v.name || "", venueId: v.id || "",
    city: [c.name, c.stateCode || (c.country || {}).code].filter(Boolean).join(", "), country: (c.country || {}).code || "",
    tour: (x.tour || {}).name || "", songs, url: x.url || "" };
}
// A band's shows at a place someone remembers: the venue by name first, then the same words as a city.
async function pastAt(key, { artist, mbid, venue }, fetchImpl, pause = ms => new Promise(r => setTimeout(r, ms))){
  for (const field of ["venueName", "cityName"]) {
    const shows = []; let total = 0;
    for (let p = 1; p <= 2; p++) {
      const j = await get(key, `/search/setlists?artistMbid=${mbid}&${field}=${encodeURIComponent(venue)}&p=${p}`, fetchImpl); if (!j) break;
      total = j.total || 0; shows.push(...(j.setlist || []).map(mapPast).filter(s => s.date)); if (p * (j.itemsPerPage || 20) >= total) break; await pause(550);
    }
    if (shows.length) return { artist, mbid, venue, shows: shows.sort((a, b) => b.date.localeCompare(a.date)), total, more: false };
  }
  return { artist, mbid, venue, shows: [], total: 0, more: false };
}
// One "page" here = up to 3 setlist.fm pages (60 shows), newest first.
async function pastShows(key, { artist, mbid, year, page = 1 }, fetchImpl, pause = ms => new Promise(r => setTimeout(r, ms))){
  if (!mbid) {
    if (!String(artist || "").trim()) { const e = new Error("type a band name"); e.status = 400; throw e; }
    const a = await findArtist(key, artist, fetchImpl);
    if (!a) return { artist: artist, mbid: "", shows: [], more: false, total: 0 };
    mbid = a.mbid; artist = a.name;
  }
  const y = /^\d{4}$/.test(String(year || "")) ? String(year) : "";
  const shows = []; let total = 0, last = 0;
  for (let k = 0; k < 3; k++) {
    const p = (page - 1) * 3 + k + 1;
    const j = await get(key, y ? `/search/setlists?artistMbid=${mbid}&year=${y}&p=${p}` : `/artist/${mbid}/setlists?p=${p}`, fetchImpl);
    if (!j) break;
    total = j.total || 0; last = p;
    shows.push(...(j.setlist || []).map(mapPast).filter(s => s.date));
    if (p * (j.itemsPerPage || 20) >= total) break;
    await pause(550);
  }
  const per = 20;
  return { artist, mbid, year: y, page, shows, total, more: last * per < total };
}
/* Bands someone has toured with, from setlist.fm. Their recent setlists give their named tours. For each tour
   (newest 8): setlist.fm's tour search finds other bands' sets tagged with the same tour name, and one sampled
   night gives the full bill; a band counts as on the tour only if it played one of the same nights (same date
   and venue), so two unrelated "North American Tour 2023"s don't get mixed. About 20 calls; the caller caches. */
async function bandTours(key, band, fetchImpl, pause = ms => new Promise(r => setTimeout(r, ms))){
  const a = await findArtist(key, band, fetchImpl); if (!a) return { artist: band, tours: [], partners: [] };
  const nights = [];
  for (let p = 1; p <= 3; p++) {
    const j = await get(key, `/artist/${a.mbid}/setlists?p=${p}`, fetchImpl); if (!j) break;
    nights.push(...(j.setlist || []).map(mapPast).filter(x => x.date));
    if (p * (j.itemsPerPage || 20) >= (j.total || 0)) break;
  }
  const tours = new Map();
  for (const n of nights) { if (!n.tour) continue; const k = normName(n.tour); const t = tours.get(k) || { name: n.tour, nights: [] }; t.nights.push(n); tours.set(k, t); }
  const list = [...tours.values()].sort((x, y) => y.nights[0].date.localeCompare(x.nights[0].date)).slice(0, 8);
  const me = normName(a.name), partners = new Map();
  const add = (artist, t, date) => { const k = normName(artist); if (!k || k === me) return;
    const e = partners.get(k) || { band: artist, tours: new Map() }; const x = e.tours.get(t.name) || { name: t.name, nights: new Set() }; x.nights.add(date); e.tours.set(t.name, x); partners.set(k, e); };
  for (const t of list) { if (FEST_RE.test(t.name)) continue;
    const mine = new Set(t.nights.map(n => n.date + "|" + n.venueId));
    try { const j = await get(key, `/search/setlists?tourName=${encodeURIComponent(t.name)}&p=1`, fetchImpl);
      for (const x of ((j && j.setlist) || []).map(mapPast)) if (mine.has(x.date + "|" + x.venueId)) add(x.artist, t, x.date); } catch (_) {}
    const sorted = t.nights.slice().sort((x, y) => x.date.localeCompare(y.date)), sample = [sorted[Math.floor(sorted.length / 2)]].filter(n => n && n.venueId);
    for (const n of sample) { try { const j = await get(key, `/search/setlists?venueId=${n.venueId}&date=${dmy(n.date)}&p=1`, fetchImpl);
      const sets = ((j && j.setlist) || []).map(mapPast); if (!festNight(sets)) for (const x of sets) add(x.artist, t, n.date); } catch (_) {} }
  }
  const tourOut = list.map(t => { const d = t.nights.map(n => n.date).sort(); return { name: t.name, first: d[0], last: d[d.length - 1], shows: d.length }; });
  const byName = new Map(tourOut.map(t => [t.name, t]));
  const out = [...partners.values()].map(e => ({ band: e.band, tours: [...e.tours.values()].map(x => ({ ...byName.get(x.name), together: x.nights.size })).sort((p, q) => q.last.localeCompare(p.last)) }))
    .sort((p, q) => q.tours.length - p.tours.length || q.tours[0].last.localeCompare(p.tours[0].last)).slice(0, 40);
  return cleanTours({ artist: a.name, mbid: a.mbid, tours: tourOut, partners: out, checked: nights.length });
}
/* Deep tour history (admin page): the same matching as bandTours, but over a band's whole setlist.fm history,
   run in small steps so each request stays short. `st` is plain data the caller saves between steps:
   { artist, mbid, page, pages, nights: [[date, venueId, tour]], tours: [names], next, partners: { key: {band, t: {tour: [dates]}} } } */
async function deepStart(key, band, fetchImpl){
  const a = await findArtist(key, band, fetchImpl); if (!a) return null;
  return { artist: a.name, mbid: a.mbid, page: 0, pages: 0, total: 0, nights: [], tours: [], next: 0, partners: {}, calls: 1 };
}
async function deepPages(key, st, fetchImpl, n = 8){
  for (let k = 0; k < n; k++) {
    const p = st.page + 1, j = await get(key, `/artist/${st.mbid}/setlists?p=${p}`, fetchImpl); st.calls++;
    if (!j) { st.pages = st.page; break; }
    st.total = j.total || 0; st.pages = Math.ceil(st.total / (j.itemsPerPage || 20)); st.page = p;
    for (const x of (j.setlist || []).map(mapPast)) if (x.date) st.nights.push([x.date, x.venueId, x.tour]);
    if (p >= st.pages) break;
  }
  if (st.page >= st.pages) { const seen = new Map(); for (const [d, , t] of st.nights) if (t) { const k = normName(t); const e = seen.get(k); if (!e || d > e.d) seen.set(k, { n: t, d }); }
    st.tours = [...seen.values()].sort((x, y) => y.d.localeCompare(x.d)).map(x => x.n); }
  return st;
}
async function deepTours(key, st, fetchImpl, n = 3){
  const me = normName(st.artist);
  const add = (artist, tour, date) => { const k = normName(artist); if (!k || k === me) return; const e = st.partners[k] || (st.partners[k] = { band: artist, t: {} }); const l = e.t[tour] || (e.t[tour] = []); if (!l.includes(date)) l.push(date); };
  for (let k = 0; k < n && st.next < st.tours.length; k++, st.next++) {
    const tour = st.tours[st.next]; if (FEST_RE.test(tour)) continue; const tk = normName(tour), mine = st.nights.filter(x => x[2] && normName(x[2]) === tk), keys = new Set(mine.map(x => x[0] + "|" + x[1]));
    for (let p = 1; p <= 3; p++) { let j; try { j = await get(key, `/search/setlists?tourName=${encodeURIComponent(tour)}&p=${p}`, fetchImpl); } catch (_) { break; } st.calls++;
      const sets = ((j && j.setlist) || []).map(mapPast); for (const x of sets) if (keys.has(x.date + "|" + x.venueId)) add(x.artist, tour, x.date);
      if (!j || p * (j.itemsPerPage || 20) >= (j.total || 0)) break; }
    // Full bills for up to 3 nights spread across the tour (start, middle, end).
    const sorted = mine.slice().sort((x, y) => x[0].localeCompare(y[0])), pick = [...new Set([0, Math.floor(sorted.length / 2), sorted.length - 1])].map(i => sorted[i]).filter(x => x && x[1]);
    for (const [d, v] of pick) { try { const j = await get(key, `/search/setlists?venueId=${v}&date=${dmy(d)}&p=1`, fetchImpl); st.calls++; const sets = ((j && j.setlist) || []).map(mapPast); if (!festNight(sets)) for (const x of sets) add(x.artist, tour, d); } catch (_) {} }
  }
  return st;
}
function deepResult(st){
  const by = new Map(); for (const [d, , t] of st.nights) if (t) { const k = normName(t); const e = by.get(k) || { name: t, ds: [] }; e.ds.push(d); by.set(k, e); }
  const tours = st.tours.map(n => { const e = by.get(normName(n)) || { ds: [] }, d = e.ds.sort(); return { name: n, first: d[0] || "", last: d[d.length - 1] || "", shows: d.length }; });
  const tb = new Map(tours.map(t => [t.name, t]));
  const partners = Object.values(st.partners).map(e => ({ band: e.band, tours: Object.entries(e.t).map(([n, ds]) => ({ ...tb.get(n), together: ds.length })).filter(t => t.name).sort((a, b) => b.last.localeCompare(a.last)) }))
    .filter(p => p.tours.length).sort((a, b) => b.tours.length - a.tours.length || b.tours[0].last.localeCompare(a.tours[0].last));
  return cleanTours({ artist: st.artist, mbid: st.mbid, tours, partners, checked: st.nights.length, deep: true });
}

/* The same tour often appears under slightly different names ("Impericon Never Say Die! Tour" and "… Tour 2022",
   "Darker Still USA 2023 Tour"). Names are compared without years, "tour", region words and punctuation, and
   tours with the same core name within a year of each other count as one. */
const TOUR_NOISE = /\b(?:19|20)\d{2}\b|\b(?:the|tour|tours|north|american|america|usa|us|na|eu|europe|european|uk|leg|part|pt|world|headline|headlining|dates|edition|run)\b/g;
const tourKey = n => String(n || "").toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").replace(TOUR_NOISE, " ").replace(/\s+/g, " ").trim() || String(n || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
const tourDay = d => d ? Date.parse(d + "T12:00:00Z") / 864e5 : NaN;
function mergeTours(list){
  const out = [];
  for (const t of list.slice().sort((a, b) => (a.first || "").localeCompare(b.first || ""))) {
    const k = tourKey(t.name), hit = out.find(o => o._k === k && (!(o.last && t.first) || tourDay(t.first) - tourDay(o.last) <= 365));
    if (!hit) { out.push({ ...t, _k: k, _n: { [t.name]: t.shows || 0 } }); continue; }
    hit._n[t.name] = (hit._n[t.name] || 0) + (t.shows || 0);
    if (t.first && (!hit.first || t.first < hit.first)) hit.first = t.first; if (t.last && (!hit.last || t.last > hit.last)) hit.last = t.last;
    hit.shows = (hit.shows || 0) + (t.shows || 0); if (t.together || hit.together) hit.together = (hit.together || 0) + (t.together || 0); if (t.upcoming) hit.upcoming = true;
  }
  // Keep the name used most, or the shorter one on a tie.
  return out.map(({ _k, _n, ...t }) => ({ ...t, name: Object.entries(_n).sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0] }));
}
// Apply mergeTours to a saved "Toured with" result (also fixes results saved before this existed).
function cleanTours(r){
  if (!r || !Array.isArray(r.partners)) return r;
  const partners = r.partners.map(p => ({ ...p, tours: mergeTours(p.tours || []).sort((a, b) => (b.last || "").localeCompare(a.last || "")) }))
    .sort((a, b) => b.tours.length - a.tours.length || (b.tours[0] && a.tours[0] ? (b.tours[0].last || "").localeCompare(a.tours[0].last || "") : 0));
  return { ...r, tours: mergeTours(r.tours || []), partners };
}
// Everyone who played one venue on one night (for the full bill and their setlists).
async function pastNight(key, { venueId, date }, fetchImpl){
  if (!/^[0-9a-f]{6,12}$/i.test(String(venueId || "")) || !/^\d{4}-\d{2}-\d{2}$/.test(String(date || ""))) { const e = new Error("need a venue and a date"); e.status = 400; throw e; }
  const j = await get(key, `/search/setlists?venueId=${venueId}&date=${dmy(date)}&p=1`, fetchImpl);
  const sets = ((j && j.setlist) || []).map(mapSetlist);
  const bands = []; const songs = {}, enc = new Set(), tours = []; let tour = "";
  for (const s of sets) { if (s.artist && !bands.includes(s.artist)) bands.push(s.artist); if (s.songs.length) songs[s.artist] = s.songs; if (s.encore) enc.add(s.artist);
    if (s.tour) { if (!tour) tour = s.tour; if (!tours.includes(s.tour)) tours.push(s.tour); } }
  /* Who headlined. Song count alone gets it wrong (a grind band can play 25 one-minute songs as the opener), so first:
     bands the tour is named after ("Fit For An Autopsy & The Acacia Strain Tour"), in the order the name lists them;
     then bands that played an encore; song count only breaks ties. sure = one of those first two signals decided it. */
  const nk = b => String(b || "").toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, ""), tk = tours.map(nk);
  const named = b => { const k = nk(b); if (k.length < 3) return -1; for (const t of tk) { const i = t.indexOf(k); if (i >= 0) return i; } return -1; };
  const at = new Map(bands.map(b => [b, named(b)]));
  const rank = b => at.get(b) >= 0 ? 2 : enc.has(b) ? 1 : 0;
  bands.sort((a, b) => rank(b) - rank(a) || (rank(a) === 2 ? at.get(a) - at.get(b) : 0) || (songs[b] || []).length - (songs[a] || []).length);
  const top = bands.filter(b => rank(b) === 2);
  const sure = bands.length > 0 && rank(bands[0]) > 0 && (bands.length === 1 || rank(bands[0]) > rank(bands[bands.length - 1]));
  const coHead = top.length >= 2 && tours.some(t => /&|\band\b|\bx\b|\+|\/|co-?headlin/i.test(t));
  return { bands, songs, tour, sure, coHead, url: (sets.find(s => s.songs.length) || sets[0] || {}).url || "" };
}
/* Shared setlist cache (setlistCache/{date}__{band}): once anyone looks up a band's set for a night, everyone
   who logged that show gets it without another call. Found sets are kept; "not posted yet" is re-checked
   after 12 hours, since people add setlists in the days after a show. */
const normKey = b => String(b || "").toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, "").slice(0, 80) || "x";
async function cachedSetlist(db, key, artist, date, { cacheOnly = false, fetchImpl, opts, now = Date.now() } = {}){
  const ref = db.doc(`setlistCache/${date}__${normKey(artist)}`), c = await ref.get();
  if (c.exists) { const x = c.data(); if (x.setlist || now - (x.at || 0) < 12 * 36e5) return { setlist: x.setlist || null, cached: true }; }
  if (cacheOnly) return { setlist: null, cached: false, unknown: true };
  const r = await findSetlist(key, artist, date, fetchImpl, opts);
  await ref.set({ setlist: r.setlist ? { songs: r.setlist.songs, url: r.setlist.url, artist: r.setlist.artist } : null, at: now, date, band: artist });
  return { setlist: r.setlist, cached: false };
}
/* A band's recent nights (for the band page, shown only when someone taps to reveal it): their latest
   setlist and how often each song came up across their last several shows. Cached a day per band. */
async function recentSetlists(db, key, band, { fetchImpl, opts, now = Date.now() } = {}){
  const ref = db.doc(`setlistCache/recent__${normKey(band)}`), c = await ref.get();
  if (c.exists && now - (c.data().at || 0) < 24 * 36e5) return c.data().data;
  const j = await get(key, `/search/setlists?artistName=${encodeURIComponent(band)}&p=1&sort=relevance`, fetchImpl, opts);
  const want = normKey(band);
  const list = ((j && j.setlist) || []).map(mapSetlist).filter(x => normKey(x.artist) === want && x.songs.length).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10);
  const count = new Map(); for (const x of list) for (const sg of new Set(x.songs.filter(s => !/\(tape\)$/.test(s)))) count.set(sg, (count.get(sg) || 0) + 1);
  const data = list.length ? { last: { date: list[0].date, venue: list[0].venue, city: list[0].city, tour: list[0].tour, songs: list[0].songs, url: list[0].url },
    top: [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 12), of: list.length, since: list[list.length - 1].date } : null;
  await ref.set({ data, at: now, band });
  return data;
}

/* No setlist for a band's night? Find the closest other night on the same run that has one.
   Looks a few pages back through that year (newest first) for nights within 60 days, prefers the
   same tour as the closest one, and returns the best pick plus a few others. Cached per band + date. */
const dayGap = (a, b) => Math.abs((Date.parse(a) - Date.parse(b)) / 864e5);
async function nearbySetlists(db, key, band, date, { fetchImpl, opts, now = Date.now() } = {}){
  if (!band || !/^\d{4}-\d{2}-\d{2}$/.test(date)) { const e = new Error("need a band and a date"); e.status = 400; throw e; }
  const ref = db.doc(`setlistCache/near2__${date}__${normKey(band)}`), c = await ref.get();
  if (c.exists) { const x = c.data(); if (now - (x.at || 0) < (x.data ? 7 : 1) * 864e5) return x.data; }
  const want = normKey(band), found = new Map(), years = [Number(date.slice(0, 4))];
  if (date.slice(5) <= "02-28") years.push(years[0] - 1); if (date.slice(5) >= "11-01") years.push(years[0] + 1);
  for (const y of years) for (let p = 1; p <= 3; p++) {
    const j = await get(key, `/search/setlists?artistName=${encodeURIComponent(band)}&year=${y}&p=${p}`, fetchImpl, opts);
    const list = ((j && j.setlist) || []).map(mapSetlist);
    for (const x of list) if (normKey(x.artist) === want && x.songs.length && x.date !== date && dayGap(x.date, date) <= 60) found.set(x.id, x);
    const dates = list.map(x => x.date).filter(Boolean).sort();
    if (!list.length || list.length < 20 || (dates[0] && dates[0] < date && dayGap(dates[0], date) > 60)) break;
  }
  const all = [...found.values()].sort((a, b) => dayGap(a.date, date) - dayGap(b.date, date));
  const closest = all[0];
  // The run this night most likely belonged to: the tour name that shows up most within three weeks of it.
  const tc = new Map(); for (const x of all) if (x.tour && dayGap(x.date, date) <= 21) tc.set(x.tour, (tc.get(x.tour) || 0) + 1);
  const tour = [...tc.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || (all[0] && all[0].tour), rank = x => dayGap(x.date, date) + (tour && x.tour !== tour ? 45 : 0);
  const top = all.sort((a, b) => rank(a) - rank(b)).slice(0, 4); if (closest && !top.includes(closest)) top[top.length - 1] = closest; // the nearest date is always offered
  const pick = top.map(x => ({ date: x.date, venue: x.venue, city: x.city, tour: x.tour, songs: x.songs, url: x.url }));
  const data = pick.length ? { picks: pick } : null;
  await ref.set({ data, at: now, band, date });
  return data;
}

/* New-show helper: given a band and a past date, the night as setlist.fm has it — venue, city, tour and everyone
   on the bill at that venue that night (biggest sets first). Cached per band + date (found: kept; not found: 12h). */
async function nightMatch(db, key, band, date, { fetchImpl, opts, now = Date.now() } = {}){
  if (!band || !/^\d{4}-\d{2}-\d{2}$/.test(date)) { const e = new Error("need a band and a date"); e.status = 400; throw e; }
  const ref = db.doc(`setlistCache/match__${date}__${normKey(band)}`), c = await ref.get();
  if (c.exists && (c.data().data || now - (c.data().at || 0) < 12 * 3600e3)) return c.data().data || null;
  const j = await get(key, `/search/setlists?artistName=${encodeURIComponent(band)}&date=${dmy(date)}&p=1`, fetchImpl, opts);
  const raw = ((j && j.setlist) || []), want = normKey(band);
  const hit = raw.find(x => normKey((x.artist || {}).name) === want) || raw[0];
  let data = null;
  if (hit) {
    const m = mapSetlist(hit), vid = (hit.venue || {}).id, bill = [];
    if (vid) { const v = await get(key, `/search/setlists?venueId=${encodeURIComponent(vid)}&date=${dmy(date)}&p=1`, fetchImpl, opts);
      for (const x of ((v && v.setlist) || [])) { const y = mapSetlist(x); if (y.artist && !bill.some(b => normKey(b.a) === normKey(y.artist))) bill.push({ a: y.artist, n: y.songs.length, t: y.tour }); } }
    if (!bill.some(b => normKey(b.a) === normKey(m.artist))) bill.push({ a: m.artist, n: m.songs.length, t: m.tour });
    bill.sort((a, b) => b.n - a.n);
    data = { date, lineup: bill.map(b => b.a).slice(0, 10), venue: m.venue, city: m.city, tour: (bill[0] && bill[0].t) || m.tour || "", url: m.url };
  }
  await ref.set({ data, at: now, band, date });
  return data;
}
// A venue as setlist.fm names it: same name (ignoring case, punctuation and "The") and, when given, the same city.
async function findVenue(key, name, city, fetchImpl){
  const vk = v => String(v || "").toLowerCase().replace(/\(.*?\)/g, "").replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, "");
  const j = await get(key, `/search/venues?name=${encodeURIComponent(name)}&p=1`, fetchImpl), cityName = String(city || "").split(",")[0].trim().toLowerCase();
  const list = ((j && j.venue) || []).filter(v => vk(v.name) === vk(name));
  return list.find(v => cityName && String((v.city || {}).name || "").toLowerCase() === cityName) || (cityName ? null : list[0]) || null;
}
module.exports = { pastAt, findVenue, onCall, DAILY, cleanTours, mergeTours, tourKey, deepStart, deepPages, deepTours, deepResult, bandTours, nightMatch, nearbySetlists, recentSetlists, cachedSetlist, normKey, findSetlist, attended, mapSetlist, pastShows, pastNight, findArtist, mapPast };
