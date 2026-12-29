/* What crew members can read.
   Full shows stay readable only by their owner. Every time a show or a privacy setting changes, the server writes
   trimmed copies with only what the owner's settings allow:
     users/{uid}/crewShows/{id}   for the crew          users/{uid}/famShows/{id}   for Crew Family
     users/{uid}/meta/crewIndex   every crew copy in short form, in one small doc
     users/{uid}/crewTags/{who}   when "Who you went with" is hidden: the shows where that one person is tagged
     users/{uid}/meta/crewWear    pinned shows and worn patches, for the crew      users/{uid}/meta/famWear   the same for Crew Family
     users/{uid}/meta/crewCard    who they are to their crew: name, photo, bio, top bands, privacy choices, "not me" answers (see crewCard below)
     profiles/{uid}               the small card anyone signed in can see (name, username, photo, bio...)
   Fields are listed by name, so a field added later stays private until it's put on a list here. */
const L = require("./lib"), crypto = require("crypto");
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
/* Finding someone by name. The card can be read by anyone signed in, so it never holds more of a name than strangers see: qName is
   "sam r" for Sam Rivera, and qFull is a hash of the whole name, so typing the complete name still finds them. nameKey must
   match the app's (src/08). */
const nameKey = n => String(n || "").normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim().replace(/[ .]+$/, "");
const nameHash = k => crypto.createHash("sha256").update(k, "utf8").digest("hex");
function nameSearch(u){ if (u.tagShow === "handle") return { qName: "" }; const full = nameKey(u.name); return { qName: nameKey(outside(u)), ...(full.includes(" ") ? { qFull: nameHash(full) } : {}) }; }
function card(u){
  if (!u || !u.handle) return null;
  const o = { name: outside(u), handle: u.handle, photoURL: u.photoURL || "", coverURL: u.coverURL || "", bio: u.bio || "", favBand: u.favBand || "", favBands: u.favBands || [], favVenue: u.favVenue || "", settings: {} };
  for (const k of PUBLIC_SETTINGS) if ((u.settings || {})[k]) o.settings[k] = u.settings[k];
  if (((u.settings || {}).searchable || "public") === "public" && !u.suspended) Object.assign(o, { qHandle: String(u.handle).toLowerCase() }, nameSearch(u));
  return o;
}
/* What the crew gets of an account record (users/{uid}): only what the app shows a crew mate or needs to respect their choices.
   Everything else on the record stays with its owner until it's named here: bucket list, follows, hidden suggestions, email, alert
   and display settings, time zone. CREW_SETTINGS: the privacy choices, the same list as the app's PRIVACY (test.js compares them).
   Two are cut down further: "Interested" keeps only which tour it is, and nameNote only that they've been told. */
const CREW_TEXT = ["name", "handle", "photoURL", "coverURL", "bio", "favBand", "favVenue", "tagShow"], CREW_LISTS = ["favBands", "tagYes", "tagNo", "mediaNo"];
const CREW_SETTINGS = [...LEVEL_KEYS, "stats", "tagMe", "searchable", "publicShows"];
const CREW_CARD_BUILD = 183; // the first version of the app that reads it
function crewCard(u){
  const o = { settings: {} }, text = v => typeof v === "string" && v !== "", list = v => (Array.isArray(v) ? v : []);
  for (const k of CREW_TEXT) if (text(u[k])) o[k] = u[k];
  for (const k of CREW_LISTS) { const l = list(u[k]).filter(text); if (l.length) o[k] = l; }
  for (const k of CREW_SETTINGS) if (text((u.settings || {})[k])) o.settings[k] = u.settings[k];
  const it = list(u.interested).filter(x => x && text(x.k)).map(x => ({ k: x.k })); if (it.length) o.interested = it;
  if (u.nameNote) o.nameNote = true;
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
const publicLevels = set => ["publicShows", "upcoming", ...Object.keys(HIDE_FIELDS)].map(k => +isPublic(set, k)).join("");
// Did any setting that feeds the public copies stop being Public?
const lessPublic = (was, now) => ["publicShows", "upcoming", ...Object.keys(HIDE_FIELDS)].some(k => isPublic(was, k) && !isPublic(now, k));
/* "Shows that made me" and worn patches. What someone picked is theirs alone (users/{uid}/private/wear = { pins: [show id], patches:
   [{ id, t }] }, t = the tier for a patch you climb). Others get trimmed copies: meta/crewWear, meta/famWear and the public card.
   WEARABLE: the only patches that can be worn, and the settings each one gives something away about, on top of "stats" (the app has the
   same list; test.js compares them). Never add miles, far, merch, rail, family or pack: they tell what you spend, where you stood, how
   far you live or who you're linked with. TIERS: how many tiers each ladder has. */
const WEARABLE = { shows: [], bands: [], venues: [], states: [], repeat: [], regular: [], year: [], fest: [], b2b: [], triple: [], halloween: [], nye: [], valentine: [], arena: [], tiny: [], climb: [],
  crew: ["wentWith"], vault: ["photos", "poster"], posters: ["poster"], songs: ["notes"], setlist: ["notes"], rated5: ["ratings"], pit5: ["ratings"] };
const TIERS = { shows: 8, bands: 6, venues: 5, states: 4, repeat: 4, regular: 4, year: 5, crew: 5, vault: 4, posters: 4, songs: 4, rated5: 3, fest: 3 };
const WEAR_MAX = 3, WEAR_KEYS = ["stats", "publicShows", "tz", ...new Set(Object.values(WEARABLE).flat())];
const wearLevels = set => WEAR_KEYS.map(k => (set || {})[k] || DEFAULTS[k] || "public").join("|"); // the settings that decide what goes out
const wearPins = w => [...new Set((w && Array.isArray(w.pins) ? w.pins : []).filter(id => typeof id === "string" && /^[^/]{1,200}$/.test(id) && !/^(\.\.?|__.*__)$/.test(id)))].slice(0, WEAR_MAX);
function wearPatches(w){
  const out = new Map();
  for (const p of (w && Array.isArray(w.patches) ? w.patches : [])) { const id = p && p.id; if (typeof id !== "string" || !Object.hasOwn(WEARABLE, id) || out.has(id)) continue;
    if (!TIERS[id]) out.set(id, { id }); else if (Number.isInteger(p.t) && p.t >= 0 && p.t < TIERS[id]) out.set(id, { id, t: p.t }); }
  return [...out.values()].slice(0, WEAR_MAX);
}
// What one kind of viewer ("family", "crew" or "public") gets. shows: the pinned shows by id. A pin counts once that night is over.
function wearCopy(w, shows, set, who, today){
  const see = who === "public" ? k => isPublic(set, k) : k => ok(set, k, who === "family"), none = who === "public" && !isPublic(set, "publicShows");
  return { pins: none ? [] : wearPins(w).filter(id => { const s = shows[id]; return !!s && !!s.date && !s.cancelled && lastDay(s) < today; }),
    patches: none || !see("stats") ? [] : wearPatches(w).filter(p => WEARABLE[p.id].every(see)) };
}
const hidesUpcoming = set => !ok(set, "upcoming", false) || !ok(set, "upcoming", true);

module.exports = (db, FieldValue, entry, logger = console) => {
  // One person's trouble (a damaged account, a write that's refused) is logged and never stops the others.
  // (null means it failed.)
  const guard = async (what, uid, f) => { try { return (await f()) ?? undefined; } catch (e) { logger.error(`${what}: ${uid}`, e); return null; } };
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
  async function cleanPublic(uid, user, today = dayFor(user), tries = 5){
    const set = (user && user.settings) || {}, all = (await db.collection("publicShows").where("ownerUid", "==", uid).get()).docs; if (!all.length) return 0;
    const on = isPublic(set, "publicShows"), up = isPublic(set, "upcoming"), ends = on && !up ? ((await read(`users/${uid}/meta/showIndex`)).s || {}) : {}, gone = [], trimmed = [], ops = [], cuts = [];
    for (const d of all) { const p = d.data(), id = d.id.slice(uid.length + 1); // from the name: what's written inside is up to their app
      if (!on || (!up && lastDay({ date: p.date, endDate: p.endDate || (ends[id] || {}).endDate }) >= today)) { gone.push(id); ops.push(["del", d.ref]); continue; }
      const hide = Object.entries(HIDE_FIELDS).filter(([k]) => !isPublic(set, k)).flatMap(([, fs]) => fs).filter(f => p[f] !== undefined);
      if (hide.length) { trimmed.push(id); cuts.push([d.ref, Object.fromEntries(hide.map(f => [f, FieldValue.delete()]))]); } }
    if (!ops.length && !cuts.length) return 0;
    await guard("pubRemoved", uid, async () => { const had = (await read(`pubRemoved/${uid}`)).log || [];
      await db.doc(`pubRemoved/${uid}`).set({ log: [...had, { at: Date.now(), why: on ? "settings" : "publicShows", gone: gone.slice(0, 1000), trimmed: trimmed.slice(0, 1000) }].slice(-10) }); });
    // Their settings are read again right before every batch: someone who flips to Crew and straight back to Public would otherwise
    // lose copies their app has just put back. Changed meanwhile: start over with what they say now.
    const again = async () => { const d = await db.doc(`users/${uid}`).get(); return d.exists && publicLevels(d.data().settings) !== publicLevels(set) ? d.data() : null; };
    // Fields go one by one: their app may be taking the same copy down right now, and a copy that's gone is fine (5 = not found).
    const cut = list => Promise.all(list.map(([ref, v]) => ref.update(v).catch(e => { if (e.code !== 5) throw e; })));
    let n = 0;
    for (const [list, size, go] of [[ops, 300, commit], [cuts, 50, cut]]) for (let i = 0; i < list.length; i += size) {
      const now = await again(); if (now) return tries > 0 ? n + await cleanPublic(uid, now, today, tries - 1) : n;
      const part = list.slice(i, i + size); await go(part); n += part.length; }
    return n;
  }
  // Always goes by their settings and shows as they are now, so a late trigger can't bring back something they've just hidden. null: nothing picked.
  async function wearOf(uid, today){
    const d = await db.doc(`users/${uid}/private/wear`).get(); if (!d.exists) return null;
    const u = await db.doc(`users/${uid}`).get(); if (!u.exists) return null;
    const w = d.data(), user = u.data(), set = user.settings || {}, day = today || dayFor(user), shows = {};
    for (const id of wearPins(w)) { const s = await db.doc(`users/${uid}/shows/${id}`).get(); if (s.exists) shows[id] = s.data(); }
    return { crew: wearCopy(w, shows, set, "crew", day), fam: wearCopy(w, shows, set, "family", day), pub: wearCopy(w, shows, set, "public", day) };
  }
  const isPinned = async (uid, showId) => { const d = await db.doc(`users/${uid}/private/wear`).get(); return d.exists && wearPins(d.data()).includes(showId); };
  // Brings all three copies in line, and only writes what's different. The card is only touched up, never made here, so an account
  // that's being deleted doesn't get one back.
  async function saveWear(uid, today, has){
    const none = { pins: [], patches: [] }, w = has || (await wearOf(uid, today)) || { crew: none, fam: none, pub: none }; let n = 0;
    for (const [id, v] of [["crewWear", w.crew], ["famWear", w.fam]]) { const ref = db.doc(`users/${uid}/meta/${id}`), cur = await ref.get(), any = v.pins.length + v.patches.length;
      if (!any && cur.exists) { await ref.delete(); n++; } else if (any && !(cur.exists && same(cur.data(), v))) { await ref.set(v); n++; } }
    const ref = db.doc(`profiles/${uid}`), cur = await ref.get(); if (!cur.exists) return n;
    const c = cur.data(), diff = Object.keys(none).filter(k => !same(c[k] || [], w.pub[k])); if (!diff.length) return n;
    await ref.update(Object.fromEntries(diff.map(k => [k, w.pub[k].length ? w.pub[k] : FieldValue.delete()]))).catch(e => { if (e.code !== 5) throw e; }); // 5 = gone meanwhile
    return n + 1;
  }
  // The whole card is compared and written, so what they wear has to be on it.
  async function saveCard(uid, user, has){
    const ref = db.doc(`profiles/${uid}`), c = card(user), cur = await ref.get();
    if (!c) { if (cur.exists) await ref.delete(); return 0; }
    const w = has === undefined ? await wearOf(uid) : has; if (w) for (const [k, v] of Object.entries(w.pub)) if (v.length) c[k] = v;
    if (cur.exists && same(cur.data(), c)) return 0;
    await ref.set(c); return 1;
  }
  // The crew's card, from the record as it is this moment (so a late or repeated trigger can't bring back an old privacy choice),
  // written only when it's different, and gone when the account is.
  async function saveCrewCard(uid){
    const me = db.doc(`users/${uid}`), ref = db.doc(`users/${uid}/meta/crewCard`);
    return db.runTransaction(async t => { const u = await t.get(me), cur = await t.get(ref);
      if (!u.exists) { if (cur.exists) t.delete(ref); return cur.exists ? 1 : 0; }
      const c = crewCard(u.data()); if (cur.exists && same(cur.data(), c)) return 0;
      t.set(ref, c); return 1; });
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
    const users = await db.collection("users").get(); let built = 0, cards = 0, blocks = 0, writes = 0, worn = 0, crewCards = 0;
    for (const u of users.docs) await guard("crew copies", u.id, async () => {
      const x = u.data(), w = await wearOf(u.id); blocks += await moveBlocks(u.id, x); cards += await saveCard(u.id, x, w); crewCards += await saveCrewCard(u.id); if (w) worn += await saveWear(u.id, undefined, w);
      if (built >= limit) return;
      const ix = await db.doc(`users/${u.id}/meta/crewIndex`).get();
      if (!force && ix.exists && ix.data().v === 3 && !hidesUpcoming(x.settings)) return; // hidden upcoming shows appear once they've happened
      writes += await rebuild(u.id, x); built++;
    });
    // Upcoming shows are Crew only unless their owner chose Public: take down public copies left from before.
    // The same goes for tonight's, and for anyone who made their shows private and hasn't opened the app since.
    const by = new Map(users.docs.map(u => [u.id, u.data()])), recent = await db.collection("publicShows").where("date", ">=", L.addDays(L.todayET(), -7)).get(), look = new Set(); let removed = 0;
    for (const p of recent.docs) { const o = p.data().ownerUid; if (by.has(o) && !isPublic(by.get(o).settings, "upcoming")) look.add(o); }
    for (const [uid, x] of by) if (!isPublic(x.settings, "publicShows") || !isPublic(x.settings, "searchable")) look.add(uid);
    for (const uid of look) removed += (await guard("public copies", uid, () => cleanPublic(uid, by.get(uid)))) || 0;
    return { people: users.docs.length, built, cards, crewCards, blocksMoved: blocks, writes, worn, publicRemoved: removed };
  }
  // Compares every copy with what it should be. Totals only. olderApp: people who haven't opened a version that reads the crew's card.
  async function check(){
    const users = await db.collection("users").get(); let shows = 0, crew = 0, fam = 0, wrong = 0, noIndex = 0, noCard = 0, legacyBlocks = 0, noCrewCard = 0, crewCardWrong = 0, olderApp = 0;
    for (const u of users.docs) if (await guard("check", u.id, async () => { const x = u.data(), today = dayFor(x), all = (await db.collection(`users/${u.id}/shows`).get()).docs; shows += all.length;
      if (x.blocked) legacyBlocks++; if (x.handle && !(await db.doc(`profiles/${u.id}`).get()).exists) noCard++;
      const ix = await db.doc(`users/${u.id}/meta/crewIndex`).get(); if (!ix.exists) noIndex++;
      const cc = await db.doc(`users/${u.id}/meta/crewCard`).get(); if (!cc.exists) noCrewCard++; else if (!same(cc.data(), crewCard(x))) crewCardWrong++;
      if (!(Number(x.seenBuild) >= CREW_CARD_BUILD)) olderApp++;
      for (const f of [false, true]) { const have = new Map((await db.collection(`users/${u.id}/${col(f)}`).get()).docs.map(d => [d.id, d.data()])); f ? fam += have.size : crew += have.size;
        for (const d of all) { const c = crewCopy(d.data(), x.settings, f, today), h = have.get(d.id); have.delete(d.id); if (!!c !== !!h || (c && !same(c, h))) wrong++; } wrong += have.size;
        if (!f && ix.exists && Object.keys(ix.data().s || {}).length !== all.filter(d => crewCopy(d.data(), x.settings, false, today)).length) wrong++; } }) === null) wrong++;
    return { people: users.docs.length, shows, crewCopies: crew, famCopies: fam, wrong, noIndex, noCard, legacyBlocks, noCrewCard, crewCardWrong, olderApp };
  }
  return { rebuild, onShow, cleanPublic, saveCard, saveCrewCard, saveWear, isPinned, moveBlocks, blocksOf, blockedEither, backfill, check };
};
Object.assign(module.exports, { crewCopy, card, crewCard, CREW_TEXT, CREW_LISTS, CREW_SETTINGS, outside, nameKey, nameHash, levels, hidesUpcoming, lessPublic, dayFor, lastDay, ok, DEFAULTS, WEARABLE, TIERS, wearCopy, wearLevels });
