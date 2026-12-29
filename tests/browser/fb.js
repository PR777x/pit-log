// Minimal in-memory stand-in for the Firebase SDK, enough to render the app in tests.
const S = window.__STORE || (window.__STORE = {}); const L = window.__L || (window.__L = new Set());
// The server keeps trimmed copies for the crew (crewShows, famShows) and small profile cards; here they're just the originals.
const al = p => { if (typeof p !== "string") return p; const m = /^users\/([^/]+)\/(?:crewShows|famShows)(\/.*)?$/.exec(p); if (m) return `users/${m[1]}/shows${m[2] || ""}`; if (/^profiles(\/|$)/.test(p)) return p.replace(/^profiles/, "users"); return p.replace(/\/meta\/crewIndex$/, "/meta/showIndex"); };
// A crew mate's card (meta/crewCard) is made from their record by the server's own code (run.js passes it in), always up to date. __NOCARD = true: the server hasn't made any yet.
const at = p => { const m = S[p] === undefined && !window.__NOCARD && window.__crewCard && /^users\/([^/]+)\/meta\/crewCard$/.exec(p); return m && S["users/" + m[1]] ? window.__crewCard(S["users/" + m[1]]) : S[p]; };
const clone = x => x === undefined ? undefined : JSON.parse(JSON.stringify(x));
const fire = () => setTimeout(() => L.forEach(f => f()), 0); window.__fireAll = fire;
export const initializeApp = () => ({});
const user = { uid: "me", email: "me@test.com", emailVerified: true, displayName: "Pat", providerData: [{ providerId: "password" }], getIdToken: async () => "tok" };
export const getAuth = () => ({ currentUser: user }); export class GoogleAuthProvider {}
// Signed in from the start, unless a test sets __SIGNED_OUT first; then __signIn() finishes a sign-in.
export const onAuthStateChanged = (a, cb) => { window.__signIn = () => cb(user); setTimeout(() => cb(window.__SIGNED_OUT ? null : user), 0); };
export const signInWithPopup = async () => {}, signInWithRedirect = async () => {}, getRedirectResult = async () => null, signOut = async () => {}, createUserWithEmailAndPassword = async () => {}, signInWithEmailAndPassword = async () => {}, sendPasswordResetEmail = async () => {}, updateProfile = async () => {}, applyActionCode = async () => {};
export const initializeFirestore = () => ({}), persistentLocalCache = () => ({}), persistentMultipleTabManager = () => ({}), persistentSingleTabManager = () => ({}), memoryLocalCache = () => ({});
export const doc = (a, ...p) => { // doc(db, ...path), doc(collectionRef, id), or doc(collectionRef) for a new id
  if (a && a.coll) { const id = p.length ? p.join("/") : "auto" + Math.random().toString(36).slice(2, 10); return { path: a.coll + "/" + id, id: id.split("/").pop() }; }
  return { path: al(p.join("/")), raw: p.join("/"), id: p[p.length - 1] }; };
export const collection = (_, ...p) => ({ coll: al(p.join("/")) });
export const where = (f, op, v) => ({ f, op, v }), orderBy = () => null, limit = () => null;
export const query = (c, ...w) => ({ coll: c.coll, w: w.filter(Boolean) });
const snap = (path) => ({ metadata: { fromCache: false, hasPendingWrites: !!(S[path] && S[path].__saving) }, id: path.split("/").pop(), exists: () => at(path) !== undefined, data: () => clone(at(path)), ref: { path } });
const getv = (o, f) => f.split(".").reduce((a, k) => a && a[k], o);
// The search fields the server writes on a card (functions/privacy.js). A qName in the sample data stands for a card an older server wrote.
const nk = n => String(n || "").normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim().replace(/[ .]+$/, ""), out = n => { const w = String(n || "").trim().split(/\s+/); return w.length > 1 ? w[0] + " " + w[w.length - 1][0] : w[0]; };
const sha = async t => { try { return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map(b => b.toString(16).padStart(2, "0")).join(""); } catch (_) { return "hash of " + t; } };
const FULL = {}; const cards = async () => { for (const [k, u] of Object.entries(S)) if (/^users\/[^/]+$/.test(k) && u && nk(u.name).includes(" ") && !u.qName && !FULL[nk(u.name)]) FULL[nk(u.name)] = await sha(nk(u.name)); };
const cardv = (o, f) => f === "qHandle" ? o.handle : f === "qName" ? o.qName || (o.tagShow === "handle" ? "" : nk(out(o.name))) : f === "qFull" ? (o.qName || o.tagShow === "handle" ? undefined : FULL[nk(o.name)]) : undefined;
const qdocs = q => Object.keys(S).filter(k => k.startsWith(q.coll + "/") && k.split("/").length === q.coll.split("/").length + 1)
  .filter(k => (q.w || []).every(w => { const v = /^q[A-Z]/.test(w.f) ? cardv(S[k], w.f) : getv(S[k], w.f); return w.op === "==" ? v === w.v : w.op === "array-contains" ? (v || []).includes(w.v) : w.op === "in" ? w.v.includes(v) : w.op === ">=" ? v >= w.v : w.op === "<=" ? v <= w.v : true; })).map(snap);
const deny = p => { if (window.__REFUSE && window.__REFUSE.test(p)) throw Object.assign(new Error("Missing or insufficient permissions."), { code: "permission-denied" }); };
const held = p => !!(window.__WAIT && window.__WAIT.test(p));
// __ON: how many listeners each path has right now. __READ: every path that was asked for.
const ON = window.__ON || (window.__ON = {}), READ = window.__READ || (window.__READ = new Set());
export const getDoc = async r => { READ.add(r.raw || r.path); deny(r.path); while (held(r.path)) await new Promise(f => setTimeout(f, 100)); return snap(r.path); };
// __CACHED: paths this phone has its own copy of, from before (none unless a test says so).
export const getDocFromCache = async r => { if (!(window.__CACHED && window.__CACHED.test(r.path)) || S[r.path] === undefined) throw Object.assign(new Error("not on this phone"), { code: "unavailable" }); return snap(r.path); };
export const getDocs = async q => { if ((q.w || []).some(w => w.f === "qFull")) await cards(); const docs = qdocs(q.coll ? q : { coll: q.coll }); return { docs, empty: !docs.length, size: docs.length, forEach: f => docs.forEach(f) }; };
// Like the real one: only calls back when what it watches changed.
export const onSnapshot = (r, a1, a2, a3) => { const cb = typeof a1 === "function" ? a1 : a2; let last; const all = typeof a1 === "object" && !!a1.includeMetadataChanges, off = () => !!window.__OFFLINE; // __OFFLINE = true: what's listened to comes from the phone's own copy, and only listeners that ask hear of that change
  const refused = r.path && window.__REFUSE && window.__REFUSE.test(r.path); if (refused) { const er = typeof a1 === "function" ? a2 : a3; setTimeout(() => er && er({ code: "permission-denied" }), 0); return () => {}; } // __REFUSE: paths an older set of rules says no to. __WAIT: paths whose answer hasn't come in yet
  const run = () => { if (r.path && held(r.path)) return; try { if (r.path) { const s = snap(r.path), k = JSON.stringify(s.data() ?? null) + (all ? off() : ""); if (k === last) return; last = k; cb({ ...s, metadata: { fromCache: off(), hasPendingWrites: false } }); } else { const docs = qdocs(r), k = JSON.stringify(docs.map(d => [d.id, d.data()])) + (all ? off() : ""); if (k === last) return; last = k; cb({ docs, empty: !docs.length, size: docs.length, forEach: f => docs.forEach(f), metadata: { fromCache: off(), hasPendingWrites: false }, docChanges: () => [] }); } } catch (e) { console.error(e); } }; L.add(run); setTimeout(run, 0); const k = r.raw || r.path; if (k) { READ.add(k); ON[k] = (ON[k] || 0) + 1; } return () => { if (L.delete(run) && k) ON[k]--; }; };
const SENT = "__s"; export const serverTimestamp = () => ({ [SENT]: "ts" }), arrayUnion = (...a) => ({ [SENT]: "au", a }), arrayRemove = (...a) => ({ [SENT]: "ar", a });
const apply = (cur, v, dots) => { const o = cur ? clone(cur) : {}; for (const [k, x] of Object.entries(v)) { if (dots && k.includes(".")) { const [a, ...b] = k.split("."); o[a] = apply(o[a] || {}, { [b.join(".")]: x }, true); continue; } if (x && x[SENT] === "ts") o[k] = { seconds: Date.now() / 1000 }; else if (x && x[SENT] === "ar") o[k] = (o[k] || []).filter(y => !x.a.includes(y)); else if (x && x[SENT] === "au") o[k] = [...new Set([...(o[k] || []), ...x.a])]; else o[k] = clone(x); } return o; };
// __refuse: paths the rules would turn down.
export const setDoc = async (r, v, o) => { if (window.__refuse && window.__refuse.test(r.path)) throw Object.assign(new Error("Missing or insufficient permissions."), { code: "permission-denied" }); S[r.path] = apply(o && o.merge ? S[r.path] : null, v); fire(); };
// A test can make an upload (__upload) or a save (__hold) take a while: a promise to wait for. __confirm: like the real one, the phone
// sees its own change at once and the save itself comes back that many ms later.
export const updateDoc = async (r, v) => { await window.__hold; if (S[r.path] === undefined) throw Object.assign(new Error("not-found"), { code: "not-found" }); S[r.path] = apply(S[r.path], v, true); fire(); if (window.__confirm) await new Promise(f => setTimeout(f, window.__confirm)); };
export const deleteDoc = async r => { delete S[r.path]; fire(); };
export const addDoc = async (c, v) => { const id = "id" + Math.random().toString(36).slice(2, 8); S[c.coll + "/" + id] = apply(null, v); fire(); return { id }; };
export const writeBatch = () => { const ops = []; return { set: (r, v, o) => ops.push(() => setDoc(r, v, o)), update: (r, v) => ops.push(() => updateDoc(r, v)), delete: r => ops.push(() => deleteDoc(r)), commit: async () => { for (const f of ops) await f(); } }; };
export const runTransaction = async (_, fn) => { const run = async () => { const w = [], seen = new Map(), r = await fn({ get: async x => { seen.set(x.path, JSON.stringify(S[x.path])); return snap(x.path); }, update: (x, v) => w.push(() => updateDoc(x, v)), set: (x, v) => w.push(() => setDoc(x, v)), delete: x => w.push(() => deleteDoc(x)) });
  if (window.__meanwhile) { const f = window.__meanwhile; window.__meanwhile = null; await f(S); } // another phone gets in between
  if ([...seen].some(([k, v]) => JSON.stringify(S[k]) !== v)) return run(); // like the real one: something it read has changed, so it starts over
  for (const f of w) await f(); return r; }; return run(); };
export const getStorage = () => ({}), ref = (_, p) => ({ p }), uploadBytes = async () => { await window.__upload; return {}; }, uploadBytesResumable = () => ({ on: (e, a, b, c) => setTimeout(c, 0), snapshot: {} }), getDownloadURL = async r => "http://img.test/" + r.p, deleteObject = async r => { (window.__deleted = window.__deleted || []).push(r.p); };
export const getMessaging = () => ({}), getToken = async () => "t", deleteToken = async () => {};
export const initializeAppCheck = () => ({}); export class ReCaptchaV3Provider {}
