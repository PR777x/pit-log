/* Everything about a night with your crew: replies in a comment thread, spare tickets, the show chat, the morning
   after, and shows that get cancelled. Uses the helpers in index.js (passed in), so it can be tested with a fake database. */
const L = require("./lib"), C = require("./catalog"), PV = require("./privacy");
const nb = C.normBand;
const vk = v => String(v || "").toLowerCase().replace(/\(.*?\)/g, "").replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, "");
const sameVenue = (a, b) => { const x = vk(a), y = vk(b); return !!x && !!y && (x === y || (x.length >= 5 && y.length >= 5 && (x.includes(y) || y.includes(x)))); };
const CHAT_KEEP_DAYS = 30, CHAT_ALERT_DAYS = 2, CHAT_MAX = 30;

module.exports = d => {
  const { db, FieldValue, CC, logger, userDoc, friendsOf, relation, activity, pushTo, queue, cooldownOk, handleOf, nameOf, underCap, send } = d;
  const line = s => `${L.showLine(s)} · ${L.placeLine(s)}`;
  const upcomingFor = (owner, fam) => PV.ok((owner && owner.settings) || {}, "upcoming", fam);

  /* ---------- Replies: everyone else who commented on the same show hears about a new comment ----------
     One Activity line per thread (it moves back to the top), and at most one phone alert every 10 minutes. */
  async function threadReplies({ key, owner, from, text, show, url, visible }){
    const all = (await db.collection(`showComments/${key}/c`).get()).docs.map(x => x.data().uid);
    const people = [...new Set(all)].filter(u => u && u !== from && u !== owner).slice(0, 40); if (!people.length) return 0;
    const by = await userDoc(from), ou = await userDoc(owner); let n = 0;
    for (const u of people) {
      const rel = await relation(owner, u); if (!rel.friends || (visible && !visible(rel.family)) || await CC.blockedEither(u, from)) continue;
      const x = await userDoc(u); if (!x) continue;
      const whose = from === owner ? "their" : `@${handleOf(ou)}'s`;
      await activity(u, `rep_${key}`, { type: "reply", from, owner, fromHandle: handleOf(by), fromName: nameOf(by), ownerHandle: handleOf(ou), show, text: String(text || "").slice(0, 300) });
      if (await cooldownOk(u, `rep_${key}`, 10)) await pushTo(u, "comments", { title: `@${handleOf(by)} replied`, body: `${String(text || "").slice(0, 140)} · on ${whose} ${L.showLine(show)}`, url, tag: "rep-" + key }, x);
      if (show.id && !/^top5-/.test(show.id) && L.prefs(x).emailDigest !== "off") await db.doc(`users/${u}/inbox/rep_${key}`).set({ type: "comment", reply: true, from, owner, fromHandle: handleOf(by), show, text: String(text || "").slice(0, 300), sent: false, at: FieldValue.serverTimestamp() });
      n++;
    }
    return n;
  }

  /* ---------- Spare tickets ----------
     show.extra = { n, note, at, to: [uids] } on the owner's own upcoming show. Announced once to the crew who can see
     their upcoming shows. People ask at ticketAsks/{owner__showId}/u/{uid}; the owner picks who gets it. */
  const extraOf = s => s && s.extra && Number(s.extra.at) ? { n: Math.max(0, Math.min(8, Number(s.extra.n) || 0)), note: String(s.extra.note || "").slice(0, 140), at: Number(s.extra.at), to: Array.isArray(s.extra.to) ? s.extra.to.slice(0, 8) : [] } : null;
  async function onExtra(uid, showId, before, after, owner, today = L.todayET()){
    const b = extraOf(before), a = extraOf(after); if (!a || !after.date || after.date < today || after.cancelled) return 0;
    const show = L.showSummary(after, showId), h = handleOf(owner), url = `./?go=show&o=${encodeURIComponent(uid)}&s=${encodeURIComponent(showId)}`; let sent = 0;
    for (const u of a.to) { if (b && b.to.includes(u)) continue; // it's theirs
      if (!(await relation(uid, u)).friends || !(await db.doc(`ticketAsks/${uid}__${showId}/u/${u}`).get()).exists) continue;
      await activity(u, `extrayes_${uid}_${showId}`, { type: "extraYours", from: uid, owner: uid, fromHandle: h, fromName: nameOf(owner), show });
      await pushTo(u, "tickets", { title: `@${h}'s extra ticket is yours 🎟️`, body: `${line(show)}. Sort out the handoff with them.`, url, tag: "extra-" + showId }); 
      await queue(u, "tickets", { type: "extraYours", from: uid, owner: uid, fromHandle: h, show }); sent++; }
    if (a.n > 0 && (!b || b.at !== a.at)) {
      if (!(await underCap(uid, "extras"))) return sent;
      const t = `${a.n} extra ticket${a.n > 1 ? "s" : ""}`;
      for (const f of await friendsOf(uid)) {
        if (!upcomingFor(owner, f.family) || await CC.blockedEither(uid, f.uid)) continue;
        await activity(f.uid, `extra_${uid}_${showId}`, { type: "extra", from: uid, owner: uid, fromHandle: h, fromName: nameOf(owner), show, n: a.n, text: a.note });
        await pushTo(f.uid, "tickets", { title: `@${h} has ${t} 🎟️`, body: `${line(show)}${a.note ? `. "${a.note}"` : ""}`, url, tag: "extra-" + showId });
        await queue(f.uid, "tickets", { type: "extra", from: uid, owner: uid, fromHandle: h, show, n: a.n, text: a.note }); sent++;
      }
    }
    return sent;
  }
  async function onAsk(key, uid){
    const [owner, showId] = String(key).split("__"); if (!owner || !showId || uid === owner) return 0;
    const sd = await db.doc(`users/${owner}/shows/${showId}`).get(), x = sd.exists ? extraOf(sd.data()) : null; if (!x || !x.n) return 0;
    const by = await userDoc(uid), show = L.showSummary(sd.data(), showId);
    await activity(owner, `extraask_${showId}_${uid}`, { type: "extraAsk", from: uid, owner, fromHandle: handleOf(by), fromName: nameOf(by), show });
    await pushTo(owner, "tickets", { title: `@${handleOf(by)} wants your extra ticket`, body: line(show), url: `./?go=show&o=${encodeURIComponent(owner)}&s=${encodeURIComponent(showId)}`, tag: "ask-" + showId });
    await queue(owner, "tickets", { type: "extraAsk", from: uid, owner, fromHandle: handleOf(by), show }); return 1;
  }

  /* ---------- Show chat ----------
     chats/{id}: one thread per night for the people going. Only the server changes who's in it. You can open one for an
     upcoming show in your log (or one you were asked about); if someone in your crew already started the chat for that
     night you land in theirs. Clears 30 days after the show. */
  const day = s => (s && s.endDate && s.endDate > s.date ? s.endDate : (s && s.date) || "");
  const nightOf = s => ({ date: String(s.date || "").slice(0, 10), ...(s.endDate ? { endDate: String(s.endDate).slice(0, 10) } : {}), venue: String(s.venue || "").slice(0, 120), city: String(s.city || "").slice(0, 80), tour: String(s.tour || "").slice(0, 120), lineup: L.lineup(s).slice(0, 12).map(b => String(b).slice(0, 80)), coHead: !!s.coHead });
  const sys = (id, text) => db.collection(`chats/${id}/m`).add({ uid: "", sys: true, text: String(text).slice(0, 300), at: FieldValue.serverTimestamp() });
  const okWith = async (uid, members) => { for (const m of members) if (m !== uid && await CC.blockedEither(uid, m)) return false; return true; };
  async function chatOpen(uid, { show, plan } = {}, today = L.todayET()){
    let s = null;
    if (plan) { const p = await db.doc(`plans/${String(plan)}`).get(); if (p.exists && (p.data().crew || []).includes(uid)) s = p.data(); }
    else if (show) { const x = await db.doc(`users/${uid}/shows/${String(show)}`).get(); if (x.exists) s = x.data(); }
    if (!s || !s.date) return { error: "Add the show to your log first" };
    if (day(s) < L.addDays(today, -CHAT_ALERT_DAYS)) return { error: "That show's over" };
    const me = await userDoc(uid), same = (await db.collection("chats").where("date", "==", s.date).get()).docs.filter(c => L.sameShow(c.data(), s));
    const mine = same.find(c => (c.data().members || []).includes(uid)); if (mine) return { id: mine.id };
    const crew = new Set((await friendsOf(uid)).map(f => f.uid)); let best = null, n = 0;
    for (const c of same) { const m = c.data().members || [], k = m.filter(u => crew.has(u)).length; if (k > n && m.length < CHAT_MAX && await okWith(uid, m)) { best = c; n = k; } }
    if (best) { await best.ref.update({ members: [...best.data().members, uid], [`names.${uid}`]: handleOf(me), left: (best.data().left || []).filter(u => u !== uid) }); await sys(best.id, `@${handleOf(me)} joined`); return { id: best.id, joined: true }; }
    if (!(await underCap(uid, "chats"))) return { error: "That's a lot of chats for one day. Try again tomorrow." };
    const ref = db.collection("chats").doc(), id = ref.id;
    await ref.set({ ...nightOf(s), by: uid, members: [uid], names: { [uid]: handleOf(me) }, left: [], at: Date.now(), last: null });
    return { id, created: true };
  }
  async function chatAdd(uid, { id, uids } = {}){
    const ref = db.doc(`chats/${String(id || "")}`), c = id ? await ref.get() : null; if (!c || !c.exists || !(c.data().members || []).includes(uid)) return { error: "You're not in that chat" };
    const x = c.data(), members = x.members.slice(), names = { ...(x.names || {}) }, me = await userDoc(uid), added = [], skipped = [];
    for (const u of [...new Set(Array.isArray(uids) ? uids : [])].slice(0, CHAT_MAX)) {
      if (members.includes(u)) continue;
      const who = await userDoc(u); if (!who || members.length >= CHAT_MAX || (x.left || []).includes(u) || !(await relation(uid, u)).friends || !(await okWith(u, members))) { skipped.push(u); continue; }
      members.push(u); names[u] = handleOf(who); added.push([u, who]);
    }
    if (!added.length) return { added: 0, skipped: skipped.length };
    await ref.update({ members, names }); await sys(id, `@${handleOf(me)} added ${added.map(([, w]) => "@" + handleOf(w)).join(", ")}`);
    const show = { id: "", ...L.showSummary(x, "") };
    for (const [u, w] of added) { await activity(u, `chat_${id}`, { type: "chatAdd", from: uid, fromHandle: handleOf(me), fromName: nameOf(me), show, chat: id });
      await pushTo(u, "chat", { title: `@${handleOf(me)} added you to a show chat`, body: line(show), url: `./?go=chat&c=${id}`, tag: "chat-" + id }, w); }
    return { added: added.length, skipped: skipped.length };
  }
  async function wipeChat(id){ for (;;) { const m = await db.collection(`chats/${id}/m`).limit(400).get(); if (!m.docs.length) break; const b = db.batch(); m.docs.forEach(x => b.delete(x.ref)); await b.commit(); if (m.docs.length < 400) break; } await db.doc(`chats/${id}`).delete(); }
  async function chatLeave(uid, { id } = {}){
    const ref = db.doc(`chats/${String(id || "")}`), c = id ? await ref.get() : null; if (!c || !c.exists || !(c.data().members || []).includes(uid)) return { ok: true };
    const x = c.data(), members = x.members.filter(u => u !== uid); if (!members.length) { await wipeChat(id); return { ok: true }; }
    const names = { ...(x.names || {}) }; const h = names[uid] || "someone"; delete names[uid];
    await ref.update({ members, names, left: [...new Set([...(x.left || []), uid])] }); await sys(id, `@${h} left`); return { ok: true };
  }
  // A new message: phones buzz once per burst (again after 30 minutes, or once you've read what was there).
  async function onChatMsg(id, m, now = Date.now()){
    if (!m || m.sys || !m.uid) return 0;
    const ref = db.doc(`chats/${id}`), c = await ref.get(); if (!c.exists) return 0; const x = c.data(), text = String(m.text || "").slice(0, 200);
    await ref.update({ last: { uid: m.uid, h: m.handle || "", text: text.slice(0, 120), at: now } });
    if (day(x) < L.addDays(L.todayET(new Date(now)), -CHAT_ALERT_DAYS)) return 0;
    const show = { ...L.showSummary(x, ""), id: "" }, by = await userDoc(m.uid); let n = 0;
    for (const u of x.members || []) {
      if (u === m.uid || await CC.blockedEither(u, m.uid)) continue;
      const pd = await db.doc(`users/${u}/prefs/chat`).get(), p = pd.exists ? pd.data() : {}; if ((p.mute || {})[id]) continue;
      const seen = Number((p.seen || {})[id]) || 0; if (seen >= now) continue;
      await activity(u, `chat_${id}`, { type: "chat", from: m.uid, fromHandle: handleOf(by), fromName: nameOf(by), show, chat: id, text });
      const mref = db.doc(`mail/${u}`), md = await mref.get(), lastPush = Number(((md.exists && md.data().chatPush) || {})[id]) || 0;
      if (seen > lastPush || now - lastPush > 30 * 60000) { await mref.set({ chatPush: { [id]: now } }, { merge: true });
        await pushTo(u, "chat", { title: `@${handleOf(by)} · ${L.showLine(show)}`, body: text, url: `./?go=chat&c=${id}`, tag: "chat-" + id }); }
      const w = await userDoc(u); if (w && L.prefs(w).emailDigest !== "off") await db.doc(`users/${u}/inbox/chat_${id}`).set({ type: "chat", chat: id, from: m.uid, fromHandle: handleOf(by), show, text: text.slice(0, 140), n: FieldValue.increment(1), ms: now, sent: false, at: FieldValue.serverTimestamp() }, { merge: true });
      n++;
    }
    return n;
  }
  // Digest: leave out chats they've read since.
  async function unreadChats(uid, items){ if (!items.some(i => i.type === "chat")) return items; const p = await db.doc(`users/${uid}/prefs/chat`).get(), seen = (p.exists && p.data().seen) || {}; return items.filter(i => i.type !== "chat" || !(Number(seen[i.chat]) >= Number(i.ms || 0))); }
  async function clearOldChats(now = new Date()){ const old = await db.collection("chats").where("date", "<", L.todayET(new Date(now.getTime() - CHAT_KEEP_DAYS * 864e5))).limit(100).get(); for (const c of old.docs) await wipeChat(c.id); return old.docs.length; }
  async function dropPerson(uid){ // account deleted
    for (const c of (await db.collection("chats").get()).docs) { const x = c.data(); const theirs = await db.collection(`chats/${c.id}/m`).where("uid", "==", uid).limit(400).get(); if (theirs.docs.length) { const b = db.batch(); theirs.docs.forEach(m => b.delete(m.ref)); await b.commit(); } if ((x.members || []).includes(uid)) await chatLeave(uid, { id: c.id }); }
  }

  /* ---------- The morning after ----------
     11 AM local, the day after a show: rate it and add photos. Skips maybes, cancelled nights and shows already done. */
  const nightDone = s => Number(s.rating) > 0 && (s.photos || []).length > 0;
  async function lastNight(uid, yday){
    const ref = db.collection(`users/${uid}/shows`), [a, b] = await Promise.all([ref.where("date", "==", yday).get(), ref.where("endDate", "==", yday).get()]);
    const seen = new Map(); for (const x of [...a.docs, ...b.docs]) { const s = x.data(); if (s.endDate && s.endDate > s.date && s.endDate !== yday) continue; if (s.unsure || s.cancelled || nightDone(s)) continue; seen.set(x.id, s); }
    return [...seen.entries()].map(([id, s]) => ({ show: L.showSummary(s, id), rate: !(Number(s.rating) > 0), photos: !(s.photos || []).length }));
  }
  async function runDayAfter(now = new Date(), { hourly = true } = {}){
    const users = await db.collection("users").get(); let sent = 0;
    for (const u of users.docs) {
      const x = u.data(), lp = L.localParts((x.settings || {}).tz, now); if (hourly && lp.hour !== 11) continue;
      const mref = db.doc(`mail/${u.id}`), m = await mref.get(); if (m.exists && m.data().dayAfter === lp.date) continue;
      const list = await lastNight(u.id, L.addDays(lp.date, -1)); if (!list.length) continue;
      await mref.set({ dayAfter: lp.date }, { merge: true });
      const f = list[0], ask = f.rate && f.photos ? "Rate it and add your photos while it's fresh." : f.rate ? "Rate it while it's fresh." : "Add your photos while they're easy to find.";
      for (const y of list) await activity(u.id, `after_${y.show.id}`, { type: "afterShow", owner: u.id, show: y.show, rate: y.rate, photos: y.photos });
      await pushTo(u.id, "after", { title: `How was ${L.lineup(f.show)[0] || "last night"}? 🤘`, body: `${ask}${list.length > 1 ? ` (+${list.length - 1} more)` : ""}`, url: `./?go=show&o=${encodeURIComponent(u.id)}&s=${encodeURIComponent(f.show.id)}`, tag: "after" }, x); sent++;
    }
    return sent;
  }

  /* ---------- Cancelled and postponed shows ----------
     After each Ticketmaster refresh: a listing that newly says cancelled (or postponed) marks the show in every log that
     has it and tells those people right away. If the listing goes back on, the mark comes off. A listing counts only when
     no other live listing for the same night and place exists (VIP add-ons and second listings get cancelled on their own). */
  const OFF = { cancelled: "cancelled", canceled: "cancelled", postponed: "postponed" };
  const match = (row, s) => s && s.date === row.date && (row.lineup || []).some(b => (s.lineup || []).some(y => nb(y) === nb(b))) && (!s.venue || sameVenue(row.venue, s.venue));
  // Ticketmaster's "rescheduled": the listing moved to a new date, so it's matched on headliner and place, not date.
  const movedMatch = (row, s) => s && s.date && s.date !== row.date && !!s.venue && sameVenue(row.venue, s.venue) && nb((row.lineup || [])[0]) === nb((s.lineup || [])[0]) && Math.abs(L.daysBetween(s.date, row.date)) <= 400;
  // dry: counts what would be marked, changes nothing.
  async function runCancelled(today = L.todayET(), { dry = false } = {}){
    const mref = db.doc("catalogMeta/cancelled"), md = await mref.get(), done = (md.exists && md.data().ids) || {}, rows = [];
    for (const st of Object.keys(OFF)) rows.push(...(await db.collection("catalog").where("status", "==", st).get()).docs.map(x => ({ id: x.id, ...x.data() })).filter(r => r.date >= today));
    const moved = (await db.collection("catalog").where("status", "==", "rescheduled").get()).docs.map(x => ({ id: x.id, ...x.data() })).filter(r => r.date >= today && !done["m_" + r.id]);
    const fresh = rows.filter(r => !done[r.id] || done[r.id].s !== OFF[r.status]), back = [];
    for (const [id, e] of Object.entries(done)) { if (id.startsWith("m_")) { if (e.d < today) delete done[id]; continue; } if (e.d < today) { delete done[id]; continue; } if (rows.some(r => r.id === id)) continue; const c = await db.doc(`catalog/${id}`).get(); if (c.exists && !OFF[c.data().status]) back.push({ id, ...c.data() }); }
    if (!fresh.length && !back.length && !moved.length) return { marked: 0, back: 0 };
    const users = await db.collection("users").get(), idx = []; let marked = 0, cleared = 0, newDates = 0;
    for (const u of users.docs) { const i = await db.doc(`users/${u.id}/meta/showIndex`).get(); if (i.exists) idx.push([u.id, u.data(), Object.entries(i.data().s || {}).filter(([, s]) => s && s.date >= today)]); }
    for (const r of fresh) {
      const what = OFF[r.status]; done[r.id] = { s: what, d: r.date };
      const hits = idx.flatMap(([uid, user, list]) => list.filter(([, s]) => match(r, s)).map(([sid]) => [uid, user, sid])); if (!hits.length) continue;
      const others = (await db.collection("catalog").where("date", "==", r.date).get()).docs.filter(x => x.id !== r.id).map(x => x.data()).filter(x => !OFF[x.status] && match(r, x)); if (others.length) continue;
      if (dry) { marked += hits.length; continue; }
      for (const [uid, user, sid] of hits) { if (await setOff(uid, user, sid, { status: what, at: Date.now(), src: "tm", ...(r.url ? { url: r.url } : {}) })) marked++; }
      await chatNote(r, `Ticketmaster lists this show as ${what}.`);
    }
    for (const r of moved) {
      done["m_" + r.id] = { s: "moved", d: r.date };
      for (const [uid, user, list] of idx) for (const [sid, s] of list) {
        if (!movedMatch(r, s) || list.some(([, o]) => o.date === r.date && sameVenue(o.venue, r.venue))) continue; // already has the new date
        const still = (await db.collection("catalog").where("date", "==", s.date).get()).docs.map(x => x.data()).some(x => !OFF[x.status] && match(x, s)); if (still) continue; // their date is still on (two nights, or a different run)
        if (dry) { newDates++; continue; }
        if (await setOff(uid, user, sid, { status: "moved", to: r.date, at: Date.now(), src: "tm", ...(r.url ? { url: r.url } : {}) })) newDates++;
      }
    }
    if (dry) return { dry: true, marked, newDates, listings: fresh.length, moved: moved.length, back: back.length };
    for (const r of back) { delete done[r.id];
      for (const [uid, user, list] of idx) for (const [sid, s] of list) { if (!match(r, s)) continue; const ref = db.doc(`users/${uid}/shows/${sid}`), x = await ref.get(); if (!x.exists || !x.data().cancelled || x.data().cancelled.src !== "tm") continue;
        await ref.update({ cancelled: FieldValue.delete() }); const show = L.showSummary(x.data(), sid); cleared++;
        await activity(uid, `cancel_${sid}`, { type: "backOn", owner: uid, show }); await pushTo(uid, "cancelled", { title: "Back on 🤘", body: `${line(show)} is listed again.`, url: `./?go=show&o=${encodeURIComponent(uid)}&s=${encodeURIComponent(sid)}`, tag: "cancel-" + sid }, user); }
    }
    await mref.set({ ids: done, at: Date.now() });
    logger.info(`cancelled shows: ${fresh.length} new listing(s), ${marked} marked, ${newDates} moved, ${cleared} back on`);
    return { marked, newDates, back: cleared, listings: fresh.length };
  }
  async function setOff(uid, user, sid, off){
    const ref = db.doc(`users/${uid}/shows/${sid}`), d = await ref.get(); if (!d.exists) return false; const s = d.data(), key = off.status === "moved" ? "moved " + off.to : off.status;
    if ((s.cancelled && s.cancelled.status === off.status && s.cancelled.to === off.to) || s.stillOn === key) return false;
    await ref.update({ cancelled: off }); const show = L.showSummary(s, sid), url = `./?go=show&o=${encodeURIComponent(uid)}&s=${encodeURIComponent(sid)}`, day = off.to ? L.prettyDate(off.to) : "";
    const W = { cancelled: { word: "Cancelled", title: "A show you're going to was cancelled", ask: "Check with where you bought tickets about a refund.", intro: "Ticketmaster now lists this one as cancelled. Check with wherever you bought your tickets about a refund." },
      postponed: { word: "Postponed", title: "A show you're going to was postponed", ask: "Check with where you bought tickets about the new date.", intro: "Ticketmaster now lists this one as postponed. Check with wherever you bought your tickets about the new date or a refund." },
      moved: { word: "New date", title: "A show you're going to has a new date", ask: `Now ${day}.`, intro: `Ticketmaster now lists this one on <b style="color:#ece4d4">${day}</b>. Tickets usually carry over, but check with wherever you bought yours. Open the show to update your log.` } }[off.status];
    await activity(uid, `cancel_${sid}`, { type: "cancelled", owner: uid, show, status: off.status, ...(off.to ? { to: off.to } : {}) });
    await pushTo(uid, "cancelled", { title: `${W.word}: ${L.lineup(show)[0] || "your show"}`, body: `${L.placeLine(show)}. ${W.ask}`, url, tag: "cancel-" + sid }, user);
    try { await send(uid, "cancelled", { subject: `${W.word}: ${L.showLine(show)}`, title: W.title, intro: W.intro, body: L.showCard(show), button: { label: "Open the show", url: `${L.SITE}/${url.replace(/^\.\//, "")}` } }); } catch (e) { logger.warn("cancel mail", e.message); }
    return true;
  }
  async function chatNote(row, text){ for (const c of (await db.collection("chats").where("date", "==", row.date).get()).docs) if (match(row, c.data())) await sys(c.id, text); }
  // Someone marked their own show cancelled (shows sold outside Ticketmaster): tell crew who have the same night.
  async function onMarkedOff(uid, showId, before, after, owner, today = L.todayET()){
    const a = after && after.cancelled; if (!a || a.src !== "me" || (before && before.cancelled) || !before || (after.date || "") < today) return 0;
    if (!(await underCap(uid, "cancels"))) return 0; const h = handleOf(owner); let n = 0;
    for (const f of await friendsOf(uid)) {
      if (!upcomingFor(owner, f.family) || await CC.blockedEither(uid, f.uid)) continue;
      const i = await db.doc(`users/${f.uid}/meta/showIndex`).get(); if (!i.exists) continue;
      const hit = Object.entries(i.data().s || {}).find(([, s]) => match(after, s)); if (!hit) continue;
      const theirs = await db.doc(`users/${f.uid}/shows/${hit[0]}`).get(); if (!theirs.exists || theirs.data().cancelled) continue;
      const show = L.showSummary(theirs.data(), hit[0]);
      await activity(f.uid, `cancelsaid_${hit[0]}`, { type: "cancelSaid", from: uid, owner: f.uid, fromHandle: h, fromName: nameOf(owner), show });
      await pushTo(f.uid, "cancelled", { title: `@${h} says it's cancelled`, body: `${line(show)}. Check with the venue.`, url: `./?go=show&o=${encodeURIComponent(f.uid)}&s=${encodeURIComponent(hit[0])}`, tag: "cancel-" + hit[0] }); n++;
    }
    for (const c of (await db.collection("chats").where("date", "==", after.date).get()).docs) if ((c.data().members || []).includes(uid) && match(after, c.data())) await sys(c.id, `@${h} marked this show as cancelled.`);
    return n;
  }
  return { threadReplies, onExtra, onAsk, chatOpen, chatAdd, chatLeave, onChatMsg, unreadChats, clearOldChats, dropPerson, lastNight, runDayAfter, runCancelled, onMarkedOff };
};
Object.assign(module.exports, { sameVenue });
