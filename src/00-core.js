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
