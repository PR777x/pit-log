
/* ---------- Home ----------
   Order on the page: next show (header strip) or tonight's card, the crew's top 5s (December and January), things for
   you (swipe cards), what your crew's up to, your recap, shows just announced near you, and a look back. Every section
   has a stand-in for when there's nothing in it, so nobody lands on a blank page.
   The pages behind it (recap, foryou, crewfeed, whosin, likes, newshows, tags) are screens of their own: phone back or
   "‹ Home" returns to the spot you left. */
const HOME_TABS = new Set(HOME_TABS0);
const HOME_DRAW = { home: () => renderHome(), recap: () => renderRecap(), foryou: () => renderForYou(), crewfeed: () => renderCrewFeed(), whosin: () => renderWhosIn(), likes: () => renderLikes(), newshows: () => renderNewShows(), tags: () => renderTags() };
// Redraw whichever Home screen is showing (used when something on it changed). Patched in place, so nothing jumps.
function redrawHome(){ if (HOME_TABS.has(S.tab)) patchRender(HOME_DRAW[S.tab]); }
function openHome(tab){ S.tab = tab; renderTab(); window.scrollTo(0, 0); }
function drawHomePage(html){
  // A row you haven't swiped stays at its start when new cards arrive in front (the browser would keep the old first card in view).
  const rows = [...document.querySelectorAll("#view .hstrip, #view .hfaces, #view .t5faces")].filter(x => x.scrollLeft < 4);
  $("#view").innerHTML = html;
  for (const x of rows) if (x.isConnected && x.scrollLeft) x.scrollLeft = 0;
  document.querySelectorAll("#view [data-soc]").forEach(el => { const k = el.dataset.soc; if (!SOC.get(k) && !HSOC.has(k)) { HSOC.add(k); loadSocial(k).then(() => paintSocial(k)).catch(() => {}).finally(() => HSOC.delete(k)); } });
}
const HSOC = new Set();

const HIC = { cal: "M4 6h16v14H4zM4 10.5h16M8 3v4M16 3v4", cam: "M4 7.5h4L9.5 5h5L16 7.5h4V19H4zM12 16.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4z", note: "M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z", star: "M12 4l2.4 5 5.6.8-4 3.9.9 5.5-4.9-2.6-4.9 2.6.9-5.5-4-3.9 5.6-.8z", clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3.5 2", check: "M5 12.5l4.5 4.5L19 7.5", chat: "M4 5h16v11H11l-4 4v-4H4z",
  ticket: "M3 7a2 2 0 0 0 2-2h14a2 2 0 0 0 2 2v3a2 2 0 0 0 0 4v3a2 2 0 0 0-2 2H5a2 2 0 0 0-2-2v-3a2 2 0 0 0 0-4zM14 5v14", near: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.5 8.5l-2 5-5 2 2-5z", stats: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  crew: "M9 4.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M17 6.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2zM15.5 14.2A5 5 0 0 1 21 19", plus: "M12 5v14M5 12h14", back: "M15 5l-7 7 7 7", fwd: "M9 5l7 7-7 7", phone: "M8 2.5h8a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2zM10.5 18.5h3" };
const hic = (n, s = 20, w = 1.9) => `<svg class="hic" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${HIC[n]}"/></svg>`;
const skullRow = r => r ? `<span class="skulls" aria-label="${fmtRating(r)} skulls">${[1, 2, 3, 4, 5].map(i => SKULLV(r, i)).join("")}</span>` : "";
const hh = (title, right) => `<div class="hsh"><h2 class="hh2">${title}</h2>${right || ""}</div>`;
const seeAll = (attr, label) => `<button type="button" class="hmore" ${attr}>${label || "See all"}</button>`;
// The screen you came from ("" when there isn't one).
const prevTab = () => { try { return JSON.parse(NAV.stack[NAV.stack.length - 1] || "[]")[0] || ""; } catch (_) { return ""; } };
const homeBack = right => `<div class="hbar"><button type="button" class="backlink" data-hback>${hic("back", 18, 2.2)}${HOME_TABS.has(prevTab()) && prevTab() !== "home" ? "Back" : "Home"}</button>${right || ""}</div>`;
const homePage = (title, sub, body, right) => `<div class="hpage">${homeBack(right)}<h2 class="hh1">${title}</h2>${sub ? `<div class="hsub">${sub}</div>` : ""}${body}</div>`;
const ago1 = n => `${n} year${n > 1 ? "s" : ""} ago`;
const dayDate = iso => { const p = parse(iso); return p.y ? `${DAYS[p.dt.getDay()]}, ${MONTHS[p.m - 1]} ${p.d}` : ""; };
const daysTo = iso => Math.round((parse(iso).dt - parse(todayISO).dt) / 864e5);
const sentence = s => s.charAt(0).toUpperCase() + s.slice(1);

/* ----- What's worth showing ----- */
const pastShows = () => sorted().filter(countsAsShow).reverse();
const rateWaiting = () => S.shows.filter(x => countsAsShow(x) && x.date && x.date < todayISO && !(Number(x.rating) > 0) && daysTo(x.date) >= -21).sort((a, b) => b.date.localeCompare(a.date));
function otdList(){ const md = todayISO.slice(5), y = parse(todayISO).y; return S.shows.filter(s => s.date && s.date.slice(5) === md && parse(s.date).y < y && !s.cancelled).sort((a, b) => a.date.localeCompare(b.date)).map(s => ({ s, n: y - parse(s.date).y })); }
const extraList = () => friendList().flatMap(f => (f.shows || []).filter(s => { const x = extraOf(s); return x && (x.n > 0 || (x.to || []).includes(ME.uid)); }).map(s => ({ f, s, x: extraOf(s) }))).sort((a, b) => a.s.date.localeCompare(b.s.date));
const festWaiting = () => S.shows.filter(s => festPending(s) && s.date >= L_addDaysISO(todayISO, -180)).sort((a, b) => b.date.localeCompare(a.date))[0] || null;
const yearCount = y => S.shows.filter(s => countsAsShow(s) && (s.date || "").startsWith(String(y))).length;

/* Cards for you. Each is also a row on the For you page:
   { k, ic or f (a face), top, big, act: the small card; attr: where a tap goes; rt, rs: the row's two lines; g: "you" (new for you), "look" (worth a look) or "back" (look back) } */
function homeCards(){
  const out = [], add = c => out.push(c), today = showsToday()[0], { inc, fam } = needsYou();
  for (const r of inc.slice(0, 1)) { const q = person(r.from, r.fromName, r.fromHandle, r.fromPhoto), nm = q.name || "@" + q.handle; add({ k: "req", f: q, top: "Crew request", big: nm.split(" ")[0], act: inc.length > 1 ? `And ${inc.length - 1} more` : "Let them in?", attr: `data-gotab="inbox"`, rt: `${nm} wants in your crew`, rs: inc.length > 1 ? `And ${inc.length - 1} more` : `@${q.handle}`, g: "you" }); }
  for (const f of fam.slice(0, 1)) add({ k: "fam", f, top: "Crew Family", big: crewLabel(f), act: "Link your logs?", attr: `data-gotab="inbox"`, rt: `${f.name || "@" + f.handle} wants to link logs`, rs: "Shows either of you add land in both", g: "you" });
  const late = rateWaiting(), lead = homeLead();
  for (const s of late.slice(0, 2)) add({ k: "rate:" + s.id, ic: "star", top: "You were there", big: headline(s), act: "How was it?", attr: `data-rateopen="${esc(s.id)}"`, rt: `How was ${headline(s)}?`, rs: [shortDate(s.date), s.venue].filter(Boolean).join(" · "), g: "you" });
  const tags = tagInbox();
  if (tags.length) { const x = tags[0], n = tags.length - 1, up = isUpcoming(x.s), more = n ? ` · ${n} more` : "";
    add({ k: "tags", f: x.f, top: `${crewLabel(x.f)} tagged you`, big: headline(x.s) || "A show", act: (x.kind === "media" ? "In a photo" : x.stage === "add" ? "Add it to your log" : up ? "You going?" : "Were you there?") + more, attr: `data-hp="tags"`, rt: `${crewLabel(x.f)} tagged you at ${headline(x.s) || "a show"}`, rs: n ? `And ${n} more` : fmtDate(x.s.date), g: "you" }); }
  const nw = homeNew(), near = nw.area && !nw.area.philly ? "Near you" : "Around Philly";
  if (nw.area && nw.n) add({ k: "new", ic: "near", top: near, big: `${nw.n} new show${nw.n > 1 ? "s" : ""}`, act: "Take a look", attr: `data-hp="newshows"`, rt: `${nw.n} new show${nw.n > 1 ? "s" : ""} ${nw.area.philly ? "around Philly" : "near you"}`, rs: nw.list.slice(0, 2).map(r => headline(r.sh)).join(", ") + (nw.n > 2 ? " and more" : ""), g: "look" });
  for (const { f, s, x } of extraList().slice(0, 2)) { const yours = (x.to || []).includes(ME.uid); add({ k: "ex:" + s.id, f, top: yours ? "It's yours" : `${crewLabel(f)} has a spare`, big: headline(s) || "A show", act: yours ? `From ${crewLabel(f)}` : "Ask for it", attr: `data-fopen="${esc(f.uid)}|${esc(s.id)}"`, rt: yours ? `${crewLabel(f)}'s ${headline(s)} ticket is yours` : `${crewLabel(f)} has a spare ${headline(s)} ticket`, rs: [shortDate(s.date), x.note ? `“${x.note}”` : s.venue].filter(Boolean).join(" · "), g: "you", warm: true }); }
  for (const c of liveChats().filter(c => chatAhead(c) ? chatUnread(c) || c.date <= dayAfter(todayISO, 7) : chatUnread(c) && !CHATP.mute[c.id]).sort((a, b) => chatUnread(b) - chatUnread(a)).slice(0, 2)) { const un = chatUnread(c), l = c.last && !BLK.mine.has(c.last.uid) ? c.last : null;
    add({ k: "chat:" + c.id, ic: "chat", top: "Show chat", big: headline(c) || "Tonight", act: un ? "New messages" : c.date === todayISO ? "Tonight" : "Open the chat", attr: `data-chatgo="${esc(c.id)}"`, rt: `${headline(c) || "Show"} chat`, rs: l ? `${chatName(c, l.uid)}: ${l.text}` : `${(c.members || []).length} going`, dot: un, g: "you" }); }
  for (const p of plansWaiting().slice(0, 2)) { const f = FR[p.by], going = (p.answers || {})[p.by] === "going", nm = f ? crewLabel(f) : "@" + (p.byHandle || "crew");
    add({ k: "plan:" + p.id, f: f || { name: p.byName || p.byHandle }, top: going ? `${nm}'s going` : `${nm} asked`, big: headline(p) || "A show", act: "You in?", attr: `data-hplan="${esc(p.id)}"`, rt: `${headline(p) || "A show"}: you in?`, rs: [going ? `${nm}'s going` : `${nm} asked`, shortDate(p.date), p.venue].filter(Boolean).join(" · "), g: "you" }); }
  const fw = festWaiting(); if (fw) add({ k: "fest", ic: "check", top: "Your festival", big: headline(fw), act: "Who did you see?", attr: `data-open="${esc(fw.id)}"`, rt: `Who did you see at ${headline(fw)}?`, rs: "Tick the bands so they count in your stats", g: "you" });
  if (today) out.sort((a, b) => (String(b.k).startsWith("chat:") ? 1 : 0) - (String(a.k).startsWith("chat:") ? 1 : 0));
  // Always something here: memories, bands and the year fill in when there's little new.
  const fill = [], past = pastShows();
  for (const { s, n } of otdList().slice(0, 2)) fill.push({ k: "otd:" + s.id, ic: "clock", top: ago1(n), big: headline(s) || "A show", act: "Look back", attr: `data-otd="${esc(s.id)}"`, rt: `On this day: ${headline(s) || "a show"}`, rs: [ago1(n), s.venue].filter(Boolean).join(" · "), g: "back" });
  if (!friendList().length && past.length) fill.push({ k: "invite", ic: "crew", top: `You saw ${headline(past[0])}`, big: "Who with?", act: "Send an invite", attr: "data-invite", rt: `Who was with you at ${headline(past[0])}?`, rs: "Send them an invite to your crew", g: "look" });
  const gs = gettingStarted(); if (gs) fill.push(gs);
  if (!nw.area) fill.push({ k: "area", ic: "near", top: "Near you", big: "Find shows", act: "Set your area", attr: "data-harea", rt: "Find shows near you", rs: "Add your ZIP. Only you can see it", g: "look" });
  const likes = youMightLike(); if (likes.length) fill.push({ k: "like", ic: "star", top: "You might like", big: likes[0].name, act: likes.length > 1 ? `And ${likes.length - 1} more` : "See why", attr: `data-hp="likes"`, rt: "Bands you might like", rs: likes[0].name + (likes.length > 1 ? ` and ${likes.length - 1} more` : ""), g: "look" });
  const wy = wrapYear(), wn = wy ? yearCount(wy) : 0; if (wn) fill.push({ k: "year", ic: "stats", top: `Your ${wy}`, big: "Year in review", act: "See your cards", attr: `data-wrapy="${wy}"`, rt: `Your ${wy} in review`, rs: `${wn} show${wn > 1 ? "s" : ""}. Top bands and your best night, to share`, g: "back" });
  const dup = friendList().length ? dupList()[0] : null; if (dup) fill.push({ k: "dup", f: dup.fl[0], top: `${crewLabel(dup.fl[0])} was there too`, big: headline(dup.s) || "A show", act: "Went together?", attr: `data-open="${esc(dup.s.id)}"`, rt: `Did you go to ${headline(dup.s) || "this one"} with ${crewLabel(dup.fl[0])}?`, rs: "You both logged it. Tag them so it shows", g: "look" });
  if (canInstallHere() && !tipHidden("install") && !gs) fill.push({ k: "install", ic: "phone", top: "On your phone", big: "Open like an app", act: "Show me how", attr: `data-hp="foryou"`, rt: "", rs: "", g: "" });
  if (fill.length + out.length < 3) {
    const best = past.filter(s => Number(s.rating) >= 4 && daysTo(s.date) < -60).sort((a, b) => Number(b.rating) - Number(a.rating) || b.date.localeCompare(a.date))[0];
    if (best) fill.push({ k: "best", ic: "star", top: "One of your best", big: headline(best), act: "Look back", attr: `data-otd="${esc(best.id)}"`, rt: `One of your best: ${headline(best)}`, rs: [fmtDate(best.date), best.venue].filter(Boolean).join(" · "), g: "back" });
    fill.push({ k: "disc", ic: "near", top: "What's coming", big: "Find a show", act: "Open Discover", attr: `data-gotab="disc"`, rt: "Find a show", rs: "Tours, bands and past nights in Discover", g: "look" });
  }
  return { you: out, fill, lead };
}
// New accounts: the next step of the Get started list, as a card. The whole list is on the For you page.
function gettingStarted(){
  if (!startChecklist()) return null; const st = gsSteps(), nx = st.find(x => !x[3]), done = st.filter(x => x[3]).length;
  return { k: "gs", ic: "check", top: "Get started", big: nx[1], act: `${done} of ${st.length} done`, attr: `data-hp="foryou"`, rt: "", rs: "", g: "" };
}
const homeCard = c => `<button type="button" class="hc${c.warm ? " warm" : ""}" data-key="${esc(c.k)}" ${c.attr}><span class="hct1">${c.f ? avatar(c.f.photo, c.f.name || c.f.handle, "sm") : hic(c.ic)}<span>${esc(c.top)}</span></span><span class="hcb">${esc(c.big)}</span><span class="hca">${c.dot ? `<i class="hdot" aria-hidden="true"></i>` : ""}${esc(c.act)}</span></button>`;
const homeRow = c => `<button type="button" class="hr${c.warm ? " warm" : ""}" data-key="${esc(c.k)}" ${c.attr}><span class="hri">${c.f ? avatar(c.f.photo, c.f.name || c.f.handle, "sm") : hic(c.ic, 22)}</span><span class="hrt"><b>${esc(c.rt)}</b><span class="ro">${esc(c.rs)}</span></span>${c.dot ? `<i class="hdot" aria-label="New"></i>` : ""}${hic("fwd", 18, 2)}</button>`;
const strip = cards => `<div class="hstrip" tabindex="0" role="group" aria-label="Swipe for more">${cards.map(homeCard).join("")}</div>`;

/* ----- The one big card, outside December and January (then the top 5 has that spot) ----- */
const HRATE = { id: "" }; // a show rated from this card stays up until you leave Home
const RATE_WORD = ["", "Rough night", "It was fine", "Good night", "Great night", "One of the best"];
function homeLead(){
  if (!S.shows.length) return { k: "first" };
  if (top5Shows()) return null;
  const held = HRATE.id && S.shows.find(s => s.id === HRATE.id), late = held || rateWaiting()[0]; if (late) return { k: "rate", s: late };
  const o = otdList()[0]; if (o) return { k: "otd", ...o };
  const last = pastShows()[0]; if (!friendList().length && last) return { k: "who", s: last };
  return null;
}
function leadCard(l){
  if (!l) return "";
  const box = (kick, title, sub, body) => `<section class="hlead"><span class="hkick">${esc(kick)}</span><h3>${esc(title)}</h3><div class="ro">${esc(sub)}</div>${body}</section>`;
  if (l.k === "first") return FEAT.setlist === false ? box("Start with one you remember", "Who have you seen live?", "Past or upcoming. Every show counts.", `<button type="button" class="btn red" data-gs="show">Log your first show</button>`)
    : `<section class="hlead"><span class="hkick">Start with one you remember</span><h3>Who have you seen live?</h3><div class="ro">Name a band and we'll find the night.</div><form class="hform" id="hFirst" autocomplete="off"><input class="search" id="hFirstIn" maxlength="80" placeholder="Band name" aria-label="Band name"><button class="btn red" type="submit">Find it</button></form><button type="button" class="linkbtn hlk" data-gs="show">Other ways to add shows</button></section>`;
  const s = l.s;
  if (l.k === "rate") { const r = Number(s.rating) || 0;
    return box("You were there", `How was ${headline(s) || "it"}?`, [dayDate(s.date), s.venue].filter(Boolean).join(" · "), `<div class="hskulls" role="group" aria-label="Rate the show">${[1, 2, 3, 4, 5].map(i => `<button type="button" data-hrate="${esc(s.id)}|${i}" aria-pressed="${r >= i - .5}" aria-label="${i} skull${i > 1 ? "s" : ""}">${SKULLV(r, i)}</button>`).join("")}</div>
      <div class="hleadf">${r ? `<b>${RATE_WORD[Math.ceil(r)]}</b><button type="button" class="hmore" data-rateopen="${esc(s.id)}">Rate the bands</button>` : `<span class="ro">Tap a skull to rate it</span>`}</div>`); }
  if (l.k === "otd") return box(`${sentence(ago1(l.n))} today`, headline(s) || "A show", [s.venue, s.city].filter(Boolean).join(" · "), `${skullRow(Number(s.rating))}<div class="hbtns"><button type="button" class="btn red" data-otd="${esc(s.id)}">Look back</button></div>`);
  return box(`You saw ${headline(s)}`, "Who was with you?", "Add them and every show you share links up.", `<div class="hbtns"><button type="button" class="btn red" data-invite>Share an invite</button><button type="button" class="btn ghost" data-crewadd>Find friends</button></div>`);
}

/* ----- Top 5 of the year: your crew's lists as a stack of cards, yours last ----- */
const T5D = { uid: "", dx: 0, out: 0, drag: false, id: null, x0: 0 };
// The year in the spotlight, when you have shows in it (0 = not now).
function top5Shows(){ const y = top5Year(); return y && ME && t5Cands(y).length ? y : 0; }
// A first go at your list: your best rated shows of the year.
function t5Guess(y){ return t5Cands(y).sort((a, b) => (Number(b.rating) || 0) - (Number(a.rating) || 0) || (b.date || "").localeCompare(a.date || "")).slice(0, T5_MAX); }
function deckPeople(y){
  const at = f => Number(((f.top5 || {})[String(y)] || {}).at) || 0;
  return [...friendList().filter(f => top5Of(f.uid, y).length).sort((a, b) => at(b) - at(a)).map(f => ({ uid: f.uid, f, list: top5Of(f.uid, y) })), { uid: ME.uid, me: true, list: top5Of(ME.uid, y) }];
}
const deckAt = ppl => Math.max(0, ppl.findIndex(p => p.uid === T5D.uid));
// Where card k sits. The top card follows your finger; past 70px (or an arrow) it flies off and goes to the back.
function deckPos(k, i, n){
  const p = ((k - i) % n + n) % n, q = T5D.out ? p - 1 : p;
  const tf = p === 0 ? (T5D.out ? `translateX(${T5D.out * 125}%) rotate(${T5D.out * 16}deg)` : `translateX(${Math.round(T5D.dx)}px) rotate(${(T5D.dx / 24).toFixed(2)}deg)`) : `translateY(${Math.min(2, q) * 11}px) scale(${1 - Math.min(2, q) * .045})`;
  return { p, style: `transform:${tf};z-index:${n - p};opacity:${q > 2 ? 0 : 1};transition:${T5D.drag || (n > 1 && p === n - 1 && !T5D.out) ? "none" : "transform .26s ease-out"}` };
}
function top5Stack(){
  const y = top5Shows(); if (!y) return "";
  if (!TOP5.loaded) return `<section class="t5st">${hh(`Top 5 of ${y}`)}<div class="t5hold"></div></section>`;
  const ppl = deckPeople(y), n = ppl.length, i = deckAt(ppl), mine = ppl[n - 1].list, fl = friendList().length, picked = ppl.filter(p => p.list.length).length;
  const row = (s, k, right, dim) => `<li class="${dim ? "dim" : ""}"><span class="t5n">${k + 1}</span><b>${esc(headline(s))}</b><span class="t5v${right ? " too" : ""}">${right || esc(s.venue || "")}</span></li>`;
  const card = (p, k) => { const pos = deckPos(k, i, n); let head, list, side = "";
    if (!p.me) { const both = p.list.filter(s => sameAny(s, S.shows)).length, key = `${p.uid}__top5-${y}`; side = `<span data-soc="${esc(key)}">${hornsBtn(key, SOC.get(key))}</span>`;
      head = `${avatar(p.f.photo, p.f.name)}<span class="t5h"><b>${esc(crewLabel(p.f))}'s top ${p.list.length}</b><span class="ro">${both ? `You were at ${both < p.list.length ? both : both === 1 ? "this one" : both === 2 ? "both" : "all"}${both === p.list.length && both < 3 ? "" : " of these"}` : "Best nights first"}</span></span>`; list = p.list.map((s, x) => row(s, x, sameAny(s, S.shows) ? "You too" : "")); }
    else if (mine.length) { const same = ppl.find(o => !o.me && normBand(headline(o.list[0])) === normBand(headline(mine[0]))); side = `<button type="button" class="hmore" data-t5pick="${y}">Edit</button>`;
      head = `${avatar(PROFILE.photoURL, PROFILE.name || PROFILE.handle)}<span class="t5h"><b>Your top ${mine.length}</b><span class="ro">${same ? `${esc(crewLabel(same.f))} has the same #1` : fl ? "Your crew can see it" : `The best of your ${y}`}</span></span>`; list = mine.map((s, x) => row(s, x)); }
    else { const g = t5Guess(y), rated = g.some(s => Number(s.rating) > 0); head = `<span class="t5plus">${hic("plus", 20, 2.4)}</span><span class="t5h"><b>Your turn, ${esc(firstName(PROFILE))}</b><span class="ro">${n > 1 ? (rated ? "We lined these up from your ratings" : "Which nights were the best?") : fl ? "Be the first in your crew" : "Pick yours, then share the card"}</span></span>`; list = g.map((s, x) => row(s, x, "", true)); }
    return `<div class="t5card" data-key="t5-${esc(p.uid)}" style="${pos.style}"${pos.p ? " inert" : ""}><div class="t5top">${head}${side}</div><ol>${list.join("")}</ol></div>`; };
  const face = (p, k) => `<button type="button" class="t5face${p.me && !mine.length ? " open" : ""}" data-key="t5f-${esc(p.uid)}" data-t5jump="${esc(p.uid)}" aria-pressed="${k === i}" aria-label="Show ${p.me ? "your" : esc(crewLabel(p.f)) + "'s"} top 5"><span>${p.me && !mine.length ? hic("plus", 20, 2.4) : p.me ? avatar(PROFILE.photoURL, PROFILE.name || PROFILE.handle) : avatar(p.f.photo, p.f.name)}</span><b class="t5nm">${p.me ? "You" : esc(crewLabel(p.f))}</b></button>`;
  const cta = !mine.length ? `<button type="button" class="btn red" data-t5pick="${y}">Pick my top 5</button>` : fl ? `<button type="button" class="btn ghost" data-t5deck="${y}">Compare with your crew</button>` : `<button type="button" class="btn ghost" data-wrapy="${y}">Share it as a card</button>`;
  return `<section class="t5st">${hh(`Top 5 of ${y}`, n > 1 ? `<span class="ro">${picked} ${picked > 1 ? "are" : "is"} in · swipe</span>` : "")}
    ${n > 1 ? `<div class="t5faces">${ppl.map(face).join("")}</div>` : ""}
    <div class="t5deck${n > 1 ? " many" : ""}"${n > 1 ? " data-deck" : ""} style="--rows:${Math.max(...ppl.map(p => p.list.length || t5Guess(y).length))}">${ppl.map(card).join("")}</div>
    <div class="t5ctl">${n > 1 ? `<button type="button" class="btn ghost" data-t5go="-1" aria-label="Previous top 5">${hic("back", 20, 2.2)}</button><button type="button" class="btn ghost" data-t5go="1" aria-label="Next top 5">${hic("fwd", 20, 2.2)}</button>` : ""}${cta}</div></section>`;
}
// Move the cards without redrawing the page.
function deckPaint(){
  const cards = [...document.querySelectorAll(".t5deck .t5card")], n = cards.length; if (!n) return;
  const uids = cards.map(c => c.dataset.key.slice(3)), i = Math.max(0, uids.indexOf(T5D.uid));
  cards.forEach((c, k) => { const pos = deckPos(k, i, n); c.style.cssText = pos.style; c.toggleAttribute("inert", !!pos.p); });
  document.querySelectorAll("[data-t5jump]").forEach((b, k) => { const on = k === i; if (on && b.getAttribute("aria-pressed") !== "true") { const r = b.parentElement; r.scrollTo({ left: b.offsetLeft - r.clientWidth / 2 + b.offsetWidth / 2, behavior: "smooth" }); } b.setAttribute("aria-pressed", String(on)); });
}
function deckGo(d, fly){
  const uids = [...document.querySelectorAll(".t5deck .t5card")].map(c => c.dataset.key.slice(3)), n = uids.length; if (n < 2 || T5D.out) return;
  const i = Math.max(0, uids.indexOf(T5D.uid)), to = uids[(i + d + n) % n], land = () => { Object.assign(T5D, { uid: to, out: 0, dx: 0, drag: false }); deckPaint(); };
  if (!fly || matchMedia("(prefers-reduced-motion: reduce)").matches) return land();
  T5D.out = fly; T5D.drag = false; deckPaint(); setTimeout(land, 250);
}
document.addEventListener("pointerdown", e => { const d = e.target.closest && e.target.closest("[data-deck]"); if (!d || T5D.out || e.button || e.target.closest("button,a")) return; T5D.id = e.pointerId; T5D.x0 = e.clientX; T5D.dx = 0; T5D.drag = true; try { d.setPointerCapture(e.pointerId); } catch (_) {} });
document.addEventListener("pointermove", e => { if (!T5D.drag || e.pointerId !== T5D.id) return; T5D.dx = e.clientX - T5D.x0; deckPaint(); });
const deckDrop = e => { if (!T5D.drag || e.pointerId !== T5D.id) return; const d = T5D.dx; T5D.drag = false; T5D.id = null; if (e.type === "pointerup" && Math.abs(d) > 70) deckGo(1, d > 0 ? 1 : -1); else { T5D.dx = 0; deckPaint(); } };
document.addEventListener("pointerup", deckDrop); document.addEventListener("pointercancel", deckDrop);

/* ----- Just announced near you -----
   Worked out from the tour catalog for your area, then kept on this device for a few hours so opening Home doesn't
   download the catalog each time. No area yet: ask for a ZIP, or show Philadelphia if they'd rather not. */
const PHILLY = { state: "PA", lat: 39.9526, lng: -75.1652, radius: 50, place: "Philly", philly: true };
const phillyKey = () => "pitlog.philly." + (ME && ME.uid);
const phillyOn = () => { try { return localStorage.getItem(phillyKey()) === "1"; } catch (_) { return false; } };
const homeArea = () => S.home || (phillyOn() ? PHILLY : null);
const HNEW = { key: "", data: null, loading: "" }, HNEW_KEEP = 4 * 3600e3;
const hnewKey = a => ["2", ME.uid, todayISO, a.state, a.lat, a.lng, a.radius].join("|");
function hnewClear(){ HNEW.key = ""; HNEW.data = null; HNEW.loading = ""; try { localStorage.removeItem("pitlog.hnew"); } catch (_) {} }
// Run something as if this were your area, with Discover's own filters out of the way.
function withArea(a, fn){ const h = S.home, d = S.disc; S.home = a; S.disc = { ...d, mode: "all", q: "", st: "near", g: "", minDates: 1, sameTour: true, showHidden: true, sort: "listed" }; try { return fn(); } finally { S.home = h; S.disc = d; } }
async function loadNew(a){
  const key = hnewKey(a); if (HNEW.key === key || HNEW.loading === key) return; HNEW.loading = key;
  try { const c = JSON.parse(localStorage.getItem("pitlog.hnew") || "null"); if (c && c.key === key && Date.now() - c.at < HNEW_KEEP) { HNEW.key = key; HNEW.data = c.data; HNEW.loading = ""; return; } } catch (_) {}
  try { await loadDiscover("near", a); } catch (_) {}
  if (HNEW.loading !== key) return; HNEW.loading = "";
  const rows = !(DISC.months || []).length ? [] : withArea(a, () => buildGroups().shown).map(g => { const x = g.dates[0]; return { k: g.key, fresh: !!g.isNew, listed: g.listed || "", crew: !!(g.crewAdded || []).length,
    sh: { id: x.id, date: x.date, lineup: x.lineup, coHead: !!x.coHead, venue: x.venue, city: x.city, tour: x.tour || "", url: x.url || "", time: x.time || "", ...(x.also ? { also: x.also } : {}) } }; });
  const fresh = rows.filter(r => r.fresh), rest = rows.filter(r => !r.fresh);
  HNEW.key = key; HNEW.data = { fresh: fresh.slice(0, 80), rest: rest.slice(0, 30) };
  if (rows.length) try { localStorage.setItem("pitlog.hnew", JSON.stringify({ key, at: Date.now(), data: HNEW.data })); } catch (_) {}
  redrawHome();
}
// The rows to show, the ones that matter most to you first: { area, ready, n: new this week, list, fresh }.
let HNL = null;
function homeNew(){
  const a = homeArea(); if (!a) return { area: null, n: 0, list: [] };
  const key = hnewKey(a); if (HNEW.key !== key) loadNew(a);
  if (HNEW.key !== key) return { area: a, n: 0, list: [] };
  const refs = [HNEW.data, S.shows, PROFILE, PROFILE.bucket, PROFILE.follow, PROFILE.hiddenTours, PROFILE.likeNo, ...friendList().map(f => f.shows)];
  if (HNL && HNL.refs.length === refs.length && HNL.refs.every((r, i) => r === refs[i])) return HNL.out;
  const C = discContext(), like = new Set(youMightLike().map(c => normBand(c.name)));
  const why = r => { const ks = lineup(r.sh).map(normBand), who = C.crewUp.find(x => x.sh.date === r.sh.date && lineup(x.sh).some(b => ks.includes(normBand(b)))), sees = ks.map(k => C.crewSeen.get(k)).find(Boolean);
    return ks.some(k => C.bucket.has(k)) ? [9, "On your bucket list"] : ks.some(k => C.fol.has(k)) ? [8, "You follow them"] : who ? [7, `${crewLabel(FR[who.uid])}'s going`] : ks.some(k => like.has(k)) ? [6, "You might like them"] : ks.some(k => C.mine.has(k)) ? [5, "You've seen them"] : sees ? [4, `${handleLabel(sees)} has seen them`] : venueVisits(r.sh.venue, r.sh.city, C.venues) ? [3, "You've been to this venue"] : r.listed === todayISO ? [2, "New today"] : [1, r.fresh ? "New this week" : ""]; };
  const ok = r => r.sh.date >= todayISO && !C.hidden.has(r.k) && !haveShow(r.sh), fresh = HNEW.data.fresh.filter(ok), pool = fresh.length ? fresh : HNEW.data.rest.filter(ok);
  const list = pool.map(r => { const [p, w] = why(r); return { ...r, p, w }; }).sort((x, y) => y.p - x.p || y.listed.localeCompare(x.listed) || x.sh.date.localeCompare(y.sh.date));
  const out = { area: a, ready: true, n: fresh.length, list, fresh: !!fresh.length }; HNL = { refs, out }; return out;
}
const newRow = (r, why = true) => { const p = parse(r.sh.date), h = headline(r.sh); return `<div class="hnr"><button type="button" class="hnm" data-bandp="${esc(lineup(r.sh)[0] || h)}" data-key="hn-${esc(r.k)}"><span class="hnd"><i>${MONTHS[p.m - 1]}</i><b>${p.d}</b></span><span class="hnt"><b>${esc(h)}</b><span class="ro">${esc([r.sh.venue, String(r.sh.city || "").split(",")[0]].filter(Boolean).join(", "))}</span>${why && r.w ? `<span class="hwhy">${esc(r.w)}</span>` : ""}</span></button>${billTip(r.sh)}<button type="button" class="hadd" data-hnadd="${esc(r.k)}" aria-label="Add ${esc(h)} to my shows">${hic("plus", 20, 2.2)}</button></div>`; };
function newSection(){
  const nw = homeNew(), a = nw.area;
  if (!a) return `<section class="hnew" id="hArea">${hh("Shows near you")}<div class="harea"><h3>Where do you catch shows?</h3><div class="ro">Add your ZIP and see what's just been announced around you. Only you can see it.</div>
    <form class="hform" id="hZipForm" autocomplete="off"><input class="search" id="hZip" inputmode="numeric" maxlength="5" placeholder="ZIP code" aria-label="ZIP code" autocomplete="postal-code"><button class="btn red" type="submit">Show me</button></form><div class="ro hzm" id="hZipMsg" role="status" data-async></div>
    <button type="button" class="linkbtn hlk" data-hphilly>Not now, show me Philly</button></div></section>`;
  const title = a.philly ? "New around Philly" : nw.ready && !nw.fresh && nw.list.length ? "Coming up near you" : "Just announced";
  const top = nw.list.slice(0, 3).sort((x, y) => x.sh.date.localeCompare(y.sh.date));
  return `<section class="hnew" id="hArea">${hh(title, nw.list.length ? seeAll(`data-hp="newshows"`) : "")}
    ${a.philly ? `<div class="hphl"><span class="ro">Showing Philly until you pick an area</span><button type="button" class="hmore warm" data-homearea2>Set mine</button></div>` : ""}
    ${!nw.ready ? `<div class="hbox hwait"><div class="ro">Checking what's new…</div></div>` : top.length ? `<div class="hbox">${top.map(r => newRow(r)).join("")}</div>` : `<div class="hbox hwait"><div class="ro">Nothing listed ${a.philly ? "there" : "near you"} right now. New dates come in every morning.</div><button type="button" class="btn ghost" data-gotab="disc">Look further out</button></div>`}</section>`;
}

/* ----- Your crew ----- */
const inviteBox = (title, text) => `<div class="hinv"><h3>${title}</h3><div class="ro">${text}</div><div class="hbtns"><button type="button" class="btn red" data-invite>Share an invite</button><button type="button" class="btn ghost" data-crewadd>Find friends</button></div></div>`;
// Shows your crew has coming up, one line per night.
function crewNext(){
  const out = []; for (const f of friendList()) for (const s of f.shows || []) { if (!(s.date >= todayISO) || s.cancelled) continue; const g = out.find(x => sameShow(x.s, s)); if (g) g.who.push(f); else out.push({ s, who: [f] }); }
  return out.sort((a, b) => a.s.date.localeCompare(b.s.date));
}
const crewNextRow = ({ s, who }) => { const mine = sameAny(s, S.shows), f = who[0]; return `<div class="hcn">${avatar(f.photo, f.name)}<button type="button" class="hcm" data-fopen="${esc(f.uid)}|${esc(s.id)}"><span class="ro">${who.length > 1 ? `${esc(crewLabel(f))} +${who.length - 1} are going to` : `${esc(crewLabel(f))} is going to`}</span><b>${esc(headline(s) || "A show")}</b><span class="ro">${esc([s.date === todayISO ? "Tonight" : shortDate(s.date), s.venue].filter(Boolean).join(" · "))}</span></button>${mine ? `<span class="hwhy">You too</span>` : `<button type="button" class="btn ghost" data-feedadd="${esc(f.uid)}|${esc(s.id)}">I'm in</button>`}</div>`; };
function crewSection(){
  const fl = friendList(), all = `<button type="button" class="hall" data-hp="crewfeed">See everything they're up to</button>`;
  if (fl.length) {
    const keep = S.feedSort; S.feedSort = "recent"; let items0; try { items0 = feedItems(); } finally { S.feedSort = keep; }
    const items1 = items0.filter(x => !(x.top5 && top5Shows())), fresh = items1.filter(x => x.at && Date.now() - x.at < 14 * 864e5), next = crewNext();
    const rows = fresh.length ? fresh : next.length ? [] : items1;
    if (rows.length) return `<section class="hcrew">${hh("Your crew lately")}<div class="hbox">${rows.slice(0, 2).map(feedRow).join("")}${all}</div></section>`;
    if (next.length) return `<section class="hcrew">${hh("Next for your crew")}<div class="hbox">${next.slice(0, 3).map(crewNextRow).join("")}${all}</div></section>`;
    if (S.shows.length && fl.some(f => !f.loaded)) return `<section class="hcrew">${hh("Your crew lately")}<div class="hbox hwait"><div class="ro">Loading your crew…</div></div></section>`;
    return `<section class="hcrew">${hh("Your crew lately")}<div class="hbox"><div class="hfaces">${crewFaces()}</div>${all}</div></section>`;
  }
  if (PYMK.list === null) pymkBlock(); // looks them up; Home redraws when they're in
  const ppl = S.shows.length ? pymkList().slice(0, 3) : [];
  if (!ppl.length) return `<section class="hcrew">${inviteBox("See what your friends are seeing", "Add your crew and their shows, ratings and spare tickets land right here.")}</section>`;
  return `<section class="hcrew">${hh("They were there too")}<div class="hbox">${ppl.map(p => `<div class="hcn">${avatar(p.photo, p.name || p.handle)}<span class="hcm"><b class="pn">${esc(p.name || p.handle)}</b><span class="ro">${esc(pymkWhy(p) || "@" + p.handle)}</span></span><button type="button" class="btn red" data-pymkadd="${esc(p.handle)}">Add</button></div>`).join("")}</div><div class="hbtns"><button type="button" class="btn ghost" data-invite>Share an invite</button><button type="button" class="btn ghost" data-crewadd>Find friends</button></div></section>`;
}
// Faces, whoever did something most recently first.
function crewFaces(){
  const at = f => (f.shows || []).reduce((m, s) => Math.max(m, Number(s.addedAt) || 0, Number(s.ratedAt) || 0, Number(s.photosAt) || 0), 0);
  return friendList().map(f => [f, at(f)]).sort((a, b) => b[1] - a[1]).map(([f]) => `<button type="button" class="hface" data-hfriend="${esc(f.uid)}" aria-label="Open ${esc(f.name || f.handle)}'s log">${avatar(f.photo, f.name)}<span>${esc(crewLabel(f))}</span></button>`).join("");
}

/* ----- Your recap: four numbers here, everything else on its own page ----- */
function recapTiles(){
  const up = S.shows.filter(s => (isUpcoming(s) || s.date === todayISO) && !s.cancelled), yr = String(parse(todayISO).y), ty = S.shows.filter(s => countsAsShow(s) && (s.date || "").startsWith(yr)), fl = friendList().length;
  const t = (n, l) => `<button type="button" class="kpi" data-hp="recap"><b class="num">${n}</b><span>${l}</span></button>`;
  return `<section class="hrecap"><div class="rechead"><h2 class="hh2">Your recap</h2><button type="button" class="btn ghost" data-hp="recap">Details ${hic("fwd", 15, 2.2)}</button></div>
    <div class="kpis">${t(up.length, "Coming up")}${t(ty.length, "Seen in " + yr)}${t(counts(ty.flatMap(counted)).length, "Bands in " + yr)}${fl ? t(fl, "In your crew") : t(counts(ty.map(s => s.venue || "")).filter(v => v.name).length, "Venues in " + yr)}</div></section>`;
}

/* ----- Show day ----- */
function tonightCard(t){
  const c = chatFor(t), url = webUrl(t.ticketUrl), tick = hasTickets(t) ? `<button type="button" class="btn ghost" data-tixopen="${esc(t.id)}:0">Ticket</button>` : url ? `<a class="btn ghost" href="${esc(url)}" target="_blank" rel="noopener">Tickets</a>` : "";
  const chat = c ? `<button type="button" class="btn ghost" data-chatgo="${esc(c.id)}">Chat</button>` : friendList().length ? `<button type="button" class="btn ghost" data-chatopen="${esc(t.id)}">Chat</button>` : "";
  return `<section class="htonight"><span class="hkick">It's show day</span><h2>${esc(headline(t) || "Tonight")}</h2><div class="ro">${esc([t.time ? "Starts " + fmtTime(t.time) : "", t.venue, t.city].filter(Boolean).join(" · "))}</div><div class="hbtns"><button type="button" class="btn red" data-showday="${esc(t.id)}">Show day mode</button>${tick}${chat}</div></section>`;
}

/* ----- The page ----- */
function renderHome(){
  if (!S.loaded) { $("#view").innerHTML = `<div class="home">${S.slow || S.error ? statusBlock() : skel("home")}</div>`; return; }
  const today = showsToday()[0], { you, fill, lead } = homeCards(), day1 = !S.shows.length, name = esc((PROFILE.name || PROFILE.handle || "").split(" ")[0]), hr = new Date().getHours();
  const hello = today ? "Tonight" : day1 ? `Welcome, ${name}` : `${hr < 12 ? "Morning" : hr < 18 ? "Afternoon" : "Evening"}, ${name}`;
  // Cards: what's new for you, then enough of the rest to fill the row. The big card's subject isn't repeated.
  const lk = lead ? { rate: "rate:" + (lead.s || {}).id, otd: "otd:" + (lead.s || {}).id, who: "invite" }[lead.k] : "", mine = you.filter(c => c.k !== lk), more = fill.filter(c => c.k !== lk);
  const cards = day1 ? [...mine, ...more.filter(c => c.k === "area"), ...dayOneCards(), ...more.filter(c => c.k === "gs")] : [...mine, ...more.slice(0, Math.max(0, 4 - mine.length))].slice(0, 9), shown = new Set(cards.map(c => c.k));
  const back = fill.filter(c => (c.g === "back" || c.k === "like") && c.k !== lk && !shown.has(c.k)), with1 = today ? crewNext().filter(x => x.s.date === todayISO && sameAny(x.s, S.shows)) : [];
  const greet = `<section class="hyou">${hh(hello, seeAll(`data-hp="foryou"`))}${leadCard(lead)}${with1.length ? `<div class="hbox">${with1.slice(0, 1).map(crewNextRow).join("")}</div>` : ""}${cards.length ? strip(cards) : ""}</section>`, stack = top5Stack();
  drawHomePage(`<div class="home">
    <div class="hmain">${today ? tonightCard(today) + greet + stack : stack + greet}${day1 ? newSection() : ""}${crewSection()}</div>
    <div class="hside">${day1 ? "" : recapTiles() + newSection()}${back.length ? `<section class="hback">${hh("Look back")}${strip(back)}</section>` : ""}</div></div>`);
}
function dayOneCards(){
  return [{ k: "d1crew", ic: "crew", top: "Your crew", big: "Add friends", act: "Share an invite", attr: "data-invite" }, { k: "d1band", ic: "star", top: "Never miss one", big: "Follow a band", act: "Get tour dates", attr: "data-hbands" }];
}

/* ---------- For you: everything from the cards as a list ---------- */
function renderForYou(){
  const { you, fill } = homeCards(), look = [...you, ...fill].filter(c => c.g === "look"), back = fill.filter(c => c.g === "back"), mine = you.filter(c => c.g === "you"), y = top5Shows();
  const picked = y ? t5Board(y).filter(p => !p.me).length : 0;
  if (y && TOP5.loaded) { const has = top5Of(ME.uid, y).length; back.push({ k: "t5", ic: "star", rt: has ? `Your top ${has} of ${y}` : `Pick your top 5 of ${y}`, rs: picked ? `${picked} of your crew ${picked > 1 ? "have" : "has"} picked` : "Best night first", attr: has ? `data-t5view="${y}"` : `data-t5pick="${y}"` }); }
  const list = l => `<div class="hbox">${l.map(homeRow).join("")}</div>`, tip = canInstallHere() && (S.showInstall || !tipHidden("install")) ? `<div class="tips hometips">${installCard("homeInstall")}</div>` : "";
  drawHomePage(homePage("For you", "What's new since you were last here.", `${mine.length ? list(mine) : `<div class="hbox hwait"><b class="bone">All caught up</b><div class="ro">Tags, spare tickets, chats and shows to rate land here.</div></div>`}
    ${startChecklist()}${tip}${look.length ? hh("Worth a look") + list(look) : ""}${back.length ? hh("Look back") + list(back) : ""}`));
}

/* ---------- Your crew: the whole feed ---------- */
function renderCrewFeed(){
  const fl = friendList();
  if (!fl.length) { drawHomePage(homePage("Your crew", "", inviteBox("See what your friends are seeing", "Add your crew and their shows, ratings and spare tickets land right here."))); return; }
  const sort = `<label class="feedsort"><span class="vhid">Sort the feed</span><select data-feedsortsel aria-label="Sort the feed">${FEED_SORTS.map(([k, l]) => `<option value="${k}"${(S.feedSort || "recent") === k ? " selected" : ""}>${l}</option>`).join("")}</select></label>`;
  const all = feedItems(), n = S.feedN || 15, list = all.slice(0, n);
  drawHomePage(homePage("Your crew", "", `<div class="hfaces">${crewFaces()}</div><section class="feed">${list.length ? `<div class="flist">${list.map(feedRow).join("")}</div>` : `<div class="ro">Nothing new from your crew yet. Shows they add will land here.</div>`}
    ${all.length > n ? `<button type="button" class="btn ghost dmore" data-feedmore>Show more</button>` : ""}</section>`, sort));
}

/* ---------- Tags waiting for a yes or no ---------- */
function renderTags(){
  const list = tagInbox(); drawHomePage(homePage("Were you there?", list.length ? "" : "Nothing waiting. Tags from your crew show up here.", list.length ? tagInboxBlock() : `<button type="button" class="btn ghost" data-hback>Back to Home</button>`));
}

/* ---------- Who's in? ---------- */
function renderWhosIn(){
  const all = activePlans(), p = all.find(x => x.id === S.planId) || plansWaiting()[0] || all[0];
  if (!p) { drawHomePage(homePage("Who's in?", "Nobody's asking right now. Open any upcoming show to ask your crew.", `<button type="button" class="btn ghost" data-hback>Back to Home</button>`)); return; }
  S.planId = p.id; const a = p.answers || {}, mine = a[ME.uid], others = p.crew.length - 2, WORD = { going: "Going", maybe: "Maybe", no: "Can't" }, inLog = sameAny(p, S.shows), rest = all.filter(x => x !== p), url = webUrl(p.url);
  const person1 = u => u === ME.uid ? { name: PROFILE.name || PROFILE.handle, photo: PROFILE.photoURL } : FR[u] || { name: u === p.by ? p.byName || p.byHandle : "Crew" };
  const row = (attr, ic, t, sub) => homeRow({ k: attr, attr, ic, rt: t, rs: sub });
  drawHomePage(homePage("Who's in?", p.by === ME.uid ? `You asked ${p.crew.length - 1} ${p.crew.length === 2 ? "person" : "people"}` : `${esc(planWho(p, p.by))} asked you${others > 0 ? ` and ${others} other${others > 1 ? "s" : ""}` : ""}`,
    `<div class="hinv"><h3>${esc(headline(p) || "A show")}</h3><div class="ro">${esc([dayDate(p.date), p.venue, p.city].filter(Boolean).join(" · "))}</div>
      <div class="seg pseg" role="group" aria-label="Your answer">${[["going", "Going"], ["maybe", "Maybe"], ["no", "Can't"]].map(([k, l]) => `<button type="button" data-planans="${esc(p.id)}|${k}" aria-pressed="${mine === k}">${l}</button>`).join("")}</div>
      ${inLog ? `<div class="ro">It's in your log.</div>` : mine === "going" ? `<button type="button" class="btn red" data-planadd="${esc(p.id)}">Add it to my shows</button>` : ""}</div>
    ${hh("Answers")}<div class="hbox">${p.crew.map(u => { const q = person1(u); return `<div class="hans">${avatar(q.photo, q.name || q.handle)}<b>${esc(FR[u] ? crewLabel(FR[u]) : u === ME.uid ? "You" : q.name || "@" + q.handle)}</b><span class="a-${a[u] || "none"}">${WORD[a[u]] || "No answer yet"}</span></div>`; }).join("")}</div>
    <div class="hbox">${p.crew.length > 1 ? row(`data-chatplan="${esc(p.id)}"`, "chat", "Show chat", "Sort out rides and doors") : ""}${url ? `<a class="hr" href="${esc(url)}" target="_blank" rel="noopener"><span class="hri">${hic("ticket", 22)}</span><span class="hrt"><b>Get tickets</b><span class="ro">Opens the ticket page</span></span>${hic("fwd", 18, 2)}</a>` : ""}${p.by === ME.uid ? row(`data-planmore="${esc(p.id)}"`, "crew", "Ask more people", "Add anyone in your crew") : ""}</div>
    ${p.by === ME.uid ? `<button type="button" class="linkbtn hlk" data-plandel="${esc(p.id)}">Cancel</button>` : ""}
    ${rest.length ? hh("Also asking") + `<div class="hbox">${rest.map(x => row(`data-hplan="${esc(x.id)}"`, "crew", headline(x) || "A show", [shortDate(x.date), x.venue, (x.answers || {})[ME.uid] ? "You: " + WORD[x.answers[ME.uid]] : "Waiting for your answer"].filter(Boolean).join(" · "))).join("")}</div>` : ""}`));
}

/* ---------- You might like ---------- */
function renderLikes(){
  loadLovedTours(); const list = youMightLike();
  drawHomePage(homePage("You might like", "Picked from what you and your crew rate highly.", list.length ? `<div class="ylike">${list.map(c => { const w = c.why.sort((a, b) => b.r - a.r)[0], more = c.why.length - 1;
    return `<div class="ylc" data-key="yl-${esc(c.name)}"><button type="button" class="ylname" data-bandp="${esc(c.name)}"><b>${esc(c.name)}</b>
      <span class="ro">${w.tour ? `Toured with ${esc(w.both)}${w.n > 1 ? ` (${w.n} tours)` : ""}${more ? ` +${more}` : ""}, a band you rate 4+` : `${esc(crewLabel(w.f))}${more ? ` +${more}` : ""} ${skullRow(w.r)} · you both love ${esc(w.both)}`}</span></button>
      <span class="ylbtns">${trackBtns(c.name, "full")}<button type="button" class="ylx" data-likeno="${esc(c.name)}" aria-label="Don't suggest ${esc(c.name)} again">✕</button></span></div>`; }).join("")}</div>`
    : `<div class="hbox hwait"><div class="ro">Nothing to suggest yet. Rate a few bands 4 skulls or more and add your crew, and picks show up here.</div><button type="button" class="btn ghost" data-hbands>Browse bands</button></div>`));
}

/* ---------- Just announced: the whole list ---------- */
function renderNewShows(){
  const nw = homeNew(), a = nw.area; if (!a) { drawHomePage(homePage("Just announced", "", newSection())); return; }
  const where = a.philly ? "around Philly" : a.lat != null && a.radius ? `within ${radiusLabel(a.radius)}${a.place ? " of " + esc(a.place) : ""}` : `in ${esc(a.state)}`;
  drawHomePage(homePage(nw.ready && !nw.fresh ? "Coming up" : "Just announced", `${nw.ready && !nw.fresh ? "Shows" : "New shows"} ${where}. Tap + to add one.${a.philly ? ` <button type="button" class="hmore warm" data-homearea2>Set your area</button>` : ""}`,
    !nw.ready ? `<div class="hbox hwait"><div class="ro">Checking what's new…</div></div>` : nw.list.length ? `<div class="hbox">${nw.list.map(r => newRow(r)).join("")}</div><button type="button" class="btn ghost" data-gotab="disc">All tours in Discover</button>` : `<div class="hbox hwait"><div class="ro">Nothing listed right now. New dates come in every morning.</div></div>`, `<button type="button" class="btn ghost" data-hfilter>Filter</button>`));
}

/* ---------- Your recap ---------- */
function renderRecap(){
  if (!S.loaded) { $("#view").innerHTML = skel("home"); return; }
  const past = pastShows(), up = sorted().filter(s => (isUpcoming(s) || s.date === todayISO) && !s.cancelled), yr = String(parse(todayISO).y), ty = past.filter(s => (s.date || "").startsWith(yr)), nx = up[0], last = past[0];
  const card = (tab, title, cta, body) => `<section class="hcard"><div class="hct"><h3>${title}</h3><button type="button" class="hmore" data-gotab="${tab}">${cta}${hic("fwd", 15, 2.2)}</button></div>${body}</section>`;
  const big = (n, l) => `<div class="hnum"><b class="num">${n}</b><span>${l}</span></div>`, line = (a, b, tag) => `<div class="hdline"><span class="ro"><b class="bone">${a}</b> ${b}</span>${tag || ""}</div>`, d = nx ? daysTo(nx.date) : 0;
  const shows = card("shows", "Shows", "All shows", (nx ? `<button type="button" class="hnext" data-open="${esc(nx.id)}"><span class="hcd num">${d || "!"}</span><span><span class="ro">${d === 0 ? "Tonight" : d === 1 ? "Day until next show" : "Days until next show"}</span><b class="hh">${esc(headline(nx))}</b><span class="ro">${esc([dayDate(nx.date), nx.venue].filter(Boolean).join(" · "))}</span></span>${hic("fwd", 18, 2)}</button>` : `<div class="ro">Nothing on the calendar yet.</div>`)
    + `<div class="hrow">${big(up.length, "coming up")}${big(ty.length, "seen in " + yr)}${big(past.length, "all time")}</div>`
    + (last ? line("Last show", `${esc(headline(last))}, ${esc(shortDate(last.date))}`, Number(last.rating) ? skullRow(Number(last.rating)) : `<button type="button" class="hmore" data-rateopen="${esc(last.id)}">Rate it</button>`) : ""));
  const disc = card("disc", "Discover", "Find shows", `<div id="hdisc" data-async><div class="ro">Checking tour dates…</div></div>`);
  const base = ty.length ? ty : past, lbl = ty.length ? yr : "all time", bands = counts(base.flatMap(counted)), venues = counts(base.map(s => s.venue || "")).filter(v => v.name), rated = base.filter(s => Number(s.rating) > 0);
  const stats = card("stats", "Stats", "All stats", `<div class="hrow">${big(bands.length, ty.length ? "bands in " + yr : "bands, all time")}${big(venues.length, "venues")}${big(rated.length ? (rated.reduce((a, s) => a + Number(s.rating), 0) / rated.length).toFixed(1) : "–", "average skulls")}</div>`
    + (bands[0] ? line("Most seen", `${esc(bands[0].name)}${bands[0].n > 1 ? `, ${bands[0].n} times` : ""}`) + (venues[0] ? line("Home turf", esc(venues[0].name)) : "") : `<div class="ro">Log a show to start the numbers.</div>`));
  const media = []; for (const s of past) { if (s.poster) media.push(pid(s.poster)); for (const m of [...items(s, "photos"), ...items(s, "merch")]) if (m.type !== "video") media.push(m.thumb || m.url || m.id); }
  const vn = past.reduce((n, s) => n + (s.poster ? 1 : 0) + items(s, "photos").length + items(s, "merch").length, 0);
  const vault = card("vault", "Vault", "Open vault", (media.length ? `<div class="hthumbs">${media.slice(0, 4).map(u => `<img src="${esc(src(u))}" alt="" loading="lazy" onerror="this.remove()">`).join("")}</div>` : "") + `<div class="ro">${vn ? `${vn} poster${vn === 1 ? "" : "s"}, photos and merch saved` : "No photos yet. Add posters, photos and merch to any show."}</div>`);
  const fl = friendList(), tog = up.map(s => ({ s, fr: togetherWith(s) })).filter(x => x.fr.length), lately = fl.flatMap(f => (f.shows || []).filter(s => countsAsShow(s) && s.date <= todayISO && daysTo(s.date) >= -30).map(s => ({ s, f }))).sort((a, b) => b.s.date.localeCompare(a.s.date)).slice(0, 3);
  const crewCard = card("crew", "Crew", "Open crew", fl.length ? `<div class="hrow">${big(fl.length, "in your crew")}${big(tog.length, "shows together coming up")}</div>` + tog.slice(0, 2).map((x, i) => line(i ? "Then" : "Next together", `${esc(headline(x.s))}, ${esc(shortDate(x.s.date))} with ${esc(x.fr.map(firstName).join(", "))}`)).join("") + lately.map((x, i) => line(i ? "Also" : "Lately", `${esc(crewLabel(x.f))} saw ${esc(headline(x.s))}`)).join("") : `<div class="ro">Add friends by username to see their shows.</div><button type="button" class="btn ghost" data-crewadd>Find friends</button>`);
  drawHomePage(homePage("Your recap", "Everything in your log, at a glance.", `<div class="hgrid">${shows}${disc}${stats}${vault}${crewCard}</div>`));
  fillHomeDiscover();
}

/* ---------- Taps ---------- */
document.addEventListener("click", e => {
  const t = e.target.closest && e.target.closest("[data-hp],[data-hback],[data-hplan],[data-harea],[data-hphilly],[data-hnadd],[data-hfriend],[data-hrate],[data-hbands],[data-hfilter],[data-t5jump],[data-t5go],[data-t5deck]"); if (!t || t.closest("#modalRoot") || !ME) return; const d = t.dataset;
  if (d.hp) openHome(d.hp);
  else if ("hback" in d) { if (HOME_TABS.has(prevTab()) || (S.tab === "showday" && ["crew", "me", "shows", "stats", "band", "venue"].includes(prevTab()))) history.back(); else openHome("home"); }
  else if (d.hplan) { S.planId = d.hplan; openHome("whosin"); }
  else if ("harea" in d) { const el = $("#hArea"); if (el) { el.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); setTimeout(() => $("#hZip")?.focus({ preventScroll: true }), 350); } else homeAreaModal(); }
  else if ("hphilly" in d) { try { localStorage.setItem(phillyKey(), "1"); localStorage.setItem("pitlog.areaAsk." + ME.uid, String(Date.now() + 14 * 864e5)); } catch (_) {} redrawHome(); }
  else if (d.hnadd) { const r = homeNew().list.find(x => x.k === d.hnadd); if (r) openSheetFrom(r.sh); }
  else if (d.hfriend) { S.tab = "crew"; S.crewSel = d.hfriend; S.crewView = "shows"; renderTab(); window.scrollTo(0, 0); }
  else if (d.hrate) { const i = d.hrate.lastIndexOf("|"), s = S.shows.find(x => x.id === d.hrate.slice(0, i)); if (!s) return; const rating = stepRating(Number(s.rating) || 0, Number(d.hrate.slice(i + 1))), patch = { rating, ...(rating ? { ratedAt: Date.now() } : {}) }; HRATE.id = s.id; Object.assign(s, patch); redrawHome(); updateDoc(myShow(s.id), patch).catch(handleWriteErr); }
  else if ("hbands" in d) { S.disc.view = "bands"; openHome("disc"); }
  else if ("hfilter" in d) { S.disc.view = "up"; openHome("disc"); }
  else if (d.t5jump) { Object.assign(T5D, { uid: d.t5jump, dx: 0, out: 0, drag: false }); deckPaint(); }
  else if (d.t5go) deckGo(Number(d.t5go), Number(d.t5go) > 0 ? -1 : 0);
  else if (d.t5deck) { const ppl = deckPeople(d.t5deck), p = ppl[deckAt(ppl)], o = p && !p.me ? p : ppl[0]; if (o && !o.me) ensureFriendFull(o.uid); openTop5View(o && !o.me ? o.uid : null, d.t5deck); }
});
document.addEventListener("submit", async e => {
  if (e.target.id === "hFirst") { e.preventDefault(); const v = $("#hFirstIn").value.trim(); if (!v) { toast("Name a band first"); return; } openFirst(); const i = document.querySelector('[data-fband="0"]'); if (i) { i.value = v; $("#firstForm").requestSubmit(); } return; }
  if (e.target.id !== "hZipForm") return; e.preventDefault();
  const zip = $("#hZip").value.trim(), msg = $("#hZipMsg"), b = e.target.querySelector("button"); if (!/^\d{5}$/.test(zip)) { msg.textContent = "Enter a 5-digit ZIP code."; return; }
  b.disabled = true; msg.textContent = "Finding it…";
  try { const g = await callAccount("geoZip", { zip }); if (!g.state) throw new Error("We couldn't find that ZIP code"); await saveHome({ zip, lat: g.lat, lng: g.lng, state: g.state, place: g.place || "", radius: 100 }); toast(`Showing shows within ${radiusLabel(100)} of ${g.place || zip}`, 3200); redrawHome(); }
  catch (err) { b.disabled = false; msg.textContent = (err && err.message) || "Couldn't look that up. Try again."; }
});
