/* ---------- Firebase helpers ---------- */
const myShows = () => collection(fdb, "users", ME.uid, "shows");
const myShow = id => doc(fdb, "users", ME.uid, "shows", id);
const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

async function putImage(blob, showId, kind){
  const ext = /png/.test(blob.type) ? "png" : /webp/.test(blob.type) ? "webp" : /gif/.test(blob.type) ? "gif" : "jpg";
  const path = `users/${ME.uid}/shows/${showId}/${kind}-${rid()}.${ext}`;
  const r = sref(storage, path);
  await uploadBytes(r, blob, { contentType: blob.type || "image/jpeg", cacheControl: "public,max-age=31536000" });
  return { path, url: await getDownloadURL(r) };
}
async function putVideo(file, showId, onPct){
  const type = videoType(file), ext = /webm/.test(type) ? "webm" : /quicktime/.test(type) ? "mov" : "mp4";
  const path = `users/${ME.uid}/shows/${showId}/video-${rid()}.${ext}`, r = sref(storage, path);
  await new Promise((res, rej) => { const t = uploadBytesResumable(r, file, { contentType: type, cacheControl: "public,max-age=31536000" });
    t.on("state_changed", s => onPct && onPct(Math.round(s.bytesTransferred / Math.max(1, s.totalBytes) * 100)), rej, res); });
  return { path, url: await getDownloadURL(r) };
}
async function removeFile(path){ if (!path) return; try { await deleteObject(sref(storage, path)); } catch (_) {} }

/* ---------- Friends: matching ---------- */
const HANDLE_RE = /^[a-z0-9_]{3,20}$/;
const friendList = () => Object.values(FR).sort((a,b) => (a.name||"").localeCompare(b.name||""));
function sameShow(a, b){
  if (!a.date || a.date !== b.date) return false;
  if (a.venue && b.venue && ieq(a.venue, b.venue)) return true;
  return lineup(a).some(x => lineup(b).some(y => ieq(x, y)));
}
// Friend shows indexed by date (rebuilt only when that friend's show list changes).
const BYDATE = new WeakMap();
function showsOn(list, date){ if (!Array.isArray(list)) return []; let m = BYDATE.get(list);
  if (!m) { m = new Map(); for (const o of list) { if (!o || !o.date) continue; (m.get(o.date) || m.set(o.date, []).get(o.date)).push(o); } BYDATE.set(list, m); }
  return m.get(date) || []; }
const sameAny = (s, list) => showsOn(list, s.date).some(o => sameShow(s, o));
/* Nights in both your logs, as pairs: m is your copy, o theirs. Each show is used once, so a night logged twice counts once, and
   cancelled ones never count. past: over for both of you, which is what every "together" number means. next: still to come,
   soonest first, tonight and a running festival included. */
function nightsBoth(f){
  const used = new Set(), past = [], next = [];
  for (const m of S.shows) { if (!m.date || m.cancelled) continue;
    const o = showsOn(f.shows, m.date).find(x => !x.cancelled && !used.has(x) && sameShow(m, x)); if (!o) continue;
    used.add(o); (upOrToday(m) || upOrToday(o) ? next : past).push({ m, o }); }
  return { past: past.sort((a, b) => b.m.date.localeCompare(a.m.date)), next: next.sort((a, b) => a.m.date.localeCompare(b.m.date)) };
}
// "Went together" only means a tag on your show (or Crew Family's linked copy). Just logging the same show doesn't count.
const togetherWith = s => friendList().filter(f => (tagsOf(s).some(t => t.uid === f.uid) && !tagDeclined(s, f.uid, ME.uid)) || (f.family && s.linkId && (f.shows || []).some(x => x.linkId === s.linkId)));
// On someone else's show that's in your log too. Tonight you're still going, and nobody was at a cancelled night.
const youTooChip = s => !s.cancelled && showsOn(S.shows, s.date).some(o => !o.cancelled && sameShow(s, o)) ? `<span class="chip tog">${upOrToday(s) ? "You're going too" : "You were there"}</span>` : "";
function togetherChips(s, opts){
  let h = "";
  if (s.addedBy && ME && s.addedBy !== ME.uid && !(opts && opts.friend)) h += `<span class="chip fam">Added by ${esc(FR[s.addedBy] ? crewLabel(FR[s.addedBy]) : "family")}</span>`;
  if (opts && opts.friend) {
    if (S.tab !== "crew" && FR[opts.friend]) h += `<span class="chip crewtag">${esc(crewLabel(FR[opts.friend]))}</span>`;
    return opts.friend === ME.uid ? h : h + youTooChip(s); // your own shows in a preview: nothing about you as the one looking
  }
  if (!S.crewOn && S.tab !== "crew") return h;
  return h + togetherWith(s).filter(f => !f.family && !tagsOf(s).some(t => t.uid === f.uid && crew(s).some(n => ieq(n, t.name)))).map(f => `<span class="chip tog">w/ ${esc(crewLabel(f))}</span>`).join("");
}

/* ---------- Crew overlay (toggle) ---------- */
function crewToggle(){
  if (!friendList().length) return "";
  return `<button class="crewtog sw" data-crewtoggle role="switch" aria-checked="${!!S.crewOn}" title="Include shows your crew logged that you aren't in"><span class="swk" aria-hidden="true"></span><span>Include crew shows</span></button>`;
}
// Friends' shows that aren't already in your log (tagged with _f = friend uid)
function crewOverlay(){
  const out = [];
  for (const f of friendList()) for (const s of (f.shows || [])) {
    if (sameAny(s, S.shows)) continue;
    out.push({ ...s, _f: f.uid });
  }
  return out;
}
function crewStats(){
  const inY = s => S.year === "all" || parse(s.date).y === Number(S.year);
  const mine = S.shows.filter(s => inY(s) && countsAsShow(s));
  const rows = [{ name: "You", n: mine.length, t: null, me: true }].concat(friendList().filter(f => f.loaded && !f.err && countsShown(f)).map(f => {
    const theirs = (f.shows || []).filter(s => inY(s) && countsAsShow(s));
    return { name: crewLabel(f), n: theirs.length, t: nightsBoth(f).past.filter(x => inY(x.m)).length, family: f.family };
  })).sort((a, b) => b.n - a.n);
  const max = Math.max(1, ...rows.map(r => r.n));
  const top = rows.filter(r => !r.me && !r.family && r.t).sort((a, b) => b.t - a.t)[0];
  return `<section class="crewstat"><h2>Crew standings</h2>
    ${top ? `<div class="ro" style="margin-bottom:8px">Most shows together: <b style="color:var(--bone)">${esc(top.name)}</b> · ${top.t}</div>` : ""}
    <div class="rank">${rows.map(r => `<div class="row"><span class="n">${esc(r.name)}${r.family ? ` <span class="chip fam">Family</span>` : ""}${r.t ? ` <span class="lbl" style="color:var(--moss)">${r.t} together</span>` : ""}</span><span class="num lbl" style="color:var(--bone)">${r.n}</span><div class="track"><i style="width:${(r.n / max * 100).toFixed(1)}%;${r.me ? "background:var(--bone)" : ""}"></i></div></div>`).join("")}</div></section>`;
}

/* ---------- Crew Family (linked logs) ---------- */
const SHARED = ["date", "lineup", "venue", "city", "tour", "unsure", "coHead"];
const reqWith = uid => REQ.in.concat(REQ.out).find(r => r.status === "accepted" && (r.from === uid || r.to === uid));
async function setFamily(uid, state){
  const r = reqWith(uid); if (!r) return;
  const patch = { family: state, familyAt: serverTimestamp() }, left = state === "off" && !!(FR[uid] && FR[uid].family), n = left ? familyLeaving(uid) : 0;
  if (state === "pending") patch.familyBy = ME.uid;
  S.famConfirm = S.unfriendConfirm = false; S.blockConfirm = null;
  try {
    await updateDoc(doc(fdb, "friendRequests", r.id), patch);
    const h = FR[uid] ? crewLabel(FR[uid]) : "them";
    toast(state === "pending" ? `Family invite sent to ${h}` : state === "active" ? `You and ${h} are Crew Family. Syncing your logs…` : !left ? "Crew Family turned off" : `You left Crew Family. ${n ? `Taking ${n} show${n > 1 ? "s" : ""} out of your log…` : "Every show in your log stays."}`, left ? 5000 : 3500);
  } catch (e) { handleWriteErr(e); }
}
/* One show into a family member's log, once, however many phones are open: my show and their copy are read and written in one go, so
   the second phone sees it's already shared. true: added. null: my show isn't on the server yet (just added), try again shortly. */
async function shareFamShow(f, id, p){
  return runTransaction(fdb, async t => {
    const d = await t.get(myShow(id)); if (!d.exists()) return null;
    const s = d.data(), has = k => Array.isArray(s[k]) && s[k].includes(f.uid); if (has("familySynced") || has("familySkip")) return false;
    const lid = s.linkId || (p && p.linkId) || ("L" + rid()), theirs = x => doc(fdb, "users", f.uid, "shows", x);
    if (p) t.update(theirs(p.id), { linkId: lid }); // also when it's the same: if theirs is gone, this fails and nothing is marked as shared
    else {
      const copy = { addedAt: Date.now(), linkId: lid, addedBy: ME.uid, wentWith: [], rating: 0, pit: 0, spot: "", best: "", highlight: "", setlist: "", notes: "", ticket: null, ticketQty: null, ticketTotal: null, merchSpend: null, miles: s.miles ?? null, poster: s.poster || null, photos: [], merch: [] };
      for (const k of SHARED) copy[k] = s[k] ?? (k === "lineup" ? [] : k === "unsure" || k === "coHead" ? false : "");
      t.set(theirs(lid), copy);
    }
    t.update(myShow(id), { linkId: lid, familySynced: arrayUnion(f.uid) });
    return !p;
  });
}
let famTimer = null, famBusy = false, famAgain = false, famTries = 0;
const famNo = new Set(); // shows the server turned down for someone: not tried again until the app is reopened
function scheduleFamilySync(ms = 1500){ clearTimeout(famTimer); famTimer = setTimeout(familySync, ms); }
window.addEventListener("online", () => scheduleFamilySync());
async function familySync(){
  if (!ME || !S.loaded || navigator.onLine === false) return; // offline: when it's back
  if (famBusy) { famAgain = true; return; }
  famBusy = true; let made = 0, later = false;
  try {
    for (const f of friendList().filter(f => f.family && f.loaded && !f.err)) {
      for (const s of S.shows) {
        if (!FR[f.uid] || !FR[f.uid].family) break; // left meanwhile
        if (Array.isArray(s.familySynced) && s.familySynced.includes(f.uid)) continue; // already shared (or they removed their copy)
        if (Array.isArray(s.familySkip) && s.familySkip.includes(f.uid)) continue; // unticked when the show was added: not theirs
        if (s.addedBy === f.uid && s.linkId) { await updateDoc(myShow(s.id), { familySynced: arrayUnion(f.uid) }); continue; } // it came from their log
        if (s.addedBy && s.addedBy !== ME.uid && !s.familyOk && familyUntouched(s)) continue; // came from someone else's log and you haven't said it's yours: not yours to pass on
        if (famNo.has(f.uid + "|" + s.id)) continue;
        const all = f.raw || f.shows;
        // Two shows of mine at one place on one day: a copy that belongs to the other one isn't this one.
        const p = (s.linkId && all.find(x => x.linkId === s.linkId)) || all.find(x => sameShow(s, x) && !(x.linkId && S.shows.some(o => o.id !== s.id && o.linkId === x.linkId && (!o.addedBy || o.addedBy === ME.uid))));
        const gone = e => !!e && (e.code === "permission-denied" || e.code === "not-found");
        // This phone may still hold their list from before you two linked up again: if the copy it expects isn't there, make one.
        // A connection that hangs doesn't hold up everything after it: given up after 20 seconds and tried again (it can't land twice).
        const share = q => Promise.race([shareFamShow(f, s.id, q), new Promise((_, no) => setTimeout(() => no(Object.assign(new Error("slow"), { code: "slow" })), 20000))]);
        try { const r = await share(p).catch(e => { if (p && gone(e)) return share(null); throw e; }); if (r) made++; else if (r === null) later = true; }
        catch (e) { if (!gone(e)) throw e; if (e.code === "not-found") later = true; else famNo.add(f.uid + "|" + s.id); console.warn("family sync", s.id, e.code); }
      }
    }
    // Tour posters are shared across linked logs: fill in any linked copy that's missing yours.
    for (const f of friendList().filter(f => f.family && f.loaded && !f.err)) for (const s of S.shows) {
      if (!s.linkId || !s.poster) continue;
      const p = (f.raw || f.shows).find(x => x.linkId === s.linkId);
      if (p && !p.poster && !(Array.isArray(p.posterCleared) && p.posterCleared.includes(s.poster.url))) await updateDoc(doc(fdb, "users", f.uid, "shows", p.id), { poster: s.poster });
    }
  } catch (e) { later = true; (e && e.code === "slow" ? console.warn : console.error)("family sync", e); }
  if (made) toast(`Shared ${made} show${made > 1 ? "s" : ""} with your Crew Family`, 3000);
  famBusy = false;
  if (famAgain) { famAgain = false; scheduleFamilySync(); }
  else if (later && famTries < 5) scheduleFamilySync(4000 * ++famTries); // a weak signal, or a show still on its way up
  else if (!later) famTries = 0;
}
// Send a poster change (new, replaced or removed) to every linked copy of this show.
async function pushPoster(show, poster){
  if (!show || !show.linkId) return;
  for (const f of friendList().filter(f => f.family)) {
    const p = (f.raw || f.shows || []).find(x => x.linkId === show.linkId);
    if (p) { try { await updateDoc(doc(fdb, "users", f.uid, "shows", p.id), { poster: poster || null }); } catch (e) { console.error("push poster", e); } }
  }
}
async function pushShared(show){
  if (!show || !show.linkId) return;
  const patch = { syncedAt: serverTimestamp() }; for (const k of SHARED) patch[k] = show[k] ?? (k === "lineup" ? [] : k === "unsure" || k === "coHead" ? false : "");
  for (const f of friendList().filter(f => f.family)) {
    const p = (f.raw || f.shows || []).find(x => x.linkId === show.linkId);
    if (p) { try { await updateDoc(doc(fdb, "users", f.uid, "shows", p.id), patch); } catch (e) { console.error("push shared", e); } }
  }
}

function openFriendSheet(uid, id){
  const f = FR[uid] || (ME && uid === ME.uid ? crewPreview() : null); const s = f && (f.shows||[]).find(x => x.id === id); if (!s) return;
  if (s.light && f.uid && FR[f.uid]) { // short form only: fetch the full show (photos, notes) first
    getDoc(doc(fdb, "users", f.uid, showsFor(f), id)).then(d => { if (!d.exists()) return; const full = { id, ...d.data() };
      const i = (f.raw || []).findIndex(x => x.id === id); if (i >= 0) f.raw[i] = full; applyPrivacy(f); openFriendSheet(uid, id); }).catch(() => toast("Couldn't load that show. Try again."));
    ensureFriendFull(f.uid); return; }
  if (holdForm(() => openFriendSheet(uid, id))) return;
  closeLightbox();
  S.open = id; S.openFriend = uid; draft = JSON.parse(JSON.stringify(s)); confirmDel = false; S.editing = false;
  renderSheet(true); document.body.style.overflow = "hidden";
}

/* ---------- Friends: data ---------- */
let UNSUBS = [];
function watchFriend(uid, info){
  if (FR[uid]) { if (!FR[uid].live) Object.assign(FR[uid], info); return; }
  const f = FR[uid] = { uid, shows: [], loaded: false, live: false, err: "", ...info }; // live: we know their settings
  if (S.crewOn) friendFull(f); else friendLight(f);
  watchProfile(f);
  watchFriendTop5(f);
}
/* Who a crew mate is (name, photo, bio, privacy choices, "not me" answers) comes from the card the server keeps for their crew:
   users/{uid}/meta/crewCard. With no card yet (the server hasn't made one) or a card we may not read (older rules), it comes from
   their account record as it always did, live as well, until the card turns up. If the connection fails or is slow: a one-time
   read, a retry, and a report so it can be looked into. */
function watchProfile(f){
  const uid = f.uid, card = doc(fdb, "users", uid, "meta", "crewCard"), full = doc(fdb, "users", uid), here = () => FR[uid] === f;
  let offCard = null, offFull = null, hasCard = false, tries = 0;
  const report = (what, e) => logError(`friend profile ${what}: ` + (e.code || e.message), "watchProfile");
  const useFull = () => { if (offFull || hasCard || !here()) return;
    offFull = onSnapshot(full, p => { if (p.exists() && !hasCard && here()) applyFriend(f, p.data()); }, e => { offFull = null; if (!here()) return;
      report("listen", e); oneRead(); if (tries < 3) setTimeout(() => { if (here()) offCard ? useFull() : useCard(); }, 4000 * ++tries); }); };
  const useCard = () => { offCard = onSnapshot(card, p => { if (!here()) return; hasCard = p.exists(); if (!hasCard) return useFull();
      if (offFull) { offFull(); offFull = null; } applyFriend(f, p.data()); },
    e => { offCard = null; hasCard = false; if (e.code !== "permission-denied") report("card", e); useFull(); }); };
  const oneRead = async () => { if (!here() || f.live) return;
    try { let p = await getDoc(card).catch(() => null); if (!p || !p.exists()) p = await getDoc(full); if (p.exists() && here() && !f.live) applyFriend(f, p.data()); } catch (e) { report("read", e); } };
  f.unsubP = () => { offCard && offCard(); offFull && offFull(); };
  // What this phone already has of them goes up at once, so nobody's name or photo is missing while the first card is on its way.
  getDocFromCache(card).catch(() => getDocFromCache(full)).then(p => { if (p.exists() && here() && !f.live) applyFriend(f, p.data()); }).catch(() => {});
  useCard(); setTimeout(oneRead, 6000);
}
// The card and the account record hold these under the same names. The same answer from either changes nothing, so moving from one to the other doesn't redraw.
function applyFriend(f, d){
  const l = v => (Array.isArray(v) ? v : []), settings = Object.fromEntries(PRIVACY.map(([k]) => [k, (d.settings || {})[k]]).filter(([, v]) => v)), now = { name: d.name || f.name, handle: d.handle || f.handle, photo: d.photoURL || f.photo, cover: d.coverURL || "", bio: d.bio || "",
    favBand: d.favBand || "", favBands: l(d.favBands), favVenue: d.favVenue || "", tagShow: d.tagShow || "", nameNote: d.nameNote ? 1 : 0, settings,
    interested: l(d.interested).filter(x => x && x.k).map(x => ({ k: x.k })), tagYes: l(d.tagYes), tagNo: l(d.tagNo), mediaNo: l(d.mediaNo) };
  const key = JSON.stringify(now); if (f.live && key === f.was) return;
  f.live = true; f.was = key; Object.assign(f, now); watchMyTags(f); applyPrivacy(f); rerenderSoft();
}
/* Crew never read someone's own show docs. The server keeps trimmed copies with only what their privacy settings
   allow: crewShows for the crew, famShows for Crew Family. redactShow applies the same settings here too, so a change
   they just made shows right away (and Preview as crew works on your own log). */
const showsFor = f => f && f.family ? "famShows" : "crewShows";
function redactShow(s, set, f){
  const ok = k => canSee(set, k, f), o = { ...s };
  if (!ok("ticketCost")) { o.ticket = null; o.ticketQty = null; o.ticketTotal = null; }
  if (!ok("merchCost")) o.merchSpend = null;
  if (!ok("photos")) { o.photos = []; o.merch = []; o.cover = null; }
  if (!ok("poster") && !(f.family && s.linkId)) o.poster = null;
  delete o.posterOffers; delete o.posterDeclined;
  if (!ok("ratings")) { o.rating = 0; o.pit = 0; o.best = ""; delete o.bandRatings; }
  if (!ok("notes")) { o.notes = ""; o.highlight = ""; o.setlist = ""; }
  if (!ok("wentWith")) { o.tagged = tagsOf(s).filter(t => ME && t.uid === ME.uid); o.wentWith = o.tagged.map(t => t.name); }
  if (!ok("spot")) { o.spot = ""; o.miles = null; }
  return o;
}
function applyPrivacy(f){
  if (!f.raw) return;
  const set = settingsOf(f);
  f.shows = f.raw.filter(s => canSee(set, "upcoming", f) || !upOrToday(s)).map(s => redactShow(f.myTags && f.myTags[s.id] && !tagsOf(s).length ? { ...s, tagged: [{ uid: ME.uid, name: ((PROFILE && PROFILE.name) || "").split(" ")[0] || "You" }], taggedUids: [ME.uid] } : s, set, f));
  f.statsHidden = !canSee(set, "stats", f);
}
// Whether a crew mate lets you see how much they've seen (their Profile stats setting). Not until their settings have loaded.
// Every number about someone's whole log asks this first; single shows and nights together go by their own settings.
const countsShown = f => !!f.live && !f.statsHidden;
const crewTimes = (f, n) => countsShown(f) ? ` ${n}×` : "";
// Someone who hides "Who you went with" still lets you see where they tagged you: just those shows' ids.
function watchMyTags(f){
  const hidden = !canSee(settingsOf(f), "wentWith", f);
  if (!hidden) { if (f.unsubG) { f.unsubG(); f.unsubG = null; } f.myTags = null; return; }
  if (f.unsubG) return;
  f.unsubG = onSnapshot(doc(fdb, "users", f.uid, "crewTags", ME.uid), d => { f.myTags = (d.exists() && d.data().ids) || null; applyPrivacy(f); rerenderSoft(); }, () => {});
}
function dropFriend(uid){ const f = FR[uid]; if (!f) return; try { f.unsub && f.unsub(); f.unsubG && f.unsubG(); f.unsubP && f.unsubP(); f.unsubT && f.unsubT(); f.unsubW && f.unsubW(); (f.unsubR || []).forEach(u => u()); } catch(_){} delete FR[uid]; }

/* Crew data loads light by default: one short index doc with every show (kept by the server), plus the full docs
   for the last 60 days (for the feed and anything recent). The full log loads only when it's needed: opening their
   profile or one of their shows, turning on Crew shows, or Crew Family (which syncs full shows). No index yet → full. */
const FULL_LOAD_ERR = err => err.code === "permission-denied" ? "Their log isn't shared with you yet." : "Couldn't load their log.";
function friendFull(f){
  if (f.full) return; f.full = true; const uid = f.uid;
  try { f.unsub && f.unsub(); (f.unsubR || []).forEach(u => u()); } catch (_) {} f.unsubR = []; f.src = showsFor(f);
  f.unsub = onSnapshot(collection(fdb, "users", uid, f.src), snap => {
    f.raw = snap.docs.map(d => ({ id: d.id, ...d.data() })); applyPrivacy(f); f.loaded = true; f.err = "";
    if (f.family) { applyPrivacy(f); scheduleFamilySync(); }
    rerenderSoft();
  }, err => { f.err = FULL_LOAD_ERR(err); f.loaded = true; rerenderSoft(); });
}
function friendLight(f){
  const uid = f.uid, days = 60, cutDate = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10), cutMs = Date.now() - days * 864e5;
  f.recent = new Map(); f.recent2 = new Map(); f.idx = null;
  const merge = () => { if (f.full || !f.idx) return; const m = new Map(f.idx.map(x => [x.id, x]));
    for (const mp of [f.recent, f.recent2]) for (const [id, x] of mp) m.set(id, x);
    f.raw = [...m.values()]; applyPrivacy(f); f.loaded = true; f.err = ""; rerenderSoft(); };
  f.unsub = onSnapshot(doc(fdb, "users", uid, "meta", "crewIndex"), snap => {
    const d = snap.exists() ? snap.data() : null;
    if (!d || !(d.v >= 1) || !d.s) { friendFull(f); return; } // v1 or v2 (v2 adds festival fields)
    f.idx = Object.entries(d.s).map(([id, x]) => ({ id, photos: [], merch: [], ...x, light: true })); merge();
  }, () => friendFull(f));
  const recent = (field, val, mp) => onSnapshot(query(collection(fdb, "users", uid, "crewShows"), where(field, ">=", val)), snap => {
    mp.clear(); for (const d of snap.docs) mp.set(d.id, { id: d.id, ...d.data() }); merge();
  }, () => {});
  f.unsubR = [recent("date", cutDate, f.recent), recent("addedAt", cutMs, f.recent2)];
}
// Before anything that needs someone's whole log (or a show's photos and notes).
function ensureFriendFull(uid){ const f = FR[uid]; if (f && !f.full) friendFull(f); }
function ensureCrewFull(){ for (const f of Object.values(FR)) if (!f.full) friendFull(f); }

let famWas = "";
function syncFriends(){
  // Someone linked, left or was removed, on whichever phone: a first tap on Leave, Remove or Block was about how it was before.
  const fam = REQ.in.concat(REQ.out).map(r => r.id + (r.status === "accepted" ? r.family || "-" : "")).sort().join(); if (fam !== famWas) { famWas = fam; S.famConfirm = S.unfriendConfirm = false; S.blockConfirm = null; }
  const keep = new Set();
  for (const r of REQ.in.concat(REQ.out)) {
    if (r.status !== "accepted") continue;
    const other = r.from === ME.uid ? { uid: r.to, name: r.toName, handle: r.toHandle, photo: r.toPhoto } : { uid: r.from, name: r.fromName, handle: r.fromHandle, photo: r.fromPhoto };
    // You just tapped Accept and it's still saving: the database would refuse their profile and log. This runs again once it's saved.
    if (r.saving && !FR[other.uid]) continue;
    keep.add(other.uid); watchFriend(other.uid, other);
    FR[other.uid].family = r.family === "active"; FR[other.uid].famState = r.family || "off"; FR[other.uid].famBy = r.familyBy || "";
    const ff = FR[other.uid]; if (ff.full && ff.src !== showsFor(ff)) { ff.full = false; famNo.clear(); } // Crew Family turned on or off: read the other set of copies
    if (ff.family || (ff.src && !ff.full)) friendFull(ff);
    applyPrivacy(FR[other.uid]); // family vs crew changes what their settings let you see
  }
  for (const uid of Object.keys(FR)) if (!keep.has(uid)) dropFriend(uid);
  rerenderSoft(); scheduleFamilySync(); askNamesSoon(); nameNoteSoon();
}
/* Crew data arrives in bursts (each crew member's profile and shows land separately, and any change by anyone in
   your crew lands too). Redraw once per burst instead of once per update: every redraw rebuilds the whole screen. */
let SOFT_T = 0;
function rerenderSoft(){ updateCrewBadge(); if (SOFT_T) return; SOFT_T = setTimeout(rerenderSoftNow, 120); }
function rerenderSoftNow(){ SOFT_T = 0; if (S.tab === "search") return; if (S.open || LB || $("#modalRoot").innerHTML) return; if (S.tab !== "vault") { if (MORPH_TABS.has(S.tab)) patchRender(renderTab); else renderTab(); } }
// Tabs whose background redraws are patched in place (see patchRender). Others still rebuild: their screens set
// things up on specific elements after drawing (maps, croppers, charts).
const HOME_TABS0 = ["home", "recap", "foryou", "crewfeed", "whosin", "likes", "newshows", "tags"];
const MORPH_TABS = new Set([...HOME_TABS0, "shows", "crew", "me", "disc", "statlist"]);

async function sendRequest(raw){
  const h = String(raw||"").trim().replace(/^@/, "").toLowerCase();
  if (!HANDLE_RE.test(h)) { toast("Usernames are 3–20 letters, numbers or _"); return; }
  if (h === PROFILE.handle) { toast("That's you"); return; }
  try {
    const hs = await getDoc(doc(fdb, "handles", h));
    if (!hs.exists()) { toast(`No one is using @${h} yet`); return; }
    const uid = hs.data().uid;
    if (BLK.mine.has(uid)) { toast(`You blocked @${h}. Unblock them first in Settings → Privacy.`, 4500); return; }
    if (FR[uid]) { toast(`You're already connected with @${h}`); return; }
    if (await blocksMe(uid, true)) { toast(`@${h} isn't taking crew requests`); return; }
    if (REQ.out.some(r => r.to === uid)) { toast(`Request to @${h} is already waiting`); return true; }
    const back = REQ.in.find(r => r.from === uid);
    if (back) { await acceptRequest(back); return; }
    const ps = await getDoc(doc(fdb, "profiles", uid)); const p = ps.exists() ? ps.data() : {};
    try { await setDoc(doc(fdb, "friendRequests", ME.uid + "_" + uid), {
      from: ME.uid, to: uid, status: "pending", createdAt: serverTimestamp(),
      fromName: outsideName(PROFILE)[0] === "@" ? "" : outsideName(PROFILE), fromHandle: PROFILE.handle, fromPhoto: PROFILE.photoURL || "",
      toName: p.name || "", toHandle: p.handle || h, toPhoto: p.photoURL || ""
    }); } catch (e) { if (!e || e.code !== "permission-denied") throw e; console.warn("crew request", e); toast(`@${h} isn't taking crew requests`); return; } // blocked in the same moment
    S.crewAdd = ""; toast(`Request sent to @${h}`); return true;
  } catch (e) { handleWriteErr(e); }
}
async function acceptRequest(r){
  try { await updateDoc(doc(fdb, "friendRequests", r.id), { status: "accepted", acceptedAt: serverTimestamp() }); toast(`You and @${(PEOPLE[r.from] && PEOPLE[r.from].handle) || r.fromHandle} are connected`); }
  catch (e) { handleWriteErr(e); }
}
async function removeRequest(id, msg){ try { await deleteDoc(doc(fdb, "friendRequests", id)); if (msg) toast(msg); } catch (e) { handleWriteErr(e); } }

/* ---------- Public layer: what people outside your crew can see ---------- */
// Your full shows stay readable only by you. For people outside the crew, the app
// writes a separate copy of each show to publicShows/{uid}_{showId} with ONLY the fields you set
// to Public. The Firestore rules let any signed-in user read publicShows, so hidden fields never
// leave your account.
const normBand = b => String(b || "").toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, "");
const bandKey = b => normBand(b) || String(b || "").trim().toLowerCase(); // a name without any Latin letters has no normBand
const STOPW = new Set(["the", "and", "tour", "world", "north", "american", "america", "with", "special", "guests", "2023", "2024", "2025", "2026", "2027", "2028"]);
const tourWords = t => [...new Set(String(t || "").toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !STOPW.has(w)))].slice(0, 10);
const PUBLIC_FIELDS = { ticketCost: ["ticket", "ticketQty", "ticketTotal"], merchCost: ["merchSpend"], photos: ["photos", "merch"], poster: ["poster"],
  ratings: ["rating", "pit", "best"], notes: ["notes", "highlight", "setlist"], wentWith: ["wentWith"], spot: ["spot", "miles"] };
function publicPayload(sh, set){
  const o = { posterCredit: set.posterCredit === "show", ownerUid: ME.uid, ownerHandle: PROFILE.handle || "", ownerName: outsideName(PROFILE)[0] === "@" ? "" : outsideName(PROFILE), ownerPhoto: PROFILE.photoURL || "", showId: sh.id,
    date: sh.date || "", lineup: lineup(sh), venue: sh.venue || "", city: sh.city || "", tour: sh.tour || "", unsure: !!sh.unsure, coHead: !!sh.coHead };
  if (isFest(sh)) Object.assign(o, { fest: true, festName: sh.festName || "", endDate: multiDay(sh) ? sh.endDate : "", watched: counted(sh).slice(0, 80) }); // festivals only, so nobody's other copies change
  // What band search looks through. Left out when you keep yourself out of search.
  if (set.searchable === "public") Object.assign(o, { bandKeys: [...new Set(lineup(sh).map(normBand).filter(Boolean))], tourWords: tourWords(sh.tour) });
  for (const [k, fields] of Object.entries(PUBLIC_FIELDS)) if (set[k] === "public") for (const fld of fields) {
    let v = sh[fld]; if (v === undefined) v = null;
    if (fld === "photos" || fld === "merch") v = items(sh, fld).map(m => ({ url: m.url, type: m.type || "image", bands: m.bands || [], ...(m.thumb && m.type !== "video" ? { thumb: m.thumb } : {}) }));
    // Crew you tagged appear the way they chose to be seen outside their crew, not as you typed them.
    // Names you only typed stay in your log: those people never agreed to be listed outside your crew.
    if (fld === "wentWith") v = crew(sh).map(n => { const t = tagFor(sh, n); return !t || tagDeclined(sh, t.uid, ME.uid) ? "" : FR[t.uid] ? outsideName(FR[t.uid]) : "Someone"; }).filter(Boolean);
    if (fld === "poster") v = sh.poster ? { url: pid(sh.poster) } : null;
    o[fld] = v;
  }
  return o;
}
const stable = v => Array.isArray(v) ? "[" + v.map(stable).join(",") + "]" : v && typeof v === "object" ? "{" + Object.keys(v).sort().map(k => JSON.stringify(k) + ":" + stable(v[k])).join(",") + "}" : JSON.stringify(v ?? null);
// Which of your shows have a public copy at all. A show counts as upcoming until its last day is over, so a hidden
// "Upcoming shows" also hides where you are tonight. A cancelled show has none: a stranger's phone would count it as seen.
const goesPublic = (sh, set) => set.publicShows === "public" && !sh.cancelled && (set.upcoming === "public" || !upOrToday(sh));
let pubTimer = null, pubBusy = false, pubAgain = false, pubForce = false, PUBH = null;
const PUBMEMO = new WeakMap();
const fnv = str => { let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + str.length.toString(36); };
// force: read what's really out there first. ms: 0 for a privacy change, which can't wait (the server also takes copies down
// by itself, in case the app is closed before this runs).
function schedulePublish(force, ms = 2500){ if (force) pubForce = true; clearTimeout(pubTimer); pubTimer = setTimeout(publishAll, ms); }
async function publishAll(){
  if (!ME || !PROFILE || !S.loaded) return;
  if (pubBusy) { pubAgain = true; return; }
  // Names need everyone's own setting: until your crew has loaded, only take copies down.
  const hold = MY().wentWith === "public" && friendList().some(f => !f.live) && (publishAll.waits = (publishAll.waits || 0) + 1) < 12;
  if (hold) { clearTimeout(pubTimer); pubTimer = setTimeout(publishAll, 3000); }
  pubBusy = true;
  try {
    // What's already published is remembered (as small hashes) on this device, so an edit no longer
    // re-reads every public show from the database; a full re-check happens at most once a week.
    const set = MY(), sig = stable(set) + "|" + (PROFILE.handle || "") + "|" + outsideName(PROFILE) + "|" + (PROFILE.photoURL || "") + (set.wentWith === "public" ? "|" + friendList().map(f => f.uid + outsideName(f) + (f.tagNo || []).length).join() : "");
    const want = new Map();
    for (const sh of S.shows) {
      if (!goesPublic(sh, set)) continue;
      let c = PUBMEMO.get(sh); if (!c || c.sig !== sig) { const data = publicPayload(sh, set); c = { sig, data, h: fnv(stable(data)) }; PUBMEMO.set(sh, c); }
      want.set(ME.uid + "_" + sh.id, c);
    }
    if (!PUBH) { try { const c = JSON.parse(localStorage.getItem("pitlog.pub." + ME.uid) || "null"); if (c && c.h && Date.now() - c.at < 7 * 864e5) { PUBH = new Map(Object.entries(c.h)); PUBH.at = c.at; } } catch (_) {} }
    if (!PUBH || pubForce) { const snap = await getDocs(query(collection(fdb, "publicShows"), where("ownerUid", "==", ME.uid))); PUBH = new Map(snap.docs.map(d => [d.id, fnv(stable(d.data()))])); PUBH.at = Date.now(); }
    const ops = [];
    if (!hold) for (const [id, c] of want) if (PUBH.get(id) !== c.h) ops.push(["set", id, c]);
    for (const id of PUBH.keys()) if (!want.has(id)) ops.push(["del", id]);
    for (let i = 0; i < ops.length; i += 400) {
      const b = writeBatch(fdb), chunk = ops.slice(i, i + 400);
      for (const [op, id, c] of chunk) op === "set" ? b.set(doc(fdb, "publicShows", id), c.data) : b.delete(doc(fdb, "publicShows", id));
      await b.commit();
      for (const [op, id, c] of chunk) op === "set" ? PUBH.set(id, c.h) : PUBH.delete(id);
    }
    try { localStorage.setItem("pitlog.pub." + ME.uid, JSON.stringify({ at: PUBH.at || Date.now(), h: Object.fromEntries(PUBH) })); } catch (_) {}
    pubForce = false;
  } catch (e) { console.warn("public profile sync", e.code || e); pubForce = true; } // next time, check what's really there
  pubBusy = false;
  if (pubAgain) { pubAgain = false; schedulePublish(); }
}
// Lowercased name on the profile doc so people can search by name.
async function syncSearchFields(){
  const nl = String(PROFILE.name || "").trim().toLowerCase();
  if (PROFILE.nameLower === nl) return;
  try { await updateDoc(doc(fdb, "users", ME.uid), { nameLower: nl }); PROFILE.nameLower = nl; } catch (_) {}
}

/* ---------- Error logging: app errors are saved (write-only) for a daily check by support ---------- */
const ERR_SEEN = new Set();
// Sends the message, where it happened, the screen, the build and the browser, plus the stack when there is one,
// so the admin page can say what went wrong and where.
function logError(msg, where, stack){
  try {
    msg = String(msg || "").slice(0, 590); if (!msg || ERR_SEEN.has(msg) || ERR_SEEN.size >= 5) return; ERR_SEEN.add(msg);
    if (/ResizeObserver|Script error\.?$|network|Failed to fetch|Load failed|quota/i.test(msg)) return;
    let screen = ""; try { screen = String((S.open ? "show" : S.tab) || "").slice(0, 40); } catch (_) {}
    addDoc(collection(fdb, "errors"), { msg, where: String(where || "").slice(0, 290), build: (() => { try { return String(MY_BUILD); } catch (_) { return "?"; } })(), screen, ...(stack ? { stack: String(stack).slice(0, 1190) } : {}), ua: navigator.userAgent.slice(0, 290), at: serverTimestamp(), ...(ME ? { uid: ME.uid } : {}) }).catch(() => {});
  } catch (_) {}
}
window.addEventListener("error", e => logError(e.message, (e.filename || "").split("/").pop() + ":" + e.lineno + ":" + e.colno, e.error && e.error.stack));
window.addEventListener("unhandledrejection", e => { const r = e.reason; logError((r && r.message) || r, "promise", r && r.stack); });

/* ---------- Safety: block and report ---------- */
/* Each block is its own doc at users/{me}/blocks/{them}, which only you can list. Someone you blocked can only find out
   that this profile isn't available to them. */
const BLK = { mine: new Set(), them: new Map(), at: new Map() };
function watchBlocks(){ BLK.mine = new Set(); BLK.them.clear();
  UNSUBS.push(onSnapshot(collection(fdb, "users", ME.uid, "blocks"), snap => { BLK.mine = new Set(snap.docs.map(d => d.id)); drawBlocked(); if (S.tab === "search" && !S.search.profile) drawSearchResults(); }, () => {})); }
const myBlocks = () => [...BLK.mine];
async function blocksMe(uid, fresh){ if (fresh || !BLK.them.has(uid) || Date.now() - BLK.at.get(uid) > 5e3) { try { BLK.them.set(uid, (await getDoc(doc(fdb, "users", uid, "blocks", ME.uid))).exists()); BLK.at.set(uid, Date.now()); } catch (_) { return BLK.them.get(uid) === true; } } return BLK.them.get(uid); }
const isBlocked = u => !!u && (BLK.mine.has(u.uid) || BLK.them.get(u.uid) === true);
// Public show copies from a search, without your own, your crew's, and those of anyone you blocked or who blocked you.
async function othersPublic(snap){
  const l = snap.docs.map(d => d.data()).filter(x => x.ownerUid !== ME.uid && !FR[x.ownerUid] && !BLK.mine.has(x.ownerUid));
  await Promise.all([...new Set(l.map(x => x.ownerUid))].map(blocksMe));
  return l.filter(x => !isBlocked({ uid: x.ownerUid }));
}
// Settings → Privacy: everyone you blocked, so a block can always be undone.
const BLKP = new Map();
async function drawBlocked(){
  if (!$("#blklist")) return;
  const ids = myBlocks();
  await Promise.all(ids.filter(u => !BLKP.has(u)).map(async u => { try { const d = await getDoc(doc(fdb, "profiles", u)); BLKP.set(u, d.exists() ? d.data() : {}); } catch (_) {} }));
  const box = $("#blklist"); if (!box) return;
  box.innerHTML = !ids.length ? `<div class="ro">You haven't blocked anyone.</div>` : `<div class="ro" style="margin:0 0 10px">They can't find you, see your shows in search or send you a crew request.</div><div class="plist">${ids.map(u => { const p = BLKP.get(u) || {};
    return `<div class="prow">${avatar(p.photoURL, p.name || p.handle || "?")}<div class="pt"><div class="nm">${esc(p.name || (p.handle ? "@" + p.handle : "Account no longer here"))}</div>${p.name && p.handle ? `<div class="hd">@${esc(p.handle)}</div>` : ""}</div><button class="btn" data-unblock="${esc(u)}" aria-label="Unblock ${esc(p.handle ? "@" + p.handle : "this account")}">Unblock</button></div>`; }).join("")}</div>`;
}
const BLOCK_WAIT = 4000, blockWait = uid => FR[uid] && FR[uid].family ? 20000 : BLOCK_WAIT; // Crew Family: there's more to read first
const blockArmed = uid => { const c = S.blockConfirm; return !!c && c.uid === uid && Date.now() - c.at < blockWait(uid); };
const blockNote = uid => blockArmed(uid) && FR[uid] && FR[uid].family ? leaveNote(uid) : "";
const safetyRow = (uid, handle) => `<div data-blocknote="${esc(uid)}">${blockNote(uid)}</div><div class="safety"><button class="linkbtn" data-${myBlocks().includes(uid) ? "unblock" : "block"}="${esc(uid)}" data-bh="${esc(handle || "")}">${myBlocks().includes(uid) ? "Unblock" : blockArmed(uid) ? "Tap again to block" : "Block"} @${esc(handle || "")}</button> · <button class="linkbtn" data-report="${esc(uid)}">Report</button></div>`;
// The second tap counts for 4 seconds, on the same screen (navScreen and openProfile clear it when you leave). The link says so meanwhile.
function paintBlock(uid){ document.querySelectorAll("[data-block]").forEach(b => { if (b.dataset.block === uid) b.textContent = `${blockArmed(uid) ? "Tap again to block" : "Block"} @${b.dataset.bh}`; });
  document.querySelectorAll("[data-blocknote]").forEach(b => { if (b.dataset.blocknote === uid) b.innerHTML = blockNote(uid); }); }
async function blockUser(uid){
  if (!blockArmed(uid)) { S.famConfirm = S.unfriendConfirm = false; if (S.crewSel === uid && S.tab === "crew") renderCrew(); S.blockConfirm = { uid, at: Date.now() }; paintBlock(uid); const bb = document.querySelector("[data-block]"); if (bb && FR[uid] && FR[uid].family) bb.scrollIntoView({ block: "center" }); setTimeout(() => paintBlock(uid), blockWait(uid) + 20); toast("Tap again to block. They'll be removed from your crew and can't find or add you.", BLOCK_WAIT); return; }
  S.blockConfirm = null;
  try {
    await setDoc(doc(fdb, "users", ME.uid, "blocks", uid), { at: Date.now() }); BLK.mine.add(uid);
    for (const r of REQ.in.concat(REQ.out)) if (r.from === uid || r.to === uid) removeRequest(r.id);
    S.crewSel = null; S.search.profile = null; toast("Blocked. You can undo it in Settings, Privacy.", 4500); renderTab(); searchAgain();
  } catch (e) { handleWriteErr(e); }
}
// The search you go back to was made before the block changed: drawn without them at once (drawSearchResults), then run again.
function searchAgain(){ if (S.search.q.trim()) runSearch(); }
async function unblockUser(uid){
  try { await deleteDoc(doc(fdb, "users", ME.uid, "blocks", uid)); BLK.mine.delete(uid); toast("Unblocked. Send a new request to crew up again.", 4000); if ($("#blklist")) drawBlocked(); else renderTab(); searchAgain(); } catch (e) { handleWriteErr(e); }
}
// item: { path, what, text } when it's about one comment or chat message; support then sees what it said.
function reportUser(uid, item){
  const reasons = item ? ["Harassment", "Hate or threats", "Spam or scam", "Something else"] : ["Spam or fake account", "Harassment", "Inappropriate photos", "Pretending to be someone", "Something else"];
  $("#modalRoot").innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Report"><div class="mbox">
    <h3>Report this ${item ? item.what : "account"}</h3>${item ? `<blockquote class="vquote repq">${esc(String(item.text || "").slice(0, 200))}</blockquote>` : ""}<div class="ro">Reports go privately to Pit Log support. They won't know it was you. See the <a href="rules.html" target="_blank" rel="noopener">community rules</a>.</div>
    <div class="tagrow">${reasons.map((r, i) => `<button class="tagbtn" data-rr="${i}" aria-pressed="${i === 0}">${r}</button>`).join("")}</div>
    <label class="field"><span class="lbl">Anything else? (optional)</span><textarea id="rnote" maxlength="1000"></textarea></label>
    <div class="mbtns"><button class="btn ghost" data-mclose>Cancel</button><button class="btn red" data-rgo>Send report</button></div></div></div>`;
  const root = $("#modalRoot"); let pick = 0;
  root.onclick = async e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.rr) { pick = Number(b.dataset.rr); root.querySelectorAll("[data-rr]").forEach(x => x.setAttribute("aria-pressed", x === b)); }
    if (b.hasAttribute("data-mclose")) { root.innerHTML = ""; root.onclick = null; }
    if (b.hasAttribute("data-rgo")) { b.disabled = true;
      try { await addDoc(collection(fdb, "reports"), { by: ME.uid, target: uid, reason: reasons[pick], note: ($("#rnote")?.value || "").slice(0, 1000), ...(item ? { path: item.path } : {}), at: serverTimestamp() }); root.innerHTML = ""; root.onclick = null; toast("Report sent. Thanks for flagging it."); }
      catch (err) { b.disabled = false; handleWriteErr(err); } }
  };
}

