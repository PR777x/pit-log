/* ---------- Search: people and bands ---------- */
S.search = { mode: "people", q: "", people: null, bands: null, busy: false, profile: null, pub: null };
let searchTimer = null, searchSeq = 0;
function relationOf(uid){
  if (ME && uid === ME.uid) return "me";
  if (FR[uid]) return FR[uid].family ? "family" : "crew";
  if (REQ.out.some(r => r.to === uid && r.status === "pending")) return "sent";
  if (REQ.in.some(r => r.from === uid && r.status === "pending")) return "asked";
  return "";
}
const relChip = rel => rel === "family" ? `<span class="chip fam">Family</span>` : rel === "crew" ? `<span class="chip tog">Crew</span>` : rel === "sent" ? `<span class="chip unsure">Request sent</span>` : rel === "asked" ? `<span class="chip unsure">Wants to connect</span>` : rel === "me" ? `<span class="chip">You</span>` : "";
function runSearch(){
  clearTimeout(searchTimer);
  searchTimer = setTimeout(async () => {
    const seq = ++searchSeq, q = S.search.q.trim();
    if (S.search.mode === "people") S.search.people = q.replace(/^@/, "").length >= 2 ? await searchPeople(q) : null;
    else S.search.bands = q.length >= 2 ? await searchBands(q) : null;
    if (seq === searchSeq && S.tab === "search" && !S.search.profile) drawSearchResults();
  }, 300);
}
async function searchPeople(q){
  const h = q.replace(/^@/, "").toLowerCase(), out = new Map();
  const take = snap => snap.docs.forEach(d => out.set(d.id, { uid: d.id, ...d.data() }));
  try {
    await Promise.all([
      getDocs(query(collection(fdb, "profiles"), orderBy("qHandle"), where("qHandle", ">=", h), where("qHandle", "<=", h + "\uf8ff"), limit(12))).then(take),
      getDocs(query(collection(fdb, "profiles"), orderBy("qName"), where("qName", ">=", h), where("qName", "<=", h + "\uf8ff"), limit(12))).then(take)]);
    await Promise.all([...out.keys()].filter(u => u !== ME.uid && !FR[u]).map(blocksMe));
  } catch (e) { console.warn("people search", e); }
  // Friends always show up; anyone else only if they allow search.
  for (const f of friendList()) if ([f.name, f.handle].some(x => String(x || "").toLowerCase().includes(h))) out.set(f.uid, { uid: f.uid, name: f.name, handle: f.handle, photoURL: f.photo, settings: f.settings });
  return [...out.values()].filter(u => u.uid !== ME.uid && !isBlocked(u) && (FR[u.uid] || settingsOf(u).searchable === "public"))
    .sort((a, b) => (!!FR[b.uid] - !!FR[a.uid]) || String(a.handle).localeCompare(String(b.handle)));
}
async function searchBands(q){
  const key = normBand(q), groups = new Map();
  const add = (sh, who) => {
    const k = sh.date + "|" + normBand(sh.venue) + "|" + normBand(lineup(sh)[0]);
    const g = groups.get(k) || { show: sh, people: [] }; groups.set(k, g);
    if (who.catalog) { g.catalog = sh; return; }
    if (!g.people.some(p => p.uid === who.uid)) g.people.push(who);
    if (who.uid === ME.uid) g.show = sh;
  };
  const hit = sh => lineup(sh).some(b => normBand(b).includes(key));
  for (const sh of S.shows) if (hit(sh)) add(sh, { uid: ME.uid, handle: PROFILE.handle, me: true, id: sh.id });
  for (const f of friendList()) for (const sh of (f.shows || [])) if (hit(sh)) add(sh, { uid: f.uid, handle: f.handle, friend: true, id: sh.id });
  try {
    const snap = await getDocs(query(collection(fdb, "publicShows"), where("bandKeys", "array-contains", key), limit(100)));
    for (const d of snap.docs) { const x = d.data(); if (x.ownerUid === ME.uid || FR[x.ownerUid]) continue; add({ ...x, id: x.showId }, { uid: x.ownerUid, handle: x.ownerHandle, pub: true, id: x.showId }); }
  } catch (e) { console.warn("band search", e); }
  if (key.length >= 3) for (const sh of await fetchCatalog("bandKeys", key)) add(sh, { catalog: true });
  const all = [...groups.values()];
  return { up: all.filter(g => isUpcoming(g.show)).sort((a, b) => a.show.date.localeCompare(b.show.date)),
           past: all.filter(g => !isUpcoming(g.show)).sort((a, b) => b.show.date.localeCompare(a.show.date)) };
}
function bandSuggestions(q){
  const k = normBand(q); if (k.length < 2) return [];
  const names = new Map();
  for (const sh of [...S.shows, ...friendList().flatMap(f => f.shows || [])]) for (const b of lineup(sh)) if (normBand(b).includes(k)) names.set(normBand(b), b);
  return [...names.values()].slice(0, 8);
}
function renderSearch(){
  if (S.search.profile) return renderPublicProfile(S.search.profile);
  const m = S.search.mode;
  $("#view").innerHTML = `<div class="crew searchv">
    <div class="seg vswitch" role="group" aria-label="Search for"><button data-smode="people" aria-pressed="${m === "people"}">People</button><button data-smode="bands" aria-pressed="${m === "bands"}">Bands</button></div>
    <input class="search" id="sq" value="${esc(S.search.q)}" placeholder="${m === "people" ? "Name or @username" : "Band name"}" autocapitalize="none" spellcheck="false" aria-label="Search">
    <div id="sres"></div></div>`;
  drawSearchResults();
}
function drawSearchResults(){
  const box = $("#sres"); if (!box) return;
  const q = S.search.q.trim(), m = S.search.mode;
  if (m === "people") {
    const list = S.search.people;
    if (!list) { box.innerHTML = `<div class="ro">Find friends by name or username. Only people who allow search show up, plus your own crew.</div>`; return; }
    if (!list.length) { box.innerHTML = `<div class="empty"><h3>No one found</h3><div>Check the spelling, or ask them for their username.</div></div>`; return; }
    box.innerHTML = `<div class="plist">${list.map(u => `<button class="prow tap" data-sprof="${esc(u.uid)}">${avatar(u.photoURL, u.name)}<div class="pt"><div class="nm">${esc(u.name || u.handle)}</div><div class="hd">@${esc(u.handle)} ${relChip(relationOf(u.uid))}</div></div></button>`).join("")}</div>`;
    return;
  }
  const sug = bandSuggestions(q).filter(b => !ieq(b, q));
  const res = S.search.bands;
  let h = sug.length ? `<div class="tagrow" style="margin-bottom:10px">${sug.map(b => `<button class="tagbtn" data-sband="${esc(b)}">${esc(b)}</button>`).join("")}</div>` : "";
  if (!res) h += `<div class="ro">Search a band to see every show of theirs: logged by you, your crew and public profiles, plus newly announced dates.</div><div id="justann"></div>`;
  else if (!res.up.length && !res.past.length) h += `<div class="empty"><h3>No shows found</h3><div>Nobody you can see has logged "${esc(q)}" yet.</div></div>`;
  else {
    CAT.list = [];
    const row = g => { const sh = g.show, p = parse(sh.date), lu = lineup(sh), mine = g.people.find(x => x.me), up = isUpcoming(sh);
      const who = g.people.map(x => `<button class="chip ${x.me ? "" : x.friend ? "tog" : "crewtag"}" data-sprof="${esc(x.uid)}">${x.me ? "You" : "@" + esc(x.handle)}</button>`).join("");
      const ci = g.catalog ? CAT.list.push(g.catalog) - 1 : -1;
      const open = mine ? `data-open="${esc(mine.id)}"` : ci >= 0 && !g.people.length ? `data-catadd="${ci}"` : g.people.find(x => x.friend) ? `data-fopen="${esc(g.people.find(x => x.friend).uid)}|${esc(g.people.find(x => x.friend).id)}"` : `data-sprof="${esc(g.people[0].uid)}"`;
      const extra = (g.catalog ? `${up ? ticketLink(g.catalog.url) : ""}${!mine ? `<button class="chip catadd" data-catadd="${ci}">+ Add to my log</button>` : ""}` : "");
      return `<div class="bandhit"><button class="prow tap prow-show" ${open}><span class="pdate"><b class="num">${p.d}</b>${MONTHS[(p.m||1)-1]} ${p.y}</span>
        <div class="pt"><div class="nm" style="font-size:20px">${esc(headline(sh) || "Show")}</div>${support(sh).length ? `<div class="ro">w/ ${esc(support(sh).join(" · "))}</div>` : ""}<div class="ro">${esc([sh.venue, sh.city].filter(Boolean).join(" — ") || "Venue unknown")}</div></div></button>
        <div class="tagrow who"><span class="lbl">${g.people.length ? `${g.people.length} ${up ? "going" : "went"}` : "Announced"}</span>${who}${extra}</div></div>`; };
    if (res.up.length) h += `<section class="sect"><h3>Coming up <span class="lbl">${res.up.length}</span></h3>${res.up.map(row).join("")}</section>`;
    if (res.past.length) h += `<section class="sect"><h3>Past shows <span class="lbl">${res.past.length}</span></h3>${res.past.map(row).join("")}</section>`;
  }
  box.innerHTML = h;
  if (!res && m === "bands") drawJustAnnounced();
}
async function openProfile(uid, asPublic){
  if (uid === ME.uid && !asPublic) { S.tab = "me"; renderTab(); window.scrollTo(0, 0); return; }
  if (FR[uid] && !asPublic) { S.tab = "crew"; S.crewSel = uid; S.crewView = "shows"; renderTab(); window.scrollTo(0, 0); return; }
  S.tab = "search"; S.search.profile = uid; S.search.pub = null; renderTab(); window.scrollTo(0, 0);
  try {
    const [u, shows] = await Promise.all([getDoc(doc(fdb, "profiles", uid)), getDocs(query(collection(fdb, "publicShows"), where("ownerUid", "==", uid)))]);
    if (uid !== ME.uid) await blocksMe(uid);
    S.search.pub = { uid, user: { ...(u.exists() ? u.data() : {}), uid }, shows: shows.docs.map(d => ({ ...d.data(), id: d.data().showId || d.id })) };
  } catch (e) { S.search.pub = { uid, user: {}, shows: [], err: true }; }
  if (S.search.profile === uid) renderPublicProfile(uid);
}
function renderPublicProfile(uid){
  const P = S.search.pub;
  const self = uid === ME.uid;
  const back = self ? `<button class="backlink" data-myprofile>‹ My profile</button>` : `<button class="backlink" data-sback>‹ Search</button>`;
  const seg = self ? `<div class="seg big" role="group" aria-label="Preview as"><button data-pubview="public" aria-pressed="${S.pubView !== "crew"}">Public</button><button data-pubview="crew" aria-pressed="${S.pubView === "crew"}">Crew</button></div>` : "";
  if (self && S.pubView === "crew") { renderCrewPreview(back, seg); return; }
  if (!P || P.uid !== uid) { $("#view").innerHTML = `<div class="crew">${back}${seg}${skel("tickets")}</div>`; return; }
  const u = P.user, set = settingsOf(u), rel = relationOf(uid);
  if (isBlocked(u)) { $("#view").innerHTML = `<div class="crew">${back}<div class="empty"><h3>Not available</h3><div>${myBlocks().includes(uid) ? `You blocked this account. <button class="linkbtn" data-unblock="${esc(uid)}">Unblock</button>` : "This profile isn't available."}</div></div></div>`; return; }
  const shows = [...P.shows].sort((a, b) => (b.date || "").localeCompare(a.date || "")), done = shows.filter(countsAsShow);
  const top = profileTop({ name: u.name, handle: u.handle, photo: u.photoURL, cover: u.coverURL || "", bio: u.bio, favBands: favList(u), favVenue: u.favVenue || "" }, false, null);
  const act = rel === "sent" ? `<span class="chip unsure">Request sent</span>` : rel === "asked" ? `<button class="btn red" data-sacceptfrom="${esc(uid)}">Accept their request</button>` : `<button class="btn red" data-sadd="${esc(u.handle || "")}">Add to crew</button>`;
  const bands = counts(done.flatMap(counted)), venues = counts(done.map(x => x.venue || "")).filter(v => v.name);
  const tile = (l, v) => `<div class="tile"><div class="lbl">${l}</div><div class="v num">${v}</div></div>`;
  const stats = set.stats === "public" && shows.length ? `<div class="tiles">${tile("Shows", done.length)}${tile("Bands seen", bands.length)}${tile("Venues", venues.length)}</div>` : "";
  const list = shows.length ? `<section class="sect"><h3>Shows <span class="lbl">${shows.length}</span></h3><div class="list">${shows.map(pubTicket).join("")}</div></section>`
    : `<div class="empty"><h3>Nothing public</h3><div>@${esc(u.handle || "")} keeps their shows to their crew. Add them to see more once they accept.</div></div>`;
  const note = self ? `<div class="pubnote"><b>Public preview.</b> This is what people outside your crew see${settingsOf(u).searchable === "public" ? " (and can find in search)" : ". You're hidden from search"}. Change what's shown in Settings → Privacy.</div>` : "";
  const pm = shows.some(x => items(x, "photos").length) ? `<section class="sect"><h3>Photos &amp; videos</h3>${mediaGrid(shows, uid, "")}</section>` : "";
  $("#view").innerHTML = `<div class="crew">${back}${seg}${note}<section class="prof">${top}</section>${self ? "" : `<div class="prof-act">${act}</div>`}${stats}${pm}${list}${self ? "" : safetyRow(uid, u.handle)}</div>`;
}
// What someone in your crew sees: your log run through your own privacy settings, as a friend would get it.
function crewPreview(){
  const f = { uid: ME.uid, name: PROFILE.name, handle: PROFILE.handle, photo: PROFILE.photoURL, cover: PROFILE.coverURL || "", bio: PROFILE.bio || "",
    favBand: PROFILE.favBand || "", favBands: PROFILE.favBands || [], favVenue: PROFILE.favVenue || "", settings: PROFILE.settings || {}, raw: S.shows, family: false, preview: true };
  applyPrivacy(f); return f;
}
function renderCrewPreview(back, seg){
  const f = crewPreview(), shows = [...f.shows].sort((a, b) => (b.date || "").localeCompare(a.date || "")), firsts = {};
  const note = `<div class="pubnote"><b>Crew preview.</b> This is what people in your crew see. Crew Family also sees anything you set to Family. Change what's shown in Settings → Privacy.</div>`;
  const list = shows.length ? `<section class="sect"><h3>Your shows <span class="lbl">${shows.length}</span></h3><div class="list">${shows.map(s => ticket(s, firsts, { friend: ME.uid })).join("")}</div></section>`
    : `<div class="empty"><h3>Nothing logged</h3><div>Your crew will see your shows here once you log some.</div></div>`;
  $("#view").innerHTML = `<div class="crew">${back}${seg}${note}${profileBlock({ uid: ME.uid, name: f.name, handle: f.handle, photo: f.photo, cover: f.cover, bio: f.bio, favBands: favList(f), favVenue: f.favVenue, shows: f.shows }, false, f, { together: "–", shared: "–" })}${list}</div>`;
}
// Read-only card for a public show (only the fields its owner made public are present).
function pubTicket(sh){
  const p = parse(sh.date), lu = lineup(sh), up = isUpcoming(sh), r = Number(sh.rating) || 0;
  const thumbs = [sh.poster && sh.poster.url, ...(sh.photos || []).map(m => m.url)].filter(Boolean).slice(0, 4);
  return `<div class="ticket ${up ? "upcoming" : ""}" style="cursor:default">
    <div class="stub"><div class="mo">${MONTHS[(p.m||1)-1].toUpperCase()}</div><div class="dd num">${p.d||"?"}</div><div class="dw">${DAYS[p.dt.getDay()]}</div></div>
    <div class="tbody"><div class="head">${esc(lu[0] || "Show")}</div>${lu.length > 1 ? `<div class="sup"><b>w/</b> ${esc(lu.slice(1).join(" · "))}</div>` : ""}
      <div class="venue">${esc([sh.venue, sh.city].filter(Boolean).join(" — ") || "Venue unknown")}</div>
      <div class="chips">${up ? `<span class="chip up">Upcoming</span>` : ""}${!up && r ? `<span class="skulls">${[1,2,3,4,5].map(i => SKULLV(r, i)).join("")}</span>` : ""}
        ${sameAny(sh, S.shows) ? `<span class="chip tog">${isUpcoming(sh) ? "You're going too" : "You were there"}</span>` : ""}${sh.spot ? `<span class="chip">${esc(sh.spot)}</span>` : ""}</div>
      ${sh.notes ? `<div class="ro" style="margin-top:6px">${esc(sh.notes)}</div>` : ""}
      ${thumbs.length ? `<div class="thumbs">${thumbs.map(x => `<img src="${esc(x)}" alt="" loading="lazy" onerror="this.remove()">`).join("")}</div>` : ""}</div></div>`;
}
function searchClick(t){
  if (t.dataset.block) { blockUser(t.dataset.block); return true; }
  if (t.dataset.unblock) { unblockUser(t.dataset.unblock); return true; }
  if (t.dataset.report) { reportUser(t.dataset.report); return true; }
  if (t.dataset.smode) { S.search.mode = t.dataset.smode; S.search.q = ""; renderSearch(); $("#sq").focus(); return true; }
  if (t.dataset.sprof) { openProfile(t.dataset.sprof); return true; }
  if (t.dataset.sband) { S.search.q = t.dataset.sband; renderSearch(); runSearch(); return true; }
  if (t.dataset.catadd !== undefined) { const sh = CAT.list[Number(t.dataset.catadd)]; if (sh) openSheetFrom(sh); return true; }
  if (t.hasAttribute("data-sback")) { S.search.profile = null; renderSearch(); return true; }
  if (t.dataset.sadd !== undefined) { sendRequest(t.dataset.sadd).then(() => { if (S.search.profile) renderPublicProfile(S.search.profile); }); return true; }
  if (t.dataset.sacceptfrom) { const r = REQ.in.find(x => x.from === t.dataset.sacceptfrom && x.status === "pending"); if (r) acceptRequest(r); return true; }
  return false;
}
document.addEventListener("input", e => { if (e.target.id === "sq") { S.search.q = e.target.value; if (S.search.mode === "bands") { const box = $("#sres"); if (box && !S.search.bands) drawSearchResults(); } runSearch(); } });

/* ---------- Show catalog: announced shows pulled daily from Ticketmaster (server side) ---------- */
const CAT = { q: new Map(), recent: null, list: [] };
const catShow = x => ({ id: "cat_" + x.id, date: x.date || "", lineup: Array.isArray(x.lineup) ? x.lineup : [], coHead: !!x.coHead, venue: x.venue || "", city: x.city || "",
  tour: x.tour || "", url: x.url || "", time: x.time || "", status: x.status || "", catalog: true });
async function fetchCatalog(field, key){
  const ck = field + ":" + key;
  if (CAT.q.has(ck)) return CAT.q.get(ck);
  const p = getDocs(query(collection(fdb, "catalog"), where(field, "array-contains", key), limit(60)))
    .then(snap => snap.docs.map(d => catShow({ id: d.id, ...d.data() })).filter(x => x.status !== "cancelled"))
    .catch(e => { console.warn("catalog", e); return []; });
  CAT.q.set(ck, p); return p;
}
async function loadRecent(){
  if (CAT.recent) return CAT.recent;
  try { const d = await getDoc(doc(fdb, "catalogMeta", "recent")); CAT.recent = d.exists() ? JSON.parse(d.data().data || "[]") : []; }
  catch (e) { console.warn("recent", e); CAT.recent = []; }
  return CAT.recent;
}
// "Just announced" (last 2 weeks) for bands in your log or your crew's.
async function drawJustAnnounced(){
  const recent = await loadRecent(), box = $("#justann"); if (!box) return;
  const mine = new Set(S.shows.flatMap(lineup).map(normBand)), crewB = new Set(friendList().flatMap(f => (f.shows || []).flatMap(lineup)).map(normBand)), bucket = new Set(bucketOf(PROFILE).map(normBand)), fol = new Set(followOf(PROFILE).map(normBand));
  const MYK = myTourKeys();
  const have = r => S.shows.some(s => s.date === r.d && lineup(s).some(b => r.l.some(x => normBand(x) === normBand(b)))) || onMyTour(MYK, r.l, !!r.c, r.t);
  const hits = recent.filter(r => r.d >= todayISO && inRadius(r) && !have(r)).map(r => ({ r, bk: r.l.some(b => bucket.has(normBand(b))), fol: r.l.some(b => fol.has(normBand(b))), you: r.l.some(b => mine.has(normBand(b))), crew: r.l.some(b => crewB.has(normBand(b))) }))
    .filter(x => x.bk || x.fol || x.you || x.crew).sort((a, b) => (b.bk - a.bk) || (b.fol - a.fol) || (b.you - a.you) || b.r.f.localeCompare(a.r.f) || a.r.d.localeCompare(b.r.d)).slice(0, 15);
  CAT.list = hits.map(x => catShow({ id: x.r.i, date: x.r.d, lineup: x.r.l, coHead: !!x.r.c, venue: x.r.v, city: x.r.y, tour: x.r.t, url: x.r.u }));
  box.innerHTML = (recent.length ? `<section class="sect"><h3>Just announced</h3><div class="ro" style="margin:-4px 0 8px">New dates for your bucket list, bands you follow, and bands you and your crew have seen. Checked every day.</div>${hits.length ? hits.map((x, i) => {
    const sh = CAT.list[i], p = parse(sh.date), sup = support(sh);
    return `<div class="bandhit"><button class="prow tap prow-show" data-catadd="${i}"><span class="pdate"><b class="num">${p.d}</b>${MONTHS[(p.m||1)-1]} ${p.y}</span>
      <div class="pt"><div class="nm" style="font-size:20px">${esc(headline(sh))}</div>${sup.length ? `<div class="ro">w/ ${esc(sup.join(" · "))}</div>` : ""}<div class="ro">${esc([sh.venue, sh.city].filter(Boolean).join(" — "))}</div></div></button>
      <div class="tagrow who"><span class="lbl">${x.bk ? "On your bucket list" : x.fol ? "You follow them" : x.you ? "You've seen them" : "Your crew's seen them"}</span>${ticketLink(sh.url)}<button class="chip catadd" data-catadd="${i}">+ Add to my log</button></div></div>`; }).join("")
    : `<div class="ro">Nothing new in the last two weeks for your bucket list, bands you follow or bands in your log.</div>`}</section>` : "") + `<div id="bkann" data-async></div>`;
  const sale = (await bucketOnSale()).filter(sh => !hits.some(x => x.r.i === sh.id.replace(/^cat_/, "")) && !onMyTour(MYK, lineup(sh), sh.coHead, sh.tour));
  const b2 = $("#bkann"); if (!b2 || !sale.length) return;
  BK.list = sale.slice(0, 10);
  b2.innerHTML = `<section class="sect"><h3>Bucket list: on sale <span class="lbl">${sale.length}</span></h3>${onSaleRows(BK.list, "data-bkcat")}${sale.length > 10 ? `<div class="ro">See all on your profile.</div>` : ""}</section>`;
}
// Open a new show already filled in from an announced (or someone else's) show.
function openSheetFrom(sh){
  openSheet("__new");
  Object.assign(draft, { date: sh.date, lineup: lineup(sh).slice(), coHead: !!sh.coHead, venue: sh.venue || "", city: sh.city || "", tour: sh.tour || "", ...(webUrl(sh.url || sh.ticketUrl) ? { ticketUrl: webUrl(sh.url || sh.ticketUrl) } : {}) });
  // A festival listing (the festival's name among the "bands", or a huge bill) is logged as a festival.
  const fname = lineup(sh).find(b => FEST_RE.test(b)) || (FEST_RE.test(sh.tour || "") ? sh.tour : "");
  if (fname || lineup(sh).length >= 8) Object.assign(draft, { fest: true, festName: fname || "", lineup: lineup(sh).filter(b => b !== fname), coHead: false });
  MATCH.dateTouched = true; renderSheet();
}
const ticketLink = url => url ? `<a class="chip tix" href="${esc(url)}" target="_blank" rel="noopener">Tickets ›</a>` : "";

// Scroll so the tab's content starts at the top (the tab bar sits at the bottom on phones).
function scrollToContent(){
  const nav = document.querySelector("nav.tabs"), fixed = nav && getComputedStyle(nav).position === "fixed";
  const target = fixed ? $("#view") : nav; if (!target) return;
  window.scrollTo({ top: Math.max(0, target.getBoundingClientRect().top + window.scrollY - (fixed ? 10 : 6)), behavior: "smooth" });
}
/* ---------- Tab bar: ‹ › arrows appear only when the tabs don't fit ---------- */
// Reading tab widths forces a layout, so it waits for the next frame and runs once per frame.
let navRaf = 0;
function navArrows(){ if (!navRaf) navRaf = requestAnimationFrame(() => { navRaf = 0; navArrowsNow(); }); }
function navArrowsNow(){
  const sc = $("#tabScroll"), L = $("#navL"), R = $("#navR"); if (!sc || !L || !R) return;
  const over = sc.scrollWidth > sc.clientWidth + 2;
  L.hidden = !over || sc.scrollLeft < 4;
  R.hidden = !over || sc.scrollLeft + sc.clientWidth >= sc.scrollWidth - 4;
  // a Crew badge scrolled out of view shows as a dot on the › arrow
  const badge = $("#tab-crew .badge-n"), cr = $("#tab-crew");
  R.classList.toggle("dot", !!badge && !R.hidden && cr.offsetLeft - sc.offsetLeft + cr.offsetWidth > sc.scrollLeft + sc.clientWidth);
}
$("#tabScroll")?.addEventListener("scroll", () => requestAnimationFrame(navArrows), { passive: true });
window.addEventListener("resize", navArrows);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(navArrows);
$("#navL")?.addEventListener("click", () => { const sc = $("#tabScroll"); sc.scrollBy({ left: -Math.max(120, sc.clientWidth * .6), behavior: "smooth" }); });
$("#navR")?.addEventListener("click", () => { const sc = $("#tabScroll"); sc.scrollBy({ left: Math.max(120, sc.clientWidth * .6), behavior: "smooth" }); });

/* ---------- Landing: features as a swipeable carousel with ‹ › ---------- */
(function lfCarousel(){
  const tr = $("#lfTrack"); if (!tr) return;
  const slides = [...tr.querySelectorAll(".feat")], dots = [...document.querySelectorAll("[data-lfgo]")], prev = document.querySelector('[data-lf="-1"]'), next = document.querySelector('[data-lf="1"]');
  let idx = 0;
  const go = i => { i = Math.max(0, Math.min(slides.length - 1, i)); tr.scrollTo({ left: slides[i].offsetLeft - tr.offsetLeft, behavior: "smooth" }); };
  const sync = () => {
    const i = Math.round(tr.scrollLeft / Math.max(1, tr.clientWidth)); if (i === idx && dots[i]?.classList.contains("on")) return; idx = i;
    $("#lfCount").textContent = `${i + 1} / ${slides.length}`;
    dots.forEach((d, k) => { d.classList.toggle("on", k === i); d.setAttribute("aria-selected", k === i); });
    const d = dots[i], row = d && d.parentElement; if (row) row.scrollTo({ left: d.offsetLeft - row.offsetLeft - 20, behavior: "smooth" });
    prev.disabled = i === 0; next.disabled = i === slides.length - 1;
  };
  tr.addEventListener("scroll", () => requestAnimationFrame(sync), { passive: true });
  prev.addEventListener("click", () => go(idx - 1)); next.addEventListener("click", () => go(idx + 1));
  dots.forEach(d => d.addEventListener("click", () => go(Number(d.dataset.lfgo))));
  tr.addEventListener("keydown", e => { if (e.key === "ArrowRight") { e.preventDefault(); go(idx + 1); } if (e.key === "ArrowLeft") { e.preventDefault(); go(idx - 1); } });
  prev.disabled = true;
})();

/* ---------- Home: a quick recap of every tab (tap the Pit Log logo) ---------- */
function renderHome(){
  if (!S.loaded) { $("#view").innerHTML = `<div class="home">${S.loaded || S.slow || S.error ? statusBlock() : skel("home")}</div>`; return; }
  const all = sorted(), past = all.filter(countsAsShow), up = all.filter(s => isUpcoming(s) || s.date === todayISO);
  const yr = String(parse(todayISO).y), thisYear = past.filter(s => (s.date || "").startsWith(yr));
  const days = s => Math.round((parse(s.date).dt - parse(todayISO).dt) / 864e5);
  const nx = up.find(s => !s.cancelled), last = past[past.length - 1];
  const skulls = r => r ? `<span class="skulls">${[1,2,3,4,5].map(i => SKULLV(r, i)).join("")}</span>` : "";
  const card = (tab, title, body, cta) => `<button type="button" class="hcard" data-gotab="${tab}"><div class="hct"><h3>${title}</h3><span class="hgo">${cta} ›</span></div>${body}</button>`;
  const big = (n, l) => `<div class="hnum"><b class="num">${n}</b><span>${l}</span></div>`;
  // Shows
  const shows = card("shows", "Shows",
    (nx ? `<div class="hnext"><div class="hcd num">${days(nx) === 0 ? "!" : days(nx)}</div><div><div class="lbl">${days(nx) === 0 ? "Tonight" : days(nx) === 1 ? "Tomorrow" : "Days to next show"}</div><div class="hh">${esc(headline(nx))}</div><div class="ro">${esc([nx.venue, nx.city].filter(Boolean).join(" · "))}</div></div></div>` : `<div class="ro">Nothing on the calendar. Discover has what's coming.</div>`) +
    `<div class="hrow">${big(up.length, "coming up")}${big(thisYear.length, "seen in " + yr)}${big(past.length, "all time")}</div>` +
    (last ? `<div class="hlast"><span class="lbl">Last show</span> <b>${esc(headline(last))}</b> <span class="ro">${esc(fmtDate(last.date))}</span> ${skulls(Number(last.rating) || 0)}</div>` : ""), "All shows");
  // Discover (filled in after the catalog loads)
  const disc = card("disc", "Discover", `<div id="hdisc" data-async><div class="ro">Checking new tour dates…</div></div>`, "Find shows");
  // Stats (this year, falling back to all time)
  const base = thisYear.length ? thisYear : past, lbl = thisYear.length ? yr : "all time";
  const bands = counts(base.flatMap(counted)), venues = counts(base.map(s => s.venue || "")).filter(v => v.name);
  const rated = base.filter(s => Number(s.rating) > 0), avg = rated.length ? (rated.reduce((a, s) => a + Number(s.rating), 0) / rated.length).toFixed(1) : "–";
  const stats = card("stats", "Stats",
    `<div class="hrow">${big(bands.length, "bands · " + lbl)}${big(venues.length, "venues")}${big(avg, "avg skulls")}</div>` +
    (bands[0] ? `<div class="ro">Most seen: <b class="bone">${esc(bands[0].name)}</b>${bands[0].n > 1 ? ` (${bands[0].n}×)` : ""}${venues[0] ? ` · Home turf: <b class="bone">${esc(venues[0].name)}</b>` : ""}</div>` : `<div class="ro">Log a show to start the numbers.</div>`), "All stats");
  // Vault
  const media = []; for (const sh of [...past].reverse()) { if (sh.poster) media.push(pid(sh.poster)); for (const m of [...items(sh, "photos"), ...items(sh, "merch")]) if (m.type !== "video") media.push(m.thumb || m.url || m.id); }
  const vcount = past.reduce((n, sh) => n + (sh.poster ? 1 : 0) + items(sh, "photos").length + items(sh, "merch").length, 0);
  const vault = card("vault", "Vault",
    (media.length ? `<div class="hthumbs">${media.slice(0, 4).map(u => `<img src="${esc(src(u))}" alt="" loading="lazy" onerror="this.remove()">`).join("")}</div>` : "") +
    `<div class="ro">${vcount ? `${vcount} poster${vcount === 1 ? "" : "s"}, photos and merch saved` : "No photos yet. Add posters, photos and merch to any show."}</div>`, "Open vault");
  // Crew
  const crew = friendList(), pending = REQ.in.filter(r => r.status === "pending").length + crew.filter(f => f.famState === "pending" && f.famBy && f.famBy !== ME.uid).length + tagInbox().length;
  const together = up.map(s => ({ s, fr: togetherWith(s) })).filter(x => x.fr.length).slice(0, 2);
  const recent = crew.flatMap(f => (f.shows || []).filter(sh => !isUpcoming(sh) && days(sh) >= -30).map(sh => ({ sh, f }))).sort((a, b) => b.sh.date.localeCompare(a.sh.date)).slice(0, 3);
  const crewCard = card("crew", "Crew",
    (pending ? `<div class="hpend"><b>${pending}</b> waiting on you: requests, invites or tags</div>` : "") +
    `<div class="hrow">${big(crew.length, "in your crew")}${big(up.filter(s => togetherWith(s).length).length, "shows together")}</div>` +
    together.map(x => `<div class="ro">With ${x.fr.map(f => "@" + esc(f.handle)).join(", ")} at <b class="bone">${esc(headline(x.s))}</b>, ${esc(fmtDate(x.s.date))}</div>`).join("") +
    (recent.length ? `<div class="lbl" style="margin-top:6px">Lately</div>` + recent.map(x => `<div class="ro">@${esc(x.f.handle)} saw <b class="bone">${esc(headline(x.sh))}</b></div>`).join("") : (crew.length ? "" : `<div class="ro">Add friends by username to see their shows.</div>`)), "Open crew");
  const hi = new Date().getHours();
  const hello = hi < 12 ? "Morning" : hi < 18 ? "Afternoon" : "Evening";
  const kpi = (n, l, tab) => `<button type="button" class="kpi" data-gotab="${tab}"><b class="num">${n}</b><span>${l}</span></button>`;
  const kpis = `<div class="kpis">${kpi(up.length, "coming up", "shows")}${kpi(thisYear.length, "seen in " + yr, "shows")}${kpi(counts(thisYear.flatMap(lineup)).length, "bands in " + yr, "stats")}${pending ? kpi(pending, "waiting on you", "inbox") : kpi(crew.length, "in your crew", "crew")}</div>`;
  const open = !!S.recapOpen;
  $("#view").innerHTML = `<div class="home"><p class="kick">${hello}, ${esc((PROFILE.name || PROFILE.handle || "").split(" ")[0])}</p>
    ${showDayCta()}${extraHome()}${chatsBlock(true)}${festNudge()}${wrappedCard()}${top5Home()}${startChecklist()}${homeInstallTip()}${(x => x ? `<aside class="hside">${x}</aside>` : "")(onThisDay() + plansHome() + likeSection())}
    <div class="rechead"><h2 class="hh2">Your recap</h2><button class="btn ghost sm" data-recap aria-expanded="${open}">${open ? "Hide details ▴" : "Details ▾"}</button></div>
    ${kpis}
    ${open ? `<div class="hgrid">${shows}${disc}${stats}${vault}${crewCard}</div>` : ""}
    ${(() => { const late = S.shows.filter(x => !isUpcoming(x) && !x.cancelled && x.date && x.date <= todayISO && !(Number(x.rating) > 0) && (parse(todayISO).dt - parse(x.date).dt) / 864e5 <= 7).sort((a, b) => b.date.localeCompare(a.date));
      return late.length ? `<div class="nudges home">${late.slice(0, 3).map(x => `<div class="nudge"><span><b>Rate ${esc(headline(x))}</b> · ${esc(fmtDate(x.date))}</span><button class="btn red sm" data-rateopen="${esc(x.id)}">Rate it</button></div>`).join("")}</div>` : ""; })()}
    ${feedBlock()}</div>`;
  if (open) fillHomeDiscover();
  document.querySelectorAll(".fsoc[data-soc]").forEach(el => { const k = el.dataset.soc; if (!SOC.get(k)) loadSocial(k).then(() => paintSocial(k)); });
}
/* ---------- Show day mode: everything for tonight on one screen ---------- */
const showsToday = () => S.shows.filter(x => !x.cancelled).filter(x => x.date === todayISO || (x.endDate && x.date <= todayISO && x.endDate >= todayISO)).sort((a, b) => (a.time || "").localeCompare(b.time || ""));
function showDayCta(){
  const t = showsToday()[0]; if (!t) return "";
  return `<button class="sdcta" data-showday="${esc(t.id)}"><span class="sdk">🤘 It's show day</span><b>${esc(headline(t))}</b><span class="ro">${esc([t.venue, t.city].filter(Boolean).join(" · "))}</span><span class="sdgo">Open show day mode ›</span></button>`;
}
function catalogFor(x){
  const vk = venueKey(x.venue), lk = normBand(lineup(x)[0]);
  return discRows("").find(r => r.d === x.date && (venueKey(r.v) === vk || (r.l || []).some(b => normBand(b) === lk))) || null;
}
const SD_LOADED = new Set();
function renderShowDay(){
  const list = showsToday(), x = list.find(y => y.id === S.showDayId) || list[0];
  if (!x) { $("#view").innerHTML = `<div class="crew"><button class="backlink" data-gotab="home">‹ Home</button><div class="empty"><h3>No show today</h3><div>Show day mode opens on the day of a show in your log.</div></div></div>`; return; }
  S.showDayId = x.id;
  const cat = catalogFor(x), time = x.time || (cat && cat.h) || "", url = webUrl(x.ticketUrl) || (cat && cat.u) || "";
  if (!cat && !SD_LOADED.has(x.date)) { SD_LOADED.add(x.date); loadDiscover("").then(() => { if (S.tab === "showday" && catalogFor(x)) renderShowDay(); }); }
  let when = "";
  if (time) { const [h, m] = time.split(":").map(Number), start = new Date(); start.setHours(h, m || 0, 0, 0); const mins = Math.round((start - Date.now()) / 60000);
    when = mins > 0 ? `Starts ${fmtTime(time)} · in ${mins >= 60 ? Math.floor(mins / 60) + "h " : ""}${mins % 60}m` : mins > -240 ? `Started ${fmtTime(time)}. You should be in there 🤘` : `Started ${fmtTime(time)}`; }
  const crew = togetherWith(x), tags = tagsOf(x).filter(tg => !crew.some(f => f.uid === tg.uid));
  const today = isFest(x) && x.bandDay ? lineup(x).filter(b => x.bandDay[b] === todayISO) : [];
  const order = (today.length ? today : lineup(x)).slice().reverse(), br = x.bandRatings || {}, rating = Number(x.rating) || 0, pit = Number(x.pit) || 0;
  const skulls = (attr, val, n) => `<span class="picker sm" role="group">${[1, 2, 3, 4, 5].map(i => `<button data-${attr}="${n !== undefined ? esc(n) + "|" : ""}${i}" aria-pressed="${val >= i - 0.5}" aria-label="${i} skull${i > 1 ? "s" : ""}">${SKULLV(val, i)}</button>`).join("")}</span>`;
  const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([x.venue, x.city].filter(Boolean).join(", "))}`;
  $("#view").innerHTML = `<div class="showday">
    ${list.length > 1 ? `<div class="seg" role="group" aria-label="Today's shows">${list.map(y => `<button data-sdpick="${esc(y.id)}" aria-pressed="${y.id === x.id}">${esc(headline(y))}</button>`).join("")}</div>` : ""}
    <div class="sdhero"><span class="lbl">Tonight</span><h2>${esc(headline(x))}</h2>${support(x).length ? `<div class="sdsup">w/ ${esc(support(x).join(" · "))}</div>` : ""}
      <div class="ro">${esc([x.venue, x.city].filter(Boolean).join(" · "))}${x.tour ? ` · ${esc(x.tour)}` : ""}</div>
      ${when ? `<div class="sdwhen">${esc(when)}</div>` : `<div class="ro sdwhen">Start time not listed. Check your ticket.</div>`}${wxLine(x)}</div>
    <div class="sdbtns">${tixVendorBtn(x, "btn red")}<a class="btn${tixVendorBtn(x) ? "" : " red"}" href="${esc(maps)}" target="_blank" rel="noopener">Directions</a>${hasTickets(x) ? `<button class="btn" data-tixopen="${esc(x.id)}:0">Saved ticket info</button>` : ""}${url && !tixVendorBtn(x) ? `<a class="btn" href="${esc(url)}" target="_blank" rel="noopener">Tickets</a>` : ""}<button class="btn" data-sdphotos>Add photos</button><button class="btn" data-sdshare>Share</button></div>
    <section class="sect"><h3>Your tickets</h3>${ticketStrip(x, { edit: true })}<div class="ro">Private: only you can see this.</div></section>
    ${crew.length || tags.length ? `<section class="sect"><h3>Your crew tonight</h3><div class="chips">${crew.map(f => `<span class="chip tog">@${esc(f.handle)}</span>`).join("")}${tags.map(tg => `<span class="chip">${esc(personLabel(tg.uid, tg.name))}</span>`).join("")}</div></section>` : ""}
    <section class="sect"><h3>The lineup</h3><div class="ro">Rate each band when their set ends. It saves right away.</div>
      <div class="sdlu">${order.map((b, i) => `<div class="sdband"><div><span class="sdpos lbl">${i === order.length - 1 ? "Headliner" : i === 0 ? "Opener" : "&nbsp;"}</span><button class="n bandlink" data-bandp="${esc(b)}">${esc(b)}</button></div>${skulls("sdband", Number(br[b]) || 0, b)}</div>`).join("")}</div></section>
    ${liveSetlist(x)}
    <section class="sect"><h3>The night</h3>
      <div class="sdrate"><span class="lbl">Overall</span>${skulls("sdall", rating)}</div>
      <div class="sdrate"><span class="lbl">Pit</span><span class="picker sm meter" role="group">${[1, 2, 3, 4, 5].map(i => `<button data-sdpit="${i}" aria-pressed="${pit >= i - 0.5}" aria-label="Pit ${i}"><i style="background:${pit >= i ? "var(--blood)" : pit >= i - 0.5 ? "linear-gradient(90deg,var(--blood) 50%,var(--slab) 50%)" : "var(--slab)"}"></i></button>`).join("")}</span></div>
      <label class="field"><span class="lbl">Moment to remember</span><input id="sdHigh" value="${esc(x.highlight || "")}" placeholder="Ex: Wall of death during the last song"></label>
      <button class="btn ghost" data-open="${esc(x.id)}">Open the full show</button></section>
  </div>`;
}
async function sdSave(patch, quiet){
  const x = S.shows.find(y => y.id === S.showDayId); if (!x) return;
  if (Object.entries(patch).every(([k, v]) => JSON.stringify(x[k]) === JSON.stringify(v))) return;
  Object.assign(x, patch); if (!quiet) renderShowDay(); else toast("Saved");
  try { await updateDoc(myShow(x.id), patch); } catch (e) { handleWriteErr(e); }
}
function showDayClick(t){
  if (t.dataset.showday !== undefined) { S.showDayId = t.dataset.showday; S.tab = "showday"; renderTab(); window.scrollTo(0, 0); return true; }
  if (S.tab !== "showday" || S.open) return false;
  const x = S.shows.find(y => y.id === S.showDayId); if (!x) return false;
  if (t.dataset.sdpick) { S.showDayId = t.dataset.sdpick; renderShowDay(); return true; }
  if (t.dataset.sdband) { const i = t.dataset.sdband.lastIndexOf("|"), b = t.dataset.sdband.slice(0, i), v = Number(t.dataset.sdband.slice(i + 1)); const r = { ...(x.bandRatings || {}) }; const nv = stepRating(Number(r[b]) || 0, v); if (nv) r[b] = nv; else delete r[b];
    // At a festival, rating a set means you saw it.
    if (isFest(x) && nv && !(x.watched || []).some(w => normBand(w) === normBand(b))) sdSave({ bandRatings: r, watched: [...(x.watched || []), b] }); else sdSave({ bandRatings: r }); return true; }
  if (t.dataset.sdslband) { S.sdBand = t.dataset.sdslband; renderShowDay(); return true; }
  if (t.dataset.sdsong) { sdSong(t.dataset.sdsong); return true; }
  if (t.dataset.sdslundo !== undefined) { sdSong("", Number(t.dataset.sdslundo)); return true; }
  if (t.dataset.sdall) { const nv = stepRating(Number(x.rating) || 0, Number(t.dataset.sdall)); sdSave({ rating: nv, ...(nv ? { ratedAt: Date.now() } : {}) }); return true; }
  if (t.dataset.sdpit) { sdSave({ pit: stepRating(Number(x.pit) || 0, Number(t.dataset.sdpit)) }); return true; }
  if (t.hasAttribute("data-sdphotos")) { openSheet(x.id); S.editing = true; renderSheet(true); setTimeout(() => { const g = document.querySelector('#sheetRoot input[data-upkind="photos"]'); if (g) g.closest(".sect")?.scrollIntoView({ block: "start" }); }, 80); return true; }
  if (t.hasAttribute("data-sdshare")) { shareShow(x); return true; }
  return false;
}
document.addEventListener("change", e => { if (e.target.id === "sdHigh" && S.tab === "showday") sdSave({ highlight: e.target.value.trim() }, true); });
/* ---------- Festivals waiting for "who did you see" (Home) ---------- */
function festNudge(){
  const p = S.shows.filter(s => festPending(s) && s.date >= L_addDaysISO(todayISO, -180)).sort((a, b) => b.date.localeCompare(a.date))[0]; if (!p) return "";
  return `<button class="sdcta fnudge" data-open="${esc(p.id)}"><span class="sdk">Finish your festival</span><b>${esc(headline(p))}</b><span class="ro">Tick the bands you saw so it counts in your stats ›</span></button>`;
}
const L_addDaysISO = (d, n) => { const x = new Date(d + "T12:00:00"); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
/* ---------- Year in review on Home: December through mid-January, for the year with shows in it ---------- */
function wrapYear(){ const p = parse(todayISO); return p.m === 12 ? p.y : p.m === 1 && p.d <= 15 ? p.y - 1 : 0; }
function wrappedCard(){
  const y = wrapYear(); if (!y) return ""; let gone = false; try { gone = localStorage.getItem("pitlog.wrapGone") === String(y); } catch (_) {}
  const n = S.shows.filter(s => !isUpcoming(s) && (s.date || "").startsWith(String(y))).length; if (gone || !n) return "";
  return `<section class="wraphome"><button class="wrapbtn" data-wrapy="${y}"><span class="lbl">Your ${y}</span><b>Year in review</b><span>${n} show${n > 1 ? "s" : ""}. Top bands, your pit crew and the best night, as cards to share ›</span></button><button class="linkbtn" data-wrapgone="${y}">Hide</button></section>`;
}
/* ---------- First shows: one by hand, or a backfill of many past nights at once ---------- */
function firstShowChoice(){
  $("#modalRoot").innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Log your shows"><div class="mbox fsc">
    <h3>Log your shows</h3>
    ${FEAT.setlist !== false ? `<button class="fscopt" data-first><b>Name a band or two you've seen</b><span class="ro">We find their shows near you, you tick the nights you were there. Takes a minute.</span></button>` : ""}
    <button class="fscopt" data-backfill><b>Search past shows</b><span class="ro">Look up any band by year or tour and add lots of nights at once. Full bill and setlist included.</span></button>
    <button class="fscopt" data-newshow><b>Add one show</b><span class="ro">Past or upcoming, filled in by hand or from a tour listing.</span></button>
    ${FEAT.setlist !== false ? `<button class="fscopt" data-bfimport><b>Import from setlist.fm</b><span class="ro">If you already mark shows you attended on setlist.fm.</span></button>` : ""}
    <div class="mbtns"><button class="btn ghost" data-fscclose>Not now</button></div></div></div>`;
  const root = $("#modalRoot");
  root.onclick = e => { const b = e.target.closest("button"); if (!b && e.target !== root.firstElementChild) return;
    const go = f => { root.innerHTML = ""; root.onclick = null; f && f(); };
    if (!b) return go();
    if (b.hasAttribute("data-first")) go(openFirst);
    else if (b.hasAttribute("data-backfill")) go(startBackfill);
    else if (b.hasAttribute("data-newshow")) go(() => openSheet("__new"));
    else if (b.hasAttribute("data-bfimport")) go(() => { S.tab = "settings"; S.setSec = "data"; renderTab(); window.scrollTo(0, 0); setTimeout(() => { const i = $("#slUser"); if (i) { i.scrollIntoView({ block: "center" }); i.focus(); } }, 80); });
    else if (b.hasAttribute("data-fscclose")) go(); };
}
function startBackfill(){
  $("#modalRoot").innerHTML = ""; PAST.backfill = true; S.tab = "disc"; S.disc.view = "past"; renderTab(); window.scrollTo(0, 0);
  setTimeout(() => { const i = $("#pq"); if (i) i.focus(); }, 60);
}
/* ---------- Get started: a short checklist for new accounts, until it's done or hidden ---------- */
function gsSteps(){
  const st = [
    ["show", "Log your first show", "Past or upcoming. Every show counts.", S.shows.length > 0],
    ["rate", "Rate a show you've been to", "Skulls for the night, bars for the pit.", S.shows.some(x => Number(x.rating) > 0)],
    ["photo", "Add a profile photo", "So your crew knows it's you.", !!PROFILE.photoURL],
    ["crew", "Add someone to your crew", "Send a request or a text invite.", friendList().length > 0 || REQ.out.some(r => r.status === "pending")],
    ["bucket", "Start a bucket list", "Bands you want to see. We'll tell you when they tour.", bucketOf(PROFILE).length > 0],
    ["area", "Set your area", "Your ZIP and how far you'll travel, so Discover and tour alerts are about shows you can get to.", !!S.home]];
  // Phones only. Ticks itself once Pit Log is opened from the home screen; on iPhone it unlocks notifications, so it comes first.
  if (PHONE_UA.ios || PHONE_UA.android) st.push(["install", "Put Pit Log on your home screen", PHONE_UA.ios ? "Opens like an app, and turns on notifications for iPhone." : "Opens full screen like an app.", STANDALONE]);
  if (pushSupported()) st.push(["push", "Turn on phone notifications", "Tags, comments and show day reminders.", pushOnHere() || !!PROFILE.pushOn]);
  return st;
}
function startChecklist(){
  if (!PROFILE || PROFILE.gsHidden || S.shows.length >= 10) return "";
  const st = gsSteps(), done = st.filter(x => x[3]).length; if (done === st.length) return "";
  const next = st.find(x => !x[3]), todo = st.filter(x => !x[3]), shown = S.gsAll ? st : todo.slice(0, 2), more = st.length - shown.length;
  return `<section class="gstart" aria-label="Get started"><div class="gshead"><h3>Get started</h3><span class="lbl">${done} of ${st.length} done</span><button class="linkbtn" data-gshide>Hide</button></div>
    <div class="gsbar"><i style="width:${Math.round(done / st.length * 100)}%"></i></div>
    <div class="gslist">${shown.map(([k, t, sub, ok]) => `<button class="gsi${ok ? " ok" : ""}${k === next[0] ? " nx" : ""}" data-gs="${k}" ${ok ? "disabled" : ""}><span class="gsck" aria-hidden="true">${ok ? "✓" : ""}</span><span><b>${esc(t)}</b>${ok ? "" : `<span class="ro">${esc(sub)}</span>`}</span>${ok ? "" : `<span class="chev" aria-hidden="true">›</span>`}</button>`).join("")}</div>
    ${more > 0 || S.gsAll ? `<button type="button" class="linkbtn gsmore" data-gsall>${S.gsAll ? "Show less" : `See all ${st.length} steps`}</button>` : ""}</section>`;
}
async function gsHide(){ PROFILE.gsHidden = true; cacheProfile(); renderHome(); toastUndo("Checklist hidden", async () => { PROFILE.gsHidden = false; cacheProfile(); renderHome(); await updateDoc(doc(fdb, "users", ME.uid), { gsHidden: false }); });
  try { await updateDoc(doc(fdb, "users", ME.uid), { gsHidden: true }); } catch (_) {} }
function gsGo(k){
  if (k === "show") firstShowChoice();
  else if (k === "rate") { const p = sorted().filter(x => !isUpcoming(x)).pop(); if (p) { openSheet(p.id); S.editing = true; renderSheet(true); } else openSheet("__new"); }
  else if (k === "photo") editProfile();
  else if (k === "crew") { S.tab = "crew"; S.crewSel = null; renderTab(); window.scrollTo(0, 0); }
  else if (k === "bucket") { S.tab = "me"; renderTab(); setTimeout(() => { const i = $("#bk-in"); if (i) { i.scrollIntoView({ block: "center" }); i.focus(); } }, 60); }
  else if (k === "area") homeAreaModal();
  else if (k === "install") { if (INSTALL_EVT && !PHONE_UA.inApp) { const ev = INSTALL_EVT; ev.prompt(); ev.userChoice.then(c => { INSTALL_EVT = null; tipRerender(); }).catch(() => {}); return; }
    S.showInstall = true; renderHome(); setTimeout(() => { const c = $("#homeInstall"); if (c) c.scrollIntoView({ block: "center", behavior: "smooth" }); }, 60); }
  else if (k === "push") { S.tab = "settings"; S.setSec = "push"; renderTab(); window.scrollTo(0, 0); }
}

/* ---------- Show day weather (Open-Meteo, free, no key) ----------
   The venue's spot comes from the tour listing when it's in the catalog, otherwise the city is looked up.
   Forecasts reach about two weeks out; shown from a week before the show. Cached for the session. */
const WX = new Map();
const ST_NAMES = { AL:"Alabama",AK:"Alaska",AZ:"Arizona",AR:"Arkansas",CA:"California",CO:"Colorado",CT:"Connecticut",DE:"Delaware",DC:"District of Columbia",FL:"Florida",GA:"Georgia",HI:"Hawaii",ID:"Idaho",IL:"Illinois",IN:"Indiana",IA:"Iowa",KS:"Kansas",KY:"Kentucky",LA:"Louisiana",ME:"Maine",MD:"Maryland",MA:"Massachusetts",MI:"Michigan",MN:"Minnesota",MS:"Mississippi",MO:"Missouri",MT:"Montana",NE:"Nebraska",NV:"Nevada",NH:"New Hampshire",NJ:"New Jersey",NM:"New Mexico",NY:"New York",NC:"North Carolina",ND:"North Dakota",OH:"Ohio",OK:"Oklahoma",OR:"Oregon",PA:"Pennsylvania",RI:"Rhode Island",SC:"South Carolina",SD:"South Dakota",TN:"Tennessee",TX:"Texas",UT:"Utah",VT:"Vermont",VA:"Virginia",WA:"Washington",WV:"West Virginia",WI:"Wisconsin",WY:"Wyoming" };
const WX_CODE = c => c === 0 ? "Clear" : c <= 2 ? "Partly cloudy" : c === 3 ? "Cloudy" : c <= 48 ? "Fog" : c <= 57 ? "Drizzle" : c <= 67 ? "Rain" : c <= 77 ? "Snow" : c <= 82 ? "Showers" : c <= 86 ? "Snow showers" : "Thunderstorms";
function wxFor(x){
  if (!x || !x.date) return null;
  const days = Math.round((parse(x.date).dt - parse(todayISO).dt) / 864e5); if (days < 0 || days > 7) return null;
  const k = x.date + "|" + (x.venue || "") + "|" + (x.city || ""); if (WX.has(k)) return WX.get(k);
  WX.set(k, "loading");
  (async () => {
    let lat = null, lng = null; const cat = catalogFor(x); if (cat && cat.a != null) { lat = cat.a; lng = cat.n; }
    if (lat == null && x.city) { const [c, st] = x.city.split(",").map(t => t.trim());
      const g = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(c)}&count=10&language=en&format=json`).then(r => r.json()).catch(() => ({}));
      const hit = (g.results || []).find(r => !st || r.admin1 === ST_NAMES[st] || r.country_code === st) || (g.results || [])[0]; if (hit) { lat = hit.latitude; lng = hit.longitude; } }
    if (lat == null) { WX.set(k, false); return; }
    const C = KM(), u = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_probability_max&hourly=temperature_2m&temperature_unit=${C ? "celsius" : "fahrenheit"}&timezone=auto&start_date=${x.date}&end_date=${x.date}`;
    const f = await fetch(u).then(r => r.json()).catch(() => null);
    if (!f || !f.daily || !f.daily.time || !f.daily.time.length) { WX.set(k, false); return; }
    const ev = f.hourly && f.hourly.temperature_2m ? f.hourly.temperature_2m[20] : null;
    WX.set(k, { desc: WX_CODE(f.daily.weathercode[0]), hi: Math.round(f.daily.temperature_2m_max[0]), lo: Math.round(f.daily.temperature_2m_min[0]), rain: f.daily.precipitation_probability_max[0], eve: ev != null ? Math.round(ev) : null, unit: C ? "C" : "F" });
    if (S.tab === "showday") renderShowDay(); else if (S.open === x.id && draft && !S.editing) renderSheet();
  })();
  return "loading";
}
function wxLine(x){
  const w = wxFor(x); if (!w || w === "loading") return "";
  return `<div class="wxline" title="Forecast from Open-Meteo"><span class="lbl">Weather</span> ${esc(w.desc)} · ${w.hi}°/${w.lo}°${w.unit}${w.eve != null ? ` · about ${w.eve}° at 8 PM` : ""}${w.rain >= 20 ? ` · ${w.rain}% chance of rain` : ""}</div>`;
}

/* ---------- Live setlist on Show day ----------
   Tap songs as they're played (suggestions come from the band's recent setlists on setlist.fm); the show's setlist
   fills in as you go, in the order you tap. Songs not suggested can be typed in. */
function liveSetlist(x){
  if (!FEAT.setlist) return "";
  const lu = lineup(x); if (!lu.length) return "";
  const band = lu.find(b => normBand(b) === normBand(S.sdBand || "")) || lu[0], k = normBand(band);
  const played = ((x.songs || {})[band] || []).filter(Boolean), have = new Set(played.map(t => t.toLowerCase()));
  const r = RECENT.data.get(k);
  if (r === undefined) { RECENT.data.set(k, null); callAccount("recentSetlists", { band }).then(j => RECENT.data.set(k, j.recent || false)).catch(() => RECENT.data.set(k, false)).finally(() => { if (S.tab === "showday") renderShowDay(); }); }
  const cand = r && r.last ? [...new Set([...(r.last.songs || []), ...((r.top || []).map(t => t[0]))])] : [];
  const rest = cand.filter(t => !have.has(t.toLowerCase()));
  return `<section class="sect livesl"><h3>Setlist as it happens</h3>
    ${lu.length > 1 ? `<div class="seg" role="group" aria-label="Band">${lu.slice().reverse().map(b => `<button data-sdslband="${esc(b)}" aria-pressed="${b === band}">${esc(b)}</button>`).join("")}</div>` : ""}
    <div class="ro">Tap each song when ${esc(band)} plays it. ${played.length ? `${played.length} so far.` : ""}</div>
    ${played.length ? `<ol class="slplayed">${played.map((t, i) => `<li><span>${esc(t)}</span><button class="tixdel" data-sdslundo="${i}" aria-label="Remove ${esc(t)}">×</button></li>`).join("")}</ol>` : ""}
    <div class="slcand">${r === null || r === undefined ? `<span class="ro">Loading their recent songs…</span>` : rest.map(t => `<button class="chip" data-sdsong="${esc(t)}">${esc(t)}</button>`).join("") || `<span class="ro">${cand.length ? "Every suggested song is in." : "No recent setlists to suggest from."}</span>`}</div>
    <form class="bkadd sdslform" autocomplete="off"><input id="sdslIn" placeholder="Another song" maxlength="120" aria-label="Add a song"><button class="btn">Add</button></form></section>`;
}
function sdSong(title, undoIndex){
  const x = S.shows.find(y => y.id === S.showDayId); if (!x) return;
  const lu = lineup(x), band = lu.find(b => normBand(b) === normBand(S.sdBand || "")) || lu[0];
  const list = ((x.songs || {})[band] || []).slice();
  if (undoIndex !== undefined) list.splice(undoIndex, 1); else { const t = String(title || "").trim().slice(0, 120); if (!t || list.some(s => s.toLowerCase() === t.toLowerCase())) return; list.push(t); }
  sdSave({ songs: { ...(x.songs || {}), [band]: list } });
}
document.addEventListener("submit", e => { if (!e.target.classList || !e.target.classList.contains("sdslform")) return; e.preventDefault(); const i = $("#sdslIn"); if (i && i.value.trim()) { sdSong(i.value); } });
