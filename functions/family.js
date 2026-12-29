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
const KEEP_DAYS = 30, CHUNK = 80;

module.exports = (db, FieldValue, logger) => {
  const show = (uid, id) => db.doc(`users/${uid}/shows/${id}`), requests = (a, b) => [db.doc(`friendRequests/${a}_${b}`), db.doc(`friendRequests/${b}_${a}`)];
  const linked = d => d.exists && d.data().status === "accepted" && d.data().family === "active";
  const read = async path => { const d = await db.doc(path).get(); return d.exists ? d.data() : null; };
  const wait = ms => new Promise(f => setTimeout(f, ms));

  // Shows of `other`'s in this log that can go: never answered, nothing done with them, and nothing of the owner's kept elsewhere leans on them.
  async function leftovers(uid, other){
    const all = (await db.collection(`users/${uid}/shows`).where("addedBy", "==", other).get()).docs.filter(d => untouched(d.data(), uid)); if (!all.length) return [];
    // Pinned on their profile or in their Top 5: they picked it. A ticket note or a comment of theirs: same.
    const picked = JSON.stringify([await read(`users/${uid}/private/wear`), await read(`users/${uid}/lists/top5`)]);
    const notes = new Set((await db.collection(`users/${uid}/private`).get()).docs.filter(d => d.id.startsWith("tix_") && Object.values(d.data()).some(v => !blank(v))).map(d => d.id.slice(4)));
    const out = [];
    for (const d of all) if (!picked.includes(JSON.stringify(d.id)) && !notes.has(d.id)) out.push(d);
    const said = await Promise.all(out.map(async d => (await db.collection(`showComments/${uid}__${d.id}/c`).where("uid", "==", uid).limit(1).get()).docs.length > 0));
    return out.filter((_, i) => !said[i]);
  }
  /* Takes them out. Everything is read again in the same step that deletes: a "Yes" from their phone a moment ago counts, and so does
     linking up again. What goes is kept for 30 days in users/{uid}/familyLeft (server only), and the other person's own show forgets
     it was shared, so linking up again brings it back. Never touches files, or a show the owner logged themselves. */
  async function clear(uid, other){
    const go = await leftovers(uid, other); if (!go.length) return 0;
    const theirs = new Map(); for (const d of (await db.collection(`users/${other}/shows`).where("familySynced", "array-contains", uid).get()).docs) { const l = d.data().linkId; if (l) (theirs.get(l) || theirs.set(l, []).get(l)).push(d.id); }
    let gone = 0;
    for (let i = 0; i < go.length; i += CHUNK) {
      const part = go.slice(i, i + CHUNK), src = [...new Set(part.flatMap(d => theirs.get(d.data().linkId) || []))];
      const n = await db.runTransaction(async t => {
        const get = refs => Promise.all(refs.map(r => t.get(r)));
        const [links, mine, own] = [await get(requests(uid, other)), await get(part.map(d => show(uid, d.id))), await get(src.map(id => show(other, id)))];
        if (links.some(linked)) return -1; // linked up again meanwhile
        const out = mine.filter(d => d.exists && d.data().addedBy === other && untouched(d.data(), uid)), ids = new Set(out.map(d => d.data().linkId));
        for (const d of out) { t.set(db.doc(`users/${uid}/familyLeft/${d.id}`), { at: Date.now(), from: other, show: d.data() }); t.delete(show(uid, d.id)); t.delete(db.doc(`publicShows/${uid}_${d.id}`)); }
        for (const d of own) if (d.exists && ids.has(d.data().linkId)) t.update(show(other, d.id), { familySynced: FieldValue.arrayRemove(uid) });
        return out.length;
      });
      if (n < 0) break; gone += n;
    }
    return gone;
  }
  // The link is off for both, so both logs are looked at. One that fails doesn't stop the other.
  async function over(a, b){
    if ((await Promise.all(requests(a, b).map(r => r.get()))).some(linked)) return [0, 0];
    const out = []; for (const [uid, other] of [[a, b], [b, a]]) { try { out.push(await clear(uid, other)); } catch (e) { logger.error("crew family ended", e); out.push(-1); } }
    if (out.some(Boolean)) logger.info(`crew family ended: ${out.join(" and ")} unanswered shows taken out`);
    return out;
  }

  // One of two copies goes, if it's still true at that moment that it's untouched and the other one is there. The other person's own
  // show then points at the one that stayed, so later edits still arrive.
  const drop = (uid, goId, stayId) => db.runTransaction(async t => { const [g, s] = [await t.get(show(uid, goId)), await t.get(show(uid, stayId))];
    if (!g.exists || !s.exists || !untouched(g.data(), uid)) return false; t.delete(show(uid, goId)); return true; });
  const relink = async (docs, to) => { for (const d of docs) if (d.data().linkId !== to) await d.ref.update({ linkId: to }).catch(() => {}); };
  /* 1. A Crew Family member's app added a show this person already logged themselves (it can't always see that one, e.g. upcoming
        shows kept private): keep their own, link the two, and drop the copy.
     2. The same night arrived twice under two link ids: from two phones open at once (versions before 184), or because both people
        logged it in the same moment. A short wait lets both phones finish, then one stays. Two real shows on one day (each with
        its own show in the other person's log) are left alone. */
  async function duplicate(uid, showId, copy, { settle = 2500 } = {}){
    const day = async () => (await db.collection(`users/${uid}/shows`).where("date", "==", copy.date || "").get()).docs.filter(d => d.id !== showId);
    const others = await day(), own = others.find(d => L.sameShow(copy, d.data()) && (!d.data().linkId || d.data().linkId === copy.linkId));
    if (own) {
      if (!await drop(uid, showId, own.id)) return false;
      if (copy.linkId && !own.data().linkId) await own.ref.update({ linkId: copy.linkId });
      return true;
    }
    const twin = d => { const x = d.data(); return sameNight(copy, x) && (!x.addedBy || x.addedBy === uid || x.addedBy === copy.addedBy); };
    if (!copy.linkId || !others.some(twin)) return false;
    await wait(settle);
    const src = (await db.collection(`users/${copy.addedBy}/shows`).where("date", "==", copy.date).get()).docs, from = id => src.filter(d => d.data().linkId === id && d.data().addedBy !== uid);
    for (const d of (await day()).filter(twin)) { const x = d.data(), mine = from(copy.linkId), other = from(x.linkId);
      if (mine.length && other.some(o => !mine.some(m => m.id === o.id))) continue; // two shows of theirs: both real
      if (x.addedBy !== copy.addedBy) { // their own: it stays, and both sides agree on one link id whichever copy is looked at first
        if (!await drop(uid, showId, d.id)) return false;
        const to = [copy.linkId, x.linkId].sort()[0]; await relink([d, ...mine], to); return true; }
      // Two copies: the one they've done something with stays, then the one the other person's show points at, then the lower id.
      const rank = (id, s, from) => [untouched(s, uid) ? 1 : 0, from.length ? 0 : 1, id], [a, b] = [rank(showId, copy, mine), rank(d.id, x, other)];
      const now = await show(uid, showId).get(); if (!now.exists) return true; a[0] = untouched(now.data(), uid) ? 1 : 0;
      const stay = (a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : 1)) < 0;
      if (await drop(uid, stay ? d.id : showId, stay ? showId : d.id)) { await relink(stay ? other : mine, stay ? copy.linkId : x.linkId); if (!stay) return true; } }
    return false;
  }

  // Puts back what leaving took out (support, or undoing the release): only what isn't there now, exactly as it was.
  async function restore(uid, other){
    let n = 0; for (const d of (await db.collection(`users/${uid}/familyLeft`).get()).docs) { const x = d.data(); if (!x.show || (other && x.from !== other)) continue;
      if (!(await show(uid, d.id).get()).exists) { await show(uid, d.id).set(x.show); n++; } await d.ref.delete(); }
    return n;
  }
  async function purge(now = Date.now()){
    let n = 0; for (const d of (await db.collectionGroup("familyLeft").get()).docs) if (!(d.data().at > now - KEEP_DAYS * 864e5)) { await d.ref.delete(); n++; } return n;
  }
  // Totals only: what past departures left behind (untouched, unanswered, no link any more), and nights that are in a log twice.
  async function census(){
    const users = (await db.collection("users").get()).docs, there = new Set(users.map(u => u.id)), out = { people: users.length, copies: 0, leftBehind: 0, logs: 0, fromDeleted: 0, keptAnyway: 0, doubles: 0, doubleLogs: 0 };
    for (const u of users) { const all = (await db.collection(`users/${u.id}/shows`).get()).docs, copies = all.filter(d => d.data().addedBy && d.data().addedBy !== u.id); out.copies += copies.length; let left = 0, twice = 0;
      for (const who of new Set(copies.map(d => d.data().addedBy))) { if ((await Promise.all(requests(u.id, who).map(r => r.get()))).some(linked)) continue;
        const n = copies.filter(d => d.data().addedBy === who).length, go = (await leftovers(u.id, who)).length; if (!there.has(who)) { out.fromDeleted += go; continue; } left += go; out.keptAnyway += n - go; }
      copies.forEach((d, i) => { if (copies.slice(0, i).some(x => x.data().addedBy === d.data().addedBy && sameNight(x.data(), d.data())) || all.some(x => !copies.includes(x) && sameNight(x.data(), d.data()))) twice++; });
      out.leftBehind += left; out.doubles += twice; if (left) out.logs++; if (twice) out.doubleLogs++; }
    return out;
  }
  return { over, clear, census, leftovers, duplicate, restore, purge };
};
Object.assign(module.exports, { untouched, sameNight, NOT_THEIRS });
