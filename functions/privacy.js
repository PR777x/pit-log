/* What crew members can read.
   Full shows stay readable only by their owner. Every time a show or a privacy setting changes, the server writes
   trimmed copies with only what the owner's settings allow:
     users/{uid}/crewShows/{id}   for the crew          users/{uid}/famShows/{id}   for Crew Family
     users/{uid}/meta/crewIndex   every crew copy in short form, in one small doc
     users/{uid}/crewTags/{who}   when "Who you went with" is hidden: the shows where that one person is tagged
     profiles/{uid}               the small card anyone signed in can see (name, username, photo, bio...)
   Fields are listed by name, so a field added later stays private until it's put on a list here. */
const L = require("./lib");
const DEFAULTS = { ticketCost: "crew", merchCost: "crew", notes: "crew", spot: "crew", upcoming: "crew" };
const LEVEL_KEYS = ["ticketCost", "merchCost", "photos", "poster", "ratings", "notes", "wentWith", "spot", "upcoming"];
const ok = (set, key, fam) => L.LV[(set || {})[key] || DEFAULTS[key] || "public"] >= (fam ? L.LV.family : L.LV.crew);
const BASE = ["date", "endDate", "venue", "city", "tour", "lineup", "coHead", "unsure", "fest", "festName", "watched", "bandDay", "linkId", "addedAt", "addedBy", "copiedFrom", "ticketUrl", "extra", "cancelled",
  "songs", "setlistUrl", "setlistAuto", "slFrom", "dupOk"];
const GROUPS = { ticketCost: ["ticket", "ticketQty", "ticketTotal"], merchCost: ["merchSpend"], ratings: ["rating", "pit", "best", "bandRatings", "ratedAt"],
  notes: ["notes", "highlight", "setlist"], wentWith: ["wentWith", "tagged", "taggedUids"], spot: ["spot", "miles"], photos: ["photos", "merch", "cover", "photosAt"], poster: ["poster", "posterAt"] };
const EMPTY = { photos: [], merch: [], wentWith: [], rating: 0, pit: 0, best: "", notes: "", highlight: "", setlist: "", spot: "", poster: null };

// A show is still "upcoming" until its last day is over where its owner is, so hiding upcoming shows also hides tonight's.
const lastDay = s => (s.endDate && s.endDate > (s.date || "") ? s.endDate : s.date || "");
const dayFor = user => { try { return L.localParts(((user && user.settings) || {}).tz || "America/New_York").date; } catch (_) { return L.todayET(); } };
// One show as the crew (or family) may see it, or null when it's hidden from them entirely.
function crewCopy(s, set, fam, today){
  if (!s) return null;
  if (lastDay(s) >= today && !ok(set, "upcoming", fam)) return null;
  const o = { ...EMPTY }, put = ks => { for (const k of ks) if (s[k] !== undefined) o[k] = s[k]; };
  put(BASE);
  for (const [k, fields] of Object.entries(GROUPS)) if (ok(set, k, fam) || (k === "poster" && fam && s.linkId)) put(fields);
  if (o.setlistUrl !== undefined && !/^https?:\/\//i.test(String(o.setlistUrl))) o.setlistUrl = ""; // crew tap this link, so web addresses only
  if (fam && s.posterCleared !== undefined) o.posterCleared = s.posterCleared; // so family poster syncing doesn't put back one you removed
  if (!ok(set, "wentWith", fam)) for (const k of ["photos", "merch"]) o[k] = (o[k] || []).map(m => { if (!m || !m.people) return m; const { people, ...rest } = m; return rest; });
  return o;
}
const PUBLIC_SETTINGS = ["searchable", "stats", "publicShows"];
// How someone appears outside their crew: "First L.", or "" when they picked username (then @username is used).
const outside = u => { if (!u || u.tagShow === "handle") return ""; const p = String(u.name || "").trim().split(/\s+/).filter(Boolean); return p.length > 1 ? `${p[0]} ${[...p[p.length - 1]][0].toUpperCase()}.` : p[0] || ""; };
function card(u){
  if (!u || !u.handle) return null;
  const o = { name: outside(u), handle: u.handle, photoURL: u.photoURL || "", coverURL: u.coverURL || "", bio: u.bio || "", favBand: u.favBand || "", favBands: u.favBands || [], favVenue: u.favVenue || "", settings: {} };
  for (const k of PUBLIC_SETTINGS) if ((u.settings || {})[k]) o.settings[k] = u.settings[k];
  if (((u.settings || {}).searchable || "public") === "public" && !u.suspended) { o.qHandle = String(u.handle).toLowerCase(); o.qName = u.tagShow === "handle" ? "" : String(u.name || "").trim().toLowerCase(); }
  return o;
}
const same = (a, b) => stable(a) === stable(b);
const stable = v => Array.isArray(v) ? "[" + v.map(stable).join(",") + "]" : v && typeof v === "object" ? (typeof v.toMillis === "function" ? "t" + v.toMillis() : "{" + Object.keys(v).sort().map(k => JSON.stringify(k) + ":" + stable(v[k])).join(",") + "}") : JSON.stringify(v ?? null);
const levels = set => LEVEL_KEYS.map(k => (set || {})[k] || DEFAULTS[k] || "public").join("|");
// Public copies: the fields each setting covers (the app's PUBLIC_FIELDS has the same list).
const PUBLIC_FIELDS = { ticketCost: ["ticket", "ticketQty", "ticketTotal"], merchCost: ["merchSpend"], photos: ["photos", "merch"], poster: ["poster"], ratings: ["rating", "pit", "best"], notes: ["notes", "highlight", "setlist"], wentWith: ["wentWith"], spot: ["spot", "miles"] };
// What band search looks through: only for people who can be found in search.
const HIDE_FIELDS = { ...PUBLIC_FIELDS, searchable: ["bandKeys", "tourWords"] };
const isPublic = (set, k) => ((set || {})[k] || DEFAULTS[k] || "public") === "public";
// Did any setting that feeds the public copies stop being Public?
const lessPublic = (was, now) => ["publicShows", "upcoming", ...Object.keys(HIDE_FIELDS)].some(k => isPublic(was, k) && !isPublic(now, k));
const hidesUpcoming = set => !ok(set, "upcoming", false) || !ok(set, "upcoming", true);

module.exports = (db, FieldValue, entry) => {
  const col = fam => fam ? "famShows" : "crewShows";
  async function commit(ops){ for (let i = 0; i < ops.length; i += 300) { const b = db.batch(); for (const [op, ref, v] of ops.slice(i, i + 300)) op === "set" ? b.set(ref, v) : b.delete(ref); await b.commit(); } return ops.length; }
  // Everything for one person, from scratch. Only writes what's different.
  async function rebuild(uid, user, today = dayFor(user)){
    const set = (user && user.settings) || {}, shows = (await db.collection(`users/${uid}/shows`).get()).docs.map(d => [d.id, d.data()]), ops = [], index = {};
    for (const fam of [false, true]) {
      const cur = new Map((await db.collection(`users/${uid}/${col(fam)}`).get()).docs.map(d => [d.id, d]));
      for (const [id, s] of shows) { const c = crewCopy(s, set, fam, today); if (!c) continue;
        if (!fam) index[id] = entry(c);
        const had = cur.get(id); cur.delete(id); if (!had || !same(had.data(), c)) ops.push(["set", db.doc(`users/${uid}/${col(fam)}/${id}`), c]); }
      for (const d of cur.values()) ops.push(["del", d.ref]);
    }
    ops.push(["set", db.doc(`users/${uid}/meta/crewIndex`), { v: 3, s: index, at: Date.now() }]);
    const tags = new Map((await db.collection(`users/${uid}/crewTags`).get()).docs.map(d => [d.id, d]));
    if (!ok(set, "wentWith", false)) { const by = {};
      for (const [id, s] of shows) { if (!crewCopy(s, set, false, today)) continue; for (const t of (s.taggedUids || [])) (by[t] = by[t] || {})[id] = 1; }
      for (const [t, ids] of Object.entries(by)) { tags.delete(t); ops.push(["set", db.doc(`users/${uid}/crewTags/${t}`), { ids }]); } }
    for (const d of tags.values()) ops.push(["del", d.ref]);
    return commit(ops);
  }
  // One show changed. Reads the show as it is now, so late or repeated triggers can't bring back an old version.
  async function onShow(uid, showId, user, today = dayFor(user)){
    const ix = db.doc(`users/${uid}/meta/crewIndex`), set = (user && user.settings) || {};
    if (!(await ix.get()).exists || !ok(set, "wentWith", false)) return rebuild(uid, user, today);
    const d = await db.doc(`users/${uid}/shows/${showId}`).get(), s = d.exists ? d.data() : null, ops = [];
    for (const fam of [false, true]) { const ref = db.doc(`users/${uid}/${col(fam)}/${showId}`), c = crewCopy(s, set, fam, today); ops.push(c ? ["set", ref, c] : ["del", ref]); }
    await commit(ops);
    const c = crewCopy(s, set, false, today);
    await ix.set({ s: { [showId]: c ? entry(c) : FieldValue.delete() }, at: Date.now() }, { merge: true });
    return ops.length;
  }
  /* Public copies (publicShows) are written by the owner's app, which may be closed when they change a setting. This takes
     down what their settings no longer allow and never adds or changes anything else: whole copies when the show isn't
     public any more, single fields when only those were made private. Nothing is lost: copies are made from the owner's
     own shows, and their app puts them back if they choose Public again. pubRemoved/{uid} keeps a list (server only). */
  const read = async path => { const d = await db.doc(path).get(); return (d.exists && d.data()) || {}; };
  async function cleanPublic(uid, user, today = dayFor(user)){
    const set = (user && user.settings) || {}, all = (await db.collection("publicShows").where("ownerUid", "==", uid).get()).docs; if (!all.length) return 0;
    const on = isPublic(set, "publicShows"), up = isPublic(set, "upcoming"), ends = on && !up ? ((await read(`users/${uid}/meta/showIndex`)).s || {}) : {}, gone = [], trimmed = [], ops = [], cuts = [];
    for (const d of all) { const p = d.data(), id = p.showId || d.id.slice(uid.length + 1);
      if (!on || (!up && lastDay({ date: p.date, endDate: (ends[id] || {}).endDate }) >= today)) { gone.push(id); ops.push(["del", d.ref]); continue; }
      const hide = Object.entries(HIDE_FIELDS).filter(([k]) => !isPublic(set, k)).flatMap(([, fs]) => fs).filter(f => p[f] !== undefined);
      if (hide.length) { trimmed.push(id); cuts.push([d.ref, Object.fromEntries(hide.map(f => [f, FieldValue.delete()]))]); } }
    if (!ops.length && !cuts.length) return 0;
    const ref = db.doc(`pubRemoved/${uid}`), had = (await read(`pubRemoved/${uid}`)).log || [];
    await ref.set({ log: [...had, { at: Date.now(), why: on ? "settings" : "publicShows", gone: gone.slice(0, 1000), trimmed: trimmed.slice(0, 1000) }].slice(-10) });
    await commit(ops);
    // One by one: their app may be taking the same copy down right now, and a copy that's gone is fine (5 = not found).
    for (let i = 0; i < cuts.length; i += 50) await Promise.all(cuts.slice(i, i + 50).map(([r, v]) => r.update(v).catch(e => { if (e.code !== 5) throw e; })));
    return ops.length + cuts.length;
  }
  async function saveCard(uid, user){
    const ref = db.doc(`profiles/${uid}`), c = card(user), cur = await ref.get();
    if (!c) { if (cur.exists) await ref.delete(); return 0; }
    if (cur.exists && same(cur.data(), c)) return 0;
    await ref.set(c); return 1;
  }
  // Blocks live in users/{uid}/blocks/{who}: only the owner can list them. Older versions of the app kept a list on the
  // profile doc, which other people could read; anything still there is moved.
  async function moveBlocks(uid, user){
    const list = user && Array.isArray(user.blocked) ? user.blocked : null; if (!list) return 0;
    for (const who of list.slice(0, 500)) if (who) await db.doc(`users/${uid}/blocks/${who}`).set({ at: Date.now() });
    await db.doc(`users/${uid}`).update({ blocked: FieldValue.delete() }); return list.length;
  }
  const blocksOf = async uid => new Set((await db.collection(`users/${uid}/blocks`).get()).docs.map(d => d.id));
  const blockedEither = async (a, b) => (await Promise.all([db.doc(`users/${a}/blocks/${b}`).get(), db.doc(`users/${b}/blocks/${a}`).get()])).some(d => d.exists);
  async function backfill({ force = false, limit = 300 } = {}){
    const users = await db.collection("users").get(); let built = 0, cards = 0, blocks = 0, writes = 0;
    for (const u of users.docs) {
      const x = u.data(); blocks += await moveBlocks(u.id, x); cards += await saveCard(u.id, x);
      if (built >= limit) continue;
      const ix = await db.doc(`users/${u.id}/meta/crewIndex`).get();
      if (!force && ix.exists && ix.data().v === 3 && !hidesUpcoming(x.settings)) continue; // hidden upcoming shows appear once they've happened
      writes += await rebuild(u.id, x); built++;
    }
    // Upcoming shows are Crew only unless their owner chose Public: take down public copies left from before.
    // The same goes for tonight's, and for anyone who made their shows private and hasn't opened the app since.
    const by = new Map(users.docs.map(u => [u.id, u.data()])), recent = await db.collection("publicShows").where("date", ">=", L.addDays(L.todayET(), -7)).get(), look = new Set(); let removed = 0;
    for (const p of recent.docs) { const o = p.data().ownerUid; if (by.has(o) && !isPublic(by.get(o).settings, "upcoming")) look.add(o); }
    for (const [uid, x] of by) if (!isPublic(x.settings, "publicShows") || !isPublic(x.settings, "searchable")) look.add(uid);
    for (const uid of look) removed += await cleanPublic(uid, by.get(uid));
    return { people: users.docs.length, built, cards, blocksMoved: blocks, writes, publicRemoved: removed };
  }
  // Compares every copy with what it should be. Totals only.
  async function check(){
    const users = await db.collection("users").get(); let shows = 0, crew = 0, fam = 0, wrong = 0, noIndex = 0, noCard = 0, legacyBlocks = 0;
    for (const u of users.docs) { const x = u.data(), today = dayFor(x), all = (await db.collection(`users/${u.id}/shows`).get()).docs; shows += all.length;
      if (x.blocked) legacyBlocks++; if (x.handle && !(await db.doc(`profiles/${u.id}`).get()).exists) noCard++;
      const ix = await db.doc(`users/${u.id}/meta/crewIndex`).get(); if (!ix.exists) noIndex++;
      for (const f of [false, true]) { const have = new Map((await db.collection(`users/${u.id}/${col(f)}`).get()).docs.map(d => [d.id, d.data()])); f ? fam += have.size : crew += have.size;
        for (const d of all) { const c = crewCopy(d.data(), x.settings, f, today), h = have.get(d.id); have.delete(d.id); if (!!c !== !!h || (c && !same(c, h))) wrong++; } wrong += have.size;
        if (!f && ix.exists && Object.keys(ix.data().s || {}).length !== all.filter(d => crewCopy(d.data(), x.settings, false, today)).length) wrong++; } }
    return { people: users.docs.length, shows, crewCopies: crew, famCopies: fam, wrong, noIndex, noCard, legacyBlocks };
  }
  return { rebuild, onShow, cleanPublic, saveCard, moveBlocks, blocksOf, blockedEither, backfill, check };
};
Object.assign(module.exports, { crewCopy, card, outside, levels, hidesUpcoming, lessPublic, dayFor, lastDay, ok, DEFAULTS });
