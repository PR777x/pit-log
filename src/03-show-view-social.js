/* ---------- Show page helpers (the page itself is in 21-show-page.js) ---------- */
const daysBetweenIso = (a, b) => Math.round((parse(b).dt - parse(a).dt) / 864e5);
const spotifyUrl = b => SPOT.get(normBand(b)) || `https://open.spotify.com/search/${encodeURIComponent(b)}`;
// Real artist pages: the server looks each band up (MusicBrainz → Spotify link) and caches it.
const SPOT = new Map(), SPOT_ASKED = new Set();
async function resolveSpotify(bands){
  const need = bands.filter(b => b && !SPOT_ASKED.has(normBand(b))).slice(0, 8); if (!need.length || !ME) return;
  need.forEach(b => SPOT_ASKED.add(normBand(b)));
  try { const r = await callAccount("artistLinks", { bands: need }); let changed = false;
    for (const [b, url] of Object.entries(r.links || {})) if (url) { SPOT.set(normBand(b), url); changed = true; }
    if (changed) document.querySelectorAll("a.chip.spot[data-band]").forEach(a => { const u = SPOT.get(normBand(a.dataset.band)); if (u) { a.href = u; a.classList.add("exact"); } });
  } catch (_) {}
}
// Only plain web addresses are ever used as links.
const webUrl = u => { try { const x = new URL(String(u || "").trim()); return /^https?:$/.test(x.protocol) ? x.href : ""; } catch (_) { return ""; } };
const dateRange = d => { const a = parse(d.date), fmt = x => new Date(x.dt).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  if (!d.endDate || d.endDate <= d.date) return d.date ? fmt(a) : ""; const b = parse(d.endDate);
  return `${a.y === b.y ? new Date(a.dt).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }) : fmt(a)} – ${fmt(b)}`; };
/* ---------- 🤘 likes + comments (show view and Crew feed) ----------
   Likes: showLikes/{owner__showId}/u/{uid}. Comments: showComments/{owner__showId}/c. Cached per show here. */
const SOC = new Map();
async function loadSocial(key, force){
  const c = SOC.get(key); if (c && c.loaded && !force) return c;
  const out = { loaded: true, likes: [], comments: [] };
  try { const [l, cm] = await Promise.all([getDocs(collection(fdb, "showLikes", key, "u")), getDocs(query(collection(fdb, "showComments", key, "c"), orderBy("at", "asc"), limit(100)))]);
    out.likes = l.docs.map(x => x.data()); out.comments = cm.docs.map(x => ({ id: x.id, ...x.data() })); } catch (_) { out.err = true; }
  SOC.set(key, out); return out;
}
const likedByMe = c => !!(c && ME && c.likes.some(l => l.uid === ME.uid));
function hornsBtn(key, c){
  const n = c ? c.likes.length : 0, on = likedByMe(c);
  return `<button class="horns${on ? " on" : ""}" data-like="${esc(key)}" aria-pressed="${on}" aria-label="${on ? "Take back your horns" : "Horns up"}"><span class="hi">🤘</span><b>${n || ""}</b></button>`;
}
const likeNames = c => { if (!c || !c.likes.length) return ""; const n = c.likes.map(l => ME && l.uid === ME.uid ? "you" : personLabel(l.uid, l.handle ? "@" + l.handle : l.name)); return n.length > 3 ? `${n.slice(0, 3).join(", ")} +${n.length - 3}` : n.join(", "); };
async function toggleLike(key){
  const c = await loadSocial(key), on = likedByMe(c), ref = doc(fdb, "showLikes", key, "u", ME.uid);
  if (on) c.likes = c.likes.filter(l => l.uid !== ME.uid); else c.likes.push({ uid: ME.uid, name: PROFILE.name || "", handle: PROFILE.handle || "" });
  paintSocial(key);
  try { if (on) await deleteDoc(ref); else await setDoc(ref, { uid: ME.uid, name: PROFILE.name || "", handle: PROFILE.handle || "", at: serverTimestamp() }); if (!on) touchMine(key); }
  catch (e) { await loadSocial(key, true); paintSocial(key); handleWriteErr(e); }
}
function commentHTML(key, c, mine){
  const owner = key.split("__")[0];
  const list = c.comments.filter(x => !BLK.mine.has(x.uid));
  return list.length ? list.map(x => `<div class="cmt"><b>${esc(personLabel(x.uid, "@" + (x.handle || x.name || "someone")))}</b> ${esc(x.text)}<span class="cmenu"><button type="button" class="cmore" data-cmore aria-haspopup="true" aria-expanded="false" aria-label="Comment options">•••</button><span class="cmpop" hidden>${x.uid === ME.uid || owner === ME.uid ? `<button type="button" data-cdel2="${esc(key)}|${esc(x.id)}">Delete</button>` : ""}${x.uid !== ME.uid ? `<button type="button" data-crep="${esc(key)}|${esc(x.id)}">Report</button>` : ""}</span></span></div>`).join("")
    : `<div class="ro">No comments yet. Start the conversation.</div>`;
}
// Redraw every like button / comment count / open thread for this show that's on screen.
function paintSocial(key){
  const c = SOC.get(key); if (!c) return;
  document.querySelectorAll(`[data-soc="${CSS.escape(key)}"]`).forEach(row => {
    const hb = row.querySelector("[data-like]"); if (hb) hb.outerHTML = hornsBtn(key, c);
    const cc = row.querySelector("[data-fcmt] b"); if (cc) cc.textContent = c.comments.length || "";
    const nm = row.querySelector(".likers"); if (nm) nm.textContent = c.likes.length ? "🤘 " + likeNames(c) : "";
  });
  document.querySelectorAll(`[data-thread="${CSS.escape(key)}"] .cmlist`).forEach(el => { el.innerHTML = commentHTML(key, c); });
  if (draft && cKey && $("#cmts") && cKey() === key) { $("#cmts").innerHTML = c.comments.length ? commentHTML(key, c) : ""; svQuiet(c); }
}
async function postComment2(key, inp){
  const text = (inp && inp.value || "").trim(); if (!text) return;
  inp.value = "";
  try { await addDoc(collection(fdb, "showComments", key, "c"), { uid: ME.uid, name: PROFILE.name || "", handle: PROFILE.handle || "", text: text.slice(0, 500), at: serverTimestamp() }); touchMine(key);
    await loadSocial(key, true); paintSocial(key); }
  catch (e) { handleWriteErr(e); inp.value = text; }
}
document.addEventListener("click", e => { const b = e.target.closest && e.target.closest("[data-crep]"); if (!b) return; const i = b.dataset.crep.lastIndexOf("|"), key = b.dataset.crep.slice(0, i), id = b.dataset.crep.slice(i + 1);
  const x = ((SOC.get(key) || {}).comments || []).find(y => y.id === id); if (x) reportUser(x.uid, { path: `showComments/${key}/c/${id}`, what: "comment", text: x.text }); });
async function deleteComment2(key, id){ try { await deleteDoc(doc(fdb, "showComments", key, "c", id)); await loadSocial(key, true); paintSocial(key); } catch (e) { handleWriteErr(e); } }
// Comments live at showComments/{ownerUid}__{showId}/c. The owner's crew can read and write.
const cKey = () => `${S.openFriend || ME.uid}__${draft.id}`;
async function loadComments(){
  if (!$("#cmts") || !draft || draft.id === "__new") return;
  const key = cKey(), c = await loadSocial(key, true);
  if (!$("#cmts") || cKey() !== key) return;
  if (c.err) { $("#cmts").innerHTML = `<div class="ro">Comments are only for you and your crew.</div>`; return; }
  paintSocial(key);
}
const postComment = () => postComment2(cKey(), $("#cin"));
const deleteComment = id => deleteComment2(cKey(), id);
// setlist.fm: fetch the real setlist for each band on a past show (needs the server's setlist.fm key).
// Bands on the bill with no setlist yet: say so (instead of leaving them out) and link to setlist.fm,
// where anyone can add one. "Check again" looks up just those bands.
const slSearch = b => `https://www.setlist.fm/search?query=${encodeURIComponent(b)}`;
// Setlists start collapsed; remember which ones were opened while the app is open.
const SL_OPEN = new Set();
document.addEventListener("toggle", e => { const t = e.target; if (t && t.dataset && t.dataset.slopen) t.open ? SL_OPEN.add(t.dataset.slopen) : SL_OPEN.delete(t.dataset.slopen); }, true);
function slMissing(d, songs){
  if (!d.setlistUrl && !Object.keys(songs || {}).length) return "";
  const stand = Object.keys(d.slFrom || {}).length;
  const have = new Set(Object.keys(songs || {}).map(normBand)), miss = lineup(d).slice(0, 6).filter(b => !have.has(normBand(b)));
  if (!miss.length && !stand) return "";
  const mine = S.shows.some(x => x.id === d.id) && !S.openFriend, can = mine && FEAT.setlist && !isUpcoming(d);
  return `<div class="slmiss">${miss.map(b => `<div class="slm"><span><b>${esc(b)}</b>: no setlist on setlist.fm yet.</span> <a href="${esc(slSearch(b))}" target="_blank" rel="noopener">Add it on setlist.fm ↗</a>${can ? `<button type="button" class="linkbtn" data-slnear="${esc(b)}">Use another night from this tour</button>` : ""}</div>`).join("")}
    ${can ? `<button class="linkbtn" data-getsetlist>Check again</button><span class="ro" id="slmsg"></span>` : ""}</div>`;
}
// A band's setlist from another night (when theirs for this night isn't on setlist.fm): label + way back out.
function slStandIn(d, b){
  const f = (d.slFrom || {})[b]; if (!f) return "";
  const mine = S.shows.some(x => x.id === d.id) && !S.openFriend;
  return `<span class="iwrap"><button type="button" class="ibtn" data-itip aria-expanded="false" aria-label="About this setlist">i</button><span class="ipop" role="tooltip">From another night on the tour:
    <a href="${esc(webUrl(f.url) || slSearch(b))}" target="_blank" rel="noopener">${esc(fmtDate(f.date))}${f.venue ? ", " + esc(f.venue) : ""}${f.city ? ", " + esc(f.city) : ""}</a>${f.tour ? ` (${esc(f.tour)})` : ""}. Your night may have differed.
    <span class="ipacts"><a href="${esc(slSearch(b))}" target="_blank" rel="noopener">Add your night on setlist.fm ↗</a>${mine ? `<button type="button" class="linkbtn" data-slnearoff="${esc(b)}">Remove</button>` : ""}</span></span></span>
`;
}
async function slNearPick(b){
  const d = draft; if (!d) return; const root = $("#modalRoot");
  const close = () => { root.innerHTML = ""; root.onclick = null; };
  const shell = body => { root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Setlist from another night"><div class="mbox">
    <h3>${esc(b)}: another night</h3><div class="ro" style="margin-bottom:8px">No setlist for ${esc(fmtDate(d.date))} yet. Pick the closest night from the same run instead. It'll be marked as from that night.</div>
    ${body}<div class="slm" style="margin-top:10px"><a href="${esc(slSearch(b))}" target="_blank" rel="noopener">Add your night on setlist.fm instead ↗</a></div>
    <div class="mbtns"><button type="button" class="btn ghost" data-slnx>Close</button></div></div></div>`; };
  shell(`<div class="ro" role="status">Looking for nearby nights…</div>`);
  let near = null, picks = [];
  root.onclick = async e => {
    const t = e.target.closest("button"); if (!t) return;
    if (t.hasAttribute("data-slnx")) return close();
    if (t.dataset.slnuse == null) return;
    const x = picks[Number(t.dataset.slnuse)], cur = S.shows.find(s => s.id === d.id); if (!x || !cur) return;
    const songs = { ...(cur.songs || {}), [b]: x.songs }, slFrom = { ...(cur.slFrom || {}), [b]: { date: x.date, venue: x.venue || "", city: x.city || "", tour: x.tour || "", url: x.url || "" } };
    t.disabled = true;
    try { await updateDoc(myShow(d.id), { songs, slFrom }); SL_OPEN.add(d.id); Object.assign(draft, { songs, slFrom }); close(); renderSheet(); toast(`${b}'s setlist added from ${fmtDate(x.date)}`); }
    catch (err) { t.disabled = false; handleWriteErr(err); }
  };
  try { near = (await callAccount("setlistNearby", { band: b, date: d.date })).near; }
  catch (e) { if (root.innerHTML) shell(`<div class="ro">${/busy/.test(e.message) ? esc(e.message) : "Couldn't reach setlist.fm. Try again in a minute."}</div>`); return; }
  if (!root.innerHTML) return;
  picks = (near && near.picks) || [];
  if (!picks.length) return shell(`<div class="ro">No setlists from ${esc(b)} within two months of this show either.</div>`);
  shell(`<div class="plist">${picks.map((x, i) => `<div class="slpick"><div><b>${esc(fmtDate(x.date))}</b> · ${esc([x.venue, x.city].filter(Boolean).join(", "))}${x.tour ? `<div class="ro">${esc(x.tour)}</div>` : ""}
    <details><summary>${x.songs.length} songs</summary><ol>${x.songs.map(sg => `<li>${esc(sg)}</li>`).join("")}</ol></details></div>
    <button type="button" class="btn ${i ? "ghost" : "red"} sm" data-slnuse="${i}">Use this</button></div>`).join("")}</div>`);
}
async function slNearRemove(b){
  const cur = S.shows.find(s => s.id === (draft && draft.id)); if (!cur) return;
  const songs = { ...(cur.songs || {}) }, slFrom = { ...(cur.slFrom || {}) }; delete songs[b]; delete slFrom[b];
  try { await updateDoc(myShow(cur.id), { songs, slFrom, slNo: arrayUnion(b) }); // slNo: don't put one back from the Admin page
    Object.assign(draft, { songs, slFrom }); renderSheet(); toast(`Removed ${b}'s stand-in setlist`); } catch (e) { handleWriteErr(e); }
}
// Someone else already pulled this night's setlist? Opening your copy of the show adds it right away
// (from the shared cache only, so it never spends setlist.fm lookups).
const SL_AUTO = new Set();
async function autoSetlist(d){
  if (!FEAT.setlist || !d || !d.id || d.id === "__new" || SL_AUTO.has(d.id) || isUpcoming(d) || (d.songs && Object.keys(d.songs).length) || !lineup(d).length) return;
  if (!S.shows.some(x => x.id === d.id) || S.openFriend) return;
  SL_AUTO.add(d.id);
  try { const r = await callAccount("setlistNight", { date: d.date, bands: lineup(d).slice(0, 6), cacheOnly: true });
    const songs = {}; let url = ""; for (const [b, x] of Object.entries(r.sets || {})) if (x && x.songs && x.songs.length) { songs[b] = x.songs; url = url || x.url || ""; }
    if (!Object.keys(songs).length) return;
    const cur = S.shows.find(x => x.id === d.id); if (!cur || (cur.songs && Object.keys(cur.songs).length)) return;
    await updateDoc(myShow(d.id), { songs, setlistUrl: url });
    if (draft && draft.id === d.id) { draft.songs = songs; draft.setlistUrl = url; if (S.open === d.id && !S.editing) renderSheet(); }
    toast("Setlist added from setlist.fm");
  } catch (_) {}
}
async function fetchSetlists(d){
  const msg = $("#slmsg"); if (msg) msg.textContent = "Looking it up…";
  const out = { ...(d.songs || {}) }, from = { ...(d.slFrom || {}) }; let url = d.setlistUrl || "", added = 0;
  const have = new Set(Object.keys(out).filter(k => !from[k]).map(normBand)), want = lineup(d).slice(0, 6).filter(b => !have.has(normBand(b)));
  // One request for the whole bill; the server spaces the setlist.fm calls and retries if it's busy.
  let r = null;
  for (let attempt = 0; attempt < 2 && !r; attempt++) {
    try { r = await callAccount("setlistNight", { date: d.date, bands: want }); }
    catch (e) { if (/connected/.test(e.message)) { if (msg) msg.textContent = "Setlist lookups aren't switched on yet."; return; }
      if (attempt) { if (msg) msg.textContent = /busy/.test(e.message) ? e.message : "Couldn't reach setlist.fm. Try again in a minute."; return; }
      if (msg) msg.textContent = "setlist.fm is slow right now, trying again…"; await new Promise(res => setTimeout(res, 2500)); }
  }
  for (const [b, x] of Object.entries(r.sets || {})) if (x && x.songs && x.songs.length) { for (const k of Object.keys(from)) if (normBand(k) === normBand(b)) { delete out[k]; delete from[k]; } out[b] = x.songs; url = url || x.url || ""; added++; }
  const missing = lineup(d).slice(0, 6).filter(b => !Object.keys(out).some(k => normBand(k) === normBand(b) && !from[k]));
  if (!Object.keys(out).length) { if (msg) msg.innerHTML = `No setlists on setlist.fm for that date yet. ${missing.map(b => `<a href="${esc(slSearch(b))}" target="_blank" rel="noopener">Add ${esc(b)} ↗</a> <button type="button" class="linkbtn" data-slnear="${esc(b)}">or use another night from the tour</button>`).join(" · ")}`; return; }
  if (!added) { if (msg) msg.textContent = "Still nothing new on setlist.fm."; return; }
  try { await updateDoc(myShow(d.id), { songs: out, setlistUrl: url, slFrom: from, ...(d.addedBy && d.addedBy !== ME.uid && !d.familyOk ? { ownEdit: Date.now() } : {}) }); SL_OPEN.add(d.id); draft.songs = out; draft.setlistUrl = url; draft.slFrom = from; renderSheet();
    toast(missing.length ? `Setlist added. ${missing.join(", ")} ${missing.length > 1 ? "aren't" : "isn't"} on setlist.fm yet.` : "Setlist added", missing.length ? 4500 : 2500); } catch (e) { handleWriteErr(e); }
}


// The last time you saw a band before this show (date), or "" for the first time.
function prevSighting(b, d){ const k = normBand(b); let best = ""; for (const s of S.shows) { if (s.id === d.id || !s.date || s.date >= d.date || !countsAsShow(s)) continue; if (counted(s).some(x => normBand(x) === k) && s.date > best) best = s.date; } return best; }

/* ---------- Festivals on the show page ---------- */
function festBox(d, ro, up){
  if (!isFest(d) || ro || d.id === "__new") return "";
  if (up) return `<div class="sect fbox"><div class="ro"><b class="bone">Festival.</b> After it's over, tick the bands you actually saw. Only those count in your stats.</div></div>`;
  if ((d.watched || []).length) return "";
  return `<div class="sect fbox pending"><b>Who did you see?</b><div class="ro">Tick the bands you watched below. Until you do, this festival doesn't count toward your stats, Year in review or patches.</div></div>`;
}
async function setWatched(id, list){
  const s = S.shows.find(x => x.id === id); if (!s) return;
  s.watched = list; if (draft && draft.id === id) draft.watched = list; renderSheet();
  try { await updateDoc(myShow(id), { watched: list }); } catch (e) { handleWriteErr(e); }
}
document.addEventListener("click", e => { const b = e.target.closest && e.target.closest("[data-fwatch],[data-fwall]"); if (!b || !draft || !S.open) return;
  const s = S.shows.find(x => x.id === draft.id); if (!s) return; const lu = lineup(s);
  if (b.dataset.fwall !== undefined) { setWatched(s.id, b.dataset.fwall === "1" ? lu.slice() : []); return; }
  const k = normBand(b.dataset.fwatch), cur = (s.watched || []).filter(x => lu.some(y => normBand(y) === normBand(x)));
  const next = cur.some(x => normBand(x) === k) ? cur.filter(x => normBand(x) !== k) : [...cur, b.dataset.fwatch];
  setWatched(s.id, lu.filter(y => next.some(x => normBand(x) === normBand(y)))); });

// Multi-day festivals: each band can be put on its day; the bill is then grouped by day.
function festDates(d){ const out = []; if (!d.endDate || d.endDate <= d.date) return out; const x = new Date(d.date + "T12:00:00"), end = d.endDate; for (let i = 0; i < 10; i++) { const iso = x.toISOString().slice(0, 10); if (iso > end) break; out.push(iso); x.setDate(x.getDate() + 1); } return out; }
const dayLabel = iso => new Date(iso + "T12:00:00").toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
function festDays(d, bands, ro){
  const dates = festDates(d), bd = d.bandDay || {}; if (!dates.length || !bands.some(b => bd[b])) return [["", bands]];
  const groups = dates.map(x => [dayLabel(x), bands.filter(b => bd[b] === x)]).filter(g => g[1].length), rest = bands.filter(b => !dates.includes(bd[b]));
  if (rest.length && !ro) groups.push(["Day not set", rest]); else if (rest.length) groups.push(["", rest]);
  return groups;
}
function festDaySel(d, b){ const dates = festDates(d), cur = (d.bandDay || {})[b] || "";
  return `<select class="fdaysel" data-fday="${esc(b)}" aria-label="Which day ${esc(b)} played"><option value="">Which day?</option>${dates.map(x => `<option value="${x}"${x === cur ? " selected" : ""}>${esc(new Date(x + "T12:00:00").toLocaleDateString(undefined, { weekday: "short" }))}</option>`).join("")}</select>`; }
document.addEventListener("change", async e => { const sel = e.target; if (!sel.dataset || sel.dataset.fday === undefined || !draft) return;
  const s = S.shows.find(x => x.id === draft.id); if (!s) return; const bd = { ...(s.bandDay || {}) }; if (sel.value) bd[sel.dataset.fday] = sel.value; else delete bd[sel.dataset.fday];
  s.bandDay = bd; draft.bandDay = bd; renderSheet(); try { await updateDoc(myShow(s.id), { bandDay: bd }); } catch (err) { handleWriteErr(err); } });

/* ---------- A crew member's show: ⋯ menu ----------
   Share cards are only made from your own shows. On someone else's show the ⋯ menu offers "Add to my shows":
   the add-show form opens with the night itself (date, bill, venue, tour, setlist, festival details) and their
   tour poster. Their ratings, tags, crew, notes, photos, merch and tickets stay theirs. */
let SHOW_MENU = false;
function friendShowMenu(d){
  const mine = S.shows.find(o => sameShow(o, d));
  return `<span class="shmenu"><button class="btn shdots" data-shmenu aria-haspopup="true" aria-expanded="${SHOW_MENU}" aria-label="Show options">⋯</button>${SHOW_MENU ? `<div class="shpop" role="menu">
    ${mine ? `<button role="menuitem" data-openmine="${esc(mine.id)}">Already in your log · Open yours</button>` : `<button role="menuitem" data-copyshow>Add to my shows<span class="ro">The night, bill, setlist${d.poster ? " and tour poster" : ""}. Not their ratings, tags or photos.</span></button>`}
    ${webUrl(d.setlistUrl) ? `<a role="menuitem" href="${esc(webUrl(d.setlistUrl))}" target="_blank" rel="noopener">Open on setlist.fm</a>` : ""}</div>` : ""}</span>`;
}
function copyFriendShow(d, owner){
  SHOW_MENU = false;
  const keep = { songs: d.songs && Object.keys(d.songs).length ? JSON.parse(JSON.stringify(d.songs)) : {}, ...(webUrl(d.setlistUrl) ? { setlistUrl: webUrl(d.setlistUrl) } : {}),
    ...festOf(d),
    ...(d.poster && d.poster.url ? { posterFrom: { url: d.poster.url, uid: owner } } : {}) };
  closeSheet(); openSheetFrom(d, { lineup: lineup(d).slice(), coHead: !!d.coHead, ...keep });
  toast(`Copied from ${FR[owner] ? crewLabel(FR[owner]) : "your crew"}. Add your own rating, then Add show.`, 4500);
}
// After the copy is saved: bring their tour poster over as your own copy.
async function finishCopiedPoster(showId, pf){
  try { const m = await copyMedia({ url: pf.url, type: "image" }, showId, "poster", pf.uid);
    await updateDoc(myShow(showId), { poster: { url: m.url, path: m.path, ...(m.sharedFrom ? { sharedFrom: m.sharedFrom } : {}) }, posterAt: Date.now() });
    if (draft && draft.id === showId) { readForm(); draft.poster = { url: m.url, path: m.path }; renderSheet(); } }
  catch (e) { console.warn("poster copy", e); }
}
document.addEventListener("click", e => { if (SHOW_MENU && !(e.target.closest && e.target.closest(".shmenu"))) { SHOW_MENU = false; if (draft) renderSheet(); } }, true);
