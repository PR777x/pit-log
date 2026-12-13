/* ---------- On this day: past shows from today's date in earlier years (Home) ---------- */
function onThisDay(){
  if (!S.loaded) return "";
  const md = todayISO.slice(5), y = parse(todayISO).y;
  const hits = S.shows.filter(s => s.date && s.date.slice(5) === md && parse(s.date).y < y).sort((a, b) => a.date.localeCompare(b.date));
  if (!hits.length) return "";
  return `<section class="otd"><h2 class="hh2">On this day</h2>${hits.slice(0, 3).map(s => {
    const n = y - parse(s.date).y, r = Number(s.rating) || 0, ph = items(s, "photos").length;
    const th = s.poster ? pid(s.poster) : (m0 => m0.thumb || m0.url)(items(s, "photos").find(m => m.type !== "video") || {});
    return `<button type="button" class="otdc" data-otd="${esc(s.id)}">${th ? `<img src="${esc(src(th))}" alt="" loading="lazy" onerror="this.remove()">` : `<span class="otdy"><b class="num">${n}</b>yr${n > 1 ? "s" : ""}</span>`}
      <span class="otdt"><span class="lbl">${n} year${n > 1 ? "s" : ""} ago · ${esc(fmtDate(s.date))}</span><b>${esc(headline(s) || "A show")}</b>
      <span class="ro">${esc([s.venue, s.city].filter(Boolean).join(" · "))}</span>
      <span class="otdm">${r ? `<span class="skulls">${[1,2,3,4,5].map(i => SKULLV(r, i)).join("")}</span>` : ""}${ph ? `<span class="ro">${ph} photo${ph > 1 ? "s" : ""}</span>` : ""}</span></span></button>`; }).join("")}</section>`;
}

/* ---------- Who's in?: ask some of your crew about a show; they answer Going / Maybe / Can't ----------
   plans/{id}: { by, byHandle, byName, date, venue, city, lineup, tour, url, crew: [uids incl. by], answers: {uid: going|maybe|no} } */
let PLANS = [];
function watchPlans(){
  UNSUBS.push(onSnapshot(query(collection(fdb, "plans"), where("crew", "array-contains", ME.uid)), snap => {
    PLANS = snap.docs.map(d => ({ id: d.id, ...d.data() })); updateBell();
    if (S.open || LB || $("#modalRoot").innerHTML) return;
    if (S.tab === "inbox") renderInbox(); else if (S.tab === "home") renderHome();
  }, err => console.warn("plans", err)));
}
const activePlans = () => PLANS.filter(p => p.date && p.date >= todayISO && Array.isArray(p.crew)).sort((a, b) => a.date.localeCompare(b.date));
const plansWaiting = () => ME ? activePlans().filter(p => p.by !== ME.uid && !(p.answers || {})[ME.uid]) : [];
const planWho = (p, uid) => uid === ME.uid ? "You" : "@" + ((FR[uid] && FR[uid].handle) || (uid === p.by && p.byHandle) || "crew");
function planCard(p){
  const a = p.answers || {}, mine = a[ME.uid], inLog = sameAny(p, S.shows);
  const grp = k => p.crew.filter(u => a[u] === k), wait = p.crew.filter(u => !a[u] && u !== ME.uid);
  const line = (k, l) => grp(k).length ? `<div class="pans"><span class="lbl">${l}</span> ${grp(k).map(u => esc(planWho(p, u))).join(", ")}</div>` : "";
  return `<div class="plan">
    <div class="pq">${p.by === ME.uid ? "You asked" : `${esc(planWho(p, p.by))} asked`}: who's in?</div>
    <b class="bone">${esc(headline(p) || "A show")}</b><div class="ro">${esc([fmtDate(p.date), p.venue, p.city].filter(Boolean).join(" · "))}</div>
    ${line("going", "Going")}${line("maybe", "Maybe")}${line("no", "Can't")}${wait.length ? `<div class="pans ro">Waiting on ${wait.map(u => esc(planWho(p, u))).join(", ")}</div>` : ""}
    <div class="seg pseg" role="group" aria-label="Your answer">${[["going", "Going 🤘"], ["maybe", "Maybe"], ["no", "Can't"]].map(([k, l]) => `<button type="button" data-planans="${esc(p.id)}|${k}" aria-pressed="${mine === k}">${l}</button>`).join("")}</div>
    <div class="tagrow">${inLog ? `<span class="chip tog">In your log</span>` : mine === "going" ? `<button type="button" class="chip catadd" data-planadd="${esc(p.id)}">+ Add to my shows</button>` : ""}${p.url ? ticketLink(p.url) : ""}
      ${p.by === ME.uid ? `<button type="button" class="linkbtn" data-planmore="${esc(p.id)}">Ask more people</button><button type="button" class="linkbtn" data-plandel="${esc(p.id)}">Cancel</button>` : ""}</div></div>`;
}
function plansHome(){
  const list = activePlans(); if (!list.length) return "";
  const first = [...plansWaiting(), ...list].filter((p, i, a) => a.indexOf(p) === i);
  return `<section class="plans"><h2 class="hh2">Who's in?</h2>${first.slice(0, 2).map(planCard).join("")}${list.length > 2 ? `<button type="button" class="btn ghost sm" data-gotab="inbox">See all ${list.length}</button>` : ""}</section>`;
}
function plansInbox(){
  const list = activePlans(); if (!list.length) return "";
  const first = [...plansWaiting(), ...list].filter((p, i, a) => a.indexOf(p) === i);
  return `<section class="sect plans"><h3>Who's in? <span class="lbl">${list.length}</span></h3>${first.map(planCard).join("")}</section>`;
}
function askWho(sh){
  const fl = friendList(); if (!fl.length) { toast("Add people to your crew first"); return; }
  const ex = PLANS.find(p => p.by === ME.uid && sameShow(p, sh)), already = new Set(ex ? ex.crew : []), root = $("#modalRoot");
  const close = () => { root.innerHTML = ""; root.onclick = root.onchange = null; };
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Who's in?"><div class="mbox">
    <h3>Who's in?</h3><div class="ro"><b class="bone">${esc(headline(sh) || "A show")}</b> · ${esc([fmtDate(sh.date), sh.venue].filter(Boolean).join(" · "))}</div>
    <div class="ro" style="margin:8px 0">Pick who to ask. They get a notice and answer Going, Maybe or Can't.</div>
    <label class="wcheck wall"><input type="checkbox" id="waAll"> <span>Everyone</span></label>
    <div class="wlist">${fl.map(f => `<label class="wcheck"><input type="checkbox" value="${esc(f.uid)}" ${already.has(f.uid) ? "checked disabled" : ""}>${avatar(f.photo, f.name, "sm")}<span>${esc(f.name || f.handle)} <span class="ro">@${esc(f.handle)}${already.has(f.uid) ? " · asked" : ""}</span></span></label>`).join("")}</div>
    <div class="ro" id="waMsg" role="status"></div>
    <div class="mbtns"><button type="button" class="btn ghost" data-wax>Cancel</button><button type="button" class="btn red" data-wasend>Ask them</button></div></div></div>`;
  root.onchange = e => { if (e.target.id === "waAll") root.querySelectorAll(".wlist input:not(:disabled)").forEach(i => { i.checked = e.target.checked; }); };
  root.onclick = async e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.hasAttribute("data-wax")) { close(); return; }
    if (!b.hasAttribute("data-wasend")) return;
    const pick = [...root.querySelectorAll(".wlist input:checked:not(:disabled)")].map(i => i.value);
    if (!pick.length) { $("#waMsg").textContent = "Pick at least one person."; return; }
    b.disabled = true;
    try {
      if (ex) await updateDoc(doc(fdb, "plans", ex.id), { crew: [...new Set([...ex.crew, ...pick])].slice(0, 31) });
      else await addDoc(collection(fdb, "plans"), { by: ME.uid, byHandle: PROFILE.handle || "", byName: PROFILE.name || "", date: sh.date,
        venue: String(sh.venue || "").slice(0, 120), city: String(sh.city || "").slice(0, 80), lineup: lineup(sh).slice(0, 20), tour: String(sh.tour || "").slice(0, 120),
        url: String(sh.url || "").slice(0, 500), crew: [ME.uid, ...pick].slice(0, 31), answers: sameAny(sh, S.shows) ? { [ME.uid]: "going" } : {}, at: serverTimestamp() });
      close(); toast(`Asked ${pick.length} ${pick.length === 1 ? "person" : "people"}. Answers show up in Activity.`, 3200);
    } catch (err) { b.disabled = false; handleWriteErr(err); }
  };
}
async function answerPlan(id, k){
  const p = PLANS.find(x => x.id === id); if (!p || (p.answers || {})[ME.uid] === k) return;
  p.answers = { ...(p.answers || {}), [ME.uid]: k }; S.tab === "inbox" ? renderInbox() : S.tab === "home" ? renderHome() : null;
  try { await updateDoc(doc(fdb, "plans", id), { [`answers.${ME.uid}`]: k }); if (k === "going" && !sameAny(p, S.shows)) toast("You're in. Tap + Add to my shows to put it in your log.", 3200); }
  catch (e) { handleWriteErr(e); }
}

/* ---------- Same night, not tagged: crew who logged the same show separately ---------- */
const DUPNO = "pitlog.dupNo";
function dupNo(){ try { return new Set(JSON.parse(localStorage.getItem(DUPNO) || "[]")); } catch (_) { return new Set(); } }
function sameNightCrew(d){
  if (!d || !d.id || d.id === "__new" || !d.date || !ME) return [];
  const no = dupNo(), mine = new Set(Array.isArray(d.taggedUids) ? d.taggedUids : []);
  return friendList().filter(f => {
    if (mine.has(f.uid) || no.has(d.id + "|" + f.uid)) return false;
    return !!showsOn(f.shows || [], d.date).find(x => sameShow(d, x));
  });
}
const dupNames = fl => { const n = fl.map(f => "@" + f.handle); return n.length > 2 ? `${n[0]}, ${n[1]} +${n.length - 2}` : n.join(" and "); };
function dupOffer(d){
  const fl = sameNightCrew(d); if (!fl.length) return "";
  return `<div class="sect dupoffer"><div><b>${esc(dupNames(fl))} logged this night too.</b><div class="ro">${fl.every(f => (showsOn(f.shows || [], d.date).find(x => sameShow(d, x)) || {}).taggedUids?.includes?.(ME.uid)) ? "They tagged you. Tag them back so it shows on both." : "Tag them so it shows you went together."}</div></div>
    <div class="tagrow"><button type="button" class="btn sm red" data-duptag="${esc(d.id)}">Tag ${fl.length > 1 ? "them" : esc("@" + fl[0].handle)}</button><button type="button" class="btn sm ghost" data-dupno="${esc(d.id)}">Not together</button></div></div>`;
}
function dupList(){
  const since = parse(todayISO).y - 3;
  return S.shows.filter(s => !isUpcoming(s) && s.date && parse(s.date).y >= since).sort((a, b) => b.date.localeCompare(a.date))
    .map(s => ({ s, fl: sameNightCrew(s) })).filter(x => x.fl.length).slice(0, 10);
}
function dupInbox(){
  const list = dupList(); if (!list.length) return "";
  return `<section class="sect"><h3>Same night, not tagged <span class="lbl">${list.length}</span></h3><div class="ro" style="margin-bottom:8px">Your crew logged these shows on their own. Tag them so it shows you went together.</div>
    <div class="plist">${list.map(({ s, fl }) => `<div class="prow"><div class="pt"><div class="nm">${esc(headline(s) || "A show")}</div><div class="hd">${esc(fmtDate(s.date))} · ${esc(dupNames(fl))}</div></div>
      <button type="button" class="btn red sm" data-duptag="${esc(s.id)}">Tag</button><button type="button" class="btn ghost sm" data-dupno="${esc(s.id)}">Not together</button></div>`).join("")}</div></section>`;
}
async function dupTag(id){
  const s = S.shows.find(x => x.id === id); if (!s) return; const fl = sameNightCrew(s); if (!fl.length) return;
  const tagged = tagsOf(s).slice(), ww = crew(s).slice();
  for (const f of fl) { const nm = firstName(f); if (!tagged.some(t => t.uid === f.uid)) tagged.push({ name: nm, uid: f.uid }); if (!ww.some(x => ieq(x, nm))) ww.push(nm); }
  const patch = { tagged, taggedUids: [...new Set(tagged.map(t => t.uid))], wentWith: ww };
  try { await updateDoc(myShow(id), patch); Object.assign(s, patch); if (draft && draft.id === id) { Object.assign(draft, patch); renderSheet(); }
    toast(`Tagged ${dupNames(fl)}`); if (S.tab === "inbox" && !S.open) renderInbox(); }
  catch (e) { handleWriteErr(e); }
}
function dupDismiss(id){
  const s = S.shows.find(x => x.id === id); if (!s) return; const no = dupNo();
  for (const f of sameNightCrew(s)) no.add(id + "|" + f.uid);
  try { localStorage.setItem(DUPNO, JSON.stringify([...no].slice(-500))); } catch (_) {}
  if (draft && draft.id === id) renderSheet(); if (S.tab === "inbox" && !S.open) renderInbox();
}

/* ---------- Crew feed milestones: Nth show, Nth time seeing a band ---------- */
const SHOW_MILES = new Set([10, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500, 750, 1000]), BAND_MILES = new Set([3, 5, 10, 15, 20, 25, 30, 40, 50]);
const ordN = n => n + ((n % 100 >= 11 && n % 100 <= 13) ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
function feedMilestone(f, s){
  if (!s || !s.date || isUpcoming(s) || !f) return "";
  const upTo = x => x.date && !isUpcoming(x) && (x.date < s.date || (x.date === s.date && String(x.id) <= String(s.id)));
  const past = (f.shows || []).filter(upTo), n = past.length;
  if (SHOW_MILES.has(n)) return `🏆 @${f.handle}'s ${ordN(n)} show`;
  const hb = lineup(s)[0]; if (!hb) return "";
  const m = past.filter(x => lineup(x).some(b => ieq(b, hb))).length;
  return BAND_MILES.has(m) ? `🔁 @${f.handle}'s ${ordN(m)} time seeing ${hb}` : "";
}

/* ---------- Setlist → Spotify: every song opens on Spotify; copy the whole set as a list ---------- */
const songUrl = (band, song) => `https://open.spotify.com/search/${encodeURIComponent(String(song).replace(/\s*\((tape|cover|acoustic)[^)]*\)\s*$/i, "") + " " + band)}`;
async function copySetlist(d){
  const lines = []; for (const [b, list] of Object.entries((d && d.songs) || {})) for (const x of (list || [])) if (!/\(tape\)$/i.test(x)) lines.push(`${b} - ${x}`);
  if (!lines.length) return;
  try { await navigator.clipboard.writeText(lines.join("\n")); toast("Setlist copied. Paste it into a playlist importer to build it on Spotify.", 3600); }
  catch (_) { toast("Couldn't copy on this phone. Tap the songs to play them instead."); }
}

/* ---------- Venue map (Stats): where you've seen shows ---------- */
const LEAFLET = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/";
let leafletP = null;
function loadLeaflet(){
  if (window.L && window.L.map) return Promise.resolve(window.L);
  return leafletP || (leafletP = new Promise((res, rej) => {
    const l = document.createElement("link"); l.rel = "stylesheet"; l.href = LEAFLET + "leaflet.css"; document.head.appendChild(l);
    const s = document.createElement("script"); s.src = LEAFLET + "leaflet.js"; s.async = true;
    s.onload = () => window.L ? res(window.L) : rej(new Error("map")); s.onerror = () => { leafletP = null; s.remove(); rej(new Error("map")); }; document.head.appendChild(s);
  }));
}
const GEO = (() => { try { return new Map(Object.entries(JSON.parse(localStorage.getItem("pitlog.geo") || "{}"))); } catch (_) { return new Map(); } })();
const saveGeo = () => { try { localStorage.setItem("pitlog.geo", JSON.stringify(Object.fromEntries([...GEO].slice(-600)))); } catch (_) {} };
const venueMapSection = () => `<section class="vmapsec"><h2>Venue map</h2><div id="vmap" class="vmap" role="img" aria-label="Map of the venues you've been to"></div><div class="ro" id="vmapmsg" role="status">Loading map…</div></section>`;
function catalogCoords(vs){ // Ticketmaster rows already carry coordinates for many venues
  const want = new Map(); for (const [k, e] of vs) if (!GEO.has(k)) want.set(normBand(e.v) + "|" + normBand(String(e.c).split(",")[0]), k);
  if (!want.size) return;
  for (const rows of DISC.data.values()) for (const r of (Array.isArray(rows) ? rows : [])) {
    if (r.a == null || r.n == null || !r.v) continue;
    const k = want.get(normBand(r.v) + "|" + normBand(String(r.y || "").split(",")[0])); if (k && !GEO.has(k)) GEO.set(k, [r.a, r.n, 0]);
  }
}
async function drawVenueMap(done){
  const box = $("#vmap"), msg = $("#vmapmsg"); if (!box) return;
  const vs = new Map();
  for (const s of done) { if (!s.venue) continue; const k = s.venue + "|" + (s.city || ""), e = vs.get(k) || { v: s.venue, c: s.city || "", n: 0, last: "" }; e.n++; if (s.date > e.last) e.last = s.date; vs.set(k, e); }
  if (!vs.size) { box.remove(); if (msg) msg.textContent = "Add venues to your shows and they land on a map here."; return; }
  catalogCoords(vs);
  let Lf; try { Lf = await loadLeaflet(); } catch (_) { if (msg) msg.textContent = "The map couldn't load. Check your connection and try again."; return; }
  if (!document.body.contains(box)) return;
  const map = Lf.map(box, { scrollWheelZoom: false, tap: true });
  // OpenStreetMap's own tiles (free, no key), darkened with CSS to match the app.
  Lf.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' }).addTo(map);
  const layer = Lf.layerGroup().addTo(map), max = Math.max(...[...vs.values()].map(e => e.n));
  let fitted = 0;
  const paint = done => {
    layer.clearLayers(); const pts = [];
    for (const [k, e] of vs) { const g = GEO.get(k); if (!g) continue; pts.push([g[0], g[1]]);
      Lf.circleMarker([g[0], g[1]], { radius: 6 + 10 * Math.sqrt(e.n / max), color: "#ff4d4d", weight: 1.5, fillColor: "#b5121b", fillOpacity: .7 })
        .bindPopup(`<b>${esc(e.v)}</b><br>${esc(e.c)}<br>${e.n} show${e.n > 1 ? "s" : ""} · last ${esc(fmtDate(e.last))}${g[2] ? "<br><i>Placed in the city center</i>" : ""}`).addTo(layer); }
    if (pts.length && pts.length !== fitted) { map.fitBounds(pts, { padding: [28, 28], maxZoom: 12 }); fitted = pts.length; } else if (!pts.length) map.setView([39.5, -98.35], 3);
    if (msg) msg.textContent = `${pts.length} of ${vs.size} venue${vs.size > 1 ? "s" : ""} on the map${pts.length < vs.size ? (done ? ` · ${vs.size - pts.length} couldn't be found` : " · placing the rest…") : ""}. Tap a dot for details.`;
  };
  paint(false);
  for (let round = 0; round < 8; round++) {
    const need = [...vs.entries()].filter(([k]) => !GEO.has(k)).map(([, e]) => ({ v: e.v, c: e.c })); if (!need.length) break;
    let r; try { r = await callAccount("venueGeo", { venues: need.slice(0, 100) }); } catch (_) { break; }
    for (const [k, g] of Object.entries(r.pts || {})) GEO.set(k, g);
    saveGeo(); if (!document.body.contains(box)) return; paint(false);
    if (!r.pending) break;
  }
  paint(true);
}

/* ---------- Clicks for the above ---------- */
document.addEventListener("click", e => {
  const t = e.target.closest && e.target.closest("[data-otd],[data-planans],[data-planadd],[data-planmore],[data-plandel],[data-whoshow],[data-dwho],[data-duptag],[data-dupno],[data-copyset],[data-slnear],[data-slnearoff]");
  if (!t || t.closest("#modalRoot")) return;
  if (t.dataset.otd) openSheet(t.dataset.otd);
  else if (t.dataset.planans) { const [id, k] = t.dataset.planans.split("|"); answerPlan(id, k); }
  else if (t.dataset.planadd) { const p = PLANS.find(x => x.id === t.dataset.planadd); if (p) openSheetFrom(p); }
  else if (t.dataset.planmore) { const p = PLANS.find(x => x.id === t.dataset.planmore); if (p) askWho(p); }
  else if (t.dataset.plandel) {
    if (!t.classList.contains("arm")) { t.classList.add("arm"); t.textContent = "Tap again to cancel the ask"; setTimeout(() => { if (t.isConnected) { t.classList.remove("arm"); t.textContent = "Cancel"; } }, 4000); return; }
    deleteDoc(doc(fdb, "plans", t.dataset.plandel)).then(() => toast("Ask cancelled")).catch(handleWriteErr);
  }
  else if (t.hasAttribute("data-whoshow")) { if (draft) askWho(draft); }
  else if (t.dataset.dwho) { const [gi, di] = t.dataset.dwho.split(":").map(Number); const sh = DISC.groups[gi] && DISC.groups[gi].dates[di]; if (sh) askWho(sh); }
  else if (t.dataset.duptag) dupTag(t.dataset.duptag);
  else if (t.dataset.dupno) dupDismiss(t.dataset.dupno);
  else if (t.hasAttribute("data-copyset")) copySetlist(draft);
  else if (t.dataset.slnear) slNearPick(t.dataset.slnear);
  else if (t.dataset.slnearoff) slNearRemove(t.dataset.slnearoff);
});

/* Little "i" info tips: hover on a computer, tap on a phone (tap again or anywhere else to close). */
document.addEventListener("click", e => {
  const b = e.target.closest && e.target.closest("[data-itip]"), inPop = e.target.closest && e.target.closest(".ipop");
  document.querySelectorAll(".iwrap.open").forEach(w => { if (!b || w !== b.parentElement) { if (inPop && w.contains(inPop)) return; w.classList.remove("open"); w.querySelector("[data-itip]").setAttribute("aria-expanded", "false"); } });
  if (b) { const w = b.parentElement, on = !w.classList.contains("open"); w.classList.toggle("open", on); b.setAttribute("aria-expanded", String(on)); if (on) fitTip(w); }
});
// Keep the tip on screen: slide it left when the icon sits near the right edge.
function fitTip(w){
  const pop = w.querySelector(".ipop"); if (!pop) return; pop.style.left = "";
  const r = pop.getBoundingClientRect(), over = r.right - (document.documentElement.clientWidth - 10);
  if (over > 0) pop.style.left = `${-8 - over}px`;
}
document.addEventListener("mouseover", e => { const w = e.target.closest && e.target.closest(".iwrap"); if (w && !w.classList.contains("open")) fitTip(w); });

/* ---------- You might like: bands your crew rates highly, from crew who rate the same bands highly as you ----------
   A person's score for a band = their per-band ratings for it, or the show rating when it was the headliner.
   Crew who share at least one 4+ band with you suggest their other 4+ bands you haven't seen, aren't on your bucket list
   and don't follow. Each card: + Bucket list (want to see them), Follow (tour alerts only, the middle ground), or ✕. */
function bandScores(shows){
  const per = new Map(), head = new Map(), add = (m, b, v) => { const k = normBand(b), e = m.get(k) || { name: b, sum: 0, n: 0 }; e.sum += v; e.n++; m.set(k, e); };
  for (const s of shows || []) { if (!s.date || isUpcoming(s)) continue;
    for (const [b, v] of Object.entries(s.bandRatings || {})) if (Number(v) > 0) add(per, b, Number(v));
    const h = isFest(s) ? "" : lineup(s)[0], r = Number(s.rating) || 0; if (h && r) add(head, h, r); }
  const out = new Map(); for (const m of [head, per]) for (const [k, e] of m) out.set(k, { name: e.name, r: e.sum / e.n }); // per-band ratings win
  return out;
}
const LIKE_HI = 4;
function youMightLike(){
  if (!ME || !S.loaded) return [];
  const mine = bandScores(S.shows), seen = new Set(), no = new Set((PROFILE.likeNo || []).map(normBand)), bucket = new Set([...bucketOf(PROFILE), ...followOf(PROFILE)].map(normBand));
  for (const s of S.shows) for (const b of (isUpcoming(s) ? lineup(s) : counted(s))) seen.add(normBand(b));
  const myHi = new Set([...mine].filter(([, e]) => e.r >= LIKE_HI).map(([k]) => k));
  if (!myHi.size) return [];
  const cand = new Map();
  for (const f of friendList()) {
    const theirs = bandScores(f.shows), shared = [...theirs].filter(([k, e]) => e.r >= LIKE_HI && myHi.has(k)).sort((a, b) => mine.get(b[0]).r + b[1].r - mine.get(a[0]).r - a[1].r);
    if (!shared.length) continue;
    for (const [k, e] of theirs) {
      if (e.r < LIKE_HI || seen.has(k) || bucket.has(k) || no.has(k)) continue;
      const c = cand.get(k) || { name: e.name, score: 0, why: [] };
      c.score += e.r + Math.min(shared.length, 5) * .5; c.why.push({ f, r: e.r, both: shared[0][1].name }); cand.set(k, c);
    }
  }
  // Bands that toured with bands you rate 4+ (from saved setlist.fm tour history; no new look-ups are made here).
  if (typeof TOURS !== "undefined") for (const k of myHi) { const t = TOURS.get(k); if (!t || !t.partners) continue; const loved = mine.get(k).name;
    for (const p of t.partners.slice(0, 15)) { const pk = normBand(p.band); if (!pk || seen.has(pk) || bucket.has(pk) || no.has(pk) || myHi.has(pk)) continue;
      const c = cand.get(pk) || { name: p.band, score: 0, why: [] }; c.score += 2 + Math.min((p.tours || []).length, 4) * .5; c.why.push({ tour: true, r: 0, both: loved, n: (p.tours || []).length }); cand.set(pk, c); } }
  return [...cand.values()].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, 12);
}
// Saved tour history for your favourite bands, so You might like can suggest who they've toured with.
const LOVED_ASKED = new Set();
function loadLovedTours(){
  if (!FEAT.setlist || typeof TOURS === "undefined") return;
  const top = [...bandScores(S.shows)].filter(([, e]) => e.r >= LIKE_HI).sort((a, b) => b[1].r - a[1].r).slice(0, 6);
  for (const [k, e] of top) { if (TOURS.has(k) || LOVED_ASKED.has(k)) continue; LOVED_ASKED.add(k);
    callAccount("bandTours", { band: e.name, saved: true }).then(r => { if (r && !r.none && !r.busy && r.partners) { TOURS.set(k, r); saveTours(); if (S.tab === "home") renderHome(); } }).catch(() => {}); }
}
function likeSection(){
  loadLovedTours();
  const list = youMightLike(); if (!list.length) return "";
  const many = list.length > 1;
  return `<section class="ylike"><div class="ylhead"><h2 class="hh2">You might like</h2>${many ? `<span class="ylnav"><button type="button" class="ylarr" data-ylgo="-1" aria-label="Previous band" disabled>‹</button><span class="ro ylpos" aria-live="polite">1 / ${list.length}</span><button type="button" class="ylarr" data-ylgo="1" aria-label="Next band">›</button></span>` : ""}</div>
    <div class="ylrow" id="ylrow">${list.map(c => { const w = c.why.sort((a, b) => b.r - a.r)[0], more = c.why.length - 1;
      return `<div class="ylc"><button type="button" class="ylname" data-bandp="${esc(c.name)}"><b>${esc(c.name)}</b>
        <span class="ro">${w.tour ? `Toured with ${esc(w.both)}${w.n > 1 ? ` (${w.n} tours)` : ""}${more ? ` +${more}` : ""}, a band you rate 4+` : `@${esc(w.f.handle)}${more ? ` +${more}` : ""} <span class="skulls">${[1,2,3,4,5].map(i => SKULLV(w.r, i)).join("")}</span> · you both love ${esc(w.both)}`}</span></button>
        <span class="ylbtns"><button type="button" class="btn sm red" data-likebk="${esc(c.name)}" aria-label="Add ${esc(c.name)} to your bucket list">+ Bucket list</button>
        <button type="button" class="btn sm ghost" data-likefol="${esc(c.name)}" aria-label="Follow ${esc(c.name)}: new tour dates near you go to your phone">☆ Follow</button>
        <button type="button" class="ylx" data-likeno="${esc(c.name)}" aria-label="Don't suggest ${esc(c.name)} again">✕</button></span></div>`; }).join("")}</div></section>`;
}
// Carousel: arrows step one card; the counter follows swipes.
document.addEventListener("click", e => { const b = e.target.closest && e.target.closest("[data-ylgo]"); if (!b) return; const r = $("#ylrow"); if (r) r.scrollBy({ left: Number(b.dataset.ylgo) * r.clientWidth, behavior: "smooth" }); });
document.addEventListener("scroll", e => { const r = e.target; if (!r || r.id !== "ylrow") return; const n = r.children.length, i = Math.min(n, Math.round(r.scrollLeft / Math.max(1, r.clientWidth)) + 1), pos = $(".ylpos");
  if (pos) pos.textContent = `${i} / ${n}`; r.closest(".ylike").querySelectorAll("[data-ylgo]").forEach(x => { x.disabled = Number(x.dataset.ylgo) < 0 ? i <= 1 : i >= n; }); }, true);
// Follow: the middle ground between Bucket list and ✕. New tour dates near you go to your phone; the band leaves You might like.
async function likeFollow(name){
  const k = normBand(name), old = { follow: (PROFILE.follow || []).slice(), followOff: (PROFILE.followOff || []).slice() };
  if (old.follow.some(b => normBand(b) === k)) return;
  const next = { follow: [...old.follow, name].slice(-300), followOff: old.followOff.filter(x => x !== k) };
  const put = async v => { Object.assign(PROFILE, v); cacheProfile(); if (S.tab === "home") renderHome(); try { await updateDoc(doc(fdb, "users", ME.uid), v); } catch (e) { handleWriteErr(e); } };
  toastUndo(alertsOn() ? `Following ${name}: new tour dates near you go to your phone` : `Following ${name}: new dates show in Discover and your Sunday recap`, () => put(old));
  await put(next);
}
async function likeHide(name){
  const old = (PROFILE.likeNo || []).slice(), list = [...old.filter(x => normBand(x) !== normBand(name)), name].slice(-300);
  PROFILE.likeNo = list; cacheProfile(); if (S.tab === "home") renderHome();
  toastUndo(`Won't suggest ${name} again`, async () => { PROFILE.likeNo = old; cacheProfile(); if (S.tab === "home") renderHome(); try { await updateDoc(doc(fdb, "users", ME.uid), { likeNo: old }); } catch (_) {} });
  try { await updateDoc(doc(fdb, "users", ME.uid), { likeNo: list }); } catch (e) { handleWriteErr(e); }
}
document.addEventListener("click", e => {
  const a = e.target.closest && e.target.closest("[data-likebk],[data-likeno],[data-likefol]"); if (!a || a.closest("#modalRoot")) return;
  if (a.dataset.likeno) return likeHide(a.dataset.likeno);
  if (a.dataset.likefol) return likeFollow(a.dataset.likefol);
  const name = a.dataset.likebk, list = bucketOf(PROFILE);
  if (list.some(b => normBand(b) === normBand(name))) return;
  if (list.length >= 50) { toast("Bucket list is full (50 bands)"); return; }
  saveBucket([...list, name]).then(() => { if (S.tab === "home") renderHome(); });
  toastUndo(`${name} added to your bucket list`, () => saveBucket(bucketOf(PROFILE).filter(b => normBand(b) !== normBand(name))).then(() => { if (S.tab === "home") renderHome(); }));
});

/* ---------- Crew profile → Together: their copy of each shared night, plus where tagging stands ---------- */
const tagsMe = o => Array.isArray(o.taggedUids) && o.taggedUids.includes(ME.uid);
function togetherTagRow(theirs, f){
  const mine = showsOn(S.shows, theirs.date).find(x => sameShow(x, theirs)); if (!mine) return "";
  const iTag = Array.isArray(mine.taggedUids) && mine.taggedUids.includes(f.uid), theyTag = tagsMe(theirs), who = "@" + esc(f.handle);
  const msg = iTag && theyTag ? `<span class="ttok">✓ Tagged each other</span>`
    : iTag ? `<span class="ro">You tagged ${who}. Waiting on them to tag you back.</span>`
    : `<span class="ro">${theyTag ? `${who} tagged you.` : "Not tagged yet."}</span><button type="button" class="btn sm red" data-tagone="${esc(mine.id)}|${esc(f.uid)}">${theyTag ? "Tag them back" : `Tag ${who}`}</button>`;
  return `<div class="ttrow">${msg}</div>`;
}
async function tagOne(id, uid, quiet){
  const s = S.shows.find(x => x.id === id), f = friendList().find(x => x.uid === uid); if (!s || !f) return;
  const tagged = tagsOf(s).slice(), ww = crew(s).slice(), nm = firstName(f);
  if (!tagged.some(t => t.uid === uid)) tagged.push({ name: nm, uid }); if (!ww.some(x => ieq(x, nm))) ww.push(nm);
  const patch = { tagged, taggedUids: [...new Set(tagged.map(t => t.uid))], wentWith: ww };
  try { await updateDoc(myShow(id), patch); Object.assign(s, patch); if (!quiet) toast(`Tagged @${f.handle}`); if (S.tab === "crew") renderCrew(); }
  catch (e) { handleWriteErr(e); }
}
document.addEventListener("click", e => { const b = e.target.closest && e.target.closest("[data-tagone]"); if (!b) return; e.stopPropagation(); const [id, uid] = b.dataset.tagone.split("|"); b.disabled = true; tagOne(id, uid); }, true);

/* New-show tip: jump to Discover (Tours for upcoming, Past shows for older nights). */
document.addEventListener("click", e => { const b = e.target.closest && e.target.closest("[data-godisc]"); if (!b) return;
  S.disc.view = b.dataset.godisc; try { localStorage.setItem("pitlog.discView", S.disc.view); } catch (_) {}
  closeSheet(); S.tab = "disc"; renderTab(); window.scrollTo(0, 0); });

/* ---------- Show covers (Shows list) ----------
   The picture on a show card, best first: the photo you chose with "Use as cover", the tour poster, the headliner's
   photo (from their band page: Wikipedia, else Deezer). None → the classic date stub. */
const BANDIMG = (() => { try { return new Map(Object.entries(JSON.parse(localStorage.getItem("pitlog.bandImg") || "{}"))); } catch (_) { return new Map(); } })();
const BI = { want: new Set(), timer: 0, rounds: 0, busy: false };
try { S.lview = localStorage.getItem("pitlog.lview") === "wall" ? "wall" : "list"; } catch (_) { S.lview = "list"; }
function coverOf(s){
  // Tour poster first, then a photo picked with Use as cover, then the headliner's photo.
  if (s.poster) { const p = pid(s.poster); if (p) return src((s.poster && s.poster.thumb) || p); }
  if (s.cover && s.cover.id) return src(s.cover.thumb || s.cover.id);
  const h = lineup(s)[0]; if (!h) return "";
  const v = BANDIMG.get(normBand(h));
  if (v && (v.u || Date.now() - (v.t || 0) < 7 * 864e5)) return v.u || "";
  if (BI.rounds < 12) { BI.want.add(h); clearTimeout(BI.timer); BI.timer = setTimeout(fetchBandImages, 400); }
  return "";
}
async function fetchBandImages(){
  if (BI.busy || !BI.want.size || !ME) return; BI.busy = true; BI.rounds++;
  const bands = [...BI.want].slice(0, 120); BI.want.clear();
  try {
    const r = await callAccount("bandImages", { bands });
    let got = 0; for (const b of bands) if (r.imgs && b in r.imgs) { BANDIMG.set(normBand(b), { u: r.imgs[b], t: Date.now() }); if (r.imgs[b]) got++; } else BI.want.add(b);
    try { localStorage.setItem("pitlog.bandImg", JSON.stringify(Object.fromEntries([...BANDIMG].slice(-800)))); } catch (_) {}
    if (got && S.tab === "shows" && !S.open && !LB && !$("#modalRoot").innerHTML) { const y = window.scrollY; renderTab(); window.scrollTo(0, y); }
    BI.busy = false; if (r.pending && BI.want.size) BI.timer = setTimeout(fetchBandImages, 1200);
  } catch (_) { BI.busy = false; for (const b of bands) BI.want.add(b); }
}
// Wall view: a gallery of covers. Shows with no picture get a lettered tile with the date.
function wallTile(s, opts){
  opts = opts || {}; const p = parse(s.date), up = isUpcoming(s), cov = coverOf(s), r = Number(s.rating) || 0;
  const date = `${MONTHS[(p.m || 1) - 1].toUpperCase()} ${p.d || "?"} '${String(p.y).slice(2)}`;
  return `<button class="wtile${up ? " upcoming" : ""}" ${opts.friend ? `data-fopen="${esc(opts.friend)}|${esc(s.id)}"` : `data-open="${esc(s.id)}"`} aria-label="Open ${esc(headline(s) || "show")}">
    <span class="wimg">${cov ? `<img class="cbg" src="${esc(cov)}" alt="" aria-hidden="true" loading="lazy" onerror="this.remove()"><img src="${esc(cov)}" alt="" loading="lazy" onerror="this.parentNode.querySelectorAll('img').forEach(i=>i.remove())">` : ""}<span class="wfall" aria-hidden="true">${esc((headline(s) || "?").replace(/^the\s+/i, "").charAt(0).toUpperCase())}</span>
      <span class="wdate">${date}</span>${up ? `<span class="wbadge up">Upcoming</span>` : r ? `<span class="wbadge">${fmtRating(r)} / 5</span>` : ""}</span>
    <span class="wname">${esc(headline(s) || "Untitled show")}</span><span class="wven">${esc(s.venue || s.city || "")}</span></button>`;
}
async function setCover(){
  const e = LB && LB.list[LB.i]; if (!e) return; const s = S.shows.find(x => x.id === e.show.id); if (!s) return;
  const on = s.cover && s.cover.id === e.it.id, cover = on ? null : { id: e.it.id, thumb: e.it.thumb || "" };
  try { await updateDoc(myShow(s.id), { cover }); s.cover = cover; if (draft && draft.id === s.id) draft.cover = cover; drawLB(); toast(on ? "Cover removed. The poster or band photo is used instead." : "Set as this show's cover"); }
  catch (err) { handleWriteErr(err); }
}
document.addEventListener("click", e => {
  const b = e.target.closest && e.target.closest("[data-lview],[data-lbcover]"); if (!b) return;
  if (b.hasAttribute("data-lbcover")) { setCover(); return; }
  S.lview = b.dataset.lview; try { localStorage.setItem("pitlog.lview", S.lview); } catch (_) {} renderTab();
});

/* ---------- Site-wide banner (posted from the admin page) ---------- */
let ANNOUNCE = null;
async function loadAnnounce(){
  try { const d = await getDoc(doc(fdb, "config", "announce")); ANNOUNCE = d.exists() ? d.data() : null; } catch (_) { ANNOUNCE = null; }
  drawAnnounce();
}
function drawAnnounce(){
  let bar = $("#annBar"); const a = ANNOUNCE; let gone = ""; try { gone = localStorage.getItem("pitlog.annGone") || ""; } catch (_) {}
  const show = a && a.text && a.id !== gone && (!a.until || a.until >= todayISO);
  if (!show) { if (bar) bar.remove(); return; }
  if (!bar) { bar = document.createElement("div"); bar.id = "annBar"; $("#view").before(bar); }
  bar.className = "annbar" + (a.tone === "warn" ? " warn" : "");
  bar.innerHTML = `<span class="annic" aria-hidden="true">${a.tone === "warn" ? `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 20h20z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 10v4.5M12 17.2v.3" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>` : `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10v4h3l7 4V6L6 10z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M16.5 9a4 4 0 0 1 0 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`}</span><span class="annt">${esc(a.text)}${a.link ? ` <a href="${esc(a.link)}"${a.link.startsWith("http") ? ' target="_blank" rel="noopener"' : ""}>${esc(a.linkText || "More")} ›</a>` : ""}</span><button type="button" class="annx" data-anngone aria-label="Hide this message">×</button>`;
}
document.addEventListener("click", e => { if (!e.target.closest || !e.target.closest("[data-anngone]")) return; try { localStorage.setItem("pitlog.annGone", (ANNOUNCE || {}).id || ""); } catch (_) {} drawAnnounce(); });

/* ---------- Two confirmed shows on the same day ----------
   "Not confirmed / maybe" shows don't count: you can be interested in several the same night. */
function sameDayOthers(d){
  if (!d || !d.date || d.unsure || d.dupOk || isFest(d)) return [];
  return S.shows.filter(x => x.id !== d.id && x.date === d.date && !x.unsure && !x.dupOk && !isFest(x));
}
function sameDayNote(d){
  const o = sameDayOthers(d); if (!o.length) return "";
  const same = o.some(x => normBand(lineup(x)[0] || "") === normBand(lineup(d)[0] || ""));
  return `<div class="sect dupoffer sameday"><div><b>${same ? "This looks like a duplicate." : `You have ${o.length > 1 ? o.length + " other shows" : "another show"} logged this day.`}</b>
    <div class="ro">${o.map(x => esc(headline(x) || "A show") + (x.venue ? " at " + esc(x.venue) : "")).join(" · ")}. If one's a duplicate, delete it. Going to more than one? Mark the others "Not confirmed / maybe", or tap Not a duplicate.</div></div>
    <div class="tagrow">${o.slice(0, 3).map(x => `<button type="button" class="btn sm" data-sdopen="${esc(x.id)}">Open ${esc(headline(x) || "it")}</button>`).join("")}<button type="button" class="btn ghost sm" data-sdok="${esc(d.id)}">Not a duplicate</button></div></div>`;
}
document.addEventListener("click", async e => {
  const b = e.target.closest && e.target.closest("[data-sdopen],[data-sdok]"); if (!b) return;
  if (b.dataset.sdopen) { openSheet(b.dataset.sdopen); return; }
  const d = S.shows.find(x => x.id === b.dataset.sdok); if (!d) return; b.disabled = true;
  const ids = [d.id, ...sameDayOthers(d).map(x => x.id)];
  try { const bt = writeBatch(fdb); ids.forEach(id => bt.update(myShow(id), { dupOk: true })); await bt.commit(); ids.forEach(id => { const s = S.shows.find(x => x.id === id); if (s) s.dupOk = true; }); toast("Got it. Both stay."); if (S.open) renderSheet(); }
  catch (err) { handleWriteErr(err); }
});

/* ---------- Pull to refresh keeps your place ----------
   Pulling down to refresh (or any reload) used to start over on Home. The current screen, open show and scroll
   position are kept for this browser tab (sessionStorage) and put back after a reload. A link that says where to
   go (?go=…) still wins. */
const PLACE_TABS = new Set(["home", "shows", "disc", "vault", "stats", "crew", "inbox", "settings", "admin", "traffic", "moderation"]);
let PLACE = null;
function savePlace(){
  try { if (!ME || !PLACE_TABS.has(S.tab)) return;
    sessionStorage.setItem("pitlog.place", JSON.stringify({ tab: S.tab, open: S.open && !S.openFriend && S.open !== "__new" ? S.open : "", y: Math.round(window.scrollY), at: Date.now() })); } catch (_) {}
}
function placeToRestore(){
  try {
    if (new URLSearchParams(location.search).get("go")) return null;
    const nav = (performance.getEntriesByType && performance.getEntriesByType("navigation")[0]) || {};
    if (nav.type && nav.type !== "reload") return null;
    const p = JSON.parse(sessionStorage.getItem("pitlog.place") || "null");
    if (!p || !PLACE_TABS.has(p.tab) || Date.now() - (p.at || 0) > 6 * 3600e3) return null;
    PLACE = p; return p;
  } catch (_) { return null; }
}
function restorePlace2(){
  const p = PLACE; PLACE = null; if (!p) return;
  if (S.tab !== p.tab) { S.tab = p.tab; renderTab(); }
  // Let the screen draw (and lists load) before scrolling back.
  let tries = 0; const go = () => { if (document.body.scrollHeight - window.innerHeight >= p.y || tries++ > 20) window.scrollTo(0, p.y); else setTimeout(go, 150); };
  setTimeout(go, 120);
  if (p.open && S.shows.some(x => x.id === p.open)) setTimeout(() => openSheet(p.open), 200);
}
let placeT = 0;
addEventListener("scroll", () => { clearTimeout(placeT); placeT = setTimeout(savePlace, 250); }, { passive: true });
addEventListener("pagehide", savePlace); document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") savePlace(); });
