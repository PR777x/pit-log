/* ---------- Discover: upcoming tours from the daily catalog ----------
   Dates are grouped into one card per tour (by headliner; co-headliners in either order count as one).
   A card is flagged when the tour plays a venue you've been to; expanding it lists the dates with
   those venues first. Tours you already have a date for are hidden by default, and any tour can be
   hidden for good ("Don't show this tour"), which is saved to your profile so it sticks after refreshes. */
const DISC = { months: null, data: new Map(), meta: null, split: false, states: null, groups: [], open: new Set(), limit: 25 };
S.disc = { mode: "foryou", q: "", st: "", g: "", sort: "listed", minDates: 1, sameTour: false, showHidden: false };
const DMODES = [["all", "All bands"], ["foryou", "For you"], ["mine", "My bands"], ["seen", "Seen"], ["bucket", "Bucket list"], ["following", "Following"]];
try {
  const m = localStorage.getItem("pitlog.discMode"); if (DMODES.some(x => x[0] === m)) S.disc.mode = m;
  if (localStorage.getItem("pitlog.discView") === "past") S.disc.view = "past";
  S.feedSort = (v => ({ date: "dateDesc", added: "recent" })[v] || (["recent", "relevant", "dateDesc", "dateAsc"].includes(v) ? v : "recent"))(localStorage.getItem("pitlog.feedSort"));
  const md = Number(localStorage.getItem("pitlog.discMin")); if (md > 1) S.disc.minDates = md;
  const so = localStorage.getItem("pitlog.discSort"); if (so) S.disc.sort = so;
  S.disc.sameTour = localStorage.getItem("pitlog.discTour") === "1";
  const dst = localStorage.getItem("pitlog.discSt"); if (dst === "near" || dst === "" || /^[A-Z]{2}$/.test(dst || "")) { S.disc.st = dst; S.disc.stSet = true; }
  const dg = localStorage.getItem("pitlog.discG"); if (["", "Metal", "Rock", "Alternative", "Punk"].includes(dg)) S.disc.g = dg;
} catch (_) {}
const DSORTS = [["listed", "Recently listed"], ["soon", "Earliest show date"], ["late", "Latest show date"], ["band", "Band A–Z"], ["tour", "Tour name A–Z"], ["genre", "Genre"]];
// Load every month at once so each tour card has all its dates (a handful of small reads per visit).
/* Catalog: "2026-12" docs hold the original region; "2026-12_PA" docs hold one state each (newer catalog).
   Only the states the current filter needs are downloaded. */
const NEIGHBORS = { AL:"FL GA MS TN", AZ:"CA CO NM NV UT", AR:"LA MO MS OK TN TX", CA:"AZ NV OR", CO:"AZ KS NE NM OK UT WY", CT:"MA NY RI", DE:"MD NJ PA", DC:"MD VA",
  FL:"AL GA", GA:"AL FL NC SC TN", ID:"MT NV OR UT WA WY", IL:"IA IN KY MO WI", IN:"IL KY MI OH", IA:"IL MN MO NE SD WI", KS:"CO MO NE OK", KY:"IL IN MO OH TN VA WV",
  LA:"AR MS TX", ME:"NH", MD:"DE PA VA WV DC", MA:"CT NH NY RI VT", MI:"IN OH WI", MN:"IA ND SD WI", MS:"AL AR LA TN", MO:"AR IA IL KS KY NE OK TN", MT:"ID ND SD WY",
  NE:"CO IA KS MO SD WY", NV:"AZ CA ID OR UT", NH:"MA ME VT", NJ:"DE NY PA", NM:"AZ CO OK TX UT", NY:"CT MA NJ PA VT", NC:"GA SC TN VA", ND:"MN MT SD", OH:"IN KY MI PA WV",
  OK:"AR CO KS MO NM TX", OR:"CA ID NV WA", PA:"DE MD NJ NY OH WV", RI:"CT MA", SC:"GA NC", SD:"IA MN MT ND NE WY", TN:"AL AR GA KY MO MS NC VA", TX:"AR LA NM OK",
  UT:"AZ CO ID NM NV WY", VT:"MA NH NY", VA:"KY MD NC TN WV DC", WA:"ID OR", WV:"KY MD OH PA VA", WI:"IA IL MI MN", WY:"CO ID MT NE SD UT" };
const nearStates = (st, miles) => [st, ...(Number(miles) >= 40 && NEIGHBORS[st] ? NEIGHBORS[st].split(" ") : [])];
const BASE_STATES = ["PA", "NJ", "DE", "NY"];
function discStates(st){
  const avail = DISC.states && DISC.states.length ? DISC.states : BASE_STATES; st = st === undefined ? S.disc.st : st;
  if (st === "near" && S.home && S.home.state) { const w = nearStates(S.home.state, S.home.radius); return avail.filter(x => w.includes(x)); }
  if (st && st !== "near") return [st];
  return avail;
}
// Every state is in the catalog now, so "All states" would mean hundreds of documents. It loads the next 3 months
// unless you ask for later ones; a set area (a few states) loads everything.
const ALLSTATE_MONTHS = 3;
const discLimited = st => discStates(st).length > 12 && !DISC.allMonths;
function discKeys(st){
  if (!DISC.split) return (DISC.months || []).map(x => x.m);
  const want = discStates(st), months = discLimited(st) ? (DISC.months || []).slice(0, ALLSTATE_MONTHS) : (DISC.months || []);
  return months.flatMap(x => want.filter(w => x.st && x.st[w]).map(w => `${x.m}_${w}`));
}
const discRows = st => discKeys(st).flatMap(k => DISC.data.get(k) || []);
// area: work out which states to load as if this were your area (Home, before you have one).
function loadDiscover(st, area){
  const keys = () => area ? withArea(area, () => discKeys("near")) : discKeys(st);
  if (!DISC.meta) DISC.meta = (async () => {
    const d = await getDoc(doc(fdb, "catalogMeta", "months"));
    const list = d.exists() ? (d.data().list || []).filter(x => x.m >= todayISO.slice(0, 7)) : [];
    DISC.split = list.some(x => x.st && Object.keys(x.st).length);
    DISC.states = [...new Set(list.flatMap(x => Object.keys(x.st || {})))].filter(x => x !== "XX").sort();
    DISC.months = list;
  })().catch(e => { console.warn("discover", e); DISC.months = DISC.months || []; DISC.meta = null; });
  return DISC.meta.then(() => Promise.all(keys().filter(k => !DISC.data.has(k)).map(async k => {
    try { const md = await getDoc(doc(fdb, "catalogMonths", k)); DISC.data.set(k, md.exists() ? JSON.parse(md.data().data || "[]") : []); } catch (e) { console.warn(e); DISC.data.set(k, []); } })));
}
/* ---------- Discover area: where you live and how far you'll travel ----------
   Saved to users/{uid}/prefs/home, which only you can read. A ZIP gives a town-centre point (not your address). */
const RADII = [25, 50, 100, 150, 250];
const radiusLabel = mi => KM() ? `${Math.round(Number(mi) * 1.609344)} km` : `${Math.round(Number(mi))} mi`;
const homeKey = () => "pitlog.home." + (ME && ME.uid);
const HOME_READY = { p: null }; // set at sign-in, so lists that depend on your area can wait for it
async function loadHome(){
  try { const c = JSON.parse(localStorage.getItem(homeKey()) || "null"); if (c && c.state) S.home = c; } catch (_) {}
  try { const d = await getDoc(doc(fdb, "users", ME.uid, "prefs", "home")); S.home = d.exists() && d.data().state ? d.data() : null; try { localStorage.setItem(homeKey(), JSON.stringify(S.home)); } catch (_) {} } catch (e) { console.warn("home", e); return; }
  if (S.home && !S.disc.stSet) S.disc.st = "near";
  if (S.tab === "disc" && S.disc.view !== "past" && S.disc.view !== "bands") renderDiscover();
}
async function saveHome(h){
  S.home = h; try { localStorage.setItem(homeKey(), JSON.stringify(h)); } catch (_) {}
  try { if (h) await setDoc(doc(fdb, "users", ME.uid, "prefs", "home"), { ...h, at: new Date().toISOString() }); else await deleteDoc(doc(fdb, "users", ME.uid, "prefs", "home")); }
  catch (e) { handleWriteErr(e); return; }
  S.disc.st = h ? "near" : ""; S.disc.stSet = true; try { localStorage.setItem("pitlog.discSt", S.disc.st); } catch (_) {}
  if (h && h.state) fetchArea(h.state);
  if (S.tab === "disc") renderDiscover(); else if (S.tab === "settings") renderSettings(); else redrawHome();
}
// Opening Discover without an area asks for one (then every 2 weeks after Not now). Home has its own card for it.
function askArea(){
  if (S.home || !ME || $("#modalRoot").innerHTML.trim() || S.open || S.tab !== "disc") return;
  let until = 0; try { until = Number(localStorage.getItem("pitlog.areaAsk." + ME.uid) || 0); } catch (_) {}
  if (until > Date.now()) return;
  homeAreaModal(true);
}
// Area saved: if that state's tour dates weren't refreshed yet today, fetch them now instead of tomorrow morning.
async function fetchArea(st){
  try {
    const r = await callAccount("areaFetch", { state: st });
    if (r && r.fetched) { DISC.meta = null; DISC.data = new Map(); hnewClear(); toast(`Tour dates for ${st} are in`, 2600); if (S.tab === "disc") renderDiscover(); else redrawHome(); }
  } catch (_) {}
}
function homeAreaModal(ask){
  const h = S.home || {}, root = $("#modalRoot"), states = Object.keys(NEIGHBORS).sort();
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Your area"><div class="mbox">
    <h3>${ask ? "Where do you catch shows?" : "Your area"}</h3>
    ${ask ? `<div class="ro">Set your ZIP and how far you'll travel. Discover then shows tours near you instead of every state, and tour alerts for your bucket list only cover shows you can actually get to.</div>` : ""}
    <div class="ro">We only keep the rough location of your ZIP code, and only you can see it.</div>
    <label class="field"><span class="lbl">ZIP code</span><input id="haZip" inputmode="numeric" maxlength="5" value="${esc(h.zip || "")}" placeholder="Ex: 19446" autocomplete="postal-code"></label>
    <label class="field"><span class="lbl">How far will you go?</span><select id="haRad">${RADII.map(r => `<option value="${r}" ${Number(h.radius || 100) === r ? "selected" : ""}>${radiusLabel(r)}</option>`).join("")}</select></label>
    <div class="ro" id="haMsg" role="status"></div>
    <details class="hastate"><summary class="ro">No ZIP? Pick a state instead</summary><select id="haState" aria-label="State"><option value="">Choose a state</option>${states.map(x => `<option ${h.state === x && !h.zip ? "selected" : ""}>${x}</option>`).join("")}</select></details>
    <div class="mbtns">${S.home ? `<button class="btn ghost" data-haclear>Clear</button>` : ""}<button class="btn ghost" data-hax>${ask ? "Not now" : "Cancel"}</button><button class="btn red" data-hasave>Save</button></div>
  </div></div>`;
  root.onclick = async e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.hasAttribute("data-hax")) { root.innerHTML = ""; root.onclick = null; if (ask) try { localStorage.setItem("pitlog.areaAsk." + ME.uid, String(Date.now() + 14 * 864e5)); } catch (_) {} }
    else if (b.hasAttribute("data-haclear")) { root.innerHTML = ""; root.onclick = null; await saveHome(null); toast("Area cleared"); }
    else if (b.hasAttribute("data-hasave")) {
      const zip = $("#haZip").value.trim(), radius = Number($("#haRad").value), st = $("#haState").value, msg = $("#haMsg");
      if (zip) {
        if (!/^\d{5}$/.test(zip)) { msg.textContent = "Enter a 5-digit ZIP code."; return; }
        b.disabled = true; msg.textContent = "Finding it…";
        try { const g = await callAccount("geoZip", { zip }); if (!g.state) throw new Error("We couldn't find that ZIP code");
          root.innerHTML = ""; root.onclick = null; await saveHome({ zip, lat: g.lat, lng: g.lng, state: g.state, place: g.place || "", radius }); toast(`Showing tours within ${radiusLabel(radius)} of ${g.place || zip}`, 3200); }
        catch (err) { b.disabled = false; msg.textContent = (err && err.message) || "Couldn't look that up. Try again, or pick a state."; }
      } else if (st) { root.innerHTML = ""; root.onclick = null; await saveHome({ state: st, radius: 0, lat: null, lng: null, zip: "", place: "" }); toast(`Showing tours in ${st}`); }
      else msg.textContent = "Enter a ZIP code or pick a state.";
    }
  };
  setTimeout(() => $("#haZip")?.focus(), 50);
}
// Distance in miles between two points (great-circle).
function milesBetween(a1, o1, a2, o2){ const R = 3958.8, r = x => x * Math.PI / 180, da = r(a2 - a1), dn = r(o2 - o1);
  const h = Math.sin(da / 2) ** 2 + Math.cos(r(a1)) * Math.cos(r(a2)) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.min(1, Math.sqrt(h))); }
const rowMiles = r => S.home && S.home.lat != null && r.a != null ? milesBetween(S.home.lat, S.home.lng, r.a, r.n) : null;
function inRadius(r){
  const h = S.home; if (!h) return true; const m = rowMiles(r);
  if (m != null && h.radius) return m <= Number(h.radius);
  return nearStates(h.state, h.radius).includes((String(r.y || "").match(/, ([A-Z]{2})$/) || [])[1]) && (!h.radius || (String(r.y || "").endsWith(", " + h.state)));
}
const tourGroupKey = (lu, co) => { const k = lu.map(normBand); return co && k[1] ? "c:" + [k[0], k[1]].sort().join("+") : "h:" + (k[0] || ""); };
const hiddenTours = () => (PROFILE && Array.isArray(PROFILE.hiddenTours) ? PROFILE.hiddenTours : []);
const venueKey = v => normV(String(v || "").replace(/\(.*?\)/g, ""));
function discContext(){
  const bucket = new Set(bucketOf(PROFILE).map(normBand)), fol = new Set(followOf(PROFILE).map(normBand)), past = S.shows.filter(s => !isUpcoming(s));
  const mine = new Set(past.flatMap(counted).map(normBand));
  const venues = myVenues();
  const crewSeen = new Map(), crewUp = [];
  for (const f of friendList()) for (const sh of (f.shows || [])) { for (const b of lineup(sh)) if (!crewSeen.has(normBand(b))) crewSeen.set(normBand(b), f.handle); if (isUpcoming(sh) && !sh.cancelled) crewUp.push({ sh, handle: f.handle, uid: f.uid }); }
  const myUp = new Set(); for (const s of S.shows) if (isUpcoming(s) && lineup(s).length) myUp.add(tourGroupKey(lineup(s), s.coHead));
  return { bucket, fol, mine, venues, crewSeen, crewUp, myUp, hidden: new Set(hiddenTours().map(h => h.k)) };
}
/* "Venues you've been to" must match the place too, not just the name: there are Fillmores in Philadelphia,
   San Francisco, Detroit and more. Same name (or one containing the other) AND the same city; when a city
   is spelled differently, the same state with an exact name match also counts. */
const placeOf = c => { const p = String(c || "").split(",").map(x => x.trim()).filter(Boolean);
  const st = p.length > 1 && /^[A-Za-z]{2}$/.test(p[p.length - 1]) ? p[p.length - 1].toUpperCase() : "";
  return { c: normV(p[0] || ""), st }; };
let MYV = null;
function myVenues(){
  if (MYV && MYV.src === S.shows) return MYV.list;
  const by = new Map();
  for (const s of S.shows) { if (!countsAsShow(s)) continue; const k = venueKey(s.venue); if (k.length < 3) continue; const pl = placeOf(s.city), id = k + "|" + pl.c + "|" + pl.st;
    const e = by.get(id) || { k, ...pl, n: 0 }; e.n++; by.set(id, e); }
  MYV = { src: S.shows, list: [...by.values()] }; return MYV.list;
}
function venueVisits(v, city, list){
  const k = venueKey(v); if (k.length < 3) return 0; const pl = placeOf(city); let n = 0;
  for (const e of list || myVenues()) {
    const nameExact = e.k === k, nameLike = nameExact || (e.k.length >= 5 && k.length >= 5 && (e.k.includes(k) || k.includes(e.k)));
    if (!nameLike) continue;
    const place = !pl.c && !pl.st ? true
      : !e.c && !e.st ? nameExact
      : e.c && pl.c && (e.c === pl.c || e.c.includes(pl.c) || pl.c.includes(e.c)) ? true
      : nameExact && e.st && pl.st && e.st === pl.st;
    if (place) n += e.n;
  }
  return n;
}
const pastVenue = (C, v, city) => venueVisits(v, city, C.venues);
/* Shows Ticketmaster doesn't list (small rooms, DIY, other sellers): any upcoming show your crew logged that isn't in the
   listings shows up here for you too, marked with who added it. One row per night. */
function crewRows0(C, rows){
  const by = new Map(); for (const r of rows) (by.get(r.d) || by.set(r.d, []).get(r.d)).push(r); const out = [];
  for (const { sh, handle, uid } of C.crewUp) { const lu = lineup(sh); if (!lu.length || isFest(sh)) continue;
    const same = r => (sh.venue && venueKey(r.v) === venueKey(sh.venue)) || (r.l || []).some(b => lu.some(x => normBand(x) === normBand(b)));
    if ((by.get(sh.date) || []).some(same)) continue; const had = out.find(r => r.d === sh.date && same(r)); if (had) { if (!had.crew.includes(handle)) had.crew.push(handle); if (!had.u) had.u = webUrl(sh.ticketUrl); continue; }
    out.push({ i: "crew_" + uid + "_" + sh.id, d: sh.date, h: "", l: lu, c: sh.coHead ? 1 : 0, v: sh.venue || "", y: sh.city || "", t: sh.tour || "", u: webUrl(sh.ticketUrl), g: "", s: "", f: Number(sh.addedAt) ? new Date(Number(sh.addedAt)).toISOString().slice(0, 10) : "", o: "", crew: [handle] }); }
  return out;
}
/* ---------- Who's playing: the little "i" on a listing ----------
   About two thirds of listings only name the headliner. When another date on the tour within six weeks names the openers,
   those are shown instead, marked as coming from that date. */
function nearBill(bills, date){
  const t = parse(date).dt, gap = b => Math.abs(parse(b.d).dt - t) / 864e5;
  const b = (bills || []).filter(x => gap(x) <= 42).sort((a, c) => gap(a) - gap(c) || c.l.length - a.l.length)[0]; return b ? { d: b.d, l: b.l.slice(1) } : null;
}
// A card stands for the whole tour: its next date near you that names the openers, or the first one.
const tipShow = g => g.dates.find(x => lineup(x).length > 1) || g.dates.find(x => x.also) || g.dates[0];
let SEENB = { src: null, set: null };
const seenBands = () => { if (SEENB.src !== S.shows) SEENB = { src: S.shows, set: new Set(S.shows.filter(countsAsShow).flatMap(counted).map(normBand)) }; return SEENB.set; };
function billTip(sh){
  const own = lineup(sh), from = own.length > 1 ? null : sh.also, names = from ? [...own, ...from.l] : own, h = headline(sh);
  const mark = b => { const k = trackOf(b); return k === "bucket" ? "Bucket list" : k === "follow" ? "Following" : seenBands().has(normBand(b)) ? "Seen" : ""; };
  return `<span class="iwrap bill"><button type="button" class="ibtn${names.length > 1 ? "" : " dim"}" data-itip aria-expanded="false" aria-label="Who's playing with ${esc(h)}, ${esc(shortDate(sh.date))}">i</button><span class="ipop" role="tooltip"><span class="lbl">Who's playing · ${esc(shortDate(sh.date))}</span>
    ${names.map(b => `<button type="button" class="billb" data-bandp="${esc(b)}"><b>${esc(b)}</b>${(m => m ? `<span>${m}</span>` : "")(mark(b))}</button>`).join("")}
    ${names.length < 2 ? `<span class="ro">No openers listed yet. They're often added closer to the show.</span>` : from ? `<span class="ro">Openers from the ${esc(shortDate(from.d))} date on this tour, so this night could differ.</span>` : own.length >= 8 ? `<span class="ro">There may be more on the full bill.</span>` : ""}</span></span>`;
}
function buildGroups(){
  const C = discContext(), d = S.disc, q = d.q.trim().toLowerCase(), groups = new Map(), listed = discRows();
  for (const r of [...listed, ...crewRows0(C, listed)]) {
    if (r.d < todayISO) continue;
    const key = tourGroupKey(r.l, r.c);
    const g = groups.get(key) || { key, dates: [], bills: [], all: 0, tours: new Map(), genres: new Map() }; groups.set(key, g);
    g.all++; if (r.l.length > 1 && r.l.length <= 5) g.bills.push({ d: r.d, l: r.l });
    // Card title comes from the fullest listing of the whole tour, so filters don't change it.
    if (!g.rep || r.l.length > g.rep.l.length || (r.l.length === g.rep.l.length && r.t && !g.rep.t)) g.rep = r;
    if (r.t) g.tours.set(r.t, (g.tours.get(r.t) || 0) + 1);
    if (r.g) g.genres.set(r.g, (g.genres.get(r.g) || 0) + 1);
    const noState = r.crew && !/, [A-Z]{2}$/.test(r.y || ""); // a crew-added show without a state still shows
    if (d.st === "near") { if (!noState && !inRadius(r)) continue; }
    else if (d.st && !noState && !(r.y || "").endsWith(", " + d.st)) continue;
    if (d.g && r.g !== d.g) continue;
    if (q && ![...r.l, r.v, r.y, r.t].join(" ").toLowerCase().includes(q)) continue;
    const sh = catShow({ id: r.i, date: r.d, lineup: r.l, coHead: !!r.c, venue: r.v, city: r.y, tour: r.t, url: r.u, time: r.h, status: r.s });
    sh.firstSeen = r.f || ""; sh.mi = rowMiles(r); sh.pv = pastVenue(C, r.v, r.y); sh.mine = haveShow(sh); sh.genre = r.g || ""; sh.onsale = r.o || ""; sh.crewAdded = r.crew || null;
    g.dates.push(sh);
  }
  const out = { shown: [], hiddenByMe: 0, hiddenGoing: 0, C };
  for (const g of groups.values()) {
    if (!g.dates.length) continue;
    const top = mostCommon(g.tours), r0 = g.rep;
    g.tour = top || ""; g.genre = mostCommon(g.genres) || ""; g.show = catShow({ id: r0.i, date: r0.d, lineup: r0.l, coHead: !!r0.c, venue: r0.v, city: r0.y, tour: g.tour, url: r0.u });
    g.dates.sort((a, b) => a.date.localeCompare(b.date)); for (const x of g.dates) x.also = lineup(x).length > 1 ? null : nearBill(g.bills, x.date);
    g.first = g.dates[0].date; g.last = g.dates[g.dates.length - 1].date;
    g.listed = g.dates.reduce((m, x) => x.firstSeen > m ? x.firstSeen : m, "");
    g.pv = g.dates.filter(x => x.pv); g.mine = g.dates.some(x => x.mine) || C.myUp.has(g.key);
    const keys = new Set(g.dates.flatMap(x => lineup(x)).map(normBand));
    g.bk = [...keys].some(k => C.bucket.has(k)); g.fol = !g.bk && [...keys].some(k => C.fol.has(k)); g.seen = [...keys].some(k => C.mine.has(k));
    g.crewSeen = [...keys].map(k => C.crewSeen.get(k)).find(Boolean) || "";
    g.crewGoing = [...new Set(C.crewUp.filter(x => g.dates.some(dt => dt.date === x.sh.date && lineup(x.sh).some(b => keys.has(normBand(b))))).map(x => x.handle))];
    g.crewAdded = [...new Set(g.dates.flatMap(x => x.crewAdded || []))];
    g.spare = C.crewUp.filter(x => (extraOf(x.sh) || {}).n > 0 && g.dates.some(dt => dt.date === x.sh.date && lineup(x.sh).some(b => keys.has(normBand(b))))).map(x => ({ handle: x.handle, uid: x.uid, id: x.sh.id, date: x.sh.date, n: x.sh.extra.n }));
    g.crewInt = friendList().filter(f => (f.interested || []).some(it => it && it.k === g.key)).map(f => f.handle);
    g.interested = myInterested().some(it => it.k === g.key);
    const nowIso = new Date().toISOString(); g.onsale = g.dates.map(x => x.onsale).filter(o => o && o > nowIso).sort()[0] || "";
    g.isNew = g.listed && g.listed >= addDaysIso(todayISO, -7);
    g.states = [...new Set(g.dates.map(x => (x.city.match(/, ([A-Z]{2})$/) || [])[1]).filter(Boolean))];
    if (C.hidden.has(g.key) && !d.showHidden) { out.hiddenByMe++; continue; }
    if (g.mine && !d.sameTour) { out.hiddenGoing++; continue; }
    if (d.mode === "foryou" && !(g.bk || g.fol || g.seen || g.crewSeen || g.crewGoing.length || g.pv.length || g.crewInt.length || g.interested)) continue;
    if (d.mode === "mine" && !(g.bk || g.fol || g.seen)) continue;
    if (d.mode === "seen" && !g.seen) continue;
    if (d.mode === "bucket" && !g.bk) continue;
    if (d.mode === "following" && !g.fol) continue;
    // Tour size counts every date in the region, not just the ones left after the state/genre/search filters.
    if (g.all < (d.minDates || 1)) { out.smallTours = (out.smallTours || 0) + 1; continue; }
    out.shown.push(g);
  }
  const name = g => (lineup(g.show)[0] || "").replace(/^the\s+/i, "").toLowerCase();
  const sorts = {
    listed: (a, b) => (b.listed || "").localeCompare(a.listed || "") || a.first.localeCompare(b.first),
    soon: (a, b) => a.first.localeCompare(b.first),
    late: (a, b) => b.last.localeCompare(a.last),
    band: (a, b) => name(a).localeCompare(name(b)) || a.first.localeCompare(b.first),
    tour: (a, b) => (!a.tour - !b.tour) || a.tour.localeCompare(b.tour) || name(a).localeCompare(name(b)),
    genre: (a, b) => (!a.genre - !b.genre) || a.genre.localeCompare(b.genre) || a.first.localeCompare(b.first),
  };
  // Within any sort, tours with a "for you" reason float up a little only in "Recently listed".
  out.shown.sort(sorts[d.sort] || sorts.listed);
  return out;
}
function mostCommon(map){ let best = "", n = 0; for (const [k, v] of map) if (v > n) { best = k; n = v; } return best; }
const dviewSeg = () => `<div class="seg big dview" role="group" aria-label="What to browse"><button data-dview="up" aria-pressed="${!["past", "bands"].includes(S.disc.view)}">Tours</button><button data-dview="bands" aria-pressed="${S.disc.view === "bands"}">Bands</button><button data-dview="past" aria-pressed="${S.disc.view === "past"}">Past shows</button></div>`;
function renderDiscover(){
  const d = S.disc;
  if (d.view === "past") return renderPast();
  if (d.view === "bands") return renderBands();
  // Clean layout: search + Filters on one line, one scrolling row of "which bands", and a one-line summary.
  // Everything else (where, sort, dates, genre, hidden tours) lives in the Filters sheet.
  $("#view").innerHTML = `<div class="disc">${dviewSeg()}
    ${d.gift ? `<div class="discnote giftnote"><b>Got tickets as a gift?</b> Search the band, find your date and tap <b>+ Add to my shows</b>. <button type="button" class="linkbtn" data-giftadd>Not listed? Type it in</button></div>` : ""}
    <div class="dsearch"><input class="search" id="dq" value="${esc(d.q)}" placeholder="Search band, tour, venue or city" autocapitalize="none" spellcheck="false" aria-label="Search tours">
      <button class="dfbtn${discFilterCount() ? " on" : ""}" data-dfilters aria-label="Filters${discFilterCount() ? `, ${discFilterCount()} on` : ""}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" fill="none"/></svg><span>Filters</span>${discFilterCount() ? `<span class="badge-n">${discFilterCount()}</span>` : ""}</button></div>
    <div class="dchips" role="group" aria-label="Which bands">${DMODES.map(([v, l]) => `<button class="dchip${d.mode === v ? " on" : ""}" data-dmode="${v}" aria-pressed="${d.mode === v}">${l}</button>`).join("")}</div>
    <div id="dres">${skel("tours", 4)}</div></div>`;
  loadDiscover().then(drawDiscover);
}
const discWhereLabel = () => { const st = S.disc.st; return st === "near" && S.home ? (S.home.radius ? `Within ${radiusLabel(S.home.radius)}` : `Near ${S.home.state}`) : st ? st : "All states"; };
function discFilterCount(){ const d = S.disc; return [d.st !== (S.home ? "near" : ""), d.sort && d.sort !== "listed", Number(d.minDates || 1) > 1, !!d.g, !!d.sameTour, !!d.showHidden].filter(Boolean).length; }
function discFilters(){
  const d = S.disc, root = $("#modalRoot"), states = DISC.states && DISC.states.length ? DISC.states : BASE_STATES;
  const chip = (attr, v, label, on) => `<button class="dchip${on ? " on" : ""}" data-${attr}="${esc(v)}" aria-pressed="${on}">${label}</button>`;
  root.innerHTML = `<div class="modal dsheetwrap" role="dialog" aria-modal="true" aria-label="Filters"><div class="mbox dsheet">
    <div class="dshead"><h3>Filters</h3><button class="linkbtn" data-freset>Reset</button></div>
    <div class="fgrp"><div class="lbl">Where</div><div class="fchips">${S.home ? chip("fst", "near", `📍 ${esc(S.home.radius ? "Within " + radiusLabel(S.home.radius) : "Near " + S.home.state)}`, d.st === "near") : ""}${chip("fst", "", "All states", !d.st)}${states.map(x => chip("fst", x, x, d.st === x)).join("")}</div>
      <button class="linkbtn" data-fhome>${S.home ? `Change your area (${esc(S.home.place || S.home.zip || S.home.state)})` : "📍 Set your area to see tours near you"}</button></div>
    <div class="fgrp"><div class="lbl">Sort</div><div class="fchips">${DSORTS.map(([v, l]) => chip("fsort", v, esc(l), (d.sort || "listed") === v)).join("")}</div></div>
    <div class="fgrp"><div class="lbl">Genre</div><div class="fchips">${[["", "All"], ["Metal", "Metal"], ["Rock", "Rock"], ["Alternative", "Alternative"], ["Punk", "Punk"]].map(([v, l]) => chip("fg", v, l, (d.g || "") === v)).join("")}</div></div>
    <div class="fgrp"><div class="lbl">Tour size</div><div class="fchips">${[[1, "Any"], [2, "2+ dates"], [3, "3+"], [5, "5+"], [10, "10+"]].map(([v, l]) => chip("fmin", v, l, Number(d.minDates || 1) === v)).join("")}</div></div>
    <div class="fgrp"><label class="ftog"><input type="checkbox" id="fsame" ${d.sameTour ? "checked" : ""}> Show tours I already have a date for</label>
      <label class="ftog"><input type="checkbox" id="fhid" ${d.showHidden ? "checked" : ""}> Show tours I hid</label></div>
    <div class="mbtns"><button class="btn red" data-fdone>Show tours</button></div></div></div>`;
  const save = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };
  const refresh = () => { discFilters(); renderDiscover(); };
  root.onclick = e => {
    if (e.target === root.firstElementChild) { root.innerHTML = ""; root.onclick = null; return; }
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.fst !== undefined) { d.st = b.dataset.fst; d.stSet = true; save("pitlog.discSt", d.st); refresh(); }
    else if (b.dataset.fsort) { d.sort = b.dataset.fsort; save("pitlog.discSort", d.sort); refresh(); }
    else if (b.dataset.fg !== undefined) { d.g = b.dataset.fg; save("pitlog.discG", d.g); refresh(); }
    else if (b.dataset.fmin) { d.minDates = Number(b.dataset.fmin) || 1; save("pitlog.discMin", String(d.minDates)); DISC.limit = 25; refresh(); }
    else if (b.hasAttribute("data-freset")) { d.st = S.home ? "near" : ""; d.sort = "listed"; d.g = ""; d.minDates = 1; d.sameTour = false; d.showHidden = false; ["pitlog.discSort", "pitlog.discG", "pitlog.discMin", "pitlog.discTour"].forEach(k => save(k, "")); save("pitlog.discSt", d.st); refresh(); }
    else if (b.hasAttribute("data-fhome")) { root.innerHTML = ""; root.onclick = null; homeAreaModal(); }
    else if (b.hasAttribute("data-fdone")) { root.innerHTML = ""; root.onclick = null; }
  };
  root.onchange = e => {
    if (e.target.id === "fsame") { d.sameTour = e.target.checked; save("pitlog.discTour", d.sameTour ? "1" : ""); renderDiscover(); }
    if (e.target.id === "fhid") { d.showHidden = e.target.checked; renderDiscover(); }
  };
}
const shortDate = iso => { const p = parse(iso); return `${MONTHS[p.m - 1]} ${p.d}`; };
const rangeText = g => g.first === g.last ? fmtDate(g.first) : `${shortDate(g.first)} – ${shortDate(g.last)}${parse(g.first).y !== parse(g.last).y || parse(g.last).y !== parse(todayISO).y ? ", " + parse(g.last).y : ""}`;
function dateRow(sh, gi, di){
  const p = parse(sh.date);
  return `<div class="ddate${sh.pv ? " pv" : ""}"><span class="pdate"><b class="num">${p.d}</b>${MONTHS[p.m - 1]} · ${DAYS[p.dt.getDay()]}${sh.time ? " " + esc(fmtTime(sh.time)) : ""}</span>
    <div class="pt"><div class="dv"><button class="bandlink" data-venuep="${esc(sh.venue)}" data-vcity="${esc(sh.city || "")}">${esc(sh.venue)}</button>${(DISC.groups[gi] || { dates: [] }).dates.length > 1 ? billTip(sh) : ""}</div>${sh.pv ? `<div class="pvline">★ You've been here${sh.pv > 1 ? ` (${sh.pv} shows)` : ""}</div>` : ""}<div class="ro">${esc(sh.city)}${sh.mi != null ? ` · ${esc(radiusLabel(Math.round(sh.mi)))}` : ""}${sh.status ? ` · ${esc(sh.status === "offsale" ? "off sale" : sh.status)}` : ""}</div>
      <div class="tagrow">${sh.mine ? `<span class="chip tog">In your log</span>` : `${ticketLink(sh.url)}<button class="chip catadd" data-dadd="${gi}:${di}">+ Add to my shows</button>`}${friendList().length ? `<button type="button" class="chip who" data-dwho="${gi}:${di}">Who's in?</button>` : ""}${((DISC.groups[gi] || {}).spare || []).filter(x => x.date === sh.date).map(x => `<button type="button" class="chip tixx" data-fopen="${esc(x.uid)}|${esc(x.id)}">${esc(handleLabel(x.handle))}: ${extraText(x.n)} ›</button>`).join("")}</div>${sh.crewAdded ? `<div class="ro">Not on Ticketmaster. From ${sh.crewAdded.map(h => esc(handleLabel(h))).join(", ")}'s log.</div>` : ""}</div></div>`;
}
/* Keep your place: Discover redraws its whole list on every tap, so before a redraw we note where the tapped
   card (or, for Show more, the last card above the button) sits on screen, and after it we scroll so that card
   is back in the same spot. Your own scrolling cancels it, so a slow load never yanks you back. */
const KEEP = { a: null };
function keepPlace(el, dir){
  let c = el && el.closest && el.closest("[data-gkey]");
  if (c && dir === "next") c = c.nextElementSibling && c.nextElementSibling.matches("[data-gkey]") ? c.nextElementSibling : c.previousElementSibling && c.previousElementSibling.matches("[data-gkey]") ? c.previousElementSibling : null;
  if (!c && el) { const all = [...document.querySelectorAll("#view [data-gkey]")]; c = all.filter(x => x.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).pop() || null; }
  KEEP.a = c ? { k: c.dataset.gkey, top: c.getBoundingClientRect().top, at: Date.now() } : null;
}
function restorePlace(){
  const a = KEEP.a; if (!a) return;
  if (Date.now() - a.at > 20000) { KEEP.a = null; return; }
  const c = [...document.querySelectorAll("#view [data-gkey]")].find(x => x.dataset.gkey === a.k); if (!c) return;
  const d = c.getBoundingClientRect().top - a.top; if (Math.abs(d) > 1) window.scrollBy({ top: d, behavior: "instant" });
}
for (const ev of ["wheel", "touchmove", "keydown"]) addEventListener(ev, () => { KEEP.a = null; }, { passive: true });
function drawDiscover(){ drawDiscover0(); restorePlace(); autoMore("[data-dmore]"); }
function drawDiscover0(){
  const box = $("#dres"); if (!box || S.tab !== "disc") return;
  if (!DISC.months || !DISC.months.length) { box.innerHTML = `<div class="empty"><h3>No tours yet</h3><div>Upcoming shows from Ticketmaster load every day. Check back after the next update.</div></div>`; return; }
  const d = S.disc, res = buildGroups(), list = res.shown;
  DISC.groups = list;
  if (!list.length) {
    const why = { foryou: "For you shows tours by bands on your bucket list, bands you follow, bands you or your crew have seen, and tours stopping at venues you've been to.",
      mine: "My bands shows tours by bands you've seen, follow, or have on your bucket list.", seen: "Seen shows tours by bands you've logged before.",
      bucket: "Bucket list shows tours by bands on your bucket list. Add bands on your profile.", following: "Following shows tours by bands you follow. Follow bands from Discover → Bands or any band page." }[d.mode] || "";
    box.innerHTML = `<div class="empty"><h3>Nothing here${d.q || d.st || d.g || d.minDates > 1 ? " with those filters" : ""}</h3><div>${esc(why)} ${res.smallTours ? `${res.smallTours} tour${res.smallTours > 1 ? "s have" : " has"} fewer than ${d.minDates} dates. ` : ""}Try All bands or loosen a filter.</div></div>`;
    return;
  }
  const hid = res.C.hidden;
  const cards = list.slice(0, DISC.limit).map((g, gi) => {
    const sh = g.show, sup = support(sh), open = DISC.open.has(g.key) || g.dates.length === 1;
    const dates = g.dates.slice().sort((a, b) => (b.pv > 0) - (a.pv > 0) || a.date.localeCompare(b.date));
    const tags = [];
    if (g.bk) tags.push(`<span class="chip bkc">Bucket list</span>`); else if (g.fol) tags.push(`<span class="chip bkc">Following</span>`);
    if (g.pv.length) tags.push(`<span class="chip pvc" title="${esc(g.pv.map(p => p.venue).join(", "))}">${g.pv.length === 1 ? `Been to ${esc(g.pv[0].venue)}` : `${g.pv.length} venues you know`}</span>`);
    if (g.spare.length) tags.unshift(`<span class="chip tixx">${esc(handleLabel(g.spare[0].handle))} has ${extraText(g.spare[0].n)}</span>`);
    if (g.crewAdded.length) tags.push(`<span class="chip tog">Added by ${g.crewAdded.map(h => esc(handleLabel(h))).join(", ")}</span>`); else if (g.crewGoing.length) tags.push(`<span class="chip tog">${g.crewGoing.map(h => esc(handleLabel(h))).join(", ")} going</span>`);
    if (g.seen) tags.push(`<span class="chip">Seen them</span>`); else if (g.crewSeen) tags.push(`<span class="chip">${esc(handleLabel(g.crewSeen))} saw them</span>`);
    if (g.isNew) tags.unshift(`<span class="chip up">New</span>`);
    if (g.mine) tags.push(`<span class="chip tog">In your log</span>`);
    if (g.crewInt.length) tags.push(`<span class="chip tog">${g.crewInt.map(h => esc(handleLabel(h))).join(", ")} interested</span>`);
    if (g.onsale) { const od = new Date(g.onsale); tags.push(`<span class="chip pvc">On sale ${esc(od.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }))} ${esc(od.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }))}</span>`); }
    const more = tags.length > 2 ? tags.length - 2 : 0; tags.splice(2);
    if (more) tags.push(`<span class="chip dim">+${more}</span>`);
    const isHidden = hid.has(g.key);
    return `<article class="tourcard${g.pv.length ? " haspv" : ""}${open ? " open" : ""}" data-gkey="${esc(g.key)}">
      <div class="thw"><button class="tourhead" ${g.dates.length > 1 ? `data-dtoggle="${gi}" aria-expanded="${open}"` : "tabindex=\"-1\""}>
        <div class="th1"><div class="nm">${esc(headline(sh))}</div>${sup.length ? `<div class="ro">w/ ${esc(sup.slice(0, 4).join(" · "))}${sup.length > 4 ? " …" : ""}</div>` : `<div class="ro tslot" aria-hidden="true"></div>`}
          ${g.tour ? `<div class="tn">${esc(g.tour)}</div>` : `<div class="tn tslot" aria-hidden="true"></div>`}
          <div class="ro">${esc(rangeText(g))} · ${g.dates.length} date${g.dates.length > 1 ? "s" : ""}${g.dates.length < g.all ? ` (of ${g.all})` : ""}${g.states.length ? " · " + esc(g.states.join(", ")) : ""}</div></div>
        ${g.dates.length > 1 ? `<span class="chev" aria-hidden="true">${open ? "−" : "+"}</span>` : ""}</button>${billTip(tipShow(g))}</div>
      <div class="tagrow">${tags.join("")}</div>
      ${open ? `<div class="tdates">${dates.map(x => dateRow(x, gi, g.dates.indexOf(x))).join("")}</div>` : ""}
      <div class="tfoot"><button class="tact${g.interested ? " on" : ""}" data-dint="${gi}" aria-pressed="${g.interested}">${g.interested ? "✓ Interested" : "🎟 Interested"}</button>${isHidden ? `<button class="tact quiet" data-dunhide="${gi}">Unhide</button>` : `<button class="tact quiet" data-dhide="${gi}" aria-label="Hide this tour">Hide</button>`}</div>
      ${g.onsale && g.interested ? `<div class="ro tnote">We'll remind you before tickets go on sale.</div>` : ""}
    </article>`;
  }).join("");
  const extra = [res.hiddenGoing && !d.sameTour ? `${res.hiddenGoing} you have a date for` : "", res.hiddenByMe && !d.showHidden ? `${res.hiddenByMe} hidden` : ""].filter(Boolean);
  box.innerHTML = `<div class="dsum"><button class="dwhere" data-dfilters><svg class="pin" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-6-5.6-6-11a6 6 0 0 1 12 0c0 5.4-6 11-6 11z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="10" r="2.2" fill="currentColor"/></svg> ${esc(discWhereLabel())}</button><span class="ro">${list.length} tour${list.length === 1 ? "" : "s"} · ${list.reduce((n, g) => n + g.dates.length, 0)} dates${extra.length ? ` · <button class="linkbtn" data-dfilters>${esc(extra.join(", "))} not shown</button>` : ""}</span></div>${cards}
    ${list.length > DISC.limit ? `<button class="btn ghost dmore" data-dmore>Show more tours (${list.length - DISC.limit} left)</button>` : ""}
    ${discLimited() && (DISC.months || []).length > ALLSTATE_MONTHS ? `<div class="ro dallnote">Showing the next ${ALLSTATE_MONTHS} months across every state. ${S.home ? "" : `<button class="linkbtn" data-homearea>Set your area</button> to see everything near you, or `}<button class="linkbtn" data-dallmonths>load later months</button>.</div>` : ""}
    <div class="ro" style="margin-top:14px">Listings from Ticketmaster, updated every day, plus shows your crew added. Going to something that sells tickets somewhere else? <button type="button" class="linkbtn" data-newshow>Add it yourself</button> and your crew sees it here too.</div>`;
}
const addDaysIso = (iso, n) => { const p = parse(iso), d = new Date(Date.UTC(p.y, p.m - 1, p.d + n)); return d.toISOString().slice(0, 10); };
const fmtTime = t => { const [h, m] = t.split(":").map(Number); if (isNaN(h)) return ""; return `${(h % 12) || 12}${m ? ":" + String(m).padStart(2, "0") : ""}${h < 12 ? "a" : "p"}`; };
// "Interested": your crew sees it on the tour card, and we email you the day before tickets go on sale.
const myInterested = () => (PROFILE && Array.isArray(PROFILE.interested) ? PROFILE.interested : []);
async function toggleInterested(g){
  let list = myInterested().filter(it => it.k !== g.key);
  const on = !g.interested;
  if (on) list = [{ k: g.key, n: headline(g.show) + (g.tour ? " — " + g.tour : ""), u: (g.dates[0] && g.dates[0].url) || "", o: g.onsale || "", d: g.first }, ...list].slice(0, 100);
  PROFILE.interested = list; cacheProfile(); drawDiscover();
  toast(on ? (g.onsale ? "Marked interested. We'll remind you before tickets go on sale." : "Marked interested. Your crew will see it.") : "Removed", 3000);
  try { await updateDoc(doc(fdb, "users", ME.uid), { interested: list }); } catch (e) { handleWriteErr(e); }
}
async function setHiddenTour(g, hide){
  let list = hiddenTours().filter(h => h.k !== g.key);
  if (hide) list = [{ k: g.key, n: headline(g.show) + (g.tour ? " — " + g.tour : "") }, ...list].slice(0, 300);
  PROFILE.hiddenTours = list; cacheProfile(); drawDiscover();
  if (hide) toastUndo(`Hidden: ${headline(g.show)}`, () => setHiddenTour(g, false)); else toast("Tour is back in Discover", 3000);
  try { await updateDoc(doc(fdb, "users", ME.uid), { hiddenTours: list }); } catch (e) { console.warn(e); toast("Couldn't save that. Check your connection."); }
}
document.addEventListener("click", e => {
  const t = e.target.closest && e.target.closest("[data-dfilters],[data-dmode],[data-dst],[data-homearea],[data-dmore],[data-dadd],[data-dtoggle],[data-dhide],[data-dunhide],[data-dint],[data-dallmonths]"); if (!t || S.tab !== "disc") return;
  if (t.matches("[data-dmore],[data-dtoggle],[data-dint],[data-dunhide]")) keepPlace(t); else if (t.matches("[data-dhide]")) keepPlace(t, "next"); else KEEP.a = null;
  if (t.hasAttribute("data-dfilters")) { discFilters(); return; }
  if (t.dataset.dmode) { S.disc.mode = t.dataset.dmode; try { localStorage.setItem("pitlog.discMode", S.disc.mode); } catch (_) {} document.querySelectorAll("[data-dmode]").forEach(b => { b.classList.toggle("on", b === t); b.setAttribute("aria-pressed", b === t); }); DISC.limit = 25; drawDiscover(); }
  else if (t.hasAttribute("data-homearea")) homeAreaModal();
  else if (t.dataset.dst !== undefined) { S.disc.st = t.dataset.dst; S.disc.stSet = true; try { localStorage.setItem("pitlog.discSt", S.disc.st); } catch (_) {} document.querySelectorAll("[data-dst]").forEach(b => { b.classList.toggle("on", b === t); b.setAttribute("aria-pressed", b === t); }); const box = $("#dres"); if (box && discKeys().some(k => !DISC.data.has(k))) box.innerHTML = `<div class="ro">Loading tours…</div>`; loadDiscover().then(drawDiscover); }
  else if (t.hasAttribute("data-dmore")) { DISC.limit += 40; drawDiscover(); }
  else if (t.hasAttribute("data-dallmonths")) { DISC.allMonths = true; const box = $("#dres"); if (box) box.insertAdjacentHTML("beforeend", `<div class="ro">Loading later months…</div>`); loadDiscover().then(drawDiscover); }
  else if (t.dataset.dtoggle !== undefined) { const g = DISC.groups[Number(t.dataset.dtoggle)]; if (!g) return; DISC.open.has(g.key) ? DISC.open.delete(g.key) : DISC.open.add(g.key); drawDiscover(); }
  else if (t.dataset.dint !== undefined) { const g = DISC.groups[Number(t.dataset.dint)]; if (g) toggleInterested(g); }
  else if (t.dataset.dhide !== undefined) { const g = DISC.groups[Number(t.dataset.dhide)]; if (g) setHiddenTour(g, true); }
  else if (t.dataset.dunhide !== undefined) { const g = DISC.groups[Number(t.dataset.dunhide)]; if (g) setHiddenTour(g, false); }
  else if (t.dataset.dadd) { const [gi, di] = t.dataset.dadd.split(":").map(Number); const sh = DISC.groups[gi] && DISC.groups[gi].dates[di]; if (sh) openSheetFrom(sh); }
});
document.addEventListener("input", e => { if (e.target.id === "dq") { S.disc.q = e.target.value; clearTimeout(DISC.t); DISC.t = setTimeout(drawDiscover, 150); } });
document.addEventListener("change", e => {
  if (S.tab !== "disc") return;
  if (e.target.id === "dg") { S.disc.g = e.target.value; try { localStorage.setItem("pitlog.discG", S.disc.g); } catch (_) {} drawDiscover(); }
  if (e.target.id === "dmin") { S.disc.minDates = Number(e.target.value) || 1; try { localStorage.setItem("pitlog.discMin", String(S.disc.minDates)); } catch (_) {} DISC.limit = 25; drawDiscover(); }
  if (e.target.id === "dsort") { S.disc.sort = e.target.value; try { localStorage.setItem("pitlog.discSort", S.disc.sort); } catch (_) {} drawDiscover(); }
});

/* ---------- Discover: past shows finder ----------
   Search a band's past concerts on setlist.fm, grouped by tour, venue or year, then add the night you were there
   (with the full bill and setlists filled in). */
const PAST = { q: "", year: "", by: "tour", filter: "", res: null, loading: false, err: "", open: new Set(), groups: [], bands: [], together: true, bill: new Map(), billOpen: new Set(),
  sel: new Map(), near: false, backfill: false, adding: false };
// Several nights can be ticked (across searches) and added in one go.
const pselKey = x => [x.date, x.venueId || vkey(x.venue), normBand(x.artist)].join("|");
const homeState = () => (S.home && S.home.state) || "";
try { PAST.together = localStorage.getItem("pitlog.pastAll") !== "0"; } catch (_) {}
const PAST_MAX = 4;
// Bands picked for a multi-band search, plus whatever is still typed in the box.
function pastWanted(){ const typed = String(($("#pq") || {}).value || "").trim(); const list = [...PAST.bands]; if (typed && !list.some(b => normBand(b) === normBand(typed))) list.push(typed); return list.slice(0, PAST_MAX); }
function pastAddBand(name){
  name = String(name || "").trim(); if (!name) return false;
  if (PAST.bands.some(b => normBand(b) === normBand(name))) return true;
  if (PAST.bands.length >= PAST_MAX) { toast(`Up to ${PAST_MAX} bands at once`); return false; }
  PAST.bands.push(name); return true;
}
function pastPicked(){
  const n = PAST.bands.length;
  return `<div id="ppicked">${n ? `<div class="dchips pbands">${PAST.bands.map((b, i) => `<span class="dchip on pband">${esc(b)}<button type="button" data-pdrop="${i}" aria-label="Remove ${esc(b)}">×</button></span>`).join("")}</div>` : ""}
    ${n >= 1 ? `<label class="pall"><input type="checkbox" id="pall" ${PAST.together ? "checked" : ""}> Only shows with all of them on the bill</label><div class="ro pallnote">${PAST.together ? "Finds nights where every band you picked played the same venue. Pick a year to dig further back." : "Shows every band's nights in one list."}</div>` : ""}</div>`;
}
const vkey = v => String(v || "").toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, "");
function pastQuickBands(){
  const seen = counts(S.shows.filter(countsAsShow).flatMap(counted)).map(b => b.name);
  return [...new Set([...(Array.isArray(PROFILE && PROFILE.bucket) ? PROFILE.bucket : []), ...seen])].filter(Boolean).slice(0, 14);
}
function renderPast(){
  const yrs = []; for (let y = parse(todayISO).y; y >= 1990; y--) yrs.push(y);
  const quick = pastQuickBands();
  $("#view").innerHTML = `<div class="disc">${dviewSeg()}
    ${FEAT.setlist ? "" : `<div class="soon"><b>Coming soon:</b> past show search runs on setlist.fm, and we're finishing that connection. Until then you can add past shows by hand with <b>+</b>.</div>`}
    <form id="pastForm" class="dsearch pastsearch" autocomplete="off">
      <input class="search" id="pq" value="${esc(PAST.bands.length ? "" : PAST.q)}" placeholder="Band you saw, ex: Varials" list="dl-pbands" autocapitalize="none" spellcheck="false" aria-label="Band">
      <select id="pyear" class="dyear" aria-label="Year"><option value="">Any year</option>${yrs.map(y => `<option ${String(y) === PAST.year ? "selected" : ""}>${y}</option>`).join("")}</select>
      <button class="dfbtn" type="submit" aria-label="Search past shows">Go ›</button></form>
    <button type="button" class="linkbtn padd1" data-paddband>+ Add another band</button>
    ${pastPicked()}
    ${PAST.backfill ? `<div class="bfcard"><b>Catch up on your history</b><ol><li>Type a band you've seen and tap Go.</li><li>Tick every night you were there.</li><li>Tap <b>Add</b> at the bottom. Then do the next band.</li></ol><span class="ro">${S.shows.length ? `${S.shows.length} show${S.shows.length > 1 ? "s" : ""} in your log so far.` : "Your picks stay ticked while you search other bands."} <button class="linkbtn" data-bfdone>Done</button></span></div>`
      : PAST.res ? "" : `<div class="ro ptip">Find a night you were at, then add it with the full bill and setlists.</div>`}
    <datalist id="dl-pbands">${counts(S.shows.flatMap(lineup)).slice(0, 300).map(b => `<option value="${esc(b.name)}">`).join("")}</datalist>
    ${!PAST.res && quick.length ? `<div class="lbl" style="margin-top:14px">Your bands</div><div class="dchips" style="margin-top:6px">${quick.map(b => `<button class="dchip" data-pquick="${esc(b)}">${esc(b)}</button>`).join("")}</div>` : ""}
    <div id="pres"></div></div>`;
  drawPast();
}
function pastGroups(){
  const r = PAST.res; if (!r) return [];
  const f = PAST.filter.trim().toLowerCase();
  const myV = myVenues();
  const st = PAST.near && homeState();
  const shows = r.shows.filter(x => (!f || [x.venue, x.city, x.tour, x.date.slice(0, 4)].join(" ").toLowerCase().includes(f)) && (!st || new RegExp(`, ${st}$`).test(x.city || ""))).map(x => ({ ...x,
    pv: venueVisits(x.venue, x.city, myV), mine: S.shows.some(o => sameShow(o, { date: x.date, venue: x.venue, lineup: [x.artist, ...(x.with || [])] })) }));
  const by = new Map();
  for (const x of shows) {
    const y = x.date.slice(0, 4);
    const multi = r.parts && r.parts.length > 1 && !r.together, ak = multi && PAST.by === "tour" ? normBand(x.artist) + "|" : "";
    const k = ak + (PAST.by === "venue" ? vkey(x.venue) + "|" + x.city : PAST.by === "year" ? y : (x.tour ? "t:" + x.tour.toLowerCase() : "n:" + y));
    const g = by.get(k) || { key: k, name: PAST.by === "venue" ? x.venue : PAST.by === "year" ? y : (x.tour || `Shows in ${y}`), notour: PAST.by === "tour" && !x.tour, band: multi && PAST.by === "tour" ? x.artist : "", city: x.city, dates: [] };
    g.dates.push(x); by.set(k, g);
  }
  const out = [...by.values()].map(g => { const ds = g.dates.map(x => x.date).sort(); const states = [...new Set(g.dates.map(x => (x.city.split(", ")[1] || "")).filter(Boolean))];
    return { ...g, first: ds[0], last: ds[ds.length - 1], pv: g.dates.some(x => x.pv), mine: g.dates.some(x => x.mine), states,
      dates: g.dates.sort((a, b) => (b.mine - a.mine) || ((b.pv > 0) - (a.pv > 0)) || b.date.localeCompare(a.date)) }; });
  return out.sort((a, b) => PAST.by === "venue" ? (b.pv - a.pv) || b.dates.length - a.dates.length || b.last.localeCompare(a.last) : b.last.localeCompare(a.last));
}
const billKey = x => (x.venueId || vkey(x.venue)) + "|" + x.date;
function billLine(x){
  const k = billKey(x); if (!PAST.billOpen.has(k)) return "";
  const b = PAST.bill.get(k);
  if (b === "loading") return `<div class="pbill ro">Checking setlist.fm…</div>`;
  if (!b) return `<div class="pbill ro">Couldn't load the bill. Try again in a bit.</div>`;
  const others = b.bands.filter(n => ![x.artist, ...(x.with || [])].some(m => normBand(m) === normBand(n)));
  return `<div class="pbill">${others.length ? `<span class="lbl">On the bill</span> ${billOrder(x, b).bands.map(n => [x.artist, ...(x.with || [])].some(m => normBand(m) === normBand(n)) ? `<b>${esc(n)}</b>` : esc(n)).join(" · ")}` : `<span class="ro">setlist.fm lists no other bands for this night.</span>`}${b.tour && b.tour !== x.tour ? `<div class="ro">${esc(b.tour)}</div>` : ""}</div>`;
}
/* The night's bill in headliner order. setlist.fm doesn't say who headlined, so the server ranks bands by tour name and
   encores ("sure"). When neither settles it, the band(s) you searched for go first: you looked them up, and song count
   alone would put a grind opener with 25 short songs on top. */
function billOrder(x, night){
  const want = [x.artist, ...(x.with || [])].filter(Boolean);
  let bands = night && night.bands && night.bands.length ? night.bands.slice() : [];
  for (const b of want) if (!bands.some(o => normBand(o) === normBand(b))) bands.push(b);
  if (!(night && night.sure)) { const isW = b => want.some(w => normBand(w) === normBand(b));
    bands = [...want.map(w => bands.find(b => normBand(b) === normBand(w))).filter(Boolean), ...bands.filter(b => !isW(b))]; }
  return { bands, coHead: !!(night && night.sure && night.coHead) };
}
async function loadBill(x){
  const k = billKey(x); if (PAST.bill.has(k) && PAST.bill.get(k) !== false) return PAST.bill.get(k);
  if (!x.venueId) { PAST.bill.set(k, { bands: [x.artist, ...(x.with || [])], tour: x.tour }); return PAST.bill.get(k); }
  PAST.bill.set(k, "loading");
  try { const n = await callAccount("pastNight", { venueId: x.venueId, date: x.date }); PAST.bill.set(k, n && n.bands ? n : false); }
  catch (_) { PAST.bill.set(k, false); }
  return PAST.bill.get(k);
}
function pastRow(x, gi, di){
  const p = parse(x.date);
  const on = PAST.sel.has(pselKey(x));
  return `<div class="ddate${x.pv ? " pv" : ""}${on ? " psel-on" : ""}">${x.mine ? `<span class="psel ok" aria-hidden="true">✓</span>` : `<button type="button" class="psel${on ? " on" : ""}" data-psel="${gi}:${di}" role="checkbox" aria-checked="${on}" aria-label="Select ${esc(x.artist)}, ${esc(fmtDate(x.date))}">${on ? "✓" : ""}</button>`}<span class="pdate"><b class="num">${p.d}</b>${MONTHS[p.m - 1]} ${p.y}</span>
    <div class="pt"><div class="dv"><button class="bandlink" data-venuep="${esc(x.venue)}" data-vcity="${esc(x.city || "")}">${esc(x.venue)}</button></div>${x.pv ? `<div class="pvline">★ You've been here${x.pv > 1 ? ` (${x.pv} shows)` : ""}</div>` : ""}<div class="ro">${esc(x.city)}${PAST.by !== "tour" && x.tour ? " · " + esc(x.tour) : ""}</div>
      ${x.with && x.with.length ? `<div class="pwith">${esc(x.artist)} · ${x.with.map(esc).join(" · ")}</div>` : PAST.res && PAST.res.parts && PAST.res.parts.length > 1 && PAST.by !== "tour" ? `<div class="pwith">${esc(x.artist)}</div>` : ""}
      ${billLine(x)}
      <div class="tagrow">${x.mine ? `<span class="chip tog">In your log</span>` : `<button class="chip catadd" data-padd="${gi}:${di}">+ Add to my shows</button>`}<button type="button" class="chip pbillbtn${PAST.billOpen.has(billKey(x)) ? " on" : ""}" data-pbill="${gi}:${di}" aria-expanded="${PAST.billOpen.has(billKey(x))}">ⓘ Who played</button>${x.url ? `<a class="chip" href="${esc(x.url)}" target="_blank" rel="noopener">setlist.fm ›</a>` : ""}</div></div></div>`;
}
/* setlist.fm hands back the newest shows first, so an older night usually isn't on the first page. Say how far back
   the list goes and make the next step obvious. */
function pmoreBlock(r){
  if (!r.more) return "";
  const old = r.shows.length ? r.shows[r.shows.length - 1].date : "", p = old ? parse(old) : null;
  return `<div class="pmore"><div class="ro">${p ? `Showing back to <b class="bone">${MONTHS[(p.m || 1) - 1]} ${p.y}</b>. Your night is older? Keep going.` : "There are more shows on setlist.fm."}${PAST.year ? "" : " Picking a year jumps straight there."}</div>
    <button class="btn red dmore" data-pmore ${PAST.loading ? "disabled" : ""}>${PAST.loading ? "Digging…" : `Dig further back${p ? ` · before ${MONTHS[(p.m || 1) - 1]} ${p.y}` : ""} ›`}</button></div>`;
}
function drawPast(){ drawPast0(); drawSelBar(); restorePlace(); }
function drawSelBar(){
  let bar = $("#pselbar"); const n = PAST.sel.size;
  if (!n || S.tab !== "disc" || S.disc.view !== "past") { if (bar) bar.remove(); return; }
  if (!bar) { bar = document.createElement("div"); bar.id = "pselbar"; bar.className = "pselbar"; document.body.appendChild(bar); }
  // Crew Family: everyone ticked (they get copies); untick anyone who wasn't at these nights.
  const fam = friendList().filter(f => f.family), skip = PAST.famSkip || (PAST.famSkip = new Set());
  bar.innerHTML = `<div class="psrow"><span><b>${n}</b> night${n > 1 ? "s" : ""} picked</span><button type="button" class="linkbtn" data-pclear>Clear</button><button type="button" class="btn red" data-paddsel ${PAST.adding ? "disabled" : ""}>${PAST.adding ? "Adding…" : `Add ${n} show${n > 1 ? "s" : ""}`}</button></div>
    ${fam.length ? `<div class="psfam"><span class="lbl">Also add to</span>${fam.map(f => `<label class="fcheck"><input type="checkbox" data-pfam="${esc(f.uid)}" ${skip.has(f.uid) ? "" : "checked"}> <span>${esc(crewLabel(f))}'s log</span></label>`).join("")}</div>` : ""}`;
}
// Adds every ticked night: full bill and setlist from setlist.fm when it has them, otherwise the band(s) found.
async function addSelectedPast(){
  if (PAST.adding) return; const picks = [...PAST.sel.values()]; if (!picks.length) return;
  PAST.adding = true; drawSelBar();
  const rows = [];
  for (const x of picks) {
    if (S.shows.some(o => sameShow(o, { date: x.date, venue: x.venue, lineup: [x.artist, ...(x.with || [])] }))) continue;
    let night = null; if (rows.length < 40) { try { const nb = await loadBill(x); night = nb && nb !== "loading" ? nb : null; } catch (_) {} }
    const { bands, coHead } = billOrder(x, night);
    const famSkip = friendList().filter(f => f.family && PAST.famSkip && PAST.famSkip.has(f.uid)).map(f => f.uid);
    rows.push({ ...(famSkip.length ? { familySkip: famSkip } : {}), addedAt: Date.now(), date: x.date, lineup: bands, ...(coHead ? { coHead: true } : {}), venue: x.venue || "", city: x.city || "", tour: (night && night.tour) || x.tour || "", songs: (night && night.songs) || {}, ...(night && night.url ? { setlistUrl: night.url } : {}), wentWith: [], photos: [], merch: [], rating: 0, pit: 0, source: "setlist.fm" });
    toast(`Adding ${rows.length} of ${picks.length}…`, 4000);
  }
  try {
    for (let i = 0; i < rows.length; i += 400) { const bt = writeBatch(fdb); for (const r of rows.slice(i, i + 400)) bt.set(doc(myShows()), r); await bt.commit(); }
    PAST.sel.clear(); PAST.adding = false; drawPast();
    toast(rows.length ? `Added ${rows.length} show${rows.length > 1 ? "s" : ""}. Rate them any time from Shows.` : "Those nights are already in your log", 4500);
  } catch (e) { PAST.adding = false; drawSelBar(); handleWriteErr(e); }
}
function drawPast0(){
  const box = $("#pres"); if (!box || S.tab !== "disc" || S.disc.view !== "past") return;
  if (PAST.loading && !PAST.res) { box.innerHTML = `<div class="wload" style="padding:30px 0"><div class="spin"></div><div class="ro">Digging through setlist.fm…</div></div>`; return; }
  if (PAST.err) { box.innerHTML = `<div class="empty"><h3>Couldn't search past shows</h3><div>${esc(PAST.err)}${/connected/.test(PAST.err) ? ". Past show search runs on setlist.fm, which needs to be switched on for Pit Log." : ""}</div></div>`; return; }
  const r = PAST.res; if (!r) { box.innerHTML = ""; return; }
  if (!r.shows.length) {
    const tog = r.together && r.parts.length > 1;
    box.innerHTML = `<div class="empty"><h3>${tog ? "No shared nights found" : "No past shows found"}</h3><div>${tog
      ? `In the ${r.parts.reduce((n, p) => n + p.got, 0)} most recent shows we checked, ${esc(r.parts.map(p => p.artist).join(" and "))} never played the same night.${r.more ? " Dig further back below, or pick a year." : PAST.year ? " Try another year." : ""}`
      : `setlist.fm has nothing for "${esc(r.artist)}"${PAST.year ? ` in ${esc(PAST.year)}` : ""}. Check the spelling${PAST.year ? " or try Any year" : ""}.`}</div></div>${pmoreBlock(r)}`; return; }
  const list = pastGroups(); PAST.groups = list;
  const cards = list.map((g, gi) => {
    const open = PAST.open.has(g.key) || g.dates.length === 1;
    const tags = []; if (g.mine) tags.push(`<span class="chip tog">In your log</span>`); if (g.pv) tags.push(`<span class="chip pvc">Venues you know</span>`);
    return `<article class="tourcard${g.pv ? " haspv" : ""}${open ? " open" : ""}" data-gkey="${esc(g.key)}">
      <button class="tourhead" ${g.dates.length > 1 ? `data-ptoggle="${gi}" aria-expanded="${open}"` : `tabindex="-1"`}>
        <div class="th1"><div class="nm">${esc(g.name)}</div>${g.band ? `<div class="tn">${esc(g.band)}</div>` : ""}${PAST.by === "venue" ? `<div class="ro">${esc(g.city)}</div>` : ""}${g.notour ? `<div class="ro">No tour name on setlist.fm</div>` : ""}
          <div class="ro">${esc(g.first === g.last ? fmtDate(g.first) : `${fmtDate(g.first)} – ${fmtDate(g.last)}`)} · ${g.dates.length} show${g.dates.length > 1 ? "s" : ""}${PAST.by !== "venue" && g.states.length ? " · " + esc(g.states.slice(0, 8).join(", ")) + (g.states.length > 8 ? "…" : "") : ""}</div></div>
        ${g.dates.length > 1 ? `<span class="chev" aria-hidden="true">${open ? "−" : "+"}</span>` : ""}</button>
      ${tags.length ? `<div class="tagrow">${tags.join("")}</div>` : ""}
      ${open ? `<div class="tdates">${g.dates.map((x, di) => pastRow(x, gi, di)).join("")}</div>` : ""}
    </article>`;
  }).join("");
  box.innerHTML = `<div class="pasthead"><div><div class="nm">${esc(r.artist)}</div><div class="ro">${r.parts.length > 1 ? (r.together ? `${r.shows.length} night${r.shows.length === 1 ? "" : "s"} together${PAST.year ? ` in ${esc(PAST.year)}` : ""} · checked ${r.parts.reduce((n, p) => n + p.got, 0)} shows` : `${r.shows.length} shows${PAST.year ? ` in ${esc(PAST.year)}` : ""}`) : `${r.total} show${r.total === 1 ? "" : "s"} on setlist.fm${PAST.year ? ` in ${esc(PAST.year)}` : ""} · showing ${r.shows.length}`}</div></div></div>
    <input class="search" id="pf" value="${esc(PAST.filter)}" placeholder="Narrow by venue, city or year" aria-label="Narrow results">
    <div class="dchips" role="group" aria-label="Group by">${[["tour", "By tour"], ["venue", "By venue"], ["year", "By year"]].map(([k, l]) => `<button class="dchip${PAST.by === k ? " on" : ""}" data-pby="${k}" aria-pressed="${PAST.by === k}">${l}</button>`).join("")}${homeState() ? `<button class="dchip${PAST.near ? " on" : ""}" data-pnear aria-pressed="${PAST.near}">Only in ${esc(homeState())}</button>` : ""}</div>
    <div class="ro psel-tip">Tick every night you were at, then add them all at once.</div>
    <div class="ro dcount" style="margin-top:10px">${list.length} group${list.length === 1 ? "" : "s"} · ${(n => `${n} show${n === 1 ? "" : "s"}`)(list.reduce((n, g) => n + g.dates.length, 0))}</div>${cards}
    ${pmoreBlock(r)}
    <div class="ro" style="margin-top:14px">Past shows come from <a href="https://www.setlist.fm" target="_blank" rel="noopener">setlist.fm</a>, built by fans. If your night is missing, add it by hand with + Add show.</div>`;
}
// One band: that band's shows. Several: each band's shows, either merged, or only the nights they shared a venue.
async function searchPast(more){
  if (FEAT.setlist === false) { toast("Past show search is coming soon", 3000); return; }
  const prev = PAST.res;
  let want;
  if (!more) { want = pastWanted(); if (PAST.bands.length && want.length > PAST.bands.length) { PAST.bands = want.slice(); const i = $("#pq"); if (i) i.value = ""; redrawPicked(); } PAST.year = ($("#pyear") || {}).value || ""; if (!want.length) { toast("Type a band name"); return; } PAST.q = want.join(", "); }
  PAST.loading = true; PAST.err = ""; if (!more) { PAST.res = null; PAST.open = new Set(); PAST.filter = ""; PAST.billOpen = new Set(); }
  drawPast();
  try {
    let parts;
    if (more && prev) {
      parts = [];
      for (const pt of prev.parts) {
        if (!pt.more) { parts.push(pt); continue; }
        const j = await callAccount("pastShows", { mbid: pt.mbid, artist: pt.artist, year: PAST.year, page: pt.page + 1 });
        parts.push({ ...j, shows: [...pt.shows, ...j.shows], got: pt.got + j.shows.length });
      }
    } else {
      parts = [];
      for (const b of want) { const j = await callAccount("pastShows", { artist: b, year: PAST.year, page: 1 }); parts.push({ ...j, got: j.shows.length }); }
    }
    PAST.res = combinePast(parts, !more ? (want.length > 1 && PAST.together) : prev.together);
  } catch (e) { if (!more) PAST.err = e.message || "Something went wrong"; else toast(e.message || "Couldn't load more"); }
  PAST.loading = false; drawPast();
}
function combinePast(parts, together){
  const artist = parts.map(p => p.artist).join(" + "), more = parts.some(p => p.more), total = parts.reduce((n, p) => n + (p.total || 0), 0);
  if (parts.length < 2) return { ...parts[0], parts, together: false };
  if (!together) return { artist, parts, together, more, total, shows: parts.flatMap(p => p.shows).sort((a, b) => b.date.localeCompare(a.date)) };
  // Same night = same date and same venue (setlist.fm venue id, or the venue name if one is missing).
  const nk = x => x.date + "|" + (x.venueId || vkey(x.venue));
  const maps = parts.map(p => new Map(p.shows.map(x => [nk(x), x])));
  const shows = [];
  for (const [k, x] of maps[0]) {
    if (!maps.every(m => m.has(k))) continue;
    const rest = maps.slice(1).map(m => m.get(k));
    shows.push({ ...x, with: rest.map(r => r.artist), tour: x.tour || (rest.find(r => r.tour) || {}).tour || "" });
  }
  return { artist, parts, together, more, total, shows: shows.sort((a, b) => b.date.localeCompare(a.date)) };
}
async function addPast(x){
  toast("Getting the full bill…", 2500);
  const nb = await loadBill(x), night = nb && nb !== "loading" ? nb : null;
  const { bands, coHead } = billOrder(x, night);
  openSheetFrom({ date: x.date, lineup: bands, coHead, venue: x.venue, city: x.city, tour: (night && night.tour) || x.tour || "" });
  if (draft && night && night.songs && Object.keys(night.songs).length) { draft.songs = night.songs; if (night.url) draft.setlistUrl = night.url; renderSheet(); }
}
document.addEventListener("click", e => {
  if (S.tab !== "disc") return;
  const t = e.target.closest && e.target.closest("[data-dview],[data-pquick],[data-pby],[data-ptoggle],[data-padd],[data-pmore],[data-pbill],[data-paddband],[data-pdrop],[data-psel],[data-pnear],[data-pclear],[data-paddsel],[data-bfdone]"); if (!t) return;
  if (t.dataset.psel) { keepPlace(t); const [gi, di] = t.dataset.psel.split(":").map(Number); const x = PAST.groups[gi] && PAST.groups[gi].dates[di]; if (!x) return; const k = pselKey(x); PAST.sel.has(k) ? PAST.sel.delete(k) : PAST.sel.set(k, x); drawPast(); return; }
  if (t.hasAttribute("data-pnear")) { PAST.near = !PAST.near; drawPast(); return; }
  if (t.hasAttribute("data-pclear")) { PAST.sel.clear(); drawPast(); return; }
  if (t.hasAttribute("data-paddsel")) { addSelectedPast(); return; }
  if (t.hasAttribute("data-bfdone")) { PAST.backfill = false; renderDiscover(); return; }
  if (t.matches("[data-pmore],[data-ptoggle],[data-pbill]")) keepPlace(t); else KEEP.a = null;
  if (t.dataset.dview) { S.disc.view = t.dataset.dview; try { localStorage.setItem("pitlog.discView", S.disc.view); } catch (_) {} renderDiscover(); }
  else if (t.dataset.pquick) { if (PAST.bands.length) { pastAddBand(t.dataset.pquick); redrawPicked(); return; } const i = $("#pq"); if (i) i.value = t.dataset.pquick; searchPast(false); }
  else if (t.hasAttribute("data-paddband")) { const i = $("#pq"); const v = i && i.value.trim(); if (!v) { toast("Type a band first, then add another"); if (i) i.focus(); return; } if (pastAddBand(v)) { i.value = ""; redrawPicked(); i.focus(); } }
  else if (t.dataset.pdrop !== undefined) { PAST.bands.splice(Number(t.dataset.pdrop), 1); redrawPicked(); }
  else if (t.dataset.pbill) { const [gi, di] = t.dataset.pbill.split(":").map(Number); const x = PAST.groups[gi] && PAST.groups[gi].dates[di]; if (!x) return; const k = billKey(x);
    if (PAST.billOpen.has(k)) { PAST.billOpen.delete(k); drawPast(); return; }
    PAST.billOpen.add(k); drawPast(); loadBill(x).then(() => drawPast()); }
  else if (t.dataset.pby) { PAST.by = t.dataset.pby; PAST.open = new Set(); drawPast(); }
  else if (t.dataset.ptoggle !== undefined) { const g = PAST.groups[Number(t.dataset.ptoggle)]; if (!g) return; PAST.open.has(g.key) ? PAST.open.delete(g.key) : PAST.open.add(g.key); drawPast(); }
  else if (t.dataset.padd) { const [gi, di] = t.dataset.padd.split(":").map(Number); const x = PAST.groups[gi] && PAST.groups[gi].dates[di]; if (x) addPast(x); }
  else if (t.hasAttribute("data-pmore")) searchPast(true);
});
document.addEventListener("submit", e => { if (e.target.id === "pastForm") { e.preventDefault(); searchPast(false); } });
function redrawPicked(){ const b = $("#ppicked"); if (b) b.outerHTML = pastPicked(); }
document.addEventListener("change", e => { if (e.target.id === "pall") { PAST.together = e.target.checked; try { localStorage.setItem("pitlog.pastAll", PAST.together ? "1" : "0"); } catch (_) {} redrawPicked(); } });
document.addEventListener("input", e => { if (e.target.id === "pf") { PAST.filter = e.target.value; clearTimeout(PAST.t); PAST.t = setTimeout(() => { drawPast(); const i = $("#pf"); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 200); } });
document.addEventListener("change", e => { const c = e.target.closest && e.target.closest("[data-pfam]"); if (!c) return; const skip = PAST.famSkip || (PAST.famSkip = new Set()); c.checked ? skip.delete(c.dataset.pfam) : skip.add(c.dataset.pfam); });
