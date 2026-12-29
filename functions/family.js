// Crew Family: what happens to the shows two people put in each other's logs.
//  - over(a, b): the link between them ended. Shows the other one added that the owner never said yes to go out of their log.
//  - duplicate(uid, showId, show): a copy that just arrived is a night this person already has. One stays.
const L = require("./lib");

/* A copy the owner never answered and never did anything with. Goes by what may be there without their doing: what came with the
   copy, what syncing keeps in step and what gets filled in by itself (setlists, tour names, poster offers). Anything else with
   something in it (a rating, notes, photos, tags, tickets, a field a later version adds) is theirs, so the show stays.
   The app counts the same way before you leave (familyUntouched in src/00-core.js; a test keeps the two lists the same). */
const NOT_THEIRS = ["id", "date", "endDate", "lineup", "venue", "city", "tour", "tourAuto", "unsure", "coHead", "linkId", "syncedAt", "poster", "posterOffers", "addedAt", "addedBy", "familySynced", "miles", "songs", "setlistUrl", "setlistAuto", "cancelled"];
const blank = v => v == null || v === "" || v === 0 || v === false || (typeof v === "object" && !Object.keys(v).length);
const untouched = (s, uid) => !s.familyOk && Object.entries(s).every(([k, v]) => blank(v) || (NOT_THEIRS.includes(k)
  && !(k === "poster" && String(v.path || "").startsWith(`users/${uid}/`)) && !(k === "cancelled" && v.src === "me")));

const plain = x => String(x || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const bill = s => [...new Set(L.lineup(s).map(plain))].sort().join("|");
// The very same night, not just one that looks like it: same date, same place, same bands.
const sameNight = (a, b) => !!a.date && a.date === b.date && plain(a.venue) === plain(b.venue) && !!bill(a) && bill(a) === bill(b);
const KEEP_DAYS = 30, CHUNK = 80, RETRY = { ms: 800 };

module.exports = (db, FieldValue, logger) => {
  const show = (uid, id) => db.doc(`users/${uid}/shows/${id}`), requests = (a, b) => [db.doc(`friendRequests/${a}_${b}`), db.doc(`friendRequests/${b}_${a}`)];
  const linked = d => d.exists !== false && d.data().status === "accepted" && d.data().family === "active";
  const read = async path => { const d = await db.doc(path).get(); return d.exists ? d.data() : null; };
  const wait = ms => new Promise(f => setTimeout(f, ms));

  // What the owner of a log keeps elsewhere that leans on a show: pinned, in their Top 5, a ticket note, a comment or a like of theirs on it,
  // or (plans) a "Who's in?" for that night they're going to. docs: shows in their log. Answers with the ids to leave alone.
  async function leaned(uid, docs, plans = true){
    if (!docs.length) return new Set();
    const picked = JSON.stringify([await read(`users/${uid}/private/wear`), await read(`users/${uid}/lists/top5`)]);
    const notes = new Set((await db.collection(`users/${uid}/private`).get()).docs.filter(d => d.id.startsWith("tix_") && Object.values(d.data()).some(v => !blank(v))).map(d => d.id.slice(4)));
    const going = !plans ? [] : (await db.collection("plans").where("crew", "array-contains", uid).get()).docs.map(d => d.data()).filter(p => p.by === uid || ["going", "maybe"].includes((p.answers || {})[uid]));
    const said = await Promise.all(docs.map(async d => (await db.doc(`showLikes/${uid}__${d.id}/u/${uid}`).get()).exists || (await db.collection(`showComments/${uid}__${d.id}/c`).where("uid", "==", uid).limit(1).get()).docs.length > 0));
    return new Set(docs.filter((d, i) => said[i] || notes.has(d.id) || picked.includes(JSON.stringify(d.id)) || going.some(p => L.sameShow(p, d.data()))).map(d => d.id));
  }
  // Someone's own shows that were shared with uid, by link id.
  async function shared(who, uid){
    const m = new Map(); for (const d of (await db.collection(`users/${who}/shows`).where("familySynced", "array-contains", uid).get()).docs) { const l = d.data().linkId; if (l) (m.get(l) || m.set(l, []).get(l)).push(d); } return m;
  }
  // Shows of `other`'s in this log that can go: never answered, nothing done with them, and nothing of the owner's leans on them.
  async function leftovers(uid, other, theirs){
    const all = (await db.collection(`users/${uid}/shows`).where("addedBy", "==", other).get()).docs.filter(d => untouched(d.data(), uid)); if (!all.length) return [];
    const src = theirs || await shared(other, uid), me = (await read(`users/${uid}`)) || {}, yes = new Set([...(me.tagYes || []), ...(me.mediaYes || [])]);
    const free = all.filter(d => { const from = src.get(d.data().linkId) || [], mi = d.data().miles;
      return !from.some(x => yes.has(`${other}|${x.id}`)) // they said yes to a tag or photo on it
        && !(mi != null && from.length && from.every(x => x.data().miles !== mi)); }); // miles they typed over the ones that came along
    const lean = await leaned(uid, free); return free.filter(d => !lean.has(d.id));
  }
  // Again when the database is busy; a fifth failure is the caller's.
  async function again(f){ for (let i = 1; ; i++) { try { return await f(); } catch (e) { if (i >= 5) throw e; await wait(RETRY.ms * i * (0.5 + Math.random())); } } } // not both in step
  /* Takes them out. Everything is read again in the same step that deletes: a "Yes" from their phone a moment ago counts, and so does
     linking up again. What goes is kept for 30 days in users/{uid}/familyLeft (server only), and the other person's own show forgets
     it was shared, so linking up again brings it back. A show that someone else they're still linked with shared too stays, as that
     person's. Never touches files, or a show the owner logged themselves. */
  async function clear(uid, other){
    const theirs = await shared(other, uid), go = await leftovers(uid, other, theirs); if (!go.length) return 0;
    const still = new Map(); // link id → another family member who has shared that night with them
    for (const side of ["from", "to"]) for (const r of (await db.collection("friendRequests").where(side, "==", uid).where("family", "==", "active").get()).docs) { const who = r.data()[side === "from" ? "to" : "from"]; if (!linked(r) || who === other) continue;
      for (const [l, ds] of await shared(who, uid)) if (ds.some(d => !d.data().addedBy || d.data().addedBy === who || d.data().familyOk)) still.set(l, who); } // logged it, or said yes to it: not just passed on
    let gone = 0, bad = null;
    for (let i = 0; i < go.length; i += CHUNK) {
      const part = go.slice(i, i + CHUNK), src = [...new Set(part.flatMap(d => (theirs.get(d.data().linkId) || []).map(x => x.id)))];
      try { const n = await again(() => db.runTransaction(async t => {
        const get = refs => Promise.all(refs.map(r => t.get(r)));
        const [links, mine, own] = [await get(requests(uid, other)), await get(part.map(d => show(uid, d.id))), await get(src.map(id => show(other, id)))];
        if (links.some(linked)) return -1; // linked up again meanwhile
        const out = mine.filter(d => d.exists && d.data().addedBy === other && untouched(d.data(), uid)), ids = new Set(); let k = 0;
        for (const d of out) { const l = d.data().linkId; ids.add(l); if (still.has(l)) { t.update(show(uid, d.id), { addedBy: still.get(l) }); continue; }
          k++; t.set(db.doc(`users/${uid}/familyLeft/${d.id}`), { at: Date.now(), from: other, show: d.data() }); t.delete(show(uid, d.id)); t.delete(db.doc(`publicShows/${uid}_${d.id}`)); }
        for (const d of own) if (d.exists && ids.has(d.data().linkId)) t.update(show(other, d.id), { familySynced: FieldValue.arrayRemove(uid) });
        return k;
      })); if (n < 0) return gone; gone += n; } catch (e) { bad = e; } // the other batches still go
    }
    if (bad) throw bad; return gone;
  }
  // The link is off for both, so both logs are looked at. One that fails doesn't stop the other, and stays on a list for the night job.
  async function over(a, b){
    if ((await Promise.all(requests(a, b).map(r => r.get()))).some(linked)) return [0, 0];
    const todo = db.doc(`familyEnds/${a}_${b}`); await todo.set({ from: a, to: b, at: Date.now() });
    const out = []; for (const [uid, other] of [[a, b], [b, a]]) { try { out.push(await clear(uid, other)); } catch (e) { logger.error("crew family ended", e); out.push(-1); } }
    if (!out.includes(-1)) await todo.delete();
    if (out.some(Boolean)) logger.info(`crew family ended: ${out.join(" and ")} unanswered shows taken out`);
    return out;
  }
  // The night job: what a failure left, and what's been kept long enough.
  async function nightly(){
    for (const d of (await db.collection("familyEnds").get()).docs) { const x = d.data(); if (x.at > Date.now() - 6e5) continue; try { if (!(await over(x.from, x.to)).includes(-1)) await d.ref.delete(); } catch (e) { logger.error("crew family, night job", e); } }
    return purge();
  }

  /* One of two copies goes, and the shows it came from point at the one that stays, all in one step and only if it's still true at that
     moment: both there, still the same night, and nothing done with the one that goes. It's kept for 30 days like the rest. */
  const drop = (uid, goId, stayId, { to, link = [], same = sameNight } = {}) => again(() => db.runTransaction(async t => {
    const [g, s] = [await t.get(show(uid, goId)), await t.get(show(uid, stayId))], src = await Promise.all([...new Map(link.map(r => [r.path, r])).values()].map(r => t.get(r)));
    if (!g.exists || !s.exists || !untouched(g.data(), uid) || !same(g.data(), s.data())) return false;
    const id = to ? to(g.data().linkId, s.data().linkId) : "";
    t.set(db.doc(`users/${uid}/familyLeft/${goId}`), { at: Date.now(), from: g.data().addedBy || "", show: g.data(), twin: true }); t.delete(show(uid, goId));
    if (id) { if (s.data().linkId !== id) t.update(show(uid, stayId), { linkId: id }); for (const d of src) if (d.exists && d.data().linkId !== id && [g.data().linkId, s.data().linkId].includes(d.data().linkId)) t.update(d.ref, { linkId: id }); }
    return true; }));
  /* 1. A Crew Family member's app added a show this person already logged themselves (it can't always see that one, e.g. upcoming
        shows kept private): keep their own, link the two, and drop the copy.
     2. The same night arrived twice under two link ids: from two phones open at once (versions before 184), because both people
        logged it in the same moment, or from two family members at once. A short wait lets the phones finish, then one stays. Two real
        shows on one day (each with its own show in the other person's log) are left alone. */
  async function duplicate(uid, showId, copy, { settle = 2500 } = {}){
    const day = async () => (await db.collection(`users/${uid}/shows`).where("date", "==", copy.date || "").get()).docs;
    const others = (await day()).filter(d => d.id !== showId), own = others.find(d => L.sameShow(copy, d.data()) && (!d.data().linkId || d.data().linkId === copy.linkId));
    if (own) return drop(uid, showId, own.id, { same: L.sameShow, to: (g, s) => s || g });
    if (!copy.linkId || !others.some(d => sameNight(copy, d.data()))) return false;
    await wait(settle);
    const all = await day(), now = all.find(d => d.id === showId); if (!now) return true;
    const src = (await db.collection(`users/${copy.addedBy}/shows`).where("date", "==", copy.date).get()).docs, from = id => src.filter(d => d.data().linkId === id && d.data().addedBy !== uid);
    for (const d of all) { const x = d.data(); if (d.id === showId || !sameNight(now.data(), x)) continue;
      const mine = from(now.data().linkId), other = from(x.linkId); if (mine.length && other.some(o => !mine.some(m => m.id === o.id))) continue; // two shows of theirs: both real
      const link = [...mine, ...other].map(o => o.ref);
      if (x.addedBy && x.addedBy !== copy.addedBy && x.addedBy !== uid) link.push(...(await db.collection(`users/${x.addedBy}/shows`).where("linkId", "==", x.linkId || "").get()).docs.map(o => o.ref));
      // Whoever else has either of them (shared on to a third person) moves to the same link id, so nobody is cut loose.
      const has = new Map(); for (const o of [d, ...mine, ...other]) for (const who of (o.data().familySynced || []).slice(0, 10)) if (who !== uid) for (const l of [now.data().linkId, x.linkId]) if (l) has.set(who + "|" + l, [who, l]);
      for (const [who, l] of has.values()) link.push(...(await db.collection(`users/${who}/shows`).where("linkId", "==", l).limit(5).get()).docs.map(o => o.ref));
      if (!x.addedBy || x.addedBy === uid) { // their own: it stays, and both sides agree on one link id whichever copy is looked at first
        if (await drop(uid, showId, d.id, { link, to: (g, s) => [g, s].filter(Boolean).sort()[0] })) return true; continue; }
      // Two copies: the one they've done something with stays, then the one that was there first.
      const used = await leaned(uid, [now, d], false), rank = c => [untouched(c.data(), uid) && !used.has(c.id) ? 1 : 0, Number(c.data().addedAt) || 0, c.id], [a, b] = [rank(now), rank(d)];
      if (!a[0] && !b[0]) continue; // both used: neither is thrown away
      const stay = (a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : 1)) < 0;
      if (await drop(uid, stay ? d.id : showId, stay ? showId : d.id, { link, to: (g, s) => s }) && !stay) return true; }
    return false;
  }
  // An older phone can still point a show at the copy that just went. When a show's link id changes, it goes back if nobody has the new one.
  async function heal(uid, showId, before, after){
    if (!before || !after || !before.linkId || !after.linkId || before.linkId === after.linkId) return false;
    const has = async (who, l) => (await db.collection(`users/${who}/shows`).where("linkId", "==", l).limit(1).get()).docs.length > 0, all = new Set(after.familySynced || []);
    for (const side of ["from", "to"]) for (const r of (await db.collection("friendRequests").where(side, "==", uid).where("family", "==", "active").get()).docs) all.add(r.data()[side === "from" ? "to" : "from"]);
    for (const who of all) if (await has(who, after.linkId)) return false;
    for (const who of all) if (await has(who, before.linkId)) return again(() => db.runTransaction(async t => { const d = await t.get(show(uid, showId)); if (!d.exists || d.data().linkId !== after.linkId) return false; t.update(show(uid, showId), { linkId: before.linkId }); return true; }));
    return false;
  }

  // Puts back what leaving took out (support, or undoing the release): only what isn't there now, exactly as it was.
  async function restore(uid, other){
    let n = 0; for (const d of (await db.collection(`users/${uid}/familyLeft`).get()).docs) { const x = d.data(); if (!x.show || x.twin || (other && x.from !== other)) continue;
      if (!(await show(uid, d.id).get()).exists) { await show(uid, d.id).set(x.show); n++; } await d.ref.delete(); }
    return n;
  }
  async function purge(now = Date.now()){
    let n = 0; for (const d of (await db.collectionGroup("familyLeft").get()).docs) if (!(d.data().at > now - KEEP_DAYS * 864e5)) { await d.ref.delete(); n++; } return n;
  }
  // Totals only: what past departures left behind (untouched, unanswered, no link any more), and nights that are in a log twice.
  async function census(){
    const users = (await db.collection("users").get()).docs, there = new Set(users.map(u => u.id)), out = { people: users.length, copies: 0, leftBehind: 0, logs: 0, fromDeleted: 0, keptAnyway: 0, doubles: 0, doubleLogs: 0, families: 0, passedOn: 0 }, logs = new Map(); // passedOn: copies whose sender only had them from a third person and never said yes
    for (const u of users) logs.set(u.id, (await db.collection(`users/${u.id}/shows`).get()).docs);
    out.families = (await db.collection("friendRequests").where("family", "==", "active").get()).docs.filter(linked).length;
    for (const u of users) { const all = logs.get(u.id), copies = all.filter(d => d.data().addedBy && d.data().addedBy !== u.id); out.copies += copies.length; let left = 0, twice = 0;
      for (const who of new Set(copies.map(d => d.data().addedBy))) { if ((await Promise.all(requests(u.id, who).map(r => r.get()))).some(linked)) continue;
        const n = copies.filter(d => d.data().addedBy === who).length, go = (await leftovers(u.id, who)).length; if (!there.has(who)) { out.fromDeleted += go; continue; } left += go; out.keptAnyway += n - go; }
      for (const d of copies) { const x = d.data(), o = (logs.get(x.addedBy) || []).find(y => y.data().linkId && y.data().linkId === x.linkId); const by = o && o.data().addedBy; if (by && by !== x.addedBy && by !== u.id && !o.data().familyOk) out.passedOn++; }
      copies.forEach((d, i) => { if (copies.slice(0, i).some(x => x.data().addedBy === d.data().addedBy && sameNight(x.data(), d.data())) || all.some(x => !copies.includes(x) && sameNight(x.data(), d.data()))) twice++; });
      out.leftBehind += left; out.doubles += twice; if (left) out.logs++; if (twice) out.doubleLogs++; }
    return out;
  }
  return { over, clear, census, leftovers, duplicate, heal, restore, purge, nightly };
};
Object.assign(module.exports, { untouched, sameNight, NOT_THEIRS, RETRY });
