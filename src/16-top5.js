
/* ---------- Top 5 of the year ----------
   Each person ranks the five best nights of a year. Stored in users/{uid}/lists/top5 as
   { y: { "2026": { ids: [showId, ...best first], at: first saved (ms), upd: last change (ms) } } },
   readable by their crew (same people who can read their shows). The crew sees new picks in the feed and can
   compare lists. Picking is front and centre in December and January (for the year just ending); older years get
   a short notice on the Shows list when that year is picked. Crew picks follow their "ratings" privacy setting. */
const TOP5 = { mine: {}, loaded: false };
const T5_MAX = 5;
// The year being wrapped up: December for this year, January for last year.
function top5Year(){ const p = parse(todayISO); return p.m === 12 ? p.y : p.m === 1 ? p.y - 1 : 0; }
// A year can be picked once it's (nearly) over: any past year, or the year being wrapped up.
const t5Pickable = y => Number(y) < parse(todayISO).y || Number(y) === top5Year();
const t5Cands = y => S.shows.filter(s => countsAsShow(s) && !isUpcoming(s) && (s.date || "").startsWith(String(y)));
const t5Entry = (map, y) => { const e = map && map[String(y)]; return e && Array.isArray(e.ids) && e.ids.length ? e : null; };
// Someone's picks for a year as shows, best first (missing or hidden shows dropped).
function top5Of(uid, y){
  if (!ME || uid === ME.uid) { const e = t5Entry(TOP5.mine, y); return e ? e.ids.map(id => S.shows.find(s => s.id === id)).filter(Boolean) : []; }
  const f = FR[uid]; if (!f || !t5Visible(f)) return [];
  const e = t5Entry(f.top5, y); return e ? e.ids.map(id => (f.shows || []).find(s => s.id === id)).filter(Boolean) : [];
}
const t5Visible = f => !!f && canSee(settingsOf(f), "ratings", f);
const t5Years = map => Object.keys(map || {}).filter(y => t5Entry(map, y)).sort().reverse();
function watchMyTop5(){
  TOP5.mine = {}; TOP5.loaded = false;
  UNSUBS.push(onSnapshot(doc(fdb, "users", ME.uid, "lists", "top5"), snap => {
    TOP5.mine = (snap.exists() && snap.data().y) || {}; TOP5.loaded = true;
    if (!S.open && !$("#modalRoot").innerHTML && ["home", "stats", "shows", "crew"].includes(S.tab)) renderTab();
  }, () => { TOP5.loaded = true; }));
}
function watchFriendTop5(f){
  try { f.unsubT && f.unsubT(); } catch (_) {}
  f.unsubT = onSnapshot(doc(fdb, "users", f.uid, "lists", "top5"), snap => { f.top5 = (snap.exists() && snap.data().y) || {}; rerenderSoft(); }, () => { f.top5 = {}; });
}
// The crew members (plus you) who picked a year, each with their list.
function t5Board(y){
  const me = ME ? [{ uid: ME.uid, me: true, name: PROFILE.name || "You", handle: PROFILE.handle || "", photo: PROFILE.photoURL || "", list: top5Of(ME.uid, y) }] : [];
  const crew = friendList().map(f => ({ uid: f.uid, name: f.name, handle: f.handle, photo: f.photo, list: top5Of(f.uid, y) }));
  return [...me, ...crew].filter(p => p.list.length);
}
const t5Line = s => [s.venue, fmtDate(s.date)].filter(Boolean).join(" · ");
const t5Who = p => p.me ? "You" : esc(personLabel(p.uid, "@" + p.handle));
// How one list lines up against another: same night (same date and venue or band) or the same headliner.
function t5Match(s, other){
  const n = other.findIndex(o => sameShow(s, o)); if (n >= 0) return { night: true, rank: n + 1 };
  const b = other.findIndex(o => normBand(headline(o)) === normBand(headline(s))); return b >= 0 ? { band: true, rank: b + 1 } : null;
}
function t5Score(a, b){
  if (!a.length || !b.length) return null;
  let nights = 0, bands = 0; for (const s of a) { const m = t5Match(s, b); if (m && m.night) nights++; else if (m) bands++; }
  return { nights, bands, pct: Math.min(100, Math.round((nights * 2 + bands) / (2 * Math.min(a.length, b.length)) * 100)) };
}

/* ----- Picking ----- */
const T5P = { y: 0, ids: [], q: "" };
function openTop5Pick(y){
  y = String(y); const cands = t5Cands(y);
  if (!cands.length) { toast(`No shows logged in ${y} yet.`); return; }
  const e = t5Entry(TOP5.mine, y); T5P.y = y; T5P.q = ""; T5P.ids = e ? e.ids.filter(id => cands.some(s => s.id === id)) : [];
  drawTop5Pick();
}
function drawTop5Pick(){
  const y = T5P.y, cands = t5Cands(y).sort((a, b) => (Number(b.rating) || 0) - (Number(a.rating) || 0) || (b.date || "").localeCompare(a.date || "")), max = Math.min(T5_MAX, cands.length);
  const byId = id => cands.find(s => s.id === id), skull = r => r ? `<span class="skulls">${[1,2,3,4,5].map(i => SKULLV(r, i)).join("")}</span>` : "";
  const slots = Array.from({ length: max }, (_, i) => { const s = byId(T5P.ids[i]);
    return s ? `<li class="t5slot on"><span class="t5n">${i + 1}</span><span class="t5t"><b>${esc(headline(s))}</b><span class="ro">${esc(t5Line(s))}</span></span>
      <span class="t5mv"><button class="t5ic" data-t5up="${i}" ${i ? "" : "disabled"} aria-label="Move ${esc(headline(s))} up">▲</button><button class="t5ic" data-t5dn="${i}" ${i < T5P.ids.length - 1 ? "" : "disabled"} aria-label="Move ${esc(headline(s))} down">▼</button><button class="t5ic" data-t5rm="${i}" aria-label="Take ${esc(headline(s))} off your top 5">✕</button></span></li>`
      : `<li class="t5slot"><span class="t5n">${i + 1}</span><span class="ro">${i === T5P.ids.length ? "Tap a show below" : "Empty"}</span></li>`; }).join("");
  const rows = cands.map(s => { const r = T5P.ids.indexOf(s.id);
    return `<button class="t5row${r >= 0 ? " on" : ""}" data-t5tog="${esc(s.id)}" data-t5txt="${esc([headline(s), ...lineup(s), s.venue, s.city].join(" ").toLowerCase())}" aria-pressed="${r >= 0}">
      <span class="t5badge">${r >= 0 ? r + 1 : ""}</span><span class="t5t"><b>${esc(headline(s))}</b><span class="ro">${esc(t5Line(s))}</span></span>${skull(Number(s.rating))}</button>`; }).join("");
  const full = T5P.ids.length >= max, root = $("#modalRoot");
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Your top 5 of ${y}"><div class="mbox t5box">
    <h3>Your top ${max} of ${y}</h3>
    <div class="ro">${cands.length < T5_MAX ? `You logged ${cands.length} show${cands.length > 1 ? "s" : ""} in ${y}, so rank ${cands.length > 1 ? "them" : "it"}.` : "Tap your five best nights, best first. Use the arrows to reorder."} Your crew sees your picks and can compare theirs.</div>
    <ol class="t5slots">${slots}</ol>
    ${cands.length > 8 ? `<input class="search" id="t5q" type="search" placeholder="Find a show in ${y}…" aria-label="Find a show" value="${esc(T5P.q)}">` : ""}
    <div class="lbl">${full ? "Your top " + max + " is full. Tap a pick to take it off." : `Your ${y} shows · ${cands.length}`}</div>
    <div class="t5rows">${rows}</div>
    <div class="mbtns"><button class="btn ghost" data-t5close>Cancel</button>${t5Entry(TOP5.mine, y) ? `<button class="btn ghost" data-t5clear>Clear</button>` : ""}<button class="btn red" data-t5save ${T5P.ids.length ? "" : "disabled"}>Save${T5P.ids.length && T5P.ids.length < max ? ` ${T5P.ids.length} of ${max}` : ""}</button></div></div></div>`;
  t5Filter();
}
function t5Filter(){ const q = T5P.q.trim().toLowerCase(); document.querySelectorAll("#modalRoot [data-t5tog]").forEach(b => { b.hidden = !!q && !b.dataset.t5txt.includes(q); }); }
async function saveTop5(clear){
  const y = T5P.y, prev = t5Entry(TOP5.mine, y), now = Date.now(), ids = clear ? [] : T5P.ids.slice(0, T5_MAX);
  const entry = { ids, at: (prev && prev.at) || (TOP5.mine[y] && TOP5.mine[y].at) || now, upd: now };
  const before = TOP5.mine[y]; TOP5.mine = { ...TOP5.mine, [y]: entry }; $("#modalRoot").innerHTML = "";
  try { await setDoc(doc(fdb, "users", ME.uid, "lists", "top5"), { y: { [y]: entry } }, { merge: true }); }
  catch (e) { TOP5.mine = { ...TOP5.mine, [y]: before }; handleWriteErr(e); return; }
  renderTab();
  if (clear) toast(`Top 5 of ${y} cleared`);
  else toast(prev ? `Top 5 of ${y} updated` : friendList().length ? `Top 5 of ${y} saved. It's in your crew's feed now.` : `Top 5 of ${y} saved.`, 4000);
}

/* ----- One person's list, compared with yours, and the whole crew's picks ----- */
function openTop5View(uid, y){
  y = String(y); const root = $("#modalRoot"), mine = top5Of(ME.uid, y), board = t5Board(y);
  const other = uid && uid !== ME.uid ? board.find(p => p.uid === uid) || (FR[uid] ? { uid, name: FR[uid].name, handle: FR[uid].handle, photo: FR[uid].photo, list: [] } : null) : null;
  const col = (p, vs) => `<div class="t5col"><div class="lbl">${p.me ? "Your picks" : t5Who(p)}</div>${p.list.length ? `<ol class="t5ol">${p.list.map((s, i) => { const m = vs && vs.length ? t5Match(s, vs) : null;
      return `<li class="${m ? (m.night ? "hit" : "near") : ""}"><span class="t5n">${i + 1}</span><span class="t5t"><b>${esc(headline(s))}</b><span class="ro">${esc(t5Line(s))}</span>${m ? `<span class="chip ${m.night ? "tog" : "up"}">${m.night ? "Same night" : "Same band"}${p.me ? ` · their #${m.rank}` : ` · your #${m.rank}`}</span>` : !p.me && sameAny(s, S.shows) ? `<span class="chip">You were there</span>` : ""}</span></li>`; }).join("")}</ol>`
      : p.me ? `<div class="ro">You haven't picked yours yet.</div>${t5Pickable(y) && t5Cands(y).length ? `<button class="btn red sm" data-t5pick="${y}">Pick your top 5</button>` : ""}` : `<div class="ro">No picks yet.</div>`}</div>`;
  let top = "";
  if (other) {
    const sc = t5Score(mine, other.list), you = { me: true, list: mine };
    top = `<div class="t5vs">${sc ? `<div class="t5match"><b class="num">${sc.pct}%</b><span>Top 5 match<span class="ro">${sc.nights ? `${sc.nights} night${sc.nights > 1 ? "s" : ""} in both lists` : "No nights in both lists"}${sc.bands ? ` · ${sc.bands} more with the same headliner` : ""}</span></span></div>` : ""}
      <div class="t5cols">${col(you, other.list)}${col(other, mine)}</div></div>`;
  } else top = `<div class="t5cols one">${col({ me: true, list: mine })}</div>`;
  // The crew's picks: who picked, bands and nights more than one of you put in a top 5.
  const ppl = board.filter(p => !other || (p.uid !== other.uid && !p.me));
  const bandN = new Map(), nightN = [];
  for (const p of board) { const seen = new Set();
    for (const s of p.list) { const k = normBand(headline(s)); if (!seen.has(k)) { seen.add(k); const e = bandN.get(k) || { name: headline(s), who: [] }; e.who.push(p); bandN.set(k, e); }
      const g = nightN.find(x => sameShow(x.s, s)); if (g) { if (!g.who.includes(p)) g.who.push(p); } else nightN.push({ s, who: [p] }); } }
  const shared = arr => arr.filter(x => x.who.length > 1).sort((a, b) => b.who.length - a.who.length).slice(0, 6);
  const names = who => who.map(t5Who).join(", ");
  const waiting = friendList().filter(f => t5Visible(f) && !top5Of(f.uid, y).length && (f.shows || []).some(s => !isUpcoming(s) && (s.date || "").startsWith(y))).length;
  const crewSec = `<section class="t5crew"><h4>Your crew's top 5s</h4>
    ${ppl.length ? `<div class="t5ppl">${ppl.map(p => `<div class="t5p">${avatar(p.photo, p.name, "sm")}<span class="t5t"><b>${t5Who(p)}</b><span class="ro">#1 ${esc(headline(p.list[0]))}</span></span>${p.me ? "" : `<button class="btn sm" data-t5cmp="${esc(p.uid)}|${y}">Compare</button>`}</div>`).join("")}</div>` : `<div class="ro">${other ? "Nobody else in your crew has picked yet." : "Nobody in your crew has picked yet."}</div>`}
    ${waiting ? `<div class="ro">${waiting} more in your crew saw shows in ${y} but haven't picked.</div>` : ""}
    ${shared([...bandN.values()]).length ? `<div class="lbl">Bands in more than one top 5</div><div class="rank">${shared([...bandN.values()]).map(x => `<div class="row"><span class="n">${esc(x.name)} <span class="ro">· ${names(x.who)}</span></span><span class="num lbl" style="color:var(--bone)">${x.who.length}</span></div>`).join("")}</div>` : ""}
    ${shared(nightN).length ? `<div class="lbl">Nights more than one of you picked</div><div class="rank">${shared(nightN).map(x => `<div class="row"><span class="n">${esc(headline(x.s))} <span class="ro">· ${esc(t5Line(x.s))} · ${names(x.who)}</span></span><span class="num lbl" style="color:var(--bone)">${x.who.length}</span></div>`).join("")}</div>` : ""}</section>`;
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Top 5 of ${y}"><div class="mbox t5box wide">
    <h3>Top 5 of ${y}</h3>${other ? `<div class="ro">You vs ${t5Who(other)}</div>` : ""}
    ${top}${friendList().length ? crewSec : ""}
    <div class="mbtns"><button class="btn ghost" data-t5close>Close</button>${mine.length && t5Pickable(y) ? `<button class="btn" data-t5pick="${y}">Edit yours</button>` : ""}</div></div></div>`;
}

/* ----- Where it shows up ----- */
// Home, December and January: pick your top 5, or yours plus how many of your crew have picked.
function top5Home(){
  const y = top5Year(); if (!y || !ME) return ""; let gone = false; try { gone = localStorage.getItem("pitlog.t5gone") === String(y); } catch (_) {}
  const n = t5Cands(y).length; if (gone || !n || !TOP5.loaded) return "";
  const mine = top5Of(ME.uid, y), crewN = t5Board(y).filter(p => !p.me).length;
  const crewTxt = crewN ? `${crewN} of your crew ${crewN > 1 ? "have" : "has"} picked` : friendList().length ? "None of your crew have picked yet" : "";
  if (!mine.length) return `<section class="t5home"><button class="wrapbtn t5cta" data-t5pick="${y}"><span class="lbl">Your ${y}</span><b>Pick your top 5</b><span>${n < T5_MAX ? `Rank your ${n} show${n > 1 ? "s" : ""}` : `The five best of your ${n} shows`}, best first. Your crew sees your picks and you can compare lists${crewTxt ? ` · ${crewTxt}` : ""} ›</span></button><button class="linkbtn" data-t5gone="${y}">Hide</button></section>`;
  return `<section class="t5home on"><div class="t5hhead"><span class="lbl">Your top 5 of ${y}</span><button class="linkbtn" data-t5pick="${y}">Edit</button><button class="linkbtn" data-t5gone="${y}">Hide</button></div>
    <ol class="t5ol mini">${mine.map((s, i) => `<li><span class="t5n">${i + 1}</span><span class="t5t"><b>${esc(headline(s))}</b><span class="ro">${esc(t5Line(s))}</span></span></li>`).join("")}</ol>
    ${friendList().length ? `<button class="linkbtn t5more" data-t5view="${y}">${crewTxt}. ${crewN ? "Compare picks ›" : "See the crew board ›"}</button>` : ""}</section>`;
}
// Stats overview: the picked year's list, or a way to pick it.
function top5Stats(yr){
  if (!ME || !TOP5.loaded) return ""; const mine = top5Of(ME.uid, yr);
  if (mine.length) return `<section class="t5stat"><h2>Top 5 of ${yr}</h2><ol class="t5ol mini">${mine.map((s, i) => `<li><span class="t5n">${i + 1}</span><span class="t5t"><b>${esc(headline(s))}</b><span class="ro">${esc(t5Line(s))}</span></span></li>`).join("")}</ol>
    <div class="tagrow">${friendList().length ? `<button class="btn sm" data-t5view="${yr}">Compare with your crew</button>` : ""}<button class="btn ghost sm" data-t5pick="${yr}">Edit</button></div></section>`;
  return t5Pickable(yr) && t5Cands(yr).length ? `<section class="t5stat"><h2>Top 5 of ${yr}</h2><div class="ro">Rank the best nights of ${yr}. Your crew sees your picks and can compare theirs.</div><div class="tagrow"><button class="btn red sm" data-t5pick="${yr}">Pick your top 5</button></div></section>` : "";
}
// Shows list on a past year that hasn't been ranked: one short line, dismissable per year.
function top5Notice(){
  const y = S.listYear; if (!ME || !TOP5.loaded || yearScroll() || y === "all" || !t5Pickable(y) || Number(y) === top5Year() || top5Of(ME.uid, y).length) return "";
  let no = []; try { no = JSON.parse(localStorage.getItem("pitlog.t5no") || "[]"); } catch (_) {}
  if (no.includes(String(y)) || t5Cands(y).length < 2) return "";
  return `<div class="t5note"><span>Rank your top 5 of ${esc(y)}?</span><button class="linkbtn" data-t5pick="${esc(y)}">Pick them ›</button><button class="t5ic" data-t5no="${esc(y)}" aria-label="Not now">✕</button></div>`;
}
// A crew member's profile: their latest top 5, with Compare.
function top5Friend(f){
  if (!t5Visible(f)) return ""; const y = t5Years(f.top5).find(yy => top5Of(f.uid, yy).length); if (!y) return "";
  const list = top5Of(f.uid, y), mine = top5Of(ME.uid, y);
  return `<section class="sect t5prof"><h3>Top 5 of ${y}</h3><ol class="t5ol mini">${list.map((s, i) => { const m = mine.length ? t5Match(s, mine) : null;
    return `<li><span class="t5n">${i + 1}</span><span class="t5t"><b>${esc(headline(s))}</b><span class="ro">${esc(t5Line(s))}</span>${m ? `<span class="chip ${m.night ? "tog" : "up"}">${m.night ? "Same night" : "Same band"} · your #${m.rank}</span>` : ""}</span></li>`; }).join("")}</ol>
    <div class="tagrow"><button class="btn sm" data-t5cmp="${esc(f.uid)}|${y}">${mine.length ? "Compare with yours" : "Compare"}</button></div></section>`;
}
// Crew feed: "picked their top 5 of 2026", with the list and how it lines up with yours.
function top5FeedItems(){
  const out = [];
  for (const f of friendList()) { if (!t5Visible(f)) continue;
    for (const y of t5Years(f.top5)) { const e = f.top5[y], list = top5Of(f.uid, y); if (!list.length || !Number(e.at)) continue;
      out.push({ top5: true, kinds: ["top5"], kind: "top5", year: y, list, at: Number(e.at), f, who: [f], s: list[0] }); } }
  return out;
}
function top5FeedRow(item){
  const { f, year: y, list, at } = item, mine = top5Of(ME.uid, y), sc = t5Score(mine, list), key = `${f.uid}__top5-${y}`;
  const c = SOC.get(key), open = FEED_OPEN.has(key);
  return `<article class="fitem t5item">${avatar(f.photo, f.name, "sm")}
    <div class="fmain t5fmain"><div class="fwho"><b>${esc(personLabel(f.uid, "@" + f.handle))}</b> picked their top ${list.length} of ${esc(y)}${at ? ` <span class="ro">· ${esc(relTime(at))}</span>` : ""}</div>
      <ol class="t5ol mini">${list.map((s, i) => { const m = mine.length ? t5Match(s, mine) : null;
        return `<li><span class="t5n">${i + 1}</span><button class="t5t t5open" data-fopen="${esc(f.uid)}|${esc(s.id)}"><b>${esc(headline(s))}</b><span class="ro">${esc(t5Line(s))}</span></button>${m ? `<span class="chip ${m.night ? "tog" : "up"}">${m.night ? "In your top 5" : "Same band"} · #${m.rank}</span>` : sameAny(s, S.shows) ? `<span class="chip">You were there</span>` : ""}</li>`; }).join("")}</ol>
      <div class="tagrow">${sc ? `<span class="ro t5pct"><b class="bone">${sc.pct}%</b> match with yours</span><button class="chip catadd" data-t5cmp="${esc(f.uid)}|${esc(y)}">Compare</button>` : t5Pickable(y) && t5Cands(y).length ? `<button class="chip catadd" data-t5pick="${esc(y)}">Pick yours to compare</button>` : `<button class="chip catadd" data-t5cmp="${esc(f.uid)}|${esc(y)}">See the crew's picks</button>`}</div></div>
    <div class="fsoc" data-soc="${esc(key)}">${hornsBtn(key, c)}<button class="fcm${open ? " on" : ""}" data-fcmt="${esc(key)}" aria-expanded="${open}"><span>💬</span><b>${c && c.comments.length || ""}</b></button><span class="likers ro">${c && c.likes.length ? "🤘 " + esc(likeNames(c)) : ""}</span></div>
    ${open ? `<div class="fthread" data-thread="${esc(key)}"><div class="cmlist">${c ? commentHTML(key, c) : `<div class="ro">Loading…</div>`}</div><div class="cform"><input class="fin" data-fin="${esc(key)}" maxlength="500" placeholder="Say something…" aria-label="Write a comment"><button class="btn red" data-fpost="${esc(key)}">Post</button></div></div>` : ""}
  </article>`;
}

document.addEventListener("click", e => {
  if (e.target.classList && e.target.classList.contains("modal") && e.target.querySelector(".t5box")) { $("#modalRoot").innerHTML = ""; return; }
  const b = e.target.closest && e.target.closest("[data-t5pick],[data-t5view],[data-t5cmp],[data-t5gone],[data-t5no],[data-t5tog],[data-t5up],[data-t5dn],[data-t5rm],[data-t5save],[data-t5clear],[data-t5close]"); if (!b || !ME) return;
  const d = b.dataset;
  if (d.t5pick) { e.preventDefault(); e.stopPropagation(); openTop5Pick(d.t5pick); }
  else if (d.t5view) { e.preventDefault(); e.stopPropagation(); openTop5View(null, d.t5view); }
  else if (d.t5cmp) { e.preventDefault(); e.stopPropagation(); const [uid, y] = d.t5cmp.split("|"); ensureFriendFull(uid); openTop5View(uid, y); }
  else if (d.t5gone) { try { localStorage.setItem("pitlog.t5gone", d.t5gone); } catch (_) {} renderTab(); toastUndo("Top 5 hidden from Home. It's still on Stats.", () => { try { localStorage.removeItem("pitlog.t5gone"); } catch (_) {} renderTab(); }); }
  else if (d.t5no) { try { const no = JSON.parse(localStorage.getItem("pitlog.t5no") || "[]"); no.push(d.t5no); localStorage.setItem("pitlog.t5no", JSON.stringify(no)); } catch (_) {} renderTab(); }
  else if (d.t5tog) { const i = T5P.ids.indexOf(d.t5tog), max = Math.min(T5_MAX, t5Cands(T5P.y).length);
    if (i >= 0) T5P.ids.splice(i, 1); else if (T5P.ids.length < max) T5P.ids.push(d.t5tog); else { toast(`Your top ${max} is full. Take one off first.`); return; }
    const sc = $("#modalRoot .mbox").scrollTop; drawTop5Pick(); $("#modalRoot .mbox").scrollTop = sc; }
  else if (d.t5up || d.t5dn) { const i = Number(d.t5up || d.t5dn), j = d.t5up ? i - 1 : i + 1; if (j < 0 || j >= T5P.ids.length) return; [T5P.ids[i], T5P.ids[j]] = [T5P.ids[j], T5P.ids[i]]; const sc = $("#modalRoot .mbox").scrollTop; drawTop5Pick(); $("#modalRoot .mbox").scrollTop = sc; }
  else if (d.t5rm) { T5P.ids.splice(Number(d.t5rm), 1); const sc = $("#modalRoot .mbox").scrollTop; drawTop5Pick(); $("#modalRoot .mbox").scrollTop = sc; }
  else if ("t5save" in d) saveTop5(false);
  else if ("t5clear" in d) saveTop5(true);
  else if ("t5close" in d) $("#modalRoot").innerHTML = "";
}, true);
document.addEventListener("input", e => { if (e.target.id === "t5q") { T5P.q = e.target.value; t5Filter(); } });
