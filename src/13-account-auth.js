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
