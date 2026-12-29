
/* ---------- The full lists behind Stats: every band, every venue, every song you've heard ----------
   One screen (tab "statlist") showing S.statList = bands | venues | songs. Songs can be for one band (S.statBand),
   which is what a band's page links to: then it covers your whole log, whatever year Stats is on. */
const STATL = {
  bands: { title: "Bands seen", one: "band", many: "bands", find: "Find a band", sorts: [["n", "Most seen"], ["recent", "Latest"], ["rate", "Top rated"], ["az", "A to Z"]] },
  venues: { title: "Venues", one: "venue", many: "venues", find: "Find a venue or city", sorts: [["n", "Most nights"], ["recent", "Latest"], ["az", "A to Z"]] },
  songs: { title: "Songs heard live", one: "song", many: "songs", find: "Find a song or band", sorts: [["n", "Most heard"], ["recent", "Latest"], ["band", "By band"], ["az", "A to Z"]] },
};
const SL = { q: "", n: 80, sort: { bands: "n", venues: "n", songs: "n" }, open: new Set() };
function openStatList(list, band, song){
  if (holdForm(() => openStatList(list, band, song))) return;
  if (S.open) { try { closeSheet(); } catch (_) {} }
  Object.assign(SL, { q: "", n: 80, open: new Set(song ? [song] : []) }); S.statList = list; S.statBand = band || ""; S.tab = "statlist"; renderTab(); window.scrollTo(0, 0);
}
// Newest first, so the first show a row meets is its latest.
const statShows = () => sorted().filter(s => (S.statBand || inYear(s)) && countsAsShow(s)).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
function statBands(shows){
  const m = new Map(); for (const s of shows) { const br = s.bandRatings || {}, rk = Object.keys(br);
    for (const b of counted(s)) { const name = String(b || "").trim(), k = name.toLowerCase(); if (!k) continue; const e = m.get(k) || { k, name, n: 0, last: s, sum: 0, rn: 0 }; e.n++; e.first = s;
      const r = Number(br[b]) || Number(br[rk.find(x => normBand(x) === normBand(b))]) || 0; if (r) { e.sum += r; e.rn++; } m.set(k, e); } }
  return [...m.values()].map(e => ({ ...e, avg: e.rn ? e.sum / e.rn : 0 }));
}
function statVenues(shows){
  const m = new Map(); for (const s of shows) { const name = String(s.venue || "").trim(), k = name.toLowerCase(); if (!k) continue; const e = m.get(k) || { k, name, n: 0, last: s, cities: new Set() }; e.n++; e.first = s; if (s.city) e.cities.add(s.city); m.set(k, e); }
  return [...m.values()];
}
// One row per song and band: how many of your nights had it. Intro tapes don't count, nor do festival bands you didn't tick.
function statSongs(shows, band){
  const m = new Map(), bk = band ? normBand(band) : ""; for (const s of shows) { let on = null, bill = null;
    for (const [b, l] of Object.entries(s.songs || {})) { const k = normBand(b); if (bk && k !== bk) continue; if (!on) { on = new Set(counted(s).map(normBand)); bill = new Set(lineup(s).map(normBand)); } if (bill.has(k) && !on.has(k)) continue;
      for (const sg of new Set((Array.isArray(l) ? l : []).filter(x => x && !/\(tape\)$/.test(x)))) { const key = sg.toLowerCase() + "|" + k, e = m.get(key) || { k: key, name: sg, b, n: 0, last: s, at: [] }; if (e.at[e.at.length - 1]?.s === s) continue; e.n++; e.at.push({ s, from: !!(s.slFrom || {})[b] }); m.set(key, e); } } }
  return [...m.values()];
}
const hasSongs = (s, band) => Object.entries(s.songs || {}).some(([b, l]) => Array.isArray(l) && l.length && (!band || normBand(b) === normBand(band)));
const withBand = (shows, band) => shows.filter(s => counted(s).some(b => normBand(b) === normBand(band)));
function statRows(){
  const list = S.statList, shows = statShows(), sort = SL.sort[list], q = SL.q.trim().toLowerCase();
  const all = list === "bands" ? statBands(shows) : list === "venues" ? statVenues(shows) : statSongs(shows, S.statBand);
  const az = (a, b) => a.name.localeCompare(b.name), most = (a, b) => b.n - a.n || az(a, b), date = e => e.last.date || "";
  const by = { n: most, az, recent: (a, b) => date(b).localeCompare(date(a)) || az(a, b), rate: (a, b) => b.avg - a.avg || most(a, b), band: (a, b) => a.b.localeCompare(b.b) || most(a, b) }[sort] || most;
  const hit = e => !q || [e.name, e.b, ...(e.cities || [])].some(x => String(x || "").toLowerCase().includes(q));
  return { all, rows: all.filter(hit).sort(by), shows };
}
const statTimes = n => `<span class="sln num">${n}×</span>`;
function statRow(e){
  const list = S.statList;
  if (list === "bands") return `<button type="button" class="slr" data-bandp="${esc(e.name)}">${rowPic(e.name)}<span class="slt"><b>${esc(e.name)}</b><span class="ro">${esc(e.n > 1 ? `First ${parse(e.first.date).y} · last ${fmtDate(e.last.date)}` : [fmtDate(e.last.date), e.last.venue].filter(Boolean).join(" · "))}</span>${e.avg ? skullRow(Math.round(e.avg * 2) / 2) : ""}</span>${statTimes(e.n)}</button>`;
  if (list === "venues") { const city = e.cities.size === 1 ? [...e.cities][0] : ""; return `<button type="button" class="slr" data-venuep="${esc(e.name)}" data-vcity="${esc(city)}">${rowPic(lineup(e.last)[0] || e.name, "", coverInfo(e.last))}<span class="slt"><b>${esc(e.name)}</b>${city ? `<span class="ro">${esc(city)}</span>` : ""}<span class="ro">${esc(`${e.n > 1 ? "Last: " : ""}${[headline(e.last), fmtDate(e.last.date)].filter(Boolean).join(", ")}`)}</span></span>${statTimes(e.n)}</button>`; }
  const open = SL.open.has(e.k);
  return `<div class="slw" data-key="${esc(e.k)}"><button type="button" class="slr" data-slsong="${esc(e.k)}" aria-expanded="${open}">${S.statBand ? "" : rowPic(e.b)}<span class="slt"><b>${esc(e.name)}</b><span class="ro">${S.statBand ? esc(e.n > 1 ? `Last ${fmtDate(e.last.date)}` : [fmtDate(e.last.date), e.last.venue].filter(Boolean).join(" · ")) : esc(e.b)}</span></span>${statTimes(e.n)}</button>
    ${open ? `<div class="sln2">${e.at.map(({ s, from }) => `<button type="button" class="slnight" data-open="${esc(s.id)}"><span>${esc([fmtDate(s.date), s.venue].filter(Boolean).join(" · "))}${from ? `<span class="ro">Setlist from another night on the tour</span>` : ""}</span>${hic("fwd", 16, 2)}</button>`).join("")}${S.statBand ? "" : `<button type="button" class="slnight" data-bandp="${esc(e.b)}"><span>About ${esc(e.b)}</span>${hic("fwd", 16, 2)}</button>`}</div>` : ""}</div>`;
}
function statListBody(){
  const L = STATL[S.statList], { all, rows, shows } = statRows(), cnt = n => `${n.toLocaleString()} ${n === 1 ? L.one : L.many}`, songs = S.statList === "songs", band = S.statBand;
  const mine = band ? withBand(shows, band) : shows, got = songs ? mine.filter(s => hasSongs(s, band)) : [], none = band ? mine.filter(s => !hasSongs(s, band)) : [];
  const sub = SL.q.trim() ? `${cnt(rows.length)} of ${all.length.toLocaleString()}` : songs ? `${cnt(all.length)} across ${got.length} show${got.length === 1 ? "" : "s"}` : `${cnt(all.length)}${S.year === "all" ? "" : " in " + S.year}`;
  const empty = SL.q.trim() ? "Nothing matches that." : songs ? (band ? "No setlists saved from your shows with them yet. Open a night below and tap Get the setlist." : `No setlists saved${S.year === "all" ? "" : " in " + S.year} yet. Open a past show and tap Get the setlist, and every song lands here.`) : `Nothing logged${S.year === "all" ? "" : " in " + S.year} yet.`;
  return `<div class="hsub slsub" role="status">${sub}${songs && !band && got.length < mine.length && !SL.q.trim() ? `. ${mine.length - got.length} of your shows ${mine.length - got.length === 1 ? "has" : "have"} no setlist yet` : ""}</div>
    ${rows.length ? `<div class="hbox slbox">${rows.slice(0, SL.n).map(statRow).join("")}</div>${rows.length > SL.n ? `<button type="button" class="btn ghost dmore" data-slmore>Show more (${(rows.length - SL.n).toLocaleString()} left)</button>` : ""}` : `<div class="hbox hwait"><div class="ro">${empty}</div></div>`}
    ${none.length && !SL.q.trim() ? `${hh("No setlist yet")}<div class="hbox">${none.slice(0, 12).map(s => `<button type="button" class="slnight" data-open="${esc(s.id)}"><span>${esc([fmtDate(s.date), s.venue].filter(Boolean).join(" · "))}</span>${hic("fwd", 16, 2)}</button>`).join("")}</div>` : ""}`;
}
function drawStatList(){ const b = $("#slist"); if (!b) return; b.innerHTML = statListBody(); autoMore("[data-slmore]"); }
function renderStatList(){
  if (!STATL[S.statList]) S.statList = "bands";
  if (!S.loaded) { $("#view").innerHTML = skel("home"); return; }
  const L = STATL[S.statList], band = S.statList === "songs" ? S.statBand || "" : (S.statBand = ""), from = prevTab(), sort = SL.sort[S.statList];
  $("#view").innerHTML = `<div class="hpage slpage"><div class="hbar"><button type="button" class="backlink" data-slback>${hic("back", 18, 2.2)}${from && from !== "stats" ? "Back" : "Stats"}</button>${band ? `<button type="button" class="hmore" data-slall>All bands' songs</button>` : yearPick()}</div>
    ${band ? `<div class="slhead">${rowPic(band, "big")}<h2 class="hh1">${esc(band)} songs you've heard</h2></div>` : `<h2 class="hh1">${L.title}</h2>`}
    <div class="slbar"><input class="search" id="slq" type="search" placeholder="${band ? "Find a song" : L.find}" aria-label="${band ? "Find a song" : L.find}" value="${esc(SL.q)}" autocomplete="off">
      <select class="slsort" id="slsort" aria-label="Sort">${L.sorts.filter(([k]) => !(band && k === "band")).map(([k, l]) => `<option value="${k}"${sort === k ? " selected" : ""}>${l}</option>`).join("")}</select></div>
    <div id="slist">${statListBody()}</div></div>`;
  autoMore("[data-slmore]");
}
// The way in from a band's page, under "What they've been playing".
function bandSongsLink(name, seen){
  const mine = withBand(seen.filter(countsAsShow), name); if (!mine.length) return "";
  const n = statSongs(mine, name).length, sets = mine.filter(s => hasSongs(s, name)).length;
  return `<div class="hbox bsongs"><button type="button" class="hr" data-slband="${esc(name)}"><span class="hri">${hic("note", 22)}</span><span class="hrt"><b>Songs you've heard them play</b><span class="ro">${n ? `${n} song${n === 1 ? "" : "s"} across ${sets} of your shows` : "Add a setlist to see them here"}</span></span>${hic("fwd", 18, 2)}</button></div>`;
}
document.addEventListener("click", e => {
  const t = e.target.closest && e.target.closest("[data-statlist],[data-slback],[data-slall],[data-slmore],[data-slsong],[data-slband]"); if (!t || t.closest("#modalRoot")) return; const d = t.dataset;
  if (d.statlist) { if (d.slsort) SL.sort[d.statlist] = d.slsort; openStatList(d.statlist); }
  else if (d.slband) openStatList("songs", d.slband, d.slkey || "");
  else if ("slback" in d) { if (NAV.stack.length) history.back(); else { S.tab = "stats"; renderTab(); window.scrollTo(0, 0); } }
  else if ("slall" in d) { S.year = "all"; openStatList("songs"); }
  else if ("slmore" in d) { SL.n += 150; const y = window.scrollY; drawStatList(); window.scrollTo(0, y); }
  else if (d.slsong) { SL.open.has(d.slsong) ? SL.open.delete(d.slsong) : SL.open.add(d.slsong); patchRender(drawStatList); }
});
document.addEventListener("input", e => { if (e.target.id === "slq") { SL.q = e.target.value; SL.n = 80; drawStatList(); } });
document.addEventListener("change", e => { if (e.target.id === "slsort") { SL.sort[S.statList] = e.target.value; SL.n = 80; drawStatList(); } });
