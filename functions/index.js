// Pit Log email alerts (Cloud Functions, 2nd gen).
//  - Nothing is instant: crew requests, accepts, Crew Family invites/approvals and tags are queued too.
//  - Queued for the digest: crew members adding shows, and "looks like you're going too" matches.
//  - Digest (daily 6 PM Eastern, or Sundays for weekly): queued crew activity plus your own
//    show reminders (sent when a show is 7 days or 1 day out, listing every show in the next week).
// Email addresses come from Firebase Auth and are never written to Firestore.
const { onDocumentCreated, onDocumentUpdated, onDocumentWritten, onDocumentDeleted } = require("firebase-functions/v2/firestore");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { onRequest } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const { setGlobalOptions, logger } = require("firebase-functions/v2");
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getStorage } = require("firebase-admin/storage");
const { getMessaging } = require("firebase-admin/messaging");
const { getAppCheck } = require("firebase-admin/app-check");
const crypto = require("crypto");
const L = require("./lib");
const C = require("./catalog");
const S = require("./setlists");
const A = require("./artists");
const MB = require("./merchbabes");
const PV = require("./privacy"), TD = require("./tourdates");
const Nights = require("./nights");

initializeApp();
const DB_ID = "pit-log";
const db = getFirestore(DB_ID);
const CC = PV(db, FieldValue, s => showIndexEntry(s), logger); // trimmed copies of shows for crew, profile cards, block lists
const FAM = require("./family")(db, FieldValue, logger), FAM_SETTLE = { ms: 2500 }; // Crew Family: leaving, and one night that lands twice
module.exports.FAM = FAM; module.exports.FAM_SETTLE = FAM_SETTLE;
const N = Nights({ db, FieldValue, CC, logger, userDoc: u => userDoc(u), friendsOf: u => friendsOf(u), relation: (a, b) => relation(a, b), activity: (...a) => activity(...a), pushTo: (...a) => pushTo(...a), queue: (...a) => queue(...a),
  cooldownOk: (...a) => cooldownOk(...a), handleOf: u => handleOf(u), nameOf: u => nameOf(u), underCap: (...a) => underCap(...a), send: (...a) => send(...a) });
/* setlist.fm allowance: one counter per UTC day (setlist.fm's own day), fed by every call any feature makes. */
const utcDay = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
const SL_DEEP_CAP = 1100; // deep pulls stop here, leaving the rest of the 1,440 for everyone's setlists and band pages
S.onCall((status, daily) => { const d = utcDay(); db.doc(`limits/slfm_${d}`).set({ n: FieldValue.increment(1), day: d, ...(daily ? { out: Date.now() } : {}) }, { merge: true }).catch(() => {}); });
async function slfmToday(){ const d = await db.doc(`limits/slfm_${utcDay()}`).get(); const v = d.exists ? d.data() : {}; return { n: v.n || 0, out: !!v.out, cap: SL_DEEP_CAP, daily: 1440 }; }
const RESEND_API_KEY = defineSecret("RESEND_API_KEY");
const TICKETMASTER_API_KEY = defineSecret("TICKETMASTER_API_KEY");
const SETLISTFM_API_KEY = defineSecret("SETLISTFM_API_KEY");
const MERCHBABES_SYNC_SECRET = defineSecret("MERCHBABES_SYNC_SECRET");
const SUPPORT = "support@thepitlog.com";
const BUCKET = "pit-log.firebasestorage.app";
const ART = require("./bandart")({ db, FieldValue, bucket: () => getStorage().bucket(BUCKET), bucketName: BUCKET, logger });
const FROM = "Pit Log <alerts@thepitlog.com>";
setGlobalOptions({ region: "us-central1", maxInstances: 3 });
// Sites whose pages may call these functions (the whole address is matched, so look-alike domains are not).
const ORIGINS = [/^https:\/\/([a-z0-9-]+\.)?thepitlog\.com$/, /^https?:\/\/localhost(:\d+)?$/, /^https:\/\/pr777x\.github\.io$/];
module.exports.ORIGINS = ORIGINS;

/* ---------- lookups ---------- */
async function userDoc(uid){ const d = await db.doc(`users/${uid}`).get(); return d.exists ? d.data() : null; }
async function emailOf(uid){ try { const u = await getAuth().getUser(uid); return u.email || null; } catch (_) { return null; } }
// Per-person random token for one-tap unsubscribe links (kept in a collection no app user can read).
async function unsubToken(uid){
  const ref = db.doc(`mail/${uid}`); const d = await ref.get();
  if (d.exists && d.data().token) return d.data().token;
  const token = crypto.randomBytes(18).toString("base64url");
  await ref.set({ token }, { merge: true });
  return token;
}
// Anti-spam: remember when someone was last emailed about a given thing (kept in mail/{uid},
// which no app user can read). Returns true if it's been long enough, and records "now" if so.
async function cooldownOk(uid, key, minutes){
  const ref = db.doc(`mail/${uid}`); const d = await ref.get();
  const last = (d.exists && d.data().last && d.data().last[key]) || 0, now = Date.now();
  if (now - last < minutes * 60000) return false;
  await ref.set({ last: { [key]: now } }, { merge: true });
  return true;
}
async function relation(a, b){
  const [x, y] = await Promise.all([db.doc(`friendRequests/${a}_${b}`).get(), db.doc(`friendRequests/${b}_${a}`).get()]);
  const r = [x, y].find(d => d.exists && d.data().status === "accepted");
  return r ? { friends: true, family: r.data().family === "active" } : { friends: false, family: false };
}
async function friendsOf(uid){
  const [a, b] = await Promise.all([
    db.collection("friendRequests").where("from", "==", uid).where("status", "==", "accepted").get(),
    db.collection("friendRequests").where("to", "==", uid).where("status", "==", "accepted").get()]);
  return [...a.docs, ...b.docs].map(d => { const r = d.data(); return { uid: r.from === uid ? r.to : r.from, family: r.family === "active" }; });
}

/* ---------- Traffic counter (private, for the site owner) ----------
   The app sends one tiny ping when it opens and one when it's put away, with a random per-browser ID
   (not tied to an account), the screens opened, the referring site and phone/desktop. Each day is one doc
   in traffic/{date}; visitor IDs are stored hashed, only to count unique visitors. Nobody else can read it. */
const ADMIN_EMAIL_SHA = ["756dc8d665670c2e7b9550374dd0faca59ca1638be06ec438737d87fb810eae3"];
const isAdmin = au => !!(au && au.email && au.emailVerified !== false && ADMIN_EMAIL_SHA.includes(crypto.createHash("sha256").update(String(au.email).trim().toLowerCase()).digest("hex")));
const SCREENS = new Set(["landing", "home", "shows", "cal", "disc", "disc-bands", "disc-past", "vault", "stats", "crew", "friend", "me", "search", "profile", "band", "inbox", "settings", "showday", "show", "add", "traffic", "admin", "other",
  "recap", "foryou", "crewfeed", "whosin", "likes", "newshows", "tags", "chat", "venue", "first", "moderation", "stats-bands", "stats-venues", "stats-songs"]);
const clip = (x, n) => String(x || "").replace(/[^\w.\-]/g, "").slice(0, n);
async function recordHit(body, now = new Date()){
  const day = L.todayET(now), ref = db.doc(`traffic/${day}`), inc = FieldValue.increment;
  const vid = clip(body.v, 40); if (vid.length < 8) return { ok: false };
  // set(..., { merge: true }) needs nested objects (dotted keys would become literal field names).
  const patch = { day }, add = (grp, key, n) => { (patch[grp] = patch[grp] || {})[key] = inc(n); };
  if (body.t === "open") {
    patch.opens = inc(1); patch[body.u ? "opensIn" : "opensOut"] = inc(1);
    add("dev", body.m ? "phone" : "desktop", 1); if (body.pwa) add("dev", "app", 1);
    const host = clip(String(body.r || "").replace(/^www\./, ""), 60).replace(/\./g, "_");
    add("refs", host || "direct", 1);
    const vh = crypto.createHash("sha256").update(day + "|" + vid).digest("hex").slice(0, 24), vref = db.doc(`traffic/${day}/v/${vh}`);
    const seen = await vref.get();
    if (!seen.exists) { await vref.set({ u: !!body.u }); patch.uniques = inc(1); if (body.u) patch.uniquesIn = inc(1); }
    else if (body.u && !seen.data().u) { await vref.set({ u: true }); patch.uniquesIn = inc(1); }
  }
  // True unique people: one doc per browser per day (traffic/{day}/p/{key}), keyed the same way every day so
  // weeks and months can be de-duplicated. Signed-in browsers carry a hashed account key, so the same person
  // on several browsers counts once. Nothing here can be turned back into an account or email.
  if (body.t === "open" || body.t === "who") {
    const key = crypto.createHash("sha256").update("pitlog-v|" + vid).digest("hex").slice(0, 24);
    const uid = clip(body.a, 64), uk = uid ? crypto.createHash("sha256").update("pitlog-u|" + uid).digest("hex").slice(0, 24) : "";
    await db.doc(`traffic/${day}/p/${key}`).set(uk ? { uk } : { seen: true }, { merge: true });
  }
  const sc = body.s && typeof body.s === "object" ? body.s : {}, tally = {};
  for (const [k, v] of Object.entries(sc).slice(0, 30)) { const key = SCREENS.has(k) ? k : "other", c = Math.max(0, Math.min(200, Math.round(Number(v) || 0))); if (c) tally[key] = (tally[key] || 0) + c; }
  let views = 0; for (const [k, c] of Object.entries(tally)) { add("screens", k, c); views += c; }
  if (views) patch.views = inc(views);
  await ref.set(patch, { merge: true });
  // Screens per browser per day (on the same people doc as above), so the admin page can show which screens each
  // account uses. Only touches a doc that an open/sign-in already created today.
  if (views) { try { const pk = crypto.createHash("sha256").update("pitlog-v|" + vid).digest("hex").slice(0, 24), pref = db.doc(`traffic/${day}/p/${pk}`);
    if ((await pref.get()).exists) await pref.set({ scr: Object.fromEntries(Object.entries(tally).map(([k, c]) => [k, inc(c)])) }, { merge: true }); } catch (_) {} }
  return { ok: true };
}
exports.hit = onRequest({ cors: ORIGINS, timeoutSeconds: 20, memory: "256MiB", maxInstances: 5 }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).end();
  let body = req.body; if (Buffer.isBuffer(body)) body = body.toString("utf8"); if (typeof body === "string") { try { body = JSON.parse(body); } catch (_) { body = {}; } }
  try { await recordHit(body || {}); } catch (e) { logger.warn("hit", e.message); }
  res.status(204).end();
});
module.exports.recordHit = recordHit;
async function trafficReport(now = new Date()){
  const days = []; for (let i = 29; i >= 0; i--) days.push(L.addDays(L.todayET(now), -i));
  const docs = await Promise.all(days.map(d => db.doc(`traffic/${d}`).get()));
  const rows = docs.map((d, i) => ({ day: days[i], ...(d.exists ? d.data() : {}) }));
  let users = null, signups = {};
  try { const c = await db.collection("users").count().get(); users = c.data().count; } catch (_) {}
  try { const all = await db.collection("users").get(); for (const u of all.docs) { const t = u.createTime && u.createTime.toDate ? u.createTime.toDate() : null; if (t) { const k = L.todayET(t); if (k >= days[0]) signups[k] = (signups[k] || 0) + 1; } } if (users == null) users = all.docs.length; } catch (_) {}
  let shows = null; try { const c = await db.collectionGroup("shows").count().get(); shows = c.data().count; } catch (_) {}
  // Unique people over 7 and 30 days: a browser that ever signed in counts as that account.
  const ppl = await Promise.all(days.map(d => db.collection(`traffic/${d}/p`).get().then(s => s.docs.map(x => ({ k: x.id, uk: x.data().uk || "" }))).catch(() => [])));
  const link = new Map(); for (const day of ppl) for (const x of day) if (x.uk) link.set(x.k, x.uk);
  const people = n => { const all = new Set(), signed = new Set(); for (const day of ppl.slice(-n)) for (const x of day) { const who = x.uk || link.get(x.k); all.add(who ? "u:" + who : "v:" + x.k); if (who) signed.add(who); } return { all: all.size, signedIn: signed.size, guests: all.size - signed.size }; };
  const unique = { d1: people(1), d7: people(7), d30: people(30), since: (rows.find((r, i) => ppl[i].length) || {}).day || "" };
  return { days: rows.map(r => ({ day: r.day, opens: r.opens || 0, uniques: r.uniques || 0, uniquesIn: r.uniquesIn || 0, views: r.views || 0, signups: signups[r.day] || 0, screens: r.screens || {}, refs: r.refs || {}, dev: r.dev || {}, people: ppl[days.indexOf(r.day)].length })), users, shows, unique };
}
module.exports.trafficReport = trafficReport;

/* ---------- People you may know ----------
   Friends of your crew ("2 mutual crew") and people with a public show on the same night at the same
   venue as one of yours. Skips your crew, anyone with a request either way, blocks in either direction,
   and people who turned off "Suggest me to others". Cached for 12 hours per person. */
const vKey = v => String(v || "").toLowerCase().replace(/\(.*?\)/g, "").replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, "");
async function suggestPeople(uid, { now = Date.now(), fresh = false } = {}){
  const cref = db.doc(`users/${uid}/prefs/suggest`), cached = await cref.get();
  if (!fresh && cached.exists && now - (cached.data().at || 0) < 12 * 36e5) return { list: cached.data().list || [] };
  const myBlocks = await CC.blocksOf(uid);
  const [rf, rt] = await Promise.all([db.collection("friendRequests").where("from", "==", uid).get(), db.collection("friendRequests").where("to", "==", uid).get()]);
  const known = new Set([uid]), friends = [];
  for (const d of [...rf.docs, ...rt.docs]) { const r = d.data(), o = r.from === uid ? r.to : r.from; known.add(o); if (r.status === "accepted") friends.push(o); }
  const cand = new Map(), bump = (o, k, label) => { if (known.has(o) || myBlocks.has(o)) return; const c = cand.get(o) || { mutual: new Set(), shows: [] }; if (k === "m") c.mutual.add(label); else if (c.shows.length < 3) c.shows.push(label); cand.set(o, c); };
  for (const f of friends.slice(0, 60)) for (const ff of await friendsOf(f)) bump(ff.uid, "m", f);
  const mine = await db.collection(`users/${uid}/shows`).get();
  const byDate = new Map(); for (const d of mine.docs) { const x = d.data(); if (!x.date || !x.venue) continue; (byDate.get(x.date) || byDate.set(x.date, []).get(x.date)).push(x); }
  const dates = [...byDate.keys()].sort().reverse().slice(0, 40);
  for (const dt of dates) {
    const pub = await db.collection("publicShows").where("date", "==", dt).limit(200).get();
    for (const p of pub.docs) { const x = p.data(); if (!x.ownerUid || x.ownerUid === uid) continue;
      const hit = byDate.get(dt).find(m => vKey(m.venue) && vKey(m.venue) === vKey(x.venue)); if (hit) bump(x.ownerUid, "s", { date: dt, band: (x.lineup || [])[0] || "", venue: x.venue || "" }); }
  }
  const scored = [...cand.entries()].map(([o, c]) => ({ o, c, score: c.mutual.size * 2 + c.shows.length * 3 })).sort((a, b) => b.score - a.score).slice(0, 25);
  const list = [];
  for (const { o, c } of scored) {
    const u = await userDoc(o); if (!u || !u.handle) continue;
    if (((u.settings || {}).suggestMe === "off") || await CC.blockedEither(uid, o)) continue;
    const mutualNames = [];
    for (const m of [...c.mutual].slice(0, 2)) { const mu = await userDoc(m); if (mu) mutualNames.push("@" + handleOf(mu)); }
    list.push({ uid: o, handle: u.handle, name: outsideOf(u), photo: u.photoURL || "", mutual: c.mutual.size, mutualNames, shows: c.shows });
    if (list.length >= 8) break;
  }
  await cref.set({ at: now, list });
  return { list };
}
module.exports.suggestPeople = suggestPeople;

/* ---------- sending ---------- */
const UNSUB_URL = "https://us-central1-pit-log.cloudfunctions.net/unsubscribe";
const KIND_PREF = { requests: "emailRequests", tags: "emailTags", digest: "emailDigest", weekly: "emailWeekly", news: "emailNews", cancelled: "emailReminders", dates: "emailDates" };
async function send(uid, kind, { subject, title, intro, body, button, after }){
  const user = await userDoc(uid); if (!user) return false;
  const p = L.prefs(user);
  if (kind !== "digest" && p[KIND_PREF[kind]] === "off") return false;
  const to = await emailOf(uid); if (!to) return false;
  const token = await unsubToken(uid);
  const unsub = k => `${L.SITE}/u?u=${encodeURIComponent(uid)}&t=${encodeURIComponent(token)}&k=${k}`;
  const footer = `You're getting this because of your Pit Log notification settings. <a href="${L.SITE}" style="color:#a2958d">Change them in the app</a> (Profile → Settings → Notifications) or <a href="${unsub(kind)}" style="color:#a2958d">stop these emails</a> · <a href="${unsub("all")}" style="color:#a2958d">stop all emails</a>.<br>Questions? <a href="mailto:support@thepitlog.com" style="color:#a2958d">support@thepitlog.com</a>`;
  const html = L.layout({ title, intro, body, button, after, footer });
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_API_KEY.value()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [to], reply_to: "support@thepitlog.com", subject, html,
      // Straight to the function, so a mail app's own Unsubscribe button works in one step (RFC 8058).
      headers: { "List-Unsubscribe": `<${UNSUB_URL}${unsub(kind).split("/u")[1]}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } })
  });
  if (!res.ok) { logger.error("resend failed", res.status, await res.text()); return false; }
  return true;
}
const handleOf = u => (u && u.handle) || "someone";
/* ---------- Phone notifications (web push through Firebase Cloud Messaging) ----------
   Each phone that turned notifications on has a token at users/{uid}/push/{id}. Every kind can be switched off
   in Settings; 🤘 likes start off. Tokens the phone has dropped are cleaned up when a send fails. */
const PUSH_PREF = { news: "pushNews", posters: "pushPosters", requests: "pushRequests", tags: "pushTags", comments: "pushComments", likes: "pushLikes", reminders: "pushReminders", onsale: "pushOnsale", plans: "pushPlans", memories: "pushMemories", after: "pushAfter", tickets: "pushTickets", chat: "pushChat", cancelled: "pushCancelled" };
const PUSH_OFF_BY_DEFAULT = new Set(["pushLikes"]);
let messaging = null;
const pushPrefOn = (u, kind) => { const k = PUSH_PREF[kind], v = ((u && u.settings) || {})[k]; return v ? v === "on" : !PUSH_OFF_BY_DEFAULT.has(k); };
async function pushTo(uid, kind, { title, body, url = "./", tag = "" }, u){
  u = u || await userDoc(uid); if (!u || !pushPrefOn(u, kind)) return 0;
  const toks = await db.collection(`users/${uid}/push`).get(); if (!toks.docs.length) return 0;
  messaging = messaging || getMessaging();
  let n = 0;
  for (const d of toks.docs) {
    try {
      await messaging.send({ token: d.data().token, data: { title: String(title).slice(0, 120), body: String(body || "").slice(0, 240), url, tag: tag || kind },
        webpush: { headers: { Urgency: "high", TTL: "86400" }, fcmOptions: { link: L.SITE + "/" + url.replace(/^\.\//, "") } } });
      n++;
    } catch (e) {
      const code = (e && (e.code || (e.errorInfo && e.errorInfo.code))) || "";
      if (/registration-token-not-registered|invalid-registration-token|invalid-argument/.test(code)) await d.ref.delete().catch(() => {});
      else logger.warn("push", code || e.message);
    }
  }
  return n;
}
module.exports._setMessaging = m => { messaging = m; };
const outsideOf = PV.outside;
const nameOf = u => (u && (u.name || u.handle)) || "Someone";
// Activity inbox (the bell in the app). One doc per event; the id keeps repeats from piling up.
async function activity(uid, id, item){
  try { await db.doc(`users/${uid}/activity/${String(id).replace(/\//g, "_").slice(0, 300)}`).set({ ...item, read: false, at: FieldValue.serverTimestamp() }); }
  catch (e) { logger.warn("activity", e.message); }
}
module.exports._activity = activity;

/* ---------- crew requests and Crew Family ----------
   Nothing is emailed right away. Each event is queued and goes out in the next daily digest
   (6 PM Eastern), and only if something was actually queued. */
// kind: "requests" or "tags" (each can be turned off on its own); the digest itself can be off too.
async function queue(uid, kind, item){
  const u = await userDoc(uid); if (!u) return false;
  const p = L.prefs(u);
  if (p.emailDigest === "off" || p[KIND_PREF[kind]] === "off") return false;
  await db.collection(`users/${uid}/inbox`).add({ ...item, sent: false, at: FieldValue.serverTimestamp() });
  return true;
}
/* ---------- Keep the name, username and photo saved on crew links current ----------
   The app shows these when it can't load someone's live profile, so they must never go stale or blank.
   Runs when someone's name, username or photo changes, and once per new app version they open
   (seenBuild changes), which also fills in links made before these copies existed. */
async function syncCrewCopies(uid, u){
  if (!u || !u.handle) return 0;
  const base = { Handle: u.handle, Photo: u.photoURL || "" };
  const [a, b] = await Promise.all([db.collection("friendRequests").where("from", "==", uid).get(), db.collection("friendRequests").where("to", "==", uid).get()]);
  let n = 0;
  for (const [docs, side] of [[a.docs, "from"], [b.docs, "to"]]) for (const d of docs) {
    const x = d.data(), patch = {}, want = { Name: x.status === "accepted" ? u.name || "" : outsideOf(u), ...base }; // full name for crew only
    for (const [k, v] of Object.entries(want)) if ((x[side + k] || "") !== v) patch[side + k] = v;
    if (Object.keys(patch).length) { await d.ref.update(patch); n++; }
  }
  return n;
}
module.exports.syncCrewCopies = syncCrewCopies;
exports.onProfileChange = onDocumentUpdated({ document: "users/{uid}", database: DB_ID }, async event => {
  const b = event.data.before.data() || {}, a = event.data.after.data() || {};
  if (b.name === a.name && b.tagShow === a.tagShow && b.handle === a.handle && b.photoURL === a.photoURL && b.seenBuild === a.seenBuild) return;
  const n = await syncCrewCopies(event.params.uid, a);
  if (n) logger.info(`crew copies refreshed on ${n} link(s)`);
});

exports.onCrewRequest = onDocumentCreated({ document: "friendRequests/{id}", database: DB_ID }, async event => {
  const r = event.data && event.data.data(); if (!r || r.status !== "pending") return;
  if (!(await underCap(r.from, "requests"))) return event.data.ref.delete();
  { const fu = await userDoc(r.from); await activity(r.to, `req_${r.from}`, { type: "request", from: r.from, fromHandle: handleOf(fu), fromName: outsideOf(fu) || handleOf(fu) }); }
  if (!(await cooldownOk(r.to, `req_${r.from}`, 24 * 60))) return; // re-sent/cancelled requests only count once a day
  const from = await userDoc(r.from);
  await queue(r.to, "requests", { type: "request", from: r.from, fromHandle: handleOf(from), fromName: outsideOf(from) || handleOf(from) });
  await pushTo(r.to, "requests", { title: "Crew request", body: `${outsideOf(from) ? `${outsideOf(from)} (@${handleOf(from)})` : "@" + handleOf(from)} wants you in their crew`, url: "./?go=crew", tag: "req-" + r.from });
});

exports.onCrewRequestChange = onDocumentUpdated({ document: "friendRequests/{id}", database: DB_ID, timeoutSeconds: 300 }, async event => {
  const b = event.data.before.data(), a = event.data.after.data();
  if (b.status === "pending" && a.status === "accepted") {
    const to = await userDoc(a.to);
    await activity(a.from, `acc_${a.to}`, { type: "accepted", from: a.to, fromHandle: handleOf(to), fromName: nameOf(to) });
    await queue(a.from, "requests", { type: "accepted", from: a.to, fromHandle: handleOf(to), fromName: nameOf(to) });
  }
  if (a.family === "pending" && b.family !== "pending" && a.familyBy && await cooldownOk(a.familyBy === a.from ? a.to : a.from, `fam_${a.familyBy}`, 24 * 60)) {
    const other = a.familyBy === a.from ? a.to : a.from, by = await userDoc(a.familyBy);
    await activity(other, `fam_${a.familyBy}`, { type: "familyInvite", from: a.familyBy, fromHandle: handleOf(by), fromName: nameOf(by) });
    await queue(other, "requests", { type: "familyInvite", from: a.familyBy, fromHandle: handleOf(by), fromName: nameOf(by) });
    await pushTo(other, "requests", { title: "Crew Family invite", body: `@${handleOf(by)} wants to link logs with you`, url: "./?go=crew", tag: "fam-" + a.familyBy });
  }
  if (a.family === "active" && b.family === "pending" && a.familyBy) {
    const other = a.familyBy === a.from ? a.to : a.from, o = await userDoc(other);
    await activity(a.familyBy, `famok_${other}`, { type: "familyApproved", from: other, fromHandle: handleOf(o), fromName: nameOf(o) });
    await queue(a.familyBy, "requests", { type: "familyApproved", from: other, fromHandle: handleOf(o), fromName: nameOf(o) });
  }
  if (b.family === "active" && a.family !== "active") await FAM.over(a.from, a.to); // someone left Crew Family
});

// Taken out of the crew, or blocked: that ends Crew Family too. (Deleting an account doesn't: their family keeps the copies.)
exports.onCrewRequestGone = onDocumentDeleted({ document: "friendRequests/{id}", database: DB_ID, timeoutSeconds: 300 }, async event => {
  const b = event.data.data(); if (b.status === "accepted" && b.family === "active" && !b.accountGone) await FAM.over(b.from, b.to);
});
/* ---------- profile saved: the public card, and new privacy settings applied to what crew can read ---------- */
exports.onUserWrite = onDocumentWritten({ document: "users/{uid}", database: DB_ID, timeoutSeconds: 120 }, async event => {
  const uid = event.params.uid, b = event.data.before.exists ? event.data.before.data() : null, a = event.data.after.exists ? event.data.after.data() : null;
  if (!a) { await CC.saveCard(uid, null); await CC.saveCrewCard(uid); return; }
  // Each step on its own: one that fails is logged and the others still run.
  const step = async (what, f) => { try { await f(); } catch (e) { logger.error(`profile saved, ${what}: ${uid}`, e); } };
  await step("crew card", () => CC.saveCrewCard(uid)); // first: it carries their privacy choices to the crew's phones
  if (Array.isArray(a.blocked)) await step("blocks", () => CC.moveBlocks(uid, a));
  await step("card", () => CC.saveCard(uid, a));
  if (b && PV.wearLevels(b.settings) !== PV.wearLevels(a.settings)) await step("patches", () => CC.saveWear(uid));
  // Something stopped being public: take it off the public copies now, even if their app is closed, and before the long rebuild.
  // Goes by the settings as they are at this moment, in case they've changed them back.
  if (b && PV.lessPublic(b.settings, a.settings)) await step("public copies", async () => { const now = await userDoc(uid); if (now) await CC.cleanPublic(uid, now); });
  if (b && PV.levels(b.settings) !== PV.levels(a.settings)) await step("crew copies", () => CC.rebuild(uid, a));
});
// Pinned shows and worn patches picked in the app: the trimmed copies other people see. (Ticket notes live in private/ too: not ours.)
exports.onWearWrite = onDocumentWritten({ document: "users/{uid}/private/{id}", database: DB_ID }, async event => { if (event.params.id === "wear") await CC.saveWear(event.params.uid); });
/* ---------- shows: tags and crew activity (both queued for the daily digest) ---------- */
exports.onShowWrite = onDocumentWritten({ document: "users/{uid}/shows/{showId}", database: DB_ID, secrets: [MERCHBABES_SYNC_SECRET] }, async event => {
  const { uid, showId } = event.params;
  const before = event.data.before.exists ? event.data.before.data() : null;
  const after = event.data.after.exists ? event.data.after.data() : null;
  // MerchBabes link: upcoming show listings stay in step (only for people who linked their accounts).
  try { await MB.onShow(db, { uid, showId, before, after, secret: MERCHBABES_SYNC_SECRET.value(), today: L.todayET() }); } catch (e) { logger.error("merchbabes sync", e); }
  try { await updateShowIndex(uid, showId, after); } catch (e) { logger.error("show index", e); }
  const owner = await userDoc(uid); if (!owner) return;
  try { await CC.onShow(uid, showId, owner); } catch (e) { logger.error("crew copy", e); }
  try { if (await CC.isPinned(uid, showId)) await CC.saveWear(uid); } catch (e) { logger.error("pinned shows", e); }
  if (!after) return;
  if (before && before.linkId !== after.linkId) { try { await FAM.heal(uid, showId, before, after); } catch (e) { logger.error("crew family link", e); } }
  if (!before && after.addedBy && after.addedBy !== uid && await FAM.duplicate(uid, showId, after, { settle: FAM_SETTLE.ms })) return;
  const today = L.todayET();
  const show = L.showSummary(after, showId);

  // Tags: queue for anyone newly tagged (if they allow tags from this person).
  const was = new Set((before && before.taggedUids) || []);
  // A show added by accepting someone's tag keeps them tagged (so it reads "went together" on both sides), but that
  // isn't a new tag: don't send it back to the person who tagged, or to anyone their show already tagged.
  const cf = after.copiedFrom && after.copiedFrom.uid ? after.copiedFrom : null;
  let srcTagged = null;
  if (cf && (after.taggedUids || []).length) { try { const o = await db.doc(`users/${cf.uid}/shows/${cf.id}`).get(); srcTagged = new Set((o.exists && o.data().taggedUids) || []); } catch (_) { srcTagged = new Set(); } }
  for (const t of (after.taggedUids || [])) {
    if (t === uid || was.has(t)) continue;
    // They tagged you on this night first: this tag is your yes, not a new request. Tell them it's confirmed.
    const theirs = await taggedMeOn(t, uid, after);
    if (theirs) { await tagConfirmed(t, theirs, uid, owner, show); continue; }
    if (cf && (t === cf.uid || (srcTagged && srcTagged.has(t)))) continue;
    const rel = await relation(uid, t); if (!rel.friends) continue;
    const tagged = await userDoc(t); if (!L.canSee(L.prefs(tagged), "tagMe", rel.family)) continue;
    // A typed name linked across many shows at once: one alert for all of them, sent by the "lead" show.
    const bulk = after.tagBulk && after.tagBulk.uid === t && Number(after.tagBulk.n) > 1 && (!before || !before.tagBulk || before.tagBulk.at !== after.tagBulk.at) ? after.tagBulk : null;
    if (bulk) { if (!bulk.lead) continue; const n = Math.min(5000, Math.round(Number(bulk.n)));
      await activity(t, `tagmany_${uid}`, { type: "taggedMany", from: uid, owner: uid, fromHandle: handleOf(owner), fromName: nameOf(owner), show, n });
      await queue(t, "tags", { type: "tagged", from: uid, fromHandle: handleOf(owner), show, n });
      await pushTo(t, "tags", { title: `@${handleOf(owner)} tagged you on ${n} shows`, body: "They linked your name in their log. Check the ones you were at.", url: "./?go=tags", tag: "tagmany-" + uid }, tagged); continue; }
    await activity(t, `tag_${uid}_${showId}`, { type: "tagged", from: uid, owner: uid, fromHandle: handleOf(owner), fromName: nameOf(owner), show });
    await queue(t, "tags", { type: "tagged", from: uid, fromHandle: handleOf(owner), show });
    await pushTo(t, "tags", { title: `@${handleOf(owner)} tagged you`, body: `${L.showLine(show)} · ${L.placeLine(show)}. ${(show.date || "") > L.todayET(new Date()) ? "Are you going?" : "Were you there?"}`, url: "./?go=tags", tag: "tag-" + showId }, tagged);
  }
  // Photo/video tags: a phone alert for anyone newly tagged in this show's photos (they confirm in the app).
  const ppl = x => new Set(((x && x.photos) || []).flatMap(m => (m && Array.isArray(m.people) ? m.people : []).map(p => p && p.uid)).filter(Boolean));
  const hadP = ppl(before);
  for (const t of ppl(after)) {
    if (t === uid || hadP.has(t)) continue;
    const rel = await relation(uid, t); if (!rel.friends) continue;
    const tu = await userDoc(t); if (!tu || !L.canSee(L.prefs(tu), "tagMe", rel.family)) continue;
    await activity(t, `ptag_${uid}_${showId}`, { type: "photoTag", from: uid, owner: uid, fromHandle: handleOf(owner), fromName: nameOf(owner), show });
    await pushTo(t, "tags", { title: `@${handleOf(owner)} tagged you in a photo`, body: `${L.showLine(show)} · ${L.placeLine(show)}. Add it to your log of the show?`, url: "./?go=tags", tag: "ptag-" + showId }, tu);
  }


  // Spare tickets offered to the crew, and shows someone marked cancelled themselves.
  try { await N.onExtra(uid, showId, before, after, owner); } catch (e) { logger.error("extra tickets", e); }
  try { await N.onMarkedOff(uid, showId, before, after, owner); } catch (e) { logger.error("marked cancelled", e); }

  // Tour poster added or replaced: offer it to crew members who logged the same tour without one.
  const purl = x => (x && x.poster && (x.poster.url || x.poster)) || "";
  if (purl(after) && purl(after) !== purl(before)) { try { await posterOffers(uid, showId, after, owner); } catch (e) { logger.error("poster offers", e); } }

  // New shows only (not edits). Skip copies made by Crew Family syncing or by accepting a tag.
  if (before || after.addedBy || after.copiedFrom) return;
  const ownerSet = owner.settings || {};
  const batch = db.batch(); let n = 0;
  for (const f of await friendsOf(uid)) {
    if (f.family) continue; // linked logs already get the show itself
    const fUser = await userDoc(f.uid);
    if (L.prefs(fUser).emailDigest === "off") continue; // nothing piles up for people who turned the digest off
    if (L.isUpcoming(show.date, today) && !L.canSee(ownerSet, "upcoming", false)) continue;
    const theirs = await db.collection(`users/${f.uid}/shows`).where("date", "==", show.date).get();
    const match = theirs.docs.find(d => L.sameShow(after, d.data()));
    const inbox = db.collection(`users/${f.uid}/inbox`).doc();
    if (match) {
      batch.set(inbox, { type: "together", from: uid, fromHandle: handleOf(owner), show, sent: false, at: FieldValue.serverTimestamp() });
      // ...and tell the person who just added it, if the friend's settings let them see it.
      const friend = fUser;
      if (L.prefs(owner).emailDigest !== "off" && (!L.isUpcoming(show.date, today) || L.canSee((friend && friend.settings) || {}, "upcoming", false)))
        batch.set(db.collection(`users/${uid}/inbox`).doc(), { type: "together", from: f.uid, fromHandle: handleOf(friend), show, sent: false, at: FieldValue.serverTimestamp() });
    } else {
      batch.set(inbox, { type: "added", from: uid, fromHandle: handleOf(owner), show, sent: false, at: FieldValue.serverTimestamp() });
    }
    n++;
  }
  if (n) await batch.commit();
});

/* ---------- digest + reminders ---------- */
// hourly: run every hour and only handle people for whom it's 6 PM locally (their Settings time zone).
async function runDigest(now = new Date(), { hourly = false } = {}){
  const users = await db.collection("users").get();
  let sent = 0;
  for (const u of users.docs) {
    const lp = L.localParts((u.data().settings || {}).tz, now);
    if (hourly && lp.hour !== 18) continue;
    const today = lp.date, sunday = lp.dow === 0;
    const p = L.prefs(u.data());
    const digestDue = p.emailDigest === "daily" || (p.emailDigest === "weekly" && sunday);
    if (p.emailDigest === "off") { // turned off: throw away anything queued so it can't arrive later as a backlog
      const old = await db.collection(`users/${u.id}/inbox`).limit(400).get();
      if (old.docs.length) { const b = db.batch(); old.docs.forEach(d => b.delete(d.ref)); await b.commit(); }
    }
    const inbox = digestDue ? await db.collection(`users/${u.id}/inbox`).where("sent", "==", false).limit(200).get() : { docs: [] };
    // Skip shows that were deleted since, and anything listed twice.
    const items = [], seen = new Set();
    for (const d of inbox.docs) {
      const it = d.data(), key = `${it.type}|${it.from}|${(it.show && it.show.id) || it.chat || ""}`;
      if (seen.has(key)) continue; seen.add(key);
      if (it.show && it.show.id) { const sd = await db.doc(`users/${it.owner || it.from}/shows/${it.show.id}`).get(); if (!sd.exists) continue;
        if (it.type === "extra" && !(Number((sd.data().extra || {}).n) > 0)) continue; } // already taken
      items.push(it);
    }
    items.splice(0, items.length, ...await N.unreadChats(u.id, items));
    // The morning after: last night's shows still waiting on a rating.
    const after = p.emailReminders !== "off" ? (await N.lastNight(u.id, L.addDays(today, -1))).filter(x => x.rate) : [];
    const reminders = [];
    const md = await db.doc(`mail/${u.id}`).get(), recapToday = md.exists && (md.data() || {}).recapDay === today;
    // Reminders go out when a show is 7 days or 1 day away; that email then lists EVERY show
    // logged for the next 7 days, so nothing in the week is missed (and no daily repeats).
    if (p.emailReminders !== "off" && !recapToday) {
      const s = await db.collection(`users/${u.id}/shows`).where("date", ">=", L.addDays(today, 1)).where("date", "<=", L.addDays(today, 7)).get();
      const week = s.docs.filter(d => !d.data().cancelled).map(d => ({ days: L.daysBetween(today, d.data().date), show: L.showSummary(d.data(), d.id) })).sort((a, b) => a.days - b.days || a.show.date.localeCompare(b.show.date));
      if (week.some(r => r.days === 1 || r.days === 7)) reminders.push(...week);
    }
    // "Interested" tours going on sale today or tomorrow (once each).
    const onsale = [], md0 = md.exists ? (md.data() || {}) : {}, saleSent = md0.saleSent || {};
    for (const it of (Array.isArray(u.data().interested) ? u.data().interested : [])) {
      if (!it || !it.o || saleSent[it.k]) continue;
      const od = L.localParts((u.data().settings || {}).tz, new Date(it.o));
      const when = od.date === today ? "today" : od.date === L.addDays(today, 1) ? "tomorrow" : "";
      if (!when || Date.parse(it.o) < now.getTime()) continue;
      onsale.push({ k: it.k, name: it.n, url: it.u || "", when, time: `${(od.hour % 12) || 12}${od.hour < 12 ? " AM" : " PM"}` });
    }
    // 🤘s ride along with a digest that's going out anyway; on their own they wait (up to a week).
    if (items.length && items.every(x => x.type === "like") && !reminders.length && !onsale.length && !after.length) {
      const old = inbox.docs.filter(d => { const t = d.data().at; return t && t.toMillis && now.getTime() - t.toMillis() > 7 * 864e5; });
      if (old.length) { const b = db.batch(); old.forEach(d => b.delete(d.ref)); await b.commit(); }
      continue;
    }
    if (!items.length && !reminders.length && !onsale.length && !after.length) { // nothing new: no email, just tidy the queue
      if (inbox.docs.length) { const b = db.batch(); inbox.docs.forEach(d => b.delete(d.ref)); await b.commit(); }
      continue;
    }
    const dg = L.buildDigest({ items, reminders, today, onsale, after });
    const ok = await send(u.id, "digest", { subject: dg.subject, title: items.length ? (p.emailDigest === "weekly" ? "Your crew this week" : "Your crew today") : after.length && !reminders.length ? "How was last night?" : "Show reminder",
      intro: L.esc(dg.summary), body: dg.body, button: { label: "Open Pit Log", url: L.SITE } });
    if (ok && inbox.docs.length) { const b = db.batch(); inbox.docs.forEach(d => b.delete(d.ref)); await b.commit(); }
    if (ok && onsale.length) await db.doc(`mail/${u.id}`).set({ saleSent: Object.fromEntries(onsale.map(o => [o.k, today])) }, { merge: true });
    if (ok) sent++;
    await new Promise(r => setTimeout(r, 600)); // stay under the email service's rate limit
  }
  logger.info(`digest sent to ${sent} people`);
}
/* ---------- weekly recap (Sunday 10 AM Eastern) ---------- */
async function runRecap(now = new Date(), { hourly = false } = {}){
  const users = await db.collection("users").get();
  let sent = 0, recent = null;
  for (const u of users.docs) {
    const lp = L.localParts((u.data().settings || {}).tz, now);
    if (hourly && !(lp.dow === 0 && lp.hour === 10)) continue; // Sunday 10 AM their time
    const today = lp.date, horizon = L.addDays(today, 90), crewHorizon = L.addDays(today, 60), weekAgo = L.addDays(today, -7);
    if (!recent) { const recentDoc = await db.doc("catalogMeta/recent").get(); recent = []; try { recent = JSON.parse((recentDoc.exists && recentDoc.data().data) || "[]"); } catch (_) {} }
    const p = L.prefs(u.data()); if (p.emailWeekly === "off") continue;
    const uid = u.id;
    // open requests: crew requests to me + Crew Family invites from someone else
    const [reqs, famA, famB] = await Promise.all([
      db.collection("friendRequests").where("to", "==", uid).where("status", "==", "pending").get(),
      db.collection("friendRequests").where("from", "==", uid).where("family", "==", "pending").get(),
      db.collection("friendRequests").where("to", "==", uid).where("family", "==", "pending").get()]);
    const requests = reqs.docs.length + [...famA.docs, ...famB.docs].filter(d => d.data().familyBy && d.data().familyBy !== uid).length;
    const allMine = (await db.collection(`users/${uid}/shows`).get()).docs.map(d => ({ id: d.id, ...d.data() }));
    const mine = allMine.filter(s => s.date && !s.cancelled && s.date >= today && s.date <= horizon).sort((a, b) => a.date.localeCompare(b.date));
    // Just announced (this week) for bands this person has logged, minus shows they already have.
    // ...and for bands on their bucket list (bands they want to see), which come first.
    const myBands = new Set(allMine.flatMap(s => s.date >= today ? L.lineup(s) : L.counted(s)).map(C.normBand).filter(Boolean));
    const onMyTour = TD.tourFilter(allMine, today); // other dates of tours they already have a date for
    const bucket = new Set((Array.isArray(u.data().bucket) ? u.data().bucket : []).map(C.normBand).filter(Boolean));
    // ...and bands they follow by hand (tour alerts without the bucket list), which come next.
    const folOff = new Set(Array.isArray(u.data().followOff) ? u.data().followOff : []);
    const follow = new Set((Array.isArray(u.data().follow) ? u.data().follow : []).map(C.normBand).filter(k => k && !folOff.has(k) && !bucket.has(k)));
    // Only shows in reach: the person's area (their state, plus neighbors when they'll travel 40+ miles), or the
    // original region when they haven't set one. Every state is in the catalog now.
    const home = await db.doc(`users/${uid}/prefs/home`).get().then(d => d.exists ? d.data() : null).catch(() => null);
    const inReach = TD.reachFor(home);
    const announced = recent.filter(r => inReach(r.y, r.a, r.n) && r.f >= weekAgo && r.d >= today && r.l.some(b => myBands.has(C.normBand(b)) || bucket.has(C.normBand(b)) || follow.has(C.normBand(b))))
      .filter(r => !allMine.some(s => L.sameShow(s, { date: r.d, lineup: r.l, venue: r.v })) && !onMyTour(r.l, !!r.c, r.t))
      .map(r => ({ r, bk: r.l.some(b => bucket.has(C.normBand(b))), fl: r.l.some(b => follow.has(C.normBand(b))) })).sort((a, b) => (b.bk - a.bk) || (b.fl - a.fl) || a.r.d.localeCompare(b.r.d))
      .slice(0, 8).map(({ r, bk, fl }) => ({ ...L.showSummary({ date: r.d, lineup: r.l, coHead: !!r.c, venue: r.v, city: r.y }), url: r.u, note: bk ? "On your bucket list" : fl ? "You follow them" : "" }));
    // Bucket list bands with dates already on sale (announced before this week, or before the catalog started).
    const onSale = [];
    if (bucket.size) {
      const keys = [...bucket];
      for (let i = 0; i < keys.length; i += 30) {
        const snap = await db.collection("catalog").where("bandKeys", "array-contains-any", keys.slice(i, i + 30)).limit(200).get();
        for (const d of snap.docs) { const c = d.data(); if (c.date >= today && c.date <= L.addDays(today, 180) && c.status !== "cancelled" && inReach(c.city, c.lat, c.lng)) onSale.push(c); }
      }
    }
    const shownNow = new Set(announced.map(a => a.date + "|" + a.venue));
    const bucketOnSale = onSale.filter(c => !shownNow.has(c.date + "|" + c.venue) && !allMine.some(s => L.sameShow(s, c)) && !onMyTour(L.lineup(c), c.coHead, c.tour))
      .sort((a, b) => a.date.localeCompare(b.date)).filter((c, i, arr) => arr.findIndex(x => x.date === c.date && x.venue === c.venue) === i)
      .slice(0, 6).map(c => ({ ...L.showSummary(c), url: c.url || "" }));
    const upcoming = mine.map(s => ({ raw: s, show: L.showSummary(s, s.id), crew: [] }));
    const crewUpcoming = [];
    for (const f of await friendsOf(uid)) {
      const fu = await userDoc(f.uid); if (!fu) continue;
      if (!L.canSee(fu.settings || {}, "upcoming", f.family)) continue; // they keep upcoming shows private from you
      const theirs = (await db.collection(`users/${f.uid}/shows`).get()).docs.map(d => d.data()).filter(s => s.date && !s.cancelled && s.date >= today && s.date <= crewHorizon);
      const other = [];
      for (const s of theirs) {
        const m = upcoming.find(x => L.sameShow(x.raw, s));
        if (m) { if (!m.crew.includes(handleOf(fu))) m.crew.push(handleOf(fu)); } else if (!f.family) other.push(L.showSummary(s));
      }
      if (other.length) crewUpcoming.push({ handle: handleOf(fu), shows: other.sort((a, b) => a.date.localeCompare(b.date)) });
    }
    const inbox = p.emailDigest === "off" ? { docs: [] } : await db.collection(`users/${uid}/inbox`).where("sent", "==", false).limit(200).get();
    const items = [];
    for (const d of inbox.docs) { const it = d.data(); if (it.show && it.show.id && !(await db.doc(`users/${it.owner || it.from}/shows/${it.show.id}`).get()).exists) continue; items.push(it); }
    items.splice(0, items.length, ...await N.unreadChats(uid, items));
    const rc = L.buildRecap({ requests, upcoming, crewUpcoming, items, announced, bucketOnSale, today });
    if (rc.empty) continue; // nothing at all to say: no email
    const ok = await send(uid, "weekly", { subject: rc.subject, title: "Your week on Pit Log", intro: L.esc(rc.summary), body: rc.body, button: { label: "Open Pit Log", url: L.SITE } });
    if (ok) {
      sent++;
      if (inbox.docs.length) { const b = db.batch(); inbox.docs.forEach(d => b.delete(d.ref)); await b.commit(); }
      await db.doc(`mail/${uid}`).set({ recapDay: today }, { merge: true }); // tonight's digest won't repeat today's reminders
    }
    await new Promise(r => setTimeout(r, 600));
  }
  logger.info(`weekly recap sent to ${sent} people`);
}
/* ---------- show catalog (from Ticketmaster), state by state ----------
   Every US state (and DC) is refreshed once a day (runDatePass below checks some of them again). A run handles states one at a time until its time budget is
   used, so the hourly job spreads the ~50 states across the early morning instead of needing one long run.
   Each state keeps its own index (catalogIdx/<ST>) of what's stored, its own Discover docs
   (catalogMonths/<month>_<ST>), and its share of "just announced" (catalogMeta/recent). Someone setting their
   area in a state that wasn't refreshed today gets that state fetched right away (account action "areaFetch"). */
const idxOf = d => { try { return JSON.parse((d.exists && d.data().data) || "{}"); } catch (_) { return {}; } };
async function catalogMigrate(){
  // One-time: split the old single index (catalogMeta/index) into per-state ones, using each show's city.
  const flag = await db.doc("catalogMeta/split").get(); if (flag.exists) return;
  const legacy = idxOf(await db.doc("catalogMeta/index").get()), per = {};
  if (Object.keys(legacy).length) { const all = await db.collection("catalog").get();
    for (const d of all.docs) { const e = legacy[d.id]; if (!e) continue; const st = C.stateOf(d.data().city) || "XX"; (per[st] = per[st] || {})[d.id] = e; } }
  for (const [st, ix] of Object.entries(per)) await db.doc(`catalogIdx/${st}`).set({ data: JSON.stringify(ix), count: Object.keys(ix).length, updated: L.todayET() });
  await db.doc("catalogMeta/split").set({ at: Date.now(), states: Object.keys(per).length });
}
async function catalogState(key, st, { today, fetchImpl, pause }){
  const ixRef = db.doc(`catalogIdx/${st}`), index = idxOf(await ixRef.get());
  const { shows: raw, calls, failed } = await C.fetchAll({ apiKey: key, today, states: [st], fetchImpl, pause, log: m => logger.warn(m) });
  const shows = raw.filter(x => (C.stateOf(x.city) || st) === st);
  // If Ticketmaster hiccups and returns nothing, don't treat that as "every show was cancelled".
  // A month that failed to load would look like every show in it was dropped, then "announced" again on the next try.
  if (failed) { logger.warn(`show catalog ${st}: ${failed} page(s) failed; left alone, trying again next hour`); return { st, calls, aborted: true }; }
  if (!shows.length && Object.keys(index).length) { logger.error(`show catalog ${st}: 0 shows from ${calls} calls; left alone`); return { st, calls, aborted: true }; }
  const recDoc = await db.doc("catalogMeta/recent").get(); let recent = []; try { recent = JSON.parse((recDoc.exists && recDoc.data().data) || "[]"); } catch (_) {}
  const mine = recent.filter(r => (C.stateOf(r.y) || "PA") === st), others = recent.filter(r => (C.stateOf(r.y) || "PA") !== st);
  const p = C.plan({ shows, index, recent: mine, today });
  const ops = [...p.writes.map(w => ({ ref: db.doc(`catalog/${w.id}`), data: (({ isNew, isAdd, key: _k, ...rest }) => ({ ...rest, updatedAt: today }))(w) })),
               ...p.deletes.map(id => ({ ref: db.doc(`catalog/${id}`), del: true }))];
  for (let i = 0; i < ops.length; i += 400) { const b = db.batch(); for (const o of ops.slice(i, i + 400)) o.del ? b.delete(o.ref) : b.set(o.ref, o.data); await b.commit(); }
  await ixRef.set({ data: JSON.stringify(p.nextIndex), count: Object.keys(p.nextIndex).length, updated: today });
  // Discover docs for this state, and the months list (which months have shows in which states).
  const shards = C.stateShards(shows, p.nextIndex, today), mine2 = Object.fromEntries(Object.entries(shards).filter(([k]) => k.endsWith("_" + st)));
  const mRef = db.doc("catalogMeta/months"), md = await mRef.get(), M = md.exists ? md.data() : {};
  const list = new Map(((M.list || []).filter(x => x.m >= today.slice(0, 7))).map(x => [x.m, { m: x.m, st: { ...(x.st || {}) } }]));
  const before = [...list.values()].filter(x => x.st[st]).map(x => `${x.m}_${st}`);
  for (const x of list.values()) delete x.st[st];
  for (const [k, rows] of Object.entries(mine2)) { const m = k.split("_")[0]; const e = list.get(m) || { m, st: {} }; e.st[st] = rows.length; list.set(m, e); }
  const ids = Object.keys(mine2);
  for (let i = 0; i < ids.length; i += 400) { const b = db.batch(); for (const id of ids.slice(i, i + 400)) b.set(db.doc(`catalogMonths/${id}`), { data: JSON.stringify(mine2[id]), count: mine2[id].length, updated: today }); await b.commit(); }
  const mb = db.batch();
  for (const id of before) if (!mine2[id]) mb.delete(db.doc(`catalogMonths/${id}`));
  const months = [...list.values()].filter(x => Object.keys(x.st).length).sort((a, b) => a.m.localeCompare(b.m)).map(x => ({ m: x.m, n: Object.values(x.st).reduce((a, n) => a + n, 0), st: x.st }));
  mb.set(mRef, { list: months, states: [...new Set(months.flatMap(x => Object.keys(x.st)))].sort(), runs: { ...(M.runs || {}), [st]: today }, updated: today });
  mb.set(db.doc("catalogMeta/recent"), { data: JSON.stringify([...others, ...p.nextRecent].sort((a, b) => b.f.localeCompare(a.f) || a.d.localeCompare(b.d)).slice(0, 4000)), count: others.length + p.nextRecent.length, updated: today });
  await mb.commit();
  return { st, calls, added: p.added, announced: p.announced, updated: p.writes.length - p.added, removed: p.deletes.length, total: Object.keys(p.nextIndex).length, backfill: p.backfill };
}
async function runCatalog({ apiKey, now = new Date(), fetchImpl, pause, states, budgetMs = 420000 } = {}){
  const key = apiKey !== undefined ? apiKey : TICKETMASTER_API_KEY.value();
  if (!key || key === "none") { logger.info("show catalog: no Ticketmaster key yet, skipping"); return { skipped: true }; }
  const today = L.todayET(now), t0 = Date.now();
  // One run at a time (the hourly job and an on-demand area fetch could overlap).
  const lock = db.doc("catalogMeta/lock"), lk = await lock.get();
  if (lk.exists && (lk.data().until || 0) > Date.now()) return { busy: true };
  await lock.set({ until: Date.now() + budgetMs + 120000 });
  try {
    await catalogMigrate();
    let todo = states;
    if (!todo) {
      let homes = []; try { const hs = await db.collectionGroup("prefs").get(); homes = hs.docs.filter(d => d.id === "home").map(d => d.data()); } catch (e) { logger.warn("homes", e.message); }
      const md = await db.doc("catalogMeta/months").get(), runs = (md.exists && md.data().runs) || {};
      todo = C.statesFor(homes).filter(st => runs[st] !== today);
    }
    const out = { added: 0, announced: 0, updated: 0, removed: 0, total: 0, calls: 0, states: [], aborted: 0 };
    for (const st of todo) {
      if (Date.now() - t0 > budgetMs) break;
      const r = await catalogState(key, st, { today, fetchImpl, pause });
      out.calls += r.calls; out.states.push(st);
      if (r.aborted) { out.aborted++; continue; }
      for (const k of ["added", "announced", "updated", "removed", "total"]) out[k] += r[k] || 0;
    }
    const cd = await db.doc("catalogMeta/calls").get(), c0 = cd.exists && cd.data().day === today ? cd.data().n || 0 : 0;
    await db.doc("catalogMeta/calls").set({ day: today, n: c0 + out.calls }); // Ticketmaster allows 5,000 a day
    logger.info(`show catalog: ${out.states.length} state(s) (${out.states.join(" ")}), ${out.calls} calls; ${out.added} added, ${out.updated} updated, ${out.removed} removed`);
    if (out.states.length && out.aborted === out.states.length) return { aborted: true };
    return out;
  } finally { await lock.set({ until: 0 }); }
}
/* Every state is loaded once overnight. During the day (every two hours, 10 AM to 8 PM Eastern, when tours get
   announced) the states people with right-away alerts can get to are checked again, then the alerts go out.
   Stops for the day at 3,500 Ticketmaster calls, leaving room under the 5,000 limit. */
async function runDatePass({ now = new Date(), budgetMs = 240000, ...opt } = {}){
  const today = L.todayET(now), cd = await db.doc("catalogMeta/calls").get(), used = cd.exists && cd.data().day === today ? cd.data().n || 0 : 0;
  if (used >= 3500) { logger.warn(`tour date check skipped: ${used} Ticketmaster calls today`); return { skipped: true, used }; }
  const states = await DATES.states(), r = states.length ? await runCatalog({ ...opt, now, states, budgetMs }) : { states: [] };
  return { ...r, sent: await DATES.run(now) };
}
module.exports.runDatePass = runDatePass;
// Hourly: each run picks up the states not refreshed yet today (most days they are all done by about 4 AM ET; later runs just catch any that failed).
exports.refreshCatalog = onSchedule({ schedule: "17 * * * *", timeZone: "America/New_York", secrets: [TICKETMASTER_API_KEY, RESEND_API_KEY], timeoutSeconds: 540, memory: "512MiB" }, async () => { const t0 = Date.now(); await runCatalog();
  const h = L.localParts("America/New_York").hour;
  if (h >= 10 && h <= 20 && h % 2 === 0) try { await runDatePass({ budgetMs: Math.max(30000, Math.min(240000, 400000 - (Date.now() - t0))) }); } catch (e) { logger.error("tour date check", e.message); }
  if (h >= 10 && h <= 21) try { await N.runCancelled(); } catch (e) { logger.error("cancelled shows", e); } }); // found overnight, announced from 10 AM ET
// Someone set their area: if that state hasn't been refreshed today, fetch it now (about 10–30 seconds).
async function areaFetch(stIn){
  const st = String(stIn || "").toUpperCase(); if (!C.ALL_STATES.includes(st)) return { error: "unknown state" };
  const md = await db.doc("catalogMeta/months").get(), runs = (md.exists && md.data().runs) || {};
  if (runs[st] === L.todayET()) return { ready: true };
  const r = await runCatalog({ states: [st], budgetMs: 80000 });
  return r.busy ? { queued: true } : r.skipped ? { queued: true } : { fetched: true, shows: r.total || 0 };
}
module.exports.areaFetch = areaFetch;
module.exports.runCatalog = runCatalog;

exports.weeklyRecap = onSchedule({ schedule: "2 * * * *", timeZone: "UTC", secrets: [RESEND_API_KEY], timeoutSeconds: 540 }, () => runRecap(new Date(), { hourly: true }));
module.exports.runRecap = runRecap;

exports.dailyDigest = onSchedule({ schedule: "5 * * * *", timeZone: "UTC", secrets: [RESEND_API_KEY], timeoutSeconds: 540 }, () => runDigest(new Date(), { hourly: true }));

/* ---------- one-tap unsubscribe (thepitlog.com/u redirects here) ---------- */
/* ---------- account emails: confirm your email + welcome ----------
   Transactional, so notification settings don't apply. Sent once each (resends are rate-limited). */
async function sendAccount(uid, to, { subject, title, intro, body, button }){
  const footer = `You're getting this because this email address was used to sign up for Pit Log. If that wasn't you, you can ignore it.<br>Questions? Just reply, or email <a href="mailto:support@thepitlog.com" style="color:#a2958d">support@thepitlog.com</a>`;
  const html = L.layout({ title, intro, body, button, footer });
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${RESEND_API_KEY.value()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [to], reply_to: "support@thepitlog.com", subject, html }) });
  if (!res.ok) { logger.error("resend failed", res.status, await res.text()); return false; }
  return true;
}
// Our own link (thepitlog.com/?mode=verifyEmail&oobCode=…) so confirming happens on Pit Log's page,
// not Firebase's plain one. The app applies the code itself.
async function verifyLink(email){
  const link = await getAuth().generateEmailVerificationLink(email, { url: `${L.SITE}/?verified=1` });
  const code = new URL(link).searchParams.get("oobCode");
  return `${L.SITE}/?mode=verifyEmail&oobCode=${encodeURIComponent(code)}`;
}
async function sendVerify(uid, au, profile){
  if (!(await cooldownOk(uid, "verify", 3))) return "wait";
  const link = await verifyLink(au.email);
  const name = (profile && profile.name || au.displayName || "").split(" ")[0];
  return (await sendAccount(uid, au.email, L.verifyEmail({ name, link }))) ? "sent" : "failed";
}
async function sendWelcome(uid, au, profile){
  const ref = db.doc(`mail/${uid}`), m = await ref.get();
  if (m.exists && m.data().welcomedAt) return "already";
  await ref.set({ welcomedAt: FieldValue.serverTimestamp() }, { merge: true }); // claim first, so two calls can't both send
  const ok = await sendAccount(uid, au.email, L.welcomeEmail({ name: (profile && profile.name || au.displayName || "").split(" ")[0], handle: profile && profile.handle }));
  if (ok) await db.doc(`users/${uid}`).set({ welcomed: true }, { merge: true });
  else await ref.set({ welcomedAt: null }, { merge: true });
  return ok ? "sent" : "failed";
}
// New profile (right after someone claims their username): Google accounts are already confirmed and get
// the welcome; email-and-password accounts get the "confirm your email" message first.
exports.onUserCreated = onDocumentCreated({ document: "users/{uid}", database: DB_ID, secrets: [RESEND_API_KEY] }, async event => {
  const uid = event.params.uid, profile = event.data && event.data.data();
  let au; try { au = await getAuth().getUser(uid); } catch (_) { return; }
  if (!au.email) return;
  if (au.emailVerified) await sendWelcome(uid, au, profile);
  else { await db.doc(`mail/${uid}`).set({ needsVerify: true }, { merge: true }); await sendVerify(uid, au, profile); }
});
// Called by the app (signed in): { action: "resend" } re-sends the confirm link; { action: "welcome" }
// sends the welcome once the email is confirmed.
// Spotify artist page per band, cached in artistLinks/{key} (re-checked after 30 days, misses after 7).
async function artistLinks(bands, opts){
  const out = {};
  for (const b of bands) {
    const key = A.norm(b); if (!key) continue;
    const ref = db.doc(`artistLinks/${key}`), c = await ref.get();
    const age = c.exists ? Date.now() - (c.data().at || 0) : Infinity;
    if (c.exists && age < (c.data().spotify ? 30 : 7) * 864e5) { out[b] = c.data().spotify || ""; continue; }
    try { const r = await A.lookup(b, opts); out[b] = r.spotify; await ref.set({ name: b, spotify: r.spotify, mbid: r.mbid, at: Date.now() }); }
    catch (e) { logger.warn("artist lookup", b, e.message); out[b] = ""; }
  }
  return out;
}
module.exports.artistLinks = artistLinks;
// Deletes everything a person owns: their shows, photos, public copies, username, crew links and login.
async function deleteAccount(uid){
  const wipe = async q => { for (;;) { const snap = await q.limit(400).get(); if (!snap.docs.length) return; const b = db.batch(); snap.docs.forEach(d => b.delete(d.ref)); await b.commit(); if (snap.docs.length < 400) return; } };
  await db.doc(`users/${uid}/private/wear`).delete().catch(() => {}); // first, so deleting their shows can't write new copies of it
  await wipe(db.collection(`users/${uid}/shows`));
  await wipe(db.collection(`users/${uid}/inbox`));
  await wipe(db.collection(`users/${uid}/activity`));
  await wipe(db.collection(`users/${uid}/push`));
  await wipe(db.collection(`users/${uid}/private`));
  await wipe(db.collection(`users/${uid}/prefs`));
  await wipe(db.collection(`users/${uid}/lists`));
  for (const c of ["crewShows", "famShows", "crewTags", "blocks", "meta", "familyLeft"]) await wipe(db.collection(`users/${uid}/${c}`));
  await db.doc(`profiles/${uid}`).delete().catch(() => {});
  await db.doc(`pubRemoved/${uid}`).delete().catch(() => {});
  await N.dropPerson(uid).catch(e => logger.warn("chats", e.message));
  // Comments and 🤘s: theirs on other people's shows, and everyone's on theirs.
  for (const [group, root] of [["c", "showComments/"], ["u", "showLikes/"], ["u", "ticketAsks/"]]) {
    const all = (await db.collectionGroup(group).get()).docs.filter(d => d.ref.path.startsWith(root) && (d.ref.path.startsWith(`${root}${uid}__`) || (d.data() || {}).uid === uid));
    for (let i = 0; i < all.length; i += 400) { const b = db.batch(); all.slice(i, i + 400).forEach(d => b.delete(d.ref)); await b.commit(); }
  }
  await wipe(db.collection("publicShows").where("ownerUid", "==", uid));
  await wipe(db.collection("handles").where("uid", "==", uid));
  // Marked first: their Crew Family keeps the shows they shared, unlike when someone leaves (onCrewRequestGone).
  for (const side of ["from", "to"]) for (const d of (await db.collection("friendRequests").where(side, "==", uid).where("family", "==", "active").get()).docs) await d.ref.update({ accountGone: true });
  await wipe(db.collection("friendRequests").where("from", "==", uid));
  await wipe(db.collection("friendRequests").where("to", "==", uid));
  try { await getStorage().bucket(BUCKET).deleteFiles({ prefix: `users/${uid}/` }); } catch (e) { logger.warn("storage cleanup", e.message); }
  await db.doc(`mail/${uid}`).delete().catch(() => {});
  // Linked to MerchBabes: tell it to drop the link and the show history it got from here.
  if ((await db.doc(`mbLinks/${uid}`).get()).exists) await MB.push(MERCHBABES_SYNC_SECRET.value(), { op: "unlink", pitlog_uid: uid });
  await db.doc(`mbLinks/${uid}`).delete().catch(() => {});
  // Who's in? asks they made, their answers on other people's, and tour history requests.
  await wipe(db.collection("plans").where("by", "==", uid));
  for (const d of (await db.collection("plans").where("crew", "array-contains", uid).get()).docs) { const x = d.data(), answers = { ...(x.answers || {}) }; delete answers[uid]; await d.ref.update({ crew: (x.crew || []).filter(u => u !== uid), answers }); }
  for (const d of (await db.collection("tourRequests").where("uids", "array-contains", uid).get()).docs) await d.ref.update({ uids: (d.data().uids || []).filter(u => u !== uid) });
  await db.doc(`users/${uid}`).delete();
  await CC.saveCrewCard(uid).catch(e => logger.warn("crew card", e.message)); // in case their record was saved once more while this ran
  await getAuth().deleteUser(uid).catch(e => logger.warn("auth delete", e.message));
  logger.info(`deleted account ${uid}`);
}
// Past-show searches are cached for 3 days (setlist.fm allows ~2 requests a second and a daily cap).
async function cachedPast(key, body){
  const year = /^\d{4}$/.test(String(body.year || "")) ? String(body.year) : "all", page = Math.max(1, Math.min(50, Number(body.page) || 1));
  let mbid = /^[0-9a-f-]{36}$/.test(String(body.mbid || "")) ? body.mbid : "";
  let artist = String(body.artist || "").slice(0, 80);
  if (!mbid) {
    const k = "a_" + artist.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 60);
    const c = k.length > 2 ? await db.doc(`pastCache/${k}`).get() : null;
    if (c && c.exists && Date.now() - c.data().at < 30 * 864e5) { mbid = c.data().mbid; artist = c.data().name || artist; }
    else if (k.length > 2) { const a = await S.findArtist(key, artist); if (!a) return { artist, mbid: "", shows: [], more: false, total: 0 }; mbid = a.mbid; artist = a.name; await db.doc(`pastCache/${k}`).set({ mbid, name: a.name, at: Date.now() }); }
  }
  const venue = String(body.venue || "").trim().slice(0, 80), vkey = venue.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "").slice(0, 60);
  const ref = db.doc(vkey ? `pastCache/${mbid}_at_${vkey}` : `pastCache/${mbid}_${year}_${page}`), c = await ref.get();
  if (c.exists && Date.now() - c.data().at < 3 * 864e5) return JSON.parse(c.data().data);
  const out = vkey ? await S.pastAt(key, { artist, mbid, venue }) : await S.pastShows(key, { artist, mbid, year, page });
  await ref.set({ at: Date.now(), rule: TOUR_RULE, data: JSON.stringify(out) });
  return out;
}
exports.account = onRequest({ cors: ORIGINS, secrets: [RESEND_API_KEY, SETLISTFM_API_KEY, MERCHBABES_SYNC_SECRET, TICKETMASTER_API_KEY], timeoutSeconds: 120, memory: "512MiB" }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const m = String(req.headers.authorization || "").match(/^Bearer (.+)$/); if (!m) return res.status(401).json({ error: "sign in first" });
  let tok; try { tok = await getAuth().verifyIdToken(m[1]); } catch (_) { return res.status(401).json({ error: "sign in again" }); }
  const uid = tok.uid, au = await getAuth().getUser(uid), profile = await userDoc(uid);
  const action = (req.body && req.body.action) || "";
  if (au.disabled || (profile && profile.suspended)) return res.status(403).json({ error: "This account is suspended. Contact support@thepitlog.com." });
  await appCheckSeen(req, action);
  if (!au.email) return res.status(400).json({ error: "no email on this account" });
  if (action === "resend") {
    if (au.emailVerified) return res.json({ verified: true });
    const r = await sendVerify(uid, au, profile);
    return res.status(r === "failed" ? 502 : 200).json({ result: r });
  }
  // Live calendar link (private; a new link turns the old one off).
  if (action === "calFeed") { const ref = db.doc(`mail/${uid}`), cur = await ref.get(); let t = cur.exists && cur.data().calToken;
    if (!t || (req.body && req.body.reset)) { t = crypto.randomBytes(18).toString("base64url"); await ref.set({ calToken: t }, { merge: true }); }
    return res.json({ url: `${CAL_URL}?u=${encodeURIComponent(uid)}&t=${encodeURIComponent(t)}` }); }
  // Settings → Linked sites (MerchBabes). Linking itself starts on merchbabes.com.
  if (action === "mbStatus") { const l = await db.doc(`mbLinks/${uid}`).get(); return res.json({ linked: l.exists, at: l.exists ? l.data().at || null : null }); }
  if (action === "mbUnlink") {
    const l = await db.doc(`mbLinks/${uid}`).get();
    if (l.exists) { await MB.push(MERCHBABES_SYNC_SECRET.value(), { op: "unlink", pitlog_uid: uid }); await db.doc(`mbLinks/${uid}`).delete(); }
    return res.json({ linked: false });
  }
  if (action === "delete") {
    if ((req.body && req.body.confirm) !== "DELETE") return res.status(400).json({ error: "type DELETE to confirm" });
    await deleteAccount(uid);
    return res.json({ result: "deleted" });
  }
  // Discover area: ZIP code -> rough location (town centre), for the travel radius. Nothing is stored here.
  if (action === "geoZip") {
    const zip = String((req.body || {}).zip || "").trim().slice(0, 5); if (!/^\d{5}$/.test(zip)) return res.status(400).json({ error: "Enter a 5-digit ZIP code" });
    try { const r = await fetch(`https://api.zippopotam.us/us/${zip}`); if (!r.ok) return res.status(404).json({ error: "We couldn't find that ZIP code" });
      const j = await r.json(), pl = (j.places || [])[0] || {};
      return res.json({ zip, lat: Math.round(Number(pl.latitude) * 100) / 100, lng: Math.round(Number(pl.longitude) * 100) / 100, state: pl["state abbreviation"] || "", place: pl["place name"] || "" });
    } catch (e) { logger.warn("geoZip", e.message); return res.status(502).json({ error: "Location lookup is down. Try again later." }); }
  }
  // Venue map: coordinates for the venues someone has been to (cached; a few new lookups per call).
  if (action === "venueGeo") return res.json(await venueGeo((req.body || {}).venues));
  // People you may know: friends of your crew, and people who logged the same shows as you.
  if (action === "suggestPeople") return res.json(await suggestPeople(uid));
  if (action === "features") { const k = SETLISTFM_API_KEY.value(), adm = isAdmin(au); let pulse = null;
    if (adm) { await rememberAdmin(uid); try { const d = await db.doc("admin/pulse").get(); if (d.exists) pulse = d.data(); } catch (_) {} }
    return res.json({ setlist: !!k && k !== "none", admin: adm, artRev: await ART.rev(), ...(pulse ? { pulse } : {}) }); }
  if (action === "traffic") { if (!isAdmin(au)) return res.status(403).json({ error: "not allowed" }); return res.json(await trafficReport()); }
  if (action === "admin") { if (!isAdmin(au)) return res.status(403).json({ error: "not allowed" }); await rememberAdmin(uid); return res.json(await adminOverview()); }
  if (action === "adminNear") { if (!isAdmin(au)) return res.status(403).json({ error: "not allowed" }); return res.json(await adminNear(SETLISTFM_API_KEY.value(), req.body || {})); }
  if (action === "adminSetlist") { if (!isAdmin(au)) return res.status(403).json({ error: "not allowed" }); return res.json(await adminSetlistNight(SETLISTFM_API_KEY.value(), String((req.body || {}).id || ""), !!(req.body || {}).recheck)); }
  if (/^admin(Announce|Broadcast|Merge|Export|Nudge|Handle|TourDeep|TourList|Spell|Gift|Top5)$/.test(action)) { if (!isAdmin(au)) return res.status(403).json({ error: "not allowed" });
    const b = req.body || {};
    if (action === "adminAnnounce") return res.json(await adminAnnounce(b));
    if (action === "adminBroadcast") return res.json(await adminBroadcast(b, uid));
    if (action === "adminTop5") return res.json(await runTop5Reminder(new Date(), b.preview ? { test: uid } : { dry: true }));
    if (action === "adminGift") return res.json(await runGiftReminder(new Date(), b.preview ? { test: uid } : { dry: true }));
    if (action === "adminMerge") return res.json(await adminMerge(b));
    if (action === "adminExport") return res.json(await adminExport());
    if (action === "adminNudge") return res.json(await adminNudge(b));
    if (action === "adminTourDeep") return res.json(await adminTourDeep(b));
    if (action === "adminTourList") return res.json(await adminTourList());
    if (action === "adminSpell") return res.json(await adminSpell(b));
    if (action === "adminHandle") { const k = String(b.key || "").slice(0, 300); if (!/^(dup|spell|err):/.test(k)) return res.json({ error: "bad key" });
      await db.doc("admin/handled").set({ items: { [k]: b.undo ? FieldValue.delete() : Date.now() } }, { merge: true }); return res.json({ ok: true }); } }
  // Band logos and backgrounds the site owner sets, and takedowns (functions/bandart.js).
  if (action === "adminBands") { if (!isAdmin(au)) return res.status(403).json({ error: "not allowed" }); return res.json({ bands: await ART.list(await bandNames()) }); }
  if (action === "adminBandArt") { if (!isAdmin(au)) return res.status(403).json({ error: "not allowed" }); try { return res.json(await ART.change(uid, req.body || {})); } catch (e) { logger.warn("bandArt", e.message); return res.json({ error: e.message || "couldn't save that" }); } }
  if (action === "adminReports") { if (!isAdmin(au)) return res.status(403).json({ error: "not allowed" }); return res.json(await adminReports()); }
  if (action === "adminAct") { if (!isAdmin(au)) return res.status(403).json({ error: "not allowed" }); return res.json(await adminAct(req.body || {}, uid)); }
  if (action === "chatOpen") return res.json(await N.chatOpen(uid, req.body || {}));
  if (action === "chatAdd") return res.json(await N.chatAdd(uid, req.body || {}));
  if (action === "chatLeave") return res.json(await N.chatLeave(uid, req.body || {}));
  if (action === "tagAnswer") return res.json(await tagAnswer(uid, req.body || {}));
  if (action === "tourRequest") return res.json(await tourRequest(uid, req.body || {}));
  if (action === "areaFetch") return res.json(await areaFetch((req.body || {}).state));
  if (action === "bandInfo") {
    const band = String((req.body && req.body.band) || "").trim().slice(0, 80); if (!band) return res.status(400).json({ error: "which band?" });
    const key = "b3_" + A.norm(band).slice(0, 80); if (key.length < 3) return res.json({ found: false, name: band });
    const ref = db.doc(`bandInfo/${key}`), [c, art] = await Promise.all([ref.get(), ART.publicMap()]), mine = i => ART.show(i, art[ART.keyOf(band)]);
    if (c.exists && Date.now() - c.data().at < (c.data().info.found ? 30 : 7) * 864e5) return res.json(mine(c.data().info));
    try { const info = await A.bandInfo(band); await ref.set({ at: Date.now(), info }); return res.json(mine(info)); }
    catch (e) { logger.warn("bandInfo", e.message); return res.status(502).json({ error: "couldn't look that band up right now" }); }
  }
  // Shows list covers: the headliner's photo for shows with no poster or chosen cover. Cached answers come back at
  // once; a few new bands are looked up per call (the app asks again for the rest).
  if (action === "bandImages") {
    const want = [...new Set((Array.isArray((req.body || {}).bands) ? req.body.bands : []).map(b => String(b || "").trim().slice(0, 80)).filter(Boolean))].slice(0, 120);
    const out = {}, logos = {}; let looked = 0, pending = 0; const art = await ART.publicMap();
    const put = (b, info) => { const s = ART.show(info, art[ART.keyOf(b)]); out[b] = s.imageSmall || s.image || ""; if (s.logo) logos[b] = { u: s.logo.url, t: s.logo.tone || "" }; };
    const refs = want.map(b => db.doc(`bandInfo/b3_${A.norm(b).slice(0, 80)}`)), snaps = refs.length ? await Promise.all(refs.map(r => r.get())) : [];
    for (let i = 0; i < want.length; i++) {
      const c = snaps[i], b = want[i];
      if (c.exists && Date.now() - c.data().at < (c.data().info.found ? 30 : 7) * 864e5) { put(b, c.data().info); continue; }
      if (looked >= 6) { pending++; continue; }
      looked++;
      try { const info = await A.bandInfo(b); await refs[i].set({ at: Date.now(), info }); put(b, info); }
      catch (e) { pending++; }
    }
    return res.json({ imgs: out, logos, pending });
  }
  if (action === "artistLinks") {
    const bands = (Array.isArray(req.body && req.body.bands) ? req.body.bands : []).map(String).filter(Boolean).slice(0, 8);
    return res.json({ links: await artistLinks(bands) });
  }
  // Every band on one night's bill in one request, spaced out for setlist.fm and shared through the cache.
  // cacheOnly: answer from what anyone has already looked up, without calling setlist.fm.
  if (action === "setlistNight") {
    const key = SETLISTFM_API_KEY.value(), b = req.body || {};
    if (!key || key === "none") return res.status(503).json({ error: "setlist.fm isn't connected yet" });
    const date = String(b.date || ""), bands = (Array.isArray(b.bands) ? b.bands : []).map(x => String(x || "").trim()).filter(Boolean).slice(0, 8);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !bands.length) return res.status(400).json({ error: "need a date and bands" });
    if (date > L.todayET(new Date())) return res.json({ sets: {}, missing: bands, upcoming: true });
    const sets = {}, missing = [], unknown = [];
    for (const band of bands) {
      try { const r = await S.cachedSetlist(db, key, band, date, { cacheOnly: !!b.cacheOnly });
        if (r.setlist && r.setlist.songs && r.setlist.songs.length) sets[band] = { songs: r.setlist.songs, url: r.setlist.url || "" }; else if (r.unknown) unknown.push(band); else missing.push(band); }
      catch (e) { logger.warn("setlist.fm", band, e.message); if (!Object.keys(sets).length && e.status === 429) return res.status(429).json({ error: e.daily ? "setlist.fm's daily limit is used up. Setlists come back after 7 PM Eastern." : "setlist.fm is busy right now. Try again in a minute." }); unknown.push(band); }
    }
    return res.json({ sets, missing, unknown });
  }
  if (action === "nightMatch") {
    const key = SETLISTFM_API_KEY.value(); if (!key || key === "none") return res.status(503).json({ error: "setlist.fm isn't connected yet" });
    const b = req.body || {}, band = String(b.band || "").trim().slice(0, 120), date = String(b.date || "");
    if (date > L.todayET(new Date())) return res.json({ night: null });
    try { return res.json({ night: await S.nightMatch(db, key, band, date) }); } catch (e) { logger.warn("setlist.fm match", e.message); return res.status(e.status || 502).json({ error: e.message }); }
  }
  if (action === "setlistNearby") {
    const key = SETLISTFM_API_KEY.value(); if (!key || key === "none") return res.status(503).json({ error: "setlist.fm isn't connected yet" });
    const b = req.body || {}, band = String(b.band || "").trim().slice(0, 120), date = String(b.date || "");
    try { return res.json({ near: await S.nearbySetlists(db, key, band, date) }); } catch (e) { logger.warn("setlist.fm nearby", e.message); return res.status(e.status || 502).json({ error: e.message }); }
  }
  if (action === "recentSetlists") {
    const key = SETLISTFM_API_KEY.value(); if (!key || key === "none") return res.status(503).json({ error: "setlist.fm isn't connected yet" });
    const band = String((req.body || {}).band || "").trim().slice(0, 120); if (!band) return res.status(400).json({ error: "need a band" });
    try { return res.json({ recent: await S.recentSetlists(db, key, band) }); } catch (e) { logger.warn("setlist.fm recent", e.message); return res.status(e.status || 502).json({ error: e.message }); }
  }
  if (action === "setlist" || action === "setlistImport" || action === "pastShows" || action === "pastNight" || action === "bandTours") {
    const key = SETLISTFM_API_KEY.value();
    if (!key || key === "none") return res.status(503).json({ error: "setlist.fm isn't connected yet" });
    try {
      if (action === "pastShows") return res.json(await cachedPast(key, req.body || {}));
      if (action === "bandTours") return res.json(await cachedBandTours(key, String((req.body || {}).band || ""), !!(req.body || {}).saved));
      if (action === "pastNight") {
        // Bills for past nights rarely change: keep a found bill a week, an empty one a day.
        const b = req.body || {}, ck = /^[0-9a-f]{6,12}$/i.test(String(b.venueId || "")) && /^\d{4}-\d{2}-\d{2}$/.test(String(b.date || "")) ? db.doc(`pastCache/n_${b.venueId}_${b.date}`) : null;
        if (ck) { const c = await ck.get(); if (c.exists) { const x = c.data(); if (Date.now() - x.at < (x.n ? 7 : 1) * 864e5) return res.json(JSON.parse(x.data)); } }
        const out = await S.pastNight(key, b);
        if (ck) await ck.set({ at: Date.now(), n: out.bands.length, data: JSON.stringify(out) });
        return res.json(out);
      }
      if (action === "setlist") return res.json(await S.cachedSetlist(db, key, String(req.body.artist || ""), String(req.body.date || "")));
      return res.json(await S.attended(key, String(req.body.username || "")));
    } catch (e) { logger.warn("setlist.fm", e.message); return res.status(e.status || 502).json({ error: e.message }); }
  }
  if (action === "welcome") {
    if (!au.emailVerified) return res.status(400).json({ error: "confirm your email first" });
    return res.json({ result: await sendWelcome(uid, au, profile) });
  }
  return res.status(400).json({ error: "unknown action" });
});

/* ---------- reports, comments, ops ---------- */
async function mailSupport(subject, html){
  const res = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${RESEND_API_KEY.value()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [SUPPORT], subject, html }) });
  if (!res.ok) logger.error("support mail failed", res.status, await res.text());
  return res.ok;
}
const REPORT_PATH = /^(showComments\/[^/]+\/c|chats\/[^/]+\/m)\/[^/]+$/;
exports.onReport = onDocumentCreated({ document: "reports/{id}", database: DB_ID, secrets: [RESEND_API_KEY] }, async event => {
  const r = event.data && event.data.data(); if (!r) return;
  if (!(await underCap(r.by, "reports"))) return event.data.ref.delete();
  const by = await userDoc(r.by), target = await userDoc(r.target);
  // A reported comment or chat message: keep what it said (read from the message itself, not from the report).
  let quote = ""; if (REPORT_PATH.test(String(r.path || ""))) { const m = await db.doc(r.path).get(); if (m.exists && m.data().uid === r.target) { quote = String(m.data().text || "").slice(0, 500); await event.data.ref.set({ quote }, { merge: true }); } }
  await mailSupport(`Report: @${handleOf(target)} (${r.reason || "no reason"})`,
    `${quote ? `<p>What they wrote: <b>“${L.esc(quote)}”</b></p>` : ""}<p><b>@${L.esc(handleOf(by))}</b> (${L.esc(r.by)}) reported <b>@${L.esc(handleOf(target))}</b> (${L.esc(r.target)}).</p><p>Reason: ${L.esc(r.reason || "")}</p><p>${L.esc(r.note || "")}</p>`);
});
/* 🤘 and comments on someone's top 5 of the year (key owner__top5-2026): an Activity item and a phone alert, no email.
   Only when the owner's list for that year exists. */
const TOP5_KEY = /^top5-\d{4}$/;
async function top5Social(owner, key, from, type, id, text){
  const y = key.slice(5), list = await db.doc(`users/${owner}/lists/top5`).get();
  if (!list.exists || !((list.data().y || {})[y] || {}).ids) return;
  const ou = await userDoc(owner); if (!ou) return;
  const by = await userDoc(from), show = { id: key, date: "", lineup: [`your top 5 of ${y}`], venue: "", city: "" };
  if (type === "comment") {
    await activity(owner, `cmt_${id}`, { type: "comment", from, owner, fromHandle: handleOf(by), fromName: nameOf(by), show, text: String(text || "").slice(0, 300) });
    await pushTo(owner, "comments", { title: `@${handleOf(by)} commented on your top 5`, body: String(text || "").slice(0, 140), url: `./?go=top5&y=${y}`, tag: "cmt-" + key }, ou);
  } else {
    await activity(owner, `like_${key}_${from}`, { type: "like", from, owner, fromHandle: handleOf(by), fromName: nameOf(by), show });
    await pushTo(owner, "likes", { title: `🤘 from @${handleOf(by)}`, body: `On your top 5 of ${y}`, url: `./?go=top5&y=${y}`, tag: "like-" + key }, ou);
  }
}
module.exports.top5Social = top5Social;
exports.onComment = onDocumentCreated({ document: "showComments/{key}/c/{id}", database: DB_ID }, async event => {
  const c = event.data && event.data.data(); if (!c) return;
  if (c.uid && !(await underCap(c.uid, "comments"))) return event.data.ref.delete();
  const [owner, showId] = String(event.params.key).split("__");
  if (!owner || !showId) return;
  const key = event.params.key;
  if (TOP5_KEY.test(showId)) { const y = showId.slice(5), ou = await userDoc(owner); if (!ou) return;
    if (c.uid !== owner) await top5Social(owner, showId, c.uid, "comment", event.params.id, c.text);
    return N.threadReplies({ key, owner, from: c.uid, text: c.text, show: { id: showId, date: "", lineup: [`Top 5 of ${y}`], venue: "", city: "", coHead: false }, url: `./?go=top5&y=${y}&o=${encodeURIComponent(owner)}`, visible: fam => PV.ok(ou.settings, "ratings", fam) }); }
  const show = await db.doc(`users/${owner}/shows/${showId}`).get(); if (!show.exists) return;
  const ou = await userDoc(owner); if (!ou) return;
  await N.threadReplies({ key, owner, from: c.uid, text: c.text, show: L.showSummary(show.data(), showId), url: `./?go=show&o=${owner}&s=${showId}`, visible: fam => !!PV.crewCopy(show.data(), ou.settings, fam, L.todayET()) });
  if (c.uid === owner) return;
  const by = await userDoc(c.uid);
  await activity(owner, `cmt_${event.params.id}`, { type: "comment", from: c.uid, owner, fromHandle: handleOf(by), fromName: nameOf(by), show: L.showSummary(show.data(), showId), text: String(c.text || "").slice(0, 300) });
  await pushTo(owner, "comments", { title: `@${handleOf(by)} commented`, body: `${String(c.text || "").slice(0, 140)} · ${L.showLine(L.showSummary(show.data(), showId))}`, url: `./?go=show&o=${owner}&s=${showId}`, tag: "cmt-" + showId }, ou);
  if (L.prefs(ou).emailDigest === "off") return;
  await db.collection(`users/${owner}/inbox`).add({ type: "comment", from: c.uid, owner, fromHandle: handleOf(by), show: L.showSummary(show.data(), showId), text: String(c.text || "").slice(0, 300), sent: false, at: FieldValue.serverTimestamp() });
});
// Someone in your crew wants the spare ticket you offered.
exports.onTicketAsk = onDocumentCreated({ document: "ticketAsks/{key}/u/{uid}", database: DB_ID }, async event => {
  if (!(await underCap(event.params.uid, "asks"))) return event.data.ref.delete();
  await N.onAsk(event.params.key, event.params.uid);
});
exports.onChatMessage = onDocumentCreated({ document: "chats/{id}/m/{mid}", database: DB_ID }, async event => {
  const m = event.data && event.data.data(); if (!m || m.sys) return;
  if (!(await underCap(m.uid, "msgs"))) return event.data.ref.delete();
  await N.onChatMsg(event.params.id, m);
});
// 🤘 on someone's show: queued for their digest (never sends an email on its own).
exports.onLike = onDocumentCreated({ document: "showLikes/{key}/u/{uid}", database: DB_ID }, async event => {
  const [owner, showId] = String(event.params.key).split("__"), uid = event.params.uid;
  if (!(await underCap(uid, "likes"))) return event.data.ref.delete();
  if (!owner || !showId || uid === owner) return;
  if (TOP5_KEY.test(showId)) return top5Social(owner, showId, uid, "like");
  const show = await db.doc(`users/${owner}/shows/${showId}`).get(); if (!show.exists) return;
  const ou = await userDoc(owner); if (!ou) return;
  const by = await userDoc(uid);
  await activity(owner, `like_${showId}_${uid}`, { type: "like", from: uid, owner, fromHandle: handleOf(by), fromName: nameOf(by), show: L.showSummary(show.data(), showId) });
  await pushTo(owner, "likes", { title: `🤘 from @${handleOf(by)}`, body: L.showLine(L.showSummary(show.data(), showId)), url: `./?go=show&o=${owner}&s=${showId}`, tag: "like-" + showId }, ou);
  if (L.prefs(ou).emailDigest === "off") return;
  await db.collection(`users/${owner}/inbox`).add({ type: "like", from: uid, owner, fromHandle: handleOf(by), show: L.showSummary(show.data(), showId), sent: false, at: FieldValue.serverTimestamp() });
});
// Hourly, in each person's own time zone: "tonight" at noon, tickets going on sale within the hour,
// and memories. New tour dates are in tourdates.js. Only for people with notifications on.
const DATES = TD.make({ db, pushTo: (...a) => pushTo(...a), send: (...a) => send(...a) });
module.exports.runDateAlerts = DATES.run; module.exports.dateStates = DATES.states;
async function runPushHourly(now = new Date()){
  const users = await db.collection("users").where("pushOn", "==", true).get();
  let sent = 0;
  for (const u of users.docs) {
    const d = u.data(), lp = L.localParts((d.settings || {}).tz, now), mref = db.doc(`mail/${u.id}`);
    const ms0 = await mref.get(), m = (ms0.exists && ms0.data()) || {}, patch = {};
    if (lp.hour === 12 && m.pushTonight !== lp.date && pushPrefOn(d, "reminders")) {
      const s0 = await db.collection(`users/${u.id}/shows`).where("date", "==", lp.date).get(), s = { docs: s0.docs.filter(x => !x.data().cancelled) };
      if (s.docs.length) { const sh = L.showSummary(s.docs[0].data(), s.docs[0].id);
        sent += await pushTo(u.id, "reminders", { title: "Tonight 🤘", body: `${L.showLine(sh)} at ${sh.venue || "the venue"}${s.docs.length > 1 ? ` (+${s.docs.length - 1} more)` : ""}`, url: `./?go=show&o=${u.id}&s=${sh.id}`, tag: "tonight" }, d); }
      patch.pushTonight = lp.date;
    }
    if (pushPrefOn(d, "onsale")) {
      const done = m.pushSale || {}, hit = {};
      for (const it of (Array.isArray(d.interested) ? d.interested : [])) {
        if (!it || !it.o || done[it.k]) continue;
        const ms = Date.parse(it.o) - now.getTime(); if (!(ms > 0 && ms <= 65 * 60000)) continue;
        sent += await pushTo(u.id, "onsale", { title: "Tickets on sale soon", body: `${it.n}: on sale in about ${Math.max(5, Math.round(ms / 60000 / 5) * 5)} minutes`, url: "./?go=disc", tag: "sale-" + it.k }, d);
        hit[it.k] = lp.date;
      }
      if (Object.keys(hit).length) patch.pushSale = { ...done, ...hit };
    }
    // On this day: 9 AM, a past show from this date in an earlier year.
    if (lp.hour === 9 && m.pushMemo !== lp.date && pushPrefOn(d, "memories")) {
      const md = lp.date.slice(5), yr = Number(lp.date.slice(0, 4)), s = await db.collection(`users/${u.id}/shows`).get();
      const hits = s.docs.map(x => ({ ...x.data(), id: x.id })).filter(x => typeof x.date === "string" && !x.cancelled && x.date.slice(5) === md && Number(x.date.slice(0, 4)) < yr)
        .sort((a, b) => a.date.localeCompare(b.date));
      if (hits.length) { const h = hits[0], n = yr - Number(h.date.slice(0, 4));
        sent += await pushTo(u.id, "memories", { title: "On this day 📼", body: `${n} year${n > 1 ? "s" : ""} ago: ${L.showLine(L.showSummary(h, h.id))}${h.venue ? " at " + h.venue : ""}${hits.length > 1 ? ` (+${hits.length - 1} more)` : ""}`, url: `./?go=show&o=${u.id}&s=${h.id}`, tag: "otd" }, d); }
      patch.pushMemo = lp.date;
    }
    // Year in review: once a year, the evening of December 15 or the first evening after, for anyone with a show that year.
    const yr = lp.date.slice(0, 4);
    if (lp.hour === 18 && lp.date.slice(5) >= "12-15" && m.pushWrap !== yr && pushPrefOn(d, "memories")) {
      const s = await db.collection(`users/${u.id}/shows`).get(), n = s.docs.filter(x => { const v = x.data(); return typeof v.date === "string" && !v.cancelled && v.date.startsWith(yr) && v.date <= lp.date; }).length;
      if (n) sent += await pushTo(u.id, "memories", { title: `Your ${yr} in the pit 🤘`, body: `${n} show${n > 1 ? "s" : ""}. Your Year in review is ready to look back on and share.`, url: "./?go=wrapped", tag: "wrapped" }, d);
      patch.pushWrap = yr;
    }
    if (Object.keys(patch).length) await mref.set(patch, { merge: true });
  }
  logger.info(`push hourly: ${sent} sent`);
  return sent;
}
exports.pushHourly = onSchedule({ schedule: "11 * * * *", timeZone: "UTC", secrets: [RESEND_API_KEY], timeoutSeconds: 300 }, async () => { await runPushHourly(); try { await DATES.run(); } catch (e) { logger.error("tour date alerts", e.message); } await N.runDayAfter(); });
module.exports.runPushHourly = runPushHourly;
module.exports.pushTo = pushTo;
// Every morning: email support if the app logged errors, or if the Discover catalog didn't refresh.
async function runOps(now = new Date()){
  const since = new Date(now.getTime() - 864e5);
  const errs = (await db.collection("errors").where("at", ">=", since).limit(300).get()).docs.map(d => d.data());
  const months = await db.doc("catalogMeta/months").get(), today = L.todayET(now);
  const stale = !months.exists || months.data().updated !== today;
  const problems = [];
  if (stale) problems.push(`<p><b>Discover catalog didn't refresh today</b> (last update: ${L.esc(months.exists ? months.data().updated : "never")}). Check the refreshCatalog job and the Ticketmaster key.</p>`);
  if (errs.length) {
    const groups = new Map(); for (const e of errs) { const k = String(e.msg || "").slice(0, 160); const g = groups.get(k) || { n: 0, e }; g.n++; groups.set(k, g); }
    problems.push(`<p><b>${errs.length} app error${errs.length > 1 ? "s" : ""} in the last day</b></p><ul>` + [...groups.values()].sort((a, b) => b.n - a.n).slice(0, 15)
      .map(g => `<li>${g.n}× ${L.esc(g.e.msg)}<br><span style="color:#888;font-size:12px">${L.esc(g.e.where || "")} · build ${L.esc(g.e.build || "?")} · ${L.esc(g.e.ua || "")}</span></li>`).join("") + "</ul>");
  }
  const old = await db.collection("errors").where("at", "<", new Date(now.getTime() - 7 * 864e5)).limit(400).get();
  if (old.docs.length) { const b = db.batch(); old.docs.forEach(d => b.delete(d.ref)); await b.commit(); }
  if (problems.length) await mailSupport(`Pit Log daily check: ${errs.length} error${errs.length === 1 ? "" : "s"}${stale ? ", catalog stale" : ""}`, problems.join(""));
  return { errors: errs.length, stale };
}
/* ---------- Crew request reminders ----------
   A request that's been waiting a week gets one gentle nudge to the person it was sent to: a line in their
   activity (the bell) and a phone notification if they have crew-request alerts on. Only once per request. */
async function runRequestReminders(now = new Date()){
  const cutoff = now.getTime() - 7 * 864e5, pend = await db.collection("friendRequests").where("status", "==", "pending").get();
  let sent = 0;
  for (const d of pend.docs) {
    const r = d.data(), made = r.createdAt && r.createdAt.toDate ? r.createdAt.toDate().getTime() : r.createdAt && r.createdAt.seconds ? r.createdAt.seconds * 1000 : 0;
    if (!made || made > cutoff || r.reminded) continue;
    const to = await userDoc(r.to), from = await userDoc(r.from); if (!to || !from) { await d.ref.update({ reminded: now.getTime() }); continue; }
    if (await CC.blockedEither(r.to, r.from)) { await d.ref.update({ reminded: now.getTime() }); continue; }
    await activity(r.to, `reqrem_${r.from}`, { type: "requestReminder", from: r.from, fromHandle: handleOf(from), fromName: outsideOf(from) || handleOf(from) });
    await pushTo(r.to, "requests", { title: "Crew request waiting", body: `@${handleOf(from)} asked to add you to their crew. Tap to answer.`, url: "./?go=inbox", tag: "reqrem-" + r.from }, to);
    await d.ref.update({ reminded: now.getTime() }); sent++;
  }
  // Who's in? asks for shows more than two weeks gone are cleaned up.
  const old = await db.collection("plans").where("date", "<", L.todayET(new Date(now.getTime() - 14 * 864e5))).limit(300).get();
  if (old.docs.length) { const b = db.batch(); old.docs.forEach(x => b.delete(x.ref)); await b.commit(); }
  const lim = await db.collection("limits").where("day", "<", L.todayET(new Date(now.getTime() - 3 * 864e5))).limit(400).get();
  if (lim.docs.length) { const b = db.batch(); lim.docs.forEach(x => b.delete(x.ref)); await b.commit(); }
  return { sent, plansCleared: old.docs.length };
}
module.exports.runRequestReminders = runRequestReminders;
/* ---------- First shows ----------
   Two and seven days after sign-up, anyone with no shows gets one Activity item, one email (News setting) and one push
   pointing at the fast backfill. Each is sent once, recorded on the user doc. */
async function runFirstShowNudges(now = new Date(), { mail = true } = {}){
  const us = await db.collection("users").get(); let sent = 0;
  for (const d of us.docs) {
    const u = d.data(), made = d.createTime && d.createTime.toMillis ? d.createTime.toMillis() : u.createdAt && u.createdAt.toMillis ? u.createdAt.toMillis() : typeof u.createdAt === "number" ? u.createdAt : 0;
    if (!made || u.suspended) continue;
    const days = (now.getTime() - made) / 864e5, step = days >= 2 && days < 4 ? 2 : days >= 7 && days < 10 ? 7 : 0;
    if (!step || (u.nudges || {})["d" + step]) continue;
    const any = await db.collection(`users/${d.id}/shows`).limit(1).get(); if (any.docs.length) { await d.ref.set({ nudges: { ["d" + step]: -1 } }, { merge: true }); continue; }
    await activity(d.id, "firstShows", { type: "firstShows" });
    if (mail) await send(d.id, "news", { subject: step === 2 ? "Log your first show in two minutes" : "Your Pit Log is still empty",
      title: "Catch up on your shows", intro: "Pick a band you've seen, tick the nights you were there, and Pit Log adds them all at once, with the full bill and setlists from setlist.fm.",
      body: "", button: { label: "Add my past shows", url: `${L.SITE}/?go=backfill` } }).catch(() => false);
    await pushTo(d.id, "news", { title: "Add the shows you've been to", body: "Pick a band, tick the nights. Takes a couple of minutes.", url: "./?go=backfill", tag: "firstshows" }, u).catch(() => {});
    await d.ref.set({ nudges: { ["d" + step]: now.getTime() } }, { merge: true }); sent++;
  }
  return { sent };
}
module.exports.runFirstShowNudges = runFirstShowNudges;
/* ---------- Gifted tickets: December 26 ----------
   Once a year, to every member: a phone alert (News setting) and an email (News setting; every email can be
   unsubscribed). Got tickets as a gift? Log the show and see who from your crew will be there too. The email lists
   the crew's next nights that aren't in this person's log yet, and ends with one line about the top 5 of the year.
     going    → someone in their crew has shows coming up
     quiet    → has a crew, nothing coming up (or it's hidden)
     solo     → no crew yet
   Recorded per person in mail/{uid}.giftRemind = year, so a rerun never sends twice. test: only the admin, all three
   emails labelled [Preview], and nothing recorded. dry: counts only, nothing sent. */
async function giftPlan(uid, yr, today){
  const mine = (await db.collection(`users/${uid}/shows`).get()).docs.map(d => d.data()), top = await db.doc(`users/${uid}/lists/top5`).get();
  const [a, b] = await Promise.all([db.collection("friendRequests").where("from", "==", uid).get(), db.collection("friendRequests").where("to", "==", uid).get()]);
  const crew = [...new Set([...a.docs.map(d => d.data()).filter(r => r.status === "accepted").map(r => r.to), ...b.docs.map(d => d.data()).filter(r => r.status === "accepted").map(r => r.from)])];
  const nights = []; let people = 0, going = 0;
  for (const c of crew) {
    const cu = await userDoc(c); if (!cu || cu.suspended || !cu.handle) continue; people++;
    // crewShows is the copy the crew is allowed to see, so hidden upcoming shows are never in it.
    const up = (await db.collection(`users/${c}/crewShows`).get()).docs.map(d => d.data()).filter(s => typeof s.date === "string" && s.date > today && !s.cancelled && L.lineup(s).length);
    if (up.length) going++;
    for (const s of up) { if (mine.some(m => L.sameShow(m, s))) continue; const had = nights.find(n => L.sameShow(n.s, s)); if (!had) nights.push({ s, who: [cu.handle] }); else if (!had.who.includes(cu.handle)) had.who.push(cu.handle); }
  }
  nights.sort((x, y) => x.s.date.localeCompare(y.s.date));
  return { kind: going ? "going" : people ? "quiet" : "solo", crew: people, going, nights, shows: mine.filter(s => typeof s.date === "string" && s.date.startsWith(yr) && s.date <= today).length,
    picked: !!((((((top.exists && top.data().y) || {})[yr]) || {}).ids || []).length) };
}
function giftMessage(plan, yr){
  const who = w => { const n = w.map(h => "@" + h); return (n.length > 3 ? `${n.slice(0, 2).join(", ")} and ${n.length - 2} more` : n.length > 1 ? `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}` : n[0]) + (n.length > 1 ? " are going" : " is going"); };
  const link = (url, t) => `<a href="${L.SITE}/${url}" style="color:#e0313a">${t}</a>`, solo = plan.kind === "solo";
  const top = plan.picked ? "" : `<p style="margin:16px 0 0;font-size:14px;line-height:1.5;color:#a2958d">${plan.shows ? `One more for ${yr}: ${link(`?go=top5&y=${yr}&pick=1`, "pick your top 5 shows of the year")}.` : `Went to any shows in ${yr}? ${link("?go=backfill", "Add them")}, then pick your top 5.`}</p>`;
  const list = plan.nights.slice(0, 5), more = plan.nights.length - list.length;
  return { push: { title: "Gifted tix? 🎟️", body: solo ? "Log them today, then add your crew to see who else will be there." : `Log them today and see who from your crew will be there too.${plan.going ? ` ${plan.going} of them ${plan.going > 1 ? "have" : "has"} shows coming up.` : ""}`, url: "./?go=gift" },
    mail: { subject: solo ? "Gifted tix? Log them today" : "Gifted tix? See who from your crew will be there", title: "Gifted tix?",
      intro: `Got concert tickets as a gift? Log the show today: search the band, find your date and tap Add to my shows.${solo ? " Then add your crew to see who else will be there." : " Then see who from your crew will be there too."}`,
      body: (list.length ? `<p style="margin:0 0 8px;font-size:15px;font-weight:bold;color:#ece4d4">Where your crew's headed</p>${list.map(n => L.showCard(n.s, who(n.who))).join("")}${more > 0 ? `<p style="margin:4px 0 0;font-size:13px;color:#a2958d">And ${more} more in the app.</p>` : ""}` : ""), after: top,
      button: { label: "Log my tickets", url: `${L.SITE}/?go=gift` } } };
}
async function runGiftReminder(now = new Date(), { test = "", dry = false } = {}){
  const today = L.todayET(now), yr = today.slice(0, 4), counts = { people: 0, going: 0, quiet: 0, solo: 0, push: 0, email: 0, skipped: 0 };
  const us = test ? [await db.doc(`users/${test}`).get()] : (await db.collection("users").get()).docs;
  for (const d of us) {
    if (d.exists === false) continue; const u = d.data() || {}; if (u.suspended || !u.handle) { counts.skipped++; continue; }
    const mref = db.doc(`mail/${d.id}`); if (!test && !dry) { const m = await mref.get(); if (m.exists && m.data().giftRemind === yr) { counts.skipped++; continue; } }
    const plan = await giftPlan(d.id, yr, today); counts.people++; counts[plan.kind]++;
    if (dry) continue;
    const msg = giftMessage(plan, yr);
    counts.push += await pushTo(d.id, "news", { ...msg.push, tag: "gift-" + yr }, u).catch(() => 0) ? 1 : 0;
    if (test) { // every version, so all three can be checked
      const eg = [{ s: { date: L.addDays(today, 30), lineup: ["A band your crew likes"], venue: "The venue" }, who: ["yourcrew"] }];
      for (const [k, p] of [["crew has shows coming up", { ...plan, going: plan.going || 1, kind: "going", nights: plan.nights.length ? plan.nights : eg }], ["crew, nothing coming up", { ...plan, kind: "quiet", going: 0, nights: [] }], ["no crew yet", { ...plan, kind: "solo", going: 0, nights: [], shows: 0, picked: false }]]) { const m = giftMessage(p, yr).mail; if (await send(d.id, "news", { ...m, subject: `[Preview: ${k}] ${m.subject}` }).catch(() => false)) counts.email++; }
    } else {
      if (await send(d.id, "news", msg.mail).catch(() => false)) counts.email++;
      await mref.set({ giftRemind: yr }, { merge: true });
    }
  }
  logger.info(`gifted tickets ${test ? "(preview)" : dry ? "(dry run)" : ""}: ${JSON.stringify(counts)}`);
  return counts;
}
module.exports.runGiftReminder = runGiftReminder;
module.exports.giftMessage = giftMessage; module.exports.giftPlan = giftPlan;
// December 26, 1:13 PM Eastern, every year. Deployed under its first name (it used to be the top 5 reminder, now top5YearEnd below), so the
// new version replaces the old one in place and the two can never both go out.
exports.top5Reminder = onSchedule({ schedule: "13 13 26 12 *", timeZone: "America/New_York", secrets: [RESEND_API_KEY], timeoutSeconds: 540, memory: "512MiB" }, () => runGiftReminder());
/* ---------- Top 5, end of the year: December 30 ----------
   Once a year, to every member: a phone alert (News setting) and an email (News setting; every email can be
   unsubscribed). What it says depends on where they stand for the year:
     picked     → see how your crew's top 5s compare
     has shows  → pick your top 5 (rank them, if fewer than five)
     no shows   → log this year's shows, then pick
   Recorded per person in mail/{uid}.t5Remind = year, so a rerun never sends twice. test: only the admin, all three
   emails labelled [Preview], and nothing recorded. dry: counts only, nothing sent. */
async function top5Plan(uid, u, yr, today){
  const ss = await db.collection(`users/${uid}/shows`).get();
  const shows = ss.docs.map(x => ({ id: x.id, ...x.data() })).filter(x => typeof x.date === "string" && x.date.startsWith(yr) && x.date <= today && (!L.isFest(x) || L.counted(x).length));
  const lst = await db.doc(`users/${uid}/lists/top5`).get(), ids = ((((lst.exists && lst.data().y) || {})[yr]) || {}).ids || [];
  const picks = ids.map(id => shows.find(x => x.id === id)).filter(Boolean);
  const [a, b] = await Promise.all([db.collection("friendRequests").where("from", "==", uid).get(), db.collection("friendRequests").where("to", "==", uid).get()]);
  const crew = [...a.docs.map(d => d.data()).filter(r => r.status === "accepted").map(r => r.to), ...b.docs.map(d => d.data()).filter(r => r.status === "accepted").map(r => r.from)];
  let crewPicked = 0;
  for (const c of [...new Set(crew)]) { const l = await db.doc(`users/${c}/lists/top5`).get(); if ((((((l.exists && l.data().y) || {})[yr]) || {}).ids || []).length) crewPicked++; }
  return { kind: picks.length ? "picked" : shows.length ? "pick" : "empty", shows: shows.length, picks, crew: new Set(crew).size, crewPicked };
}
function top5Message(plan, yr){
  const crewLine = plan.crewPicked ? `${plan.crewPicked} of your crew ${plan.crewPicked > 1 ? "have" : "has"} picked theirs.` : plan.crew ? "Nobody in your crew has picked yet. Be the first." : "";
  if (plan.kind === "picked") {
    const one = L.lineup(plan.picks[0])[0] || "your #1";
    return { push: { title: `Your top 5 of ${yr} 🏆`, body: plan.crewPicked ? `${crewLine} See how your lists line up.` : `${one} at #1. Your crew sees your list when they pick theirs.`, url: `./?go=top5&y=${yr}` },
      mail: { subject: plan.crewPicked ? `How your top 5 of ${yr} stacks up` : `Your top 5 of ${yr}`, title: `Your top 5 of ${yr}`,
        intro: plan.crewPicked ? `${crewLine} Compare lists to see the nights you both picked, the bands in both, and your match score.` : "Your list is in. When your crew picks theirs, you'll see how they line up: nights you both picked, bands in both, and a match score.",
        body: `<ol style="margin:0 0 14px;padding-left:22px;line-height:1.6">${plan.picks.map(x => `<li><b>${L.esc(L.lineup(x)[0] || "")}</b>${x.venue ? ` · ${L.esc(x.venue)}` : ""}</li>`).join("")}</ol>`,
        button: { label: plan.crewPicked ? "Compare with your crew" : "See your top 5", url: `${L.SITE}/?go=top5&y=${yr}` } } };
  }
  if (plan.kind === "pick") {
    const n = plan.shows, what = n >= 5 ? `the five best of your ${n} shows` : `your ${n} show${n > 1 ? "s" : ""}`;
    return { push: { title: `Before ${yr} ends: your top 5 🏆`, body: `Rank ${what}.${crewLine ? " " + crewLine : ""}`, url: `./?go=top5&y=${yr}&pick=1` },
      mail: { subject: `Before ${yr} ends, pick your top 5`, title: `Your top 5 of ${yr}`,
        intro: `The year's almost over and you logged ${n} show${n > 1 ? "s" : ""} in ${yr}. Rank ${n >= 5 ? "the five best" : n > 1 ? "them" : "it"}, best first. Your crew sees your picks in their feed, and you can compare lists.${crewLine ? " " + crewLine : ""}`,
        body: "", button: { label: "Pick my top 5", url: `${L.SITE}/?go=top5&y=${yr}&pick=1` } } };
  }
  return { push: { title: `Before ${yr} ends: your year in shows 🏆`, body: `Add the shows you saw this year, then pick your top 5.${plan.crewPicked ? " " + crewLine : ""}`, url: "./?go=backfill" },
    mail: { subject: `Before ${yr} ends, log your shows and pick your top 5`, title: `Your top 5 of ${yr}`,
      intro: `The year's almost over. Pick a band you saw, tick the nights you were there, and Pit Log adds them with the full bill and setlists. Then rank your top 5 and compare with your crew.${crewLine ? " " + crewLine : ""}`,
      body: "", button: { label: `Add my ${yr} shows`, url: `${L.SITE}/?go=backfill` } } };
}
async function runTop5Reminder(now = new Date(), { test = "", dry = false } = {}){
  const today = L.todayET(now), yr = today.slice(0, 4), counts = { people: 0, picked: 0, pick: 0, empty: 0, push: 0, email: 0, skipped: 0 };
  const us = test ? [await db.doc(`users/${test}`).get()] : (await db.collection("users").get()).docs;
  for (const d of us) {
    if (d.exists === false) continue; const u = d.data() || {}; if (u.suspended || !u.handle) { counts.skipped++; continue; }
    const mref = db.doc(`mail/${d.id}`); if (!test && !dry) { const m = await mref.get(); if (m.exists && m.data().t5Remind === yr) { counts.skipped++; continue; } }
    const plan = await top5Plan(d.id, u, yr, today); counts.people++; counts[plan.kind]++;
    if (dry) continue;
    const msg = top5Message(plan, yr);
    counts.push += await pushTo(d.id, "news", { ...msg.push, tag: "top5-" + yr }, u).catch(() => 0) ? 1 : 0;
    if (test) { // every version, so all three can be checked
      const all = [["picked", { ...plan, kind: "picked", picks: plan.picks.length ? plan.picks : [{ lineup: ["Your #1 band"], venue: "The venue" }] }], ["pick", { ...plan, kind: "pick", shows: plan.shows || 7 }], ["empty", { ...plan, kind: "empty" }]];
      for (const [k, p] of all) { const m = top5Message(p, yr).mail; if (await send(d.id, "news", { ...m, subject: `[Preview: ${k === "picked" ? "already picked" : k === "pick" ? "has shows" : "no shows yet"}] ${m.subject}` }).catch(() => false)) counts.email++; }
    } else {
      if (await send(d.id, "news", msg.mail).catch(() => false)) counts.email++;
      await mref.set({ t5Remind: yr }, { merge: true });
    }
  }
  logger.info(`top 5 reminder ${test ? "(preview)" : dry ? "(dry run)" : ""}: ${JSON.stringify(counts)}`);
  return counts;
}
module.exports.runTop5Reminder = runTop5Reminder;
module.exports.top5Message = top5Message;
// December 30, 1:13 PM Eastern, every year.
exports.top5YearEnd = onSchedule({ schedule: "13 13 30 12 *", timeZone: "America/New_York", secrets: [RESEND_API_KEY], timeoutSeconds: 540, memory: "512MiB" }, () => runTop5Reminder());
exports.requestReminders = onSchedule({ schedule: "41 12 * * *", timeZone: "America/New_York", secrets: [RESEND_API_KEY], timeoutSeconds: 300 }, async () => {
  const r = await runRequestReminders(); if (r.sent) logger.info(`crew request reminders sent: ${r.sent}`);
  const n = await runFirstShowNudges().catch(e => { logger.error("first show nudges", e.message); return { sent: 0 }; }); if (n.sent) logger.info(`first-show nudges sent: ${n.sent}`);
});

/* ---------- Fill in setlists after the show ----------
   Each morning, past shows from the last 14 days that have no setlist get one if it's been posted on
   setlist.fm since (checked through the shared cache, so a night many people logged costs one lookup).
   Capped well under setlist.fm's 1,440 calls a day. */
async function runFillSetlists({ key, now = new Date(), budget = 250, fetchImpl, opts } = {}){
  if (!key || key === "none") return { filled: 0 };
  const today = L.todayET(now), from = L.addDays(today, -14);
  const all = await db.collectionGroup("shows").get();
  let filled = 0, calls = 0;
  for (const d of all.docs) {
    const x = d.data(); if (!x.date || x.date < from || x.date >= today || realSongs(x)) continue;
    if (!/^users\/[^/]+\/shows\//.test(d.ref.path || "")) continue;
    const songs = {}; let url = "";
    for (const band of L.lineup(x).slice(0, 6)) {
      const c = await S.cachedSetlist(db, key, band, x.date, { cacheOnly: calls >= budget, fetchImpl, opts }).catch(() => ({}));
      if (c && !c.cached && !c.unknown) calls++;
      if (c && c.setlist && c.setlist.songs && c.setlist.songs.length) { songs[band] = c.setlist.songs; url = url || c.setlist.url || ""; }
    }
    if (Object.keys(songs).length) { let all = x.songs || {}, from = x.slFrom || {}; for (const [b, l] of Object.entries(songs)) [all, from] = withBand(x, b, l, null, all, from); await d.ref.update({ songs: all, setlistUrl: url, setlistAuto: true, ...(x.slFrom ? { slFrom: from } : {}) }); filled++; }
  }
  return { filled, calls };
}
module.exports.runFillSetlists = runFillSetlists;
/* ---------- Fill in tour names ----------
   Past shows with no tour name get one when the headliner's saved tour history (from setlist.fm) has a named tour
   running on that date. Only reads saved results: no setlist.fm calls. Marked tourAuto so it's clear where it came from. */
async function runFillTourNames(){
  const all = await db.collectionGroup("shows").get(), today = L.todayET(new Date()), cache = new Map(); let filled = 0;
  for (const d of all.docs) {
    const x = d.data(); if (!x.date || x.date >= today || (x.tour && String(x.tour).trim()) || x.tourAuto === false) continue;
    if (!/^users\/[^/]+\/shows\//.test(d.ref.path || "")) continue;
    const head = L.lineup(x)[0]; if (!head) continue; const k = nb(head) || "x";
    if (!cache.has(k)) { const t = await db.doc(`bandTours/${k}`).get().catch(() => null); let tours = []; try { tours = t && t.exists ? (JSON.parse(t.data().data).tours || []) : []; } catch (_) {} cache.set(k, tours); }
    const hit = cache.get(k).filter(t => t.name && t.first && t.last && t.first <= x.date && x.date <= t.last).sort((a, b) => L.daysBetween(a.first, a.last) - L.daysBetween(b.first, b.last))[0]; // the tightest match wins
    if (hit) { await d.ref.update({ tour: hit.name, tourAuto: true }); filled++; }
  }
  return { filled };
}
module.exports.runFillTourNames = runFillTourNames;
exports.fillTourNames = onSchedule({ schedule: "53 9 * * *", timeZone: "America/New_York", timeoutSeconds: 300 }, async () => { const r = await runFillTourNames(); if (r.filled) logger.info(`tour names filled: ${r.filled}`); });
exports.fillSetlists = onSchedule({ schedule: "23 9 * * *", timeZone: "America/New_York", secrets: [SETLISTFM_API_KEY], timeoutSeconds: 540 }, async () => {
  const r = await runFillSetlists({ key: SETLISTFM_API_KEY.value() }); logger.info(`setlists filled on ${r.filled} show(s), ${r.calls || 0} setlist.fm call(s)`);
});

exports.opsReport = onSchedule({ schedule: "37 7 * * *", timeZone: "America/New_York", secrets: [RESEND_API_KEY], timeoutSeconds: 300, memory: "512MiB" }, async () => { await runOps(); try { await adminDaily(); } catch (e) { logger.error("admin daily", e); } });
module.exports.runOps = runOps;
module.exports.deleteAccount = deleteAccount;

/* ---------- Live calendar feed ----------
   Calendar apps (Google, Apple, Outlook) subscribe to this private link and re-read it on their own schedule.
   It lists upcoming shows and the last year of past ones, all-day on the show date. */
const CAL_URL = "https://us-central1-pit-log.cloudfunctions.net/cal";
const icsEsc = t => String(t || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
// Lines over 75 bytes fold onto the next line (iCalendar spec), never in the middle of a letter or emoji.
const icsFold = l => { const out = []; let cur = "", n = 0; for (const ch of l) { const b = Buffer.byteLength(ch); if (n + b > 74) { out.push(cur); cur = " "; n = 1; } cur += ch; n += b; } out.push(cur); return out.join("\r\n"); };
module.exports.icsFold = icsFold;
function calFeed(shows, now = new Date()){
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z"), from = L.addDays(L.todayET(now), -366);
  const day = d => d.replace(/-/g, ""), next = d => L.addDays(d, 1).replace(/-/g, "");
  const out = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Pit Log//Shows//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:Pit Log", "X-PUBLISHED-TTL:PT6H", "REFRESH-INTERVAL;VALUE=DURATION:PT6H"];
  for (const s of shows) { if (typeof s.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s.date) || s.date < from) continue;
    const lu = L.lineup(s), title = lu.length ? lu[0] + (lu.length > 1 ? ` w/ ${lu.slice(1, 4).join(", ")}${lu.length > 4 ? " +" + (lu.length - 4) : ""}` : "") : "Show";
    const end = s.endDate && s.endDate > s.date ? s.endDate : s.date;
    out.push("BEGIN:VEVENT", `UID:${s.id}@thepitlog.com`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${day(s.date)}`, `DTEND;VALUE=DATE:${next(end)}`, `SUMMARY:${icsEsc(title)}`);
    const place = [s.venue, s.city].filter(Boolean).join(", "); if (place) out.push(`LOCATION:${icsEsc(place)}`);
    out.push(`DESCRIPTION:${icsEsc([s.tour ? "Tour: " + s.tour : "", "From your Pit Log"].filter(Boolean).join("\n"))}`, "TRANSP:TRANSPARENT", "END:VEVENT"); }
  out.push("END:VCALENDAR");
  return out.map(icsFold).join("\r\n") + "\r\n";
}
module.exports.calFeed = calFeed;
exports.cal = onRequest({ cors: false, timeoutSeconds: 30, memory: "256MiB", maxInstances: 5 }, async (req, res) => {
  const u = String(req.query.u || "").slice(0, 128), t = String(req.query.t || "").slice(0, 64);
  if (!/^[A-Za-z0-9_-]+$/.test(u) || !t) return res.status(400).send("Missing link details");
  const m = await db.doc(`mail/${u}`).get(); if (!m.exists || !m.data().calToken || m.data().calToken !== t) return res.status(404).send("This calendar link was turned off. Get a new one in Pit Log: Settings, Your data.");
  const s = await db.collection(`users/${u}/shows`).get();
  res.set("Content-Type", "text/calendar; charset=utf-8"); res.set("Cache-Control", "private, max-age=1800");
  res.status(200).send(calFeed(s.docs.map(d => ({ id: d.id, ...d.data() }))));
});
exports.unsubscribe = onRequest({ cors: false }, async (req, res) => {
  const q1 = v => typeof v === "string" ? v : "", u = q1(req.query.u), t = q1(req.query.t), k = q1(req.query.k);
  const page = msg => res.status(200).send(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="background:#0e0b0c;color:#ece4d4;font-family:Arial,sans-serif;padding:32px"><h1 style="font-family:Georgia,serif;font-weight:normal">Pit Log</h1><p>${msg}</p><p><a style="color:#e0313a" href="${L.SITE}">Open Pit Log</a></p><p style="color:#a2958d;font-size:14px">Questions? <a style="color:#a2958d" href="mailto:support@thepitlog.com">support@thepitlog.com</a></p></body>`);
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(u) || !t) return page("That link isn't complete.");
  const d = await db.doc(`mail/${u}`).get();
  if (!d.exists || d.data().token !== t) return page("That link has expired. Change your emails in the app under Profile → Settings → Notifications.");
  const keys = k === "all" ? ["emailRequests", "emailTags", "emailDigest", "emailReminders", "emailWeekly", "emailNews", "emailDates"] : [KIND_PREF[k] || "emailDigest"];
  const patch = {}; for (const key of keys) patch[`settings.${key}`] = "off";
  await db.doc(`users/${u}`).update(patch);
  page(k === "all" ? "Done. Pit Log won't email you anymore." : "Done. You won't get those emails anymore.");
});

module.exports.runDigest = runDigest; // used by the tests

/* ---------- Who's in? ----------
   plans/{id}: one person asks some of their crew about a show; each person answers Going / Maybe / Can't.
   Only people who are actually in the asker's crew hear about it. */
const ANSWER_WORD = { going: "is in 🤘", maybe: "is a maybe", no: "can't make it" };
exports.onPlanWrite = onDocumentWritten({ document: "plans/{id}", database: DB_ID }, async event => {
  const before = event.data.before.exists ? event.data.before.data() : null, after = event.data.after.exists ? event.data.after.data() : null;
  if (!after) return;
  if (!before && !(await underCap(after.by, "plans"))) return event.data.after.ref.delete();
  await planNotify(event.params.id, before, after);
});
async function planNotify(id, before, after){
  const by = after.by, show = { id: "", date: after.date || "", lineup: (after.lineup || []).slice(0, 4), venue: after.venue || "", city: after.city || "" };
  const line = `${L.showLine(show)} · ${L.placeLine(show)}`;
  let sent = 0;
  const was = new Set((before && before.crew) || []), fresh = (after.crew || []).filter(u => u !== by && !was.has(u));
  if (fresh.length) { const bu = await userDoc(by);
    for (const uid of fresh.slice(0, 30)) {
      if (!(await relation(by, uid)).friends) continue;
      const u = await userDoc(uid); if (!u || await CC.blockedEither(uid, by)) continue;
      await activity(uid, `plan_${id}`, { type: "plan", from: by, fromHandle: handleOf(bu), fromName: nameOf(bu), show, plan: id });
      await pushTo(uid, "plans", { title: `Who's in? @${handleOf(bu)} is asking`, body: line, url: "./?go=inbox", tag: "plan-" + id }, u); sent++;
    }
  }
  if (before) { const a0 = before.answers || {}, a1 = after.answers || {};
    for (const [uid, ans] of Object.entries(a1)) {
      if (uid === by || a0[uid] === ans || !ANSWER_WORD[ans]) continue;
      const who = await userDoc(uid), bu = await userDoc(by); if (!bu) continue;
      await activity(by, `planans_${id}_${uid}`, { type: "planAnswer", from: uid, fromHandle: handleOf(who), fromName: nameOf(who), show, plan: id, answer: ans });
      await pushTo(by, "plans", { title: `@${handleOf(who)} ${ANSWER_WORD[ans]}`, body: line, url: "./?go=inbox", tag: "planans-" + id }, bu); sent++;
    }
  }
  return sent;
}
module.exports.planNotify = planNotify;
/* ---------- Venue coordinates for the map in Stats ----------
   OpenStreetMap's Nominatim (1 request a second, so at most 6 new places per call). Cached in geoCache/{key};
   places it can't find are re-tried after 30 days. If the venue itself isn't found, the city is used (approx). */
const geoKey = (v, c) => crypto.createHash("sha1").update(A.norm(v) + "|" + A.norm(c)).digest("hex").slice(0, 32);
let geoLast = 0;
async function nominatim(q){
  const wait = geoLast + 1100 - Date.now(); if (wait > 0) await new Promise(r => setTimeout(r, wait)); geoLast = Date.now();
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=us,ca&q=${encodeURIComponent(q)}`, { headers: { "User-Agent": "PitLog/1.0 (https://thepitlog.com)", "Accept-Language": "en" } });
  if (!r.ok) throw new Error("nominatim " + r.status);
  const j = await r.json(), h = j && j[0]; return h ? [Math.round(Number(h.lat) * 1e4) / 1e4, Math.round(Number(h.lon) * 1e4) / 1e4] : null;
}
async function venueGeo(list, fetcher = nominatim){
  const want = (Array.isArray(list) ? list : []).slice(0, 120).map(x => ({ v: String((x && x.v) || "").trim().slice(0, 100), c: String((x && x.c) || "").trim().slice(0, 80) })).filter(x => x.v || x.c);
  const out = {}; let looked = 0, pending = 0;
  const refs = want.map(x => db.doc(`geoCache/${geoKey(x.v, x.c)}`));
  const snaps = refs.length ? await Promise.all(refs.map(r => r.get())) : [];
  for (let i = 0; i < want.length; i++) {
    const x = want[i], k = x.v + "|" + x.c, c = snaps[i];
    if (c.exists && (c.data().p || Date.now() - c.data().at < 30 * 864e5)) { if (c.data().p) out[k] = [...c.data().p, c.data().approx ? 1 : 0]; continue; }
    if (looked >= 6) { pending++; continue; }
    try {
      looked++; let p = x.v ? await fetcher(`${x.v}, ${x.c}`) : null, approx = false;
      if (!p && x.c) { looked++; p = await fetcher(x.c); approx = !!p; }
      await refs[i].set({ v: x.v, c: x.c, p: p || null, approx, at: Date.now() });
      if (p) out[k] = [...p, approx ? 1 : 0];
    } catch (e) { logger.warn("venueGeo", e.message); pending++; break; }
  }
  return { pts: out, pending };
}
module.exports.venueGeo = venueGeo;

// MerchBabes link (server to server only; MerchBabes sends the shared secret). See merchbabes.js.
exports.merchbabes = onRequest({ cors: false, secrets: [MERCHBABES_SYNC_SECRET], timeoutSeconds: 60, maxInstances: 3 },
  (req, res) => MB.handle(db, getAuth(), req, res, MERCHBABES_SYNC_SECRET.value()));

/* ---------- Daily caps (anti-spam) ----------
   Generous for real use, low enough that one bad account can't flood everyone. Anything over the cap is deleted
   on arrival and nobody is notified. Counters live in limits/{uid}_{day} (server-only) and are cleared after 3 days. */
const CAPS = { requests: 30, plans: 10, comments: 100, likes: 300, reports: 10, tourAsks: 10, extras: 10, asks: 30, chats: 10, msgs: 400, cancels: 10 };
async function underCap(uid, kind, cap = CAPS[kind]){
  if (!uid || !cap) return true;
  const day = L.todayET(), ref = db.doc(`limits/${uid}_${day}`);
  await ref.set({ uid, day, [kind]: FieldValue.increment(1) }, { merge: true });
  const n = ((await ref.get()).data() || {})[kind] || 0;
  if (n > cap) { if (n === cap + 1) logger.warn("daily cap reached", { kind, cap }); return false; }
  return true;
}
module.exports.underCap = underCap; module.exports.CAPS = CAPS;

/* ---------- Show index: one small doc per person with every show in short form ----------
   Crew members read this one doc instead of every show doc, and only load full shows when they need them
   (opening someone's profile or a show, or turning on Crew shows). Rebuilt from scratch when missing. */
// v2 adds festival fields (fest, festName, watched, bandDay and the full bill), so crew festivals count right without
// loading the full show. Older v1 indexes are rebuilt on the next write, or by the nightly showIndexBackfill.
const IDX_V = 2;
const IDX_FIELDS = ["date", "endDate", "venue", "city", "tour", "rating", "coHead", "unsure", "addedAt", "linkId", "poster", "ticketUrl", "fest", "festName"];
function showIndexEntry(s){
  const o = {}; for (const k of IDX_FIELDS) if (s[k] != null && s[k] !== "") o[k] = typeof s[k] === "string" ? s[k].slice(0, 160) : s[k];
  const fest = !!(s.fest || (s.endDate && s.endDate > s.date));
  o.lineup = (Array.isArray(s.lineup) ? s.lineup : []).slice(0, fest ? 80 : 8).map(x => String(x).slice(0, 80));
  if (fest && Array.isArray(s.watched) && s.watched.length) o.watched = s.watched.slice(0, 80);
  if (fest && s.bandDay && typeof s.bandDay === "object") o.bandDay = s.bandDay;
  if (s.bandRatings && typeof s.bandRatings === "object") o.bandRatings = s.bandRatings;
  if (Array.isArray(s.taggedUids) && s.taggedUids.length) { o.taggedUids = s.taggedUids.slice(0, 30); o.tagged = (s.tagged || []).slice(0, 30); }
  if (Array.isArray(s.wentWith) && s.wentWith.length) o.wentWith = s.wentWith.slice(0, 30);
  if (Array.isArray(s.photos) && s.photos.length) o.np = s.photos.length;
  return o;
}
async function rebuildShowIndex(uid){
  const all = await db.collection(`users/${uid}/shows`).get(), m = {};
  for (const d of all.docs) m[d.id] = showIndexEntry(d.data());
  await db.doc(`users/${uid}/meta/showIndex`).set({ v: IDX_V, s: m, n: all.size, at: Date.now() });
  return all.size;
}
async function updateShowIndex(uid, showId, after){
  const ref = db.doc(`users/${uid}/meta/showIndex`), cur = await ref.get();
  if (!cur.exists || cur.data().v !== IDX_V) return rebuildShowIndex(uid);
  await ref.set({ s: { [showId]: after ? showIndexEntry(after) : FieldValue.delete() }, at: Date.now() }, { merge: true });
}
/* Nightly: anyone whose index is missing or out of date (people who haven't logged a show since it was added) gets one,
   so their crew loads one small doc for them instead of every show. A few hundred people a night. */
async function runIndexBackfill(limit = 300){
  const users = await db.collection("users").get(); let built = 0;
  for (const u of users.docs) { if (built >= limit) break;
    try { const cur = await db.doc(`users/${u.id}/meta/showIndex`).get();
      if (cur.exists && cur.data().v === IDX_V) continue;
      await rebuildShowIndex(u.id); built++; } catch (e) { logger.error(`show index: ${u.id}`, e); } } // one bad account doesn't stop the rest
  return built;
}
exports.showIndexBackfill = onSchedule({ schedule: "47 3 * * *", timeZone: "America/New_York", timeoutSeconds: 540 }, async () => { await FAM.nightly().catch(e => logger.error("crew family, night job", e)); const n = await runIndexBackfill(); logger.info(`show index backfill: ${n}`); logger.info("crew copies", await CC.backfill()); });
module.exports.crewCopiesBackfill = CC.backfill; module.exports.crewCopiesCheck = CC.check; module.exports.CC = CC; module.exports.N = N;
module.exports.updateShowIndex = updateShowIndex; module.exports.rebuildShowIndex = rebuildShowIndex; module.exports.showIndexEntry = showIndexEntry; module.exports.runIndexBackfill = runIndexBackfill; module.exports.IDX_V = IDX_V;

// Band page "Toured with": about 20 setlist.fm calls per band, against setlist.fm's daily allowance, so each
// band's answer is kept for 30 days and new lookups are capped at 30 bands a day for the whole site.
// Band page "Request full tour history": puts the band at the top of the admin's deep pull list. One request per
// band; asking again adds you to the people told when it's done. Returns whether you've already asked.
async function tourRequest(uid, { band, check }){
  band = String(band || "").trim().slice(0, 120); const k = nb(band); if (!k) return { error: "no band" };
  const ref = db.doc(`tourRequests/${k}`), d = await ref.get(), uids = d.exists ? d.data().uids || [] : [];
  if (check) return { asked: uids.includes(uid), asks: uids.length };
  if (uids.includes(uid)) return { asked: true, asks: uids.length };
  if (!(await underCap(uid, "tourAsks"))) return { error: "That's a lot of requests for one day. Try again tomorrow." };
  await ref.set({ band: d.exists ? d.data().band : band, at: d.exists ? d.data().at : Date.now(), uids: [...uids, uid].slice(-200) }, { merge: true });
  if (!d.exists) { const m = await db.doc("admin/meta").get(); for (const a of (m.exists ? m.data().uids || [] : [])) if (a !== uid) await activity(a, `tourask_${k}`, { type: "admin", tab: "tours", text: `Tour history requested for ${band}` }); }
  return { asked: true, asks: uids.length + 1 };
}
// saved: only return what's already saved (no setlist.fm calls); the band page asks this on open.
/* Bump when the partner-matching rule changes. Quick look-ups saved under an older rule are redone on the next
   band-page visit; deep pulls are flagged on the admin page for a re-pull. 2 = festival bills skipped. */
const TOUR_RULE = 2;
async function cachedBandTours(key, band, saved){
  band = band.trim().slice(0, 120); if (!band) return { tours: [], partners: [] };
  const ref = db.doc(`bandTours/${nb(band) || "x"}`), d = await ref.get();
  // A deep pull from the admin page doesn't expire (it can be re-run there).
  if (d.exists && (d.data().deep || ((d.data().rule || 1) >= TOUR_RULE && Date.now() - (d.data().at || 0) < 30 * 864e5))) { try { return S.cleanTours(JSON.parse(d.data().data)); } catch (_) {} }
  if (saved) return { none: true };
  const cap = db.doc(`limits/bandTours_${L.todayET()}`), c = await cap.get(), used = c.exists ? c.data().n || 0 : 0;
  if (used >= 30) return { busy: true, tours: [], partners: [] };
  await cap.set({ n: used + 1, day: L.todayET() }, { merge: true });
  const out = await S.bandTours(key, band);
  await ref.set({ at: Date.now(), data: JSON.stringify(out) });
  return out;
}
/* ---------- Tags are one-to-one ----------
   You tag someone; they say yes or Not me. Yes: their copy is tagged back to you only (never to anyone else you
   tagged) and you're told it's confirmed. Not me: the tag comes off your show, so it shows on neither side. */
async function taggedMeOn(tagger, me, show){
  // The tagger's show for this night (same date and headliner) that tags `me`, if any. Returns its id.
  try {
    const idx = await db.doc(`users/${tagger}/meta/showIndex`).get(); if (!idx.exists) return "";
    const head = nb(L.lineup(show)[0]);
    for (const [sid, e] of Object.entries(idx.data().s || {})) if (e && e.date === show.date && (e.taggedUids || []).includes(me) && L.lineup(e).map(nb).includes(head)) return sid;
  } catch (_) {}
  return "";
}
async function tagConfirmed(tagger, taggerShowId, who, whoDoc, show){
  const ref = db.doc(`users/${tagger}/activity/tagok_${who}_${taggerShowId}`);
  if ((await ref.get()).exists) return; // already told them (from the yes itself, or an earlier copy)
  await activity(tagger, `tagok_${who}_${taggerShowId}`, { type: "tagConfirmed", from: who, owner: tagger, fromHandle: handleOf(whoDoc), fromName: nameOf(whoDoc), show: { ...show, id: taggerShowId } });
  const td = await userDoc(tagger);
  await pushTo(tagger, "tags", { title: `@${handleOf(whoDoc)} confirmed`, body: `${(show.date || "") > L.todayET() ? "They're going" : "They were there"} with you: ${L.showLine(show)}.`, url: `./?go=show&o=${encodeURIComponent(tagger)}&s=${encodeURIComponent(taggerShowId)}`, tag: "tagok-" + taggerShowId }, td);
}
// Untag `who` from the tagger's show (they said Not me).
async function removeTag(tagger, showId, who){
  const ref = db.doc(`users/${tagger}/shows/${showId}`), d = await ref.get(); if (!d.exists) return false;
  const x = d.data(), t = (x.tagged || []).find(y => y && y.uid === who); if (!t && !(x.taggedUids || []).includes(who)) return false;
  const name = String((t && t.name) || "").trim().toLowerCase();
  await ref.update({ tagged: (x.tagged || []).filter(y => y && y.uid !== who), taggedUids: (x.taggedUids || []).filter(u => u !== who),
    wentWith: (x.wentWith || []).filter(n => !name || String(n).trim().toLowerCase() !== name) });
  return true;
}
async function tagAnswer(uid, body){
  const owner = String(body.owner || ""), id = String(body.id || ""), yes = !!body.yes;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(owner) || !/^[A-Za-z0-9_-]{1,64}$/.test(id) || owner === uid) return { ok: false };
  if (!(await relation(uid, owner)).friends) return { ok: false };
  const d = await db.doc(`users/${owner}/shows/${id}`).get(); if (!d.exists || !(d.data().taggedUids || []).includes(uid)) return { ok: false };
  if (!yes) return { ok: true, removed: await removeTag(owner, id, uid) };
  await tagConfirmed(owner, id, uid, await userDoc(uid), L.showSummary(d.data(), id));
  return { ok: true };
}
// One-off cleanup (Maintenance → tags-one-to-one): take off tags people answered Not me to, and tags a copy picked
// up automatically from someone else's show (anyone other than the person whose tag was accepted), unless that
// person tagged back. Prints counts only.
async function cleanTags(){
  const users = await db.collection("users").get(); let declined = 0, carried = 0;
  for (const u of users.docs) for (const key of (u.data().tagNo || [])) { const [o, sid] = String(key).split("|"); if (o && sid && await removeTag(o, sid, u.id)) declined++; }
  for (const u of users.docs) {
    const shows = await db.collection(`users/${u.id}/shows`).get();
    for (const d of shows.docs) {
      const x = d.data(), cf = x.copiedFrom; if (!cf || !cf.uid) continue;
      for (const t of (x.taggedUids || [])) { if (t === cf.uid) continue; if (await taggedMeOn(t, u.id, x)) continue; if (await removeTag(u.id, d.id, t)) carried++; }
    }
  }
  return { declined, carried };
}
module.exports.cleanTags = cleanTags; module.exports._tagAnswer = tagAnswer;

/* ---------- Tour poster offers ----------
   When someone adds a tour poster, everyone in their crew who logged the same tour without a poster gets it
   offered: an entry in that show's posterOffers list (drives the "Poster available" tag and the preview),
   an Activity item, and a phone alert. Same tour = same headliner, plus the same tour name (within ~a year)
   or, with no tour names, dates within 45 days. Only goes to people allowed to see the owner's poster. */
const nb = b => String(b || "").toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, "");
const dayN = iso => Date.parse(String(iso || "").slice(0, 10) + "T12:00:00Z") / 864e5;
function sameTour(a, b){
  const ha = nb(L.lineup(a)[0]); if (!ha || !L.lineup(b).map(nb).includes(ha) || !a.date || !b.date) return false;
  const ta = nb(a.tour), tb = nb(b.tour), gap = Math.abs(dayN(a.date) - dayN(b.date));
  return ta && tb ? (ta === tb || ta.includes(tb) || tb.includes(ta)) && gap <= 400 : gap <= 45;
}
async function posterOffers(uid, showId, show, owner, { backfill = false } = {}){
  const url = String((show.poster && (show.poster.url || show.poster)) || ""); if (!url || !owner) return 0;
  const set = owner.settings || {}, today = L.todayET(); let n = 0;
  for (const f of await friendsOf(uid)) {
    if (!L.canSee(set, "poster", f.family)) continue;
    if (L.isUpcoming(show.date, today) && !L.canSee(set, "upcoming", f.family)) continue;
    const idx = await db.doc(`users/${f.uid}/meta/showIndex`).get(); if (!idx.exists) continue;
    const hits = Object.entries(idx.data().s || {}).filter(([, e]) => e && !e.poster && sameTour(show, e) && !(show.linkId && e.linkId === show.linkId));
    if (!hits.length) continue;
    let fu = null;
    for (const [sid] of hits.slice(0, 5)) {
      const ref = db.doc(`users/${f.uid}/shows/${sid}`), d = await ref.get(); if (!d.exists) continue;
      const x = d.data();
      if (x.poster || (x.posterDeclined || []).includes(url) || ((x.posterOffers || []).some(o => o.url === url))) continue;
      if (backfill && x.posterSkip) continue; // people who said No thanks under the old rules aren't re-asked for old posters
      fu = fu || await userDoc(f.uid);
      const offer = { url, from: uid, handle: handleOf(owner), fromShow: showId, date: show.date || "", venue: show.venue || "", at: Date.now() };
      await ref.update({ posterOffers: [...(x.posterOffers || []).filter(o => o && o.url !== url), offer].slice(-4) });
      const sum = L.showSummary(x, sid);
      await activity(f.uid, `poster_${uid}_${showId}_${sid}`, { type: "posterOffer", from: uid, owner: f.uid, fromHandle: handleOf(owner), fromName: nameOf(owner), show: sum, url });
      if (!backfill) await pushTo(f.uid, "posters", { title: `@${handleOf(owner)} added a tour poster`, body: `${L.showLine(sum)} · ${L.placeLine(sum)}. Want it on your copy?`, url: `./?go=poster&s=${encodeURIComponent(sid)}`, tag: "poster-" + sid }, fu);
      n++;
    }
  }
  // Beyond the crew: people who logged the same tour, when the poster is public. They get a short notice; the
  // sharer's @username shows only if they turned on "Show my username on posters I share" (Settings → Privacy).
  if (!backfill && L.LV[set.poster || "public"] >= L.LV.public && !L.isUpcoming(show.date, today)) n += await posterOffersPublic(uid, showId, show, owner, url).catch(e => { logger.warn("public poster offers", e.message); return 0; });
  return n;
}
// One-off: offer every poster that's already out there (Maintenance → poster-offers). No phone alerts.
async function backfillPosterOffers(){
  const users = await db.collection("users").get(); let n = 0, shows = 0;
  for (const u of users.docs) {
    const owner = u.data(); if (!owner || owner.suspended) continue;
    const idx = await db.doc(`users/${u.id}/meta/showIndex`).get(); if (!idx.exists) continue;
    for (const [sid, e] of Object.entries(idx.data().s || {})) {
      if (!e || !e.poster) continue; const d = await db.doc(`users/${u.id}/shows/${sid}`).get(); if (!d.exists) continue;
      shows++; n += await posterOffers(u.id, sid, d.data(), owner, { backfill: true });
    }
  }
  return { posters: shows, offers: n };
}
async function posterOffersPublic(uid, showId, show, owner, url){
  const set = owner.settings || {}, credit = set.posterCredit === "show", crew = new Set((await friendsOf(uid)).map(f => f.uid)), mine = await CC.blocksOf(uid);
  const idx = await db.collectionGroup("meta").get(); let n = 0;
  for (const d of idx.docs) {
    if (d.id !== "showIndex") continue; const other = d.ref.path.split("/")[1]; if (!other || other === uid || crew.has(other) || mine.has(other)) continue;
    const hits = Object.entries((d.data() || {}).s || {}).filter(([, e]) => e && !e.poster && sameTour(show, e)); if (!hits.length) continue;
    const ou = await userDoc(other); if (!ou || ou.suspended || ((ou.settings || {}).posterOffersFrom === "crew") || await CC.blockedEither(uid, other)) continue;
    for (const [sid] of hits.slice(0, 3)) {
      const ref = db.doc(`users/${other}/shows/${sid}`), sd = await ref.get(); if (!sd.exists) continue; const x = sd.data();
      if (x.poster || (x.posterDeclined || []).includes(url) || (x.posterOffers || []).some(o => o.url === url)) continue;
      const offer = { url, ...(credit ? { from: uid, handle: handleOf(owner) } : { anon: true }), fromShow: credit ? showId : "", date: show.date || "", venue: show.venue || "", at: Date.now(), outside: true };
      await ref.update({ posterOffers: [...(x.posterOffers || []).filter(o => o && o.url !== url), offer].slice(-4) });
      const sum = L.showSummary(x, sid);
      await activity(other, `poster_pub_${showId}_${sid}`, { type: "posterOffer", ...(credit ? { from: uid, fromHandle: handleOf(owner), fromName: nameOf(owner) } : { anon: true }), owner: other, show: sum, url });
      await pushTo(other, "posters", { title: "A tour poster is available", body: `${L.showLine(sum)} · ${L.placeLine(sum)}. ${credit ? `@${handleOf(owner)} shared it.` : "Someone who was there shared it."} Want it?`, url: `./?go=poster&s=${encodeURIComponent(sid)}`, tag: "poster-" + sid }, ou);
      n++;
    }
  }
  return n;
}
module.exports.posterOffersPublic = posterOffersPublic;
module.exports.posterOffers = posterOffers; module.exports.backfillPosterOffers = backfillPosterOffers; module.exports._sameTour = sameTour;

/* ---------- Moderation (admin only): report queue, suspend / unsuspend, remove a profile photo ---------- */
async function adminReports(){
  const open = await db.collection("reports").orderBy("at", "desc").limit(100).get();
  const rows = open.docs.map(d => ({ id: d.id, ...d.data() })).filter(r => !r.status);
  const uids = [...new Set(rows.flatMap(r => [r.by, r.target]))], users = {};
  await Promise.all(uids.map(async u => { const x = await userDoc(u); users[u] = x ? { handle: handleOf(x), name: nameOf(x), photo: x.photoURL || "", suspended: !!x.suspended } : { handle: "deleted", name: "Deleted account" }; }));
  const susp = await db.collection("users").where("suspended", "==", true).limit(100).get();
  return {
    reports: rows.map(r => ({ id: r.id, reason: r.reason || "", note: r.note || "", quote: r.quote || "", canDelete: !!(r.quote && REPORT_PATH.test(String(r.path || ""))), at: r.at && r.at.toMillis ? r.at.toMillis() : null, by: { uid: r.by, ...users[r.by] }, target: { uid: r.target, ...users[r.target] },
      count: rows.filter(x => x.target === r.target).length })),
    suspended: susp.docs.map(d => ({ uid: d.id, handle: handleOf(d.data()), name: nameOf(d.data()), photo: d.data().photoURL || "", since: d.data().suspendedAt || null }))
  };
}
async function adminAct(b, adminUid){
  const act = String(b.act || ""), target = String(b.target || ""), id = String(b.id || "");
  const closeReports = async how => { const q = await db.collection("reports").where("target", "==", target).get(); const bt = db.batch(); q.docs.filter(d => !d.data().status).forEach(d => bt.set(d.ref, { status: how, doneAt: Date.now() }, { merge: true })); await bt.commit(); };
  if (act === "dismiss") { if (!id) return { error: "no report" }; await db.doc(`reports/${id}`).set({ status: "dismissed", doneAt: Date.now() }, { merge: true }); return { ok: true }; }
  if (act === "deleteItem") { const r = id ? await db.doc(`reports/${id}`).get() : null; if (!r || !r.exists || !REPORT_PATH.test(String(r.data().path || ""))) return { error: "nothing to delete" };
    await db.doc(r.data().path).delete(); await r.ref.set({ status: "deleted", doneAt: Date.now() }, { merge: true }); return { ok: true }; }
  if (!target || target === adminUid) return { error: "can't do that to this account" };
  if (act === "suspend") {
    await getAuth().updateUser(target, { disabled: true }); await getAuth().revokeRefreshTokens(target);
    await db.doc(`users/${target}`).set({ suspended: true, suspendedAt: Date.now() }, { merge: true }); await closeReports("suspended"); return { ok: true };
  }
  if (act === "unsuspend") {
    await getAuth().updateUser(target, { disabled: false });
    await db.doc(`users/${target}`).set({ suspended: false }, { merge: true }); return { ok: true };
  }
  if (act === "clearPhoto") { await db.doc(`users/${target}`).set({ photoURL: "" }, { merge: true }); await closeReports("photo removed"); return { ok: true }; }
  return { error: "unknown action" };
}
module.exports.adminReports = adminReports; module.exports.adminAct = adminAct;

/* ---------- Admin page ----------
   Everything the site owner needs in one call: who uses Pit Log and which screens, what's being tracked
   (bands, venues, songs, photos and the storage they take, with a rough monthly cost), past nights that are
   still missing a setlist, and health checks. Only for the admin account. */
const PRICE = { gbMonth: 0.026, freeGb: 5, gbDownload: 0.12, freeDownloadGb: 100, viewsPerMonth: 2 }; // Firebase Blaze list prices (storage bucket in us-central1)
async function rememberAdmin(uid){ try { await db.doc("admin/meta").set({ uids: FieldValue.arrayUnion(uid) }, { merge: true }); } catch (_) {} }
const ukOf = uid => crypto.createHash("sha256").update("pitlog-u|" + uid).digest("hex").slice(0, 24);
const nightId = x => crypto.createHash("sha256").update([x.date, nb(L.lineup(x)[0]), vKey(x.venue)].join("|")).digest("hex").slice(0, 20);
const hasSongs = x => x.songs && typeof x.songs === "object" && Object.values(x.songs).some(a => Array.isArray(a) && a.length);
/* Stand-ins: a band's setlist from another night, kept in slFrom[band]. auto = put there from the Admin page (those can be
   changed or taken back there); one the owner picked, or removed (slNo), is theirs and is left alone. */
const keyIn = (o, b) => Object.keys(o || {}).find(k => nb(k) === nb(b));
const bandSongs = (x, b) => { const k = keyIn(x.songs, b); return k && Array.isArray(x.songs[k]) && x.songs[k].length ? x.songs[k] : null; };
const ownSongs = x => Object.keys(x.songs || {}).some(b => bandSongs(x, b) && !keyIn(x.slFrom, b)); // from the night itself, not a stand-in
const autoFrom = (x, b) => { const k = keyIn(x.slFrom, b); return !!(k && x.slFrom[k] && x.slFrom[k].auto); };
const wantsBand = (x, b) => L.lineup(x).slice(0, 6).some(l => nb(l) === nb(b)) && !(x.slNo || []).some(n => nb(n) === nb(b)) && !bandSongs(x, b);
// Any songs from the night itself (auto stand-ins don't count, so the daily job still looks for the real ones)?
const realSongs = x => Object.entries(x.songs || {}).some(([b, l]) => !autoFrom(x, b) && Array.isArray(l) && l.length);
function withBand(x, b, list, from, songs0 = x.songs || {}, from0 = x.slFrom || {}){
  const songs = { ...songs0 }, slFrom = { ...from0 }; for (const o of [songs, slFrom]) { const k = keyIn(o, b); if (k) delete o[k]; }
  const name = L.lineup(x).find(l => nb(l) === nb(b)) || b; if (list) songs[name] = list; if (from) slFrom[name] = from; return [songs, slFrom];
}
async function allUserShows(){
  const all = await db.collectionGroup("shows").get(), by = new Map();
  for (const d of all.docs) { const m = /^users\/([^/]+)\/shows\//.exec(d.ref.path || ""); if (!m) continue; (by.get(m[1]) || by.set(m[1], []).get(m[1])).push({ id: d.id, path: d.ref.path, x: d.data() }); }
  return by;
}
// Every band in anyone's log: its usual spelling, how many shows and how many people.
async function bandNames(by){
  const m = new Map(); for (const [uid, list] of by || await allUserShows()) for (const { x } of list) for (const b of L.lineup(x)) { const k = ART.keyOf(b); if (!k) continue; const e = m.get(k) || { sp: new Map(), shows: 0, people: new Set() }; e.shows++; e.people.add(uid); e.sp.set(b, (e.sp.get(b) || 0) + 1); m.set(k, e); }
  for (const e of m.values()) e.name = [...e.sp].sort((a, b) => b[1] - a[1])[0][0]; return m;
}
// Nights (date + headliner + venue) in the past that nobody's copy has a setlist for. Nights checked and not found
// on setlist.fm in the last 30 days are listed separately so they don't clog the queue.
async function setlistQueue(byUser, users){
  const today = L.todayET(), nights = new Map();
  for (const [uid, list] of byUser) for (const { path, x } of list) {
    if (!x.date || x.date >= today || !L.lineup(x).length) continue;
    const id = nightId(x), n = nights.get(id) || { id, date: x.date, bands: [], venue: x.venue || "", city: x.city || "", paths: [], people: [], has: false };
    if (ownSongs(x)) n.has = true; if (!hasSongs(x)) { n.paths.push(path); if (!n.people.includes(uid)) n.people.push(uid); }
    for (const b of L.lineup(x)) if (!n.bands.some(o => nb(o) === nb(b))) n.bands.push(b);
    nights.set(id, n);
  }
  const checks = await db.collection("adminSetlist").get(), checked = new Map(checks.docs.map(d => [d.id, d.data()]));
  const todo = [], none = [];
  for (const n of nights.values()) {
    if (!n.paths.length) continue;
    const c = checked.get(n.id), row = { id: n.id, date: n.date, bands: n.bands.slice(0, 6), venue: n.venue, city: n.city, copies: n.paths.length, who: n.people.slice(0, 6).map(u => handleOf(users.get(u))), borrow: n.has };
    if (c && c.status === "none" && Date.now() - (c.at || 0) < 30 * 864e5) none.push({ ...row, checkedAt: c.at }); else todo.push(row);
  }
  todo.sort((a, b) => b.date.localeCompare(a.date)); none.sort((a, b) => b.date.localeCompare(a.date));
  // Paths are kept server-side for the Get setlist button (the browser only sends the night's id).
  const keep = {}; for (const n of nights.values()) if (n.paths.length) keep[n.id] = { date: n.date, bands: n.bands.slice(0, 6), paths: n.paths.slice(0, 60), from: n.has };
  await db.doc("admin/setlistQueue").set({ at: Date.now(), nights: keep });
  // Single bands still without a setlist, on nights that have been checked (or have one for the rest of the bill).
  const waiting = new Set(todo.map(n => n.id)), gm = new Map();
  for (const [uid, list] of byUser) for (const { path, x } of list) {
    if (!x.date || x.date >= today || x.cancelled || x.unsure || L.isFest(x) || !L.lineup(x).length) continue; const nid = nightId(x); if (waiting.has(nid)) continue;
    for (const b of L.lineup(x).slice(0, 6)) { const id = `${nid}_${nb(b) || "x"}`.slice(0, 120), g = gm.get(id) || { id, date: x.date, band: b, venue: x.venue || "", city: x.city || "", paths: [], people: [], real: "" };
      if (wantsBand(x, b)) { g.paths.push(path); if (!g.people.includes(uid)) g.people.push(uid); } else if (bandSongs(x, b) && !keyIn(x.slFrom, b)) g.real = path; gm.set(id, g); }
  }
  const open = [...gm.values()].filter(g => g.paths.length).sort((a, b) => b.date.localeCompare(a.date)), gaps = [], noNear = [], keepG = {};
  for (const g of open.slice(0, 1500)) { keepG[g.id] = { date: g.date, band: g.band, paths: g.paths.slice(0, 40), real: g.real };
    const c = checked.get("near_" + g.id), row = { id: g.id, date: g.date, band: g.band, venue: g.venue, city: g.city, copies: g.paths.length, who: g.people.slice(0, 6).map(u => handleOf(users.get(u))) };
    (c && c.status === "none" && Date.now() - (c.at || 0) < 30 * 864e5 ? noNear : gaps).push(row); }
  await db.doc("admin/setlistGaps").set({ at: Date.now(), gaps: keepG });
  return { todo, none, gaps, noNear };
}
/* One band's missing setlist, from another night. Checks the night itself first; only when that isn't on setlist.fm does
   it use another one: the closest date, or `date` when one was picked. look = just list the choices. off = take it back. */
async function adminNear(key, { id, date, look, off } = {}){
  const doc0 = await db.doc("admin/setlistGaps").get(), g = doc0.exists && (doc0.data().gaps || {})[String(id || "")];
  if (!g) return { error: "That one isn't in the list anymore. Refresh the page." };
  const put = async (list, from) => { let n = 0; for (const p of g.paths) { const ref = db.doc(p), d = await ref.get(); if (!d.exists) continue; const x = d.data(); if (!(list ? wantsBand(x, g.band) || autoFrom(x, g.band) : autoFrom(x, g.band))) continue;
    const [songs, slFrom] = withBand(x, g.band, list, from); await ref.update({ songs, slFrom }); n++; } return n; };
  if (off) return { removed: await put(null, null) };
  if (!key || key === "none") return { error: "setlist.fm key isn't set" };
  const used = await slfmToday(); if (used.out || used.n >= SL_DEEP_CAP) return { error: `Stopped at ${used.n} setlist.fm calls today, so setlists and band pages keep working. Pick it up again after 7 PM Eastern.`, limit: true };
  try {
    if (!look && !date) {
      let list = null; if (g.real) { const r = await db.doc(g.real).get(); list = r.exists && !keyIn(r.data().slFrom, g.band) ? bandSongs(r.data(), g.band) : null; }
      if (!list) { const c = await S.cachedSetlist(db, key, g.band, g.date); list = c.setlist && c.setlist.songs && c.setlist.songs.length ? c.setlist.songs : null; }
      if (list) return { original: true, songs: list.length, updated: await put(list, null) };
    }
    const near = await S.nearbySetlists(db, key, g.band, g.date), gap = x => L.daysBetween(g.date, x.date), picks = ((near && near.picks) || []).slice().sort((a, b) => Math.abs(gap(a)) - Math.abs(gap(b)));
    if (!picks.length) { await db.doc(`adminSetlist/near_${id}`).set({ status: "none", at: Date.now() }); return { none: true }; }
    if (look) return { picks: picks.map(x => ({ date: x.date, venue: x.venue || "", city: x.city || "", tour: x.tour || "", n: x.songs.length, songs: x.songs.slice(0, 40), gap: gap(x) })) };
    const x = date ? picks.find(p => p.date === date) : picks[0]; if (!x) return { error: "That night isn't one of the choices anymore." };
    const updated = await put(x.songs, { date: x.date, venue: x.venue || "", city: x.city || "", tour: x.tour || "", url: x.url || "", auto: true });
    return { from: { date: x.date, venue: x.venue || "", city: x.city || "", tour: x.tour || "", gap: gap(x) }, songs: x.songs.length, updated };
  } catch (e) { logger.warn("adminNear", e.message); return { error: e.message || "Couldn't reach setlist.fm", limit: !!e.daily }; }
}
module.exports.adminNear = adminNear;
async function adminSetlistNight(key, id, recheck){
  if (!key || key === "none") return { error: "setlist.fm key isn't set" };
  const q = await db.doc("admin/setlistQueue").get(), n = q.exists && (q.data().nights || {})[id];
  if (!n) return { error: "That night isn't in the queue anymore. Refresh the page." };
  const songs = {}; let url = "", calls = 0;
  // Someone already has this night's setlist: copy theirs instead of asking setlist.fm.
  if (n.from) { const any = await allUserShows(); for (const list of any.values()) for (const { x } of list) if (x.date === n.date && ownSongs(x) && nightId(x) === id) { for (const [b, l] of Object.entries(x.songs)) if (!keyIn(x.slFrom, b) && Array.isArray(l) && l.length) songs[b] = l; url = x.setlistUrl || ""; } }
  if (!Object.keys(songs).length) for (const band of n.bands) {
    const c = await S.cachedSetlist(db, key, band, n.date).catch(() => ({})); // "not found" answers are only cached 12 hours, so a re-check asks again
    if (c && !c.cached) calls++;
    if (c && c.setlist && c.setlist.songs && c.setlist.songs.length) { songs[band] = c.setlist.songs; url = url || c.setlist.url || ""; }
  }
  let updated = 0;
  if (Object.keys(songs).length) for (const p of n.paths) { const ref = db.doc(p), d = await ref.get(); if (d.exists && !hasSongs(d.data())) { await ref.update({ songs, setlistUrl: url, setlistAuto: true }); updated++; } }
  await db.doc(`adminSetlist/${id}`).set({ status: Object.keys(songs).length ? "found" : "none", at: Date.now(), bands: Object.keys(songs).length, updated });
  // Bands on the bill that still have nothing can take another night's setlist (adminNear).
  const gaps = [], add = {};
  for (const p of n.paths) { const d = await db.doc(p).get(), x = d.exists && d.data(); if (!x || x.cancelled || x.unsure || L.isFest(x)) continue;
    for (const b of L.lineup(x).slice(0, 6)) if (wantsBand(x, b)) { const gid = `${id}_${nb(b) || "x"}`.slice(0, 120); if (!add[gid]) { add[gid] = { date: n.date, band: b, paths: [], real: "" }; gaps.push({ id: gid, band: b }); } add[gid].paths.push(p); } }
  if (gaps.length) await db.doc("admin/setlistGaps").set({ gaps: add }, { merge: true });
  return { found: Object.keys(songs).length, songs: Object.values(songs).reduce((a, x) => a + x.length, 0), updated, calls, gaps: gaps.map(g => ({ ...g, copies: add[g.id].paths.length })) };
}
async function adminOverview(){
  const [usersSnap, byUser] = await Promise.all([db.collection("users").get(), allUserShows()]);
  const users = new Map(usersSnap.docs.map(d => [d.id, d.data()]));
  // Storage: every file under users/<uid>/, by kind (from the file name).
  const bytes = new Map(), kinds = {};
  try {
    const [files] = await getStorage().bucket(BUCKET).getFiles({ prefix: "users/" });
    for (const f of files) { const m = /^users\/([^/]+)\/(?:shows\/[^/]+\/)?([a-z]+)/.exec(f.name); if (!m) continue; const n = Number(f.metadata && f.metadata.size) || 0;
      const k = { photos: "photo", photo: "photo", merch: "merch", poster: "poster", video: "video", thumb: "thumb" }[m[2]] || "other";
      const b = bytes.get(m[1]) || { total: 0 }; b.total += n; b[k] = (b[k] || 0) + n; bytes.set(m[1], b); kinds[k] = (kinds[k] || 0) + n; }
  } catch (e) { logger.warn("admin storage", e.message); }
  // Use: people docs from the last 30 days carry a scrambled account key and screens used.
  const today = L.todayET(), days = []; for (let i = 29; i >= 0; i--) days.push(L.addDays(today, -i));
  const use = new Map();
  await Promise.all(days.map(async day => { const ps = await db.collection(`traffic/${day}/p`).get().catch(() => ({ docs: [] }));
    for (const d of ps.docs) { const x = d.data(); if (!x.uk) continue; const u = use.get(x.uk) || { days: new Set(), last: "", scr: {} }; u.days.add(day); if (day > u.last) u.last = day;
      for (const [k, v] of Object.entries(x.scr || {})) u.scr[k] = (u.scr[k] || 0) + (Number(v) || 0); use.set(x.uk, u); } }));
  const pushers = new Set(); try { const ps = await db.collectionGroup("push").get(); for (const d of ps.docs) { const m = /^users\/([^/]+)\/push\//.exec(d.ref.path || ""); if (m) pushers.add(m[1]); } } catch (_) {}
  // Crew counts.
  const fr = await db.collection("friendRequests").where("status", "==", "accepted").get(), crew = new Map();
  for (const d of fr.docs) { const r = d.data(); for (const u of [r.from, r.to]) crew.set(u, (crew.get(u) || 0) + 1); }
  const allBands = new Map(), allVenues = new Map(), allSongs = new Map(); let songPlays = 0;
  const media = { photos: 0, videos: 0, posters: 0, merch: 0 };
  const people = [];
  for (const [uid, u] of users) {
    const list = byUser.get(uid) || [], mine = { shows: list.length, upcoming: 0, photos: 0, videos: 0, posters: 0, merch: 0, songs: 0, bands: new Set(), venues: new Set(), setlists: 0 };
    for (const { x } of list) {
      if (x.date && x.date >= today) mine.upcoming++;
      for (const m of (Array.isArray(x.photos) ? x.photos : [])) { if (m && m.type === "video") mine.videos++; else mine.photos++; }
      mine.merch += (Array.isArray(x.merch) ? x.merch.length : 0); if (x.poster) mine.posters++;
      if (hasSongs(x)) mine.setlists++;
      // Each band, venue and song keeps the shows it came from, so the admin page can show who and which shows.
      const hit = extra => ({ uid, date: x.date || "", band: L.lineup(x)[0] || "", venue: x.venue || "", ...extra });
      for (const b of L.lineup(x)) { const k = nb(b); if (!k) continue; mine.bands.add(k); const e = allBands.get(k) || { name: b, spell: new Map(), shows: 0, people: new Set(), hits: [] }; e.shows++; e.people.add(uid); e.spell.set(b, (e.spell.get(b) || 0) + 1); if (e.hits.length < 150) e.hits.push(hit({ as: b })); allBands.set(k, e); }
      const vk = vKey(x.venue); if (vk) { mine.venues.add(vk); const e = allVenues.get(vk) || { name: x.venue, spell: new Map(), shows: 0, people: new Set(), city: x.city || "", hits: [] }; e.shows++; e.people.add(uid); e.spell.set(x.venue, (e.spell.get(x.venue) || 0) + 1); if (e.hits.length < 150) e.hits.push(hit({ as: x.venue })); allVenues.set(vk, e); }
      for (const [sb, arr] of Object.entries(x.songs || {})) if (Array.isArray(arr)) for (const sg of arr) { const raw = String((sg && (sg.name || sg)) || "").trim(), t = raw.toLowerCase(); if (!t) continue; mine.songs++; songPlays++;
        // One entry per band + song: "Oblivion" by Aviana and by Mastodon are different songs.
        const sk = nb(sb) + "|" + t, e = allSongs.get(sk) || { name: raw, band: sb, n: 0, people: new Set(), hits: [] }; e.n++; e.people.add(uid); if (e.hits.length < 150) e.hits.push(hit({ by: sb })); allSongs.set(sk, e); }
    }
    for (const k of Object.keys(media)) media[k] += mine[k];
    const b = bytes.get(uid) || { total: 0 }, gb = b.total / 1e9, us = use.get(ukOf(uid));
    const cost = gb * PRICE.gbMonth + gb * PRICE.viewsPerMonth * PRICE.gbDownload;
    let joined = null; const snapDoc = usersSnap.docs.find(d => d.id === uid); if (snapDoc && snapDoc.createTime) joined = snapDoc.createTime.toMillis();
    people.push({ uid, handle: handleOf(u), name: nameOf(u), photo: u.photoURL || "", joined, suspended: !!u.suspended, pushOn: pushers.has(uid),
      last: us ? us.last : "", days30: us ? us.days.size : 0, scr: us ? us.scr : {}, crew: crew.get(uid) || 0,
      shows: mine.shows, upcoming: mine.upcoming, photos: mine.photos, videos: mine.videos, posters: mine.posters, merch: mine.merch, setlists: mine.setlists, songs: mine.songs,
      bands: mine.bands.size, venues: mine.venues.size, bytes: b.total, byKind: b, cost: Math.round(cost * 1000) / 1000 });
  }
  const totalGb = [...bytes.values()].reduce((a, b) => a + b.total, 0) / 1e9;
  const handledMap = await db.doc("admin/handled").get().then(d => (d.exists && d.data().items) || {}).catch(() => ({}));
  const hitsOut = h => h.slice().sort((a, b) => b.date.localeCompare(a.date)).map(x => ({ ...x, handle: handleOf(users.get(x.uid)), uid: undefined }));
  const top = (m, n) => [...m.values()].sort((a, b) => b.people.size - a.people.size || b.shows - a.shows).slice(0, n).map(e => ({ name: e.name, shows: e.shows, people: e.people.size, city: e.city || "", hits: hitsOut(e.hits) }));
  // Why two spellings were grouped: the difference is often invisible in a list (capital letters, a stray space).
  const why = (a, b) => { if (a === b) return ""; if (a.toLowerCase() === b.toLowerCase()) return "capital letters";
    if (a.trim() !== a || /\s{2,}/.test(a) || a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim()) return "extra spaces";
    if (/^the\s/i.test(a) !== /^the\s/i.test(b)) return "“The” in front";
    if (a.normalize("NFKD").replace(/[\u0300-\u036f]/g, "") === b.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")) return "accents";
    return "punctuation or symbols"; };
  // Handled spelling groups come back if a new spelling shows up (the key lists every spelling).
  const dupes = (m, kind) => [...m.values()].filter(e => e.spell.size > 1).sort((a, b) => b.shows - a.shows).slice(0, 30).map(e => { const sp = [...e.spell.entries()].sort((a, b) => b[1] - a[1]);
    const key = `spell:${kind}:` + crypto.createHash("sha256").update(sp.map(([x]) => x).sort().join("\u0001")).digest("hex").slice(0, 16);
    return { key, handled: !!handledMap[key], ...(kind === "venue" && e.city ? { city: e.city } : {}), spellings: sp.map(([s, n], i) => ({ s, n, why: i ? why(s, sp[0][0]) : "" })), hits: hitsOut(e.hits) }; });
  let noLogo = 0, bandsAll = 0; try { const bl = await ART.list(await bandNames(byUser)); bandsAll = bl.length; noLogo = bl.filter(b => !b.logo && !b.hideLogo).length; } catch (e) { logger.warn("admin bands", e.message); }
  const { todo, none, gaps, noNear } = await setlistQueue(byUser, users);
  // Items marked "handled" on the admin page stay out of the counts (they're still listed, folded away).
  const handled = handledMap;
  const dupShows = dupListings(byUser, users).map(x => ({ ...x, key: "dup:" + x.uid + ":" + x.shows.map(e => e.id).sort().join("+") })).map(x => ({ ...x, handled: !!handled[x.key] }));
  // Health.
  const ac = await Promise.all(days.slice(-7).map(d => db.doc(`appCheck/${d}`).get().then(x => ({ day: d, ...(x.exists ? x.data() : {}) })).catch(() => ({ day: d }))));
  const caps = (await db.collection("limits").where("day", "==", today).get().catch(() => ({ docs: [] }))).docs.map(d => d.data())
    .flatMap(x => Object.entries(CAPS).filter(([k, cap]) => (x[k] || 0) >= cap).map(([k]) => ({ who: handleOf(users.get(x.uid)), kind: k, n: x[k] })));
  const errs7 = (await db.collection("errors").where("at", ">=", new Date(Date.now() - 7 * 864e5)).limit(500).get().catch(() => ({ docs: [] }))).docs.map(d => d.data());
  const errs = errs7.filter(e => e.at && e.at.toMillis && e.at.toMillis() >= Date.now() - 864e5);
  // A handled error comes back only if it happens again after you marked it.
  const errorGroups = errorReport(errs7, users).map(g => ({ ...g, handled: !!handled["err:" + g.key] && handled["err:" + g.key] >= g.last }));
  const months = await db.doc("catalogMeta/months").get();
  const reps = await db.collection("reports").orderBy("at", "desc").limit(100).get();
  const openReports = reps.docs.filter(d => !d.data().status).length;
  const errOpen = errs.filter(e => { const k = String(e.msg || "").split("\n")[0].slice(0, 200).replace(/\d+/g, "#"); const h = handled["err:" + k]; return !(h && e.at && e.at.toMillis && h >= e.at.toMillis()); });
  const tourAsks = (await db.collection("tourRequests").get().catch(() => ({ size: 0 }))).size;
  const pulse = { at: Date.now(), setlists: todo.length, reports: openReports, errors: errOpen.length, caps: caps.length, dupShows: dupShows.filter(x => !x.handled).length, tourAsks };
  await db.doc("admin/pulse").set(pulse);
  return {
    people: people.sort((a, b) => (b.last || "").localeCompare(a.last || "") || b.shows - a.shows),
    totals: { users: users.size, shows: [...byUser.values()].reduce((a, l) => a + l.length, 0), bands: allBands.size, venues: allVenues.size, songs: allSongs.size, songPlays, ...media,
      gb: Math.round(totalGb * 1000) / 1000, kinds, active7: people.filter(p => p.last && p.last >= L.addDays(today, -6)).length, active30: people.filter(p => p.last).length },
    cost: { storage: Math.max(0, totalGb - PRICE.freeGb) * PRICE.gbMonth, download: Math.max(0, totalGb * PRICE.viewsPerMonth - PRICE.freeDownloadGb) * PRICE.gbDownload, listStorage: totalGb * PRICE.gbMonth, listDownload: totalGb * PRICE.viewsPerMonth * PRICE.gbDownload, price: PRICE },
    topBands: top(allBands, 25), topVenues: top(allVenues, 25), topSongs: [...allSongs.values()].sort((a, b) => b.n - a.n || b.people.size - a.people.size).slice(0, 25).map(e => ({ s: e.name, band: e.band, n: e.n, people: e.people.size, hits: hitsOut(e.hits) })),
    bandDupes: dupes(allBands, "band"), venueDupes: dupes(allVenues, "venue"), dupShows,
    noLogo, bandsAll,
    setlists: { todo: todo.slice(0, 400), todoCount: todo.length, none: none.slice(0, 200), noneCount: none.length, gaps: gaps.slice(0, 400), gapCount: gaps.length, noNear: noNear.slice(0, 200), noNearCount: noNear.length },
    health: { appCheck: ac, caps, errors: errOpen.length, errors7: errs7.length, errorGroups,
      catalog: months.exists ? months.data().updated : "", catalogFresh: months.exists && months.data().updated === today,
      catalogStates: months.exists ? Object.values(months.data().runs || {}).filter(d => d === today).length : 0, catalogTotal: C.ALL_STATES.length, openReports, suspended: people.filter(p => p.suspended).length },
    pulse
  };
}
// Daily: refresh the admin pulse and, when something needs a look, put one line in the admin's Activity.
async function adminDaily(){
  const r = await adminOverview(), p = r.pulse, bits = [];
  if (p.setlists) bits.push(`${p.setlists} past night${p.setlists > 1 ? "s" : ""} need a setlist`);
  if (p.reports) bits.push(`${p.reports} open report${p.reports > 1 ? "s" : ""}`);
  if (p.errors) bits.push(`${p.errors} app error${p.errors > 1 ? "s" : ""} today`);
  if (p.caps) bits.push(`${p.caps} daily limit hit${p.caps > 1 ? "s" : ""}`);
  if (p.dupShows) bits.push(`${p.dupShows} possible duplicate show${p.dupShows > 1 ? "s" : ""}`);
  if (p.tourAsks) bits.push(`${p.tourAsks} band tour histor${p.tourAsks > 1 ? "ies" : "y"} requested`);
  if (!bits.length) return p;
  const m = await db.doc("admin/meta").get();
  for (const uid of (m.exists ? m.data().uids || [] : [])) await activity(uid, `admin_${L.todayET()}`, { type: "admin", text: bits.join(" · ") });
  return p;
}
/* Possible duplicate listings: one person with two or more confirmed shows on the same day. Shows marked
   "Not confirmed / maybe" don't count (people can be interested in several the same night), nor shows the person
   already said aren't duplicates (dupOk). Same headliner twice is the strong case. */
/* Deep tour history, one step per call so the admin page can show progress and stop any time:
   start → pages (8 setlist.fm pages per step) → tours (3 tours per step) → done (saved for the band page). */
async function adminTourDeep({ band, step, fresh }){
  const key = SETLISTFM_API_KEY.value(); if (!key || key === "none") return { error: "setlist.fm isn't connected" };
  band = String(band || "").trim().slice(0, 120); const k = nb(band); if (!k) return { error: "Type a band" };
  const ref = db.doc(`admin_tourDeep/${k}`); let st = null;
  const used = await slfmToday();
  if (used.out) return { error: "setlist.fm's daily limit is used up (1,440 calls a day, shared by every feature). It resets at midnight UTC (7 PM Eastern).", limit: true, ...(await ref.get().then(d => d.exists ? deepProgress(JSON.parse(d.data().data)) : {}).catch(() => ({}))) };
  if (used.n >= SL_DEEP_CAP) return { error: `Deep pulls pause at ${SL_DEEP_CAP} setlist.fm calls a day (${used.n} used so far) so setlists and band pages keep working. They pick up again after midnight UTC (7 PM Eastern).`, limit: true };
  const usage = async n => { const u = db.doc(`limits/setlistfm_${L.todayET()}`); await u.set({ n: FieldValue.increment(n), day: L.todayET() }, { merge: true }); };
  try {
    // Start picks up an unfinished pull (from a Stop or an error) unless it's a fresh "Pull again".
    const prev = step === "start" ? await ref.get() : null, pst = prev && prev.exists ? JSON.parse(prev.data().data) : null;
    const unfinished = pst && !(pst.pages > 0 && pst.page >= pst.pages && pst.next >= pst.tours.length);
    if (step === "start" && unfinished && !fresh) return deepProgress(pst);
    if (step === "start") { st = await S.deepStart(key, band); if (!st) return { error: `setlist.fm has no artist called “${band}”` }; await usage(1); }
    else { const d = await ref.get(); if (!d.exists) return { error: "Start again" }; st = JSON.parse(d.data().data); const c0 = st.calls;
      if (st.pages === 0 || st.page < st.pages) await S.deepPages(key, st); else await S.deepTours(key, st);
      await usage(st.calls - c0); }
  } catch (e) { if (st) await ref.set({ data: JSON.stringify(st), at: Date.now() }); return { error: e.message || "setlist.fm error", ...(e.daily ? { limit: true } : {}), ...(st ? deepProgress(st) : {}) }; }
  const done = st.pages > 0 && st.page >= st.pages && st.next >= st.tours.length;
  await ref.set({ data: JSON.stringify(st), at: Date.now() });
  if (done) { const out = S.deepResult(st); await db.doc(`bandTours/${k}`).set({ at: Date.now(), deep: true, rule: TOUR_RULE, data: JSON.stringify(out) });
    // Let everyone who asked for this band know, then clear the request.
    const rq = await db.doc(`tourRequests/${k}`).get(); let told = 0;
    if (rq.exists) { for (const u of (rq.data().uids || [])) { try { await activity(u, `tourready_${k}`, { type: "tourReady", band: out.artist || band, partners: out.partners.length, tours: out.tours.length }); told++; } catch (_) {} } await rq.ref.delete(); }
    return { done: true, ...deepProgress(st), partners: out.partners.length, tours: out.tours.length, told }; }
  return deepProgress(st);
}
const deepProgress = st => ({ artist: st.artist, page: st.page, pages: st.pages, shows: st.nights.length, tour: st.next, toursTotal: st.tours.length, calls: st.calls });
// Bands for the deep pull list: everything logged on Pit Log, with whether it's been pulled already.
async function adminTourList(){
  const [byUser, tdocs, use] = await Promise.all([allUserShows(), db.collection("bandTours").get(), slfmToday()]);
  const bands = new Map();
  for (const list of byUser.values()) for (const { x } of list) for (const b of L.lineup(x)) { const k = nb(b); if (!k) continue; const e = bands.get(k) || { band: b, shows: 0, people: new Set() }; e.shows++; bands.set(k, e); }
  const pulled = new Map(tdocs.docs.map(d => { const v = d.data(); let n = 0, t = 0; try { const o = JSON.parse(v.data); n = (o.partners || []).length; t = (o.tours || []).length; } catch (_) {} return [d.id, { deep: !!v.deep, at: v.at || 0, partners: n, tours: t, ...(v.deep && (v.rule || 1) < TOUR_RULE ? { old: true } : {}) }]; }));
  // Bands people asked for go first (most-asked, then oldest ask), even ones nobody has logged.
  const reqs = await db.collection("tourRequests").get(), asked = new Map(reqs.docs.map(d => [d.id, d.data()]));
  for (const [k, r] of asked) if (!bands.has(k)) bands.set(k, { band: r.band, shows: 0 });
  const old = [...pulled.values()].filter(p => p.old).length;
  return { callsToday: use.n, limitOut: use.out, deepCap: use.cap, daily: use.daily, requests: asked.size, old,
    bands: [...bands.entries()].map(([k, e]) => { const r = asked.get(k); return { band: e.band, shows: e.shows, ...(pulled.get(k) || {}), ...(r ? { asks: (r.uids || []).length, askedAt: r.at || 0 } : {}) }; })
      .sort((a, b) => (b.asks ? 1 : 0) - (a.asks ? 1 : 0) || (b.asks || 0) - (a.asks || 0) || (a.askedAt || 0) - (b.askedAt || 0) || (b.old ? 1 : 0) - (a.old ? 1 : 0) || (a.deep ? 1 : 0) - (b.deep ? 1 : 0) || b.shows - a.shows).slice(0, 400) };
}
/* Possible duplicate listings for one person (shows marked "Not confirmed / maybe" and ones they said aren't
   duplicates are skipped):
   - two or more shows on the same day, and
   - shows within 3 days of each other that share a band, even if the venue, date or rest of the bill don't match
     (a typo'd date, a venue entered two ways, or one copy with openers and one without).
   Each comes with the reasons it was flagged. */
function dupListings(byUser, users){
  const out = [], dayN = d => Date.parse(d + "T12:00:00Z") / 864e5;
  for (const [uid, list] of byUser) {
    const sh = list.filter(({ x }) => x.date && !x.unsure && !x.dupOk && !L.isFest(x)).map(({ id, x }) => ({ id, date: x.date, lu: L.lineup(x), keys: L.lineup(x).map(nb).filter(Boolean), venue: x.venue || "", vk: vKey(x.venue) })).sort((a, b) => a.date.localeCompare(b.date));
    const seen = new Set();
    for (let i = 0; i < sh.length; i++) for (let j = i + 1; j < sh.length; j++) {
      const a = sh[i], b = sh[j], gap = Math.round(dayN(b.date) - dayN(a.date)); if (gap > 3) break;
      const shared = a.keys.filter(k => b.keys.includes(k));
      if (gap > 0 && !shared.length) continue;
      const k = [a.id, b.id].sort().join("|"); if (seen.has(k)) continue; seen.add(k);
      const why = [], sameHead = a.keys[0] && a.keys[0] === b.keys[0];
      if (sameHead) why.push("same headliner"); else if (shared.length) why.push(`both have ${a.lu.find(x => nb(x) === shared[0])}`);
      if (gap) why.push(`${gap} day${gap > 1 ? "s" : ""} apart`); else why.push("same day");
      if (a.vk && b.vk && a.vk !== b.vk) why.push("different venue"); else if (a.vk && a.vk === b.vk && a.venue !== b.venue) why.push("venue spelled differently");
      const onlyA = a.lu.filter(x => !b.keys.includes(nb(x))), onlyB = b.lu.filter(x => !a.keys.includes(nb(x)));
      if (shared.length && (onlyA.length || onlyB.length)) why.push(`bill differs (${[...onlyA, ...onlyB].slice(0, 3).join(", ")}${onlyA.length + onlyB.length > 3 ? "…" : ""} only on one)`);
      // How likely it's really a duplicate: same night + same headliner is near certain; back-to-back nights of the
      // same band at the same venue is most likely a two-night run.
      const run = gap >= 1 && sameHead && a.vk && a.vk === b.vk;
      const level = !gap && sameHead ? 3 : !gap && shared.length ? 2 : run ? 0 : shared.length ? (gap === 1 ? 2 : 1) : 1;
      if (run) why.push("could be a two-night run");
      out.push({ uid, handle: handleOf(users.get(uid)), date: a.date, date2: b.date, level, same: !gap && sameHead, why, shows: [a, b].map(e => ({ id: e.id, date: e.date, band: e.lu[0] || "", bill: e.lu.slice(0, 5), venue: e.venue })) });
    }
  }
  return out.sort((a, b) => b.level - a.level || b.date.localeCompare(a.date)).slice(0, 200);
}
/* App errors grouped by message, with what's needed to act on them: how many people, which builds, screens and
   browsers, first and last time, a sample of where in the code, and a plain-language read of common ones. */
function uaName(ua){ ua = String(ua || "");
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad|iPod/.test(ua) ? "iPhone" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Other";
  const br = /Instagram|FBAN|FBAV/.test(ua) ? "in-app browser" : /; wv\)/.test(ua) ? "app webview" : /EdgA?\//.test(ua) ? "Edge" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Firefox|FxiOS/.test(ua) ? "Firefox" : /CriOS|Chrome\//.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "browser";
  return `${os} · ${br}`; }
function errorHint(m){ m = String(m || "");
  if (/Loading chunk|dynamically imported module|Importing a module script failed|Unexpected token '<'/i.test(m)) return "An old copy of the app tried to load a file that a newer release replaced. It fixes itself on the next reload; nothing to do unless it keeps happening on the newest build.";
  if (/permission[- ]denied|Missing or insufficient permissions/i.test(m)) return "The database refused a read or write. Usually someone viewing something they no longer have access to (crew removed, signed out mid-action). Worth a look if it repeats for the same screen on the newest build.";
  if (/quota|exceeded/i.test(m)) return "The phone's storage for the site is full, or a service limit was hit.";
  if (/AbortError|The user aborted|cancel/i.test(m)) return "Something was cancelled (closed a page or picker mid-way). Harmless.";
  if (/NotAllowedError|Permission denied|denied permission/i.test(m)) return "The person said no to a browser permission (notifications, camera, location). Harmless.";
  if (/Cannot read propert|undefined is not an object|is not a function|is not defined|null is not an object/i.test(m)) return "A bug in the app code: something expected data that wasn't there. Send me the message, screen and build and I'll fix it.";
  if (/offline|unavailable|deadline|timeout|timed out/i.test(m)) return "A slow or dropped connection. Harmless unless it's constant.";
  return "Not a known pattern. Send me the message, screen and build and I'll look into it.";
}
function errorReport(errs, users){
  const g = new Map();
  for (const e of errs) {
    const msg = String(e.msg || "").split("\n")[0].slice(0, 200), k = msg.replace(/\d+/g, "#");
    const at = e.at && e.at.toMillis ? e.at.toMillis() : 0;
    const x = g.get(k) || { msg, n: 0, people: new Set(), builds: {}, screens: {}, where: {}, ua: {}, first: at, last: at, stack: "" };
    x.n++; if (e.uid) x.people.add(e.uid); x.first = Math.min(x.first || at, at); x.last = Math.max(x.last, at);
    const add = (o, v) => { if (v) o[v] = (o[v] || 0) + 1; };
    add(x.builds, String(e.build || "?")); add(x.screens, e.screen || ""); add(x.where, String(e.where || "").slice(0, 80)); add(x.ua, uaName(e.ua));
    if (!x.stack && (e.stack || String(e.msg || "").includes("\n"))) x.stack = String(e.stack || e.msg).slice(0, 600);
    g.set(k, x);
  }
  const top = o => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => ({ k, n }));
  return [...g.entries()].map(([key, x]) => ({ ...x, key })).sort((a, b) => b.last - a.last).slice(0, 20).map(x => ({ key: x.key, msg: x.msg, n: x.n, people: x.people.size, who: [...x.people].slice(0, 5).map(u => handleOf(users.get(u))),
    first: x.first, last: x.last, builds: top(x.builds), screens: top(x.screens), where: top(x.where), ua: top(x.ua), stack: x.stack, hint: errorHint(x.msg) }));
}
async function adminNudge({ uid, date }){ // date: the (first) day of the flagged pair
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(String(uid || "")) || !/^\d{4}-\d{2}-\d{2}$/.test(String(date || ""))) return { error: "bad request" };
  await activity(uid, `dup_${date}`, { type: "dupShows", date, text: "" });
  return { ok: true };
}
// Site-wide banner (config/announce, readable by everyone). Empty text clears it.
async function adminAnnounce(b){
  const text = String(b.text || "").trim().slice(0, 280), ref = db.doc("config/announce");
  if (!text) { await ref.set({ text: "", id: "", at: Date.now() }); return { ok: true, cleared: true }; }
  const link = /^https?:\/\//.test(String(b.link || "")) || /^\.\//.test(String(b.link || "")) ? String(b.link).slice(0, 300) : "";
  const doc = { id: String(Date.now()), text, link, linkText: String(b.linkText || "").trim().slice(0, 40), tone: b.tone === "warn" ? "warn" : "info",
    until: /^\d{4}-\d{2}-\d{2}$/.test(String(b.until || "")) ? b.until : "", at: Date.now() };
  await ref.set(doc); return { ok: true, announce: doc };
}
// Message everyone: Activity item, phone alert (Settings → "News from Pit Log") and/or email (can be turned off;
// every email has an unsubscribe link). test: only the admin who sent it.
async function adminBroadcast(b, adminUid){
  const title = String(b.title || "").trim().slice(0, 80), body = String(b.body || "").trim().slice(0, 600);
  if (!title || !body) return { error: "Add a title and a message" };
  const link = /^\.\/|^https:\/\//.test(String(b.link || "")) ? String(b.link).slice(0, 300) : "";
  const id = String(Date.now()), counts = { people: 0, activity: 0, push: 0, email: 0 };
  const targets = b.test ? [adminUid] : (await db.collection("users").get()).docs.filter(d => !d.data().suspended).map(d => d.id);
  for (const uid of targets) {
    const u = await userDoc(uid); if (!u) continue; counts.people++;
    if (b.activity !== false) { await activity(uid, `news_${id}`, { type: "news", title, text: body, link }); counts.activity++; }
    if (b.push) counts.push += await pushTo(uid, "news", { title, body: body.slice(0, 200), url: link && link.startsWith("./") ? link : "./?go=inbox", tag: "news-" + id }, u) ? 1 : 0;
    if (b.email) {
      const html = `<p style="margin:0 0 14px;line-height:1.5">${L.esc(body).replace(/\n/g, "<br>")}</p>`;
      if (await send(uid, "news", { subject: title, title, intro: "", body: html, button: link.startsWith("https://") ? { url: link, label: "Open" } : { url: L.SITE, label: "Open Pit Log" } })) counts.email++;
    }
  }
  if (!b.test) await db.collection("broadcasts").doc(id).set({ title, body, link, at: Date.now(), by: adminUid, ...counts, channels: { activity: b.activity !== false, push: !!b.push, email: !!b.email } });
  return { ok: true, test: !!b.test, ...counts };
}
// Rename every spelling of a band or venue to one, in everyone's shows (and their public copies).
/* Suggested spelling for a band or venue spelled more than one way, from outside sources:
   bands: setlist.fm (3 votes), Wikipedia/Wikidata (2), Ticketmaster listings in the catalog (1);
   venues: Ticketmaster (2), setlist.fm (2). Ties go to the spelling most people logged.
   Saved per group in adminSpell/{key}, so each is looked up once. Up to 6 new look-ups per request. */
let CAT_NAMES = null;
async function catalogNames(){
  if (CAT_NAMES && Date.now() - CAT_NAMES.at < 10 * 60e3) return CAT_NAMES;
  const bands = new Map(), venues = new Map(), add = (m, k, s, extra) => { if (!k || !s) return; const e = m.get(k) || new Map(); const id = s + (extra ? "\u0001" + extra : ""); e.set(id, (e.get(id) || 0) + 1); m.set(k, e); };
  const q = await db.collection("catalogMonths").get().catch(() => ({ docs: [] }));
  for (const d of q.docs) { let rows = []; try { rows = JSON.parse(d.data().data); } catch (_) {} for (const r of rows) { for (const b of (r.l || [])) add(bands, nb(b), String(b).trim()); add(venues, vKey(r.v), String(r.v || "").trim(), r.y || ""); } }
  return (CAT_NAMES = { at: Date.now(), bands, venues });
}
const tidy = s => String(s || "").replace(/\s+/g, " ").trim();
async function spellSuggest(g, key, quota){
  const sp = (g.spellings || []).map(x => ({ s: String(x.s || ""), n: Number(x.n) || 0 })).filter(x => x.s).slice(0, 8); if (!sp.length) return null;
  const cat = await catalogNames(), src = [];
  const top = m => m && m.size ? [...m.entries()].sort((a, b) => b[1] - a[1])[0][0] : "";
  if (g.kind === "band") {
    const k = nb(sp[0].s);
    if (key && quota.ok) { try { const a = await S.findArtist(key, sp[0].s); if (a && nb(a.name) === k) src.push({ src: "setlist.fm", name: tidy(a.name), w: 3 }); quota.used++; } catch (e) { if (e.daily) quota.ok = false; } }
    try { const w = await A.wikiName(sp[0].s); if (w && nb(w) === k) src.push({ src: "Wikipedia", name: tidy(w), w: 2 }); } catch (_) {}
    const t = top(cat.bands.get(k)); if (t) src.push({ src: "Ticketmaster", name: tidy(t), w: 1 });
  } else {
    const k = vKey(sp[0].s), city = String(g.city || "").split(",")[0].trim().toLowerCase();
    const m = cat.venues.get(k), here = m ? new Map([...m.entries()].filter(([id]) => !city || String(id.split("\u0001")[1] || "").toLowerCase().startsWith(city))) : null;
    const t = top(here && here.size ? here : null); if (t) src.push({ src: "Ticketmaster", name: tidy(t.split("\u0001")[0]), w: 2 });
    if (key && quota.ok) { try { const v = await S.findVenue(key, sp[0].s, g.city); if (v) src.push({ src: "setlist.fm", name: tidy(v.name), w: 2 }); quota.used++; } catch (e) { if (e.daily) quota.ok = false; } }
  }
  // Votes per exact spelling; the logged count breaks ties (and decides when no source knows it).
  const votes = new Map(); for (const x of src) votes.set(x.name, (votes.get(x.name) || 0) + x.w);
  const logged = new Map(); for (const x of sp) logged.set(tidy(x.s), (logged.get(tidy(x.s)) || 0) + x.n);
  const names = [...new Set([...votes.keys(), ...logged.keys()])].sort((a, b) => (votes.get(b) || 0) - (votes.get(a) || 0) || (logged.get(b) || 0) - (logged.get(a) || 0));
  const s = names[0];
  return { s, from: src.filter(x => x.name === s).map(x => x.src), others: src.filter(x => x.name !== s).map(x => ({ src: x.src, name: x.name })),
    basis: src.some(x => x.name === s) ? "sources" : "most-logged", inLog: sp.some(x => x.s === s), at: Date.now() };
}
async function adminSpell({ groups }){
  const list = (Array.isArray(groups) ? groups : []).filter(g => g && /^spell:(band|venue):[0-9a-f]{16}$/.test(String(g.key || ""))).slice(0, 60);
  const out = {}, todo = [];
  const docs = await Promise.all(list.map(g => db.doc(`adminSpell/${g.key.replace(/:/g, "_")}`).get().catch(() => null)));
  list.forEach((g, i) => { const d = docs[i]; if (d && d.exists) out[g.key] = d.data(); else todo.push(g); });
  const used = await slfmToday(), key = SETLISTFM_API_KEY.value(), quota = { ok: !used.out && used.n < SL_DEEP_CAP, used: 0 };
  for (const g of todo.slice(0, 6)) { g.kind = g.key.split(":")[1]; const r = await spellSuggest(g, key && key !== "none" ? key : "", quota).catch(() => null); if (!r) continue;
    out[g.key] = r; if (r.from.length || quota.ok) await db.doc(`adminSpell/${g.key.replace(/:/g, "_")}`).set(r); }
  return { sug: out, left: Math.max(0, todo.length - 6), quotaOut: !quota.ok };
}
async function adminMerge({ kind, to, from }){
  to = String(to || "").trim().slice(0, 120); const fromSet = new Set((Array.isArray(from) ? from : []).map(x => String(x)).filter(x => x && x !== to));
  if (!to || !fromSet.size || !["band", "venue"].includes(kind)) return { error: "Pick the spelling to keep" };
  const byUser = await allUserShows(); let changed = 0;
  for (const [uid, list] of byUser) for (const { id, path, x } of list) {
    const patch = {};
    if (kind === "band") {
      const lu = Array.isArray(x.lineup) ? x.lineup : [];
      if (lu.some(b => fromSet.has(b))) { const seen = new Set(); patch.lineup = lu.map(b => fromSet.has(b) ? to : b).filter(b => { const k = nb(b); if (seen.has(k)) return false; seen.add(k); return true; }); }
      for (const f of ["bandRatings", "songs"]) if (x[f] && typeof x[f] === "object" && Object.keys(x[f]).some(k => fromSet.has(k))) { const o = {}; for (const [k, v] of Object.entries(x[f])) o[fromSet.has(k) ? to : k] = o[fromSet.has(k) ? to : k] || v; patch[f] = o; }
    } else if (fromSet.has(x.venue)) patch.venue = to;
    if (!Object.keys(patch).length) continue;
    await db.doc(path).update(patch); changed++;
    const pub = db.doc(`publicShows/${uid}_${id}`); try { if ((await pub.get()).exists) await pub.update(Object.fromEntries(Object.entries(patch).filter(([k]) => k === "lineup" || k === "venue"))); } catch (_) {}
  }
  return { ok: true, changed };
}
// Everything in one JSON file: profiles (no emails or phone tokens), shows, crew links, plans. Daily backups
// and point-in-time recovery run on their own; this is a copy you can keep.
async function adminExport(){
  const [users, byUser, fr, plans] = await Promise.all([db.collection("users").get(), allUserShows(), db.collection("friendRequests").get(), db.collection("plans").get().catch(() => ({ docs: [] }))]);
  return { exportedAt: new Date().toISOString(), users: users.docs.map(d => ({ uid: d.id, profile: d.data(), shows: (byUser.get(d.id) || []).map(s => ({ id: s.id, ...s.x })) })),
    friendRequests: fr.docs.map(d => ({ id: d.id, ...d.data() })), plans: plans.docs.map(d => ({ id: d.id, ...d.data() })) };
}
module.exports.tourRequest = tourRequest; module.exports.adminTourDeep = adminTourDeep; module.exports.adminTourList = adminTourList; module.exports.adminSpell = adminSpell;
module.exports.adminMerge = adminMerge; module.exports.adminBroadcast = adminBroadcast; module.exports.adminAnnounce = adminAnnounce; module.exports.dupListings = dupListings;
module.exports.adminOverview = adminOverview; module.exports.ADMIN_SHA = ADMIN_EMAIL_SHA; module.exports.adminSetlistNight = adminSetlistNight; module.exports.adminDaily = adminDaily;

/* ---------- App Check (monitor mode) ----------
   The app sends an App Check token with each request once a site key is set. For now we only count requests with and
   without a valid token (appCheck/{day}) so enforcement can be switched on safely once nearly all requests pass. */
async function appCheckSeen(req, action){
  const t = req.headers["x-firebase-appcheck"]; let ok = false;
  if (t) { try { await getAppCheck().verifyToken(String(t)); ok = true; } catch (_) {} }
  try { await db.doc(`appCheck/${L.todayET()}`).set({ [ok ? "valid" : t ? "invalid" : "missing"]: FieldValue.increment(1) }, { merge: true }); } catch (_) {}
  return ok;
}
