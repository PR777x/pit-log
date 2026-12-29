// Pit Log — Firebase edition
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, onAuthStateChanged, signOut, createUserWithEmailAndPassword, signInWithEmailAndPassword, sendPasswordResetEmail, updateProfile, applyActionCode } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, persistentSingleTabManager, memoryLocalCache, doc, collection, getDoc, getDocFromCache, setDoc, updateDoc, deleteDoc, addDoc, onSnapshot, query, where, writeBatch, runTransaction, serverTimestamp, arrayUnion, arrayRemove, getDocs, orderBy, limit } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { VENUES } from "./venues.js?v=184";
const APP_V = "184"; // build number (tools/release.sh keeps it in step)
import { initializeAppCheck, ReCaptchaV3Provider, getToken as getAppCheckToken } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app-check.js";
import { getStorage, ref as sref, uploadBytes, uploadBytesResumable, getDownloadURL, deleteObject } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-storage.js";

const firebaseConfig = {
  apiKey: "AIzaSyBBbSi3h5wPsIMMZoj2kUoHBa3d-dTb4Ik",
  authDomain: "pit-log.firebaseapp.com",
  projectId: "pit-log",
  storageBucket: "pit-log.firebasestorage.app",
  messagingSenderId: "618514279256",
  appId: "1:618514279256:web:f0956b9c672a00b488932d"
};

const app = initializeApp(firebaseConfig);
// App Check: proves requests come from this site, not a script. Off until a reCAPTCHA v3 site key is set here
// (Firebase console → App Check). The server counts requests with/without a valid token before enforcement is turned on.
const APPCHECK_KEY = "";
let APPCHECK = null;
if (APPCHECK_KEY && !/localhost|127\.0\.0\.1/.test(location.hostname)) { try { APPCHECK = initializeAppCheck(app, { provider: new ReCaptchaV3Provider(APPCHECK_KEY), isTokenAutoRefreshEnabled: true }); } catch (e) { console.warn("app check", e); } }
async function appCheckHeaders(){ if (!APPCHECK) return {}; try { return { "X-Firebase-AppCheck": (await getAppCheckToken(APPCHECK)).token }; } catch (_) { return {}; } }
const auth = getAuth(app);
const DB_ID = "pit-log"; // Firestore database ID (created as "pit-log", not "(default)")
/* Two ways to talk to the database. Normal: an offline copy in the browser, shared between Pit Log tabs. Safe:
   no offline copy and plain HTTP requests instead of a streaming connection. Safe mode is used for a day after
   your shows fail to load (another Pit Log tab or installed-app window holding the offline copy, or a work or
   school network that blocks streaming). See the slow-load check in startApp. */
/* Phones keep the offline copy for one tab only. Sharing it across tabs makes every tab coordinate through the
   browser's storage on each change, which is slow on iPhone, and on a phone Pit Log is nearly always one tab or the
   home-screen app. A second tab simply works without the offline copy. Computers keep the shared one. */
const ON_PHONE = /iphone|ipad|ipod|android/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const DB_SAFE = (() => { try { return Number(localStorage.getItem("pitlog.dbSafe") || 0) > Date.now(); } catch (_) { return false; } })();
let fdb;
try { fdb = DB_SAFE ? initializeFirestore(app, { localCache: memoryLocalCache(), experimentalForceLongPolling: true }, DB_ID)
  : initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: ON_PHONE ? persistentSingleTabManager({ forceOwnership: false }) : persistentMultipleTabManager() }) }, DB_ID); }
catch (_) { fdb = initializeFirestore(app, { experimentalForceLongPolling: true }, DB_ID); }
const storage = getStorage(app);

const $ = s => document.querySelector(s);
/* Lazy chunks: rarely used screens (admin, share images, Year in review) are separate files (lazy-<name>.min.js),
   loaded the first time they're needed, so the app itself is smaller to download and start. Built by tools/split.js. */
const LAZY = {}, LAZY_DONE = {};
const lazy = n => LAZY[n] || (LAZY[n] = import(`./lazy-${n}.min.js?v=${APP_V}`).then(m => (LAZY_DONE[n] = m)).catch(e => { delete LAZY[n]; throw e; }));
/* Long lists draw a screenful at a time; the "Show more" button at the end loads the next batch by itself once you
   scroll near it (each button is watched once, even if a redraw keeps the same button). */
const AUTO_MORE = new WeakSet();
function autoMore(sel){ const b = $(sel); if (!b || AUTO_MORE.has(b) || !("IntersectionObserver" in window)) return; AUTO_MORE.add(b);
  const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); if (b.isConnected) b.click(); } }, { rootMargin: "700px" }); io.observe(b); }
/* ---------- Update only what changed ----------
   Background updates (your crew's data arriving or changing) used to rebuild the whole screen. During those redraws
   the screen is patched instead: the new HTML is compared with what's there and only the differences are applied, so
   pictures don't reload, carousels and inner scroll positions stay put and there's far less work for the phone.
   Nodes are matched by id or by their data-open / data-gkey / data-tband / data-key / data-bandp key, else by position.
   An element marked data-async is filled in later by its own code, so a patch leaves what it already shows alone. */
const IH = Object.getOwnPropertyDescriptor(Element.prototype, "innerHTML");
const morphKey = n => n.nodeType === 1 ? (n.id || n.getAttribute("data-key") || n.getAttribute("data-open") || n.getAttribute("data-gkey") || n.getAttribute("data-tband") || n.getAttribute("data-bandp") || null) : null;
function morphNode(a, b){
  if (a.nodeType === 1 && a.classList.contains("iwrap") && a.classList.contains("open")) return; // an info tip you're reading stays open
  if (a.nodeType !== 1) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
  for (const at of [...a.attributes]) if (!b.hasAttribute(at.name)) a.removeAttribute(at.name);
  for (const at of b.attributes) if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value);
  if (a.hasAttribute("data-async") && a.childNodes.length) return;
  const tag = a.tagName;
  if (tag === "TEXTAREA") { if (document.activeElement !== a && a.value !== b.value) a.value = b.value; return; }
  morphKids(a, b);
  if (tag === "INPUT" && document.activeElement !== a) { const v = b.getAttribute("value") || ""; if (a.type !== "checkbox" && a.type !== "radio" && a.type !== "file" && a.value !== v) a.value = v; a.checked = b.hasAttribute("checked"); }
  if (tag === "SELECT") { const o = [...b.options].find(x => x.hasAttribute("selected")); if (o && a.value !== o.value) a.value = o.value; }
}
function morphKids(a, b){
  const keyed = new Map(); for (const c of a.childNodes) { const k = morphKey(c); if (k && !keyed.has(k)) keyed.set(k, c); }
  let cur = a.firstChild;
  for (const nb of [...b.childNodes]) {
    const k = morphKey(nb); let m = null;
    if (k) { m = keyed.get(k) || null; if (m && m.tagName !== nb.tagName) m = null; if (m) keyed.delete(k); }
    else if (cur && !morphKey(cur) && cur.nodeType === nb.nodeType && (cur.nodeType !== 1 || cur.tagName === nb.tagName)) m = cur;
    if (!m) { a.insertBefore(nb, cur); continue; }
    if (m === cur) cur = cur.nextSibling; else a.insertBefore(m, cur);
    morphNode(m, nb);
  }
  while (cur) { const nx = cur.nextSibling; a.removeChild(cur); cur = nx; }
}
function morphHTML(el, html){ const t = document.createElement("template"); IH.set.call(t, html); morphKids(el, t.content); }
// Run a redraw with innerHTML writes inside #view turned into patches (only for the duration of fn).
function patchRender(fn){
  const view = $("#view"); if (!view) return fn();
  Object.defineProperty(Element.prototype, "innerHTML", { configurable: true, enumerable: IH.enumerable, get(){ return IH.get.call(this); },
    set(h){ if (this.isConnected && (this === view || view.contains(this))) morphHTML(this, h); else IH.set.call(this, h); } });
  try { return fn(); } finally { Object.defineProperty(Element.prototype, "innerHTML", IH); }
}
const lazyFail = e => { console.warn("lazy", e); toast("Couldn't load that. Check your connection and try again.", 3500); };
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const DAYS = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const SPOTS = ["","Barricade","Pit","Floor","GA back","Balcony","Seated","Lawn","Bar"];
const MAX_BYTES = 20 * 1024 * 1024;
const todayISO = (() => { const d = new Date(); return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); })();

const SKULL_D = "M12 2C6.9 2 3 5.7 3 10.5c0 2.6 1.2 4.6 3 5.9V19a1 1 0 0 0 1 1h1.5v-2h1.5v2h4v-2h1.5v2H17a1 1 0 0 0 1-1v-2.6c1.8-1.3 3-3.3 3-5.9C21 5.7 17.1 2 12 2Zm-3.5 7.5a2 2 0 1 1 0 4 2 2 0 0 1 0-4Zm7 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4ZM12 13.6l1.2 2.2h-2.4L12 13.6Z";
const SKULL = (on) => SKULLC(on?'var(--bone)':'var(--iron)');
const SKULLC = (fill) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="${fill}" d="${SKULL_D}"/></svg>`;
// Skull i of 5 for a rating that can land on halves: full, left half, or empty.
const SKULLV = (rating, i) => rating >= i ? SKULL(true) : rating >= i - 0.5
  ? `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="var(--iron)" d="${SKULL_D}"/><path fill="var(--bone)" style="clip-path:inset(0 50% 0 0)" d="${SKULL_D}"/></svg>` : SKULL(false);
const fmtRating = r => (Math.round(r * 2) / 2).toString();
// Tap a step: full, tap it again for a half, again to clear.
const stepRating = (cur, i) => cur === i ? i - 0.5 : cur === i - 0.5 ? 0 : i;

let S = { shows: [], loaded: false, slow: false, error: "", tab: "home", filter: "all", q: "",
  open: null, canWrite: true, year: "all", listYear: "", sort: (()=>{ try { const v = localStorage.getItem("pitlog.sort"); return ["newest","oldest","rating","venue","band"].includes(v) ? v : "newest"; } catch(_) { return "newest"; } })(), vault: { by: "band", sel: null, type: "all", q: "" },
  cal: { y: new Date().getFullYear(), m: new Date().getMonth() }, statView: (() => { try { return localStorage.getItem("pitlog.statView") || "overview"; } catch (_) { return "overview"; } })() };
let db = null, assets = null;
let ME = null, PROFILE = null;
// Shows tab: list or calendar view (remembered on this device)
const showViewPref = (() => { try { return localStorage.getItem("pitlog.showView") === "cal" ? "cal" : "list"; } catch (_) { return "list"; } })();
const viewSwitch = () => `<div class="seg vswitch" role="group" aria-label="View">${[["list","List"],["wall","Wall"],["cal","Calendar"]].map(([v,l]) => `<button data-sview="${v}" aria-pressed="${v === "cal" ? S.showView === "cal" : S.showView !== "cal" && (v === "wall") === (S.lview === "wall")}">${l}</button>`).join("")}</div>`;
const crewPref = (() => { try { return localStorage.getItem("pitlog.crewOn") === "1"; } catch (_) { return false; } })();
S.crewOn = crewPref;
S.showView = showViewPref;
const FR = {}; // friend uid -> { uid, name, handle, photo, shows, err, unsub }
let REQ = { in: [], out: [] };

// Dates are parsed constantly while drawing lists, so each distinct date string is parsed once.
// (Every caller still gets its own Date object, so changing it can't affect anyone else.)
const PARSED = new Map();
const parse = (iso) => { const k = iso || ""; let p = PARSED.get(k);
  if (!p) { const [y,m,d] = k.split("-").map(Number); p = { y, m, d, t: new Date(y, (m||1)-1, d||1).getTime() }; if (PARSED.size > 6000) PARSED.clear(); PARSED.set(k, p); }
  return { y: p.y, m: p.m, d: p.d, dt: new Date(p.t) }; };
const fmtDate = iso => { const p = parse(iso); return p.y ? `${MONTHS[p.m-1]} ${p.d}, ${p.y}` : ""; };
const isUpcoming = s => (s.date||"") > todayISO;
const lineup = s => Array.isArray(s.lineup) ? s.lineup.filter(Boolean) : [];
// Co-headliner: band #2 shares top billing ("A & B"); support starts at band #3.
const isCoHead = s => !!(s && s.coHead) && lineup(s).length > 1;
/* Festivals: one entry (date to endDate, or a one-day festival) with the whole bill. Only the bands you mark as seen
   (watched) count toward stats, and a past festival counts toward nothing until you've marked them. */
const isFest = s => !!(s && (s.fest || (s.endDate && s.endDate > s.date)));
const festPending = s => isFest(s) && !isUpcoming(s) && !(s.watched || []).length;
// Every band once, however often (or in whatever spelling) it's on the bill: one night is one time seen.
const billOf = s => { const lu = lineup(s); if (lu.length < 2) return lu; const k = lu.map(bandKey); return new Set(k).size === lu.length ? lu : lu.filter((b, i) => k.indexOf(k[i]) === i); };
const counted = s => { const lu = billOf(s); if (!isFest(s)) return lu; const w = new Set((s.watched || []).map(normBand)); return lu.filter(b => w.has(normBand(b))); };
/* What every total goes by. A show counts once its night is over (for a festival: its last day), so tonight's is still to come.
   A cancelled night is in neither. onceStarted is for things you do on the night itself, like rating it. */
const countsAsShow = s => !upOrToday(s) && !festPending(s) && !s.cancelled;
const toCome = s => upOrToday(s) && !s.cancelled;
const onceStarted = s => !isUpcoming(s) && !festPending(s) && !s.cancelled;
// "62 seen, 3 coming up", for a list that holds both.
const seenText = list => { const n = list.filter(countsAsShow).length, up = list.filter(toCome).length; return [n || !up ? `${n.toLocaleString()} seen` : "", up ? `${up} coming up` : ""].filter(Boolean).join(", "); };
const headline = s => { if (isFest(s) && s.festName) return s.festName; const lu = lineup(s); return isCoHead(s) ? lu[0] + " & " + lu[1] : (lu[0] || ""); };
const support = s => isFest(s) && s.festName ? (counted(s).length ? counted(s) : lineup(s)).slice(0, 6) : lineup(s).slice(isCoHead(s) ? 2 : 1);
const crew = s => Array.isArray(s.wentWith) ? s.wentWith.filter(Boolean) : [];
// A show your Crew Family added to your log that you haven't said you went to yet.
const familyPending = s => !!(s && s.addedBy && ME && s.addedBy !== ME.uid && !s.familyOk && FR[s.addedBy] && FR[s.addedBy].family);
/* Leaving Crew Family takes the shows out that you never answered and did nothing with; the rest stays. The server does it
   (functions/family.js), going by this same list of what a copy can hold without your doing. This is for telling you first. */
const NOT_YOURS = ["id", "date", "endDate", "lineup", "venue", "city", "tour", "tourAuto", "unsure", "coHead", "linkId", "syncedAt", "poster", "posterOffers", "addedAt", "addedBy", "familySynced", "miles", "songs", "setlistUrl", "setlistAuto", "cancelled"];
const familyUntouched = s => Object.entries(s).every(([k, v]) => v == null || v === "" || v === 0 || v === false || (typeof v === "object" && !Object.keys(v).length) || (NOT_YOURS.includes(k)
  && !(k === "poster" && String(v.path || "").startsWith(`users/${ME.uid}/`)) && !(k === "cancelled" && v.src === "me")));
const familyLeaving = uid => { const top = JSON.stringify(TOP5.mine), yes = new Set([...(PROFILE.tagYes || []), ...(PROFILE.mediaYes || [])]), src = (FR[uid] && FR[uid].raw) || [], others = friendList().filter(f => f.family && f.uid !== uid);
  return S.shows.filter(s => s.addedBy === uid && familyPending(s) && familyUntouched(s) && !WEAR.pins.includes(s.id) && !top.includes(JSON.stringify(s.id)) && !src.some(x => x.linkId === s.linkId && yes.has(uid + "|" + x.id))
    && !(s.linkId && others.some(f => (f.raw || []).some(x => x.linkId === s.linkId && (!x.addedBy || x.addedBy === f.uid))))).length; };
// A Crew Family copy you haven't answered but did something with (liked it, commented on it): yours, so it stays when they leave.
function touchMine(key){ const [who, id] = String(key).split("__"), s = ME && who === ME.uid && S.shows.find(x => x.id === id); if (s && familyPending(s) && !s.ownEdit) updateDoc(myShow(id), { ownEdit: Date.now() }).catch(() => {}); }
/* Saves a change to one of your shows. If it's a Crew Family copy that was taken out meanwhile (they left while you had no signal), what
   you just did makes it yours: it goes back in, with your change. */
async function saveMine(id, patch){
  const had = S.shows.find(x => x.id === id), was = had && had.addedBy && had.addedBy !== ME.uid ? { ...had } : null;
  try { await updateDoc(myShow(id), patch); }
  catch (e) { if (!was || !e || e.code !== "not-found") throw e; delete was.id; await setDoc(myShow(id), { ...was, ...patch }); }
}
// The line under a button that ends Crew Family with someone.
function leaveNote(uid){
  const n = familyLeaving(uid), h = esc(FR[uid] ? crewLabel(FR[uid]) : "them");
  return `<div class="ro famwhat">${n ? `<b>${n} show${n > 1 ? "s" : ""}</b> from ${h}'s log that you never answered go${n > 1 ? "" : "es"} out of yours. Shows you kept, rated or added anything to stay. Their log works the same way. <button class="linkbtn" data-famreview="${esc(uid)}">Go through them first</button>`
    : `Every show in your log stays. Shows of yours that ${h} never answered go out of theirs.`}</div>`;
}
async function familyAnswer(id, went){
  const s = S.shows.find(x => x.id === id); if (!s) return;
  try {
    if (went) await saveMine(id, { familyOk: true });
    else { await deleteDoc(myShow(id)); if (S.open === id) closeSheet(); }
    toast(went ? "Kept in your log" : "Removed from your log (theirs is untouched)");
  } catch (e) { handleWriteErr(e); }
}
function familyReview(uid){
  const list = S.shows.filter(s => familyPending(s) && (!uid || s.addedBy === uid)).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  if (!list.length) { $("#modalRoot").innerHTML = ""; return; }
  $("#modalRoot").innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Are these yours too?"><div class="mbox famrev">
    <h3>Are these yours too?</h3><div class="ro">These came from your Crew Family's log. Keep the shows you went to or are going to. "Not mine" removes it from your log only; theirs stays.</div>
    <div class="famlist">${list.slice(0, 60).map(x => `<div class="famrow"><div><b>${esc(headline(x))}</b><div class="ro">${esc(fmtDate(x.date))}${x.venue ? " · " + esc(x.venue) : ""}</div></div>
      <span class="tagrow"><button class="btn sm red" data-fy="${esc(x.id)}">Yes</button><button class="btn sm" data-fn="${esc(x.id)}">Not mine</button></span></div>`).join("")}</div>
    <div class="mbtns"><button class="btn ghost" data-mclose>Later</button><button class="btn red" data-fyall>Yes to all ${list.length}</button></div></div></div>`;
  const root = $("#modalRoot"), done = new Set(), left = () => list.filter(x => { const s = S.shows.find(y => y.id === x.id); return s && familyPending(s) && !done.has(x.id); }); // still waiting for an answer
  root.onclick = async e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.hasAttribute("data-mclose")) { root.innerHTML = ""; root.onclick = null; return; }
    if (b.dataset.fy || b.dataset.fn) { done.add(b.dataset.fy || b.dataset.fn); b.closest(".famrow").remove(); await familyAnswer(b.dataset.fy || b.dataset.fn, !!b.dataset.fy); const all = root.querySelector("[data-fyall]"); if (all) all.textContent = `Yes to all ${left().length}`; if (!root.querySelector(".famrow")) { root.innerHTML = ""; root.onclick = null; } return; }
    if (b.hasAttribute("data-fyall")) { b.disabled = true; const ids = left().map(x => x.id); let kept = 0, bad = null;
      for (let i = 0; i < ids.length; i += 400) { const bt = writeBatch(fdb); ids.slice(i, i + 400).forEach(id => bt.update(myShow(id), { familyOk: true }));
        try { await bt.commit(); kept += Math.min(400, ids.length - i); } catch (_) { for (const id of ids.slice(i, i + 400)) try { await saveMine(id, { familyOk: true }); kept++; } catch (err) { bad = err; } } } // one that's gone doesn't hold up the rest
      root.innerHTML = ""; root.onclick = null; if (bad) handleWriteErr(bad); else toast(`Kept ${kept} show${kept === 1 ? "" : "s"}`); }
  };
}
// Who you went with, for Stats (Crew Family on a linked show counts unless they removed it as "not mine"): names typed in "Went with" (matched to crew members whatever the spelling:
// first name, full name or @handle), crew you tagged, and Crew Family on linked shows that are still in
// their log too. Each person counts once per show.
function companions(s){
  const out = new Map(), fl = friendList();
  const add = (key, label) => { if (!out.has(key)) out.set(key, label); };
  const asFriend = f => add("u:" + f.uid, crewLabel(f));
  const no = tagsOf(s).filter(t => tagDeclined(s, t.uid, ME.uid)), noNames = new Set(no.map(t => String(t.name).trim().toLowerCase())), noUids = new Set(no.map(t => t.uid));
  for (const n of crew(s)) { if (noNames.has(n.trim().toLowerCase())) continue; const f = fl.find(x => nameMatches(x, n)); if (f) { if (!noUids.has(f.uid)) asFriend(f); } else add("n:" + n.trim().toLowerCase(), n.trim()); }
  for (const t of tagsOf(s)) { if (noUids.has(t.uid)) continue; const f = fl.find(x => x.uid === t.uid); if (f) asFriend(f); else add("n:" + String(t.name).trim().toLowerCase(), t.name); }
  // Crew Family: they added it to your log, or their copy is in their log and they've said they went.
  if (s.linkId) for (const f of fl) if (f.family) {
    if (s.addedBy === f.uid) { asFriend(f); continue; }
    const p = (f.raw || f.shows || []).find(x => x.linkId === s.linkId);
    if (p) asFriend(f); // in both logs: counts until they say "Not mine" (which removes their copy)
  }
  return [...out.values()];
}
// Crew tags: names in "Went with" linked to a friend's account. Stored on the show as
// tagged: [{name, uid}] plus taggedUids: [uid] so friends can tell they were tagged.
const tagsOf = s => Array.isArray(s && s.tagged) ? s.tagged.filter(t => t && t.uid && t.name) : [];
const tagFor = (s, name) => tagsOf(s).find(t => String(t.name).toLowerCase() === String(name).toLowerCase());
const firstName = f => String((f && (f.name || f.handle)) || "").trim().split(/\s+/)[0];
const initialName = n => { const p = String(n || "").trim().split(/\s+/).filter(Boolean); return p.length > 1 ? `${p[0]} ${p[p.length - 1][0].toUpperCase()}.` : (p[0] || ""); };
/* How people are named (Build 182). Inside your crew: the name exactly as they typed it in their profile, plus @username when two
   crew members have the same one, or just @username with no name on their profile. Someone who had picked "username" keeps it
   until they've been told (nameNote). Tags still store the short name typed on the show; only what's shown goes by this.
   Outside someone's crew (share images, public copies, people you're not connected to): what they picked under
   Edit profile, "First L." or @username. */
const namedToCrew = f => !!(f && firstWordOf(f.name)) && !(f.tagShow === "handle" && !f.nameNote);
const firstWordOf = n => String(n || "").trim().split(/\s+/)[0] || "";
function crewLabel(f){
  const h = f.handle ? "@" + f.handle : ""; if (!namedToCrew(f)) return h || firstWordOf(f.name);
  const name = String(f.name).trim(), key = n => String(n).trim().replace(/\s+/g, " ").toLowerCase();
  return h && friendList().some(x => x.uid !== f.uid && namedToCrew(x) && key(x.name) === key(name)) ? `${name} (${h})` : name;
}
const outsideName = p => (p.tagShow === "handle" && p.handle ? "@" + p.handle : initialName(p.name) || (p.handle ? "@" + p.handle : ""));
// Someone outside your crew: their public card, read once. "…" while it loads, so a typed name never flashes first.
function cardLabel(uid, fallback){
  if (!uid || String(fallback || "")[0] === "@") return fallback || "";
  const q = person(uid, "", "", ""); return q.loading ? "…" : q.name || (q.handle ? "@" + q.handle : "") || fallback || "";
}
function personLabel(uid, fallback){
  if (ME && uid === ME.uid) return "You"; const f = FR[uid];
  return f ? crewLabel(f) || fallback || "" : cardLabel(uid, fallback);
}
function outsideLabel(uid, fallback){
  const p = ME && uid === ME.uid ? PROFILE : FR[uid]; return p ? outsideName(p) || fallback || "" : cardLabel(uid, fallback);
}
const handleLabel = h => { const f = friendList().find(x => x.handle === h); return f ? crewLabel(f) : "@" + h; };
// Someone said "Not me" to being tagged in photos/videos on this show (owner = whose show).
const mediaDeclined = (uid, owner, showId) => { const pr = ME && uid === ME.uid ? PROFILE : FR[uid]; return !!(pr && Array.isArray(pr.mediaNo) && pr.mediaNo.includes(owner + "|" + showId)); };
// Someone said "Not me" to a tag on this show (owner = whose log the show is in).
// Did a tagged crew member say yes? (Their copy of the night tags you back, or they confirmed without adding it.)
const tagConfirmedBy = (s, uid) => { const f = FR[uid]; if (!f) return true; if ((f.tagYes || []).includes(ME.uid + "|" + s.id)) return true;
  return (f.shows || []).some(x => x.date === s.date && sameShow(x, s) && Array.isArray(x.taggedUids) && x.taggedUids.includes(ME.uid)); };
const tagDeclined = (s, uid, owner) => { const pr = ME && uid === ME.uid ? PROFILE : FR[uid]; return !!(pr && Array.isArray(pr.tagNo) && pr.tagNo.includes(owner + "|" + s.id)); };
function nameMatches(f, name){
  const n = String(name || "").trim().toLowerCase().replace(/^@/, ""); if (!n || !f) return false;
  const full = String(f.name || "").trim().toLowerCase();
  return n === full || n === full.split(/\s+/)[0] || n === String(f.handle || "").toLowerCase();
}
const sorted = () => [...S.shows].sort((a,b) => (a.date||"").localeCompare(b.date||""));
const inYear = s => S.year === "all" || parse(s.date).y === Number(S.year);
const years = () => [...new Set([new Date().getFullYear(), ...S.shows.map(s=>parse(s.date).y).filter(Boolean)])].sort((a,b)=>b-a);
// Compact year menu (Stats): one small control instead of a row of buttons.
const yearPick = () => `<label class="yearpick"><select data-yearsel aria-label="Year"><option value="all"${S.year === "all" ? " selected" : ""}>All years</option>${years().map(y => `<option value="${y}"${String(S.year) === String(y) ? " selected" : ""}>${y}</option>`).join("")}</select></label>`;
document.addEventListener("change", e => { if (e.target.matches && e.target.matches("select[data-yearsel]")) { S.year = e.target.value; renderTab(); } });
const yearSeg = () => `<div class="seg" role="group" aria-label="Year"><button data-year="all" aria-pressed="${S.year==="all"}">All years</button>${years().map(y=>`<button data-year="${y}" aria-pressed="${String(S.year)===String(y)}">${y}</button>`).join("")}</div>`;
// The Shows list has its own year. It starts on this year (or the latest year with shows, if none yet this year).
// Fewer than 5 years with shows: a row of year chips. 5 or more: ‹ 2010 › with a drop-down of every year you have.
// "One list, all years" (a Filter setting) drops the year filter for a single list with a break at each year.
// Only years with shows are offered, in the chips, the drop-down and the arrows.
const listYears = () => [...new Set(S.shows.map(s => parse(s.date).y).filter(Boolean))].sort((a, b) => b - a);
const yearScroll = () => MY().yearScroll === "on";
const defListYear = () => { const ys = listYears(), now = new Date().getFullYear(); return String(!ys.length || ys.includes(now) ? now : ys[0]); };
const inListYear = s => yearScroll() || S.listYear === "all" || parse(s.date).y === Number(S.listYear);
// Under the year: what the number next to it is made of. Only when it isn't simply nights you've been to.
function yearSum(){
  if (!S.loaded) return ""; const list = S.shows.filter(inListYear), up = list.filter(toCome).length, off = list.filter(s => s.cancelled).length, fest = list.filter(s => !s.cancelled && !upOrToday(s) && festPending(s)).length;
  return up || off || fest ? `<div class="ro yearsum">${[seenText(list), off ? `${off} called off` : "", fest ? `${fest} festival${fest > 1 ? "s" : ""} to tick` : ""].filter(Boolean).join(", ")}</div>` : "";
}
function yearBar(){
  if (yearScroll()) return "";
  const yrs = listYears(), n = y => S.shows.filter(s => y === "all" || parse(s.date).y === y).length, cur = S.listYear;
  if (cur !== "all" && !yrs.includes(Number(cur))) yrs.unshift(Number(cur)); // the default year, before it has shows
  if (listYears().length < 5)
    return `<div class="yearbar" role="group" aria-label="Year">${yrs.map(y => `<button data-lyear="${y}" aria-pressed="${String(cur) === String(y)}">${y}<span class="yn">${n(y)}</span></button>`).join("")}<button data-lyear="all" aria-pressed="${cur === "all"}">All<span class="yn">${S.shows.length}</span></button></div>`;
  const real = listYears(), i = real.indexOf(Number(cur)), older = cur === "all" ? real[0] : real[i + 1], newer = cur === "all" ? null : i > 0 ? real[i - 1] : null;
  const dec = {}; for (const y of real) (dec[Math.floor(y / 10) * 10] = dec[Math.floor(y / 10) * 10] || []).push(y);
  return `<div class="ystep" role="group" aria-label="Year">
    <button class="ysa" data-lyear="${older || ""}" ${older ? "" : "disabled"} aria-label="${older ? "Previous year with shows, " + older : "No earlier years"}"><i class="ic">‹</i></button>
    <button class="ysy${cur === "all" ? "" : " on"}" data-ypick aria-expanded="${!!S.ypick}" aria-haspopup="true">${cur === "all" ? "All years" : esc(cur)}<span class="yn">${cur === "all" ? S.shows.length : n(Number(cur))} show${(cur === "all" ? S.shows.length : n(Number(cur))) === 1 ? "" : "s"}</span><i class="ic">▾</i></button>
    <button class="ysa" data-lyear="${newer || ""}" ${newer ? "" : "disabled"} aria-label="${newer ? "Next year with shows, " + newer : "No later years"}"><i class="ic">›</i></button>
    <button class="ysall" data-lyear="all" aria-pressed="${cur === "all"}">All<span class="yn">${S.shows.length}</span></button></div>
  ${S.ypick ? `<div class="ydrop" role="dialog" aria-label="Pick a year">${Object.keys(dec).sort((a, b) => b - a).map(d => `<div class="lbl">${d}s</div><div class="ygrid">${dec[d].map(y => `<button data-lyear="${y}" aria-pressed="${String(cur) === String(y)}">${y}<span class="yn">${n(y)}</span></button>`).join("")}</div>`).join("")}</div>` : ""}`;
}
const norm = x => typeof x === "string" ? { id: x, url: x, type: "image", bands: [] } : { type: "image", bands: [], ...x, id: x.url || x.id };
const pid = p => p ? (p.url || p) : null;
const items = (s, kind) => (Array.isArray(s?.[kind]) ? s[kind] : []).filter(Boolean).map(norm);
const src = u => u || "";

// Undo toasts: the change happens right away; the cleanup that can't be taken back (deleting files) waits
// until the toast goes away. Undo puts everything back.
const UNDO = { cur: null };
function toastUndo(msg, undo, commit, ms){
  flushUndo();
  const r = $("#toastRoot"); clearTimeout(toast.t);
  r.innerHTML = `<div class="toast undo" role="status"><span>${esc(msg)}</span><button type="button" data-undo>Undo</button></div>`;
  const job = { done: false };
  const fin = async undone => { if (job.done) return; job.done = true; clearTimeout(job.t); if (UNDO.cur === job) UNDO.cur = null; if (r.querySelector(".toast.undo")) r.innerHTML = "";
    try { if (undone) await undo(); else if (commit) await commit(); } catch (e) { console.warn("undo", e); if (undone) toast("Couldn't undo that. Check your connection."); } };
  job.fin = fin; job.t = setTimeout(() => fin(false), ms || 7000); UNDO.cur = job;
  r.querySelector("[data-undo]").onclick = ev => { ev.stopPropagation(); fin(true); };
}
function flushUndo(){ if (UNDO.cur) UNDO.cur.fin(false); }
window.addEventListener("pagehide", flushUndo);
function toast(msg, ms){ if (UNDO.cur) flushUndo(); const r = $("#toastRoot"); r.innerHTML = `<div class="toast" role="status">${esc(msg)}</div>`; clearTimeout(toast.t); toast.t = setTimeout(()=> r.innerHTML="", ms || 2400); }

let FIRSTS = null;
function firstSightings(){
  if (FIRSTS && FIRSTS.src === S.shows) return FIRSTS.out;
  const seen = new Set(), firsts = {};
  for (const s of sorted()) { if (!countsAsShow(s)) continue; const f = []; for (const b of counted(s)) { const k = b.toLowerCase(); if (!seen.has(k)) { seen.add(k); f.push(b); } } firsts[s.id] = f; }
  FIRSTS = { src: S.shows, out: firsts };
  return firsts;
}

function tile(it, opts){
  const tag = opts.tag ? `<span class="tag">${esc(opts.tag)}</span>` : "";
  const kind = opts.kind ? `<span class="kind">${esc(opts.kind)}</span>` : "";
  if (it.type === "video") return `<button class="mt vid" data-lbi="${opts.i}" aria-label="Play video">${it.thumb ? `<img src="${esc(src(it.thumb))}" alt="" loading="lazy"${it.rot ? ` style="transform:rotate(${Number(it.rot)}deg)"` : ""}>` : `<video src="${src(it.id)}#t=0.5" preload="metadata" muted playsinline${it.rot ? ` style="transform:rotate(${Number(it.rot)}deg)"` : ""}></video>`}${it.dur ? `<span class="vdur">${Math.floor(it.dur / 60)}:${String(it.dur % 60).padStart(2, "0")}</span>` : ""}${kind}${tag}</button>`;
  return `<button class="mt" data-lbi="${opts.i}" aria-label="View image"><img src="${src(it.thumb || it.id)}" alt="" loading="lazy" decoding="async"${it.thumb ? ` onerror="this.onerror=null;this.src='${esc(src(it.id))}'"` : ""}>${kind}${tag}</button>`;
}

const openNext = id => { if (showsToday().some(x => x.id === id)) { S.showDayId = id; S.tab = "showday"; renderTab(); window.scrollTo(0, 0); } else openSheet(id); };
document.addEventListener("click", e => { const n = e.target.closest && e.target.closest("#next"); if (n && n.dataset.nextid && S.shows.some(x => x.id === n.dataset.nextid)) openNext(n.dataset.nextid); });
document.addEventListener("keydown", e => { if ((e.key === "Enter" || e.key === " ") && e.target.id === "next" && e.target.dataset.nextid) { e.preventDefault(); openNext(e.target.dataset.nextid); } });
function renderNext(){
  const ys = S.shows.map(s=>parse(s.date).y).filter(Boolean);
  if (ys.length) $("#yearLabel").textContent = `EST. ${Math.min(...ys)} · ${S.shows.filter(countsAsShow).length} SHOWS DEEP`;
  const el = $("#next");
  const nx = sorted().find(s => !s.cancelled && (isUpcoming(s) || s.date === todayISO));
  if (!nx || nx.date === todayISO) { el.hidden = true; return; } // tonight has its own card on Home
  const days = daysTo(nx.date);
  el.hidden = false; el.dataset.nextid = nx.id; el.setAttribute("role", "button"); el.tabIndex = 0; el.setAttribute("aria-label", "Open your next show");
  el.innerHTML = `<div class="cd num">${days}</div>
    <div><div class="lbl">${days === 1 ? "Day until next show" : "Days until next show"}</div>
    <div class="who">${esc(headline(nx))}</div>
    <div class="where">${esc([dayDate(nx.date), [nx.venue, String(nx.city || "").split(",")[0]].filter(Boolean).join(", ") || "Venue TBD"].join(" · "))}${nx.unsure ? " · not locked in" : ""}</div></div>${hic("fwd", 20, 2)}`;
}


/* ---------- Wide screens ----------
   Layout is mostly CSS (styles.css "Wider screens"). A few screens also change shape in code (Crew shows the list and a
   profile side by side), so redraw when the window crosses the desktop width. */
const DESK = window.matchMedia ? matchMedia("(min-width: 1200px)") : { matches: false };
const isDesk = () => DESK.matches;
try { DESK.addEventListener("change", () => { if (typeof renderTab === "function" && S && S.tab) renderTab(); }); } catch (_) {}
/* ---------- Shows tab ---------- */
const festChip = s => isFest(s) ? `<span class="chip">Festival${multiDay(s) ? ` · ${daysBetweenIso(s.date, s.endDate) + 1} days` : ""}</span>` : "";
function ticket(s, firsts, opts){
  opts = opts || {};
  const p = parse(s.date), up = isUpcoming(s), lu = lineup(s);
  const sup = support(s), firstsHere = (firsts[s.id]||[]), rating = Number(s.rating)||0;
  const media = [...items(s,"photos"), ...items(s,"merch")];
  const vids = media.filter(m=>m.type==="video").length;
  const ci = coverInfo(s), cov = ci.u, npics = media.filter(m => m.type !== "video").length;
  const thumbs = cov ? [] : [pid(s.poster), ...media.filter(m=>m.type!=="video").map(m=>m.thumb || m.id)].filter(Boolean).slice(0,5);
  const stub = cov
    ? `<div class="stub cov${ci.logo ? " lgc" + picCls(ci) : ""}">${ci.logo && ci.tone !== "own" ? "" : `<img class="cbg" src="${esc(cov)}" alt="" aria-hidden="true" loading="lazy">`}<img class="cimg" src="${esc(cov)}" alt="" loading="lazy" onerror="this.parentNode.classList.add('noimg')"><div class="cdate"><span class="mo">${MONTHS[(p.m||1)-1].toUpperCase()}</span><span class="dd num">${p.d||"?"}</span><span class="dw">${DAYS[p.dt.getDay()]}</span></div>${npics ? `<span class="ccount">${npics} photo${npics > 1 ? "s" : ""}</span>` : ""}</div>`
    : `<div class="stub"><div class="mo">${MONTHS[(p.m||1)-1].toUpperCase()}</div><div class="dd num">${p.d||"?"}</div><div class="dw">${DAYS[p.dt.getDay()]}</div></div>`;
  return `<button class="ticket ${up?'upcoming':''}${cov ? " hascov" : ""}${opts.friend && S.tab!=="crew" && opts.friend !== ME.uid ? " crewt" : ""}" ${opts.friend ? `data-fopen="${esc(opts.friend)}|${esc(s.id)}"` : `data-open="${esc(s.id)}"`} aria-label="Open ${esc(lu[0]||'show')}">
    ${stub}
    <div class="tbody">
      <div class="head">${esc(headline(s)||"Untitled show")}</div>
      ${sup.length ? `<div class="sup"><b>w/</b> ${esc(sup.join(" · "))}</div>` : ""}
      ${s.tour ? `<div class="ttour">${esc(s.tour)}</div>` : ""}
      <div class="venue">${esc([s.venue, s.city].filter(Boolean).join(" — ") || "Venue unknown")}</div>
      <div class="chips">
        ${s.cancelled ? `<span class="chip off">${offWord(s.cancelled)}</span>` : upOrToday(s) ? `<span class="chip up">${aheadWord(s)}</span>` : ""}${(x => x && x.n > 0 ? `<span class="chip tixx">${extraText(x.n)}</span>` : "")(extraOf(s))}${isFest(s) ? `${festChip(s)}${up ? "" : festPending(s) ? (opts.friend ? "" : `<span class="chip up">Tick who you saw</span>`) : `<span class="chip">Saw ${counted(s).length} of ${billOf(s).length}</span>`}` : ""}${familyPending(s) ? `<span class="chip unsure">Yours too?</span>` : ""}
        ${s.unsure ? `<span class="chip unsure">Unconfirmed</span>` : ""}
        ${!up && rating ? `<span class="skulls" aria-label="${fmtRating(rating)} of 5">${[1,2,3,4,5].map(i=>SKULLV(rating, i)).join("")}</span>` : ""}
        ${crew(s).map(c=>{ const tg = tagFor(s, c); const h = tg && FR[tg.uid] ? FR[tg.uid].handle : ""; return `<span class="chip crew${tg?" tg":""}"${h?` title="@${esc(h)}"`:""}>${esc(tg ? personLabel(tg.uid, c) : c)}</span>`; }).join("")}
        ${firstsHere.length && firstsHere.length < lu.length ? `<span class="chip first">${firstsHere.length} new band${firstsHere.length>1?"s":""}</span>` : ""}
        ${s.spot ? `<span class="chip">${esc(s.spot)}</span>` : ""}
        ${togetherChips(s, opts)}
        ${vids ? `<span class="chip vid">${vids} video${vids>1?"s":""}</span>` : ""}
        ${!opts.friend && posterOffersOf(s).length ? `<span class="chip poav">Poster available</span>` : ""}
      </div>
      ${thumbs.length ? `<div class="thumbs">${thumbs.map(id=>`<img src="${src(id)}" alt="" loading="lazy" onerror="this.remove()">`).join("")}</div>` : ""}
    </div>
  </button>`;
}

function statusBlock(){
  let html = S.error ? `<div class="note">${esc(S.error)}</div>` : "";
  if (!S.loaded) html += S.slow ? `<div class="empty"><h3>Still loading…</h3><div>The log can't be reached yet. Check your connection.${DB_SAFE ? " If you're on a work or school network, it may be blocking Pit Log; try your phone's data." : " Close any other Pit Log tabs or app windows, then reload."}</div></div>` : skel("tickets");
  return html;
}
/* Grey outlines of the page while data loads (instead of "Loading…"). */
function skel(kind, n = 3){
  const line = (w, h = 12) => `<span class="sk" style="width:${w};height:${h}px"></span>`;
  const ticket = () => `<div class="skcard skticket"><span class="sk skdate"></span><div class="skcol">${line("55%", 20)}${line("35%")}${line("70%")}</div></div>`;
  const tour = () => `<div class="skcard"><div class="skcol">${line("50%", 20)}${line("70%")}${line("40%")}<div class="skrow">${line("30%", 22)}${line("26%", 22)}</div></div></div>`;
  const kpis = `<div class="skkpis">${[1, 2, 3, 4].map(() => `<span class="sk" style="height:64px"></span>`).join("")}</div>`;
  const body = kind === "tours" ? Array.from({ length: n }, tour).join("") : kind === "home" ? kpis + Array.from({ length: n }, ticket).join("") : Array.from({ length: n }, ticket).join("");
  return `<div class="skel" aria-busy="true" aria-label="Loading">${body}</div>`;
}

const SORTS = { newest: "Newest first", oldest: "Oldest first", rating: "Top rated", venue: "Venue A–Z", band: "Band A–Z" };
const sortKey = s => String(s||"").replace(/^the\s+/i, "").toLowerCase();
function sortShows(list){
  const byDateDesc = (a,b) => (b.date||"").localeCompare(a.date||"");
  const k = S.sort;
  if (k === "oldest") return list.sort((a,b) => (a.date||"").localeCompare(b.date||""));
  if (k === "rating") { const ahead = s => isUpcoming(s) || (upOrToday(s) && !Number(s.rating)); return list.sort((a,b) => (ahead(a) - ahead(b)) || ((Number(b.rating)||0) - (Number(a.rating)||0)) || byDateDesc(a,b)); }
  if (k === "venue") return list.sort((a,b) => (!a.venue - !b.venue) || sortKey(a.venue).localeCompare(sortKey(b.venue)) || byDateDesc(a,b));
  if (k === "band") return list.sort((a,b) => sortKey(lineup(a)[0]).localeCompare(sortKey(lineup(b)[0])) || byDateDesc(a,b));
  return list.sort(byDateDesc);
}
function groupOf(s){
  const k = S.sort, p = parse(s.date);
  if (k === "rating") { if (isUpcoming(s) || (upOrToday(s) && !Number(s.rating))) return ["Upcoming", ""]; const r = Number(s.rating)||0; return r ? [`${fmtRating(r)} skull${r>1?"s":""}`, ""] : ["Unrated", ""]; }
  if (k === "venue") return [s.venue || "Venue unknown", s.city || ""];
  if (k === "band") { const c = sortKey(lineup(s)[0]).charAt(0).toUpperCase(); return [/[A-Z]/.test(c) ? c : "#", ""]; }
  if (S.lview === "wall" && S.showView !== "cal") return upOrToday(s) ? ["Upcoming", ""] : [String(p.y||"Undated"), ""];
  return [MONTHS[(p.m||1)-1], String(p.y||"")];
}

/* Someone's shows under headings like the ones above: what's coming up first (soonest first; a show counts through its last
   day), then the past by month and year, newest first. Long logs draw 30, then more as you scroll near the end. key says
   which list it is, so another one starts at the top again. After drawing, call autoMore("[data-datemore]"). */
const byDate = shows => [shows.filter(upOrToday).sort((a, b) => a.date.localeCompare(b.date)), shows.filter(s => !upOrToday(s)).sort((a, b) => (b.date || "").localeCompare(a.date || ""))];
function dateList(up, past, row, key, upLabel = "Coming up"){
  if (S.moreKey !== key) { S.moreKey = key; S.moreN = 30; }
  const all = [...up, ...past]; let last = ""; if (!all.length) return "";
  return `<div class="list">${all.slice(0, S.moreN).map((s, i) => { const p = parse(s.date), g = i < up.length ? upLabel : p.y ? MONTHS[p.m - 1] : "No date", k = g + "|" + p.y, h = k === last ? "" : `<div class="month">${esc(g)} <span class="lbl" style="font-size:13px">${p.y || ""}</span></div>`; last = k; return h + row(s); }).join("")}</div>
    ${all.length > S.moreN ? `<button class="btn ghost dmore" data-datemore>Show more</button>` : ""}`;
}

function renderShows(){
  if (S.showView === "cal") return renderCal();
  if (!S.listYear) { if (!S.loaded) S.listYear = String(new Date().getFullYear()); else S.listYear = defListYear(); S.listYearAuto = !S.loaded; }
  else if (S.listYearAuto && S.loaded) { S.listYear = defListYear(); S.listYearAuto = false; }
  let list = [...S.shows, ...(S.crewOn ? crewOverlay() : [])].filter(inListYear);
  if (S.filter === "attended") list = list.filter(s => !upOrToday(s));
  if (S.filter === "upcoming") list = list.filter(upOrToday);
  const q = S.q.trim().toLowerCase();
  if (q) list = list.filter(s => [...lineup(s), s.venue, s.city, ...crew(s), s.tour, s.festName, s._f && FR[s._f] ? crewLabel(FR[s._f]) + " @" + FR[s._f].handle : ""].join(" ").toLowerCase().includes(q));
  sortShows(list);
  const firsts = firstSightings();
  // One search box + a Filter panel (folded away) instead of four rows of controls; what's on shows as chips.
  const active = [];
  if (S.filter !== "all") active.push([S.filter === "attended" ? "Attended" : "Upcoming", "data-filter", "all"]);
  if (S.crewOn) active.push(["Crew shows on", "data-crewtoggle", ""]);
  if (S.sort !== "newest") active.push([`Sort: ${SORTS[S.sort]}`, "data-sortreset", ""]);
  if (!yearScroll() && S.listYear !== defListYear()) active.push([S.listYear === "all" ? "All years" : S.listYear, "data-lyear", defListYear()]);
  const anyOn = active.length || S.q.trim();
  let html = `<div class="vrow">${viewSwitch()}</div>
  <div class="fbar"><input class="search" id="q" type="search" placeholder="Search band, venue, crew…" value="${esc(S.q)}" aria-label="Search shows">
    <button class="btn fbtn${S.fopen ? " on" : ""}" data-fpanel aria-expanded="${!!S.fopen}">Filter${active.length ? ` <b>${active.length}</b>` : ""}</button></div>
  ${S.fopen ? `<div class="fpanel">
    <div class="frow"><span class="lbl">Show</span><div class="seg" role="group" aria-label="Filter">${["all","attended","upcoming"].map(f=>`<button data-filter="${f}" aria-pressed="${S.filter===f}">${f}</button>`).join("")}</div></div>
    ${friendList().length ? `<div class="frow"><span class="lbl">Crew</span>${crewToggle()}</div>` : ""}
    <div class="frow"><span class="lbl">Sort</span><select id="sort" aria-label="Sort shows">${Object.entries(SORTS).map(([v,l])=>`<option value="${v}" ${S.sort===v?"selected":""}>${l}</option>`).join("")}</select></div>
    <label class="frow fcheck"><input type="checkbox" data-yearscroll ${yearScroll() ? "checked" : ""}> <span>One list, all years, with a break at each year</span></label>
    ${anyOn ? `<button class="btn ghost sm" data-fclear>Clear filters</button>` : ""}
  </div>` : ""}
  ${yearBar()}${yearSum()}
  ${top5Notice()}
  ${anyOn ? `<div class="tagrow fchips">${active.map(([l, a, v]) => `<button class="chip fchip" ${a}="${v}" aria-label="Remove filter ${esc(l)}">${esc(l)} ×</button>`).join("")}${active.length + (S.q.trim() ? 1 : 0) > 1 || (S.q.trim() && !active.length) ? `<button class="linkbtn fclear" data-fclear>Clear all</button>` : ""}</div>` : ""}` + statusBlock();
  const famN = S.shows.filter(familyPending).length;
  if (famN) html += `<button class="fambanner" data-famreview><b>${famN} show${famN > 1 ? "s" : ""} added from your Crew Family's log.</b> Are they yours too? Tap to review.</button>`;
  if (!S.loaded) {}
  else if (!S.shows.length) html += `<div class="empty bfempty"><h3>No shows logged yet</h3><div>Add one night with <b>+</b>, or catch up on years of shows in a few minutes.</div><div class="tagrow" style="justify-content:center"><button class="btn red" data-backfill>Add past shows fast</button><button class="btn" data-newshow>Add one show</button></div></div>`;
  else if (!list.length) html += S.listYear !== "all" && !q && S.filter === "all" ? `<div class="empty"><h3>No shows in ${esc(S.listYear)}</h3><div>Pick another year above, or <button class="linkbtn" data-lyear="all">show all years</button>.</div></div>`
    : `<div class="empty"><h3>Nothing matches</h3><div>Try another band, venue or name${S.listYear !== "all" ? `, or <button class="linkbtn" data-lyear="all">search all years</button>` : ""}.</div></div>`;
  else {
    const counts = {}; for (const s of list) { const g = groupOf(s).join("|"); counts[g] = (counts[g]||0) + 1; }
    // Long lists draw 30 cards first (quick on phones), then 60 more each time you scroll near the end.
    const lkey = [S.listYear, S.filter, S.sort, q, S.crewOn].join("|"); if (S.listKey !== lkey) { S.listKey = lkey; S.listN = 30; }
    const shown = list.slice(0, S.listN || 30);
    let lastKey = null, lastY = null; html += `<div class="list${S.lview === "wall" ? " wall" : ""}">`;
    const breaks = yearScroll() && (S.sort === "newest" || S.sort === "oldest"), perY = {}; if (breaks) for (const s of list) { const y = parse(s.date).y; (perY[y] = perY[y] || []).push(s); }
    for (const s of shown) {
      const [g, sub] = groupOf(s), key = g + "|" + sub;
      if (breaks && parse(s.date).y !== lastY) { lastY = parse(s.date).y; html += `<div class="yearbreak" id="yb-${lastY}"><b>${lastY}</b><span class="lbl">${seenText(perY[lastY])}</span></div>`; }
      if (key !== lastKey) { html += `<div class="month">${esc(g)} <span class="lbl" style="font-size:13px">${esc(sub)}${S.sort!=="newest"&&S.sort!=="oldest" ? `${sub?" · ":""}${counts[key]}` : ""}</span></div>`; lastKey = key; }
      html += S.lview === "wall" ? wallTile(s, s._f ? { friend: s._f } : null) : ticket(s, firsts, s._f ? { friend: s._f } : null);
    }
    html += `</div>`;
    if (list.length > shown.length) html += `<button class="btn ghost dmore" data-listmore>Show more (${list.length - shown.length} left)</button>`;
  }
  $("#view").innerHTML = html;
  autoMore("[data-listmore]");
  // Keep the picked year in view: the bar is redrawn on every change and would jump back to the first year.
  const yb = $("#view .yearbar"), on = yb && yb.querySelector('[aria-pressed="true"]');
  if (on) yb.scrollLeft = Math.max(0, on.offsetLeft - (yb.clientWidth - on.offsetWidth) / 2);
}

/* ---------- Vault tab ---------- */
// Every media entry, with the show it came from
function allMedia(){
  const out = [];
  for (const s of sorted()) {
    if (s.poster) out.push({ it: { id: pid(s.poster), url: pid(s.poster), path: s.poster.path, type: "image", bands: [] }, show: s, kind: "poster" });
    for (const k of ["photos","merch"]) for (const it of items(s,k)) out.push({ it, show: s, kind: k });
  }
  return out;
}
const kindLabel = (e) => e.kind === "poster" ? "Poster" : e.kind === "merch" ? "Merch" : e.it.type === "video" ? "Video" : "Photo";
const typeMatch = (e, t) => t === "all" || (t === "photos" && e.kind === "photos" && e.it.type !== "video") || (t === "videos" && e.it.type === "video") || (t === "merch" && e.kind === "merch") || (t === "posters" && e.kind === "poster");
const ieq = (a,b) => String(a||"").toLowerCase() === String(b||"").toLowerCase();

// Photos nobody tagged count toward the headliner, so band counts aren't stuck at 0.
const bandsOf = e => (e.it.bands && e.it.bands.length) ? e.it.bands : e.kind === "poster" ? [] : [lineup(e.show)[0]].filter(Boolean);
function vaultIndex(){
  const media = allMedia(), has = new Set(media.map(e => e.show)), shows = sorted().filter(s => countsAsShow(s) || has.has(s));
  const map = new Map();
  const bump = (name, field, extra) => { if (!name) return; const k = name.toLowerCase(); const r = map.get(k) || { name, shows: new Set(), media: 0, vids: 0 }; if (field === "show") r.shows.add(extra); else { r.media++; if (extra) r.vids++; } map.set(k, r); };
  if (S.vault.by === "band") {
    for (const s of shows) for (const b of countsAsShow(s) ? counted(s) : lineup(s)) bump(b, "show", s.id);
    for (const e of media) for (const b of bandsOf(e)) bump(b, "media", e.it.type==="video");
  } else {
    for (const s of shows) bump(s.venue, "show", s.id);
    for (const e of media) bump(e.show.venue, "media", e.it.type==="video");
  }
  return [...map.values()].sort((a,b)=> b.media - a.media || b.shows.size - a.shows.size || a.name.localeCompare(b.name));
}

let VIEW_LIST = []; // entries currently shown in the vault grid, for lightbox paging

function renderVault(){
  const V = S.vault;
  let html = `<div class="vault">${statusBlock()}`;
  if (!S.loaded) { $("#view").innerHTML = html + `</div>`; return; }
  if (!V.sel) {
    const rows = vaultIndex();
    const q = V.q.trim().toLowerCase();
    const totalMedia = allMedia().length, empties = rows.filter(r => !r.media).length;
    // Bands or venues with nothing in them stay out of the list unless you search or ask for them.
    const shown = q ? rows.filter(r=>r.name.toLowerCase().includes(q)) : V.all ? rows : rows.filter(r => r.media);
    html += `<div class="filters" style="margin:0">
      <div class="seg big" role="group" aria-label="Browse by">
        <button data-vby="band" aria-pressed="${V.by==="band"}">By band</button>
        <button data-vby="venue" aria-pressed="${V.by==="venue"}">By venue</button>
      </div>
      <input class="search" id="vq" type="search" placeholder="Find a ${V.by}…" value="${esc(V.q)}" aria-label="Find a ${V.by}">
      ${assets && S.shows.some(x => !isUpcoming(x)) ? `<label class="btn red vaddp">Add photos<input class="vh" type="file" id="ptsFiles" multiple accept="${ACCEPT_MEDIA}" aria-label="Add photos; they go to the show on the date they were taken"></label>` : ""}
    </div>
    ${totalMedia ? `<div class="ro">${totalMedia} item${totalMedia>1?"s":""} in the vault. ${V.by==="band" ? "Untagged photos count toward the headliner." : "Venue counts include everything from shows there."}</div>` : ""}`;
    if (!totalMedia && !q) { const last = sorted().filter(x => !isUpcoming(x)).pop();
      html += `<div class="empty vempty"><h3>Nothing in the vault yet</h3><div>Photos, videos, merch and tour posters you add to a show collect here by band and venue.</div>${last ? `<button class="btn red" data-vopen="${esc(last.id)}">Add photos to ${esc(headline(last))}</button>` : ""}</div>`; $("#view").innerHTML = html + `</div>`; return; }
    if (!shown.length) html += `<div class="empty"><h3>No ${V.by}s match</h3></div>`;
    else html += `<div class="idx">${shown.map(r=>`<button data-vsel="${esc(r.name)}" class="${r.media?'':'none'}">
        <span class="nm">${esc(r.name)}</span><span class="ct">${r.media}</span>
        <span class="meta">${r.shows.size} show${r.shows.size!==1?"s":""}${r.vids?` · ${r.vids} video${r.vids>1?"s":""}`:""}</span></button>`).join("")}</div>`;
    if (!q && empties && totalMedia) html += `<button type="button" class="linkbtn" data-vall>${V.all ? `Hide ${V.by}s with nothing yet` : `Show ${empties} more ${V.by}${empties > 1 ? "s" : ""} with nothing yet`}</button>`;
    $("#view").innerHTML = html + `</div>`;
    return;
  }
  // Detail: one band or venue
  const isBand = V.by === "band";
  const shows = sorted().filter(s => isBand ? lineup(s).some(b=>ieq(b,V.sel)) : ieq(s.venue, V.sel));
  const media = allMedia().filter(e => (isBand ? bandsOf(e).some(b=>ieq(b,V.sel)) : ieq(e.show.venue, V.sel)));
  const filtered = media.filter(e => typeMatch(e, V.type));
  const vids = media.filter(e=>e.it.type==="video").length;
  const types = isBand ? ["all","photos","merch"] : ["all","photos","merch","posters"];
  VIEW_LIST = filtered;
  const attended = shows.filter(s => countsAsShow(s) && (!isBand || counted(s).some(b => ieq(b, V.sel)))).length, coming = shows.filter(toCome).length;
  html += `<div class="vhead">
      <button class="backlink back" data-vback>‹ All ${isBand?"bands":"venues"}</button>
      <h2 class="vtitle">${esc(V.sel)}</h2>
      <div class="vsum">${isBand ? `Seen live ${attended}×` : `${attended} show${attended!==1?"s":""} here`}${coming ? ` · ${coming} upcoming` : ""} · ${media.length} item${media.length!==1?"s":""}${vids?` · ${vids} video${vids>1?"s":""}`:""}</div>
    </div>
    <div class="seg" role="group" aria-label="Media type">${types.map(t=>`<button data-vtype="${t}" aria-pressed="${V.type===t}">${t}</button>`).join("")}</div>`;
  let i = 0;
  for (const s of [...shows].reverse()) {
    const here = filtered.filter(e=>e.show.id===s.id);
    const other = isBand ? lineup(s).filter(b=>!ieq(b,V.sel)) : lineup(s);
    html += `<section class="vgroup"><div class="vgh"><div style="min-width:0"><div class="d">${esc(fmtDate(s.date))}${s.cancelled ? ` <span class="chip off">${offWord(s.cancelled)}</span>` : upOrToday(s) ? ` <span class="chip up">${aheadWord(s)}</span>` : ""}</div>
      <div class="w">${isBand ? esc([s.venue, s.city].filter(Boolean).join(" · ") || "Venue unknown") + (other.length?` · w/ ${esc(other.join(", "))}`:"") : esc(other.join(" · "))}</div></div>
      <button data-open="${esc(s.id)}">Open show →</button></div>
      ${here.length ? `<div class="gal">${here.map(e=>{ const idx = VIEW_LIST.indexOf(e); i++;
          const tag = isBand ? kindLabel(e) : ((e.it.bands||[]).join(", ") || (e.kind==="poster"?"Tour poster":""));
          return tile(e.it, { i: idx, tag, kind: isBand ? "" : kindLabel(e) }); }).join("")}</div>`
        : `<div class="vnone">${isUpcoming(s) ? "Hasn't happened yet." : media.length && V.type!=="all" ? "Nothing of this type from this night." : isBand ? "Nothing tagged with this band from this night yet." : "No media from this night yet."}</div>`}
    </section>`;
  }
  $("#view").innerHTML = html + `</div>`;
}

/* ---------- Stats tab ---------- */
function counts(arr){ const m = new Map(); for (const x of arr){ const k = String(x||"").trim(); if(!k) continue; const key = k.toLowerCase(); const cur = m.get(key) || {name:k,n:0}; cur.n++; m.set(key,cur);} return [...m.values()].sort((a,b)=>b.n-a.n||a.name.localeCompare(b.name)); }
/* ---------- Settings (stored on users/{uid}.settings so they follow the account) ---------- */
const LEVELS = [["public", "Public"], ["crew", "Crew only"], ["family", "Family only"], ["private", "Private"]];
const LV = { private: 0, family: 1, crew: 2, public: 3 };
const PRIVACY = [
  ["ticketCost", "Ticket cost", "Order totals and price per ticket."],
  ["merchCost", "Merch cost", "What you spent on merch."],
  ["photos", "Photos and videos", "Show photos, videos and merch photos, including in the Vault."],
  ["poster", "Tour posters", "Linked Crew Family shows always share their poster."],
  ["ratings", "Ratings", "Skulls, pit intensity and best band of the night."],
  ["notes", "Notes and setlists", "Notes, highlight moment and setlist notes."],
  ["wentWith", "Who you went with", "Names under Went with. Anyone you tag still sees their own tag."],
  ["spot", "Where you stood and miles", "Your spot in the crowd and miles driven."],
  ["upcoming", "Upcoming shows", "Shows that haven't happened yet, tonight's included, so people can't see where you'll be."],
  ["stats", "Profile stats", "Show, band and venue counts, and your spot in Crew standings."],
  ["tagMe", "Who can tag me", "Who can tag you on their shows. People you block from tagging won't see you in their tag list."],
  ["searchable", "Find me in search", "Public lets anyone on Pit Log find you by name or username, and by band if your shows are public. Anything else keeps you out of both."],
  ["publicShows", "Shows on my public profile", "Public lets people outside your crew see your shows (date, bands, venue) on your profile, and in band search if people can find you in search. The settings above decide which extra details come with them."],
];
// Spending, notes, where you stood and upcoming shows start at Crew; everything else Public. People can change any of it.
// (functions/privacy.js has the same list.)
const PRIVATE_BY_DEFAULT = { ticketCost: "crew", merchCost: "crew", notes: "crew", spot: "crew", upcoming: "crew" };
const SETTING_DEFAULTS = { ...Object.fromEntries(PRIVACY.map(([k]) => [k, PRIVATE_BY_DEFAULT[k] || "public"])),
  textSize: "1", yearScroll: "off", defaultView: "list", defaultSort: "newest", crewDefault: "off", weekStart: "sun", currency: "$", distance: "mi",
  emailRequests: "on", emailTags: "on", emailDigest: "daily", emailReminders: "on", emailWeekly: "on",
  pushRequests: "on", pushTags: "on", pushComments: "on", pushLikes: "off", pushReminders: "on", pushOnsale: "on", pushPlans: "on", pushChat: "on", pushTickets: "on", pushAfter: "on", pushCancelled: "on", pushMemories: "on", pushPosters: "on" };
const settingsOf = prof => ({ ...SETTING_DEFAULTS, ...((prof && prof.settings) || {}) });
const MY = () => settingsOf(PROFILE);
/* Text size (Settings → Display). Pinch-zoom is off for screens, so this is how to make everything bigger or
   smaller. --z lets styles.css keep small labels readable and full-height areas full height at any size. Kept on this
   device too, so the app opens at the right size before your profile loads. */
function applyTextSize(v){ const z = ["0.8", "0.9", "1", "1.1", "1.2", "1.3", "1.4"].includes(String(v)) ? String(v) : "1", r = document.documentElement.style; r.zoom = z === "1" ? "" : z; z === "1" ? r.removeProperty("--z") : r.setProperty("--z", z);
  try { localStorage.setItem("pitlog.textSize", z); } catch (_) {} }
try { applyTextSize(localStorage.getItem("pitlog.textSize") || "1"); } catch (_) {}
// Family sees what's "family" and up; the rest of the crew sees "crew" and up.
const canSee = (set, key, f) => LV[set[key] || "public"] >= (f && f.family ? LV.family : LV.crew);
const CUR = () => MY().currency;
const KM = () => MY().distance === "km";
const dist = mi => KM() ? mi * 1.609344 : mi;
const distLbl = () => KM() ? "km" : "miles";
const money = n => CUR() + Math.round(n).toLocaleString();
const money2 = n => CUR() + Number(n).toFixed(2);
// Per-ticket price: order total / tickets bought; falls back to an older single "ticket" value.
function perTicket(s){
  const q = Number(s.ticketQty), t = Number(s.ticketTotal);
  if (t > 0 && q > 0) return t / q;
  if (s.ticketTotal == null && Number(s.ticket) > 0) return Number(s.ticket);
  return null;
}
// What the whole order cost (everyone's tickets plus fees).
function orderSpend(s){
  if (Number(s.ticketTotal) > 0) return Number(s.ticketTotal);
  return Number(s.ticket) > 0 ? Number(s.ticket) * (Number(s.ticketQty) || 1) : 0;
}

/* ---------- Patches ----------
   Ladders (each with tiers you climb, e.g. 5 → 10 → 20 → 50 shows) plus one-off patches for moments.
   Always counted across your whole log, whatever year Stats is showing. */
const LADDERS = [
  { id: "shows", icon: "🎟️", t: "Shows", unit: "shows", tiers: [[1, "First Blood"], [5, "Regular"], [10, "Devoted"], [20, "Lifer"], [50, "Veteran"], [100, "Legend"], [250, "Immortal"], [500, "Pit Deity"]] },
  { id: "bands", icon: "🎸", t: "Bands seen", unit: "bands", tiers: [[10, "Crate Digger"], [25, "Scene Kid"], [50, "Lineup Junkie"], [100, "Encyclopedia"], [250, "Walking Festival"], [500, "Everybody"]] },
  { id: "venues", icon: "🏛️", t: "Venues", unit: "venues", tiers: [[3, "Wanderer"], [5, "Venue Hopper"], [10, "Room Collector"], [25, "Hall Crawler"], [50, "Every Stage"]] },
  { id: "states", icon: "🗺️", t: "States", unit: "states", tiers: [[2, "Border Run"], [3, "Road Trip"], [5, "Interstate"], [10, "Coast to Coast"]] },
  { id: "repeat", icon: "🔁", t: "Same band", unit: "times one band", tiers: [[2, "Repeat Offender"], [3, "Superfan"], [5, "Disciple"], [10, "Cult Member"]] },
  { id: "regular", icon: "🏠", t: "Same venue", unit: "shows at one venue", tiers: [[3, "Familiar Face"], [5, "House Regular"], [10, "Furniture"], [25, "Owns the Place"]] },
  { id: "year", icon: "📅", t: "Shows in a year", unit: "shows in one year", tiers: [[5, "Busy Year"], [10, "Packed Calendar"], [20, "Twenty Strong"], [30, "No Days Off"], [52, "Every Week"]] },
  { id: "crew", icon: "🤘", t: "With the crew", unit: "shows with company", tiers: [[1, "Plus One"], [5, "Pack Mentality"], [10, "Wolf Pack"], [25, "Family Business"], [50, "Ride or Die"]] },
  { id: "vault", icon: "📸", t: "Vault", unit: "photos, posters and merch", tiers: [[10, "Shutterbug"], [50, "Archivist"], [100, "Curator"], [250, "Museum"]] },
  { id: "posters", icon: "🖼️", t: "Posters", unit: "tour posters", tiers: [[1, "First Print"], [5, "Wall Starter"], [10, "Gallery"], [25, "Poster Hoarder"]] },
  { id: "songs", icon: "🎶", t: "Songs heard", unit: "songs from setlists", tiers: [[50, "Earful"], [250, "Ringing Ears"], [500, "Setlist Nerd"], [1000, "Human Jukebox"]] },
  { id: "miles", icon: "🚐", t: "Miles driven", unit: "miles", tiers: [[250, "Road Dog"], [1000, "Highway Hound"], [5000, "Tour Van"]] },
  { id: "rated5", icon: "💀", t: "Five-skull nights", unit: "5-skull shows", tiers: [[1, "Perfect Night"], [5, "Spoiled"], [10, "Connoisseur"]] },
  { id: "fest", icon: "⛺", t: "Festivals", unit: "festivals", tiers: [[1, "Festival Survivor"], [3, "Mud Veteran"], [5, "Field General"]] },
];
/* The only patches that can be worn on a profile, and the privacy settings each one gives something away about, on top of "stats".
   functions/privacy.js has the same list (functions/test.js compares them). Never miles, far, merch, rail, family or pack. */
const WEARABLE = { shows: [], bands: [], venues: [], states: [], repeat: [], regular: [], year: [], fest: [], b2b: [], triple: [], halloween: [], nye: [], valentine: [], arena: [], tiny: [], climb: [],
  crew: ["wentWith"], vault: ["photos", "poster"], posters: ["poster"], songs: ["notes"], setlist: ["notes"], rated5: ["ratings"], pit5: ["ratings"] };
function patchStats(){
  const done = S.shows.filter(s => countsAsShow(s) && s.date).sort((a, b) => a.date.localeCompare(b.date));
  const bandN = counts(done.flatMap(counted)), venueN = counts(done.map(s => s.venue || "")).filter(v => v.name);
  const states = new Set(done.map(s => ((s.city || "").split(",")[1] || "").trim().toUpperCase()).filter(x => /^[A-Z]{2}$/.test(x)));
  const perYear = counts(done.map(s => String(parse(s.date).y)));
  const vault = done.reduce((n, s) => n + (s.poster ? 1 : 0) + items(s, "photos").length + items(s, "merch").length, 0);
  const songs = done.reduce((n, s) => n + Object.values(s.songs || {}).reduce((a, l) => a + (Array.isArray(l) ? l.length : 0), 0), 0);
  const v = { shows: done.length, bands: bandN.length, venues: venueN.length, states: states.size, repeat: bandN[0] ? bandN[0].n : 0, regular: venueN[0] ? venueN[0].n : 0,
    year: perYear.length ? Math.max(...perYear.map(c => c.n)) : 0, crew: done.filter(s => companions(s).length).length, vault, posters: done.filter(s => s.poster).length, songs,
    miles: Math.round(done.reduce((a, s) => a + (Number(s.miles) || 0), 0)), rated5: done.filter(s => Number(s.rating) >= 5).length, fest: done.filter(s => s.endDate && s.endDate > s.date).length };
  const day = s => parse(s.date).dt.getTime() / 864e5, dates = done.map(day);
  // Saw a band as support, then later headlining.
  const firstSupport = new Map(); let climbed = "";
  for (const s of done) { const lu = lineup(s); lu.slice(s.coHead ? 2 : 1).forEach(b => { const k = normBand(b); if (!firstSupport.has(k)) firstSupport.set(k, b); }); const h = normBand(lu[0] || ""); if (!climbed && firstSupport.has(h) && day(s) > 0) climbed = lu[0]; }
  const single = [
    { id: "b2b", icon: "🌙", t: "Back-to-Back", d: "Shows on consecutive nights", on: dates.some((d, i) => i && d - dates[i - 1] === 1) },
    { id: "triple", icon: "🔥", t: "Hell Week", d: "3 shows in 7 days", on: dates.some((d, i) => i >= 2 && d - dates[i - 2] <= 6) },
    { id: "halloween", icon: "🎃", t: "Hallowed Night", d: "A show on Halloween", on: done.some(s => s.date.slice(5) === "10-31") },
    { id: "nye", icon: "🎆", t: "Countdown", d: "A show on New Year's Eve", on: done.some(s => s.date.slice(5) === "12-31") },
    { id: "valentine", icon: "🖤", t: "Blood Valentine", d: "A show on Valentine's Day", on: done.some(s => s.date.slice(5) === "02-14") },
    { id: "rail", icon: "🚧", t: "Barricade Bound", d: "Logged a show on the rail", on: done.some(s => s.spot === "Barricade") },
    { id: "pit5", icon: "🌀", t: "Pit Rat", d: "Max pit intensity at a show", on: done.some(s => Number(s.pit) >= 5) },
    { id: "arena", icon: "🏟️", t: "Arena Mass", d: "An arena or amphitheater show", on: done.some(s => /arena|pavilion|amphitheat|center|stadium/i.test(s.venue || "")) },
    { id: "tiny", icon: "🕯️", t: "Basement Dweller", d: "A show at a bar, club or basement", on: done.some(s => /\b(bar|club|basement|tavern|pub|lounge|saloon)\b/i.test(s.venue || "")) },
    { id: "far", icon: "🛣️", t: "Long Haul", d: "One show 200+ miles round trip", on: done.some(s => Number(s.miles) >= 200) },
    { id: "climb", icon: "📈", t: "Called It", d: climbed ? `Saw ${climbed} open, then headline` : "Saw a band open, then later headline", on: !!climbed },
    { id: "merch", icon: "👕", t: "Merch Table Raid", d: "$100+ on merch in one night", on: done.some(s => Number(s.merchSpend) >= 100) },
    { id: "setlist", icon: "📝", t: "Setlist Keeper", d: "Setlists saved for 10 shows", on: done.filter(s => Object.keys(s.songs || {}).length).length >= 10 },
    { id: "family", icon: "🩸", t: "Blood Bond", d: "Linked logs with Crew Family", on: friendList().some(f => f.family) },
    { id: "pack", icon: "📣", t: "Pack Leader", d: "3 or more people in your crew", on: friendList().length >= 3 },
  ];
  const ladders = LADDERS.map(L => { const have = v[L.id] || 0; let tier = -1; L.tiers.forEach(([n], i) => { if (have >= n) tier = i; });
    const next = L.tiers[tier + 1]; return { ...L, have, tier, name: tier >= 0 ? L.tiers[tier][1] : L.tiers[0][1], at: tier >= 0 ? L.tiers[tier][0] : 0, next: next ? next[0] : 0, nextName: next ? next[1] : "" }; });
  return { ladders, single, earned: ladders.reduce((n, l) => n + l.tier + 1, 0) + single.filter(x => x.on).length, total: LADDERS.reduce((n, l) => n + l.tiers.length, 0) + single.length };
}
function patchesSection(){
  const P = patchStats();
  const lad = P.ladders.map(l => { const on = l.tier >= 0, pct = l.next ? Math.min(100, Math.round(l.have / l.next * 100)) : 100;
    return `<div class="patch ladder${on ? " on" : ""}${!l.next && on ? " maxed" : ""}" title="${esc(l.t)}"><div class="pemb"><span class="pic">${l.icon}</span>${on ? `<span class="ptier">${roman(l.tier + 1)}</span>` : ""}</div>
      <div class="pt"><div class="t">${esc(on ? l.name : l.t)}</div><div class="d">${on ? esc(patchInfo({ id: l.id, t: l.tier }).says) : `Locked · ${esc(l.unit)}`}</div>
      ${l.next ? `<div class="pbar"><i style="width:${pct}%"></i></div><div class="d">${l.have.toLocaleString()} / ${l.next.toLocaleString()} to <b>${esc(l.nextName)}</b></div>` : `<div class="d">Top tier 🤘</div>`}</div></div>`; }).join("");
  const one = P.single.slice().sort((a, b) => b.on - a.on).map(x => `<div class="patch one${x.on ? " on" : ""}"><div class="pemb"><span class="pic">${x.icon}</span></div><div class="pt"><div class="t">${esc(x.t)}</div><div class="d">${esc(x.d)}</div></div></div>`).join("");
  return `<section id="patches"><h2>Patches <span class="lbl">${P.earned} of ${P.total}</span></h2><div class="ro" style="margin:-4px 0 10px">Counted across your whole log. Climb a ladder to level up its patch.</div><button class="linkbtn wearlink" data-wearpick>Wear on your profile</button>
    <div class="patches">${lad}</div><h3 class="psub">One-offs</h3><div class="patches small">${one}</div></section>`;
}
const roman = n => ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"][n] || String(n);
// New patch since last time: celebrate once.
function checkNewPatches(){
  if (!S.loaded || !ME) return;
  const P = patchStats(), now = [...P.ladders.filter(l => l.tier >= 0).map(l => l.id + ":" + l.tier), ...P.single.filter(x => x.on).map(x => x.id)];
  const key = "pitlog.patches." + ME.uid; let prev = null; try { prev = JSON.parse(localStorage.getItem(key) || "null"); } catch (_) {}
  try { localStorage.setItem(key, JSON.stringify(now)); } catch (_) {}
  if (!prev) return; // first run: don't flood with everything already earned
  const fresh = now.filter(x => !prev.includes(x)); if (!fresh.length) return;
  const f = fresh[fresh.length - 1], [id, tier] = f.split(":"), L = P.ladders.find(l => l.id === id), one = P.single.find(x => x.id === id);
  const name = L ? `${L.icon} ${L.tiers[Number(tier)][1]}` : one ? `${one.icon} ${one.t}` : "";
  if (name) toast(`New patch: ${name}${fresh.length > 1 ? ` (+${fresh.length - 1} more)` : ""}`, 4500);
}
function renderStats(){
  const all = sorted().filter(inYear), done = all.filter(countsAsShow), up = all.filter(toCome);
  if (!S.loaded || !all.length) { $("#view").innerHTML = `<div class="statbar2">${yearPick()}${crewToggle()}</div><div class="empty" style="margin-top:16px"><h3>No stats yet</h3><div>Stats build up as shows are logged.</div></div>`; return; }
  const bands = counts(done.flatMap(counted)), venues = counts(done.map(s=>s.venue||"")), people = counts(done.flatMap(companions));
  const miles = done.reduce((a,s)=>a+(Number(s.miles)||0),0), tix = done.reduce((a,s)=>a+orderSpend(s),0), share = done.reduce((a,s)=>a+(perTicket(s)||0),0), withQty = done.filter(s=>Number(s.ticketQty)>0&&Number(s.ticketTotal)>0), qtySum = withQty.reduce((a,s)=>a+Number(s.ticketQty),0), avgTix = qtySum ? withQty.reduce((a,s)=>a+Number(s.ticketTotal),0)/qtySum : 0, merch = done.reduce((a,s)=>a+(Number(s.merchSpend)||0),0);
  const rated = done.filter(s=>Number(s.rating)>0);
  const avg = rated.length ? (rated.reduce((a,s)=>a+Number(s.rating),0)/rated.length).toFixed(1) : "–";
  const media = allMedia().filter(e=>inYear(e.show)), vids = media.filter(e=>e.it.type==="video").length;
  const yr = S.year === "all" ? parse(todayISO).y : Number(S.year);
  const byM = Array(12).fill(0), byMf = Array(12).fill(0);
  for (const s of sorted()){ const p = parse(s.date); if (p.y !== yr) continue; if (countsAsShow(s)) byM[p.m-1]++; else if (toCome(s)) byMf[p.m-1]++; }
  const maxM = Math.max(1, ...byM.map((v,i)=>v+byMf[i]));
  const repeats = bands.filter(b=>b.n>1);
  const dates = new Set(done.map(s=>s.date));
  const backToBack = done.some(s=>{ const d = parse(s.date).dt; d.setDate(d.getDate()+1); const k = d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); return dates.has(k); });
  const rank = (rows, max, band) => rows.length ? `<div class="rank">${rows.slice(0,8).map(r=>`<div class="row">${band === "venue" ? `<button class="n bandlink" data-venuep="${esc(r.name)}">${esc(r.name)}</button>` : band ? `<button class="n bandlink" data-bandp="${esc(r.name)}">${esc(r.name)}</button>` : `<span class="n">${esc(r.name)}</span>`}<span class="num lbl" style="color:var(--bone)">${r.n}×</span><div class="track"><i style="width:${(r.n/max*100).toFixed(1)}%"></i></div></div>`).join("")}</div>` : `<div class="ro">Nothing logged yet.</div>`;
  // Lighter Stats: one view at a time instead of everything in one long scroll.
  const V = ["overview", "bands", "map", "money", "patches", "all"].includes(S.statView) ? S.statView : "overview";
  const seg = `<div class="seg big statseg" role="group" aria-label="Stats view">${[["overview", "Overview"], ["bands", "Bands"], ["map", "Map"], ["money", "Spend"], ["patches", "Patches"], ["all", "All"]].map(([k, l]) => `<button data-statv="${k}" aria-pressed="${V === k}">${l}</button>`).join("")}</div>`;
  const tile = (l, v) => `<div class="tile"><div class="lbl">${l}</div><div class="v num">${v}</div></div>`;
  const songAll = statSongs(done).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)), songs = songAll.length, venueN = venues.filter(v => v.name).length;
  // Totals that open the full list, and the button under each top list.
  const tileTo = (l, v, list) => `<button type="button" class="tile tto" data-statlist="${list}"><span class="lbl">${l}</span><span class="v num">${v}</span>${hic("fwd", 16, 2.2)}</button>`;
  const allBtn = (n, what, list, extra = "") => n ? `<button type="button" class="btn ghost slall" data-statlist="${list}"${extra}>See ${n === 1 ? "the full list" : `all ${n.toLocaleString()} ${what}`}</button>` : "";
  const parts = {};
  parts.overview = `
    <button class="wrapbtn" data-wrapped><span class="lbl">Your ${S.year === "all" ? parse(todayISO).y : S.year}</span><b>Year in review</b><span>Your shows, top bands and pit crew as shareable cards ›</span></button>
    ${S.crewOn ? crewStats() : ""}
    <div class="tiles">${tile("Shows attended", done.length)}${tile("Still to come", up.length)}${tileTo("Bands seen", bands.length, "bands")}${tile("Avg rating", `${avg}<small>/5</small>`)}</div>
    ${top5Stats(yr)}
    <section><h2>${yr} by month</h2>
      <div class="bars">${byM.map((v,i)=>{const f=byMf[i]; const t=v+f; return `<div class="bar">${t?`<span>${t}</span>`:""}${f?`<i class="fut" style="height:${f/maxM*100}%"></i>`:""}<i style="height:${v/maxM*100}%"></i></div>`}).join("")}</div>
      <div class="barx">${MONTHS.map(m=>`<span>${m[0]}</span>`).join("")}</div>
      <div class="ro" style="margin-top:6px">Solid = attended · hatched = upcoming</div>
    </section>${firstsStreaks(done)}`;
  parts.bands = `
    <div class="tiles">${tileTo("Bands seen", bands.length, "bands")}${tile("Seen 2+ times", repeats.length)}${tileTo("Venues", venueN, "venues")}${tile("Vault items", `${media.length}${vids?`<small> · ${vids} vid</small>`:""}`)}${songs ? tileTo("Songs heard live", songs.toLocaleString(), "songs") : ""}</div>
    <div class="two">
      <section><h2>Repeat offenders</h2>${rank(repeats, repeats[0]?.n||1, true)}${allBtn(bands.length, "bands", "bands", ` data-slsort="n"`)}</section>
      <section><h2>Venues</h2>${rank(venues.filter(v=>v.name), venues[0]?.n||1, "venue")}${allBtn(venueN, "venues", "venues", ` data-slsort="n"`)}</section>
    </div>
    ${(() => { const br = new Map(); for (const s of done) for (const [b, v] of Object.entries(s.bandRatings || {})) { const e = br.get(b.toLowerCase()) || { name: b, sum: 0, n: 0 }; e.sum += Number(v) || 0; e.n++; br.set(b.toLowerCase(), e); }
      const top = [...br.values()].filter(e => e.sum).map(e => ({ name: e.name, n: Math.round(e.sum / e.n * 2) / 2 })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).slice(0, 8);
      return top.length ? `<section><h2>Top-rated bands</h2><div class="rank">${top.map(r => `<div class="row"><button class="n bandlink" data-bandp="${esc(r.name)}">${esc(r.name)}</button><span class="skulls">${[1,2,3,4,5].map(i => SKULLV(r.n, i)).join("")}</span></div>`).join("")}</div>${allBtn(bands.length, "bands", "bands", ` data-slsort="rate"`)}</section>` : ""; })()}
    ${(() => { if (!songs) return `<section><h2>Songs heard live</h2><div class="ro">Pull setlists on your past shows (Get the setlist) and your most-heard songs show up here.</div></section>`;
      const once = songAll.filter(x => x.n === 1).length, top = songAll.filter(x => x.n > 1).slice(0, 10);
      return `<section><h2>Songs heard live</h2><div class="ro" style="margin-bottom:8px">${songs.toLocaleString()} different songs across ${done.filter(s => hasSongs(s)).length} shows with setlists${once ? ` · ${once} heard just once` : ""}</div>
        ${top.length ? `<div class="rank">${top.map(x => `<div class="row"><button type="button" class="n bandlink" data-slband="${esc(x.b)}" data-slkey="${esc(x.k)}">${esc(x.name)} <span class="ro">· ${esc(x.b)}</span></button><span class="num lbl" style="color:var(--bone)">${x.n}×</span><div class="track"><i style="width:${(x.n / top[0].n * 100).toFixed(1)}%"></i></div></div>`).join("")}</div>` : `<div class="ro">No repeats yet: every song you've heard live, you've heard once.</div>`}${allBtn(songs, "songs", "songs", ` data-slsort="n"`)}</section>`; })()}
    <section><h2>The crew</h2>${people.length ? rank(people, people[0].n) + `<div class="ro" style="margin-top:6px">Counts names in Went with, crew you tagged, and Crew Family shows that are in both your logs.</div>` : `<div class="ro">Add who you went with on each show and the crew leaderboard fills in.</div>`}</section>`;
  parts.money = `
    <div class="tiles">${tile("Ticket spend", tix?money(tix):"–")}${tile("Your seats", share?money(share):"–")}${tile("Avg per ticket", avgTix?money2(avgTix):"–")}${tile("Merch haul", merch?money(merch):"–")}${miles ? tile(`Est. ${distLbl()} driven`, Math.round(dist(miles)).toLocaleString()) : ""}${(() => { const n = done.filter(s => orderSpend(s) > 0 || Number(s.merchSpend) > 0).length; return n ? tile("Avg per show", money((tix + merch) / n)) : ""; })()}</div>
    ${tix || merch ? "" : `<div class="ro" style="margin-top:10px">Add ticket totals and merch on your shows (under Spend and travel) and this fills in.</div>`}`;
  const body = V === "all" ? [["Overview", parts.overview], ["Bands", parts.bands], ["Map", venueMapSection()], ["Spend", parts.money], ["", patchesSection()]].map(([h, b], i) => `${i && h ? `<h2 class="stath">${h}</h2>` : ""}${b}`).join("")
    : V === "patches" ? patchesSection() : V === "map" ? venueMapSection() : parts[V];
  $("#view").innerHTML = `${seg}<div class="statbar2">${yearPick()}${crewToggle()}</div><div class="stats" style="margin-top:0">${body}</div>`;
  if (V === "map" || V === "all") drawVenueMap(done);
}


/* ---------- Firsts and streaks (Stats overview) ---------- */
function firstsStreaks(done){
  if (done.length < 2) return "";
  const firsts = firstSightings(), nFirst = done.reduce((n, s) => n + (firsts[s.id] || []).length, 0);
  const ids = new Set(done.map(s => s.id)), last = new Map(); let gap = null;
  for (const s of sorted().filter(x => countsAsShow(x) && x.date)) for (const b of counted(s)) { const k = normBand(b), prev = last.get(k);
    if (prev && ids.has(s.id)) { const d = Math.round((parse(s.date).dt - parse(prev).dt) / 864e5); if (d > 365 && (!gap || d > gap.d)) gap = { b, d, date: s.date }; }
    last.set(k, s.date); }
  const months = [...new Set(done.map(s => s.date.slice(0, 7)))].sort(); let run = 1, best = 1, bestEnd = months[0];
  for (let i = 1; i < months.length; i++) { const [y0, m0] = months[i - 1].split("-").map(Number), [y1, m1] = months[i].split("-").map(Number); run = (y1 * 12 + m1) - (y0 * 12 + m0) === 1 ? run + 1 : 1; if (run > best) { best = run; bestEnd = months[i]; } }
  const ds = done.map(s => parse(s.date).dt.getTime()).sort((a, b) => a - b); let wk = 1, wkAt = ds[0];
  for (let i = 0, j = 0; i < ds.length; i++) { while (ds[i] - ds[j] > 6 * 864e5) j++; if (i - j + 1 > wk) { wk = i - j + 1; wkAt = ds[j]; } }
  const tile = (l, v, sub) => `<div class="tile"><div class="lbl">${l}</div><div class="v num">${v}</div>${sub ? `<div class="ro tsub">${sub}</div>` : ""}</div>`;
  const mlabel = ym => { const [y, m] = ym.split("-").map(Number); return `${MONTHS[m - 1]} ${y}`; };
  return `<section><h2>Firsts and streaks</h2><div class="tiles">${tile("Bands seen for the first time", nFirst)}${tile("Months in a row with a show", best, best > 1 ? `ending ${esc(mlabel(bestEnd))}` : "")}${tile("Most shows in a week", wk, wk > 1 ? `week of ${esc(fmtDate(new Date(wkAt).toISOString().slice(0, 10)))}` : "")}${gap ? tile("Longest wait to see a band again", `${Math.floor(gap.d / 365)}<small> yr${gap.d >= 730 ? "s" : ""}</small>`, `${esc(gap.b)}, back in ${parse(gap.date).y}`) : ""}</div></section>`;
}
// Shows: the "one list, all years" setting, and the year drop-down closing on Escape or a tap elsewhere.
document.addEventListener("change", e => { if (e.target.matches && e.target.matches("[data-yearscroll]")) { const on = e.target.checked; saveSetting("yearScroll", on ? "on" : "off"); S.ypick = false; renderShows(); } });
document.addEventListener("click", e => { if (S.ypick && S.tab === "shows" && !(e.target.closest && e.target.closest(".ystep,.ydrop"))) { S.ypick = false; renderShows(); } }, true);
document.addEventListener("keydown", e => { if (e.key === "Escape" && S.ypick) { S.ypick = false; renderShows(); } });
/* ---------- Calendar tab ---------- */
const MONTHS_LONG = ["January","February","March","April","May","June","July","August","September","October","November","December"];
function renderCal(){
  if (!S.loaded) { $("#view").innerHTML = `<div class="vrow">${viewSwitch()}</div><div class="calwrap">${statusBlock()}</div>`; return; }
  const { y, m } = S.cal;
  const key = (dd) => y+"-"+String(m+1).padStart(2,"0")+"-"+String(dd).padStart(2,"0");
  const all = [...sorted(), ...(S.crewOn ? crewOverlay() : [])];
  const byDate = {}; for (const s of all) (byDate[s.date] = byDate[s.date] || []).push(s);
  const mon = MY().weekStart === "mon", first = (new Date(y, m, 1).getDay() + (mon ? 6 : 0)) % 7, dim = new Date(y, m+1, 0).getDate();
  const cells = [];
  for (let i = 0; i < first; i++) cells.push(`<div class="day out" aria-hidden="true"></div>`);
  for (let d = 1; d <= dim; d++) {
    const k = key(d), list = byDate[k] || [], today = k === todayISO;
    if (!list.length) { cells.push(`<div class="day${today?" today":""}"><span class="dn">${d}</span></div>`); continue; }
    const mineL = list.filter(x => !x._f), crewL = list.filter(x => x._f);
    const s = mineL[0] || crewL[0], up = upOrToday(s), onlyCrew = !mineL.length;
    const opener = s._f ? `data-fopen="${esc(s._f)}|${esc(s.id)}"` : `data-open="${esc(s.id)}"`;
    const dots = crewL.length ? `<span class="cdots">${[...new Set(crewL.map(x => x._f))].slice(0,3).map(u => `<i>${esc((FR[u] ? crewLabel(FR[u]).replace(/^@/, "") : "?").charAt(0).toUpperCase())}</i>`).join("")}</span>` : "";
    cells.push(`<button class="day has${up?" up":""}${onlyCrew?" crewday":""}${today?" today":""}" ${opener} aria-label="${esc(fmtDate(k))}: ${esc(list.map(x=>(x._f && FR[x._f] ? crewLabel(FR[x._f])+" " : "")+lineup(x)[0]).join(", "))}">
      <span class="dn">${d}</span><span class="sk">${SKULLC(onlyCrew ? "var(--dim)" : up ? "var(--rust)" : "var(--bone)")}</span>
      <span class="hl">${esc(lineup(s)[0]||"Show")}${mineL.length>1?` +${mineL.length-1}`:""}</span>${dots}</button>`);
  }
  while (cells.length % 7) cells.push(`<div class="day out" aria-hidden="true"></div>`);
  const mc = Array(12).fill(0); for (const s of S.shows) { const p = parse(s.date); if (p.y === y) mc[p.m-1]++; }
  const inMonth = all.filter(s => { const p = parse(s.date); return p.y === y && p.m === m+1; }).sort((a,b) => (a.date||"").localeCompare(b.date||"") || (!!a._f - !!b._f));
  const yrs = years(); if (!yrs.includes(y)) yrs.push(y);
  $("#view").innerHTML = `<div class="vrow">${viewSwitch()}</div><div class="calwrap">
    <div class="filters" style="margin:0"><div class="seg" role="group" aria-label="Year">${yrs.sort((a,b)=>b-a).map(yy=>`<button data-caly="${yy}" aria-pressed="${yy===y}">${yy}</button>`).join("")}</div>
      <button class="btn ghost" data-caltoday>Today</button><button class="btn ghost" data-calexport>Export</button>${crewToggle()}</div>
    <div class="mstrip" role="group" aria-label="Months of ${y}">${MONTHS.map((mn,i)=>`<button data-calm="${i}" aria-pressed="${i===m}" aria-label="${MONTHS_LONG[i]}: ${mc[i]} show${mc[i]!==1?"s":""}"><span class="ml">${mn[0]}</span><span class="mc ${mc[i]?"":"z"}">${mc[i]||"·"}</span></button>`).join("")}</div>
    <div class="calnav"><button class="arw" data-calnav="-1" aria-label="Previous month">‹</button>
      <div class="mt-title">${MONTHS_LONG[m]} <span style="color:var(--ash)">${y}</span></div>
      <button class="arw" data-calnav="1" aria-label="Next month">›</button></div>
    <div class="cal">${(mon ? [...DAYS.slice(1), DAYS[0]] : DAYS).map(d=>`<div class="dow">${d.slice(0,2)}</div>`).join("")}${cells.join("")}</div>
    ${inMonth.length ? `<div class="mlist">${inMonth.map(s=>{ const p = parse(s.date), lu = lineup(s);
        const opener = s._f ? `data-fopen="${esc(s._f)}|${esc(s.id)}"` : `data-open="${esc(s.id)}"`;
        return `<button ${opener} class="${upOrToday(s)?"up":""}${s._f?" crewrow":""}"><span class="dd num">${p.d}</span><span style="min-width:0"><div class="t1">${s._f && FR[s._f] ? `<span class="chip crewtag">${esc(crewLabel(FR[s._f]))}</span> ` : ""}${esc(lu[0]||"Show")}${s.cancelled ? ` <span class="chip off">${offWord(s.cancelled)}</span>` : upOrToday(s) ? ` <span class="chip up">${aheadWord(s)}</span>` : ""}</div><div class="t2">${esc([lu.slice(1).join(" · "), s.venue].filter(Boolean).join(" — ") || "Venue unknown")}</div></span></button>`; }).join("")}</div>`
      : `<div class="empty"><h3>Silent month</h3><div>No shows logged in ${MONTHS_LONG[m]} ${y}.</div></div>`}
  </div>`;
}

function renderTab(){
  NAV.at = Math.round(window.scrollY); // before the header changes height and moves the page
  updateCrewBadge(); setTimeout(savePlace, 0);
  if (S.tab === "cal") { S.tab = "shows"; S.showView = "cal"; }
  for (const t of ["shows","disc","vault","stats","crew"]) $("#tab-"+t).setAttribute("aria-selected", S.tab===t || (t === "stats" && S.tab === "statlist"));
  if (typeof drawSelBar === "function" && S.tab !== "disc") drawSelBar();
  document.body.classList.toggle("tab-home", S.tab === "home"); document.body.dataset.tab = S.tab; // the countdown banner and tagline only show on Home
  $("#navHome")?.classList.toggle("on", HOME_TABS.has(S.tab)); if (S.tab !== "home") HRATE.id = ""; $("#bellBtn")?.classList.toggle("on", S.tab === "inbox");
  // Keep the current tab in view (measured on the next frame, so drawing the screen isn't held up by a layout).
  requestAnimationFrame(() => { const cur = $("#tab-" + S.tab), sc = $("#tabScroll");
    if (cur && sc) { const l = cur.offsetLeft - sc.offsetLeft, r = l + cur.offsetWidth; if (l < sc.scrollLeft || r > sc.scrollLeft + sc.clientWidth) sc.scrollTo({ left: l - 12, behavior: "smooth" }); } });
  navArrows();
  navScreen();
  trackScreen(S.tab === "disc" && S.disc && S.disc.view && S.disc.view !== "up" ? "disc-" + S.disc.view : S.tab === "crew" && S.crewSel ? "friend" : S.tab === "statlist" ? "stats-" + (S.statList || "bands") : S.tab);
  if (S.tab === "band") renderBand();
  else if (S.tab === "venue") renderVenue();
  else if (S.tab === "statlist") renderStatList();
  else if (HOME_TABS.has(S.tab)) HOME_DRAW[S.tab]();
  else if (S.tab === "chat") renderChat();
  else if (S.tab === "first") renderFirst();
  else if (S.tab === "disc") { renderDiscover(); if (!S.home) setTimeout(askArea, 900); }
  else if (S.tab === "search") renderSearch(); else if (S.tab === "me") renderMe(); else if (S.tab === "settings") { renderSettings(); if (!FEAT_OK) loadFeatures(); } else if (S.tab === "inbox") renderInbox(); else if (S.tab === "traffic") renderTraffic(); else if (S.tab === "moderation") renderModeration(); else if (S.tab === "admin") renderAdmin(); else if (S.tab === "showday") renderShowDay(); else if (S.tab === "crew") renderCrew(); else if (S.tab === "shows") renderShows(); else if (S.tab === "cal") renderCal(); else if (S.tab === "vault") renderVault(); else renderStats();
}
function render(){ renderNext(); renderTab(); if (S.open) renderSheet(); }

/* ---------- Phone back button ----------
   Every screen change and every overlay (show, photo viewer, pop-up) gets a history entry, so Android's back
   button (and swipe-back) steps back one layer at a time instead of leaving the app. */
const NAV = { ov: 0, skip: 0, pend: [], stack: [], cur: null, popping: false, y: {}, at: 0 } /* y: how far down each screen was when you left it */;
const overlayCount = () => ["#lbRoot", "#sheetRoot", "#modalRoot"].filter(sel => { const el = $(sel); return el && el.innerHTML.trim(); }).length + document.querySelectorAll("body > .sharemodal, body > .cropmodal").length + heldSpare();
function navPush(kind){ if (NAV.skip) { NAV.pend.push(kind); return; } try { history.pushState({ pl: kind }, ""); } catch (_) {} }
function navSync(){
  const n = overlayCount();
  if (n > NAV.ov) { for (let i = NAV.ov; i < n; i++) navPush("ov"); }
  else if (n < NAV.ov && !NAV.popping) { NAV.skip++; try { history.go(-(NAV.ov - n)); } catch (_) { NAV.skip--; } }
  NAV.ov = n;
}
function navScreen(){
  navSync();
  const key = JSON.stringify([S.tab, S.tab === "band" ? S.band || "" : S.tab === "chat" ? S.chatId || "" : S.tab === "whosin" ? S.planId || "" : S.tab === "statlist" ? `${S.statList || "bands"}|${S.statBand || ""}` : S.tab === "venue" ? (S.venue || {}).name || "" : "", S.tab === "crew" ? S.crewSel || "" : "", S.tab === "settings" ? S.setSec || "" : ""]);
  if (key !== NAV.cur) { S.blockConfirm = null; S.famConfirm = S.unfriendConfirm = false; } // "Tap again" doesn't wait for you
  if (NAV.cur && key !== NAV.cur && !NAV.popping) { NAV.y[NAV.cur] = NAV.at; NAV.stack.push(NAV.cur); if (NAV.stack.length > 40) NAV.stack.shift(); navPush("scr"); }
  NAV.cur = key;
}
function closeTopOverlay(){
  const crop = document.querySelector("body > .cropmodal"); if (crop) { crop.querySelector("[data-cc]")?.click(); return; }
  const sh = document.querySelector("body > .sharemodal"); if (sh) { sh.querySelector("[data-shx]")?.click(); return; }
  if (LB) { closeLightbox(); return; }
  if (editOpen()) { PEDIT.spare--; leaveEdit(); return; } // may stay open and ask first
  if (HOLD.box) { HOLD.spare--; dropAsk(); return; }
  if (pickOpen()) { HOLD.spare--; leavePick(); return; }
  const m = $("#modalRoot"); if (m && m.innerHTML.trim()) { m.innerHTML = ""; m.onclick = null; return; }
  if (formOpen()) { HOLD.spare--; leaveForm(closeSheet); return; }
  if (S.open) closeSheet();
}
window.addEventListener("popstate", () => {
  if (NAV.skip) { NAV.skip--; NAV.pend.splice(0).forEach(k => navPush(k)); return; }
  NAV.popping = true;
  try {
    if (overlayCount() || held()) { const form = held(); closeTopOverlay(); NAV.ov = form ? NAV.ov - 1 : overlayCount(); }
    else if (NAV.stack.length) { const prev = JSON.parse(NAV.stack.pop()); S.tab = prev[0]; if (prev[1]) { if (prev[0] === "chat") S.chatId = prev[1]; else if (prev[0] === "whosin") S.planId = prev[1]; else if (prev[0] === "statlist") { const i = prev[1].indexOf("|"); S.statList = prev[1].slice(0, i); S.statBand = prev[1].slice(i + 1); } else if (prev[0] === "venue") { if ((S.venue || {}).name !== prev[1]) S.venue = { name: prev[1], city: "" }; } else S.band = prev[1]; } S.crewSel = prev[2] || null; S.setSec = prev[3] || ""; S.blockConfirm = null; NAV.cur = JSON.stringify(prev); renderTab(); window.scrollTo(0, HOME_TABS.has(S.tab) || ["stats", "statlist", "band", "venue"].includes(S.tab) ? NAV.y[NAV.cur] || 0 : 0); } // Home, Stats and the pages behind them reopen where you left them
  } catch (e) { console.error("back", e); }
  NAV.popping = false; if (heldSpare() < 0) refillHeld(); // out of spare entries, many Backs in a row
  if (NAV.ov !== overlayCount()) navSync(); // a form that closed: its spare entries go too
});
new MutationObserver(() => navSync()).observe(document.body, { childList: true });
for (const id of ["lbRoot", "sheetRoot", "modalRoot"]) { const el = document.getElementById(id); if (el) new MutationObserver(() => navSync()).observe(el, { childList: true }); }

/* Picture loading for canvases (share images, Year in review, rotate and crop). The share and Year in review code
   itself loads on first use (lazy chunk "share"); these stay here because rotate and crop need them too. */
const loadImg = (url, cors) => new Promise(res => { const im = new Image(); if (cors) im.crossOrigin = "anonymous"; im.onload = () => res(im); im.onerror = () => res(null); im.src = url; });
// Load a picture so it can be drawn into a share image. The poster on screen was loaded without CORS, and
// some phones reuse that cached copy, which then can't go on a canvas, so fetch a fresh copy as a blob first.
async function canvasImg(url){
  if (!url) return null;
  try {
    const r = await fetch(url, { mode: "cors", cache: "no-store", credentials: "omit" });
    if (r.ok) { const b = await r.blob(); const u = URL.createObjectURL(b); const im = await loadImg(u); setTimeout(() => URL.revokeObjectURL(u), 60000); if (im) return im; }
  } catch (_) {}
  return await loadImg(url + (url.includes("?") ? "&" : "?") + "pl=" + Date.now(), true);
}
// Share images and Year in review load the first time someone uses them.
function shareShow(d){ if (S.openFriend && ME && S.openFriend !== ME.uid) return; return lazy("share").then(m => m.shareShowNow(d)).catch(lazyFail); }
function openWrapped(y){ return lazy("share").then(m => m.openWrappedNow(y)).catch(lazyFail); }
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
/* ---------- Detail sheet ---------- */
let draft = null, confirmDel = false;
const SAVES = new WeakSet(), busy = () => !!draft && SAVES.has(draft); // the drafts on their way to the server. Only the one on screen switches Save off
let SHEET_LIST = [];

// edit: straight to the form. then: what to do once it's open, also when a question had to be answered first.
function openSheet(id, edit, then){
  if (holdForm(() => id === "__new" || S.shows.some(x => x.id === id) ? openSheet(id, edit, then) : closeSheet())) return;
  setTimeout(savePlace, 0); S.openFriend = null; S.luExtra = 0; MATCH.dateTouched = false; MATCH.dismissed = new Set(); MATCH.list = [];
  const s = id === "__new" ? { id:"__new", date: todayISO, lineup: [], wentWith: [], photos: [], merch: [] } : S.shows.find(x=>x.id===id);
  if (!s) return;
  closeLightbox(); S.formWas = null; HOLD.spare = 0;
  S.open = id; draft = JSON.parse(JSON.stringify(s)); confirmDel = false; SHOW_MENU = false; S.editing = !!edit || id === "__new"; S.formOpen = new Map(); trackScreen(id === "__new" ? "add" : "show");
  renderSheet(true);
  document.body.style.overflow = "hidden";
  if (id !== "__new") autoSetlist(s);
  if (then) then();
}
function closeSheet(){ dropAsk(true); if (busy() && navigator.onLine === false) toast("It saves when you're back online.", 4000); S.formWas = null; S.open = null; S.openFriend = null; draft = null; $("#sheetRoot").innerHTML = ""; document.body.style.overflow = ""; renderTab(); }

// Photos/videos your crew tagged you in and you accepted, shown on your own copy of the show.
// A gentle prompt on your own shows when they're close: let your crew know.
function showNudges(d){
  const days = d.date ? Math.round((parse(d.date).dt - parse(todayISO).dt) / 864e5) : -1; if (days < 0 || days > 14) return "";
  return `<div class="nudges"><div class="nudge"><span><b>${days > 1 ? `${days} days out.` : days === 1 ? "It's tomorrow." : "It's tonight."}</b> Let your crew know you're going.</span><button class="btn sm" data-share>Share it</button></div></div>`;
}
function gallery(kind, label, hint){
  const its = items(draft, kind);
  const base = SHEET_LIST.length;
  for (const it of its) SHEET_LIST.push({ it, show: draft, kind });
  return `<div class="sect"><h3>${label} <span class="lbl">${its.length}</span></h3>
    ${hint ? `<div class="ro">${hint}</div>` : ""}
    <div class="gal">${its.map((it,i)=>tile(it, { i: base+i, tag: (it.bands||[]).join(", ") })).join("")}
    ${assets && !S.openFriend && draft.id!=="__new" ? `<label class="upl">+ Add<input class="vh" type="file" multiple data-upkind="${kind}" accept="${kind==="photos" ? ACCEPT_MEDIA : "image/*"}" aria-label="Add ${kind}"></label>` : ""}</div>
    ${S.openFriend ? "" : draft.id==="__new" ? `<div class="ro">Save the show first, then add media.</div>` : ""}
  </div>`;
}

function renderSheet(fresh){
  const d = draft; if (!d) return;
  const isNew = d.id === "__new", up = d.date > todayISO, ro = !S.canWrite || !!S.openFriend;
  if (!isNew && (ro || !S.editing)) { S.formWas = null; return renderShowView(fresh); }
  const scroll = $("#sheetRoot .sheet")?.scrollTop || 0;
  SHEET_LIST = [];
  if (d.poster) SHEET_LIST.push({ it: { id: pid(d.poster), url: pid(d.poster), path: d.poster.path, type: "image", bands: [] }, show: d, kind: "poster" });
  const media = gallery("photos", "Show photos") + gallery("merch", "Merch haul");
  // Shorter forms: an upcoming show only asks for planning details; the "after the show" fields wait in a
  // collapsed section (still on the page, so nothing already filled in is lost). Past shows lead with the night.
  const FO = S.formOpen || (S.formOpen = new Map());
  const has = (...ks) => ks.some(k => { const x = d[k]; return Array.isArray(x) ? x.length : x && typeof x === "object" ? Object.keys(x).length : x !== undefined && x !== null && x !== "" && x !== 0; });
  const fsec = (id, title, hint, def, body) => `<details class="fsec" data-fsec="${id}" ${(FO.has(id) ? FO.get(id) : def) ? "open" : ""}><summary><span class="fst"><h3>${title}</h3>${hint ? `<span class="ro">${esc(hint)}</span>` : ""}</span><span class="chev" aria-hidden="true">›</span></summary><div class="fbody">${body}</div></details>`;
  const spendHint = () => [d.ticketTotal ? money2(Number(d.ticketTotal)) + " tickets" : "", d.merchSpend ? money2(Number(d.merchSpend)) + " merch" : "", d.miles ? Math.round(dist(Number(d.miles))) + " " + distLbl() : ""].filter(Boolean).join(" · ");
  $("#sheetRoot").innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="Show details"><div class="panel">
    <div class="ptop"><button class="backlink" data-close>‹ Back</button>
      ${ro ? `<span class="ro">${S.openFriend ? esc(S.openFriend === ME.uid ? "Crew view of your show · read-only" : (FR[S.openFriend]?.name || "Friend") + "'s show · read-only") : "Read-only"}</span>` : `<span class="tagrow">${isNew ? "" : `<button class="btn ghost" data-viewmode>Cancel</button>`}<button class="btn red" data-save ${busy() ? "disabled" : ""}>${isNew?"Add show":"Save"}</button></span>`}</div>
    <div class="ptitle">${esc(headline(d) || "New show")}</div>
    <div class="psub">${esc([d.venue, d.city].filter(Boolean).join(" · "))}${d.date?` · ${esc(new Date(parse(d.date).dt).toLocaleDateString(undefined,{weekday:"short",month:"short",day:"numeric",year:"numeric"}))}`:""}</div>

    ${isNew && !ro ? `<div class="discnote">Tip: you can also find shows on <b>Discover</b> and add them in one tap. <button type="button" class="linkbtn" data-godisc="up">Upcoming tours</button> · <button type="button" class="linkbtn" data-godisc="past">Past shows</button></div>` : ""}
    <div class="sect"><h3>The bill</h3>
      <div class="grid2">
        <label class="field"><span class="lbl">Date</span><input id="f-date" type="date" value="${esc(d.date)}" ${ro?"disabled":""}></label>
        <label class="field"><span class="lbl">Tour name</span><input id="f-tour" value="${esc(d.tour||"")}" placeholder="Ex: Mega Monsters Tour" ${ro?"disabled":""}></label>
      </div>
      ${lineupFields(d, ro)}
      ${isNew && !ro ? `<div id="matchbox" class="matchbox" aria-live="polite" hidden></div>` : ""}
      <div class="grid2">
        <label class="field acwrap"><span class="lbl">Venue</span><input id="f-venue" data-ac="venue" autocomplete="off" value="${esc(d.venue||"")}" placeholder="Search or type a venue" ${ro?"disabled":""}><div class="acbox" hidden></div></label>
        <label class="field"><span class="lbl">City</span><input id="f-city" value="${esc(d.city||"")}" ${ro?"disabled":""}></label>
      </div>
      ${fsec("billmore", "More options", "Maybe, festival" + (up && !isNew ? ", add to calendar" : ""), d.unsure || isFest(d) || S.multiOpen, `
      <label style="display:flex;gap:8px;align-items:center"><input id="f-unsure" type="checkbox" ${d.unsure?"checked":""} ${ro?"disabled":""}> <span class="lbl">Not confirmed / maybe</span></label>
      <label style="display:flex;gap:8px;align-items:center"><input id="f-multi" type="checkbox" ${isFest(d)?"checked":""} ${ro?"disabled":""}> <span class="lbl">This is a festival</span></label>
      ${isFest(d) || S.multiOpen ? `<label class="field"><span class="lbl">Festival name</span><input id="f-festName" value="${esc(d.festName || "")}" placeholder="Ex: Sonic Temple" maxlength="80" ${ro?"disabled":""}></label>
        <label class="field"><span class="lbl">Last day (leave empty for a one-day festival)</span><input id="f-endDate" type="date" min="${esc(d.date)}" value="${esc(d.endDate||"")}" ${ro?"disabled":""}></label>
        <div class="ro">Add the whole bill above. After the festival you'll tick the bands you actually saw; only those count in your stats.</div>` : ""}
      ${!isNew && d.date && up ? `<div class="field"><span class="lbl">Add to calendar</span><div class="tagrow"><a class="btn" href="${esc(googleCalUrl(d))}" target="_blank" rel="noopener">Google Calendar</a><button class="btn" data-ics1>Apple / other (.ics)</button></div></div>` : ""}`)}
    </div>

    <div class="sect"><h3>${up ? "Going with" : "Went with"}</h3>
      <label class="field"><span class="lbl">Names, comma separated</span><input id="f-crew" value="${esc(crew(d).join(", "))}" placeholder="${up ? "Who's coming with you?" : "Who was in your crew?"}" ${ro?"disabled":""}></label>
      ${tagPicker(d, ro)}
      ${isNew && !ro ? famShare(d) : ""}
    </div>

    ${up ? `<div class="sect"><h3>Tickets and plans <span class="chip up">Upcoming</span></h3>
      <div class="grid2">
        <label class="field"><span class="lbl">Tickets bought</span><input id="f-ticketQty" type="number" min="0" step="1" inputmode="numeric" value="${esc(d.ticketQty??"")}" ${ro?"disabled":""}></label>
        <label class="field"><span class="lbl">Order total ${esc(CUR())} (with fees)</span><input id="f-ticketTotal" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(d.ticketTotal??(d.ticket!=null&&d.ticketQty==null?d.ticket:""))}" ${ro?"disabled":""}></label>
        <div class="field"><span class="lbl">Per ticket</span><div class="ro num" id="f-perTicket" style="padding:10px 0;font-size:18px">${perTicket(d)!=null?money2(perTicket(d)):"–"}</div></div>
        <label class="field"><span class="lbl">Merch ${esc(CUR())}</span><input id="f-merchSpend" type="number" min="0" step="1" inputmode="decimal" value="${esc(d.merchSpend??"")}" ${ro?"disabled":""}></label>
        <label class="field"><span class="lbl">Round-trip ${distLbl()} (est.)</span><input id="f-miles" type="number" min="0" step="1" value="${esc(d.miles!=null&&d.miles!==""?Math.round(dist(Number(d.miles))):"")}" ${ro?"disabled":""}></label>
      </div>
      <label class="field"><span class="lbl">Ticket or event link (optional)</span><input id="f-ticketUrl" type="url" inputmode="url" maxlength="400" value="${esc(d.ticketUrl||"")}" placeholder="https://…" ${ro?"disabled":""}></label>
      ${friendList().length && !ro ? `<div class="ro" style="margin-top:-4px">Your crew sees this show${isNew ? "" : " and the link"} in their Discover too, even if it isn't on Ticketmaster.</div>` : ""}
      <label class="field"><span class="lbl">Notes</span><textarea id="f-notes" ${ro?"disabled":""}>${esc(d.notes||"")}</textarea></label>
    </div>
    ${fsec("night", "After the show", "Rating, pit, where you stood, setlist. Fill these in once you've been.", has("rating", "pit", "spot", "best", "highlight", "setlist", "bandRatings"), `
      <div class="grid2">
        <div class="field"><span class="lbl">Rating${Number(d.rating) ? ` · ${fmtRating(Number(d.rating))}` : ""}</span><div class="picker" role="group" aria-label="Rating">${[1,2,3,4,5].map(i=>`<button data-rate="${i}" aria-pressed="${(Number(d.rating)||0)>=i-0.5}" aria-label="${i} skull${i>1?'s':''}" ${ro?"disabled":""}>${SKULLV(Number(d.rating)||0, i)}</button>`).join("")}</div></div>
        <div class="field"><span class="lbl">Pit intensity${Number(d.pit) ? ` · ${fmtRating(Number(d.pit))}` : ""}</span><div class="picker meter" role="group" aria-label="Pit intensity">${[1,2,3,4,5].map(i=>{ const pv = Number(d.pit)||0, c = `color-mix(in srgb, var(--blood) ${40+i*12}%, var(--rust))`; return `<button data-pit="${i}" aria-pressed="${pv>=i-0.5}" aria-label="Level ${i}" ${ro?"disabled":""}><i style="background:${pv>=i ? c : pv>=i-0.5 ? `linear-gradient(90deg, ${c} 50%, var(--slab) 50%)` : 'var(--slab)'}"></i></button>`; }).join("")}</div></div>
      </div>
      ${ro ? "" : `<div class="ro" style="margin-top:-4px">Tap a skull or bar again for a half, a third time to clear.</div>`}
      <div class="grid2">
        <label class="field"><span class="lbl">Where you stood</span><select id="f-spot" ${ro?"disabled":""}>${SPOTS.map(o=>`<option value="${esc(o)}" ${d.spot===o?"selected":""}>${o||"—"}</option>`).join("")}</select></label>
        <label class="field"><span class="lbl">Best band of the night</span><select id="f-best" ${ro?"disabled":""}><option value="">—</option>${(isFest(d) ? counted(d) : lineup(d)).map(b=>`<option ${d.best===b?"selected":""}>${esc(b)}</option>`).join("")}</select></label>
      </div>
      ${(isFest(d) ? counted(d) : lineup(d)).length > (isFest(d) ? 0 : 1) ? `<div class="field"><span class="lbl">Rate each band</span><div class="brates">${(isFest(d) ? counted(d) : lineup(d)).map(b => { const r = Number((d.bandRatings || {})[b]) || 0;
        return `<div class="brate"><span class="bn">${esc(b)}</span><span class="picker sm" role="group" aria-label="Rate ${esc(b)}">${[1,2,3,4,5].map(i => `<button data-brate="${esc(b)}|${i}" aria-pressed="${r>=i-0.5}" aria-label="${esc(b)} ${i}">${SKULLV(r, i)}</button>`).join("")}</span></div>`; }).join("")}</div></div>` : ""}
      <label class="field"><span class="lbl">Highlight moment</span><input id="f-highlight" value="${esc(d.highlight||"")}" placeholder="Ex: Wall of death during…" ${ro?"disabled":""}></label>
      <label class="field"><span class="lbl">Setlist notes</span><textarea id="f-setlist" placeholder="Ex: Opened with… closed with…" ${ro?"disabled":""}>${esc(d.setlist||"")}</textarea></label>
`)}` : `<div class="sect"><h3>The night</h3>
      <div class="grid2">
        <div class="field"><span class="lbl">Rating${Number(d.rating) ? ` · ${fmtRating(Number(d.rating))}` : ""}</span><div class="picker" role="group" aria-label="Rating">${[1,2,3,4,5].map(i=>`<button data-rate="${i}" aria-pressed="${(Number(d.rating)||0)>=i-0.5}" aria-label="${i} skull${i>1?'s':''}" ${ro?"disabled":""}>${SKULLV(Number(d.rating)||0, i)}</button>`).join("")}</div></div>
        <div class="field"><span class="lbl">Pit intensity${Number(d.pit) ? ` · ${fmtRating(Number(d.pit))}` : ""}</span><div class="picker meter" role="group" aria-label="Pit intensity">${[1,2,3,4,5].map(i=>{ const pv = Number(d.pit)||0, c = `color-mix(in srgb, var(--blood) ${40+i*12}%, var(--rust))`; return `<button data-pit="${i}" aria-pressed="${pv>=i-0.5}" aria-label="Level ${i}" ${ro?"disabled":""}><i style="background:${pv>=i ? c : pv>=i-0.5 ? `linear-gradient(90deg, ${c} 50%, var(--slab) 50%)` : 'var(--slab)'}"></i></button>`; }).join("")}</div></div>
      </div>
      ${ro ? "" : `<div class="ro" style="margin-top:-4px">Tap a skull or bar again for a half, a third time to clear.</div>`}
      <div class="grid2">
        <label class="field"><span class="lbl">Where you stood</span><select id="f-spot" ${ro?"disabled":""}>${SPOTS.map(o=>`<option value="${esc(o)}" ${d.spot===o?"selected":""}>${o||"—"}</option>`).join("")}</select></label>
        <label class="field"><span class="lbl">Best band of the night</span><select id="f-best" ${ro?"disabled":""}><option value="">—</option>${(isFest(d) ? counted(d) : lineup(d)).map(b=>`<option ${d.best===b?"selected":""}>${esc(b)}</option>`).join("")}</select></label>
      </div>
      ${(isFest(d) ? counted(d) : lineup(d)).length > (isFest(d) ? 0 : 1) ? `<div class="field"><span class="lbl">Rate each band</span><div class="brates">${(isFest(d) ? counted(d) : lineup(d)).map(b => { const r = Number((d.bandRatings || {})[b]) || 0;
        return `<div class="brate"><span class="bn">${esc(b)}</span><span class="picker sm" role="group" aria-label="Rate ${esc(b)}">${[1,2,3,4,5].map(i => `<button data-brate="${esc(b)}|${i}" aria-pressed="${r>=i-0.5}" aria-label="${esc(b)} ${i}">${SKULLV(r, i)}</button>`).join("")}</span></div>`; }).join("")}</div></div>` : ""}
      <label class="field"><span class="lbl">Highlight moment</span><input id="f-highlight" value="${esc(d.highlight||"")}" placeholder="Ex: Wall of death during…" ${ro?"disabled":""}></label>
    </div>
    ${fsec("notes", "Setlist and notes", "", has("setlist", "notes"), `
      <label class="field"><span class="lbl">Setlist notes</span><textarea id="f-setlist" placeholder="Ex: Opened with… closed with…" ${ro?"disabled":""}>${esc(d.setlist||"")}</textarea></label>
      <label class="field"><span class="lbl">Notes</span><textarea id="f-notes" ${ro?"disabled":""}>${esc(d.notes||"")}</textarea></label>
`)}
    ${fsec("spend", "Spend and travel", spendHint() || "Tickets, merch, miles", false, `
      <div class="grid2">
        <label class="field"><span class="lbl">Tickets bought</span><input id="f-ticketQty" type="number" min="0" step="1" inputmode="numeric" value="${esc(d.ticketQty??"")}" ${ro?"disabled":""}></label>
        <label class="field"><span class="lbl">Order total ${esc(CUR())} (with fees)</span><input id="f-ticketTotal" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(d.ticketTotal??(d.ticket!=null&&d.ticketQty==null?d.ticket:""))}" ${ro?"disabled":""}></label>
        <div class="field"><span class="lbl">Per ticket</span><div class="ro num" id="f-perTicket" style="padding:10px 0;font-size:18px">${perTicket(d)!=null?money2(perTicket(d)):"–"}</div></div>
        <label class="field"><span class="lbl">Merch ${esc(CUR())}</span><input id="f-merchSpend" type="number" min="0" step="1" inputmode="decimal" value="${esc(d.merchSpend??"")}" ${ro?"disabled":""}></label>
        <label class="field"><span class="lbl">Round-trip ${distLbl()} (est.)</span><input id="f-miles" type="number" min="0" step="1" value="${esc(d.miles!=null&&d.miles!==""?Math.round(dist(Number(d.miles))):"")}" ${ro?"disabled":""}></label>
      </div>
`)}`}

    <div class="sect"><h3>Tour poster</h3>
      <div class="poster">
        ${d.poster ? `<button class="posterbox" data-lbi="0" aria-label="View poster"><img src="${src(pid(d.poster))}" alt="Tour poster"></button>`
          : `<div class="posterbox"><span class="lbl">No poster yet</span></div>`}
        <div class="ro">${S.openFriend ? "" : assets && !isNew ? `<label class="btn">${d.poster?"Replace poster":"Upload poster"}<input class="vh" type="file" data-upkind="poster" accept="image/*,.heic,.heif" aria-label="Upload poster"></label>` : isNew ? "Save the show first, then add a poster." : ""}</div>
      </div>
    </div>
    ${up ? fsec("media", "Photos and merch haul", "For after the show", has("photos", "merch"), media) : media}

    ${!isNew && !ro ? `<div class="sect"><div><button class="btn warn" data-del>Delete show</button>${draft.linkId && friendList().some(f=>f.family) ? `<div class="ro" style="margin-top:6px">Deletes it from your log only. Your Crew Family keeps theirs.</div>` : ""}</div></div>` : ""}
  </div></div>`;
  const sh = $("#sheetRoot .sheet"); if (sh && !fresh) sh.scrollTop = scroll;
  if (!S.formWas && !ro) S.formWas = formNow(true); // what the form held when it opened, to know if anything would be lost
}

function readForm(){
  if (!$("#f-date")) return;
  const v = id => $("#"+id)?.value ?? "";
  const list = s => s.split(",").map(x=>x.trim()).filter(Boolean);
  const n = s => s === "" ? null : Number(s);
  Object.assign(draft, {
    date: v("f-date"), tour: v("f-tour").trim(), lineup: [...document.querySelectorAll(".lu-in")].map(x => x.value.trim()).filter(Boolean), venue: v("f-venue").trim(), city: v("f-city").trim(),
    unsure: !!$("#f-unsure")?.checked, coHead: !!$("#f-cohead")?.checked, endDate: ($("#f-multi")?.checked && v("f-endDate") > v("f-date")) ? v("f-endDate") : "", fest: !!$("#f-multi")?.checked, festName: $("#f-multi")?.checked ? (v("f-festName") || "").trim().slice(0, 80) : "", wentWith: list(v("f-crew")), spot: v("f-spot"), best: v("f-best"),
    highlight: v("f-highlight").trim(), setlist: v("f-setlist"), notes: v("f-notes"),
    ticketQty: n(v("f-ticketQty")), ticketTotal: n(v("f-ticketTotal")), merchSpend: n(v("f-merchSpend")), miles: (x => x == null ? null : KM() ? Math.round(x / 1.609344) : x)(n(v("f-miles"))),
  });
  if ($("#f-ticketUrl")) { const t = v("f-ticketUrl").trim(); draft.ticketUrl = webUrl(t) || (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(t) ? webUrl("https://" + t) : ""); }
  draft.ticket = perTicket({ ticketQty: draft.ticketQty, ticketTotal: draft.ticketTotal });
  draft.tagged = tagsOf(draft).filter(t => draft.wentWith.some(n => ieq(n, t.name)));
  draft.taggedUids = [...new Set(draft.tagged.map(t => t.uid))];
  // New show: Crew Family members unticked here don't get a copy in their log.
  if (draft.id === "__new" && document.querySelector("[data-famshare]")) draft.familySkip = [...document.querySelectorAll("[data-famshare]")].filter(c => !c.checked).map(c => c.dataset.famshare);
}
// What you can fill in on the form, as one string: read without touching the draft, empty the same as not there.
const FORM_KEYS = ["date", "tour", "lineup", "venue", "city", "unsure", "coHead", "endDate", "fest", "festName", "wentWith", "taggedUids", "spot", "best", "highlight", "setlist", "notes", "ticketQty", "ticketTotal", "merchSpend", "miles", "ticketUrl", "rating", "pit", "bandRatings", "familySkip"];
function formNow(keepAll){
  const keep = draft, o = {}; draft = { ...keep }; try { readForm(); for (const k of FORM_KEYS) { const v = draft[k]; if (v && !(typeof v === "object" && !Object.keys(v).length)) o[k] = v; } if (keepAll) { S.formDoc = JSON.parse(JSON.stringify(draft)); S.formRaw = JSON.parse(JSON.stringify(keep)); } } finally { draft = keep; }
  return stable(o);
}
// Crew Family on a new show: everyone ticked by default; untick someone to keep it out of their log.
function famShare(d){
  const fam = friendList().filter(f => f.family); if (!fam.length) return "";
  const skip = d.familySkip || [];
  return `<div class="field famshare"><span class="lbl">Crew Family</span>${fam.map(f => `<label class="fcheck"><input type="checkbox" data-famshare="${esc(f.uid)}" ${skip.includes(f.uid) ? "" : "checked"}> <span>Add to ${esc(crewLabel(f))}'s log too</span></label>`).join("")}<div class="ro">Untick anyone who wasn't there. They won't get a copy.</div></div>`;
}

/* Saving an edit writes only what you changed since the form opened, so a change you made on another phone meanwhile stays.
   raw: the show as it was stored when the form opened. was: the same, as the form filled it in. mine: the form now. now: the show as it
   is in the log. Fields that only make sense together are written together: an older festival has a last day but no fest, and an older
   show one ticket price but no total, so the form's own reading of them has to go along. */
const TOGETHER = [["date", "endDate", "fest", "festName"], ["ticketQty", "ticketTotal", "ticket"], ["wentWith", "tagged", "taggedUids"]];
const mergeList = (was, mine, now, key = x => String(x).trim().toLowerCase()) => { const has = (l, x) => l.some(y => key(y) === key(x)); return [...mine.filter(x => has(now, x) || !has(was, x)), ...now.filter(x => !has(was, x) && !has(mine, x))]; };
// Two bills go together when the headliner is the same and the other phone only added bands or only took some off (a new spelling is both).
function mergeBill(was, mine, now){
  const k = x => String(x).trim().toLowerCase(), less = (a, b) => a.some(x => !b.some(y => k(y) === k(x)));
  if (!was.length || !mine.length || !now.length || k(mine[0]) !== k(was[0]) || k(now[0]) !== k(was[0]) || (less(was, now) && less(now, was)) || (less(was, mine) && less(mine, was))) return null;
  return mergeList(was, mine, now);
}
function showChanges(raw, was, mine, now){
  const out = {}, same = (a, b) => stable(a ?? null) === stable(b ?? null), val = k => mine[k] === undefined ? null : mine[k], todo = new Set(); let clash = false;
  for (const k of new Set([...Object.keys(was), ...Object.keys(mine)])) if (k !== "id" && !same(was[k], mine[k])) todo.add(k);
  for (const g of TOGETHER) if (g.some(k => todo.has(k))) for (const k of g) if (!todo.has(k) && same(raw[k], now[k]) && !(val(k) === null && now[k] === undefined)) out[k] = val(k);
  for (const k of todo) { const v = val(k);
    if (same(raw[k], now[k]) || same(v, now[k])) out[k] = v;
    else if (k === "lineup") { const l = mergeBill(was[k] || [], v || [], now[k] || []); out[k] = l || v; if (!l) clash = true; }
    else if (k === "wentWith" || k === "taggedUids") out[k] = mergeList(was[k] || [], v || [], now[k] || []);
    else if (k === "tagged") out[k] = mergeList(was[k] || [], v || [], now[k] || [], t => t.uid);
    else if (k === "bandRatings") { const r = out[k] = { ...(now[k] || {}) }; for (const b of new Set([...Object.keys(was[k] || {}), ...Object.keys(v || {})])) if (!same((was[k] || {})[b], (v || {})[b])) { if ((v || {})[b]) r[b] = v[b]; else delete r[b]; } }
    else { out[k] = v; if (k !== "ticket") clash = true; } }
  if ("ticket" in out) { const p = { ...now, ...out }; out.ticket = perTicket({ ticketQty: p.ticketQty, ticketTotal: p.ticketTotal }) ?? null; } // from what both phones have now
  for (const k of Object.keys(out)) if (same(out[k], now[k])) delete out[k];
  return { out, clash };
}
async function save(){
  if (!db || busy()) return;
  readForm();
  if (!draft.date || !lineup(draft).length) { toast("Add a date and at least one band"); return; }
  const mine = draft, was = S.formDoc, raw = S.formRaw; SAVES.add(mine); renderSheet(); // you may leave while it saves (offline that can take long)
  let body = {...draft}; delete body.id; const posterFrom = body.posterFrom; delete body.posterFrom;
  const prev = S.shows.find(x => x.id === mine.id), ch = prev && was && was.id === mine.id ? showChanges(raw, was, mine, prev) : null, part = ch ? ch.out : body;
  // When the rating changes, note it for your crew's feed ("rated").
  if (Number(part.rating) > 0 && (!prev || Number(prev.rating) !== Number(part.rating))) part.ratedAt = Date.now();
  if (prev && part.date && prev.date !== part.date) { part.cancelled = null; part.stillOn = null; } // moved to a new date: it's on again
  if (ch && Object.keys(part).length && prev.addedBy && prev.addedBy !== ME.uid && !prev.familyOk) part.ownEdit = Date.now(); // a Crew Family copy you've worked on stays when they leave
  if (ch) { const { id, ...now } = prev; body = { ...now, ...part }; }
  try {
    if (mine.id === "__new") { body.addedAt = Date.now(); const ref = await addDoc(myShows(), body); mine.id = ref.id; if (draft === mine) S.open = ref.id; delete mine.posterFrom; toast("Show added"); if (posterFrom) finishCopiedPoster(ref.id, posterFrom); }
    else {
      if (!ch) await setDoc(myShow(mine.id), body); // deleted on another phone meanwhile: what you typed brings it back
      else if (Object.keys(part).length) { await saveMine(mine.id, part); pushShared(body); }
      for (const k of Object.keys(mine)) if (k !== "id" && !(k in body)) delete mine[k]; // the show as it's stored now, so the next Edit starts from that
      Object.assign(mine, body); ch && ch.clash ? toast("Saved. It was changed somewhere else too. Yours is the one kept.", 4500) : toast("Saved"); if (!ch) pushShared(body);
    }
    if (draft === mine) S.editing = false; clearTimeout(checkNewPatches.t); checkNewPatches.t = setTimeout(checkNewPatches, 1600);
    if (!body.poster && !body.posterSkip) { const saved = { ...body, id: mine.id }; setTimeout(() => offerPoster(saved, true), 700); }
  } catch(e){ handleWriteErr(e); }
  SAVES.delete(mine); if (draft === mine) renderSheet(true);
}

function handleWriteErr(e){
  console.error(e);
  if (e && e.code === "permission-denied") toast("Not allowed — check the Firestore rules are published", 4000);
  else if (e && e.code === "unavailable") toast("You're offline — it'll sync when you reconnect", 3500);
  else toast("Couldn't save — try again");
}

async function del(){
  const s = S.shows.find(x=>x.id===draft.id); if (!s) return;
  try { await deleteDoc(myShow(s.id)); } catch(e){ handleWriteErr(e); return; }
  const files = [!s.linkId && s.poster && s.poster.path, ...items(s,"photos").flatMap(m=>[m.path, m.thumbPath]), ...items(s,"merch").flatMap(m=>[m.path, m.thumbPath])].filter(Boolean);
  const { id, ...data } = JSON.parse(JSON.stringify(s));
  closeSheet();
  toastUndo(`Deleted ${headline(s) || "show"}`, async () => { await setDoc(myShow(id), data); toast("Show restored"); }, async () => { for (const p of files) await removeFile(p); });
}

/* ---------- Uploads ---------- */
/* ---------- Photo compressor ----------
   Every photo is re-encoded before upload: longest side capped, quality stepped down until
   it fits the target size, WebP where the browser can write it (else JPEG). Re-encoding also
   strips hidden metadata such as GPS location. iPhone HEIC photos are converted first. */
const COMPRESS = { maxSide: 2048, posterSide: 2400, target: 900 * 1024, minQ: 0.55 };
const fmtBytes = n => n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
const isHeic = f => /image\/hei[cf]/i.test(f.type) || /\.(heic|heif)$/i.test(f.name || "");
let webpOK = null;
async function canWebp(){
  if (webpOK !== null) return webpOK;
  try { const c = document.createElement("canvas"); c.width = c.height = 2; const b = await new Promise(r => c.toBlob(r, "image/webp", 0.8)); webpOK = !!b && b.type === "image/webp"; }
  catch (_) { webpOK = false; }
  return webpOK;
}
function loadScript(src){ return new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }
async function decodeImage(blob){
  if (window.createImageBitmap) { try { return await createImageBitmap(blob, { imageOrientation: "from-image" }); } catch (_) {} }
  const url = URL.createObjectURL(blob);
  try { return await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; }); }
  finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
async function heicToJpeg(file){
  if (!window.heic2any) await loadScript("https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js");
  const out = await window.heic2any({ blob: file, toType: "image/jpeg", quality: 0.9 });
  return Array.isArray(out) ? out[0] : out;
}
async function compress(file, kind){
  if (/image\/gif/.test(file.type)) return file; // keep animation
  let src = file, img;
  try { img = await decodeImage(src); }
  catch (e) { if (!isHeic(file)) throw e; src = await heicToJpeg(file); img = await decodeImage(src); }
  const w = img.width || img.naturalWidth, h = img.height || img.naturalHeight;
  const side = kind === "poster" ? COMPRESS.posterSide : COMPRESS.maxSide;
  const sc = Math.min(1, side / Math.max(w, h));
  const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w * sc)); c.height = Math.max(1, Math.round(h * sc));
  const ctx = c.getContext("2d"); ctx.imageSmoothingQuality = "high"; ctx.drawImage(img, 0, 0, c.width, c.height);
  if (img.close) img.close();
  const type = (await canWebp()) ? "image/webp" : "image/jpeg";
  let q = 0.86, blob = null;
  for (;;) {
    blob = await new Promise(r => c.toBlob(r, type, q));
    if (!blob || blob.size <= COMPRESS.target || q <= COMPRESS.minQ) break;
    q = Math.max(COMPRESS.minQ, q - 0.08);
  }
  if (!blob) return file;
  // Only keep the original if it's already a small, metadata-free-safe format and smaller
  return blob.size < file.size || isHeic(file) || file.size > COMPRESS.target ? blob : (file.type === "image/png" || file.type === "image/webp" || file.type === "image/jpeg" ? blob : file);
}

// A small copy (480 px) for grids and cards, so lists don't download full-size photos.
async function makeThumb(blob, canvasIn){
  let c = canvasIn;
  if (!c) { const img = await decodeImage(blob); const w = img.width || img.naturalWidth, h = img.height || img.naturalHeight, sc = Math.min(1, 480 / Math.max(w, h));
    c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w * sc)); c.height = Math.max(1, Math.round(h * sc)); const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(img, 0, 0, c.width, c.height); if (img.close) img.close(); }
  else if (Math.max(c.width, c.height) > 480) { const sc = 480 / Math.max(c.width, c.height), d = document.createElement("canvas"); d.width = Math.round(c.width * sc); d.height = Math.round(c.height * sc); const x = d.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(c, 0, 0, d.width, d.height); c = d; }
  return await new Promise(r => c.toBlob(r, "image/webp", 0.72)) || await new Promise(r => c.toBlob(r, "image/jpeg", 0.72));
}
function isVideo(f){ return /^video\//.test(f.type) || /\.(mp4|m4v|mov|webm)$/i.test(f.name||""); }
function videoType(f){ return f.type && /^video\//.test(f.type) ? f.type : /\.webm$/i.test(f.name||"") ? "video/webm" : /\.mov$/i.test(f.name||"") ? "video/quicktime" : "video/mp4"; }
const MAX_VIDEO_SECS = 60, MAX_VIDEO_BYTES = 100 * 1024 * 1024;
// Read a video's length and grab a frame for its thumbnail (some formats can't be drawn on some phones: then no thumbnail).
function videoMeta(file){
  return new Promise(resolve => {
    const v = document.createElement("video"), url = URL.createObjectURL(file); let done = false;
    const finish = (dur, thumb) => { if (done) return; done = true; URL.revokeObjectURL(url); resolve({ dur, thumb }); };
    v.preload = "metadata"; v.muted = true; v.playsInline = true; v.src = url;
    v.onloadedmetadata = () => { const d = v.duration; if (!isFinite(d)) { finish(0, null); return; } try { v.currentTime = Math.min(1, d / 3); } catch (_) { finish(d, null); } };
    v.onseeked = () => { try { const w = Math.min(640, v.videoWidth || 640), h = Math.round(w * ((v.videoHeight || 360) / (v.videoWidth || 640))); const c = document.createElement("canvas"); c.width = w; c.height = h;
      c.getContext("2d").drawImage(v, 0, 0, w, h); c.toBlob(b => finish(v.duration, b && b.size > 2000 ? b : null), "image/jpeg", 0.8); } catch (_) { finish(v.duration, null); } };
    v.onerror = () => finish(0, null);
    setTimeout(() => finish(isFinite(v.duration) ? v.duration : 0, null), 8000);
  });
}
const ACCEPT_MEDIA = "image/*,.heic,.heif,video/*,.mov,.mp4,.m4v,.webm";
function handleFiles(kind, files){
  if (!draft || !assets) return;
  const vids = files.filter(isVideo).length;
  if (kind !== "photos") files = files.filter(f => !isVideo(f));
  if (!files.length) { toast(vids ? "Videos go in Show photos" : "Nothing selected", 3500); return; }
  const nv = files.filter(isVideo).length, ni = files.length - nv;
  toast([ni ? `${ni} photo${ni > 1 ? "s" : ""}` : "", nv ? `${nv} video${nv > 1 ? "s" : ""}` : ""].filter(Boolean).join(" and ") + " ready", 2500);
  const lu = lineup(draft), crew = mediaCrew(draft);
  if (kind === "poster" || (!lu.length && !crew.length)) return doUpload(kind, files, files.map(() => ({ bands: [], people: [] })));
  tagModal(files, lu, crew, tags => doUpload(kind, files, tags));
}
// Crew you can tag in a photo: people already tagged on the show first, then the rest of your crew.
function mediaCrew(d){
  const on = new Set(tagsOf(d || {}).map(t => t.uid));
  return friendList().filter(f => on.has(f.uid) || canSee(settingsOf(f), "tagMe", f)).sort((a, b) => on.has(b.uid) - on.has(a.uid) || String(a.name).localeCompare(String(b.name))).slice(0, 16);
}

// Tag bands and crew in new photos/videos. With several files, each one can be tagged on its own;
// the "All" row tags every file at once. Any number of tags per file.
function tagModal(files, lu, crew, onGo){
  const one = lu.length === 1 ? [lu[0]] : [];
  const T = files.map(() => ({ bands: new Set(one), people: new Set() }));
  const urls = files.map(f => isVideo(f) ? "" : URL.createObjectURL(f));
  const multi = files.length > 1;
  const chips = (i, set, list, attr, label) => list.map(x => { const v = typeof x === "string" ? x : x.uid, l = typeof x === "string" ? x : personLabel(x.uid, "@" + x.handle);
    const on = i === "all" ? T.every(t => t[set].has(v)) : T[i][set].has(v);
    return `<button class="tagbtn${set === "people" ? " ptag" : ""}" data-${attr}="${i}|${esc(v)}" aria-pressed="${on}">${set === "people" ? "@ " : ""}${esc(l)}</button>`; }).join("");
  const row = i => `${lu.length ? `<div class="tagrow">${chips(i, "bands", lu, "mtb", "")}</div>` : ""}${crew.length ? `<div class="tagrow">${chips(i, "people", crew, "mtp", "")}</div>` : ""}`;
  const draw = () => {
    const vids = files.filter(isVideo).length, imgs = files.length - vids;
    $("#modalRoot").innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Tag bands and crew"><div class="mbox tagmodal">
      <h3>Who's in ${multi ? "these" : "this"}?</h3>
      <div class="ro">${[imgs ? `${imgs} photo${imgs > 1 ? "s" : ""}` : "", vids ? `${vids} video${vids > 1 ? "s" : ""}` : ""].filter(Boolean).join(" and ")}. Tag the bands and crew in ${multi ? "each one" : "it"}. Crew you tag can add it to their own log of this show.</div>
      ${multi ? `<div class="tmall"><div class="lbl">All ${files.length}</div>${row("all")}</div>` : ""}
      <div class="tmlist">${files.map((f, i) => `<div class="tmrow">${multi ? `<div class="tmthumb">${urls[i] ? `<img src="${urls[i]}" alt="">` : `<span>▶</span>`}</div>` : ""}<div class="tmtags">${multi ? `<div class="lbl">${isVideo(f) ? "Video" : "Photo"} ${i + 1}</div>` : ""}${row(i)}</div></div>`).join("")}</div>
      <div class="mbtns"><button class="btn ghost" data-mcancel>Cancel</button><button class="btn red" data-mgo>Upload</button></div>
    </div></div>`;
    const root = $("#modalRoot");
    const toggle = (attr, set) => root.querySelectorAll(`[data-${attr}]`).forEach(btn => btn.onclick = () => {
      const [i, v] = [btn.dataset[attr].slice(0, btn.dataset[attr].indexOf("|")), btn.dataset[attr].slice(btn.dataset[attr].indexOf("|") + 1)];
      if (i === "all") { const all = T.every(t => t[set].has(v)); T.forEach(t => all ? t[set].delete(v) : t[set].add(v)); }
      else { const t = T[Number(i)][set]; t.has(v) ? t.delete(v) : t.add(v); }
      const st = root.querySelector(".tmlist").scrollTop; draw(); root.querySelector(".tmlist").scrollTop = st; });
    toggle("mtb", "bands"); toggle("mtp", "people");
    const done = () => urls.forEach(u => u && URL.revokeObjectURL(u));
    root.querySelector("[data-mcancel]").onclick = () => { done(); root.innerHTML = ""; };
    root.querySelector("[data-mgo]").onclick = () => { done(); root.innerHTML = "";
      onGo(T.map(t => ({ bands: [...t.bands], people: [...t.people].map(uid => ({ uid, name: (FR[uid] && (FR[uid].name || FR[uid].handle)) || "" })) }))); };
  };
  draw();
}

async function doUpload(kind, files, tags){
  const tagFor = i => (Array.isArray(tags) ? tags[i] : null) || { bands: Array.isArray(tags) && typeof tags[0] === "string" ? tags : [], people: [] };
  const showId = draft && draft.id; if (!showId || showId === "__new") return;
  const out = []; let skipped = 0, n = 0, before = 0, after = 0;
  let tooLong = 0, tooBig = 0;
  for (const f of files) {
    n++;
    const { bands, people } = tagFor(n - 1), ppl = people && people.length ? { people } : {};
    if (isVideo(f)) {
      try {
        if (f.size > MAX_VIDEO_BYTES) { tooBig++; skipped++; continue; }
        toast(`Checking video ${n} of ${files.length}…`, 60000);
        const meta = await videoMeta(f);
        if (meta.dur > MAX_VIDEO_SECS + 1) { tooLong++; skipped++; continue; }
        const v = await putVideo(f, showId, pct => toast(`Uploading video ${n} of ${files.length}… ${pct}%`, 60000));
        let thumb = null; if (meta.thumb) try { thumb = await putImage(meta.thumb, showId, "thumb"); } catch (_) {}
        out.push({ url: v.url, path: v.path, type: "video", bands, ...ppl, dur: Math.round(meta.dur || 0), ...(thumb ? { thumb: thumb.url, thumbPath: thumb.path } : {}) });
        before += f.size; after += f.size;
      } catch (e) { skipped++; console.error(e); if (e?.code === "storage/unauthorized") { toast("Video upload blocked. Storage rules may still be updating; try again in a minute.", 5000); break; } }
      continue;
    }
    toast(`Compressing & uploading ${n} of ${files.length}…`, 60000);
    try {
      const b = await compress(f, kind);
      before += f.size; after += b.size;
      if (b.size > MAX_BYTES) { skipped++; continue; }
      const [r, th] = await Promise.all([putImage(b, showId, kind), kind === "poster" ? null : makeThumb(b).then(t => t && putImage(t, showId, "thumb")).catch(() => null)]);
      out.push({ url: r.url, path: r.path, type: "image", bands, ...ppl, ...(th ? { thumb: th.url, thumbPath: th.path } : {}) });
    } catch(e){
      skipped++;
      console.error(e);
      if (e?.code === "storage/unauthorized") { toast("Upload blocked — check the Storage rules are published", 5000); break; }
      if (e?.code === "storage/quota-exceeded") { toast("Storage quota reached", 4000); break; }
    }
  }
  const why = [tooLong ? `${tooLong} video${tooLong > 1 ? "s" : ""} over ${MAX_VIDEO_SECS} seconds` : "", tooBig ? `${tooBig} video${tooBig > 1 ? "s" : ""} over 100 MB` : ""].filter(Boolean).join(", ");
  if (!out.length) { toast(why ? `Nothing uploaded: ${why}. Trim it on your phone and try again.` : skipped ? "Nothing uploaded. Use photos under 20 MB, or videos up to 60 seconds." : "Nothing uploaded", 6000); return; }
  const s = S.shows.find(x=>x.id===showId); if (!s) return;
  const old = s.poster;
  const patch = kind === "poster" ? { poster: { url: out[0].url, path: out[0].path }, posterAt: Date.now() } : { [kind]: [...items(s,kind), ...out], ...(kind === "photos" ? { photosAt: Date.now() } : {}) };
  try {
    await updateDoc(myShow(s.id), patch); if (draft && draft.id === s.id) { readForm(); Object.assign(draft, patch); renderSheet(); }
    const saved = before > after ? ` · ${fmtBytes(before)} → ${fmtBytes(after)}` : "";
    toast(skipped ? `Added ${out.length}${saved}. Skipped ${why || `${skipped} that couldn't upload`}.` : `Added ${out.length}${saved}`, skipped ? 6000 : 3500);
    if (kind === "poster") { await pushPoster(s, patch.poster); if (old && old.path) await removeFile(old.path); }
    if (typeof PTS !== "undefined" && (PTS.groups.length || PTS.loose.length)) setTimeout(ptsModal, 900); // more photos waiting for other shows
  } catch(e){ handleWriteErr(e); }
}

/* ---------- Lightbox ---------- */
let LB = null; // { list, i, confirm }
/* The small copy from the grid shows at once and the full photo replaces it when it's ready. The full one starts loading
   as your finger goes down, and the photos either side load once the current one is in. FULL keeps the last few ready. */
const FULL = new Map();
function fullPhoto(u){
  let f = FULL.get(u); if (f) { FULL.delete(u); FULL.set(u, f); return f; }
  const im = new Image(); im.decoding = "async"; f = { im, ok: false }; im.src = u;
  f.ready = new Promise((res, rej) => { im.onload = res; im.onerror = rej; }).then(() => im.decode ? im.decode().catch(() => {}) : 0).then(() => { f.ok = true; }, e => { FULL.delete(u); throw e; }); f.ready.catch(() => {});
  FULL.set(u, f); while (FULL.size > 6) FULL.delete(FULL.keys().next().value); return f;
}
// Puts the loaded photo itself on screen (not a second <img> with the same address, which can blink), keeping any zoom.
let LBTOUCH = false;
function lbSwap(old, im, keep){
  const z = keep && ZOOM.get(old); ZOOM.delete(im); if (z) ZOOM.set(im, z); im.style.cssText = keep ? old.style.cssText : ""; im.className = keep && old.classList.contains("zoomed") ? "zoomed" : ""; im.alt = ""; im.dataset.zoom = ""; old.replaceWith(im);
}
const isPhoto = e => !!(e && e.it && e.it.type !== "video" && e.it.id);
function lbFull(){
  const e = LB && LB.list[LB.i]; if (!isPhoto(e)) return; const u = src(e.it.id), near = () => { if (LB && LB.list[LB.i] === e) for (const x of [LB.list[LB.i + 1], LB.list[LB.i - 1]]) if (isPhoto(x)) fullPhoto(src(x.it.id)); }, f = fullPhoto(u); if (f.ok) { const i = $("#lbRoot .lbimg img"); if (i) lbSwap(i, f.im); return near(); }
  const here = () => { const i = $("#lbRoot .lbimg img"); return i && i.dataset.full === u ? i : null; }, slow = setTimeout(() => { const i = here(); if (i) i.parentNode.classList.add("wait"); }, 350);
  const swap = () => { const i = here(); if (!i) return; if (LBTOUCH) return setTimeout(swap, 120); i.parentNode.classList.remove("wait"); lbSwap(i, f.im, true); }; // never under a finger mid-pinch
  f.ready.then(() => { clearTimeout(slow); swap(); near(); },
    () => { clearTimeout(slow); const i = here(); if (i) { i.parentNode.classList.remove("wait"); toast("Couldn't load the full photo. Check your connection and try again.", 4000); } });
}
document.addEventListener("pointerdown", e => { const t = e.target.closest && e.target.closest("[data-lbi]"); if (!t) return; const x = (S.open ? SHEET_LIST : VIEW_LIST)[Number(t.dataset.lbi)]; if (isPhoto(x)) fullPhoto(src(x.it.id)); }, { passive: true });
function closeLightbox(){ LB = null; $("#lbRoot").innerHTML = ""; }
function openLightbox(list, i){ if (!list[i]) return; LB = { list, i, confirm: false }; drawLB(); }

function drawLB(){
  if (!LB) return;
  const e = LB.list[LB.i]; if (!e) { closeLightbox(); return; }
  const s = (S.openFriend ? null : S.shows.find(x=>x.id===e.show.id)) || e.show;
  const canEdit = !!assets && S.canWrite && !S.openFriend && !e.owner;
  const tagEditable = canEdit && e.kind !== "poster";
  const lu = lineup(s), bands = e.it.bands || [], ppl = (e.it.people || []), owner = e.owner || (ME && ME.uid);
  const rot = Number(e.it.rot) || 0, rs = rot ? ` style="transform:rotate(${rot}deg)" class="rot${rot}"` : "";
  const media = e.it.type === "video"
    ? `<video src="${src(e.it.id)}" data-zoom controls playsinline preload="metadata"${e.it.thumb ? ` poster="${esc(src(e.it.thumb))}"` : ""}${rs}></video>`
    : (u => FULL.get(u) && FULL.get(u).ok ? `<img src="${esc(u)}" alt="" data-zoom>` : `<img${e.it.thumb ? ` src="${esc(src(e.it.thumb))}"` : ""} class="lq" data-full="${esc(u)}" alt="" data-zoom>`)(src(e.it.id));
  const pplShown = ppl.filter(p => !mediaDeclined(p.uid, owner, s.id));
  const crewRow = tagEditable ? mediaCrew(s) : [];
  $("#lbRoot").innerHTML = `<div class="lightbox" role="dialog" aria-modal="true" aria-label="Media viewer">
    <div class="lt"><button class="btn ghost" data-lbclose>Close</button>
      <span class="lbl num">${LB.i+1} / ${LB.list.length}</span>
      <span style="display:flex;gap:8px">${!S.open && (!e.owner || FR[e.owner]) ? `<button class="btn" data-lbshow>Open show</button>` : ""}
      ${canEdit && e.kind !== "poster" && e.it.type !== "video" ? `<button class="btn${s.cover && s.cover.id === e.it.id ? " on" : ""}" data-lbcover aria-pressed="${!!(s.cover && s.cover.id === e.it.id)}">${s.cover && s.cover.id === e.it.id ? "✓ Cover" : "Use as cover"}</button>` : ""}
      ${canEdit ? `<button class="btn" data-lbrot aria-label="Rotate 90 degrees">⟳ Rotate</button><button class="btn warn" data-lbdel>${LB.confirm?"Tap again to remove":"Remove"}</button>` : ""}</span></div>
    <div class="lbimg">${media}
      ${LB.i>0?`<button class="lbnav p" data-lbprev aria-label="Previous">‹</button>`:""}
      ${LB.i<LB.list.length-1?`<button class="lbnav n" data-lbnext aria-label="Next">›</button>`:""}</div>
    <div class="lbcap">
      <div class="c1">${esc(e.kind==="poster" ? "Tour poster · " + (lu[0]||"") : bands.length ? bands.join(" · ") : (lu[0] || "Show"))}</div>
      <div class="c2">${esc([kindLabel(e), fmtDate(s.date), s.venue, e.owner && FR[e.owner] ? "from " + personLabel(e.owner, "@" + FR[e.owner].handle) : ""].filter(Boolean).join(" · "))}</div>
      ${pplShown.length && !tagEditable ? `<div class="c2">With ${pplShown.map(p => esc(personLabel(p.uid, p.name))).join(", ")}</div>` : ""}
      ${tagEditable && lu.length ? `<div class="tagrow"><span class="lbl">Tag:</span>${lu.map(b=>`<button class="tagbtn" data-lbtag="${esc(b)}" aria-pressed="${bands.some(x=>ieq(x,b))}">${esc(b)}</button>`).join("")}</div>` : ""}
      ${tagEditable && crewRow.length ? `<div class="tagrow"><span class="lbl">Crew:</span>${crewRow.map(f => `<button class="tagbtn ptag${mediaDeclined(f.uid, owner, s.id) && ppl.some(p => p.uid === f.uid) ? " tagno" : ""}" data-lbppl="${esc(f.uid)}" aria-pressed="${ppl.some(p => p.uid === f.uid)}">@ ${esc(personLabel(f.uid, "@" + f.handle))}</button>`).join("")}</div>` : ""}
    </div></div>`;
  lbFull();
}

async function retag(band){
  const e = LB.list[LB.i]; const s = S.shows.find(x=>x.id===e.show.id); if (!s) return;
  const cur = e.it.bands || [];
  const next = cur.some(x=>ieq(x,band)) ? cur.filter(x=>!ieq(x,band)) : [...cur, band];
  const arr = items(s, e.kind).map(m => m.id === e.it.id ? { ...m, bands: next } : m);
  try { await updateDoc(myShow(s.id), { [e.kind]: arr }); e.it = { ...e.it, bands: next }; if (draft && draft.id === s.id) draft[e.kind] = arr; drawLB(); }
  catch(err){ handleWriteErr(err); }
}

async function retagPerson(uid){
  const e = LB.list[LB.i]; const s = S.shows.find(x => x.id === e.show.id); if (!s) return;
  const cur = e.it.people || [], f = FR[uid];
  const next = cur.some(p => p.uid === uid) ? cur.filter(p => p.uid !== uid) : [...cur, { uid, name: (f && (f.name || f.handle)) || "" }];
  const arr = items(s, e.kind).map(m => m.id === e.it.id ? { ...m, people: next } : m);
  try { await updateDoc(myShow(s.id), { [e.kind]: arr }); e.it = { ...e.it, people: next }; if (draft && draft.id === s.id) draft[e.kind] = arr; drawLB(); }
  catch (err) { handleWriteErr(err); }
}
// Rotate 90° clockwise. Photos are redrawn and re-saved; videos keep a rotation setting applied when they play.
async function rotateMedia(){
  const e = LB.list[LB.i]; const s = S.shows.find(x => x.id === e.show.id); if (!s || LB.busy) return;
  const field = e.kind === "poster" ? "poster" : e.kind;
  const save = async upd => { const patch = field === "poster" ? { poster: { ...s.poster, ...upd } } : { [field]: items(s, field).map(m => m.id === e.it.id ? { ...m, ...upd } : m) };
    await updateDoc(myShow(s.id), patch); if (draft && draft.id === s.id) Object.assign(draft, patch); };
  LB.busy = true;
  try {
    if (e.it.type === "video") { const rot = ((Number(e.it.rot) || 0) + 90) % 360; await save({ rot }); e.it = { ...e.it, rot }; }
    else {
      toast("Rotating…", 8000);
      const im = await canvasImg(src(e.it.id)); if (!im) throw new Error("couldn't load the photo");
      const c = document.createElement("canvas"); c.width = im.height; c.height = im.width;
      const x = c.getContext("2d"); x.translate(c.width, 0); x.rotate(Math.PI / 2); x.drawImage(im, 0, 0);
      const blob = await new Promise(r => c.toBlob(r, "image/jpeg", 0.9));
      const put = await putImage(blob, s.id, e.kind === "poster" ? "poster" : e.kind);
      let th = null; if (e.kind !== "poster") try { const tb = await makeThumb(null, c); th = tb && await putImage(tb, s.id, "thumb"); } catch (_) {}
      const oldPath = e.it.path, oldThumb = e.it.thumbPath; await save({ url: put.url, path: put.path, ...(e.kind !== "poster" ? { thumb: th ? th.url : null, thumbPath: th ? th.path : null } : {}) });
      e.it = { ...e.it, url: put.url, id: put.url, path: put.path, thumb: th ? th.url : null, thumbPath: th ? th.path : null }; if (oldPath) removeFile(oldPath); if (oldThumb) removeFile(oldThumb);
      toast("Rotated");
    }
  } catch (err) { console.error(err); toast("Couldn't rotate that one. Try again.", 3500); }
  LB.busy = false; drawLB();
}
async function lbRemove(){
  const e = LB.list[LB.i]; const s = S.shows.find(x=>x.id===e.show.id); if (!s) return;
  const before = e.kind === "poster" ? { poster: s.poster || null } : { [e.kind]: JSON.parse(JSON.stringify(items(s, e.kind))) };
  const patch = e.kind === "poster" ? { poster: null } : { [e.kind]: items(s, e.kind).filter(m => m.id !== e.it.id) };
  try {
    await updateDoc(myShow(s.id), e.kind === "poster" && s.linkId && s.poster ? { ...patch, posterCleared: arrayUnion(s.poster.url) } : patch);
    if (e.kind === "poster") await pushPoster(s, null);
    if (draft && draft.id === s.id) Object.assign(draft, patch);
    LB.list.splice(LB.i, 1); LB.confirm = false;
    if (!LB.list.length) closeLightbox(); else { LB.i = Math.min(LB.i, LB.list.length-1); drawLB(); }
    if (S.open) renderSheet();
    const label = e.kind === "poster" ? "Poster" : e.it.type === "video" ? "Video" : e.kind === "merch" ? "Merch photo" : "Photo";
    toastUndo(`${label} removed`, async () => {
      await updateDoc(myShow(s.id), before); if (e.kind === "poster" && before.poster) await pushPoster(s, before.poster);
      if (draft && draft.id === s.id) { readForm(); Object.assign(draft, before); if (S.open) renderSheet(); } toast(`${label} is back`);
    }, async () => { await removeFile(e.it.path); if (e.it.thumbPath) await removeFile(e.it.thumbPath); });
  } catch(err){ handleWriteErr(err); }
}


/* ---------- Ticket wallet ----------
   A screenshot or PDF of your ticket and where you bought it, kept in a private document (users/{uid}/private/tix_<show>)
   that only you can read: your crew can read your shows, but never this. Images are kept sharp (barcodes need it);
   HEIC photos become JPEG. Show day opens the ticket full screen. */
const MAX_TICKET = 10 * 1024 * 1024;
const TIX_FROM = ["Ticketmaster", "Live Nation", "AXS", "DICE", "Eventbrite", "See Tickets", "Etix", "Ticketweb", "Tixr", "SeatGeek", "StubHub", "Vivid Seats", "Venue box office", "From a friend", "Gift"];
const TIXP = new Map();
// A saved copy is a reminder, not a ticket: venues scan the live ticket in the seller's app.
const TIX_NOTE = "This is a saved copy to remind you, not your ticket. Most venues only scan the live ticket in the seller's app or site, so use that at the door.";
const TIX_URL = { "Ticketmaster": "https://www.ticketmaster.com/user/orders", "Live Nation": "https://www.livenation.com", "AXS": "https://www.axs.com", "DICE": "https://dice.fm", "Eventbrite": "https://www.eventbrite.com/mytickets", "See Tickets": "https://www.seetickets.us", "Etix": "https://www.etix.com", "Ticketweb": "https://www.ticketweb.com", "Tixr": "https://www.tixr.com", "SeatGeek": "https://seatgeek.com", "StubHub": "https://www.stubhub.com", "Vivid Seats": "https://www.vividseats.com" };
// "Open AXS for your tickets" when you've noted where you bought them.
function tixVendorBtn(s, cls, short){ const v = tixOf(s.id), f = v && (v.from || "").trim(); if (!f) return ""; const u = TIX_URL[f];
  return u ? `<a class="${cls || "btn"}" href="${u}" target="_blank" rel="noopener">Open ${esc(f)}${short ? "" : " for your tickets"}</a>` : `<span class="ro">Your tickets: ${esc(f)}</span>`; }
const tixRef = id => doc(fdb, "users", ME.uid, "private", "tix_" + id);
function tixOf(id){
  if (TIXP.has(id)) { const v = TIXP.get(id); return v === "loading" ? null : v; }
  TIXP.set(id, "loading");
  (async () => {
    let v = {}; try { const d = await getDoc(tixRef(id)); v = d.exists() ? d.data() : {}; } catch (_) {}
    // Tickets saved on the show itself (Build 132, before they moved here) are moved into the private document.
    const s = S.shows.find(x => x.id === id);
    if (s && Array.isArray(s.tickets) && s.tickets.length) { v = { ...v, tickets: [...(v.tickets || []), ...s.tickets] }; try { await setDoc(tixRef(id), v, { merge: true }); await updateDoc(myShow(id), { tickets: [] }); s.tickets = []; } catch (_) {} }
    TIXP.set(id, v); tixRedraw(id);
  })();
  return null;
}
function tixRedraw(id){ if (S.tab === "showday" && S.showDayId === id) renderShowDay(); else if (S.open === id && draft && !S.editing) renderSheet(); }
async function saveTix(id, patch){
  const cur = tixOf(id) || {}, v = { ...cur, ...patch }; TIXP.set(id, v); tixRedraw(id);
  try { await setDoc(tixRef(id), v); return true; } catch (e) { handleWriteErr(e); return false; }
}
async function addTickets(showId, files){
  if (!files.length) return; const out = [];
  for (const f0 of files.slice(0, 6)) {
    try {
      const pdf = f0.type === "application/pdf" || /\.pdf$/i.test(f0.name || "");
      let f = f0; if (!pdf && isHeic(f0)) f = await heicToJpeg(f0);
      if (!pdf && !/^image\//.test(f.type)) { toast("Use a screenshot or a PDF of the ticket"); continue; }
      if (f.size > MAX_TICKET) { toast("That file is over 10 MB"); continue; }
      toast(`Saving ticket ${out.length + 1}…`, 20000);
      const ext = pdf ? "pdf" : /png/.test(f.type) ? "png" : /webp/.test(f.type) ? "webp" : "jpg";
      const path = `users/${ME.uid}/shows/${showId}/ticket-${rid()}.${ext}`, r = sref(storage, path);
      await uploadBytes(r, f, { contentType: pdf ? "application/pdf" : f.type || "image/jpeg", cacheControl: "private,max-age=31536000" });
      out.push({ url: await getDownloadURL(r), path, type: pdf ? "pdf" : "image", name: String(f0.name || "").slice(0, 80) });
    } catch (e) { console.error(e); toast(e && e.code === "storage/unauthorized" ? "Couldn't save that file type yet. Try a screenshot." : "Couldn't save the ticket. Check your connection."); }
  }
  if (!out.length) return;
  const cur = tixOf(showId) || {};
  if (await saveTix(showId, { tickets: [...(cur.tickets || []), ...out] })) toast(out.length > 1 ? `${out.length} copies saved for reference` : "Saved for reference. At the door, use the seller's app.", 5000);
}
async function removeTicket(showId, i){
  const cur = tixOf(showId) || {}, t = (cur.tickets || [])[i]; if (!t) return;
  if (await saveTix(showId, { tickets: cur.tickets.filter((_, j) => j !== i) })) { removeFile(t.path); toast("Ticket removed"); }
}
function openTicket(showId, i){
  const s = S.shows.find(x => x.id === showId), list = ((tixOf(showId) || {}).tickets) || [], t = list[i || 0]; if (!t) return;
  if (t.type === "pdf") { window.open(t.url, "_blank", "noopener"); return; }
  const root = $("#modalRoot");
  root.innerHTML = `<div class="modal tixview" role="dialog" aria-modal="true" aria-label="Saved ticket copy"><div class="tixbox"><div class="tixtop"><span class="lbl">${esc(headline(s || {}))} · saved copy ${(i || 0) + 1} of ${list.length}</span><button class="btn ghost sm" data-tixclose>Close</button></div>
    <div class="tixwarn">${esc(TIX_NOTE)}</div><img src="${esc(t.url)}" alt="Saved ticket copy" data-zoom>
    ${list.length > 1 ? `<div class="tagrow">${list.map((_, j) => `<button class="chip${j === (i || 0) ? " on" : ""}" data-tixgo="${j}">Ticket ${j + 1}</button>`).join("")}</div>` : ""}</div></div>`;
  root.onclick = e => { const b = e.target.closest("button"); if (!b) return; if (b.hasAttribute("data-tixclose")) { root.innerHTML = ""; root.onclick = null; } else if (b.dataset.tixgo) openTicket(showId, Number(b.dataset.tixgo)); };
}
const hasTickets = s => !!(((tixOf(s.id) || {}).tickets || []).length);
// The private ticket box on a show page and on Show day: where you bought it, plus the ticket files (upcoming shows).
function ticketStrip(s, opts = {}){
  const v = tixOf(s.id); if (!v) return `<div class="ro">Loading…</div>`;
  const list = v.tickets || [], from = v.from || "", known = !from || TIX_FROM.includes(from), up = isUpcoming(s) || s.date === todayISO;
  return `<label class="field tixfrom"><span class="lbl">Bought from</span><select data-tixfrom="${esc(s.id)}" aria-label="Where you bought the tickets"><option value="">Not set</option>${TIX_FROM.map(x => `<option${x === from ? " selected" : ""}>${esc(x)}</option>`).join("")}<option value="__other"${!known ? " selected" : ""}>Somewhere else…</option></select></label>
    ${!known ? `<input class="tixother" data-tixother="${esc(s.id)}" value="${esc(from)}" maxlength="60" placeholder="Where?" aria-label="Where you bought the tickets">` : ""}
    ${up || list.length ? `<div class="tixstrip">${list.map((t, i) => `<span class="tixitem"><button class="chip tixopen" data-tixopen="${esc(s.id)}:${i}">${t.type === "pdf" ? "PDF" : "Copy"} ${i + 1}</button>${opts.edit ? `<button class="tixdel" data-tixdel="${esc(s.id)}:${i}" aria-label="Remove ticket ${i + 1}">×</button>` : ""}</span>`).join("")}
      ${tixVendorBtn(s, opts.page ? "btn red" : "chip blink", opts.page)}${up ? `<label class="btn${list.length ? " sm" : ""}">${list.length ? "+ Another" : opts.page ? "Save a copy" : "Save a copy for reference"}<input class="vh" type="file" data-tixfile="${esc(s.id)}" accept="image/*,.heic,.heif,application/pdf,.pdf" multiple aria-label="Save a ticket screenshot or PDF for reference"></label>` : ""}</div>` : ""}
    ${list.length ? `<div class="tixwarn">${esc(TIX_NOTE)}</div>` : ""}`;
}
document.addEventListener("change", e => { const t = e.target, ds = t.dataset || {};
  if (ds.tixfile) { const files = [...(t.files || [])]; t.value = ""; addTickets(ds.tixfile, files); }
  else if (ds.tixfrom) { if (t.value === "__other") { const cur = tixOf(ds.tixfrom) || {}; TIXP.set(ds.tixfrom, { ...cur, from: cur.from && !TIX_FROM.includes(cur.from) ? cur.from : " " }); tixRedraw(ds.tixfrom); setTimeout(() => { const i = document.querySelector(`[data-tixother="${CSS.escape(ds.tixfrom)}"]`); if (i) { i.value = ""; i.focus(); } }, 50); }
    else saveTix(ds.tixfrom, { from: t.value }).then(ok => ok && toast("Saved")); }
  else if (ds.tixother) saveTix(ds.tixother, { from: t.value.trim().slice(0, 60) }).then(ok => ok && toast("Saved")); });
document.addEventListener("click", e => { const b = e.target.closest && e.target.closest("[data-tixopen],[data-tixdel]"); if (!b || b.closest("#modalRoot")) return;
  const [id, i] = (b.dataset.tixopen || b.dataset.tixdel).split(":"); if (b.dataset.tixopen) openTicket(id, Number(i)); else removeTicket(id, Number(i)); });

/* ---------- Photos to shows: add from the Vault and each photo finds its show by the date it was taken ----------
   The date comes from the photo's EXIF data (JPEG), else the file's date. Photos taken before 5 AM count toward
   the night before. Photos from one show go straight in; several shows get a short list to work through. */
async function photoDate(f){
  try {
    if (/jpe?g/i.test(f.type) || /\.jpe?g$/i.test(f.name || "")) {
      const v = new DataView(await f.slice(0, 256 * 1024).arrayBuffer());
      if (v.getUint16(0) === 0xFFD8) { let o = 2;
        while (o < v.byteLength - 4) { const m = v.getUint16(o), len = v.getUint16(o + 2);
          if (m === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) { const t = o + 10, le = v.getUint16(t) === 0x4949, u16 = p => v.getUint16(p, le), u32 = p => v.getUint32(p, le);
            const findTag = (ifd, want) => { const n = u16(t + ifd); for (let i = 0; i < n; i++) { const e = t + ifd + 2 + i * 12; if (u16(e) === want) return e; } return 0; };
            const ifd0 = u32(t + 4), ex = findTag(ifd0, 0x8769); const sub = ex ? u32(ex + 8) : 0; const dt = sub ? findTag(sub, 0x9003) : findTag(ifd0, 0x0132);
            if (dt) { const off = u32(dt + 8), s = Array.from({ length: 19 }, (_, i) => String.fromCharCode(v.getUint8(t + off + i))).join(""); const mm = /^(\d{4}):(\d{2}):(\d{2}) (\d{2})/.exec(s); if (mm) return { date: `${mm[1]}-${mm[2]}-${mm[3]}`, hour: Number(mm[4]) }; }
            break; }
          if ((m & 0xFF00) !== 0xFF00) break; o += 2 + len; } }
    }
  } catch (_) {}
  if (f.lastModified) { const d = new Date(f.lastModified); return { date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`, hour: d.getHours(), guess: true }; }
  return null;
}
async function photosToShows(files){
  if (!files.length) return;
  toast("Matching photos to your shows…", 4000);
  const groups = new Map(), loose = [];
  for (const f of files) {
    const pd = await photoDate(f); let id = null;
    if (pd) { let day = pd.date; if (pd.hour < 5) { const d = new Date(day + "T12:00:00"); d.setDate(d.getDate() - 1); day = d.toISOString().slice(0, 10); }
      const hit = S.shows.filter(s => s.date === day || (s.endDate && s.date <= day && day <= s.endDate)); if (hit.length === 1) id = hit[0].id; }
    if (id) { const g = groups.get(id) || []; g.push(f); groups.set(id, g); } else loose.push(f);
  }
  PTS.groups = [...groups.entries()]; PTS.loose = loose;
  if (PTS.groups.length === 1 && !loose.length) { ptsAdd(0); return; }
  ptsModal();
}
const PTS = { groups: [], loose: [] };
function ptsModal(){
  const root = $("#modalRoot"); const recent = sorted().filter(s => !isUpcoming(s)).slice(-40).reverse();
  if (!PTS.groups.length && !PTS.loose.length) { root.innerHTML = ""; root.onclick = null; return; }
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Photos to shows"><div class="mbox"><h3>Photos to shows</h3>
    ${PTS.groups.map(([id, fs], i) => { const s = S.shows.find(x => x.id === id); return `<button class="fscopt" data-ptsgo="${i}"><b>${fs.length} photo${fs.length > 1 ? "s" : ""} → ${esc(headline(s))}</b><span class="ro">${esc(fmtDate(s.date))} · ${esc(s.venue || "")}</span></button>`; }).join("")}
    ${PTS.loose.length ? `<div class="ro">${PTS.loose.length} photo${PTS.loose.length > 1 ? "s" : ""} didn't match a show date. Pick the show:</div><div class="bkadd"><select id="ptsSel" aria-label="Show">${recent.map(s => `<option value="${esc(s.id)}">${esc(fmtDate(s.date))} · ${esc(headline(s))}</option>`).join("")}</select><button class="btn" data-ptsloose>Add</button></div>` : ""}
    <div class="mbtns"><button class="btn ghost" data-ptsclose>Done</button></div></div></div>`;
  root.onclick = e => { const b = e.target.closest("button"); if (!b) return;
    if (b.hasAttribute("data-ptsclose")) { root.innerHTML = ""; root.onclick = null; PTS.groups = []; PTS.loose = []; }
    else if (b.dataset.ptsgo !== undefined) ptsAdd(Number(b.dataset.ptsgo));
    else if (b.hasAttribute("data-ptsloose")) { const id = ($("#ptsSel") || {}).value; if (!id) return; PTS.groups.push([id, PTS.loose]); PTS.loose = []; ptsAdd(PTS.groups.length - 1); } };
}
function ptsAdd(i){
  if (holdForm(() => ptsAdd(i))) return;
  const g = PTS.groups[i]; if (!g) return; PTS.groups.splice(i, 1);
  const root = $("#modalRoot"); root.innerHTML = ""; root.onclick = null;
  openSheet(g[0]); setTimeout(() => { if (draft && draft.id === g[0]) handleFiles("photos", g[1]); }, 120);
}
document.addEventListener("change", e => { if (e.target.id !== "ptsFiles") return; const files = [...(e.target.files || [])]; e.target.value = ""; photosToShows(files); });

/* ---------- Pinch to zoom on photos, videos and saved tickets ----------
   The app itself doesn't zoom (viewport meta + touch-action, both set in showOnly), so screens stay put. Media marked data-zoom gets its own
   pinch-zoom: two fingers to zoom (up to 5×), one finger to pan while zoomed, double-tap to jump to 2.5× and back.
   The touch listeners sit on the viewer roots only, never on document: a non-passive touch listener on the whole page
   makes iPhone Safari wait on the app before every scroll, which feels laggy. */
const ZOOM = new WeakMap();
const zoomOf = el => { let z = ZOOM.get(el); if (!z) { z = { s: 1, x: 0, y: 0, base: el.style.transform || "" }; ZOOM.set(el, z); } return z; };
function zoomSet(el, z){
  const r = el.getBoundingClientRect(), w = r.width / z.s, h = r.height / z.s, mx = (z.s - 1) * w / 2, my = (z.s - 1) * h / 2;
  if (z.s <= 1.02) { z.s = 1; z.x = 0; z.y = 0; } else { z.x = Math.max(-mx, Math.min(mx, z.x)); z.y = Math.max(-my, Math.min(my, z.y)); }
  el.style.transform = (z.s > 1 ? `translate(${z.x}px,${z.y}px) scale(${z.s}) ` : "") + z.base;
  el.classList.toggle("zoomed", z.s > 1);
}
let ZG = null, ZTAP = { t: 0, x: 0, y: 0 };
const zMid = t => ({ x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 }), zDist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) || 1;
const ZROOTS = ["#lbRoot", "#modalRoot"].map(q => document.querySelector(q)).filter(Boolean);
const onZoomRoots = (type, fn, opts) => ZROOTS.forEach(r => r.addEventListener(type, fn, opts));
for (const k of ["touchstart", "touchend", "touchcancel"]) onZoomRoots(k, e => { LBTOUCH = e.touches.length > 0; }, { passive: true });
onZoomRoots("touchstart", e => {
  const el = e.target.closest && e.target.closest("[data-zoom]"); if (!el) { ZG = null; return; }
  const z = zoomOf(el), r = el.getBoundingClientRect(), c = { x: r.left + r.width / 2 - z.x, y: r.top + r.height / 2 - z.y };
  if (e.touches.length === 2) { e.preventDefault(); ZG = { el, pinch: true, d0: zDist(e.touches), m0: zMid(e.touches), s0: z.s, x0: z.x, y0: z.y, c }; return; }
  if (e.touches.length === 1) {
    const t = e.touches[0], now = Date.now();
    if (now - ZTAP.t < 300 && Math.hypot(t.clientX - ZTAP.x, t.clientY - ZTAP.y) < 30 && !e.target.closest("video")) { // double-tap
      e.preventDefault(); ZTAP.t = 0;
      if (z.s > 1) z.s = 1; else { const s = 2.5; z.x = (c.x - t.clientX) * (s - 1); z.y = (c.y - t.clientY) * (s - 1); z.s = s; }
      zoomSet(el, z); ZG = null; return; }
    ZTAP = { t: now, x: t.clientX, y: t.clientY };
    ZG = z.s > 1 ? { el, pinch: false, p0: { x: t.clientX, y: t.clientY }, x0: z.x, y0: z.y } : null;
  }
}, { passive: false });
onZoomRoots("touchmove", e => {
  if (!ZG) return; const z = zoomOf(ZG.el);
  if (ZG.pinch && e.touches.length === 2) { e.preventDefault();
    const s = Math.max(1, Math.min(5, ZG.s0 * zDist(e.touches) / ZG.d0)), m = zMid(e.touches);
    // keep the spot that was under your fingers under them
    z.x = m.x - ZG.c.x - s * (ZG.m0.x - ZG.c.x - ZG.x0) / ZG.s0; z.y = m.y - ZG.c.y - s * (ZG.m0.y - ZG.c.y - ZG.y0) / ZG.s0; z.s = s; zoomSet(ZG.el, z); }
  else if (!ZG.pinch && e.touches.length === 1 && z.s > 1) { e.preventDefault(); z.x = ZG.x0 + e.touches[0].clientX - ZG.p0.x; z.y = ZG.y0 + e.touches[0].clientY - ZG.p0.y; zoomSet(ZG.el, z); }
}, { passive: false });
onZoomRoots("touchend", e => { if (ZG && e.touches.length === 0) { zoomSet(ZG.el, zoomOf(ZG.el)); ZG = null; } }, { passive: true });
// iPhone Safari ignores user-scalable=no; its pinch gestures are stopped here (media zoom above uses touch events).
// Not on the signed-out page, which zooms like any website.
const stopPinch = e => { if (document.documentElement.classList.contains("nozoom")) e.preventDefault(); };
document.addEventListener("gesturestart", stopPinch);
document.addEventListener("gesturechange", stopPinch);
/* ---------- Events ---------- */
const goTab = tab => { S.tab = tab; renderTab(); window.scrollTo(0, 0); }; // a tab opens at its top, however far down you were
document.addEventListener("click", e => {
  const t = e.target.closest("button"); if (!t) return;
  const inLB = !!t.closest("#lbRoot"), inModal = !!t.closest("#modalRoot");
  if (inModal) return;
  if (inLB) {
    if (t.hasAttribute("data-lbclose")) closeLightbox();
    else if (t.hasAttribute("data-lbprev")) { LB.i--; LB.confirm=false; drawLB(); }
    else if (t.hasAttribute("data-lbnext")) { LB.i++; LB.confirm=false; drawLB(); }
    else if (t.hasAttribute("data-lbdel")) lbRemove();
    else if (t.hasAttribute("data-lbshow")) { const e = LB.list[LB.i], id = e.show.id; if (e.owner) { if (FR[e.owner] || e.owner === ME.uid) { closeLightbox(); openFriendSheet(e.owner, id); } } else openSheet(id); }
    else if (t.dataset.lbtag) retag(t.dataset.lbtag);
    else if (t.dataset.lbppl) retagPerson(t.dataset.lbppl);
    else if (t.hasAttribute("data-lbrot")) rotateMedia();
    return;
  }
  if (showDayClick(t)) {}
  else if (t.id === "tab-shows") { goTab("shows"); }
  else if (t.id === "tab-vault") { goTab("vault"); }
  else if (t.id === "tab-disc") { goTab("disc"); }
  else if (t.id === "homeBtn" || t.id === "navHome") { S.tab = "home"; S.search.profile = null; renderTab(); window.scrollTo({ top: 0, behavior: "smooth" }); }
  else if (t.dataset.gotab) { S.tab = t.dataset.gotab; renderTab(); scrollToContent(); }
  else if (t.dataset.rateopen) { openSheet(t.dataset.rateopen, true); }
  else if (t.dataset.like) toggleLike(t.dataset.like);
  else if (t.dataset.fcmt) { const k = t.dataset.fcmt; FEED_OPEN.has(k) ? FEED_OPEN.delete(k) : FEED_OPEN.add(k); redrawHome(); loadSocial(k, true).then(() => paintSocial(k)); setTimeout(() => { const i = document.querySelector(`[data-fin="${CSS.escape(k)}"]`); if (i && FEED_OPEN.has(k)) i.focus(); }, 60); }
  else if (t.dataset.fpost) postComment2(t.dataset.fpost, document.querySelector(`[data-fin="${CSS.escape(t.dataset.fpost)}"]`));
  else if (t.dataset.cdel2) { const i = t.dataset.cdel2.lastIndexOf("|"); deleteComment2(t.dataset.cdel2.slice(0, i), t.dataset.cdel2.slice(i + 1)); }
  else if (t.hasAttribute("data-feedmore")) { S.feedN = (S.feedN || 15) + 15; redrawHome(); }
  else if (t.dataset.feedadd) { const [u, id] = splitKey(t.dataset.feedadd); const f = FR[u], sh = f && (f.shows || []).find(x => x.id === id); if (sh) openSheetFrom(sh); }
  else if (t.dataset.sview) { if (t.dataset.sview !== "cal") { S.lview = t.dataset.sview; try { localStorage.setItem("pitlog.lview", S.lview); } catch (_) {} } S.showView = t.dataset.sview === "cal" ? "cal" : "list"; try { localStorage.setItem("pitlog.showView", S.showView); } catch (_) {} renderShows(); window.scrollTo(0, 0); }
  else if (t.dataset.year) { S.year = t.dataset.year; renderTab(); }
  else if (t.dataset.lyear) { S.listYear = t.dataset.lyear; S.listYearAuto = false; S.ypick = false; renderShows(); }
  else if ("ypick" in t.dataset) { S.ypick = !S.ypick; renderShows(); }
  else if ("fclear" in t.dataset) { S.q = ""; S.filter = "all"; S.crewOn = false; S.sort = "newest"; S.listYear = defListYear(); S.ypick = false; try { localStorage.setItem("pitlog.sort", "newest"); localStorage.setItem("pitlog.crewOn", "0"); } catch (_) {} renderShows(); }
  else if (t.hasAttribute("data-listmore")) { const y = window.scrollY; S.listN = (S.listN || 30) + 60; renderShows(); window.scrollTo(0, y); }
  else if (t.hasAttribute("data-datemore")) { const y = window.scrollY; S.moreN = (S.moreN || 30) + 60; t.remove(); patchRender(S.tab === "search" ? () => renderPublicProfile(S.search.profile) : renderCrew); window.scrollTo(0, y); }
  else if (t.dataset.caly) { S.cal.y = Number(t.dataset.caly); renderCal(); }
  else if (t.dataset.calm) { S.cal.m = Number(t.dataset.calm); renderCal(); }
  else if (t.dataset.calnav) { let m = S.cal.m + Number(t.dataset.calnav), y = S.cal.y; if (m < 0) { m = 11; y--; } if (m > 11) { m = 0; y++; } S.cal = { y, m }; renderCal(); }
  else if (t.hasAttribute("data-calexport")) exportMenu();
  else if (t.hasAttribute("data-addband")) { readForm(); S.luExtra = (S.luExtra || 0) + 1; renderSheet(); const ins = document.querySelectorAll(".lu-in"); if (ins.length) ins[ins.length - 1].focus(); }
  else if (t.hasAttribute("data-backup")) downloadBackup();
  else if (t.hasAttribute("data-csv")) downloadCsv();
  else if (t.hasAttribute("data-viewpublic")) { S.pubView = "public"; S.crewView = "shows"; openProfile(ME.uid, true); }
  else if (t.dataset.pubview) { S.pubView = t.dataset.pubview; S.crewView = "shows"; S.moreKey = ""; renderPublicProfile(ME.uid); window.scrollTo(0, 0); }
  else if (t.hasAttribute("data-slimport")) importSetlistFm();
  else if (t.hasAttribute("data-delacct")) deleteAccountFlow();
  else if (t.hasAttribute("data-mbunlink")) mbUnlink(t);
  else if (t.hasAttribute("data-ics1")) { if (draft) { readForm(); deliverIcs([draft], `${slug(draft)}-${draft.date}.ics`); } }
  else if (t.hasAttribute("data-caltoday")) { const d = new Date(); S.cal = { y: d.getFullYear(), m: d.getMonth() }; renderCal(); }
  else if (t.id === "tab-stats") { goTab("stats"); }
  else if (t.dataset.statv) { S.statView = t.dataset.statv; try { localStorage.setItem("pitlog.statView", S.statView); } catch (_) {} renderStats(); }
  else if (t.id === "addBtn") openSheet("__new");
  else if (t.dataset.filter) { S.filter = t.dataset.filter; renderShows(); }
  else if (t.hasAttribute("data-fpanel")) { S.fopen = !S.fopen; renderShows(); }
  else if (t.hasAttribute("data-sortreset")) { S.sort = "newest"; try { localStorage.setItem("pitlog.sort", S.sort); } catch(_){} renderShows(); }
  else if (t.dataset.vby) { S.vault.by = t.dataset.vby; S.vault.q = ""; renderVault(); }
  else if (t.dataset.vsel) { S.vault.sel = t.dataset.vsel; S.vault.type = "all"; renderVault(); scrollToContent(); }
  else if (t.hasAttribute("data-vback")) { S.vault.sel = null; renderVault(); }
  else if (t.dataset.vtype) { S.vault.type = t.dataset.vtype; renderVault(); }
  else if (t.dataset.open) { const o = S.shows.find(x => x.id === t.dataset.open); if (o && S.tab !== "showday" && !S.open && !familyPending(o)) openNext(o.id); else openSheet(t.dataset.open); } // on the day itself, your show opens in Show day
  else if (t.dataset.fopen) { const [u, id] = t.dataset.fopen.split("|"); openFriendSheet(u, id); }
  else if (t.id === "tab-crew") { if (S.tab === "crew") S.crewSel = null; goTab("crew"); }
  else if (t.id === "acct") accountMenu();
  else if (t.id === "searchBtn") { S.tab = "search"; S.search.profile = null; renderTab(); window.scrollTo(0, 0); setTimeout(() => $("#sq") && $("#sq").focus(), 50); }
  else if (searchClick(t)) {}
  else if (t.hasAttribute("data-editprofile")) editProfile();
  else if (t.hasAttribute("data-settings")) { S.tab = "settings"; S.setSec = ""; renderTab(); window.scrollTo(0, 0); }
  else if (t.dataset.setsec !== undefined) { S.setSec = t.dataset.setsec; S.setFrom = ""; renderTab(); window.scrollTo(0, 0); }
  else if (t.hasAttribute("data-signout2")) { try { localStorage.removeItem(profKey(ME.uid)); } catch (_) {} signOut(auth); }
  else if (t.hasAttribute("data-whatsnew2")) showWhatsNew(true);
  else if (t.hasAttribute("data-homearea2")) homeAreaModal();
  else if (t.dataset.pymkadd) { sendRequest(t.dataset.pymkadd).then(() => { const b = $("#pymk"); if (b) b.innerHTML = pymkBlock(); redrawHome(); }); }
  else if (t.dataset.pymkx) pymkHide(t.dataset.pymkx);
  else if (t.dataset.tipx) tipHide(t.dataset.tipx);
  else if (t.hasAttribute("data-install")) { const ev = INSTALL_EVT; if (ev) { ev.prompt(); ev.userChoice.then(c => { INSTALL_EVT = null; if (c && c.outcome === "accepted") tipHide("install"); else tipRerender(); }).catch(() => {}); } }
  else if (t.hasAttribute("data-traffic")) { S.tab = "traffic"; renderTab(); window.scrollTo(0, 0); }
  else if (namesClick(t)) {}
  else if (t.id === "bellBtn") { S.tab = "inbox"; renderTab(); window.scrollTo(0, 0); }
  else if (t.dataset.actgo) actGo(t.dataset.actgo);
  else if (t.dataset.gs) gsGo(t.dataset.gs);
  else if (t.hasAttribute("data-gshide")) gsHide();
  else if (t.dataset.vjump) { const el = document.getElementById("vj-" + t.dataset.vjump); if (el) el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }); }
  else if (t.hasAttribute("data-vall")) { S.vault.all = !S.vault.all; renderTab(); }
  else if (t.dataset.vopen) { openSheet(t.dataset.vopen, true, () => setTimeout(() => { const g = document.querySelector('#sheetRoot input[data-upkind="photos"]'); if (g) g.closest(".sect")?.scrollIntoView({ block: "start" }); }, 80)); }
  else if (t.hasAttribute("data-backfill")) startBackfill();
  else if (t.dataset.wrapy) openWrapped(t.dataset.wrapy);
  else if (t.hasAttribute("data-newshow")) { $("#modalRoot").innerHTML = ""; openSheet("__new"); }
  else if (t.hasAttribute("data-bfimport")) { $("#modalRoot").innerHTML = ""; S.tab = "settings"; S.setSec = "data"; renderTab(); window.scrollTo(0, 0); setTimeout(() => { const i = $("#slUser"); if (i) { i.scrollIntoView({ block: "center" }); i.focus(); } }, 80); }
  else if (t.hasAttribute("data-gsall")) { S.gsAll = !S.gsAll; redrawHome(); }
  else if (t.hasAttribute("data-myprofile") && S.tab === "search") { S.search.profile = null; S.search.pub = null; S.pubView = "public"; S.tab = "me"; renderTab(); window.scrollTo(0, 0); }
  else if (t.hasAttribute("data-myprofile2")) { S.tab = "me"; renderTab(); window.scrollTo(0, 0); }
  else if (t.hasAttribute("data-crewtoggle")) { S.crewOn = !S.crewOn; /* crew shows use the short index; a show loads in full when opened */ try { localStorage.setItem("pitlog.crewOn", S.crewOn ? "1" : "0"); } catch (_) {} renderTab(); }
  else if (t.dataset.tagf) { readForm(); toggleTag(t.dataset.tagf); }
  else if (bandClick(t)) {}
  else if (venueClick(t)) {}
  else if (crewClick(t)) {}
  else if (pushClick(t)) {}
  else if (t.hasAttribute("data-close")) leaveForm(closeSheet);
  else if (t.hasAttribute("data-save")) save();
  else if (t.hasAttribute("data-del")) del();
  else if (t.hasAttribute("data-famreview")) familyReview(t.dataset.famreview);
  else if (t.hasAttribute("data-wrapped")) openWrapped(S.year);
  else if (t.dataset.famyes || t.dataset.famnot) { familyAnswer(t.dataset.famyes || t.dataset.famnot, !!t.dataset.famyes).then(() => { if (S.open && draft && draft.id === (t.dataset.famyes)) { draft.familyOk = true; renderSheet(); } }); }
  else if (t.hasAttribute("data-editmode")) editAt(t.dataset.editmode);
  else if (t.hasAttribute("data-viewmode")) leaveForm(() => { const s0 = S.shows.find(x => x.id === draft.id); if (s0) draft = JSON.parse(JSON.stringify(s0)); S.editing = false; S.multiOpen = false; renderSheet(true); });
  else if (t.dataset.brate) { readForm(); const [b, i] = [t.dataset.brate.slice(0, t.dataset.brate.lastIndexOf("|")), Number(t.dataset.brate.split("|").pop())]; draft.bandRatings = { ...(draft.bandRatings || {}) }; const nv = stepRating(Number(draft.bandRatings[b]) || 0, i); if (nv) draft.bandRatings[b] = nv; else delete draft.bandRatings[b]; renderSheet(); }
  else if (t.hasAttribute("data-share")) { if (!(S.openFriend && ME && S.openFriend !== ME.uid)) shareShow(draft); } // share cards: your own shows only
  else if (t.hasAttribute("data-shmenu")) { SHOW_MENU = !SHOW_MENU; renderSheet(); }
  else if (t.hasAttribute("data-copyshow")) copyFriendShow(draft, S.openFriend);
  else if (t.dataset.openmine) { const id = t.dataset.openmine; SHOW_MENU = false; closeSheet(); openSheet(id); }
  else if (t.hasAttribute("data-poopen")) offerPoster(S.shows.find(x => x.id === draft.id));
  else if (t.hasAttribute("data-getsetlist")) fetchSetlists(draft);
  else if (t.hasAttribute("data-cpost")) postComment();
  else if (t.dataset.cdel) deleteComment(t.dataset.cdel);
  else if (t.dataset.rate) { readForm(); const v = Number(t.dataset.rate); draft.rating = stepRating(Number(draft.rating)||0, v); renderSheet(); }
  else if (t.dataset.pit) { readForm(); const v = Number(t.dataset.pit); draft.pit = stepRating(Number(draft.pit)||0, v); renderSheet(); }
  else if (t.dataset.lbi !== undefined) { if (S.open) { readForm(); openLightbox(SHEET_LIST, Number(t.dataset.lbi)); } else openLightbox(VIEW_LIST, Number(t.dataset.lbi)); }
});
function keepFocus(id, fn){ const el = $("#"+id); const pos = el.selectionStart; fn(); const n = $("#"+id); if (n) { n.focus(); try{n.setSelectionRange(pos,pos);}catch(_){} } }
document.addEventListener("input", e => {
  if (e.target.id === "q") { S.q = e.target.value; keepFocus("q", renderShows); }
  else if (e.target.id === "vq") { S.vault.q = e.target.value; keepFocus("vq", renderVault); }
  else if (e.target.id === "f-ticketQty" || e.target.id === "f-ticketTotal") {
    const q = Number($("#f-ticketQty")?.value), t = Number($("#f-ticketTotal")?.value), out = $("#f-perTicket");
    if (out) out.textContent = q > 0 && t > 0 ? money2(t / q) : "–";
  }
});
document.addEventListener("change", e => {
  if (e.target.id === "pf-tagshow" && PEDIT) { PEDIT.tagShow = e.target.value; return; }
  if (e.target.dataset && e.target.dataset.setting) { saveSetting(e.target.dataset.setting, e.target.value).then(rerenderSettingsish); return; }
  if (e.target.id === "sort") { S.sort = e.target.value; try { localStorage.setItem("pitlog.sort", S.sort); } catch(_){} renderShows(); return; }
  const up = e.target.dataset && e.target.dataset.upkind;
  if (up) { const files = [...(e.target.files || [])]; e.target.value = ""; readForm(); handleFiles(up, files); return; }
  if (e.target.classList && e.target.classList.contains("lu-in") && draft) { readForm(); refreshBest(); }
  if (e.target.id === "f-date" && draft) { const was = draft.date > todayISO; readForm(); if ((draft.date > todayISO) !== was) renderSheet(); }
  if (e.target.id === "f-multi" && draft) { readForm(); S.multiOpen = e.target.checked; if (!e.target.checked) draft.endDate = ""; renderSheet(); }
  if (e.target.id === "f-cohead" && draft) { readForm(); const n = $(".lu2 .lunum"); if (n) n.textContent = draft.coHead ? "CO" : "2"; const t = $(".ptitle"); if (t) t.textContent = headline(draft) || "New show"; }
  if (e.target.id === "coverFile") { const f = e.target.files && e.target.files[0]; e.target.value = ""; if (f) uploadCover(f); }
  if (e.target.id === "avatarFile") { const f = e.target.files && e.target.files[0]; e.target.value = ""; if (f) uploadAvatar(f); }
  if (e.target.id === "importFile") { const f = e.target.files && e.target.files[0]; e.target.value = ""; if (f) importFile(f); }
});
document.addEventListener("toggle", e => { const d = e.target; if (d && d.dataset && d.dataset.fsec && S.formOpen) S.formOpen.set(d.dataset.fsec, d.open); }, true);
document.addEventListener("keydown", e => {
  if (askTab(e)) return;
  if ($("#modalRoot").innerHTML) { if (e.key === "Escape") { if (editOpen()) leaveEdit(); else if (pickOpen()) leavePick(); else $("#modalRoot").innerHTML = ""; } return; }
  if (LB) {
    if (e.key === "Escape") closeLightbox();
    else if (e.key === "ArrowLeft" && LB.i > 0) { LB.i--; LB.confirm=false; drawLB(); }
    else if (e.key === "ArrowRight" && LB.i < LB.list.length-1) { LB.i++; LB.confirm=false; drawLB(); }
    return;
  }
  if (e.key === "Escape" && S.open) leaveForm(closeSheet);
});
// Swipe between items in the viewer
let tx = null;
// Not while a photo is zoomed in or being pinched: then the finger is panning the photo.
document.addEventListener("touchstart", e => { if (LB && e.touches.length === 1 && e.target.closest(".lbimg") && !e.target.closest("video") && !e.target.closest(".zoomed")) tx = e.touches[0].clientX; else tx = null; }, { passive: true });
document.addEventListener("touchend", e => { if (tx === null || !LB) return; const dx = e.changedTouches[0].clientX - tx; tx = null;
  if (dx > 50 && LB.i > 0) { LB.i--; LB.confirm=false; drawLB(); } else if (dx < -50 && LB.i < LB.list.length-1) { LB.i++; LB.confirm=false; drawLB(); } }, { passive: true });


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
/* A name as the search cards keep it (functions/privacy.js has the same line). Strangers' cards only hold "sam r", so a whole
   name is looked up by its hash, and only the complete one matches. */
const nameKey = n => String(n || "").normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim().replace(/[ .]+$/, "");
async function nameHash(k){ try { return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(k)))].map(b => b.toString(16).padStart(2, "0")).join(""); } catch (_) { return ""; } }
async function searchPeople(q){
  const h = nameKey(q.trim().replace(/^@/, "")), out = new Map(), full = h.includes(" ") ? await nameHash(h) : ""; if (!h) return [];
  const take = snap => snap.docs.forEach(d => out.set(d.id, { uid: d.id, ...d.data() }));
  try {
    await Promise.all([
      getDocs(query(collection(fdb, "profiles"), orderBy("qHandle"), where("qHandle", ">=", h), where("qHandle", "<=", h + "\uf8ff"), limit(12))).then(take),
      getDocs(query(collection(fdb, "profiles"), orderBy("qName"), where("qName", ">=", h), where("qName", "<=", h + "\uf8ff"), limit(12))).then(take),
      full && getDocs(query(collection(fdb, "profiles"), where("qFull", "==", full), limit(12))).then(take)]);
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
    for (const x of await othersPublic(snap)) add({ ...x, id: x.showId }, { uid: x.ownerUid, handle: x.ownerHandle, pub: true, id: x.showId });
  } catch (e) { console.warn("band search", e); }
  if (key.length >= 3) for (const sh of await fetchCatalog("bandKeys", key)) add(sh, { catalog: true });
  const all = [...groups.values()];
  return { up: all.filter(g => upOrToday(g.show)).sort((a, b) => a.show.date.localeCompare(b.show.date)),
           past: all.filter(g => !upOrToday(g.show)).sort((a, b) => b.show.date.localeCompare(a.show.date)) };
}
// Band results without anyone blocked since the search ran.
function withoutBlocked(res){ const f = l => l.map(g => ({ ...g, people: g.people.filter(x => x.me || !isBlocked(x)) })).filter(g => g.people.length || g.catalog); return { up: f(res.up), past: f(res.past) }; }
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
    const list = S.search.people && S.search.people.filter(u => !isBlocked(u));
    if (!list) { box.innerHTML = `<div class="ro">Find friends by name or username. Only people who allow search show up, plus your own crew.</div>`; return; }
    if (!list.length) { box.innerHTML = `<div class="empty"><h3>No one found</h3><div>Type their whole name the way they'd write it, or ask them for their username.</div></div>`; return; }
    box.innerHTML = `<div class="plist">${list.map(u => `<button class="prow tap" data-sprof="${esc(u.uid)}">${avatar(u.photoURL, u.name)}<div class="pt"><div class="nm">${esc(u.name || u.handle)}</div><div class="hd">@${esc(u.handle)} ${relChip(relationOf(u.uid))}</div></div></button>`).join("")}</div>`;
    return;
  }
  const sug = bandSuggestions(q).filter(b => !ieq(b, q));
  const res = S.search.bands && withoutBlocked(S.search.bands);
  let h = sug.length ? `<div class="tagrow" style="margin-bottom:10px">${sug.map(b => `<button class="tagbtn" data-sband="${esc(b)}">${esc(b)}</button>`).join("")}</div>` : "";
  if (!res) h += `<div class="ro">Search a band to see every show of theirs: logged by you, your crew and public profiles, plus newly announced dates.</div><div id="justann"></div>`;
  else if (!res.up.length && !res.past.length) h += `<div class="empty"><h3>No shows found</h3><div>Nobody you can see has logged "${esc(q)}" yet.</div></div>`;
  else {
    CAT.list = [];
    const row = g => { const sh = g.show, p = parse(sh.date), lu = lineup(sh), mine = g.people.find(x => x.me), up = upOrToday(sh);
      const who = g.people.map(x => `<button class="chip ${x.me ? "" : x.friend ? "tog" : "crewtag"}" data-sprof="${esc(x.uid)}">${x.me ? "You" : esc(handleLabel(x.handle))}</button>`).join("");
      const ci = g.catalog ? CAT.list.push(g.catalog) - 1 : -1;
      const open = mine ? `data-open="${esc(mine.id)}"` : ci >= 0 && !g.people.length ? `data-catadd="${ci}"` : g.people.find(x => x.friend) ? `data-fopen="${esc(g.people.find(x => x.friend).uid)}|${esc(g.people.find(x => x.friend).id)}"` : `data-sprof="${esc(g.people[0].uid)}"`;
      const extra = (g.catalog ? `${up ? ticketLink(g.catalog.url) : ""}${!mine ? `<button class="chip catadd" data-catadd="${ci}">+ Add to my log</button>` : ""}` : "");
      return `<div class="bandhit"><button class="prow tap prow-show" ${open}><span class="pdate"><b class="num">${p.d}</b>${MONTHS[(p.m||1)-1]} ${p.y}</span>
        <div class="pt"><div class="nm" style="font-size:20px">${esc(headline(sh) || "Show")}</div>${support(sh).length ? `<div class="ro">w/ ${esc(support(sh).join(" · "))}</div>` : ""}${multiDay(sh) ? `<div class="ro">${esc(shortDates(sh))}</div>` : ""}<div class="ro">${esc([sh.venue, sh.city].filter(Boolean).join(" — ") || "Venue unknown")}</div></div></button>
        <div class="tagrow who"><span class="lbl">${sh.cancelled ? offWord(sh.cancelled) : g.people.length ? `${g.people.length} ${up ? "going" : "went"}` : "Announced"}</span>${who}${extra}</div></div>`; };
    if (res.up.length) h += `<section class="sect"><h3>Coming up <span class="lbl">${res.up.length}</span></h3>${res.up.map(row).join("")}</section>`;
    if (res.past.length) h += `<section class="sect"><h3>Past shows <span class="lbl">${res.past.length}</span></h3>${res.past.map(row).join("")}</section>`;
  }
  box.innerHTML = h;
  if (!res && m === "bands") drawJustAnnounced();
}
async function openProfile(uid, asPublic){
  if (uid === ME.uid && !asPublic) { S.tab = "me"; renderTab(); window.scrollTo(0, 0); return; }
  if (FR[uid] && !asPublic) { S.tab = "crew"; S.crewSel = uid; S.crewView = "shows"; S.moreKey = ""; renderTab(); window.scrollTo(0, 0); return; }
  S.blockConfirm = null; S.tab = "search"; S.search.profile = uid; S.search.pub = null; S.search.sent = ""; S.moreKey = ""; renderTab(); window.scrollTo(0, 0);
  if (uid === ME.uid) return; // your own preview is drawn from your log and settings, so it always matches them
  try {
    const [u, shows] = await Promise.all([getDoc(doc(fdb, "profiles", uid)), getDocs(query(collection(fdb, "publicShows"), where("ownerUid", "==", uid)))]);
    if (uid !== ME.uid) await blocksMe(uid, true);
    S.search.pub = { uid, user: { ...(u.exists() ? u.data() : {}), uid }, shows: shows.docs.map(d => ({ ...d.data(), id: d.data().showId || d.id })) };
  } catch (e) { S.search.pub = { uid, user: {}, shows: [], err: true }; }
  if (S.search.profile === uid) renderPublicProfile(uid);
}
// You as people outside your crew see you: the same card and show copies that get published, made fresh.
function myPublic(){ const set = MY(), n = outsideName(PROFILE);
  return { uid: ME.uid, user: { name: n[0] === "@" ? "" : n, handle: PROFILE.handle, photoURL: PROFILE.photoURL || "", coverURL: PROFILE.coverURL || "", bio: PROFILE.bio || "", favBand: PROFILE.favBand || "", favBands: PROFILE.favBands || [], favVenue: PROFILE.favVenue || "", settings: PROFILE.settings || {}, ...wearPublic(set), uid: ME.uid },
    shows: S.shows.filter(sh => goesPublic(sh, set)).map(sh => ({ ...publicPayload(sh, set), id: sh.id })) }; }
function renderPublicProfile(uid){
  const self = uid === ME.uid, P = self ? (S.loaded ? myPublic() : null) : S.search.pub;
  const back = self ? `<button class="backlink" data-myprofile>‹ My profile</button>` : `<button class="backlink" data-sback>‹ Search</button>`;
  const seg = self ? `<div class="seg big" role="group" aria-label="Preview as"><button data-pubview="public" aria-pressed="${S.pubView !== "crew"}">Public</button><button data-pubview="crew" aria-pressed="${S.pubView === "crew"}">Crew</button></div>` : "";
  if (self && S.pubView === "crew") { renderCrewPreview(back, seg); return; }
  if (!P || P.uid !== uid) { $("#view").innerHTML = `<div class="crew">${back}${seg}${skel("tickets")}</div>`; return; }
  const u = P.user, set = settingsOf(u), rel = relationOf(uid) || (S.search.sent === uid ? "sent" : ""), worn = wearClean(set.publicShows === "public" ? u : null);
  if (isBlocked(u)) { $("#view").innerHTML = `<div class="crew">${back}<div class="empty"><h3>Not available</h3><div>${myBlocks().includes(uid) ? `You blocked this account. <button class="linkbtn" data-unblock="${esc(uid)}">Unblock</button>` : "This profile isn't available."}</div></div></div>`; return; }
  const shows = [...P.shows].sort((a, b) => (b.date || "").localeCompare(a.date || "")), done = shows.filter(countsAsShow);
  const top = profileTop({ name: u.name, handle: u.handle, photo: u.photoURL, cover: u.coverURL || "", bio: u.bio, favBands: favList(u), favVenue: u.favVenue || "", patches: set.stats === "public" ? worn.patches : [] }, false, null);
  const act = rel === "sent" ? `<span class="chip unsure">Request sent</span>` : rel === "asked" ? `<button class="btn red" data-sacceptfrom="${esc(uid)}">Accept their request</button>` : `<button class="btn red" data-sadd="${esc(u.handle || "")}">Add to crew</button>`;
  const bands = counts(done.flatMap(counted)), venues = counts(done.map(x => x.venue || "")).filter(v => v.name);
  const tile = (l, v) => `<div class="tile"><div class="lbl">${l}</div><div class="v num">${v}</div></div>`;
  const stats = set.stats === "public" && shows.length ? `<div class="tiles">${tile("Shows", done.length)}${tile("Bands seen", bands.length)}${tile("Venues", venues.length)}</div>` : "";
  const list = shows.length ? `<section class="sect"><h3>Shows${set.stats === "public" ? ` <span class="lbl">${seenText(shows)}</span>` : ""}</h3>${dateList(...byDate(shows), pubTicket, uid + "|public")}</section>`
    : self ? `<div class="empty"><h3>Nothing public yet</h3><div>People outside your crew see no shows yet. ${set.publicShows !== "public" ? "Your privacy settings keep them to your crew." : "Log a show you've been to and it shows up here."}</div></div>`
    : `<div class="empty"><h3>Nothing public</h3><div>@${esc(u.handle || "")} keeps their shows to their crew. Add them to see more once they accept.</div></div>`;
  const note = self ? pvNote("Public preview.", `Anyone signed in to Pit Log can always see your name as ${esc(outsideName(PROFILE))}, your username, photo, background, bio, top bands and favorite venue. Your shows and everything else follow your privacy settings.`, set.searchable === "public" ? "" : "You're hidden from search.") : "";
  const pm = shows.some(x => items(x, "photos").length) ? `<section class="sect"><h3>Photos &amp; videos</h3>${mediaGrid(shows, uid, "")}</section>` : "";
  $("#view").innerHTML = `<div class="crew">${back}${seg}${note}<section class="prof">${top}</section>${self ? "" : `<div class="prof-act">${act}</div>`}${stats}${madeBlock(worn.pins, shows, {})}${pm}${list}${self ? "" : safetyRow(uid, u.handle)}</div>`;
  autoMore("[data-datemore]");
}
// What someone in your crew sees: your log run through your own privacy settings, as a friend would get it.
function crewPreview(){
  const f = { uid: ME.uid, name: PROFILE.name, handle: PROFILE.handle, photo: PROFILE.photoURL, cover: PROFILE.coverURL || "", bio: PROFILE.bio || "",
    favBand: PROFILE.favBand || "", favBands: PROFILE.favBands || [], favVenue: PROFILE.favVenue || "", settings: PROFILE.settings || {}, raw: S.shows, top5: TOP5.mine, family: false, preview: true };
  applyPrivacy(f); return f;
}
// The very page your crew gets (friendPage), minus what only makes sense for somebody else looking at it.
function renderCrewPreview(back, seg){
  const note = pvNote("Crew preview.", "Your crew can always see your name, username, photo, background, bio, top bands and favorite venue, and the shows you've been to. Upcoming shows and details like ratings and photos follow your privacy settings.", "Not shown here: the shows and bands you have in common with each of them.");
  $("#view").innerHTML = `<div class="crew">${back}${seg}${note}${S.loaded ? friendPage(crewPreview(), S.crewView || "shows") : skel("tickets")}</div>`;
  autoMore("[data-datemore]");
}
const pvNote = (title, says, more) => `<div class="pubnote"><b>${title}</b> ${says}${more ? `<div class="ro">${more}</div>` : ""}<button class="btn wbtn" data-privgo>Privacy settings</button></div>`;
// Read-only card for a public show (only the fields its owner made public are present).
function pubTicket(sh){
  const p = parse(sh.date), sup = support(sh), up = isUpcoming(sh), r = Number(sh.rating) || 0;
  const thumbs = [sh.poster && sh.poster.url, ...(sh.photos || []).map(m => m.url)].filter(Boolean).slice(0, 4);
  return `<div class="ticket ${up ? "upcoming" : ""}" style="cursor:default">
    <div class="stub"><div class="mo">${MONTHS[(p.m||1)-1].toUpperCase()}</div><div class="dd num">${p.d||"?"}</div><div class="dw">${DAYS[p.dt.getDay()]}</div></div>
    <div class="tbody"><div class="head">${esc(headline(sh) || "Show")}</div>${sup.length ? `<div class="sup"><b>w/</b> ${esc(sup.join(" · "))}</div>` : ""}
      <div class="venue">${esc([sh.venue, sh.city].filter(Boolean).join(" — ") || "Venue unknown")}</div>
      <div class="chips">${upOrToday(sh) ? `<span class="chip up">${aheadWord(sh)}</span>` : ""}${festChip(sh)}${!up && isFest(sh) && !festPending(sh) ? `<span class="chip">Saw ${counted(sh).length} of ${billOf(sh).length}</span>` : ""}${!up && r ? `<span class="skulls">${[1,2,3,4,5].map(i => SKULLV(r, i)).join("")}</span>` : ""}
        ${sh.ownerUid === ME.uid ? "" : youTooChip(sh)}${sh.spot ? `<span class="chip">${esc(sh.spot)}</span>` : ""}</div>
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
  if (t.hasAttribute("data-sback")) { S.search.profile = null; S.blockConfirm = null; renderSearch(); return true; }
  if (t.dataset.sadd !== undefined) { const uid = S.search.profile, draw = () => { if (S.tab === "search" && uid && S.search.profile === uid) renderPublicProfile(uid); }; // says so at once, and takes it back if it didn't go through
    S.search.sent = uid || ""; draw(); sendRequest(t.dataset.sadd).then(ok => { if (!ok && S.search.sent === uid) S.search.sent = ""; draw(); }); return true; }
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
// What makes a night a festival, for a copy of someone's show: its name, last day and which band plays when. Never who they saw.
const festOf = s => isFest(s) ? { fest: true, festName: s.festName || "", endDate: multiDay(s) ? s.endDate : "", ...(s.bandDay && Object.keys(s.bandDay).length ? { bandDay: { ...s.bandDay } } : {}) } : {};
// Open a new show already filled in from an announced (or someone else's) show.
function openSheetFrom(sh, more){ // more: anything else to fill in (a setlist, say)
  if (holdForm(() => openSheetFrom(sh, more))) return;
  openSheet("__new");
  Object.assign(draft, { date: sh.date, lineup: lineup(sh).slice(), coHead: !!sh.coHead, venue: sh.venue || "", city: sh.city || "", tour: sh.tour || "", ...(webUrl(sh.url || sh.ticketUrl) ? { ticketUrl: webUrl(sh.url || sh.ticketUrl) } : {}) });
  // A festival listing (the festival's name among the "bands", or a huge bill) is logged as a festival.
  const fname = lineup(sh).find(b => FEST_RE.test(b)) || (FEST_RE.test(sh.tour || "") ? sh.tour : "");
  if (isFest(sh)) Object.assign(draft, { ...festOf(sh), coHead: false });
  else if (fname || lineup(sh).length >= 8) Object.assign(draft, { fest: true, festName: fname || "", lineup: lineup(sh).filter(b => b !== fname), coHead: false });
  if (more) Object.assign(draft, more);
  MATCH.dateTouched = true; $("#sheetRoot").innerHTML = ""; S.formWas = null; renderSheet(); // filled in for you, so nothing you typed yet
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

/* ---------- Show day: the pieces (the screen itself is renderShowDay in 21-show-page.js) ---------- */
const showsToday = () => S.shows.filter(x => !x.cancelled).filter(x => x.date === todayISO || (x.endDate && x.date <= todayISO && x.endDate >= todayISO)).sort((a, b) => (a.time || "").localeCompare(b.time || ""));
function catalogFor(x){
  const vk = venueKey(x.venue), lk = normBand(lineup(x)[0]);
  return discRows("").find(r => r.d === x.date && (venueKey(r.v) === vk || (r.l || []).some(b => normBand(b) === lk))) || null;
}
const SD_LOADED = new Set();
async function sdSave(patch, quiet){
  const x = S.shows.find(y => y.id === S.showDayId); if (!x) return;
  if (Object.entries(patch).every(([k, v]) => JSON.stringify(x[k]) === JSON.stringify(v))) return;
  Object.assign(x, patch); if (!quiet) renderShowDay(); else toast("Saved");
  try { await saveMine(x.id, patch); } catch (e) { handleWriteErr(e); }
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
  if (t.hasAttribute("data-sdphotos")) { openSheet(x.id, false, svAdd); return true; }
  if (t.hasAttribute("data-sdshare")) { shareShow(x); return true; }
  return false;
}
document.addEventListener("change", e => { if (e.target.id === "sdHigh" && S.tab === "showday") sdSave({ highlight: e.target.value.trim() }, true); });
const L_addDaysISO = (d, n) => { const x = new Date(d + "T12:00:00"); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
/* ---------- Year in review on Home: December through mid-January, for the year with shows in it ---------- */
function wrapYear(){ const p = parse(todayISO); return p.m === 12 ? p.y : p.m === 1 && p.d <= 15 ? p.y - 1 : 0; }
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
async function gsHide(){ PROFILE.gsHidden = true; cacheProfile(); redrawHome(); toastUndo("Checklist hidden", async () => { PROFILE.gsHidden = false; cacheProfile(); redrawHome(); await updateDoc(doc(fdb, "users", ME.uid), { gsHidden: false }); });
  try { await updateDoc(doc(fdb, "users", ME.uid), { gsHidden: true }); } catch (_) {} }
function gsGo(k){
  if (k === "show") firstShowChoice();
  else if (k === "rate") { const p = sorted().filter(x => !isUpcoming(x)).pop(); if (p) { openSheet(p.id, true); } else openSheet("__new"); }
  else if (k === "photo") editProfile();
  else if (k === "crew") { S.tab = "crew"; S.crewSel = null; renderTab(); window.scrollTo(0, 0); }
  else if (k === "bucket") { S.tab = "me"; renderTab(); setTimeout(() => { const i = $("#bk-in"); if (i) { i.scrollIntoView({ block: "center" }); i.focus(); } }, 60); }
  else if (k === "area") homeAreaModal();
  else if (k === "install") { if (INSTALL_EVT && !PHONE_UA.inApp) { const ev = INSTALL_EVT; ev.prompt(); ev.userChoice.then(c => { INSTALL_EVT = null; tipRerender(); }).catch(() => {}); return; }
    S.showInstall = true; if (S.tab !== "foryou") openHome("foryou"); else redrawHome(); setTimeout(() => { const c = $("#homeInstall"); if (c) c.scrollIntoView({ block: "center", behavior: "smooth" }); }, 60); }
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
  return `<div class="livesl">
    ${lu.length > 1 ? `<div class="seg" role="group" aria-label="Band">${lu.slice().reverse().map(b => `<button data-sdslband="${esc(b)}" aria-pressed="${b === band}">${esc(b)}</button>`).join("")}</div>` : ""}
    <div class="ro">Tap each song when ${esc(band)} plays it. ${played.length ? `${played.length} so far.` : ""}</div>
    ${played.length ? `<ol class="slplayed">${played.map((t, i) => `<li><span>${esc(t)}</span><button class="tixdel" data-sdslundo="${i}" aria-label="Remove ${esc(t)}">×</button></li>`).join("")}</ol>` : ""}
    <div class="slcand">${r === null || r === undefined ? `<span class="ro">Loading their recent songs…</span>` : rest.map(t => `<button class="chip" data-sdsong="${esc(t)}">${esc(t)}</button>`).join("") || `<span class="ro">${cand.length ? "Every suggested song is in." : "No recent setlists to suggest from."}</span>`}</div>
    <form class="bkadd sdslform" autocomplete="off"><input id="sdslIn" placeholder="Another song" maxlength="120" aria-label="Add a song"><button class="btn">Add</button></form></div>`;
}
function sdSong(title, undoIndex){
  const x = S.shows.find(y => y.id === S.showDayId); if (!x) return;
  const lu = lineup(x), band = lu.find(b => normBand(b) === normBand(S.sdBand || "")) || lu[0];
  const list = ((x.songs || {})[band] || []).slice();
  if (undoIndex !== undefined) list.splice(undoIndex, 1); else { const t = String(title || "").trim().slice(0, 120); if (!t || list.some(s => s.toLowerCase() === t.toLowerCase())) return; list.push(t); }
  sdSave({ songs: { ...(x.songs || {}), [band]: list } });
}
document.addEventListener("submit", e => { if (!e.target.classList || !e.target.classList.contains("sdslform")) return; e.preventDefault(); const i = $("#sdslIn"); if (i && i.value.trim()) { sdSong(i.value); } });
/* ---------- Band profile: photo + bio (MusicBrainz / Wikipedia), your history, crew, upcoming dates ---------- */
const BANDINFO = new Map();
function openBand(name){
  if (!name || holdForm(() => openBand(name))) return;
  if (S.open) { try { closeSheet(); } catch (_) {} }
  if (S.tab !== "band") S.bandBack = S.tab;
  S.band = name; S.tab = "band"; renderTab(); window.scrollTo(0, 0);
}
async function bandInfoFor(name){
  const k = normBand(name); if (BANDINFO.has(k)) return BANDINFO.get(k);
  const p = callAccount("bandInfo", { band: name }).catch(() => ({ found: false, name, err: true }));
  BANDINFO.set(k, p); const v = await p; BANDINFO.set(k, v); return v;
}
/* Band page: "What they've been playing" stays closed until tapped (no spoilers, and no lookup unless asked). */
const RECENT = { open: new Set(), data: new Map() };
function recentBody(name){
  const k = normBand(name), r = RECENT.data.get(k);
  if (r === undefined) { RECENT.data.set(k, null); callAccount("recentSetlists", { band: name }).then(j => RECENT.data.set(k, j.recent || false)).catch(e => RECENT.data.set(k, { err: e.message })).finally(() => { if (S.tab === "band" && normBand(S.band || "") === k) { const box = document.querySelector(".brecent"); if (box) box.innerHTML = recentBody(name); } }); }
  const cur = RECENT.data.get(k);
  if (cur === null) return `<div class="ro">Checking setlist.fm…</div>`;
  if (cur === false) return `<div class="ro">No recent setlists on setlist.fm for them yet.</div>`;
  if (cur.err) return `<div class="ro">Couldn't reach setlist.fm. Close and open this again in a minute.</div>`;
  const L = cur.last;
  return `<div class="ro">Last show with a setlist: <b class="bone">${esc(fmtDate(L.date))}</b> · ${esc([L.venue, L.city].filter(Boolean).join(", "))}${L.tour ? ` · ${esc(L.tour)}` : ""}</div>
    <ol class="setl">${L.songs.map(x => `<li>${esc(x)}</li>`).join("")}</ol>
    ${cur.of > 1 ? `<div class="lbl" style="margin-top:12px">Most played, last ${cur.of} shows</div><div class="rank">${cur.top.slice(0, 8).map(([song, n]) => `<div class="row"><span class="n">${esc(song)}</span><span class="num lbl" style="color:var(--bone)">${n}/${cur.of}</span><div class="track"><i style="width:${(n / cur.of * 100).toFixed(0)}%"></i></div></div>`).join("")}</div>` : ""}
    <div class="ro" style="margin-top:8px">From <a href="${esc(L.url || "https://www.setlist.fm")}" target="_blank" rel="noopener">setlist.fm</a></div>`;
}
document.addEventListener("toggle", e => { const d = e.target; if (!d || !d.dataset || d.dataset.brecent === undefined) return; const name = d.dataset.brecent, k = normBand(name);
  if (d.open) { RECENT.open.add(k); const box = d.querySelector(".brecent"); if (box && !box.innerHTML.trim()) box.innerHTML = recentBody(name); } else RECENT.open.delete(k); }, true);
/* Following a band: new tour dates near you as a phone alert, weekly unless they change it in Settings. */
function bandAvg(name){ const k = normBand(name); const r = S.shows.filter(s => !isUpcoming(s)).map(s => Number((s.bandRatings || {})[lineup(s).find(b => normBand(b) === k)]) || 0).filter(Boolean); return r.length ? r.reduce((a, b) => a + b, 0) / r.length : 0; }
// Followed = you chose to follow them (a high rating no longer follows a band on its own).
function follows(name){ const k = normBand(name); if ((PROFILE.followOff || []).includes(k)) return false; return (PROFILE.follow || []).some(b => normBand(b) === k); }
/* ---------- Follow and Bucket list: one control, everywhere a band shows up ----------
   A band is exactly one of: neither, Following, or Bucket list, and only that one button is lit. Bucket list is the
   step up from Following: it gets everything Following does (new tour dates near you in Discover, Just announced,
   the Sunday recap and on your phone) plus the top of every list and the On sale now tracker. Tap the lit button to
   turn it off; tap the other one to switch. */
function trackOf(name){ const k = normBand(name);
  if (bucketOf(PROFILE).some(b => normBand(b) === k)) return "bucket";
  return follows(name) ? "follow" : ""; }
function trackBtns(name, v){
  const st = trackOf(name), f = st === "follow", b = st === "bucket", n = esc(name);
  const fa = f ? `Stop following ${n}` : b ? `Move ${n} from your bucket list to Following` : `Follow ${n}`, ba = b ? `Take ${n} off your bucket list` : `Add ${n} to your bucket list`;
  if (v === "mini") return `<span class="track mini st-${st || "none"}" data-tband="${n}" data-tv="mini" role="group" aria-label="${n}">
    <button type="button" class="tkb${f ? " on" : ""}" data-trk="follow" aria-pressed="${f}" aria-label="${fa}"><i>${f ? "★" : "☆"}</i><span>${f ? "Following" : "Follow"}</span></button>
    <button type="button" class="tkb bk${b ? " on" : ""}" data-trk="bucket" aria-pressed="${b}" aria-label="${ba}"><i>${b ? "✓" : "+"}</i><span>Bucket</span></button></span>`;
  return `<span class="track st-${st || "none"}" data-tband="${n}" data-tv="${v || "full"}" role="group" aria-label="${n}">
    <button type="button" class="btn sm tkb${f ? " on" : ""}" data-trk="follow" aria-pressed="${f}" aria-label="${fa}">${f ? "★ Following" : "☆ Follow"}</button>
    <button type="button" class="btn sm tkb bk${b ? " on" : ""}" data-trk="bucket" aria-pressed="${b}" aria-label="${ba}">${b ? "✓ Bucket list" : "+ Bucket list"}</button></span>`;
}
/* Saving band lists: only what you added or removed is sent, so a change made on another phone in the meantime stays.
   The whole list is written only when something goes back into the middle of it (Undo), from the list as it is now. */
async function saveLists(next){
  const uni = {}, rem = {}, whole = {};
  for (const [f, list] of Object.entries(next)) { const cur = Array.isArray(PROFILE[f]) ? PROFILE[f] : [], add = list.filter(x => !cur.includes(x)), gone = cur.filter(x => !list.includes(x));
    if (!add.length && !gone.length && cur.length === list.length) continue;
    if (stable([...cur.filter(x => list.includes(x)), ...add]) !== stable(list)) { whole[f] = list; continue; }
    if (gone.length) rem[f] = arrayRemove(...gone); if (add.length) uni[f] = arrayUnion(...add); }
  Object.assign(PROFILE, next); cacheProfile();
  const parts = [rem, { ...uni, ...whole }].filter(x => Object.keys(x).length); if (!parts.length) return;
  const b = writeBatch(fdb); for (const x of parts) b.update(doc(fdb, "users", ME.uid), x); await b.commit();
}
// Puts one band back where it was, in the list as it is now.
const putBack = (now, old, k, keyOf = normBand) => { const i = old.findIndex(b => keyOf(b) === k), l = now.filter(b => keyOf(b) !== k); if (i >= 0) l.splice(Math.min(i, l.length), 0, old[i]); return l; };
const TRACK_HELP = "Following: new tour dates near you, once a week. Bucket list: a step up. You hear right away, and they go to the top of every list and the On sale now tracker.";
async function setTrack(name, next, quiet){
  const k = normBand(name), old = { bucket: bucketOf(PROFILE).slice(), follow: (PROFILE.follow || []).slice(), followOff: (PROFILE.followOff || []).slice() };
  const was = trackOf(name);
  let bucket = old.bucket.filter(b => normBand(b) !== k), follow = old.follow.filter(b => normBand(b) !== k), off = old.followOff.filter(x => x !== k);
  if (next === "bucket") { if (bucket.length >= 50) { toast("Bucket list is full (50 bands)"); return; } bucket.push(name); }
  else if (next === "follow") follow.push(name);
  const v = { bucket, follow: follow.slice(-300), followOff: off.slice(-300) };
  const put = async val => { const p = saveLists(val); refreshTrack(name); try { await p; } catch (e) { handleWriteErr(e); } };
  await put(v);
  if (quiet) return;
  const where = dateWhere(next === "bucket" ? "bucket" : "follow");
  const msg = next === "bucket" ? (was === "follow" ? `${name} moved up to your bucket list` : `${name} is on your bucket list. ${where}.`)
    : next === "follow" ? (was === "bucket" ? `${name} moved from your bucket list to Following` : `Following ${name}. ${where}.`)
    : was === "bucket" ? `${name} is off your bucket list` : `Not following ${name}`;
  toastUndo(msg, () => put({ bucket: putBack(bucketOf(PROFILE), old.bucket, k), follow: putBack(PROFILE.follow || [], old.follow, k), followOff: putBack(PROFILE.followOff || [], old.followOff, k, x => x) }));
}
// Redraw every control for that band in place (keeps scroll), then the screens whose lists depend on it.
function refreshTrack(name){
  const k = normBand(name);
  document.querySelectorAll(".track[data-tband]").forEach(el => { if (normBand(el.dataset.tband) !== k) return; const w = document.createElement("span"); w.innerHTML = trackBtns(el.dataset.tband, el.dataset.tv); el.replaceWith(w.firstElementChild); });
  if (S.tab === "me") renderMe(); else if (HOME_TABS.has(S.tab)) redrawHome(); else if (S.tab === "band" && normBand(S.band) === k) renderBand();
}
document.addEventListener("click", e => {
  const b = e.target.closest && e.target.closest("[data-trk]"); if (!b) return; const box = b.closest(".track"); if (!box) return;
  e.preventDefault(); e.stopPropagation();
  const name = box.dataset.tband, st = trackOf(name);
  const want = b.dataset.trk === "follow" ? "follow" : "bucket";
  setTrack(name, st === want ? "" : want);
}, true);

// Whose pictures these are, and how a band gets them changed or taken down.
function bandCredits(I){
  const link = (u, l) => u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${l}</a>` : l, bits = [];
  if (I && I.logo) bits.push(`Logo: ${esc(I.logo.credit || "")}${I.logo.credit && I.logo.src === "commons" ? ", " : ""}${I.logo.src === "commons" ? link(I.logo.page, "Wikimedia Commons") : ""}`.replace(/: $/, ": added by Pit Log"));
  if (I && I.image && I.imageCredit !== "your Vault") bits.push(`Photo: ${esc(I.imageCredit || "")}${I.imageCredit ? "" : link(I.wiki, "Wikimedia Commons")}`);
  return `<div class="bcred ro">${bits.length ? bits.join(". ") + ". " : ""}Band names, logos and photos belong to their owners and are only here to show who's who. Your band or your picture? <a href="terms.html#band-pictures" target="_blank" rel="noopener">Ask us to change it or take it down</a>.</div>`;
}
function renderBand(){
  const name = S.band || "", k = normBand(name);
  const has = s => (upOrToday(s) ? lineup(s) : counted(s)).some(b => normBand(b) === k);
  const mine = S.shows.filter(has).sort((a, b) => (b.date || "").localeCompare(a.date || "")), seen = mine.filter(countsAsShow), coming = mine.filter(toCome);
  const brs = mine.filter(onceStarted).map(s => Number((s.bandRatings || {})[lineup(s).find(b => normBand(b) === k)]) || 0).filter(Boolean);
  const avgB = brs.length ? brs.reduce((a, b) => a + b, 0) / brs.length : 0;
  const head = seen.filter(s => normBand(lineup(s)[0]) === k || (s.coHead && normBand(lineup(s)[1]) === k)).length;
  const crewSeen = friendList().map(f => ({ f, n: (f.shows || []).filter(s => countsAsShow(s) && has(s)).length })).filter(x => x.n).sort((a, b) => (countsShown(b.f) ? b.n : 1) - (countsShown(a.f) ? a.n : 1)); // the order gives nothing away either
  const crewGoing = friendList().filter(f => (f.shows || []).some(s => toCome(s) && has(s)));
  const inBucket = (PROFILE.bucket || []).some(b => normBand(b) === k);
  // Upcoming dates from the Discover catalog (Ticketmaster, PA/NJ/DE/NY).
  const dates = []; for (const r of discRows()) if (r.d >= todayISO && (r.l || []).some(b => normBand(b) === k)) dates.push(r);
  dates.sort((a, b) => a.d.localeCompare(b.d));
  const tours = [...new Set(dates.map(r => r.t).filter(Boolean))];
  const myV = myVenues();
  const info = BANDINFO.get(k), ready = info && !(info instanceof Promise);
  let I = ready ? info : null;
  // No photo out there: use one of your own (a photo tagged with them, else a poster from a show they played).
  if (I && !I.image) { const own = seen.flatMap(s => items(s, "photos").filter(m => m.type !== "video" && (m.bands || []).some(b => normBand(b) === k)).map(m => m.url || m.id))[0] || (seen.find(s => s.poster) && pid(seen.find(s => s.poster).poster));
    if (own) I = { ...I, image: src(own), imageSmall: "", imageCredit: "your Vault" }; }
  const tile = (l, v) => `<div class="tile"><div class="lbl">${l}</div><div class="v num">${v}</div></div>`;
  const link = (u, l) => u ? `<a class="chip blink" href="${esc(u)}" target="_blank" rel="noopener">${l}</a>` : "";
  $("#view").innerHTML = `<div class="bandp">
    <button class="backlink" data-bandback>‹ Back</button>
    <section class="bhero${I && I.image ? " hasimg" : ""}">${I && I.image ? `<div class="bimg"><img src="${esc(I.image)}" alt="${esc(name)}" referrerpolicy="no-referrer" data-alt="${esc(I.imageSmall || "")}" onerror="if(this.dataset.alt&&this.src!==this.dataset.alt){this.src=this.dataset.alt}else{this.closest('.bhero').classList.remove('hasimg');this.parentNode.remove()}"></div>` : ""}
      <div class="bhead">${I && I.logo ? rowPic(name, "big blogo", { u: I.logo.url, logo: true, tone: I.logo.tone || "own" }) : ""}<h2 class="bname">${esc((I && I.name) || name)}</h2>
        <div class="bmeta">${I ? esc([I.origin, I.formed ? (I.ended ? `${I.formed}–${I.ended === "yes" ? "" : I.ended}` : `since ${I.formed}`) : ""].filter(Boolean).join(" · ")) : `<span class="ro">Looking them up…</span>`}</div>
        ${I && I.genres && I.genres.length ? `<div class="tagrow">${I.genres.map(g => `<span class="chip dim">${esc(g)}</span>`).join("")}</div>` : ""}</div></section>
    <div class="tagrow">${link(spotifyUrl(name) && (I && I.links && I.links.spotify || spotifyUrl(name)), "▶ Spotify")}${I && I.links ? link(I.links.site, "Website") + link(I.links.instagram, "Instagram") + link(I.links.bandcamp, "Bandcamp") + link(I.links.youtube, "YouTube") : ""}
</div>
    <div class="btrack">${trackBtns(name, "full")}<div class="ro">${TRACK_HELP}</div></div>
    ${I && I.about ? `<section class="sect"><h3>About</h3><p class="babout">${esc(I.about)}</p>${I.wiki ? `<div class="ro">From <a href="${esc(I.wiki)}" target="_blank" rel="noopener">Wikipedia</a>${I.image ? `, photo ${I.imageCredit === "your Vault" ? "from your Vault" : "via " + esc(I.imageCredit || "Wikimedia Commons")}` : ""}.</div>` : ""}</section>` : ready && !I.found ? `<div class="ro" style="margin-top:8px">No profile found for this band yet.</div>` : ""}
    <section class="sect"><h3>You and ${esc((I && I.name) || name)}</h3>
      ${seen.length || coming.length ? `<div class="tiles">${tile("Times seen", seen.length)}${tile("As headliner", head)}${tile("First seen", seen.length ? parse(seen[seen.length - 1].date).y : "–")}${tile("Your rating", avgB ? fmtRating(avgB) : "–")}</div>
        <div class="plist">${coming.map(s => showRow(s, null, isUpcoming(s) ? "Coming up" : aheadWord(s))).join("")}${seen.slice(0, 6).map(s => showRow(s, null, "")).join("")}</div>${seen.length > 6 ? `<div class="ro">+${seen.length - 6} more in your log</div>` : ""}`
        : `<div class="ro">Not in your log yet.${inBucket ? " They're on your bucket list." : ""}</div>`}</section>
    ${crewSeen.length || crewGoing.length ? `<section class="sect"><h3>Your crew</h3>${crewGoing.length ? `<div class="ro">Going: <b class="bone">${crewGoing.map(f => esc(personLabel(f.uid, "@" + f.handle))).join(", ")}</b></div>` : ""}
      ${crewSeen.length ? `<div class="ro">Seen them: ${crewSeen.slice(0, 6).map(x => `<b class="bone">${esc(personLabel(x.f.uid, "@" + x.f.handle))}</b>${crewTimes(x.f, x.n)}`).join(" · ")}</div>` : ""}</section>` : ""}
    <section class="sect"><h3>Upcoming dates <span class="lbl">${dates.length}</span></h3>
      ${tours.length ? `<div class="ro" style="margin-bottom:6px">${esc(tours.slice(0, 2).join(" · "))}</div>` : ""}
      ${dates.length ? `<div class="tdates">${dates.slice(0, 8).map((r, i) => { const p = parse(r.d), inLog = S.shows.some(o => sameShow(o, { date: r.d, venue: r.v, lineup: r.l }));
        return `<div class="ddate${venueVisits(r.v, r.y, myV) ? " pv" : ""}"><span class="pdate"><b class="num">${p.d}</b>${MONTHS[p.m - 1]} · ${DAYS[p.dt.getDay()]}</span><div class="pt"><div class="dv"><button class="bandlink" data-venuep="${esc(r.v)}" data-vcity="${esc(r.y || "")}">${esc(r.v)}</button></div><div class="ro">${esc(r.y)}${normBand(r.l[0]) !== k ? ` · with ${esc(r.l[0])}` : ""}</div>
          <div class="tagrow">${inLog ? `<span class="chip tog">In your log</span>` : `${ticketLink(r.u)}<button class="chip catadd" data-bandadd="${i}">+ Add to my shows</button>`}</div></div></div>`; }).join("")}</div>${dates.length > 8 ? `<button class="btn ghost dmore" data-bandmore>See all ${dates.length} in Discover</button>` : ""}`
        : `<div class="ro">${DISC.months ? "No upcoming dates in the areas Pit Log covers right now." : "Loading tour dates…"}</div>`}</section>
    ${FEAT.setlist ? `<section class="sect"><details class="spoil" data-brecent="${esc(name)}" ${RECENT.open.has(k) ? "open" : ""}><summary><span class="fst"><h3>What they've been playing</h3><span class="ro">Hidden in case you'd rather be surprised. Tap to show their latest setlist.</span></span><span class="chev" aria-hidden="true">›</span></summary><div class="brecent">${RECENT.open.has(k) ? recentBody(name) : ""}</div></details>${bandSongsLink(name, seen)}</section>` : bandSongsLink(name, seen)}
    <section class="sect"><h3>Past tours</h3><div class="ro" style="margin-bottom:8px">Find a night you were at, with the full bill and setlists.</div>${FEAT.setlist ? `<button class="btn" data-bandpast>Search past shows</button>` : `<div class="soon"><b>Coming soon:</b> past tours from setlist.fm.</div>`}</section>
    ${touredWith(name, dates)}
    ${bandCredits(I)}${FEAT.admin ? `<button type="button" class="linkbtn" data-admbandgo="${esc(name)}">Change this band's pictures (admin)</button>` : ""}
  </div>`;
  S.bandDates = dates.slice(0, 8); savedTours(name);
  if (!info) bandInfoFor(name).then(() => { if (S.tab === "band" && normBand(S.band) === k) renderBand(); });
  if (!DISC.months) loadDiscover().then(() => { if (S.tab === "band" && normBand(S.band) === k) renderBand(); });
}
// Discover → Bands: every band you know of, whether or not they're touring. Search any band to open its profile.
const BANDQ = { q: "", list: "all", n: 40, key: "" };
document.addEventListener("click", e => { const m = e.target.closest && e.target.closest("[data-bmore]"); if (m && S.tab === "disc") { const y = window.scrollY; BANDQ.n += 60; drawBands(); window.scrollTo(0, y); } });
document.addEventListener("click", e => { const b = e.target.closest && e.target.closest("[data-blist]"); if (!b || S.tab !== "disc") return; BANDQ.list = b.dataset.blist; drawBands(); window.scrollTo({ top: 0, behavior: "smooth" }); });
function bandDirectory(){
  const m = new Map(), add = (name, f) => { const k = normBand(name); if (!k) return; const e = m.get(k) || { name, k, seen: 0, up: 0, crew: new Set(), bucket: false, fol: false, dates: 0 }; f(e); m.set(k, e); };
  for (const s of S.shows) for (const b of toCome(s) ? billOf(s) : countsAsShow(s) ? counted(s) : []) add(b, e => toCome(s) ? e.up++ : e.seen++);
  for (const b of (PROFILE.bucket || [])) add(b, e => { e.bucket = true; });
  for (const b of followOf(PROFILE)) add(b, e => { e.fol = true; });
  for (const f of friendList()) for (const s of (f.shows || [])) for (const b of lineup(s)) add(b, e => e.crew.add(f.uid));
  for (const r of discRows()) if (r.d >= todayISO) for (const b of (r.l || []).slice(0, 4)) add(b, e => { e.dates++; });
  return [...m.values()];
}
function renderBands(){
  $("#view").innerHTML = `<div class="disc">${dviewSeg()}
    <form id="bandForm" class="dsearch" autocomplete="off"><input class="search" id="bq" value="${esc(BANDQ.q)}" placeholder="Find any band" autocapitalize="none" spellcheck="false" aria-label="Band"><button class="dfbtn" type="submit" aria-label="Open band">Go ›</button></form>
    <div id="bres"></div></div>`;
  drawBands();
  if (!DISC.months) loadDiscover().then(() => { if (S.tab === "disc" && S.disc.view === "bands") drawBands(); });
}
function drawBands(){
  const box = $("#bres"); if (!box) return;
  const q = BANDQ.q.trim().toLowerCase(), all = bandDirectory().filter(e => !q || e.name.toLowerCase().includes(q));
  const card = e => `<div class="bandcard"><button type="button" class="bc-main" data-bandp="${esc(e.name)}"><span class="bc-n">${esc(e.name)}</span><span class="bc-m">${[ e.seen ? `<span class="chip">Seen ${e.seen}×</span>` : "", e.up ? `<span class="chip up">Going</span>` : "", e.dates ? `<span class="chip pvc">${e.dates} date${e.dates > 1 ? "s" : ""}</span>` : "", e.crew.size && !e.seen ? `<span class="chip tog">${e.crew.size} crew</span>` : ""].join("")}</span></button>${trackBtns(e.name, "mini")}</div>`;
  const sect = (title, list, note, lim) => list.length ? `<section class="sect"><h3>${title} <span class="lbl">${list.length}</span></h3>${note ? `<div class="ro" style="margin-bottom:6px">${note}</div>` : ""}<div class="bandlist">${list.slice(0, lim || list.length).map(card).join("")}</div></section>` : "";
  const by = f => (a, b) => f(b) - f(a) || a.name.localeCompare(b.name);
  const bucket = all.filter(e => e.bucket).sort(by(e => e.dates * 10 + e.crew.size));
  const following = all.filter(e => e.fol && !e.bucket).sort(by(e => e.dates * 10 + e.crew.size));
  const mine = all.filter(e => e.seen && !e.bucket).sort(by(e => e.seen * 100 + e.dates));
  const crewOnly = all.filter(e => !e.seen && !e.bucket && !e.fol && e.crew.size).sort(by(e => e.crew.size * 10 + e.dates));
  const touring = all.filter(e => e.dates && !e.seen && !e.bucket && !e.fol && !e.crew.size).sort(by(e => e.dates));
  const exact = q && !all.some(e => e.name.toLowerCase() === q) ? `<button class="bandcard any" data-bandp="${esc(BANDQ.q.trim())}"><span class="bc-n">${esc(BANDQ.q.trim())}</span><span class="bc-m ro">Open band profile</span><span class="chev">›</span></button>` : "";
  // One list at a time, picked from a swipeable row (All shows a few of each).
  const lists = [["all", "All"], ["bucket", "Bucket list", bucket], ["following", "Following", following], ["seen", "Seen", mine], ["crew", "Crew's bands", crewOnly], ["touring", "Touring near you", touring]].filter(x => !x[2] || x[2].length);
  const pick = lists.some(x => x[0] === BANDQ.list) ? BANDQ.list : "all";
  if (BANDQ.key !== pick + "|" + q) { BANDQ.key = pick + "|" + q; BANDQ.n = 40; } // one list shows 40 bands, then more as you scroll
  const chips = q ? "" : `<div class="dchips" role="group" aria-label="Which bands">${lists.map(([k, l, arr]) => `<button class="dchip${pick === k ? " on" : ""}" data-blist="${k}" aria-pressed="${pick === k}">${l}${arr ? ` <span class="dcn">${arr.length}</span>` : ""}</button>`).join("")}</div>`;
  const one = (title, list, note, k) => pick === "all" || q ? sect(title, list, note, q ? 60 : 4) + (!q && list.length > 4 ? `<button class="linkbtn seeall" data-blist="${k}">See all ${list.length} ›</button>` : "") : pick === k ? sect(title, list, note, BANDQ.n) + (list.length > BANDQ.n ? `<button class="btn ghost dmore" data-bmore>Show more bands (${list.length - BANDQ.n} left)</button>` : "") : "";
  box.innerHTML = chips + exact + one("Bucket list", bucket, "", "bucket") + one("Following", following, "Tour alerts only, not on your bucket list.", "following") + one("Bands you've seen", mine, "", "seen") + one("Your crew's bands", crewOnly, "Bands your crew has seen or is going to, that you haven't.", "crew") + one("Touring near you", touring, "Bands with upcoming dates near you that you haven't seen yet.", "touring")
    || `<div class="empty"><h3>No bands match</h3><div>Tap <b>Go</b> to look up "${esc(BANDQ.q)}" anyway.</div></div>`;
  autoMore("[data-bmore]");
}
document.addEventListener("input", e => { if (e.target.id === "bq") { BANDQ.q = e.target.value; clearTimeout(BANDQ.t); BANDQ.t = setTimeout(drawBands, 120); } });
document.addEventListener("submit", e => { if (e.target.id === "bandForm") { e.preventDefault(); const v = ($("#bq").value || "").trim(); if (v) openBand(v); } });
function bandClick(t){
  if (t.dataset.bandp) { openBand(t.dataset.bandp); return true; }
  if (S.tab !== "band") return false;
  if (t.hasAttribute("data-bandback")) { if (NAV.stack.length) { history.back(); return true; } S.tab = S.bandBack && S.bandBack !== "band" ? S.bandBack : "home"; renderTab(); return true; }
  if (t.dataset.bandadd !== undefined) { const r = (S.bandDates || [])[Number(t.dataset.bandadd)]; if (r) openSheetFrom({ date: r.d, lineup: r.l, coHead: !!r.c, venue: r.v, city: r.y, tour: r.t || "" }); return true; }
  if (t.hasAttribute("data-bandmore")) { S.disc.view = "up"; S.disc.q = S.band; S.disc.mode = "all"; S.tab = "disc"; renderTab(); return true; }
  if (t.hasAttribute("data-bandpast")) { S.disc.view = "past"; PAST.q = S.band; S.tab = "disc"; renderTab(); searchPast(false); return true; }
  return false;
}

/* ---------- Tour poster offers ----------
   When you save a show without a poster, look for the same tour logged by someone else (your crew, or anyone's
   public shows): same headliner, plus the same tour name or a date within ~6 weeks. Offer their poster with a preview. */
// Posters your crew offered on this show (the server adds these when someone in your crew adds one), minus any you turned down.
const posterOffersOf = s => !s || s.poster ? [] : (Array.isArray(s.posterOffers) ? s.posterOffers : []).filter(o => o && o.url && !(s.posterDeclined || []).includes(o.url));
async function posterCandidates(s){
  const offered = posterOffersOf(s).map(o => ({ url: o.url, who: o.anon ? { uid: "", handle: "" } : { uid: o.from, handle: o.handle || "" }, show: { date: o.date || s.date, venue: o.venue || "" } }));
  const head = normBand(lineup(s)[0] || ""); if (!head || !s.date) return offered;
  const tour = normBand(s.tour || ""), day = iso => parse(iso).dt.getTime() / 864e5;
  const fits = o => { if (!o || !o.poster || !o.date) return false; const lu = lineup(o).map(normBand); if (!lu.includes(head)) return false;
    const t2 = normBand(o.tour || ""), near = Math.abs(day(o.date) - day(s.date)) <= 45;
    return tour && t2 ? (t2 === tour || t2.includes(tour) || tour.includes(t2)) && Math.abs(day(o.date) - day(s.date)) <= 400 : near; };
  const out = [...offered], seen = new Set([...(s.posterDeclined || []), ...offered.map(o => o.url)]);
  const push = (o, who) => { const u = pid(o.poster); if (!u || seen.has(u)) return; seen.add(u); out.push({ url: u, who, show: o }); };
  for (const f of friendList()) for (const o of (f.shows || [])) if (fits(o)) push(o, f);
  try { await fetchPublicBand(head); for (const o of (MATCH.pub.get("bandKeys:" + head) || [])) if (fits(o) && o.ownerUid !== (ME && ME.uid)) push(o, o.posterCredit ? { uid: o.ownerUid, handle: o.ownerHandle || "" } : { uid: "", handle: "" }); } catch (_) {}
  return out.slice(0, 4);
}
async function offerPoster(s, afterSave){
  if (!s || !s.id || s.poster || (s.posterSkip && !posterOffersOf(s).length)) return;
  const list = await posterCandidates(s); if (!list.length) return;
  const cur = S.shows.find(x => x.id === s.id); if (!cur || cur.poster) return;
  if (afterSave && $("#modalRoot").innerHTML) return;
  let pick = 0;
  const root = $("#modalRoot");
  const draw = () => { root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Tour poster available"><div class="mbox posteroffer">
    <h3>Tour poster available</h3>
    <div class="ro">${list.length > 1 ? `${list.length} people logged this tour with a poster. Pick one for` : `${list[0].who.handle ? esc(handleLabel(list[0].who.handle)) : "Someone who was there"} logged this tour with a poster. Use it for`} <b class="bone">${esc(headline(s))}</b> on ${esc(fmtDate(s.date))}?</div>
    <div class="poprev"><img src="${esc(src(list[pick].url))}" alt="Tour poster${list[pick].who.handle ? " from " + esc(handleLabel(list[pick].who.handle)) : ""}" onerror="this.alt='Preview unavailable'"></div>
    <div class="ro" style="text-align:center">From ${list[pick].who.handle ? esc(handleLabel(list[pick].who.handle)) + "'s" : "a"} ${esc(fmtDate(list[pick].show.date))} show${list[pick].show.venue ? " at " + esc(list[pick].show.venue) : ""}</div>
    ${list.length > 1 ? `<div class="pothumbs">${list.map((c, i) => `<button class="pothumb${i === pick ? " on" : ""}" data-popick="${i}" aria-label="Poster ${i + 1}"><img src="${esc(src(c.url))}" alt=""></button>`).join("")}</div>` : ""}
    <div class="mbtns"><button class="btn ghost" data-pono>No thanks</button><button class="btn red" data-poyes>Use this poster</button></div></div></div>`; };
  draw();
  root.onclick = async e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.popick) { pick = Number(b.dataset.popick); draw(); return; }
    // No thanks turns down just the posters shown here; a different poster for this tour can still be offered later.
    if (b.hasAttribute("data-pono")) { root.innerHTML = ""; root.onclick = null; const urls = list.map(c => c.url);
      try { const cur = S.shows.find(x => x.id === s.id) || s; await updateDoc(myShow(s.id), { posterDeclined: [...new Set([...(cur.posterDeclined || []), ...urls])].slice(-50), posterOffers: (cur.posterOffers || []).filter(o => o && !urls.includes(o.url)) }); } catch (_) {} return; }
    if (b.hasAttribute("data-poyes")) {
      const c = list[pick]; b.disabled = true; b.textContent = "Adding…";
      try { const m = await copyMedia({ url: c.url, type: "image" }, s.id, "poster", c.who.uid);
        await updateDoc(myShow(s.id), { poster: { url: m.url, path: m.path, ...(m.sharedFrom ? { sharedFrom: m.sharedFrom } : {}) }, posterOffers: [], posterAt: Date.now() });
        toast("Poster added 🤘"); } catch (err) { handleWriteErr(err); }
      root.innerHTML = ""; root.onclick = null;
    }
  };
}

// From an Activity item or a phone alert: open the show, then the poster preview.
function openPosterOffer(id){
  const s = S.shows.find(x => x.id === id); if (!s) { toast("That show was deleted"); return; }
  S.tab = "shows"; renderTab(); openSheet(id);
  if (s.poster) { toast("This show already has a poster"); return; }
  setTimeout(() => offerPoster(S.shows.find(x => x.id === id) || s), 350);
}

/* ---------- Crew feed: what your crew added lately ---------- */
const relTime = ms => { const m = Math.round((Date.now() - ms) / 60000); if (m < 1) return "just now"; if (m < 60) return m + "m ago"; const h = Math.round(m / 60); if (h < 24) return h + "h ago"; const d = Math.round(h / 24); return d < 7 ? d + "d ago" : fmtDate(new Date(ms).toISOString().slice(0, 10)); };
/* Feed events: logged / going, rated, photos added, tour poster added, and "just saw" for shows from the last few
   days. Several things one person did to one show within two hours read as one line ("logged and rated"). */
const KIND_ORDER = ["cancelled", "extra", "logged", "going", "attended", "rated", "photos", "poster"];
const FEED_SORTS = [["recent", "Most recent"], ["relevant", "Most relevant"], ["dateDesc", "Show date, newest first"], ["dateAsc", "Show date, oldest first"]];
function feedItems(){
  const raw = [], dayMs = iso => parse(iso).dt.getTime();
  const myBands = new Set([...S.shows.flatMap(x => isUpcoming(x) ? [] : counted(x)), ...bucketOf(PROFILE), ...followOf(PROFILE)].map(normBand));
  for (const f of friendList()) for (const s of (f.shows || [])) {
    if (ME && s.addedBy === ME.uid) continue; // shows you put in their log (Crew Family)
    if (!s.date) continue;
    const up = isUpcoming(s) || s.date === todayISO, ago = (dayMs(todayISO) - dayMs(s.date)) / 864e5;
    const ev = (kind, at) => raw.push({ kind, at, s, f });
    if (s.cancelled) { if (Number(s.cancelled.at) && Date.now() - s.cancelled.at < 30 * 864e5) ev("cancelled", Number(s.cancelled.at)); continue; } // a cancelled night only says so
    { const x = extraOf(s); if (x && x.n > 0) ev("extra", Number(x.at)); }
    if (Number(s.addedAt)) ev(up ? "going" : "logged", Number(s.addedAt));
    if (Number(s.ratedAt) && Number(s.rating) && !up) ev("rated", Number(s.ratedAt));
    if (Number(s.photosAt) && items(s, "photos").length) ev("photos", Number(s.photosAt));
    if (Number(s.posterAt) && s.poster) ev("poster", Number(s.posterAt));
    if (!up && ago >= 0 && ago <= 3 && !raw.some(e => e.s === s)) ev("attended", dayMs(s.date) + 23 * 36e5); // "just saw", when nothing else happened
    if (!raw.some(e => e.s === s) && Math.abs(ago) <= 60) ev(up ? "going" : "attended", 0); // older shows with no timestamps
  }
  // One person, one show, close together: one line.
  const merged = [];
  for (const e of raw.sort((a, b) => b.at - a.at)) {
    const m = merged.find(x => x.f.uid === e.f.uid && x.s === e.s && (Math.abs(x.at - e.at) < 2 * 36e5 || !e.at || e.kind === "attended"));
    if (m) { if (!m.kinds.includes(e.kind) && e.kind !== "attended") { m.kinds.push(e.kind); m.kinds.sort((p, q) => KIND_ORDER.indexOf(p) - KIND_ORDER.indexOf(q)); } continue; }
    merged.push({ ...e, kinds: [e.kind] });
  }
  // The same night logged by several of your crew reads as one line.
  const out = [];
  for (const e of merged) {
    const same = out.find(x => x.kinds.join() === e.kinds.join() && ["logged", "going", "attended", "cancelled"].includes(e.kinds[0]) && e.kinds.length === 1 && sameShow(x.s, e.s));
    if (same) { if (!same.who.some(w => w.uid === e.f.uid)) same.who.push(e.f); same.at = Math.max(same.at, e.at); continue; }
    out.push({ ...e, who: [e.f] });
  }
  out.push(...top5FeedItems()); // "picked their top 5 of 2026"
  const score = x => { const s = x.s, up = isUpcoming(s) || s.date === todayISO, age = x.at ? (Date.now() - x.at) / 864e5 : 30;
    let v = 4 * Math.exp(-age / 10);
    if (sameAny(s, S.shows)) v += 3; if (Array.isArray(s.taggedUids) && ME && s.taggedUids.includes(ME.uid)) v += 3;
    if (lineup(s).some(b => myBands.has(normBand(b)))) v += 2; if (up && !sameAny(s, S.shows)) v += 1.5;
    if (x.top5) { const sc = t5Score(top5Of(ME.uid, x.year), x.list); v += 2 + (sc ? sc.nights + sc.bands * .5 : 0); }
    if (x.kinds.includes("photos") || x.kinds.includes("poster")) v += 1; if (Number(s.rating) >= 4.5) v += .5; if (x.who.length > 1) v += .5 * (x.who.length - 1);
    return v; };
  const sort = S.feedSort, byDate = (a, b) => (a.s.date || "").localeCompare(b.s.date || "");
  const cmp = sort === "relevant" ? (a, b) => score(b) - score(a) : sort === "dateDesc" ? (a, b) => byDate(b, a) || b.at - a.at : sort === "dateAsc" ? (a, b) => byDate(a, b) || b.at - a.at : (a, b) => (b.at - a.at) || byDate(b, a);
  return out.sort(cmp);
}
function feedVerb(x, plural){
  const s = x.s, n = items(s, "photos").length, words = { logged: "logged", going: plural ? "are going to" : "is going to", rated: "rated", photos: `added ${n} photo${n === 1 ? "" : "s"} from`, poster: "added a tour poster for", attended: "just saw", extra: `has ${extraText((s.extra || {}).n || 1)} for`, cancelled: `had a show ${({ postponed: "postponed", moved: "moved" })[(s.cancelled || {}).status] || "cancelled"}:` };
  const k = x.kinds; if (k.length === 1) return k[0] === "logged" && x.at && Date.now() - x.at < 864e5 ? "just logged" : words[k[0]];
  const parts = k.map(t => ({ logged: "logged", going: "is going to", rated: "rated", photos: `added ${n} photo${n === 1 ? "" : "s"} to`, poster: "added a poster to", attended: "saw", extra: `has ${extraText((s.extra || {}).n || 1)} for` })[t]).filter(Boolean);
  return parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1];
}
const FEED_OPEN = new Set();
// One line of the crew feed (Home shows the newest two; the Your crew page has them all).
function feedRow(item){
  if (item.top5) return top5FeedRow(item); const { s, f, who, at } = item, skull = skullRow;
    const up = isUpcoming(s) || s.date === todayISO, mine = sameAny(s, S.shows);
    const tagged = Array.isArray(s.taggedUids) && ME && s.taggedUids.includes(ME.uid);
    const names = who.map(w => esc(personLabel(w.uid, "@" + w.handle)));
    const whoTxt = names.length > 2 ? `${names[0]}, ${names[1]} +${names.length - 2}` : names.join(" and ");
    const verb = feedVerb(item, names.length > 1);
    const thumb = item.kinds.includes("photos") ? (m0 => m0.thumb || m0.url)(items(s, "photos").filter(m => m.type !== "video").slice(-1)[0] || {}) : s.poster ? pid(s.poster) : (m0 => m0.thumb || m0.url)(items(s, "photos").find(m => m.type !== "video") || {});
    const chips = [];
    if (s.cancelled) chips.push(`<span class="chip off">${offWord(s.cancelled)}${s.cancelled.to ? ` · ${esc(fmtDate(s.cancelled.to))}` : ""}</span>`); else if (item.kinds.includes("extra")) chips.push(`<button type="button" class="chip tixx" data-fopen="${esc(f.uid)}|${esc(s.id)}">See the ticket ›</button>`);
    if (mine) chips.push(`<span class="chip tog">${up ? "You're going too" : "You were there too"}</span>`);
    else if (tagged) chips.push(`<span class="chip up">You're tagged</span>`);
    if (up && !mine && !s.cancelled) chips.push(`<span class="chip up">${s.date === todayISO ? "Tonight" : "Upcoming"}</span>`);
    return `<article class="fitem">${avatar(f.photo, f.name, "sm")}
      <button class="fmain" data-fopen="${esc(f.uid)}|${esc(s.id)}" aria-label="Open ${esc(headline(s))}">
        ${(m => m ? `<div class="fmile">${esc(m)}</div>` : "")(feedMilestone(f, s))}<div class="fwho"><b>${whoTxt}</b> ${verb}${at ? ` <span class="ro">· ${esc(relTime(at))}</span>` : ""}</div>
        <div class="fshow">${esc(headline(s) || "A show")}</div>
        <div class="ro">${esc([support(s).length ? "w/ " + support(s).slice(0, 3).join(", ") : "", s.venue, fmtDate(s.date)].filter(Boolean).join(" · "))}</div>
        ${!up && Number(s.rating) ? `<div>${skull(Number(s.rating))}</div>` : ""}
      </button>
      ${thumb ? `<img class="fthumb" src="${esc(src(thumb))}" alt="" loading="lazy" onerror="this.remove()">` : ""}
      ${chips.length || (up && !mine) ? `<div class="tagrow fact">${chips.join("")}${up && !mine && !s.cancelled ? `<button class="chip catadd" data-feedadd="${esc(f.uid)}|${esc(s.id)}">+ Add to my shows</button>` : ""}</div>` : ""}
      ${(() => { const key = f.uid + "__" + s.id, c = SOC.get(key), open = FEED_OPEN.has(key);
        return `<div class="fsoc" data-soc="${esc(key)}">${hornsBtn(key, c)}<button class="fcm${open ? " on" : ""}" data-fcmt="${esc(key)}" aria-expanded="${open}"><span>💬</span><b>${c && c.comments.length || ""}</b></button><span class="likers ro">${c && c.likes.length ? "🤘 " + esc(likeNames(c)) : ""}</span></div>
        ${open ? `<div class="fthread" data-thread="${esc(key)}"><div class="cmlist">${c ? commentHTML(key, c) : `<div class="ro">Loading…</div>`}</div><div class="cform"><input class="fin" data-fin="${esc(key)}" maxlength="500" placeholder="Say something…" aria-label="Write a comment"><button class="btn red" data-fpost="${esc(key)}">Post</button></div></div>` : ""}`; })()}
    </article>`;
}
async function fillHomeDiscover(){
  await loadDiscover(S.home ? "near" : "");
  const box = $("#hdisc"); if (!box || S.tab !== "recap") return;
  if (!DISC.months || !DISC.months.length) { box.innerHTML = `<div class="ro">Tour dates load every day.</div>`; return; }
  const keep = S.disc; S.disc = { ...keep, mode: "foryou", q: "", st: S.home ? "near" : "", g: "", minDates: 1, sameTour: false, showHidden: false, sort: "soon" };
  let res; try { res = buildGroups(); } finally { S.disc = keep; }
  const list = res.shown, bk = list.filter(g => g.bk), fl = list.filter(g => g.fol), fresh = list.filter(g => g.isNew), pv = list.filter(g => g.pv.length);
  const nums = `<div class="hrow">${[[list.length, "tours for you"], [bk.length, "bucket list"], [fresh.length, "just announced"]].map(([n, l]) => `<div class="hnum"><b class="num">${n}</b><span>${l}</span></div>`).join("")}</div>`;
  const top = [...bk, ...fl, ...fresh, ...pv, ...list].filter((g, i, a) => a.indexOf(g) === i).slice(0, 3);
  box.innerHTML = nums + (top.length ? top.map(g => `<div class="hdline"><span class="ro"><b class="bone">${esc(headline(g.show))}</b> · ${esc(rangeText(g))}</span>${g.bk ? `<span class="chip bkc">Bucket list</span>` : g.fol ? `<span class="chip bkc">Following</span>` : g.isNew ? `<span class="chip up">New</span>` : g.pv.length ? `<span class="chip pvc">Your venue</span>` : ""}</div>`).join("") : `<div class="ro">Nothing new for your bands yet. Add some to your bucket list.</div>`);
}


/* ---------- Band page: toured with ----------
   Bands this band has shared a tour with, counted in tours (not nights). Past tours come from setlist.fm (looked
   up on request, then kept for a month); upcoming ones from Discover. Tap a band to see the tours; each tour
   opens the full list of dates in Discover. */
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
const TOURS = new Map(), TOURS_OPEN = new Set();
try { const c = JSON.parse(localStorage.getItem("pitlog.bandTours") || "{}"); for (const [k, v] of Object.entries(c)) if (Date.now() - (v.at || 0) < (v.d && v.d.deep ? 7 : 1) * 864e5) TOURS.set(k, v.d); } catch (_) {}
function saveTours(){ try { const o = {}; [...TOURS.entries()].filter(([, v]) => v && !(v instanceof Promise) && !v.err).slice(-40).forEach(([k, v]) => { o[k] = { at: Date.now(), d: v }; }); localStorage.setItem("pitlog.bandTours", JSON.stringify(o)); } catch (_) {} }
/* A festival listing puts the whole bill on one Ticketmaster event, so sharing it doesn't mean two bands toured together. */
const FEST_RE = /\b(festival|fest)\b/i;
const isFestRow = r => !!(r && (r.x || FEST_RE.test(r.t || "") || (r.l || []).some(b => FEST_RE.test(b)) || (r.l || []).length >= 8));
function touredWith(name, dates){
  if (!FEAT.setlist && !dates.length) return "";
  const k = normBand(name), past = TOURS.get(k), me = k;
  // Upcoming: whoever is on the same Discover dates, grouped by tour name (or "Upcoming dates").
  const up = new Map();
  for (const r of dates) { if (isFestRow(r)) continue; const t = r.t || "Upcoming dates"; for (const b of (r.l || [])) { const bk = normBand(b); if (!bk || bk === me) continue;
    const e = up.get(bk) || { band: b, tours: new Map() }; const x = e.tours.get(t) || { name: t, first: r.d, last: r.d, shows: 0, together: 0, upcoming: true }; x.together++; if (r.d > x.last) x.last = r.d; if (r.d < x.first) x.first = r.d; e.tours.set(t, x); up.set(bk, e); } }
  const all = new Map();
  for (const [bk, e] of up) all.set(bk, { band: e.band, tours: [...e.tours.values()] });
  if (past && past.partners) for (const p of past.partners) { const bk = normBand(p.band), e = all.get(bk) || { band: p.band, tours: [] };
    for (const t of p.tours) if (!e.tours.some(x => tourKey(x.name) === tourKey(t.name) && x.first === t.first)) e.tours.push(t); all.set(bk, e); }
  const list = [...all.values()].map(e => ({ ...e, tours: mergeTours(e.tours).sort((a, b) => (b.last || "").localeCompare(a.last || "")) })).sort((a, b) => b.tours.length - a.tours.length || (b.tours[0].last || "").localeCompare(a.tours[0].last || ""));
  const yrs = t => { const a = (t.first || "").slice(0, 4), b = (t.last || "").slice(0, 4); return a && b && a !== b ? `${a}–${b}` : a || b; };
  const row = (p, i) => { const open = TOURS_OPEN.has(k + "|" + normBand(p.band)), n = p.tours.length;
    return `<div class="twrow${open ? " open" : ""}"><button type="button" class="twhead" data-twopen="${esc(normBand(p.band))}" aria-expanded="${open}"><b>${esc(p.band)}</b><span class="lbl">${n} tour${n > 1 ? "s" : ""}</span><span class="chev" aria-hidden="true">›</span></button>
      ${open ? `<div class="twtours">${p.tours.map(t => `<div class="twtour"><div><b>${esc(t.name)}</b><div class="ro">${esc(yrs(t))}${t.upcoming ? " · upcoming" : ""}${t.together ? ` · ${t.together} night${t.together > 1 ? "s" : ""} together${t.shows ? ` (of ${t.shows} we found)` : ""}` : ""}</div></div>
        <button class="chip" data-twgo="${esc(JSON.stringify({ b: name, t: t.name, y: (t.last || "").slice(0, 4), up: !!t.upcoming }))}">${t.upcoming ? "See dates" : "See the tour"} ›</button></div>`).join("")}</div>` : ""}</div>`; };
  const loading = past instanceof Promise, err = past && past.err;
  return `<section class="sect"><h3>Toured with${list.length ? ` <span class="lbl">${list.length}</span>` : ""}</h3>
    <div class="ro" style="margin-bottom:8px">Bands they've shared a tour with, by number of tours. Tap one to see which tours.</div>
    ${list.length ? `<div class="twlist">${list.slice(0, 30).map(row).join("")}</div>` : ""}
    ${FEAT.setlist ? (!past ? `<button class="btn" data-twload>${list.length ? "Add their past tours" : "Look up who they've toured with"}</button><div class="ro" style="font-size:12px;margin-top:4px">From setlist.fm. The first look-up for a band takes 10–20 seconds.</div>`
      : loading ? `<div class="ro">Checking their past tours on setlist.fm… (10–20 seconds)</div>`
      : err ? `<div class="ro">${esc(err)}</div><button class="btn ghost sm" data-twload>Try again</button>`
      : !past.partners.length && !list.length ? `<div class="ro">setlist.fm doesn't have tour names on their recent shows, so there's nothing to match yet.</div>` : `<div class="ro" style="font-size:12px">Past tours from setlist.fm (${past.deep ? `their full history: ${past.tours.length} named tours` : `their ${past.tours.length} most recent named tours`}).</div>`) : ""}
    ${FEAT.setlist && !(past && past.deep) ? tourAskBox(name) : ""}
  </section>`;
}
// On opening a band page: pick up anything already saved on the server (a deep pull, or someone's earlier
// look-up). Costs no setlist.fm calls; if nothing is saved the "Look up" button stays.
const TOURS_ASKED = new Set();
function savedTours(name){
  const k = normBand(name); if (!FEAT.setlist || TOURS.has(k) || TOURS_ASKED.has(k)) return; TOURS_ASKED.add(k);
  callAccount("bandTours", { band: name, saved: true }).then(r => { if (r && !r.none && !r.busy && r.partners) { TOURS.set(k, r); saveTours(); if (S.tab === "band" && normBand(S.band) === k) renderBand(); } }).catch(() => {});
}
// Ask for a band's full tour history (done from the admin page, since each one uses a lot of setlist.fm calls).
const TOURASK = new Map();
function tourAskBox(name){
  const k = normBand(name), a = TOURASK.get(k);
  if (a === undefined) { TOURASK.set(k, null); callAccount("tourRequest", { band: name, check: true }).then(r => { TOURASK.set(k, r || {}); if (S.tab === "band" && normBand(S.band) === k) renderBand(); }).catch(() => TOURASK.set(k, {})); }
  if (a && a.asked) return `<div class="ro twask">✓ Full tour history requested${a.asks > 1 ? ` (${a.asks} people asked)` : ""}. You'll get a notification in Activity when it's ready.</div>`;
  return `<div class="twask"><button class="btn ghost sm" data-twask${a && a.busy ? " disabled" : ""}>Request their full tour history</button><div class="ro" style="font-size:12px">This only covers their most recent tours. Full histories take a lot of setlist.fm look-ups, so they're run in batches; we'll let you know when it's in.</div></div>`;
}
async function loadTours(name){
  const k = normBand(name); if (TOURS.get(k) instanceof Promise) return;
  const p = callAccount("bandTours", { band: name }).then(r => { TOURS.set(k, r.busy ? { err: "Too many look-ups today. Try again tomorrow." } : r); saveTours(); })
    .catch(e => { TOURS.set(k, { err: e.message || "Couldn't reach setlist.fm" }); });
  TOURS.set(k, p); renderBand(); await p; if (S.tab === "band" && normBand(S.band) === k) renderBand();
}
document.addEventListener("click", async e => {
  const t = e.target.closest && e.target.closest("[data-twopen],[data-twload],[data-twgo],[data-twask]"); if (!t || S.tab !== "band") return;
  const k = normBand(S.band);
  if (t.hasAttribute("data-twload")) { TOURS.delete(k); loadTours(S.band); return; }
  if (t.hasAttribute("data-twask")) { TOURASK.set(k, { busy: true }); renderBand();
    try { const r = await callAccount("tourRequest", { band: S.band }); if (r.error) throw new Error(r.error); TOURASK.set(k, r); toast("Requested. We'll let you know when it's ready."); }
    catch (err) { TOURASK.set(k, {}); toast(err.message || "Couldn't send the request"); } renderBand(); return; }
  if (t.dataset.twopen) { const key = k + "|" + t.dataset.twopen; TOURS_OPEN.has(key) ? TOURS_OPEN.delete(key) : TOURS_OPEN.add(key); renderBand(); return; }
  let g = {}; try { g = JSON.parse(t.dataset.twgo); } catch (_) { return; }
  if (g.up) { S.disc.view = "up"; S.disc.q = g.b; S.disc.mode = "all"; S.tab = "disc"; renderTab(); window.scrollTo(0, 0); return; }
  // Past: search the band's shows for that year in Discover → Past shows, then open that tour.
  S.disc.view = "past"; PAST.bands = []; PAST.q = g.b; PAST.year = g.y || ""; PAST.by = "tour"; S.tab = "disc"; renderTab(); window.scrollTo(0, 0);
  const sel = $("#pyear"); if (sel) sel.value = PAST.year;
  await searchPast(false);
  const want = normBand(g.t), grp = (PAST.groups || []).find(x => normBand(x.name) === want);
  if (grp) { PAST.open.add(grp.key); drawPast(); setTimeout(() => { const el = [...document.querySelectorAll("[data-gkey]")].find(x => x.dataset.gkey === grp.key); if (el) el.scrollIntoView({ block: "start", behavior: "smooth" }); }, 80); }
});

/* ---------- Venue page: your nights there, your crew's, what's coming up, photos and directions ---------- */
const cityKey = c => String(c || "").split(",")[0].trim().toLowerCase();
const atVenue = (s, V) => vkey(s.venue) === vkey(V.name) && (!V.city || !s.city || cityKey(s.city) === cityKey(V.city));
function openVenue(name, city){
  if (!name || holdForm(() => openVenue(name, city))) return;
  if (S.open) { try { closeSheet(); } catch (_) {} }
  if (S.tab !== "venue") S.venueBack = S.tab;
  S.venue = { name, city: city || "" }; S.tab = "venue"; renderTab(); window.scrollTo(0, 0); setTimeout(() => window.scrollTo(0, 0), 60);
}
function renderVenue(){
  const V = S.venue || { name: "", city: "" };
  const mine = S.shows.filter(s => atVenue(s, V)).sort((a, b) => (b.date || "").localeCompare(a.date || "")), seen = mine.filter(countsAsShow), coming = mine.filter(toCome);
  const city = V.city || (mine.find(s => s.city) || {}).city || "";
  const been = mine.filter(onceStarted), rated = been.filter(s => Number(s.rating) > 0), avg = rated.length ? rated.reduce((a, s) => a + Number(s.rating), 0) / rated.length : 0;
  const bands = counts(seen.flatMap(counted)).slice(0, 10);
  const crew = friendList().map(f => ({ f, n: (f.shows || []).filter(s => countsAsShow(s) && atVenue(s, { name: V.name, city })).length })).filter(x => x.n).sort((a, b) => (countsShown(b.f) ? b.n : 1) - (countsShown(a.f) ? a.n : 1)); // the order gives nothing away either
  const dates = discRows().filter(r => r.d >= todayISO && vkey(r.v) === vkey(V.name) && (!city || cityKey(r.y) === cityKey(city))).sort((a, b) => a.d.localeCompare(b.d));
  const pics = mine.filter(s => !isUpcoming(s)).flatMap(s => items(s, "photos").filter(m => m.type !== "video").map(m => ({ m, s }))).slice(0, 12);
  const tile = (l, v) => `<div class="tile"><div class="lbl">${l}</div><div class="v num">${v}</div></div>`;
  const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([V.name, city].filter(Boolean).join(", "))}`;
  S.venueDates = dates.slice(0, 10);
  $("#view").innerHTML = `<div class="bandp venuep">
    <button class="backlink" data-venueback>‹ Back</button>
    <section class="vphead"><h2 class="bname">${esc(V.name)}</h2><div class="bmeta">${esc(city || "City unknown")}</div>
      <div class="tagrow"><a class="chip blink" href="${esc(maps)}" target="_blank" rel="noopener">Directions ›</a>${pics.length ? `<button class="chip" data-venuevault>Photos in the Vault ›</button>` : ""}</div></section>
    <section class="sect"><h3>You and ${esc(V.name)}</h3>
      ${mine.length ? `<div class="tiles">${tile("Nights here", seen.length)}${tile("First time", seen.length ? parse(seen[seen.length - 1].date).y : "–")}${tile("Last time", seen.length ? parse(seen[0].date).y : "–")}${tile("Avg rating", avg ? fmtRating(avg) : "–")}</div>
        <div class="plist">${coming.map(s => showRow(s, null, isUpcoming(s) ? "Coming up" : aheadWord(s))).join("")}${seen.slice(0, 8).map(s => showRow(s, null, "")).join("")}</div>${seen.length > 8 ? `<div class="ro">+${seen.length - 8} more nights here in your log</div>` : ""}`
        : `<div class="ro">You haven't logged a show here yet.</div>`}</section>
    ${bands.length ? `<section class="sect"><h3>Bands you've seen here</h3><div class="tagrow">${bands.map(b => `<button class="chip bandlink2" data-bandp="${esc(b.name)}">${esc(b.name)}${b.n > 1 ? ` · ${b.n}×` : ""}</button>`).join("")}</div></section>` : ""}
    ${crew.length ? `<section class="sect"><h3>Your crew here</h3><div class="ro">${crew.slice(0, 8).map(x => `<b class="bone">${esc(personLabel(x.f.uid, "@" + x.f.handle))}</b>${crewTimes(x.f, x.n)}`).join(" · ")}</div></section>` : ""}
    ${pics.length ? `<section class="sect"><h3>Your photos here</h3><div class="vpgal">${pics.map(({ m, s }) => `<button class="vpic" data-venueshow="${esc(s.id)}" aria-label="Open ${esc(headline(s))}, ${esc(fmtDate(s.date))}"><img src="${esc(src(m.thumb || m.id))}" alt="" loading="lazy"></button>`).join("")}</div></section>` : ""}
    <section class="sect"><h3>Coming up here <span class="lbl">${dates.length}</span></h3>
      ${dates.length ? `<div class="tdates">${dates.slice(0, 10).map((r, i) => { const p = parse(r.d), inLog = S.shows.some(o => sameShow(o, { date: r.d, venue: r.v, lineup: r.l }));
        return `<div class="ddate"><span class="pdate"><b class="num">${p.d}</b>${MONTHS[p.m - 1]} · ${DAYS[p.dt.getDay()]}</span><div class="pt"><div class="dv"><button class="bandlink" data-bandp="${esc(r.l[0])}">${esc(r.l[0])}</button></div><div class="ro">${esc((r.l || []).slice(1, 4).join(" · "))}${r.t ? `${r.l.length > 1 ? " · " : ""}${esc(r.t)}` : ""}</div>
          <div class="tagrow">${inLog ? `<span class="chip tog">In your log</span>` : `${ticketLink(r.u)}<button class="chip catadd" data-venueadd="${i}">+ Add to my shows</button>`}</div></div></div>`; }).join("")}</div>`
        : `<div class="ro">${DISC.months ? "Nothing announced here in the areas Pit Log covers right now." : "Loading upcoming shows…"}</div>`}</section>
  </div>`;
  if (!DISC.months) loadDiscover().then(() => { if (S.tab === "venue") renderVenue(); });
}
function venueClick(t){
  if (t.dataset.venuep !== undefined) { openVenue(t.dataset.venuep, t.dataset.vcity || ""); return true; }
  if (S.tab !== "venue") return false;
  if (t.hasAttribute("data-venueback")) { if (NAV.stack.length) { history.back(); return true; } S.tab = S.venueBack && S.venueBack !== "venue" ? S.venueBack : "home"; renderTab(); return true; }
  if (t.dataset.venueadd !== undefined) { const r = (S.venueDates || [])[Number(t.dataset.venueadd)]; if (r) openSheetFrom({ date: r.d, lineup: r.l, coHead: !!r.c, venue: r.v, city: r.y, tour: r.t || "" }); return true; }
  if (t.dataset.venueshow) { openSheet(t.dataset.venueshow); return true; }
  if (t.hasAttribute("data-venuevault")) { S.vault.by = "venue"; S.vault.sel = S.venue.name; S.tab = "vault"; renderTab(); return true; }
  return false;
}

document.addEventListener("change", e => { if (!e.target.matches || !e.target.matches("select[data-feedsortsel]")) return; S.feedSort = e.target.value; S.feedN = 15; try { localStorage.setItem("pitlog.feedSort", S.feedSort); } catch (_) {} redrawHome(); });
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
  openSheetFrom({ date: x.date, lineup: bands, coHead, venue: x.venue, city: x.city, tour: (night && night.tour) || x.tour || "" }, night && night.songs && Object.keys(night.songs).length ? { songs: night.songs, ...(night.url ? { setlistUrl: night.url } : {}) } : null);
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
/* ---------- Logged-show matches for a new show ----------
   As you type a band or tour name, look through shows already logged (yours, your crew's, public ones)
   and offer to fill in the rest: full lineup, tour, venue, city and date. */
const MATCH = { timer: 0, pub: new Map(), dismissed: new Set(), list: [], dateTouched: false, sl: new Map() };
// Quick pass from data already here; setlist.fm only once typing pauses (it has a small daily allowance).
function scheduleMatches(){ clearTimeout(MATCH.timer); clearTimeout(MATCH.slTimer); MATCH.timer = setTimeout(() => updateMatches(false), 250); MATCH.slTimer = setTimeout(() => updateMatches(true), 1300); }
function matchInputs(){
  const bands = [...document.querySelectorAll(".lu-in")].map(x => normBand(x.value)).filter(k => k.length >= 3);
  const tour = normBand($("#f-tour")?.value || ""), date = $("#f-date")?.value || "";
  const raw = [...document.querySelectorAll(".lu-in")].map(x => x.value.trim()).filter(x => normBand(x).length >= 3);
  return { bands, raw, tour: tour.length >= 4 ? tour : "", words: tourWords($("#f-tour")?.value || "").slice(0, 3), date };
}
async function fetchPublicBand(key, field){
  field = field || "bandKeys";
  const ck = field + ":" + key;
  if (MATCH.pub.has(ck)) return;
  MATCH.pub.set(ck, []);
  try { const snap = await getDocs(query(collection(fdb, "publicShows"), where(field, "array-contains", key), limit(60)));
    MATCH.pub.set(ck, (await othersPublic(snap)).map(x => ({ ...x, id: x.showId, _who: { uid: x.ownerUid, handle: x.ownerHandle } })));
  } catch (e) { console.warn("match lookup", e); }
}
async function updateMatches(askSetlist){
  const box = $("#matchbox"); if (!box || !draft || draft.id !== "__new") return;
  const inp = matchInputs();
  if (!inp.bands.length && !inp.tour) { box.hidden = true; box.innerHTML = ""; return; }
  const [,, ...catLists] = await Promise.all([Promise.all(inp.bands.map(k => fetchPublicBand(k))), Promise.all(inp.words.map(w => fetchPublicBand(w, "tourWords"))),
    ...inp.bands.map(k => fetchCatalog("bandKeys", k)), ...inp.words.map(w => fetchCatalog("tourWords", w))]);
  if (!$("#matchbox")) return;
  const bandHit = sh => lineup(sh).some(b => { const k = normBand(b); return inp.bands.some(t => k === t || k.startsWith(t)); });
  const tourHit = sh => inp.tour && sh.tour && normBand(sh.tour).includes(inp.tour);
  const groups = new Map();
  const add = (sh, who) => {
    if (!sh || !sh.date || !lineup(sh).length) return;
    const bh = bandHit(sh), th = tourHit(sh); if (!bh && !th) return;
    const k = sh.date + "|" + normBand(sh.venue) + "|" + normBand(lineup(sh)[0]);
    if (MATCH.dismissed.has(k)) return;
    const g = groups.get(k) || { key: k, show: sh, people: [], tour: th, band: bh }; groups.set(k, g);
    if (lineup(sh).length > lineup(g.show).length || (!g.show.tour && sh.tour) || (!g.show.venue && sh.venue)) g.show = { ...g.show, ...Object.fromEntries(["lineup", "tour", "venue", "city", "coHead"].filter(f => sh[f] && (f !== "lineup" || lineup(sh).length > lineup(g.show).length)).map(f => [f, sh[f]])) };
    if (who.me) g.mine = sh.id; else if (who.catalog) g.catalog = sh.url || true; else if (who.setlistfm) g.setlistfm = true; else if (!g.people.some(p => p.uid === who.uid)) g.people.push(who);
  };
  for (const sh of S.shows) add(sh, { me: true });
  for (const f of friendList()) for (const sh of (f.shows || [])) add(sh, { uid: f.uid, handle: f.handle });
  for (const ck of [...inp.bands.map(k => "bandKeys:" + k), ...inp.words.map(w => "tourWords:" + w)]) for (const sh of (MATCH.pub.get(ck) || [])) add(sh, sh._who);
  for (const list of catLists) for (const sh of list) add(sh, { catalog: true });
  // Past date + a band: the night as setlist.fm has it (venue, tour, the whole bill).
  if (FEAT.setlist && inp.date && inp.date <= todayISO) for (const raw of inp.raw.slice(0, 2)) {
    const k = inp.date + "|" + normBand(raw);
    if (!MATCH.sl.has(k) && askSetlist) { MATCH.sl.set(k, null); callAccount("nightMatch", { date: inp.date, band: raw }).then(r => { MATCH.sl.set(k, (r && r.night) || false); if (r && r.night) updateMatches(false); }).catch(() => MATCH.sl.delete(k)); }
    const n = MATCH.sl.get(k); if (n) add(n, { setlistfm: true });
  }
  const day = d => Math.abs((parse(d).dt - parse(todayISO).dt) / 864e5);
  // Same date first; then shows on the same tour; announced/upcoming before old ones.
  const rank = g => (g.show.date === inp.date ? 0 : 1e6) + (g.tour && g.band ? 0 : 1e5) + (g.mine && g.show.date !== inp.date ? 5e5 : 0) + (g.show.date < todayISO ? 2e4 : 0) + day(g.show.date) - g.people.length * 10 - (g.catalog ? 5 : 0);
  MATCH.list = [...groups.values()].sort((a, b) => rank(a) - rank(b)).slice(0, 3);
  if (!MATCH.list.length) { box.hidden = true; box.innerHTML = ""; return; }
  box.hidden = false;
  box.innerHTML = `<div class="lbl">Matching shows — tap to fill in the rest</div>` + MATCH.list.map((g, i) => {
    const sh = g.show, same = sh.date === inp.date, sup = support(sh);
    const who = g.mine ? "In your log" : g.people.length ? (g.people.slice(0, 2).map(p => FR[p.uid] ? crewLabel(FR[p.uid]) : "@" + p.handle).join(", ") + (g.people.length > 2 ? ` +${g.people.length - 2}` : "")) + " logged this" : g.setlistfm ? "From setlist.fm" : "Announced on Ticketmaster";
    const tag = same ? `<span class="chip up">Same date</span>` : g.tour && inp.tour ? `<span class="chip">Same tour</span>` : "";
    return `<div class="mcard"><div class="mm-b"><div class="mm-h">${esc(headline(sh))}</div>${sup.length ? `<div class="ro">w/ ${esc(sup.join(" · "))}</div>` : ""}
      <div class="ro">${esc(shortDates(sh))}${sh.venue ? " · " + esc([sh.venue, sh.city].filter(Boolean).join(", ")) : ""}${sh.tour ? " · " + esc(sh.tour) : ""}</div>
      <div class="ro mm-w">${tag}${esc(who)}</div></div>
      <div class="mm-a">${g.mine && same ? `<button type="button" class="btn" data-open="${esc(g.mine)}">Open it</button>` : `<button type="button" class="btn red" data-matchfill="${i}">Use</button>`}
      <button type="button" class="btn ghost" data-matchskip="${i}" aria-label="Not this show">✕</button></div></div>`; }).join("");
}
function applyMatch(i){
  const g = MATCH.list[i]; if (!g || !draft) return;
  readForm();
  const sh = g.show, inp = matchInputs();
  // Same stop (or you haven't picked a date yet): take everything. Different date you set yourself: same tour, other stop,
  // so only take the lineup and tour, not the venue or date.
  const whole = !MATCH.dateTouched || inp.date === sh.date || !draft.date;
  const typed = lineup(draft), lu = lineup(sh).slice();
  for (const b of typed) if (!lu.some(x => normBand(x) === normBand(b))) lu.push(b);
  draft.lineup = lu; draft.coHead = !!sh.coHead;
  if (sh.tour && (!draft.tour || normBand(sh.tour).includes(normBand(draft.tour)))) draft.tour = sh.tour;
  if (whole) { draft.date = sh.date; Object.assign(draft, festOf(sh)); if (sh.venue) draft.venue = sh.venue; if (sh.city) draft.city = sh.city; }
  else { if (!draft.venue && sh.venue && inp.date === sh.date) draft.venue = sh.venue; }
  S.luExtra = 0; MATCH.dismissed.add(g.key); renderSheet();
  toast(whole ? "Filled in from the logged show" : "Filled in the lineup and tour — venue and date are yours", 3000);
}
document.addEventListener("click", e => {
  const f = e.target.closest && e.target.closest("[data-matchfill]"); if (f) { applyMatch(Number(f.dataset.matchfill)); return; }
  const k = e.target.closest && e.target.closest("[data-matchskip]"); if (k) { const g = MATCH.list[Number(k.dataset.matchskip)]; if (g) MATCH.dismissed.add(g.key); updateMatches(); }
});

/* ---------- Lineup fields + venue/band suggestions ---------- */
// Four band boxes (headliner first) with an "Add another band" button for bigger bills.
function lineupFields(d, ro){
  const lu = lineup(d);
  if (ro) return `<div class="field"><span class="lbl">Lineup</span><div class="ro" style="color:var(--bone)">${[headline(d), ...support(d)].filter(Boolean).map(esc).join(" · ") || "—"}</div>${isCoHead(d) ? `<div class="ro">Co-headliners</div>` : ""}</div>`;
  const n = Math.max(4, lu.length + (S.luExtra || 0));
  const slots = Array.from({ length: n }, (_, i) => lu[i] || "");
  return `<div class="field"><span class="lbl">Lineup</span><div class="lugrid">${slots.map((b, i) =>
    `<label class="acwrap luslot${i === 1 ? " lu2" : ""}"><span class="lunum">${i === 1 && d.coHead ? "CO" : i ? i + 1 : "HL"}</span><input class="lu-in" data-ac="band" autocomplete="off" value="${esc(b)}" placeholder="${i ? `Band ${i + 1}` : "Headliner"}" aria-label="${i ? `Band ${i + 1}` : "Headliner"}"><div class="acbox" hidden></div></label>${i === 1 ? `<label class="cohead"><input type="checkbox" id="f-cohead" ${d.coHead ? "checked" : ""}><span class="sw" aria-hidden="true"></span><span>Band 2 is a co-headliner</span></label>` : ""}`).join("")}</div>
    <button type="button" class="btn ghost addband" data-addband>+ Add another band</button></div>`;
}
function refreshBest(){
  const sel = $("#f-best"); if (!sel || !draft) return;
  const cur = sel.value;
  sel.innerHTML = `<option value="">—</option>` + lineup(draft).map(b => `<option ${cur === b ? "selected" : ""}>${esc(b)}</option>`).join("");
}
const normV = x => String(x || "").toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, "");
// Suggestions: your own most-used first, then your crew's, then the built-in venue list.
function acOptions(kind, q){
  const k = normV(q), seen = new Set(), out = [];
  const cityHit = sub => String(sub || "").toLowerCase().split(/[^a-z0-9]+/).some(w => w && w.startsWith(k));
  const push = (label, sub, extra, score) => { const n = normV(label); if (!n || seen.has(n)) return; if (k && !n.includes(k) && !cityHit(sub)) return; seen.add(n); out.push({ label, sub, score, ...extra }); };
  const crewShows = friendList().flatMap(f => f.shows || []);
  if (kind === "venue") {
    const mine = {}, cityOf = {};
    for (const sh of S.shows) if (sh.venue) { const n = normV(sh.venue); mine[n] = (mine[n] || 0) + 1; cityOf[n] = cityOf[n] || sh.city || ""; }
    const ranked = (list) => { const m = new Map(); for (const sh of list) if (sh.venue) { const n = normV(sh.venue); const e = m.get(n) || { name: sh.venue, city: sh.city || "", n: 0 }; e.n++; if (!e.city && sh.city) e.city = sh.city; m.set(n, e); } return [...m.values()].sort((a, b) => b.n - a.n); };
    for (const v of ranked(S.shows)) push(v.name, v.city, { city: v.city, tag: `${v.n} show${v.n > 1 ? "s" : ""}` }, 3);
    for (const v of ranked(crewShows)) push(v.name, v.city, { city: v.city, tag: "Crew" }, 2);
    for (const v of VENUES) push(v.name, v.city, { city: v.city }, 1);
  } else {
    const ranked = list => counts(list.flatMap(lineup));
    for (const b of ranked(S.shows)) push(b.name, "", { tag: `seen ${b.n}×` }, 3);
    for (const b of ranked(crewShows)) push(b.name, "", { tag: "Crew" }, 2);
  }
  // Starts-with matches float up within each group.
  return out.map((o, i) => ({ ...o, i, starts: normV(o.label).startsWith(k) ? 1 : 0 }))
    .sort((a, b) => b.score - a.score || (k ? b.starts - a.starts : 0) || a.i - b.i).slice(0, 8);
}
function showAc(input){
  const box = input.parentElement.querySelector(".acbox"); if (!box) return;
  const opts = acOptions(input.dataset.ac, input.value.trim());
  const exact = opts.some(o => ieq(o.label, input.value.trim()));
  if (!opts.length || (exact && opts.length === 1)) { box.hidden = true; return; }
  box.innerHTML = opts.map((o, i) => `<button type="button" class="acopt" data-acpick="${i}"><span>${esc(o.label)}</span><span class="acsub">${esc([o.sub, o.tag].filter(Boolean).join(" · "))}</span></button>`).join("");
  box._opts = opts; box.hidden = false;
}
function hideAllAc(except){ for (const b of document.querySelectorAll(".acbox")) if (b !== except) b.hidden = true; }
document.addEventListener("focusin", e => { if (e.target.dataset && e.target.dataset.ac) { hideAllAc(e.target.parentElement.querySelector(".acbox")); showAc(e.target); } });
document.addEventListener("input", e => { if (e.target.dataset && e.target.dataset.ac) showAc(e.target); if (e.target.id === "f-city") e.target.dataset.auto = "0";
  if (e.target.id === "f-date") MATCH.dateTouched = true;
  if (draft && draft.id === "__new" && (e.target.id === "f-date" || e.target.id === "f-tour" || e.target.classList.contains("lu-in"))) scheduleMatches(); });
document.addEventListener("focusout", e => { if (e.target.dataset && e.target.dataset.ac) setTimeout(() => { const box = e.target.parentElement && e.target.parentElement.querySelector(".acbox"); if (box && !box.contains(document.activeElement)) box.hidden = true; }, 180); });
// pointerdown so the pick lands before the input loses focus
document.addEventListener("pointerdown", e => {
  const b = e.target.closest && e.target.closest("[data-acpick]"); if (!b) return;
  e.preventDefault();
  const box = b.closest(".acbox"), input = box.parentElement.querySelector("[data-ac]"), o = box._opts[Number(b.dataset.acpick)];
  input.value = o.label; box.hidden = true; if (draft && draft.id === "__new" && input.dataset.ac === "band") scheduleMatches();
  if (input.dataset.ac === "venue" && o.city) { const c = $("#f-city"); if (c && (!c.value.trim() || c.dataset.auto === "1")) { c.value = o.city; c.dataset.auto = "1"; } }
  if (input.classList.contains("lu-in")) { readForm(); refreshBest(); const ins = [...document.querySelectorAll(".lu-in")], nx = ins[ins.indexOf(input) + 1]; if (nx && !nx.value) nx.focus(); else input.blur(); }
  else input.blur();
});
document.addEventListener("keydown", e => { if (e.key === "Escape" && e.target.dataset && e.target.dataset.ac) { const box = e.target.parentElement.querySelector(".acbox"); if (box && !box.hidden) { box.hidden = true; e.stopPropagation(); } } }, true);

/* ---------- Calendar export (.ics + Google link) ---------- */
// Shows have no start time, so each is an all-day event. UIDs are stable per show,
// so importing the file again updates events instead of doubling them (Apple, Outlook).
const icsDay = iso => String(iso || "").replace(/-/g, "");
const nextDay = iso => { const p = parse(iso); const d = new Date(p.y, p.m - 1, p.d + 1); return d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0"); };
const icsText = v => String(v || "").replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");
function icsFold(line){ const out = []; let l = line; while (l.length > 74) { out.push(l.slice(0, 74)); l = " " + l.slice(74); } out.push(l); return out.join("\r\n"); }
function eventTitle(s){ const sup = support(s); return (headline(s) || "Show") + (sup.length ? " w/ " + sup.join(", ") : "") + (s.unsure ? " (maybe)" : ""); }
function eventDetails(s){
  const lu = lineup(s), bits = [];
  if (s.tour) bits.push("Tour: " + s.tour);
  if (lu.length) bits.push("Lineup: " + lu.join(", "));
  if (crew(s).length) bits.push((isUpcoming(s) ? "Going with: " : "Went with: ") + crew(s).join(", "));
  bits.push("Logged in Pit Log");
  return bits.join("\n");
}
const eventPlace = s => [s.venue, s.city].filter(Boolean).join(", ");
function buildIcs(list){
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Pit Log//Shows//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:Pit Log shows"];
  for (const s of list) {
    if (!s.date) continue;
    L.push("BEGIN:VEVENT", "UID:" + (s.linkId || s.id) + "@pitlog", "DTSTAMP:" + stamp,
      "DTSTART;VALUE=DATE:" + icsDay(s.date), "DTEND;VALUE=DATE:" + nextDay(s.date),
      "SUMMARY:" + icsText(eventTitle(s)));
    if (eventPlace(s)) L.push("LOCATION:" + icsText(eventPlace(s)));
    L.push("DESCRIPTION:" + icsText(eventDetails(s)), "TRANSP:TRANSPARENT", "END:VEVENT");
  }
  L.push("END:VCALENDAR");
  return L.map(icsFold).join("\r\n") + "\r\n";
}
async function deliverIcs(list, name){
  if (!list.length) { toast("No shows to export"); return; }
  const file = new File([buildIcs(list)], name, { type: "text/calendar" });
  // Installed iPhone apps can't download files, so hand it to the share sheet there.
  const standalone = window.navigator.standalone || matchMedia("(display-mode: standalone)").matches;
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (ios && standalone && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: "Pit Log shows" }); return; } catch (e) { if (e && e.name === "AbortError") return; }
  }
  const url = URL.createObjectURL(file), a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  toast(`Calendar file ready · ${list.length} show${list.length === 1 ? "" : "s"}`, 3500);
}
function googleCalUrl(s){
  const q = new URLSearchParams({ action: "TEMPLATE", text: eventTitle(s), dates: icsDay(s.date) + "/" + nextDay(s.date), details: eventDetails(s) });
  if (eventPlace(s)) q.set("location", eventPlace(s));
  return "https://calendar.google.com/calendar/render?" + q.toString();
}
const slug = s => (lineup(s)[0] || "show").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "show";
function exportMenu(){
  const mine = sorted(), up = mine.filter(toCome), yr = S.cal.y, inYr = mine.filter(s => parse(s.date).y === yr);
  const opts = [["up", "Upcoming shows", up], ["year", `All of ${yr}`, inYr], ["all", "Everything I've logged", mine]];
  const root = $("#modalRoot");
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Export calendar"><div class="mbox">
    <h3>Export calendar</h3>
    <div class="ro">Makes a calendar file of your shows as all-day events, with the lineup, venue and who you went with.</div>
    ${opts.map(([k, l, list]) => `<button class="btn ${k === "up" ? "red" : ""}" data-exp="${k}" ${list.length ? "" : "disabled"} style="text-align:left">${l} <span class="lbl">${list.length}</span></button>`).join("")}
    <div class="ro"><b>iPhone:</b> open the file and tap Add All. <b>Android:</b> open it with your calendar app. <b>Google Calendar:</b> on a computer, go to calendar.google.com, Settings, Import &amp; export, and import the file.</div>
    <div class="ro">Exporting again later updates the same events in Apple Calendar instead of adding copies. It's a snapshot, so new shows need another export.</div>
    <button class="btn" data-explive style="text-align:left">Keep it in sync instead <span class="ro">(live calendar link)</span></button>
    <div class="mbtns"><button class="btn ghost" data-mclose>Close</button></div>
  </div></div>`;
  root.querySelector("[data-mclose]").onclick = () => root.innerHTML = "";
  root.querySelector("[data-explive]").onclick = () => { root.innerHTML = ""; S.tab = "settings"; S.setSec = "data"; renderTab(); setTimeout(() => { const c = $("#calfeed"); if (c) c.scrollIntoView({ block: "center" }); calGet(false); }, 80); };
  for (const b of root.querySelectorAll("[data-exp]")) b.onclick = () => {
    const [k, , list] = opts.find(o => o[0] === b.dataset.exp);
    root.innerHTML = ""; deliverIcs(list, `pit-log-${k === "year" ? yr : k === "up" ? "upcoming" : "all"}.ics`);
  };
}

/* ---------- Crew tagging ---------- */
const splitKey = k => { const i = k.indexOf("|"); return [k.slice(0, i), k.slice(i + 1)]; };
function tagPicker(d, ro){
  const on = new Set(tagsOf(d).map(t => t.uid));
  const fl = friendList().filter(f => on.has(f.uid) || canSee(settingsOf(f), "tagMe", f)); if (!fl.length) return "";
  if (ro) { const tg = tagsOf(d); return tg.length ? `<div class="tagrow">${tg.map(t => `<span class="chip crew tg">${esc(personLabel(t.uid, t.name))}</span>`).join("")}</div>` : ""; }
  return `<div class="field"><span class="lbl">Tag crew with an account</span><div class="tagrow">${fl.map(f =>
    `<button type="button" class="tagbtn tagf" data-tagf="${esc(f.uid)}" aria-pressed="${on.has(f.uid)}" title="@${esc(f.handle)}">${avatar(f.photo, f.name, "sm")}${esc(crewLabel(f))}</button>`).join("")}</div></div>`;
}
function toggleTag(uid){
  const f = FR[uid]; if (!f || !draft) return;
  const names = crew(draft), tags = tagsOf(draft);
  if (tags.some(t => t.uid === uid)) {
    const gone = tags.filter(t => t.uid === uid).map(t => t.name.toLowerCase());
    draft.wentWith = names.filter(n => !gone.includes(n.toLowerCase()));
    draft.tagged = tags.filter(t => t.uid !== uid);
  } else {
    let name = names.find(n => nameMatches(f, n) && !tagFor(draft, n)) || typedNameFor(f, names, tags);
    if (!name) { name = firstName(f); if (names.some(n => ieq(n, name))) name = f.name || f.handle; draft.wentWith = names.concat(name); }
    draft.tagged = tags.concat({ name, uid });
  }
  draft.taggedUids = [...new Set(draft.tagged.map(t => t.uid))];
  renderSheet();
}

// Names in your log that aren't linked to anyone yet, with how many shows each is on.
function untaggedNames(){
  const m = new Map();
  for (const s of S.shows) for (const n of crew(s)) {
    if (tagFor(s, n)) continue;
    const k = n.toLowerCase(); const e = m.get(k) || { name: n, n: 0 }; e.n++; m.set(k, e);
  }
  return [...m.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
}
function linkedNames(uid){
  const m = new Map();
  for (const s of S.shows) for (const t of tagsOf(s)) if (t.uid === uid) { const k = t.name.toLowerCase(); const e = m.get(k) || { name: t.name, n: 0 }; e.n++; m.set(k, e); }
  return [...m.values()].sort((a, b) => b.n - a.n);
}
async function writeTags(changes, msg){
  if (!changes.length) return;
  try {
    for (let i = 0; i < changes.length; i += 400) {
      const b = writeBatch(fdb);
      for (const [id, tagged] of changes.slice(i, i + 400)) b.update(myShow(id), { tagged, taggedUids: [...new Set(tagged.map(t => t.uid))] });
      await b.commit();
    }
    toast(msg, 3000);
  } catch (e) { handleWriteErr(e); }
}
const linkName = (name, uid) => linkNames([name], uid);
function unlinkName(name, uid){
  const ch = S.shows.filter(s => tagsOf(s).some(t => t.uid === uid && ieq(t.name, name)))
    .map(s => [s.id, tagsOf(s).filter(t => !(t.uid === uid && ieq(t.name, name)))]);
  writeTags(ch, `Unlinked "${name}" from ${ch.length} show${ch.length === 1 ? "" : "s"}`);
}
function pastTagsBlock(f){
  const linked = linkedNames(f.uid), free = rankNames(f);
  const sugg = free.filter(e => e.score >= NAME_LIKELY), rest = free.filter(e => e.score < NAME_LIKELY);
  const row = (e, btn) => `<div class="prow"><div class="pt"><div class="nm" style="font-size:18px">${esc(e.name)}</div><div class="ro">${e.n} show${e.n === 1 ? "" : "s"} in your log</div></div>${btn}</div>`;
  const key = e => esc(f.uid + "|" + e.name);
  let h = `<section class="sect"><h3>Tags</h3><div class="ro" style="margin-bottom:8px">Link names from your "Went with" lists to @${esc(f.handle)}. Every show with that name gets tagged.</div>`;
  if (linked.length) h += `<div class="plist">${linked.map(e => row(e, `<button class="btn ghost" data-tagunlink="${key(e)}">Unlink</button>`)).join("")}</div>`;
  if (sugg.length) h += `<div class="lbl" style="margin:10px 0 6px">Looks like @${esc(f.handle)}</div><div class="plist">${sugg.map(e => row(e, `<button class="btn red" data-taglink="${key(e)}">Link</button>`)).join("")}</div>`;
  if (rest.length) h += `<details style="margin-top:10px"><summary class="lbl">Other names in your log (${rest.length})</summary><div class="plist" style="margin-top:6px">${rest.map(e => row(e, `<button class="btn" data-taglink="${key(e)}">Link</button>`)).join("")}</div></details>`;
  if (!linked.length && !free.length) h += `<div class="ro">No names to link yet.</div>`;
  return h + `</section>`;
}
// Crew tab nudge: a friend's name already appears on shows logged before they joined.
function pastTagSuggestBlock(){
  const free = untaggedNames(), rows = [];
  for (const f of friendList()) for (const e of free) if (nameMatches(f, e.name)) rows.push({ f, e });
  if (!rows.length) return "";
  return `<section class="sect"><h3>Link past tags <span class="lbl">${rows.length}</span></h3><div class="plist">${rows.map(({ f, e }) => `
    <div class="prow">${avatar(f.photo, f.name)}<div class="pt"><div class="nm" style="font-size:18px">"${esc(e.name)}" → @${esc(f.handle)}</div><div class="ro">On ${e.n} show${e.n === 1 ? "" : "s"} in your log</div></div>
    <button class="btn red" data-taglink="${esc(f.uid + "|" + e.name)}">Link</button></div>`).join("")}</div></section>`;
}

// Tags on friends' shows. Each one waits for you: "I was there" (then optionally add it to your log) or "Not me".
// Shows already in your log count as a yes. tagYes / tagNo / tagSeen live on your profile, so friends see a "Not me".
let TAGC = null;
function tagInbox(){
  if (!PROFILE || !ME) return [];
  const fl = friendList(), refs = [S.shows, PROFILE, PROFILE.settings, ...["tagYes", "tagNo", "tagSeen", "mediaYes", "mediaNo"].map(k => (PROFILE[k] || []).length), fl.length, ...fl.map(f => f.shows)];
  if (TAGC && TAGC.refs.length === refs.length && TAGC.refs.every((r, i) => r === refs[i])) return TAGC.out;
  const out = tagInboxNow(); TAGC = { refs, out }; return out;
}
function tagInboxNow(){
  const L = k => new Set((PROFILE && PROFILE[k]) || []), yes = L("tagYes"), no = L("tagNo"), seen = L("tagSeen"), out = [];
  // One request per night: if two crew members tagged you on the same show (say one of them accepted someone else's
  // tag and the copy carried yours along), keep the original and drop the copy.
  const nights = new Set(), nightOf = s => (s.date || "") + "|" + normBand(lineup(s)[0] || "");
  const tagShows = friendList().flatMap(f => (f.shows || []).map(s => ({ f, s }))).sort((a, b) => (a.s.copiedFrom ? 1 : 0) - (b.s.copiedFrom ? 1 : 0));
  for (const { f, s } of tagShows) {
    if (!(Array.isArray(s.taggedUids) && s.taggedUids.includes(ME.uid))) continue;
    if (!canSee(MY(), "tagMe", f)) continue;
    const key = f.uid + "|" + s.id;
    if (no.has(key) || seen.has(key)) continue;
    // Already in your log: the request only asks whether you went together. Done once your show tags them back.
    const mine = showsOn(S.shows, s.date).find(x => sameShow(x, s));
    if (mine && (tagsOf(mine).some(t => t.uid === f.uid) || yes.has(key))) continue;
    if (nights.has(nightOf(s) + "|" + f.uid)) continue; nights.add(nightOf(s) + "|" + f.uid);
    out.push({ f, s, key, mine: mine ? mine.id : "", stage: !mine && yes.has(key) ? "add" : "ask" });
  }
  // Photos/videos you're tagged in (one prompt per show).
  const myes = L("mediaYes"), mno = L("mediaNo");
  for (const f of friendList()) for (const s of (f.shows || [])) {
    const key = f.uid + "|" + s.id; if (myes.has(key) || mno.has(key)) continue;
    const media = items(s, "photos").filter(m => (m.people || []).some(p => p.uid === ME.uid)); if (!media.length) continue;
    out.push({ f, s, key, media, stage: "ask", kind: "media" });
  }
  return out.sort((a, b) => (a.stage === "ask" ? 0 : 1) - (b.stage === "ask" ? 0 : 1) || (b.s.date || "").localeCompare(a.s.date || ""));
}
const acctBadge = () => { const n = ME && S.loaded ? tagInbox().filter(x => x.stage === "ask").length : 0; return n ? `<span class="badge-n acctb" aria-label="${n} tag${n > 1 ? "s" : ""} to review">${n}</span>` : ""; };
function updateAcctBadge(){ updateBell(); }
async function answerMediaTag(key, yes){
  const field = yes ? "mediaYes" : "mediaNo";
  PROFILE[field] = [...new Set([...(PROFILE[field] || []), key])];
  rerenderSoft(); updateAcctBadge();
  try { await updateDoc(doc(fdb, "users", ME.uid), { [field]: arrayUnion(key) }); toast(yes ? "They'll show on your log of this show." : "Got it. You're untagged on their side.", 3000); } catch (e) { handleWriteErr(e); }
}
// Crew photos/videos you accepted, for one of your own shows.
function crewMediaFor(d){
  const yes = new Set(PROFILE.mediaYes || []), out = [];
  for (const f of friendList()) for (const s of (f.shows || [])) {
    if (!yes.has(f.uid + "|" + s.id) || !sameShow(s, d)) continue;
    for (const m of items(s, "photos")) if ((m.people || []).some(p => p.uid === ME.uid)) out.push({ it: m, show: s, kind: "photos", owner: f.uid });
  }
  return out;
}
// Yes: the tagger is told it's confirmed, and (if the show is already in your log) your copy is tagged back to them.
// Not me: the tag comes off their show, so it shows on neither page.
async function answerTag(key, yes){
  const field = yes ? "tagYes" : "tagNo", [owner, id] = key.split("|");
  const theirs = ((FR[owner] || {}).shows || []).find(x => x.id === id), mine = theirs && showsOn(S.shows, theirs.date).find(x => sameShow(x, theirs));
  PROFILE[field] = [...new Set([...(PROFILE[field] || []), key])];
  rerenderSoft(); updateAcctBadge(); updateCrewBadge();
  try {
    await updateDoc(doc(fdb, "users", ME.uid), { [field]: arrayUnion(key) });
    if (yes && mine) await tagOne(mine.id, owner, true);
    callAccount("tagAnswer", { owner, id, yes }).catch(() => {});
    toast(yes ? (mine ? "Confirmed. It shows you went together on both pages." : "Confirmed. Add it to your log below if you want.") : "Got it. The tag's removed.", 3000);
  } catch (e) { handleWriteErr(e); }
}
function tagInboxBlock(){
  const list = tagInbox(); if (!list.length) return "";
  const asks = list.filter(x => x.stage === "ask").length;
  return `<section class="sect taginbox" id="tagInbox"><h3>Tagged by your crew <span class="lbl">${list.length}</span></h3>
    <div class="ro" style="margin-bottom:8px">${asks ? "Confirm the ones you went to or are going to. Nothing shows up in your stats or on their show as you until you say yes." : "You confirmed these. Add them to your log, or skip."}</div>
    <div class="plist">${list.map(({ f, s, key, stage, kind, media, mine }) => {
    const k = esc(key);
    if (kind === "media") { const m = media;
      return `<div class="tagin ask">${showRow(s, f.uid, `${crewLabel(f)} tagged you in ${m.length} ${m.length > 1 ? "photos/videos" : m[0].type === "video" ? "video" : "photo"}`)}<div class="tagthumbs">${m.slice(0, 4).map(x => `<img src="${esc(src(x.thumb || (x.type === "video" ? "" : x.url || x.id)))}" alt="" onerror="this.remove()">`).join("")}</div>
        <div class="tagact"><button class="btn red" data-mtyes="${k}">Add to my show</button><button class="btn ghost" data-mtno="${k}">Not me</button></div></div>`; }
    return `<div class="tagin${stage === "ask" ? " ask" : ""}">${showRow(s, f.uid, crewLabel(f) + " tagged you" + (mine ? " · already in your log" : ""))}<div class="tagact">${stage === "ask"
      ? `<button class="btn red" data-tagyes="${k}">${isUpcoming(s) ? "I'm going too" : "I was there"}</button><button class="btn ghost" data-tagno="${k}">${isUpcoming(s) ? "Not going" : "Not me"}</button>`
      : `<button class="btn red" data-tagadd="${k}">Add show only</button><button class="btn" data-tagfull="${k}">Add with their details</button><button class="btn ghost" data-tagdis="${k}">Skip</button>`}</div></div>`; }).join("")}</div>
    ${list.some(x => x.stage !== "ask") ? `<div class="ro" style="margin-top:8px"><b>Show only</b> adds the date, bands and venue. Your rating, notes, spend and photos start blank. <b>With their details</b> also copies their rating, notes, spend and photos, which you can edit after.</div>` : ""}</section>`;
}
/* ---------- Activity inbox (the bell) ----------
   "Needs you" holds anything waiting on an answer (crew requests, Family invites, tags).
   "Recent" is everything the server logged for you: comments, horns, accepts, tags. */
let ACT = [];
const actMs = x => { const a = x && x.at; return !a ? Date.now() : typeof a.toMillis === "function" ? a.toMillis() : a.seconds ? a.seconds * 1000 : Date.parse(a) || Date.now(); };
const ACTIONABLE = new Set(["request", "familyInvite", "tagged", "photoTag", "plan", "chat", "chatAdd"]); // counted from the live request, tag, plan or chat instead
function needsYou(){
  if (!ME) return { inc: [], fam: [], tags: [] };
  return { inc: REQ.in.filter(r => r.status === "pending"), fam: friendList().filter(f => f.famState === "pending" && f.famBy && f.famBy !== ME.uid), tags: S.loaded ? tagInbox() : [] };
}
function bellCount(){
  const n = needsYou(); return n.inc.length + n.fam.length + n.tags.filter(x => x.stage === "ask").length + plansWaiting().length + chatsWaiting().length + ACT.filter(a => !a.read && !ACTIONABLE.has(a.type)).length;
}
function updateBell(){
  const b = $("#bellBtn"); if (!b || b.hidden) return; const n = bellCount();
  b.querySelector(".bslot").innerHTML = n ? `<span class="badge-n">${n > 99 ? "99+" : n}</span>` : "";
  b.setAttribute("aria-label", n ? `Activity, ${n} new` : "Activity");
}
function agoText(ms){
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return "just now"; if (m < 60) return m + "m"; const h = Math.round(m / 60); if (h < 24) return h + "h";
  const d = Math.round(h / 24); if (d < 7) return d + "d"; const dt = new Date(ms); return MONTHS[dt.getMonth()] + " " + dt.getDate();
}
function actLine(a){
  const who = a.anon ? `<b>Someone who was there</b>` : `<b>${esc(FR[a.from] ? crewLabel(FR[a.from]) : "@" + (a.fromHandle || "someone"))}</b>`, sh = a.show ? ` <span class="ro">${esc((a.show.lineup || [])[0] || a.show.headline || "a show")}${a.show.date ? " · " + esc(fmtDate(a.show.date)) : ""}</span>` : "";
  switch (a.type) {
    case "request": return ["👋", `${who} wants you in their crew`];
    case "requestReminder": return ["⏳", `${who} is still waiting on your crew request`];
    case "accepted": return ["🤝", `${who} accepted your crew request`];
    case "familyInvite": return ["🔗", `${who} wants to link logs with you (Crew Family)`];
    case "familyApproved": return ["🔗", `${who} linked logs with you`];
    case "tagged": return ["🏷️", `${who} tagged you on${sh}`];
    case "taggedMany": return ["🏷️", `${who} tagged you on ${a.n} shows from their log. Tap to check them`];
    case "photoTag": return ["📸", `${who} tagged you in a photo from${sh}`];
    case "comment": return ["💬", `${who} commented on${sh}<span class="actq">"${esc(a.text || "")}"</span>`];
    case "like": return ["🤘", `${who} threw the horns on${sh}`];
    case "posterOffer": return ["🖼️", `${who} added a tour poster for${sh}. Tap to preview`];
    case "tagConfirmed": return ["✅", `${who} confirmed ${isUpcoming(a.show || {}) ? "they're going" : "they went"} with you to${sh}`];
    case "news": return ["📣", `<b>${esc(a.title || "News from Pit Log")}</b><span class="actq">${esc(a.text || "")}</span>`];
    case "dupShows": return ["🧹", `You have more than one show logged on ${esc(fmtDate(a.date))}. If one's a duplicate, open it and delete it.`];
    case "firstShows": return ["🎟️", `<b>Your log is empty.</b> Add the shows you've been to in a couple of minutes: pick a band, tick the nights. Tap to start`];
    case "tourReady": return ["🚌", `Full tour history for <b>${esc(a.band || "that band")}</b> is ready${a.partners ? `: ${a.partners} bands they've toured with` : ""}. Tap to see it`];
    case "admin": return ["🛠️", `Admin: ${esc(a.text || "something needs a look")}`];
    case "plan": return ["🙋", `${who} asked who's in for${sh}`];
    case "reply": return ["💬", `${who} replied on ${a.owner === a.from ? "their show" : a.ownerHandle ? `${esc(handleLabel(a.ownerHandle))}'s show` : "a show"}${sh}<span class="actq">"${esc(a.text || "")}"</span>`];
    case "extra": return ["🎟️", `${who} has ${extraText(a.n || 1)} for${sh}${a.text ? `<span class="actq">"${esc(a.text)}"</span>` : ""}`];
    case "extraAsk": return ["🎟️", `${who} wants your extra ticket for${sh}. Tap to answer`];
    case "extraYours": return ["🎟️", `${who}'s extra ticket is yours:${sh}`];
    case "chat": return ["💬", `${who} in your show chat${sh}<span class="actq">"${esc(a.text || "")}"</span>`];
    case "chatAdd": return ["💬", `${who} added you to the show chat for${sh}`];
    case "afterShow": return ["🤘", `<b>How was it?</b> ${a.rate && a.photos ? "Rate it and add your photos" : a.rate ? "Rate it" : "Add your photos"}:${sh}`];
    case "cancelled": return ["🚫", `<b>${offWord(a)}:</b>${sh}${a.to ? `. Now ${esc(fmtDate(a.to))}. Tap to update your log` : ". Check with where you bought tickets"}`];
    case "backOn": return ["✅", `<b>Back on:</b>${sh}`];
    case "cancelSaid": return ["🚫", `${who} says this one's cancelled:${sh}. Check with the venue`];
    case "planAnswer": return ["🙋", `${who} ${a.answer === "going" ? "is in for" : a.answer === "maybe" ? "is a maybe for" : "can't make"}${sh}`];
    default: return ["•", `${who}${sh}`];
  }
}
// Small reminders at the top of Activity: phone notifications (if this phone doesn't have them on) and
// adding Pit Log to the home screen (phones only, when it isn't opened that way already).
let INSTALL_EVT = null;
const tipRerender = () => { if (S.tab === "inbox") renderInbox(); else redrawHome(); };
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); INSTALL_EVT = e; tipRerender(); });
window.addEventListener("appinstalled", () => { INSTALL_EVT = null; tipHide("install"); });
// Phone that hasn't opened Pit Log from its home screen. In-app browsers (Instagram, Facebook…) can't install,
// so they're told to open the page in Chrome or Safari first.
const PHONE_UA = (ua => ({ ios: /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), android: /Android/i.test(ua), inApp: /; wv\)|FBAN|FBAV|Instagram|Line\/|GSA\//.test(ua) }))(navigator.userAgent);
const canInstallHere = () => (PHONE_UA.ios || PHONE_UA.android) && !STANDALONE;
function installHow(){
  if (PHONE_UA.inApp) return `<span class="ro">You're in another app's browser, which can't add apps. Tap <b>⋮</b> or <b>…</b> and choose <b>Open in ${PHONE_UA.ios ? "Safari" : "Chrome"}</b>, then add Pit Log from there.</span>`;
  if (INSTALL_EVT) return `<button class="btn red sm" data-install>Add to home screen</button>`;
  return PHONE_UA.ios ? `<span class="ro">In <b>Safari</b>, tap <b>Share</b> (the square with the arrow), then <b>Add to Home Screen</b>.${pushSupported() ? "" : " On iPhone, notifications only work once Pit Log is added this way."}</span>`
    : `<span class="ro">In <b>Chrome</b>, tap <b>⋮</b> (top right), then <b>Add to Home screen</b> or <b>Install app</b>.</span>`;
}
function installCard(id){
  return `<div class="tipcard"${id ? ` id="${id}"` : ""}><span class="tipic" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="2.5" width="11" height="19" rx="2.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M10.5 18.5h3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></span><div class="tipt"><b>Put Pit Log on your home screen</b><span class="ro">It opens full screen like an app, loads faster, and updates itself.</span>${installHow()}
      <div class="tipbtns"><button class="linkbtn" data-tipx="install">Not now</button></div></div></div>`;
}
const tipHidden = k => { try { return Number(localStorage.getItem("pitlog.tip." + k) || 0) > Date.now(); } catch (_) { return false; } };
function tipHide(k){ try { localStorage.setItem("pitlog.tip." + k, String(Date.now() + 14 * 864e5)); } catch (_) {} if (k === "install") S.showInstall = false; tipRerender(); }
function alertTips(){
  const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), android = /Android/i.test(ua), installed = STANDALONE;
  const out = [];
  if (pushSupported() && !pushOnHere() && !tipHidden("push"))
    out.push(`<div class="tipcard"><span class="tipic" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.6 2.2H4.4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></span><div class="tipt"><b>Get alerts on your phone</b><span class="ro">Crew requests, tags, comments and show day reminders, even when Pit Log is closed. You pick which ones in Settings.</span>
      <div class="tipbtns"><button class="btn red sm" data-pushon>Turn on notifications</button><button class="linkbtn" data-tipx="push">Not now</button></div></div></div>`);
  if ((ios || android) && !installed && !tipHidden("install")) out.push(installCard());
  return out.length ? `<div class="tips">${out.join("")}</div>` : "";
}
function renderInbox(){
  const { inc, fam, tags } = needsYou();
  let html = `<div class="crew inbox"><h2 class="seth">Activity</h2>${alertTips()}`;
  if (inc.length) html += `<section class="sect"><h3>Crew requests <span class="lbl">${inc.length}</span></h3><div class="plist">${inc.map(r => { const q = person(r.from, r.fromName, r.fromHandle, r.fromPhoto); return `
      <div class="prow">${avatar(q.photo, q.name)}<div class="pt"><div class="nm">${esc(q.name || q.handle)}</div><div class="hd">@${esc(q.handle)}</div></div>
      <span class="two"><button class="btn red" data-accept="${esc(r.id)}">Accept</button><button class="btn ghost" data-decline="${esc(r.id)}">Decline</button></span></div>`; }).join("")}</div></section>`;
  if (fam.length) html += `<section class="sect"><h3>Family invites <span class="lbl">${fam.length}</span></h3><div class="plist">${fam.map(f => `
      <div class="prow">${avatar(f.photo, f.name)}<div class="pt"><div class="nm">${esc(f.name || f.handle)}</div><div class="hd">@${esc(f.handle)} wants to link logs</div></div>
      <span class="two"><button class="btn red" data-famok="${esc(f.uid)}">Approve</button><button class="btn ghost" data-famno="${esc(f.uid)}">Not now</button></span></div>`).join("")}</div></section>`;
  if (tags.length) html += tagInboxBlock();
  html += chatsBlock() + plansInbox() + dupInbox();
  const list = ACT.slice(0, 40);
  html += `<section class="sect"><h3>Recent</h3>${list.length ? `<div class="actlist">${list.map(a => { const [ic, txt] = actLine(a); return `<button class="actrow${a.read ? "" : " unread"}" data-actgo="${esc(a.id)}"><span class="actic" aria-hidden="true">${ic}</span><span class="actt">${txt}</span><span class="actago">${agoText(actMs(a))}</span></button>`; }).join("")}</div>`
    : `<div class="empty"><h3>All quiet</h3><div>Comments, 🤘s, tags and crew requests show up here.</div></div>`}</section></div>`;
  $("#view").innerHTML = html;
  clearTimeout(renderInbox.t); renderInbox.t = setTimeout(markActRead, 1500);
}
async function markActRead(){
  if (S.tab !== "inbox" || !ME) return; const un = ACT.filter(a => !a.read); if (!un.length) return;
  un.forEach(a => a.read = true); updateBell();
  try { const b = writeBatch(fdb); un.slice(0, 400).forEach(a => b.update(doc(fdb, "users", ME.uid, "activity", a.id), { read: true })); await b.commit(); } catch (e) { console.warn("activity read", e); }
}
function actGo(id){
  const a = ACT.find(x => x.id === id); if (!a) return;
  if (["plan", "planAnswer"].includes(a.type)) { S.tab = "inbox"; renderTab(); setTimeout(() => $(".sect.plans")?.scrollIntoView({ block: "start" }), 50); return; }
  if (["request", "familyInvite", "requestReminder"].includes(a.type)) { S.tab = "crew"; S.crewSel = null; renderTab(); return; }
  if (a.type === "news") { if (a.link) { if (a.link.startsWith("./")) location.href = a.link; else window.open(a.link, "_blank", "noopener"); } return; }
  if (a.type === "dupShows") { const s = S.shows.find(x => x.date === a.date); if (s) openSheet(s.id); else toast("Already sorted. Thanks!"); return; }
  if (a.type === "taggedMany") { goTo("./?go=tags"); return; }
  if (a.type === "tourReady") { openBand(a.band); return; }
  if (a.type === "firstShows") { startBackfill(); return; }
  if (a.type === "admin") { if (a.tab) { ADM.tab = a.tab; ADM.data = null; } S.tab = "admin"; renderTab(); window.scrollTo(0, 0); return; }
  if (["accepted", "familyApproved"].includes(a.type)) { S.tab = "crew"; S.crewSel = FR[a.from] ? a.from : null; renderTab(); window.scrollTo(0, 0); return; }
  if (a.chat) { if (CHATS.some(c => c.id === a.chat)) goChat(a.chat); else toast("That chat has cleared, or you left it"); return; }
  const sid = a.show && a.show.id; if (!sid) return;
  if (a.type === "reply" && /^top5-\d{4}$/.test(sid)) { openTop5View(a.owner === ME.uid || !FR[a.owner] ? null : a.owner, sid.slice(5)); return; }
  if (/^top5-\d{4}$/.test(sid)) { openTop5View(null, sid.slice(5)); return; }
  if (a.type === "posterOffer") { openPosterOffer(sid); return; }
  if (a.owner === ME.uid || ["comment", "like"].includes(a.type)) { if (S.shows.some(x => x.id === sid)) openSheet(sid); else toast("That show was deleted"); return; }
  if (FR[a.owner || a.from]) openFriendSheet(a.owner || a.from, sid); else toast("That show isn't available anymore");
}
function watchActivity(){
  UNSUBS.push(onSnapshot(query(collection(fdb, "users", ME.uid, "activity"), orderBy("at", "desc"), limit(40)), snap => {
    ACT = snap.docs.map(d => ({ id: d.id, ...d.data() })); updateBell();
    if (S.tab === "inbox" && !S.open && !LB && !$("#modalRoot").innerHTML) renderInbox();
  }, err => console.warn("activity", err)));
}
// Accept a tag. "Show only" copies the date, bands and venue and leaves your own night blank.
// "Everything" also brings over their rating, notes, spend, poster and photos.
const PERSONAL = ["rating", "pit", "spot", "best", "highlight", "setlist", "notes", "ticket", "ticketQty", "ticketTotal", "merchSpend", "miles"];
async function copyMedia(m, showId, kind, owner){
  // Videos stay where they are (copying 100 MB on a phone isn't worth it); point at theirs.
  if (m.type === "video") return { url: m.url, path: "", type: "video", bands: m.bands || [], sharedFrom: owner, ...(m.thumb ? { thumb: m.thumb } : {}), ...(m.dur ? { dur: m.dur } : {}) };
  try {
    const r = await fetch(m.url); if (!r.ok) throw new Error(r.status);
    const put = await putImage(await r.blob(), showId, kind);
    return { url: put.url, path: put.path, type: m.type || "image", bands: m.bands || [] };
  } catch (_) {
    // Couldn't copy the file (offline or blocked): point at theirs instead. path "" means we never delete it.
    return { url: m.url, path: "", type: m.type || "image", bands: m.bands || [], sharedFrom: owner };
  }
}
let COPYING = false; // one show with its photos at a time
async function addTaggedShow(uid, id, full){
  const f = FR[uid]; const s = f && (f.shows || []).find(x => x.id === id); if (!s || COPYING) return;
  if (sameAny(s, S.shows)) { toast("That show is already in your log"); return; }
  // Tags are one-to-one: your copy is tagged back to the person who tagged you, nobody else on their show.
  const tagged = [{ name: firstName(f), uid }];
  const names = tagged.map(t => t.name);
  const body = { wentWith: names, tagged, taggedUids: tagged.map(t => t.uid), rating: 0, pit: 0, spot: "", best: "", highlight: "", setlist: "", notes: "",
    ticket: null, ticketQty: null, ticketTotal: null, merchSpend: null, miles: null, poster: null, photos: [], merch: [],
    copiedFrom: { uid, id, full: !!full } };
  for (const k of SHARED) body[k] = s[k] ?? (k === "lineup" ? [] : k === "unsure" || k === "coHead" ? false : "");
  Object.assign(body, festOf(s)); // a festival stays one, and you're asked who you saw
  const newId = rid();
  COPYING = true;
  try {
    if (full) {
      for (const k of PERSONAL) if (s[k] != null) body[k] = s[k];
      const media = [...items(s, "photos").map(m => ["photos", m]), ...items(s, "merch").map(m => ["merch", m])];
      if (s.poster) media.unshift(["poster", { url: pid(s.poster), type: "image" }]);
      let n = 0;
      for (const [kind, m] of media) {
        toast(`Copying photos ${++n} of ${media.length}…`, 60000);
        const c = await copyMedia(m, newId, kind, uid);
        if (kind === "poster") body.poster = { url: c.url, path: c.path, ...(c.sharedFrom ? { sharedFrom: c.sharedFrom } : {}) };
        else body[kind].push(c);
      }
    }
    body.addedAt = Date.now(); await setDoc(myShow(newId), body);
    toast(`Added ${headline(s) || "the show"} to your log${full ? " with their details" : ""}${isFest(s) && !isUpcoming(s) ? ". Open it to tick who you saw" : ""}`, 3500);
  } catch (e) { handleWriteErr(e); }
  COPYING = false;
}
async function dismissTag(key){
  PROFILE.tagSeen = [...new Set([...(PROFILE.tagSeen || []), key])];
  rerenderSoft();
  try { await updateDoc(doc(fdb, "users", ME.uid), { tagSeen: arrayUnion(key) }); } catch (e) { handleWriteErr(e); }
}

// Current name/handle for someone in a pending request (the request stores what they were at the time).
const PEOPLE = {};
function person(uid, name, handle, photo){
  const p = PEOPLE[uid];
  if (!p) { const q = PEOPLE[uid] = { name, handle, photo, loading: true }, done = x => { Object.assign(q, x, { loading: false }); rerenderSoft(); if (S.open && !S.editing && $("#sheetRoot .svp")) renderShowView(); };
    q.ready = getDoc(doc(fdb, "profiles", uid)).then(d => { const x = d.exists() ? d.data() : null; done(x ? { name: x.handle ? x.name || "" : x.name || name, handle: x.handle || handle, photo: x.photoURL || photo } : {}); }).catch(() => done({})); }
  return PEOPLE[uid];
}

/* ---------- Crew tab ---------- */
const avatar = (p, name, cls) => p ? `<img class="av ${cls||""}" src="${esc(p)}" alt="" referrerpolicy="no-referrer">` : `<span class="av ${cls||""}">${esc((name||"?").trim().charAt(0).toUpperCase())}</span>`;

function renderCrew(){
  navScreen();
  const split = isDesk() && S.crewSel && FR[S.crewSel];
  if (S.crewSel && FR[S.crewSel] && !split) return renderFriend(FR[S.crewSel]);
  if (!split) S.crewSel = null;
  const inc = REQ.in.filter(r => r.status === "pending"), out = REQ.out.filter(r => r.status === "pending");
  const fl = friendList();
  let html = `<div class="crew">
    <section class="me-slim">${avatar(PROFILE.photoURL, PROFILE.name)}<div class="pt"><div class="nm">${esc(PROFILE.name || "You")}</div><button type="button" class="hd linkbtn" data-copyhandle aria-label="Copy your username">@${esc(PROFILE.handle)}</button></div>
      <span class="two"><button class="btn ghost sm" data-myprofile2>Profile</button><button class="btn red sm" data-crewadd>+ Add</button></span></section>
    <div id="pymk" data-async>${pymkBlock()}</div>`;
  if (inc.length) html += `<section class="sect"><h3>Requests <span class="lbl">${inc.length}</span></h3><div class="plist">${inc.map(r => { const q = person(r.from, r.fromName, r.fromHandle, r.fromPhoto); return `
      <div class="prow">${avatar(q.photo, q.name)}<div class="pt"><div class="nm">${esc(q.name || q.handle)}</div><div class="hd">@${esc(q.handle)}</div></div>
      <span class="two"><button class="btn red" data-accept="${esc(r.id)}">Accept</button><button class="btn ghost" data-decline="${esc(r.id)}">Decline</button></span></div>`; }).join("")}</div></section>`;
  const famInc = fl.filter(f => f.famState === "pending" && f.famBy && f.famBy !== ME.uid);
  if (famInc.length) html += `<section class="sect"><h3>Family invites <span class="lbl">${famInc.length}</span></h3><div class="plist">${famInc.map(f => `
      <div class="prow">${avatar(f.photo, f.name)}<div class="pt"><div class="nm">${esc(f.name || f.handle)}</div><div class="hd">@${esc(f.handle)} wants to link logs</div>
      <div class="ro">Every show either of you adds lands in both logs.</div></div>
      <span class="two"><button class="btn red" data-famok="${esc(f.uid)}">Approve</button><button class="btn ghost" data-famno="${esc(f.uid)}">Not now</button></span></div>`).join("")}</div></section>`;
  const tq = ME && S.loaded ? tagInbox().length : 0;
  if (tq) html += `<button class="fambanner" data-tagsgo><b>${tq} tag${tq > 1 ? "s" : ""} from your crew.</b> Review ${tq > 1 ? "them" : "it"} in your activity ›</button>`;
  html += pastTagSuggestBlock();
  html += `<section class="sect"><h3 class="crewhd">The crew <span class="lbl">${fl.length}</span>${crewHowTip()}</h3>`;
  if (!fl.length) html += `<div class="empty"><h3>No crew yet</h3><div>Tap + Add to send a friend a request or invite them by text. Once they accept, you can see each other's shows and the ones you hit together.</div></div>`;
  else html += (fl.length > CREW_TOOLS_AT ? crewTools() : "") + `<div class="plist" id="crewlist">${crewRows(fl)}</div>`;
  html += `</section>`;
  if (out.length) html += `<details class="spoil sentfold"><summary><span class="fst"><b>${out.length} request${out.length > 1 ? "s" : ""} sent</b><span class="ro">Waiting for them to accept</span></span><span class="chev" aria-hidden="true">›</span></summary><div class="plist">${out.map(r => { const q = person(r.to, r.toName, r.toHandle, r.toPhoto); return `
      <div class="prow">${avatar(q.photo, q.name)}<div class="pt"><div class="nm">${esc(q.name || q.handle)}</div><div class="hd">@${esc(q.handle)} · waiting</div></div>
      <button class="btn ghost" data-decline="${esc(r.id)}">Cancel</button></div>`; }).join("")}</div></details>`;
  // Wide screens: the crew list stays on the left and the person you picked opens on the right.
  if (split) { $("#view").innerHTML = `<div class="crewsplit"><div class="cslist">${html}</div></div><div id="crewProf" class="csprof"></div></div>`;
    $("#view").querySelector(`.cslist [data-friend="${CSS.escape(S.crewSel)}"]`)?.classList.add("sel"); renderFriend(FR[S.crewSel]); return; }
  $("#view").innerHTML = html + `</div>`;
}
/* Crew list: search + sort once it's long; family pinned first. */
const CREW_TOOLS_AT = 8;
const crewTogether = f => nightsBoth(f).past.length;
function crewLast(f){ return (f.shows || []).reduce((m, s) => Math.max(m, Number(s.addedAt) || 0, s.date && !isUpcoming(s) ? Date.parse(s.date) || 0 : 0), 0); }
function crewTools(){
  const v = S.crewSort || "together";
  return `<div class="crewtools"><input class="search" id="crewQ" type="search" placeholder="Search your crew" value="${esc(S.crewQ || "")}" autocapitalize="none" spellcheck="false" aria-label="Search your crew">
    <div class="seg" role="group" aria-label="Sort crew">${[["together", "Together"], ["az", "A–Z"], ["recent", "Recent"]].map(([k, l]) => `<button type="button" data-crewsort="${k}" aria-pressed="${v === k}">${l}</button>`).join("")}</div></div>`;
}
function crewRows(fl){
  const q = (S.crewQ || "").trim().toLowerCase().replace(/^@/, ""), sort = fl.length > CREW_TOOLS_AT ? (S.crewSort || "together") : "together";
  let list = fl.filter(f => !q || (f.name || "").toLowerCase().includes(q) || (f.handle || "").toLowerCase().includes(q)).map(f => ({ f, tog: crewTogether(f) }));
  const by = { together: (a, b) => b.tog - a.tog, az: (a, b) => (a.f.name || a.f.handle).localeCompare(b.f.name || b.f.handle), recent: (a, b) => crewLast(b.f) - crewLast(a.f) }[sort];
  list.sort((a, b) => (b.f.family ? 1 : 0) - (a.f.family ? 1 : 0) || by(a, b) || (a.f.name || "").localeCompare(b.f.name || ""));
  if (!list.length) return `<div class="ro" style="padding:10px 2px">No one in your crew matches "${esc(S.crewQ)}".</div>`;
  return list.map(({ f, tog }) => {
      return `<button class="prow tap" data-friend="${esc(f.uid)}">${avatar(f.photo, f.name)}<div class="pt"><div class="nm">${esc(f.name || f.handle)}</div><div class="hd">@${esc(f.handle)}${f.family ? ` <span class="chip fam">Family</span>` : f.famState === "pending" ? ` <span class="chip unsure">Family pending</span>` : ""}</div>
        <div class="ro">${f.err ? esc(f.err) : !f.loaded || !f.live ? "Loading…" : f.statsHidden ? (tog ? `${tog} together` : "Keeps their stats private") : f.family ? (n => `${n} show${n === 1 ? "" : "s"} · logs linked`)(f.shows.filter(countsAsShow).length) : (n => !n ? (f.shows.some(toCome) ? `${f.shows.filter(toCome).length} coming up` : "No shows logged yet") : `${n} show${n > 1 ? "s" : ""}${tog ? ` · ${tog} together` : ""}`)(f.shows.filter(countsAsShow).length)}</div></div><span class="ct">${tog || ""}</span></button>`; }).join("");
}
function crewHowTip(){
  return `<span class="iwrap"><button type="button" class="ibtn" data-itip aria-expanded="false" aria-label="How the crew works">i</button><span class="ipop" role="tooltip">
    <b>Crew</b>: friends who can see each other's shows (read-only). Turn on Crew on Shows, Calendar or Stats to mix their shows into your view.<br><br>
    <b>Tagging</b>: in a show's "Went with", tap a friend to tag them. They can add just the show, or the show with your rating, notes, spend and photos. Names you logged before a friend joined can be linked from their profile.<br><br>
    <b>Crew Family</b>: links two logs, so any show either of you adds shows up in both. Ratings, notes, photos and spend stay your own. Both people approve, and either can leave. Then shows you never answered go out of your log, and the ones you kept stay.</span></span>`;
}
function openCrewAdd(){
  const root = $("#modalRoot"), close = () => { root.innerHTML = ""; root.onclick = root.onsubmit = null; };
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Add to your crew"><div class="mbox">
    <h3>Add to your crew</h3>
    <form class="addrow" id="crewAddForm" autocomplete="off"><input class="search" id="crewAddHandle" placeholder="@username" value="${esc(S.crewAdd || "")}" autocapitalize="none" spellcheck="false" aria-label="Friend's username"><button class="btn red" type="submit">Send</button></form>
    <div class="ro" style="margin:12px 0 6px">Not on Pit Log yet? Text them an invite. When they sign up from your link, their crew request comes to you automatically.</div>
    <button type="button" class="btn" data-cainv style="width:100%">Invite by text</button>
    <div class="ro" style="margin-top:12px">Your username is <b>@${esc(PROFILE.handle)}</b> <button type="button" class="linkbtn" data-cacopy>Copy</button></div>
    <div class="mbtns"><button type="button" class="btn ghost" data-cax>Done</button></div></div></div>`;
  setTimeout(() => $("#crewAddHandle") && $("#crewAddHandle").focus(), 50);
  root.onsubmit = async e => { if (e.target.id !== "crewAddForm") return; e.preventDefault(); const v = $("#crewAddHandle").value; S.crewAdd = v; await sendRequest(v); if (!e.target.isConnected) return;
    if (v.trim() && !S.crewAdd) close(); else $("#crewAddHandle").focus(); }; // not sent: stays open so it can be fixed
  root.onclick = e => { const b = e.target.closest("button"); if (!b) return;
    if (b.hasAttribute("data-cax")) close();
    else if (b.hasAttribute("data-cainv")) { root.onsubmit = null; openInvite(); }
    else if (b.hasAttribute("data-cacopy")) { const h = "@" + PROFILE.handle; (navigator.clipboard ? navigator.clipboard.writeText(h) : Promise.reject()).then(() => toast("Copied " + h), () => toast("Your username is " + h, 4000)); } };
}

/* ---------- People you may know (server picks; cached 12 h there, once per visit here) ---------- */
const PYMK = { list: null, loading: false };
function pymkList(){ const skip = new Set((PROFILE && PROFILE.pymkSkip) || []), out = new Set(REQ.out.map(r => r.to)), inn = new Set(REQ.in.map(r => r.from));
  return (PYMK.list || []).filter(p => !skip.has(p.uid) && !FR[p.uid] && !out.has(p.uid) && !inn.has(p.uid) && !myBlocks().includes(p.uid)); }
const pymkWhy = p => p.mutual ? `${p.mutual} mutual crew${p.mutualNames && p.mutualNames.length ? ": " + p.mutualNames.join(", ") : ""}` : p.shows && p.shows[0] ? `Also at ${p.shows[0].band || p.shows[0].venue} · ${shortDate(p.shows[0].date)}${p.shows.length > 1 ? ` (+${p.shows.length - 1} more)` : ""}` : "";
function pymkBlock(){
  if (PYMK.list === null) { if (!PYMK.loading) { PYMK.loading = true; callAccount("suggestPeople").then(j => { PYMK.list = j.list || []; }).catch(() => { PYMK.list = []; }).finally(() => { PYMK.loading = false; const b = $("#pymk"); if (b) b.innerHTML = pymkBlock(); redrawHome(); }); } return ""; }
  const list = pymkList().slice(0, 6); if (!list.length) return "";
  return `<section class="sect pymk"><h3>People you may know</h3><div class="plist">${list.map(p => {
    const why = pymkWhy(p);
    return `<div class="prow">${avatar(p.photo, p.name || p.handle)}<div class="pt"><div class="nm">${esc(p.name || p.handle)}</div><div class="hd">@${esc(p.handle)}</div>${why ? `<div class="ro">${esc(why)}</div>` : ""}</div>
      <button class="btn red sm" data-pymkadd="${esc(p.handle)}">Add</button><button class="btn ghost sm" data-pymkx="${esc(p.uid)}" aria-label="Hide ${esc(p.handle)}">✕</button></div>`; }).join("")}</div></section>`;
}
async function pymkHide(uid){
  PROFILE.pymkSkip = [...new Set([...(PROFILE.pymkSkip || []), uid])]; cacheProfile(); const b = $("#pymk"); if (b) b.innerHTML = pymkBlock();
  try { await updateDoc(doc(fdb, "users", ME.uid), { pymkSkip: arrayUnion(uid) }); } catch (_) {}
}
function familyBlock(f){
  const h = esc(crewLabel(f));
  if (f.family) return `<section class="famcard on"><div><div class="ft">Crew Family</div><div class="ro">Your logs are linked with ${h}. New shows and changes to date, bands or venue sync both ways.</div>${S.famConfirm ? leaveNote(f.uid) : ""}</div>
    <button class="btn warn" data-famleave="${esc(f.uid)}">${S.famConfirm ? "Tap again to leave" : "Leave Crew Family"}</button></section>`;
  if (f.famState === "pending" && f.famBy === ME.uid) return `<section class="famcard"><div><div class="ft">Family invite sent</div><div class="ro">Waiting for ${h} to approve.</div></div><button class="btn ghost" data-famno="${esc(f.uid)}">Cancel invite</button></section>`;
  if (f.famState === "pending") return `<section class="famcard"><div><div class="ft">${h} invited you to Crew Family</div><div class="ro">Approving links your logs: every show either of you adds lands in both. Your ratings, notes and photos stay yours.</div></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn red" data-famok="${esc(f.uid)}">Approve</button><button class="btn ghost" data-famno="${esc(f.uid)}">Not now</button></div></section>`;
  return `<section class="famcard"><div><div class="ft">Crew Family</div><div class="ro">Link logs with ${h} so shows either of you adds land in both. They'll need to approve.</div></div><button class="btn" data-famprop="${esc(f.uid)}">Invite to Crew Family</button></section>`;
}

/* ---------- Profiles ---------- */
// Top 5 bands (older profiles only have a single favBand) and a favorite venue.
const favList = x => (x ? (Array.isArray(x.favBands) && x.favBands.filter(Boolean).length ? x.favBands : x.favBand ? [x.favBand] : []) : []).filter(Boolean).slice(0, 5);
function profileTop(p, isMe, f){
  return `${p.cover ? `<div class="pcover" style="background-image:url('${esc(src(p.cover))}')" role="img" aria-label="Profile background"></div>` : ""}<div class="prof-top${p.cover ? " hascover" : ""}">${avatar(p.photo, p.name, "xl")}
    <div class="prof-id"><div class="pname">${esc(p.name || p.handle || "")}</div>
      <div class="hd">@${esc(p.handle || "")}${f && f.family ? ` <span class="chip fam">Crew Family</span>` : ""}</div>${wornRow(p.patches)}${isMe && (p.patches || []).length ? wornNote() : ""}
      ${p.bio ? `<p class="pbio">${esc(p.bio)}</p>` : isMe ? `<p class="pbio ro">Add a short bio so your crew knows what you're about.</p>` : ""}
      ${(p.favBands || []).length ? `<div class="pfav"><span class="lbl">${p.favBands.length > 1 ? `Top ${p.favBands.length} bands` : "Favorite band"}</span><ol class="top5">${p.favBands.map((b, i) => `<li><span class="num">${i + 1}</span>${esc(b)}</li>`).join("")}</ol></div>` : ""}
      ${p.favVenue ? `<div class="pfav"><span class="lbl">Favorite venue</span> <b>${esc(p.favVenue)}</b></div>` : ""}
    </div></div>
    ${isMe ? `<div class="prof-act"><button class="btn red" data-editprofile>Edit profile</button>${S.loaded && WEAR.loaded ? `<button class="btn wbtn" data-wearpick>${WEAR.patches.length ? "Change patches" : "Wear patches"}</button>` : ""}<button class="btn" data-viewpublic>View public profile</button><span class="ro">See what the public or your crew sees.</span></div>` : ""}`;
}
function showRow(s, ownerUid, label){
  if (!s) return "";
  const p = parse(s.date), lu = lineup(s), opener = ownerUid ? `data-fopen="${esc(ownerUid)}|${esc(s.id)}"` : `data-open="${esc(s.id)}"`;
  return `<button class="prow tap prow-show" ${opener}><span class="pdate"><b class="num">${p.d}</b>${MONTHS[(p.m||1)-1]} ${p.y}</span>
    <div class="pt"><div class="lbl">${esc(label)}</div><div class="nm" style="font-size:22px">${esc(headline(s) || "Show")}</div>${multiDay(s) ? `<div class="ro">${esc(dateRange(s))}</div>` : ""}<div class="ro">${esc(s.venue || "Venue unknown")}</div></div></button>`;
}
// extra.under: anything that belongs right under the tiles.
function profileBlock(p, isMe, f, extra){
  const shows = p.shows || [], done = shows.filter(countsAsShow).sort((a,b) => (b.date||"").localeCompare(a.date||""));
  const bands = counts(done.flatMap(counted)), venues = counts(done.map(s => s.venue || "")).filter(v => v.name);
  const yrs = done.map(s => parse(s.date).y).filter(Boolean);
  const rated = done.filter(s => Number(s.rating) > 0);
  const avg = rated.length ? (rated.reduce((a,s) => a + Number(s.rating), 0) / rated.length).toFixed(1) : "–";
  // Next includes tonight and a festival that's still on; the rest is over. extra.skip: already shown above.
  const next = shows.filter(s => upOrToday(s) && !s.cancelled).sort((a,b) => a.date.localeCompare(b.date))[0];
  const best = done.filter(s => Number(s.rating) >= 5)[0], skipNext = next && extra.skip && (next === extra.skip || sameShow(next, extra.skip));
  const owner = isMe ? null : p.uid;
  const tile = (l, v) => `<div class="tile"><div class="lbl">${l}</div><div class="v num">${v}</div></div>`;
  if (f && f.live === false) return `<section class="prof">${profileTop(p, isMe, f)}</section>${extra.under || ""}`; // no numbers until we know they're not private
  if (f && f.statsHidden) return `<section class="prof">${profileTop(p, isMe, f)}</section><div class="ro">${esc(crewLabel(f))} keeps their stats private.</div>${extra.under || ""}`;
  return `<section class="prof">${profileTop(p, isMe, f)}</section>
    <div class="tiles">
      ${tile("Shows", done.length)}${tile("Bands seen", bands.length)}${tile("Venues", venues.length)}
      ${isMe ? tile("Crew", friendList().length) + tile("Avg rating", avg) : extra.together === undefined ? "" : tile("Together", extra.together) + tile("Shared bands", extra.shared)}
      ${tile("Going since", yrs.length ? Math.min(...yrs) : "–")}
    </div>${extra.under || ""}
    ${bands.filter(b => b.n > 1).length ? `<section class="sect" style="margin-top:0"><h3>Most seen</h3><div class="tagrow">${bands.filter(b => b.n > 1).slice(0, 8).map(b => `<button class="tagbtn seenband" data-bandp="${esc(b.name)}">${esc(b.name)}&nbsp;<span class="num" style="opacity:.75">×${b.n}</span></button>`).join("")}</div></section>` : ""}
    ${venues[0] ? `<div class="ro">Home venue: <b style="color:var(--bone)">${esc(venues[0].name)}</b> · ${venues[0].n} show${venues[0].n > 1 ? "s" : ""}</div>` : ""}
    <div class="plist">${skipNext ? "" : showRow(next, owner, "Next show")}${showRow(done[0], owner, "Last show")}${best && best !== done[0] ? showRow(best, owner, "Latest 5-skull night") : ""}</div>`;
}

function renderMe(){
  if (!PROFILE) return;
  const tq = S.loaded ? tagInbox().length : 0;
  $("#view").innerHTML = `<div class="crew">${tq ? `<button class="fambanner" data-tagsgo><b>${tq} tag${tq > 1 ? "s" : ""} from your crew.</b> Review ${tq > 1 ? "them" : "it"} in your activity ›</button>` : ""}${profileBlock({ uid: ME.uid, name: PROFILE.name, handle: PROFILE.handle, photo: PROFILE.photoURL, cover: PROFILE.coverURL || "", bio: PROFILE.bio, favBands: favList(PROFILE), favVenue: PROFILE.favVenue || "", patches: WEAR.patches, shows: S.shows }, true, null, { under: madeMine() })}${bucketBlock()}${followBlock()}<button class="setgo" data-settings><span><b>Settings</b><span class="ro">Privacy, notifications, email, display, your data</span></span><span class="chev" aria-hidden="true">›</span></button></div>`;
  drawBucketShows(); drawFollowShows();
}
/* ---------- Bucket list: bands you want to see. New dates for them show up in Just announced and the Sunday recap. ---------- */
const bucketOf = p => (p && Array.isArray(p.bucket) ? p.bucket.filter(Boolean) : []);
/* Bands you follow by hand (from You might like or a band page): tour alerts only, no bucket list. */
const followOf = p => { if (!p || !Array.isArray(p.follow)) return []; const off = new Set(p.followOff || []), bk = new Set(bucketOf(p).map(normBand));
  return p.follow.filter(b => b && !off.has(normBand(b)) && !bk.has(normBand(b))); };
const alertsOn = () => !!(PROFILE && PROFILE.pushOn) || (typeof pushOnHere === "function" && pushOnHere());
// How new tour dates reach their phone: "now", "week" or "off" for each kind of band (functions/tourdates.js has the same defaults).
const DATE_OPTS = [["now", "Right away"], ["week", "Weekly"], ["off", "Off"]];
const dateMode = kind => { const s = (PROFILE && PROFILE.settings) || {}, v = s[{ bucket: "datesBucket", follow: "datesFollow", seen: "datesSeen" }[kind]]; return v || (s.pushAnnounce === "off" ? "off" : kind === "bucket" ? "now" : "week"); };
const emailDatesOn = () => { const s = (PROFILE && PROFILE.settings) || {}; return s.emailDates ? s.emailDates !== "off" : dateMode("bucket") === "now" && s.emailWeekly !== "off"; };
const dateWhere = kind => { const m = alertsOn() ? dateMode(kind) : kind === "bucket" && emailDatesOn() ? "mail" : "off"; return m === "mail" ? "New tour dates near you are emailed to you right away" : m === "now" ? "New tour dates near you go to your phone right away" : m === "week" ? "New tour dates near you come to your phone every Sunday" : "New tour dates near you show in Discover and your Sunday recap"; };
function followBlock(){
  const list = followOf(PROFILE); if (!list.length) return "";
  return `<section class="sect follow"><h3>Following <span class="lbl">${list.length}</span></h3>
    <div class="ro" style="margin:-4px 0 10px">Bands you want to keep an eye on without putting them on your bucket list. ${dateWhere("follow")}.</div>
    ${alertsOn() || typeof pushSupported !== "function" || !pushSupported() ? "" : `<div class="tagrow" style="margin-bottom:10px"><button class="btn sm" data-pushon>Get them on your phone too</button></div>`}
    <div class="fol-list">${list.map(b => `<div class="folrow"><button type="button" class="linkbtn folname" data-bandp="${esc(b)}">${esc(b)}</button>${trackBtns(b, "mini")}</div>`).join("")}</div><div id="folshows" data-async></div></section>`;
}
function bucketBlock(){
  const list = bucketOf(PROFILE);
  const seen = new Set(S.shows.filter(countsAsShow).flatMap(counted).map(normBand)), going = new Set(S.shows.filter(toCome).flatMap(lineup).map(normBand));
  return `<section class="sect bucket"><h3>Bucket list <span class="lbl">${list.length}</span></h3>
    <div class="ro" style="margin:-4px 0 10px">The bands you most want to see: a step up from Following. ${dateWhere("bucket")}, and they go to the top of every list.</div>
    <div class="bkadd acwrap"><input id="bk-in" data-ac="band" autocomplete="off" maxlength="60" placeholder="Ex: Gojira" aria-label="Add a bucket list band"><div class="acbox" hidden></div><button class="btn red" data-bkadd>Add</button></div>
    ${list.length ? `<div class="fol-list bklist">${list.map(b => { const k = normBand(b), st = going.has(k) ? "going" : seen.has(k) ? "seen" : "";
      return `<div class="folrow"><span class="folname"><button type="button" class="linkbtn" data-bandp="${esc(b)}">${esc(b)}</button>${st ? ` <span class="chip ${st === "going" ? "up" : ""}">${st === "going" ? "Got tickets" : "Seen"}</span>` : ""}</span>${trackBtns(b, "mini")}</div>`; }).join("")}</div>`
      : `<div class="ro">Nothing yet. Try the bands you keep missing.</div>`}
    ${list.length ? `<div id="bkshows" data-async></div>` : ""}</section>`;
}
// Every announced date on sale for your bucket list bands, not just this week's (so nothing is missed),
// but only within your Discover area (ZIP + how far you'll travel), the same reach Discover uses.
const BK = { key: "", p: null, list: [] };
// Dates on sale for a list of bands, within your Discover area. One cache per list (bucket list, Following).
async function onSaleFor(bands, C, tag){
  if (HOME_READY.p) await HOME_READY.p.catch(() => {});
  const keys = [...new Set(bands.map(normBand).filter(Boolean))], h = S.home || {}, ck = keys.join(",") + "|" + [h.lat, h.lng, h.state, h.radius].join(",");
  if (!keys.length) return [];
  if (C.key === ck && C.p) return C.p;
  C.key = ck;
  const chunks = []; for (let i = 0; i < keys.length; i += 30) chunks.push(keys.slice(i, i + 30));
  C.p = Promise.all(chunks.map(c => getDocs(query(collection(fdb, "catalog"), where("bandKeys", "array-contains-any", c), limit(500)))
      .then(snap => snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(x => inRadius({ a: x.lat, n: x.lng, y: x.city || "" })).map(catShow))
      .catch(e => { console.warn(tag, e); return []; })))
    .then(lists => { const seen = new Set();
      return lists.flat().filter(sh => sh.date >= todayISO && sh.status !== "cancelled" && !seen.has(sh.id) && seen.add(sh.id))
        .sort((a, b) => a.date.localeCompare(b.date)); });
  return C.p;
}
const bucketOnSale = () => onSaleFor(bucketOf(PROFILE), BK, "bucket");
const FS = { key: "", p: null, list: [] };
const followOnSale = () => onSaleFor(followOf(PROFILE), FS, "following");
const haveShow = sh => showsOn(S.shows, sh.date).some(s => lineup(s).some(b => lineup(sh).some(x => normBand(x) === normBand(b))));
function onSaleRows(list, attr){
  return list.map((sh, i) => { const p = parse(sh.date), sup = support(sh), mine = haveShow(sh);
    return `<div class="bandhit"><button class="prow tap prow-show" ${mine ? "" : `${attr}="${i}"`}><span class="pdate"><b class="num">${p.d}</b>${MONTHS[(p.m||1)-1]} ${p.y}</span>
      <div class="pt"><div class="nm" style="font-size:20px">${esc(headline(sh))}</div>${sup.length ? `<div class="ro">w/ ${esc(sup.join(" · "))}</div>` : ""}<div class="ro">${esc([sh.venue, sh.city].filter(Boolean).join(" — "))}</div></div></button>
      <div class="tagrow who">${mine ? `<span class="chip tog">In your log</span>` : `${ticketLink(sh.url)}<button class="chip catadd" ${attr}="${i}">+ Add to my log</button>`}</div></div>`; }).join("");
}
// Tours you already have a date for (an upcoming show in your log): matched by headliner/co-headliners,
// or by tour name. Every date of such a tour is left out of the bucket list and Just announced lists.
function myTourKeys(){
  const keys = new Set();
  for (const s of S.shows) if (isUpcoming(s) || s.date === todayISO) {
    const lu = lineup(s); if (!lu.length) continue;
    keys.add(tourGroupKey(lu, s.coHead)); keys.add("h:" + normBand(lu[0]));
    if (s.tour && normBand(s.tour).length >= 4) keys.add("t:" + normBand(s.tour));
  }
  return keys;
}
const onMyTour = (keys, lu, co, tour) => keys.has(tourGroupKey(lu, co)) || keys.has("h:" + normBand(lu[0])) || (!!tour && keys.has("t:" + normBand(tour)));
async function drawBucketShows(){
  const box = $("#bkshows"); if (!box) return;
  const K = myTourKeys(), all = await bucketOnSale(); const b2 = $("#bkshows"); if (!b2) return;
  const list = all.filter(sh => !onMyTour(K, lineup(sh), sh.coHead, sh.tour));
  BK.list = list.slice(0, 20);
  b2.innerHTML = `<h4 class="lbl" style="margin:16px 0 6px">On sale now · ${list.length} date${list.length === 1 ? "" : "s"}</h4>` +
    (list.length ? onSaleRows(BK.list, "data-bkcat") + (list.length > 20 ? `<div class="ro">and ${list.length - 20} more</div>` : "")
      : `<div class="ro">No dates on sale near you yet for these bands. You'll see them here (and in your Sunday recap) as soon as they're announced.</div>`);
}
// Following → On sale now: the same tracker as the bucket list, for the bands you follow.
async function drawFollowShows(){
  if (!$("#folshows")) return;
  const K = myTourKeys(), all = await followOnSale(); const box = $("#folshows"); if (!box) return;
  const list = all.filter(sh => !onMyTour(K, lineup(sh), sh.coHead, sh.tour));
  FS.list = list.slice(0, 20);
  box.innerHTML = list.length ? `<h4 class="lbl" style="margin:16px 0 6px">On sale now · ${list.length} date${list.length === 1 ? "" : "s"}</h4>` + onSaleRows(FS.list, "data-folcat") + (list.length > 20 ? `<div class="ro">and ${list.length - 20} more</div>` : "")
    : `<div class="ro" style="margin-top:12px">No dates on sale near you right now for the bands you follow.</div>`;
}
// A band added to the bucket list stops being "followed": the bucket list already covers its alerts.
async function saveBucket(list){
  const fk = new Set(list.map(normBand)), fol = Array.isArray(PROFILE.follow) ? PROFILE.follow : [], nf = fol.filter(b => !fk.has(normBand(b))), patch = { bucket: list };
  if (nf.length !== fol.length) patch.follow = nf;
  const p = saveLists(patch); if (S.tab === "me") renderMe();
  try { await p; } catch (e) { console.warn(e); toast("Couldn't save your bucket list. Check your connection."); }
}
function addBucket(){
  const inp = $("#bk-in"); if (!inp) return;
  const name = inp.value.trim().slice(0, 60); if (!name) return;
  const list = bucketOf(PROFILE);
  if (list.some(b => normBand(b) === normBand(name))) { toast("Already on your bucket list"); inp.value = ""; return; }
  if (list.length >= 50) { toast("Bucket list is full (50 bands)"); return; }
  saveBucket([...list, name]).then(() => { const i = $("#bk-in"); if (i) i.focus(); });
}
document.addEventListener("click", e => {
  const a = e.target.closest && e.target.closest("[data-bkadd]"); if (a) { addBucket(); return; }
  const c = e.target.closest && e.target.closest("[data-bkcat]"); if (c) { const sh = BK.list[Number(c.dataset.bkcat)]; if (sh) openSheetFrom(sh); return; }
  const fc = e.target.closest && e.target.closest("[data-folcat]"); if (fc) { const sh = FS.list[Number(fc.dataset.folcat)]; if (sh) openSheetFrom(sh); return; }
  const d = e.target.closest && e.target.closest("[data-bkdel]"); if (d) { const old = bucketOf(PROFILE).slice(), l = old.slice(), [gone] = l.splice(Number(d.dataset.bkdel), 1); saveBucket(l); toastUndo(`${gone} off your bucket list`, () => saveBucket(putBack(bucketOf(PROFILE), old, normBand(gone)))); }
});
document.addEventListener("keydown", e => { if (e.key !== "Enter") return; if (e.target.dataset && e.target.dataset.fin) { e.preventDefault(); postComment2(e.target.dataset.fin, e.target); } else if (e.target.id === "cin") { e.preventDefault(); postComment(); } });
document.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.id === "bk-in") { const box = e.target.parentElement.querySelector(".acbox"); if (box) box.hidden = true; e.preventDefault(); addBucket(); } });
const selectRow = (key, label, help, opts, val) => `<label class="setrow"><span class="st"><b>${esc(label)}</b>${help ? `<span class="ro">${esc(help)}</span>` : ""}</span>
  <select data-setting="${key}" aria-label="${esc(label)}">${opts.map(([v, l]) => `<option value="${v}" ${val === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
// Text size: the usual phone pattern, a row of A's from small to big with the percentage, and a live preview.
const TEXT_SIZES = ["0.8", "0.9", "1", "1.1", "1.2", "1.3", "1.4"];
const textSizeRow = val => { const cur = TEXT_SIZES.includes(String(val)) ? String(val) : "1";
  return `<div class="setrow tsrow"><span class="st"><b>Text size</b><span class="ro">Scales text and buttons across Pit Log. Saved to your account, so it follows you to your other devices.</span></span>
    <div class="tsseg" role="radiogroup" aria-label="Text size">${TEXT_SIZES.map((v, i) => `<button type="button" role="radio" aria-checked="${v === cur}" data-textsize="${v}" aria-label="${Math.round(v * 100)}%${v === "1" ? ", standard" : ""}"><span class="tsa" style="font-size:${13 + i * 2}px">A</span><span class="tsp">${Math.round(v * 100)}%</span></button>`).join("")}</div>
    <div class="tsprev ro">Preview: <b class="bone">Polaris</b> w/ Thornhill · Union Transfer · Dec 20</div></div>`; };
document.addEventListener("click", e => { const b = e.target.closest && e.target.closest("[data-textsize]"); if (!b) return; saveSetting("textSize", b.dataset.textsize).then(() => rerenderSettingsish()); });
// Settings live on their own screen: a short menu, and one section at a time.
const SET_SECS = [["privacy", "Privacy", "Who sees each part of your log"], ["push", "Phone notifications", "Tour dates, tags, comments and more"], ["notify", "Email", "Daily digest and Sunday recap"],
  ["display", "Display", "Text size, default views, area, currency, hidden suggestions"], ["crewnames", "Crew names in your log", "Match names you've typed to your crew"], ["names", "Band and venue names", "Merge duplicates and fix spellings"], ["linked", "Linked sites", "MerchBabes"], ["data", "Your data", "Download, import, delete account"], ["help", "Help and legal", "Support, privacy policy, terms"]];
// Bands hidden from You might like (✕), with a way to bring each one back.
function hiddenLikes(){
  const list = (PROFILE.likeNo || []).filter(Boolean); if (!list.length) return "";
  return `<div class="setrow likehid"><span class="st"><b>Hidden suggestions</b><span class="ro">Bands you told You might like to stop suggesting. Bring one back and it can be suggested again.</span>
    <span class="tagrow">${list.slice().reverse().map(b => `<span class="chip">${esc(b)}<button class="bkx" data-likeun="${esc(b)}" aria-label="Suggest ${esc(b)} again">↺</button></span>`).join("")}</span></span></div>`;
}
document.addEventListener("click", async e => {
  const b = e.target.closest && e.target.closest("[data-likeun]"); if (!b) return;
  const name = b.dataset.likeun, list = (PROFILE.likeNo || []).filter(x => normBand(x) !== normBand(name));
  PROFILE.likeNo = list; cacheProfile(); rerenderSettingsish(); toast(`${name} can be suggested again`);
  try { await updateDoc(doc(fdb, "users", ME.uid), { likeNo: list }); } catch (err) { handleWriteErr(err); }
});
function settingsBody(id){
  const set = MY();
  if (id === "privacy") return `<div class="ro" style="margin:4px 0 10px">Choose who sees each part of your log. Family only means people you've linked with Crew Family. Public means anyone signed in to Pit Log.</div>
      ${PRIVACY.map(([k, l, h]) => selectRow(k, l, h, LEVELS, set[k])).join("")}
      ${selectRow("suggestMe", "Suggest me to others", "Show you under People you may know for friends of your crew and people who logged the same show.", [["on", "On"], ["off", "Off"]], set.suggestMe || "on")}
      <h3 class="mh" style="margin-top:18px">Tour posters</h3>
      ${selectRow("posterCredit", "Show my username on posters I share", "When your poster is offered to people outside your crew who logged the same tour, they see your @username and can open your profile. Off: it says someone who was there shared it. Your crew always sees who shared it. Posters are only offered outside your crew when your Tour poster setting above is Public.", [["hide", "Off"], ["show", "On"]], set.posterCredit || "hide")}
      ${selectRow("posterOffersFrom", "Poster offers for my shows", "Who can offer you a tour poster for a show of yours that doesn't have one.", [["anyone", "Anyone who went"], ["crew", "Only my crew"]], set.posterOffersFrom || "anyone")}
      <h3 class="mh" style="margin-top:18px">Blocked people</h3><div id="blklist" data-async></div>`;
  if (id === "push") return pushBlock() + [
      `<h3 class="mh" style="margin-top:18px">New tour dates near you</h3><div class="ro" style="margin:0 0 6px">Right away means soon after Ticketmaster lists the show, between 8 AM and 10 PM. Weekly is one alert on Sunday, around 10 AM.</div>`,
      selectRow("datesBucket", "Bucket list", "", DATE_OPTS, dateMode("bucket")),
      selectRow("datesFollow", "Bands you follow", "", DATE_OPTS, dateMode("follow")),
      selectRow("datesSeen", "Bands you've seen", "", DATE_OPTS, dateMode("seen")),
      `<h3 class="mh" style="margin-top:18px">Everything else</h3>`,
      selectRow("pushRequests", "Crew requests", "Crew requests and Crew Family invites.", [["on", "On"], ["off", "Off"]], set.pushRequests),
      selectRow("pushTags", "Tags", "When someone tags you on a show.", [["on", "On"], ["off", "Off"]], set.pushTags),
      selectRow("pushComments", "Comments", "Comments on your shows, and replies where you've commented.", [["on", "On"], ["off", "Off"]], set.pushComments),
      selectRow("pushLikes", "🤘 on your shows", "Each time someone throws you the horns.", [["on", "On"], ["off", "Off"]], set.pushLikes),
      selectRow("pushReminders", "Show day", "Around noon on the day of a show you're going to.", [["on", "On"], ["off", "Off"]], set.pushReminders),
      selectRow("pushAfter", "Day after a show", "Around 11 AM, to rate it and add photos while it's fresh.", [["on", "On"], ["off", "Off"]], set.pushAfter),
      selectRow("pushCancelled", "Cancelled shows", "When a show in your log is cancelled, postponed or moved to a new date.", [["on", "On"], ["off", "Off"]], set.pushCancelled),
      selectRow("pushTickets", "Extra tickets", "When someone in your crew has a spare, or wants yours.", [["on", "On"], ["off", "Off"]], set.pushTickets),
      selectRow("pushChat", "Show chats", "New messages, once per burst. You can also mute one chat.", [["on", "On"], ["off", "Off"]], set.pushChat),
      selectRow("pushOnsale", "Tickets on sale", "About an hour before tickets go on sale for tours you marked Interested.", [["on", "On"], ["off", "Off"]], set.pushOnsale),
      selectRow("pushNews", "News from Pit Log", "Rare: big new features or planned downtime.", [["on", "On"], ["off", "Off"]], set.pushNews),
      selectRow("pushPosters", "Tour posters", "When someone in your crew adds a poster for a tour you logged without one.", [["on", "On"], ["off", "Off"]], set.pushPosters),
      selectRow("pushPlans", "Who's in?", "When your crew asks who's going to a show, and when people answer yours.", [["on", "On"], ["off", "Off"]], set.pushPlans),
      selectRow("pushMemories", "On this day", "Around 9 AM when you saw a show on this date in an earlier year.", [["on", "On"], ["off", "Off"]], set.pushMemories)].join("");
  if (id === "notify") return `<div class="ro" style="margin:4px 0 10px">Emails come from alerts@thepitlog.com and go to ${esc((ME && ME.email) || "the address you sign in with")}.</div>` + [
      selectRow("emailDigest", "Daily digest", "One email around 6 PM, only on days something happened: crew requests, tags, shows your crew adds, and show reminders. Weekly sends it Sundays instead.", [["daily", "Daily"], ["weekly", "Weekly"], ["off", "Off"]], set.emailDigest),
      selectRow("emailRequests", "Include crew requests", "Crew requests, accepts and Crew Family invites, in the digest.", [["on", "Include"], ["off", "Leave out"]], set.emailRequests),
      selectRow("emailTags", "Include tags", "When someone tags you on a show, in the digest.", [["on", "Include"], ["off", "Leave out"]], set.emailTags),
      selectRow("emailReminders", "Include show reminders", "7 days and 1 day before a show, the evening after to rate it, and right away if a show is cancelled.", [["on", "Include"], ["off", "Leave out"]], set.emailReminders),
      selectRow("emailNews", "News from Pit Log", "The occasional email about big new features. Rare.", [["on", "Email me"], ["off", "Off"]], set.emailNews),
      selectRow("emailDates", "Bucket list tour dates", "Right away, when a bucket list band lists a date near you. Only if you don't have phone alerts on; otherwise it goes to your phone.", [["on", "Email me"], ["off", "Off"]], emailDatesOn() ? "on" : "off"),
      selectRow("emailWeekly", "Weekly recap", "Sunday mornings: open crew requests, your upcoming shows, crew going too, and new tour announcements for your bucket list, bands you follow and bands you've seen.", [["on", "Email me"], ["off", "Off"]], set.emailWeekly)].join("");
  if (id === "display") return [
      textSizeRow(set.textSize),
      selectRow("defaultView", "Shows opens to", "", [["list", "List"], ["cal", "Calendar"]], set.defaultView),
      selectRow("defaultSort", "Default sort", "", Object.entries(SORTS), set.defaultSort),
      selectRow("crewDefault", "Crew shows mixed in", "Starting state of the Crew toggle.", [["off", "Off"], ["on", "On"]], set.crewDefault),
      selectRow("weekStart", "Week starts on", "", [["sun", "Sunday"], ["mon", "Monday"]], set.weekStart),
      selectRow("currency", "Currency", "", [["$", "$ Dollar"], ["€", "€ Euro"], ["£", "£ Pound"]], set.currency),
      selectRow("distance", "Distance", "", [["mi", "Miles"], ["km", "Kilometers"]], set.distance)].join("")
      + `<div class="setrow"><span class="st"><b>Discover area</b><span class="ro">${S.home ? esc(S.home.zip ? `${S.home.place || S.home.zip}, ${S.home.state} · within ${radiusLabel(S.home.radius)}` : `${S.home.state}`) : "Not set. Discover shows every state we cover."}</span></span><button class="btn sm" data-homearea2>${S.home ? "Change" : "Set"}</button></div>`
      + hiddenLikes()
      + `<div class="ro" style="margin-top:12px">How your name shows outside your crew is under <button class="linkbtn" data-editprofile>Edit profile</button>.</div>`;
  if (id === "data") return `<div class="ro" style="margin:4px 0 10px">Download a backup of every show you've logged.</div>
      <div class="tagrow"><button class="btn" data-backup>Download my data</button><button class="btn" data-csv>Download as a spreadsheet (CSV)</button></div>
      <div class="ro" style="margin-top:6px">The spreadsheet opens in Excel, Numbers or Google Sheets: one row per show.</div>
      <div class="ro" style="margin:16px 0 8px" id="calfeed"><b class="bone">Live calendar.</b> Your shows in Google Calendar, Apple Calendar or Outlook, updated by itself when you add or change a show. The link is private: anyone who has it can see your show dates.</div>
      <div id="calbox"><button class="btn" data-calget>Get my calendar link</button></div>
      <div class="ro" style="margin:16px 0 8px"><b class="bone">Import a file.</b> A Pit Log backup, or a ticket-cost file. A cost file only fills in ticket totals on shows you've already logged.</div>
      <label class="btn" style="text-align:center">Import Pit Log file<input class="vh" type="file" id="importFile" accept=".json,application/json"></label>
      <div class="ro" style="margin:16px 0 8px"><b class="bone">Import from setlist.fm.</b> Already log shows there? Bring your whole attended history over, setlists included. Shows you already have are skipped.${FEAT.setlist ? "" : ` <b>Coming soon:</b> we're finishing the setlist.fm connection.`}</div>
      <div class="bkadd"><input id="slUser" placeholder="Your setlist.fm username" autocapitalize="none" spellcheck="false" aria-label="setlist.fm username"><button class="btn red" data-slimport>Import</button></div>
      <div class="ro" id="slImportMsg"></div>
      <div class="ro" style="margin:18px 0 8px"><b class="bone">Delete my account.</b> Permanently removes your profile, shows, photos and crew links. Shows you shared with Crew Family stay in their log.</div>
      <button class="btn warn" data-delacct>Delete my account</button>`;
  if (id === "names") return namesBody();
  if (id === "crewnames") return crewNamesBody();
  if (id === "linked") { setTimeout(loadMbStatus, 0); return `<div class="ro" style="margin:4px 0 10px"><b class="bone">MerchBabes</b> is a fan-to-fan concert merch board. Link it and your show listings (date, bands, venue, city) stay in step on both sites, so fans and heroes heading to the same shows can find you there. Your crew, notes, photos, ratings and "maybe" shows never leave Pit Log.</div><div id="mbBox"><div class="ro">Checking…</div></div>`; }
  if (id === "help") return `<div class="support"><b>Need a hand?</b> Questions, bugs, ideas, or a show that won't save: email <a href="mailto:support@thepitlog.com?subject=Pit%20Log%20help%20(%40${encodeURIComponent(PROFILE.handle || "")})">support@thepitlog.com</a>. A real person reads every one.</div>
      <div class="setlinks"><button class="btn" data-whatsnew2>What's new in Pit Log</button><a class="btn" href="version-history.html">Full version history</a><a class="btn" href="privacy.html">Privacy policy</a><a class="btn" href="terms.html">Terms</a><a class="btn" href="rules.html">Community rules</a></div>`;
  return "";
}
function renderSettings(){
  if (!PROFILE) return;
  const sec = SET_SECS.find(x => x[0] === S.setSec);
  if (sec) { $("#view").innerHTML = `<div class="crew setscreen">${sec[0] === "privacy" && S.setFrom === "preview" ? `<button class="backlink" data-pvback>‹ Preview</button>` : `<button class="backlink" data-setsec="">‹ Settings</button>`}<section class="sect settings"><h2 class="seth">${esc(sec[1])}</h2>${settingsBody(sec[0])}</section></div>`; if (sec[0] === "privacy") drawBlocked(); return; }
  $("#view").innerHTML = `<div class="crew setscreen"><button class="backlink" data-myprofile2>‹ Profile</button><section class="sect settings"><h2 class="seth">Settings</h2>
    <div class="setmenu">${SET_SECS.map(([id, t, sub]) => `<button class="setmi" data-setsec="${id}"><span><b>${esc(t)}</b><span class="ro">${esc(sub)}</span></span><span class="chev" aria-hidden="true">›</span></button>`).join("")}</div>
    ${FEAT.admin ? `<button class="setmi" data-admin><span><b>Admin${admPulseCount() ? ` <span class="badge-n">${admPulseCount()}</span>` : ""}</b><span class="ro">People, content, setlists, traffic, reports. Only you can see this</span></span><span class="chev" aria-hidden="true">›</span></button>` : ""}
    <button class="btn warn setout" data-signout2>Sign out</button></section></div>`;
}
/* ---------- Band and venue name clean-up ----------
   Finds names in your log that are probably the same thing spelled differently ("The Acacia Strain" /
   "Acacia Strain", "TLA" / "TLA (Theatre of Living Arts)", one-letter typos) and merges them across every
   show: lineup, best band, band ratings, setlists and photo tags, or the venue. Undo puts it all back. */
function lev(a, b){ if (a === b) return 0; if (Math.abs(a.length - b.length) > 2) return 9; let p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const c = [i]; for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; } return p[b.length]; }
function nameCounts(kind){ const m = new Map(); for (const x of S.shows) for (const n of (kind === "band" ? lineup(x) : [x.venue]).filter(Boolean)) m.set(n, (m.get(n) || 0) + 1); return m; }
function nameGroups(kind){
  const counts = nameCounts(kind), names = [...counts.keys()], key = kind === "band" ? normBand : venueKey;
  const parent = new Map(names.map(n => [n, n])), find = n => { while (parent.get(n) !== n) n = parent.get(n); return n; }, join = (a, b) => parent.set(find(a), find(b));
  const ks = names.map(n => [n, key(n)]);
  for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) {
    const [a, ka] = ks[i], [b, kb] = ks[j]; if (!ka || !kb) continue;
    const same = ka === kb || (ka.length >= 6 && kb.length >= 6 && lev(ka, kb) <= (Math.min(ka.length, kb.length) >= 10 ? 2 : 1))
      || (kind === "venue" && Math.min(ka.length, kb.length) >= 5 && (ka.startsWith(kb) || kb.startsWith(ka)));
    if (same) join(a, b);
  }
  const by = new Map(); for (const n of names) { const r = find(n); (by.get(r) || by.set(r, []).get(r)).push(n); }
  const skip = new Set((PROFILE && PROFILE.mergeSkip) || []);
  return [...by.values()].filter(g => g.length > 1).map(g => g.sort((a, b) => counts.get(b) - counts.get(a) || b.length - a.length))
    .filter(g => !skip.has(kind + ":" + [...g].sort().join("|"))).map(g => ({ names: g, counts: g.map(n => counts.get(n)) }));
}
let NAMEG = { band: [], venue: [] };
function namesBody(){
  NAMEG = { band: nameGroups("band"), venue: nameGroups("venue") };
  const grp = (kind, g, gi) => `<div class="mgroup"><div class="ro">Pick the name to keep:</div>${g.names.map((n, i) => `<label class="mopt"><input type="radio" name="mg-${kind}-${gi}" value="${i}" ${i === 0 ? "checked" : ""}> <span>${esc(n)}</span> <span class="ro">${g.counts[i]} show${g.counts[i] > 1 ? "s" : ""}</span></label>`).join("")}
    <div class="tagrow"><button class="btn red sm" data-mg="${kind}|${gi}">Merge</button><button class="btn ghost sm" data-mgskip="${kind}|${gi}">Not the same</button></div></div>`;
  const list = (kind, label) => `<h3 class="mh">${label}</h3>${NAMEG[kind].length ? NAMEG[kind].map((g, gi) => grp(kind, g, gi)).join("") : `<div class="ro">No look-alike ${kind} names found.</div>`}`;
  const all = kind => [...nameCounts(kind).keys()].sort((a, b) => a.localeCompare(b));
  return `<div class="ro" style="margin:4px 0 10px">Names that look like the same ${"band or venue"} spelled differently. Merging updates every show that uses them, including ratings, best band, setlists and photo tags.</div>
    ${list("band", "Bands")}${list("venue", "Venues")}
    <h3 class="mh">Rename one yourself</h3>
    <div class="renrow"><select id="rnKind" aria-label="Band or venue"><option value="band">Band</option><option value="venue">Venue</option></select>
      <input id="rnFrom" list="rnFromList" placeholder="Name in your log" aria-label="Current name"><datalist id="rnFromList">${[...all("band"), ...all("venue")].map(n => `<option value="${esc(n)}">`).join("")}</datalist>
      <input id="rnTo" placeholder="Change it to" aria-label="New name"><button class="btn red" data-rename>Rename</button></div>`;
}
async function renameNames(kind, from, to){
  const fromSet = new Set(from.filter(n => n && n !== to)); if (!fromSet.size || !to) return 0;
  const fix = n => fromSet.has(n) ? to : n, undo = [], b = writeBatch(fdb); let n = 0;
  for (const x of S.shows) {
    const patch = {};
    if (kind === "venue") { if (fromSet.has(x.venue)) patch.venue = to; }
    else {
      const lu = lineup(x); if (!lu.some(b => fromSet.has(b)) && !fromSet.has(x.best) && !Object.keys(x.bandRatings || {}).some(k => fromSet.has(k))) continue;
      patch.lineup = [...new Set(lu.map(fix))];
      if (fromSet.has(x.best)) patch.best = to;
      if (x.bandRatings && Object.keys(x.bandRatings).some(k => fromSet.has(k))) { const r = {}; for (const [k, v] of Object.entries(x.bandRatings)) r[fix(k)] = Math.max(Number(r[fix(k)]) || 0, Number(v) || 0); patch.bandRatings = r; }
      if (x.songs && Object.keys(x.songs).some(k => fromSet.has(k))) { const r = {}; for (const [k, v] of Object.entries(x.songs)) r[fix(k)] = [...(r[fix(k)] || []), ...(Array.isArray(v) ? v : [])]; patch.songs = r; }
      for (const kd of ["photos", "merch"]) if (items(x, kd).some(m => (m.bands || []).some(b => fromSet.has(b)))) patch[kd] = items(x, kd).map(m => ({ ...m, bands: [...new Set((m.bands || []).map(fix))] }));
    }
    if (!Object.keys(patch).length) continue;
    undo.push([x.id, Object.fromEntries(Object.keys(patch).map(k => [k, x[k] === undefined ? null : JSON.parse(JSON.stringify(x[k]))]))]);
    b.update(myShow(x.id), patch); n++;
    if (n >= 450) break;
  }
  // Band lists on your profile (bucket list, follows, hidden suggestions, favourites) get the new name too.
  let lists = null;
  if (kind !== "venue") { const fixL = a => Array.isArray(a) ? [...new Map(a.filter(Boolean).map(x => [normBand(fix(x)), fix(x)])).values()] : a;
    const keysFrom = new Set([...fromSet].map(normBand)), toK = normBand(to);
    const offFix = a => Array.isArray(a) ? [...new Set(a.map(k => keysFrom.has(k) ? toK : k))] : a;
    const before = { bucket: PROFILE.bucket, follow: PROFILE.follow, likeNo: PROFILE.likeNo, favBands: PROFILE.favBands, followOff: PROFILE.followOff };
    const after = { bucket: fixL(PROFILE.bucket), follow: fixL(PROFILE.follow), likeNo: fixL(PROFILE.likeNo), favBands: fixL(PROFILE.favBands), followOff: offFix(PROFILE.followOff) };
    const changed = Object.fromEntries(Object.entries(after).filter(([k, v]) => v !== undefined && JSON.stringify(v) !== JSON.stringify(before[k])));
    if (Object.keys(changed).length) { lists = { old: Object.fromEntries(Object.keys(changed).map(k => [k, before[k] === undefined ? [] : before[k]])), now: changed };
      try { await updateDoc(doc(fdb, "users", ME.uid), changed); Object.assign(PROFILE, changed); cacheProfile(); } catch (e) { handleWriteErr(e); lists = null; } } }
  if (!n) { if (lists) toast(`${[...fromSet].join(", ")} → ${to} on your lists`); return lists ? 1 : 0; }
  try { await b.commit(); } catch (e) { handleWriteErr(e); return 0; }
  toastUndo(`${[...fromSet].join(", ")} → ${to} on ${n} show${n > 1 ? "s" : ""}${lists ? " and your lists" : ""}`, async () => { const u = writeBatch(fdb); for (const [id, old] of undo) u.update(myShow(id), old); await u.commit(); if (lists) { await updateDoc(doc(fdb, "users", ME.uid), lists.old); Object.assign(PROFILE, lists.old); cacheProfile(); } toast("Names put back"); if (S.tab === "settings") renderSettings(); });
  if (S.tab === "settings") renderSettings();
  return n;
}
async function mergeSkip(kind, g){
  const sig = kind + ":" + [...g.names].sort().join("|");
  PROFILE.mergeSkip = [...new Set([...(PROFILE.mergeSkip || []), sig])]; cacheProfile(); renderSettings();
  try { await updateDoc(doc(fdb, "users", ME.uid), { mergeSkip: arrayUnion(sig) }); } catch (_) {}
}
function namesClick(t){
  if (t.dataset.mg) { const [kind, gi] = t.dataset.mg.split("|"), g = NAMEG[kind][Number(gi)]; if (!g) return true;
    const pick = Number((document.querySelector(`input[name="mg-${kind}-${gi}"]:checked`) || {}).value || 0); renameNames(kind, g.names, g.names[pick]); return true; }
  if (t.dataset.mgskip) { const [kind, gi] = t.dataset.mgskip.split("|"), g = NAMEG[kind][Number(gi)]; if (g) mergeSkip(kind, g); return true; }
  if (t.hasAttribute("data-rename")) { const kind = $("#rnKind").value, from = $("#rnFrom").value.trim(), to = $("#rnTo").value.trim();
    const have = nameCounts(kind); if (!have.has(from)) { toast(`No ${kind} called "${from}" in your log`); return true; } if (!to) { toast("Type the new name"); return true; }
    renameNames(kind, [from], to); return true; }
  return false;
}
/* ---------- Site traffic (owner only; the server checks) ---------- */
async function renderTraffic(){
  $("#view").innerHTML = `<div class="crew setscreen"><button class="backlink" data-admin>‹ Admin</button><section class="sect"><h2 class="seth">Site traffic</h2><div class="ro">Loading…</div></section></div>`;
  let r; try { r = await callAccount("traffic"); } catch (e) { if (S.tab === "traffic") $("#view .ro").textContent = "Couldn't load traffic: " + (e.message || e); return; }
  if (S.tab !== "traffic") return;
  const D = r.days || [], sum = (k, n) => D.slice(-n).reduce((a, d) => a + (d[k] || 0), 0), max = Math.max(1, ...D.map(d => d.people || d.uniques));
  const tot = key => { const m = {}; for (const d of D) for (const [k, v] of Object.entries(d[key] || {})) m[k] = (m[k] || 0) + v; return Object.entries(m).sort((a, b) => b[1] - a[1]); };
  const tile = (l, v) => `<div class="tile"><div class="lbl">${l}</div><div class="v num">${v}</div></div>`;
  const U = r.unique || {}, ptile = (l, x) => `<div class="tile"><div class="lbl">${l}</div><div class="v num">${x ? x.all : 0}</div><div class="ro" style="font-size:12px">${x ? `${x.signedIn} signed in · ${x.guests} signed out` : ""}</div></div>`;
  const list = (rows, fmt) => rows.length ? `<div class="rank">${rows.slice(0, 10).map(([k, v]) => `<div class="row"><span class="n">${esc(fmt ? fmt(k) : k)}</span><span class="num lbl" style="color:var(--bone)">${v}</span><div class="track"><i style="width:${(v / rows[0][1] * 100).toFixed(1)}%"></i></div></div>`).join("")}</div>` : `<div class="ro">Nothing yet.</div>`;
  $("#view").innerHTML = `<div class="crew setscreen traffic"><button class="backlink" data-admin>‹ Admin</button><section class="sect"><h2 class="seth">Site traffic</h2>
    <div class="ro">Unique people: each account counts once across all its phones and browsers, and each signed-out browser counts once. ${U.since ? `Counted since ${esc(fmtDate(U.since))}.` : "Counting starts with the next visit."} Days are Eastern time.</div>
    <div class="stats" style="margin-top:10px"><div class="tiles">${ptile("People today", U.d1)}${ptile("People · 7 days", U.d7)}${ptile("People · 30 days", U.d30)}${tile("Sign-ups · 30 days", sum("signups", 30))}${tile("Screen views · 7 days", sum("views", 7))}${tile("App opens · 7 days", sum("opens", 7))}${r.users != null ? tile("Accounts", r.users) : ""}${r.shows != null ? tile("Shows logged", r.shows) : ""}</div>
    <section><h2>People per day</h2><div class="bars tbars">${D.map(d => { const n = d.people || d.uniques; return `<div class="bar" title="${esc(d.day)}: ${n}">${n ? `<span>${n}</span>` : ""}<i style="height:${n / max * 100}%"></i></div>`; }).join("")}</div>
      <div class="barx tbx"><span>${esc(fmtDate(D[0] && D[0].day))}</span><span>Today</span></div></section>
    <div class="two"><section><h2>Screens · 30 days</h2>${list(tot("screens"))}</section><section><h2>Came from · 30 days</h2>${list(tot("refs"), k => k.replace(/_/g, "."))}</section></div>
    <section><h2>Devices · 30 days</h2>${list(tot("dev"), k => ({ phone: "Phone", desktop: "Desktop", app: "Opened as installed app" })[k] || k)}</section>
    <section><h2>By day</h2><div class="ttable"><div class="tr th"><span>Day</span><span>People</span><span>Signed in</span><span>Opens</span><span>Views</span><span>Sign-ups</span></div>${D.slice().reverse().filter(d => d.opens || d.signups || d.views).map(d => `<div class="tr"><span>${esc(shortDate(d.day))}</span><span>${d.people || d.uniques}</span><span>${d.uniquesIn}</span><span>${d.opens}</span><span>${d.views}</span><span>${d.signups}</span></div>`).join("") || `<div class="ro">No visits counted yet.</div>`}</div></section></div></section></div>`;
}
const rerenderSettingsish = () => { if (S.tab === "me") renderMe(); else if (S.tab === "settings") renderSettings(); else if (S.tab === "inbox") renderInbox(); };
// Settings that change what's on your public profile.
const PUBLIC_KEYS = new Set(["publicShows", "upcoming", "searchable", "posterCredit", ...Object.keys(PUBLIC_FIELDS)]);
async function saveSetting(key, val){
  PROFILE.settings = { ...(PROFILE.settings || {}), [key]: val }; cacheProfile();
  if (key === "textSize") applyTextSize(val);
  if (key === "defaultView") { S.showView = val; try { localStorage.setItem("pitlog.showView", val); } catch (_) {} }
  if (key === "defaultSort") { S.sort = val; try { localStorage.setItem("pitlog.sort", val); } catch (_) {} }
  if (key === "crewDefault") { S.crewOn = val === "on"; try { localStorage.setItem("pitlog.crewOn", S.crewOn ? "1" : "0"); } catch (_) {} }
  try { await updateDoc(doc(fdb, "users", ME.uid), { ["settings." + key]: val }); toast("Saved"); PUBLIC_KEYS.has(key) ? schedulePublish(true, 0) : schedulePublish(); }
  catch (e) { handleWriteErr(e); }
}
async function importSetlistFm(){
  if (FEAT.setlist === false) { toast("setlist.fm import is coming soon", 3000); return; }
  const user = ($("#slUser")?.value || "").trim(), msg = $("#slImportMsg"); if (!user) { msg.textContent = "Type your setlist.fm username first."; return; }
  msg.textContent = "Reading your setlist.fm history… (big histories take a minute)";
  let res; try { res = await callAccount("setlistImport", { username: user }); }
  catch (e) { msg.textContent = /connected/.test(e.message) ? "setlist.fm import isn't switched on yet." : e.message; return; }
  const have = sh => S.shows.some(s => s.date === sh.date && lineup(s).some(b => sh.bands.some(x => normBand(x) === normBand(b))));
  const fresh = (res.shows || []).filter(sh => sh.date && sh.bands.length && !have(sh));
  if (!fresh.length) { msg.textContent = `Nothing new: all ${res.shows.length} shows are already in your log.`; return; }
  msg.textContent = `Adding ${fresh.length} shows…`;
  for (let i = 0; i < fresh.length; i += 400) {
    const bt = writeBatch(fdb);
    for (const sh of fresh.slice(i, i + 400)) bt.set(doc(myShows()), { addedAt: Date.now(), date: sh.date, lineup: sh.bands, venue: sh.venue, city: sh.city, tour: sh.tour || "", songs: sh.songs || {}, wentWith: [], photos: [], merch: [], rating: 0, pit: 0, source: "setlist.fm" });
    try { await bt.commit(); } catch (e) { handleWriteErr(e); return; }
  }
  msg.textContent = `Added ${fresh.length} show${fresh.length > 1 ? "s" : ""} from setlist.fm. ${res.shows.length - fresh.length} were already in your log.`;
}
function deleteAccountFlow(){
  $("#modalRoot").innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Delete account"><div class="mbox">
    <h3>Delete your account?</h3><div class="ro">This permanently deletes your profile, every show, your photos, posters and merch pics, your username and your crew links. It can't be undone. Download your data first if you might want it.</div>
    <label class="field"><span class="lbl">Type DELETE to confirm</span><input id="delconf" autocapitalize="characters" autocomplete="off"></label>
    <div class="mbtns"><button class="btn ghost" data-mclose>Keep my account</button><button class="btn warn" data-delgo disabled>Delete forever</button></div><div class="ro" id="delmsg"></div></div></div>`;
  const root = $("#modalRoot"), inp = $("#delconf"), go = root.querySelector("[data-delgo]");
  inp.addEventListener("input", () => { go.disabled = inp.value.trim() !== "DELETE"; });
  root.onclick = async e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.hasAttribute("data-mclose")) { root.innerHTML = ""; root.onclick = null; }
    if (b.hasAttribute("data-delgo")) { b.disabled = true; $("#delmsg").textContent = "Deleting…";
      try { await callAccount("delete", { confirm: "DELETE" }); try { localStorage.removeItem(profKey(ME.uid)); } catch (_) {} root.innerHTML = ""; root.onclick = null; await signOut(auth).catch(() => {}); $("#signinMsg").textContent = "Your account and everything in it has been deleted."; }
      catch (err) { $("#delmsg").textContent = "Couldn't delete right now: " + err.message + ". Email support@thepitlog.com and we'll do it for you."; b.disabled = false; } }
  };
}
function downloadBackup(){
  const shows = S.shows.map(x => { const o = { ...x }; delete o._f; return o; });
  const lists = { bucket: bucketOf(PROFILE), follow: PROFILE.follow || [], followOff: PROFILE.followOff || [], likeNo: PROFILE.likeNo || [], top5: TOP5.mine }; // band lists and top 5 picks come along too
  const blob = new Blob([JSON.stringify({ app: "pitlog", exportedAt: new Date().toISOString(), owner: PROFILE.handle, shows, lists }, null, 1)], { type: "application/json" });
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = `pit-log-backup-${todayISO}.json`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  toast(`Backup ready · ${shows.length} shows`);
}

let PEDIT = null;
function editProfile(){
  PEDIT = { tagShow: PROFILE.tagShow || "name", name: PROFILE.name || "", handle: PROFILE.handle || "", bio: PROFILE.bio || "", favBands: [...favList(PROFILE), "", "", "", "", ""].slice(0, 5), favVenue: PROFILE.favVenue || "", photoURL: PROFILE.photoURL || "", photoPath: PROFILE.photoPath || "", coverURL: PROFILE.coverURL || "", coverPath: PROFILE.coverPath || "", busy: false };
  PEDIT.was = editPatch(PEDIT); PEDIT.spare = SPARE;
  drawEdit();
}
function drawEdit(){
  const root = $("#modalRoot"), e = PEDIT, g = ME.photoURL || "";
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Edit profile"><div class="mbox">
    <h3>Edit profile</h3>
    <div class="avedit">${avatar(e.photoURL, e.name, "xl")}
      <div class="avbtns">
        <label class="btn">${e.busy ? "Uploading…" : "Change photo"}<input class="vh" type="file" id="avatarFile" accept="image/*,.heic,.heif" ${e.busy ? "disabled" : ""}></label>
        ${g && e.photoURL !== g ? `<button class="btn ghost" data-avgoogle>Use Google photo</button>` : ""}
        ${e.photoURL && (e.avSrc || e.photoPath) ? `<button class="btn ghost" data-avadjust>Reposition</button>` : ""}
        ${e.photoURL ? `<button class="btn ghost" data-avnone>Use my initial</button>` : ""}
      </div></div>
    <div class="field"><span class="lbl">Background picture</span>
      <div class="coveredit${e.coverURL ? "" : " empty"}" ${e.coverURL ? `style="background-image:url('${esc(e.coverURL)}')"` : ""}>${e.coverURL ? "" : `<span class="ro">A wide photo behind your name: a crowd shot, a stage, a favorite poster.</span>`}</div>
      <div class="avbtns"><label class="btn">${e.coverBusy ? "Uploading…" : e.coverURL ? "Change background" : "Add background"}<input class="vh" type="file" id="coverFile" accept="image/*,.heic,.heif" ${e.coverBusy ? "disabled" : ""}></label>${e.coverURL ? `<button class="btn ghost" data-coveradjust>Reposition</button><button class="btn ghost" data-covernone>Remove</button>` : ""}</div></div>
    <label class="field"><span class="lbl">Name</span><input id="pf-name" maxlength="40" value="${esc(e.name)}" placeholder="Ex: Sam Rivera"></label>
    <label class="field"><span class="lbl">Bio <span id="pf-count">${(e.bio||"").length}/140</span></span><textarea id="pf-bio" maxlength="140" placeholder="Ex: Doom, deathcore and barricade spots.">${esc(e.bio)}</textarea></label>
    <div class="field"><span class="lbl">Top 5 bands</span><div class="top5edit">${e.favBands.map((b, i) => `<label><span class="num">${i + 1}</span><input id="pf-fav${i}" maxlength="40" list="dl-bands" value="${esc(b)}" placeholder="${i ? "" : "Ex: Katatonia"}" aria-label="Favorite band ${i + 1}"></label>`).join("")}</div></div>
    <label class="field"><span class="lbl">Outside your crew, show me as</span><select id="pf-tagshow">${[["name", `First name + last initial (${esc(initialName(e.name) || "Sam R.")})`], ["handle", `Username (@${esc(e.handle || "username")})`]].map(([v, l]) => `<option value="${v}" ${(e.tagShow || "name") === v ? "selected" : ""}>${l}</option>`).join("")}</select><span class="ro">For your public profile and images people share. With username, people can only find you by @username. Your crew sees your name exactly as you typed it above.</span></label>
    <label class="field"><span class="lbl">Favorite venue</span><input id="pf-venue" maxlength="60" list="dl-venues" value="${esc(e.favVenue)}" placeholder="Ex: Union Transfer"></label>
    <datalist id="dl-bands">${counts(S.shows.flatMap(lineup)).slice(0, 200).map(b => `<option value="${esc(b.name)}">`).join("")}</datalist>
    <datalist id="dl-venues">${[...new Set([...counts(S.shows.map(x => x.venue || "")).filter(v => v.name).map(v => v.name), ...VENUES.map(v => v.name)])].map(v => `<option value="${esc(v)}">`).join("")}</datalist>
    <label class="field"><span class="lbl">Username</span><div class="hrow"><span>@</span><input id="pf-handle" maxlength="20" value="${esc(e.handle)}" autocapitalize="none" spellcheck="false" ${handleLock() ? "disabled" : ""}></div></label>
    <div class="ro">${handleLock() ? `You changed your username recently. You can change it again on ${handleLock()}.` : `Changing it keeps your shows, crew and tags. Your old username keeps pointing to you, so friends who type it still find you. You can change it once every ${HANDLE_COOLDOWN_DAYS} days.`}</div>
    <div class="ro" style="opacity:.6">Account ID: <span class="num">${esc(ME.uid)}</span> (never changes)</div>
    <div class="mbtns"><button class="btn ghost" data-pcancel>Cancel</button><button class="btn red" data-psave ${e.busy || e.coverBusy ? "disabled" : ""}>Save</button></div>
  </div></div>`;
  const keep = keepEdit;
  root.querySelector("[data-pcancel]").onclick = leaveEdit; guardEdit(root.querySelector(".modal"));
  const ca = root.querySelector("[data-coveradjust]"); if (ca) ca.onclick = async () => {
    keep(); const img = PEDIT.coverSrc || await canvasImg(PEDIT.coverURL);
    if (!img) { toast("Couldn't load your background. Choose it again with Change background.", 4000); return; }
    uploadCover(img);
  };
  const cn = root.querySelector("[data-covernone]"); if (cn) cn.onclick = () => { keep(); if (PEDIT.coverPath && PEDIT.coverPath !== PROFILE.coverPath) removeFile(PEDIT.coverPath); PEDIT.coverURL = ""; PEDIT.coverPath = ""; drawEdit(); };
  root.querySelector("[data-psave]").onclick = () => { keep(); saveProfileEdit(); };
  const gb = root.querySelector("[data-avgoogle]"); if (gb) gb.onclick = () => { keep(); dropPendingAvatar(); PEDIT.photoURL = g; PEDIT.photoPath = ""; drawEdit(); };
  const ab = root.querySelector("[data-avadjust]"); if (ab) ab.onclick = async () => {
    const img = PEDIT.avSrc || await canvasImg(PEDIT.photoURL);
    if (!img) { toast("Couldn't load your photo. Choose it again with Change photo.", 4000); return; }
    uploadAvatar(img);
  };
  const nb = root.querySelector("[data-avnone]"); if (nb) nb.onclick = () => { keep(); dropPendingAvatar(); PEDIT.photoURL = ""; PEDIT.photoPath = ""; drawEdit(); };
  $("#pf-bio").oninput = ev => { $("#pf-count").textContent = ev.target.value.length + "/140"; };
}
// What's typed right now, read from the form.
function keepEdit(){ const e = PEDIT; if (!e || !$("#pf-name")) return; Object.assign(e, { handle: $("#pf-handle").value, name: $("#pf-name").value, bio: $("#pf-bio").value, favBands: [0,1,2,3,4].map(i => $("#pf-fav" + i).value), favVenue: $("#pf-venue").value }); }
/* Leaving Edit profile: Cancel, Escape, a tap outside and the phone's back button all come through leaveEdit, which asks first when
   something isn't saved. Back uses up a history entry each time and Chrome skips entries made without a tap, so the form holds a few
   spare ones (heldSpare, counted in overlayCount) and refills them at the next tap or key. */
const SPARE = 3;
function editOpen(){ return !!(PEDIT && $("#pf-name")); }
function refillEdit(){ if (editOpen() && PEDIT.spare < SPARE) { PEDIT.spare = SPARE; navSync(); } }
function editChanged(){ keepEdit(); const e = PEDIT, now = editPatch(e); return !!(e.busy || e.coverBusy || e.handle.trim().replace(/^@/, "").toLowerCase() !== PROFILE.handle || Object.keys(now).some(k => stable(now[k]) !== stable(e.was[k]))); }
function guardEdit(m){
  let down = null; m.addEventListener("pointerdown", ev => { down = ev.target; });
  m.addEventListener("click", ev => { if (ev.target === m && down === m) leaveEdit(); else refillEdit(); });
  m.addEventListener("keydown", ev => { if (ev.key !== "Escape") refillEdit(); });
  m.addEventListener("focusin", ev => { if (PEDIT && ev.target.id && ev.target.type !== "file") PEDIT.at = ev.target.id; });
}
function leaveEdit(){
  const e = PEDIT; if (!e) return;
  if ($("#modalRoot .leaveask")) return keepEditing();
  // A save that's on its way finishes by itself. Offline that can take long, so then the form may close: the phone sends it later.
  if (e.saving) { if (navigator.onLine !== false && Date.now() - e.saving < 1e4) return toast("Still saving. One moment."); toast("Your changes save when you're back online.", 4000); return closeEdit(true); }
  editChanged() ? askLeave() : closeEdit();
}
function askLeave(){
  const root = $("#modalRoot"), form = root.querySelector(".modal"), up = PEDIT.busy || PEDIT.coverBusy; form.inert = true;
  root.insertAdjacentHTML("beforeend", `<div class="modal leaveask" role="alertdialog" aria-modal="true" aria-labelledby="lv-h" aria-describedby="lv-t"><div class="mbox"><h3 id="lv-h">Leave without saving?</h3><div class="ro" id="lv-t">${up ? "Your picture is still uploading, and your changes aren't saved yet." : "Your changes to your profile aren't saved yet."}</div>
    <div class="mbtns"><button type="button" class="btn ghost" data-lvgo>Leave without saving</button><button type="button" class="btn red" data-lvkeep>Keep editing</button></div></div></div>`);
  const m = root.querySelector(".leaveask"); m.onclick = ev => { if (ev.target.closest("[data-lvgo]")) closeEdit(); else if (ev.target === m || ev.target.closest("[data-lvkeep]")) { keepEditing(); refillEdit(); } };
  m.querySelector("[data-lvkeep]").focus();
}
function keepEditing(){
  const root = $("#modalRoot"), q = root.querySelector(".leaveask"); if (q) q.remove(); const form = root.querySelector(".modal"); if (form) form.inert = false;
  const f = PEDIT && PEDIT.at && document.getElementById(PEDIT.at); if (f) f.focus({ preventScroll: true });
}
// Closes the form. A picture that was uploaded but not saved goes too, unless a save that needs it is still on its way.
function closeEdit(sent){
  const e = PEDIT; if (!e) return; if (!sent) for (const k of ["photoPath", "coverPath"]) if (e[k] && e[k] !== PROFILE[k] && e[k] !== e.was[k]) removeFile(e[k]);
  PEDIT = null; $("#modalRoot").innerHTML = "";
}
// Drawn again when a picture is done, without losing what was typed meanwhile, the place in the form or an open question.
function redrawEdit(){
  keepEdit(); const box = $("#modalRoot .mbox"), y = box ? box.scrollTop : 0, asking = $("#modalRoot .leaveask"), a = document.activeElement, id = a && /^pf-/.test(a.id) ? a.id : "", pos = id && a.setSelectionRange ? a.selectionStart : null;
  drawEdit(); $("#modalRoot .mbox").scrollTop = y; if (asking) return askLeave();
  const f = id && document.getElementById(id); if (f) { f.focus({ preventScroll: true }); if (pos !== null) f.setSelectionRange(pos, pos); }
}
/* The same question for the show form and the pickers for your shows and patches. The question sits on top of everything (HOLD.box),
   so a redraw underneath can't take it away. Spare history entries work as above; they're made once there is something to lose. */
const HOLD = { spare: 0, box: null, at: null };
function formOpen(){ return !!(S.open && draft && S.formWas && $("#f-date")); }
const formDirty = () => formOpen() && !busy() && formNow() !== S.formWas;
function held(){ return editOpen() || pickOpen() || formOpen(); }
function heldSpare(){ return editOpen() ? PEDIT.spare : pickOpen() || formOpen() ? HOLD.spare : 0; }
function refillHeld(){ if (editOpen()) return refillEdit(); if (HOLD.spare < SPARE && (pickOpen() ? pickChanged() : formDirty())) { HOLD.spare = SPARE; navSync(); } }
for (const ev of ["input", "change", "click", "keydown"]) document.addEventListener(ev, e => { if (e.key !== "Escape" && !editOpen() && HOLD.spare < SPARE && held()) setTimeout(refillHeld, 0); });
document.addEventListener("focusin", e => { if (!HOLD.box && held() && e.target.matches("input,textarea,select")) HOLD.at = { el: e.target, id: e.target.id, i: [...document.querySelectorAll(".lu-in")].indexOf(e.target) }; }); // band rows have no id: their place in the list
// Leaves the show form (go does the leaving), after asking when something you filled in isn't saved.
function leaveForm(go){
  if (HOLD.box) return dropAsk(); if (!formDirty()) return go();
  readForm(); askFirst(draft.id === "__new" ? "This show isn't in your log yet." : "Your changes to this show aren't saved yet.", () => { S.formWas = null; go(); });
}
function holdForm(go){ if (!formDirty()) return false; if (!HOLD.box) leaveForm(go); return true; }
function askFirst(says, go, stay = "Keep editing"){
  dropAsk(true); const m = HOLD.box = document.createElement("div"); m.className = "modal leaveask"; m.setAttribute("role", "alertdialog"); m.setAttribute("aria-modal", "true"); m.setAttribute("aria-labelledby", "lv-h"); m.setAttribute("aria-describedby", "lv-t");
  m.innerHTML = `<div class="mbox"><h3 id="lv-h">Leave without saving?</h3><div class="ro" id="lv-t">${esc(says)}</div>
    <div class="mbtns"><button type="button" class="btn ghost" data-lvgo>Leave without saving</button><button type="button" class="btn red" data-lvkeep>${esc(stay)}</button></div></div>`;
  m.onclick = ev => { ev.stopPropagation(); if (ev.target.closest("[data-lvgo]")) { dropAsk(true); go(); } else if (ev.target === m || ev.target.closest("[data-lvkeep]")) { dropAsk(); refillHeld(); } };
  for (const id of ["sheetRoot", "modalRoot"]) $("#" + id).inert = true; document.body.appendChild(m); m.querySelector("[data-lvkeep]").focus();
}
// Takes the question away again: back to what you were typing, unless the form is closing.
function dropAsk(closing){
  if (!HOLD.box) return; HOLD.box.remove(); HOLD.box = null; for (const id of ["sheetRoot", "modalRoot"]) $("#" + id).inert = false;
  const a = HOLD.at, f = !closing && a && (a.el.isConnected ? a.el : a.id ? document.getElementById(a.id) : document.querySelectorAll(".lu-in")[a.i]); if (f) f.focus({ preventScroll: true });
}
// While a question is up: Tab stays on its two buttons, Escape goes back to the form.
function askTab(e){
  const q = document.querySelector(".leaveask"); if (!q) return false;
  if (e.key === "Tab") { const b = [...q.querySelectorAll("button")], i = b.indexOf(document.activeElement); e.preventDefault(); b[(i + (e.shiftKey ? b.length - 1 : 1)) % b.length].focus(); return true; }
  if (HOLD.box && e.key === "Escape") { dropAsk(); return true; } return !!HOLD.box;
}
function dropPendingAvatar(){ if (PEDIT.photoPath && PEDIT.photoPath !== PROFILE.photoPath) removeFile(PEDIT.photoPath); }
async function avatarSource(file){
  try { return await decodeImage(file); } catch (e) { if (!isHeic(file)) throw e; return await decodeImage(await heicToJpeg(file)); }
}
// Drag to move, pinch / wheel / slider to zoom, inside a round frame. Resolves a square JPEG blob, or null if cancelled.
// Same frame, wide and square-cornered, for the profile background (opts.aspect = width / height).
function cropAvatar(img, opts){
  opts = opts || {};
  const aspect = opts.aspect || 1, round = aspect === 1 && !opts.logo; let back = "#0e0b0c";
  return new Promise(resolve => {
    const W = img.width || img.naturalWidth, H = img.height || img.naturalHeight;
    const VW = Math.round(Math.min(round ? 300 : 360, window.innerWidth / (Number(settingsOf(PROFILE).textSize) || 1) - 72)), VH = Math.round(VW / aspect);
    const base = Math.max(VW / W, VH / H), MAXZ = 5, MINZ = opts.logo ? Math.min(VW / W, VH / H) * .86 / base : 1; // a logo can shrink until all of it fits
    let z = MINZ, ox = 0, oy = 0;
    const root = document.createElement("div"); root.className = "cropmodal";
    root.innerHTML = `<div class="cropbox" role="dialog" aria-modal="true" aria-label="Position your photo"><h3>${opts.title || "Position your photo"}</h3>
      <div class="cropview" style="width:${VW}px;height:${VH}px"><canvas width="${VW * 2}" height="${VH * 2}"></canvas><div class="cropring${round ? "" : " wide"}"></div></div>
      <label class="cropzoom"><span class="lbl">Zoom</span><input type="range" min="${MINZ}" max="${MAXZ}" step="0.01" value="${MINZ}" aria-label="Zoom"></label>${opts.logo ? `<div class="seg cropback" role="group" aria-label="Behind the logo"><button type="button" data-cback="#0e0b0c" aria-pressed="true">Dark behind</button><button type="button" data-cback="#ece4d4" aria-pressed="false">Light behind</button></div>` : ""}
      <div class="ro">Drag the photo to move it. Pinch or slide to zoom.</div>
      <div class="cropbtns"><button class="btn ghost" data-cc>Cancel</button><button class="btn red" data-cok>${opts.ok || "Use photo"}</button></div></div>`;
    document.body.appendChild(root);
    const cv = root.querySelector("canvas"), ctx = cv.getContext("2d"), rng = root.querySelector("input[type=range]");
    const clamp = () => { const s = base * z, hw = W * s / 2, hh = H * s / 2; const mx = Math.abs(hw - VW / 2), my = Math.abs(hh - VH / 2); ox = Math.max(-mx, Math.min(mx, ox)); oy = Math.max(-my, Math.min(my, oy)); };
    const paint = (c, w, h) => { const k = w / VW, s = base * z * k; c.fillStyle = opts.logo ? back : "#000"; c.fillRect(0, 0, w, h); c.imageSmoothingQuality = "high"; c.drawImage(img, w / 2 - W * s / 2 + ox * k, h / 2 - H * s / 2 + oy * k, W * s, H * s); };
    const draw = () => { clamp(); paint(ctx, VW * 2, VH * 2); };
    const zoomTo = (nz, cx = 0, cy = 0) => { nz = Math.max(MINZ, Math.min(MAXZ, nz)); const r = nz / z; ox = cx + (ox - cx) * r; oy = cy + (oy - cy) * r; z = nz; rng.value = z; draw(); };
    const pts = new Map(); let last = null;
    const rel = e => { const b = cv.getBoundingClientRect(); return [e.clientX - b.left - VW / 2, e.clientY - b.top - VH / 2]; };
    cv.addEventListener("pointerdown", e => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, rel(e)); last = null; });
    cv.addEventListener("pointermove", e => {
      if (!pts.has(e.pointerId)) return; const prev = pts.get(e.pointerId), cur = rel(e); pts.set(e.pointerId, cur);
      if (pts.size === 1) { ox += cur[0] - prev[0]; oy += cur[1] - prev[1]; draw(); return; }
      const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (last) zoomTo(z * d / last, mid[0], mid[1]); last = d;
    });
    const up = e => { pts.delete(e.pointerId); last = null; };
    cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
    cv.addEventListener("wheel", e => { e.preventDefault(); const [cx, cy] = rel(e); zoomTo(z * Math.exp(-e.deltaY / 400), cx, cy); }, { passive: false });
    rng.addEventListener("input", () => zoomTo(Number(rng.value)));
    const done = blob => { document.removeEventListener("keydown", key, true); root.remove(); resolve(blob); };
    const key = e => { if (e.key === "Escape") { e.stopPropagation(); done(null); } };
    document.addEventListener("keydown", key, true);
    root.querySelectorAll("[data-cback]").forEach(b => b.onclick = () => { back = b.dataset.cback; root.querySelectorAll("[data-cback]").forEach(x => x.setAttribute("aria-pressed", String(x === b))); draw(); });
    root.querySelector("[data-cc]").onclick = () => done(null);
    root.querySelector("[data-cok]").onclick = () => {
      const ow = opts.outW || 400, oh = Math.round(ow / aspect), c = document.createElement("canvas"); c.width = ow; c.height = oh;
      paint(c.getContext("2d"), ow, oh); c.toBlob(b => done(b), "image/jpeg", 0.86);
    };
    draw();
  });
}
const COVER_ASPECT = 3;   // profile background is shown at 3:1 everywhere, so what you frame is what people see
async function uploadCover(file){
  if (!PEDIT) return;
  const e = PEDIT; keepEdit();
  let blob;
  try {
    const img = file instanceof Blob ? await avatarSource(file) : file;
    if (file instanceof Blob) e.coverSrc = img;
    blob = await cropAvatar(img, { aspect: COVER_ASPECT, outW: 1500, title: "Position your background", ok: "Use background" });
  } catch (e) { console.error(e); toast("Couldn't open that image. Try a JPG or PNG.", 4000); return; }
  if (!blob || PEDIT !== e) return;
  e.coverBusy = true; redrawEdit();
  try {
    const path = `users/${ME.uid}/cover-${rid()}.jpg`, r = sref(storage, path);
    await uploadBytes(r, blob, { contentType: blob.type || "image/jpeg", cacheControl: "public,max-age=31536000" });
    const url = await getDownloadURL(r); if (PEDIT !== e) return removeFile(path); // they left meanwhile
    if (e.coverPath && e.coverPath !== PROFILE.coverPath) removeFile(e.coverPath);
    e.coverURL = url; e.coverPath = path;
  } catch (err) { console.error(err); toast("Couldn't use that image. Try a JPG or PNG.", 4000); }
  if (PEDIT === e) { e.coverBusy = false; redrawEdit(); }
}
async function uploadAvatar(file){
  if (!PEDIT) return;
  const e = PEDIT; keepEdit();
  let blob;
  try {
    const img = file instanceof Blob ? await avatarSource(file) : file;
    if (file instanceof Blob) e.avSrc = img;
    blob = await cropAvatar(img);
  } catch (e) { console.error(e); toast("Couldn't open that image. Try a JPG or PNG.", 4000); return; }
  if (!blob || PEDIT !== e) return;
  e.busy = true; redrawEdit();
  try {
    const path = `users/${ME.uid}/avatar-${rid()}.jpg`, r = sref(storage, path);
    await uploadBytes(r, blob, { contentType: "image/jpeg", cacheControl: "public,max-age=31536000" });
    const url = await getDownloadURL(r); if (PEDIT !== e) return removeFile(path); // they left meanwhile
    dropPendingAvatar(); e.photoURL = url; e.photoPath = path;
  } catch (err) { console.error(err); toast(err && err.code === "storage/unauthorized" ? "Upload blocked: check the Storage rules" : "Couldn't use that image. Try a JPG or PNG.", 4000); }
  if (PEDIT === e) { e.busy = false; redrawEdit(); }
}
const HANDLE_COOLDOWN_DAYS = 30;
// Date the next username change is allowed, or "" if it's allowed now.
function handleLock(){
  const t = PROFILE && PROFILE.handleChangedAt; if (!t) return "";
  const ms = typeof t.toMillis === "function" ? t.toMillis() : Number(t) || Date.parse(t) || 0; if (!ms) return "";
  const next = ms + HANDLE_COOLDOWN_DAYS * 864e5;
  return Date.now() < next ? new Date(next).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "";
}
// The form as it would be saved. PEDIT.was is the same thing from when the form opened: only what's different gets written,
// so an edit from another phone isn't undone by a field you didn't touch.
function editPatch(e){
  const favBands = ((seen) => e.favBands.map(b => String(b || "").trim().slice(0, 40)).filter(b => b && !seen.has(b.toLowerCase()) && seen.add(b.toLowerCase())))(new Set()).slice(0, 5);
  return { tagShow: e.tagShow === "handle" ? "handle" : "name", name: (e.name || "").trim(), bio: (e.bio || "").trim().slice(0, 140), favBands, favVenue: (e.favVenue || "").trim().slice(0, 60), photoURL: e.photoURL || "", photoPath: e.photoPath || "", coverURL: e.coverURL || "", coverPath: e.coverPath || "" };
}
// Top 5 edited on two phones at once: the spots you changed are yours, the others stay as they are now.
function mergeTop(was, mine, now){
  const seen = new Set();
  return [0, 1, 2, 3, 4].map(i => (mine[i] || "") !== (was[i] || "") ? mine[i] : now[i]).filter(b => b && !seen.has(b.toLowerCase()) && seen.add(b.toLowerCase()));
}
// Read and written in one go, so two saves in the same moment both count. Offline there's nothing to compare with: save as is.
async function saveTop(patch, was){
  const me = doc(fdb, "users", ME.uid), put = now => { patch.favBands = mergeTop(was, patch.favBands, favList(now)); patch.favBand = patch.favBands[0] || ""; };
  const mine = patch.favBands; put(PROFILE);
  if (navigator.onLine === false) return updateDoc(me, patch);
  try { await runTransaction(fdb, async t => { const d = await t.get(me); patch.favBands = mine; put(d.data()); t.update(me, patch); }); }
  catch (e) { if (e && e.code === "permission-denied") throw e; await updateDoc(me, patch); }
}
/* A picture you replaced or took off is deleted, but only when your account as it is now doesn't use it: another phone may have put it
   back meanwhile. */
async function dropOldPictures(paths){
  const old = paths.filter(Boolean); if (!old.length) return; let now = PROFILE;
  try { const d = await getDoc(doc(fdb, "users", ME.uid)); if (d.exists()) now = d.data(); } catch (_) {} // no answer: go by what this phone knows
  for (const p of old) if (now && p !== now.photoPath && p !== now.coverPath) removeFile(p);
}
async function saveProfileEdit(){
  const e = PEDIT, name = (e.name || "").trim(); if (e.saving) return;
  if (!name) { toast("Add your name"); return; }
  const now = editPatch(e), patch = { nameNote: Date.now() };
  for (const k of Object.keys(now)) if (stable(now[k]) !== stable(e.was[k])) patch[k] = now[k];
  const h = String(e.handle || "").trim().replace(/^@/, "").toLowerCase(), oldH = PROFILE.handle;
  const changing = h && h !== oldH;
  if (changing && handleLock()) { toast(`You can change your username again on ${handleLock()}`, 4000); return; }
  if (changing && !HANDLE_RE.test(h)) { toast("Usernames are 3–20 lowercase letters, numbers or _", 4000); return; }
  if (patch.favBands) { if (changing) patch.favBands = mergeTop(e.was.favBands, patch.favBands, favList(PROFILE)); patch.favBand = patch.favBands[0] || ""; } // older app versions read favBand
  // Read before the save starts: once it does, watchMe swaps PROFILE for the new version and the old paths are gone.
  const old = ["photoPath", "coverPath"].filter(k => k in patch && PROFILE[k] !== patch[k]).map(k => PROFILE[k]);
  const btn = $("#modalRoot [data-psave]"); e.saving = Date.now(); if (btn) btn.disabled = true;
  try {
    if (changing) {
      // The account is keyed by uid everywhere (friends, tags, family), so only the lookup changes.
      // The old handle doc is kept so it still resolves to this account and nobody else can grab it.
      const taken = await getDoc(doc(fdb, "handles", h));
      if (taken.exists() && taken.data().uid !== ME.uid) { toast(`@${h} is taken. Try another.`, 4000); return; }
      const ts = Date.now();
      const b = writeBatch(fdb);
      if (!taken.exists()) b.set(doc(fdb, "handles", h), { uid: ME.uid });
      b.update(doc(fdb, "users", ME.uid), { ...patch, handle: h, handleChangedAt: ts, prevHandles: arrayUnion(oldH) });
      await b.commit();
      Object.assign(patch, { handle: h, handleChangedAt: ts, prevHandles: [...new Set([...(PROFILE.prevHandles || []), oldH])] });
    } else if (patch.favBands) await saveTop(patch, e.was.favBands);
    else await updateDoc(doc(fdb, "users", ME.uid), patch);
    if (!(PROFILE.nameNote > patch.nameNote)) Object.assign(PROFILE, patch); // newer: another phone saved after this one, and that's already here
    dropOldPictures(old);
    if (PEDIT === e) { PEDIT = null; $("#modalRoot").innerHTML = ""; }
    $("#acct").innerHTML = avatar(PROFILE.photoURL, PROFILE.name);
    toast(changing ? `You're now @${patch.handle}` : "Profile saved"); renderTab(); syncSearchFields(); schedulePublish(true); cacheProfile();
  } catch (err) { handleWriteErr(err); }
  finally { e.saving = 0; if (btn) btn.disabled = false; }
}

// Every photo and video someone added (not posters), newest show first, as one grid.
function mediaGrid(shows, owner, empty, title = "No photos yet"){
  const list = [];
  for (const s of [...shows].filter(x => !isUpcoming(x)).sort((a, b) => (b.date || "").localeCompare(a.date || ""))) for (const it of items(s, "photos")) list.push({ it, show: s, kind: "photos", owner });
  VIEW_LIST = list;
  if (!list.length) return `<div class="empty"><h3>${title}</h3><div>${empty}</div></div>`;
  return `<div class="ro" style="margin:2px 0 8px">${list.length} photo${list.length > 1 ? "s" : ""} and video${list.length > 1 ? "s" : ""} from ${(n => `${n} show${n > 1 ? "s" : ""}`)(new Set(list.map(e => e.show.id)).size)}</div><div class="gal pgal">${list.map((e, i) => tile(e.it, { i, tag: headline(e.show) })).join("")}</div>`;
}
// Shows you both rated: how your skulls compare with theirs.
function ratingVs(nights, f){
  const pairs = nights.map(({ m, o }) => [Number(m.rating), Number(o.rating)]).filter(p => p[0] > 0 && p[1] > 0);
  if (!pairs.length) return "";
  const a = pairs.reduce((n, p) => n + p[0], 0) / pairs.length, b = pairs.reduce((n, p) => n + p[1], 0) / pairs.length, same = pairs.filter(p => p[0] === p[1]).length;
  const who = esc(personLabel(f.uid, "@" + f.handle)), d = a - b;
  return `<div class="sect rcmp" style="margin-top:0"><h3>Ratings vs ${who}</h3><div class="ro">On ${pairs.length} show${pairs.length > 1 ? "s" : ""} you both rated:</div>
    <div class="rrow you"><span>You</span><span></span><b>${a.toFixed(1)}</b></div><div class="rrow crew"><span>${who}</span><span></span><b>${b.toFixed(1)}</b></div>
    <div class="ro" style="margin-top:6px">${Math.abs(d) < 0.25 ? "You two rate shows about the same." : d > 0 ? "You're the easier crowd." : `${who} is the easier crowd.`} Exact match on ${same} of ${pairs.length}.</div></div>`;
}
// Bands you've both seen, once each however either of you spells them ("The Ghost Inside" and "Ghost Inside").
function sharedBands(theirs){
  const mine = new Set(S.shows.filter(countsAsShow).flatMap(counted).map(bandKey)), out = new Map();
  for (const b of counts(theirs.filter(countsAsShow).flatMap(counted))) { const k = bandKey(b.name); if (mine.has(k) && !out.has(k)) out.set(k, b.name); }
  return [...out.values()];
}
// The next night you're both going to, tonight included. Only when each of you lets the other see upcoming shows
// (theirs is already applied to f.shows). Opens your copy.
const nextTogetherOf = (f, tog) => (canSee(MY(), "upcoming", f) && tog.next[0]) || null;
function nextTogether(x){
  if (!x) return ""; const s = x.m, n = daysTo(s.date), named = [x.m, x.o].find(y => isFest(y) && y.festName) || s, end = [lastDayOf(x.m), lastDayOf(x.o)].sort()[1]; // a festival's name and last day, if either of you has them
  return `<button class="nxtog" data-open="${esc(s.id)}"><span class="nxt"><span class="lbl">${n < 0 ? "Together right now" : "Next one together"}</span><b>${esc(headline(named) || "Show")}</b><span class="ro">${esc(s.venue || "Venue unknown")}</span><span class="ro">${esc(dateRange({ date: s.date, endDate: end }))}</span></span>
    <span class="chip up">${n < 0 ? "On now" : !n ? "Tonight" : n === 1 ? "Tomorrow" : `In ${n} days`}</span></button>`;
}
/* A crew mate's page: everything they let you see of their log. v is the open tab. The buttons that change something
   (tags, Crew Family, Remove, Block) are added around it by renderFriend, so "View public profile", Crew shows this very page:
   f is then you (f.preview), and what compares you with yourself is left out. */
function friendPage(f, v){
  const pv = !!f.preview, tabs = [["shows", "Shows"], ["media", "Photos"], ...(pv ? [] : [["together", "Together"], ["bands", "Bands"]])]; if (!tabs.some(([k]) => k === v)) v = "shows";
  const theirs = f.shows || [], who = esc(f.name || "@" + f.handle), tog = pv ? { past: [], next: [] } : nightsBoth(f), shared = pv ? [] : sharedBands(theirs), wear = wearOfFriend(f), soon = nextTogetherOf(f, tog), row = s => ticket(s, {}, { friend: f.uid });
  const top = { uid: f.uid, name: f.name, handle: f.handle, photo: f.photo, cover: f.cover || "", bio: f.bio, favBands: favList(f), favVenue: f.favVenue || "", patches: wear.patches, shows: theirs };
  let body = "";
  if (f.err) body = `<div class="empty"><h3>Locked</h3><div>${esc(f.err)}</div></div>`;
  else if (v === "media") { const shut = (pv || f.live) && !canSee(settingsOf(f), "photos", f);
    body = mediaGrid(theirs, f.uid, shut ? (pv ? "You keep photos private from your crew." : `${who} keeps photos private.`) : pv ? "Photos and videos you add to your shows go here." : `${who} hasn't added photos or videos yet.`, shut ? "Photos are private" : undefined); }
  else if (v === "together") body = (tog.past.length ? ratingVs(tog.past, f) : `<div class="empty"><h3>No shows together yet</h3><div>${tog.next.length ? "Your first one is coming up." : "Shows match when you both logged the same date and venue or band."}</div></div>`)
    + dateList(tog.next.map(x => x.o), tog.past.map(x => x.o), s => row(s) + togetherTagRow(s, f), f.uid + "|together", "Coming up together");
  else if (v === "bands") body = `<div class="lbl" style="margin:10px 0 6px">Bands you've both seen</div>` + (shared.length ? `<div class="tagrow">${shared.map(b => `<button class="tagbtn shband" data-bandp="${esc(b)}">${esc(b)}</button>`).join("")}</div>` : `<div class="ro">No bands you've both seen yet.</div>`);
  else body = theirs.length ? dateList(...byDate(theirs), row, f.uid + "|shows") : `<div class="empty"><h3>Nothing logged</h3><div>${pv ? "Your crew will see your shows here once you log some." : `${who} hasn't logged any shows yet.`}</div></div>`;
  return `${f.err ? `<section class="prof">${profileTop(top, false, f)}</section>` : profileBlock(top, false, f, { ...(pv ? {} : { together: tog.past.length, shared: shared.length }), under: nextTogether(soon) + madeBlock(wear.pins, theirs, { uid: f.uid }), skip: soon && soon.o })}
    ${f.err ? "" : top5Friend(f)}
    <div class="seg big cvseg" role="group" aria-label="View">${tabs.map(([k, l]) => `<button data-crewview="${k}" aria-pressed="${v === k}">${l}</button>`).join("")}</div>
    ${body}`;
}
function renderFriend(f){
  ensureFriendFull(f.uid); loadWear(f);
  ($("#crewProf") || $("#view")).innerHTML = `<div class="crew">
    <button class="backlink" data-crewback>‹ The crew</button>
    ${friendPage(f, S.crewView || "shows")}
    ${f.err ? "" : pastTagsBlock(f)}
    ${familyBlock(f)}
    <div style="margin-top:18px">${S.unfriendConfirm && f.family ? leaveNote(f.uid) : ""}<button class="btn warn" data-unfriend="${esc(f.uid)}">${S.unfriendConfirm ? "Tap again to remove from crew" : "Remove from crew"}</button></div>
    ${safetyRow(f.uid, f.handle)}
  </div>`;
  autoMore("[data-datemore]");
}

// Invite text with a link that carries your username; the new account sends you a crew request after sign-up.
const inviteLink = () => `https://thepitlog.com/?invite=${encodeURIComponent(PROFILE.handle)}`;
const inviteText = () => `Join me on Pit Log 🤘 It's a free concert tracker for metal, rock and punk shows. Log every show you've been to, rate the pit, and see which ones we went to together. Sign up here and you'll be in my crew (I'm @${PROFILE.handle}): ${inviteLink()}`;
function openInvite(){
  const root = $("#modalRoot"), canShare = !!navigator.share;
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Invite a friend"><div class="mbox">
    <h3>Invite a friend</h3>
    <label class="field"><span class="lbl">Your message (edit it if you want)</span><textarea id="invMsg" rows="6">${esc(inviteText())}</textarea></label>
    <div class="invbtns"><a class="btn red" id="invSms" href="#">Send as text</a>${canShare ? `<button class="btn" data-invshare>More apps…</button>` : ""}<button class="btn" data-invcopy>Copy</button></div>
    <div class="ro">When they sign up from this link, you'll get their crew request to accept. Anyone can still find you as @${esc(PROFILE.handle)}.</div>
    <div class="mbtns"><button class="btn ghost" data-invclose>Done</button></div></div></div>`;
  const msg = () => $("#invMsg").value.trim() || inviteText();
  const sms = root.querySelector("#invSms");
  const setSms = () => { sms.href = (/iphone|ipad/i.test(navigator.userAgent) ? "sms:&body=" : "sms:?body=") + encodeURIComponent(msg()); };
  setSms(); $("#invMsg").addEventListener("input", setSms);
  root.querySelector("[data-invclose]").onclick = () => { root.innerHTML = ""; };
  root.querySelector("[data-invcopy]").onclick = () => (navigator.clipboard ? navigator.clipboard.writeText(msg()) : Promise.reject()).then(() => toast("Invite copied. Paste it in any chat."), () => toast("Couldn't copy. Press and hold the message to copy it.", 4000));
  const sh = root.querySelector("[data-invshare]");
  if (sh) sh.onclick = async () => { try { await navigator.share({ text: msg() }); } catch (_) {} };
}
function crewClick(t){
  if (t.hasAttribute("data-invite")) { openInvite(); return true; }
  if (t.hasAttribute("data-crewadd")) { openCrewAdd(); return true; }
  if (t.dataset.crewsort) { S.crewSort = t.dataset.crewsort; document.querySelectorAll("[data-crewsort]").forEach(x => x.setAttribute("aria-pressed", String(x === t))); const l = $("#crewlist"); if (l) l.innerHTML = crewRows(friendList()); return true; }
  if (t.hasAttribute("data-tagsgo")) { S.tab = "inbox"; renderTab(); window.scrollTo(0, 0); return true; }
  if (t.dataset.mtyes) { answerMediaTag(t.dataset.mtyes, true); return true; }
  if (t.dataset.mtno) { answerMediaTag(t.dataset.mtno, false); return true; }
  if (t.dataset.tagyes) { answerTag(t.dataset.tagyes, true); return true; }
  if (t.dataset.tagno) { answerTag(t.dataset.tagno, false); return true; }
  if (t.hasAttribute("data-copyhandle")) { const h = "@" + PROFILE.handle; (navigator.clipboard ? navigator.clipboard.writeText(h) : Promise.reject()).then(() => toast("Copied " + h), () => toast("Your username is " + h, 4000)); return true; }
  if (t.dataset.accept) { const r = REQ.in.find(x => x.id === t.dataset.accept); if (r) acceptRequest(r); return true; }
  if (t.dataset.decline) { removeRequest(t.dataset.decline); return true; }
  if (t.dataset.friend) { S.crewSel = t.dataset.friend; S.crewView = "shows"; S.moreKey = ""; S.unfriendConfirm = false; S.famConfirm = false; renderCrew(); window.scrollTo(0, 0); return true; }
  if (t.hasAttribute("data-crewback")) { S.crewSel = null; renderCrew(); return true; }
  if (t.dataset.crewview) { S.crewView = t.dataset.crewview; S.tab === "search" ? renderPublicProfile(ME.uid) : renderCrew(); return true; } // search: your own preview
  if (t.dataset.taglink) { const [uid, name] = splitKey(t.dataset.taglink); linkName(name, uid); return true; }
  if (t.dataset.tagunlink) { const [uid, name] = splitKey(t.dataset.tagunlink); unlinkName(name, uid); return true; }
  if (t.dataset.tagadd) { const [uid, id] = splitKey(t.dataset.tagadd); addTaggedShow(uid, id, false); return true; }
  if (t.dataset.tagfull) { const [uid, id] = splitKey(t.dataset.tagfull); addTaggedShow(uid, id, true); return true; }
  if (t.dataset.tagdis) { dismissTag(t.dataset.tagdis); return true; }
  if (t.dataset.famprop) { setFamily(t.dataset.famprop, "pending"); return true; }
  if (t.dataset.famok) { setFamily(t.dataset.famok, "active"); return true; }
  if (t.dataset.famno) { setFamily(t.dataset.famno, "off"); return true; }
  if (t.dataset.famleave) { if (!S.famConfirm) { S.famConfirm = true; S.unfriendConfirm = false; if (S.blockConfirm) { S.blockConfirm = null; $("#toastRoot").innerHTML = ""; } renderCrew(); return true; } S.famConfirm = false; setFamily(t.dataset.famleave, "off"); return true; }
  if (t.dataset.block) { blockUser(t.dataset.block); return true; }
  if (t.dataset.unblock) { unblockUser(t.dataset.unblock); return true; }
  if (t.dataset.report) { reportUser(t.dataset.report); return true; }
  if (t.dataset.unfriend) {
    if (!S.unfriendConfirm) { S.unfriendConfirm = true; S.famConfirm = false; if (S.blockConfirm) { S.blockConfirm = null; $("#toastRoot").innerHTML = ""; } renderCrew(); return true; }
    const uid = t.dataset.unfriend; S.unfriendConfirm = false; S.crewSel = null;
    for (const r of REQ.in.concat(REQ.out)) if (r.from === uid || r.to === uid) removeRequest(r.id);
    toast("Removed from your crew"); return true;
  }
  return false;
}
document.addEventListener("submit", e => {
  if (e.target.id === "addForm") { e.preventDefault(); S.crewAdd = $("#addHandle").value; sendRequest(S.crewAdd); }
  if (e.target.id === "setupForm") { e.preventDefault(); saveProfile(); }
});
document.addEventListener("input", e => { if (e.target.id === "addHandle" || e.target.id === "crewAddHandle") S.crewAdd = e.target.value;
  if (e.target.id === "crewQ") { S.crewQ = e.target.value; const l = $("#crewlist"); if (l) l.innerHTML = crewRows(friendList()); } });


/* ---------- Linked sites: MerchBabes ---------- */
const MB_SETTINGS = "https://merchbabes.com/me/settings#pitlog";
async function loadMbStatus(){
  const box = $("#mbBox"); if (!box) return;
  let j = null; try { j = await callAccount("mbStatus"); } catch (_) {}
  if (!$("#mbBox")) return;
  if (!j) { box.innerHTML = `<div class="ro">Couldn't check right now. Try again in a minute.</div>`; return; }
  box.innerHTML = j.linked
    ? `<div class="setrow"><span class="st"><b>Linked</b><span class="ro">Since ${esc(fmtDate(new Date(j.at || Date.now()).toISOString().slice(0, 10)))}. New and edited shows sync both ways.</span></span><button class="btn sm warn" data-mbunlink>Unlink</button></div>`
    : `<div class="setrow"><span class="st"><b>Not linked</b><span class="ro">Linking starts on MerchBabes. Sign in there with the same email you use here (${esc((ME && ME.email) || "your Pit Log email")}), then open Settings → Pit Log → Connect.</span></span><a class="btn sm" href="${MB_SETTINGS}" target="_blank" rel="noopener">Open MerchBabes ↗</a></div>`;
}
async function mbUnlink(btn){
  if (btn.dataset.sure !== "1") { btn.dataset.sure = "1"; btn.textContent = "Tap again to unlink"; setTimeout(() => { if (btn.isConnected) { btn.dataset.sure = ""; btn.textContent = "Unlink"; } }, 4000); return; }
  btn.disabled = true;
  try { await callAccount("mbUnlink"); toast("Unlinked from MerchBabes. Shows already in your log stay."); } catch (_) { toast("Couldn't unlink. Try again."); }
  loadMbStatus();
}

/* ---------- Reports and moderation (admin only) ---------- */
async function renderModeration(){
  const shell = body => { $("#view").innerHTML = `<div class="crew setscreen modr"><button class="backlink" data-admin>‹ Admin</button><section class="sect"><h2 class="seth">Reports and moderation</h2>${body}</section></div>`; };
  shell(`<div class="ro">Loading…</div>`);
  let r; try { r = await callAccount("adminReports"); } catch (e) { if (S.tab === "moderation") shell(`<div class="ro">Couldn't load reports: ${esc(e.message || e)}</div>`); return; }
  if (S.tab !== "moderation") return;
  const who = (u, lbl) => `<div class="prow">${avatar(u.photo, u.name)}<div class="pt"><div class="nm">${esc(u.name || u.handle)}${u.suspended ? ` <span class="chip tagno">Suspended</span>` : ""}</div><div class="hd">@${esc(u.handle)}${lbl ? ` · ${lbl}` : ""}</div></div></div>`;
  const reps = r.reports || [], sus = r.suspended || [];
  shell(`<div class="ro">Reports people sent from profiles. <b>Suspend</b> signs them out and blocks sign-in until you unsuspend. <b>Remove photo</b> clears their profile picture. <b>Dismiss</b> closes the report without action.</div>
    <h3 style="margin-top:16px">Open reports <span class="lbl">${reps.length}</span></h3>
    ${reps.length ? reps.map(x => `<div class="mreport">
      ${who(x.target, x.count > 1 ? `${x.count} open reports` : "")}
      <div class="mrwhy"><b>${esc(x.reason)}</b>${x.note ? `: ${esc(x.note)}` : ""}${x.quote ? `<blockquote class="vquote repq">${esc(x.quote)}</blockquote>` : ""}<div class="ro">From @${esc(x.by.handle)}${x.at ? ` · ${esc(new Date(x.at).toLocaleString())}` : ""}</div></div>
      <div class="tagrow">${x.canDelete ? `<button class="btn sm" data-mod="deleteItem|${esc(x.target.uid)}|${esc(x.id)}">Delete what they wrote</button>` : ""}${x.target.suspended ? "" : `<button class="btn red sm" data-mod="suspend|${esc(x.target.uid)}|${esc(x.id)}">Suspend</button>`}${x.target.photo ? `<button class="btn sm" data-mod="clearPhoto|${esc(x.target.uid)}|${esc(x.id)}">Remove photo</button>` : ""}<button class="btn ghost sm" data-mod="dismiss|${esc(x.target.uid)}|${esc(x.id)}">Dismiss</button></div></div>`).join("") : `<div class="ro">Nothing open. 🤘</div>`}
    <h3 style="margin-top:20px">Suspended accounts <span class="lbl">${sus.length}</span></h3>
    ${sus.length ? sus.map(u => `<div class="mreport">${who(u, u.since ? "since " + esc(fmtDate(new Date(u.since).toISOString().slice(0, 10))) : "")}<div class="tagrow"><button class="btn sm" data-mod="unsuspend|${esc(u.uid)}|">Unsuspend</button></div></div>`).join("") : `<div class="ro">None.</div>`}`);
}
document.addEventListener("click", async e => {
  const b = e.target.closest && e.target.closest("[data-mod],[data-moderation]"); if (!b) return;
  if (b.hasAttribute("data-moderation")) { S.tab = "moderation"; renderTab(); window.scrollTo(0, 0); return; }
  const [act, target, id] = b.dataset.mod.split("|");
  if (act === "suspend" && !b.classList.contains("arm")) { b.classList.add("arm"); b.textContent = "Tap again to suspend"; setTimeout(() => { if (b.isConnected) { b.classList.remove("arm"); b.textContent = "Suspend"; } }, 4000); return; }
  b.disabled = true;
  try { const r = await callAccount("adminAct", { act, target, id }); if (r.error) throw new Error(r.error);
    toast({ suspend: "Suspended", unsuspend: "Unsuspended", clearPhoto: "Photo removed", dismiss: "Dismissed", deleteItem: "Deleted" }[act] || "Done"); renderModeration(); }
  catch (err) { b.disabled = false; toast("Couldn't do that: " + (err.message || err)); }
});

/* ---------- Spreadsheet export: one row per show ---------- */
async function downloadCsv(){
  const from = new Map(); try { const q = await getDocs(collection(fdb, "users", ME.uid, "private")); q.docs.forEach(d => { if (d.id.startsWith("tix_") && d.data().from) from.set(d.id.slice(4), String(d.data().from).trim()); }); } catch (_) {}
  const q = v => { const t = v == null ? "" : String(v); return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const head = ["Date", "Headliner", "Support", "Venue", "City", "Tour", "Status", "Rating", "Pit", "Ticket total", "Tickets", "Bought from", "Merch spend", "Went with", "Songs in setlist", "Moment to remember", "Notes"];
  const rows = sorted().map(s => { const lu = lineup(s), songs = Object.values(s.songs || {}).reduce((n, a) => n + (Array.isArray(a) ? a.length : 0), 0);
    return [s.date || "", lu[0] || "", lu.slice(1).join("; "), s.venue || "", s.city || "", s.tour || "", s.cancelled ? offWord(s.cancelled) : upOrToday(s) ? "Upcoming" : "Went", Number(s.rating) || "", Number(s.pit) || "", Number(s.ticketTotal) || "", Number(s.ticketQty) || "", from.get(s.id) || "", Number(s.merchSpend) || "", companions(s).join("; "), songs || "", s.highlight || "", s.notes || ""]; });
  const csv = "\ufeff" + [head, ...rows].map(r => r.map(q).join(",")).join("\r\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })); a.download = `pit-log-shows-${todayISO}.csv`; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  toast(`Downloaded ${rows.length} show${rows.length === 1 ? "" : "s"}`);
}

/* ---------- Live calendar link ---------- */
async function calGet(reset){
  const box = $("#calbox"); if (box) box.innerHTML = `<div class="ro">Getting your link…</div>`;
  let r; try { r = await callAccount("calFeed", reset ? { reset: true } : {}); } catch (e) { if (box) box.innerHTML = `<div class="ro">${esc(e.message || "Couldn't get the link")}</div><button class="btn" data-calget>Try again</button>`; return; }
  const url = r.url, webcal = url.replace(/^https:/, "webcal:"), g = `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`;
  if (box) box.innerHTML = `<div class="tagrow"><a class="btn red" href="${esc(g)}" target="_blank" rel="noopener">Add to Google Calendar</a><a class="btn" href="${esc(webcal)}">Apple / Outlook</a><button class="btn" data-calcopy="${esc(url)}">Copy link</button></div>
    <div class="ro" style="margin-top:6px">Calendar apps check for changes every few hours. <button class="linkbtn" data-calreset>Turn off this link and make a new one</button></div>`;
}
document.addEventListener("click", e => { const b = e.target.closest && e.target.closest("[data-calget],[data-calcopy],[data-calreset]"); if (!b) return;
  if (b.hasAttribute("data-calget")) calGet(false);
  else if (b.hasAttribute("data-calreset")) calGet(true);
  else if (b.dataset.calcopy) navigator.clipboard.writeText(b.dataset.calcopy).then(() => toast("Link copied"), () => toast("Couldn't copy. Press and hold the link instead.")); });
/* ---------- Account menu + import ---------- */
function accountMenu(){
  const root = $("#modalRoot");
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Account"><div class="mbox">
    <div class="me-card" style="border:0;padding:0">${avatar(PROFILE.photoURL, PROFILE.name, "lg")}<div style="min-width:0"><div class="nm">${esc(PROFILE.name||"")}</div><div class="hd">@${esc(PROFILE.handle)}</div><div class="ro">${esc(ME.email||"")}</div></div></div>
    <button class="btn red" data-myprofile style="text-align:center">View my profile</button>
    <button class="btn" data-msettings style="text-align:center">Settings</button>
    <button class="btn" data-whatsnew style="text-align:center">What's new in Pit Log</button>
    <div class="mbtns"><button class="btn warn" data-signout>Sign out</button><button class="btn ghost" data-mclose>Close</button></div>
  </div></div>`;
  root.querySelector("[data-mclose]").onclick = () => root.innerHTML = "";
  root.querySelector("[data-signout]").onclick = () => { root.innerHTML = ""; try { localStorage.removeItem(profKey(ME.uid)); localStorage.removeItem("pitlog.adm"); } catch (_) {} signOut(auth); };
  root.querySelector("[data-myprofile]").onclick = () => { root.innerHTML = ""; S.tab = "me"; renderTab(); window.scrollTo(0, 0); };
  root.querySelector("[data-whatsnew]").onclick = () => showWhatsNew(true);
  root.querySelector("[data-msettings]").onclick = () => { root.innerHTML = ""; S.tab = "settings"; S.setSec = ""; renderTab(); window.scrollTo(0, 0); };
}

async function importFile(file){
  $("#modalRoot").innerHTML = "";
  let data;
  try { data = JSON.parse(await file.text()); } catch (_) { toast("That file isn't a Pit Log export", 4000); return; }
  if (data && data.kind === "pitlog-costs" && Array.isArray(data.costs)) return importCosts(data.costs);
  const list = Array.isArray(data && data.shows) ? data.shows : null;
  if (!list) { toast("That file isn't a Pit Log export", 4000); return; }
  const fromData = async (m, showId, kind) => { if (m && !m.data && m.url) return { url: m.url, path: m.path || "", type: m.type || "image", bands: m.bands || [] }; if (!m || !m.data) return null; const raw = await (await fetch(m.data)).blob(); const b = await compress(raw, kind); const r = await putImage(b, showId, kind); return { url: r.url, path: r.path, type: "image", bands: m.bands || [] }; };
  let n = 0, pics = 0;
  for (const raw of list) {
    n++; toast(`Importing ${n} of ${list.length}…`, 60000);
    const id = String(raw.id || rid()).replace(/[^\w-]/g, "");
    const body = { ...raw }; delete body.id; if (!body.addedAt) body.addedAt = Date.now();
    try {
      for (const k of ["photos", "merch"]) { const out = []; for (const m of (raw[k] || [])) { const r = await fromData(m, id, k); if (r) { out.push(r); pics++; } } body[k] = out; }
      const p = await fromData(raw.poster, id, "poster"); body.poster = p ? { url: p.url, path: p.path } : null; if (p) pics++;
      await setDoc(myShow(id), body);
    } catch (e) { console.error(e); toast(`Import stopped at show ${n}: ${e.code || "error"}`, 6000); return; }
  }
  // Band lists from the backup (bucket list, follows, hidden suggestions) are added to what's already there.
  let nl = 0;
  if (data.lists && typeof data.lists === "object") {
    const add = (cur, more, key) => { const m = new Map((cur || []).map(x => [key(x), x])); for (const x of (Array.isArray(more) ? more : [])) if (x && !m.has(key(x))) { m.set(key(x), x); nl++; } return [...m.values()]; };
    const L = data.lists, patch = {
      bucket: add(bucketOf(PROFILE), L.bucket, normBand).slice(0, 50), follow: add(PROFILE.follow, L.follow, normBand).slice(-300),
      followOff: add(PROFILE.followOff, L.followOff, x => x).slice(-300), likeNo: add(PROFILE.likeNo, L.likeNo, normBand).slice(-300) };
    if (nl) try { await updateDoc(doc(fdb, "users", ME.uid), patch); Object.assign(PROFILE, patch); cacheProfile(); } catch (e) { handleWriteErr(e); nl = 0; }
  }
  toast(`Imported ${list.length} shows and ${pics} photos${nl ? ` (plus ${nl} band${nl > 1 ? "s" : ""} for your lists)` : ""}`, 4000);
}

// Cost-only import: fills ticket fields on shows already in the log. Never touches photos, notes or
// anything else, and skips a show that already has an order total so manual entries win.
async function importCosts(costs){
  const low = x => String(x || "").trim().toLowerCase();
  let added = 0, kept = 0; const missed = [];
  for (const c of costs) {
    const same = S.shows.filter(s => s.date === c.date);
    const hit = same.find(s => lineup(s).some(b => low(b) === low(c.headliner))) || same.find(s => low(s.venue) === low(c.venue)) || (same.length === 1 ? same[0] : null);
    if (!hit) { missed.push(c.date + " " + c.headliner); continue; }
    if (hit.ticketTotal != null && hit.ticketTotal !== "") { kept++; continue; }
    const qty = hit.ticketQty != null ? Number(hit.ticketQty) : (c.qty ?? null);
    const upd = { ticketTotal: Number(c.total), ticketQty: qty, ticket: perTicket({ ticketQty: qty, ticketTotal: Number(c.total) }) };
    try { await updateDoc(myShow(hit.id), upd); added++; }
    catch (e) { console.error(e); toast("Cost import stopped: " + (e.code || "error"), 6000); return; }
  }
  if (missed.length) console.warn("Pit Log cost import, no match:", missed);
  toast(`Added costs to ${added} show${added===1?"":"s"}` + (kept ? `, kept ${kept} you'd already filled in` : "") + (missed.length ? `, ${missed.length} not matched` : ""), 6000);
}

/* ---------- Auth + profile ---------- */
// The signed-out page can be pinch-zoomed like any website. Everything after it stays put, as before: the lock goes on
// here (viewport, plus nozoom for styles.css and the iPhone gesture handler), which also undoes any zoom left over.
const VIEWPORT = document.querySelector('meta[name="viewport"]'), VIEWPORT_OPEN = VIEWPORT.content;
function showOnly(id){
  for (const x of ["boot", "gate", "setup", "verify", "appRoot"]) $("#"+x).hidden = x !== id;
  const lock = id !== "gate"; document.documentElement.classList.toggle("nozoom", lock);
  VIEWPORT.content = VIEWPORT_OPEN + (lock ? ",maximum-scale=1,user-scalable=no" : "");
}
// The last profile seen on this device, so a refresh can open the app right away
// instead of waiting on the network (it's refreshed from the server straight after).
const profKey = uid => "pitlog.profile." + uid;
function cacheProfile(){ try { if (ME && PROFILE) localStorage.setItem(profKey(ME.uid), JSON.stringify(PROFILE)); } catch (_) {} }
function cachedProfile(uid){ try { const p = JSON.parse(localStorage.getItem(profKey(uid)) || "null"); return p && p.handle ? p : null; } catch (_) { return null; } }

async function doSignIn(){
  const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: "select_account" });
  $("#signinMsg").textContent = "";
  try { const r = await signInWithPopup(auth, p); $("#signinMsg").textContent = r && r.user ? "Signed in as " + (r.user.email || "you") + ", loading…" : "Popup returned no user."; }
  catch (e) {
    if (["auth/popup-blocked", "auth/operation-not-supported-in-this-environment", "auth/web-storage-unsupported"].includes(e.code)) { try { try { sessionStorage.setItem("pitlog.redirect", "1"); } catch(_){} await signInWithRedirect(auth, p); } catch (e2) { $("#signinMsg").textContent = "Sign-in failed: " + (e2.code || e2.message); } }
    else if (e.code === "auth/popup-closed-by-user" || e.code === "auth/cancelled-popup-request") $("#signinMsg").textContent = "Sign-in window closed before finishing (" + e.code + ").";
    else $("#signinMsg").textContent = e.code === "auth/unauthorized-domain" ? "This web address isn't authorized yet. Add it under Authentication → Settings → Authorized domains." : "Sign-in failed: " + (e.code || e.message);
  }
}

function showSetup(){
  showOnly("setup");
  const base = (ME.email || "").split("@")[0].toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 20);
  $("#setupName").value = (PENDING && PENDING.name) || ME.displayName || "";
  $("#setupHandle").value = (PENDING && PENDING.handle) || (base.length >= 3 ? base : "");
  if (PENDING) { PENDING = null; saveProfile(); }
}
async function saveProfile(){
  const name = $("#setupName").value.trim(), h = $("#setupHandle").value.trim().replace(/^@/, "").toLowerCase();
  const msg = $("#setupMsg"); msg.textContent = "";
  if (!name) { msg.textContent = "Add your name."; return; }
  if (!HANDLE_RE.test(h)) { msg.textContent = "Usernames are 3–20 lowercase letters, numbers or _."; return; }
  const zip = ($("#setupZip") || {}).value ? $("#setupZip").value.trim() : "";
  if (zip && !/^\d{5}$/.test(zip)) { msg.textContent = "ZIP codes are 5 digits (or leave it blank)."; return; }
  const btn = $("#setupGo"); btn.disabled = true;
  try {
    const taken = await getDoc(doc(fdb, "handles", h));
    if (taken.exists() && taken.data().uid !== ME.uid) { msg.textContent = `@${h} is taken. Try another.`; btn.disabled = false; return; }
    const prof = { name, handle: h, photoURL: ME.photoURL || "", createdAt: serverTimestamp(), seenBuild: MY_BUILD };
    const b = writeBatch(fdb);
    if (!taken.exists()) b.set(doc(fdb, "handles", h), { uid: ME.uid });
    b.set(doc(fdb, "users", ME.uid), prof);
    await b.commit();
    PROFILE = prof; cacheProfile(); S.justJoined = true; enterApp();
    // Area from sign-up: look up the ZIP and save it (100 mile radius; changeable in Settings).
    if (zip) callAccount("geoZip", { zip }).then(g => g && g.state && saveHome({ zip, lat: g.lat, lng: g.lng, state: g.state, place: g.place || "", radius: 100 })).catch(() => {});
    else try { localStorage.setItem("pitlog.areaAsk." + ME.uid, String(Date.now() + 864e5)); } catch (_) {}
  } catch (e) { console.error(e); msg.textContent = e.code === "permission-denied" ? `@${h} is taken, or the Firestore rules aren't published yet.` : "Couldn't save: " + (e.code || e.message); btn.disabled = false; }
}

function resetState(){
  UNSUBS.forEach(u => { try { u(); } catch(_){} }); UNSUBS = [];
  for (const uid of Object.keys(FR)) dropFriend(uid);
  REQ = { in: [], out: [] }; ACT = []; S.home = null; PUBH = null; S.shows = []; S.loaded = false; S.tab = "home"; S.crewSel = null;
  closeLightbox(); dropAsk(true); if (S.open) closeSheet(); $("#modalRoot").innerHTML = "";
  ME = null; PROFILE = null; db = null; assets = null;
}

/* ---------- Email confirmation (email + password sign-ups) ----------
   New email accounts confirm their address before getting in. The server emails a link to
   thepitlog.com/?mode=verifyEmail&oobCode=…, which this page applies. Google accounts are already
   confirmed. Accounts made before this step existed aren't asked. */
const VERIFY_SINCE = Date.parse("2026-11-14T09:00:00Z");
const ACCOUNT_URL = "https://us-central1-pit-log.cloudfunctions.net/account";
const isPasswordUser = u => !!u && (u.providerData || []).some(p => p && p.providerId === "password");
const newAccount = u => !!u && Date.parse((u.metadata && u.metadata.creationTime) || 0) >= VERIFY_SINCE;
const needsVerify = u => isPasswordUser(u) && !u.emailVerified && newAccount(u);
// A confirm link opened on this page: apply it right away (works signed in or out).
// ?invite=handle from a friend's text: remember it through sign-up, then send that person a crew request.
const INVITE = (() => { try {
  const q = new URLSearchParams(location.search), h = String(q.get("invite") || "").toLowerCase().replace(/^@/, "");
  if (/^[a-z0-9_]{3,20}$/.test(h)) { localStorage.setItem("pitlog.invite", h); q.delete("invite"); history.replaceState(null, "", location.pathname + (q.toString() ? "?" + q : "") + location.hash); return h; }
  return localStorage.getItem("pitlog.invite") || "";
} catch (_) { return ""; } })();
if (INVITE) { const h1 = document.querySelector(".lh1"); if (h1) h1.insertAdjacentHTML("beforebegin", `<p class="invitechip">@${INVITE.replace(/[^a-z0-9_]/g, "")} invited you to their crew</p>`); }
async function claimInvite(){
  let h = ""; try { h = localStorage.getItem("pitlog.invite") || ""; localStorage.removeItem("pitlog.invite"); } catch (_) {}
  if (!h || !PROFILE || h === PROFILE.handle) return;
  try { const hs = await getDoc(doc(fdb, "handles", h)); if (!hs.exists()) return; const uid = hs.data().uid;
    if (FR[uid] || REQ.out.some(r => r.to === uid)) return;
    await sendRequest(h);
  } catch (e) { console.error("invite", e); }
}
const VERIFY_LINK = (() => { try { const q = new URLSearchParams(location.search); return q.get("mode") === "verifyEmail" && q.get("oobCode"); } catch (_) { return null; } })();
const verifyDone = !VERIFY_LINK ? Promise.resolve(null) : applyActionCode(auth, VERIFY_LINK)
  .then(() => "ok").catch(e => (console.warn("verify", e), e.code === "auth/invalid-action-code" || e.code === "auth/expired-action-code" ? "expired" : "error"))
  .then(r => { try { history.replaceState(null, "", location.pathname); } catch (_) {} if (r === "ok") setTimeout(() => toast("Email confirmed. Welcome to the pit!", 3500), 300);
    else if (r) $("#signinMsg").textContent = r === "expired" ? "That confirm link has expired or was already used. Sign in and tap Resend for a new one." : "Couldn't confirm that link. Sign in and tap Resend."; return r; });
// Which server features are switched on (setlist.fm needs its API key). Asked once per launch.
const FEAT = { setlist: null };
// If the call fails (phone waking up, flaky signal, server cold start) it retries with backoff, and again when the
// app comes back to the foreground or Settings opens. The last answer is remembered on this device so the Admin
// entry doesn't vanish while it re-checks; the server still checks every admin action itself.
let FEAT_OK = false, FEAT_TRY = 0, FEAT_BUSY = null;
function loadFeatures(){
  if (FEAT_OK || !ME) return Promise.resolve(FEAT); if (FEAT_BUSY) return FEAT_BUSY;
  if (!FEAT.admin) try { FEAT.admin = localStorage.getItem("pitlog.adm") === ME.uid; } catch (_) {}
  FEAT_BUSY = (async () => {
    try { const j = await callAccount("features"); setArtRev(j.artRev); FEAT.setlist = !!j.setlist; FEAT.admin = !!j.admin; FEAT.pulse = j.pulse || null; FEAT_OK = true;
      try { if (FEAT.admin) localStorage.setItem("pitlog.adm", ME.uid); else localStorage.removeItem("pitlog.adm"); } catch (_) {} }
    catch (_) { if (FEAT.setlist === null) FEAT.setlist = false; if (++FEAT_TRY < 6) setTimeout(loadFeatures, Math.min(60000, 3000 * 2 ** FEAT_TRY)); }
    finally { FEAT_BUSY = null; }
    if (S.tab !== "home" || S.open) { try { if (S.open) { readForm(); renderSheet(); } else renderTab(); } catch (_) {} }
    return FEAT; })();
  return FEAT_BUSY;
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && !FEAT_OK && ME) { FEAT_TRY = 0; loadFeatures(); } });
const SOON_SETLIST = `<div class="soon"><b>Coming soon:</b> setlists from setlist.fm. We're finishing the connection, so this will switch on by itself shortly.</div>`;
async function callAccount(action, extra){
  const tok = await ME.getIdToken();
  const r = await fetch(ACCOUNT_URL, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok, ...(await appCheckHeaders()) }, body: JSON.stringify({ action, ...(extra || {}) }) });
  let j = {}; try { j = await r.json(); } catch (_) {}
  if (!r.ok) throw new Error(j.error || "HTTP " + r.status);
  return j;
}
let verifyPoll = null;
async function enterApp(){
  applyTextSize(MY().textSize);
  await verifyDone;
  if (ME && needsVerify(ME)) { try { await ME.reload(); ME = auth.currentUser || ME; } catch (_) {} }
  if (ME && needsVerify(ME)) return showVerify();
  clearInterval(verifyPoll);
  startApp();
  maybeWelcome();
}
// Welcome email for new email accounts, once they've confirmed (Google accounts get it from the server).
function maybeWelcome(){
  if (!ME || !isPasswordUser(ME) || !ME.emailVerified || !newAccount(ME) || (PROFILE && PROFILE.welcomed)) return;
  try { if (sessionStorage.getItem("pitlog.welcomed") === ME.uid) return; sessionStorage.setItem("pitlog.welcomed", ME.uid); } catch (_) {}
  ME.getIdToken(true).then(() => callAccount("welcome")).then(() => { if (PROFILE) PROFILE.welcomed = true; }).catch(e => console.warn("welcome", e));
}
function showVerify(){
  showOnly("verify");
  $("#verifyEmail").textContent = ME.email || "your email";
  $("#verifyMsg").textContent = "";
  // Confirmed on another device? Notice it without a tap.
  clearInterval(verifyPoll);
  verifyPoll = setInterval(async () => { if (document.hidden || !ME || $("#verify").hidden) return; try { await ME.reload(); } catch (_) { return; } if (!needsVerify(auth.currentUser || ME)) { ME = auth.currentUser || ME; clearInterval(verifyPoll); await ME.getIdToken(true).catch(() => {}); enterApp(); } }, 6000);
}
$("#verifyDone")?.addEventListener("click", async () => {
  const b = $("#verifyDone"); b.disabled = true; $("#verifyMsg").textContent = "Checking…";
  try { await ME.reload(); ME = auth.currentUser || ME; } catch (_) {}
  b.disabled = false;
  if (needsVerify(ME)) { $("#verifyMsg").textContent = "Not confirmed yet. Tap the button in the email first (check spam or promotions too)."; return; }
  await ME.getIdToken(true).catch(() => {}); enterApp();
});
$("#verifyResend")?.addEventListener("click", async () => {
  const b = $("#verifyResend"); b.disabled = true; $("#verifyMsg").textContent = "Sending…";
  try {
    const r = await callAccount("resend");
    $("#verifyMsg").textContent = r.verified ? "You're already confirmed. Tap \"I've confirmed it\"." : r.result === "wait" ? "We just sent one. Give it a few minutes, and check spam." : "Sent. Check your inbox.";
  } catch (e) { $("#verifyMsg").textContent = "Couldn't send right now. Try again in a minute."; }
  setTimeout(() => { b.disabled = false; }, 30000);
});
$("#verifyOut")?.addEventListener("click", () => { clearInterval(verifyPoll); signOut(auth); });

/* Your own profile, kept in step while the app is open: a setting, band or bio changed on another phone shows up here,
   and nothing this phone saves later is based on an old copy. */
function watchMe(){
  const uid = ME.uid;
  UNSUBS.push(onSnapshot(doc(fdb, "users", uid), d => {
    if (!ME || ME.uid !== uid || !d.exists() || d.metadata.fromCache) return; const n = d.data(), was = PROFILE; if (!n.handle) return;
    PROFILE = { ...n }; cacheProfile(); if (stable(JSON.parse(JSON.stringify(n))) === stable(JSON.parse(JSON.stringify(was || {})))) return;
    const a = $("#acct"); if (a) a.innerHTML = avatar(PROFILE.photoURL, PROFILE.name);
    const s = settingsOf(n), o = settingsOf(was); if (s.textSize !== o.textSize) applyTextSize(s.textSize);
    schedulePublish([...PUBLIC_KEYS].some(k => s[k] !== o[k])); rerenderSoft();
  }, () => {}));
}
function startApp(){
  db = fdb; assets = true; S.canWrite = true;
  // Account-level defaults from Settings (only the ones the person has actually set)
  const ps = (PROFILE && PROFILE.settings) || {};
  if (ps.defaultView) S.showView = ps.defaultView;
  if (ps.defaultSort && SORTS[ps.defaultSort]) S.sort = ps.defaultSort;
  if (ps.crewDefault) S.crewOn = ps.crewDefault === "on";
  showOnly("appRoot"); loadAnnounce();
  const a = $("#acct"); a.hidden = false; a.innerHTML = avatar(PROFILE.photoURL, PROFILE.name);
  $("#searchBtn").hidden = false; $("#bellBtn").hidden = false;
  $("#addBtn").hidden = false;
  syncSearchFields();
  const back = placeToRestore(); if (back) S.tab = back.tab;
  // Remember this device's time zone so emails arrive at 6 PM / Sunday morning local time.
  try { const tz = Intl.DateTimeFormat().resolvedOptions().timeZone; if (tz && (PROFILE.settings || {}).tz !== tz) { PROFILE.settings = { ...(PROFILE.settings || {}), tz }; updateDoc(doc(fdb, "users", ME.uid), { "settings.tz": tz }).catch(() => {}); } } catch (_) {}
  render(); watchMe();
  // Shows not loaded after 10 seconds while online: switch to safe mode (see 00-core) and reload once.
  const timer = setTimeout(() => {
    if (S.loaded) return;
    let tried = false; try { tried = sessionStorage.getItem("pitlog.dbSafeTried") === "1"; } catch (_) {}
    if (!DB_SAFE && !tried && navigator.onLine !== false) {
      try { localStorage.setItem("pitlog.dbSafe", String(Date.now() + 864e5)); sessionStorage.setItem("pitlog.dbSafeTried", "1"); } catch (_) {}
      logError("Shows didn't load in 10s; switched to safe mode", "load"); setTimeout(() => location.reload(), 400); return;
    }
    S.slow = true; render();
  }, 10000);
  UNSUBS.push(onSnapshot(myShows(), { includeMetadataChanges: false }, snap => {
    S.shows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    if (!snap.metadata.fromCache || S.shows.length) { const first = !S.loaded; S.loaded = true; S.slow = false; clearTimeout(timer); if (first) setTimeout(restorePlace2, 0); }
    if (friendList().some(f => f.family)) scheduleFamilySync();
    // Only redraw an open show when its photos/poster changed underneath it; otherwise leave
    // the form alone so nothing being typed gets lost or loses focus.
    let redraw = false;
    if (S.open && !S.openFriend && S.open !== "__new" && draft && !busy()) {
      const fresh = S.shows.find(x => x.id === S.open);
      if (fresh && ["poster","photos","merch"].some(k => JSON.stringify(fresh[k] ?? null) !== JSON.stringify(draft[k] ?? null))) {
        readForm(); for (const k of ["poster","photos","merch"]) draft[k] = fresh[k]; redraw = true;
      }
    }
    renderNext(); updateAcctBadge(); if (!WN_DONE) setTimeout(maybeWhatsNew, 1500); clearTimeout(checkNewPatches.t); checkNewPatches.t = setTimeout(checkNewPatches, 1600);
    schedulePublish();
    if (!S.open) renderTab(); else if (redraw || busy()) { readForm(); renderSheet(); }
  }, err => { clearTimeout(timer); S.loaded = true; S.error = err.code === "permission-denied" ? "Your log is blocked — the Firestore rules aren't published yet." : "The log couldn't load. Reload to try again."; render(); }));
  const reqs = (field, key) => onSnapshot(query(collection(fdb, "friendRequests"), where(field, "==", ME.uid)), snap => {
    REQ[key + "Ok"] = true; REQ[key] = snap.docs.map(d => ({ id: d.id, ...d.data(), saving: !!(d.metadata && d.metadata.hasPendingWrites) })); syncFriends(); updateCrewBadge();
  }, err => console.error("requests", err));
  UNSUBS.push(reqs("to", "in"), reqs("from", "out"));
  watchActivity(); watchBlocks(); watchPlans(); watchChats(); watchNameAsk(); watchMyTop5(); watchWear(); HOME_READY.p = loadHome();
  setTimeout(claimInvite, 3000); if (S.justJoined) setTimeout(maybeFirst, 400); setTimeout(loadFeatures, 1200);
  if (START_GO) setTimeout(() => goTo(START_GO), 1800);
}
function updateCrewBadge(){ updateAcctBadge(); const n = REQ.in.filter(r => r.status === "pending").length
  + (ME ? friendList().filter(f => f.famState === "pending" && f.famBy && f.famBy !== ME.uid).length : 0); $("#tab-crew .bslot").innerHTML = n ? `<span class="badge-n">${n}</span>` : ""; $("#tab-crew").setAttribute("aria-selected", S.tab === "crew"); navArrows(); }

$("#signinBtn").addEventListener("click", doSignIn);

/* ---------- Email + password ---------- */
let AUTHMODE = "in", PENDING = null;
function setAuthMode(m){
  AUTHMODE = m;
  document.querySelectorAll("[data-authmode]").forEach(b => b.setAttribute("aria-pressed", b.dataset.authmode === m));
  document.querySelectorAll("#emailForm .up-only").forEach(el => el.hidden = m !== "up");
  $("#emailGo").textContent = m === "up" ? "Create account" : "Sign in";
  $("#forgotBtn").hidden = m === "up";
  $("#auPass").autocomplete = m === "up" ? "new-password" : "current-password";
  $("#signinMsg").textContent = "";
}
document.querySelectorAll("[data-authmode]").forEach(b => b.addEventListener("click", () => setAuthMode(b.dataset.authmode)));
// Landing page buttons jump to the sign-in box, already on the right tab.
document.querySelectorAll("[data-goauth]").forEach(b => b.addEventListener("click", () => {
  setAuthMode(b.dataset.goauth);
  const j = document.getElementById("join"); if (j) j.scrollIntoView({ behavior: "smooth", block: "start" });
  setTimeout(() => { const f = document.getElementById(b.dataset.goauth === "up" ? "auName" : "auEmail"); if (f) f.focus({ preventScroll: true }); }, 450);
}));
const AUTH_MSG = {
  "auth/invalid-email": "That email address doesn't look right.",
  "auth/missing-password": "Enter your password.",
  "auth/weak-password": "Use at least 6 characters for your password.",
  "auth/email-already-in-use": "There's already an account with that email. Sign in instead, or use the Google button if you signed up with Google.",
  "auth/invalid-credential": "Email or password is wrong. If you signed up with Google, use the Google button.",
  "auth/wrong-password": "Email or password is wrong.",
  "auth/user-not-found": "No account with that email yet. Tap Create account.",
  "auth/too-many-requests": "Too many tries. Wait a minute, or reset your password.",
  "auth/operation-not-allowed": "Email sign-in isn't switched on yet (Firebase → Authentication → Sign-in method → Email/Password).",
  "auth/network-request-failed": "No connection. Check your signal and try again."
};
const authErr = e => AUTH_MSG[e && e.code] || ("Sign-in failed: " + ((e && (e.code || e.message)) || "unknown error"));
$("#emailForm").addEventListener("submit", async ev => {
  ev.preventDefault();
  const msg = $("#signinMsg"), btn = $("#emailGo");
  const email = $("#auEmail").value.trim(), pass = $("#auPass").value;
  msg.textContent = "";
  if (!email || !pass) { msg.textContent = "Enter your email and password."; return; }
  if (AUTHMODE === "up") {
    const name = $("#auName").value.trim(), h = $("#auHandle").value.trim().replace(/^@/, "").toLowerCase();
    if (!name) { msg.textContent = "Add your name."; return; }
    if (!HANDLE_RE.test(h)) { msg.textContent = "Usernames are 3–20 lowercase letters, numbers or _."; return; }
    if (pass.length < 6) { msg.textContent = "Use at least 6 characters for your password."; return; }
    if (pass !== $("#auPass2").value) { msg.textContent = "Passwords don't match."; return; }
    btn.disabled = true; PENDING = { name, handle: h };
    try { const cred = await createUserWithEmailAndPassword(auth, email, pass); try { await updateProfile(cred.user, { displayName: name }); } catch (_) {} }
    catch (e) { PENDING = null; msg.textContent = authErr(e); }
    btn.disabled = false;
  } else {
    btn.disabled = true;
    try { await signInWithEmailAndPassword(auth, email, pass); }
    catch (e) { msg.textContent = authErr(e); }
    btn.disabled = false;
  }
});
$("#forgotBtn").addEventListener("click", async () => {
  const email = $("#auEmail").value.trim(), msg = $("#signinMsg");
  if (!email) { msg.textContent = "Type your email above, then tap Forgot password again."; return; }
  try { await sendPasswordResetEmail(auth, email); msg.textContent = "If that email has an account, a reset link is on its way. Check spam too."; }
  catch (e) { msg.textContent = authErr(e); }
});
if (/; wv\)|FBAN|FBAV|Instagram|Line\/|GSA\//.test(navigator.userAgent) || (document.referrer && !document.referrer.includes(location.host) && window.matchMedia("(display-mode: browser)").matches && /Android/.test(navigator.userAgent) && !window.chrome)) $("#inapp").hidden = false;
getRedirectResult(auth).catch(e => { if ($("#signinMsg")) $("#signinMsg").textContent = "Sign-in failed: " + (e.code || e.message); });
/* The floating + button slides away while you scroll down a list (so it never sits on top of what you're
   reading) and comes back as soon as you scroll up or stop near the top. */
{ let lastY = window.scrollY, fabT = 0;
  window.addEventListener("scroll", () => { const y = window.scrollY, b = document.querySelector("nav.tabs .add"); if (!b) return;
    if (y > lastY + 6 && y > 160) b.classList.add("fabhide"); else if (y < lastY - 6 || y < 160) b.classList.remove("fabhide");
    lastY = y; clearTimeout(fabT); fabT = setTimeout(() => b.classList.remove("fabhide"), 1400); }, { passive: true }); }
// Desktop: the header row gets its backdrop once the page scrolls under it.
window.addEventListener("scroll", () => document.body.classList.toggle("hstuck", window.scrollY > 12), { passive: true });
/* ---------- Usage counter (private) ----------
   One ping when the app opens and one when it's put away: a random ID for this browser (not your account),
   which screens were opened, the site that linked here, and phone or desktop. Only the site owner sees totals. */
const HIT_URL = "https://us-central1-pit-log.cloudfunctions.net/hit";
const TRK = { s: {}, opened: false, last: "" };
function visitorId(){ try { let v = localStorage.getItem("pitlog.vid"); if (!v) { v = (rid() + rid()).replace(/[^\w]/g, ""); localStorage.setItem("pitlog.vid", v); } return v; } catch (_) { return TRK.vid || (TRK.vid = (rid() + rid()).replace(/[^\w]/g, "")); } }
function hitSend(body){
  if (!/^https:/.test(location.protocol) && !/^localhost$/.test(location.hostname)) return;
  const b = JSON.stringify({ v: visitorId(), ...body });
  try { if (navigator.sendBeacon && navigator.sendBeacon(HIT_URL, new Blob([b], { type: "text/plain" }))) return; } catch (_) {}
  try { fetch(HIT_URL, { method: "POST", body: b, keepalive: true, headers: { "Content-Type": "text/plain" } }).catch(() => {}); } catch (_) {}
}
function trackOpen(signedIn, uid){
  if (TRK.opened) { if (uid && TRK.who !== uid) { TRK.who = uid; hitSend({ t: "who", a: uid }); } return; } TRK.opened = true; TRK.who = uid || "";
  let ref = ""; try { const r = document.referrer && new URL(document.referrer); if (r && r.hostname !== location.hostname) ref = r.hostname; } catch (_) {}
  const pwa = (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
  hitSend({ t: "open", u: !!signedIn, ...(uid ? { a: uid } : {}), m: /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent), pwa, r: ref });
}
function trackScreen(name){ if (!name || name === TRK.last) return; TRK.last = name; TRK.s[name] = (TRK.s[name] || 0) + 1; }
function flushScreens(){ if (!Object.keys(TRK.s).length) return; const s = TRK.s; TRK.s = {}; hitSend({ t: "screens", s }); }
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushScreens(); });
window.addEventListener("pagehide", flushScreens);

onAuthStateChanged(auth, async user => {
  trackOpen(!!user, user && user.uid); if (!user) trackScreen("landing");
  let wasRedirect = false; try { wasRedirect = sessionStorage.getItem("pitlog.redirect") === "1"; sessionStorage.removeItem("pitlog.redirect"); } catch(_){}
  if (!user) {
    resetState(); showOnly("gate");
    if (wasRedirect) $("#signinMsg").textContent = "Sign-in didn't finish. This browser blocked it. Open this page in Chrome (⋮ → Open in Chrome) or Safari and try again.";
    return;
  }
  ME = user;
  $("#signinMsg").textContent = "Signed in as " + (user.email || "you") + ". Opening your log…";
  const cached = !wasRedirect && cachedProfile(user.uid);
  if (cached) {
    // Open straight away from the saved profile, then quietly swap in the server copy.
    PROFILE = cached; enterApp();
    getDoc(doc(fdb, "users", user.uid)).then(p => { if (p.exists() && p.data().handle && ME && ME.uid === user.uid) { PROFILE = { ...p.data() }; cacheProfile(); const a = $("#acct"); if (a) a.innerHTML = avatar(PROFILE.photoURL, PROFILE.name); } }).catch(() => {});
    return;
  }
  if ($("#boot").hidden) showOnly("gate");
  try {
    const p = await Promise.race([
      getDoc(doc(fdb, "users", user.uid)),
      new Promise((_, rej) => setTimeout(() => rej({ code: "timeout" }), 12000))
    ]);
    if (p.exists() && p.data().handle) { PROFILE = p.data(); cacheProfile(); enterApp(); }
    else showSetup();
  } catch (e) {
    console.error(e); showSetup();
    const why = e.code === "permission-denied" ? "Firestore rules aren't published yet (Firestore → Rules → paste → Publish)."
      : e.code === "timeout" || e.code === "unavailable" || e.code === "failed-precondition" ? "Can't reach the database \"" + DB_ID + "\". Check it exists under Databases & Storage → Firestore and its Rules are published."
      : e.code === "not-found" ? "No Firestore database yet: Databases & Storage → Firestore → Create database."
      : "Database error: " + (e.code || e.message);
    showOnly("gate"); $("#signinMsg").textContent = why; return;
  }
});

if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));


/* ---------- Phone notifications (web push via Firebase Cloud Messaging) ---------- */
const VAPID = "BJz9SJHsKI4UKAejmHlehVPTEtzI0zudMDB7NACPDQeO8GSiRIZzGGvp7I6648B4a33L9P7IHo-u5-V8L27dK6w";
const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const IS_IOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const IS_STANDALONE = !!(window.navigator.standalone || (window.matchMedia && matchMedia("(display-mode: standalone)").matches));
const pushOnHere = () => { try { return !!localStorage.getItem("pitlog.pushTok") && Notification.permission === "granted"; } catch (_) { return false; } };
function pushBlock(){
  let state;
  if (IS_IOS && !IS_STANDALONE) state = `<div class="ro">On iPhone, notifications only work from the home-screen app. In Safari tap <b>Share → Add to Home Screen</b>, open Pit Log from there, and turn them on in this spot.</div>`;
  else if (!pushSupported()) state = `<div class="ro">This browser can't show notifications. Try Chrome on Android, or the home-screen app on iPhone.</div>`;
  else if (Notification.permission === "denied") state = `<div class="ro">Notifications are blocked for Pit Log on this phone. Allow them in your phone's settings for this app, then come back here.</div>`;
  else if (pushOnHere()) state = `<div class="pushon"><b>✓ On for this phone.</b> <button class="linkbtn" data-pushoff>Turn off here</button> · <button class="linkbtn" data-pushtest>Send a test</button></div>`;
  else state = `<button class="btn red" data-pushon>Turn on notifications on this phone</button>`;
  return `<div class="ro" style="margin:4px 0 10px">Alerts on this phone's lock screen, even when Pit Log is closed. Each phone is turned on separately. Pick what's worth a buzz below; everything else stays in email.</div>${state}<div style="height:10px"></div>`;
}
async function messagingMod(){ return await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging.js"); }
async function enablePush(){
  if (!pushSupported()) { toast("This browser can't show notifications"); return; }
  const perm = await Notification.requestPermission();
  if (perm !== "granted") { toast(perm === "denied" ? "Notifications are blocked. Allow them in your phone's settings." : "Notifications not turned on"); rerenderSettingsish(); return; }
  try {
    toast("Turning on notifications…", 4000);
    const reg = await navigator.serviceWorker.register("./sw.js"); await navigator.serviceWorker.ready;
    const { getMessaging, getToken } = await messagingMod();
    const token = await getToken(getMessaging(app), { vapidKey: VAPID, serviceWorkerRegistration: reg });
    if (!token) throw new Error("no token");
    let h1 = 0x811c9dc5, h2 = 0x9e3779b9; for (let i = 0; i < token.length; i++) { const c = token.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 ^ c, 2246822519); }
    const id = (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0"); // one doc per phone token
    await setDoc(doc(fdb, "users", ME.uid, "push", id), { token, ua: navigator.userAgent.slice(0, 160), at: serverTimestamp() });
    await updateDoc(doc(fdb, "users", ME.uid), { pushOn: true });
    try { localStorage.setItem("pitlog.pushTok", token); localStorage.setItem("pitlog.pushId", id); } catch (_) {}
    toast("Notifications on 🤘", 2500);
  } catch (e) { console.error("push", e); logError(String((e && e.message) || e), "enablePush"); toast("Couldn't turn on notifications. Try again in a minute.", 4000); }
  rerenderSettingsish();
}
async function disablePush(){
  let id = ""; try { id = localStorage.getItem("pitlog.pushId") || ""; localStorage.removeItem("pitlog.pushTok"); localStorage.removeItem("pitlog.pushId"); } catch (_) {}
  try { const { getMessaging, deleteToken } = await messagingMod(); await deleteToken(getMessaging(app)); } catch (_) {}
  if (id) try { await deleteDoc(doc(fdb, "users", ME.uid, "push", id)); } catch (_) {}
  toast("Notifications off for this phone"); rerenderSettingsish();
}
async function testPush(){
  try { const reg = await navigator.serviceWorker.ready; await reg.showNotification("Pit Log 🤘", { body: "This is what an alert looks like on this phone.", icon: "icons/icon-192.png", badge: "icons/favicon-64.png", tag: "test" }); }
  catch (_) { toast("Couldn't show a test notification"); }
}
// Notification taps land on ?go=… (or arrive as a message when the app is already open).
function goTo(url){
  let q; try { q = new URL(url, location.href).searchParams; } catch (_) { return; }
  const go = q.get("go"); if (!go || !ME || !PROFILE) return;
  if (go === "tags" || go === "inbox") { S.tab = "inbox"; renderTab(); window.scrollTo(0, 0); }
  else if (go === "disc" && (q.get("b") || q.get("m"))) { S.disc = { ...S.disc, view: "up", mode: q.get("m") === "mine" ? "mine" : "all", q: q.get("b") || "", st: S.home ? "near" : "", g: "", minDates: 1, sort: "listed" }; S.tab = "disc"; renderTab(); window.scrollTo(0, 0); } // a new-tour-dates alert
  else if (go === "crew" || go === "disc") { S.tab = go; renderTab(); }
  else if (go === "chat") { const id = q.get("c"); let n = 0; const open = () => { if (!CHATS.some(c => c.id === id) && n++ < 16) { setTimeout(open, 400); return; } if (CHATS.some(c => c.id === id)) goChat(id); else { S.tab = "inbox"; renderTab(); toast("That chat has cleared, or you left it"); } }; open(); }
  else if (go === "poster") openPosterOffer(q.get("s"));
  else if (go === "backfill") startBackfill();
  else if (go === "gift") { // the Dec 26 alert: search every upcoming show, one tap to add
    if (S.open) return; S.disc = { ...S.disc, view: "up", mode: "all", q: "", st: "", g: "", minDates: 1, sameTour: true, gift: true }; S.tab = "disc"; renderTab(); window.scrollTo(0, 0); setTimeout(() => { const i = $("#dq"); if (i) i.focus({ preventScroll: true }); }, 60); }
  else if (go === "top5") { const y = q.get("y") || String(top5Year() || parse(todayISO).y - 1); let n = 0; // wait for shows and picks to load
    const open = () => { if ((!S.loaded || !TOP5.loaded) && n++ < 20) { setTimeout(open, 500); return; } S.tab = "home"; renderTab(); if (q.get("pick") && !top5Of(ME.uid, y).length) openTop5Pick(y); else openTop5View(q.get("o") && q.get("o") !== ME.uid && FR[q.get("o")] ? q.get("o") : null, y); }; open(); }
  else if (go === "wrapped") { S.tab = "home"; renderTab(); openWrapped(wrapYear() || parse(todayISO).y); }
  else if (go === "showday") { S.tab = "showday"; renderTab(); window.scrollTo(0, 0); }
  else if (go === "show") { const o = q.get("o"), id = q.get("s"); if (o === ME.uid && showsToday().some(x => x.id === id)) { S.showDayId = id; S.tab = "showday"; renderTab(); return; } if (o === ME.uid) { if (S.shows.some(x => x.id === id)) { S.tab = "shows"; renderTab(); openSheet(id); } } else { let n = 0; const open = () => { const f = FR[o]; if (f && (f.shows || []).some(x => x.id === id)) openFriendSheet(o, id); else if (n++ < 16) setTimeout(open, 400); else toast("That show isn't available anymore"); }; open(); } }
}
if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", e => { if (e.data && e.data.go) goTo(e.data.go); });
const START_GO = (() => { try { const q = new URLSearchParams(location.search); if (!q.get("go")) return ""; const u = location.href; q.delete("go"); q.delete("o"); q.delete("s"); q.delete("c"); q.delete("b"); q.delete("m"); history.replaceState(null, "", location.pathname + (q.toString() ? "?" + q : "") + location.hash); return u; } catch (_) { return ""; } })();
function pushClick(t){
  if (t.hasAttribute("data-pushon")) { enablePush(); return true; }
  if (t.hasAttribute("data-pushoff")) { disablePush(); return true; }
  if (t.hasAttribute("data-pushtest")) { testPush(); return true; }
  return false;
}

/* ---------- What's new ----------
   One line per change people would notice, newest first. A fix only gets a line when it ships on a later day
   than the feature it fixes (same-day polish is part of the feature). b = the build it shipped in.
   Every build, user-facing or not (including removals), also gets an entry in version-history.html. */
const WHATS_NEW = [
  { b: 182, date: "2026-12-29", icon: "🩸", t: "Shows that made me", d: "Pin up to three shows to your profile: the nights that made you the fan you are. And wear up to three of your patches next to your name. Who sees them follows your privacy settings.", go: "me" },
  { b: 182, date: "2026-12-29", icon: "🪪", t: "Your name, the way you typed it", d: "Your crew now sees your name exactly as it is on your profile, last name included if you added one. People outside your crew still see your first name and last initial, or your username. Change it under Edit profile.", go: "crew" },
  { b: 181, date: "2026-12-29", icon: "🔒", t: "Private means private, right away", d: "If your upcoming shows are hidden, tonight's stays hidden too, until the day after. Changing who sees your shows takes effect at once, even if you close the app, and \"View public profile\" always shows what others see." },
  { b: 174, date: "2026-12-27", icon: "🤘", t: "Names in your crew", d: "Tags, chats and ratings now show names instead of a mix of names and @usernames. Tap someone under \"Went with\" to open their profile. If you picked username, you still show that way outside your crew. Change it under Edit profile.", go: "crew" },
  { b: 173, date: "2026-12-27", icon: "💬", t: "Show chats stay open", d: "Chats no longer close or clear after the show. Keep talking about the night, or start a chat for a show you've already been to.", go: "shows" },
  { b: 172, date: "2026-12-27", icon: "🎟️", t: "Show pages, before and after", d: "Redone around when you open them. Before a show: your plan, tickets and crew chat up top. On the day: getting in, the lineup and quick ratings. After: ratings, photos and the setlist first, so it's easier to look back on what you logged.", go: "shows" },
  { b: 169, date: "2026-12-24", icon: "✉️", t: "Bucket list dates by email", d: "No phone alerts? When a bucket list band lists a date near you, you'll get an email right away. Turn it off in Settings → Email." },
  { b: 168, date: "2026-12-24", icon: "🔥", t: "Choose your tour date alerts", d: "Bucket list bands alert you right away. Bands you follow and bands you've seen come in one summary on Sunday. Change any of them in Settings → Phone notifications." },
  { b: 165, date: "2026-12-23", icon: "🤘", t: "Band logos", d: "Bands with a logo now show it on lists, on their page and on shows without a tour poster. Posters still come first.", go: "stats" },
  { b: 163, date: "2026-12-23", icon: "🎶", t: "Every band, venue and song", d: "Stats now opens full lists of every band you've seen, every venue you've been to and every song you've heard live. Band photos throughout. Tap a song for the nights you heard it. Band pages link to the songs you've heard them play.", go: "stats" },
  { b: 162, date: "2026-12-22", icon: "🎸", t: "See who else is playing", d: "Tap the i on any show in Just announced or Discover for the full bill. Tap a band to open its page.", go: "home" },
  { b: 161, date: "2026-12-22", icon: "🏠", t: "A new Home", d: "Swipe through your crew's top 5s of the year and add your own. Below that: shows to rate, tags to answer, spare tickets and chats, what your crew's been up to, and shows just announced near you. Your recap has its own page now, and going back returns you to where you were.", go: "home" },
  { b: 159, date: "2026-12-22", icon: "🔎", t: "Match the crew you already have", d: "Typed your friends' names before they joined? Settings → Crew names in your log finds the likely matches and goes through them with you.", go: "me:crewnames" },
  { b: 158, date: "2026-12-22", icon: "🏷️", t: "Is that Bob in your log?", d: "When someone new joins your crew, you'll be asked if they're one of the names you've already typed, with the most likely at the top (Bob, Bobby and Rob can all be Robert). Tick them and every one of those shows gets tagged." },
  { b: 155, date: "2026-12-22", icon: "💬", t: "Show chat", d: "One thread per night for everyone going. Open it from any upcoming show: sort out rides and doors, pin the plan at the top, and mute or leave whenever." },
  { b: 155, date: "2026-12-22", icon: "🎟️", t: "Got an extra ticket?", d: "Open an upcoming show and tap \"I have an extra ticket\". Your crew gets an alert, anyone can say they want it, and you pick who it goes to." },
  { b: 155, date: "2026-12-22", icon: "🚫", t: "Know when a show's cancelled or moved", d: "If a show in your log is cancelled, postponed or moved on Ticketmaster, you'll get an alert that day. Cancelled nights don't count in your stats, and a new date is one tap to update. You can mark one cancelled yourself too, and crew with the same show are told." },
  { b: 155, date: "2026-12-22", icon: "🏚️", t: "Shows that aren't on Ticketmaster", d: "Add a basement show or small-room gig with its ticket link and it shows up in your crew's Discover too, marked with who added it." },
  { b: 155, date: "2026-12-22", icon: "🤘", t: "The morning after, and replies", d: "The day after a show you'll get a nudge to rate it and add photos while it's fresh. And when someone replies in a comment thread you're part of, you'll know. Pick which alerts you want in Settings → Phone notifications." },
  { b: 154, date: "2026-12-22", icon: "🔒", t: "Upcoming shows are Crew only", d: "People outside your crew no longer see where you'll be unless you choose Public in Settings → Privacy." },
  { b: 149, date: "2026-12-18", icon: "📅", t: "Easier years on your Shows list", d: "Logged 5 or more years? Step through them with the arrows or tap the year to jump straight to one. Only years you have shows in are listed. Prefer one long list? Filter → One list, all years, with a break at each year." },
  { b: 146, date: "2026-12-17", icon: "🏆", t: "Your top 5 of the year", d: "Rank the five best nights of your year from Home or Stats. Your crew sees your picks in their feed, and you can compare lists: nights you both picked, bands in both, and a match score. Older years can be ranked too." },
  { b: 141, date: "2026-12-13", icon: "★", t: "Follow or bucket list any band", d: "Every band now has Follow and Bucket list buttons, in Discover → Bands, on band pages and in You might like. Follow gets you their new tour dates near you. Bucket list does the same and keeps them at the top of every list. Your Following list is on your profile." },
  { b: 137, date: "2026-12-13", icon: "📰", t: "A livelier crew feed", d: "See when your crew rates a show, adds photos or a tour poster, or just saw a band, and sort the feed by most recent, most relevant, or show date either way." },
  { b: 137, date: "2026-12-13", icon: "🖼️", t: "Tour posters from anyone who was there", d: "If someone outside your crew logged the same tour with a poster, you'll be offered it. Sharing your username on posters you share is up to you in Settings → Privacy." },
  { b: 136, date: "2026-12-13", icon: "🎪", t: "Festivals done right", d: "Log a festival as one entry with the whole bill, put bands on their day, then tick the sets you actually saw. Only those count in your stats, and nothing counts until you've ticked them." },
  { b: 133, date: "2026-12-13", icon: "📆", t: "Your shows in your calendar, always up to date", d: "Settings → Your data has a private calendar link for Google, Apple or Outlook that updates itself. There's also a spreadsheet download of your whole log.", go: "me:data" },
  { b: 133, date: "2026-12-13", icon: "🔥", t: "Firsts, streaks and a live setlist", d: "Stats shows your longest streaks and first-timers, show pages say when you last saw each band, and on show day you can tap songs as they're played." },
  { b: 133, date: "2026-12-13", icon: "📸", t: "Photos find their show", d: "Add photos from the Vault and each one goes to the show on the day it was taken." },
  { b: 132, date: "2026-12-13", icon: "🎫", t: "Know where your tickets are", d: "Note where you bought tickets for a show and save a screenshot or PDF for reference. On show day, one tap opens the seller's app or site, where your real ticket lives. The week of the show you'll also see the weather there." },
  { b: 131, date: "2026-12-13", icon: "🏟️", t: "Venue pages", d: "Tap a venue anywhere for your nights there, the bands you've seen there, your crew, your photos, directions and what's coming up." },
  { b: 131, date: "2026-12-13", icon: "★", t: "Follow bands", d: "Follow a band from its page to get new tour dates near you on your phone. Bands you rate 4+ skulls are followed for you." },
  { b: 130, date: "2026-12-13", icon: "⏪", t: "Catch up on years of shows", d: "In Discover → Past shows, tick every night you were at and add them all at once, with the full bill and setlists. New here? Get started walks you through it.", go: "backfill" },
  { b: 129, date: "2026-12-13", icon: "🧹", t: "A cleaner look", d: "The countdown lives on Home, buttons and messages are easier to read, band names open their band page, and long show pages get jump links to the setlist, photos and comments." },
  { b: 118, date: "2026-12-09", icon: "🚌", t: "Who they've toured with", d: "Band pages now list the bands they've shared a tour with, by number of tours. Tap one to see which tours, then jump to the full list of dates in Discover." },
  { b: 116, date: "2026-12-09", icon: "📍", t: "Tours near you, anywhere in the US", d: "Discover now covers every state. Set your ZIP and how far you'll travel, and Discover and bucket list tour alerts stick to shows you can actually get to. New to an area? Its dates load right away." },
  { b: 108, date: "2026-12-08", icon: "🖼️", t: "Tour posters from your crew", d: "When someone in your crew adds a poster for a tour you logged without one, you get a notification and a Poster available tag on that show. Tap to preview it, then use it or say No thanks. Posters already in your crew's logs are waiting for you now too.", go: "inbox" },
  { b: 106, date: "2026-12-08", icon: "🔎", t: "Find the right night", d: "In Discover → Past shows, tap ⓘ Who played on any night to see everyone on the bill. Search more than one band at once with + Add another band, and choose whether to see only the nights they played together or all of their shows." },
  { b: 104, date: "2026-12-07", icon: "🖼️", t: "Show covers and the Wall", d: "Your shows now lead with a picture: the tour poster, or the headliner's band photo when there isn't one. Want your own shot instead? Open any of your photos and tap Use as cover. Switch Shows to Wall to scroll back through your nights as a gallery.", hero: true },
  { b: 102, date: "2026-12-07", icon: "✍️", t: "Shows fill themselves in", d: "Adding a past show? Enter the date and a band, and Pit Log finds that night on setlist.fm: tap Use to fill in the venue, city, tour and everyone on the bill. Or skip the typing: past and upcoming shows are on Discover, ready to add in one tap." },
  { b: 101, date: "2026-12-07", icon: "📜", t: "Community rules", d: "Pit Log now has short community rules: be real, be decent, only post what's yours. Find them in Settings → Help & feedback, and on every report." },
  { b: 99, date: "2026-12-07", icon: "🖥️", t: "Made for big screens", d: "On a computer, Pit Log now uses the whole screen: Home gets a side column, shows open in a panel beside your list, Discover and Stats spread into grids, and Crew shows your list and a friend's profile side by side. Phones are unchanged.", hero: true },
  { b: 98, date: "2026-12-07", icon: "🔗", t: "Link MerchBabes", d: "Settings → Linked sites shows whether your log is linked to MerchBabes, the fan-to-fan merch board, and lets you unlink. Only show listings ever sync.", go: "me:linked" },
  { b: 95, date: "2026-12-07", icon: "👥", t: "A tidier Crew page", d: "Add friends and send invites from one + Add button. Big crews get search and sorting, and sent requests fold away.", go: "crew" },
  { b: 94, date: "2026-12-07", icon: "🤝", t: "Together, fixed up", d: "On a crew member's profile, Together now shows their log of each night you shared, with a one-tap button to tag each other.", go: "crew" },
  { b: 92, date: "2026-12-05", icon: "💡", t: "You might like", d: "Home suggests bands your crew rates 4 skulls or more, from people who rate the same bands highly as you. Add one to your bucket list in a tap, or hide it for good.", go: "home" },
  { b: 91, date: "2026-12-05", icon: "🗺️", t: "Venue map fixed", d: "The map in Stats now shows streets and cities behind your venue dots.", go: "stats:map" },
  { b: 86, date: "2026-12-04", icon: "🙋", t: "Who's in?", d: "Ask your crew who's going to a show, from Discover or any upcoming show. They answer Going, Maybe or Can't, and you see everyone's answer in one place.", go: "inbox", hero: true },
  { b: 86, date: "2026-12-04", icon: "📼", t: "On this day", d: "Home shows the shows you saw on today's date in past years, with an optional morning notification.", go: "home" },
  { b: 86, date: "2026-12-04", icon: "🗺️", t: "Venue map", d: "Stats has a map of every venue you've been to. Bigger dots mean more shows.", go: "stats:map" },
  { b: 86, date: "2026-12-04", icon: "🏆", t: "Crew milestones", d: "The crew feed calls out big nights: someone's 50th show, or their 5th time seeing a band." },
  { b: 86, date: "2026-12-04", icon: "🤝", t: "Went together?", d: "If someone in your crew logged the same show on their own, we'll offer to tag them so it shows you went together." },
  { b: 86, date: "2026-12-04", icon: "🎧", t: "Setlists to Spotify", d: "Tap any song in a setlist to play it on Spotify, or copy the whole set to build a playlist." },
  { b: 85, date: "2026-12-04", icon: "🧭", t: "Bands and Past shows, tidied up", d: "Discover's Bands and Past shows views now match the cleaner Tours view: one search line and swipeable filters.", go: "disc:bands" },
  { b: 85, date: "2026-12-04", icon: "⏳", t: "Crew request reminders", d: "If a crew request sits for a week, we'll send one friendly reminder so it doesn't get lost." },
  { b: 85, date: "2026-12-04", icon: "📱", t: "Room to breathe", d: "The + button no longer covers the bottom of lists, and older photos now load faster in the Vault and feed." },
  { b: 84, date: "2026-12-04", icon: "🎶", t: "Songs heard live", d: "Stats → Bands now shows your most-heard songs live, from your shows' setlists.", go: "stats" },
  { b: 84, date: "2026-12-04", icon: "🙈", t: "What they've been playing", d: "Band pages can show a band's latest setlist and most-played songs. It stays hidden until you tap it, so no spoilers." },
  { b: 83, date: "2026-12-04", icon: "🎤", t: "Setlists, smoother", d: "Get the setlist works on the first tap now. If anyone already pulled a show's setlist, yours fills in when you open it, and recent shows fill in on their own once the setlist is posted." },
  { b: 82, date: "2026-12-04", icon: "🧭", t: "Cleaner Discover", d: "Search and a Filters button up top, one swipeable row of band filters, and tidier tour cards. Where, sort, genre and tour size are all in Filters.", go: "disc" },
  { b: 82, date: "2026-12-04", icon: "📍", t: "Smarter \"venues you've been to\"", d: "Now checks the city and state too, so a Fillmore in another city no longer counts." },
  { b: 81, date: "2026-12-04", hero: true, pin: true, icon: "🎤", t: "Setlists are live!", d: "setlist.fm is connected. Get the full setlist for any past show, search old tours in Discover → Past shows, and import your setlist.fm history in Settings.", go: "disc:past" },
  { b: 81, date: "2026-12-04", icon: "📝", t: "Missing setlists", d: "If a band's set isn't on setlist.fm yet, the show says so, links you to add it, and can check again later." },
  { b: 79, date: "2026-11-24", icon: "🩹", t: "Crew names and photos fixed", d: "Crew members who changed their name, username or photo now show up correctly for everyone.", go: "crew" },
  { b: 78, date: "2026-11-23", icon: "📊", t: "Stats: see it all", d: "A new All view shows every stat on one page, and Bands now counts the bands you've seen more than once.", go: "stats" },
  { b: 78, date: "2026-11-23", icon: "📲", t: "Alerts and home screen tips", d: "Activity reminds you to turn on phone alerts and shows how to add Pit Log to your home screen." },
  { b: 78, date: "2026-11-23", icon: "⚡", t: "Faster all around", d: "Quicker start-up, faster lists and screens, and smaller photo downloads." },
  { b: 77, date: "2026-11-23", icon: "📍", t: "Tours near you", d: "Set your ZIP and how far you'll travel. Discover shows tours in that radius, with the distance on each date.", go: "disc" },
  { b: 77, date: "2026-11-23", icon: "🤘", t: "Show day mode", d: "On the day of a show: start time, directions, your crew, and quick ratings for each band as the night goes." },
  { b: 77, date: "2026-11-23", icon: "👥", t: "People you may know", d: "Crew suggestions on the Crew tab: friends of your crew and people who were at your shows.", go: "crew" },
  { b: 77, date: "2026-11-23", icon: "🧹", t: "Clean up names", d: "Merge bands or venues spelled two ways in Settings → Band and venue names." },
  { b: 76, date: "2026-11-23", icon: "🔔", t: "Activity inbox", d: "Tap the bell for crew requests, tags, comments and 🤘s in one place.", go: "inbox" },
  { b: 76, date: "2026-11-23", icon: "✍️", t: "Shorter show forms", d: "Upcoming shows ask only for plans. Rating and memories wait until after the night." },
  { b: 76, date: "2026-11-23", icon: "⚙️", t: "Settings has its own screen", d: "Open it from your account menu or the bottom of your profile." },
  { b: 76, date: "2026-11-23", icon: "📊", t: "Lighter Stats", d: "Stats now split into Overview, Bands & crew, Spend and Patches." },
  { b: 76, date: "2026-11-23", icon: "↩️", t: "Undo", d: "Deleted a show or removed a photo by mistake? Tap Undo on the message that pops up." },
  { b: 75, date: "2026-11-23", icon: "📜", t: "Setlists are coming", d: "Setlist features show a coming-soon note until setlist.fm is connected. Privacy policy and terms were refreshed too." },
  { b: 74, date: "2026-11-22", icon: "🗺️", t: "Tour names on show cards", d: "Your Shows list now shows each show's tour name when it has one.", go: "shows" },
  { b: 73, date: "2026-11-22", icon: "📐", t: "Tidier show cards", d: "Names, ratings and tags on show cards now line up on clean rows." },
  { b: 72, date: "2026-11-22", icon: "🏷️", t: "Tag crew in photos", d: "Tag friends in photos and videos (each one on its own when you add several). They can add them to their own log of the show." },
  { b: 72, date: "2026-11-22", icon: "⭐", t: "How it rates", d: "See your rating next to everyone else's on a show, and how you rate compared with each crew member.", },
  { b: 72, date: "2026-11-22", icon: "📷", t: "Photos on profiles", d: "Crew profiles have a Photos view with everything they've shared in one place.", go: "crew" },
  { b: 72, date: "2026-11-22", icon: "🔃", t: "Rotate photos and videos", d: "Turn a sideways shot the right way from the photo viewer." },
  { b: 72, date: "2026-11-22", icon: "↩️", t: "Back button works", d: "The phone's back button now steps back one screen at a time instead of closing everything." },
  { b: 69, date: "2026-11-22", icon: "🎥", t: "Videos", d: "Add clips up to 60 seconds to any show's photos. They play in the Vault too.", go: "vault" },
  { b: 68, date: "2026-11-22", icon: "🏅", t: "77 patches", d: "Level up ladders for shows, bands, venues, states and more, plus one-offs like Hell Week and Called It.", go: "stats:patches" },
  { b: 67, date: "2026-11-22", icon: "🖼️", t: "Tour poster offers", d: "Logged a tour someone else has a poster for? Preview it and add it to your show in one tap." },
  { b: 66, date: "2026-11-22", icon: "🎸", t: "Band pages", d: "Tap any band for their photo, bio, your history with them, your crew and upcoming dates. Browse them in Discover → Bands.", go: "disc:bands" },
  { b: 66, date: "2026-11-22", icon: "⏳", t: "Countdown opens your show", d: "Tap \"Days until next show\" at the top to jump straight to it." },
  { b: 65, date: "2026-11-22", icon: "🏠", t: "Opens on Home", d: "Pit Log now starts on your recap and Crew feed." },
  { b: 64, date: "2026-11-22", icon: "🔔", t: "Phone notifications", d: "Tags, comments, crew requests, show day and tickets on sale. Turn them on in Settings → Phone notifications.", go: "me:push" },
  { b: 63, date: "2026-11-22", icon: "🔄", t: "Pull to refresh on iPhone", d: "Pull down in the home-screen app to refresh. New versions now load on their own." },
  { b: 62, date: "2026-11-22", icon: "🤘", t: "Horns up and comments", d: "Throw 🤘 and comment on your crew's shows, right from the feed." },
  { b: 61, date: "2026-11-22", icon: "📰", t: "Crew feed", d: "Home now shows what your crew logged lately, with quick stats on top.", go: "home" },
  { b: 60, date: "2026-11-22", icon: "🏷️", t: "Approve tags", d: "Confirm or decline when a friend tags you, and choose whether you show as First L. or @username.", go: "me" },
  { b: 58, date: "2026-11-17", icon: "🌙", t: "Tonight shares", d: "Sharing a show on the day says \"We'll be there tonight!\"" },
  { b: 57, date: "2026-11-17", icon: "📣", t: "Who you went with on shares", d: "Share images list up to 3 of your crew, plus how many more." },
];
const seenBuildOf = () => { const p = Number(PROFILE && PROFILE.seenBuild) || 0; let l = 0; try { l = Number(localStorage.getItem("pitlog.seenBuild." + (ME && ME.uid))) || 0; } catch (_) {} return Math.max(p, l); };
async function markSeen(){
  try { localStorage.setItem("pitlog.seenBuild." + ME.uid, String(MY_BUILD)); } catch (_) {}
  if ((Number(PROFILE.seenBuild) || 0) >= MY_BUILD) return;
  PROFILE.seenBuild = MY_BUILD; try { await updateDoc(doc(fdb, "users", ME.uid), { seenBuild: MY_BUILD }); } catch (_) {}
}
function showWhatsNew(all){
  const since = seenBuildOf();
  // People who've never been shown this get recent highlights, not the whole history.
  let list = all ? WHATS_NEW : WHATS_NEW.filter(x => x.b > since && x.b <= MY_BUILD);
  if (!all && !since) list = WHATS_NEW.slice(0, 6);
  // Big launches (pin) go first for anyone who hasn't seen them yet, ahead of newer, smaller updates.
  if (!all) { const pins = WHATS_NEW.filter(x => x.pin && x.b > since && x.b <= MY_BUILD); list = [...pins, ...list.filter(x => !pins.includes(x))]; }
  if (!list.length) { if (!all) markSeen(); return false; }
  const more = !all && list.length > 6, shown = all ? list : list.slice(0, 6);
  const root = $("#modalRoot");
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="What's new in Pit Log"><div class="mbox wnew">
    <h3>What's new in Pit Log</h3>
    ${!all ? `<div class="ro">Since you were last here:</div>` : ""}
    <div class="wnlist">${shown.map((x, i) => `<${x.go ? `button data-wngo="${esc(x.go)}"` : "div"} class="wnitem${x.hero ? " hero" : ""}"><span class="wni">${x.icon}</span><span><b>${esc(x.t)}</b><span class="ro">${esc(x.d)}</span>${all ? `<span class="wnd">${esc(fmtDate(x.date))}</span>` : ""}</span>${x.go ? `<span class="chev">›</span>` : ""}</${x.go ? "button" : "div"}>`).join("")}</div>
    ${more ? `<button class="linkbtn" data-wnall>See all ${list.length} updates</button>` : ""}
    <a class="wnhist" href="version-history.html" target="_blank" rel="noopener">Full version history ›</a>
    <div class="mbtns"><button class="btn red" data-wnok>Got it</button></div></div></div>`;
  root.onclick = e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.hasAttribute("data-wnall")) { showWhatsNew(true); return; }
    if (b.hasAttribute("data-wnok")) { root.innerHTML = ""; root.onclick = null; markSeen(); return; }
    if (b.dataset.wngo) { root.innerHTML = ""; root.onclick = null; markSeen(); whatsNewGo(b.dataset.wngo); }
  };
  return true;
}
function whatsNewGo(go){
  const [tab, sub] = go.split(":");
  if (tab === "backfill") { startBackfill(); return; }
  if (tab === "disc") { S.disc.view = sub || "up"; }
  if (tab === "vault" && S.vault) S.vault.type = "videos";
  if (tab === "stats" && sub) S.statView = sub;
  if (tab === "me" && (sub === "push" || sub === "linked" || sub === "crewnames" || sub === "data")) { S.tab = "settings"; S.setSec = sub; renderTab(); window.scrollTo(0, 0); return; }
  S.tab = tab; renderTab(); window.scrollTo(0, 0);
}
// Once per launch, after your log has loaded, if nothing else is open.
let WN_DONE = false;
function maybeWhatsNew(){
  if (WN_DONE || !S.loaded || !PROFILE || !MY_BUILD) return; WN_DONE = true;
  if (seenBuildOf() >= MY_BUILD) return;
  if (S.open || $("#modalRoot").innerHTML || START_GO) { markSeen(); return; }
  showWhatsNew(false);
}

/* ---------- Pull to refresh + update check ----------
   iPhone home-screen apps have no pull-to-refresh, so draw our own: pull down from the very top, let go to reload.
   Any installed copy also checks for a newer build when it comes back to the screen. */
const STANDALONE = !!(window.navigator.standalone || (window.matchMedia && matchMedia("(display-mode: standalone)").matches));
const IOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
if (STANDALONE && IOS) {
  const ptr = document.createElement("div"); ptr.className = "ptr"; ptr.innerHTML = `<span class="ptr-i">🤘</span><span class="ptr-t">Pull to refresh</span>`;
  document.body.appendChild(ptr);
  let y0 = null, dy = 0;
  const blocked = t => document.body.style.overflow === "hidden" || $("#modalRoot")?.innerHTML || $(".sharemodal") || $(".cropmodal") || (t && t.closest && t.closest("input,textarea,select,.cropview,.wimg"));
  document.addEventListener("touchstart", e => { y0 = (window.scrollY <= 0 && e.touches.length === 1 && !blocked(e.target)) ? e.touches[0].clientY : null; dy = 0; }, { passive: true });
  document.addEventListener("touchmove", e => {
    if (y0 === null) return; dy = e.touches[0].clientY - y0;
    if (dy <= 0 || window.scrollY > 0) { ptr.style.transform = ""; ptr.classList.remove("show", "ready"); return; }
    const d = Math.min(dy * 0.5, 90); ptr.classList.add("show"); ptr.classList.toggle("ready", d >= 64);
    ptr.style.transform = `translate(-50%, ${d}px)`; ptr.querySelector(".ptr-t").textContent = d >= 64 ? "Let go to refresh" : "Pull to refresh";
    ptr.querySelector(".ptr-i").style.transform = `rotate(${d * 4}deg)`;
  }, { passive: true });
  document.addEventListener("touchend", () => {
    if (y0 === null) return; const go = dy * 0.5 >= 64; y0 = null;
    if (go) { ptr.classList.add("spin"); ptr.querySelector(".ptr-t").textContent = "Refreshing…"; setTimeout(() => location.reload(), 150); }
    else { ptr.style.transform = ""; ptr.classList.remove("show", "ready"); }
  }, { passive: true });
}
// Newer build on the server? Reload quietly if nothing is open, otherwise offer it.
const MY_BUILD = Number(((document.querySelector('script[src*="app.min.js?v="], script[src*="app.js?v="]') || {}).src || "").split("v=")[1]) || 0;
let lastCheck = 0;
async function checkForUpdate(){
  if (!MY_BUILD || Date.now() - lastCheck < 60000) return; lastCheck = Date.now();
  try {
    const html = await (await fetch("./?u=" + Date.now(), { cache: "no-store" })).text();
    const v = Number((html.match(/app(?:\.min)?\.js\?v=(\d+)/) || [])[1]) || 0;
    if (v <= MY_BUILD) return;
    const busyNow = S.open || $("#modalRoot")?.innerHTML || $(".sharemodal") || $(".cropmodal") || document.activeElement?.matches?.("input,textarea");
    if (!busyNow) { location.reload(); return; }
    if (!$(".updbar")) { const b = document.createElement("button"); b.className = "updbar"; b.textContent = "A new version of Pit Log is ready. Tap to update."; b.onclick = () => { if (editOpen() && editChanged()) leaveEdit(); else if (!holdForm(() => location.reload())) location.reload(); }; document.body.appendChild(b); }
  } catch (_) {}
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && STANDALONE) checkForUpdate(); });
/* ---------- Who's in?: ask some of your crew about a show; they answer Going / Maybe / Can't ----------
   plans/{id}: { by, byHandle, byName, date, venue, city, lineup, tour, url, crew: [uids incl. by], answers: {uid: going|maybe|no} } */
let PLANS = [];
function watchPlans(){
  UNSUBS.push(onSnapshot(query(collection(fdb, "plans"), where("crew", "array-contains", ME.uid)), snap => {
    PLANS = snap.docs.map(d => ({ id: d.id, ...d.data() })); updateBell();
    if (S.open || LB || $("#modalRoot").innerHTML) return;
    if (S.tab === "inbox") renderInbox(); else redrawHome();
  }, err => console.warn("plans", err)));
}
// Anyone can write an ask with your account on it, so only asks from you or someone in your crew are shown.
const activePlans = () => PLANS.filter(p => p.date && p.date >= todayISO && Array.isArray(p.crew) && ME && (p.by === ME.uid || FR[p.by])).sort((a, b) => a.date.localeCompare(b.date));
const plansWaiting = () => ME ? activePlans().filter(p => p.by !== ME.uid && !(p.answers || {})[ME.uid]) : [];
const planWho = (p, uid) => uid === ME.uid ? "You" : FR[uid] ? crewLabel(FR[uid]) : "@" + ((uid === p.by && p.byHandle) || "crew");
function planCard(p){
  const a = p.answers || {}, mine = a[ME.uid], inLog = sameAny(p, S.shows);
  const grp = k => p.crew.filter(u => a[u] === k), wait = p.crew.filter(u => !a[u] && u !== ME.uid);
  const line = (k, l) => grp(k).length ? `<div class="pans"><span class="lbl">${l}</span> ${grp(k).map(u => esc(planWho(p, u))).join(", ")}</div>` : "";
  return `<div class="plan">
    <div class="pq">${p.by === ME.uid ? "You asked" : `${esc(planWho(p, p.by))} asked`}: who's in?</div>
    <b class="bone">${esc(headline(p) || "A show")}</b><div class="ro">${esc([fmtDate(p.date), p.venue, p.city].filter(Boolean).join(" · "))}</div>
    ${line("going", "Going")}${line("maybe", "Maybe")}${line("no", "Can't")}${wait.length ? `<div class="pans ro">Waiting on ${wait.map(u => esc(planWho(p, u))).join(", ")}</div>` : ""}
    <div class="seg pseg" role="group" aria-label="Your answer">${[["going", "Going 🤘"], ["maybe", "Maybe"], ["no", "Can't"]].map(([k, l]) => `<button type="button" data-planans="${esc(p.id)}|${k}" aria-pressed="${mine === k}">${l}</button>`).join("")}</div>
    <div class="tagrow">${inLog ? `<span class="chip tog">In your log</span>` : mine === "going" ? `<button type="button" class="chip catadd" data-planadd="${esc(p.id)}">+ Add to my shows</button>` : ""}${p.url ? ticketLink(webUrl(p.url)) : ""}${p.crew.length > 1 ? `<button type="button" class="chip" data-chatplan="${esc(p.id)}">Show chat</button>` : ""}
      ${p.by === ME.uid ? `<button type="button" class="linkbtn" data-planmore="${esc(p.id)}">Ask more people</button><button type="button" class="linkbtn" data-plandel="${esc(p.id)}">Cancel</button>` : ""}</div></div>`;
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
  p.answers = { ...(p.answers || {}), [ME.uid]: k }; S.tab === "inbox" ? renderInbox() : redrawHome();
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
const dupNames = fl => { const n = fl.map(crewLabel); return n.length > 2 ? `${n[0]}, ${n[1]} +${n.length - 2}` : n.join(" and "); };
function dupOffer(d){
  const fl = sameNightCrew(d); if (!fl.length) return "";
  return `<div class="sect dupoffer"><div><b>${esc(dupNames(fl))} logged this night too.</b><div class="ro">${fl.every(f => (showsOn(f.shows || [], d.date).find(x => sameShow(d, x)) || {}).taggedUids?.includes?.(ME.uid)) ? "They tagged you. Tag them back so it shows on both." : "Tag them so it shows you went together."}</div></div>
    <div class="tagrow"><button type="button" class="btn sm red" data-duptag="${esc(d.id)}">Tag ${fl.length > 1 ? "them" : esc(crewLabel(fl[0]))}</button><button type="button" class="btn sm ghost" data-dupno="${esc(d.id)}">Not together</button></div></div>`;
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
  for (const f of fl) { if (tagged.some(t => t.uid === f.uid)) continue; const nm = typedNameFor(f, ww, tagged) || firstName(f); tagged.push({ name: nm, uid: f.uid }); if (!ww.some(x => ieq(x, nm))) ww.push(nm); }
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
  if (!s || !s.date || !countsAsShow(s) || !f || !countsShown(f)) return "";
  const upTo = x => x.date && countsAsShow(x) && (x.date < s.date || (x.date === s.date && String(x.id) <= String(s.id)));
  const past = (f.shows || []).filter(upTo), n = past.length;
  if (SHOW_MILES.has(n)) return `🏆 ${crewLabel(f)}'s ${ordN(n)} show`;
  const hb = counted(s)[0]; if (!hb) return "";
  const m = past.filter(x => counted(x).some(b => ieq(b, hb))).length;
  return BAND_MILES.has(m) ? `🔁 ${crewLabel(f)}'s ${ordN(m)} time seeing ${hb}` : "";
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
// Keep the tip on screen, 10px inside both edges. With another text size the page is zoomed, so a pixel in "left" isn't a pixel on the
// screen: measure how far 100 of them move it (browsers don't all agree on this).
function fitTip(w){
  const pop = w.querySelector(".ipop"); if (!pop) return; pop.style.left = "0px";
  const r = pop.getBoundingClientRect(); if (!r.width) { pop.style.left = ""; return; }
  pop.style.left = "100px"; const k = (pop.getBoundingClientRect().left - r.left) / 100 || 1, max = document.documentElement.clientWidth - 10 - r.width;
  pop.style.left = `${(Math.max(10, Math.min(r.left - 8 * k, max)) - r.left) / k}px`;
  // Near the bottom (or behind the phone's tab bar) it opens upwards instead.
  const nav = document.querySelector("nav.tabs"), nr = nav && getComputedStyle(nav).position === "fixed" ? nav.getBoundingClientRect().top : innerHeight, r2 = pop.getBoundingClientRect(); w.classList.remove("up");
  if (r2.bottom > nr - 6 && w.getBoundingClientRect().top - r2.height > 8) w.classList.add("up");
}
document.addEventListener("mouseover", e => { const w = e.target.closest && e.target.closest(".iwrap"); if (w && !w.classList.contains("open")) fitTip(w); });

/* ---------- You might like: bands your crew rates highly, from crew who rate the same bands highly as you ----------
   A person's score for a band = their per-band ratings for it, or the show rating when it was the headliner.
   Crew who share at least one 4+ band with you suggest their other 4+ bands you haven't seen, aren't on your bucket list
   and don't follow. Each card: the shared Follow / Bucket list control (see trackBtns), or ✕ to stop suggesting it. */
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
    callAccount("bandTours", { band: e.name, saved: true }).then(r => { if (r && !r.none && !r.busy && r.partners) { TOURS.set(k, r); saveTours(); redrawHome(); } }).catch(() => {}); }
}
async function likeHide(name){
  const old = (PROFILE.likeNo || []).slice(), list = [...old.filter(x => normBand(x) !== normBand(name)), name].slice(-300);
  PROFILE.likeNo = list; cacheProfile(); redrawHome();
  toastUndo(`Won't suggest ${name} again`, async () => { PROFILE.likeNo = old; cacheProfile(); redrawHome(); try { await updateDoc(doc(fdb, "users", ME.uid), { likeNo: old }); } catch (_) {} });
  try { await updateDoc(doc(fdb, "users", ME.uid), { likeNo: list }); } catch (e) { handleWriteErr(e); }
}
document.addEventListener("click", e => {
  const a = e.target.closest && e.target.closest("[data-likeno]"); if (!a || a.closest("#modalRoot")) return;
  likeHide(a.dataset.likeno);
});

/* ---------- Crew profile → Together: their copy of each shared night, plus where tagging stands ---------- */
const tagsMe = o => Array.isArray(o.taggedUids) && o.taggedUids.includes(ME.uid);
function togetherTagRow(theirs, f){
  const mine = showsOn(S.shows, theirs.date).find(x => sameShow(x, theirs)); if (!mine) return "";
  const iTag = Array.isArray(mine.taggedUids) && mine.taggedUids.includes(f.uid), theyTag = tagsMe(theirs), who = esc(crewLabel(f));
  const msg = iTag && theyTag ? `<span class="ttok">✓ Tagged each other</span>`
    : iTag ? `<span class="ro">You tagged ${who}. Waiting on them to tag you back.</span>`
    : `<span class="ro">${theyTag ? `${who} tagged you.` : "Not tagged yet."}</span><button type="button" class="btn sm red" data-tagone="${esc(mine.id)}|${esc(f.uid)}">${theyTag ? "Tag them back" : `Tag ${who}`}</button>`;
  return `<div class="ttrow">${msg}</div>`;
}
async function tagOne(id, uid, quiet){
  const s = S.shows.find(x => x.id === id), f = friendList().find(x => x.uid === uid); if (!s || !f) return;
  const tagged = tagsOf(s).slice(), ww = crew(s).slice();
  if (!tagged.some(t => t.uid === uid)) { const nm = typedNameFor(f, ww, tagged) || firstName(f); tagged.push({ name: nm, uid }); if (!ww.some(x => ieq(x, nm))) ww.push(nm); }
  const patch = { tagged, taggedUids: [...new Set(tagged.map(t => t.uid))], wentWith: ww };
  try { await updateDoc(myShow(id), patch); Object.assign(s, patch); if (!quiet) toast(`Tagged ${crewLabel(f)}`); if (S.tab === "crew") renderCrew(); }
  catch (e) { handleWriteErr(e); }
}
document.addEventListener("click", e => { const b = e.target.closest && e.target.closest("[data-tagone]"); if (!b) return; e.stopPropagation(); const [id, uid] = b.dataset.tagone.split("|"); b.disabled = true; tagOne(id, uid); }, true);

/* New-show tip: jump to Discover (Tours for upcoming, Past shows for older nights). */
document.addEventListener("click", e => { if (e.target.closest && e.target.closest("[data-giftadd]")) openSheet("__new"); });
document.addEventListener("click", e => { const b = e.target.closest && e.target.closest("[data-godisc]"); if (!b) return; const to = b.dataset.godisc; leaveForm(() => {
  S.disc.view = to; try { localStorage.setItem("pitlog.discView", S.disc.view); } catch (_) {}
  closeSheet(); S.tab = "disc"; renderTab(); window.scrollTo(0, 0); }); });

/* ---------- Show covers and band pictures ----------
   A show's picture, best first: the tour poster, a photo picked with "Use as cover", the headliner's logo, their
   photo. None → the classic date stub. A band has two pictures: a logo (the icon on lists) and a photo (the background
   of their page). Both come from the server, which also knows what the site owner changed or took down. */
const BANDIMG = (() => { try { return new Map(Object.entries(JSON.parse(localStorage.getItem("pitlog.bandImg") || "{}"))); } catch (_) { return new Map(); } })();
const BI = { want: new Set(), timer: 0, rounds: 0, busy: false, rev: (() => { try { return Number(localStorage.getItem("pitlog.artRev")) || 0; } catch (_) { return 0; } })() };
try { S.lview = localStorage.getItem("pitlog.lview") === "wall" ? "wall" : "list"; } catch (_) { S.lview = "list"; }
// The server's count of picture changes. When it moves, saved pictures are checked again (the old ones show meanwhile).
function setArtRev(n){ n = Number(n) || 0; if (n === BI.rev) return; BI.rev = n; try { localStorage.setItem("pitlog.artRev", String(n)); } catch (_) {} }
// What we have saved for a band: { u: photo, l: logo, lt: what goes behind the logo }. Looks it up when it's missing or old.
function bandArt(h){
  if (!h) return null; const v = BANDIMG.get(normBand(h));
  if ((!v || v.r !== BI.rev || Date.now() - (v.t || 0) > 7 * 864e5) && BI.rounds < 30) { BI.want.add(h); clearTimeout(BI.timer); BI.timer = setTimeout(fetchBandImages, 400); }
  return v || null;
}
const bandIcon = h => { const v = bandArt(h); return v && v.l ? { u: v.l, logo: true, tone: v.lt || "own", band: h } : { u: (v && v.u) || "", band: h || "" }; };
function coverInfo(s){
  if (s.poster) { const p = pid(s.poster); if (p) return { u: src((s.poster && s.poster.thumb) || p) }; }
  if (s.cover && s.cover.id) return { u: src(s.cover.thumb || s.cover.id) };
  return bandIcon(lineup(s)[0]);
}
/* A square picture for a list row, over the band's first letter for when there isn't one. It's marked with the band's
   name so pictures that arrive or change later drop into place without redrawing the list. */
const picImg = x => `<img${x.logo ? ` class="lg"` : ""} src="${esc(x.u)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">`;
const picCls = x => x.logo ? " t-" + x.tone : "";
const rowPic = (band, cls, cov) => { const x = cov || bandIcon(band); return `<span class="rpic${cls ? " " + cls : ""}${picCls(x)}" aria-hidden="true"${x.band === undefined ? "" : ` data-bpic="${esc(band)}"`}><i>${esc((band || "?").replace(/^the\s+/i, "").charAt(0).toUpperCase())}</i>${x.u ? picImg(x) : ""}</span>`; };
function fillPics(){ document.querySelectorAll("[data-bpic]").forEach(el => { const x = bandIcon(el.dataset.bpic), im = el.querySelector("img"); if ((im ? im.getAttribute("src") : "") === x.u) return; if (im) im.remove(); el.className = el.className.replace(/ t-\w+/g, "") + picCls(x); if (x.u) el.insertAdjacentHTML("beforeend", picImg(x)); }); }
async function fetchBandImages(){
  if (BI.busy || !BI.want.size || !ME) return; BI.busy = true; BI.rounds++;
  const bands = [...BI.want].slice(0, 120), rev = BI.rev; for (const b of bands) BI.want.delete(b);
  try {
    const r = await callAccount("bandImages", { bands }), logos = r.logos || {};
    let got = 0; for (const b of bands) if (r.imgs && b in r.imgs) { const k = normBand(b), old = BANDIMG.get(k) || {}, l = logos[b] || {}, v = { u: r.imgs[b], ...(l.u ? { l: l.u, lt: l.t || "" } : {}), t: Date.now(), r: rev }; BANDIMG.set(k, v); if ((old.u || "") !== v.u || (old.l || "") !== (v.l || "")) got++; } else BI.want.add(b);
    try { localStorage.setItem("pitlog.bandImg", JSON.stringify(Object.fromEntries([...BANDIMG].slice(-800)))); } catch (_) {}
    if (got) fillPics();
    if (got && S.tab === "shows" && !S.open && !LB && !$("#modalRoot").innerHTML) { const y = window.scrollY; renderTab(); window.scrollTo(0, y); }
    BI.busy = false; if (BI.want.size && (r.pending || bands.length === 120)) BI.timer = setTimeout(fetchBandImages, 1200);
  } catch (_) { BI.busy = false; for (const b of bands) BI.want.add(b); }
}
// Wall view: a gallery of covers. Shows with no picture get a lettered tile with the date.
function wallTile(s, opts){
  opts = opts || {}; const p = parse(s.date), up = isUpcoming(s), ahead = up || (upOrToday(s) && !Number(s.rating)), ci = coverInfo(s), cov = ci.u, r = Number(s.rating) || 0;
  const date = `${MONTHS[(p.m || 1) - 1].toUpperCase()} ${p.d || "?"} '${String(p.y).slice(2)}`;
  return `<button class="wtile${up ? " upcoming" : ""}" ${opts.friend ? `data-fopen="${esc(opts.friend)}|${esc(s.id)}"` : `data-open="${esc(s.id)}"`} aria-label="Open ${esc(headline(s) || "show")}">
    <span class="wimg${ci.logo ? " lgc" + picCls(ci) : ""}">${cov ? `${ci.logo && ci.tone !== "own" ? "" : `<img class="cbg" src="${esc(cov)}" alt="" aria-hidden="true" loading="lazy" onerror="this.remove()">`}<img class="fg" src="${esc(cov)}" alt="" loading="lazy" onerror="this.parentNode.querySelectorAll('img').forEach(i=>i.remove())">` : ""}<span class="wfall" aria-hidden="true">${esc((headline(s) || "?").replace(/^the\s+/i, "").charAt(0).toUpperCase())}</span>
      <span class="wdate">${date}</span>${s.cancelled ? `<span class="wbadge up">${offWord(s.cancelled)}</span>` : ahead ? `<span class="wbadge up">${aheadWord(s)}</span>` : r ? `<span class="wbadge">${fmtRating(r)} / 5</span>` : ""}</span>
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
const setAnnounce = v => { ANNOUNCE = v; }; // the admin chunk posts the banner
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
  try { const bt = writeBatch(fdb); ids.forEach(id => bt.update(myShow(id), { dupOk: true })); await bt.commit(); ids.forEach(id => { const s = S.shows.find(x => x.id === id); if (s) s.dupOk = true; }); toast("Got it. Both stay."); if (S.open) { readForm(); renderSheet(); } }
  catch (err) { handleWriteErr(err); }
});

/* ---------- Pull to refresh keeps your place ----------
   Pulling down to refresh (or any reload) used to start over on Home. The current screen, open show and scroll
   position are kept for this browser tab (sessionStorage) and put back after a reload. A link that says where to
   go (?go=…) still wins. */
const PLACE_TABS = new Set(["home", "shows", "disc", "vault", "stats", "crew", "inbox", "settings", "admin", "traffic", "moderation", "recap", "foryou", "crewfeed", "likes", "newshows", "tags"]);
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

/* ---------- Admin entry (the admin page itself is the lazy chunk "admin") ---------- */
const ADM = { data: null, err: "", tab: "overview", sort: "last", open: "", run: null, res: {}, showNone: false, q: "", arm: "", nudged: {}, busy: "", showHandled: {} };
try { ADM.tab = localStorage.getItem("pitlog.admTab") || "overview"; } catch (_) {}
const admPulseCount = () => { const p = FEAT.pulse; return p ? (p.setlists ? 1 : 0) + (p.reports || 0) + (p.errors ? 1 : 0) + (p.caps ? 1 : 0) + (p.dupShows ? 1 : 0) + (p.tourAsks || 0) : 0; };
document.addEventListener("click", e => { const t = e.target.closest && e.target.closest("[data-admbandgo]"); if (t) lazy("admin").then(m => m.openAdminBand(t.dataset.admbandgo)).catch(lazyFail); });
function renderAdmin(fresh){
  if (LAZY_DONE.admin) return LAZY_DONE.admin.renderAdminNow(fresh);
  $("#view").innerHTML = `<div class="wload" style="padding:30px 0"><div class="spin"></div><div class="ro">Opening admin…</div></div>`;
  lazy("admin").then(m => { if (S.tab === "admin") m.renderAdminNow(fresh); }).catch(lazyFail);
}
// Until the admin chunk is loaded, its own click handler isn't there yet, so open it from here.
document.addEventListener("click", e => { if (LAZY_DONE.admin) return; const t = e.target.closest && e.target.closest("[data-admin]"); if (!t) return;
  S.tab = "admin"; renderTab(); window.scrollTo(0, 0); });

/* ---------- Top 5 of the year ----------
   Each person ranks the five best nights of a year. Stored in users/{uid}/lists/top5 as
   { y: { "2026": { ids: [showId, ...best first], at: first saved (ms), upd: last change (ms) } } },
   readable by their crew (same people who can read their shows). The crew sees new picks in the feed and can
   compare lists. Picking is front and centre in December and January (for the year just ending); older years get
   a short notice on the Shows list when that year is picked. Crew picks follow their "ratings" privacy setting. */
const TOP5 = { mine: {}, loaded: false };
const T5_MAX = 5;
// The year being wrapped up: December for this year, January for last year.
function top5Year(){ const p = parse(todayISO); return p.m === 12 ? p.y : p.m === 1 ? p.y - 1 : 0; }
// A year can be picked once it's (nearly) over: any past year, or the year being wrapped up.
const t5Pickable = y => Number(y) < parse(todayISO).y || Number(y) === top5Year();
const t5Cands = y => S.shows.filter(s => countsAsShow(s) && (s.date || "").startsWith(String(y)));
const t5Entry = (map, y) => { const e = map && map[String(y)]; return e && Array.isArray(e.ids) && e.ids.length ? e : null; };
// Someone's picks for a year as shows, best first (missing or hidden shows dropped).
function top5Of(uid, y){
  if (!ME || uid === ME.uid) { const e = t5Entry(TOP5.mine, y); return e ? e.ids.map(id => S.shows.find(s => s.id === id)).filter(Boolean) : []; }
  const f = FR[uid]; if (!f || !t5Visible(f)) return [];
  const e = t5Entry(f.top5, y); return e ? e.ids.map(id => (f.shows || []).find(s => s.id === id)).filter(Boolean) : [];
}
const t5Visible = f => !!f && canSee(settingsOf(f), "ratings", f);
const t5Years = map => Object.keys(map || {}).filter(y => t5Entry(map, y)).sort().reverse();
function watchMyTop5(){
  TOP5.mine = {}; TOP5.loaded = false;
  UNSUBS.push(onSnapshot(doc(fdb, "users", ME.uid, "lists", "top5"), snap => {
    TOP5.mine = (snap.exists() && snap.data().y) || {}; TOP5.loaded = true;
    if (!S.open && !$("#modalRoot").innerHTML && ["stats", "shows", "crew"].includes(S.tab)) renderTab(); else if (!S.open && !$("#modalRoot").innerHTML) redrawHome();
  }, () => { TOP5.loaded = true; }));
}
function watchFriendTop5(f){
  try { f.unsubT && f.unsubT(); } catch (_) {}
  f.unsubT = onSnapshot(doc(fdb, "users", f.uid, "lists", "top5"), snap => { f.top5 = (snap.exists() && snap.data().y) || {}; rerenderSoft(); }, () => { f.top5 = {}; });
}
// The crew members (plus you) who picked a year, each with their list.
function t5Board(y){
  const me = ME ? [{ uid: ME.uid, me: true, name: PROFILE.name || "You", handle: PROFILE.handle || "", photo: PROFILE.photoURL || "", list: top5Of(ME.uid, y) }] : [];
  const crew = friendList().map(f => ({ uid: f.uid, name: f.name, handle: f.handle, photo: f.photo, list: top5Of(f.uid, y) }));
  return [...me, ...crew].filter(p => p.list.length);
}
const t5Line = s => [s.venue, shortDates(s)].filter(Boolean).join(" · ");
const t5Who = p => p.me ? "You" : esc(personLabel(p.uid, "@" + p.handle));
// How one list lines up against another: same night (same date and venue or band) or the same headliner.
function t5Match(s, other){
  const n = other.findIndex(o => sameShow(s, o)); if (n >= 0) return { night: true, rank: n + 1 };
  const b = other.findIndex(o => normBand(headline(o)) === normBand(headline(s))); return b >= 0 ? { band: true, rank: b + 1 } : null;
}
function t5Score(a, b){
  if (!a.length || !b.length) return null;
  let nights = 0, bands = 0; for (const s of a) { const m = t5Match(s, b); if (m && m.night) nights++; else if (m) bands++; }
  return { nights, bands, pct: Math.min(100, Math.round((nights * 2 + bands) / (2 * Math.min(a.length, b.length)) * 100)) };
}

/* ----- Picking ----- */
const T5P = { y: 0, ids: [], q: "" };
function openTop5Pick(y){
  y = String(y); const cands = t5Cands(y);
  if (!cands.length) { toast(`No shows logged in ${y} yet.`); return; }
  const e = t5Entry(TOP5.mine, y); T5P.y = y; T5P.q = ""; T5P.ids = e ? e.ids.filter(id => cands.some(s => s.id === id)) : t5Guess(y).filter(s => Number(s.rating) > 0).map(s => s.id); T5P.guess = !e && T5P.ids.length > 0;
  drawTop5Pick();
}
function drawTop5Pick(){
  const y = T5P.y, cands = t5Cands(y).sort((a, b) => (Number(b.rating) || 0) - (Number(a.rating) || 0) || (b.date || "").localeCompare(a.date || "")), max = Math.min(T5_MAX, cands.length);
  const byId = id => cands.find(s => s.id === id), skull = r => r ? `<span class="skulls">${[1,2,3,4,5].map(i => SKULLV(r, i)).join("")}</span>` : "";
  const slots = Array.from({ length: max }, (_, i) => { const s = byId(T5P.ids[i]);
    return s ? `<li class="t5slot on"><span class="t5n">${i + 1}</span><span class="t5t"><b>${esc(headline(s))}</b><span class="ro">${esc(t5Line(s))}</span></span>
      <span class="t5mv"><button class="t5ic" data-t5up="${i}" ${i ? "" : "disabled"} aria-label="Move ${esc(headline(s))} up">▲</button><button class="t5ic" data-t5dn="${i}" ${i < T5P.ids.length - 1 ? "" : "disabled"} aria-label="Move ${esc(headline(s))} down">▼</button><button class="t5ic" data-t5rm="${i}" aria-label="Take ${esc(headline(s))} off your top 5">✕</button></span></li>`
      : `<li class="t5slot"><span class="t5n">${i + 1}</span><span class="ro">${i === T5P.ids.length ? "Tap a show below" : "Empty"}</span></li>`; }).join("");
  const rows = cands.map(s => { const r = T5P.ids.indexOf(s.id);
    return `<button class="t5row${r >= 0 ? " on" : ""}" data-t5tog="${esc(s.id)}" data-t5txt="${esc([headline(s), ...lineup(s), s.venue, s.city].join(" ").toLowerCase())}" aria-pressed="${r >= 0}">
      <span class="t5badge">${r >= 0 ? r + 1 : ""}</span><span class="t5t"><b>${esc(headline(s))}</b><span class="ro">${esc(t5Line(s))}</span></span>${skull(Number(s.rating))}</button>`; }).join("");
  const full = T5P.ids.length >= max, root = $("#modalRoot");
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Your top 5 of ${y}"><div class="mbox t5box">
    <h3>Your top ${max} of ${y}</h3>
    <div class="ro">${cands.length < T5_MAX ? `You logged ${cands.length} show${cands.length > 1 ? "s" : ""} in ${y}, so rank ${cands.length > 1 ? "them" : "it"}.` : T5P.guess ? "We started you off with your highest rated, so change what you like. Arrows reorder, ✕ takes one off." : "Tap your five best nights, best first. Use the arrows to reorder."} Your crew sees your picks and can compare theirs.</div>
    <ol class="t5slots">${slots}</ol>
    ${cands.length > 8 ? `<input class="search" id="t5q" type="search" placeholder="Find a show in ${y}…" aria-label="Find a show" value="${esc(T5P.q)}">` : ""}
    <div class="lbl">${full ? "Your top " + max + " is full. Tap a pick to take it off." : `Your ${y} shows · ${cands.length}`}</div>
    <div class="t5rows">${rows}</div>
    <div class="mbtns"><button class="btn ghost" data-t5close>Cancel</button>${t5Entry(TOP5.mine, y) ? `<button class="btn ghost" data-t5clear>Clear</button>` : ""}<button class="btn red" data-t5save ${T5P.ids.length ? "" : "disabled"}>Save${T5P.ids.length && T5P.ids.length < max ? ` ${T5P.ids.length} of ${max}` : ""}</button></div></div></div>`;
  t5Filter();
}
function t5Filter(){ const q = T5P.q.trim().toLowerCase(); document.querySelectorAll("#modalRoot [data-t5tog]").forEach(b => { b.hidden = !!q && !b.dataset.t5txt.includes(q); }); }
async function saveTop5(clear){
  const y = T5P.y, prev = t5Entry(TOP5.mine, y), now = Date.now(), ids = clear ? [] : T5P.ids.slice(0, T5_MAX);
  const entry = { ids, at: (prev && prev.at) || (TOP5.mine[y] && TOP5.mine[y].at) || now, upd: now };
  const before = TOP5.mine[y]; TOP5.mine = { ...TOP5.mine, [y]: entry }; $("#modalRoot").innerHTML = "";
  try { await setDoc(doc(fdb, "users", ME.uid, "lists", "top5"), { y: { [y]: entry } }, { merge: true }); }
  catch (e) { TOP5.mine = { ...TOP5.mine, [y]: before }; handleWriteErr(e); return; }
  renderTab();
  if (clear) toast(`Top 5 of ${y} cleared`);
  else toast(prev ? `Top 5 of ${y} updated` : friendList().length ? `Top 5 of ${y} saved. It's in your crew's feed now.` : `Top 5 of ${y} saved.`, 4000);
}

/* ----- One person's list, compared with yours, and the whole crew's picks ----- */
function openTop5View(uid, y){
  y = String(y); const root = $("#modalRoot"), mine = top5Of(ME.uid, y), board = t5Board(y);
  const other = uid && uid !== ME.uid ? board.find(p => p.uid === uid) || (FR[uid] ? { uid, name: FR[uid].name, handle: FR[uid].handle, photo: FR[uid].photo, list: [] } : null) : null;
  const col = (p, vs) => `<div class="t5col"><div class="lbl">${p.me ? "Your picks" : t5Who(p)}</div>${p.list.length ? `<ol class="t5ol">${p.list.map((s, i) => { const m = vs && vs.length ? t5Match(s, vs) : null;
      return `<li class="${m ? (m.night ? "hit" : "near") : ""}"><span class="t5n">${i + 1}</span><span class="t5t"><b>${esc(headline(s))}</b><span class="ro">${esc(t5Line(s))}</span>${m ? `<span class="chip ${m.night ? "tog" : "up"}">${m.night ? "Same night" : "Same band"}${p.me ? ` · their #${m.rank}` : ` · your #${m.rank}`}</span>` : !p.me && sameAny(s, S.shows) ? `<span class="chip">You were there</span>` : ""}</span></li>`; }).join("")}</ol>`
      : p.me ? `<div class="ro">You haven't picked yours yet.</div>${t5Pickable(y) && t5Cands(y).length ? `<button class="btn red sm" data-t5pick="${y}">Pick your top 5</button>` : ""}` : `<div class="ro">No picks yet.</div>`}</div>`;
  let top = "";
  if (other) {
    const sc = t5Score(mine, other.list), you = { me: true, list: mine };
    top = `<div class="t5vs">${sc ? `<div class="t5match"><b class="num">${sc.pct}%</b><span>Top 5 match<span class="ro">${sc.nights ? `${sc.nights} night${sc.nights > 1 ? "s" : ""} in both lists` : "No nights in both lists"}${sc.bands ? ` · ${sc.bands} more with the same headliner` : ""}</span></span></div>` : ""}
      <div class="t5cols">${col(you, other.list)}${col(other, mine)}</div></div>`;
  } else top = `<div class="t5cols one">${col({ me: true, list: mine })}</div>`;
  // The crew's picks: who picked, bands and nights more than one of you put in a top 5.
  const ppl = board.filter(p => !other || (p.uid !== other.uid && !p.me));
  const bandN = new Map(), nightN = [];
  for (const p of board) { const seen = new Set();
    for (const s of p.list) { const k = normBand(headline(s)); if (!seen.has(k)) { seen.add(k); const e = bandN.get(k) || { name: headline(s), who: [] }; e.who.push(p); bandN.set(k, e); }
      const g = nightN.find(x => sameShow(x.s, s)); if (g) { if (!g.who.includes(p)) g.who.push(p); } else nightN.push({ s, who: [p] }); } }
  const shared = arr => arr.filter(x => x.who.length > 1).sort((a, b) => b.who.length - a.who.length).slice(0, 6);
  const names = who => who.map(t5Who).join(", ");
  const waiting = friendList().filter(f => t5Visible(f) && !top5Of(f.uid, y).length && (f.shows || []).some(s => countsAsShow(s) && (s.date || "").startsWith(y))).length;
  const crewSec = `<section class="t5crew"><h4>Your crew's top 5s</h4>
    ${ppl.length ? `<div class="t5ppl">${ppl.map(p => `<div class="t5p">${avatar(p.photo, p.name, "sm")}<span class="t5t"><b>${t5Who(p)}</b><span class="ro">#1 ${esc(headline(p.list[0]))}</span></span>${p.me ? "" : `<button class="btn sm" data-t5cmp="${esc(p.uid)}|${y}">Compare</button>`}</div>`).join("")}</div>` : `<div class="ro">${other ? "Nobody else in your crew has picked yet." : "Nobody in your crew has picked yet."}</div>`}
    ${waiting ? `<div class="ro">${waiting} more in your crew saw shows in ${y} but haven't picked.</div>` : ""}
    ${shared([...bandN.values()]).length ? `<div class="lbl">Bands in more than one top 5</div><div class="rank">${shared([...bandN.values()]).map(x => `<div class="row"><span class="n">${esc(x.name)} <span class="ro">· ${names(x.who)}</span></span><span class="num lbl" style="color:var(--bone)">${x.who.length}</span></div>`).join("")}</div>` : ""}
    ${shared(nightN).length ? `<div class="lbl">Nights more than one of you picked</div><div class="rank">${shared(nightN).map(x => `<div class="row"><span class="n">${esc(headline(x.s))} <span class="ro">· ${esc(t5Line(x.s))} · ${names(x.who)}</span></span><span class="num lbl" style="color:var(--bone)">${x.who.length}</span></div>`).join("")}</div>` : ""}</section>`;
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Top 5 of ${y}"><div class="mbox t5box wide">
    <h3>Top 5 of ${y}</h3>${other ? `<div class="ro">You vs ${t5Who(other)}</div>` : ""}
    ${top}${friendList().length ? crewSec : ""}
    <div class="mbtns"><button class="btn ghost" data-t5close>Close</button>${mine.length && t5Pickable(y) ? `<button class="btn" data-t5pick="${y}">Edit yours</button>` : ""}</div></div></div>`;
}

/* ----- Where it shows up ----- */
// Stats overview: the picked year's list, or a way to pick it.
function top5Stats(yr){
  if (!ME || !TOP5.loaded) return ""; const mine = top5Of(ME.uid, yr);
  if (mine.length) return `<section class="t5stat"><h2>Top 5 of ${yr}</h2><ol class="t5ol mini">${mine.map((s, i) => `<li><span class="t5n">${i + 1}</span><span class="t5t"><b>${esc(headline(s))}</b><span class="ro">${esc(t5Line(s))}</span></span></li>`).join("")}</ol>
    <div class="tagrow">${friendList().length ? `<button class="btn sm" data-t5view="${yr}">Compare with your crew</button>` : ""}<button class="btn ghost sm" data-t5pick="${yr}">Edit</button></div></section>`;
  return t5Pickable(yr) && t5Cands(yr).length ? `<section class="t5stat"><h2>Top 5 of ${yr}</h2><div class="ro">Rank the best nights of ${yr}. Your crew sees your picks and can compare theirs.</div><div class="tagrow"><button class="btn red sm" data-t5pick="${yr}">Pick your top 5</button></div></section>` : "";
}
// Shows list on a past year that hasn't been ranked: one short line, dismissable per year.
function top5Notice(){
  const y = S.listYear; if (!ME || !TOP5.loaded || yearScroll() || y === "all" || !t5Pickable(y) || Number(y) === top5Year() || top5Of(ME.uid, y).length) return "";
  let no = []; try { no = JSON.parse(localStorage.getItem("pitlog.t5no") || "[]"); } catch (_) {}
  if (no.includes(String(y)) || t5Cands(y).length < 2) return "";
  return `<div class="t5note"><span>Rank your top 5 of ${esc(y)}?</span><button class="linkbtn" data-t5pick="${esc(y)}">Pick them ›</button><button class="t5ic" data-t5no="${esc(y)}" aria-label="Not now">✕</button></div>`;
}
// A crew member's profile: their latest top 5, with Compare.
function top5Friend(f){
  if (!t5Visible(f)) return ""; const y = t5Years(f.top5).find(yy => top5Of(f.uid, yy).length); if (!y) return "";
  const list = top5Of(f.uid, y), mine = f.preview ? [] : top5Of(ME.uid, y);
  return `<section class="sect t5prof"><h3>${list.length > 1 ? `Top ${list.length} shows of ${y}` : `Top show of ${y}`}</h3><ol class="t5ol mini">${list.map((s, i) => { const m = mine.length ? t5Match(s, mine) : null;
    return `<li><span class="t5n">${i + 1}</span><span class="t5t"><b>${esc(headline(s))}</b><span class="ro">${esc(t5Line(s))}</span>${m ? `<span class="chip ${m.night ? "tog" : "up"}">${m.night ? "Same night" : "Same band"} · your #${m.rank}</span>` : ""}</span></li>`; }).join("")}</ol>
    ${f.preview ? "" : `<div class="tagrow"><button class="btn sm" data-t5cmp="${esc(f.uid)}|${y}">${mine.length ? "Compare with yours" : "Compare"}</button></div>`}</section>`;
}
// Crew feed: "picked their top 5 of 2026", with the list and how it lines up with yours.
function top5FeedItems(){
  const out = [];
  for (const f of friendList()) { if (!t5Visible(f)) continue;
    for (const y of t5Years(f.top5)) { const e = f.top5[y], list = top5Of(f.uid, y); if (!list.length || !Number(e.at)) continue;
      out.push({ top5: true, kinds: ["top5"], kind: "top5", year: y, list, at: Number(e.at), f, who: [f], s: list[0] }); } }
  return out;
}
function top5FeedRow(item){
  const { f, year: y, list, at } = item, mine = top5Of(ME.uid, y), sc = t5Score(mine, list), key = `${f.uid}__top5-${y}`;
  const c = SOC.get(key), open = FEED_OPEN.has(key);
  return `<article class="fitem t5item">${avatar(f.photo, f.name, "sm")}
    <div class="fmain t5fmain"><div class="fwho"><b>${esc(personLabel(f.uid, "@" + f.handle))}</b> picked their top ${list.length} of ${esc(y)}${at ? ` <span class="ro">· ${esc(relTime(at))}</span>` : ""}</div>
      <ol class="t5ol mini">${list.map((s, i) => { const m = mine.length ? t5Match(s, mine) : null;
        return `<li><span class="t5n">${i + 1}</span><button class="t5t t5open" data-fopen="${esc(f.uid)}|${esc(s.id)}"><b>${esc(headline(s))}</b><span class="ro">${esc(t5Line(s))}</span></button>${m ? `<span class="chip ${m.night ? "tog" : "up"}">${m.night ? "In your top 5" : "Same band"} · #${m.rank}</span>` : sameAny(s, S.shows) ? `<span class="chip">You were there</span>` : ""}</li>`; }).join("")}</ol>
      <div class="tagrow">${sc ? `<span class="ro t5pct"><b class="bone">${sc.pct}%</b> match with yours</span><button class="chip catadd" data-t5cmp="${esc(f.uid)}|${esc(y)}">Compare</button>` : t5Pickable(y) && t5Cands(y).length ? `<button class="chip catadd" data-t5pick="${esc(y)}">Pick yours to compare</button>` : `<button class="chip catadd" data-t5cmp="${esc(f.uid)}|${esc(y)}">See the crew's picks</button>`}</div></div>
    <div class="fsoc" data-soc="${esc(key)}">${hornsBtn(key, c)}<button class="fcm${open ? " on" : ""}" data-fcmt="${esc(key)}" aria-expanded="${open}"><span>💬</span><b>${c && c.comments.length || ""}</b></button><span class="likers ro">${c && c.likes.length ? "🤘 " + esc(likeNames(c)) : ""}</span></div>
    ${open ? `<div class="fthread" data-thread="${esc(key)}"><div class="cmlist">${c ? commentHTML(key, c) : `<div class="ro">Loading…</div>`}</div><div class="cform"><input class="fin" data-fin="${esc(key)}" maxlength="500" placeholder="Say something…" aria-label="Write a comment"><button class="btn red" data-fpost="${esc(key)}">Post</button></div></div>` : ""}
  </article>`;
}

document.addEventListener("click", e => {
  if (e.target.classList && e.target.classList.contains("modal") && e.target.querySelector(".t5box")) { $("#modalRoot").innerHTML = ""; return; }
  const b = e.target.closest && e.target.closest("[data-t5pick],[data-t5view],[data-t5cmp],[data-t5no],[data-t5tog],[data-t5up],[data-t5dn],[data-t5rm],[data-t5save],[data-t5clear],[data-t5close]"); if (!b || !ME) return;
  const d = b.dataset;
  if (d.t5pick) { e.preventDefault(); e.stopPropagation(); openTop5Pick(d.t5pick); }
  else if (d.t5view) { e.preventDefault(); e.stopPropagation(); openTop5View(null, d.t5view); }
  else if (d.t5cmp) { e.preventDefault(); e.stopPropagation(); const [uid, y] = d.t5cmp.split("|"); ensureFriendFull(uid); openTop5View(uid, y); }
  else if (d.t5no) { try { const no = JSON.parse(localStorage.getItem("pitlog.t5no") || "[]"); no.push(d.t5no); localStorage.setItem("pitlog.t5no", JSON.stringify(no)); } catch (_) {} renderTab(); }
  else if (d.t5tog) { const i = T5P.ids.indexOf(d.t5tog), max = Math.min(T5_MAX, t5Cands(T5P.y).length);
    if (i >= 0) T5P.ids.splice(i, 1); else if (T5P.ids.length < max) T5P.ids.push(d.t5tog); else { toast(`Your top ${max} is full. Take one off first.`); return; }
    const sc = $("#modalRoot .mbox").scrollTop; drawTop5Pick(); $("#modalRoot .mbox").scrollTop = sc; }
  else if (d.t5up || d.t5dn) { const i = Number(d.t5up || d.t5dn), j = d.t5up ? i - 1 : i + 1; if (j < 0 || j >= T5P.ids.length) return; [T5P.ids[i], T5P.ids[j]] = [T5P.ids[j], T5P.ids[i]]; const sc = $("#modalRoot .mbox").scrollTop; drawTop5Pick(); $("#modalRoot .mbox").scrollTop = sc; }
  else if (d.t5rm) { T5P.ids.splice(Number(d.t5rm), 1); const sc = $("#modalRoot .mbox").scrollTop; drawTop5Pick(); $("#modalRoot .mbox").scrollTop = sc; }
  else if ("t5save" in d) saveTop5(false);
  else if ("t5clear" in d) saveTop5(true);
  else if ("t5close" in d) $("#modalRoot").innerHTML = "";
}, true);
document.addEventListener("input", e => { if (e.target.id === "t5q") { T5P.q = e.target.value; t5Filter(); } });
/* ---------- A night with your crew: extra tickets, show chat, cancelled shows ---------- */
const dayAfter = (iso, n) => L_addDaysISO(iso, n);
const lastDayOf = s => (s && s.endDate && s.endDate > s.date ? s.endDate : (s && s.date) || "");
const multiDay = s => !!(s && s.endDate && s.endDate > s.date);
// "Dec 28, 2026", or for more than one day "Dec 28 – 30, 2026", "Aug 30 – Sep 1, 2026", "Dec 31, 2026 – Jan 2, 2027".
function shortDates(s){ if (!multiDay(s)) return fmtDate(s.date); const a = parse(s.date), b = parse(s.endDate);
  return a.y !== b.y ? `${fmtDate(s.date)} – ${fmtDate(s.endDate)}` : `${MONTHS[a.m - 1]} ${a.d} – ${a.m === b.m ? "" : MONTHS[b.m - 1] + " "}${b.d}, ${b.y}`; }
// What a show that isn't over says on its card.
const aheadWord = s => isUpcoming(s) ? "Upcoming" : s.date === todayISO ? "Tonight" : "On now";
const upOrToday = s => !!(s && s.date && lastDayOf(s) >= todayISO);
// Your upcoming shows are hidden from your crew by your own setting: extra tickets couldn't reach anyone.
const crewSeesUpcoming = () => ["public", "crew"].includes(MY().upcoming);

/* ---------- Extra tickets ----------
   show.extra = { n, note, at, to } on your own upcoming show. Your crew sees it on the show, in the feed and on Home, and
   can tap "I want it" (ticketAsks/{owner__show}/u/{them}). You pick who gets it. No prices, seats or files. */
const extraOf = s => (s && s.extra && Number(s.extra.at) && upOrToday(s) && !s.cancelled ? s.extra : null);
const extraText = n => `${n} extra ticket${Number(n) === 1 ? "" : "s"}`;
const ASKS = new Map(); // "owner__show" -> [{uid, handle, name}] (your show) or [{you}] (theirs)
async function loadAsks(key, mine){
  try { if (mine) ASKS.set(key, (await getDocs(collection(fdb, "ticketAsks", key, "u"))).docs.map(d => d.data()));
    else { const d = await getDoc(doc(fdb, "ticketAsks", key, "u", ME.uid)); ASKS.set(key, d.exists() ? [d.data()] : []); } } catch (_) { ASKS.set(key, ASKS.get(key) || []); }
  const box = $("#extrabox"); if (box && draft && box.dataset.key === key) box.innerHTML = extraBody(draft, S.openFriend || ME.uid);
}
function extraBody(d, owner){
  const x = extraOf(d), key = owner + "__" + d.id, mine = owner === ME.uid, asks = ASKS.get(key) || [];
  if (mine) {
    if (!x) return `<button type="button" class="btn" data-exnew>I have an extra ticket</button><div class="ro">Tell your crew you've got a spare for this one.</div>`;
    const waiting = asks.filter(a => !(x.to || []).includes(a.uid) && !BLK.mine.has(a.uid)), gave = (x.to || []).map(u => FR[u] ? crewLabel(FR[u]) : "someone");
    return `<div class="exhead"><b>${x.n > 0 ? `You're offering ${extraText(x.n)}` : "Your extra ticket is taken"}</b>${x.note ? `<div class="ro">“${esc(x.note)}”</div>` : ""}${gave.length ? `<div class="ro">Went to ${esc(gave.join(", "))}</div>` : ""}</div>
      ${x.n > 0 ? (waiting.length ? waiting.map(a => `<div class="exask"><span>${avatar((FR[a.uid] || {}).photo, a.name || a.handle, "sm")} <b>${esc(personLabel(a.uid, "@" + a.handle))}</b> wants it</span><button type="button" class="btn red sm" data-exgive="${esc(a.uid)}">Give it to them</button></div>`).join("") : `<div class="ro">Nobody's asked yet. You'll get an alert when someone does.</div>`) : ""}
      <div class="tagrow">${x.n > 0 ? `<button type="button" class="btn sm" data-exnew>Change</button>` : ""}<button type="button" class="btn ghost sm" data-exoff>${x.n > 0 ? "Take it down" : "Clear this"}</button></div>`;
  }
  if (!x) return "";
  const f = FR[owner] || {}, yours = (x.to || []).includes(ME.uid), asked = asks.some(a => a.uid === ME.uid);
  return `<div class="exhead"><b>${yours ? `${esc(personLabel(owner, "They"))}'s extra ticket is yours 🤘` : x.n > 0 ? `${esc(personLabel(owner, "They"))} has ${extraText(x.n)}` : `${esc(personLabel(owner, "They"))}'s extra ticket is taken`}</b>${x.note ? `<div class="ro">“${esc(x.note)}”</div>` : ""}</div>
    ${yours ? `<div class="ro">Sort out the handoff between the two of you.</div>` : x.n > 0 ? (asked ? `<div class="tagrow"><span class="chip tog">You asked for it</span><button type="button" class="linkbtn" data-exunask>Never mind</button></div>` : `<div class="tagrow"><button type="button" class="btn red" data-exask>I want it</button></div>`) : ""}`;
}
function extraBox(d, owner){
  if (!d || d.id === "__new" || !upOrToday(d) || d.cancelled) return ""; const mine = owner === ME.uid; if (!mine && !extraOf(d)) return ""; if (mine && !friendList().length) return "";
  const key = owner + "__" + d.id; if (extraOf(d) && !ASKS.has(key)) { ASKS.set(key, []); loadAsks(key, mine); }
  return `<div class="extrabox${extraOf(d) ? " on" : ""}" id="extrabox" data-key="${esc(key)}">${extraBody(d, owner)}</div>`;
}
const redrawExtra = d => { const box = $("#extrabox"); if (box) { box.classList.toggle("on", !!extraOf(d)); box.innerHTML = extraBody(d, S.openFriend || ME.uid); } };
function extraModal(){
  const d = draft, root = $("#modalRoot"), x = extraOf(d) || { n: 1, note: "" }; let n = Math.max(1, Number(x.n) || 1);
  if (!crewSeesUpcoming()) { toast("Your crew can't see your upcoming shows right now. Set Upcoming shows to Crew only in Settings → Privacy first.", 5000); return; }
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Extra ticket"><div class="mbox">
    <h3>Extra ticket</h3><div class="ro"><b class="bone">${esc(headline(d) || "A show")}</b> · ${esc([fmtDate(d.date), d.venue].filter(Boolean).join(" · "))}</div>
    <div class="field"><span class="lbl">How many extra?</span><div class="stepper"><button type="button" class="btn" data-exn="-1" aria-label="One fewer">−</button><b class="num" id="exN" aria-live="polite">${n}</b><button type="button" class="btn" data-exn="1" aria-label="One more">+</button></div></div>
    <label class="field"><span class="lbl">Note (optional)</span><input id="exNote" maxlength="140" value="${esc(x.note || "")}" placeholder="Ex: GA floor, face value"></label>
    <div class="ro">Everyone in your crew gets an alert. Don't post barcodes, order numbers or account details.</div>
    <div class="mbtns"><button type="button" class="btn ghost" data-exx>Cancel</button><button type="button" class="btn red" data-exgo>Tell my crew</button></div></div></div>`;
  root.onclick = async e => {
    const b = e.target.closest("button"); if (!b) return; const close = () => { root.innerHTML = ""; root.onclick = null; };
    if (b.dataset.exn) { n = Math.min(8, Math.max(1, n + Number(b.dataset.exn))); $("#exN").textContent = n; return; }
    if (b.hasAttribute("data-exx")) return close();
    if (!b.hasAttribute("data-exgo")) return; b.disabled = true;
    const old = extraOf(d), note = ($("#exNote").value || "").trim().slice(0, 140), more = !old || n > Number(old.n || 0);
    const extra = { n, note, at: more ? Date.now() : old.at, to: old ? old.to || [] : [] }; // only a new or bigger offer alerts the crew again
    try { await saveExtra(d, extra); close(); toast(more ? "Your crew has been told" : "Updated"); } catch (err) { b.disabled = false; handleWriteErr(err); }
  };
}
async function saveExtra(d, extra){
  await updateDoc(myShow(d.id), { extra }); const s = S.shows.find(x => x.id === d.id); if (s) s.extra = extra; if (draft && draft.id === d.id) draft.extra = extra;
  const key = ME.uid + "__" + d.id; if (extra) loadAsks(key, true); redrawExtra(draft || d);
}
document.addEventListener("click", async e => {
  const t = e.target.closest && e.target.closest("[data-exnew],[data-exoff],[data-exgive],[data-exask],[data-exunask],[data-offgone],[data-offkeep],[data-offmark],[data-offmove]"); if (!t || t.closest("#modalRoot") || !draft) return;
  const d = draft, owner = S.openFriend || ME.uid, key = owner + "__" + d.id;
  try {
    if (t.hasAttribute("data-exnew")) return extraModal();
    if (t.hasAttribute("data-exoff")) { t.disabled = true; await saveExtra(d, null); toast("Taken down"); return; }
    if (t.dataset.exgive) { t.disabled = true; const x = extraOf(d); if (!x) return; await saveExtra(d, { ...x, n: Math.max(0, x.n - 1), to: [...new Set([...(x.to || []), t.dataset.exgive])].slice(-8) }); toast(`Told ${FR[t.dataset.exgive] ? crewLabel(FR[t.dataset.exgive]) : "them"} it's theirs`); return; }
    if (t.hasAttribute("data-exask")) { t.disabled = true; const me = { uid: ME.uid, name: PROFILE.name || "", handle: PROFILE.handle || "" }; await setDoc(doc(fdb, "ticketAsks", key, "u", ME.uid), { ...me, at: serverTimestamp() }); ASKS.set(key, [me]); redrawExtra(d); toast(`${FR[owner] ? crewLabel(FR[owner]) : "They"} will get an alert`); return; }
    if (t.hasAttribute("data-exunask")) { await deleteDoc(doc(fdb, "ticketAsks", key, "u", ME.uid)); ASKS.set(key, []); redrawExtra(d); return; }
    // Cancelled shows
    if (t.hasAttribute("data-offgone")) { await del(); return; }
    if (t.dataset.offmove) { const patch = { date: t.dataset.offmove, cancelled: null, stillOn: null, ...(d.endDate ? { endDate: "" } : {}) }; t.disabled = true; await updateDoc(myShow(d.id), patch); const s = S.shows.find(x => x.id === d.id); for (const o of [s, draft]) if (o) Object.assign(o, patch); renderSheet(); pushShared({ ...d, ...patch }); toast(`Moved to ${fmtDate(patch.date)}`); return; }
    if (t.hasAttribute("data-offkeep")) { const st = d.cancelled && (d.cancelled.status === "moved" ? "moved " + d.cancelled.to : d.cancelled.status); await updateDoc(myShow(d.id), { cancelled: null, stillOn: st || "cancelled" }); const s = S.shows.find(x => x.id === d.id); for (const o of [s, draft]) if (o) { o.cancelled = null; o.stillOn = st; } renderSheet(); toast("Got it. It's back on your calendar."); return; }
    if (t.hasAttribute("data-offmark")) {
      if (!t.classList.contains("arm")) { t.classList.add("arm"); t.textContent = "Tap again: it's cancelled"; setTimeout(() => { if (t.isConnected) { t.classList.remove("arm"); t.textContent = "Show cancelled?"; } }, 4000); return; }
      const cancelled = { status: "cancelled", at: Date.now(), src: "me" }; await updateDoc(myShow(d.id), { cancelled }); const s = S.shows.find(x => x.id === d.id); for (const o of [s, draft]) if (o) o.cancelled = cancelled; SHOW_MENU = false; renderSheet(); toast("Marked cancelled. Crew with this show will be told.", 3500);
    }
  } catch (err) { t.disabled = false; handleWriteErr(err); }
});
/* ---------- Cancelled and postponed shows ----------
   show.cancelled = { status, at, src: "tm" (Ticketmaster, set by the server) or "me", url }. A cancelled night never counts in stats. */
const offWord = c => ({ postponed: "Postponed", moved: "New date" })[c && c.status] || "Cancelled";
function offBox(d, ro){
  const c = d && d.cancelled; if (!c) return ""; const st = c.status, day = c.to ? fmtDate(c.to) : "";
  const text = c.src === "me" ? (ro ? "They marked this show as cancelled." : "You marked this show as cancelled. It won't count in your stats.")
    : st === "moved" ? `Ticketmaster now lists this show on <b class="bone">${esc(day)}</b>.${ro ? "" : " Tickets usually carry over, but check with wherever you bought yours."}`
    : st === "postponed" ? `Ticketmaster lists this show as postponed.${ro ? "" : " Edit the date once there's a new one."}` : `Ticketmaster lists this show as cancelled.${ro ? "" : " It won't count in your stats. Check with wherever you bought tickets about a refund."}`;
  return `<div class="sect offbox"><div><b>${offWord(c)}</b><div class="ro">${text}</div></div>
    ${ro ? "" : `<div class="tagrow">${st === "moved" && c.to ? `<button type="button" class="btn red sm" data-offmove="${esc(c.to)}">Move it to ${esc(day)}</button>` : ""}<button type="button" class="btn sm" data-offkeep>${c.src === "me" ? "It's back on" : st === "moved" ? "Keep my date" : "It's still on"}</button><button type="button" class="btn ghost sm" data-offgone>Remove from my shows</button></div>`}</div>`;
}

/* ---------- Show chat ----------
   One thread per night at chats/{id} (messages in /m) for the people going. The server decides who's in it (chatOpen,
   chatAdd, chatLeave); members write messages and keep the plan line. Read markers and mutes are private to you. */
let CHATS = [], CHATP = { seen: {}, mute: {} }, CHAT = { id: "", msgs: [], unsub: null, act: "", loaded: false };
function watchChats(){
  CHATS = []; CHATP = { seen: {}, mute: {} };
  UNSUBS.push(onSnapshot(query(collection(fdb, "chats"), where("members", "array-contains", ME.uid)), snap => {
    CHATS = snap.docs.map(d => ({ id: d.id, ...d.data() })); CHATS.loaded = true; updateBell();
    if (S.tab === "chat") { if (CHAT.id && !CHATS.some(c => c.id === CHAT.id) && CHAT.loaded && Date.now() - CHAT.since > 6000) { S.tab = "inbox"; renderTab(); return; } drawChatTop(); }
    if (S.open || LB || $("#modalRoot").innerHTML) return; if (S.tab === "inbox") renderInbox(); else if (HOME_TABS.has(S.tab)) rerenderSoft();
  }, err => console.warn("chats", err)));
  UNSUBS.push(onSnapshot(doc(fdb, "users", ME.uid, "prefs", "chat"), d => { const x = d.exists() ? d.data() : {}; CHATP = { seen: x.seen || {}, mute: x.mute || {} }; updateBell(); }, () => {}));
  UNSUBS.push(() => { if (CHAT.unsub) CHAT.unsub(); CHAT = { id: "", msgs: [], unsub: null, act: "", loaded: false }; });
}
const chatUnread = c => !!(c && c.last && c.last.uid !== ME.uid && Number(c.last.at) > (Number(CHATP.seen[c.id]) || 0) && !BLK.mine.has(c.last.uid));
// Chats stay after the show. Up front: nights still to come (soonest first), then past ones people are talking in.
const lastAt = c => Number(c.last && c.last.at) || Number(c.at) || 0, chatAhead = c => lastDayOf(c) >= dayAfter(todayISO, -2);
const aheadChats = () => CHATS.filter(chatAhead).sort((a, b) => a.date.localeCompare(b.date));
const pastChats = () => CHATS.filter(c => !chatAhead(c)).sort((a, b) => lastAt(b) - lastAt(a));
const liveChats = () => [...aheadChats(), ...pastChats().filter(c => chatUnread(c) || lastAt(c) > Date.now() - 14 * 864e5)];
const chatsWaiting = () => (ME ? CHATS.filter(c => chatUnread(c) && !CHATP.mute[c.id]) : []);
const chatFor = d => CHATS.find(c => sameShow(c, d));
const chatName = (c, uid) => uid === ME.uid ? "You" : FR[uid] ? crewLabel(FR[uid]) : "@" + ((c.names || {})[uid] || "someone");
function chatRow(c){
  const un = chatUnread(c), l = c.last && !BLK.mine.has(c.last.uid) ? c.last : null, n = (c.members || []).length;
  return `<button type="button" class="chatrow${un ? " unread" : ""}" data-chatgo="${esc(c.id)}"><span class="ct1"><b>${esc(headline(c) || "Show chat")}</b><span class="ro">${esc(fmtDate(c.date))} · ${n} ${n === 1 ? "person" : "people"}</span></span>
    <span class="ro ct2">${l ? `${esc(chatName(c, l.uid))}: ${esc(l.text)}` : "No messages yet"}</span>${un ? `<span class="ctdot" aria-label="New messages"></span>` : ""}</button>`;
}
const chatsBlock = () => { const l = liveChats(), old = pastChats().filter(c => !l.includes(c)); return l.length || old.length ? `<section class="sect"><h3>Show chats <span class="lbl">${l.length + old.length}</span></h3>${l.slice(0, 20).map(chatRow).join("")}${old.length ? `<details class="spoil choldd" data-slopen="chats:old"${SL_OPEN.has("chats:old") ? " open" : ""}><summary><span class="fst"><b>Earlier nights</b><span class="ro">${old.length} chat${old.length > 1 ? "s" : ""}</span></span><span class="chev" aria-hidden="true">›</span></summary>${old.map(chatRow).join("")}</details>` : ""}</section>` : ""; };
async function openChatFor(arg, btn){
  const was = btn && btn.innerHTML; if (btn) { btn.disabled = true; (btn.querySelector(".s") || btn.querySelector("svg ~ span") || btn).textContent = "Opening…"; }
  let r; try { r = await callAccount("chatOpen", arg); } catch (e) { r = { error: e.message }; }
  if (r.error || !r.id) { if (btn) { btn.disabled = false; btn.innerHTML = was; } toast(r.error || "Couldn't open the chat. Try again.", 4000); return; }
  goChat(r.id, r.created);
}
// Back from a chat goes where you came from.
const chatBack = () => HOME_TABS.has(prevTab()) ? `<button class="backlink" data-hback>‹ ${prevTab() === "home" ? "Home" : "Back"}</button>` : `<button class="backlink" data-gotab="inbox">‹ Activity</button>`;
function goChat(id, fresh){ if (holdForm(() => goChat(id, fresh))) return; if (S.open) closeSheet(); CHAT.fresh = !!fresh; S.chatId = id; S.tab = "chat"; renderTab(); window.scrollTo(0, 0); }
function markChatSeen(id){
  const c = CHATS.find(x => x.id === id), at = Math.max(Date.now(), Number(c && c.last && c.last.at) || 0); if (!c || !(Number(CHATP.seen[id]) < at) && CHATP.seen[id]) return; if (c && !chatUnread(c) && CHATP.seen[id]) return;
  CHATP.seen[id] = at; updateBell(); setDoc(doc(fdb, "users", ME.uid, "prefs", "chat"), { seen: { [id]: at } }, { merge: true }).catch(() => {});
}
const linkify = t => esc(t).replace(/https?:\/\/[^\s<]+/g, u => `<a href="${u}" target="_blank" rel="noopener noreferrer nofollow">${u}</a>`);
function renderChat(){
  const id = S.chatId, view = $("#view");
  if (CHAT.id !== id) { if (CHAT.unsub) CHAT.unsub(); const fresh = CHAT.fresh; CHAT = { id, msgs: [], unsub: null, act: "", loaded: false, fresh, since: Date.now() };
    CHAT.unsub = onSnapshot(query(collection(fdb, "chats", id, "m"), orderBy("at", "desc"), limit(200)), snap => { if (CHAT.id !== id) return; CHAT.msgs = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => actMs(a) - actMs(b)); CHAT.loaded = true; drawChatMsgs(); }, () => { if (CHAT.id === id) { CHAT.err = true; drawChatMsgs(); } }); }
  view.innerHTML = `<div class="chat"><div id="chtop"></div><div id="chmsgs" class="chmsgs" role="log" aria-live="polite" aria-label="Messages"></div>
    <form id="chform" class="cform chform" autocomplete="off"><input id="chin" maxlength="500" placeholder="Message…" aria-label="Message"><button class="btn red" type="submit">Send</button></form></div>`;
  drawChatTop(); drawChatMsgs(true);
  if (CHAT.fresh) { CHAT.fresh = false; setTimeout(() => chatPeople(true), 250); }
}
function drawChatTop(){
  const box = $("#chtop"); if (!box) return; const c = CHATS.find(x => x.id === CHAT.id);
  if (!c) { box.innerHTML = `${chatBack()}${Date.now() - CHAT.since < 6000 ? `<div class="ro" role="status">Opening the chat…</div>` : CHATS.loaded ? `<div class="empty"><h3>Not available</h3><div>You left this chat, or everyone did.</div></div>` : ""}`; if (Date.now() - CHAT.since < 6000) setTimeout(() => { if (S.tab === "chat") drawChatTop(); }, 6100); return; }
  const mine = S.shows.find(s => sameShow(s, c)), who = (c.members || []).map(u => chatName(c, u)), pin = c.pin && c.pin.text;
  box.innerHTML = `<div class="chhead">${chatBack()}<span class="tagrow"><button type="button" class="btn sm" data-chpeople>People</button><button type="button" class="btn sm ghost" data-chmute aria-pressed="${!!CHATP.mute[c.id]}">${CHATP.mute[c.id] ? "Unmute" : "Mute"}</button></span></div>
    <h2 class="chtitle">${mine ? `<button class="bandlink" data-open="${esc(mine.id)}">${esc(headline(c) || "Show chat")}</button>` : esc(headline(c) || "Show chat")}</h2>
    <div class="ro">${esc([fmtDate(c.date), c.venue, c.city].filter(Boolean).join(" · "))}</div><div class="ro chwho">${esc(who.slice(0, 6).join(", "))}${who.length > 6 ? ` +${who.length - 6}` : ""}</div>
    ${!pin && !chatAhead(c) ? "" : `<button type="button" class="chpin${pin ? " on" : ""}" data-chpin><span class="lbl">The plan</span>${pin ? `<span>${esc(c.pin.text)}</span>` : `<span class="ro">Pin where and when you're meeting</span>`}<span class="linkbtn">${pin ? "Edit" : "Add"}</span></button>`}`;
}
function drawChatMsgs(first){
  const box = $("#chmsgs"), c = CHATS.find(x => x.id === CHAT.id) || {}; if (!box) return;
  if (CHAT.err) { box.innerHTML = `<div class="ro">Couldn't load this chat.</div>`; return; } if (!CHAT.loaded) { box.innerHTML = `<div class="ro">Loading…</div>`; return; }
  const list = CHAT.msgs.filter(m => m.sys || !BLK.mine.has(m.uid)); let last = "", day = "";
  box.innerHTML = list.length ? list.map(m => { const ms = actMs(m), dt = new Date(ms), dk = dt.toDateString(), sep = dk !== day ? `<div class="chday lbl">${esc(dt.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }))}</div>` : ""; day = dk;
    if (m.sys) { last = ""; return `${sep}<div class="chsys ro">${esc(m.text)}</div>`; }
    const me = m.uid === ME.uid, head = m.uid !== last || sep; last = m.uid;
    return `${sep}<div class="chm${me ? " me" : ""}">${head && !me ? `<span class="chn">${esc(chatName(c, m.uid))}</span>` : ""}<span class="chline"><span class="chb" data-chact="${esc(m.id)}">${linkify(m.text)}</span><button type="button" class="chdots" data-chact="${esc(m.id)}" aria-expanded="${CHAT.act === m.id}" aria-label="Message options">⋯</button></span>
      ${CHAT.act === m.id ? `<span class="chacts"><span class="ro">${esc(dt.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }))}</span>${me ? `<button type="button" class="linkbtn" data-chdel="${esc(m.id)}">Delete</button>` : `<button type="button" class="linkbtn" data-chrep="${esc(m.id)}">Report</button>`}</span>` : ""}</div>`; }).join("")
    : `<div class="ro chempty">${c.date && lastDayOf(c) < todayISO ? "Nothing here yet. How was it?" : "Nothing here yet. Say when you're getting there."}</div>`;
  markChatSeen(CHAT.id);
  const near = document.documentElement.scrollHeight - window.innerHeight - window.scrollY < 260; if (first || near || CHAT.sent) { CHAT.sent = false; requestAnimationFrame(() => window.scrollTo(0, document.documentElement.scrollHeight)); }
}
document.addEventListener("submit", async e => {
  if (e.target.id !== "chform") return; e.preventDefault(); const i = $("#chin"), text = (i.value || "").trim().slice(0, 500); if (!text) return; i.value = ""; CHAT.sent = true;
  try { await addDoc(collection(fdb, "chats", CHAT.id, "m"), { uid: ME.uid, name: PROFILE.name || "", handle: PROFILE.handle || "", text, at: serverTimestamp() }); } catch (err) { i.value = text; handleWriteErr(err); }
});
document.addEventListener("click", async e => {
  const t = e.target.closest && e.target.closest("[data-chatgo],[data-chatopen],[data-chatplan],[data-chact],[data-chdel],[data-chrep],[data-chpin],[data-chmute],[data-chpeople]"); if (!t || t.closest("#modalRoot") || e.target.closest(".chb a")) return;
  if (t.dataset.chatgo) return goChat(t.dataset.chatgo);
  if (t.dataset.chatopen) return openChatFor({ show: t.dataset.chatopen }, t);
  if (t.dataset.chatplan) return openChatFor({ plan: t.dataset.chatplan }, t);
  if (t.dataset.chact) { CHAT.act = CHAT.act === t.dataset.chact ? "" : t.dataset.chact; drawChatMsgs(); return; }
  if (t.dataset.chdel) { try { await deleteDoc(doc(fdb, "chats", CHAT.id, "m", t.dataset.chdel)); } catch (err) { handleWriteErr(err); } return; }
  if (t.dataset.chrep) { const m = CHAT.msgs.find(x => x.id === t.dataset.chrep); if (m) reportUser(m.uid, { path: `chats/${CHAT.id}/m/${m.id}`, what: "message", text: m.text }); return; }
  if (t.hasAttribute("data-chmute")) { const on = !CHATP.mute[CHAT.id]; CHATP.mute[CHAT.id] = on; drawChatTop(); toast(on ? "Muted. No alerts from this chat." : "Alerts are back on for this chat"); setDoc(doc(fdb, "users", ME.uid, "prefs", "chat"), { mute: { [CHAT.id]: on } }, { merge: true }).catch(handleWriteErr); return; }
  if (t.hasAttribute("data-chpeople")) return chatPeople(false);
  if (t.hasAttribute("data-chpin")) return chatPin();
});
function chatPin(){
  const c = CHATS.find(x => x.id === CHAT.id), root = $("#modalRoot"), id = CHAT.id; if (!c) return;
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="The plan"><div class="mbox"><h3>The plan</h3><div class="ro">Stays at the top of the chat. Anyone here can edit it.</div>
    <label class="field"><span class="lbl">Where and when</span><textarea id="chpinT" maxlength="200" rows="3" placeholder="Ex: Doors 6. Meet at the bar across the street at 5.">${esc((c.pin && c.pin.text) || "")}</textarea></label>
    <div class="mbtns"><button type="button" class="btn ghost" data-pinx>Cancel</button><button type="button" class="btn red" data-pingo>Save</button></div></div></div>`;
  root.onclick = async e => { const b = e.target.closest("button"); if (!b) return; if (b.hasAttribute("data-pinx")) { root.innerHTML = ""; root.onclick = null; return; } if (!b.hasAttribute("data-pingo")) return; b.disabled = true;
    try { await updateDoc(doc(fdb, "chats", id), { pin: { text: $("#chpinT").value.trim().slice(0, 200), by: ME.uid, at: serverTimestamp() } }); root.innerHTML = ""; root.onclick = null; } catch (err) { b.disabled = false; handleWriteErr(err); } };
}
// Who's in the chat, and adding your own crew (people already going are ticked when a chat is new).
function chatPeople(fresh){
  const c = CHATS.find(x => x.id === CHAT.id), root = $("#modalRoot"), id = CHAT.id; if (!c) { if (fresh && !CHATS.some(x => x.id === id)) setTimeout(() => { if (S.tab === "chat" && CHAT.id === id && CHATS.some(x => x.id === id)) chatPeople(true); }, 900); return; }
  const inn = new Set(c.members || []), going = f => sameAny(c, f.shows || []) || PLANS.some(p => sameShow(p, c) && (p.answers || {})[f.uid] === "going"), rest = friendList().filter(f => !inn.has(f.uid)).sort((a, b) => going(b) - going(a));
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="People in this chat"><div class="mbox"><h3>${fresh ? (lastDayOf(c) < todayISO ? "Who was there?" : "Who's coming?") : "People"}</h3>
    ${fresh ? `<div class="ro">Add the crew you want in this chat. They get an alert.</div>` : `<div class="ro">In the chat: ${esc((c.members || []).map(u => chatName(c, u)).join(", "))}. People can be your crew's crew too.</div>`}
    ${rest.length ? `<div class="lbl" style="margin-top:10px">Add from your crew</div><div class="wlist">${rest.map(f => `<label class="wcheck"><input type="checkbox" value="${esc(f.uid)}" ${fresh && going(f) ? "checked" : ""}>${avatar(f.photo, f.name, "sm")}<span>${esc(f.name || f.handle)} <span class="ro">@${esc(f.handle)}${going(f) ? (lastDayOf(c) < todayISO ? " · was there" : " · going") : ""}</span></span></label>`).join("")}</div>` : `<div class="ro" style="margin-top:8px">Everyone in your crew is already here.</div>`}
    <div class="ro">The chat stays after the show, so you can talk about it.</div>
    <div class="mbtns">${fresh ? "" : `<button type="button" class="btn warn" data-chleave>Leave chat</button>`}<button type="button" class="btn ghost" data-cpx>${fresh ? "Skip" : "Close"}</button>${rest.length ? `<button type="button" class="btn red" data-cpgo>Add</button>` : ""}</div></div></div>`;
  root.onclick = async e => { const b = e.target.closest("button"); if (!b) return; const close = () => { root.innerHTML = ""; root.onclick = null; };
    if (b.hasAttribute("data-cpx")) return close();
    if (b.hasAttribute("data-chleave")) { if (!b.classList.contains("arm")) { b.classList.add("arm"); b.textContent = "Tap again to leave"; return; } b.disabled = true; try { await callAccount("chatLeave", { id }); close(); S.tab = "inbox"; renderTab(); toast("You left the chat"); } catch (err) { b.disabled = false; toast(err.message || "Couldn't leave. Try again."); } return; }
    if (!b.hasAttribute("data-cpgo")) return; const uids = [...root.querySelectorAll(".wlist input:checked")].map(i => i.value); if (!uids.length) { close(); return; } b.disabled = true;
    try { const r = await callAccount("chatAdd", { id, uids }); if (r.error) throw new Error(r.error); close(); toast(r.added ? `Added ${r.added} ${r.added === 1 ? "person" : "people"}${r.skipped ? `. ${r.skipped} couldn't be added` : ""}` : "They can't be added to this chat", 3500); } catch (err) { b.disabled = false; toast(err.message || "Couldn't add them. Try again."); } };
}

/* ---------- Your first shows ----------
   New here: name a band or two you've seen (up to three, with the venue if you remember it), tick the nights you were there (near you first), done. Runs once after
   sign-up, and from Get started. Nights come from setlist.fm through the same search as Discover → Past shows. */
const FIRST = { step: 0, names: ["", "", ""], venues: ["", "", ""], bands: [], sel: new Map(), all: new Set(), added: 0 };
function openFirst(){ $("#modalRoot").innerHTML = ""; Object.assign(FIRST, { step: 0, names: ["", "", ""], venues: ["", "", ""], bands: [], sel: new Map(), all: new Set(), added: 0 }); S.tab = "first"; renderTab(); window.scrollTo(0, 0); trackScreen("first"); }
const firstNear = x => { const st = homeState(); return !!st && nearStates(st, (S.home || {}).radius || 100).includes((String(x.city || "").match(/, ([A-Z]{2})$/) || [])[1]); };
function renderFirst(){
  const F = FIRST, view = $("#view");
  if (F.step === 0) { view.innerHTML = `<div class="first"><span class="lbl">Step 1 of 2</span><h2 class="hh2">Name a band or two you've seen live</h2><div class="ro">We'll find their shows${homeState() ? " near you" : ""} and you tick the nights you were there. Remember the venue? Add it and we'll go straight to that show.</div>
      <form id="firstForm" autocomplete="off">${F.names.map((n, i) => `<div class="fpair"><input class="search" data-fband="${i}" value="${esc(n)}" maxlength="80" placeholder="${["A band you've seen", "Another one (optional)", "One more (optional)"][i]}" aria-label="Band ${i + 1}"><input class="search" data-fvenue="${i}" value="${esc(F.venues[i])}" maxlength="80" placeholder="Venue, if you remember" aria-label="Venue for band ${i + 1}, if you remember"></div>`).join("")}
      <button class="btn red" type="submit">Find my shows</button></form><div class="tagrow"><button type="button" class="linkbtn" data-fmanual>Add one by hand</button><button type="button" class="linkbtn" data-fskip>Skip for now</button></div></div>`; return; }
  if (F.step === 1) {
    const row = (x, bi) => { const k = pselKey(x), on = F.sel.has(k), p = parse(x.date), have = S.shows.some(o => sameShow(o, { date: x.date, venue: x.venue, lineup: [x.artist] }));
      return `<button type="button" class="fnight${on ? " on" : ""}" ${have ? "disabled" : `data-fnight="${bi}|${esc(k)}"`} role="checkbox" aria-checked="${on || have}"><span class="psel${on || have ? " on" : ""}" aria-hidden="true">${on || have ? "✓" : ""}</span><span class="pdate"><b class="num">${p.d}</b>${MONTHS[p.m - 1]} ${p.y}</span><span><b>${esc(x.venue || "Venue unknown")}</b><span class="ro">${esc(x.city || "")}${x.tour ? " · " + esc(x.tour) : ""}${have ? " · in your log" : ""}</span></span></button>`; };
    view.innerHTML = `<div class="first"><span class="lbl">Step 2 of 2</span><h2 class="hh2">Which nights were you there?</h2>${F.bands.map((b, bi) => {
      if (b.loading && !b.shows.length) return `<section class="sect"><h3>${esc(b.name)}</h3><div class="ro">Looking up their shows…</div></section>`;
      if (b.err) return `<section class="sect"><h3>${esc(b.name)}</h3><div class="ro">${esc(b.err)}</div><button type="button" class="btn sm" data-fretry="${bi}">Try again</button></section>`;
      const near = b.shows.filter(firstNear), far = b.shows.filter(x => !firstNear(x)), open = F.all.has(bi) || !near.length || !!b.at, old = b.shows.length ? parse(b.shows[b.shows.length - 1].date) : null;
      return `<section class="sect"><h3>${esc(b.name)}</h3>${!b.shows.length ? `<div class="ro">setlist.fm doesn't have shows for this name. Check the spelling, or add it by hand later.</div>` : ""}
        ${b.at ? `<div class="ro">Shows at “${esc(b.at)}”</div>` : b.missed ? `<div class="ro">No shows listed at “${esc(b.missed)}”. Here are their recent ones.</div>` : ""}
        ${near.length ? `<div class="lbl">Near you</div>${near.map(x => row(x, bi)).join("")}` : b.shows.length && homeState() ? `<div class="ro">None near you in their recent shows.</div>` : ""}
        ${far.length ? (open ? `${near.length ? `<div class="lbl">Everywhere else</div>` : ""}${far.map(x => row(x, bi)).join("")}` : `<button type="button" class="linkbtn" data-fall="${bi}">Show ${far.length} more from other places</button>`) : ""}
        ${b.at ? `<button type="button" class="btn sm ghost" data-fwide="${bi}" ${b.loading ? "disabled" : ""}>${b.loading ? "Looking…" : "Not these? See all their shows"}</button>` : ""}
        ${b.more ? `<button type="button" class="btn sm ghost" data-fmore="${bi}" ${b.loading ? "disabled" : ""}>${b.loading ? "Digging…" : `Older shows${old ? ` (before ${MONTHS[old.m - 1]} ${old.y})` : ""}`}</button>` : ""}</section>`; }).join("")}
      <div class="firstbar"><button type="button" class="btn ghost" data-fback>Back</button><button type="button" class="btn red" data-fadd ${F.sel.size && !F.adding ? "" : "disabled"}>${F.adding ? "Adding…" : F.sel.size ? `Add ${F.sel.size} show${F.sel.size > 1 ? "s" : ""}` : "Tick a night"}</button></div><button type="button" class="linkbtn" data-fskip>None of these</button></div>`; return; }
  const past = S.shows.filter(countsAsShow), bands = counts(past.flatMap(counted)).length, ven = counts(past.map(s => s.venue || "")).filter(v => v.name).length;
  view.innerHTML = `<div class="first done"><h2 class="hh2">That's a start 🤘</h2><div class="kpis"><span class="kpi"><b class="num">${past.length}</b><span>shows</span></span><span class="kpi"><b class="num">${bands}</b><span>bands seen</span></span><span class="kpi"><b class="num">${ven}</b><span>venues</span></span></div>
    <button type="button" class="fscopt" data-fagain><b>Add more bands</b><span class="ro">Same thing again. It adds up fast.</span></button><button type="button" class="fscopt" data-fcrew><b>Find your crew</b><span class="ro">See who was at the same shows, and who's going next.</span></button><button type="button" class="fscopt" data-frate><b>Rate your latest one</b><span class="ro">Skulls for the show, bars for the pit.</span></button>
    <button type="button" class="btn ghost" data-fskip>Go to Home</button></div>`;
}
async function firstLoad(bi){
  const b = FIRST.bands[bi]; if (!b || b.loading) return; b.loading = true; b.err = ""; if (S.tab === "first") renderFirst();
  try {
    if (b.venue) { const r = await callAccount("pastShows", { artist: b.name, venue: b.venue }), hits = (r.shows || []).filter(x => x.date <= todayISO); b.mbid = r.mbid || ""; if (r.artist) b.name = r.artist; b[hits.length ? "at" : "missed"] = b.venue; b.venue = ""; b.shows = hits; }
    if (!b.at) { const r = await callAccount("pastShows", { ...(b.mbid ? { mbid: b.mbid } : {}), artist: b.name, year: "", page: (b.page || 0) + 1 }); b.page = (b.page || 0) + 1; b.mbid = r.mbid || b.mbid; if (r.artist) b.name = r.artist; b.shows.push(...(r.shows || []).filter(x => x.date <= todayISO)); b.more = !!r.more; } }
  catch (e) { b.err = /busy/.test(e.message) ? "setlist.fm is busy right now. Give it a minute." : "Couldn't look this one up."; }
  b.loading = false; if (S.tab === "first" && FIRST.step === 1) renderFirst();
}
document.addEventListener("submit", e => { if (e.target.id !== "firstForm") return; e.preventDefault(); const F = FIRST;
  F.names = [...document.querySelectorAll("[data-fband]")].map(i => i.value.trim()); F.venues = [...document.querySelectorAll("[data-fvenue]")].map(i => i.value.trim());
  const picks = F.names.map((name, i) => ({ name, venue: F.venues[i] })).filter((x, i, a) => x.name && a.findIndex(y => normBand(y.name) === normBand(x.name) && y.venue.toLowerCase() === x.venue.toLowerCase()) === i);
  if (!picks.length) { toast("Name at least one band"); return; }
  F.bands = picks.map(x => ({ ...x, shows: [], page: 0, more: false })); F.sel = new Map(); F.all = new Set(); F.step = 1; renderFirst(); window.scrollTo(0, 0); (async () => { for (let i = 0; i < F.bands.length; i++) await firstLoad(i); })(); });
document.addEventListener("click", async e => {
  const t = e.target.closest && e.target.closest("[data-fnight],[data-fall],[data-fmore],[data-fwide],[data-fretry],[data-fback],[data-fadd],[data-fskip],[data-fmanual],[data-fagain],[data-fcrew],[data-frate],[data-first]"); if (!t) return; const F = FIRST, keep = window.scrollY;
  if (t.hasAttribute("data-first")) return openFirst();
  if (t.closest("#modalRoot") || S.tab !== "first") return;
  if (t.dataset.fnight) { const i = t.dataset.fnight.indexOf("|"), b = F.bands[Number(t.dataset.fnight.slice(0, i))], k = t.dataset.fnight.slice(i + 1), x = b && b.shows.find(y => pselKey(y) === k); if (!x) return; F.sel.has(k) ? F.sel.delete(k) : F.sel.set(k, x); renderFirst(); window.scrollTo(0, keep); }
  else if (t.dataset.fall) { F.all.add(Number(t.dataset.fall)); renderFirst(); window.scrollTo(0, keep); }
  else if (t.dataset.fwide) { const b = F.bands[Number(t.dataset.fwide)]; if (!b || b.loading) return; b.at = ""; b.shows = []; F.all.add(Number(t.dataset.fwide)); firstLoad(Number(t.dataset.fwide)); }
  else if (t.dataset.fmore || t.dataset.fretry) { firstLoad(Number(t.dataset.fmore || t.dataset.fretry)); window.scrollTo(0, keep); }
  else if (t.hasAttribute("data-fback")) { F.step = 0; renderFirst(); window.scrollTo(0, 0); }
  else if (t.hasAttribute("data-fagain")) { openFirst(); }
  else if (t.hasAttribute("data-fadd")) { F.adding = true; renderFirst(); window.scrollTo(0, keep); const had = S.shows.length; PAST.sel = new Map(F.sel); await addSelectedPast(); F.adding = false; const failed = PAST.sel.size > 0; PAST.sel = new Map(); if (failed) { renderFirst(); return; }
    F.sel = new Map(); F.step = 2; for (let i = 0; i < 20 && S.shows.length === had; i++) await new Promise(r => setTimeout(r, 100)); renderFirst(); window.scrollTo(0, 0); }
  else if (t.hasAttribute("data-fcrew")) { S.tab = "crew"; S.crewSel = null; renderTab(); window.scrollTo(0, 0); }
  else if (t.hasAttribute("data-frate")) { const p = sorted().filter(onceStarted).pop(); S.tab = "home"; renderTab(); if (p) openSheet(p.id, true); }
  else if (t.hasAttribute("data-fmanual")) { S.tab = "home"; renderTab(); openSheet("__new"); }
  else if (t.hasAttribute("data-fskip")) { S.tab = "home"; renderTab(); window.scrollTo(0, 0); }
});
// Straight after sign-up, once the (empty) log has loaded and setlist.fm look-ups are on.
function maybeFirst(tries = 0){
  if (!S.justJoined || !ME) return; if ((!S.loaded || !FEAT_OK) && tries < 12) { setTimeout(() => maybeFirst(tries + 1), 500); return; }
  S.justJoined = false; WN_DONE = true; if (S.shows.length || FEAT.setlist === false || S.open || $("#modalRoot").innerHTML || S.tab !== "home") return; openFirst();
}
/* ---------- "Is this one of the people in your log?" ----------
   When someone new joins your crew and your log has typed names that aren't linked to anyone, ask once whether any of
   them is this person, most likely first. Linking tags them on those shows. Answers are kept in prefs/names (private). */
// Each line is one name and its everyday short forms. A short form can be on several lines (Al, Chris, Sam...).
const NICKS = `aaron ron ronnie|abigail abby abbie gail|abraham abe bram|adam ad addy|addison addie addy|adrian ade|agnes aggie|alan allan allen al|albert al bert bertie|alberta bertie|alexander alex al xander zander sandy lex alec alejandro sasha|alexandra alexandria alex lexi lexie lexy sandra sandy alexa allie ali sasha|alfred al alf alfie fred freddie|alice ali allie|alicia ali allie lisha|allison alison ali allie ally|amanda mandy manda|amelia amy millie mia|amy ames|andrea andi andie drea dre|andrew andy drew andi andre andres dre|angela angie ang angel|angelina angie lina|ann anne anna annie ana nan nancy|annabelle anna annie belle bella|anthony antonio tony ant toni|antoinette toni nettie|archibald archie|arthur art artie|ashley ashleigh ash lee|audrey aud|augustus gus august|austin aus|barbara barb barbie babs|bartholomew bart|beatrice bea trixie bee|benjamin ben benji benny benjy|bernard bernie barney|bernadette bernie detta|beth bethany beth|beverly bev|blake|bradley brad|brandon bran|brendan bren|brenda bren|brian bryan bri|brianna brie bri breanna|bridget bridgette bridie biddy|brittany britt brit|brooklyn brooke|bruce|calvin cal|cameron cam|camille cam cami millie|candace candice candy|carl karl|caroline carolyn carol carrie caro lina|carter|casey case kc|cassandra cass cassie sandra|catherine katherine kathryn katharine cathy kathy kate katie katy kat cat kitty kay kit|cecilia cece celia|charles charlie chuck chas chip charley carlos|charlotte charlie lottie char|chelsea chels|cheryl cher sherry|chester chet|christian chris|christina kristina christine kristine chris chrissy tina kris krissy kristy christy|christopher chris topher kit cristopher kristopher kris|cindy cynthia cyn|clarence clare|claire clare clara|clayton clay|clifford cliff|clinton clint|cody codey|colin col|connor conor con|constance connie|corey cory cor|courtney court|craig|crystal krystal crys|curtis curt kurt|cassidy cass cassie|daniel dan danny dani|danielle dani dan danny ellie|darlene dar|darren daz|david dave davey davy|dawn|dean|deborah debra deb debbie debby|delilah lila|dennis denny den|derek derrick rick|desiree desi|destiny des|diana diane di|dominic dominick dom nick|dominique dom nikki|donald don donnie donny|donna|dorothy dot dottie dolly|douglas doug|dustin dusty|dylan dyl|edgar ed eddie|edward ed eddie ted teddy ned eduardo|edwin ed eddie|eleanor elle ellie nell nora lenore ella|elijah eli|elizabeth elisabeth liz lizzie lizzy beth betsy betty eliza lisa libby ellie elle bess lil lizbeth|ellen ellie nell|emily em emmy emmie millie|emma em emmy|emmanuel manny manuel|enrique rick ricky kiki|eric erik erick rick|erica erika ricki|ernest ernie|esther essie|ethan eth|eugene gene|evan ev|evelyn evie eve lyn|felicia fel lisha|florence flo flossie|frances fran frannie francie frankie|francesca fran frankie chess cesca|francis frank frankie fran francisco paco pancho|frank franklin frankie|frederick fred freddie freddy rick|gabriel gabe|gabriella gabrielle gabby gab ella bella brielle|garrett gary|gary gaz|genevieve gen viv eve evie|geoffrey jeffrey jeff geoff|george georgie jorge|georgia georgina georgie gina|gerald geraldine gerry jerry|gilbert gil bert gillbert|gillian jillian jill gill|giovanni gio gianni vanni|gloria glo|gordon gord gordy|grace gracie|graham gray|gregory greg gregg|gretchen gretch|guillermo memo bill will|gwendolyn gwen wendy|hannah han|harold hal harry|harrison harry|harriet hattie|harvey harv|hayden|heather heath|helen helena nell lena|henry hank harry hal|herbert herb bert|howard howie|hunter hunt|ian iain|ignacio nacho|isaac ike zac|isabel isabelle isabella izzy bella belle izzie|jackson jack jax|jacob jake jakob coby|jacqueline jackie jacqui jacky|james jim jimmy jimbo jamie jaime jay jem|janet jan|janice jan|jared jare|jasmine jas jazz jazzy|jason jay jase|jean jeanne jeannie|jeanette jeannie nettie jean|jeffrey jeff|jenna jen|jennifer jen jenny jenn jennie jenna|jeremiah jerry jeremy|jeremy jer jem|jerome jerry|jessica jess jessie jessi|jesse jess|jill jillian|joan joanie|joanna joanne jo joan annie|jocelyn joss jo|jodi jody|joel|john johnny jon jack johnnie juan ian sean|jonathan jon jonny john johnny nathan johnathan jono|jordan jordy jord|joseph joe joey jo jose pepe|josephine jo josie joey|joshua josh|joyce joy|judith judy jude|julia julie jules|julian jules|juliana julianne jules julie ana|justin jus|justine tina|kaitlyn caitlin katelyn kate katie kait cait kaity|karen kar|kayla kay|keith|kelly kel kells|kelsey kels|kendall ken|kenneth ken kenny|kevin kev|kimberly kim kimmy kimber|kirsten kristen kristin kris kirstie kristy krissy|kyle ky|lance|larry lawrence laurence larry laurie|laura laurie laur lori|lauren laurie ren laur|leah lee|leonard leo len lenny|leonardo leo lenny|leroy roy|leslie lesley les|lester les|lewis louis lou louie luis|lillian lily lil lilly|linda lindy lin|lindsay lindsey linds|logan loge|lorraine lori rainey|louise louisa lou lulu|lucas luke luca|lucille lucy lucia lu|lucinda cindy lucy|lydia lyd|mackenzie mckenzie kenzie mack kenz|madeline madeleine madelyn maddie maddy mads|madison maddie maddy mads|malcolm mal|marcus marc mark|margaret maggie meg megan peggy peg marge margie greta rita daisy margo|maria marie mary mia ria mari|mariana marianna mari ana|marilyn mari lyn|marissa mari rissa|marjorie marge margie|mark marc marky marco|marshall marsh|martha marty mattie|martin marty mart|martina marty tina|marvin marv|mary molly polly mae maria marie|matilda tilly mattie tilda|matthew matt matty mat mateo|maureen mo reenie|maurice mo moe|maxwell maximilian max|maxine max|megan meghan meg meggie|melanie mel|melinda mel mindy|melissa mel missy lissa|melvin mel|mercedes mercy sadie|meredith mer|michael mike mikey mick mickey mitch micky miguel mikael|michaela mikayla makayla kayla mick|michelle shell shelly mich elle micki|mildred millie|miles myles|miranda randi mandy mira|miriam mim mimi|mitchell mitch|mohammed muhammad mohamed mo|monica mon|morgan mo|natalie nat nattie natasha|natasha nat tasha|nathan nathaniel nate nat|neil neal|nicholas nick nicky nico nicolas nik cole klaus|nicole nicky nikki nic nik cole nicola|nora norah|norman norm|oliver ollie oli|olivia liv livvy livie ollie|oscar ozzie oz|owen|pamela pam pammy|parker park|patricia pat patty patti trish tricia patsy trisha|patrick pat paddy patty rick pads|paul paulie pablo|paula pauline polly|penelope penny nell|perry|peter pete petey pedro|peyton pey|philip phillip phil pip felipe|phoebe pheebs|priscilla cilla pris|rachel rachael rach rae|ralph ralphie|ramona mona|randall randolph randy|raymond ray|rebecca becca becky beck bec reba|regina gina reggie|reginald reg reggie|renee ren nay|reuben rube ruben|rhonda ron|richard rick ricky rich richie dick ricardo rico|riley ri|robert rob bob bobby robbie robby bert roberto bobbie|roberta bobbie robbie bert|robin robyn rob|roderick rod roddy rick|rodney rod|roger rog|roland rollie|ronald ron ronnie ronny|rosalie rose rosie|rosemary rose rosie romy|roxanne roxy rox|russell russ rusty|ruth ruthie|ryan ry|sabrina bri brina|salvatore sal sally|samantha sam sammy sammie|samuel sam sammy|sandra sandy sandi|sarah sara sally sadie|savannah sav anna vanna|scott scotty scottie|sean shaun shawn shane|sebastian seb bash bastian|serena rena|seth|shannon shan|sharon shari shaz|shelby shel|sheila shel|sheldon shel shelly|sherman sherm|shirley shirl|sidney sydney sid syd|silvia sylvia syl|simon si|sophia sophie sofia soph|spencer spence|stacey stacy stacie stace anastasia|stanley stan|stephanie steph stephie stevie steffi fanny|steven stephen steve stevie stefan esteban|stuart stewart stu|susan suzanne sue suzie susie suzy|tabitha tabby|tamara tammy tam tara|tammy tam|tanner tan|taylor tay|teresa theresa terry tess tessa tracy resa|terrence terry terrance|thaddeus thad tad|theodore ted teddy theo|theodora thea dora theo|thomas tom tommy thom tomas|tiffany tiff tiffy|timothy tim timmy|tobias toby|todd|tracy tracey trace|travis trav|trevor trev|tristan tris|tyler ty|tyrone ty|valerie val|vanessa nessa van ness|veronica ronnie vera ron roni|victor vic|victoria vicky vicki vic tori tory vickie|vincent vince vinny vinnie vin|violet vi|virginia ginny ginger gina|vivian viv vivienne|walter walt wally|wanda|warren|wayne|wendy wen|wesley wes|whitney whit|william will bill billy willy liam willie wills|winifred winnie fred|winston win|wyatt|yolanda yoli|yvonne vonnie|zachary zach zack zac zak zachariah|zoe zoey zo`
  .split("|").map(l => new Set(l.split(" ")));
const plainName = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/^@/, "").replace(/[^a-z0-9\s'-]/g, " ").replace(/['-]/g, "").replace(/\s+/g, " ").trim();
const sameNick = (a, b) => NICKS.some(g => g.has(a) && g.has(b));
// 0 to 1: how likely a typed name is this crew member.
function nameScore(f, typed){
  const n = plainName(typed), full = plainName(f.name), h = plainName(f.handle).replace(/[^a-z]/g, ""); if (!n) return 0;
  if (n === full || n === plainName(f.handle)) return 1;
  const [a, ...ar] = n.split(" "), [b, ...br] = full.split(" "), al = ar[ar.length - 1] || "", bl = br[br.length - 1] || "";
  let s = 0;
  if (b && a === b) s = .95;
  else if (b && sameNick(a, b)) s = .88;
  else if (b && a.length >= 4 && b.length >= 4 && lev(a, b) === 1) s = .76;
  else if (b && Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a))) s = .74;
  else if (b && a.length >= 7 && b.length >= 7 && lev(a, b) === 2) s = .6;
  else if (!al && bl && (a === bl || (bl.length >= 5 && a.length >= 5 && lev(a, bl) === 1))) s = .72; // goes by their last name
  else if (!al && b && bl && a === b[0] + bl[0]) s = .62; // initials
  if (s && al && bl && s < 1) { const ok = al === bl || (al.length === 1 && bl[0] === al) || (bl.length === 1 && al[0] === bl) || (al.length >= 4 && lev(al, bl) <= 1); s = ok ? Math.max(s, .97) : s * .4; } // both have a last name
  if (h && s < .7) { const w = n.replace(/ /g, ""); if (w.length >= 4 && h.includes(w)) s = Math.max(s, .7); else if (!al && NICKS.some(g => g.has(a) && [...g].some(x => x.length >= 4 && h.startsWith(x)))) s = Math.max(s, .57); }
  return s;
}
const NAME_LIKELY = .55;
// Typed names, most likely first. A name that already fits someone else in your crew drops down.
function rankNames(f){
  const others = friendList().filter(x => x.uid !== f.uid);
  return untaggedNames().map(e => { const raw = nameScore(f, e.name), taken = raw < 1 && others.some(o => nameMatches(o, e.name)); return { ...e, score: taken ? Math.min(raw, .3) : raw }; })
    .sort((a, b) => b.score - a.score || b.n - a.n || a.name.localeCompare(b.name));
}
// Tags one person on every show where any of these names is typed. They get one alert for the lot, not one per show.
// Where they're already tagged under another name, the two entries become one: the typed name stays and carries the tag.
async function linkNames(names, uid){
  const f = FR[uid]; if (!f || !names.length) return;
  const rows = [];
  for (const s of S.shows) {
    const hit = crew(s).filter(c => !tagFor(s, c) && names.some(x => ieq(x, c))); if (!hit.length) continue;
    const n = hit[0], was = tagsOf(s).filter(t => t.uid === uid), drop = [...was.map(t => t.name), ...hit.slice(1)];
    rows.push({ s, fresh: !was.length, now: { tagged: tagsOf(s).filter(t => t.uid !== uid).concat({ name: n, uid }), ...(drop.length ? { wentWith: crew(s).filter(c => c === n || !drop.some(d => ieq(d, c))) } : {}) },
      old: { tagged: tagsOf(s), ...(drop.length ? { wentWith: crew(s) } : {}) } });
  }
  if (!rows.length) { toast("Those names are already matched"); return; }
  const fresh = rows.filter(r => r.fresh).sort((a, b) => (b.s.date || "").localeCompare(a.s.date || "")), lead = fresh.find(r => r.s.date <= todayISO) || fresh[0], at = Date.now();
  const save = async (k, bulk) => { for (let i = 0; i < rows.length; i += 400) { const b = writeBatch(fdb); for (const r of rows.slice(i, i + 400)) b.update(myShow(r.s.id), { ...r[k], taggedUids: [...new Set(r[k].tagged.map(t => t.uid))], ...(bulk && r.fresh && fresh.length > 1 ? { tagBulk: { at, uid, n: fresh.length, lead: r === lead } } : {}) }); await b.commit(); } };
  const redraw = () => { if (S.tab === "settings" && S.setSec === "crewnames") renderSettings(); };
  try { await save("now", true); redraw();
    toastUndo(`Matched ${names.map(n => `"${n}"`).join(", ")} to @${f.handle} on ${rows.length} show${rows.length === 1 ? "" : "s"}`, async () => { await save("old", false); redraw(); toast("Match undone"); }); } catch (e) { handleWriteErr(e); }
}
// The name already typed on a show that's clearly this person, so tagging them uses it instead of listing them twice.
function typedNameFor(f, names, tags){
  const free = names.filter(n => !tags.some(t => ieq(t.name, n))), others = friendList().filter(o => o.uid !== f.uid);
  const best = free.map(n => ({ n, v: nameScore(f, n) })).filter(x => x.v >= .7 && (x.v === 1 || !others.some(o => nameScore(o, x.n) >= x.v))).sort((a, b) => b.v - a.v)[0];
  return best ? best.n : "";
}
let NAMEQ = { asked: null, t: 0 };
const NAMES_FROM = Date.UTC(2026, 11, 22, 12); // crew added before this existed aren't asked about; Settings → Crew names in your log looks back
function watchNameAsk(){
  NAMEQ = { asked: null, t: 0 }; const uid = ME.uid;
  getDoc(doc(fdb, "users", uid, "prefs", "names")).then(d => { if (ME && ME.uid === uid) { NAMEQ.asked = (d.exists() && d.data().asked) || {}; askNamesSoon(); } }).catch(() => {});
  UNSUBS.push(() => { clearTimeout(NAMEQ.t); NAMEQ = { asked: null, t: 0 }; });
}
function askNamesSoon(ms = 1200){ clearTimeout(NAMEQ.t); NAMEQ.t = setTimeout(askNames, ms); }
function nameAsked(uid){ NAMEQ.asked[uid] = Date.now(); setDoc(doc(fdb, "users", ME.uid, "prefs", "names"), { asked: { [uid]: Date.now() } }, { merge: true }).catch(() => {}); }
function askNames(){
  if (!ME || !NAMEQ.asked || !S.loaded) return;
  const since = r => actMs({ at: r.acceptedAt || r.createdAt });
  const fresh = REQ.in.concat(REQ.out).filter(r => r.status === "accepted" && r.acceptedAt && since(r) >= NAMES_FROM && Date.now() - since(r) < 30 * 864e5).map(r => (r.from === ME.uid ? r.to : r.from)).filter(u => FR[u] && !NAMEQ.asked[u]);
  if (!fresh.length) return;
  if (S.open || LB || $("#modalRoot").innerHTML.trim() || ["search", "chat", "first"].includes(S.tab) || !WN_DONE) return askNamesSoon(4000); // never on top of something else
  const f = FR[fresh[0]]; if (!f.name && !f.handle) return askNamesSoon(1500);
  if (!untaggedNames().length || !canSee(settingsOf(f), "tagMe", f)) { nameAsked(f.uid); return askNamesSoon(300); }
  nameModal(f);
}
// opts.walk: looking back from Settings; { left, next } goes on to the next person.
function nameModal(f, opts){
  const walk = opts && opts.walk;
  const list = rankNames(f), likely = list.filter(e => e.score >= NAME_LIKELY), rest = list.filter(e => e.score < NAME_LIKELY), root = $("#modalRoot");
  const row = (e, on) => `<label class="wcheck"><input type="checkbox" value="${esc(e.name)}" ${on ? "checked" : ""}><span>${esc(e.name)} <span class="ro">· ${e.n} show${e.n === 1 ? "" : "s"}</span></span></label>`;
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Is this someone in your log?"><div class="mbox namebox">
    <div class="nmhead">${avatar(f.photo, f.name || f.handle)}<div><h3>Is ${esc(crewLabel(f))} already in your log?</h3><div class="ro">${walk ? "" : `@${esc(f.handle)} just joined your crew. `}Tick any names you've typed that are really them, and those shows get tagged.</div></div></div>
    <div class="nmlist">${likely.length ? `<div class="lbl">Most likely</div>${likely.map((e, i) => row(e, i === 0 && e.score >= .85)).join("")}` : ""}
    ${rest.length ? `<div class="lbl">${likely.length ? "Other names" : "Names in your log"}</div>${rest.map(e => row(e, false)).join("")}` : ""}</div>
    ${walk && walk.left ? `<div class="ro">${walk.left} more after this. <button type="button" class="linkbtn" data-nmstop>Stop here</button></div>` : ""}<div class="mbtns"><button type="button" class="btn ghost" data-nmno>None of these</button><button type="button" class="btn red" data-nmgo></button></div></div></div>`;
  const go = root.querySelector("[data-nmgo]"), picked = () => [...root.querySelectorAll(".nmlist input:checked")].map(i => i.value);
  const paint = () => { const n = picked(); go.disabled = !n.length; go.textContent = n.length ? "That's them" : "Tick a name"; }; paint(); root.onchange = paint;
  const done = () => { root.innerHTML = ""; root.onclick = root.onchange = null; nameAsked(f.uid); askNamesSoon(5000); };
  root.onclick = async e => { const b = e.target.closest("button"); if (!b) return;
    if (b.hasAttribute("data-nmstop")) { root.innerHTML = ""; root.onclick = root.onchange = null; return; }
    if (b.hasAttribute("data-nmno")) { done(); if (walk) walk.next(); else toast("Got it. You can link names later from their profile.", 3000); }
    else if (b.hasAttribute("data-nmgo")) { const n = picked(); done(); await linkNames(n, f.uid); if (walk) walk.next(); } };
}
/* ---------- Settings → Crew names in your log ----------
   The same question for crew you already have: everyone who takes tags, best match first. "Go through them" asks about
   each person with a likely name, one after another. */
const nameCrew = () => friendList().filter(f => canSee(settingsOf(f), "tagMe", f)).map(f => ({ f, likely: rankNames(f).filter(e => e.score >= NAME_LIKELY), linked: linkedNames(f.uid) }))
  .sort((a, b) => ((b.likely[0] || {}).score || 0) - ((a.likely[0] || {}).score || 0) || String(a.f.name || a.f.handle).localeCompare(String(b.f.name || b.f.handle)));
function crewNamesBody(){
  const free = untaggedNames(), all = nameCrew(), hits = all.filter(x => x.likely.length);
  const intro = `<div class="ro" style="margin:4px 0 12px">Names you typed under "Went with" before your crew joined Pit Log. Match them to the real person and every show with that name gets tagged. They get one alert to check them.</div>`;
  if (!all.length) return intro + `<div class="ro">Add someone to your crew first.</div>`;
  if (!free.length) return intro + `<div class="ro">Every name in your log is already matched. 🤘</div>`;
  const row = ({ f, likely, linked }) => `<div class="prow">${avatar(f.photo, f.name || f.handle)}<div class="pt"><div class="nm" style="font-size:18px">${esc(f.name || "@" + f.handle)}</div><div class="ro">${likely.length ? `Maybe ${likely.slice(0, 3).map(e => `“${esc(e.name)}”`).join(", ")}` : linked.length ? `Matched: ${linked.slice(0, 3).map(e => esc(e.name)).join(", ")}` : "No close match"}</div></div><button type="button" class="btn sm${likely.length ? " red" : ""}" data-nmone="${esc(f.uid)}">Check</button></div>`;
  return intro + `${hits.length ? `<button type="button" class="btn red" data-nmall style="margin-bottom:12px">Go through ${hits.length === 1 ? "1 likely match" : `${hits.length} likely matches`}</button>` : `<div class="ro" style="margin-bottom:10px">No obvious matches. Check anyone below if you typed a nickname for them.</div>`}
    <div class="plist">${all.map(row).join("")}</div><div class="ro" style="margin-top:12px">Not matched yet: ${free.slice(0, 30).map(e => `${esc(e.name)} (${e.n})`).join(", ")}${free.length > 30 ? ` and ${free.length - 30} more` : ""}</div>`;
}
function walkNames(uids, likelyOnly){
  // Checked again each time: a name just matched to one person may have been the next person's only likely one.
  const left = uids.filter(u => { const top = FR[u] && rankNames(FR[u])[0]; return top && (!likelyOnly || top.score >= NAME_LIKELY); });
  if (S.tab !== "settings") return;
  if (!left.length) { renderSettings(); return; }
  const rest = left.slice(1); nameModal(FR[left[0]], { walk: { left: rest.length, next: () => setTimeout(() => walkNames(rest, likelyOnly), 450) } });
}
document.addEventListener("click", e => { const t = e.target.closest && e.target.closest("[data-nmone],[data-nmall]"); if (!t) return;
  walkNames(t.dataset.nmone ? [t.dataset.nmone] : nameCrew().filter(x => x.likely.length).map(x => x.f.uid), !t.dataset.nmone); });

/* ---------- Home ----------
   Order on the page: next show (header strip) or tonight's card, the crew's top 5s (December and January), things for
   you (swipe cards), what your crew's up to, your recap, shows just announced near you, and a look back. Every section
   has a stand-in for when there's nothing in it, so nobody lands on a blank page.
   The pages behind it (recap, foryou, crewfeed, whosin, likes, newshows, tags) are screens of their own: phone back or
   "‹ Home" returns to the spot you left. */
const HOME_TABS = new Set(HOME_TABS0);
const HOME_DRAW = { home: () => renderHome(), recap: () => renderRecap(), foryou: () => renderForYou(), crewfeed: () => renderCrewFeed(), whosin: () => renderWhosIn(), likes: () => renderLikes(), newshows: () => renderNewShows(), tags: () => renderTags() };
// Redraw whichever Home screen is showing (used when something on it changed). Patched in place, so nothing jumps.
function redrawHome(){ if (HOME_TABS.has(S.tab)) patchRender(HOME_DRAW[S.tab]); }
function openHome(tab){ S.tab = tab; renderTab(); window.scrollTo(0, 0); }
function drawHomePage(html){
  // A row you haven't swiped stays at its start when new cards arrive in front (the browser would keep the old first card in view).
  const rows = [...document.querySelectorAll("#view .hstrip, #view .hfaces, #view .t5faces")].filter(x => x.scrollLeft < 4);
  $("#view").innerHTML = html;
  for (const x of rows) if (x.isConnected && x.scrollLeft) x.scrollLeft = 0;
  document.querySelectorAll("#view [data-soc]").forEach(el => { const k = el.dataset.soc; if (!SOC.get(k) && !HSOC.has(k)) { HSOC.add(k); loadSocial(k).then(() => paintSocial(k)).catch(() => {}).finally(() => HSOC.delete(k)); } });
}
const HSOC = new Set();

const HIC = { cal: "M4 6h16v14H4zM4 10.5h16M8 3v4M16 3v4", cam: "M4 7.5h4L9.5 5h5L16 7.5h4V19H4zM12 16.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4z", note: "M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z", star: "M12 4l2.4 5 5.6.8-4 3.9.9 5.5-4.9-2.6-4.9 2.6.9-5.5-4-3.9 5.6-.8z", clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3.5 2", check: "M5 12.5l4.5 4.5L19 7.5", chat: "M4 5h16v11H11l-4 4v-4H4z",
  ticket: "M3 7a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v3a2 2 0 0 0 0 4v3a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-3a2 2 0 0 0 0-4zM14 5v14", near: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.5 8.5l-2 5-5 2 2-5z", stats: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  crew: "M9 4.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M17 6.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2zM15.5 14.2A5 5 0 0 1 21 19", plus: "M12 5v14M5 12h14", back: "M15 5l-7 7 7 7", fwd: "M9 5l7 7-7 7", phone: "M8 2.5h8a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2zM10.5 18.5h3" };
const hic = (n, s = 20, w = 1.9) => `<svg class="hic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${HIC[n]}"/></svg>`;
const skullRow = r => r ? `<span class="skulls" aria-label="${fmtRating(r)} skulls">${[1, 2, 3, 4, 5].map(i => SKULLV(r, i)).join("")}</span>` : "";
const hh = (title, right) => `<div class="hsh"><h2 class="hh2">${title}</h2>${right || ""}</div>`;
const seeAll = (attr, label) => `<button type="button" class="hmore" ${attr}>${label || "See all"}</button>`;
// The screen you came from ("" when there isn't one).
const prevTab = () => { try { return JSON.parse(NAV.stack[NAV.stack.length - 1] || "[]")[0] || ""; } catch (_) { return ""; } };
const homeBack = right => `<div class="hbar"><button type="button" class="backlink" data-hback>${hic("back", 18, 2.2)}${HOME_TABS.has(prevTab()) && prevTab() !== "home" ? "Back" : "Home"}</button>${right || ""}</div>`;
const homePage = (title, sub, body, right) => `<div class="hpage">${homeBack(right)}<h2 class="hh1">${title}</h2>${sub ? `<div class="hsub">${sub}</div>` : ""}${body}</div>`;
const ago1 = n => `${n} year${n > 1 ? "s" : ""} ago`;
const dayDate = iso => { const p = parse(iso); return p.y ? `${DAYS[p.dt.getDay()]}, ${MONTHS[p.m - 1]} ${p.d}` : ""; };
const daysTo = iso => Math.round((parse(iso).dt - parse(todayISO).dt) / 864e5);
const sentence = s => s.charAt(0).toUpperCase() + s.slice(1);

/* ----- What's worth showing ----- */
const pastShows = () => sorted().filter(countsAsShow).reverse();
const rateWaiting = () => S.shows.filter(x => onceStarted(x) && x.date && x.date < todayISO && !(Number(x.rating) > 0) && daysTo(x.date) >= -21).sort((a, b) => b.date.localeCompare(a.date));
function otdList(){ const md = todayISO.slice(5), y = parse(todayISO).y; return S.shows.filter(s => s.date && s.date.slice(5) === md && parse(s.date).y < y && !s.cancelled).sort((a, b) => a.date.localeCompare(b.date)).map(s => ({ s, n: y - parse(s.date).y })); }
const extraList = () => friendList().flatMap(f => (f.shows || []).filter(s => { const x = extraOf(s); return x && (x.n > 0 || (x.to || []).includes(ME.uid)); }).map(s => ({ f, s, x: extraOf(s) }))).sort((a, b) => a.s.date.localeCompare(b.s.date));
const festWaiting = () => S.shows.filter(s => festPending(s) && s.date >= L_addDaysISO(todayISO, -180)).sort((a, b) => b.date.localeCompare(a.date))[0] || null;
const yearCount = y => S.shows.filter(s => countsAsShow(s) && (s.date || "").startsWith(String(y))).length;

/* Cards for you. Each is also a row on the For you page:
   { k, ic or f (a face), top, big, act: the small card; attr: where a tap goes; rt, rs: the row's two lines; g: "you" (new for you), "look" (worth a look) or "back" (look back) } */
function homeCards(){
  const out = [], add = c => out.push(c), today = showsToday()[0], { inc, fam } = needsYou();
  for (const r of inc.slice(0, 1)) { const q = person(r.from, r.fromName, r.fromHandle, r.fromPhoto), nm = q.name || "@" + q.handle; add({ k: "req", f: q, top: "Crew request", big: nm.split(" ")[0], act: inc.length > 1 ? `And ${inc.length - 1} more` : "Let them in?", attr: `data-gotab="inbox"`, rt: `${nm} wants in your crew`, rs: inc.length > 1 ? `And ${inc.length - 1} more` : `@${q.handle}`, g: "you" }); }
  for (const f of fam.slice(0, 1)) add({ k: "fam", f, top: "Crew Family", big: crewLabel(f), act: "Link your logs?", attr: `data-gotab="inbox"`, rt: `${crewLabel(f)} wants to link logs`, rs: "Shows either of you add land in both", g: "you" });
  const late = rateWaiting(), lead = homeLead();
  for (const s of late.slice(0, 2)) add({ k: "rate:" + s.id, ic: "star", top: "You were there", big: headline(s), act: "How was it?", attr: `data-rateopen="${esc(s.id)}"`, rt: `How was ${headline(s)}?`, rs: [shortDate(s.date), s.venue].filter(Boolean).join(" · "), g: "you" });
  const tags = tagInbox();
  if (tags.length) { const x = tags[0], n = tags.length - 1, up = isUpcoming(x.s), more = n ? ` · ${n} more` : "";
    add({ k: "tags", f: x.f, top: `${crewLabel(x.f)} tagged you`, big: headline(x.s) || "A show", act: (x.kind === "media" ? "In a photo" : x.stage === "add" ? "Add it to your log" : up ? "You going?" : "Were you there?") + more, attr: `data-hp="tags"`, rt: `${crewLabel(x.f)} tagged you at ${headline(x.s) || "a show"}`, rs: n ? `And ${n} more` : fmtDate(x.s.date), g: "you" }); }
  const nw = homeNew(), near = nw.area && !nw.area.philly ? "Near you" : "Around Philly";
  if (nw.area && nw.n) add({ k: "new", ic: "near", top: near, big: `${nw.n} new show${nw.n > 1 ? "s" : ""}`, act: "Take a look", attr: `data-hp="newshows"`, rt: `${nw.n} new show${nw.n > 1 ? "s" : ""} ${nw.area.philly ? "around Philly" : "near you"}`, rs: nw.list.slice(0, 2).map(r => headline(r.sh)).join(", ") + (nw.n > 2 ? " and more" : ""), g: "look" });
  for (const { f, s, x } of extraList().slice(0, 2)) { const yours = (x.to || []).includes(ME.uid); add({ k: "ex:" + s.id, f, top: yours ? "It's yours" : `${crewLabel(f)} has a spare`, big: headline(s) || "A show", act: yours ? `From ${crewLabel(f)}` : "Ask for it", attr: `data-fopen="${esc(f.uid)}|${esc(s.id)}"`, rt: yours ? `${crewLabel(f)}'s ${headline(s)} ticket is yours` : `${crewLabel(f)} has a spare ${headline(s)} ticket`, rs: [shortDate(s.date), x.note ? `“${x.note}”` : s.venue].filter(Boolean).join(" · "), g: "you", warm: true }); }
  for (const c of liveChats().filter(c => chatAhead(c) ? chatUnread(c) || c.date <= dayAfter(todayISO, 7) : chatUnread(c) && !CHATP.mute[c.id]).sort((a, b) => chatUnread(b) - chatUnread(a)).slice(0, 2)) { const un = chatUnread(c), l = c.last && !BLK.mine.has(c.last.uid) ? c.last : null;
    add({ k: "chat:" + c.id, ic: "chat", top: "Show chat", big: headline(c) || "Tonight", act: un ? "New messages" : c.date === todayISO ? "Tonight" : "Open the chat", attr: `data-chatgo="${esc(c.id)}"`, rt: `${headline(c) || "Show"} chat`, rs: l ? `${chatName(c, l.uid)}: ${l.text}` : `${(c.members || []).length} going`, dot: un, g: "you" }); }
  for (const p of plansWaiting().slice(0, 2)) { const f = FR[p.by], going = (p.answers || {})[p.by] === "going", nm = f ? crewLabel(f) : "@" + (p.byHandle || "crew");
    add({ k: "plan:" + p.id, f: f || { name: p.byName || p.byHandle }, top: going ? `${nm}'s going` : `${nm} asked`, big: headline(p) || "A show", act: "You in?", attr: `data-hplan="${esc(p.id)}"`, rt: `${headline(p) || "A show"}: you in?`, rs: [going ? `${nm}'s going` : `${nm} asked`, shortDate(p.date), p.venue].filter(Boolean).join(" · "), g: "you" }); }
  const fw = festWaiting(); if (fw) add({ k: "fest", ic: "check", top: "Your festival", big: headline(fw), act: "Who did you see?", attr: `data-open="${esc(fw.id)}"`, rt: `Who did you see at ${headline(fw)}?`, rs: "Tick the bands so they count in your stats", g: "you" });
  if (today) out.sort((a, b) => (String(b.k).startsWith("chat:") ? 1 : 0) - (String(a.k).startsWith("chat:") ? 1 : 0));
  // Always something here: memories, bands and the year fill in when there's little new.
  const fill = [], past = pastShows();
  for (const { s, n } of otdList().slice(0, 2)) fill.push({ k: "otd:" + s.id, ic: "clock", top: ago1(n), big: headline(s) || "A show", act: "Look back", attr: `data-otd="${esc(s.id)}"`, rt: `On this day: ${headline(s) || "a show"}`, rs: [ago1(n), s.venue].filter(Boolean).join(" · "), g: "back" });
  if (!friendList().length && past.length) fill.push({ k: "invite", ic: "crew", top: `You saw ${headline(past[0])}`, big: "Who with?", act: "Send an invite", attr: "data-invite", rt: `Who was with you at ${headline(past[0])}?`, rs: "Send them an invite to your crew", g: "look" });
  const gs = gettingStarted(); if (gs) fill.push(gs);
  if (!nw.area) fill.push({ k: "area", ic: "near", top: "Near you", big: "Find shows", act: "Set your area", attr: "data-harea", rt: "Find shows near you", rs: "Add your ZIP. Only you can see it", g: "look" });
  const likes = youMightLike(); if (likes.length) fill.push({ k: "like", ic: "star", top: "You might like", big: likes[0].name, act: likes.length > 1 ? `And ${likes.length - 1} more` : "See why", attr: `data-hp="likes"`, rt: "Bands you might like", rs: likes[0].name + (likes.length > 1 ? ` and ${likes.length - 1} more` : ""), g: "look" });
  const wy = wrapYear(), wn = wy ? yearCount(wy) : 0; if (wn) fill.push({ k: "year", ic: "stats", top: `Your ${wy}`, big: "Year in review", act: "See your cards", attr: `data-wrapy="${wy}"`, rt: `Your ${wy} in review`, rs: `${wn} show${wn > 1 ? "s" : ""}. Top bands and your best night, to share`, g: "back" });
  const dup = friendList().length ? dupList()[0] : null; if (dup) fill.push({ k: "dup", f: dup.fl[0], top: `${crewLabel(dup.fl[0])} was there too`, big: headline(dup.s) || "A show", act: "Went together?", attr: `data-open="${esc(dup.s.id)}"`, rt: `Did you go to ${headline(dup.s) || "this one"} with ${crewLabel(dup.fl[0])}?`, rs: "You both logged it. Tag them so it shows", g: "look" });
  if (canInstallHere() && !tipHidden("install") && !gs) fill.push({ k: "install", ic: "phone", top: "On your phone", big: "Open like an app", act: "Show me how", attr: `data-hp="foryou"`, rt: "", rs: "", g: "" });
  if (fill.length + out.length < 3) {
    const best = past.filter(s => Number(s.rating) >= 4 && daysTo(s.date) < -60).sort((a, b) => Number(b.rating) - Number(a.rating) || b.date.localeCompare(a.date))[0];
    if (best) fill.push({ k: "best", ic: "star", top: "One of your best", big: headline(best), act: "Look back", attr: `data-otd="${esc(best.id)}"`, rt: `One of your best: ${headline(best)}`, rs: [fmtDate(best.date), best.venue].filter(Boolean).join(" · "), g: "back" });
    fill.push({ k: "disc", ic: "near", top: "What's coming", big: "Find a show", act: "Open Discover", attr: `data-gotab="disc"`, rt: "Find a show", rs: "Tours, bands and past nights in Discover", g: "look" });
  }
  return { you: out, fill, lead };
}
// New accounts: the next step of the Get started list, as a card. The whole list is on the For you page.
function gettingStarted(){
  if (!startChecklist()) return null; const st = gsSteps(), nx = st.find(x => !x[3]), done = st.filter(x => x[3]).length;
  return { k: "gs", ic: "check", top: "Get started", big: nx[1], act: `${done} of ${st.length} done`, attr: `data-hp="foryou"`, rt: "", rs: "", g: "" };
}
const homeCard = c => `<button type="button" class="hc${c.warm ? " warm" : ""}" data-key="${esc(c.k)}" ${c.attr}><span class="hct1">${c.f ? avatar(c.f.photo, c.f.name || c.f.handle, "sm") : hic(c.ic)}<span>${esc(c.top)}</span></span><span class="hcb">${esc(c.big)}</span><span class="hca">${c.dot ? `<i class="hdot" aria-hidden="true"></i>` : ""}${esc(c.act)}</span></button>`;
const homeRow = c => `<button type="button" class="hr${c.warm ? " warm" : ""}" data-key="${esc(c.k)}" ${c.attr}><span class="hri">${c.f ? avatar(c.f.photo, c.f.name || c.f.handle, "sm") : hic(c.ic, 22)}</span><span class="hrt"><b>${esc(c.rt)}</b><span class="ro">${esc(c.rs)}</span></span>${c.dot ? `<i class="hdot" aria-label="New"></i>` : ""}${hic("fwd", 18, 2)}</button>`;
const strip = cards => `<div class="hstrip" tabindex="0" role="group" aria-label="Swipe for more">${cards.map(homeCard).join("")}</div>`;

/* ----- The one big card, outside December and January (then the top 5 has that spot) ----- */
const HRATE = { id: "" }; // a show rated from this card stays up until you leave Home
const RATE_WORD = ["", "Rough night", "It was fine", "Good night", "Great night", "One of the best"];
function homeLead(){
  if (!S.shows.length) return { k: "first" };
  if (top5Shows()) return null;
  const held = HRATE.id && S.shows.find(s => s.id === HRATE.id), late = held || rateWaiting()[0]; if (late) return { k: "rate", s: late };
  const o = otdList()[0]; if (o) return { k: "otd", ...o };
  const last = pastShows()[0]; if (!friendList().length && last) return { k: "who", s: last };
  return null;
}
function leadCard(l){
  if (!l) return "";
  const box = (kick, title, sub, body) => `<section class="hlead"><span class="hkick">${esc(kick)}</span><h3>${esc(title)}</h3><div class="ro">${esc(sub)}</div>${body}</section>`;
  if (l.k === "first") return FEAT.setlist === false ? box("Start with one you remember", "Who have you seen live?", "Past or upcoming. Every show counts.", `<button type="button" class="btn red" data-gs="show">Log your first show</button>`)
    : `<section class="hlead"><span class="hkick">Start with one you remember</span><h3>Who have you seen live?</h3><div class="ro">Name a band and we'll find the night.</div><form class="hform" id="hFirst" autocomplete="off"><input class="search" id="hFirstIn" maxlength="80" placeholder="Band name" aria-label="Band name"><button class="btn red" type="submit">Find it</button></form><button type="button" class="linkbtn hlk" data-gs="show">Other ways to add shows</button></section>`;
  const s = l.s;
  if (l.k === "rate") { const r = Number(s.rating) || 0;
    return box("You were there", `How was ${headline(s) || "it"}?`, [dayDate(s.date), s.venue].filter(Boolean).join(" · "), `<div class="hskulls" role="group" aria-label="Rate the show">${[1, 2, 3, 4, 5].map(i => `<button type="button" data-hrate="${esc(s.id)}|${i}" aria-pressed="${r >= i - .5}" aria-label="${i} skull${i > 1 ? "s" : ""}">${SKULLV(r, i)}</button>`).join("")}</div>
      <div class="hleadf">${r ? `<b>${RATE_WORD[Math.ceil(r)]}</b><button type="button" class="hmore" data-rateopen="${esc(s.id)}">Rate the bands</button>` : `<span class="ro">Tap a skull to rate it</span>`}</div>`); }
  if (l.k === "otd") return box(`${sentence(ago1(l.n))} today`, headline(s) || "A show", [s.venue, s.city].filter(Boolean).join(" · "), `${skullRow(Number(s.rating))}<div class="hbtns"><button type="button" class="btn red" data-otd="${esc(s.id)}">Look back</button></div>`);
  return box(`You saw ${headline(s)}`, "Who was with you?", "Add them and every show you share links up.", `<div class="hbtns"><button type="button" class="btn red" data-invite>Share an invite</button><button type="button" class="btn ghost" data-crewadd>Find friends</button></div>`);
}

/* ----- Top 5 of the year: your crew's lists as a stack of cards, yours last ----- */
const T5D = { uid: "", dx: 0, out: 0, drag: false, id: null, x0: 0 };
// The year in the spotlight, when you have shows in it (0 = not now).
function top5Shows(){ const y = top5Year(); return y && ME && t5Cands(y).length ? y : 0; }
// A first go at your list: your best rated shows of the year.
function t5Guess(y){ return t5Cands(y).sort((a, b) => (Number(b.rating) || 0) - (Number(a.rating) || 0) || (b.date || "").localeCompare(a.date || "")).slice(0, T5_MAX); }
function deckPeople(y){
  const at = f => Number(((f.top5 || {})[String(y)] || {}).at) || 0;
  return [...friendList().filter(f => top5Of(f.uid, y).length).sort((a, b) => at(b) - at(a)).map(f => ({ uid: f.uid, f, list: top5Of(f.uid, y) })), { uid: ME.uid, me: true, list: top5Of(ME.uid, y) }];
}
const deckAt = ppl => Math.max(0, ppl.findIndex(p => p.uid === T5D.uid));
// Where card k sits. The top card follows your finger; past 70px (or an arrow) it flies off and goes to the back.
function deckPos(k, i, n){
  const p = ((k - i) % n + n) % n, q = T5D.out ? p - 1 : p;
  const tf = p === 0 ? (T5D.out ? `translateX(${T5D.out * 125}%) rotate(${T5D.out * 16}deg)` : `translateX(${Math.round(T5D.dx)}px) rotate(${(T5D.dx / 24).toFixed(2)}deg)`) : `translateY(${Math.min(2, q) * 11}px) scale(${1 - Math.min(2, q) * .045})`;
  return { p, style: `transform:${tf};z-index:${n - p};opacity:${q > 2 ? 0 : 1};transition:${T5D.drag || (n > 1 && p === n - 1 && !T5D.out) ? "none" : "transform .26s ease-out"}` };
}
function top5Stack(){
  const y = top5Shows(); if (!y) return "";
  if (!TOP5.loaded) return `<section class="t5st">${hh(`Top 5 of ${y}`)}<div class="t5hold"></div></section>`;
  const ppl = deckPeople(y), n = ppl.length, i = deckAt(ppl), mine = ppl[n - 1].list, fl = friendList().length, picked = ppl.filter(p => p.list.length).length;
  const row = (s, k, right, dim) => `<li class="${dim ? "dim" : ""}"><span class="t5n">${k + 1}</span><b>${esc(headline(s))}</b><span class="t5v${right ? " too" : ""}">${right || esc(s.venue || "")}</span></li>`;
  const card = (p, k) => { const pos = deckPos(k, i, n); let head, list, side = "";
    if (!p.me) { const both = p.list.filter(s => sameAny(s, S.shows)).length, key = `${p.uid}__top5-${y}`; side = `<span data-soc="${esc(key)}">${hornsBtn(key, SOC.get(key))}</span>`;
      head = `${avatar(p.f.photo, p.f.name)}<span class="t5h"><b>${esc(crewLabel(p.f))}'s top ${p.list.length}</b><span class="ro">${both ? `You were at ${both < p.list.length ? both : both === 1 ? "this one" : both === 2 ? "both" : "all"}${both === p.list.length && both < 3 ? "" : " of these"}` : "Best nights first"}</span></span>`; list = p.list.map((s, x) => row(s, x, sameAny(s, S.shows) ? "You too" : "")); }
    else if (mine.length) { const same = ppl.find(o => !o.me && normBand(headline(o.list[0])) === normBand(headline(mine[0]))); side = `<button type="button" class="hmore" data-t5pick="${y}">Edit</button>`;
      head = `${avatar(PROFILE.photoURL, PROFILE.name || PROFILE.handle)}<span class="t5h"><b>Your top ${mine.length}</b><span class="ro">${same ? `${esc(crewLabel(same.f))} has the same #1` : fl ? "Your crew can see it" : `The best of your ${y}`}</span></span>`; list = mine.map((s, x) => row(s, x)); }
    else { const g = t5Guess(y), rated = g.some(s => Number(s.rating) > 0); head = `<span class="t5plus">${hic("plus", 20, 2.4)}</span><span class="t5h"><b>Your turn, ${esc(firstName(PROFILE))}</b><span class="ro">${n > 1 ? (rated ? "We lined these up from your ratings" : "Which nights were the best?") : fl ? "Be the first in your crew" : "Pick yours, then share the card"}</span></span>`; list = g.map((s, x) => row(s, x, "", true)); }
    return `<div class="t5card" data-key="t5-${esc(p.uid)}" style="${pos.style}"${pos.p ? " inert" : ""}><div class="t5top">${head}${side}</div><ol>${list.join("")}</ol></div>`; };
  const face = (p, k) => `<button type="button" class="t5face${p.me && !mine.length ? " open" : ""}" data-key="t5f-${esc(p.uid)}" data-t5jump="${esc(p.uid)}" aria-pressed="${k === i}" aria-label="Show ${p.me ? "your" : esc(crewLabel(p.f)) + "'s"} top 5"><span>${p.me && !mine.length ? hic("plus", 20, 2.4) : p.me ? avatar(PROFILE.photoURL, PROFILE.name || PROFILE.handle) : avatar(p.f.photo, p.f.name)}</span><b class="t5nm">${p.me ? "You" : esc(crewLabel(p.f))}</b></button>`;
  const cta = !mine.length ? `<button type="button" class="btn red" data-t5pick="${y}">Pick my top 5</button>` : fl ? `<button type="button" class="btn ghost" data-t5deck="${y}">Compare with your crew</button>` : `<button type="button" class="btn ghost" data-wrapy="${y}">Share it as a card</button>`;
  return `<section class="t5st">${hh(`Top 5 of ${y}`, n > 1 ? `<span class="ro">${picked} ${picked > 1 ? "are" : "is"} in · swipe</span>` : "")}
    ${n > 1 ? `<div class="t5faces">${ppl.map(face).join("")}</div>` : ""}
    <div class="t5deck${n > 1 ? " many" : ""}"${n > 1 ? " data-deck" : ""} style="--rows:${Math.max(...ppl.map(p => p.list.length || t5Guess(y).length))}">${ppl.map(card).join("")}</div>
    <div class="t5ctl">${n > 1 ? `<button type="button" class="btn ghost" data-t5go="-1" aria-label="Previous top 5">${hic("back", 20, 2.2)}</button><button type="button" class="btn ghost" data-t5go="1" aria-label="Next top 5">${hic("fwd", 20, 2.2)}</button>` : ""}${cta}</div></section>`;
}
// Move the cards without redrawing the page.
function deckPaint(){
  const cards = [...document.querySelectorAll(".t5deck .t5card")], n = cards.length; if (!n) return;
  const uids = cards.map(c => c.dataset.key.slice(3)), i = Math.max(0, uids.indexOf(T5D.uid));
  cards.forEach((c, k) => { const pos = deckPos(k, i, n); c.style.cssText = pos.style; c.toggleAttribute("inert", !!pos.p); });
  document.querySelectorAll("[data-t5jump]").forEach((b, k) => { const on = k === i; if (on && b.getAttribute("aria-pressed") !== "true") { const r = b.parentElement; r.scrollTo({ left: b.offsetLeft - r.clientWidth / 2 + b.offsetWidth / 2, behavior: "smooth" }); } b.setAttribute("aria-pressed", String(on)); });
}
function deckGo(d, fly){
  const uids = [...document.querySelectorAll(".t5deck .t5card")].map(c => c.dataset.key.slice(3)), n = uids.length; if (n < 2 || T5D.out) return;
  const i = Math.max(0, uids.indexOf(T5D.uid)), to = uids[(i + d + n) % n], land = () => { Object.assign(T5D, { uid: to, out: 0, dx: 0, drag: false }); deckPaint(); };
  if (!fly || matchMedia("(prefers-reduced-motion: reduce)").matches) return land();
  T5D.out = fly; T5D.drag = false; deckPaint(); setTimeout(land, 250);
}
document.addEventListener("pointerdown", e => { const d = e.target.closest && e.target.closest("[data-deck]"); if (!d || T5D.out || e.button || e.target.closest("button,a")) return; T5D.id = e.pointerId; T5D.x0 = e.clientX; T5D.dx = 0; T5D.drag = true; try { d.setPointerCapture(e.pointerId); } catch (_) {} });
document.addEventListener("pointermove", e => { if (!T5D.drag || e.pointerId !== T5D.id) return; T5D.dx = e.clientX - T5D.x0; deckPaint(); });
const deckDrop = e => { if (!T5D.drag || e.pointerId !== T5D.id) return; const d = T5D.dx; T5D.drag = false; T5D.id = null; if (e.type === "pointerup" && Math.abs(d) > 70) deckGo(1, d > 0 ? 1 : -1); else { T5D.dx = 0; deckPaint(); } };
document.addEventListener("pointerup", deckDrop); document.addEventListener("pointercancel", deckDrop);

/* ----- Just announced near you -----
   Worked out from the tour catalog for your area, then kept on this device for a few hours so opening Home doesn't
   download the catalog each time. No area yet: ask for a ZIP, or show Philadelphia if they'd rather not. */
const PHILLY = { state: "PA", lat: 39.9526, lng: -75.1652, radius: 50, place: "Philly", philly: true };
const phillyKey = () => "pitlog.philly." + (ME && ME.uid);
const phillyOn = () => { try { return localStorage.getItem(phillyKey()) === "1"; } catch (_) { return false; } };
const homeArea = () => S.home || (phillyOn() ? PHILLY : null);
const HNEW = { key: "", data: null, loading: "" }, HNEW_KEEP = 4 * 3600e3;
const hnewKey = a => ["2", ME.uid, todayISO, a.state, a.lat, a.lng, a.radius].join("|");
function hnewClear(){ HNEW.key = ""; HNEW.data = null; HNEW.loading = ""; try { localStorage.removeItem("pitlog.hnew"); } catch (_) {} }
// Run something as if this were your area, with Discover's own filters out of the way.
function withArea(a, fn){ const h = S.home, d = S.disc; S.home = a; S.disc = { ...d, mode: "all", q: "", st: "near", g: "", minDates: 1, sameTour: true, showHidden: true, sort: "listed" }; try { return fn(); } finally { S.home = h; S.disc = d; } }
async function loadNew(a){
  const key = hnewKey(a); if (HNEW.key === key || HNEW.loading === key) return; HNEW.loading = key;
  try { const c = JSON.parse(localStorage.getItem("pitlog.hnew") || "null"); if (c && c.key === key && Date.now() - c.at < HNEW_KEEP) { HNEW.key = key; HNEW.data = c.data; HNEW.loading = ""; return; } } catch (_) {}
  try { await loadDiscover("near", a); } catch (_) {}
  if (HNEW.loading !== key) return; HNEW.loading = "";
  const rows = !(DISC.months || []).length ? [] : withArea(a, () => buildGroups().shown).map(g => { const x = g.dates[0]; return { k: g.key, fresh: !!g.isNew, listed: g.listed || "", crew: !!(g.crewAdded || []).length,
    sh: { id: x.id, date: x.date, lineup: x.lineup, coHead: !!x.coHead, venue: x.venue, city: x.city, tour: x.tour || "", url: x.url || "", time: x.time || "", ...(x.also ? { also: x.also } : {}) } }; });
  const fresh = rows.filter(r => r.fresh), rest = rows.filter(r => !r.fresh);
  HNEW.key = key; HNEW.data = { fresh: fresh.slice(0, 80), rest: rest.slice(0, 30) };
  if (rows.length) try { localStorage.setItem("pitlog.hnew", JSON.stringify({ key, at: Date.now(), data: HNEW.data })); } catch (_) {}
  redrawHome();
}
// The rows to show, the ones that matter most to you first: { area, ready, n: new this week, list, fresh }.
let HNL = null;
function homeNew(){
  const a = homeArea(); if (!a) return { area: null, n: 0, list: [] };
  const key = hnewKey(a); if (HNEW.key !== key) loadNew(a);
  if (HNEW.key !== key) return { area: a, n: 0, list: [] };
  const refs = [HNEW.data, S.shows, PROFILE, PROFILE.bucket, PROFILE.follow, PROFILE.hiddenTours, PROFILE.likeNo, ...friendList().map(f => f.shows)];
  if (HNL && HNL.refs.length === refs.length && HNL.refs.every((r, i) => r === refs[i])) return HNL.out;
  const C = discContext(), like = new Set(youMightLike().map(c => normBand(c.name)));
  const why = r => { const ks = lineup(r.sh).map(normBand), who = C.crewUp.find(x => x.sh.date === r.sh.date && lineup(x.sh).some(b => ks.includes(normBand(b)))), sees = ks.map(k => C.crewSeen.get(k)).find(Boolean);
    return ks.some(k => C.bucket.has(k)) ? [9, "On your bucket list"] : ks.some(k => C.fol.has(k)) ? [8, "You follow them"] : who ? [7, `${crewLabel(FR[who.uid])}'s going`] : ks.some(k => like.has(k)) ? [6, "You might like them"] : ks.some(k => C.mine.has(k)) ? [5, "You've seen them"] : sees ? [4, `${handleLabel(sees)} has seen them`] : venueVisits(r.sh.venue, r.sh.city, C.venues) ? [3, "You've been to this venue"] : r.listed === todayISO ? [2, "New today"] : [1, r.fresh ? "New this week" : ""]; };
  const ok = r => r.sh.date >= todayISO && !C.hidden.has(r.k) && !haveShow(r.sh), fresh = HNEW.data.fresh.filter(ok), pool = fresh.length ? fresh : HNEW.data.rest.filter(ok);
  const list = pool.map(r => { const [p, w] = why(r); return { ...r, p, w }; }).sort((x, y) => y.p - x.p || y.listed.localeCompare(x.listed) || x.sh.date.localeCompare(y.sh.date));
  const out = { area: a, ready: true, n: fresh.length, list, fresh: !!fresh.length }; HNL = { refs, out }; return out;
}
const newRow = (r, why = true) => { const p = parse(r.sh.date), h = headline(r.sh); return `<div class="hnr"><button type="button" class="hnm" data-bandp="${esc(lineup(r.sh)[0] || h)}" data-key="hn-${esc(r.k)}"><span class="hnd"><i>${MONTHS[p.m - 1]}</i><b>${p.d}</b></span><span class="hnt"><b>${esc(h)}</b><span class="ro">${esc([r.sh.venue, String(r.sh.city || "").split(",")[0]].filter(Boolean).join(", "))}</span>${why && r.w ? `<span class="hwhy">${esc(r.w)}</span>` : ""}</span></button>${billTip(r.sh)}<button type="button" class="hadd" data-hnadd="${esc(r.k)}" aria-label="Add ${esc(h)} to my shows">${hic("plus", 20, 2.2)}</button></div>`; };
function newSection(){
  const nw = homeNew(), a = nw.area;
  if (!a) return `<section class="hnew" id="hArea">${hh("Shows near you")}<div class="harea"><h3>Where do you catch shows?</h3><div class="ro">Add your ZIP and see what's just been announced around you. Only you can see it.</div>
    <form class="hform" id="hZipForm" autocomplete="off"><input class="search" id="hZip" inputmode="numeric" maxlength="5" placeholder="ZIP code" aria-label="ZIP code" autocomplete="postal-code"><button class="btn red" type="submit">Show me</button></form><div class="ro hzm" id="hZipMsg" role="status" data-async></div>
    <button type="button" class="linkbtn hlk" data-hphilly>Not now, show me Philly</button></div></section>`;
  const title = a.philly ? "New around Philly" : nw.ready && !nw.fresh && nw.list.length ? "Coming up near you" : "Just announced";
  const top = nw.list.slice(0, 3).sort((x, y) => x.sh.date.localeCompare(y.sh.date));
  return `<section class="hnew" id="hArea">${hh(title, nw.list.length ? seeAll(`data-hp="newshows"`) : "")}
    ${a.philly ? `<div class="hphl"><span class="ro">Showing Philly until you pick an area</span><button type="button" class="hmore warm" data-homearea2>Set mine</button></div>` : ""}
    ${!nw.ready ? `<div class="hbox hwait"><div class="ro">Checking what's new…</div></div>` : top.length ? `<div class="hbox">${top.map(r => newRow(r)).join("")}</div>` : `<div class="hbox hwait"><div class="ro">Nothing listed ${a.philly ? "there" : "near you"} right now. New dates come in every morning.</div><button type="button" class="btn ghost" data-gotab="disc">Look further out</button></div>`}</section>`;
}

/* ----- Your crew ----- */
const inviteBox = (title, text) => `<div class="hinv"><h3>${title}</h3><div class="ro">${text}</div><div class="hbtns"><button type="button" class="btn red" data-invite>Share an invite</button><button type="button" class="btn ghost" data-crewadd>Find friends</button></div></div>`;
// Shows your crew has coming up, one line per night.
function crewNext(){
  const out = []; for (const f of friendList()) for (const s of f.shows || []) { if (!(s.date >= todayISO) || s.cancelled) continue; const g = out.find(x => sameShow(x.s, s)); if (g) g.who.push(f); else out.push({ s, who: [f] }); }
  return out.sort((a, b) => a.s.date.localeCompare(b.s.date));
}
const crewNextRow = ({ s, who }) => { const mine = sameAny(s, S.shows), f = who[0]; return `<div class="hcn">${avatar(f.photo, f.name)}<button type="button" class="hcm" data-fopen="${esc(f.uid)}|${esc(s.id)}"><span class="ro">${who.length > 1 ? `${esc(crewLabel(f))} +${who.length - 1} are going to` : `${esc(crewLabel(f))} is going to`}</span><b>${esc(headline(s) || "A show")}</b><span class="ro">${esc([s.date === todayISO ? "Tonight" : shortDate(s.date), s.venue].filter(Boolean).join(" · "))}</span></button>${mine ? `<span class="hwhy">You too</span>` : `<button type="button" class="btn ghost" data-feedadd="${esc(f.uid)}|${esc(s.id)}">I'm in</button>`}</div>`; };
function crewSection(){
  const fl = friendList(), all = `<button type="button" class="hall" data-hp="crewfeed">See everything they're up to</button>`;
  if (fl.length) {
    const keep = S.feedSort; S.feedSort = "recent"; let items0; try { items0 = feedItems(); } finally { S.feedSort = keep; }
    const items1 = items0.filter(x => !(x.top5 && top5Shows())), fresh = items1.filter(x => x.at && Date.now() - x.at < 14 * 864e5), next = crewNext();
    const rows = fresh.length ? fresh : next.length ? [] : items1;
    if (rows.length) return `<section class="hcrew">${hh("Your crew lately")}<div class="hbox">${rows.slice(0, 2).map(feedRow).join("")}${all}</div></section>`;
    if (next.length) return `<section class="hcrew">${hh("Next for your crew")}<div class="hbox">${next.slice(0, 3).map(crewNextRow).join("")}${all}</div></section>`;
    if (S.shows.length && fl.some(f => !f.loaded)) return `<section class="hcrew">${hh("Your crew lately")}<div class="hbox hwait"><div class="ro">Loading your crew…</div></div></section>`;
    return `<section class="hcrew">${hh("Your crew lately")}<div class="hbox"><div class="hfaces">${crewFaces()}</div>${all}</div></section>`;
  }
  if (PYMK.list === null) pymkBlock(); // looks them up; Home redraws when they're in
  const ppl = S.shows.length ? pymkList().slice(0, 3) : [];
  if (!ppl.length) return `<section class="hcrew">${inviteBox("See what your friends are seeing", "Add your crew and their shows, ratings and spare tickets land right here.")}</section>`;
  return `<section class="hcrew">${hh("They were there too")}<div class="hbox">${ppl.map(p => `<div class="hcn">${avatar(p.photo, p.name || p.handle)}<span class="hcm"><b class="pn">${esc(p.name || p.handle)}</b><span class="ro">${esc(pymkWhy(p) || "@" + p.handle)}</span></span><button type="button" class="btn red" data-pymkadd="${esc(p.handle)}">Add</button></div>`).join("")}</div><div class="hbtns"><button type="button" class="btn ghost" data-invite>Share an invite</button><button type="button" class="btn ghost" data-crewadd>Find friends</button></div></section>`;
}
// Faces, whoever did something most recently first.
function crewFaces(){
  const at = f => (f.shows || []).reduce((m, s) => Math.max(m, Number(s.addedAt) || 0, Number(s.ratedAt) || 0, Number(s.photosAt) || 0), 0);
  return friendList().map(f => [f, at(f)]).sort((a, b) => b[1] - a[1]).map(([f]) => `<button type="button" class="hface" data-hfriend="${esc(f.uid)}" aria-label="Open ${esc(f.name || f.handle)}'s log">${avatar(f.photo, f.name)}<span>${esc(crewLabel(f))}</span></button>`).join("");
}

/* ----- Your recap: four numbers here, everything else on its own page ----- */
function recapTiles(){
  const up = S.shows.filter(toCome), yr = String(parse(todayISO).y), ty = S.shows.filter(s => countsAsShow(s) && (s.date || "").startsWith(yr)), fl = friendList().length;
  const t = (n, l) => `<button type="button" class="kpi" data-hp="recap"><b class="num">${n}</b><span>${l}</span></button>`;
  return `<section class="hrecap"><div class="rechead"><h2 class="hh2">Your recap</h2><button type="button" class="btn ghost" data-hp="recap">Details ${hic("fwd", 15, 2.2)}</button></div>
    <div class="kpis">${t(up.length, "Coming up")}${t(ty.length, "Seen in " + yr)}${t(counts(ty.flatMap(counted)).length, "Bands in " + yr)}${fl ? t(fl, "In your crew") : t(counts(ty.map(s => s.venue || "")).filter(v => v.name).length, "Venues in " + yr)}</div></section>`;
}

/* ----- Show day ----- */
function tonightCard(t){
  const c = chatFor(t), url = webUrl(t.ticketUrl), tick = hasTickets(t) ? `<button type="button" class="btn ghost" data-tixopen="${esc(t.id)}:0">Ticket</button>` : url ? `<a class="btn ghost" href="${esc(url)}" target="_blank" rel="noopener">Tickets</a>` : "";
  const chat = c ? `<button type="button" class="btn ghost" data-chatgo="${esc(c.id)}">Chat</button>` : friendList().length ? `<button type="button" class="btn ghost" data-chatopen="${esc(t.id)}">Chat</button>` : "";
  return `<section class="htonight"><span class="hkick">It's show day</span><h2>${esc(headline(t) || "Tonight")}</h2><div class="ro">${esc([t.time ? "Starts " + fmtTime(t.time) : "", t.venue, t.city].filter(Boolean).join(" · "))}</div><div class="hbtns"><button type="button" class="btn red" data-showday="${esc(t.id)}">Show day mode</button>${tick}${chat}</div></section>`;
}

/* ----- The page ----- */
function renderHome(){
  if (!S.loaded) { $("#view").innerHTML = `<div class="home">${S.slow || S.error ? statusBlock() : skel("home")}</div>`; return; }
  const today = showsToday()[0], { you, fill, lead } = homeCards(), day1 = !S.shows.length, name = esc((PROFILE.name || PROFILE.handle || "").split(" ")[0]), hr = new Date().getHours();
  const hello = today ? "Tonight" : day1 ? `Welcome, ${name}` : `${hr < 12 ? "Morning" : hr < 18 ? "Afternoon" : "Evening"}, ${name}`;
  // Cards: what's new for you, then enough of the rest to fill the row. The big card's subject isn't repeated.
  const lk = lead ? { rate: "rate:" + (lead.s || {}).id, otd: "otd:" + (lead.s || {}).id, who: "invite" }[lead.k] : "", mine = you.filter(c => c.k !== lk), more = fill.filter(c => c.k !== lk);
  const cards = day1 ? [...mine, ...more.filter(c => c.k === "area"), ...dayOneCards(), ...more.filter(c => c.k === "gs")] : [...mine, ...more.slice(0, Math.max(0, 4 - mine.length))].slice(0, 9), shown = new Set(cards.map(c => c.k));
  const back = fill.filter(c => (c.g === "back" || c.k === "like") && c.k !== lk && !shown.has(c.k)), with1 = today ? crewNext().filter(x => x.s.date === todayISO && sameAny(x.s, S.shows)) : [];
  const greet = `<section class="hyou">${hh(hello, seeAll(`data-hp="foryou"`))}${leadCard(lead)}${with1.length ? `<div class="hbox">${with1.slice(0, 1).map(crewNextRow).join("")}</div>` : ""}${cards.length ? strip(cards) : ""}</section>`, stack = top5Stack();
  drawHomePage(`<div class="home">
    <div class="hmain">${today ? tonightCard(today) + greet + stack : stack + greet}${day1 ? newSection() : ""}${crewSection()}</div>
    <div class="hside">${day1 ? "" : recapTiles() + newSection()}${back.length ? `<section class="hback">${hh("Look back")}${strip(back)}</section>` : ""}</div></div>`);
}
function dayOneCards(){
  return [{ k: "d1crew", ic: "crew", top: "Your crew", big: "Add friends", act: "Share an invite", attr: "data-invite" }, { k: "d1band", ic: "star", top: "Never miss one", big: "Follow a band", act: "Get tour dates", attr: "data-hbands" }];
}

/* ---------- For you: everything from the cards as a list ---------- */
function renderForYou(){
  const { you, fill } = homeCards(), look = [...you, ...fill].filter(c => c.g === "look"), back = fill.filter(c => c.g === "back"), mine = you.filter(c => c.g === "you"), y = top5Shows();
  const picked = y ? t5Board(y).filter(p => !p.me).length : 0;
  if (y && TOP5.loaded) { const has = top5Of(ME.uid, y).length; back.push({ k: "t5", ic: "star", rt: has ? `Your top ${has} of ${y}` : `Pick your top 5 of ${y}`, rs: picked ? `${picked} of your crew ${picked > 1 ? "have" : "has"} picked` : "Best night first", attr: has ? `data-t5view="${y}"` : `data-t5pick="${y}"` }); }
  const list = l => `<div class="hbox">${l.map(homeRow).join("")}</div>`, tip = canInstallHere() && (S.showInstall || !tipHidden("install")) ? `<div class="tips hometips">${installCard("homeInstall")}</div>` : "";
  drawHomePage(homePage("For you", "What's new since you were last here.", `${mine.length ? list(mine) : `<div class="hbox hwait"><b class="bone">All caught up</b><div class="ro">Tags, spare tickets, chats and shows to rate land here.</div></div>`}
    ${startChecklist()}${tip}${look.length ? hh("Worth a look") + list(look) : ""}${back.length ? hh("Look back") + list(back) : ""}`));
}

/* ---------- Your crew: the whole feed ---------- */
function renderCrewFeed(){
  const fl = friendList();
  if (!fl.length) { drawHomePage(homePage("Your crew", "", inviteBox("See what your friends are seeing", "Add your crew and their shows, ratings and spare tickets land right here."))); return; }
  const sort = `<label class="feedsort"><span class="vhid">Sort the feed</span><select data-feedsortsel aria-label="Sort the feed">${FEED_SORTS.map(([k, l]) => `<option value="${k}"${(S.feedSort || "recent") === k ? " selected" : ""}>${l}</option>`).join("")}</select></label>`;
  const all = feedItems(), n = S.feedN || 15, list = all.slice(0, n);
  drawHomePage(homePage("Your crew", "", `<div class="hfaces">${crewFaces()}</div><section class="feed">${list.length ? `<div class="flist">${list.map(feedRow).join("")}</div>` : `<div class="ro">Nothing new from your crew yet. Shows they add will land here.</div>`}
    ${all.length > n ? `<button type="button" class="btn ghost dmore" data-feedmore>Show more</button>` : ""}</section>`, sort));
}

/* ---------- Tags waiting for a yes or no ---------- */
function renderTags(){
  const list = tagInbox(); drawHomePage(homePage("Were you there?", list.length ? "" : "Nothing waiting. Tags from your crew show up here.", list.length ? tagInboxBlock() : `<button type="button" class="btn ghost" data-hback>Back to Home</button>`));
}

/* ---------- Who's in? ---------- */
function renderWhosIn(){
  const all = activePlans(), p = all.find(x => x.id === S.planId) || plansWaiting()[0] || all[0];
  if (!p) { drawHomePage(homePage("Who's in?", "Nobody's asking right now. Open any upcoming show to ask your crew.", `<button type="button" class="btn ghost" data-hback>Back to Home</button>`)); return; }
  S.planId = p.id; const a = p.answers || {}, mine = a[ME.uid], others = p.crew.length - 2, WORD = { going: "Going", maybe: "Maybe", no: "Can't" }, inLog = sameAny(p, S.shows), rest = all.filter(x => x !== p), url = webUrl(p.url);
  const person1 = u => u === ME.uid ? { name: PROFILE.name || PROFILE.handle, photo: PROFILE.photoURL } : FR[u] || { name: u === p.by ? p.byName || p.byHandle : "Crew" };
  const row = (attr, ic, t, sub) => homeRow({ k: attr, attr, ic, rt: t, rs: sub });
  drawHomePage(homePage("Who's in?", p.by === ME.uid ? `You asked ${p.crew.length - 1} ${p.crew.length === 2 ? "person" : "people"}` : `${esc(planWho(p, p.by))} asked you${others > 0 ? ` and ${others} other${others > 1 ? "s" : ""}` : ""}`,
    `<div class="hinv"><h3>${esc(headline(p) || "A show")}</h3><div class="ro">${esc([dayDate(p.date), p.venue, p.city].filter(Boolean).join(" · "))}</div>
      <div class="seg pseg" role="group" aria-label="Your answer">${[["going", "Going"], ["maybe", "Maybe"], ["no", "Can't"]].map(([k, l]) => `<button type="button" data-planans="${esc(p.id)}|${k}" aria-pressed="${mine === k}">${l}</button>`).join("")}</div>
      ${inLog ? `<div class="ro">It's in your log.</div>` : mine === "going" ? `<button type="button" class="btn red" data-planadd="${esc(p.id)}">Add it to my shows</button>` : ""}</div>
    ${hh("Answers")}<div class="hbox">${p.crew.map(u => { const q = person1(u); return `<div class="hans">${avatar(q.photo, q.name || q.handle)}<b>${esc(FR[u] ? crewLabel(FR[u]) : u === ME.uid ? "You" : q.name || "@" + q.handle)}</b><span class="a-${a[u] || "none"}">${WORD[a[u]] || "No answer yet"}</span></div>`; }).join("")}</div>
    <div class="hbox">${p.crew.length > 1 ? row(`data-chatplan="${esc(p.id)}"`, "chat", "Show chat", "Sort out rides and doors") : ""}${url ? `<a class="hr" href="${esc(url)}" target="_blank" rel="noopener"><span class="hri">${hic("ticket", 22)}</span><span class="hrt"><b>Get tickets</b><span class="ro">Opens the ticket page</span></span>${hic("fwd", 18, 2)}</a>` : ""}${p.by === ME.uid ? row(`data-planmore="${esc(p.id)}"`, "crew", "Ask more people", "Add anyone in your crew") : ""}</div>
    ${p.by === ME.uid ? `<button type="button" class="linkbtn hlk" data-plandel="${esc(p.id)}">Cancel</button>` : ""}
    ${rest.length ? hh("Also asking") + `<div class="hbox">${rest.map(x => row(`data-hplan="${esc(x.id)}"`, "crew", headline(x) || "A show", [shortDate(x.date), x.venue, (x.answers || {})[ME.uid] ? "You: " + WORD[x.answers[ME.uid]] : "Waiting for your answer"].filter(Boolean).join(" · "))).join("")}</div>` : ""}`));
}

/* ---------- You might like ---------- */
function renderLikes(){
  loadLovedTours(); const list = youMightLike();
  drawHomePage(homePage("You might like", "Picked from what you and your crew rate highly.", list.length ? `<div class="ylike">${list.map(c => { const w = c.why.sort((a, b) => b.r - a.r)[0], more = c.why.length - 1;
    return `<div class="ylc" data-key="yl-${esc(c.name)}"><button type="button" class="ylname" data-bandp="${esc(c.name)}"><b>${esc(c.name)}</b>
      <span class="ro">${w.tour ? `Toured with ${esc(w.both)}${w.n > 1 ? ` (${w.n} tours)` : ""}${more ? ` +${more}` : ""}, a band you rate 4+` : `${esc(crewLabel(w.f))}${more ? ` +${more}` : ""} ${skullRow(w.r)} · you both love ${esc(w.both)}`}</span></button>
      <span class="ylbtns">${trackBtns(c.name, "full")}<button type="button" class="ylx" data-likeno="${esc(c.name)}" aria-label="Don't suggest ${esc(c.name)} again">✕</button></span></div>`; }).join("")}</div>`
    : `<div class="hbox hwait"><div class="ro">Nothing to suggest yet. Rate a few bands 4 skulls or more and add your crew, and picks show up here.</div><button type="button" class="btn ghost" data-hbands>Browse bands</button></div>`));
}

/* ---------- Just announced: the whole list ---------- */
function renderNewShows(){
  const nw = homeNew(), a = nw.area; if (!a) { drawHomePage(homePage("Just announced", "", newSection())); return; }
  const where = a.philly ? "around Philly" : a.lat != null && a.radius ? `within ${radiusLabel(a.radius)}${a.place ? " of " + esc(a.place) : ""}` : `in ${esc(a.state)}`;
  drawHomePage(homePage(nw.ready && !nw.fresh ? "Coming up" : "Just announced", `${nw.ready && !nw.fresh ? "Shows" : "New shows"} ${where}. Tap + to add one.${a.philly ? ` <button type="button" class="hmore warm" data-homearea2>Set your area</button>` : ""}`,
    !nw.ready ? `<div class="hbox hwait"><div class="ro">Checking what's new…</div></div>` : nw.list.length ? `<div class="hbox">${nw.list.map(r => newRow(r)).join("")}</div><button type="button" class="btn ghost" data-gotab="disc">All tours in Discover</button>` : `<div class="hbox hwait"><div class="ro">Nothing listed right now. New dates come in every morning.</div></div>`, `<button type="button" class="btn ghost" data-hfilter>Filter</button>`));
}

/* ---------- Your recap ---------- */
function renderRecap(){
  if (!S.loaded) { $("#view").innerHTML = skel("home"); return; }
  const past = pastShows(), up = sorted().filter(toCome), yr = String(parse(todayISO).y), ty = past.filter(s => (s.date || "").startsWith(yr)), nx = up[0], last = past[0];
  const card = (tab, title, cta, body) => `<section class="hcard"><div class="hct"><h3>${title}</h3><button type="button" class="hmore" data-gotab="${tab}">${cta}${hic("fwd", 15, 2.2)}</button></div>${body}</section>`;
  const big = (n, l) => `<div class="hnum"><b class="num">${n}</b><span>${l}</span></div>`, line = (a, b, tag) => `<div class="hdline"><span class="ro"><b class="bone">${a}</b> ${b}</span>${tag || ""}</div>`, d = nx ? daysTo(nx.date) : 0;
  const shows = card("shows", "Shows", "All shows", (nx ? `<button type="button" class="hnext" data-open="${esc(nx.id)}"><span class="hcd num">${d || "!"}</span><span><span class="ro">${d === 0 ? "Tonight" : d === 1 ? "Day until next show" : "Days until next show"}</span><b class="hh">${esc(headline(nx))}</b><span class="ro">${esc([dayDate(nx.date), nx.venue].filter(Boolean).join(" · "))}</span></span>${hic("fwd", 18, 2)}</button>` : `<div class="ro">Nothing on the calendar yet.</div>`)
    + `<div class="hrow">${big(up.length, "coming up")}${big(ty.length, "seen in " + yr)}${big(past.length, "all time")}</div>`
    + (last ? line("Last show", `${esc(headline(last))}, ${esc(shortDate(last.date))}`, Number(last.rating) ? skullRow(Number(last.rating)) : `<button type="button" class="hmore" data-rateopen="${esc(last.id)}">Rate it</button>`) : ""));
  const disc = card("disc", "Discover", "Find shows", `<div id="hdisc" data-async><div class="ro">Checking tour dates…</div></div>`);
  const base = ty.length ? ty : past, lbl = ty.length ? yr : "all time", bands = counts(base.flatMap(counted)), venues = counts(base.map(s => s.venue || "")).filter(v => v.name), rated = base.filter(s => Number(s.rating) > 0);
  const stats = card("stats", "Stats", "All stats", `<div class="hrow">${big(bands.length, ty.length ? "bands in " + yr : "bands, all time")}${big(venues.length, "venues")}${big(rated.length ? (rated.reduce((a, s) => a + Number(s.rating), 0) / rated.length).toFixed(1) : "–", "average skulls")}</div>`
    + (bands[0] ? line("Most seen", `${esc(bands[0].name)}${bands[0].n > 1 ? `, ${bands[0].n} times` : ""}`) + (venues[0] ? line("Home turf", esc(venues[0].name)) : "") : `<div class="ro">Log a show to start the numbers.</div>`));
  const media = []; for (const s of past) { if (s.poster) media.push(pid(s.poster)); for (const m of [...items(s, "photos"), ...items(s, "merch")]) if (m.type !== "video") media.push(m.thumb || m.url || m.id); }
  const vn = past.reduce((n, s) => n + (s.poster ? 1 : 0) + items(s, "photos").length + items(s, "merch").length, 0);
  const vault = card("vault", "Vault", "Open vault", (media.length ? `<div class="hthumbs">${media.slice(0, 4).map(u => `<img src="${esc(src(u))}" alt="" loading="lazy" onerror="this.remove()">`).join("")}</div>` : "") + `<div class="ro">${vn ? `${vn} poster${vn === 1 ? "" : "s"}, photos and merch saved` : "No photos yet. Add posters, photos and merch to any show."}</div>`);
  const fl = friendList(), tog = up.map(s => ({ s, fr: togetherWith(s) })).filter(x => x.fr.length), lately = fl.flatMap(f => (f.shows || []).filter(s => countsAsShow(s) && s.date <= todayISO && daysTo(s.date) >= -30).map(s => ({ s, f }))).sort((a, b) => b.s.date.localeCompare(a.s.date)).slice(0, 3);
  const crewCard = card("crew", "Crew", "Open crew", fl.length ? `<div class="hrow">${big(fl.length, "in your crew")}${big(tog.length, "shows together coming up")}</div>` + tog.slice(0, 2).map((x, i) => line(i ? "Then" : "Next together", `${esc(headline(x.s))}, ${esc(shortDate(x.s.date))} with ${esc(x.fr.map(crewLabel).join(", "))}`)).join("") + lately.map((x, i) => line(i ? "Also" : "Lately", `${esc(crewLabel(x.f))} saw ${esc(headline(x.s))}`)).join("") : `<div class="ro">Add friends by username to see their shows.</div><button type="button" class="btn ghost" data-crewadd>Find friends</button>`);
  drawHomePage(homePage("Your recap", "Everything in your log, at a glance.", `<div class="hgrid">${shows}${disc}${stats}${vault}${crewCard}</div>`));
  fillHomeDiscover();
}

/* ---------- Taps ---------- */
document.addEventListener("click", e => {
  const t = e.target.closest && e.target.closest("[data-hp],[data-hback],[data-hplan],[data-harea],[data-hphilly],[data-hnadd],[data-hfriend],[data-hrate],[data-hbands],[data-hfilter],[data-t5jump],[data-t5go],[data-t5deck]"); if (!t || t.closest("#modalRoot") || !ME) return; const d = t.dataset;
  if (d.hp) openHome(d.hp);
  else if ("hback" in d) { if (HOME_TABS.has(prevTab()) || (S.tab === "showday" && ["crew", "me", "shows", "stats", "band", "venue"].includes(prevTab()))) history.back(); else openHome("home"); }
  else if (d.hplan) { S.planId = d.hplan; openHome("whosin"); }
  else if ("harea" in d) { const el = $("#hArea"); if (el) { el.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); setTimeout(() => $("#hZip")?.focus({ preventScroll: true }), 350); } else homeAreaModal(); }
  else if ("hphilly" in d) { try { localStorage.setItem(phillyKey(), "1"); localStorage.setItem("pitlog.areaAsk." + ME.uid, String(Date.now() + 14 * 864e5)); } catch (_) {} redrawHome(); }
  else if (d.hnadd) { const r = homeNew().list.find(x => x.k === d.hnadd); if (r) openSheetFrom(r.sh); }
  else if (d.hfriend) { S.tab = "crew"; S.crewSel = d.hfriend; S.crewView = "shows"; renderTab(); window.scrollTo(0, 0); }
  else if (d.hrate) { const i = d.hrate.lastIndexOf("|"), s = S.shows.find(x => x.id === d.hrate.slice(0, i)); if (!s) return; const rating = stepRating(Number(s.rating) || 0, Number(d.hrate.slice(i + 1))), patch = { rating, ...(rating ? { ratedAt: Date.now() } : {}) }; HRATE.id = s.id; Object.assign(s, patch); redrawHome(); saveMine(s.id, patch).catch(handleWriteErr); }
  else if ("hbands" in d) { S.disc.view = "bands"; openHome("disc"); }
  else if ("hfilter" in d) { S.disc.view = "up"; openHome("disc"); }
  else if (d.t5jump) { Object.assign(T5D, { uid: d.t5jump, dx: 0, out: 0, drag: false }); deckPaint(); }
  else if (d.t5go) deckGo(Number(d.t5go), Number(d.t5go) > 0 ? -1 : 0);
  else if (d.t5deck) { const ppl = deckPeople(d.t5deck), p = ppl[deckAt(ppl)], o = p && !p.me ? p : ppl[0]; if (o && !o.me) ensureFriendFull(o.uid); openTop5View(o && !o.me ? o.uid : null, d.t5deck); }
});
document.addEventListener("submit", async e => {
  if (e.target.id === "hFirst") { e.preventDefault(); const v = $("#hFirstIn").value.trim(); if (!v) { toast("Name a band first"); return; } openFirst(); const i = document.querySelector('[data-fband="0"]'); if (i) { i.value = v; $("#firstForm").requestSubmit(); } return; }
  if (e.target.id !== "hZipForm") return; e.preventDefault();
  const zip = $("#hZip").value.trim(), msg = $("#hZipMsg"), b = e.target.querySelector("button"); if (!/^\d{5}$/.test(zip)) { msg.textContent = "Enter a 5-digit ZIP code."; return; }
  b.disabled = true; msg.textContent = "Finding it…";
  try { const g = await callAccount("geoZip", { zip }); if (!g.state) throw new Error("We couldn't find that ZIP code"); await saveHome({ zip, lat: g.lat, lng: g.lng, state: g.state, place: g.place || "", radius: 100 }); toast(`Showing shows within ${radiusLabel(100)} of ${g.place || zip}`, 3200); redrawHome(); }
  catch (err) { b.disabled = false; msg.textContent = (err && err.message) || "Couldn't look that up. Try again."; }
});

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
/* ---------- The show page (Build 172) ----------
   One page before and after a show, for your own shows and your crew's. Before: what to do next (chat, who's in,
   calendar), your plan, the bill. After: ratings, photos and merch, the bill with the setlist, the details. Anything
   that isn't filled in yet is a button near the top that goes away once it's done, never an empty section.
   Rows that open are <details>; SL_OPEN remembers which ones are open while the app is open (the setlist's key is the
   show's id, the rest are "<id>:<row>"). The edit form is renderSheet in 04-show-sheet.js. */
const svOpen = (k, def) => SL_OPEN.has(k) || (!!def && !SL_OPEN.has("no:" + k)) ? " open" : "";
document.addEventListener("toggle", e => { const k = e.target && e.target.dataset && e.target.dataset.slopen; if (k) e.target.open ? SL_OPEN.delete("no:" + k) : SL_OPEN.add("no:" + k); }, true);
// The toggle event comes a moment after the tap. Remember the tap itself too, so a redraw in between doesn't shut the row again.
document.addEventListener("click", e => { const m = e.target.closest && e.target.closest("summary"), d = m && m.parentElement, k = d && d.dataset && d.dataset.slopen; if (!k || e.defaultPrevented) return;
  if (d.open) { SL_OPEN.delete(k); SL_OPEN.add("no:" + k); } else { SL_OPEN.add(k); SL_OPEN.delete("no:" + k); } });
// A row in a box: opens (body), does something (attr), or just says something.
function svRow({ k, ic, t, s, body, attr, def, dot, cls = "", id = "" }){
  const inner = `<span class="hri">${hic(ic)}</span><span class="svt"><b>${t}</b>${s ? `<span class="s">${s}</span>` : ""}</span>`, go = `${dot ? `<i class="svdot" role="img" aria-label="New messages"></i>` : ""}<span class="svch" aria-hidden="true">›</span>`;
  if (body) return `<details class="svd ${cls}"${id ? ` id="${id}"` : ""} data-slopen="${esc(k)}"${svOpen(k, def)}><summary class="hr">${inner}${go}</summary><div class="svbody">${body}</div></details>`;
  return attr ? `<button type="button" class="hr" ${attr}>${inner}${go}</button>` : `<div class="hr svs">${inner}</div>`;
}
const firstWord = n => String(n || "").trim().split(/\s+/)[0];
// Nights you share with someone, for listing your regulars first.
const nightsWith = p => { const f = p.uid && FR[p.uid]; const own = new Set(S.shows.map(s => s.date)); return Math.max(f ? (f.shows || []).filter(x => own.has(x.date) && S.shows.some(s => s.date === x.date && sameShow(s, x))).length : 0, S.shows.filter(s => (p.uid && tagsOf(s).some(t => t.uid === p.uid)) || crew(s).some(n => f ? nameMatches(f, n) : n.trim().toLowerCase() === String(p.n || "").trim().toLowerCase())).length); };
const regularsFirst = list => list.map(p => [p, nightsWith(p)]).sort((a, b) => b[1] - a[1]).map(x => x[0]);
// Up to four names; more than that is three and a count. Crew go by their profile name; typed names are cut to the first word unless that would look like someone else.
const shortNames = list => list.length <= 4 ? list.map(p => esc(p.n) + (p.wait ? " (waiting)" : "")).join(", ") : `${regularsFirst(list).slice(0, 3).map(p => esc(p.uid || list.some(q => q !== p && firstWord(q.n) === firstWord(p.n)) ? p.n : firstWord(p.n))).join(", ")} +${list.length - 3}`;
// Everyone, one by one. People on Pit Log open their profile; names typed in without an account are plain.
const svPeople = people => `<div class="tagrow svwho">${people.map(p => { const t = esc(p.n) + (p.wait ? " · waiting" : ""), c = p.wait ? " tagwait" : ""; return p.uid ? `<button type="button" class="chip svpn${c}" data-crewp="${esc(p.uid)}"${p.wait ? ` title="Tagged. Waiting for them to confirm."` : ""}>${t} <span aria-hidden="true">›</span></button>` : `<span class="chip${c}">${t}</span>`; }).join("")}</div>`;
const oneSkull = v => `<span class="svone" role="img" aria-label="${fmtRating(v)} of 5">${SKULL(true)}<b>${fmtRating(v)}</b></span>`;
const svSkulls = v => `<span class="skulls" aria-hidden="true">${[1,2,3,4,5].map(i => SKULLV(v, i)).join("")}</span>`;
const svMoney = n => money2(Number(n)).replace(/\.00$/, "");

/* Ratings from everyone else, as one row whatever the size of the group:
   1 → "Zelda gave it"; 2 to 4 → the average with everyone named under it; 5+ → three names and "+N more", tap for all.
   "Everyone on Pit Log" is inside that list, once two people outside the crew have rated the night too. */
function crewRatings(d, owner){
  const rows = [], mine = owner === ME.uid ? null : S.shows.find(o => sameShow(o, d));
  if (mine && Number(mine.rating) > 0) rows.push({ uid: ME.uid, n: Number(mine.rating), crew: true, me: true });
  for (const f of friendList()) { if (f.uid === owner) continue; const o = (f.shows || []).find(x => sameShow(x, d)); if (o && Number(o.rating) > 0) rows.push({ uid: f.uid, n: Number(o.rating), crew: true }); }
  const head = normBand(lineup(d)[0] || "");
  for (const o of (head && MATCH.pub.get("bandKeys:" + head)) || []) if (o.ownerUid !== ME.uid && o.ownerUid !== owner && !rows.some(r => r.uid === o.ownerUid) && Number(o.rating) > 0 && sameShow(o, d)) rows.push({ uid: o.ownerUid, n: Number(o.rating) });
  return rows;
}
function crewRatingRow(d, owner){
  const all = crewRatings(d, owner), avg = l => l.reduce((a, x) => a + x.n, 0) / l.length, one = v => (Math.round(v * 10) / 10).toString(), sk = v => svSkulls(Math.round(v * 2) / 2);
  const name = r => r.me ? "You" : personLabel(r.uid, FR[r.uid] ? "@" + FR[r.uid].handle : "Crew"), cr = all.filter(x => x.crew).map(r => ({ ...r, name: name(r), n0: r.me ? 1e6 : nightsWith({ uid: r.uid, n: name(r) }) })).sort((a, b) => b.n0 - a.n0);
  const short = r => esc(r.name), every = all.length - cr.length >= 2;
  const line = (label, v, cls = "") => `<div class="svrate ${cls}"><span class="n q">${label}</span>${sk(v)}<b class="v">${one(v)}</b></div>`;
  if (!cr.length) return every ? line(`Everyone on Pit Log (${all.length})`, avg(all)) : "";
  const top = cr.length === 1 ? line(`${short(cr[0])} gave it`, cr[0].n) : line("Crew average", avg(cr), "two");
  const some = cr.length < 2 ? "" : `<div class="svnames">${(cr.length <= 4 ? cr : cr.slice(0, 3)).map(r => `${short(r)} <b>${one(r.n)}</b>`).join(" · ")}${cr.length > 4 ? ` <u>+${cr.length - 3} more ›</u>` : ""}</div>`;
  if (cr.length <= 4 && !every) return top + some;
  return `<details class="svcrew" data-slopen="${esc(d.id)}:rate"${svOpen(d.id + ":rate")}><summary aria-label="${cr.length > 1 ? `Crew average ${one(avg(cr))}` : `${short(cr[0])} gave it ${one(cr[0].n)}`}. Show every rating">${top}${some || `<div class="svnames"><u>Everyone's ratings ›</u></div>`}</summary>
    <div class="svall">${cr.map(r => `<span>${short(r)}<b>${one(r.n)}</b></span>`).join("")}</div>${every ? `<div class="svevery"><span>Everyone on Pit Log (${all.length})</span><b>${one(avg(all))}</b></div>` : ""}</details>`;
}
async function fillCrewRatings(d, owner){
  const draw = () => { const box = $("#rcmp"); if (box && draft === d) { const h = crewRatingRow(d, owner); if (box.innerHTML !== h) box.innerHTML = h; } };
  const head = normBand(lineup(d)[0] || ""); if (!head) return;
  try { await fetchPublicBand(head); } catch (_) {} draw(); // public ratings from people outside the crew
}

// Poster (or the band's picture), then what, when and where. Shared by the show page and Show day.
function svHero(d, own, chips, more, still){
  const cov = d.poster ? null : coverInfo(d), upPoster = own && !d.poster && !still ? `<label class="svadp"><span>+ Tour poster</span><input class="vh" type="file" data-upkind="poster" accept="image/*,.heic,.heif" aria-label="Upload the tour poster"></label>` : "";
  const pic = d.poster ? (still ? `<div class="vposter still"><img src="${src(pid(d.poster))}" alt="Tour poster"></div>` : `<button class="vposter" data-lbi="0" aria-label="View poster"><img src="${src(pid(d.poster))}" alt="Tour poster"></button>`)
    : cov && cov.u ? `<div class="svpic${cov.logo ? " lgc" + picCls(cov) : ""}"><img src="${esc(cov.u)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">${upPoster}</div>` : upPoster ? `<div class="svpic none">${upPoster}</div>` : "";
  const sup = support(d), many = isFest(d) && sup.length > 6;
  return `<div class="vhero${pic ? " hasposter" : ""}">${pic}<div class="vhead">
      <div class="ptitle">${esc(headline(d) || "Show")}</div>
      ${sup.length ? `<div class="vsup">w/ ${esc(many ? sup.slice(0, 6).join(" · ") + ` + ${sup.length - 6} more` : sup.join(" · "))}</div>` : ""}
      <div class="svl svl1">${esc(dateRange(d))}</div>
      <div class="svl">${d.venue ? `<button class="bandlink vlink" data-venuep="${esc(d.venue)}" data-vcity="${esc(d.city || "")}">${esc(d.venue)}</button>${d.city ? ` · ${esc(d.city)}` : ""}` : esc(d.city || "Venue unknown")}</div>
      ${d.tour ? `<div class="vtour">${esc(d.tour)}</div>` : ""}${chips ? `<div class="tagrow svchips">${chips}</div>` : ""}${more || ""}</div></div>`;
}
const svAct = (ic, label, attr, cls = "", dot) => `<button type="button" class="svact ${cls}" ${attr}>${hic(ic, 24)}<span>${label}</span>${dot ? `<i class="ctdot" aria-label="New messages"></i>` : ""}</button>`;
const svActs = list => { const l = list.filter(Boolean); return l.length ? `<div class="svacts n${l.length}">${l.join("")}</div>` : ""; };
// The chat for this night: open it, or start it. Yours only. A button until two days after, then a row in The details.
function svChat(d, cls){ if (d.cancelled || !friendList().length || lastDayOf(d) < dayAfter(todayISO, -2)) return ""; const c = chatFor(d); return svAct("chat", "Show chat", c ? `data-chatgo="${esc(c.id)}"` : `data-chatopen="${esc(d.id)}"`, cls, c && chatUnread(c)); }

function svChatRow(d, people){
  if (d.cancelled || !friendList().length || !(lastDayOf(d) < dayAfter(todayISO, -2))) return ""; const c = chatFor(d), l = c && c.last && !BLK.mine.has(c.last.uid) ? c.last : null;
  if (!c && !people.some(p => p.uid) && !crewRatings(d, ME.uid).some(r => r.crew)) return ""; // nobody from your crew was there
  return svRow({ ic: "chat", t: "Show chat", s: l ? `${esc(chatName(c, l.uid))}: ${esc(l.text.length > 70 ? l.text.slice(0, 68) + "…" : l.text)}` : c ? "No messages yet. How was it?" : "Talk about the night with everyone who went", attr: c ? `data-chatgo="${esc(c.id)}"` : `data-chatopen="${esc(d.id)}"`, dot: c && chatUnread(c) });
}

function renderShowView(fresh){
  const d = draft, ro = !S.canWrite || !!S.openFriend, up = isUpcoming(d), owner = S.openFriend || (ME && ME.uid), own = !ro, id = d.id, fw = isFest(d);
  const scroll = $("#sheetRoot .sheet")?.scrollTop || 0, sheet = $("#sheetRoot .sheet"), strips = [...document.querySelectorAll("#sheetRoot .svstrip")].map(x => x.scrollLeft);
  SHEET_LIST = [];
  if (d.poster) SHEET_LIST.push({ it: { id: pid(d.poster), url: pid(d.poster), path: d.poster.path, type: "image", bands: [] }, show: d, kind: "poster" });
  const r = Number(d.rating) || 0, pv = Number(d.pit) || 0, br = d.bandRatings || {}, lu = fw ? billOf(d) : lineup(d), songs = d.songs || {}, gone = !!d.cancelled;
  const tg = tagsOf(d), tgNames = new Set(tg.map(t => String(t.name).trim().toLowerCase()));
  const people = [...crew(d).filter(n => !tgNames.has(n.trim().toLowerCase())).map(n => ({ n })), ...tg.filter(t => !tagDeclined(d, t.uid, owner)).map(t => ({ n: personLabel(t.uid, t.name), uid: t.uid, wait: owner === ME.uid && !tagConfirmedBy(d, t.uid) }))];
  const allSongs = Object.values(songs).reduce((n, a) => n + (Array.isArray(a) ? a.length : 0), 0), nSongBands = Object.keys(songs).length;

  // ----- Top: poster (or the band's picture), then what, when, where
  const days = d.date ? daysBetweenIso(todayISO, d.date) : 0, tonight = !up && !gone && upOrToday(d), pre = up || tonight; // tonight: the day itself, which reads like "before"
  const when = !gone && up ? `<span class="chip up">${days === 1 ? "Tomorrow" : `${days} days to go`}</span>` : !gone && upOrToday(d) ? `<span class="chip up">${d.date === todayISO ? "Tonight" : "On now"}</span>` : "";
  const chips = `${gone ? `<span class="chip off">${offWord(d.cancelled)}</span>` : when}${d.unsure ? `<span class="chip">Maybe</span>` : ""}${d.endDate ? `<span class="chip">Festival</span>` : ""}${d.spot && !people.length ? `<span class="chip">${esc(d.spot)}</span>` : ""}`;
  const hero = svHero(d, own, chips);

  // ----- Next things to do. Before: plan it. After: only what's still missing.
  const tix = webUrl(d.ticketUrl), nMedia = items(d, "photos").length + items(d, "merch").length;
  const actRow = gone || !d.date ? "" : up ? svActs([own ? svChat(d, "red") : "", own && friendList().length ? svAct("crew", "Who's in?", "data-whoshow") : "", svAct("cal", "Calendar", "data-svcal"), ro && tix ? `<a class="svact" href="${esc(tix)}" target="_blank" rel="noopener">${hic("ticket", 24)}<span>Tickets</span></a>` : ""])
    : tonight ? (own ? svActs([svAct("star", "Show day", `data-svday="${esc(id)}"`, "red"), svChat(d), nMedia ? "" : svAct("cam", "Add photos", "data-svadd")]) : "")
    : own ? svActs([r ? "" : svAct("star", "Rate it", `data-editmode="rate"`, "red"), nMedia ? "" : svAct("cam", "Add photos", "data-svadd"), allSongs || !FEAT.setlist ? "" : svAct("note", "Get setlist", "data-getsetlist"), svChat(d)]) + (allSongs ? "" : `<div class="ro svmsg" id="slmsg"></div>`) : "";

  // ----- Ratings
  const bars = `<span class="vbars" aria-hidden="true">${[1,2,3,4,5].map(i => `<i class="${pv >= i ? "on" : pv >= i - 0.5 ? "half" : ""}"></i>`).join("")}</span>`;
  const rates = up || gone ? "" : `<div class="hbox svrates">${r ? `<div class="svrate"><span class="n">The show</span>${svSkulls(r)}<b class="v">${fmtRating(r)}</b></div>` : ""}${pv ? `<div class="svrate"><span class="n">The pit</span>${bars}<b class="v">${fmtRating(pv)}</b></div>` : ""}<div id="rcmp">${crewRatingRow(d, owner)}</div></div>${d.highlight ? `<blockquote class="vquote">${esc(d.highlight)}</blockquote>` : ""}`;

  // ----- Photos and merch: one strip you swipe
  const strip = (list, extra) => `<div class="svstrip">${list}${extra || ""}</div>`;
  const tiles = kind => { const base = SHEET_LIST.length, its = items(d, kind); for (const it of its) SHEET_LIST.push({ it, show: d, kind }); return its.map((it, i) => tile(it, { i: base + i, tag: (it.bands || []).join(", "), kind: kind === "merch" ? "Merch" : "" })).join(""); };
  const media = nMedia ? `<section class="svsec" id="vj-media"><h3>${items(d, "merch").length || own ? "Photos and merch" : "Photos"}</h3>${strip(tiles("photos") + tiles("merch"), own && assets ? `<button type="button" class="svmore" data-svadd aria-label="Add photos or merch">+ Add</button>` : "")}</section>` : "";
  const cm = ro ? [] : crewMediaFor(d), cbase = SHEET_LIST.length; SHEET_LIST.push(...cm);
  const crewPics = cm.length ? `<section class="svsec"><h3>Crew photos of you</h3>${strip(cm.map((e, i) => tile(e.it, { i: cbase + i, tag: FR[e.owner] ? crewLabel(FR[e.owner]) : "" })).join(""))}</section>` : "";

  // ----- The bill, with the setlist as its last row
  const wset = new Set((d.watched || []).map(normBand)), my = d2 => new Date(parse(d2).dt).toLocaleDateString(undefined, { month: "short", year: "numeric" });
  const band = b => { const saw = wset.has(normBand(b)), pick = fw && !up && own, prev = !up && own && d.date && (!fw || saw) ? prevSighting(b, d) : null;
    const sub = d.best === b ? `<span class="bestn">★ Best of the night</span>` : prev === null ? "" : prev ? `<span class="seenb">Last saw ${esc(my(prev))}</span>` : `<span class="seenb first">First time</span>`;
    return `<div class="vband${fw && !up && !saw ? " fwoff" : ""}">${pick ? `<button type="button" class="psel${saw ? " on" : ""}" data-fwatch="${esc(b)}" role="checkbox" aria-checked="${saw}" aria-label="I saw ${esc(b)}">${saw ? "✓" : ""}</button>` : ""}<span class="bn"><button class="bandlink" data-bandp="${esc(b)}">${esc(b)}<span class="bchev" aria-hidden="true">›</span></button>${sub}${fw && own && d.endDate && d.endDate > d.date ? festDaySel(d, b) : ""}</span>
      <span class="vright">${Number(br[b]) ? oneSkull(Number(br[b])) : ""}<a class="chip spot" data-band="${esc(b)}" href="${spotifyUrl(b)}" target="_blank" rel="noopener" aria-label="Listen to ${esc(b)} on Spotify" title="Listen on Spotify"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M10 8.5v7l6-3.5z" fill="currentColor"/></svg></a></span></div>`; };
  const setBody = () => `${Object.entries(songs).map(([b, list]) => `<div class="vset"><div class="lbl">${esc(b)}${(d.slFrom || {})[b] ? ` · ${esc(fmtDate(d.slFrom[b].date))}${slStandIn(d, b)}` : ""}</div><ol>${(list || []).map(x => /\(tape\)$/i.test(x) ? `<li>${esc(x)}</li>` : `<li><a class="song" href="${esc(songUrl(b, x))}" target="_blank" rel="noopener">${esc(x)}</a></li>`).join("")}</ol></div>`).join("")}<div class="slplay"><button type="button" class="btn sm" data-copyset>Copy the setlist</button><span class="ro">Tap a song to play it on Spotify.</span></div>${slMissing(d, songs)}${d.setlistUrl ? `<div class="ro">From <a href="${esc(webUrl(d.setlistUrl))}" target="_blank" rel="noopener">setlist.fm</a></div>` : ""}`;
  const set = allSongs ? svRow({ k: id, ic: "note", t: "Setlist", s: `${allSongs} song${allSongs === 1 ? "" : "s"} from ${nSongBands} band${nSongBands > 1 ? "s" : ""}${Object.keys(d.slFrom || {}).length ? " (some from other nights)" : ""}`, body: setBody(), cls: "slwrap", id: "vj-setlist" })
    : d.setlist ? svRow({ k: id + ":sln", ic: "note", t: "Setlist notes", s: "", body: `<div class="vtext">${esc(d.setlist)}</div>` }) : "";
  const bill = `<section class="svsec" id="vj-bill"><h3>${fw ? (up ? "The lineup" : ro ? "Who they saw" : "Who you saw") : "The bill"}${fw && !up ? ` <span class="lbl">${counted(d).length} of ${lu.length}</span>` : ""}</h3>${fw && !up && own ? `<div class="tagrow fwtools"><button type="button" class="linkbtn" data-fwall="1">I saw them all</button>${(d.watched || []).length ? `<button type="button" class="linkbtn" data-fwall="0">Clear</button>` : ""}</div>` : ""}
    <div class="hbox vbands">${festDays(d, fw && ro && !up ? counted(d) : lu, ro).map(([day, list]) => `${day ? `<div class="fday lbl">${esc(day)}</div>` : ""}${list.map(band).join("")}`).join("")}${set}</div></section>`;

  // ----- Your plan / The details: who, then tickets (and travel)
  const rows = [], wx = pre && d.date && !gone ? wxLine(d) : "", spot = d.spot ? ` · ${esc(d.spot)}` : "", withT = pre ? "Going with" : "Went with";
  if (people.length) rows.push(svRow({ k: id + ":who", ic: "crew", t: withT, s: shortNames(people) + spot, body: own || people.length > 4 || people.some(p => p.uid) ? `${svPeople(people)}${own ? `<button type="button" class="btn sm" data-editmode="crew">Change who ${pre ? "you're going with" : "you went with"}</button>` : ""}` : "" }));
  else if (own) rows.push(svRow({ ic: "crew", t: withT, s: `Add who you${pre ? "'re going" : " went"} with`, attr: `data-editmode="crew"` }));
  if (own && !up) rows.push(svChatRow(d, people));
  const per = perTicket(d), qty = Number(d.ticketQty) || 0, tot = Number(d.ticketTotal) || 0, miles = Number(d.miles) ? `${Math.round(dist(Number(d.miles)))} ${distLbl()} round trip` : "", merch = Number(d.merchSpend) || 0;
  const tv = own && ME ? tixOf(id) : null, from = tv ? (tv.from || "").trim() : "", copies = tv ? (tv.tickets || []).length : 0, ex = own && upOrToday(d) ? extraOf(d) : null;
  const paid = per == null ? "" : pre ? svMoney(qty > 1 ? tot || per * qty : per) : `${svMoney(qty > 1 ? tot || per * qty : per)} for ${qty > 1 ? `${qty} tickets` : "a ticket"}`;
  const bits = [pre && qty ? `${qty} ticket${qty > 1 ? "s" : ""}` : "", paid, pre ? esc(from) : "", merch ? `${svMoney(merch)} merch` : "", miles, copies ? "copy saved" : "", ex && ex.n > 0 ? extraText(ex.n) + " offered" : ""].filter(Boolean).join(" · ");
  const lines = [per == null ? null : ["Paid", qty > 1 ? `${svMoney(per)} each, ${svMoney(tot || per * qty)} total` : svMoney(per)], merch ? ["Merch", svMoney(merch)] : null, miles ? ["Travel", miles] : null].filter(Boolean);
  const showStrip = own && (pre || from || copies);
  if (own) rows.push(svRow({ k: id + ":tix", id: "vj-tix", ic: "ticket", def: !!ex, t: pre ? "Your tickets" : "Tickets and travel", s: bits || (pre ? "Add where you bought them" : "Add what you spent"), body: `${lines.map(([a, b]) => `<div class="svline"><span>${a}</span><b>${esc(b)}</b></div>`).join("")}${showStrip ? ticketStrip(d, { edit: true, page: true }) : ""}<div class="tagrow">${pre && tix ? `<a class="btn sm" href="${esc(tix)}" target="_blank" rel="noopener">Tickets and info ↗</a>` : ""}<button type="button" class="btn sm" data-editmode="spend">${lines.length ? "Change what you spent" : "Add what you spent"}</button></div>${showStrip ? `<div class="ro">Only you can see where you bought them and your saved copies.</div>` : ""}${extraBox(d, owner)}` }));
  else if (bits) rows.push(svRow({ ic: "ticket", t: "Tickets and travel", s: bits }));
  const details = rows.length || wx ? `<section class="svsec" id="vj-crew"><h3>${pre ? (ro ? "The plan" : "Your plan") : "The details"}</h3><div class="hbox">${wx ? `<div class="svwx">${wx}</div>` : ""}${rows.join("")}</div></section>` : "";
  const notes = d.notes ? `<section class="svsec"><h3>Notes</h3><div class="vtext">${esc(d.notes)}</div></section>` : "";

  // A long festival still gets jump buttons: the bill alone can run to several screens.
  const jl = fw && lu.length > 12 ? [["bill", up ? "Lineup" : "Bands"], details && ["crew", up ? "Plan" : "Details"], media && ["media", "Photos"], ["cmts", "Comments"]].filter(Boolean) : [];
  const jump = jl.length ? `<nav class="vjump" aria-label="Jump to">${jl.map(([k, l]) => `<button type="button" data-vjump="${k}">${l}</button>`).join("")}</nav>` : "";
  const menu = `<span class="shmenu"><button class="btn shdots" data-shmenu aria-haspopup="true" aria-expanded="${SHOW_MENU}" aria-label="Show options">⋯</button>${SHOW_MENU ? `<div class="shpop" role="menu"><button role="menuitem" data-share>Share this show</button>${gone ? "" : `<button role="menuitem" data-offmark>Show cancelled?</button>`}</div>` : ""}</span>`;
  const top = `<div class="ptop"><button class="backlink" data-close>‹ Back</button><span class="tagrow">${ro ? `<span class="ro">${esc(S.openFriend === ME.uid ? "Crew view of your show" : (FR[S.openFriend] ? crewLabel(FR[S.openFriend]) : "Friend") + "'s show")}</span>` : `<button class="btn" data-editmode>Edit</button>`}${S.openFriend && ME && S.openFriend !== ME.uid ? friendShowMenu(d) : own && pre ? menu : own ? `<button class="btn" data-share aria-label="Share this show">Share</button>` : ""}</span></div>`;
  const fam = own && familyPending(d) ? `<div class="fampend">Added from ${esc(FR[d.addedBy] ? crewLabel(FR[d.addedBy]) : "your Crew Family")}'s log. Is this one yours too? <span class="tagrow"><button class="btn sm red" data-famyes="${esc(id)}">Yes, keep it</button><button class="btn sm" data-famnot="${esc(id)}">Not mine, remove it</button></span></div>` : "";
  const key = owner + "__" + id;
  const body = pre ? details + jump + festBox(d, ro, up) + bill + notes + media + crewPics : jump + media + crewPics + festBox(d, ro, up) + bill + details + notes;

  const html = `<div class="panel sview svp">${top}${fam}${hero}${offBox(d, ro)}${ro && S.openFriend !== ME.uid ? extraBox(d, owner) : ""}${r && !pre ? rates + actRow : actRow + rates}
    ${own && !gone ? showNudges(d) + sameDayNote(d) + (pre ? "" : dupOffer(d)) : ""}${own && !d.poster && (!d.posterSkip || posterOffersOf(d).length) ? `<div id="poOffer"></div>` : ""}
    ${body}
    <section class="svsec svcm quiet" id="vj-cmts"><h3>Comments</h3><div class="svc"><div class="socrow" data-soc="${esc(key)}">${hornsBtn(key, SOC.get(key))}<span class="likers ro"></span></div><div id="cmts"></div>
      ${S.openFriend === ME.uid ? "" : `<div class="cform"><input id="cin" maxlength="500" placeholder="${own ? "Add a note for your crew…" : "Say something…"}" aria-label="Write a comment"><button class="btn red" data-cpost>Post</button></div>`}</div></section></div>`; // your own show in a preview is for looking only
  const typed = sheet && $("#cin") ? $("#cin").value : "";
  $("#sheetRoot").innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="Show details">${html}</div>`;
  const sh = $("#sheetRoot .sheet"); if (sh && !fresh) { sh.scrollTop = scroll; document.querySelectorAll("#sheetRoot .svstrip").forEach((x, i) => { x.scrollLeft = strips[i] || 0; }); if (typed && $("#cin")) $("#cin").value = typed; }
  if (SOC.has(key)) paintSocial(key); // what we already have, so the page doesn't jump while it checks for more
  loadComments(); resolveSpotify(lu);
  if (!up && !gone) fillCrewRatings(d, owner);
  if ($("#poOffer")) posterCandidates(d).then(list => { const box = $("#poOffer"); if (!box || !list.length || draft !== d) return;
    box.innerHTML = `<button class="pobanner" data-poopen><img src="${esc(src(list[0].url))}" alt=""><span><b>Tour poster available</b><br><span class="ro">From ${esc(list[0].who.handle ? handleLabel(list[0].who.handle) : "someone")}${list.length > 1 ? ` +${list.length - 1} more` : ""}. Tap to preview.</span></span></button>`; });
}
// Horns and the comment box share one line until someone has said something.
function svQuiet(c){ const el = $("#vj-cmts"); if (el) el.classList.toggle("quiet", !c || (!c.likes.length && !c.comments.length)); }
// Edit, opened at the part you tapped.
function editAt(at){
  S.editing = true; renderSheet(true); const q = { rate: "[data-rate]", crew: "#f-crew", spend: "#f-ticketQty" }[at], el = q && $("#sheetRoot " + q); if (!el) return;
  for (let p = el.parentElement; p; p = p.parentElement) if (p.tagName === "DETAILS") p.open = true;
  requestAnimationFrame(() => el.scrollIntoView({ block: "center" }));
}
function svModal(title, body){ const root = $("#modalRoot"), close = () => { root.innerHTML = ""; root.onclick = null; };
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${title}"><div class="mbox svm"><h3>${title}</h3>${body}<div class="mbtns"><button type="button" class="btn ghost" data-svx>Close</button></div></div></div>`;
  root.onclick = e => { if (e.target.closest("[data-svx]") || e.target.classList.contains("modal")) close(); }; return close; }
// Told once, before anything changes for them: your crew sees your name as you typed it, your pick covers everyone else.
let NAMENOTE_T = 0;
function nameNoteSoon(ms = 1500){ clearTimeout(NAMENOTE_T); NAMENOTE_T = setTimeout(nameNote, ms); }
function nameNote(){
  if (!ME || !PROFILE || !S.loaded) return; const none = !firstWordOf(PROFILE.name); if (!none && (PROFILE.tagShow !== "handle" || PROFILE.nameNote)) return; if (none && tipHidden("name")) return;
  if (S.open || LB || $("#modalRoot").innerHTML.trim() || ["search", "chat", "first"].includes(S.tab) || !WN_DONE) return nameNoteSoon(4000); // never on top of something else
  const root = $("#modalRoot"), title = none ? "Add your name" : "Your crew will see your name", h = "@" + esc(PROFILE.handle || "");
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${title}"><div class="mbox svm"><h3>${title}</h3><p>${none ? `Your crew sees you as ${h}. Add a name and they'll see that instead, exactly as you type it.` : `On tags, chats and ratings, your crew will now see <b>${esc(String(PROFILE.name).trim())}</b>, exactly as you typed it. Outside your crew you're still <b>${h}</b>, on your public profile and shared images too.`}</p><p class="ro">Don't want your real name used? Put a nickname in the name field.</p><div class="mbtns"><button type="button" class="btn ghost" data-nnedit>${none ? "Add my name" : "Change my name"}</button><button type="button" class="btn red" data-nnok>${none ? "Not now" : "Got it"}</button></div></div></div>`;
  root.onclick = async e => { const b = e.target.closest("button"); if (!b) return; root.innerHTML = ""; root.onclick = null;
    if (none) tipHide("name"); if (b.hasAttribute("data-nnedit")) return editProfile(); // saving there counts as told
    if (!none) { PROFILE.nameNote = Date.now(); try { await updateDoc(doc(fdb, "users", ME.uid), { nameNote: PROFILE.nameNote }); } catch (err) { handleWriteErr(err); } } };
}
function svAdd(){
  if (!assets || !draft) return; const up = (k, l, acc) => `<label class="btn">${l}<input class="vh" type="file" multiple data-upkind="${k}" accept="${acc}" aria-label="${l}"></label>`;
  const close = svModal("What are you adding?", up("photos", "Photos or videos", ACCEPT_MEDIA) + up("merch", "Merch", "image/*")); $("#modalRoot").addEventListener("change", () => setTimeout(close, 0), { once: true });
}
document.addEventListener("click", e => {
  const t = e.target.closest && e.target.closest("[data-crewp],[data-svcal],[data-svadd],[data-cmore],[data-svics],[data-svday]");
  document.querySelectorAll(".cmpop:not([hidden])").forEach(p => { if (!t || p.previousElementSibling !== t) { p.hidden = true; p.previousElementSibling.setAttribute("aria-expanded", "false"); } });
  if (!t) return; const ds = t.dataset;
  if ("cmore" in ds) { const p = t.nextElementSibling; p.hidden = !p.hidden; t.setAttribute("aria-expanded", String(!p.hidden)); return; }
  if (!draft) return;
  if (ds.svday) { closeSheet(); openNext(ds.svday); }
  else if ("svcal" in ds) svModal("Add to your calendar", `<a class="btn" href="${esc(googleCalUrl(draft))}" target="_blank" rel="noopener" data-svx>Google Calendar</a><button type="button" class="btn" data-svics data-svx>Apple or other (.ics file)</button>`);
  else if ("svics" in ds) deliverIcs([draft], `${slug(draft)}-${draft.date}.ics`);
  else if (ds.crewp) { const u = ds.crewp; if (S.open) closeSheet(); openProfile(u); }
  else if ("svadd" in ds) svAdd();
});

/* ---------- Show day: tonight on one screen, in the order you need it ----------
   Getting in (tickets, directions, chat, weather), the lineup, the setlist as it happens, then the night. Each band is
   one line: tap it to rate. Everything saves as you tap. Opening today's show anywhere in your log lands here. */
function svRate(k, label, val, picker, small = "", bar = ""){
  return `<details class="svd svrt" data-slopen="${esc(k)}"${svOpen(k)}><summary class="hr"><span class="svt"><b>${label}</b>${small ? `<span class="s">${small}</span>` : ""}</span>${val ? bar || oneSkull(val) : `<span class="svgo">Rate</span>`}<span class="svch" aria-hidden="true">›</span></summary><div class="svbody">${picker}</div></details>`;
}
function renderShowDay(){
  const list = showsToday(), x = list.find(y => y.id === S.showDayId) || list[0];
  if (!x) { $("#view").innerHTML = `<div class="crew"><button class="backlink" data-hback>‹ Home</button><div class="empty"><h3>No show today</h3><div>Show day mode opens on the day of a show in your log.</div></div></div>`; return; }
  S.showDayId = x.id; const id = x.id;
  const cat = catalogFor(x), time = x.time || (cat && cat.h) || "", url = webUrl(x.ticketUrl) || (cat && cat.u) || "";
  if (!cat && !SD_LOADED.has(x.date)) { SD_LOADED.add(x.date); loadDiscover("").then(() => { if (S.tab === "showday" && catalogFor(x)) renderShowDay(); }); }
  let when = "Check your ticket for the start time";
  if (time) { const [h, m] = time.split(":").map(Number), start = new Date(); start.setHours(h, m || 0, 0, 0); const mins = Math.round((start - Date.now()) / 60000);
    when = mins > 0 ? `Starts ${fmtTime(time)}, in ${mins >= 60 ? Math.floor(mins / 60) + "h " : ""}${mins % 60}m` : mins > -240 ? `Started ${fmtTime(time)}. You should be in there 🤘` : `Started ${fmtTime(time)}`; }
  const tg = tagsOf(x).filter(t => !tagDeclined(x, t.uid, ME.uid)), tn = new Set(tg.map(t => String(t.name).trim().toLowerCase())), fam = togetherWith(x).filter(f => !tg.some(t => t.uid === f.uid));
  const people = [...crew(x).filter(n => !tn.has(n.trim().toLowerCase())).map(n => ({ n })), ...tg.map(t => ({ n: personLabel(t.uid, t.name), uid: t.uid, wait: !tagConfirmedBy(x, t.uid) })), ...fam.map(f => ({ n: personLabel(f.uid, "@" + f.handle), uid: f.uid }))].filter((p, i, a) => a.findIndex(q => q.n.toLowerCase() === p.n.toLowerCase()) === i);
  const today = isFest(x) && x.bandDay ? lineup(x).filter(b => x.bandDay[b] === todayISO) : [], order = (today.length ? today : lineup(x)).slice().reverse(), br = x.bandRatings || {}, rating = Number(x.rating) || 0, pit = Number(x.pit) || 0;
  const skulls = (attr, val, n) => `<span class="picker svpk" role="group">${[1, 2, 3, 4, 5].map(i => `<button data-${attr}="${n !== undefined ? esc(n) + "|" : ""}${i}" aria-pressed="${val >= i - 0.5}" aria-label="${i} skull${i > 1 ? "s" : ""}">${SKULLV(val, i)}</button>`).join("")}</span><span class="ro">Tap again for a half, a third time to clear.</span>`;
  const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([x.venue, x.city].filter(Boolean).join(", "))}`, link = (ic, label, u, cls = "") => `<a class="svact ${cls}" href="${esc(u)}" target="_blank" rel="noopener">${hic(ic, 24)}<span>${label}</span></a>`;
  const tv = tixOf(id), from = tv ? (tv.from || "").trim() : "", copies = tv ? (tv.tickets || []).length : 0, vurl = from && TIX_URL[from], qty = Number(x.ticketQty) || 0;
  const tixTile = vurl ? link("ticket", `Open ${esc(from)}`, vurl, "red") : copies ? svAct("ticket", "Saved copy", `data-tixopen="${esc(id)}:0"`, "red") : url ? link("ticket", "Tickets", url, "red") : "";
  const wx = wxLine(x), bars = `<span class="vbars" aria-hidden="true">${[1,2,3,4,5].map(i => `<i class="${pit >= i ? "on" : pit >= i - 0.5 ? "half" : ""}"></i>`).join("")}</span>`, nPics = items(x, "photos").length + items(x, "merch").length;
  const songs = Object.values(x.songs || {}).reduce((n, a) => n + (Array.isArray(a) ? a.length : 0), 0), live = liveSetlist(x);
  const y = window.scrollY, typed = $("#sdslIn") ? $("#sdslIn").value : "";
  $("#view").innerHTML = `<div class="showday svp">
    <div class="ptop"><button class="backlink" data-hback>‹ ${HOME_TABS.has(prevTab()) && prevTab() === "home" ? "Home" : "Back"}</button><span class="tagrow"><button class="btn" data-sdshare>Share</button></span></div>
    ${list.length > 1 ? `<div class="seg" role="group" aria-label="Today's shows" style="margin-top:12px">${list.map(z => `<button data-sdpick="${esc(z.id)}" aria-pressed="${z.id === x.id}">${esc(headline(z))}</button>`).join("")}</div>` : ""}
    ${svHero(x, true, `<span class="chip up">${x.date === todayISO ? "Tonight" : "On now"}</span>`, "", true)}
    <div class="sdnow"><b>${esc(when)}</b>${wx}</div>
    ${svActs([tixTile, link("near", "Directions", maps, tixTile ? "" : "red"), svChat(x)])}
    <section class="svsec"><h3>Your plan</h3><div class="hbox">
      ${people.length ? svRow({ k: id + ":who", ic: "crew", t: "Going with", s: shortNames(people), body: people.length > 4 || people.some(p => p.uid) ? `${svPeople(people)}` : "" }) : ""}
      ${svRow({ k: id + ":tix", id: "vj-tix", ic: "ticket", t: "Your tickets", s: [qty ? `${qty} ticket${qty > 1 ? "s" : ""}` : "", esc(from), copies ? "copy saved" : ""].filter(Boolean).join(" · ") || "Add where you bought them", body: `${ticketStrip(x, { edit: true, page: true })}<div class="ro">Only you can see this.</div>` })}</div></section>
    <section class="svsec"><h3>The lineup</h3><div class="hbox sdlu">${order.map((b, i) => svRate(`${id}:b:${normBand(b)}`, esc(b), Number(br[b]) || 0, `${skulls("sdband", Number(br[b]) || 0, b)}<button type="button" class="linkbtn" data-bandp="${esc(b)}">Band page</button>`, order.length > 1 ? (i === order.length - 1 ? "Headliner" : i === 0 ? "Opener" : "") : "")).join("")}
      ${live ? svRow({ k: id + ":live", ic: "note", t: "Setlist as it happens", s: songs ? `${songs} song${songs === 1 ? "" : "s"} so far` : "Tap songs as they're played", body: live }) : ""}</div></section>
    <section class="svsec"><h3>The night</h3><div class="hbox">
      ${svRate(id + ":all", "The show", rating, skulls("sdall", rating))}
      ${svRate(id + ":pit", "The pit", pit, `<span class="picker meter svpk" role="group">${[1, 2, 3, 4, 5].map(i => `<button data-sdpit="${i}" aria-pressed="${pit >= i - 0.5}" aria-label="Pit ${i}"><i style="background:${pit >= i ? "var(--blood)" : pit >= i - 0.5 ? "linear-gradient(90deg,var(--blood) 50%,var(--slab) 50%)" : "var(--slab)"}"></i></button>`).join("")}</span>`, "", bars)}
      ${svRow({ ic: "cam", t: "Add photos", s: nPics ? `${nPics} so far` : "", attr: "data-sdphotos" })}</div>
      <label class="field sdmo"><span class="lbl">Moment to remember</span><input id="sdHigh" value="${esc(x.highlight || "")}" placeholder="Ex: Wall of death during the last song"></label></section>
    <button class="btn ghost sdfull" data-open="${esc(id)}">Full show page: comments, notes and edits</button>
  </div>`;
  if (typed && $("#sdslIn")) $("#sdslIn").value = typed; if (window.scrollY !== y) window.scrollTo(0, y);
}
/* ---------- "Shows that made me" and worn patches ----------
   Up to three shows and three patches someone puts on their profile. What they picked is theirs alone:
   users/{uid}/private/wear = { pins: [show id], patches: [{ id, t }], at }, t = the tier of a patch you climb.
   Other people never read that. The server writes trimmed copies that follow the owner's settings (functions/privacy.js):
   meta/crewWear for the crew, meta/famWear for Crew Family, and pins/patches on the public card. A pin is only ever drawn from
   a show the viewer can already see, so a missing or hidden one is simply not there. */
const WEAR = { pins: [], patches: [], loaded: false, srv: false, fresh: false, wrote: "", timer: 0 };
const WP = { kind: "", ids: [], q: "", n: 60, all: [] }; // the picker that's open
const WEAR_MAX = 3, WEAR_NONE = { pins: [], patches: [] };
const wearRef = () => doc(fdb, "users", ME.uid, "private", "wear");
// Only what this version knows how to draw, whatever is in the doc.
function wearClean(d){
  const pins = [...new Set((d && Array.isArray(d.pins) ? d.pins : []).filter(x => x && typeof x === "string"))].slice(0, WEAR_MAX), out = new Map();
  for (const p of (d && Array.isArray(d.patches) ? d.patches : [])) { const id = p && p.id; if (typeof id !== "string" || !Object.prototype.hasOwnProperty.call(WEARABLE, id) || out.has(id)) continue;
    const L = LADDERS.find(l => l.id === id); if (!L) out.set(id, { id }); else if (L.tiers[p.t]) out.set(id, { id, t: p.t }); }
  return { pins, patches: [...out.values()].slice(0, WEAR_MAX) };
}
// What one kind of viewer gets of it. see(k): may they see what setting k covers? The server trims the same way (wearCopy).
const wearTrim = (w, see) => ({ pins: w.pins, patches: see("stats") ? w.patches.filter(p => WEARABLE[p.id].every(see)) : [] });
const wearOfFriend = f => { const w = f.preview ? WEAR : f.wear, set = settingsOf(f); return w ? wearTrim(w, k => canSee(set, k, f)) : WEAR_NONE; };
const wearPublic = set => set.publicShows === "public" ? wearTrim(WEAR, k => set[k] === "public") : WEAR_NONE;

/* Your own picks, live. */
function watchWear(){
  Object.assign(WEAR, { pins: [], patches: [], loaded: false, srv: false, fresh: false, wrote: "" }); clearTimeout(WEAR.timer); const uid = ME.uid;
  UNSUBS.push(onSnapshot(wearRef(), { includeMetadataChanges: true }, snap => { if (!ME || ME.uid !== uid) return;
    WEAR.srv = !snap.metadata.fromCache; if (!snap.exists() && !WEAR.srv) return; // offline and never read: we don't know yet
    const was = JSON.stringify([WEAR.loaded, WEAR.pins, WEAR.patches]); Object.assign(WEAR, wearClean(snap.exists() ? snap.data() : null), { loaded: true });
    if (JSON.stringify([true, WEAR.pins, WEAR.patches]) !== was) wearRedraw(); wearCheckSoon(); }, () => {}));
  // The same question as the main listener on your shows, so it costs no extra reads. This one also hears when the server has
  // confirmed the list: worn patches are never changed going by a half-loaded or offline copy.
  UNSUBS.push(onSnapshot(myShows(), { includeMetadataChanges: true }, snap => { WEAR.fresh = !snap.metadata.fromCache; wearCheckSoon(); }, () => { WEAR.fresh = false; }));
}
function wearRedraw(){
  if (!PROFILE || S.open) return;
  if (S.tab === "me") patchRender(renderMe); else if (S.tab === "search" && S.search.profile === ME.uid) patchRender(() => renderPublicProfile(ME.uid));
}
// Where each worn patch stands now: the tier you've reached, and off if it isn't earned any more. "With the crew" counts people
// whose logs load on their own time, so until all of them are here it can only go up.
function wearNow(patches){
  const P = patchStats(), crewHere = REQ.inOk && REQ.outOk && friendList().every(f => f.loaded && f.live), out = [];
  for (const p of patches) { const l = P.ladders.find(x => x.id === p.id), up = p.id !== "crew" || crewHere;
    if (l) { const t = up ? l.tier : Math.max(l.tier, p.t); if (t >= 0) out.push({ id: p.id, t }); } else if (P.single.some(x => x.id === p.id && x.on)) out.push(p); }
  return out;
}
function wearCheckSoon(){ clearTimeout(WEAR.timer); if (WEAR.patches.length) WEAR.timer = setTimeout(wearCheck, 1800); }
async function wearCheck(){
  const ready = () => ME && PROFILE && S.loaded && !S.error && S.shows.length && WEAR.fresh && WEAR.srv && WEAR.patches.length;
  if (!ready() || $("#modalRoot .wearbox")) return;
  const next = JSON.stringify(wearNow(WEAR.patches)); if (next === JSON.stringify(WEAR.patches) || next === WEAR.wrote) return; // never the same change twice, so two phones can't go back and forth
  WEAR.wrote = next;
  try { await runTransaction(fdb, async tx => { const d = await tx.get(wearRef()); if (!d.exists() || !ready()) return; // from what's saved this moment, in case another phone just changed it
    const had = wearClean(d.data()).patches, now = wearNow(had); if (JSON.stringify(had) !== JSON.stringify(now)) tx.update(wearRef(), { patches: now, at: Date.now() }); }); }
  catch (e) { console.warn("worn patches", e.code || e); }
}
// A crew mate's, read once their profile is open. An old server or a refused read: nothing shows, and it's tried again a minute later at most.
function loadWear(f){
  const src = f.family ? "famWear" : "crewWear"; if (f.wearSrc === src && !(f.wearErr && Date.now() - f.wearErr > 6e4)) return;
  try { f.unsubW && f.unsubW(); } catch (_) {} f.wearSrc = src; f.wearErr = 0; f.wear = null;
  f.unsubW = onSnapshot(doc(fdb, "users", f.uid, "meta", src), d => { f.wear = d.exists() ? wearClean(d.data()) : null; rerenderSoft(); }, () => { f.wear = null; f.wearErr = Date.now(); rerenderSoft(); });
}

/* ----- Shows that made me ----- */
const pinnable = s => !!(s && s.date && !s.cancelled && !upOrToday(s)); // a night that's over
const pinsOf = (ids, shows) => ids.map(id => (shows || []).find(s => s.id === id)).filter(pinnable);
// how: { own } opens your show, { uid } a crew mate's, nothing: a plain card.
function madeCard(s, i, how){
  const ci = coverInfo(s), p = parse(s.date), r = Number(s.rating) || 0, tag = how.own || how.uid ? "button" : "div", go = how.own ? ` data-open="${esc(s.id)}"` : how.uid ? ` data-fopen="${esc(how.uid)}|${esc(s.id)}"` : "";
  const date = `<span class="madeno"><span class="mo">${MONTHS[(p.m || 1) - 1]}</span><span class="dd num">${p.d}</span></span>`;
  return `<${tag} class="madec"${go}>${ci.u && !ci.logo ? `<img class="madebg" src="${esc(ci.u)}" alt="" aria-hidden="true" loading="lazy" onerror="this.remove()">` : ""}
    <span class="madep${ci.logo ? " lgc" + picCls(ci) : ""}">${date}${ci.u ? `<img src="${esc(ci.u)}" alt="" loading="lazy" onerror="this.remove()">` : ""}</span>
    <span class="madet"><b>${esc(headline(s) || "Show")}</b><span class="ro">${esc(s.venue || "Venue unknown")}</span><span class="ro">${esc(dateRange(s))}</span>${r ? `<span class="skulls" aria-label="${fmtRating(r)} of 5">${[1, 2, 3, 4, 5].map(n => SKULLV(r, n)).join("")}</span>` : ""}</span>
    ${how.many ? `<span class="madern" aria-hidden="true">${roman(i + 1)}</span>` : ""}</${tag}>`;
}
function madeBlock(ids, shows, how){
  const list = pinsOf(ids, shows); if (!list.length) return "";
  return `<section class="sect made"><h3>${list.length > 1 ? "Shows that made me" : "The show that made me"}${how.own ? `<button class="btn wbtn" data-pinpick>Change</button>` : ""}</h3><div class="madel">${list.map((s, i) => madeCard(s, i, { ...how, many: list.length > 1 })).join("")}</div></section>`;
}
function madeMine(){
  if (!S.loaded || !WEAR.loaded) return "";
  return madeBlock(WEAR.pins, S.shows, { own: true }) || `<section class="sect made none"><h3>Shows that made me</h3><div class="ro">Pin up to three shows that made you the fan you are.</div><button class="btn wbtn" data-pinpick>Choose shows</button></section>`;
}

/* ----- Worn patches ----- */
// A patch as it's shown on a profile: never anything from the log itself, like which band.
const ONEOFF = new Map();
function patchInfo(p){
  const L = LADDERS.find(l => l.id === p.id);
  if (L) { const n = L.tiers[p.t][0], one = n === 1; return { icon: L.icon, name: L.tiers[p.t][1], tier: roman(p.t + 1), top: p.t === L.tiers.length - 1,
    says: L.id === "repeat" ? `Saw one band ${n} times` : L.id === "rated5" ? `${n} show${one ? "" : "s"} rated 5 skulls` : `${n.toLocaleString()} ${one ? L.unit.replace(/s\b/, "") : L.unit}` }; }
  if (!ONEOFF.size) for (const x of patchStats().single) ONEOFF.set(x.id, x);
  const x = ONEOFF.get(p.id); return { icon: x.icon, name: x.t, tier: "", says: p.id === "climb" ? "Saw a band open, then later headline" : x.d };
}
const wornRow = list => !(list || []).length ? "" : `<div class="worn" role="group" aria-label="Patches">${list.map(p => { const x = patchInfo(p), what = `${x.name}${x.tier ? " " + x.tier : ""}: ${x.says}`;
  return `<button class="wpat" data-wsays="${esc(what)}" title="${esc(x.says)}" aria-label="${esc(what)}"><span class="wpin${x.top ? " top" : ""}"><i aria-hidden="true">${x.icon}</i><b>${esc(x.name)}</b>${x.tier ? `<em>${x.tier}</em>` : ""}</span></button>`; }).join("")}</div>`;
// On your own profile, when "Profile stats" keeps your crew from seeing them.
const wornNote = () => { const v = MY().stats || "public"; return LV[v] >= LV.crew ? "" : `<div class="ro wornnote">${v === "family" ? "Only you and your Crew Family see these while your profile stats are shared with Crew Family only." : "Only you see these while your profile stats are private."}</div>`; };
// Earned ones that can be worn, as { id, t }.
const wearEarned = () => { const P = patchStats(); return [...P.ladders.filter(l => l.tier >= 0).map(l => ({ id: l.id, t: l.tier })), ...P.single.filter(x => x.on).map(x => ({ id: x.id }))].filter(p => WEARABLE[p.id]); };

/* ----- The two pickers ----- */
function openWearPick(kind){
  if (!S.loaded || !WEAR.loaded) { toast("Still loading. Try again in a second."); return; }
  WP.kind = kind; WP.q = ""; WP.n = 60;
  WP.all = kind === "pins" ? S.shows.filter(pinnable).sort((a, b) => b.date.localeCompare(a.date)) : wearEarned();
  WP.ids = (kind === "pins" ? WEAR.pins : WEAR.patches.map(p => p.id)).filter(id => WP.all.some(x => x.id === id)); WP.was = WP.ids.join(); HOLD.spare = 0; drawWearPick();
}
const pickOpen = () => !!($("#modalRoot .wearbox") && WP.kind), pickChanged = () => WP.ids.join() !== WP.was;
function leavePick(){ if (HOLD.box) return dropAsk(); if (!pickChanged()) return closeWearPick(); askFirst("Your picks aren't saved yet.", closeWearPick, "Keep picking"); }
function closeWearPick(){ dropAsk(true); WP.kind = ""; $("#modalRoot").innerHTML = ""; }
const wearTop = () => `<div class="lbl wpmsg" role="status">${WP.ids.length >= WEAR_MAX ? "That's three. Take one off to pick another." : WP.ids.length ? `${WP.ids.length} of ${WEAR_MAX} picked` : WP.kind === "pins" ? `Your shows · ${WP.all.length}` : "Your patches"}</div>`;
function pinRows(){
  const q = WP.q.trim().toLowerCase().split(/\s+/).filter(Boolean), list = q.length ? WP.all.filter(s => { const t = [headline(s), ...lineup(s), s.venue, s.city, s.tour, fmtDate(s.date)].join(" ").toLowerCase(); return q.every(w => t.includes(w)); }) : WP.all;
  if (!list.length) return `<div class="ro">No show matches. Try a band, a venue or a year.</div>`;
  return list.slice(0, WP.n).map(s => { const r = WP.ids.indexOf(s.id);
    return `<button class="t5row${r >= 0 ? " on" : ""}" data-wtog="${esc(s.id)}" aria-pressed="${r >= 0}"><span class="t5badge">${r >= 0 ? r + 1 : ""}</span><span class="t5t"><b>${esc(headline(s) || "Show")}</b><span class="ro">${esc(t5Line(s))}</span></span></button>`; }).join("")
    + (list.length > WP.n ? `<button class="btn ghost wbtn" data-wmore>Show older ones (${list.length - WP.n} left)</button>` : "");
}
function patchRows(){
  const set = MY();
  return WP.all.map(p => { const x = patchInfo(p), r = WP.ids.indexOf(p.id), hid = ![set.stats, ...WEARABLE[p.id].map(k => set[k])].every(v => LV[v || "public"] >= LV.crew);
    return `<button class="t5row wprow${r >= 0 ? " on" : ""}" data-wtog="${esc(p.id)}" aria-pressed="${r >= 0}"><span class="t5badge">${r >= 0 ? r + 1 : ""}</span><span class="t5t"><b><i aria-hidden="true">${x.icon}</i> ${esc(x.name)}${x.tier ? ` <em>${x.tier}</em>` : ""}</b><span class="ro">${esc(x.says)}${hid ? ". Hidden from your crew by your privacy settings." : ""}</span></span></button>`; }).join("");
}
function drawWearPick(){
  const pins = WP.kind === "pins", empty = !WP.all.length, by = id => WP.all.find(x => x.id === id), had = (pins ? WEAR.pins : WEAR.patches).length;
  const slot = (id, i) => { const s = by(id), n = esc(headline(s) || "Show");
    return `<li class="t5slot on wslot"><span class="t5n">${i + 1}</span><span class="t5t"><b>${n}</b><span class="ro">${esc(t5Line(s))}</span></span><span class="t5mv">${i ? `<button class="t5ic" data-wup="${i}" aria-label="Move ${n} up">▲</button>` : ""}<button class="t5ic" data-wrm="${i}" aria-label="Take ${n} off">✕</button></span></li>`; };
  const title = pins ? "Shows that made me" : "Wear your patches";
  $("#modalRoot").innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${title}"><div class="mbox wearbox"><h3>${title}</h3>
    ${empty ? `<div class="ro">${pins ? "Only nights that are over can go here. Log a show you've been to, then come back and pin it." : "You haven't earned one yet. Log a show you've been to and the first one is yours: First Blood."}</div>`
      : `<div class="ro">${pins ? "Pick up to three. Shown to whoever can see the show." : "Pick up to three to wear next to your name. They level up on their own as you earn more."}</div>
    ${pins && WP.ids.length ? `<ol class="t5slots">${WP.ids.map(slot).join("")}</ol>` : ""}
    ${pins && WP.all.length > 8 ? `<input class="search" id="wpq" type="search" autocomplete="off" placeholder="Band, venue or year" aria-label="Find a show" value="${esc(WP.q)}">` : ""}
    ${wearTop()}<div class="t5rows" id="wrows">${pins ? pinRows() : patchRows()}</div>`}
    ${pins ? "" : `<div class="ro">Patches about miles, spending, where you stood and Crew Family links stay private.</div>`}
    <div class="mbtns"><button class="btn ghost wbtn" data-wcancel>Cancel</button>${empty ? `<button class="btn red wbtn" data-wlog>Log a show</button>` : `<button class="btn red wbtn" data-wsave ${WP.ids.length || had ? "" : "disabled"}>Save</button>`}</div></div></div>`;
}
// Drawn again after a tap, without the list jumping under your finger or the keyboard losing its place.
function redrawWearPick(key){
  const at = () => { const r = $("#wrows"); return r ? r.offsetTop : 0; }, y = $("#modalRoot .mbox").scrollTop, was = at(); drawWearPick();
  const b = $("#modalRoot .mbox"); b.scrollTop = Math.max(0, y + (y > 40 ? at() - was : 0)); const f = key && b.querySelector(key); if (f && !f.disabled) f.focus({ preventScroll: true });
}
async function saveWearPick(){
  const kind = WP.kind, before = WEAR[kind], val = kind === "pins" ? WP.ids.slice(0, WEAR_MAX) : WP.ids.slice(0, WEAR_MAX).map(id => WP.all.find(p => p.id === id));
  closeWearPick(); if (JSON.stringify(val) === JSON.stringify(before)) return;
  WEAR[kind] = val; WEAR.wrote = ""; wearRedraw();
  // Only the list you changed: patches picked on another phone stay when you save your shows here, and the other way round.
  try { await setDoc(wearRef(), { [kind]: val, at: Date.now() }, { merge: true }); toast(!val.length ? "Taken off your profile" : kind === "pins" ? "Your shows are on your profile" : "Your patches are on your profile"); }
  catch (e) { WEAR[kind] = before; wearRedraw(); handleWriteErr(e); }
}
document.addEventListener("click", e => {
  if (e.target.classList && e.target.classList.contains("modal") && e.target.querySelector(".wearbox")) { leavePick(); return; }
  const b = e.target.closest && e.target.closest("[data-pinpick],[data-wearpick],[data-wsays],[data-wtog],[data-wup],[data-wrm],[data-wmore],[data-wcancel],[data-wsave],[data-wlog],[data-privgo],[data-pvback]"); if (!b || !ME) return; const d = b.dataset;
  if ("pinpick" in d) openWearPick("pins"); else if ("wearpick" in d) openWearPick("patches"); else if (d.wsays) toast(d.wsays, 3500);
  else if ("privgo" in d) { S.tab = "settings"; S.setSec = "privacy"; S.setFrom = "preview"; renderTab(); window.scrollTo(0, 0); }
  else if ("pvback" in d) { S.setFrom = ""; openProfile(ME.uid, true); }
  else if (d.wtog) { const i = WP.ids.indexOf(d.wtog); if (i < 0 && WP.ids.length >= WEAR_MAX) { toast("That's three. Take one off first."); return; }
    i >= 0 ? WP.ids.splice(i, 1) : WP.ids.push(d.wtog); redrawWearPick(`[data-wtog="${CSS.escape(d.wtog)}"]`); }
  else if (d.wup) { const i = Number(d.wup); [WP.ids[i - 1], WP.ids[i]] = [WP.ids[i], WP.ids[i - 1]]; redrawWearPick(`[data-wup="${i - 1 || i}"]`); }
  else if (d.wrm) { WP.ids.splice(Number(d.wrm), 1); redrawWearPick(); }
  else if ("wmore" in d) { WP.n += 100; redrawWearPick(); }
  else if ("wcancel" in d) leavePick(); else if ("wsave" in d) saveWearPick(); else if ("wlog" in d) { closeWearPick(); openSheet("__new"); }
});
document.addEventListener("input", e => { if (e.target.id === "wpq") { WP.q = e.target.value; WP.n = 60; const r = $("#wrows"); if (r) r.innerHTML = pinRows(); } });

// Used by the lazy chunks (tools/split.js)
export { $, ADM, ANNOUNCE, BANDIMG, BANDINFO, FEAT, FR, ME, MONTHS, MY_BUILD, PROFILE, S, SKULL_D, T5_MAX, TOURS, avatar, avatarSource, busy, callAccount, canvasImg, companions, counted, counts, countsAsShow, crew, cropAvatar, dist, distLbl, drawAnnounce, esc, firstWordOf, fmtDate, fmtRating, friendList, headline, isUpcoming, items, limit, lineup, loadImg, money, nameMatches, normBand, orderSpend, outsideLabel, outsideName, parse, person, pid, renderAdmin, renderTab, rid, rowPic, saveTours, setAnnounce, shortDate, slug, src, sref, storage, strip, support, tagDeclined, tagsOf, toast, todayISO, top5Of, tx, uploadBytes };
