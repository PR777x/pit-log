// Offline test: runs the real functions against an in-memory fake of Firestore/Auth and a fake email API.
const Module = require("module");
const assert = require("assert");
const store = new Map(); // path -> data
const AUTH = {}; // uid -> fake Firebase Auth user
const DELETED_PREFIX = [], DELETED_USERS = [];
const emails = [];
let auto = 0;
const clone = v => JSON.parse(JSON.stringify(v));
function docRef(path){
  return { path, id: path.split("/").pop(),
    get: async () => { const has = store.has(path), now = has ? JSON.stringify(store.get(path)) : ""; return { exists: has, id: path.split("/").pop(), ref: docRef(path), data: () => has ? JSON.parse(now) : undefined }; },
    set: async (v, o) => { const cur = store.get(path) || {}, incs = (base, x) => { for (const [k, y] of Object.entries(x)) { if (y && y.__inc !== undefined) x[k] = ((base || {})[k] || 0) + y.__inc; else if (y && typeof y === "object" && !Array.isArray(y)) incs((base || {})[k], y); } return x; }, nv = clean(incs(cur, { ...v }));
      if (o && o.merge) { for (const [k, x] of Object.entries(nv)) cur[k] = x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries({ ...(cur[k] || {}), ...x }).filter(([, v]) => !(v && v.__del))) : x; store.set(path, cur); } else store.set(path, nv); },
    update: async v => { const cur = store.get(path) || {}; for (const [k, val] of Object.entries(v)) { if (k.includes(".")) { const [a, b] = k.split("."); cur[a] = { ...(cur[a] || {}), [b]: val }; } else if (val && val.__del) delete cur[k]; else if (val && val.__rm) cur[k] = (cur[k] || []).filter(x => !val.__rm.includes(x)); else cur[k] = val; } store.set(path, cur); },
    delete: async () => { store.delete(path); } };
}
const clean = v => JSON.parse(JSON.stringify(v, (k, x) => (x && x.__ts ? "ts" : x)));
function coll(path, filters = [], lim = 1e9){
  return { doc: id => docRef(`${path}/${id || "auto" + (++auto)}`), add: async v => docRef(`${path}/auto${++auto}`).set(v),
    where: (f, op, v) => coll(path, [...filters, [f, op, v]], lim), limit: n => coll(path, filters, n), orderBy: () => coll(path, filters, lim),
    get: async () => ({ docs: [...store.keys()].filter(k => k.startsWith(path + "/") && k.split("/").length === path.split("/").length + 1)
      .filter(k => filters.every(([f, op, v]) => { const x = (store.get(k) || {})[f];
        return op === "array-contains-any" ? Array.isArray(x) && x.some(y => v.includes(y)) : op === "array-contains" ? Array.isArray(x) && x.includes(v)
          : op === ">" ? x !== undefined && x > v: op === ">=" ? x !== undefined && x >= v : op === "<=" ? x !== undefined && x <= v : op === "<" ? x !== undefined && x < v : x === v; })).slice(0, lim).map(k => ({ id: k.split("/").pop(), ref: docRef(k), data: () => clone(store.get(k)) })) }) };
}
const fakeDb = { doc: docRef, collection: p => coll(p),
  runTransaction: async fn => { const w = []; const r = await fn({ get: async ref => { if (w.length) throw new Error("reads come before writes"); return ref.get(); }, set: (ref, v) => w.push(() => ref.set(v)), update: (ref, v) => w.push(() => ref.update(v)), delete: ref => w.push(() => ref.delete()) }); for (const x of w) await x(); return r; },
  collectionGroup: name => ({ get: async () => ({ docs: [...store.keys()].filter(k => k.split("/").slice(-2, -1)[0] === name).map(k => ({ id: k.split("/").pop(), ref: docRef(k), data: () => clone(store.get(k)) })) }) }), batch: () => { const ops = []; return { set: (r, v) => ops.push(() => r.set(v)), delete: r => ops.push(() => r.delete()), commit: async () => { for (const o of ops) await o(); } }; } };
const FILES = new Map(); // storage paths → metadata
const fakes = {
  "firebase-functions/v2/firestore": { onDocumentCreated: (o, h) => h, onDocumentUpdated: (o, h) => h, onDocumentWritten: (o, h) => h, onDocumentDeleted: (o, h) => h },
  "firebase-functions/v2/scheduler": { onSchedule: (o, h) => h },
  "firebase-functions/v2/https": { onRequest: (o, h) => h },
  "firebase-functions/params": { defineSecret: () => ({ value: () => "test-key" }) },
  "firebase-functions/v2": { setGlobalOptions: () => {}, logger: { info: () => {}, warn: () => {}, error: (...a) => console.error(...a) } },
  "firebase-admin/app": { initializeApp: () => {} },
  "firebase-admin/messaging": { getMessaging: () => ({ send: async m => { if (m.token === "dead") { const e = new Error("gone"); e.code = "messaging/registration-token-not-registered"; throw e; } PUSHES.push(m); return "id"; } }) },
  "firebase-admin/storage": { getStorage: () => ({ bucket: () => ({ file: k => ({ name: k, exists: async () => [FILES.has(k)], copy: async d => { FILES.set(d.name, {}); }, setMetadata: async m => { FILES.set(k, m); }, delete: async () => { FILES.delete(k); } }), deleteFiles: async o => { DELETED_PREFIX.push(o.prefix); }, getFiles: async () => [[{ name: "users/adm1/shows/x/photo-a.jpg", metadata: { size: "2000000" } }, { name: "users/adm1/shows/x/video-b.mp4", metadata: { size: "8000000" } }]] }) }) },
  "firebase-admin/auth": { getAuth: () => ({ getUser: async uid => AUTH[uid] || { email: uid + "@example.com", emailVerified: true },
    generateEmailVerificationLink: async (email, s) => `https://pit-log.firebaseapp.com/__/auth/action?mode=verifyEmail&oobCode=CODE-${encodeURIComponent(email)}&continueUrl=${encodeURIComponent(s.url)}`,
    deleteUser: async uid => { DELETED_USERS.push(uid); },
    updateUser: async (uid, o) => { AUTH[uid] = { ...(AUTH[uid] || {}), ...o }; }, revokeRefreshTokens: async () => {},
    getUserByEmail: async email => { const hit = Object.entries(AUTH).find(([, u]) => u.email === email); if (!hit) throw new Error("no user"); return { uid: hit[0], ...hit[1] }; },
    verifyIdToken: async t => { if (!t.startsWith("tok-")) throw new Error("bad"); return { uid: t.slice(4) }; } }) },
  "firebase-admin/firestore": { getFirestore: id => { assert.strictEqual(id, "pit-log"); return fakeDb; }, FieldValue: { serverTimestamp: () => ({ __ts: 1 }), increment: n => ({ __inc: n }), delete: () => ({ __del: 1 }), arrayUnion: (...a) => a, arrayRemove: (...a) => ({ __rm: a }) } },
  "firebase-admin/app-check": { getAppCheck: () => ({ verifyToken: async t => { if (t !== "ac-ok") throw new Error("bad"); return {}; } }) },
};
const PUSHES = [];
const orig = Module._load;
Module._load = function (req, ...rest) { return fakes[req] || orig.call(this, req, ...rest); };
global.fetch = async (url, init) => { emails.push({ url, ...JSON.parse(init.body) }); return { ok: true, text: async () => "" }; };
const F = require("./index.js");
const L = require("./lib");

const snap = (exists, data) => ({ exists, data: () => clone(data) });
const write = (path, before, after) => { if (after) store.set(path, clone(after)); else store.delete(path); const [, uid, , showId] = path.split("/");
  return F.onShowWrite({ params: { uid, showId }, data: { before: snap(!!before, before), after: snap(!!after, after) } }); };
const sentTo = who => emails.filter(e => e.to[0] === who + "@example.com");

(async () => {
  const today = L.todayET(), soon = L.addDays(today, 7), tomorrow = L.addDays(today, 1);
  store.set("users/pat", { name: "Pat", handle: "pat" });
  store.set("users/zelda", { name: "Zelda", handle: "zelda_r" });
  store.set("users/roxanne", { name: "Roxanne", handle: "roxanne", settings: { emailTags: "off" } });
  store.set("users/knox", { name: "Knox", handle: "knoxy", settings: { upcoming: "private" } });

  const inbox = uid => [...store.keys()].filter(k => k.startsWith(`users/${uid}/inbox/`)).map(k => store.get(k));
  const clearInbox = () => { for (const k of [...store.keys()]) if (/\/inbox\//.test(k)) store.delete(k); };
  // 1. Crew request -> nothing sent right away; it's queued for the person asked
  const req = { from: "pat", to: "roxanne", status: "pending" };
  store.set("friendRequests/pat_roxanne", req);
  await F.onCrewRequest({ data: { data: () => req } });
  assert.strictEqual(emails.length, 0, "no instant emails");
  assert.deepStrictEqual(inbox("roxanne").map(i => [i.type, i.fromHandle]), [["request", "pat"]]);
  // accepted -> queued for Pat; the 6 PM digest delivers both
  const acc = { ...req, status: "accepted" }; store.set("friendRequests/pat_roxanne", acc);
  await F.onCrewRequestChange({ data: { before: { data: () => req }, after: { data: () => acc } } });
  assert.strictEqual(emails.length, 0);
  await F.runDigest();
  assert.match(sentTo("roxanne")[0].subject, /@pat wants you in their crew/); assert.match(sentTo("roxanne")[0].html, /1 crew request/);
  assert.match(sentTo("pat")[0].subject, /@roxanne accepted/);
  assert.strictEqual(emails.length, 2, "only the two people with news get an email");
  // Crew Family invite + approval, also through the digest
  emails.length = 0;
  const f0 = { from: "pat", to: "roxanne", status: "accepted" }, f1 = { ...f0, family: "pending", familyBy: "pat" };
  await F.onCrewRequestChange({ data: { before: { data: () => f0 }, after: { data: () => f1 } } });
  await F.onCrewRequestChange({ data: { before: { data: () => f1 }, after: { data: () => ({ ...f1, family: "active" }) } } });
  assert.strictEqual(emails.length, 0); await F.runDigest();
  assert.match(sentTo("roxanne")[0].subject, /invited you to Crew Family/); assert.match(sentTo("pat")[0].html, /approved Crew Family/);
  emails.length = 0; clearInbox();
  store.set("friendRequests/pat_zelda", { from: "pat", to: "zelda", status: "accepted" });
  store.set("friendRequests/knox_pat", { from: "knox", to: "pat", status: "accepted" });

  // 2. Tags: queued for Zelda (no instant email); Roxanne turned tags off
  await write("users/pat/shows/s1", null, { date: soon, lineup: ["Insomnium", "Amorphis"], venue: "Reverb", city: "Reading, PA", taggedUids: ["zelda", "roxanne"], notes: "secret", ticketTotal: 90 });
  assert.strictEqual(emails.length, 0, "tags aren't emailed right away");
  assert.ok(inbox("zelda").some(i => i.type === "tagged")); assert.ok(!inbox("roxanne").some(i => i.type === "tagged"));
  // editing the show again doesn't re-queue tags or activity
  const before = store.get("users/pat/shows/s1");
  await write("users/pat/shows/s1", before, { ...before, rating: 4 });
  assert.strictEqual(inbox("zelda").filter(i => i.type === "tagged").length, 1);

  // 3. Activity queue: Zelda and Roxanne get "added", Knox (who has the same show) gets "together", and so does Pat
  assert.deepStrictEqual(inbox("zelda").map(i => i.type).sort(), ["added", "tagged"]);
  assert.deepStrictEqual(inbox("roxanne").map(i => i.type), ["added"]);
  assert.strictEqual(inbox("zelda").find(i => i.type === "added").show.notes, undefined, "queued show has no notes");
  store.set("users/knox/shows/k1", { date: soon, lineup: ["Insomnium"], venue: "Reverb" });
  await write("users/pat/shows/s2", null, { date: soon, lineup: ["Amorphis"], venue: "Reverb" });
  assert.ok(inbox("knox").some(i => i.type === "together" && i.fromHandle === "pat"));
  // Knox keeps upcoming shows private, so Pat is NOT told Knox is going
  assert.ok(!inbox("pat").some(i => i.type === "together"));
  // Family copies don't queue anything
  const n0 = inbox("zelda").length;
  await write("users/pat/shows/fam1", null, { date: soon, lineup: ["X"], addedBy: "zelda" });
  assert.strictEqual(inbox("zelda").length, n0);

  // 4. A big import reads as one grouped line in the digest
  for (let i = 0; i < 12; i++) await write(`users/pat/shows/imp${i}`, null, { date: L.addDays(today, -100 - i), lineup: ["Band " + i], venue: "TLA" });
  store.set("users/zelda/shows/c1", { date: tomorrow, lineup: ["Die Spitz"], venue: "Union Transfer" });
  emails.length = 0;
  await F.runDigest();
  const d = sentTo("zelda")[0];
  assert.ok(d, "Zelda gets a digest");
  assert.match(d.html, /Coming up for you/); assert.match(d.html, /Tomorrow/);
  assert.match(d.html, /@pat<\/b> added 14 shows, 2 coming up/); assert.match(d.html, /and 11 more/);
  assert.strictEqual(inbox("zelda").length, 0, "digest clears the queue");
  assert.ok(sentTo("knox")[0] && /going too/.test(sentTo("knox")[0].html));
  assert.match(d.html, /You were tagged/); assert.ok(!d.html.includes("secret") && !/\b90\b/.test(d.html), "no private details in emails");
  // running again sends nothing new to Zelda except tomorrow's reminder
  emails.length = 0; await F.runDigest();
  assert.ok(!/added/.test((sentTo("zelda")[0] || {}).html || ""));

  // 5. Unsubscribe link turns emails off
  const tok = store.get("mail/zelda").token; let page = "";
  const res = { status: () => ({ send: h => { page = h; } }) };
  await F.unsubscribe({ query: { u: "zelda", t: tok, k: "digest" } }, res);
  assert.strictEqual(store.get("users/zelda").settings.emailDigest, "off"); assert.match(page, /won't get those/);
  await F.unsubscribe({ query: { u: "zelda", t: "wrong", k: "all" } }, res); assert.match(page, /expired/);

  // 6. Anti-spam
  // a) a quiet day sends nothing at all
  for (const k of [...store.keys()]) if (/\/inbox\//.test(k)) store.delete(k);
  store.delete("users/zelda/shows/c1"); store.set("users/zelda", { name: "Zelda", handle: "zelda_r" });
  for (const k of [...store.keys()]) if (/\/shows\//.test(k) && [soon, tomorrow].includes(store.get(k).date)) store.delete(k); // no reminders due
  emails.length = 0; await F.runDigest();
  assert.strictEqual(emails.length, 0, "no news, no email");
  // b) re-sending a crew request the same day only counts once
  store.set("users/dana", { name: "Dana", handle: "dana" });
  const r2 = { from: "dana", to: "zelda", status: "pending" };
  await F.onCrewRequest({ data: { data: () => r2 } }); await F.onCrewRequest({ data: { data: () => r2 } });
  assert.strictEqual(inbox("zelda").filter(i => i.type === "request").length, 1, "one request per person per day");
  // c) bulk tagging (linking old tags) + the request: still ONE email that evening
  for (let i = 0; i < 10; i++) await write(`users/pat/shows/old${i}`, { date: L.addDays(today, -300 - i), lineup: ["Old " + i] }, { date: L.addDays(today, -300 - i), lineup: ["Old " + i], taggedUids: ["zelda"] });
  assert.strictEqual(emails.length, 0);
  emails.length = 0; await F.runDigest();
  assert.strictEqual(sentTo("zelda").length, 1); assert.match(sentTo("zelda")[0].html, /You were tagged/); assert.match(sentTo("zelda")[0].html, /and 4 more/);
  assert.match(sentTo("zelda")[0].subject, /@dana wants you in their crew/);
  // d2) tags turned off: nothing queued
  store.set("users/zelda", { name: "Zelda", handle: "zelda_r", settings: { emailTags: "off" } });
  await write("users/pat/shows/t9", { date: L.addDays(today, -5), lineup: ["T9"] }, { date: L.addDays(today, -5), lineup: ["T9"], taggedUids: ["zelda"] });
  assert.ok(!inbox("zelda").some(i => i.type === "tagged"));
  store.set("users/zelda", { name: "Zelda", handle: "zelda_r" });
  // d) shows deleted before the digest aren't reported
  await write("users/pat/shows/gone", null, { date: soon, lineup: ["Deleted Band"], venue: "TLA" });
  await write("users/pat/shows/gone", store.get("users/pat/shows/gone"), null);
  emails.length = 0; await F.runDigest();
  assert.ok(!emails.some(e => /Deleted Band/.test(e.html)), "deleted shows are skipped");
  assert.ok(!sentTo("zelda").length, "and if that was the only news, no email");
  // e) digest off: nothing queues, and nothing arrives later as a backlog
  store.set("users/zelda", { name: "Zelda", handle: "zelda_r", settings: { emailDigest: "off" } });
  await write("users/pat/shows/x9", null, { date: soon, lineup: ["Queued Band"], venue: "TLA" });
  assert.strictEqual(inbox("zelda").length, 0);
  store.set("users/zelda", { name: "Zelda", handle: "zelda_r" }); emails.length = 0; await F.runDigest();
  assert.ok(!sentTo("zelda").some(e => /Queued Band/.test(e.html)));

  // 7. Weekly recap
  for (const k of [...store.keys()]) if (/\/(inbox|shows)\//.test(k) || k.startsWith("friendRequests/") || k.startsWith("mail/")) store.delete(k);
  store.set("users/zelda", { name: "Zelda", handle: "zelda_r" });
  store.set("friendRequests/pat_zelda", { from: "pat", to: "zelda", status: "accepted" });
  store.set("friendRequests/knox_pat", { from: "knox", to: "pat", status: "accepted" });
  store.set("friendRequests/dana_pat", { from: "dana", to: "pat", status: "pending" });
  store.set("users/pat/shows/w1", { date: L.addDays(today, 10), lineup: ["Gatecreeper"], venue: "Union Transfer", ticketTotal: 55, notes: "secret" });
  store.set("users/pat/shows/w0", { date: L.addDays(today, -5), lineup: ["Past Band"], venue: "TLA" });
  store.set("users/zelda/shows/cw1", { date: L.addDays(today, 10), lineup: ["Gatecreeper"], venue: "Union Transfer" });
  store.set("users/zelda/shows/cw2", { date: L.addDays(today, 20), lineup: ["Frozen Soul"], venue: "Reverb" });
  store.set("users/knox/shows/kw1", { date: L.addDays(today, 10), lineup: ["Gatecreeper"], venue: "Union Transfer" }); // Knox hides upcoming shows
  emails.length = 0; await F.runRecap();
  const w = sentTo("pat")[0];
  assert.ok(w, "Pat gets a weekly recap");
  assert.match(w.subject, /1 crew request waiting/);
  assert.match(w.html, /1 open crew request/); assert.match(w.html, /Gatecreeper/);
  assert.match(w.html, /Crew going too: @zelda_r/); assert.ok(!/@knoxy/.test(w.html), "private upcoming stays private");
  assert.match(w.html, /Frozen Soul/); assert.ok(!/Past Band/.test(w.html)); assert.ok(!/secret/.test(w.html), "no notes in emails");
  assert.ok(sentTo("zelda")[0] && /Crew going too: @pat/.test(sentTo("zelda")[0].html), "Zelda sees Pat is going too");
  // nothing at all -> no recap; weekly off -> no recap
  store.set("users/zed", { name: "Zed", handle: "zed" });
  store.set("users/knox", { name: "Knox", handle: "knoxy", settings: { upcoming: "private", emailWeekly: "off" } });
  emails.length = 0; await F.runRecap(); assert.ok(!sentTo("knox").length && !sentTo("zed").length);
  // the Sunday evening digest doesn't repeat reminders the recap already covered
  store.set("users/pat/shows/w2", { date: tomorrow, lineup: ["Tomorrow Band"], venue: "TLA" });
  emails.length = 0; await F.runRecap(); await F.runDigest();
  assert.strictEqual(sentTo("pat").length, 1, "one email that day, not two");

  // 8. Show catalog (Ticketmaster)
  const C = require("./catalog");
  const ev = (id, date, name, bands, venue, city = "Philadelphia", st = "PA", status = "onsale") => ({ id, name, url: "https://tm.example/" + id,
    dates: { start: { localDate: date, localTime: "19:00:00" }, status: { code: status } }, classifications: [{ genre: { name: "Metal" } }],
    _embedded: { venues: [{ name: venue, city: { name: city }, state: { stateCode: st }, location: { latitude: "39.9526", longitude: "-75.1652" } }], attractions: bands.map(n => ({ name: n })) } });
  const g = C.fromTM(ev("a", L.addDays(today, 30), "Gojira & Mastodon: Mega Monsters Tour", ["Gojira", "Mastodon", "Lorna Shore"], "Xfinity Mobile Arena"));
  assert.strictEqual(g.tour, "Mega Monsters Tour"); assert.strictEqual(g.coHead, true); assert.deepStrictEqual(g.bandKeys, ["gojira", "mastodon", "lornashore"]);
  assert.strictEqual(C.fromTM(ev("p", L.addDays(today, 30), "PARKING: Gojira", ["Gojira"], "Xfinity Mobile Arena")), null, "parking passes skipped");
  assert.strictEqual(C.fromTM(ev("v", L.addDays(today, 30), "Gojira - VIP Packages", ["Gojira"], "Xfinity Mobile Arena")), null, "VIP listings skipped");
  let tmEvents = { PA: [ev("a", L.addDays(today, 30), "Gojira & Mastodon: Mega Monsters Tour", ["Gojira", "Mastodon", "Lorna Shore"], "Xfinity Mobile Arena"),
                        ev("a2", L.addDays(today, 30), "Gojira & Mastodon: Mega Monsters Tour - Presale", ["Gojira", "Mastodon"], "Xfinity Mobile Arena"),
                        ev("b", L.addDays(today, 45), "Insomnium", ["Insomnium", "Omnium Gatherum"], "Reverb", "Reading"),
                        ev("x", L.addDays(today, 50), "Some Pop Act", ["Pop Star"], "Liacouras Center")] };
  const calls = [];
  const tmFetch = async url => { const u = new URL(url); calls.push(u.searchParams.get("apikey"));
    const st = u.searchParams.get("stateCode"), from = u.searchParams.get("startDateTime").slice(0, 10), to = u.searchParams.get("endDateTime").slice(0, 10);
    const list = (tmEvents[st] || []).filter(e => e.dates.start.localDate >= from && e.dates.start.localDate < to);
    return { ok: true, status: 200, json: async () => ({ _embedded: list.length ? { events: list } : undefined, page: { totalPages: 1, number: 0 } }) }; };
  const nop = async () => {};
  assert.deepStrictEqual(await F.runCatalog({ apiKey: "none", fetchImpl: tmFetch, pause: nop }), { skipped: true });
  let c1 = await F.runCatalog({ apiKey: "k", states: C.STATES, fetchImpl: tmFetch, pause: nop });
  assert.strictEqual(c1.added, 3, "presale listing merged into the same show"); assert.strictEqual(c1.announced, 0, "first load isn't 'just announced'"); assert.ok(calls.length > 40 && calls.every(k => k === "k"));
  const cat = () => [...store.keys()].filter(k => k.startsWith("catalog/")).map(k => store.get(k)).filter(c => !/, OH$/.test(c.city || ""));
  const goj = cat().find(c => c.bandKeys.includes("gojira"));
  assert.strictEqual(goj.lineup.length, 3); assert.strictEqual(goj.firstSeen, ""); assert.strictEqual(goj.key, undefined);
  assert.strictEqual(JSON.parse(store.get("catalogMeta/recent").data).length, 0);
  // Discover month shards
  const ml = store.get("catalogMeta/months").list; assert.ok(ml.length >= 1);
  const allUp = ml.flatMap(x => JSON.parse(store.get(`catalogMonths/${x.m}_PA`).data));
  assert.strictEqual(allUp.length, 3); assert.ok(allUp.every(x => x.d >= today && x.u && x.l.length));
  assert.strictEqual(store.get("catalogMeta/months").runs.PA, today, "each state records the day it was refreshed");
  // per-state shards carry venue coordinates; the months list says which states each month has
  const pa = ml.flatMap(x => Object.keys(x.st || {}).map(st => JSON.parse(store.get(`catalogMonths/${x.m}_${st}`).data))).flat();
  assert.strictEqual(pa.length, 3); assert.ok(pa.every(x => x.a === 39.953 && x.n === -75.165), "lat/lng on each row");
  // every state is covered; order: base region, then where people live (and neighbors), then the rest
  assert.deepStrictEqual(C.statesFor([{ state: "OH", radius: 100 }]).slice(0, 5), ["PA", "NJ", "DE", "NY", "OH"]);
  assert.ok(C.statesFor([{ state: "OH", radius: 100 }]).indexOf("KY") < C.statesFor([{ state: "OH", radius: 25 }]).indexOf("KY"));
  assert.strictEqual(C.statesFor([]).length, 51); assert.ok(C.statesFor([]).includes("CA") && C.statesFor([]).includes("DC"));
  // the hourly run does every state not refreshed today (Ohio's shows show up under OH)
  tmEvents.OH = [ev("oh1", L.addDays(today, 40), "Gojira", ["Gojira"], "KEMBA Live!", "Columbus", "OH")];
  const seenStates = new Set(); const tm2 = async url => { seenStates.add(new URL(url).searchParams.get("stateCode")); return tmFetch(url); };
  const all = await F.runCatalog({ apiKey: "k", fetchImpl: tm2, pause: nop });
  assert.ok(seenStates.has("OH") && seenStates.has("CA") && !seenStates.has("PA"), "PA was already done today"); assert.ok(store.get("catalogMeta/months").states.includes("OH"));
  assert.ok(all.states.length >= 47);
  // someone in California sets their area after today's run: already done, nothing to fetch
  assert.deepStrictEqual(await F.areaFetch("CA"), { ready: true });
  // a lock stops two runs at once
  store.set("catalogMeta/lock", { until: Date.now() + 60000 }); assert.deepStrictEqual(await F.runCatalog({ apiKey: "k", states: ["PA"], fetchImpl: tmFetch, pause: nop }), { busy: true }); store.set("catalogMeta/lock", { until: 0 });
  delete tmEvents.OH;
  // second day, nothing changed: no writes
  let c2 = await F.runCatalog({ apiKey: "k", states: C.STATES, fetchImpl: tmFetch, pause: nop, now: new Date(Date.now() + 864e5) });
  assert.strictEqual(c2.added + c2.updated + c2.removed, 0, "unchanged shows aren't rewritten");
  // a time change updates the show but keeps firstSeen; a vanished future show is removed
  tmEvents.PA[2] = { ...tmEvents.PA[2], dates: { ...tmEvents.PA[2].dates, start: { localDate: tmEvents.PA[2].dates.start.localDate, localTime: "20:00:00" } } };
  tmEvents.PA = tmEvents.PA.filter(e => e.id !== "x");
  let c3 = await F.runCatalog({ apiKey: "k", states: C.STATES, fetchImpl: tmFetch, pause: nop });
  assert.strictEqual(c3.updated, 1); assert.strictEqual(c3.removed, 1); assert.strictEqual(cat().length, 2);
  // a show announced after the first load is "just announced"
  tmEvents.PA.push(ev("n", L.addDays(today, 70), "Insomnium", ["Insomnium", "Omnium Gatherum"], "Union Transfer"));
  const c4 = await F.runCatalog({ apiKey: "k", states: C.STATES, fetchImpl: tmFetch, pause: nop });
  assert.strictEqual(c4.announced, 1); assert.strictEqual(cat().find(c => c.venue === "Union Transfer").firstSeen, today);
  // Ticketmaster returns nothing: catalog left alone
  const saved = tmEvents; tmEvents = {};
  assert.strictEqual((await F.runCatalog({ apiKey: "k", states: C.STATES, fetchImpl: tmFetch, pause: nop })).aborted, 1, "PA left alone"); assert.strictEqual(cat().length, 3);
  tmEvents = saved;
  // weekly recap mentions new announcements for bands Pat has logged (Insomnium), not ones he hasn't
  store.set("users/pat/shows/old-ins", { date: L.addDays(today, -400), lineup: ["Insomnium"], venue: "Reverb" });
  emails.length = 0; await F.runRecap();
  const wr = sentTo("pat")[0]; assert.match(wr.html, /Just announced: bands you've seen/); assert.match(wr.html, /Insomnium w\/ Omnium Gatherum/); assert.match(wr.html, /Union Transfer/); assert.ok(!/Reverb, Reading/.test(wr.html.split("Just announced")[1] || ""), "first-load shows aren't 'just announced'");
  assert.ok(!/Gojira/.test(wr.html.split("Just announced")[1] || ""), "only bands you've logged");
  assert.match(wr.html, /tm\.example\/n/);
  // bucket list: Gojira (never seen) now shows up too, first, with a note
  store.set("users/pat", { ...store.get("users/pat"), bucket: ["Gojira"] });
  emails.length = 0; await F.runRecap();
  const wb = sentTo("pat")[0].html;
  // Gojira was in the first load (not "just announced"), so it shows as still on sale
  assert.match(wb, /Still on sale: your bucket list/); assert.match(wb, /Gojira &amp; Mastodon/);
  assert.match(sentTo("pat")[0].subject + wb, /bucket list date on sale/);
  // a brand-new Gojira date is "just announced", flagged as bucket list, and not repeated under "still on sale"
  tmEvents.PA.push(ev("g2", L.addDays(today, 90), "Gojira", ["Gojira"], "The Fillmore Philadelphia"));
  await F.runCatalog({ apiKey: "k", states: C.STATES, fetchImpl: tmFetch, pause: nop });
  emails.length = 0; await F.runRecap();
  const wn = sentTo("pat")[0].html; assert.match(wn, /Just announced for you/); assert.match(wn, /On your bucket list/);
  assert.strictEqual(wn.split("The Fillmore Philadelphia").length - 1, 1, "new date listed once");
  // a band Pat follows (not seen, not on the bucket list) shows in Just announced with a note; unfollowed doesn't
  tmEvents.PA.push(ev("sb1", L.addDays(today, 95), "Spiritbox", ["Spiritbox"], "Franklin Music Hall"));
  await F.runCatalog({ apiKey: "k", states: C.STATES, fetchImpl: tmFetch, pause: nop });
  store.set("users/pat", { ...store.get("users/pat"), follow: ["Spiritbox"] });
  emails.length = 0; await F.runRecap();
  const wf = sentTo("pat")[0].html.split("Just announced")[1] || ""; assert.match(wf, /Spiritbox/); assert.match(wf, /You follow them/);
  store.set("users/pat", { ...store.get("users/pat"), followOff: ["spiritbox"] });
  emails.length = 0; await F.runRecap();
  assert.ok(!/Spiritbox/.test(sentTo("pat")[0].html.split("Just announced")[1] || ""), "unfollowed: left out");
  store.set("users/pat", { ...store.get("users/pat"), follow: [], followOff: [] });
  // area in miles: a ZIP in Pittsburgh with a 50 mi radius leaves out Philadelphia dates (same state, ~300 mi away)
  store.set("users/pat/prefs/home", { zip: "15213", state: "PA", lat: 40.44, lng: -79.95, radius: 50 });
  emails.length = 0; await F.runRecap();
  { const h = (sentTo("pat")[0] || { html: "" }).html; assert.ok(!/Still on sale: your bucket list/.test(h) && !/Gojira/.test(h.split("Just announced")[1] || ""), "out of range by miles: left out"); }
  store.delete("users/pat/prefs/home");

  // 8b. a tour Pat already has a date for: no other dates of it in the recap
  store.set("users/pat/shows/gojtix", { date: L.addDays(today, 30), lineup: ["Gojira", "Mastodon"], coHead: true, venue: "Xfinity Mobile Arena" });
  emails.length = 0; await F.runRecap();
  assert.ok(!/Still on sale: your bucket list/.test(sentTo("pat")[0].html) || !/Gojira &amp; Mastodon/.test(sentTo("pat")[0].html.split("Still on sale")[1] || ""), "tour already logged: other dates hidden");
  assert.ok(!/The Fillmore Philadelphia/.test(sentTo("pat")[0].html.split("Just announced")[1] || ""), "new Gojira date hidden too");
  store.delete("users/pat/shows/gojtix");

  // 9. Show reminders list every show in the next week, but only fire on 7-day / 1-day marks
  for (const k of [...store.keys()]) if (/\/(inbox|shows)\//.test(k) || k.startsWith("mail/") || k.startsWith("catalog")) store.delete(k);
  store.set("users/zz", { name: "Zed", handle: "zed" });
  store.set("users/zz/shows/a", { date: L.addDays(today, 1), lineup: ["Alpha"], venue: "TLA" });
  store.set("users/zz/shows/b", { date: L.addDays(today, 4), lineup: ["Bravo"], venue: "Reverb" });
  store.set("users/zz/shows/c", { date: L.addDays(today, 7), lineup: ["Charlie"], venue: "Union Transfer" });
  store.set("users/zz/shows/d", { date: L.addDays(today, 9), lineup: ["Delta"], venue: "Union Transfer" });
  emails.length = 0; await F.runDigest();
  const rz = sentTo("zz")[0]; assert.ok(rz, "reminder sent");
  assert.match(rz.html, /Your week ahead: 3 shows/); for (const n of ["Alpha", "Bravo", "Charlie"]) assert.match(rz.html, new RegExp(n));
  assert.ok(!/Delta/.test(rz.html), "only the next 7 days"); assert.match(rz.html, /In 4 days/); assert.match(rz.subject, /3 shows this week, starting tomorrow/);
  assert.ok(rz.html.indexOf("Alpha") < rz.html.indexOf("Bravo") && rz.html.indexOf("Bravo") < rz.html.indexOf("Charlie"), "in date order");
  // a show 4 days out alone doesn't trigger an email every day
  store.delete("users/zz/shows/a"); store.delete("users/zz/shows/c");
  emails.length = 0; await F.runDigest(); assert.ok(!sentTo("zz").length, "no 7/1-day mark today, no email");

  // 10. Account emails: confirm-your-email for email sign-ups, welcome once confirmed (or right away for Google)
  emails.length = 0;
  AUTH.newbie = { email: "newbie@example.com", emailVerified: false };
  store.set("users/newbie", { name: "Sam Rivera", handle: "samr" });
  await F.onUserCreated({ params: { uid: "newbie" }, data: { data: () => store.get("users/newbie") } });
  const ve = sentTo("newbie")[0]; assert.ok(ve, "verification sent");
  assert.match(ve.subject, /Confirm your email/); assert.match(ve.html, /Sam, one/);
  assert.match(ve.html, /https:\/\/thepitlog\.com\/\?mode=verifyEmail&amp;oobCode=CODE-newbie/); assert.ok(!/firebaseapp/.test(ve.html), "branded link, not Firebase's page");
  assert.ok(!/stop all emails/.test(ve.html), "no notification-unsubscribe footer on account emails");
  const call = async (tok, body) => { let code = 200, out; const res = { status: c => { code = c; return res; }, json: j => { out = j; } };
    await F.account({ method: "POST", headers: { authorization: tok ? "Bearer " + tok : "" }, body }, res); return { code, out }; };
  assert.strictEqual((await call("", { action: "resend" })).code, 401);
  assert.deepStrictEqual((await call("tok-newbie", { action: "resend" })).out, { result: "wait" }, "resend is rate-limited");
  assert.strictEqual((await call("tok-newbie", { action: "welcome" })).code, 400, "no welcome before confirming");
  AUTH.newbie.emailVerified = true; emails.length = 0;
  assert.deepStrictEqual((await call("tok-newbie", { action: "welcome" })).out, { result: "sent" });
  assert.match(sentTo("newbie")[0].subject, /Welcome to the pit, Sam/); assert.match(sentTo("newbie")[0].html, /@samr/); assert.match(sentTo("newbie")[0].html, /Log your first show/);
  assert.deepStrictEqual((await call("tok-newbie", { action: "welcome" })).out, { result: "already" }, "welcome only once");
  assert.strictEqual(store.get("users/newbie").welcomed, true);
  assert.deepStrictEqual((await call("tok-newbie", { action: "resend" })).out, { verified: true });
  // Google sign-up: already confirmed, so the welcome goes out when the profile is created
  emails.length = 0; AUTH.gg = { email: "gg@example.com", emailVerified: true }; store.set("users/gg", { name: "Gee", handle: "gee" });
  await F.onUserCreated({ params: { uid: "gg" }, data: { data: () => store.get("users/gg") } });
  assert.strictEqual(sentTo("gg").length, 1); assert.match(sentTo("gg")[0].subject, /Welcome/);

  assert.ok(emails.every(e => e.reply_to === "support@thepitlog.com"), "replies go to support");
  assert.ok(emails.every(e => /support@thepitlog\.com/.test(e.html)), "every email names support");
  // 11. Per-person time zones: the hourly digest only goes to people for whom it's 6 PM locally
  for (const k of [...store.keys()]) if (/\/(inbox|shows)\//.test(k) || k.startsWith("mail/")) store.delete(k);
  store.set("users/east", { name: "East", handle: "east", settings: { tz: "America/New_York" } });
  store.set("users/west", { name: "West", handle: "west", settings: { tz: "America/Los_Angeles" } });
  for (const u of ["east", "west"]) store.set(`users/${u}/shows/s`, { date: "2030-01-02", lineup: ["Tz Band"], venue: "TLA" });
  const sixET = new Date("2030-01-01T23:00:00Z"); // 6 PM Eastern = 3 PM Pacific, Jan 1 2030 (show is tomorrow)
  emails.length = 0; await F.runDigest(sixET, { hourly: true });
  assert.ok(sentTo("east").length === 1 && !sentTo("west").length, "east coast at 6 PM, west coast not yet");
  emails.length = 0; await F.runDigest(new Date("2030-01-02T02:00:00Z"), { hourly: true }); // 6 PM Pacific
  assert.ok(sentTo("west").length === 1 && !sentTo("east").length);
  // 12. On-sale alert for an "interested" tour, sent once
  emails.length = 0;
  store.set("users/east", { name: "East", handle: "east", settings: { tz: "America/New_York" }, interested: [{ k: "h:sleeptoken", n: "Sleep Token", u: "https://tm.example/st", o: "2030-01-02T15:00:00Z" }] });
  store.delete("users/east/shows/s");
  await F.runDigest(sixET, { hourly: true });
  assert.match(sentTo("east")[0].subject, /Tickets on sale tomorrow: Sleep Token/); assert.match(sentTo("east")[0].html, /10 AM/);
  emails.length = 0; await F.runDigest(sixET, { hourly: true }); assert.ok(!sentTo("east").length, "only once");
  // 13. Comments land in the owner's digest
  store.set("users/east/shows/c1", { date: "2029-05-05", lineup: ["Comment Band"], venue: "TLA" });
  await F.onComment({ params: { key: "east__c1" }, data: { data: () => ({ uid: "west", text: "That pit was unreal" }) } });
  await F.onComment({ params: { key: "east__c1" }, data: { data: () => ({ uid: "east", text: "own comment" }) } });
  emails.length = 0; await F.runDigest(sixET, { hourly: true });
  { const act = [...store.keys()].filter(k => k.startsWith("users/east/activity/")).map(k => store.get(k));
    assert.ok(act.some(x => x.type === "comment" && x.text === "That pit was unreal" && x.read === false && x.show.id === "c1"), "comment lands in the bell inbox");
    assert.ok(!act.some(x => x.text === "own comment"), "own comments don't"); }
  assert.ok(store.has("users/roxanne/activity/req_pat"), "crew request lands in the bell inbox");
  assert.match(sentTo("east")[0].html, /New comments/); assert.match(sentTo("east")[0].html, /That pit was unreal/); assert.ok(!/own comment/.test(sentTo("east")[0].html));
  // 14. Reports go to support
  emails.length = 0;
  await F.onReport({ data: { data: () => ({ by: "east", target: "west", reason: "Spam", note: "keeps adding me" }) } });
  assert.strictEqual(emails[0].to[0], "support@thepitlog.com"); assert.match(emails[0].subject, /Report: @west/);
  // 15. Unconfirmed sign-ups are flagged for the database rules
  AUTH.unver = { email: "unver@example.com", emailVerified: false }; store.set("users/unver", { name: "U", handle: "unver" });
  await F.onUserCreated({ params: { uid: "unver" }, data: { data: () => store.get("users/unver") } });
  assert.strictEqual(store.get("mail/unver").needsVerify, true);
  // 16. Delete account wipes everything they own
  store.set("users/gone", { name: "Gone", handle: "gone" }); store.set("users/gone/shows/a", { date: "2025-01-01", lineup: ["X"] });
  store.set("users/gone/inbox/i", { type: "added", sent: false }); store.set("publicShows/gone_a", { ownerUid: "gone" }); store.set("handles/gone", { uid: "gone" });
  store.set("friendRequests/gone_east", { from: "gone", to: "east", status: "accepted" }); store.set("friendRequests/west_gone", { from: "west", to: "gone", status: "pending" });
  store.set("publicShows/east_x", { ownerUid: "east" });
  let code = 0, out; const res2 = { status: c => { code = c; return res2; }, json: j => { out = j; } };
  await F.account({ method: "POST", headers: { authorization: "Bearer tok-gone" }, body: { action: "delete" } }, res2); assert.strictEqual(code, 400, "must type DELETE");
  code = 200; await F.account({ method: "POST", headers: { authorization: "Bearer tok-gone" }, body: { action: "delete", confirm: "DELETE" } }, res2);
  assert.deepStrictEqual(out, { result: "deleted" });
  assert.ok(![...store.keys()].some(k => k.includes("gone")), "nothing left: " + [...store.keys()].filter(k => k.includes("gone")).join(","));
  assert.ok(store.has("publicShows/east_x"), "other people's data untouched");
  assert.deepStrictEqual(DELETED_PREFIX, ["users/gone/"]); assert.deepStrictEqual(DELETED_USERS, ["gone"]);
  // 17. Daily ops check emails support about errors / a stale catalog
  emails.length = 0; store.set("catalogMeta/months", { list: [], updated: L.todayET() });
  let ops = await F.runOps(); assert.strictEqual(emails.length, 0, "quiet day, no email"); assert.deepStrictEqual(ops, { errors: 0, stale: false });
  store.set("errors/e1", { msg: "TypeError: x is undefined", where: "app.js:10", build: "44", at: new Date() });
  store.set("errors/e2", { msg: "TypeError: x is undefined", where: "app.js:10", build: "44", at: new Date() });
  store.set("errors/old", { msg: "ancient", at: new Date(Date.now() - 10 * 864e5) });
  store.set("catalogMeta/months", { list: [], updated: "2020-01-01" });
  ops = await F.runOps(); assert.match(emails[0].subject, /2 errors, catalog stale/); assert.match(emails[0].html, /2× TypeError/); assert.ok(!store.has("errors/old"), "old errors cleaned up");
  // 18. setlist.fm mapping and grouping
  const SL = require("./setlists");
  const fakeSL = async url => ({ ok: true, status: 200, json: async () => url.includes("/attended") ? { itemsPerPage: 20, total: 3, setlist: [
      { id: "1", eventDate: "05-10-2025", artist: { name: "Gojira" }, venue: { name: "Xfinity Mobile Arena", city: { name: "Philadelphia", stateCode: "PA" } }, tour: { name: "Mega Monsters" }, sets: { set: [{ song: [{ name: "Stranded" }, { name: "Amazonia" }] }] } },
      { id: "2", eventDate: "05-10-2025", artist: { name: "Mastodon" }, venue: { name: "Xfinity Mobile Arena", city: { name: "Philadelphia", stateCode: "PA" } }, sets: { set: [{ song: [{ name: "Blood and Thunder" }] }] } },
      { id: "3", eventDate: "01-02-2024", artist: { name: "Insomnium" }, venue: { name: "Reverb", city: { name: "Reading", stateCode: "PA" } }, sets: { set: [] } } ] }
    : { setlist: [{ id: "9", eventDate: "05-10-2025", artist: { name: "Gojira" }, venue: { name: "X", city: { name: "Philadelphia", stateCode: "PA" } }, sets: { set: [{ song: [{ name: "Stranded" }, { name: "Intro", tape: true }] }] } }] } });
  const att = await SL.attended("k", "pitfan", fakeSL, async () => {});
  assert.strictEqual(att.shows.length, 2); assert.deepStrictEqual(att.shows[0].bands, ["Gojira", "Mastodon"]); assert.strictEqual(att.shows[0].tour, "Mega Monsters");
  assert.deepStrictEqual(att.shows[0].songs.Gojira, ["Stranded", "Amazonia"]); assert.strictEqual(att.shows[1].date, "2024-02-01");
  const one = await SL.findSetlist("k", "Gojira", "2025-10-05", fakeSL); assert.deepStrictEqual(one.setlist.songs, ["Stranded", "Intro (tape)"]);

  // 19. Spotify artist pages via MusicBrainz (+ Wikidata fallback), cached
  const A = require("./artists"); let calls19 = 0;
  const fakeMB = async url => { calls19++; const j =
      url.includes("/ws/2/artist?query") ? (url.includes("Gojira") ? { artists: [{ id: "g1", name: "Gojira", score: 100 }, { id: "g2", name: "Gojira Tribute", score: 60 }] }
        : url.includes("Spiritbox") ? { artists: [{ id: "s1", name: "Spiritbox", score: 100 }] } : { artists: [{ id: "x", name: "Someone Else", score: 90 }] })
    : url.includes("/artist/g1") ? { relations: [{ url: { resource: "https://open.spotify.com/artist/0GDGKpJFhVpcjIGF8N6Ewt?si=abc" } }] }
    : url.includes("/artist/s1") ? { relations: [{ url: { resource: "https://www.wikidata.org/wiki/Q55" } }] }
    : url.includes("Q55") ? { entities: { Q55: { claims: { P1902: [{ mainsnak: { datavalue: { value: "4MzJMcHvrWTtxwJ7dBp6F5" } } }] } } } } : {};
    return { ok: true, status: 200, json: async () => j }; };
  const nopause = { fetchImpl: fakeMB, pause: async () => {} };
  assert.deepStrictEqual(await A.lookup("Gojira", nopause), { spotify: "https://open.spotify.com/artist/0GDGKpJFhVpcjIGF8N6Ewt", mbid: "g1" });
  assert.strictEqual((await A.lookup("Spiritbox", nopause)).spotify, "https://open.spotify.com/artist/4MzJMcHvrWTtxwJ7dBp6F5", "Wikidata fallback");
  assert.strictEqual((await A.lookup("Unknown Band", nopause)).spotify, "", "no exact-name match, no guess");
  calls19 = 0;
  const l1 = await F.artistLinks(["Gojira", "Unknown Band"], nopause); assert.strictEqual(l1.Gojira, "https://open.spotify.com/artist/0GDGKpJFhVpcjIGF8N6Ewt");
  const cc19 = calls19; await F.artistLinks(["Gojira", "Unknown Band"], nopause); assert.strictEqual(calls19, cc19, "second time comes from the cache");

  // 20. Past shows finder: exact artist match, paging, full bill per night
  const urls20 = [];
  const fake20 = async url => { urls20.push(url); return { ok: true, status: 200, json: async () => {
    if (url.includes("/search/artists")) return { artist: [{ mbid: "t-1", name: "Varials Tribute" }, { mbid: "aaaaaaaa-1111-2222-3333-444444444444", name: "Varials" }] };
    if (url.includes("/artist/")) { const p = Number(url.split("p=")[1]); return { itemsPerPage: 20, total: 45, setlist: Array.from({ length: p === 3 ? 5 : 20 }, (_, i) => ({ id: p + "-" + i, eventDate: "1" + (i % 9) + "-0" + ((p % 9) + 1) + "-2019", artist: { name: "Varials" }, venue: { id: "3bd6bc5c", name: "The Foundry", city: { name: "Philadelphia", stateCode: "PA", country: { code: "US" } } }, tour: i % 2 ? { name: "Pain Tour" } : undefined, sets: { set: [{ song: [{ name: "A" }] }] } })) }; }
    if (url.includes("venueId=")) return { setlist: [
      { id: "o", eventDate: "12-03-2019", artist: { name: "Varials" }, venue: { name: "The Foundry", city: { name: "Philadelphia", stateCode: "PA" } }, sets: { set: [{ song: [{ name: "A" }, { name: "B" }] }] } },
      { id: "h", eventDate: "12-03-2019", artist: { name: "Knocked Loose" }, venue: { name: "The Foundry", city: { name: "Philadelphia", stateCode: "PA" } }, tour: { name: "Spring Tour" }, sets: { set: [{ song: [{ name: "X" }, { name: "Y" }, { name: "Z" }] }] } } ] };
    return null; } }; };
  const past = await SL.pastShows("k", { artist: "varials" }, fake20, async () => {});
  assert.strictEqual(past.artist, "Varials", "picks the exact name, not the tribute act"); assert.strictEqual(past.shows.length, 45); assert.strictEqual(past.more, false);
  assert.strictEqual(past.shows[1].tour, "Pain Tour"); assert.strictEqual(past.shows[0].venueId, "3bd6bc5c"); assert.strictEqual(past.shows[0].city, "Philadelphia, PA");
  const yr20 = await SL.pastShows("k", { mbid: "aaaaaaaa-1111-2222-3333-444444444444", artist: "Varials", year: "2019" }, fake20, async () => {});
  assert.ok(urls20.some(u => u.includes("artistMbid=aaaaaaaa-1111-2222-3333-444444444444&year=2019")), "year search uses the setlist search");
  { const urls = [], one = { id: "v", eventDate: "12-03-2019", artist: { name: "Varials" }, venue: { name: "The Foundry", city: { name: "Philadelphia", stateCode: "PA" } } };
    const f = async u => { urls.push(u); return { ok: true, status: u.includes("cityName=Philly") || u.includes("venueName=The%20Foundry") ? 200 : 404, json: async () => ({ itemsPerPage: 20, total: 1, setlist: [one] }) }; };
    assert.strictEqual((await SL.pastAt("k", { mbid: "m", venue: "The Foundry" }, f, async () => {})).shows[0].venue, "The Foundry"); assert.strictEqual(urls.length, 1, "a venue match needs one call");
    assert.strictEqual((await SL.pastAt("k", { mbid: "m", venue: "Philly" }, f, async () => {})).shows.length, 1, "falls back to a city"); assert.strictEqual((await SL.pastAt("k", { mbid: "m", venue: "Nope" }, f, async () => {})).shows.length, 0); }
  const night = await SL.pastNight("k", { venueId: "3bd6bc5c", date: "2019-03-12" }, fake20);
  assert.deepStrictEqual(night.bands, ["Knocked Loose", "Varials"], "longest set first"); assert.strictEqual(night.tour, "Spring Tour"); assert.deepStrictEqual(night.songs.Varials, ["A", "B"]);
  await assert.rejects(SL.pastNight("k", { venueId: "x/../", date: "2019-03-12" }, fake20));
  // 20b. headliner order: a grind opener's 25 short songs don't make it the headliner
  const set = (artist, n, tour, encore) => ({ id: artist, eventDate: "09-03-2023", artist: { name: artist }, venue: { name: "Underground Arts", city: { name: "Philadelphia", stateCode: "PA" } }, ...(tour ? { tour: { name: tour } } : {}),
    sets: { set: [{ song: Array.from({ length: n }, (_, i) => ({ name: artist + i })) }, ...(encore ? [{ encore: 1, song: [{ name: "E" }] }] : [])] } });
  const nightOf = list => async () => ({ ok: true, status: 200, json: async () => ({ setlist: list }) });
  const n1 = await SL.pastNight("k", { venueId: "abc123", date: "2023-03-09" }, nightOf([set("Full of Hell", 25, "Fit For An Autopsy & The Acacia Strain Tour"), set("The Acacia Strain", 14, "Fit For An Autopsy & The Acacia Strain Tour"), set("Fit For An Autopsy", 11, "Fit For An Autopsy & The Acacia Strain Tour"), set("Primitive Man", 5)]));
  assert.deepStrictEqual(n1.bands, ["Fit For An Autopsy", "The Acacia Strain", "Full of Hell", "Primitive Man"], "tour name decides the headliners: " + n1.bands.join(","));
  assert.ok(n1.sure && n1.coHead, "sure, and a co-headline");
  const n2 = await SL.pastNight("k", { venueId: "abc123", date: "2023-03-09" }, nightOf([set("Full of Hell", 25), set("Fit For An Autopsy", 11, "", true)]));
  assert.deepStrictEqual(n2.bands, ["Fit For An Autopsy", "Full of Hell"], "encore beats song count"); assert.ok(n2.sure && !n2.coHead);
  const n3 = await SL.pastNight("k", { venueId: "abc123", date: "2023-03-09" }, nightOf([set("Full of Hell", 25), set("Fit For An Autopsy", 11)]));
  assert.ok(!n3.sure, "song count alone isn't sure");

  // 21. 🤘 likes in the digest: grouped per show, never the headline
  const dl = L.buildDigest({ items: [
    { type: "like", fromHandle: "zelda", show: { id: "s1", date: "2026-11-20", lineup: ["Whitechapel"], venue: "Starland Ballroom", city: "Sayreville, NJ" } },
    { type: "like", fromHandle: "knox", show: { id: "s1", date: "2026-11-20", lineup: ["Whitechapel"], venue: "Starland Ballroom", city: "Sayreville, NJ" } },
    { type: "comment", fromHandle: "melvin", text: "insane pit", show: { id: "s1", date: "2026-11-20", lineup: ["Whitechapel"], venue: "Starland Ballroom" } } ], reminders: [], today: "2026-11-22" });
  assert.match(dl.body, /Horns up/); assert.match(dl.body, /@zelda, @knox threw 🤘/); assert.match(dl.summary, /2 🤘/); assert.match(dl.subject, /melvin/);

  // 22. Phone notifications: tags push right away, dead tokens are dropped, likes are off unless turned on, noon "tonight" reminder
  store.set("users/zoe", { name: "Zoe Q", handle: "zoe", pushOn: true, settings: { tz: "America/New_York" } });
  store.set("users/zoe/push/p1", { token: "good" }); store.set("users/zoe/push/p2", { token: "dead" });
  PUSHES.length = 0;
  let n22 = await F.pushTo("zoe", "tags", { title: "@pat tagged you", body: "x", url: "./?go=tags" });
  assert.strictEqual(n22, 1); assert.strictEqual(PUSHES[0].data.title, "@pat tagged you"); assert.ok(!store.has("users/zoe/push/p2"), "dead token removed");
  assert.strictEqual(await F.pushTo("zoe", "likes", { title: "🤘" }), 0, "likes start off");
  store.set("users/zoe", { ...store.get("users/zoe"), settings: { tz: "America/New_York", pushLikes: "on", pushTags: "off" } });
  assert.strictEqual(await F.pushTo("zoe", "likes", { title: "🤘" }), 1); assert.strictEqual(await F.pushTo("zoe", "tags", { title: "t" }), 0, "tags switched off");
  const noonET = new Date(); const lp22 = L.localParts("America/New_York", noonET); noonET.setTime(noonET.getTime() + (12 - lp22.hour) * 3600e3);
  const lpn = L.localParts("America/New_York", noonET);
  store.set("users/zoe/shows/z1", { date: lpn.date, lineup: ["Whitechapel", "Chelsea Grin"], venue: "Starland Ballroom", city: "Sayreville, NJ" });
  PUSHES.length = 0; await F.runPushHourly(noonET);
  assert.ok(PUSHES.some(m => /Tonight/.test(m.data.title) && /Whitechapel/.test(m.data.body)), "noon reminder for tonight's show");
  PUSHES.length = 0; await F.runPushHourly(noonET); assert.ok(!PUSHES.some(m => /Tonight/.test(m.data.title)), "only once a day");

  // 23. Band profile: Wikidata basics + Wikipedia summary/photo (picks the band, not the same-named film)
  const A23 = require("./artists");
  const ent = (id, label, desc, claims, enwiki) => ({ id, labels: { en: { value: label } }, descriptions: { en: { value: desc } }, claims, sitelinks: enwiki ? { enwiki: { title: enwiki } } : {} });
  const v = x => [{ mainsnak: { datavalue: { value: x } } }];
  const E = {
    Q1: ent("Q1", "Insomnium", "1997 film", { P31: v({ id: "Q11424" }) }, "Insomnium (film)"),
    Q2: ent("Q2", "Insomnium", "Finnish melodic death metal band", { P31: v({ id: "Q215380" }), P571: v({ time: "+1997-00-00T00:00:00Z" }), P740: v({ id: "Q10" }), P495: v({ id: "Q11" }),
      P136: [...v({ id: "Q20" }), ...v({ id: "Q21" })], P856: v("https://insomnium.net"), P1902: v("sp9"), P2003: v("insomniumofficial") }, "Insomnium"),
    Q10: { labels: { en: { value: "Joensuu" } } }, Q11: { labels: { en: { value: "Finland" } } }, Q20: { labels: { en: { value: "melodic death metal" } } }, Q21: { labels: { en: { value: "doom metal" } } } };
  const fake23 = async url => ({ ok: true, status: 200, json: async () => {
    if (url.includes("wbsearchentities")) return { search: [{ id: "Q1", label: "Insomnium", description: "1997 film" }, { id: "Q2", label: "Insomnium", description: "Finnish melodic death metal band" }] };
    if (url.includes("wbgetentities")) { const ids = decodeURIComponent(url.split("ids=")[1].split("&")[0]).split("|"); return { entities: Object.fromEntries(ids.map(i => [i, E[i]])) }; }
    if (url.includes("page/summary/Insomnium")) return { type: "standard", extract: "Insomnium is a Finnish melodic death metal band from Joensuu.", originalimage: { source: "https://upload.wikimedia.org/i.jpg", width: 1200 }, content_urls: { desktop: { page: "https://en.wikipedia.org/wiki/Insomnium" } } };
    return {}; } });
  const bi = await A23.bandInfo("insomnium", { fetchImpl: fake23 });
  assert.strictEqual(bi.found, true); assert.strictEqual(bi.name, "Insomnium"); assert.strictEqual(bi.origin, "Joensuu, Finland"); assert.strictEqual(bi.formed, "1997");
  assert.deepStrictEqual(bi.genres, ["melodic death metal", "doom metal"]); assert.strictEqual(bi.links.spotify, "https://open.spotify.com/artist/sp9");
  assert.strictEqual(bi.links.instagram, "https://www.instagram.com/insomniumofficial/"); assert.strictEqual(bi.links.site, "https://insomnium.net");
  assert.match(bi.about, /melodic death metal band/); assert.strictEqual(bi.image, "https://upload.wikimedia.org/i.jpg");
  const fake23b = async url => ({ ok: true, status: 200, json: async () => {
    if (url.includes("wbsearchentities")) return { search: [] };
    if (url.includes("list=search")) return { query: { search: [{ title: "156/Silence" }] } };
    if (url.includes("page/summary/156%2FSilence") || url.includes("page/summary/156/Silence")) return { type: "standard", extract: "156/Silence is an American metalcore band from Pittsburgh founded in 2015.", wikibase_item: "Q77", content_urls: { desktop: { page: "https://en.wikipedia.org/wiki/156/Silence" } } };
    if (url.includes("wbgetentities") && url.includes("Q77")) return { entities: { Q77: { claims: { P571: [{ mainsnak: { datavalue: { value: { time: "+2015-00-00T00:00:00Z" } } } }] }, labels: { en: { value: "156/Silence" } } } } };
    if (url.includes("deezer")) return { data: [{ name: "156/Silence", picture_xl: "https://e-cdns-images.dzcdn.net/images/artist/abc/1000x1000.jpg", picture_big: "https://e-cdns-images.dzcdn.net/images/artist/abc/500x500.jpg", link: "https://www.deezer.com/artist/1" }] };
    if (url.includes("page/summary")) return { type: "standard", extract: "Something else entirely." };
    return {}; } });
  const b156 = await A23.bandInfo("156/Silence", { fetchImpl: fake23b });
  assert.match(b156.about, /metalcore band/); assert.strictEqual(b156.formed, "2015", "origin/years from the article's Wikidata entry"); assert.strictEqual(b156.image, "https://e-cdns-images.dzcdn.net/images/artist/abc/1000x1000.jpg"); assert.strictEqual(b156.imageCredit, "Deezer");
  const sl = await A23.lookup("Insomnium", { fetchImpl: fake23, pause: async () => {} }); assert.strictEqual(sl.spotify, "https://open.spotify.com/artist/sp9", "Spotify from Wikidata, no MusicBrainz needed");

  // 24. Traffic counter: opens, unique visitors, screens, referrers; report is owner-only
  { const day = L.todayET(new Date());
    await F.recordHit({ t: "open", v: "visitor-aaaa", u: false, m: true, r: "www.google.com", s: {} });
    await F.recordHit({ t: "open", v: "visitor-aaaa", u: true, m: true, r: "" });
    await F.recordHit({ t: "open", v: "visitor-bbbb", u: false, m: false, r: "instagram.com" });
    await F.recordHit({ t: "screens", v: "visitor-aaaa", s: { home: 3, disc: 2, "../evil": 4 } });
    await F.recordHit({ t: "open", v: "x" });
    const tr = store.get(`traffic/${day}`);
    assert.strictEqual(tr.opens, 3); assert.strictEqual(tr.uniques, 2); assert.strictEqual(tr.uniquesIn, 1);
    assert.deepStrictEqual(tr.refs, { google_com: 1, direct: 1, instagram_com: 1 }); assert.deepStrictEqual(tr.dev, { phone: 2, desktop: 1 });
    assert.deepStrictEqual(tr.screens, { home: 3, disc: 2, other: 4 }); assert.strictEqual(tr.views, 9);
    assert.ok(![...store.keys()].some(k => k.includes("visitor-aaaa")), "visitor IDs stored hashed");
    const rep = await F.trafficReport(); assert.strictEqual(rep.days.length, 30); assert.strictEqual(rep.days[29].opens, 3); assert.ok(rep.users > 0);
    // true uniques: same account on two browsers = 1 person; a browser that signs in later in the day joins that account
    const yday = new Date(Date.now() - 864e5);
    await F.recordHit({ t: "open", v: "phone-1111", u: true, a: "userA" }, yday);
    await F.recordHit({ t: "open", v: "laptop-222", u: true, a: "userA" });
    await F.recordHit({ t: "open", v: "guest-3333", u: false });
    await F.recordHit({ t: "open", v: "guest-4444", u: false }); await F.recordHit({ t: "who", v: "guest-4444", a: "userB" });
    const r2 = await F.trafficReport();
    // today: visitor-aaaa(signed in, no uid sent), visitor-bbbb, laptop(userA), guest-3333, guest-4444(userB); yesterday: phone(userA)
    assert.deepStrictEqual(r2.unique.d7, { all: 5, signedIn: 2, guests: 3 }, "userA counted once across browsers and days");
    assert.ok(![...store.keys()].some(k => /userA|phone-1111/.test(k) || JSON.stringify(store.get(k) || {}).includes("userA")), "ids stored hashed"); }
  // 25. People you may know: friend of a friend, and someone public at the same show
  { const put = (id, v) => store.set(id, v);
    put("users/pmA", { name: "A", handle: "pma" }); put("users/pmB", { name: "B", handle: "pmb" }); put("users/pmC", { name: "C", handle: "pmc" }); put("users/pmD", { name: "D", handle: "pmd" });
    put("users/pmE", { name: "E", handle: "pme", settings: { suggestMe: "off" } }); put("users/pmF", { name: "F", handle: "pmf" }); put("users/pmF/blocks/pmA", { at: 1 });
    put("friendRequests/pmA_pmB", { from: "pmA", to: "pmB", status: "accepted" }); put("friendRequests/pmB_pmC", { from: "pmB", to: "pmC", status: "accepted" });
    put("friendRequests/pmB_pmE", { from: "pmB", to: "pmE", status: "accepted" }); put("friendRequests/pmF_pmB", { from: "pmF", to: "pmB", status: "accepted" });
    put("users/pmA/shows/s1", { date: "2026-03-03", venue: "The Fillmore Philadelphia", lineup: ["Knocked Loose"] });
    put("publicShows/pmD_x", { ownerUid: "pmD", date: "2026-03-03", venue: "Fillmore Philadelphia", lineup: ["Knocked Loose"] });
    put("publicShows/pmC_y", { ownerUid: "pmC", date: "2026-03-03", venue: "Union Transfer", lineup: ["Other"] });
    const r = await F.suggestPeople("pmA", { fresh: true });
    assert.deepStrictEqual(r.list.map(x => x.handle).sort(), ["pmc", "pmd"], "friend-of-friend + same show; skips opted-out and people who blocked you");
    assert.strictEqual(r.list.find(x => x.handle === "pmc").mutual, 1); assert.deepStrictEqual(r.list.find(x => x.handle === "pmc").mutualNames, ["@pmb"]);
    assert.strictEqual(r.list.find(x => x.handle === "pmd").shows[0].band, "Knocked Loose");
    put("friendRequests/pmA_pmD", { from: "pmA", to: "pmD", status: "pending" });
    assert.ok(!(await F.suggestPeople("pmA", { fresh: true })).list.some(x => x.handle === "pmd"), "pending requests skipped"); }

  // 26. Crew links keep a current copy of each person's name, username and photo
  { store.set("users/cpA", { name: "Zelda C", handle: "djentyghoul", photoURL: "https://img/c.jpg", seenBuild: 79 });
    store.set("friendRequests/cpP_cpA", { from: "cpP", to: "cpA", status: "accepted", family: "active", toName: "", toHandle: "quasarzelda", toPhoto: "" });
    store.set("friendRequests/cpA_cpS", { from: "cpA", to: "cpS", status: "accepted", fromName: "Zelda C", fromHandle: "djentyghoul", fromPhoto: "https://img/c.jpg" });
    await F.onProfileChange({ params: { uid: "cpA" }, data: { before: { data: () => ({ name: "Zelda C", handle: "djentyghoul", photoURL: "https://img/c.jpg", seenBuild: 78 }) }, after: { data: () => store.get("users/cpA") } } });
    const r = store.get("friendRequests/cpP_cpA"); assert.deepStrictEqual([r.toName, r.toHandle, r.toPhoto, r.family], ["Zelda C", "djentyghoul", "https://img/c.jpg", "active"]);
    assert.strictEqual(await F.syncCrewCopies("cpA", store.get("users/cpA")), 0, "nothing rewritten when already current");
    // unrelated profile edits don't trigger it
    store.set("friendRequests/cpP_cpA", { ...r, toName: "stale" });
    await F.onProfileChange({ params: { uid: "cpA" }, data: { before: { data: () => store.get("users/cpA") }, after: { data: () => ({ ...store.get("users/cpA"), bio: "new" }) } } });
    assert.strictEqual(store.get("friendRequests/cpP_cpA").toName, "stale"); }

  // 27. setlist.fm: busy answers are retried, results are shared, and past shows fill in by themselves
  { const SLm = require("./setlists"); let n = 0, calls = [];
    const busyOnce = async url => { calls.push(url); if (n++ === 0) return { ok: false, status: 429, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => ({ setlist: url.includes("Gojira") ? [{ id: "1", eventDate: "05-10-2025", artist: { name: "Gojira" }, venue: { name: "X", city: { name: "Philadelphia", stateCode: "PA" } }, sets: { set: [{ song: [{ name: "Stranded" }] }] } }] : [] }) }; };
    const nowait = { sleep: async () => {} };
    const r1 = await SLm.cachedSetlist(fakeDb, "k", "Gojira", "2025-10-05", { fetchImpl: busyOnce, opts: nowait });
    assert.deepStrictEqual(r1.setlist.songs, ["Stranded"], "a busy answer is retried, not shown as a failure"); assert.strictEqual(calls.length, 2);
    const r2 = await SLm.cachedSetlist(fakeDb, "k", "gojira", "2025-10-05", { fetchImpl: busyOnce, opts: nowait });
    assert.ok(r2.cached && r2.setlist.songs.length === 1 && calls.length === 2, "second person gets it from the shared cache");
    const r3 = await SLm.cachedSetlist(fakeDb, "k", "Nobody", "2025-10-05", { cacheOnly: true });
    assert.ok(r3.unknown && !r3.setlist, "cache-only lookups never call setlist.fm");
    // nightly fill: a show from 3 days ago with no setlist gets one
    const day = L.addDays(L.todayET(new Date()), -3); store.set("users/slA/shows/x1", { date: day, lineup: ["Gojira", "Nobody"], venue: "X" });
    store.set("users/slB/shows/x2", { date: day, lineup: ["Gojira"], venue: "X", songs: { Gojira: ["Kept"] } });
    const fill = await F.runFillSetlists({ key: "k", fetchImpl: busyOnce, opts: nowait });
    assert.deepStrictEqual(store.get("users/slA/shows/x1").songs, { Gojira: ["Stranded"] }); assert.strictEqual(store.get("users/slA/shows/x1").setlistAuto, true);
    assert.deepStrictEqual(store.get("users/slB/shows/x2").songs, { Gojira: ["Kept"] }, "existing setlists are left alone"); assert.ok(fill.filled >= 1); }

  // 28. Band page: recent setlists (latest set + how often songs come up), cached per band
  { const SLm = require("./setlists"); let hits = 0;
    const f = async () => { hits++; return { ok: true, status: 200, json: async () => ({ setlist: [
      { id: "a", eventDate: "01-12-2026", artist: { name: "Gojira" }, venue: { name: "A", city: { name: "Boston", stateCode: "MA" } }, sets: { set: [{ song: [{ name: "Stranded" }, { name: "Amazonia" }, { name: "Intro", tape: true }] }] } },
      { id: "b", eventDate: "03-12-2026", artist: { name: "Gojira" }, venue: { name: "B", city: { name: "NYC", stateCode: "NY" } }, sets: { set: [{ song: [{ name: "Stranded" }, { name: "Silvera" }] }] } },
      { id: "c", eventDate: "02-12-2026", artist: { name: "Gojira Tribute" }, venue: { name: "C", city: {} }, sets: { set: [{ song: [{ name: "Stranded" }] }] } }] }) }; };
    const r = await SLm.recentSetlists(fakeDb, "k", "Gojira", { fetchImpl: f, opts: { sleep: async () => {} } });
    assert.strictEqual(r.last.date, "2026-12-03"); assert.strictEqual(r.of, 2); assert.deepStrictEqual(r.top[0], ["Stranded", 2]); assert.ok(!r.top.some(([s]) => /tape/.test(s)), "tapes left out of counts");
    await SLm.recentSetlists(fakeDb, "k", "gojira", { fetchImpl: f, opts: { sleep: async () => {} } }); assert.strictEqual(hits, 1, "cached for a day"); }

  // 29. Crew requests waiting a week get one reminder
  { store.set("users/rqA", { name: "A", handle: "rqa" }); store.set("users/rqB", { name: "B", handle: "rqb" });
    store.set("friendRequests/rqA_rqB", { from: "rqA", to: "rqB", status: "pending", createdAt: { seconds: (Date.now() - 8 * 864e5) / 1000 } });
    store.set("friendRequests/rqB_rqC", { from: "rqB", to: "rqC", status: "pending", createdAt: { seconds: (Date.now() - 2 * 864e5) / 1000 } });
    const r1 = await F.runRequestReminders(); assert.ok(r1.sent >= 1);
    assert.ok(store.get("users/rqB/activity/reqrem_rqA"), "reminder in the bell"); assert.strictEqual(store.get("users/rqB/activity/reqrem_rqA").fromName, require("./privacy").outside(store.get("users/rqA")) || store.get("users/rqA").handle, "a request isn't crew yet: no whole name"); assert.ok(store.get("friendRequests/rqA_rqB").reminded);
    assert.ok(!store.get("friendRequests/rqB_rqC").reminded, "newer requests left alone");
    const r2 = await F.runRequestReminders(); assert.ok(!Object.keys(store.get("users/rqB/activity/reqrem_rqA")).length || r2.sent === 0, "only once"); }

  // 30. On this day: one 9 AM push for a show from this date in an earlier year
  { const nine = new Date(); const lp = L.localParts("America/New_York", nine); nine.setTime(nine.getTime() + (9 - lp.hour) * 3600e3);
    const d9 = L.localParts("America/New_York", nine).date, past = (Number(d9.slice(0, 4)) - 3) + d9.slice(4);
    store.set("users/zoe/shows/old1", { date: past, lineup: ["Converge"], venue: "Union Transfer", city: "Philadelphia, PA" });
    PUSHES.length = 0; await F.runPushHourly(nine);
    assert.ok(PUSHES.some(m => /On this day/.test(m.data.title) && /3 years ago: Converge/.test(m.data.body)), "on this day push");
    PUSHES.length = 0; await F.runPushHourly(nine); assert.ok(!PUSHES.some(m => /On this day/.test(m.data.title)), "once a day");
    store.set("users/zoe", { ...store.get("users/zoe"), settings: { ...store.get("users/zoe").settings, pushMemories: "off" } });
    assert.strictEqual(await F.pushTo("zoe", "memories", { title: "x" }), 0, "can be switched off"); }

  // 31. Who's in?: only crew hear about it; answers go back to the asker; old asks are cleaned up
  { store.set("users/plA", { name: "Ann", handle: "ann" }); store.set("users/plB", { name: "Bo", handle: "bo" }); store.set("users/plC", { name: "Cy", handle: "cy" });
    store.set("friendRequests/plA_plB", { from: "plA", to: "plB", status: "accepted" });
    const p0 = { by: "plA", date: "2099-05-01", lineup: ["Gojira"], venue: "The Met", city: "Philadelphia, PA", crew: ["plA", "plB", "plC"], answers: { plA: "going" } };
    await F.onPlanWrite({ params: { id: "pl1" }, data: { before: { exists: false }, after: { exists: true, data: () => p0 } } });
    assert.strictEqual(store.get("users/plB/activity/plan_pl1").type, "plan"); assert.ok(!store.has("users/plC/activity/plan_pl1"), "not in their crew: no notice");
    const p1 = { ...p0, answers: { plA: "going", plB: "maybe" } };
    await F.onPlanWrite({ params: { id: "pl1" }, data: { before: { exists: true, data: () => p0 }, after: { exists: true, data: () => p1 } } });
    assert.strictEqual(store.get("users/plA/activity/planans_pl1_plB").answer, "maybe");
    store.set("plans/old", { by: "plA", date: "2020-01-01", crew: ["plA"] }); store.set("plans/pl1", p1);
    await F.runRequestReminders(); assert.ok(!store.has("plans/old") && store.has("plans/pl1"), "old asks cleared"); }

  // 32. Venue map: cached lookups, city fallback, a few new places per call
  { let calls = 0; const f = async q => { calls++; return /Nowhere Hall/.test(q) ? null : /^Smallville/.test(q) ? [40, -75] : [39.95, -75.16]; };
    const r1 = await F.venueGeo([{ v: "Union Transfer", c: "Philadelphia, PA" }, { v: "Nowhere Hall", c: "Smallville, PA" }], f);
    assert.deepStrictEqual(r1.pts["Union Transfer|Philadelphia, PA"], [39.95, -75.16, 0]); assert.deepStrictEqual(r1.pts["Nowhere Hall|Smallville, PA"], [40, -75, 1], "city fallback");
    const c1 = calls; await F.venueGeo([{ v: "union transfer", c: "Philadelphia, PA" }], f); assert.strictEqual(calls, c1, "cached");
    const many = Array.from({ length: 10 }, (_, i) => ({ v: "Hall " + i, c: "X" })), r3 = await F.venueGeo(many, f);
    assert.ok(r3.pending >= 4 && Object.keys(r3.pts).length <= 6, "a few new lookups per call"); }

  // 33. Missing setlist: closest other night on the same tour, within 60 days
  { const SLm = require("./setlists"); let hits = 0;
    const sl = (id, d, tour, artist = "Dying Wish", venue = "V" + id) => ({ id, eventDate: d, artist: { name: artist }, tour: { name: tour }, venue: { name: venue, city: { name: "C", stateCode: "NY" } }, sets: { set: [{ song: [{ name: "Song " + id }] }] } });
    const f = async () => { hits++; return { ok: true, status: 200, json: async () => ({ setlist: [
      sl("far", "01-06-2026", "Old Tour"), sl("other", "20-11-2026", "Fest Run"), sl("near", "16-11-2026", "Fall Tour"), sl("near2", "10-11-2026", "Fall Tour"),
      sl("same", "18-11-2026", "Fall Tour", "Dying Wish"), sl("trib", "17-11-2026", "Fall Tour", "Dying Wish Tribute"), { ...sl("empty", "19-11-2026", "Fall Tour"), sets: { set: [] } }] }) }; };
    store.set("users/x", {}); const r = await SLm.nearbySetlists(fakeDb, "k", "Dying Wish", "2026-11-18", { fetchImpl: f, opts: { sleep: async () => {} } });
    const ds = r.picks.map(x => x.date);
    assert.strictEqual(ds[0], "2026-11-16", "closest same-tour night first"); assert.ok(!ds.includes("2026-11-18") && !ds.includes("2026-06-01") && !ds.includes("2026-11-17") && !ds.includes("2026-11-19"), "not that night, too far, other artists, or empty sets");
    const h = hits; await SLm.nearbySetlists(fakeDb, "k", "dying wish", "2026-11-18", { fetchImpl: f, opts: { sleep: async () => {} } }); assert.strictEqual(hits, h, "cached"); }


  // 34. MerchBabes link: only upcoming, sure, own listings sync; MerchBabes can add and remove only its own shows
  { const MBm = require("./merchbabes"); const sent = [];
    const f = async (url, init) => { sent.push(JSON.parse(init.body)); return { ok: true }; };
    const fut = L.addDays(today, 20), past = L.addDays(today, -20), base = { date: fut, lineup: ["Ghost"], venue: "Wells Fargo Center", city: "Philadelphia, PA" };
    const call = (args) => MBm.onShow(fakeDb, { secret: "s3cret", today, fetchImpl: f, uid: "mbu", ...args });
    assert.strictEqual(await call({ showId: "a", before: null, after: base }), null, "not linked: nothing sent");
    store.set("mbLinks/mbu", { mbUser: "x" });
    assert.strictEqual(await call({ showId: "a", before: null, after: base }), "upsert");
    assert.strictEqual(await call({ showId: "a", before: base, after: { ...base, notes: "great", wentWith: ["Zelda"], photos: [1] } }), null, "notes/crew/photos don't sync");
    assert.ok(!JSON.stringify(sent).includes("Zelda"), "went-with never leaves Pit Log");
    assert.strictEqual(await call({ showId: "b", before: null, after: { ...base, date: past } }), "upsert", "past shows sync too");
    assert.strictEqual(await call({ showId: "c", before: null, after: { ...base, unsure: true } }), null, "maybe shows don't sync");
    assert.strictEqual(await call({ showId: "a", before: base, after: { ...base, unsure: true } }), "remove", "turning into a maybe removes it");
    assert.strictEqual(await call({ showId: "d", before: null, after: { ...base, src: "merchbabes" } }), null, "no echo of MerchBabes' own adds");
    assert.strictEqual(await call({ showId: "f", before: null, after: { ...base, addedBy: "zelda" } }), null, "unconfirmed Crew Family copy doesn't sync");
    assert.strictEqual(await call({ showId: "f", before: { ...base, addedBy: "zelda" }, after: { ...base, addedBy: "zelda", familyOk: true } }), "upsert", "confirming a Crew Family copy syncs it");
    assert.strictEqual(await call({ showId: "f", before: { ...base, addedBy: "zelda", familyOk: true }, after: null }), "remove");
    assert.strictEqual(await call({ showId: "a", before: base, after: null }), "remove", "deleting removes");
    assert.strictEqual(sent.length, 6);
    const res = () => { const r = { code: 200, body: null, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; } }; return r; };
    const auth = require("firebase-admin/auth").getAuth();
    const req = (body, key = "s3cret") => ({ method: "POST", headers: { authorization: `Bearer ${key}` }, body });
    let r = res(); await MBm.handle(fakeDb, auth, req({ op: "list", pitlog_uid: "mbu" }, "wrong"), r, "s3cret", today); assert.strictEqual(r.code, 401, "wrong secret refused");
    r = res(); await MBm.handle(fakeDb, auth, req({ op: "list", pitlog_uid: "nobody" }), r, "none", today); assert.strictEqual(r.code, 401, "off until a secret is set");
    AUTH.linkme = { email: "fan@example.com", emailVerified: true }; store.set("users/linkme", { handle: "fan" });
    r = res(); await MBm.handle(fakeDb, auth, req({ op: "link", email: "FAN@example.com", mb_user: "u1" }), r, "s3cret", today);
    assert.strictEqual(r.body.pitlog_uid, "linkme"); assert.ok(store.has("mbLinks/linkme"));
    r = res(); await MBm.handle(fakeDb, auth, req({ op: "link", email: "ghost@example.com" }), r, "s3cret", today); assert.strictEqual(r.code, 404, "unknown email");
    store.set("users/linkme/shows/mine", { ...base, wentWith: ["Zelda"], notes: "secret" });
    store.set("users/linkme/shows/old", { ...base, date: past });
    store.set("users/linkme/shows/fam", { ...base, date: L.addDays(today, -30), addedBy: "zelda", familyOk: true });
    store.set("users/linkme/shows/famq", { ...base, date: L.addDays(today, -31), addedBy: "zelda" });
    store.set("users/linkme/shows/selfadd", { ...base, date: L.addDays(today, -32), addedBy: "linkme" });
    store.set("users/linkme/shows/may", { ...base, unsure: true });
    r = res(); await MBm.handle(fakeDb, auth, req({ op: "list", pitlog_uid: "linkme" }), r, "s3cret", today);
    assert.deepStrictEqual(r.body.shows.map(x => x.id), ["mine", "old", "fam", "selfadd"], "upcoming and past, newest first; confirmed Crew Family copies included");
    assert.strictEqual(r.body.total, 6); assert.deepStrictEqual(r.body.skipped, { maybe: 1, family: 1, noBand: 0, noDate: 0 }, "says what it skipped and why");
    for (const k of ["fam", "famq", "selfadd", "may"]) store.delete(`users/linkme/shows/${k}`); assert.ok(!JSON.stringify(r.body).includes("Zelda") && !JSON.stringify(r.body).includes("secret"));
    r = res(); await MBm.handle(fakeDb, auth, req({ op: "upsert", pitlog_uid: "linkme", mb_show_id: "mb1", show: { ...base, venue: "wells fargo center" } }), r, "s3cret", today);
    assert.strictEqual(r.body.id, "mine", "matches the show already logged"); assert.strictEqual(store.get("users/linkme/shows/mine").mbShowId, "mb1");
    r = res(); await MBm.handle(fakeDb, auth, req({ op: "upsert", pitlog_uid: "linkme", mb_show_id: "mb2", show: { date: fut, lineup: ["Tool"], venue: "Arena", city: "Boston, MA" } }), r, "s3cret", today);
    assert.strictEqual(r.body.created, true); const nid = r.body.id; assert.strictEqual(store.get(`users/linkme/shows/${nid}`).src, "merchbabes");
    r = res(); await MBm.handle(fakeDb, auth, req({ op: "remove", pitlog_uid: "linkme", mb_show_id: "mb2" }), r, "s3cret", today); assert.ok(!store.has(`users/linkme/shows/${nid}`), "removes its own add");
    r = res(); await MBm.handle(fakeDb, auth, req({ op: "remove", pitlog_uid: "linkme", mb_show_id: "mb1" }), r, "s3cret", today); assert.ok(store.has("users/linkme/shows/mine"), "never deletes a show logged in Pit Log");
    r = res(); await MBm.handle(fakeDb, auth, req({ op: "unlink", pitlog_uid: "linkme" }), r, "s3cret", today); assert.ok(!store.has("mbLinks/linkme"));
    store.delete("mbLinks/mbu"); }
  // 35. Settings → Linked sites: status and unlink through the account endpoint
  { const res = () => { const r = { code: 200, body: null, status(c) { r.code = c; return r; }, json(b) { r.body = b; return r; } }; return r; };
    const call = async (uid, action) => { const r = res(); await F.account({ method: "POST", headers: { authorization: `Bearer tok-${uid}` }, body: { action } }, r); return r; };
    AUTH.lk = { email: "lk@example.com", emailVerified: true }; store.set("users/lk", { handle: "lk" });
    assert.strictEqual((await call("lk", "mbStatus")).body.linked, false);
    store.set("mbLinks/lk", { mbUser: "u", at: 5 });
    assert.deepStrictEqual((await call("lk", "mbStatus")).body, { linked: true, at: 5 });
    assert.strictEqual((await call("lk", "mbUnlink")).body.linked, false); assert.ok(!store.has("mbLinks/lk"), "unlinked");
    const told = emails.filter(e => e.op === "unlink" && e.pitlog_uid === "lk"); assert.strictEqual(told.length, 1, "MerchBabes told once"); }
  // 34. Daily caps: past the limit, new items are deleted on arrival and nobody hears about them
  { let n = 0; for (let i = 0; i < 12; i++) if (await F.underCap("capper", "plans")) n++;
    assert.strictEqual(n, F.CAPS.plans, "only the cap gets through"); assert.ok(await F.underCap("other", "plans"), "per person");
    store.set("users/spam", { name: "S", handle: "s" }); store.set("users/vic", { name: "V", handle: "v" });
    for (let i = 0; i < F.CAPS.requests; i++) await F.underCap("spam", "requests");
    let gone = false; const ev = { data: { data: () => ({ from: "spam", to: "vic", status: "pending" }), ref: { delete: async () => { gone = true; } } } };
    await F.onCrewRequest(ev); assert.ok(gone, "request over the cap removed"); }

  // 35. Show index: one short doc per person, rebuilt when missing, kept in step after that
  { store.set("users/ix/shows/a", { date: "2025-01-01", lineup: ["Converge", "Botch"], venue: "UT", city: "Philadelphia, PA", rating: 4, photos: [{ url: "x" }], notes: "private-ish", ticket: 40 });
    await F.updateShowIndex("ix", "a", store.get("users/ix/shows/a"));
    let ix = store.get("users/ix/meta/showIndex"); assert.strictEqual(ix.v, 2); assert.deepStrictEqual(ix.s.a.lineup, ["Converge", "Botch"]); assert.strictEqual(ix.s.a.np, 1);
    assert.ok(!("notes" in ix.s.a) && !("ticket" in ix.s.a), "short form leaves out notes and spend");
    store.set("users/ix/shows/b", { date: "2026-02-02", lineup: ["Gojira"] }); await F.updateShowIndex("ix", "b", store.get("users/ix/shows/b"));
    ix = store.get("users/ix/meta/showIndex"); assert.ok(ix.s.a && ix.s.b, "added");
    await F.updateShowIndex("ix", "a", null); ix = store.get("users/ix/meta/showIndex"); assert.ok(!ix.s.a && ix.s.b, "deleted"); }
  // 35b. v2 keeps festival details; the nightly backfill builds missing or v1 indexes and leaves current ones alone
  { const bill = Array.from({ length: 12 }, (_, i) => "Fest Band " + i);
    store.set("users/ix/shows/f", { date: "2025-06-01", endDate: "2025-06-03", fest: true, festName: "Sonic Temple", lineup: bill, watched: ["Fest Band 2", "Fest Band 9"], bandDay: { "Fest Band 2": "2025-06-01" } });
    await F.updateShowIndex("ix", "f", store.get("users/ix/shows/f")); const e = store.get("users/ix/meta/showIndex").s.f;
    assert.strictEqual(e.lineup.length, 12, "festival keeps the whole bill"); assert.deepStrictEqual(e.watched, ["Fest Band 2", "Fest Band 9"]); assert.ok(e.fest && e.festName === "Sonic Temple" && e.bandDay["Fest Band 2"]);
    store.set("users/bf1", { name: "A" }); store.set("users/bf1/shows/x", { date: "2024-01-01", lineup: ["Polaris"] });
    store.set("users/bf2", { name: "B" }); store.set("users/bf2/meta/showIndex", { v: 1, s: {} }); store.set("users/bf2/shows/y", { date: "2024-02-01", lineup: ["Currents"] });
    const before = store.get("users/ix/meta/showIndex").at;
    const n = await F.runIndexBackfill(1000);
    assert.ok(store.get("users/bf1/meta/showIndex").s.x && store.get("users/bf2/meta/showIndex").v === 2 && store.get("users/bf2/meta/showIndex").s.y, "missing and v1 rebuilt");
    assert.strictEqual(store.get("users/ix/meta/showIndex").at, before, "current index left alone"); assert.ok(n >= 2);
    for (const k of ["users/bf1", "users/bf1/shows/x", "users/bf1/meta/showIndex", "users/bf2", "users/bf2/shows/y", "users/bf2/meta/showIndex", "users/ix/shows/f"]) store.delete(k); }

  // 36. Moderation: suspend turns off sign-in and closes their reports; unsuspend turns it back on
  { store.set("users/bad", { name: "Bad", handle: "bad" }); store.set("reports/r1", { by: "vic", target: "bad", reason: "Spam", at: { toMillis: () => 5 } });
    await F.adminAct({ act: "suspend", target: "bad" }, "pat");
    assert.strictEqual(store.get("users/bad").suspended, true); assert.strictEqual(store.get("reports/r1").status, "suspended");
    await F.adminAct({ act: "unsuspend", target: "bad" }, "pat"); assert.strictEqual(store.get("users/bad").suspended, false);
    assert.ok((await F.adminAct({ act: "suspend", target: "pat" }, "pat")).error, "can't suspend yourself"); }

  // 37. New show pre-fill: the night from setlist.fm, everyone on the bill, biggest set first; cached
  { const SLm = require("./setlists"); let hits = 0;
    const sl = (id, artist, n, tour) => ({ id, eventDate: "22-11-2025", artist: { name: artist }, tour: tour ? { name: tour } : undefined, venue: { id: "v1", name: "Union Transfer", city: { name: "Philadelphia", stateCode: "PA" } }, sets: { set: [{ song: Array.from({ length: n }, (_, i) => ({ name: "S" + i })) }] }, url: "u" });
    const f = async url => { hits++; const venue = /venueId/.test(url); return { ok: true, status: 200, json: async () => ({ setlist: venue ? [sl("a", "Knocked Loose", 4), sl("b", "Dying Wish", 9, "Fall Tour"), sl("c", "Speed", 3)] : [sl("b", "Dying Wish", 9, "Fall Tour")] }) }; };
    const r = await SLm.nightMatch(fakeDb, "k", "dying wish", "2025-11-22", { fetchImpl: f, opts: { sleep: async () => {} } });
    assert.deepStrictEqual(r.lineup, ["Dying Wish", "Knocked Loose", "Speed"]); assert.strictEqual(r.venue, "Union Transfer"); assert.strictEqual(r.city, "Philadelphia, PA"); assert.strictEqual(r.tour, "Fall Tour");
    const h = hits; await SLm.nightMatch(fakeDb, "k", "Dying Wish", "2025-11-22", { fetchImpl: f, opts: { sleep: async () => {} } }); assert.strictEqual(hits, h, "cached"); }

  // 38. Tour poster offers: crew who logged the same tour without a poster get it offered once; declines and privacy respected
  { store.set("users/po", { name: "Pat", handle: "pat", settings: {} }); store.set("users/pb", { name: "Waffles", handle: "waffles", settings: {} }); store.set("users/pc", { name: "Cee", handle: "cee", settings: {} });
    store.set("friendRequests/po_pb", { from: "po", to: "pb", status: "accepted" }); store.set("friendRequests/pc_po", { from: "pc", to: "po", status: "accepted" });
    store.set("users/pb/shows/b1", { date: "2026-05-23", lineup: ["Wage War", "Orthodox"], venue: "Archer", tour: "It Calls Me By Name" });
    store.set("users/pb/shows/b2", { date: "2026-03-01", lineup: ["Wage War"], venue: "Elsewhere" });
    store.set("users/pc/shows/c1", { date: "2026-05-20", lineup: ["Wage War"], tour: "It Calls Me By Name", posterDeclined: ["https://x/poster.jpg"] });
    for (const [u, id] of [["pb", "b1"], ["pb", "b2"], ["pc", "c1"]]) await F.updateShowIndex(u, id, store.get(`users/${u}/shows/${id}`));
    const mine = { date: "2026-05-23", lineup: ["Wage War"], venue: "Archer", tour: "It Calls Me By Name", poster: { url: "https://x/poster.jpg" } };
    let n = await F.posterOffers("po", "p1", mine, store.get("users/po"));
    assert.strictEqual(n, 1, "only Waffles's matching show, Cee declined it");
    assert.strictEqual(store.get("users/pb/shows/b1").posterOffers[0].url, "https://x/poster.jpg"); assert.ok(!store.get("users/pb/shows/b2").posterOffers, "other tour, 83 days apart, no tour name: not offered");
    assert.strictEqual(store.get("users/pb/activity/poster_po_p1_b1").type, "posterOffer");
    n = await F.posterOffers("po", "p1", mine, store.get("users/po")); assert.strictEqual(n, 0, "not offered twice");
    store.set("users/po", { name: "Pat", handle: "pat", settings: { poster: "private" } }); store.set("users/pb/shows/b1", { ...store.get("users/pb/shows/b1"), posterOffers: [] });
    n = await F.posterOffers("po", "p1", mine, store.get("users/po")); assert.strictEqual(n, 0, "private posters aren't offered");
    assert.ok(F._sameTour({ date: "2026-05-23", lineup: ["Wage War"] }, { date: "2026-06-20", lineup: ["Orthodox", "Wage War"] }), "no tour names, 4 weeks apart"); }

  // 39. Accepting a tag adds your copy tagged back to the tagger, but that copy doesn't send a new tag request
  //     to the tagger or to anyone their show already tagged. A fresh tag on the copy still goes out.
  { const n0 = [...store.keys()].filter(k => /activity\/tag_zelda_c1$/.test(k)).length;
    await write("users/zelda/shows/c1", null, { date: soon, lineup: ["Insomnium"], venue: "Reverb", taggedUids: ["pat", "roxanne"], copiedFrom: { uid: "pat", id: "s1", full: false } });
    assert.ok(!store.has("users/pat/activity/tag_zelda_c1"), "tagger isn't asked to approve their own tag");
    assert.strictEqual((store.get("users/pat/activity/tagok_zelda_s1") || {}).type, "tagConfirmed", "tagger is told it's confirmed");
    assert.ok(!store.has("users/roxanne/activity/tag_zelda_c1"), "people the original show tagged aren't asked twice");
    assert.strictEqual([...store.keys()].filter(k => /activity\/tag_zelda_c1$/.test(k)).length, n0); }

  // 40. Not me takes the tag off the tagger's show; a yes without adding the show still tells the tagger once.
  { store.set("friendRequests/pat_roxanne", { from: "pat", to: "roxanne", status: "accepted" }); store.set("friendRequests/pat_zelda", { from: "pat", to: "zelda", status: "accepted" });
    store.set("users/pat/shows/s40", { date: soon, lineup: ["Amorphis"], venue: "Reverb", tagged: [{ name: "Roxanne", uid: "roxanne" }, { name: "Zelda", uid: "zelda" }], taggedUids: ["roxanne", "zelda"], wentWith: ["Roxanne", "Zelda"] });
    let r = await F._tagAnswer("roxanne", { owner: "pat", id: "s40", yes: false });
    assert.ok(r.removed); const x = store.get("users/pat/shows/s40");
    assert.deepStrictEqual(x.taggedUids, ["zelda"]); assert.deepStrictEqual(x.wentWith, ["Zelda"]);
    r = await F._tagAnswer("zelda", { owner: "pat", id: "s40", yes: true }); assert.ok(r.ok);
    assert.strictEqual(store.get("users/pat/activity/tagok_zelda_s40").type, "tagConfirmed");
    r = await F._tagAnswer("roxanne", { owner: "pat", id: "s40", yes: true }); assert.ok(!r.ok, "can't answer a tag you're no longer on"); }

  // 41. Admin page: per-person totals, storage and cost, and the setlist queue; Get setlist fills every copy.
  { const past = L.addDays(L.todayET(), -40);
    store.set("users/adm1", { handle: "adm1", name: "Admin One" }); store.set("users/adm2", { handle: "adm2", name: "Admin Two" });
    store.set("users/adm1/shows/a1", { date: past, lineup: ["Wage War", "Orthodox"], venue: "Archer Music Hall", photos: [{ url: "u", type: "image" }, { url: "v", type: "video" }] });
    store.set("users/adm2/shows/a2", { date: past, lineup: ["Wage War"], venue: "Archer Music Hall" });
    store.set(`setlistCache/${past}__${require("./setlists").normKey("Wage War")}`, { setlist: { songs: ["Magnetic", "Low"], url: "https://www.setlist.fm/x" }, at: Date.now() });
    const r = await F.adminOverview();
    assert.ok(r.bandsAll > 3 && r.noLogo > 0 && r.noLogo <= r.bandsAll, "bands without a logo are counted");
    const a1 = r.people.find(p => p.uid === "adm1"); assert.strictEqual(a1.photos, 1); assert.strictEqual(a1.videos, 1); assert.strictEqual(a1.bytes, 10000000); assert.ok(a1.cost > 0);
    const night = r.setlists.todo.find(n => n.date === past && n.bands[0] === "Wage War"); assert.ok(night, "night queued"); assert.strictEqual(night.copies, 2);
    const g = await F.adminSetlistNight("key", night.id); assert.strictEqual(g.updated, 2); assert.strictEqual(g.songs, 2);
    assert.deepStrictEqual(store.get("users/adm2/shows/a2").songs["Wage War"], ["Magnetic", "Low"]);
    const r2 = await F.adminOverview(); assert.ok(!r2.setlists.todo.some(n => n.id === night.id), "filled night leaves the queue"); }

  // 41b. A band with no setlist takes the closest other night's: the real night wins, owners' own choices are left alone.
  { const K = require("./setlists").normKey, day = L.addDays(L.todayET(), -50), at = Date.now(), c = (b, v) => store.set(`setlistCache/${day}__${K(b)}`, { setlist: v, at }), base = { date: day, lineup: ["Gap Head", "Gap Two", "Gap/Three"], venue: "Gap Hall" };
    store.set("users/adm1/shows/g1", { ...base }); store.set("users/adm2/shows/g2", { ...base, songs: { "Gap Two": ["Mine"] }, slFrom: { "Gap Two": { date: "2020-01-01" } }, slNo: ["Gap/Three"] }); store.set("users/adm2/shows/gc", { ...base, venue: "Other", cancelled: true });
    c("Gap Head", { songs: ["Real"], url: "" }); c("Gap Two", null); c("Gap/Three", null);
    const pk = (n, tour, s) => ({ date: L.addDays(day, n), venue: "V" + n, city: "C", tour, songs: [s], url: "https://www.setlist.fm/" + n }); store.set(`setlistCache/near2__${day}__${K("Gap Two")}`, { at, data: { picks: [pk(-9, "T", "Far"), pk(2, "Other", "Near")] } }); store.set(`setlistCache/near2__${day}__${K("Gap/Three")}`, { at, data: null });
    let r = await F.adminOverview(), n = r.setlists.todo.find(x => x.venue === "Gap Hall"); assert.ok(n && !r.setlists.gaps.some(g => g.venue === "Gap Hall"), "the night itself comes first");
    const g0 = await F.adminSetlistNight("key", n.id); assert.deepStrictEqual(g0.gaps.map(g => g.band).sort(), ["Gap Two", "Gap/Three"]);
    r = await F.adminOverview(); const gap = b => r.setlists.gaps.find(g => g.band === b && g.venue === "Gap Hall"); assert.ok(gap("Gap Two").copies === 1 && gap("Gap/Three").copies === 1); assert.ok(!r.setlists.gaps.some(g => g.venue === "Other"), "not cancelled shows"); assert.strictEqual(gap("Gap Head").copies, 1, "a copy with some songs can still miss a band");
    const id = gap("Gap Two").id, two = () => store.get("users/adm1/shows/g1"); const look = await F.adminNear("key", { id, look: true }); assert.deepStrictEqual(look.picks.map(p => p.gap), [2, -9], "closest first"); assert.ok(!two().songs["Gap Two"], "looking changes nothing");
    let u = await F.adminNear("key", { id }); assert.ok(u.from.gap === 2 && u.updated === 1, JSON.stringify(u)); assert.deepStrictEqual(two().songs, { "Gap Head": ["Real"], "Gap Two": ["Near"] }); assert.ok(two().slFrom["Gap Two"].auto); assert.deepStrictEqual(store.get("users/adm2/shows/g2").songs["Gap Two"], ["Mine"], "their own pick stays");
    u = await F.adminNear("key", { id, date: L.addDays(day, -9) }); assert.deepStrictEqual(two().songs["Gap Two"], ["Far"], "changed"); u = await F.adminNear("key", { id, off: true }); assert.ok(u.removed === 1 && !two().songs["Gap Two"] && !two().slFrom["Gap Two"] && two().songs["Gap Head"], "taken back");
    c("Gap Two", { songs: ["Truth"], url: "" }); u = await F.adminNear("key", { id }); assert.ok(u.original && two().songs["Gap Two"][0] === "Truth" && !two().slFrom["Gap Two"], "the real one wins");
    const id3 = gap("Gap/Three").id; assert.ok((await F.adminNear("key", { id: id3 })).none); r = await F.adminOverview(); assert.ok(r.setlists.noNear.some(g => g.id === id3) && !r.setlists.gaps.some(g => g.id === id3), "set aside for 30 days"); }

  // 42. Admin tools: merge spellings everywhere, flag same-day duplicates (not maybes), banner, test broadcast.
  { store.set("users/adm1/shows/m1", { date: "2025-01-02", lineup: ["WageWar", "Orthodox"], venue: "TLA", bandRatings: { WageWar: 4 }, songs: { WageWar: ["Low"] } });
    store.set("users/adm1/shows/m2", { date: "2025-01-02", lineup: ["Wage War"], venue: "Theatre of Living Arts" });
    store.set("users/adm1/shows/m3", { date: "2025-01-03", lineup: ["A"], venue: "X" }); store.set("users/adm1/shows/m4", { date: "2025-01-03", lineup: ["B"], venue: "Y", unsure: true });
    store.set("publicShows/adm1_m1", { lineup: ["WageWar", "Orthodox"], venue: "TLA" });
    let r = await F.adminMerge({ kind: "band", to: "Wage War", from: ["WageWar"] }); assert.ok(r.changed >= 1);
    assert.deepStrictEqual(store.get("users/adm1/shows/m1").lineup, ["Wage War", "Orthodox"]); assert.strictEqual(store.get("users/adm1/shows/m1").bandRatings["Wage War"], 4);
    assert.deepStrictEqual(store.get("publicShows/adm1_m1").lineup, ["Wage War", "Orthodox"]);
    r = await F.adminMerge({ kind: "venue", to: "Theatre of Living Arts", from: ["TLA"] }); assert.strictEqual(store.get("users/adm1/shows/m1").venue, "Theatre of Living Arts");
    const o = await F.adminOverview(), d = o.dupShows.filter(x => x.uid === "adm1");
    assert.ok(d.some(x => x.date === "2025-01-02" && x.same), "same headliner twice is flagged"); assert.ok(!d.some(x => x.date === "2025-01-03"), "a maybe doesn't count");
    r = await F.adminAnnounce({ text: "Maintenance tonight", tone: "warn" }); assert.strictEqual(store.get("config/announce").text, "Maintenance tonight");
    r = await F.adminBroadcast({ title: "Hi", body: "Test", test: true, push: false, email: false }, "adm1"); assert.strictEqual(r.activity, 1);
    assert.ok([...store.keys()].some(k => /^users\/adm1\/activity\/news_/.test(k))); assert.ok(![...store.keys()].some(k => /^users\/adm2\/activity\/news_/.test(k)), "test only reaches you"); }

  // 43. Songs are counted per band + song; handled duplicates drop out of the alert count.
  { store.set("users/adm1/shows/so1", { date: "2024-02-02", lineup: ["Aviana"], venue: "V", songs: { Aviana: ["Oblivion"] } });
    store.set("users/adm2/shows/so2", { date: "2024-03-03", lineup: ["Mastodon"], venue: "W", songs: { Mastodon: ["Oblivion"] } });
    let o = await F.adminOverview(); const ob = o.topSongs.filter(x => x.s === "Oblivion");
    assert.strictEqual(ob.length, 2, "two different songs called Oblivion"); assert.ok(ob.every(x => x.n === 1 && x.band));
    const d = o.dupShows.find(x => !x.handled); assert.ok(d && d.key);
    const before = o.pulse.dupShows; await store.set("admin/handled", { items: { [d.key]: Date.now() } });
    o = await F.adminOverview(); assert.strictEqual(o.pulse.dupShows, before - 1); assert.ok(o.dupShows.find(x => x.key === d.key).handled); }

  // 44. Band page "Toured with": partners only count when they played the same night as the band.
  { const SL = require("./setlists");
    const set = (artist, date, venueId, tour) => ({ id: artist + date, eventDate: date.split("-").reverse().join("-"), artist: { name: artist }, venue: { id: venueId, name: "V" + venueId, city: { name: "Philadelphia", stateCode: "PA", country: { code: "US" } } }, tour: tour ? { name: tour } : undefined, sets: { set: [] } });
    const fx = async url => { const u = new URL(url), q = u.searchParams, path = u.pathname;
      let body = {};
      if (path.endsWith("/search/artists")) body = { artist: [{ name: "Polaris", mbid: "m1" }] };
      else if (path.includes("/artist/m1/setlists")) body = { total: 3, itemsPerPage: 20, setlist: [set("Polaris", "2023-10-22", "v1", "Fatalism Tour"), set("Polaris", "2023-10-20", "v2", "Fatalism Tour"), set("Polaris", "2022-05-01", "v9", "")] };
      else if (q.get("tourName") === "Fatalism Tour") body = { setlist: [set("Currents", "2023-10-22", "v1", "Fatalism Tour"), set("Somebody Else", "2019-01-01", "v7", "Fatalism Tour")] };
      else if (q.get("venueId")) body = { setlist: [set("Polaris", "2023-10-22", "v1", ""), set("Varials", "2023-10-22", "v1", ""), set("Currents", "2023-10-22", "v1", "")] };
      return { ok: true, status: 200, json: async () => body }; };
    const r = await SL.bandTours("k", "Polaris", fx, async () => {});
    const names = r.partners.map(p => p.band).sort(); assert.deepStrictEqual(names, ["Currents", "Varials"], "same-named tour from another year doesn't count");
    const cur = r.partners.find(p => p.band === "Currents"); assert.strictEqual(cur.tours.length, 1); assert.strictEqual(cur.tours[0].together, 1); assert.strictEqual(cur.tours[0].name, "Fatalism Tour"); }

  // 45. Deep tour pull: whole history in steps, same matching rule, result saved for the band page.
  { const SL = require("./setlists");
    const set = (artist, date, venueId, tour) => ({ id: artist + date, eventDate: date.split("-").reverse().join("-"), artist: { name: artist }, venue: { id: venueId, name: "V", city: { name: "X", stateCode: "PA", country: { code: "US" } } }, tour: tour ? { name: tour } : undefined, sets: { set: [] } });
    const fx = async url => { const u = new URL(url), q = u.searchParams, path = u.pathname; let body = {};
      if (path.endsWith("/search/artists")) body = { artist: [{ name: "Polaris", mbid: "m1" }] };
      else if (path.includes("/artist/m1/setlists")) { const p = Number(q.get("p")); body = { total: 40, itemsPerPage: 20, setlist: p === 1 ? [set("Polaris", "2023-10-22", "v1", "Fatalism Tour")] : [set("Polaris", "2017-03-03", "v5", "Mortal Tour")] }; }
      else if (q.get("tourName") === "Mortal Tour") body = { total: 1, itemsPerPage: 20, setlist: [set("Northlane", "2017-03-03", "v5", "Mortal Tour")] };
      else body = { setlist: [] };
      return { ok: true, status: 200, json: async () => body }; };
    let st = await SL.deepStart("k", "Polaris", fx); await SL.deepPages("k", st, fx);
    assert.strictEqual(st.page, 2); assert.deepStrictEqual(st.tours, ["Fatalism Tour", "Mortal Tour"]);
    await SL.deepTours("k", st, fx); const r = SL.deepResult(st);
    assert.ok(r.partners.some(p => p.band === "Northlane" && p.tours[0].name === "Mortal Tour"), "older tours are covered"); assert.ok(r.deep); }

  // 46. Tour names that differ only by year, "tour" or region count as one tour (if within a year).
  { const SL = require("./setlists"); const m = SL.mergeTours([{ name: "Impericon Never Say Die! Tour", first: "2022-10-01", last: "2022-11-01", shows: 18 }, { name: "Impericon Never Say Die! Tour 2022", first: "2022-10-20", last: "2022-10-22", shows: 2 }, { name: "Australia 2024", first: "2024-03-01", last: "2024-03-10" }, { name: "Australia 2026", first: "2026-03-01", last: "2026-03-10" }]);
    assert.strictEqual(m.length, 3); assert.strictEqual(m.find(t => /Impericon/.test(t.name)).shows, 20); }

  // 47. Tour history requests: one per band, listed first for the admin, cleared once pulled.
  { let r = await F.tourRequest("adm1", { band: "Spite" }); assert.ok(r.asked); r = await F.tourRequest("adm2", { band: "spite" }); assert.strictEqual(r.asks, 2);
    assert.strictEqual((await F.tourRequest("adm1", { band: "Spite", check: true })).asked, true);
    const l = await F.adminTourList(); assert.strictEqual(l.bands[0].band, "Spite"); assert.strictEqual(l.bands[0].asks, 2); }

  // 48. A festival day on a tour isn't a tour partner list: a big bill at the same venue/date is skipped.
  { const SL = require("./setlists");
    const set = (artist, date, venueId, tour) => ({ id: artist + date, eventDate: date.split("-").reverse().join("-"), artist: { name: artist }, venue: { id: venueId, name: "V", city: { name: "X", stateCode: "OH", country: { code: "US" } } }, tour: tour ? { name: tour } : undefined, sets: { set: [] } });
    const fest = ["Dayseeker", "Till Lindemann", "Falling In Reverse", "Beartooth", "The Prodigy", "Highly Suspect", "A Day To Remember", "Spiritbox"];
    const fx = async url => { const u = new URL(url), q = u.searchParams, path = u.pathname; let body = {};
      if (path.endsWith("/search/artists")) body = { artist: [{ name: "Dayseeker", mbid: "m2" }] };
      else if (path.includes("/artist/m2/setlists")) body = { total: 1, itemsPerPage: 20, setlist: [set("Dayseeker", "2024-05-17", "v3", "Dark Sun Tour")] };
      else if (q.get("tourName")) body = { total: 0, setlist: [] };
      else if (q.get("venueId")) body = { setlist: fest.map(a => set(a, "2024-05-17", "v3", "")) };
      return { ok: true, status: 200, json: async () => body }; };
    const r = await SL.bandTours("k", "Dayseeker", fx, async () => {}); assert.strictEqual(r.partners.length, 0, "festival bill not counted (quick)");
    const st = await SL.deepStart("k", "Dayseeker", fx); await SL.deepPages("k", st, fx); await SL.deepTours("k", st, fx);
    assert.strictEqual(SL.deepResult(st).partners.length, 0, "festival bill not counted (deep)"); }

  // 49. Deep pulls saved before the festival fix are flagged for a re-pull and listed after requests.
  { store.set("bandTours/oldband", { at: 1, deep: true, data: JSON.stringify({ tours: [], partners: [] }) });
    store.set("bandTours/newband", { at: 2, deep: true, rule: 2, data: JSON.stringify({ tours: [], partners: [] }) });
    store.set("tourRequests/oldband", { band: "Old Band", uids: ["u1"], at: 1 }); store.set("tourRequests/newband", { band: "New Band", uids: ["u2"], at: 1 });
    const l = await F.adminTourList(); const ob = l.bands.find(b => b.band === "Old Band"), nwb = l.bands.find(b => b.band === "New Band");
    assert.strictEqual(l.old, 1); assert.ok(ob.old, "old deep pull flagged"); assert.ok(!nwb.old, "new-rule pull not flagged");
    store.delete("tourRequests/oldband"); store.delete("tourRequests/newband"); }

  // 50. setlist.fm's daily limit: no retries, every call counted, deep pulls refuse until the day rolls over.
  { const SL = require("./setlists"); let calls = 0;
    const fx = async () => { calls++; return { ok: false, status: 429, clone: () => ({ text: async () => '{"message":"Limit Exceeded"}' }), json: async () => ({}) }; };
    await assert.rejects(SL.findArtist("k", "Polaris", fx), e => e.daily && /daily limit/.test(e.message)); assert.strictEqual(calls, 1, "daily limit isn't retried");
    await new Promise(r => setTimeout(r, 20));
    const d = new Date().toISOString().slice(0, 10), c = store.get(`limits/slfm_${d}`); assert.ok(c && c.n >= 1 && c.out, "call counted and limit noted");
    const r = await F.adminTourDeep({ band: "Polaris", step: "start" }); assert.ok(r.limit && /daily limit/.test(r.error));
    const l = await F.adminTourList(); assert.ok(l.limitOut); store.delete(`limits/slfm_${d}`); }

  // 51. Suggested spellings: setlist.fm + Wikipedia outvote Ticketmaster; venues use Ticketmaster in the same city.
  { const saved = global.fetch; const J = b => ({ ok: true, status: 200, json: async () => b, text: async () => JSON.stringify(b) });
    global.fetch = async url => { const u = String(url);
      if (u.includes("/search/artists")) return J({ artist: [{ name: "Motionless in White", mbid: "x" }] });
      if (u.includes("/search/venues")) return J({ venue: [{ name: "The Fillmore Philadelphia", city: { name: "Philadelphia" } }] });
      if (u.includes("wbsearchentities")) return J({ search: [{ id: "Q1", label: "Motionless in White", description: "American metalcore band" }] });
      if (u.includes("wbgetentities")) return J({ entities: { Q1: { labels: { en: { value: "Motionless in White" } }, claims: { P31: [{ mainsnak: { datavalue: { value: { id: "Q215380" } } } }] }, sitelinks: {} } } });
      return J({}); };
    store.set("catalogMonths/2027-01_PA", { data: JSON.stringify([{ l: ["Motionless In White"], v: "The Fillmore Philadelphia", y: "Philadelphia, PA" }]) });
    const bk = "spell:band:" + "a".repeat(16), vk = "spell:venue:" + "b".repeat(16);
    const r = await F.adminSpell({ groups: [{ key: bk, spellings: [{ s: "Motionless In White", n: 5 }, { s: "Motionless in white", n: 1 }] }, { key: vk, city: "Philadelphia, PA", spellings: [{ s: "the fillmore philadelphia", n: 3 }, { s: "Fillmore Philadelphia", n: 1 }] }] });
    global.fetch = saved;
    assert.strictEqual(r.sug[bk].s, "Motionless in White"); assert.deepStrictEqual(r.sug[bk].from.sort(), ["Wikipedia", "setlist.fm"]); assert.strictEqual(r.sug[bk].inLog, false);
    assert.strictEqual(r.sug[vk].s, "The Fillmore Philadelphia"); assert.ok(store.has("adminSpell/" + bk.replace(/:/g, "_")), "saved");
    store.delete("catalogMonths/2027-01_PA"); }

  // 52. First-show nudges: day 2 and day 7 after sign-up, only for empty logs, each once.
  { const now = new Date("2026-12-13T17:00:00Z"), t = now.getTime();
    store.set("users/nz1", { handle: "nz1", createdAt: t - 2.5 * 864e5 }); store.set("users/nz2", { handle: "nz2", createdAt: t - 2.5 * 864e5 }); store.set("users/nz2/shows/s1", { date: "2026-01-01" });
    store.set("users/nz3", { handle: "nz3", createdAt: t - 5 * 864e5 });
    const r1 = await F.runFirstShowNudges(now, { mail: false });
    assert.strictEqual(r1.sent, 1); assert.ok(store.has("users/nz1/activity/firstShows"), "activity item"); assert.ok(store.get("users/nz1").nudges.d2 > 0);
    assert.strictEqual(store.get("users/nz2").nudges.d2, -1, "has shows: marked, not nudged"); assert.ok(!(store.get("users/nz3") || {}).nudges, "day 5: nothing");
    const r2 = await F.runFirstShowNudges(now, { mail: false }); assert.strictEqual(r2.sent, 0, "sent once");
    for (const k of ["users/nz1", "users/nz2", "users/nz2/shows/s1", "users/nz3", "users/nz1/activity/firstShows"]) store.delete(k); }

  // 53. Tour date alerts: bucket list right away (daytime, once, not for old news), followed and seen bands on Sunday.
  { const TD = require("./tourdates"), keep = store.get("catalogMeta/recent"), P = () => PUSHES.splice(0).map(x => x.data), thu = new Date("2026-12-24T17:00:00Z"), at = (d, h) => new Date(`${d}T${String(h + 5).padStart(2, "0")}:00:00Z`);
    assert.deepStrictEqual(TD.modes({}), { bucket: "now", follow: "week", seen: "week" }); assert.deepStrictEqual(TD.modes({ pushAnnounce: "off", datesSeen: "week" }), { bucket: "off", follow: "off", seen: "week" }, "turned off before: stays off");
    const others = [...store.keys()].filter(k => /^users\/[^/]+$/.test(k) && (store.get(k).pushOn || store.get(k).bucket)).map(k => [k, store.get(k)]); for (const [k, v] of others) store.set(k, { ...v, pushOn: false, bucket: [] });
    const row = (i, f, d, l, v, y = "Philadelphia, PA", x = {}) => ({ i, f, d, l, c: 0, v, y, t: "", u: "https://t", ...x }), setR = rows => store.set("catalogMeta/recent", { data: JSON.stringify(rows) });
    store.set("users/td1", { name: "T", handle: "td1", pushOn: true, bucket: ["Gojira"], follow: ["Spiritbox", "Thornhill"], followOff: ["thornhill"], settings: { tz: "America/New_York" } }); store.set("users/td1/push/p", { token: "tok-td1" });
    store.set("users/td1/shows/a", { date: "2025-01-01", lineup: ["Insomnium"], venue: "Reverb" }); store.set("users/td1/shows/b", { date: "2027-05-01", lineup: ["Polaris"], venue: "TLA" });
    const old = row("0", "2026-12-24", "2027-02-01", ["Gojira"], "Old Hall"); setR([old]); PUSHES.length = 0;
    await F.runDateAlerts(thu); assert.deepStrictEqual(P(), [], "first run only takes stock");
    const g1 = row("1", "2026-12-24", "2027-03-01", ["Gojira", "Opener"], "The Met"), g2 = row("2", "2026-12-24", "2027-03-02", ["Gojira"], "The Fillmore"), far = row("3", "2026-12-24", "2027-03-04", ["Gojira"], "Forum", "Los Angeles, CA");
    const sp = row("4", "2026-12-24", "2027-03-05", ["Spiritbox"], "Franklin"), ins = row("5", "2026-12-25", "2027-03-06", ["Someone", "Insomnium"], "Reverb"), pol = row("6", "2026-12-25", "2027-05-03", ["Polaris"], "Elsewhere"), thn = row("7", "2026-12-25", "2027-05-04", ["Thornhill"], "Elsewhere"), all = [old, g1, g2, far, sp, ins, pol, thn];
    setR(all); await F.runDateAlerts(at("2026-12-25", 5)); assert.deepStrictEqual(P(), [], "nobody is woken up");
    await F.runDateAlerts(at("2026-12-25", 8)); let p = P(); assert.strictEqual(p.length, 1, JSON.stringify(p)); assert.ok(/New Gojira dates/.test(p[0].title) && /The Met/.test(p[0].body) && /\+1 more/.test(p[0].body) && /b=Gojira/.test(p[0].url), JSON.stringify(p));
    await F.runDateAlerts(at("2026-12-25", 9)); assert.deepStrictEqual(P(), [], "once");
    store.set("users/td1", { ...store.get("users/td1"), bucket: ["Gojira", "Varials"] }); setR([...all, row("8", "2026-12-25", "2027-04-01", ["Varials"], "TLA")]); await F.runDateAlerts(at("2026-12-25", 11)); assert.deepStrictEqual(P(), [], "a band just added: old news stays quiet");
    setR([...all, row("8", "2026-12-25", "2027-04-01", ["Varials"], "TLA"), row("9", "2026-12-26", "2027-04-02", ["Varials"], "Reverb")]); await F.runDateAlerts(at("2026-12-26", 12)); p = P(); assert.ok(p.length === 1 && /New Varials date\b/.test(p[0].title) && !/more/.test(p[0].body));
    await F.runDateAlerts(at("2026-12-27", 10)); p = P(); assert.strictEqual(p.length, 1); assert.strictEqual(p[0].body, "2 new dates from bands you follow or have seen: Spiritbox and Insomnium.", JSON.stringify(p));
    await F.runDateAlerts(at("2026-12-27", 11)); assert.deepStrictEqual(P(), [], "one summary a week"); await F.runDateAlerts(at("2027-01-03", 10)); assert.deepStrictEqual(P(), [], "nothing new next week");
    // settings: seen bands right away, bucket off
    store.set("users/td1", { ...store.get("users/td1"), settings: { tz: "America/New_York", datesSeen: "now", datesBucket: "off", datesFollow: "off" } }); await F.runDateAlerts(at("2027-01-03", 12)); P();
    setR([row("10", "2027-01-03", "2027-06-01", ["Insomnium"], "Reverb"), row("11", "2027-01-03", "2027-06-02", ["Gojira"], "TLA"), row("12", "2027-01-03", "2027-06-03", ["Spiritbox"], "TLA")]); await F.runDateAlerts(at("2027-01-03", 13)); p = P(); assert.ok(p.length === 1 && /Insomnium/.test(p[0].title), JSON.stringify(p));
    // no phone alerts: the bucket list by email, once; never following or seen; not after "stop emails", an old "stop all", or tour alerts turned off
    { assert.deepStrictEqual([{}, { emailDates: "off" }, { emailWeekly: "off" }, { pushAnnounce: "off" }, { datesBucket: "week" }, { emailWeekly: "off", emailDates: "on" }].map(TD.emailOn), [true, false, false, false, false, true]);
      const em = { name: "E", handle: "td2", bucket: ["Gojira", "Varials"], follow: ["Spiritbox"], settings: { tz: "America/New_York" } }; store.set("users/td2", em); store.set("users/td3", { ...em, handle: "td3", settings: { ...em.settings, emailDates: "off" } }); setR([]); emails.length = 0; await F.runDateAlerts(at("2027-01-04", 9)); assert.strictEqual(emails.length, 0);
      const e1 = row("20", "2027-01-04", "2027-06-10", ["Gojira", "A<b"], "The Met"), e2 = row("21", "2027-01-04", "2027-06-11", ["Spiritbox"], "TLA"); setR([e1, e2]); await F.runDateAlerts(at("2027-01-04", 6)); assert.strictEqual(emails.length, 0, "not at 6 AM");
      await F.runDateAlerts(at("2027-01-04", 10)); await F.runDateAlerts(at("2027-01-04", 11)); assert.deepStrictEqual(emails.map(e => e.to[0]), ["td2@example.com"], "one email, once"); const m = emails[0]; assert.strictEqual(m.subject, "New Gojira date: The Met, Philadelphia, PA"); assert.ok(/The Met/.test(m.html) && /Tickets ›/.test(m.html) && /k=dates/.test(m.html) && !/Spiritbox|A<b/.test(m.html), m.html);
      setR([e1, e2, row("22", "2027-01-04", "2027-06-12", ["Gojira"], "Reverb"), row("23", "2027-01-04", "2027-06-13", ["Varials"], "TLA")]); emails.length = 0; await F.runDateAlerts(at("2027-01-04", 12)); assert.strictEqual(emails.length, 1); assert.strictEqual(emails[0].subject, "New dates: Gojira and Varials"); assert.ok(!/The Met/.test(emails[0].html), "not repeated");
      // phone alerts on, but no phone left to ring: email instead
      store.set("users/td2", { ...em, pushOn: true }); setR([row("24", "2027-01-05", "2027-06-14", ["Varials"], "Met 2")]); emails.length = 0; PUSHES.length = 0; await F.runDateAlerts(at("2027-01-05", 10)); assert.ok(emails.length === 1 && !PUSHES.length, "no phone: emailed");
      store.set("users/td2/push/p", { token: "tok-td2" }); setR([row("25", "2027-01-06", "2027-06-15", ["Varials"], "Met 3")]); emails.length = 0; await F.runDateAlerts(at("2027-01-06", 10)); assert.ok(!emails.length && PUSHES.splice(0).length === 1, "phone rang: no email");
      for (const k of ["users/td2", "users/td3", "users/td2/push/p", "mail/td2", "mail/td3"]) store.delete(k); emails.length = 0; }
    // the daytime check covers their area, counts calls, and stops at the limit; a failed page leaves the state alone
    store.set("users/td1/prefs/home", { state: "OH", radius: 25 }); const hit = new Set(); const okF = async url => { hit.add(new URL(url).searchParams.get("stateCode")); return { ok: true, status: 200, json: async () => ({ page: { totalPages: 1 } }) }; };
    const ohIdx = store.get("catalogIdx/OH"); store.delete("catalogMeta/calls"); await F.runDatePass({ apiKey: "k", fetchImpl: okF, pause: async () => {} }); assert.deepStrictEqual([...hit], ["OH"]); assert.ok(store.get("catalogMeta/calls").n >= 15);
    store.set("catalogMeta/calls", { day: L.todayET(), n: 3500 }); assert.ok((await F.runDatePass({ apiKey: "k", fetchImpl: okF })).skipped); store.delete("catalogMeta/calls");
    store.set("catalogIdx/OH", { data: JSON.stringify({ z: { h: "1", f: "", d: "2027-09-09" } }) }); let nth = 0; const bad = async url => (++nth === 4 ? { ok: false, status: 500 } : { ok: true, status: 200, json: async () => ({ _embedded: { events: [ev("z" + nth, "2027-08-0" + (nth % 9 + 1), "X", ["X"], "Y", "Columbus", "OH")] }, page: { totalPages: 1 } }) });
    assert.ok((await F.runCatalog({ apiKey: "k", states: ["OH"], fetchImpl: bad, pause: async () => {} })).aborted); assert.ok(/"z"/.test(store.get("catalogIdx/OH").data), "nothing dropped when a page fails");
    if (ohIdx) store.set("catalogIdx/OH", ohIdx); for (const k of ["users/td1", "users/td1/push/p", "users/td1/shows/a", "users/td1/shows/b", "users/td1/prefs/home", "mail/td1"]) store.delete(k); if (keep) store.set("catalogMeta/recent", keep); for (const [k, v] of others) store.set(k, v); }

  // 54. Tour names filled from saved tour history (no setlist.fm calls); shows with a tour keep theirs.
  { store.set("bandTours/polaris", { at: 1, deep: true, data: JSON.stringify({ tours: [{ name: "Fatalism Tour", first: "2024-03-01", last: "2024-04-30" }, { name: "Long Run", first: "2024-01-01", last: "2024-12-31" }], partners: [] }) });
    store.set("users/tn1/shows/a", { date: "2024-03-15", lineup: ["Polaris", "Thornhill"] }); store.set("users/tn1/shows/b", { date: "2024-03-16", lineup: ["Polaris"], tour: "Mine" }); store.set("users/tn1/shows/c", { date: "2023-03-16", lineup: ["Polaris"] });
    const r = await F.runFillTourNames(); assert.strictEqual(r.filled, 1);
    assert.strictEqual(store.get("users/tn1/shows/a").tour, "Fatalism Tour"); assert.strictEqual(store.get("users/tn1/shows/b").tour, "Mine"); assert.ok(!store.get("users/tn1/shows/c").tour);
    for (const k of ["bandTours/polaris", "users/tn1/shows/a", "users/tn1/shows/b", "users/tn1/shows/c"]) store.delete(k); }

  // 55. Calendar feed: upcoming and last year's shows, escaped, all-day.
  { const ics = F.calFeed([{ id: "a", date: "2026-12-20", lineup: ["Polaris", "Thornhill"], venue: "Union Transfer", city: "Philadelphia, PA", tour: "Fatalism, Tour; 2026" }, { id: "b", date: "2020-01-01", lineup: ["Old"] }], new Date("2026-12-13T12:00:00Z"));
    assert.ok(/BEGIN:VCALENDAR/.test(ics) && /SUMMARY:Polaris w\/ Thornhill/.test(ics) && /DTSTART;VALUE=DATE:20261220/.test(ics) && /DTEND;VALUE=DATE:20261221/.test(ics));
    assert.ok(/LOCATION:Union Transfer\\, Philadelphia\\, PA/.test(ics), "commas escaped"); assert.ok(!/Old/.test(ics), "old shows left out"); }

  // 56. Posters beyond the crew: same-tour strangers get an anonymous offer unless the sharer turns credit on;
  //     people who only want crew offers, and private posters, are skipped.
  { store.set("users/sh1", { name: "Sharer", handle: "sharer", settings: {} });
    store.set("users/st1", { name: "Stranger", handle: "stranger", settings: {} }); store.set("users/st2", { name: "Picky", handle: "picky", settings: { posterOffersFrom: "crew" } });
    store.set("users/st1/shows/x", { date: "2026-04-10", lineup: ["Thornhill"], tour: "Heroine Tour" }); store.set("users/st2/shows/y", { date: "2026-04-11", lineup: ["Thornhill"], tour: "Heroine Tour" });
    await F.updateShowIndex("st1", "x", store.get("users/st1/shows/x")); await F.updateShowIndex("st2", "y", store.get("users/st2/shows/y"));
    const sh = { date: "2026-04-12", lineup: ["Thornhill"], tour: "Heroine Tour", poster: { url: "https://x/thorn.jpg" } };
    let n = await F.posterOffers("sh1", "s1", sh, store.get("users/sh1")); assert.strictEqual(n, 1, "one stranger; the crew-only one skipped");
    const o = store.get("users/st1/shows/x").posterOffers[0]; assert.ok(o.anon && !o.from && !o.handle, "anonymous by default"); assert.ok(store.get("users/st1/activity/poster_pub_s1_x").anon);
    assert.ok(!store.get("users/st2/shows/y").posterOffers, "crew-only setting respected");
    store.set("users/st1/shows/x", { ...store.get("users/st1/shows/x"), posterOffers: [] }); store.set("users/sh1", { name: "Sharer", handle: "sharer", settings: { posterCredit: "show" } });
    sh.poster = { url: "https://x/thorn2.jpg" }; n = await F.posterOffers("sh1", "s2", sh, store.get("users/sh1"));
    assert.strictEqual(store.get("users/st1/shows/x").posterOffers[0].handle, "sharer", "credited when turned on");
    store.set("users/sh1", { name: "Sharer", handle: "sharer", settings: { poster: "crew" } }); sh.poster = { url: "https://x/thorn3.jpg" };
    n = await F.posterOffers("sh1", "s3", sh, store.get("users/sh1")); assert.strictEqual(n, 0, "posters visible to crew only never go to strangers"); }

  // 57. 🤘 and comments on a top 5: an Activity item for the owner pointing at their list; nothing if the list is gone.
  { store.set("users/t5o", { name: "Owner", handle: "owner", settings: {} }); store.set("users/t5f", { name: "Fan", handle: "fan", settings: {} });
    store.set("users/t5o/lists/top5", { y: { "2026": { ids: ["a", "b"], at: 1 } } });
    await F.top5Social("t5o", "top5-2026", "t5f", "comment", "c1", "Great list");
    const a = store.get("users/t5o/activity/cmt_c1"); assert.ok(a && a.type === "comment" && a.show.id === "top5-2026" && /top 5 of 2026/.test(a.show.lineup[0]), "comment on a top 5");
    await F.top5Social("t5o", "top5-2026", "t5f", "like"); assert.ok(store.get("users/t5o/activity/like_top5-2026_t5f"), "horns on a top 5");
    await F.top5Social("t5o", "top5-2025", "t5f", "comment", "c2", "?"); assert.ok(!store.get("users/t5o/activity/cmt_c2"), "no list that year: nothing sent"); }

  // 58. Gifted tickets (Dec 26): what the crew has coming up, hidden and cancelled shows left out, once a year; dry run sends nothing.
  { const now = new Date("2026-12-26T18:13:00Z");
    store.set("users/r1", { name: "Me", handle: "giftme", settings: {} }); store.set("users/r1/shows/a", { date: "2026-05-01", lineup: ["Polaris"], venue: "Reverb" }); store.set("users/r1/shows/b", { date: "2027-02-01", lineup: ["Thornhill"], venue: "Reverb" });
    store.set("users/r2", { name: "Crew", handle: "giftcrew", settings: {} }); store.set("users/r3", { name: "Crew 2", handle: "giftcrew2", settings: {} }); store.set("users/r4", { name: "Solo", handle: "giftsolo", settings: {} }); store.set("users/r5", { name: "Quiet", handle: "giftquiet", settings: {} });
    const cs = (u, id, s) => store.set(`users/${u}/crewShows/${id}`, s); cs("r2", "x", { date: "2027-03-01", lineup: ["Varials"], venue: "Union Transfer" }); cs("r3", "x", { date: "2027-03-01", lineup: ["Varials"], venue: "Union Transfer" }); cs("r2", "mine", { date: "2027-02-01", lineup: ["Thornhill"], venue: "Reverb" });
    cs("r2", "off", { date: "2027-03-05", lineup: ["Cancelled Band"], venue: "X", cancelled: true }); cs("r2", "old", { date: "2026-01-05", lineup: ["Old Band"], venue: "X" }); store.set("users/r2/shows/hid", { date: "2027-04-01", lineup: ["Hidden Band"], venue: "X" });
    store.set("friendRequests/r1_r2", { from: "r1", to: "r2", status: "accepted" }); store.set("friendRequests/r3_r1", { from: "r3", to: "r1", status: "accepted" }); store.set("friendRequests/r1_r5", { from: "r1", to: "r5", status: "accepted" });
    const before = JSON.stringify([...store.keys()].filter(k => k.startsWith("mail/r")));
    const dry = await F.runGiftReminder(now, { dry: true }); assert.ok(dry.going >= 1 && dry.quiet >= 1 && dry.solo >= 1 && !dry.push && !dry.email, "dry run counts each kind: " + JSON.stringify(dry));
    assert.strictEqual(JSON.stringify([...store.keys()].filter(k => k.startsWith("mail/r"))), before, "dry run records nothing");
    const p = await F.giftPlan("r1", "2026", "2026-12-26"), m = F.giftMessage(p, "2026"); assert.ok(p.kind === "going" && p.crew === 3 && p.going === 2 && p.nights.length === 1, JSON.stringify(p));
    assert.ok(/2 of them have shows coming up/.test(m.push.body) && /go=gift/.test(m.push.url) && m.push.body.length < 130, m.push.body);
    assert.ok(/Varials/.test(m.mail.body) && /@giftcrew and @giftcrew2 are going/.test(m.mail.body) && !/Hidden Band|Cancelled Band|Old Band|Thornhill/.test(m.mail.body) && /top 5 shows of the year/.test(m.mail.after), m.mail.body);
    const solo = F.giftMessage(await F.giftPlan("r4", "2026", "2026-12-26"), "2026"); assert.ok(/add your crew/.test(solo.push.body) && !/headed/.test(solo.mail.body) && /go=backfill/.test(solo.mail.after));
    assert.ok(!/top 5/.test(F.giftMessage({ ...p, picked: true }, "2026").mail.after), "already picked: no top 5 line");
    await F.runGiftReminder(now); assert.strictEqual(store.get("mail/r1").giftRemind, "2026"); assert.strictEqual(store.get("mail/r4").giftRemind, "2026");
    const again = await F.runGiftReminder(now); assert.ok(again.skipped >= 5 && !again.people, "never sent twice in a year"); }

  // 58b. Top 5 at the end of the year (Dec 30): picked / has shows / no shows each get their own message, once a year; dry run sends nothing.
  { const now = new Date("2026-12-30T18:13:00Z");
    store.set("users/q1", { name: "Picked", handle: "picked", settings: {} }); store.set("users/q1/shows/a", { date: "2026-05-01", lineup: ["Polaris"], venue: "Reverb" }); store.set("users/q1/lists/top5", { y: { "2026": { ids: ["a"], at: 1 } } });
    store.set("users/q2", { name: "Has shows", handle: "hasshows", settings: {} }); store.set("users/q2/shows/b", { date: "2026-06-01", lineup: ["Thornhill"] }); store.set("users/q2/shows/c", { date: "2026-12-31", lineup: ["Later"] });
    store.set("users/q3", { name: "Empty", handle: "empty", settings: {} });
    store.set("friendRequests/q1_q2", { from: "q1", to: "q2", status: "accepted" });
    const before = JSON.stringify([...store.keys()].filter(k => k.startsWith("mail/q")));
    const dry = await F.runTop5Reminder(now, { dry: true }); assert.ok(dry.picked >= 1 && dry.pick >= 1 && dry.empty >= 1, "dry run counts each kind: " + JSON.stringify(dry));
    assert.strictEqual(JSON.stringify([...store.keys()].filter(k => k.startsWith("mail/q"))), before, "dry run records nothing");
    const m2 = F.top5Message({ kind: "pick", shows: 1, picks: [], crew: 1, crewPicked: 1 }, "2026"); assert.ok(/^Before 2026 ends/.test(m2.push.title) && /Rank your 1 show\b/.test(m2.push.body) && /1 of your crew has picked/.test(m2.push.body) && /pick=1/.test(m2.push.url), m2.push.body);
    const m1 = F.top5Message({ kind: "picked", shows: 1, picks: [{ lineup: ["Polaris"], venue: "Reverb" }], crew: 1, crewPicked: 0 }, "2026"); assert.ok(/Polaris at #1/.test(m1.push.body) && /<b>Polaris<\/b> · Reverb/.test(m1.mail.body));
    const m3 = F.top5Message({ kind: "empty", shows: 0, picks: [], crew: 0, crewPicked: 0 }, "2026"); assert.ok(/go=backfill/.test(m3.push.url));
    await F.runTop5Reminder(now); assert.strictEqual(store.get("mail/q1").t5Remind, "2026"); assert.strictEqual(store.get("mail/q3").t5Remind, "2026");
    const again = await F.runTop5Reminder(now); assert.ok(again.skipped >= 3 && !again.people, "never sent twice in a year"); }

  // 59. What crew can read: trimmed copies follow the privacy settings, for shows and when the settings change.
  { const uw = (uid, b, a) => { store.set("users/" + uid, clone(a)); return F.onUserWrite({ params: { uid }, data: { before: snap(!!b, b), after: snap(!!a, a) } }); };
    const today = L.todayET(), past = L.addDays(today, -10), next = L.addDays(today, 20);
    const full = { date: past, lineup: ["Polaris"], venue: "Reverb", city: "Reading, PA", rating: 4, pit: 3, bandRatings: { Polaris: 5 }, notes: "secret note", ticketTotal: 88, ticketQty: 2, merchSpend: 40, wentWith: ["Fam", "Sam"], tagged: [{ uid: "cvF", name: "Fam" }], taggedUids: ["cvF"],
      photos: [{ id: "p1", url: "u", people: [{ uid: "cvF" }] }], merch: [], poster: { url: "pp" }, linkId: "L1", spot: "Rail", miles: 12, posterOffers: [{ url: "x" }], familySynced: ["cvF"], somethingNew: "later field" };
    let u = { name: "Cover", handle: "cover", settings: {}, interested: ["a"], blocked: ["bad1"] }; await uw("cv", null, u);
    assert.ok(store.get("users/cv/blocks/bad1") && !store.get("users/cv").blocked, "old block list moved off the profile doc");
    // Outside your crew: "First L.", or no name at all (and no finding you by it) when you picked username.
    { const { card } = require("./privacy"), u = { name: "Zelda Ann Rosen", handle: "zelda" }; assert.deepStrictEqual([card(u).name, card(u).qName], ["Zelda R.", "zelda r"]); assert.deepStrictEqual([card({ ...u, tagShow: "handle" }).name, card({ ...u, tagShow: "handle" }).qName, card({ ...u, tagShow: "handle" }).qHandle], ["", "", "zelda"]);
      // Nothing on the card may give away more of a name than strangers see; the whole name only matches when it's typed in full.
      const PV = require("./privacy"), sha = t => require("crypto").createHash("sha256").update(t).digest("hex"), all = JSON.stringify(card(u)); assert.ok(!/rosen|ann/i.test(all), all);
      assert.strictEqual(card(u).qFull, sha("zelda ann rosen")); assert.strictEqual(card({ ...u, name: "  zelda   ANN Rosen " }).qFull, card(u).qFull, "spaces and capitals don't matter");
      assert.deepStrictEqual([card({ ...u, name: "Bo" }).qName, "qFull" in card({ ...u, name: "Bo" })], ["bo", false], "one word is all there is"); assert.ok(!("qFull" in card({ ...u, tagShow: "handle" })) && !("qFull" in card({ ...u, settings: { searchable: "crew" } })) && !("qName" in card({ ...u, settings: { searchable: "crew" } })));
      assert.deepStrictEqual([PV.nameKey("Sam R."), PV.nameKey(" Sam  R "), PV.nameKey("Jose\u0301 X")], ["sam r", "sam r", "jos\u00e9 x"]);
      // The app makes the same key, or nobody would be found.
      const src = require("fs").readFileSync(require("path").join(__dirname, "../src/08-search-catalog-home.js"), "utf8"), own = require("fs").readFileSync(require("path").join(__dirname, "privacy.js"), "utf8"), line = t => /const nameKey = .*/.exec(t)[0]; assert.strictEqual(line(src), line(own), "same nameKey in the app and on the server");
      // Cards written before this are replaced by the nightly job.
      store.set("users/qn1", { name: "Sam Rivera", handle: "qn1", settings: {} }); store.set("profiles/qn1", { ...card(store.get("users/qn1")), qName: "sam rivera" }); delete store.get("profiles/qn1").qFull;
      await F.crewCopiesBackfill(); assert.deepStrictEqual([store.get("profiles/qn1").qName, store.get("profiles/qn1").qFull], ["sam r", sha("sam rivera")]); const w1 = JSON.stringify(store.get("profiles/qn1")); assert.strictEqual((await F.crewCopiesBackfill()).cards, 0, "and only once"); assert.strictEqual(JSON.stringify(store.get("profiles/qn1")), w1); store.delete("users/qn1"); store.delete("profiles/qn1"); }
    const pc = store.get("profiles/cv"); assert.ok(pc.handle === "cover" && pc.qHandle === "cover" && !("interested" in pc) && !("blocked" in pc) && !pc.settings.tz, "card has public fields only");
    await write("users/cv/shows/s1", null, full); await write("users/cv/shows/s2", null, { ...full, date: next, linkId: "L2", poster: null, extra: { n: 1 } });
    let c = store.get("users/cv/crewShows/s1"); assert.ok(c.notes === "secret note" && c.rating === 4 && c.ticketTotal === 88, "defaults: crew sees it all");
    assert.ok(!("posterOffers" in c) && !("familySynced" in c) && !("somethingNew" in c), "unlisted fields never copied");
    assert.ok(store.get("users/cv/crewShows/s2").extra.n === 1 && store.get("users/cv/meta/crewIndex").s.s2, "upcoming visible to crew by default");
    const u2 = { ...store.get("users/cv"), settings: { notes: "private", ratings: "family", ticketCost: "private", upcoming: "family", wentWith: "family", photos: "family", poster: "private", merchCost: "family", spot: "family", searchable: "crew" } };
    await uw("cv", store.get("users/cv"), u2);
    c = store.get("users/cv/crewShows/s1"); const f = store.get("users/cv/famShows/s1");
    assert.ok(!c.notes && !c.rating && !c.bandRatings && !("ticketTotal" in c) && !("merchSpend" in c) && !c.taggedUids && !c.wentWith.length && !c.photos.length && !c.poster && !c.spot, "crew copy trimmed: " + JSON.stringify(c));
    assert.ok(!f.notes && f.rating === 4 && !("ticketTotal" in f) && f.merchSpend === 40 && f.taggedUids.length && f.photos.length && f.poster, "family copy trimmed, linked poster kept");
    const ix = store.get("users/cv/meta/crewIndex").s; assert.ok(!store.get("users/cv/crewShows/s2") && !ix.s2 && store.get("users/cv/famShows/s2"), "hidden upcoming show is gone from the crew's copies");
    assert.ok(!ix.s1.rating && !ix.s1.taggedUids && !ix.s1.poster && !ix.s1.np && !ix.s1.bandRatings, "short index trimmed too");
    assert.deepStrictEqual(store.get("users/cv/crewTags/cvF"), { ids: { s1: 1 } }, "a tagged person can still find their own tag");
    assert.ok(!store.get("profiles/cv").qHandle, "not searchable when search is off");
    const chk = await F.crewCopiesCheck(); // everyone else in these tests has no copies yet
    await F.crewCopiesBackfill({ force: true, limit: 5000 }); const chk2 = await F.crewCopiesCheck(); assert.ok(chk2.wrong === 0 && chk2.noIndex === 0 && chk2.legacyBlocks === 0, JSON.stringify([chk, chk2]));
    // Editing and deleting carry over.
    await write("users/cv/shows/s1", full, { ...full, venue: "Franklin Music Hall" }); assert.strictEqual(store.get("users/cv/crewShows/s1").venue, "Franklin Music Hall");
    await write("users/cv/shows/s1", full, null); assert.ok(!store.get("users/cv/crewShows/s1") && !store.get("users/cv/famShows/s1") && !store.get("users/cv/meta/crewIndex").s.s1, "deleted everywhere");
    // Public copies of upcoming shows come down unless the owner chose Public.
    store.set("publicShows/cv_s2", { ownerUid: "cv", date: next }); store.set("users/cvP", { name: "P", handle: "cvp", settings: { upcoming: "public" } }); store.set("publicShows/cvP_x", { ownerUid: "cvP", date: next });
    await F.crewCopiesBackfill(); assert.ok(!store.get("publicShows/cv_s2") && store.get("publicShows/cvP_x"), "public upcoming only by choice");
    // Family copy of a show they already logged: theirs stays, linked, no duplicate.
    store.set("users/cv/shows/mine", { date: next, lineup: ["Thornhill"], venue: "TLA" }); await write("users/cv/shows/Lz", null, { date: next, lineup: ["Thornhill"], venue: "TLA", linkId: "Lz", addedBy: "cvF" });
    assert.ok(!store.get("users/cv/shows/Lz") && store.get("users/cv/shows/mine").linkId === "Lz", "no duplicate from family sync"); }

  // 59b. Tonight's show is still upcoming, and public copies come down when a setting stops being Public, even with the app closed.
  { const PV = require("./privacy"), day = n => L.addDays(L.todayET(), n), s = { date: "2026-12-28", lineup: ["Alcest"], venue: "TLA" }, see = (set, d, fam) => !!PV.crewCopy(s, set, fam, d);
    for (const d of ["2026-12-27", "2026-12-28"]) { assert.ok(!see({ upcoming: "private" }, d) && !see({ upcoming: "private" }, d, true) && !see({ upcoming: "family" }, d) && see({ upcoming: "family" }, d, true) && see({ upcoming: "crew" }, d) && see({}, d), "hidden through the night: " + d); }
    assert.ok(see({ upcoming: "private" }, "2026-12-29"), "shown once it's over");
    const fest = { ...s, endDate: "2026-12-30" }; assert.ok(!PV.crewCopy(fest, { upcoming: "private" }, false, "2026-12-30") && PV.crewCopy(fest, { upcoming: "private" }, false, "2026-12-31"), "a festival counts until its last day is over");
    assert.ok(PV.dayFor({ settings: { tz: "Pacific/Kiritimati" } }) >= PV.dayFor({ settings: { tz: "Pacific/Honolulu" } }) && PV.dayFor({ settings: { tz: "nonsense" } }) === L.todayET(), "the owner's own day");
    const pub = (u, id, more) => store.set(`publicShows/${u}_${id}`, { ownerUid: u, showId: id, date: day(-30), lineup: ["Alcest"], venue: "TLA", rating: 4, pit: 2, best: "", photos: [], merch: [], wentWith: ["Sam R."], ...more });
    const all = u => [...store.keys()].filter(k => k.startsWith(`publicShows/${u}_`)).map(k => k.split("_").pop()).sort().join();
    const user = (u, settings) => { const x = { name: u, handle: u.toLowerCase(), settings }; store.set("users/" + u, x); return x; };
    const uw = async (u, settings) => { const was = clone(store.get("users/" + u)), now = user(u, settings); await F.onUserWrite({ params: { uid: u }, data: { before: snap(true, was), after: snap(true, now) } }); };
    const seed = u => { pub(u, "old"); pub(u, "tonight", { date: day(0) }); pub(u, "soon", { date: day(9) }); pub(u, "fest", { date: day(-1) }); store.set(`users/${u}/meta/showIndex`, { v: 2, s: { fest: { date: day(-1), endDate: day(1) } } }); };
    user("cpA", { upcoming: "public" }); seed("cpA"); user("cpB", { upcoming: "public" }); seed("cpB"); const other = JSON.stringify([...store].filter(([k]) => k.startsWith("publicShows/cpB_")));
    await uw("cpA", { upcoming: "public", stats: "private", currency: "£" }); assert.strictEqual(all("cpA"), "fest,old,soon,tonight", "other settings leave public copies alone"); assert.ok(!store.get("pubRemoved/cpA"));
    await uw("cpA", { upcoming: "crew" }); assert.strictEqual(all("cpA"), "old", "upcoming, tonight and a running festival come down");
    await uw("cpA", { upcoming: "crew", ratings: "crew" }); let c = store.get("publicShows/cpA_old"); assert.ok(!("rating" in c) && !("pit" in c) && !("best" in c) && c.wentWith.length === 1 && c.venue === "TLA", "only the fields made private go");
    store.get("publicShows/cpA_old").bandKeys = ["alcest"]; store.get("publicShows/cpA_old").tourWords = ["x"]; await uw("cpA", { searchable: "private" }); c = store.get("publicShows/cpA_old"); assert.ok(c && !("bandKeys" in c) && !("tourWords" in c) && c.lineup.length === 1, "out of search means out of band search, but still on the profile");
    await uw("cpA", { publicShows: "crew" }); assert.strictEqual(all("cpA"), "", "going private takes the rest down");
    const log = store.get("pubRemoved/cpA").log; assert.deepStrictEqual(log.map(x => [x.why, x.gone.slice().sort().join(), x.trimmed.join()]), [["settings", "fest,soon,tonight", ""], ["settings", "", "old"], ["settings", "", "old"], ["publicShows", "old", ""]], "a list of what came down");
    assert.strictEqual(JSON.stringify([...store].filter(([k]) => k.startsWith("publicShows/cpB_"))), other, "nobody else's copies are touched");
    // They changed their mind before the server got to it: what they have now decides.
    user("cpC", { publicShows: "public" }); pub("cpC", "x"); await F.onUserWrite({ params: { uid: "cpC" }, data: { before: snap(true, { handle: "cpc", settings: {} }), after: snap(true, { handle: "cpc", settings: { publicShows: "private" } }) } }); assert.strictEqual(all("cpC"), "x");
    // Every night: leftovers of people whose app never came back, and nothing else.
    user("cpD", { publicShows: "private" }); seed("cpD"); user("cpF", { searchable: "crew" }); pub("cpF", "a", { bandKeys: ["alcest"] }); user("cpE", {}); seed("cpE"); await F.crewCopiesBackfill();
    assert.deepStrictEqual([all("cpD"), all("cpE"), all("cpB")], ["", "old", "fest,old,soon,tonight"]); assert.ok(store.has("publicShows/cpF_a") && !("bandKeys" in store.get("publicShows/cpF_a")), "left over search words go too");
    assert.strictEqual((await F.crewCopiesBackfill()).publicRemoved, 0, "a second run finds nothing");
    // A festival's copy says when its last day is, so it comes down while the festival is on even without the show index. A one-day copy and a finished festival stay.
    user("cpG", { upcoming: "public" }); pub("cpG", "run", { date: day(-1), endDate: day(1), fest: true, festName: "Doom Fest", watched: [] }); pub("cpG", "past", { date: day(-5), endDate: day(-3), fest: true, festName: "Mud Fest", watched: ["Alcest"] }); pub("cpG", "one", { date: day(-1) });
    await uw("cpG", { upcoming: "crew" }); assert.strictEqual(all("cpG"), "one,past"); assert.deepStrictEqual(store.get("publicShows/cpG_past").watched, ["Alcest"]);
    // One damaged account is logged and skipped: everyone after it is still looked after. "fail" says which reads or writes break.
    const LG = fakes["firebase-functions/v2"].logger, was = LG.error, errs = [], real = fakeDb.doc; LG.error = (...a) => errs.push(String(a[0])); let fail = null, onDoc = null;
    fakeDb.doc = k => { const r = real(k), wrap = op => async (...a) => { if (fail && fail.test(k)) throw new Error("broken"); if (onDoc) onDoc(k, op); return r[op](...a); }; return { ...r, get: wrap("get"), set: wrap("set"), update: wrap("update"), delete: wrap("delete") }; };
    for (const [bad, where] of [["cpH", /^users\/cpH\/private\/wear$/], ["cpH", /^users\/cpH\/meta\/showIndex$/], ["cpH", /^profiles\/cpH$/]]) { for (const u of ["cpH", "cpI"]) { user(u, { upcoming: "crew" }); seed(u); store.delete(`users/${u}/meta/crewIndex`); store.delete("profiles/" + u); }
      errs.length = 0; fail = where; await F.showIndexBackfill(); fail = null; assert.ok(errs.length && errs.every(e => e.endsWith(": " + bad)), errs.join()); assert.ok(store.has("users/cpI/meta/crewIndex") && store.has("profiles/cpI") && all("cpI") === "old", "the next person is done: " + where); }
    store.get("users/cpH/meta/showIndex").v = store.get("users/cpI/meta/showIndex").v = 1; fail = /^users\/cpH\/meta\/showIndex$/; await F.runIndexBackfill(1e9); assert.deepStrictEqual(["cpH", "cpI"].map(u => store.get(`users/${u}/meta/showIndex`).v), [1, F.IDX_V], "short index too"); fail = /^users\/cpH\/meta\/crewIndex$/; assert.ok((await F.crewCopiesCheck()).wrong > 0, "the check counts them as wrong"); fail = null;
    // What an app writes inside a copy can't break the clean-up: a copy goes by its own name.
    user("cpJ", { publicShows: "private" }); pub("cpJ", "a", { showId: "x".repeat(1.2e6) }); await F.CC.cleanPublic("cpJ", store.get("users/cpJ")); assert.ok(!all("cpJ") && JSON.stringify(store.get("pubRemoved/cpJ")).length < 500 && store.get("pubRemoved/cpJ").log[0].gone.join() === "a");
    user("cpJ", { publicShows: "private" }); pub("cpJ", "b"); fail = /^pubRemoved/; await F.CC.cleanPublic("cpJ", store.get("users/cpJ")); fail = null; assert.strictEqual(all("cpJ"), "", "the list is only a list");
    // Crew, then straight back to Public while the server is about to delete: nothing comes down. To Private instead: it still does.
    for (const [to, left] of [[{ publicShows: "public", upcoming: "public" }, "fest,old,soon,tonight"], [{ publicShows: "public" }, "old"], [{ publicShows: "private" }, ""]]) { const now = user("cpK", { publicShows: "crew", upcoming: "public" }); seed("cpK"); let once = true;
      onDoc = (k, op) => { if (k === "pubRemoved/cpK" && op === "set" && once) { once = false; user("cpK", to); } }; await F.CC.cleanPublic("cpK", now); onDoc = null; assert.strictEqual(all("cpK"), left, JSON.stringify(to)); }
    { const now = user("cpL", { ratings: "crew" }); pub("cpL", "a"); let once = true; onDoc = (k, op) => { if (k === "pubRemoved/cpL" && op === "set" && once) { once = false; user("cpL", {}); } }; await F.CC.cleanPublic("cpL", now); onDoc = null; assert.strictEqual(store.get("publicShows/cpL_a").rating, 4, "single details too"); }
    // Taking public copies down comes before the big rebuild, and each works when the other fails.
    const order = async bad => { user("cpM", { publicShows: "public" }); pub("cpM", "a"); store.set("users/cpM/shows/a", { date: day(-30), lineup: ["Alcest"], rating: 4 }); store.delete("users/cpM/meta/crewIndex"); const seen = []; onDoc = (k, op) => { if (op === "set") seen.push(k); }; fail = bad; errs.length = 0; await uw("cpM", { publicShows: "crew", ratings: "crew", notes: "private" }); fail = onDoc = null; return seen; };
    const seen = await order(null); assert.ok(seen.indexOf("pubRemoved/cpM") >= 0 && seen.indexOf("pubRemoved/cpM") < seen.indexOf("users/cpM/meta/crewIndex"), seen.join()); assert.ok(!errs.length && !all("cpM") && store.has("users/cpM/meta/crewIndex"));
    fail = null; const gone = F.CC.cleanPublic, build = F.CC.rebuild; F.CC.rebuild = async () => { throw new Error("too big"); }; await order(null); F.CC.rebuild = build; assert.ok(!all("cpM") && errs.length === 1, "rebuild failed, copies are down");
    F.CC.cleanPublic = async () => { throw new Error("no"); }; await order(null); F.CC.cleanPublic = gone; assert.ok(store.has("users/cpM/meta/crewIndex") && errs.length === 1, "clean-up failed, the crew copies are done");
    await order(/^profiles\/cpM$/); assert.ok(!all("cpM") && store.has("users/cpM/meta/crewIndex") && errs.length >= 1, "even the card can fail");
    fakeDb.doc = real; LG.error = was; for (const k of [...store.keys()]) if (/^(users|profiles|publicShows|pubRemoved)\/cp[H-M]/.test(k)) store.delete(k); }
  // One band, once per night, however often it's on the bill (the app's counted does the same).
  assert.deepStrictEqual(L.counted({ lineup: ["Opeth", "Gojira", "opeth", "The Opeth"] }), ["Opeth", "Gojira"]); assert.deepStrictEqual(L.counted({ fest: true, lineup: ["Opeth", "Opeth", "Гражданская оборона", "Кино"], watched: ["Opeth", "Кино"] }), ["Opeth", "Кино"]);

  // 60. Replies: everyone in the thread hears about it once; the commenter, people outside the crew and blocked people don't.
  { const put = (k, v) => store.set(k, v), today = L.todayET();
    for (const u of ["tA", "tB", "tC", "tD", "tE"]) { put("users/" + u, { name: u, handle: u.toLowerCase(), settings: {} }); put(`users/${u}/push/p`, { token: "t-" + u }); }
    for (const u of ["tB", "tC", "tE"]) put(`friendRequests/tA_${u}`, { from: "tA", to: u, status: "accepted" });
    put("users/tE/blocks/tB", { at: 1 }); put("users/tA/shows/s", { date: L.addDays(today, -3), lineup: ["Knocked Loose"], venue: "Fillmore" });
    const say = async (id, uid, text) => { put(`showComments/tA__s/c/${id}`, { uid, text }); await F.onComment({ params: { key: "tA__s", id }, data: { data: () => ({ uid, text }), ref: { delete: async () => {} } } }); };
    for (const [i, u] of [["1", "tC"], ["1e", "tE"], ["1d", "tD"]]) put(`showComments/tA__s/c/${i}`, { uid: u, text: "x" }); PUSHES.length = 0;
    await say("2", "tB", "that breakdown"); const to = () => PUSHES.map(m => m.token).sort();
    assert.deepStrictEqual(to(), ["t-tA", "t-tC"], "owner and the other commenter: " + to());
    const r = store.get("users/tC/activity/rep_tA__s"); assert.ok(r.type === "reply" && r.owner === "tA" && r.text === "that breakdown");
    PUSHES.length = 0; await say("3", "tB", "again"); assert.deepStrictEqual(to(), ["t-tA"], "one alert per burst for the thread"); assert.strictEqual(store.get("users/tC/activity/rep_tA__s").text, "again");
    PUSHES.length = 0; await say("4", "tA", "thanks"); assert.ok(store.get("users/tB/activity/rep_tA__s").from === "tA" && to().includes("t-tB"), "the owner's reply reaches commenters"); }

  // 60b. Linking a typed name across many shows: one alert, whatever the number.
  { const put = (k, v) => store.set(k, v); for (const u of ["nA", "nB"]) { put("users/" + u, { name: u, handle: u.toLowerCase(), settings: {} }); put(`users/${u}/push/p`, { token: "t-" + u }); } put("friendRequests/nA_nB", { from: "nA", to: "nB", status: "accepted" }); PUSHES.length = 0;
    for (const i of [1, 2, 3]) { const b = { date: `2024-0${i}-01`, lineup: ["Band " + i], venue: "TLA", wentWith: ["Bob"] }; await write(`users/nA/shows/s${i}`, b, { ...b, tagged: [{ name: "Bob", uid: "nB" }], taggedUids: ["nB"], tagBulk: { at: 5, uid: "nB", n: 3, lead: i === 3 } }); }
    assert.deepStrictEqual(PUSHES.map(m => m.data.title), ["@na tagged you on 3 shows"]); assert.strictEqual(store.get("users/nB/activity/tagmany_nA").n, 3); assert.ok(!store.get("users/nB/activity/tag_nA_s1") && !("tagBulk" in store.get("users/nA/crewShows/s1"))); }

  // 61. Spare tickets: announced once to crew who can see upcoming shows; asks go to the owner; giving it tells that person.
  { const put = (k, v) => store.set(k, v), today = L.todayET(), up = L.addDays(today, 9);
    for (const u of ["xA", "xB", "xC"]) { put("users/" + u, { name: u, handle: u.toLowerCase(), settings: {} }); put(`users/${u}/push/p`, { token: "t-" + u }); }
    for (const u of ["xB", "xC"]) put(`friendRequests/xA_${u}`, { from: "xA", to: u, status: "accepted" });
    const s0 = { date: up, lineup: ["Spiritbox"], venue: "Met", addedBy: "xA" }, s1 = { ...s0, extra: { n: 1, note: "GA floor", at: 5, to: [] } }; PUSHES.length = 0;
    await write("users/xA/shows/s", s0, s1); assert.deepStrictEqual(PUSHES.map(m => m.token).sort(), ["t-xB", "t-xC"]); assert.ok(/xa has 1 extra ticket/.test(PUSHES[0].data.title));
    PUSHES.length = 0; await write("users/xA/shows/s", s1, { ...s1, rating: 0, tour: "T" }); assert.strictEqual(PUSHES.length, 0, "editing the show doesn't announce again");
    put("ticketAsks/xA__s/u/xB", { uid: "xB" }); await F.onTicketAsk({ params: { key: "xA__s", uid: "xB" }, data: { ref: { delete: async () => {} } } }); assert.ok(store.get("users/xA/activity/extraask_s_xB") && PUSHES[0].token === "t-xA");
    PUSHES.length = 0; const s2 = { ...s1, extra: { ...s1.extra, n: 0, to: ["xB", "xC"] } }; await write("users/xA/shows/s", s1, s2);
    assert.deepStrictEqual(PUSHES.map(m => m.token), ["t-xB"], "only someone who asked can be given it"); assert.ok(store.get("users/xB/activity/extrayes_xA_s"));
    assert.strictEqual(store.get("users/xB/crewShows/s"), undefined); assert.strictEqual(store.get("users/xA/crewShows/s").extra.n, 0);
    put("users/xA", { name: "xA", handle: "xa", settings: { upcoming: "private" } }); PUSHES.length = 0; await write("users/xA/shows/s", s0, { ...s1, extra: { ...s1.extra, at: 9 } }); assert.strictEqual(PUSHES.length, 0, "hidden upcoming shows are never announced"); }

  // 62. Show chat: one per night, crew only, blocks respected, one alert per burst, leaving sticks.
  { const put = (k, v) => store.set(k, v), up = L.addDays(L.todayET(), 5), sh = { date: up, lineup: ["Thornhill"], venue: "TLA", city: "Philadelphia, PA" }, N = F.N;
    for (const u of ["cA", "cB", "cC", "cZ"]) { put("users/" + u, { name: u, handle: u.toLowerCase(), settings: {} }); put(`users/${u}/push/p`, { token: "t-" + u }); put(`users/${u}/shows/s`, sh); }
    put("friendRequests/cA_cB", { from: "cA", to: "cB", status: "accepted" }); put("friendRequests/cB_cC", { from: "cB", to: "cC", status: "accepted" });
    const a = await N.chatOpen("cA", { show: "s" }); assert.ok(a.created); assert.strictEqual((await N.chatOpen("cA", { show: "s" })).id, a.id, "opening again is the same chat");
    const z = await N.chatOpen("cZ", { show: "s" }); assert.ok(z.created && z.id !== a.id, "strangers get their own");
    assert.strictEqual((await N.chatAdd("cA", { id: a.id, uids: ["cZ", "cC"] })).added, 0, "you can only add your own crew");
    const b = await N.chatOpen("cB", { show: "s" }); assert.ok(b.joined && b.id === a.id, "crew land in the chat that's already going");
    put("users/cA/blocks/cC", { at: 1 }); assert.strictEqual((await N.chatAdd("cB", { id: a.id, uids: ["cC"] })).added, 0, "can't add someone a member blocked"); store.delete("users/cA/blocks/cC");
    PUSHES.length = 0; assert.strictEqual((await N.chatAdd("cB", { id: a.id, uids: ["cC"] })).added, 1); assert.deepStrictEqual(PUSHES.map(m => m.token), ["t-cC"]);
    const t0 = Date.now(), msg = (uid, text, at) => N.onChatMsg(a.id, { uid, handle: uid, text }, at); PUSHES.length = 0;
    await msg("cA", "doors at 6", t0); await msg("cA", "meet at the bar", t0 + 1000); assert.deepStrictEqual(PUSHES.map(m => m.token).sort(), ["t-cB", "t-cC"], "one alert each per burst"); assert.strictEqual(store.get("users/cB/inbox/chat_" + a.id).n, 2);
    put("users/cB/prefs/chat", { seen: { [a.id]: t0 + 2000 }, mute: {} }); put("users/cC/prefs/chat", { mute: { [a.id]: true } }); PUSHES.length = 0; await msg("cA", "see you there", t0 + 5000); assert.deepStrictEqual(PUSHES.map(m => m.token), ["t-cB"], "again after reading; muted people aren't buzzed");
    assert.strictEqual((await N.unreadChats("cB", [{ type: "chat", chat: a.id, ms: t0 + 1000 }, { type: "tagged" }])).length, 1, "read chats leave the digest");
    await N.chatLeave("cC", { id: a.id }); assert.ok(!store.get("chats/" + a.id).members.includes("cC")); assert.strictEqual((await N.chatAdd("cB", { id: a.id, uids: ["cC"] })).added, 0, "nobody can pull you back in"); assert.ok((await N.chatOpen("cC", { show: "s" })).joined, "but you can rejoin");
    assert.ok((await N.chatOpen("cA", { show: "nope" })).error); 
    // After the show the chat stays: it can be started for a past night, crew land in it, and messages still alert.
    { store.set("users/cA/shows/pastc", { date: "2024-03-02", lineup: ["Polaris"], venue: "Reverb" }); store.set("users/cB/shows/pastc", { date: "2024-03-02", lineup: ["Polaris"], venue: "Reverb" });
      const o = await N.chatOpen("cA", { show: "pastc" }); assert.ok(o.created, JSON.stringify(o)); const o2 = await N.chatOpen("cB", { show: "pastc" }); assert.ok(o2.id === o.id && o2.joined, "same chat for the night");
      assert.strictEqual(await N.onChatMsg(o.id, { uid: "cA", handle: "a", text: "What a night" }), 1, "still alerts years later"); await N.chatLeave("cA", { id: o.id }); assert.ok(store.get("chats/" + o.id)); await N.chatLeave("cB", { id: o.id }); assert.ok(!store.get("chats/" + o.id), "gone when the last person leaves"); } }

  // 63. The morning after: 11 AM their time, once; not for maybes, cancelled or finished nights.
  { const now = new Date("2026-09-15T15:11:00Z"), put = (k, v) => store.set(k, v); // 11:11 in New York
    put("users/dA", { name: "dA", handle: "da", settings: { tz: "America/New_York" } }); put("users/dA/push/p", { token: "t-dA" }); put("users/dA/shows/x", { date: "2026-09-14", lineup: ["Lamb of God"], venue: "Mann" });
    put("users/dA/shows/maybe", { date: "2026-09-14", lineup: ["M"], unsure: true }); put("users/dA/shows/off", { date: "2026-09-14", lineup: ["C"], cancelled: { status: "cancelled" } }); put("users/dA/shows/f", { date: "2026-09-14", endDate: "2026-09-16", lineup: ["Fest"], fest: true });
    put("users/dB", { name: "dB", handle: "db", settings: { tz: "America/New_York" } }); put("users/dB/push/p", { token: "t-dB" }); put("users/dB/shows/x", { date: "2026-09-14", lineup: ["Lamb of God"], rating: 5, photos: [{ url: "u" }] });
    PUSHES.length = 0; await F.N.runDayAfter(now); assert.deepStrictEqual(PUSHES.map(m => m.token), ["t-dA"]); assert.ok(/How was Lamb of God/.test(PUSHES[0].data.title) && /add your photos/.test(PUSHES[0].data.body) && !/more/.test(PUSHES[0].data.body));
    await F.N.runDayAfter(now); assert.strictEqual(PUSHES.length, 1, "once"); const act = store.get("users/dA/activity/after_x"); assert.ok(act.rate && act.photos);
    emails.length = 0; await F.runDigest(new Date("2026-09-15T22:05:00Z"), { hourly: true }); const m = emails.find(e => e.to[0] === "dA@example.com"); assert.ok(m && /How was Lamb of God/.test(m.subject), "and in that evening's email: " + (m && m.subject)); assert.ok(!emails.some(e => e.to[0] === "dB@example.com")); }

  // 64. Cancelled shows: marked and announced once; not when another live listing exists; the mark comes off when it's back on.
  { const put = (k, v) => store.set(k, v), up = L.addDays(L.todayET(), 30), N = F.N;
    for (const u of ["kA", "kB"]) { put("users/" + u, { name: u, handle: u.toLowerCase(), settings: {} }); put(`users/${u}/push/p`, { token: "t-" + u }); }
    put("friendRequests/kA_kB", { from: "kA", to: "kB", status: "accepted" });
    put("users/kA/shows/s", { date: up, lineup: ["Currents", "Erra"], venue: "The Fillmore Philadelphia" }); put("users/kB/shows/other", { date: up, lineup: ["Someone Else"], venue: "TLA" }); put("users/kB/shows/vip", { date: up, lineup: ["Gojira"], venue: "Mann Center" });
    await F.CC.rebuild("kA", store.get("users/kA")); await F.rebuildShowIndex("kA"); await F.rebuildShowIndex("kB");
    put("catalog/k1", { date: up, lineup: ["Currents"], venue: "Fillmore Philadelphia", status: "cancelled", url: "u" }); put("catalog/k2", { date: up, lineup: ["Gojira"], venue: "Mann Center", status: "cancelled" }); put("catalog/k3", { date: up, lineup: ["Gojira"], venue: "Mann Center", status: "onsale" });
    PUSHES.length = 0; emails.length = 0; let r = await N.runCancelled(); assert.strictEqual(r.marked, 1, JSON.stringify(r)); assert.deepStrictEqual(PUSHES.map(m => m.token), ["t-kA"]); assert.strictEqual(store.get("users/kA/shows/s").cancelled.status, "cancelled");
    assert.ok(emails.some(e => e.to[0] === "kA@example.com" && /^Cancelled: Currents/.test(e.subject))); assert.ok(!store.get("users/kB/shows/vip").cancelled, "a second live listing means it's on");
    PUSHES.length = 0; r = await N.runCancelled(); assert.ok(!r.marked && !PUSHES.length, "told once");
    put("catalog/k1", { ...store.get("catalog/k1"), status: "onsale" }); r = await N.runCancelled(); assert.ok(r.back === 1 && !store.get("users/kA/shows/s").cancelled && /Back on/.test(PUSHES[0].data.title), "back on");
    // Rescheduled: same headliner and place, new date; not when their own date is still listed.
    put("users/kA/shows/mv", { date: up, lineup: ["Bad Omens"], venue: "Liacouras Center" }); put("users/kB/shows/two", { date: up, lineup: ["Wage War"], venue: "Mann Center" }); await F.rebuildShowIndex("kA"); await F.rebuildShowIndex("kB");
    const later = L.addDays(up, 60); put("catalog/k5", { date: later, lineup: ["Bad Omens"], venue: "The Liacouras Center", status: "rescheduled" }); put("catalog/k6", { date: L.addDays(up, 1), lineup: ["Wage War"], venue: "Mann Center", status: "rescheduled" }); put("catalog/k7", { date: up, lineup: ["Wage War"], venue: "Mann Center", status: "onsale" });
    assert.strictEqual((await N.runCancelled(undefined, { dry: true })).newDates, 1); assert.ok(!store.get("users/kA/shows/mv").cancelled, "dry run changes nothing"); PUSHES.length = 0;
    r = await N.runCancelled(); assert.strictEqual(r.newDates, 1); assert.ok(store.get("users/kA/shows/mv").cancelled.to === later && /^New date: Bad Omens/.test(PUSHES[0].data.title) && !store.get("users/kB/shows/two").cancelled); PUSHES.length = 0; await N.runCancelled(); assert.ok(!PUSHES.length);
    // Marked by hand: crew with the same night are told.
    put("users/kB/shows/same", { date: up, lineup: ["Currents"], venue: "Fillmore" }); await F.rebuildShowIndex("kB"); PUSHES.length = 0; const b = store.get("users/kA/shows/s");
    await write("users/kA/shows/s", b, { ...b, cancelled: { status: "cancelled", src: "me", at: 1 } }); assert.deepStrictEqual(PUSHES.map(m => m.token), ["t-kB"]); assert.ok(!store.get("users/kB/shows/same").cancelled, "their own log isn't touched"); }

  // 65. Band pictures: found logos, your uploads, and takedowns that reach every phone. Admin only.
  { const put = (k, v) => store.set(k, v), LG = require("./logos"); assert.strictEqual(LG.fileBand("Imminence band logo (white).svg"), "imminence"); assert.ok(LG.isFree("CC BY-SA 4.0") && LG.isFree("Public domain") && !LG.isFree("CC BY-NC 2.0") && !LG.isFree("CC BY-ND 4.0") && !LG.isFree(""));
    put("bandInfo/b3_varials", { at: Date.now(), info: { name: "Varials", image: "https://upload.wikimedia.org/v.jpg", imageSmall: "https://upload.wikimedia.org/vs.jpg", links: {}, logo: { url: "https://upload.wikimedia.org/vl.png", tone: "bone", license: "CC BY 4.0", credit: "J. Doe", page: "https://commons.wikimedia.org/wiki/File:V" } } });
    F.ADMIN_SHA.push(require("crypto").createHash("sha256").update("adm1@example.com").digest("hex"));
    const adm = b => call("tok-adm1", b), imgs = async () => (await adm({ action: "bandImages", bands: ["Varials"] })).out; let r = await imgs(); assert.deepStrictEqual(r.logos.Varials, { u: "https://upload.wikimedia.org/vl.png", t: "bone" }); assert.ok(/vs\.jpg/.test(r.imgs.Varials));
    for (const action of ["adminBands", "adminBandArt"]) assert.strictEqual((await call("tok-pat", { action, band: "Varials", kind: "logo", op: "takedown" })).code, 403, action + " is admin only");
    FILES.set("users/adm1/bandart-x1.jpg", {}); FILES.set("users/pat/bandart-x2.jpg", {}); const set = x => adm({ action: "adminBandArt", band: "Varials", kind: "logo", op: "set", path: "users/adm1/bandart-x1.jpg", from: "permission", note: "secret: said yes by email", ...x });
    assert.ok((await set({ from: "" })).out.error, "source needed"); for (const path of ["users/pat/bandart-x2.jpg", "users/adm1/shows/x/photo-a.jpg", "users/adm1/bandart-none.jpg"]) assert.ok((await set({ path })).out.error, path);
    r = (await set({})).out; assert.ok(r.ok && r.band.logo.src === "upload" && r.band.logoNote, JSON.stringify(r)); assert.ok(!FILES.has("users/adm1/bandart-x1.jpg")); const kept = [...FILES.keys()].filter(k => /^bands\/varials\/logo-/.test(k)); assert.strictEqual(kept.length, 1);
    r = await imgs(); assert.ok(/firebasestorage/.test(r.logos.Varials.u)); assert.ok(!/secret/.test(JSON.stringify(r) + JSON.stringify(store.get("bandArtPublic/all")) + JSON.stringify((await call("tok-pat", { action: "bandInfo", band: "Varials" })).out)), "the note stays private");
    const rev = (await adm({ action: "features" })).out.artRev; assert.ok(rev > 0); await new Promise(z => setTimeout(z, 5));
    r = (await adm({ action: "adminBandArt", band: "Varials", kind: "logo", op: "takedown", why: "label asked" })).out; assert.ok(r.ok && !r.band.logo && r.band.hideLogo && r.band.log[0].why === "label asked"); assert.ok(![...FILES.keys()].some(k => /^bands\/varials\/logo-/.test(k)), "the file is deleted"); assert.ok(!(await imgs()).logos.Varials, "and the found one is hidden too"); assert.ok((await adm({ action: "features" })).out.artRev > rev);
    await adm({ action: "adminBandArt", band: "Varials", kind: "bg", op: "takedown" }); assert.strictEqual((await imgs()).imgs.Varials, ""); await adm({ action: "adminBandArt", band: "Varials", kind: "logo", op: "auto" }); await adm({ action: "adminBandArt", band: "Varials", kind: "bg", op: "auto" }); r = await imgs(); assert.ok(/vl\.png/.test(r.logos.Varials.u) && /vs\.jpg/.test(r.imgs.Varials), "automatic again");
    const l = (await adm({ action: "adminBands" })).out.bands; assert.ok(l.length > 5 && l.every((b, i) => !i || l[i - 1].people >= b.people)); }

  // 66. "Shows that made me" and worn patches: what each kind of viewer gets, and when it goes away again.
  { const PV = require("./privacy"), fs = require("fs"), path = require("path"), today = L.todayET(), day = n => L.addDays(today, n), get = k => clone(store.get(k) || null);
    // One allow list on both sides, the same tiers as the app's ladders, and everything left out is left out on purpose.
    const dir = path.join(__dirname, "../src"), app = fs.readdirSync(dir).filter(f => f.endsWith(".js")).map(f => fs.readFileSync(path.join(dir, f), "utf8")).join("\n"), lit = re => new Function("return " + app.match(re)[1])();
    assert.deepStrictEqual(lit(/const WEARABLE = (\{[\s\S]*?\});/), PV.WEARABLE, "the app and the server have the same list");
    const ladders = lit(/const LADDERS = (\[[\s\S]*?\n\]);/), singles = [...app.matchAll(/\{ id: "(\w+)", icon: "[^"]*", t: "[^"]*", d: /g)].map(m => m[1]), all = [...ladders.map(l => l.id), ...singles];
    assert.ok(ladders.length >= 14 && singles.length >= 13); assert.deepStrictEqual(PV.TIERS, Object.fromEntries(ladders.filter(l => PV.WEARABLE[l.id]).map(l => [l.id, l.tiers.length])));
    assert.deepStrictEqual(all.filter(id => !PV.WEARABLE[id]).sort(), ["family", "far", "merch", "miles", "pack", "rail"], "never on a profile"); assert.ok(Object.keys(PV.WEARABLE).every(id => all.includes(id)));
    // Every patch against every setting it depends on, at every level.
    const sees = (id, set, who) => PV.wearCopy({ patches: [{ id, t: 0 }] }, {}, set, who, today).patches.length === 1, open = { notes: "public" };
    for (const [id, deps] of Object.entries(PV.WEARABLE)) { for (const who of ["family", "crew", "public"]) assert.ok(sees(id, open, who), id + " " + who);
      for (const k of ["stats", ...deps]) for (const [lv, fam, crew, pub] of [["private", 0, 0, 0], ["family", 1, 0, 0], ["crew", 1, 1, 0], ["public", 1, 1, 1], ["whatever", 0, 0, 0]]) assert.deepStrictEqual(["family", "crew", "public"].map(w => +sees(id, { ...open, [k]: lv }, w)), [fam, crew, pub], [id, k, lv].join());
      assert.ok(!sees(id, { ...open, publicShows: "crew" }, "public") && sees(id, { ...open, publicShows: "private" }, "crew")); }
    assert.ok(sees("songs", {}, "crew") && !sees("songs", {}, "public"), "setlists start at Crew, so that patch does too");
    const odd = p => PV.wearCopy(p, {}, open, "public", today); // whatever ends up in the doc, only good picks go out
    assert.deepStrictEqual(odd({ patches: [{ id: "miles", t: 1 }, { id: "rail" }, { id: "constructor" }, { id: "nope" }, null, "shows", { id: "shows" }, { id: "shows", t: 8 }, { id: "shows", t: -1 }, { id: "shows", t: 1.5 }, { id: "bands", t: "2" }, { id: "nye", t: 4 }, { id: "nye" }] }).patches, [{ id: "nye" }]);
    assert.strictEqual(odd({ patches: ["b2b", "nye", "tiny", "arena"].map(id => ({ id })) }).patches.length, 3); for (const w of [null, {}, { pins: "x", patches: 5 }, { pins: [1, null, "a/b", "..", ""] }]) assert.deepStrictEqual(odd(w), { pins: [], patches: [] });
    const pins = (list, more, d = today) => PV.wearCopy({ pins: list }, { a: { date: day(-9) }, b: { date: day(-3) }, c: { date: day(-20) }, d: { date: day(-30) }, now: { date: today }, soon: { date: day(5) }, fest: { date: day(-2), endDate: today }, off: { date: day(-4), cancelled: { at: 1 } } }, more || {}, "crew", d).pins;
    assert.deepStrictEqual(pins(["b", "a", "b", "c", "d"]), ["b", "a", "c"], "their order, once each, three at most"); assert.deepStrictEqual([pins(["now", "soon", "a"]), pins(["fest", "off", "gone"]), pins(["now", "fest"], {}, day(1))], [["a"], [], ["now", "fest"]], "only nights that are over");
    // The real thing: picked, shown, hidden, changed, deleted.
    const wear = async (uid, v) => { const k = `users/${uid}/private/wear`, b = get(k); v ? store.set(k, clone(v)) : store.delete(k); await F.onWearWrite({ params: { uid, id: "wear" }, data: { before: snap(!!b, b), after: snap(!!v, v) } }); };
    const settings = async (uid, set) => { const k = "users/" + uid, b = get(k), a = { ...b, settings: set }; store.set(k, clone(a)); await F.onUserWrite({ params: { uid }, data: { before: snap(true, b), after: snap(true, a) } }); };
    const seen = uid => { const c = get("profiles/" + uid) || {}, f = v => v ? [(v.pins || []).join(), (v.patches || []).map(p => p.id + (p.t === undefined ? "" : p.t)).join()].join("/") : "-"; return [f(get(`users/${uid}/meta/crewWear`)), f(get(`users/${uid}/meta/famWear`)), c.pins || c.patches ? f(c) : "-"]; };
    store.set("users/wA", { name: "Wear A", handle: "weara", settings: {} }); await F.CC.saveCard("wA", get("users/wA")); for (const [id, n] of [["s1", -10], ["s2", -40], ["s3", 0]]) await write(`users/wA/shows/${id}`, null, { date: day(n), lineup: ["X"], venue: "V" });
    const pick = { pins: ["s2", "s1", "s3"], patches: [{ id: "shows", t: 2 }, { id: "songs", t: 0 }, { id: "miles", t: 1 }, { id: "crew", t: 1 }], at: 1 }; await wear("wA", pick);
    assert.deepStrictEqual(seen("wA"), ["s2,s1/shows2,songs0,crew1", "s2,s1/shows2,songs0,crew1", "s2,s1/shows2,crew1"]); assert.ok(!JSON.stringify([...store].filter(([k]) => /^(profiles\/wA|users\/wA\/meta\/\w+Wear)$/.test(k))).includes("miles")); assert.ok(get("profiles/wA").handle === "weara");
    { const was = JSON.stringify([...store]); await F.onWearWrite({ params: { uid: "wA", id: "wear" } }); assert.strictEqual(await F.CC.saveWear("wA"), 0, "nothing changed, nothing written"); assert.strictEqual(JSON.stringify([...store]), was); }
    await F.onWearWrite({ params: { uid: "wB", id: "tix_1" } }); assert.ok(!store.has("users/wB/meta/crewWear"), "tickets are left alone");
    await settings("wA", { bio: 1 }); store.set("users/wA", { ...get("users/wA"), bio: "new" }); await F.CC.saveCard("wA", get("users/wA")); assert.ok(get("profiles/wA").bio === "new" && seen("wA")[2] === "s2,s1/shows2,crew1", "saving a profile keeps them on the card");
    await settings("wA", { wentWith: "family", stats: "crew" }); assert.deepStrictEqual(seen("wA"), ["s2,s1/shows2,songs0", "s2,s1/shows2,songs0,crew1", "s2,s1/"]);
    await settings("wA", { stats: "private", publicShows: "crew" }); assert.deepStrictEqual(seen("wA"), ["s2,s1/", "s2,s1/", "-"]); assert.ok(!("pins" in get("profiles/wA")) && !("patches" in get("profiles/wA")));
    { const b = { ...get("users/wA"), settings: {} }; await F.onUserWrite({ params: { uid: "wA" }, data: { before: snap(true, get("users/wA")), after: snap(true, b) } }); assert.deepStrictEqual(seen("wA"), ["s2,s1/", "s2,s1/", "-"], "a late trigger goes by the settings they have now"); }
    await settings("wA", {}); assert.deepStrictEqual(seen("wA")[2], "s2,s1/shows2,crew1", "and back");
    const s2 = get("users/wA/shows/s2"), s1 = get("users/wA/shows/s1"); await write("users/wA/shows/s2", s2, { ...s2, cancelled: { status: "cancelled" } }); assert.deepStrictEqual(seen("wA").map(x => x.split("/")[0]), ["s1", "s1", "s1"]); await write("users/wA/shows/s2", get("users/wA/shows/s2"), s2);
    await write("users/wA/shows/s1", s1, { ...s1, date: day(4) }); assert.ok(seen("wA").every(x => /^s2\//.test(x)), "moved to a later date"); await write("users/wA/shows/s1", get("users/wA/shows/s1"), null); assert.ok(seen("wA").every(x => /^s2\//.test(x))); assert.deepStrictEqual(get("users/wA/private/wear"), pick, "their own list isn't touched");
    // Overnight: the show that was tonight is over; people who never picked anything get nothing written.
    store.set("users/wA/shows/s3", { ...get("users/wA/shows/s3"), date: day(-1) }); const r = await F.crewCopiesBackfill(); assert.ok(r.worn >= 1); assert.ok(seen("wA").every(x => /^s2,s3\//.test(x)), seen("wA").join()); assert.strictEqual((await F.crewCopiesBackfill()).worn, 0);
    assert.deepStrictEqual([...store.keys()].filter(k => /\/meta\/(crew|fam)Wear$/.test(k)).sort(), ["users/wA/meta/crewWear", "users/wA/meta/famWear"]);
    await wear("wA", { pins: [], patches: [], at: 2 }); assert.deepStrictEqual(seen("wA"), ["-", "-", "-"], "taken off everywhere"); assert.ok(store.has("profiles/wA"));
    await wear("wA", pick); await F.deleteAccount("wA"); await F.onWearWrite({ params: { uid: "wA", id: "wear" } }); assert.deepStrictEqual([...store.keys()].filter(k => /^(users|profiles)\/wA(\/|$)/.test(k)), [], "nothing left of a deleted account"); }

  // 67. The crew's card (users/{uid}/meta/crewCard): what a crew mate gets of an account record, and nothing else.
  { const PV = require("./privacy"), fs = require("fs"), path = require("path"), get = k => clone(store.get(k) || null), at = "users/cc1/meta/crewCard", src = f => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
    const app = fs.readdirSync(path.join(__dirname, "../src")).filter(f => f.endsWith(".js")).map(f => src("src/" + f)).join("\n");
    // One list on both sides: every privacy setting, and the app reads nothing of a crew mate that isn't on the card.
    const keys = [...app.match(/const PRIVACY = \[([\s\S]*?)\n\];/)[1].matchAll(/^\s*\["(\w+)"/gm)].map(m => m[1]); assert.ok(keys.length >= 13); assert.deepStrictEqual([...PV.CREW_SETTINGS].sort(), keys.sort());
    const reads = [...new Set([...app.match(/function applyFriend\(f, d\)\{[\s\S]*?\n\}/)[0].matchAll(/\bd\.(\w+)/g)].map(m => m[1]))].sort(), listed = [...PV.CREW_TEXT, ...PV.CREW_LISTS, "settings", "interested", "nameNote"].sort(); assert.deepStrictEqual(reads, listed);
    // A record with everything on it. Whatever must stay with its owner says so.
    const no = "OWNER-ONLY", shown = { name: "Remy Vance", handle: "remyv", photoURL: "https://img/p.jpg", coverURL: "https://img/c.jpg", bio: "Doom", favBand: "Mare", favVenue: "The Hall", tagShow: "handle", favBands: ["Mare", "Ohm"], tagYes: ["u1|s1"], tagNo: ["u2|s2"], mediaNo: ["u3|s3"] };
    const set = Object.fromEntries(PV.CREW_SETTINGS.map((k, i) => [k, ["private", "family", "crew", "public"][i % 4]]));
    const rec = { ...shown, nameNote: 1767000000000, interested: [{ k: "mare|tour", n: no, u: no, o: no, d: no }], settings: { ...set, tz: no, textSize: no, currency: no, emailTags: no, emailDigest: no, emailDates: no, pushAnnounce: no, datesBucket: no, yearList: no, someNewSetting: no },
      bucket: [no], follow: [no], followOff: [no], likeNo: [no], hiddenTours: [no], tagSeen: [no], mediaYes: [no], pymkSkip: [no], mergeSkip: [no], prevHandles: [no], blocked: [no], photoPath: no, coverPath: no, nameLower: no, email: no, createdAt: no, handleChangedAt: no, seenBuild: 183, pushOn: true, gsHidden: true, welcomed: true, suspended: true, suspendedAt: no, someNewField: no };
    const want = { ...shown, nameNote: true, interested: [{ k: "mare|tour" }], settings: set }; assert.deepStrictEqual(PV.crewCard(rec), want); assert.ok(!JSON.stringify(PV.crewCard(rec)).includes(no));
    for (const k of Object.keys(rec)) if (!listed.includes(k)) assert.ok(!(k in PV.crewCard(rec)), k + " stays with its owner");
    assert.deepStrictEqual(PV.crewCard({}), { settings: {} }); assert.deepStrictEqual(PV.crewCard({ name: { a: no }, bio: 5, favBands: "x", tagNo: [1, null, { a: no }, "a|b"], interested: [null, no, { n: no }], settings: { photos: { a: no }, notes: "" } }), { settings: {}, tagNo: ["a|b"] }, "only words where words belong");
    // The step that closes the record to the crew: its page, the rules tests and the rules agree on what it changes.
    { const step = require("../tests/rules/later.js"), page = src("tools/later/close-account-record.md"), rules = src("firestore.rules"); assert.ok(page.includes(step.NOW) && page.includes(step.LATER)); assert.strictEqual(rules.split(step.NOW).length + rules.split(step.LATER).length, 3, "one or the other, once"); }
    // Follows every change. Only what's different is written, and always as the record is now.
    const save = async v => { const b = get("users/cc1"); store.set("users/cc1", clone(v)); await F.onUserWrite({ params: { uid: "cc1" }, data: { before: snap(!!b, b), after: snap(true, v) } }); };
    const quiet = { ...rec, blocked: undefined, suspended: undefined }; await save(quiet); assert.deepStrictEqual(get(at), want);
    await save({ ...quiet, bio: "", settings: { ...set, stats: "private", tz: "x" } }); assert.ok(!("bio" in get(at)) && get(at).settings.stats === "private" && !("tz" in get(at).settings), "a privacy change and an emptied bio");
    { const now = get("users/cc1"); await F.onUserWrite({ params: { uid: "cc1" }, data: { before: snap(true, now), after: snap(true, { ...now, settings: { stats: "public" } }) } }); assert.strictEqual(get(at).settings.stats, "private", "a late trigger can't open up what's private now"); }
    { let sets = 0; const real = fakeDb.runTransaction; fakeDb.runTransaction = fn => real(t => fn({ ...t, set: (...a) => { sets++; t.set(...a); } })); await save({ ...get("users/cc1"), bucket: ["Another"], seenBuild: 184 }); assert.strictEqual(sets, 0, "nothing the crew sees changed: nothing written"); await save({ ...get("users/cc1"), bio: "New" }); fakeDb.runTransaction = real; assert.strictEqual(sets, 1); }
    // Overnight: everyone gets one, with or without a username, and a wrong one is put right. The record itself is never touched.
    store.delete(at); store.set("users/cc2", { name: "No Handle Yet" }); store.set("users/cc3", { handle: "cc3", settings: { stats: "crew" } }); store.set("users/cc3/meta/crewCard", { settings: { stats: "public" }, bucket: [no] }); const was = JSON.stringify([get("users/cc1"), get("users/cc2"), get("users/cc3")]);
    const c0 = await F.crewCopiesCheck(); assert.ok(c0.noCrewCard >= 2 && c0.crewCardWrong >= 1 && c0.olderApp >= 1); const r = await F.crewCopiesBackfill(); assert.ok(r.crewCards >= 3); assert.strictEqual(JSON.stringify([get("users/cc1"), get("users/cc2"), get("users/cc3")]), was);
    assert.deepStrictEqual([get(at).bio, get("users/cc2/meta/crewCard"), get("users/cc3/meta/crewCard")], ["New", { name: "No Handle Yet", settings: {} }, { handle: "cc3", settings: { stats: "crew" } }]); const c1 = await F.crewCopiesCheck(); assert.deepStrictEqual([c1.noCrewCard, c1.crewCardWrong], [0, 0]); assert.strictEqual((await F.crewCopiesBackfill()).crewCards, 0);
    // Gone with the account, also when the record goes first or a late trigger comes after.
    await F.deleteAccount("cc1"); await F.onUserWrite({ params: { uid: "cc1" }, data: { before: snap(true, quiet), after: snap(true, quiet) } }); assert.deepStrictEqual([...store.keys()].filter(k => /^(users|profiles)\/cc1(\/|$)/.test(k) && k !== "profiles/cc1"), []); store.delete("profiles/cc1");
    store.delete("users/cc3"); await F.onUserWrite({ params: { uid: "cc3" }, data: { before: snap(true, {}), after: snap(false) } }); assert.ok(!store.has("users/cc3/meta/crewCard")); store.delete("users/cc2"); store.delete("users/cc2/meta/crewCard");
  }

  // Crew Family. Leaving: shows the other one added that you never answered go, anything you kept or touched stays.
  { const FM = require("./family"), src = require("fs").readFileSync(require("path").join(__dirname, "../src/00-core.js"), "utf8"); F.FAM_SETTLE.ms = 0;
    assert.deepStrictEqual(JSON.parse(/const NOT_YOURS = (\[.*?\]);/.exec(src)[1]), FM.NOT_THEIRS, "the app counts by the same list as the server");
    const copy = (over = {}) => ({ date: "2025-05-01", lineup: ["Gojira"], venue: "TLA", city: "Philadelphia, PA", tour: "", unsure: false, coHead: false, addedAt: 5, linkId: "L1", addedBy: "fa", wentWith: [], rating: 0, pit: 0, spot: "", best: "", highlight: "", setlist: "", notes: "", ticket: null, ticketQty: null, ticketTotal: null, merchSpend: null, miles: 12, poster: { url: "u", path: "users/fa/shows/x/p.jpg" }, photos: [], merch: [], ...over });
    const ids = (u, c = "shows") => [...store.keys()].filter(k => k.startsWith(`users/${u}/${c}/`)).map(k => k.split("/").pop()).sort(), wipe = () => { for (const k of [...store.keys()]) if (/^(users|publicShows|friendRequests|showComments|showLikes|plans|familyEnds)\/f[abcp]/.test(k)) store.delete(k); };
    const put = (u, id, x) => store.set(`users/${u}/shows/${id}`, x), req = f => ({ from: "fa", to: "fb", status: "accepted", family: f, familyBy: "fa" });
    const change = async (b, a) => { store.set("friendRequests/fa_fb", clone(a)); await F.onCrewRequestChange({ data: { before: snap(true, b), after: snap(true, a) } }); };
    const gone = async (b, more = {}) => { store.delete("friendRequests/fa_fb"); await F.onCrewRequestGone({ data: snap(true, { ...b, ...more }) }); };
    const setup = () => { wipe(); store.set("users/fa", { name: "Fa", handle: "fa" }); store.set("users/fb", { name: "Fb", handle: "fb" });
      const theirs = { ok: { familyOk: true }, rated: { rating: 4 }, noted: { notes: "loud" }, tagged: { tagged: [{ uid: "z" }] }, photo: { photos: [{ id: 1 }] }, newField: { somethingLater: "x" }, ownPoster: { poster: { url: "u", path: "users/fb/shows/x/p.jpg" } }, off: { cancelled: { status: "cancelled", src: "me" } }, tix: {}, pinned: {}, top: {}, said: {}, liked: {}, saidYes: {}, miles: { miles: 240 }, edited: { ownEdit: 7 }, going: { date: "2025-06-01" },
        bare: {}, filled: { songs: { Gojira: ["Silvera"] }, setlistUrl: "https://s", setlistAuto: true, tour: "T", tourAuto: true, posterOffers: [{ url: "x" }], familySynced: ["fa"], syncedAt: "ts", familySkip: [], ticketUrl: "", fest: false }, offAuto: { cancelled: { status: "cancelled", src: "tm" } } };
      for (const [id, x] of Object.entries(theirs)) { put("fb", id, copy({ linkId: "L" + id, ...x })); put("fa", "src-" + id, { date: "2025-05-01", lineup: ["Gojira"], venue: "TLA", rating: 5, miles: 12, linkId: "L" + id, familySynced: ["fb", "fc"] }); }
      put("fb", "own", { date: "2025-05-02", lineup: ["Own"], venue: "X", miles: 12, linkId: "Lown", familySynced: ["fa"] }); put("fb", "fromC", copy({ linkId: "Lc", addedBy: "fc" })); put("fa", "Lown", copy({ linkId: "Lown", addedBy: "fb", poster: null })); put("fa", "Lown2", copy({ linkId: "Lown2", addedBy: "fb", rating: 3 }));
      store.set("users/fb/private/tix_tix", { note: "seat 4" }); store.set("users/fb/private/tix_bare", { note: "" }); store.set("users/fb/private/wear", { pins: ["pinned"] }); store.set("users/fb/lists/top5", { y: { 2025: { ids: ["top"] } } }); store.set("showComments/fb__said/c/1", { uid: "fb", text: "!" }); store.set("showComments/fb__bare/c/1", { uid: "fa", text: "!" });
      store.set("showLikes/fb__liked/u/fb", { at: 1 }); store.set("showLikes/fb__bare/u/fa", { at: 1 }); store.set("users/fb", { ...store.get("users/fb"), tagYes: ["fa|src-saidYes", "fc|src-bare"] }); store.set("plans/fp1", { by: "fc", crew: ["fc", "fb"], date: "2025-06-01", lineup: ["Gojira"], venue: "TLA", answers: { fb: "going" } }); store.set("plans/fp2", { by: "fc", crew: ["fc", "fb"], date: "2025-05-01", lineup: ["Gojira"], venue: "TLA", answers: { fb: "no" } });
      store.set("publicShows/fb_bare", { ownerUid: "fb" }); store.set("publicShows/fb_ok", { ownerUid: "fb" }); store.set("friendRequests/fa_fb", req("active")); };
    const kept = ["edited", "fromC", "going", "liked", "miles", "newField", "noted", "off", "ok", "own", "ownPoster", "photo", "pinned", "rated", "said", "saidYes", "tagged", "tix", "top"];
    setup(); const bare = clone(store.get("users/fb/shows/bare")), keepers = Object.fromEntries(kept.map(k => [k, clone(store.get("users/fb/shows/" + k))])), srcOk = clone(store.get("users/fa/shows/src-ok"));
    // Anything short of leaving takes nothing out: a repeat, an invite turned down, or a late event after they've linked up again.
    await change(req("active"), req("active")); await change(req("pending"), req("off")); store.set("friendRequests/fa_fb", req("active")); await F.onCrewRequestChange({ data: { before: snap(true, req("active")), after: snap(true, req("off")) } });
    assert.strictEqual(ids("fb").length, 22, "nothing goes while they're linked");
    await change(req("active"), req("off"));
    assert.deepStrictEqual(ids("fb"), kept, "only unanswered, untouched shows of the other person's go"); for (const k of kept) if (k !== "own") assert.deepStrictEqual(store.get("users/fb/shows/" + k), keepers[k], k + " is exactly as it was");
    assert.deepStrictEqual(ids("fa").filter(x => !x.startsWith("src-")), ["Lown2"], "both logs are looked at"); assert.strictEqual(ids("fa").filter(x => x.startsWith("src-")).length, 20, "their own shows all stay");
    assert.ok(!store.has("publicShows/fb_bare") && store.has("publicShows/fb_ok"), "the public copy goes with it");
    assert.deepStrictEqual(ids("fb", "familyLeft"), ["bare", "filled", "offAuto"]); assert.deepStrictEqual(store.get("users/fb/familyLeft/bare").show, bare, "kept for 30 days, whole");
    assert.deepStrictEqual(store.get("users/fa/shows/src-bare").familySynced, ["fc"], "linking up again shares it again"); assert.deepStrictEqual(store.get("users/fa/shows/src-ok"), srcOk); assert.deepStrictEqual(store.get("users/fb/shows/own").familySynced, []);
    await change(req("active"), req("off")); assert.deepStrictEqual(ids("fb"), kept, "twice is the same as once");
    // Undo: back exactly as they were, without touching one that's there again.
    put("fb", "filled", { date: "2025-05-01", notes: "typed again" }); assert.strictEqual(await F.FAM.restore("fb", "fc"), 0); assert.strictEqual(await F.FAM.restore("fb"), 2); assert.deepStrictEqual(store.get("users/fb/shows/bare"), bare); assert.strictEqual(store.get("users/fb/shows/filled").notes, "typed again"); assert.deepStrictEqual(ids("fb", "familyLeft"), []);
    // Taken out of the crew or blocked: the request is gone. An account that's deleted is not someone leaving.
    setup(); await gone(req("active"), { accountGone: true }); assert.strictEqual(ids("fb").length, 22); await gone(req("off")); await gone({ from: "fa", to: "fb", status: "pending", family: "active" }); assert.strictEqual(ids("fb").length, 22); await gone(req("active")); assert.deepStrictEqual(ids("fb"), kept);
    store.get("users/fb/familyLeft/bare").at = Date.now() - 31 * 864e5; assert.strictEqual(await F.FAM.purge(), 1); assert.deepStrictEqual(ids("fb", "familyLeft"), ["filled", "offAuto"], "gone after 30 days");
    setup(); const was = store.get("friendRequests/fa_fb"); const upd = []; { const set0 = store.set.bind(store); store.set = (k, v) => { if (k === "friendRequests/fa_fb") upd.push(clone(v)); return set0(k, v); }; await F.deleteAccount("fa"); store.set = set0; }
    assert.ok(was && upd.some(x => x.accountGone === true), "marked before it's deleted"); assert.strictEqual(ids("fb").length, 22, "their family keeps every copy");
    // A "Yes" that lands while the shows are being taken out counts.
    setup(); { const get0 = fakeDb.runTransaction; fakeDb.runTransaction = async fn => { store.get("users/fb/shows/bare").familyOk = true; return get0(fn); }; await change(req("active"), req("off")); fakeDb.runTransaction = get0; } assert.ok(store.has("users/fb/shows/bare")); assert.ok(!store.has("users/fb/shows/filled"));
    // Three people linked: fc shared the same night with fb too, so it stays, now as fc's. One fc only has from fa doesn't count as fc's.
    setup(); store.set("friendRequests/fb_fc", { from: "fb", to: "fc", status: "accepted", family: "active" }); put("fc", "own", { date: "2025-05-01", linkId: "Lbare", familySynced: ["fb"] }); put("fc", "Lfilled", copy({ linkId: "Lfilled", familySynced: ["fb"] })); await change(req("active"), req("off"));
    assert.deepStrictEqual({ ...store.get("users/fb/shows/bare") }, { ...bare, addedBy: "fc" }); assert.ok(!store.has("users/fb/shows/filled")); assert.deepStrictEqual(store.get("users/fa/shows/src-bare").familySynced, ["fc"], "so it can come back if fc goes too and fa is linked again");
    // fc only has fa's shows because fb passed them on: they are not fc's, and go.
    setup(); store.set("friendRequests/fb_fc", { from: "fb", to: "fc", status: "accepted", family: "active" }); put("fc", "Lbare", copy({ linkId: "Lbare", addedBy: "fb", familySynced: ["fb"] })); put("fc", "Lfilled", copy({ linkId: "Lfilled", addedBy: "fb", familyOk: true, familySynced: ["fb"] })); await change(req("active"), req("off")); assert.ok(!store.has("users/fb/shows/bare")); assert.strictEqual(store.get("users/fb/shows/filled").addedBy, "fc", "fc said yes to this one: theirs too");
    // A step that fails is tried again; one that keeps failing leaves the rest alone and is finished at night.
    FM.RETRY.ms = 0; { const go = fakeDb.runTransaction, err = console.error; console.error = () => {}; let k = 0; setup(); fakeDb.runTransaction = async fn => { if (++k <= 2) throw new Error("busy"); return go(fn); }; await change(req("active"), req("off")); assert.deepStrictEqual(ids("fb"), kept); assert.ok(!store.has("familyEnds/fa_fb"));
      setup(); for (let i = 0; i < 170; i++) put("fb", "m" + i, copy({ linkId: "Lm" + i })); k = 0; fakeDb.runTransaction = async fn => { if (++k > 1 && k <= 6) throw new Error("busy"); return go(fn); }; await change(req("active"), req("off")); fakeDb.runTransaction = go; console.error = err;
      assert.strictEqual(ids("fb").length, kept.length + 80, "one part failed, the others went"); assert.ok(store.has("familyEnds/fa_fb")); await F.FAM.nightly(); assert.strictEqual(ids("fb").length, kept.length + 80, "not while it may still be running"); store.get("familyEnds/fa_fb").at = 1; await F.FAM.nightly(); assert.deepStrictEqual(ids("fb"), kept); assert.ok(!store.has("familyEnds/fa_fb"));
      store.set("familyEnds/fa_fb", { from: "fa", to: "fb", at: 1 }); put("fb", "bare", copy({ linkId: "Lbare", miles: 12 })); store.set("friendRequests/fa_fb", req("active")); await F.FAM.nightly(); assert.ok(store.has("users/fb/shows/bare"), "linked again: nothing goes"); }
    // 300 at once goes in parts.
    setup(); for (let i = 0; i < 300; i++) put("fb", "m" + i, copy({ linkId: "Lm" + i })); await change(req("active"), req("off")); assert.deepStrictEqual(ids("fb"), kept);

    // Totals for what earlier departures left behind. Reads only.
    setup(); store.set("friendRequests/fa_fb", req("off")); put("fb", "bare2", copy({ linkId: "Lx" })); const all0 = JSON.stringify([...store]); const c1 = await F.FAM.census(); assert.strictEqual(JSON.stringify([...store]), all0, "changes nothing"); store.set("friendRequests/fa_fb", req("active")); const c2 = await F.FAM.census();
    assert.strictEqual(c1.leftBehind - c2.leftBehind, 5, "4 in one log, 1 in the other"); assert.ok(c1.doubles >= 10 && c1.logs === c2.logs + 2);

    // One night never lands twice. Two phones of the same person (older versions) each send a copy.
    const two = async (x = {}, y = {}, link = "La") => { wipe(); store.set("users/fb", { handle: "fb" }); put("fa", "s", { date: "2025-05-01", lineup: ["Gojira"], venue: "TLA", linkId: link }); put("fb", "La", copy({ linkId: "La", ...x })); put("fb", "Lb", copy({ linkId: "Lb", ...y }));
      const w = id => F.onShowWrite({ params: { uid: "fb", showId: id }, data: { before: snap(false), after: snap(true, copy({ linkId: id, ...(id === "La" ? x : y) })) } }); await Promise.all([w("La"), w("Lb")]); return ids("fb"); };
    for (const link of ["La", "Lb", "Lgone"]) { assert.deepStrictEqual(await two({}, {}, link), ["La"], "one stays, whatever happens"); if (link !== "Lgone") assert.strictEqual(store.get("users/fa/shows/s").linkId, "La", "and their show points at it"); }
    assert.deepStrictEqual(await two({ addedAt: 9 }, { addedAt: 5 }), ["Lb"], "the one that was there first stays"); assert.strictEqual(store.get("users/fb/familyLeft/La").twin, true); assert.strictEqual(await F.FAM.restore("fb"), 0, "a double isn't put back");
    // Nothing done with the copy itself, but it's pinned (or has a ticket note, a comment...): that's the one that stays, and the later one goes.
    { wipe(); store.set("users/fb", { handle: "fb" }); store.set("users/fb/private/wear", { pins: ["Lb"] }); put("fa", "s", { date: "2025-05-01", lineup: ["Gojira"], venue: "TLA", linkId: "La" }); put("fb", "Lb", copy({ linkId: "Lb", addedAt: 9 })); await write("users/fb/shows/La", null, copy({ linkId: "La", addedAt: 5 })); assert.deepStrictEqual(ids("fb"), ["Lb"]); assert.strictEqual(store.get("users/fa/shows/s").linkId, "Lb"); }
    // An older phone points its show at the copy that just went: it's put right. A new link that exists is left alone.
    { store.set("users/fa", { handle: "fa" }); const sh = l => ({ date: "2025-05-01", lineup: ["Gojira"], venue: "TLA", linkId: l, familySynced: ["fb"] }); await write("users/fa/shows/s", sh("Lb"), sh("Lgone")); assert.strictEqual(store.get("users/fa/shows/s").linkId, "Lb"); put("fb", "Lnew", copy({ linkId: "Lnew", date: "2025-07-01" })); await write("users/fa/shows/s", sh("Lb"), sh("Lnew")); assert.strictEqual(store.get("users/fa/shows/s").linkId, "Lnew"); }
    // A "Who's in?" for the night is about the night, not about one of the two copies: still one.
    { wipe(); store.set("users/fb", { handle: "fb" }); store.set("plans/fp1", { by: "fb", crew: ["fb"], date: "2025-05-01", lineup: ["Gojira"], venue: "TLA", answers: { fb: "going" } }); put("fa", "s", { date: "2025-05-01", linkId: "La" }); put("fb", "La", copy({ linkId: "La" })); await write("users/fb/shows/Lb", null, copy({ linkId: "Lb" })); assert.strictEqual(ids("fb").length, 1); }
    // Both logged it, and fb's is shared with fc as well: whichever link id wins, all three have the same one.
    for (const [la, lb] of [["Lz", "Lc"], ["Lc", "Lz"]]) { wipe(); for (const u of ["fa", "fb", "fc"]) store.set("users/" + u, { handle: u }); put("fa", "a", { date: "2025-05-01", lineup: ["Gojira"], venue: "TLA", linkId: la, familySynced: ["fb"] }); put("fb", "b", { date: "2025-05-01", lineup: ["Gojira"], venue: "TLA", linkId: lb, familySynced: ["fc"] }); put("fc", lb, copy({ linkId: lb, addedBy: "fb", poster: null }));
      await write("users/fb/shows/" + la, null, copy({ linkId: la })); assert.deepStrictEqual(ids("fb"), ["b"]); const l = store.get("users/fb/shows/b").linkId; assert.deepStrictEqual([store.get("users/fa/shows/a").linkId, store.get("users/fc/shows/" + lb).linkId], [l, l]); }
    // Two family members share the same night at once. Moved to another day meanwhile: not the same night any more.
    { wipe(); store.set("users/fb", { handle: "fb" }); put("fa", "s", { date: "2025-05-01", linkId: "La" }); put("fc", "s", { date: "2025-05-01", linkId: "Lc" }); const x = copy({ linkId: "La" }), y = copy({ linkId: "Lc", addedBy: "fc" }); put("fb", "La", x); put("fb", "Lc", y); await Promise.all([write("users/fb/shows/La", null, x), write("users/fb/shows/Lc", null, y)]); assert.deepStrictEqual(ids("fb"), ["La"]); assert.strictEqual(store.get("users/fc/shows/s").linkId, "La");
      wipe(); store.set("users/fb", { handle: "fb" }); put("fb", "La", copy({ linkId: "La" })); const w = write("users/fb/shows/Lb", null, copy({ linkId: "Lb" })); put("fb", "Lb", copy({ linkId: "Lb", date: "2025-05-03" })); await w; assert.deepStrictEqual(ids("fb"), ["La", "Lb"]); }
    assert.deepStrictEqual(await two({ rating: 4 }, {}, "Lb"), ["La"], "the one you've rated stays"); assert.strictEqual(store.get("users/fa/shows/s").linkId, "La", "and later edits still reach it");
    assert.deepStrictEqual(await two({ rating: 4 }, { notes: "x" }), ["La", "Lb"], "both touched: neither is thrown away");
    assert.deepStrictEqual(await two({}, { lineup: ["Mastodon"] }), ["La", "Lb"], "same room, other bands: another show"); assert.deepStrictEqual(await two({}, { venue: "Met" }), ["La", "Lb"]);
    { wipe(); store.set("users/fb", { handle: "fb" }); for (const l of ["La", "Lb"]) put("fa", "s" + l, { date: "2025-05-01", lineup: ["Gojira"], venue: "TLA", linkId: l }); put("fb", "La", copy({ linkId: "La" })); await write("users/fb/shows/Lb", null, copy({ linkId: "Lb" })); assert.deepStrictEqual(ids("fb"), ["La", "Lb"], "two sets in one day, logged as two shows: both real"); }
    // Both logged it themselves in the same moment: each keeps their own, linked, without the other's copy.
    { wipe(); for (const u of ["fa", "fb"]) store.set("users/" + u, { handle: u }); const own = l => ({ date: "2025-05-01", lineup: ["Gojira"], venue: "The TLA".slice(4), rating: 4, linkId: l }); put("fa", "a1", own("Lz")); put("fb", "b1", own("Lc")); const ca = copy({ linkId: "Lc", addedBy: "fb", poster: null }), cb = copy({ linkId: "Lz" }); put("fa", "Lc", ca); put("fb", "Lz", cb);
      await Promise.all([write("users/fa/shows/Lc", null, ca), write("users/fb/shows/Lz", null, cb)]); assert.deepStrictEqual([ids("fa"), ids("fb")], [["a1"], ["b1"]]); assert.strictEqual(store.get("users/fa/shows/a1").linkId, store.get("users/fb/shows/b1").linkId); assert.strictEqual(store.get("users/fb/shows/b1").rating, 4); }
    // As before: their own show without a link id takes the copy's.
    { wipe(); store.set("users/fb", { handle: "fb" }); put("fb", "mine", { date: "2025-05-01", lineup: ["Gojira"], venue: "Elsewhere", rating: 5 }); await write("users/fb/shows/La", null, copy({ linkId: "La" })); assert.deepStrictEqual(ids("fb"), ["mine"]); assert.strictEqual(store.get("users/fb/shows/mine").linkId, "La"); }
    wipe(); store.delete("users/fa"); store.delete("users/fb"); }

  // Safety: whole-address origin checks, one-step unsubscribe, clean titles, foldable calendar lines, full account deletion.
  { const okO = o => F.ORIGINS.some(r => r.test(o));
    for (const o of ["https://thepitlog.com", "https://www.thepitlog.com", "http://localhost:5000", "https://pr777x.github.io"]) assert.ok(okO(o), "allowed: " + o);
    for (const o of ["https://evilthepitlog.com", "https://thepitlog.com.evil.com", "https://localhost.evil.com", "http://thepitlog.com"]) assert.ok(!okO(o), "refused: " + o);
    const un = emails.filter(e => e.headers && e.headers["List-Unsubscribe"]); assert.ok(un.length, "emails carry an unsubscribe header");
    for (const e of un) { assert.match(e.headers["List-Unsubscribe"], /^<https:\/\/us-central1-pit-log\.cloudfunctions\.net\/unsubscribe\?u=[^&]+&t=[^&]+&k=\w+>$/); assert.strictEqual(e.headers["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click"); }
    let pg = ""; const r1 = { status: () => ({ send: x => { pg = x; } }) };
    await F.unsubscribe({ query: { u: "a/b/c", t: "x" } }, r1); assert.match(pg, /isn't complete/); await F.unsubscribe({ query: { u: ["a"], t: "x" } }, r1); assert.match(pg, /isn't complete/);
    assert.ok(L.layout(L.welcomeEmail({ name: "D'Arcy", handle: "d" })).includes("Welcome to the pit, D&#39;Arcy"), "an apostrophe in a name shows as an apostrophe");
    assert.ok(!L.layout(L.verifyEmail({ name: "<b>x", link: "https://x" })).includes("<b>x"), "names are still escaped");
    const long = "SUMMARY:" + "Mötley 🤘 ".repeat(20), f = F.icsFold(long); for (const l of f.split("\r\n")) assert.ok(Buffer.byteLength(l) <= 75, "folded to 75 bytes"); assert.strictEqual(f.replace(/\r\n /g, ""), long, "unfolds to the same text");
    const PVc = require("./privacy"); assert.strictEqual(PVc.crewCopy({ date: "2020-01-01", lineup: ["A"], setlistUrl: "javascript:alert(1)" }, {}, false, "2026-01-01").setlistUrl, ""); assert.strictEqual(PVc.crewCopy({ date: "2020-01-01", lineup: ["A"], setlistUrl: "https://www.setlist.fm/x" }, {}, false, "2026-01-01").setlistUrl, "https://www.setlist.fm/x");
    store.set("users/gone1", { handle: "gone1", name: "G" }); store.set("mbLinks/gone1", { mbUser: "z" }); store.set("plans/pg1", { by: "gone1", crew: ["gone1", "stay"], answers: {} }); store.set("plans/pg2", { by: "stay", crew: ["stay", "gone1"], answers: { gone1: "going", stay: "going" } }); store.set("tourRequests/bandx", { band: "X", uids: ["gone1", "stay"] });
    const n0 = emails.length; await F.deleteAccount("gone1");
    const call = emails.slice(n0).find(e => /merchbabes\.com\/api\/pitlog\/sync/.test(e.url)); assert.ok(call && call.op === "unlink" && call.pitlog_uid === "gone1", "MerchBabes is told");
    assert.ok(!store.has("plans/pg1") && !store.has("mbLinks/gone1") && !store.has("users/gone1")); assert.deepStrictEqual(store.get("plans/pg2").crew, ["stay"]); assert.deepStrictEqual(store.get("plans/pg2").answers, { stay: "going" }); assert.deepStrictEqual(store.get("tourRequests/bandx").uids, ["stay"]); }
  console.log("All email function tests passed.");
})().catch(e => { console.error(e); process.exit(1); });
