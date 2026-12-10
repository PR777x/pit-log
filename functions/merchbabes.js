// MerchBabes link: keeps a person's upcoming shows in step between Pit Log and merchbabes.com.
// Only show listings cross over (date, lineup, venue, city, tour), upcoming and past. No crew, tags, notes, photos or "maybe" shows.
// MerchBabes keeps past ones as a private-ish history (folded away on profiles); upcoming ones mark the person going.
// Linking starts on MerchBabes (Settings → Connect Pit Log) and matches the same verified email on both sites.
// Links live in mbLinks/{uid}, which the app can't read or write (no Firestore rule allows it).
const crypto = require("crypto");
const L = require("./lib");

const MB_URL = "https://merchbabes.com/api/pitlog/sync";
const clip = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/** Why a show doesn't sync, or "" if it does. Crew Family copies sync once the owner said "Yes, keep it" (familyOk). */
function skipReason(s, uid){
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s.date || "")) return "noDate";
  if (s.unsure) return "maybe";
  if (s.addedBy && s.addedBy !== uid && !s.familyOk) return "family";
  if (!L.lineup(s).some(x => clip(x, 60))) return "noBand";
  return "";
}

/** The listing fields MerchBabes needs, or null if this show shouldn't sync ("maybe", unconfirmed Crew Family copy). */
function listing(s, uid){
  if (skipReason(s, uid)) return null;
  const lineup = L.lineup(s).map(x => clip(x, 60)).filter(Boolean).slice(0, 12);
  if (!lineup.length) return null;
  return { date: s.date, endDate: s.endDate || "", lineup, venue: clip(s.venue, 100), city: clip(s.city, 60), tour: clip(s.tour, 100) };
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Constant-time check of the shared secret MerchBabes sends as a bearer token. */
function authorized(req, secret){
  const m = String(req.headers.authorization || "").match(/^Bearer (.+)$/);
  if (!m || !secret || secret === "none") return false;
  const a = Buffer.from(m[1]), b = Buffer.from(secret);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Tells MerchBabes about one change. Never throws: a failed sync must not break saving a show. */
async function push(secret, body, fetchImpl = fetch){
  if (!secret || secret === "none") return false;
  try {
    const r = await fetchImpl(MB_URL, { method: "POST", headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return !!r.ok;
  } catch (_) { return false; }
}

/** Called from onShowWrite. Returns what it sent (for tests), or null. */
async function onShow(db, { uid, showId, before, after, secret, today, fetchImpl }){
  const link = await db.doc(`mbLinks/${uid}`).get();
  if (!link.exists) return null;
  const was = listing(before, uid), now = listing(after, uid);
  if (!now) return was ? (await push(secret, { op: "remove", pitlog_uid: uid, pitlog_show_id: showId }, fetchImpl), "remove") : null;
  if (!before && after && after.src === "merchbabes") return null; // MerchBabes just created it; nothing to echo
  if (was && same(was, now)) return null; // an edit that didn't touch the listing (notes, photos, setlist…)
  await push(secret, { op: "upsert", pitlog_uid: uid, pitlog_show_id: showId, show: now }, fetchImpl);
  return "upsert";
}

/** HTTPS handler for calls from MerchBabes' server. */
async function handle(db, auth, req, res, secret, today = L.todayET()){
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  if (!authorized(req, secret)) return res.status(401).json({ error: "not allowed" });
  const b = req.body || {}, op = String(b.op || "");

  if (op === "link") {
    const email = String(b.email || "").trim().toLowerCase();
    let au = null; try { au = await auth.getUserByEmail(email); } catch (_) {}
    if (!au || au.emailVerified === false) return res.status(404).json({ error: "no Pit Log account with that email" });
    await db.doc(`mbLinks/${au.uid}`).set({ mbUser: clip(b.mb_user, 64), at: Date.now() });
    const prof = (await db.doc(`users/${au.uid}`).get()).data() || {};
    return res.json({ pitlog_uid: au.uid, handle: prof.handle || "" });
  }

  const uid = clip(b.pitlog_uid, 128);
  const link = uid ? await db.doc(`mbLinks/${uid}`).get() : { exists: false };
  if (!link.exists) return res.status(404).json({ error: "not linked" });
  const mine = db.collection(`users/${uid}/shows`);

  if (op === "unlink") { await db.doc(`mbLinks/${uid}`).delete(); return res.json({ ok: true }); }

  if (op === "list") {
    // Everything logged (past and upcoming), newest first, capped so one huge log can't time out the link.
    const snap = await mine.get();
    const skipped = { maybe: 0, family: 0, noBand: 0, noDate: 0 };
    const shows = [];
    for (const d of snap.docs) {
      const why = skipReason(d.data(), uid);
      if (why) { skipped[why]++; continue; }
      shows.push({ id: d.id, ...listing(d.data(), uid) });
    }
    shows.sort((a, b) => b.date.localeCompare(a.date));
    return res.json({ shows: shows.slice(0, 3000), total: snap.docs.length, skipped });
  }

  if (op === "upsert") {
    const s = b.show || {}, mbId = clip(b.mb_show_id, 64);
    const row = { date: clip(s.date, 10), lineup: (Array.isArray(s.lineup) ? s.lineup : []).map(x => clip(x, 60)).filter(Boolean).slice(0, 12), venue: clip(s.venue, 100), city: clip(s.city, 60), tour: clip(s.tour, 100) };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date) || !row.lineup.length || !mbId) return res.status(400).json({ error: "bad show" });
    const day = (await mine.where("date", "==", row.date).get()).docs;
    const hit = day.find(d => d.data().mbShowId === mbId) || day.find(d => L.sameShow(row, d.data()));
    if (hit) { await hit.ref.set({ mbShowId: mbId }, { merge: true }); return res.json({ id: hit.id, created: false }); }
    const ref = mine.doc();
    await ref.set({ ...row, endDate: /^\d{4}-\d{2}-\d{2}$/.test(s.endDate || "") && s.endDate > row.date ? s.endDate : "", unsure: false, coHead: false, wentWith: [],
      src: "merchbabes", mbShowId: mbId, addedAt: Date.now() });
    return res.json({ id: ref.id, created: true });
  }

  if (op === "remove") {
    // Only takes away shows MerchBabes put there. Shows someone logged in Pit Log themselves stay.
    const mbId = clip(b.mb_show_id, 64);
    const snap = await mine.where("mbShowId", "==", mbId).get();
    let removed = 0;
    for (const d of snap.docs) { if (d.data().src === "merchbabes") { await d.ref.delete(); removed++; } else await d.ref.set({ mbShowId: "" }, { merge: true }); }
    return res.json({ removed });
  }
  return res.status(400).json({ error: "unknown op" });
}

module.exports = { listing, skipReason, authorized, push, onShow, handle, MB_URL };
