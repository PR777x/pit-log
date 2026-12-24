// Runs against the live database with throwaway accounts (ids start with zztest_), waits for the deployed functions to do
// their part, checks the result, and deletes everything. Prints pass/fail lines only.
const path = require("path"), F = require(path.join(__dirname, "../../functions/index.js"));
const { getFirestore, FieldValue } = require("module").createRequire(path.join(__dirname, "../../functions/index.js"))("firebase-admin/firestore");
const db = getFirestore("pit-log"), T = Date.now().toString(36), A = "zztest_a_" + T, B = "zztest_b_" + T, C = "zztest_c_" + T, L = require(path.join(__dirname, "../../functions/lib.js"));
const wait = ms => new Promise(r => setTimeout(r, ms)), get = async p => { const d = await db.doc(p).get(); return d.exists ? d.data() : null; };
let bad = 0; const until = async (label, fn, secs = 40) => { for (let i = 0; i < secs * 2; i++) { try { if (await fn()) { console.log("RESULT ok   " + label); return true; } } catch (_) {} await wait(500); } bad++; console.log("RESULT FAIL " + label); return false; };
(async () => {
  const up = L.addDays(L.todayET(), 200), night = { date: up, lineup: ["Zz Test Band " + T], venue: "Zz Test Hall", city: "Nowhere, PA", tour: "", photos: [], merch: [], wentWith: [], rating: 0 };
  try {
    for (const [u, h] of [[A, "a"], [B, "b"], [C, "c"]]) await db.doc("users/" + u).set({ name: "Test " + h, handle: "zztest" + h + T.slice(-5), settings: { searchable: "private", emailDigest: "off" }, nudges: { d2: -1, d7: -1 } });
    for (const u of [B, C]) await db.doc(`friendRequests/${A}_${u}`).set({ from: A, to: u, status: "accepted" });
    await until("profile card made, not searchable", async () => { const c = await get("profiles/" + A); return c && !c.qHandle; });
    await db.doc(`users/${A}/shows/s`).set({ ...night, notes: "n" }); await db.doc(`users/${B}/shows/s`).set(night);
    await until("crew copy and index made from a new show", async () => (await get(`users/${A}/crewShows/s`)) && ((await get(`users/${A}/meta/crewIndex`)) || {}).s.s && (await get(`users/${A}/famShows/s`)));
    await db.doc("users/" + A).update({ "settings.notes": "private" });
    await until("a privacy change rewrites the crew copy", async () => { const c = await get(`users/${A}/crewShows/s`); return c && !c.notes; });
    await db.collection(`showComments/${A}__s/c`).add({ uid: B, name: "b", handle: "b", text: "one", at: FieldValue.serverTimestamp() }); await db.collection(`showComments/${A}__s/c`).add({ uid: C, name: "c", handle: "c", text: "two", at: FieldValue.serverTimestamp() });
    await until("reply alert reaches the other commenter", async () => { const r = (await get(`users/${B}/activity/rep_${A}__s`)) || (await get(`users/${C}/activity/rep_${A}__s`)); return r && r.type === "reply"; });
    await db.doc(`users/${A}/shows/s`).update({ extra: { n: 1, note: "t", at: Date.now(), to: [] } });
    await until("extra ticket announced to crew", async () => (await get(`users/${B}/activity/extra_${A}_s`)) && (await get(`users/${A}/crewShows/s`)).extra.n === 1);
    await db.doc(`ticketAsks/${A}__s/u/${B}`).set({ uid: B, name: "b", handle: "b", at: FieldValue.serverTimestamp() });
    await until("owner hears who wants it", async () => get(`users/${A}/activity/extraask_s_${B}`));
    await db.doc(`users/${A}/shows/s`).update({ extra: { n: 0, note: "t", at: Date.now(), to: [B] } }); await until("the person who gets it is told", async () => get(`users/${B}/activity/extrayes_${A}_s`));
    const a = await F.N.chatOpen(A, { show: "s" }), b = await F.N.chatOpen(B, { show: "s" }); console.log(`RESULT ${a.id && a.id === b.id ? "ok  " : "FAIL"} both land in one chat`); if (a.id !== b.id) bad++;
    await db.collection(`chats/${a.id}/m`).add({ uid: A, name: "a", handle: "a", text: "hello", at: FieldValue.serverTimestamp() });
    await until("chat message reaches the other person", async () => { const x = await get(`users/${B}/activity/chat_${a.id}`); return x && x.text === "hello" && ((await get("chats/" + a.id)).last || {}).text === "hello"; });
    await db.doc(`users/${A}/shows/s`).update({ cancelled: { status: "cancelled", at: Date.now(), src: "me" } });
    await until("crew with the same night hear it's cancelled", async () => get(`users/${B}/activity/cancelsaid_s`));
    await db.doc(`users/${A}/shows/s`).delete(); await until("deleting a show removes every copy", async () => !(await get(`users/${A}/crewShows/s`)) && !(await get(`users/${A}/famShows/s`)) && !(await get(`users/${A}/meta/crewIndex`)).s.s);
    const f = await F.N.lastNight(A, "2000-01-01"); console.log("RESULT ok   morning-after query runs (" + f.length + ")");
    const y = await F.N.runDayAfter(new Date(), { hourly: true }).then(() => 1, e => e.message); console.log(`RESULT ${y === 1 ? "ok  " : "FAIL"} morning-after job runs`); if (y !== 1) bad++;
  } catch (e) { bad++; console.log("RESULT FAIL " + e.message); }
  for (const u of [A, B, C]) await F.deleteAccount(u).catch(e => console.log("cleanup", e.message)); await wait(6000);
  for (const u of [A, B, C]) for (const c of ["crewShows", "famShows", "activity", "meta", "inbox", "crewTags", "blocks"]) for (const d of (await db.collection(`users/${u}/${c}`).get()).docs) await d.ref.delete();
  for (const u of [A, B, C]) { await db.doc("profiles/" + u).delete(); await db.doc("mail/" + u).delete(); }
  let left = 0; for (const u of [A, B, C]) if ((await db.doc("users/" + u).get()).exists) left++; left += (await db.collection("chats").where("date", "==", up).get()).docs.filter(d => (d.data().venue || "") === "Zz Test Hall").length;
  console.log(`RESULT ${left ? "FAIL" : "ok  "} test accounts and chat deleted`);
  // How many real shows Ticketmaster lists as off (totals only).
  const today = L.todayET(); let off = 0; for (const s of ["cancelled", "postponed"]) { const q = (await db.collection("catalog").where("status", "==", s).get()).docs.filter(d => d.data().date >= today).length; off += q; console.log(`RESULT listings ${s}: ${q}`); }
  const st = new Map(); for (const d of (await db.collection("catalog").select("status").get()).docs) st.set(d.data().status, (st.get(d.data().status) || 0) + 1); console.log("RESULT catalog statuses: " + JSON.stringify([...st]));
  const mk = await get("catalogMeta/cancelled"); console.log(`RESULT cancelled job last ran: ${mk ? new Date(mk.at).toISOString() + ", " + Object.keys(mk.ids).length + " listings tracked" : "not yet"}`);
  let marked = 0; for (const u of (await db.collection("users").get()).docs) for (const d of (await u.ref.collection("shows").where("date", ">=", today).get()).docs) if (d.data().cancelled) marked++; console.log("RESULT real shows marked off: " + marked);
  console.log("RESULT cancelled dry run: " + JSON.stringify(await F.N.runCancelled(undefined, { dry: true })));
  // New tour date alerts: how much the daytime check covers, and Ticketmaster calls so far today.
  const cl = await get("catalogMeta/calls"), mo = await get("catalogMeta/months"), al = (await db.collection("mail").get()).docs.filter(d => d.data().dates).length; console.log(`RESULT tour dates: ${(await F.dateStates()).length} states checked through the day, ${cl && cl.day === today ? cl.n : 0} Ticketmaster calls counted today, ${Object.values((mo || {}).runs || {}).filter(x => x === today).length} states loaded today, ${al} people being watched for`);
  if (bad) process.exit(1);
})();
