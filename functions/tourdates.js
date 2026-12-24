/* ---------- New tour date alerts on the phone ----------
   Bands come from three places: the bucket list, bands you follow, and bands you've seen. Each has its own setting
   (settings.datesBucket / datesFollow / datesSeen): "now" (as soon as we find a date, 8 AM to 10 PM), "week" (one
   summary on Sunday around 10 AM) or "off". They start as now / week / week. A band in more than one place uses the
   first that applies: bucket list, then following, then seen.
   Only dates in reach count (the person's area, by miles when we can), and never a show in their log or another date
   of a tour they already have a ticket for: the same rules as the Sunday recap email.
   People without phone alerts on (or whose phone couldn't be reached) get their bucket list dates by email right away
   instead (settings.emailDates). Following and seen bands are already in the Sunday recap email.
   mail/{uid}.dates = { b: bands already being watched, s: ["found~date|venue", …] already told or passed over, wk: last Sunday sent }.
   Dates found before a band was added are passed over, so adding a band never sets off an alert about old news. */
const L = require("./lib"), C = require("./catalog");
const DEFAULTS = { bucket: "now", follow: "week", seen: "week" }, KEY = { bucket: "datesBucket", follow: "datesFollow", seen: "datesSeen" };
const modes = set => Object.fromEntries(Object.keys(DEFAULTS).map(k => { const v = (set || {})[KEY[k]]; return [k, ["now", "week", "off"].includes(v) ? v : (set || {}).pushAnnounce === "off" ? "off" : DEFAULTS[k]]; })); // pushAnnounce: the single switch there used to be
// Bucket list dates by email: on unless they turned it off, chose not to hear right away, or stopped the Sunday recap
// (which includes anyone who used "stop all emails" before this one existed). The app's emailDatesOn has the same rule.
const emailOn = set => { const s = set || {}; return s.emailDates ? s.emailDates !== "off" : modes(s).bucket === "now" && s.emailWeekly !== "off"; };
const keysOf = list => (Array.isArray(list) ? list : []).map(C.normBand).filter(Boolean);
const miles = (a1, o1, a2, o2) => { const r = x => x * Math.PI / 180, h = Math.sin(r(a2 - a1) / 2) ** 2 + Math.cos(r(a1)) * Math.cos(r(a2)) * Math.sin(r(o2 - o1) / 2) ** 2; return 7917.6 * Math.asin(Math.min(1, Math.sqrt(h))); };
const statesOf = home => home && home.state ? C.near(String(home.state).toUpperCase(), home.radius) : C.STATES;
// Is a show close enough? In miles when the show and their ZIP both have coordinates (same as the app), else by state.
function reachFor(home){
  const reach = new Set(statesOf(home));
  return (city, lat, lng) => home && home.radius && home.lat != null && lat != null && lng != null ? miles(home.lat, home.lng, lat, lng) <= Number(home.radius) : reach.has(C.stateOf(city) || "PA");
}
// Tours they already have a date for: skip every other date of that tour.
function tourFilter(shows, today){
  const tourKey = (lu, co) => { const k = lu.map(C.normBand); return co && k[1] ? "c:" + [k[0], k[1]].sort().join("+") : "h:" + (k[0] || ""); }, mine = new Set();
  for (const s of shows) if (s.date >= today && L.lineup(s).length) { const lu = L.lineup(s); mine.add(tourKey(lu, s.coHead)); mine.add("h:" + C.normBand(lu[0])); if (s.tour && C.normBand(s.tour).length >= 4) mine.add("t:" + C.normBand(s.tour)); }
  return (lu, co, tour) => mine.has(tourKey(lu, co)) || mine.has("h:" + C.normBand(lu[0] || "")) || (!!tour && mine.has("t:" + C.normBand(tour)));
}
const seenBands = (shows, today) => new Set(shows.flatMap(s => s.date >= today ? L.lineup(s) : L.counted(s)).map(C.normBand).filter(Boolean));
const names = (list, n) => { const a = list.slice(0, n), more = list.length - a.length; return more ? `${a.join(", ")} and ${more} more` : a.length > 1 ? `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}` : a[0] || ""; };

// One email for everything found in a check: groups = [{ b: band, rows }].
function datesEmail(groups, near){
  const all = groups.flatMap(g => g.rows).filter((r, i, a) => a.indexOf(r) === i).sort((a, b) => a.d.localeCompare(b.d)), one = groups.length === 1 ? groups[0] : null, show = all.slice(0, 10), s = all.length > 1 ? "s" : "";
  const tix = u => u ? `<div style="margin-top:6px"><a href="${L.esc(u)}" style="font-size:13px;color:#e0313a;text-decoration:none;font-weight:bold">Tickets ›</a></div></div>` : "</div>";
  return { subject: one ? (all.length === 1 ? `New ${one.b} date${near}: ${[all[0].v, all[0].y].filter(Boolean).join(", ")}` : `${all.length} new ${one.b} dates${near}`) : `New dates${near}: ${names(groups.map(g => g.b), 3)}`,
    title: one ? `New ${one.b} date${s}` : "New bucket list dates", intro: L.esc(one ? `${one.b} is on your bucket list, and Ticketmaster just listed ${all.length > 1 ? `${all.length} dates` : "a date"}${near}.` : `Ticketmaster just listed dates${near} for ${groups.length} bands on your bucket list.`),
    body: show.map(r => L.showCard(L.showSummary({ date: r.d, lineup: r.l, coHead: !!r.c, venue: r.v, city: r.y })).replace(/<\/div>$/, () => tix(r.u))).join("") + (all.length > show.length ? `<p style="margin:4px 0 0;font-size:13px;color:#a2958d">And ${all.length - show.length} more in the app.</p>` : ""),
    button: { label: `See the date${s}`, url: one ? `${L.SITE}/?go=disc&b=${encodeURIComponent(one.b)}` : `${L.SITE}/?go=disc&m=mine` },
    after: `<p style="margin:16px 0 0;font-size:14px;line-height:1.5;color:#a2958d">Rather get these on your phone? Turn on alerts in Settings → Phone notifications and they'll go there instead.</p>` };
}
const make = ({ db, pushTo, send }) => {
  async function run(now = new Date()){
    const users = await db.collection("users").get(); let recent = null, sent = 0;
    for (const u of users.docs) try {
      const d = u.data() || {}; if (d.suspended) continue; const push = d.pushOn === true; if (!push && !(emailOn(d.settings) && keysOf(d.bucket).length)) continue;
      const M = push ? modes(d.settings) : { bucket: "now", follow: "off", seen: "off" }, lp = L.localParts((d.settings || {}).tz, now), today = lp.date;
      const mref = db.doc(`mail/${u.id}`), m = await mref.get(), st = (m.exists && m.data().dates) || null;
      const weekly = push && lp.dow === 0 && lp.hour >= 10 && lp.hour <= 13 && !(st && st.wk === today), awake = lp.hour >= 8 && lp.hour < 22;
      const off = new Set(d.followOff || []), bucket = new Set(keysOf(d.bucket)), follow = new Set(keysOf(d.follow).filter(k => !off.has(k)));
      let shows = null; const log = async () => shows || (shows = (await db.collection(`users/${u.id}/shows`).get()).docs.map(x => x.data()));
      const seen = M.seen === "now" || (M.seen === "week" && weekly) ? seenBands(await log(), today) : new Set();
      const from = k => bucket.has(k) ? "bucket" : follow.has(k) ? "follow" : seen.has(k) ? "seen" : "", modeOf = k => { const f = from(k); return f ? M[f] : ""; };
      const watch = [...new Set([...(M.bucket === "now" ? bucket : []), ...(M.follow === "now" ? follow : []), ...(M.seen === "now" ? seen : [])])].filter(k => modeOf(k) === "now").sort();
      if (!watch.length && !weekly) { if (st && (st.b || []).length) await mref.set({ dates: { b: [] } }, { merge: true }); continue; }
      if (!recent) { const r = await db.doc("catalogMeta/recent").get(); try { recent = JSON.parse((r.exists && r.data().data) || "[]"); } catch (_) { recent = []; } }
      const home = await db.doc(`users/${u.id}/prefs/home`).get().then(x => x.exists ? x.data() : null).catch(() => null), inReach = reachFor(home), near = home && home.state ? " near you" : "";
      const known = new Set((st && st.b) || []), told = new Set(((st && st.s) || []).filter(x => x.slice(0, 10) >= L.addDays(today, -9))), done = new Set([...told].map(x => x.slice(11))), idOf = r => r.d + "|" + C.normBand(r.v);
      const mark = r => { told.add(`${r.f}~${idOf(r)}`); done.add(idOf(r)); };
      const rows = recent.filter(r => r.f && r.d >= today && r.f >= L.addDays(today, -7) && inReach(r.y, r.a, r.n) && (r.l || []).some(b => modeOf(C.normBand(b))));
      const wanted = async list => { if (!list.length) return []; const all = await log(), onTour = tourFilter(all, today); return list.filter(r => !all.some(s => L.sameShow(s, { date: r.d, lineup: r.l, venue: r.v })) && !onTour(r.l, !!r.c, r.t)); };
      // Right away
      const fresh = [];
      for (const r of rows) { const mine = r.l.map(C.normBand).filter(k => modeOf(k) === "now"); if (!mine.length || done.has(idOf(r))) continue;
        if (r.f < L.addDays(today, -2) || !mine.some(k => known.has(k))) mark(r); else if (awake) fresh.push(r); }
      const by = new Map(); for (const r of await wanted(fresh)) { if (done.has(idOf(r))) continue; const b = r.l.find(x => modeOf(C.normBand(x)) === "now" && known.has(C.normBand(x))), k = C.normBand(b); if (!by.has(k)) by.set(k, { b, rows: [] }); if (!by.get(k).rows.some(x => idOf(x) === idOf(r))) by.get(k).rows.push(r); }
      fresh.forEach(mark);
      // Saved before anything is sent, so a failure can't send the same alert every hour.
      const next = { b: watch, s: [...told].sort(), ...(weekly ? { wk: today } : {}) }, was = { b: (st && st.b) || null, s: (st && st.s) || null };
      let week = [];
      if (weekly) { const pick = rows.filter(r => !done.has(idOf(r)) && r.l.some(b => modeOf(C.normBand(b)) === "week")); week = (await wanted(pick)).filter((r, i, a) => a.findIndex(x => idOf(x) === idOf(r)) === i); pick.forEach(mark); next.s = [...told].sort(); }
      if (weekly || JSON.stringify({ b: next.b, s: next.s }) !== JSON.stringify(was)) await mref.set({ dates: next }, { merge: true });
      const groups = [...by.values()].map(g => ({ ...g, rows: g.rows.sort((a, b) => a.d.localeCompare(b.d)) })), solo = groups.length > 3 ? groups.slice(0, 2) : groups, rest = groups.slice(solo.length);
      let rang = 0;
      if (push) for (const { b, rows: rs } of solo) rang += await pushTo(u.id, "dates", { title: `New ${b} date${rs.length > 1 ? "s" : ""}${near} 🔥`, body: `${L.placeLine({ date: rs[0].d, venue: rs[0].v, city: rs[0].y })}${rs.length > 1 ? ` (+${rs.length - 1} more)` : ""}`, url: `./?go=disc&b=${encodeURIComponent(b)}`, tag: "ann-" + C.normBand(b) }, d);
      if (push && rest.length) rang += await pushTo(u.id, "dates", { title: `New dates from ${rest.length} more bands 🔥`, body: names(rest.map(g => g.b), 4), url: "./?go=disc&m=mine", tag: "ann-more" }, d);
      sent += rang;
      // No phone rang: email the bucket list ones instead.
      if (!rang) { const bl = groups.filter(g => bucket.has(C.normBand(g.b))); if (bl.length && emailOn(d.settings) && await send(u.id, "dates", datesEmail(bl, near))) { sent++; await new Promise(z => setTimeout(z, 600)); } }
      // The Sunday summary
      if (week.length) {
        const pickBand = r => { const c = r.l.filter(b => modeOf(C.normBand(b)) === "week"); return ["bucket", "follow", "seen"].map(f => c.find(b => from(C.normBand(b)) === f)).find(Boolean); };
        const order = { bucket: 0, follow: 1, seen: 2 }, bands = new Map(); for (const r of week) { const b = pickBand(r), k = C.normBand(b); if (!bands.has(k)) bands.set(k, { b, f: from(k) }); }
        const list = [...bands.values()].sort((a, b) => order[a.f] - order[b.f]), kinds = new Set(list.map(x => x.f)), who = kinds.has("bucket") ? "on your lists" : kinds.size > 1 ? "you follow or have seen" : kinds.has("follow") ? "you follow" : "you've seen";
        sent += await pushTo(u.id, "dates", { title: "New tour dates this week 🔥", body: `${week.length} new date${week.length > 1 ? "s" : ""}${near} from band${list.length > 1 ? "s" : ""} ${who}: ${names(list.map(x => x.b), 3)}.`, url: "./?go=disc&m=mine", tag: "ann-week" }, d);
      }
    } catch (e) { console.error("tour date alerts", u.id, e.message); }
    return sent;
  }
  // The states worth checking again during the day: wherever someone with right-away alerts can get to.
  async function states(){
    const users = await db.collection("users").get(), out = new Set();
    for (const u of users.docs) { const d = u.data() || {}, M = modes(d.settings), bl = keysOf(d.bucket).length; if (d.suspended) continue;
      if (!(d.pushOn === true ? (M.bucket === "now" && bl) || (M.follow === "now" && keysOf(d.follow).length) || M.seen === "now" : bl && emailOn(d.settings))) continue;
      const h = await db.doc(`users/${u.id}/prefs/home`).get(); for (const s of statesOf(h.exists ? h.data() : null)) out.add(s); }
    return [...out];
  }
  return { run, states };
};
module.exports = { make, modes, emailOn, datesEmail, reachFor, tourFilter };
