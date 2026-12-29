/* ---------- The show page (Build 172) ----------
   One page before and after a show, for your own shows and your crew's. Before: what to do next (chat, who's in,
   calendar), your plan, the bill. After: ratings, photos and merch, the bill with the setlist, the details. Anything
   that isn't filled in yet is a button near the top that goes away once it's done, never an empty section.
   Rows that open are <details>; SL_OPEN remembers which ones are open while the app is open (the setlist's key is the
   show's id, the rest are "<id>:<row>"). The edit form is renderSheet in 04-show-sheet.js. */
const svOpen = (k, def) => SL_OPEN.has(k) || (!!def && !SL_OPEN.has("no:" + k)) ? " open" : "";
document.addEventListener("toggle", e => { const k = e.target && e.target.dataset && e.target.dataset.slopen; if (k) e.target.open ? SL_OPEN.delete("no:" + k) : SL_OPEN.add("no:" + k); }, true);
// The toggle event comes a moment after the tap. Remember the tap itself too, so a redraw in between doesn't shut the row again.
document.addEventListener("click", e => { const m = e.target.closest && e.target.closest("summary"), d = m && m.parentElement, k = d && d.dataset && d.dataset.slopen; if (!k || e.defaultPrevented) return;
  if (d.open) { SL_OPEN.delete(k); SL_OPEN.add("no:" + k); } else { SL_OPEN.add(k); SL_OPEN.delete("no:" + k); } });
// A row in a box: opens (body), does something (attr), or just says something.
function svRow({ k, ic, t, s, body, attr, def, dot, cls = "", id = "" }){
  const inner = `<span class="hri">${hic(ic)}</span><span class="svt"><b>${t}</b>${s ? `<span class="s">${s}</span>` : ""}</span>`, go = `${dot ? `<i class="svdot" role="img" aria-label="New messages"></i>` : ""}<span class="svch" aria-hidden="true">›</span>`;
  if (body) return `<details class="svd ${cls}"${id ? ` id="${id}"` : ""} data-slopen="${esc(k)}"${svOpen(k, def)}><summary class="hr">${inner}${go}</summary><div class="svbody">${body}</div></details>`;
  return attr ? `<button type="button" class="hr" ${attr}>${inner}${go}</button>` : `<div class="hr svs">${inner}</div>`;
}
const firstWord = n => String(n || "").trim().split(/\s+/)[0];
// Nights you share with someone, for listing your regulars first.
const nightsWith = p => { const f = p.uid && FR[p.uid]; const own = new Set(S.shows.map(s => s.date)); return Math.max(f ? (f.shows || []).filter(x => own.has(x.date) && S.shows.some(s => s.date === x.date && sameShow(s, x))).length : 0, S.shows.filter(s => (p.uid && tagsOf(s).some(t => t.uid === p.uid)) || crew(s).some(n => f ? nameMatches(f, n) : n.trim().toLowerCase() === String(p.n || "").trim().toLowerCase())).length); };
const regularsFirst = list => list.map(p => [p, nightsWith(p)]).sort((a, b) => b[1] - a[1]).map(x => x[0]);
// Up to four names; more than that is three and a count. Crew go by their profile name; typed names are cut to the first word unless that would look like someone else.
const shortNames = list => list.length <= 4 ? list.map(p => esc(p.n) + (p.wait ? " (waiting)" : "")).join(", ") : `${regularsFirst(list).slice(0, 3).map(p => esc(p.uid || list.some(q => q !== p && firstWord(q.n) === firstWord(p.n)) ? p.n : firstWord(p.n))).join(", ")} +${list.length - 3}`;
// Everyone, one by one. People on Pit Log open their profile; names typed in without an account are plain.
const svPeople = people => `<div class="tagrow svwho">${people.map(p => { const t = esc(p.n) + (p.wait ? " · waiting" : ""), c = p.wait ? " tagwait" : ""; return p.uid ? `<button type="button" class="chip svpn${c}" data-crewp="${esc(p.uid)}"${p.wait ? ` title="Tagged. Waiting for them to confirm."` : ""}>${t} <span aria-hidden="true">›</span></button>` : `<span class="chip${c}">${t}</span>`; }).join("")}</div>`;
const oneSkull = v => `<span class="svone" role="img" aria-label="${fmtRating(v)} of 5">${SKULL(true)}<b>${fmtRating(v)}</b></span>`;
const svSkulls = v => `<span class="skulls" aria-hidden="true">${[1,2,3,4,5].map(i => SKULLV(v, i)).join("")}</span>`;
const svMoney = n => money2(Number(n)).replace(/\.00$/, "");

/* Ratings from everyone else, as one row whatever the size of the group:
   1 → "Zelda gave it"; 2 to 4 → the average with everyone named under it; 5+ → three names and "+N more", tap for all.
   "Everyone on Pit Log" is inside that list, once two people outside the crew have rated the night too. */
function crewRatings(d, owner){
  const rows = [], mine = owner === ME.uid ? null : S.shows.find(o => sameShow(o, d));
  if (mine && Number(mine.rating) > 0) rows.push({ uid: ME.uid, n: Number(mine.rating), crew: true, me: true });
  for (const f of friendList()) { if (f.uid === owner) continue; const o = (f.shows || []).find(x => sameShow(x, d)); if (o && Number(o.rating) > 0) rows.push({ uid: f.uid, n: Number(o.rating), crew: true }); }
  const head = normBand(lineup(d)[0] || "");
  for (const o of (head && MATCH.pub.get("bandKeys:" + head)) || []) if (o.ownerUid !== ME.uid && o.ownerUid !== owner && !rows.some(r => r.uid === o.ownerUid) && Number(o.rating) > 0 && sameShow(o, d)) rows.push({ uid: o.ownerUid, n: Number(o.rating) });
  return rows;
}
function crewRatingRow(d, owner){
  const all = crewRatings(d, owner), avg = l => l.reduce((a, x) => a + x.n, 0) / l.length, one = v => (Math.round(v * 10) / 10).toString(), sk = v => svSkulls(Math.round(v * 2) / 2);
  const name = r => r.me ? "You" : personLabel(r.uid, FR[r.uid] ? "@" + FR[r.uid].handle : "Crew"), cr = all.filter(x => x.crew).map(r => ({ ...r, name: name(r), n0: r.me ? 1e6 : nightsWith({ uid: r.uid, n: name(r) }) })).sort((a, b) => b.n0 - a.n0);
  const short = r => esc(r.name), every = all.length - cr.length >= 2;
  const line = (label, v, cls = "") => `<div class="svrate ${cls}"><span class="n q">${label}</span>${sk(v)}<b class="v">${one(v)}</b></div>`;
  if (!cr.length) return every ? line(`Everyone on Pit Log (${all.length})`, avg(all)) : "";
  const top = cr.length === 1 ? line(`${short(cr[0])} gave it`, cr[0].n) : line("Crew average", avg(cr), "two");
  const some = cr.length < 2 ? "" : `<div class="svnames">${(cr.length <= 4 ? cr : cr.slice(0, 3)).map(r => `${short(r)} <b>${one(r.n)}</b>`).join(" · ")}${cr.length > 4 ? ` <u>+${cr.length - 3} more ›</u>` : ""}</div>`;
  if (cr.length <= 4 && !every) return top + some;
  return `<details class="svcrew" data-slopen="${esc(d.id)}:rate"${svOpen(d.id + ":rate")}><summary aria-label="${cr.length > 1 ? `Crew average ${one(avg(cr))}` : `${short(cr[0])} gave it ${one(cr[0].n)}`}. Show every rating">${top}${some || `<div class="svnames"><u>Everyone's ratings ›</u></div>`}</summary>
    <div class="svall">${cr.map(r => `<span>${short(r)}<b>${one(r.n)}</b></span>`).join("")}</div>${every ? `<div class="svevery"><span>Everyone on Pit Log (${all.length})</span><b>${one(avg(all))}</b></div>` : ""}</details>`;
}
async function fillCrewRatings(d, owner){
  const draw = () => { const box = $("#rcmp"); if (box && draft === d) { const h = crewRatingRow(d, owner); if (box.innerHTML !== h) box.innerHTML = h; } };
  const head = normBand(lineup(d)[0] || ""); if (!head) return;
  try { await fetchPublicBand(head); } catch (_) {} draw(); // public ratings from people outside the crew
}

// Poster (or the band's picture), then what, when and where. Shared by the show page and Show day.
function svHero(d, own, chips, more, still){
  const cov = d.poster ? null : coverInfo(d), upPoster = own && !d.poster && !still ? `<label class="svadp"><span>+ Tour poster</span><input class="vh" type="file" data-upkind="poster" accept="image/*,.heic,.heif" aria-label="Upload the tour poster"></label>` : "";
  const pic = d.poster ? (still ? `<div class="vposter still"><img src="${src(pid(d.poster))}" alt="Tour poster"></div>` : `<button class="vposter" data-lbi="0" aria-label="View poster"><img src="${src(pid(d.poster))}" alt="Tour poster"></button>`)
    : cov && cov.u ? `<div class="svpic${cov.logo ? " lgc" + picCls(cov) : ""}"><img src="${esc(cov.u)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">${upPoster}</div>` : upPoster ? `<div class="svpic none">${upPoster}</div>` : "";
  const sup = support(d), many = isFest(d) && sup.length > 6;
  return `<div class="vhero${pic ? " hasposter" : ""}">${pic}<div class="vhead">
      <div class="ptitle">${esc(headline(d) || "Show")}</div>
      ${sup.length ? `<div class="vsup">w/ ${esc(many ? sup.slice(0, 6).join(" · ") + ` + ${sup.length - 6} more` : sup.join(" · "))}</div>` : ""}
      <div class="svl svl1">${esc(dateRange(d))}</div>
      <div class="svl">${d.venue ? `<button class="bandlink vlink" data-venuep="${esc(d.venue)}" data-vcity="${esc(d.city || "")}">${esc(d.venue)}</button>${d.city ? ` · ${esc(d.city)}` : ""}` : esc(d.city || "Venue unknown")}</div>
      ${d.tour ? `<div class="vtour">${esc(d.tour)}</div>` : ""}${chips ? `<div class="tagrow svchips">${chips}</div>` : ""}${more || ""}</div></div>`;
}
const svAct = (ic, label, attr, cls = "", dot) => `<button type="button" class="svact ${cls}" ${attr}>${hic(ic, 24)}<span>${label}</span>${dot ? `<i class="ctdot" aria-label="New messages"></i>` : ""}</button>`;
const svActs = list => { const l = list.filter(Boolean); return l.length ? `<div class="svacts n${l.length}">${l.join("")}</div>` : ""; };
// The chat for this night: open it, or start it. Yours only. A button until two days after, then a row in The details.
function svChat(d, cls){ if (d.cancelled || !friendList().length || lastDayOf(d) < dayAfter(todayISO, -2)) return ""; const c = chatFor(d); return svAct("chat", "Show chat", c ? `data-chatgo="${esc(c.id)}"` : `data-chatopen="${esc(d.id)}"`, cls, c && chatUnread(c)); }

function svChatRow(d, people){
  if (d.cancelled || !friendList().length || !(lastDayOf(d) < dayAfter(todayISO, -2))) return ""; const c = chatFor(d), l = c && c.last && !BLK.mine.has(c.last.uid) ? c.last : null;
  if (!c && !people.some(p => p.uid) && !crewRatings(d, ME.uid).some(r => r.crew)) return ""; // nobody from your crew was there
  return svRow({ ic: "chat", t: "Show chat", s: l ? `${esc(chatName(c, l.uid))}: ${esc(l.text.length > 70 ? l.text.slice(0, 68) + "…" : l.text)}` : c ? "No messages yet. How was it?" : "Talk about the night with everyone who went", attr: c ? `data-chatgo="${esc(c.id)}"` : `data-chatopen="${esc(d.id)}"`, dot: c && chatUnread(c) });
}

function renderShowView(fresh){
  const d = draft, ro = !S.canWrite || !!S.openFriend, up = isUpcoming(d), owner = S.openFriend || (ME && ME.uid), own = !ro, id = d.id, fw = isFest(d);
  const scroll = $("#sheetRoot .sheet")?.scrollTop || 0, sheet = $("#sheetRoot .sheet"), strips = [...document.querySelectorAll("#sheetRoot .svstrip")].map(x => x.scrollLeft);
  SHEET_LIST = [];
  if (d.poster) SHEET_LIST.push({ it: { id: pid(d.poster), url: pid(d.poster), path: d.poster.path, type: "image", bands: [] }, show: d, kind: "poster" });
  const r = Number(d.rating) || 0, pv = Number(d.pit) || 0, br = d.bandRatings || {}, lu = fw ? billOf(d) : lineup(d), songs = d.songs || {}, gone = !!d.cancelled;
  const tg = tagsOf(d), tgNames = new Set(tg.map(t => String(t.name).trim().toLowerCase()));
  const people = [...crew(d).filter(n => !tgNames.has(n.trim().toLowerCase())).map(n => ({ n })), ...tg.filter(t => !tagDeclined(d, t.uid, owner)).map(t => ({ n: personLabel(t.uid, t.name), uid: t.uid, wait: owner === ME.uid && !tagConfirmedBy(d, t.uid) }))];
  const allSongs = Object.values(songs).reduce((n, a) => n + (Array.isArray(a) ? a.length : 0), 0), nSongBands = Object.keys(songs).length;

  // ----- Top: poster (or the band's picture), then what, when, where
  const days = d.date ? daysBetweenIso(todayISO, d.date) : 0, tonight = !up && !gone && upOrToday(d), pre = up || tonight; // tonight: the day itself, which reads like "before"
  const when = !gone && up ? `<span class="chip up">${days === 1 ? "Tomorrow" : `${days} days to go`}</span>` : !gone && upOrToday(d) ? `<span class="chip up">${d.date === todayISO ? "Tonight" : "On now"}</span>` : "";
  const chips = `${gone ? `<span class="chip off">${offWord(d.cancelled)}</span>` : when}${d.unsure ? `<span class="chip">Maybe</span>` : ""}${d.endDate ? `<span class="chip">Festival</span>` : ""}${d.spot && !people.length ? `<span class="chip">${esc(d.spot)}</span>` : ""}`;
  const hero = svHero(d, own, chips);

  // ----- Next things to do. Before: plan it. After: only what's still missing.
  const tix = webUrl(d.ticketUrl), nMedia = items(d, "photos").length + items(d, "merch").length;
  const actRow = gone || !d.date ? "" : up ? svActs([own ? svChat(d, "red") : "", own && friendList().length ? svAct("crew", "Who's in?", "data-whoshow") : "", svAct("cal", "Calendar", "data-svcal"), ro && tix ? `<a class="svact" href="${esc(tix)}" target="_blank" rel="noopener">${hic("ticket", 24)}<span>Tickets</span></a>` : ""])
    : tonight ? (own ? svActs([svAct("star", "Show day", `data-svday="${esc(id)}"`, "red"), svChat(d), nMedia ? "" : svAct("cam", "Add photos", "data-svadd")]) : "")
    : own ? svActs([r ? "" : svAct("star", "Rate it", `data-editmode="rate"`, "red"), nMedia ? "" : svAct("cam", "Add photos", "data-svadd"), allSongs || !FEAT.setlist ? "" : svAct("note", "Get setlist", "data-getsetlist"), svChat(d)]) + (allSongs ? "" : `<div class="ro svmsg" id="slmsg"></div>`) : "";

  // ----- Ratings
  const bars = `<span class="vbars" aria-hidden="true">${[1,2,3,4,5].map(i => `<i class="${pv >= i ? "on" : pv >= i - 0.5 ? "half" : ""}"></i>`).join("")}</span>`;
  const rates = up || gone ? "" : `<div class="hbox svrates">${r ? `<div class="svrate"><span class="n">The show</span>${svSkulls(r)}<b class="v">${fmtRating(r)}</b></div>` : ""}${pv ? `<div class="svrate"><span class="n">The pit</span>${bars}<b class="v">${fmtRating(pv)}</b></div>` : ""}<div id="rcmp">${crewRatingRow(d, owner)}</div></div>${d.highlight ? `<blockquote class="vquote">${esc(d.highlight)}</blockquote>` : ""}`;

  // ----- Photos and merch: one strip you swipe
  const strip = (list, extra) => `<div class="svstrip">${list}${extra || ""}</div>`;
  const tiles = kind => { const base = SHEET_LIST.length, its = items(d, kind); for (const it of its) SHEET_LIST.push({ it, show: d, kind }); return its.map((it, i) => tile(it, { i: base + i, tag: (it.bands || []).join(", "), kind: kind === "merch" ? "Merch" : "" })).join(""); };
  const media = nMedia ? `<section class="svsec" id="vj-media"><h3>${items(d, "merch").length || own ? "Photos and merch" : "Photos"}</h3>${strip(tiles("photos") + tiles("merch"), own && assets ? `<button type="button" class="svmore" data-svadd aria-label="Add photos or merch">+ Add</button>` : "")}</section>` : "";
  const cm = ro ? [] : crewMediaFor(d), cbase = SHEET_LIST.length; SHEET_LIST.push(...cm);
  const crewPics = cm.length ? `<section class="svsec"><h3>Crew photos of you</h3>${strip(cm.map((e, i) => tile(e.it, { i: cbase + i, tag: FR[e.owner] ? crewLabel(FR[e.owner]) : "" })).join(""))}</section>` : "";

  // ----- The bill, with the setlist as its last row
  const wset = new Set((d.watched || []).map(normBand)), my = d2 => new Date(parse(d2).dt).toLocaleDateString(undefined, { month: "short", year: "numeric" });
  const band = b => { const saw = wset.has(normBand(b)), pick = fw && !up && own, prev = !up && own && d.date && (!fw || saw) ? prevSighting(b, d) : null;
    const sub = d.best === b ? `<span class="bestn">★ Best of the night</span>` : prev === null ? "" : prev ? `<span class="seenb">Last saw ${esc(my(prev))}</span>` : `<span class="seenb first">First time</span>`;
    return `<div class="vband${fw && !up && !saw ? " fwoff" : ""}">${pick ? `<button type="button" class="psel${saw ? " on" : ""}" data-fwatch="${esc(b)}" role="checkbox" aria-checked="${saw}" aria-label="I saw ${esc(b)}">${saw ? "✓" : ""}</button>` : ""}<span class="bn"><button class="bandlink" data-bandp="${esc(b)}">${esc(b)}<span class="bchev" aria-hidden="true">›</span></button>${sub}${fw && own && d.endDate && d.endDate > d.date ? festDaySel(d, b) : ""}</span>
      <span class="vright">${Number(br[b]) ? oneSkull(Number(br[b])) : ""}<a class="chip spot" data-band="${esc(b)}" href="${spotifyUrl(b)}" target="_blank" rel="noopener" aria-label="Listen to ${esc(b)} on Spotify" title="Listen on Spotify"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M10 8.5v7l6-3.5z" fill="currentColor"/></svg></a></span></div>`; };
  const setBody = () => `${Object.entries(songs).map(([b, list]) => `<div class="vset"><div class="lbl">${esc(b)}${(d.slFrom || {})[b] ? ` · ${esc(fmtDate(d.slFrom[b].date))}${slStandIn(d, b)}` : ""}</div><ol>${(list || []).map(x => /\(tape\)$/i.test(x) ? `<li>${esc(x)}</li>` : `<li><a class="song" href="${esc(songUrl(b, x))}" target="_blank" rel="noopener">${esc(x)}</a></li>`).join("")}</ol></div>`).join("")}<div class="slplay"><button type="button" class="btn sm" data-copyset>Copy the setlist</button><span class="ro">Tap a song to play it on Spotify.</span></div>${slMissing(d, songs)}${d.setlistUrl ? `<div class="ro">From <a href="${esc(webUrl(d.setlistUrl))}" target="_blank" rel="noopener">setlist.fm</a></div>` : ""}`;
  const set = allSongs ? svRow({ k: id, ic: "note", t: "Setlist", s: `${allSongs} song${allSongs === 1 ? "" : "s"} from ${nSongBands} band${nSongBands > 1 ? "s" : ""}${Object.keys(d.slFrom || {}).length ? " (some from other nights)" : ""}`, body: setBody(), cls: "slwrap", id: "vj-setlist" })
    : d.setlist ? svRow({ k: id + ":sln", ic: "note", t: "Setlist notes", s: "", body: `<div class="vtext">${esc(d.setlist)}</div>` }) : "";
  const bill = `<section class="svsec" id="vj-bill"><h3>${fw ? (up ? "The lineup" : ro ? "Who they saw" : "Who you saw") : "The bill"}${fw && !up ? ` <span class="lbl">${counted(d).length} of ${lu.length}</span>` : ""}</h3>${fw && !up && own ? `<div class="tagrow fwtools"><button type="button" class="linkbtn" data-fwall="1">I saw them all</button>${(d.watched || []).length ? `<button type="button" class="linkbtn" data-fwall="0">Clear</button>` : ""}</div>` : ""}
    <div class="hbox vbands">${festDays(d, fw && ro && !up ? counted(d) : lu, ro).map(([day, list]) => `${day ? `<div class="fday lbl">${esc(day)}</div>` : ""}${list.map(band).join("")}`).join("")}${set}</div></section>`;

  // ----- Your plan / The details: who, then tickets (and travel)
  const rows = [], wx = pre && d.date && !gone ? wxLine(d) : "", spot = d.spot ? ` · ${esc(d.spot)}` : "", withT = pre ? "Going with" : "Went with";
  if (people.length) rows.push(svRow({ k: id + ":who", ic: "crew", t: withT, s: shortNames(people) + spot, body: own || people.length > 4 || people.some(p => p.uid) ? `${svPeople(people)}${own ? `<button type="button" class="btn sm" data-editmode="crew">Change who ${pre ? "you're going with" : "you went with"}</button>` : ""}` : "" }));
  else if (own) rows.push(svRow({ ic: "crew", t: withT, s: `Add who you${pre ? "'re going" : " went"} with`, attr: `data-editmode="crew"` }));
  if (own && !up) rows.push(svChatRow(d, people));
  const per = perTicket(d), qty = Number(d.ticketQty) || 0, tot = Number(d.ticketTotal) || 0, miles = Number(d.miles) ? `${Math.round(dist(Number(d.miles)))} ${distLbl()} round trip` : "", merch = Number(d.merchSpend) || 0;
  const tv = own && ME ? tixOf(id) : null, from = tv ? (tv.from || "").trim() : "", copies = tv ? (tv.tickets || []).length : 0, ex = own && upOrToday(d) ? extraOf(d) : null;
  const paid = per == null ? "" : pre ? svMoney(qty > 1 ? tot || per * qty : per) : `${svMoney(qty > 1 ? tot || per * qty : per)} for ${qty > 1 ? `${qty} tickets` : "a ticket"}`;
  const bits = [pre && qty ? `${qty} ticket${qty > 1 ? "s" : ""}` : "", paid, pre ? esc(from) : "", merch ? `${svMoney(merch)} merch` : "", miles, copies ? "copy saved" : "", ex && ex.n > 0 ? extraText(ex.n) + " offered" : ""].filter(Boolean).join(" · ");
  const lines = [per == null ? null : ["Paid", qty > 1 ? `${svMoney(per)} each, ${svMoney(tot || per * qty)} total` : svMoney(per)], merch ? ["Merch", svMoney(merch)] : null, miles ? ["Travel", miles] : null].filter(Boolean);
  const showStrip = own && (pre || from || copies);
  if (own) rows.push(svRow({ k: id + ":tix", id: "vj-tix", ic: "ticket", def: !!ex, t: pre ? "Your tickets" : "Tickets and travel", s: bits || (pre ? "Add where you bought them" : "Add what you spent"), body: `${lines.map(([a, b]) => `<div class="svline"><span>${a}</span><b>${esc(b)}</b></div>`).join("")}${showStrip ? ticketStrip(d, { edit: true, page: true }) : ""}<div class="tagrow">${pre && tix ? `<a class="btn sm" href="${esc(tix)}" target="_blank" rel="noopener">Tickets and info ↗</a>` : ""}<button type="button" class="btn sm" data-editmode="spend">${lines.length ? "Change what you spent" : "Add what you spent"}</button></div>${showStrip ? `<div class="ro">Only you can see where you bought them and your saved copies.</div>` : ""}${extraBox(d, owner)}` }));
  else if (bits) rows.push(svRow({ ic: "ticket", t: "Tickets and travel", s: bits }));
  const details = rows.length || wx ? `<section class="svsec" id="vj-crew"><h3>${pre ? (ro ? "The plan" : "Your plan") : "The details"}</h3><div class="hbox">${wx ? `<div class="svwx">${wx}</div>` : ""}${rows.join("")}</div></section>` : "";
  const notes = d.notes ? `<section class="svsec"><h3>Notes</h3><div class="vtext">${esc(d.notes)}</div></section>` : "";

  // A long festival still gets jump buttons: the bill alone can run to several screens.
  const jl = fw && lu.length > 12 ? [["bill", up ? "Lineup" : "Bands"], details && ["crew", up ? "Plan" : "Details"], media && ["media", "Photos"], ["cmts", "Comments"]].filter(Boolean) : [];
  const jump = jl.length ? `<nav class="vjump" aria-label="Jump to">${jl.map(([k, l]) => `<button type="button" data-vjump="${k}">${l}</button>`).join("")}</nav>` : "";
  const menu = `<span class="shmenu"><button class="btn shdots" data-shmenu aria-haspopup="true" aria-expanded="${SHOW_MENU}" aria-label="Show options">⋯</button>${SHOW_MENU ? `<div class="shpop" role="menu"><button role="menuitem" data-share>Share this show</button>${gone ? "" : `<button role="menuitem" data-offmark>Show cancelled?</button>`}</div>` : ""}</span>`;
  const top = `<div class="ptop"><button class="backlink" data-close>‹ Back</button><span class="tagrow">${ro ? `<span class="ro">${esc(S.openFriend === ME.uid ? "Crew view of your show" : (FR[S.openFriend] ? crewLabel(FR[S.openFriend]) : "Friend") + "'s show")}</span>` : `<button class="btn" data-editmode>Edit</button>`}${S.openFriend && ME && S.openFriend !== ME.uid ? friendShowMenu(d) : own && pre ? menu : own ? `<button class="btn" data-share aria-label="Share this show">Share</button>` : ""}</span></div>`;
  const fam = own && familyPending(d) ? `<div class="fampend">Added from ${esc(FR[d.addedBy] ? crewLabel(FR[d.addedBy]) : "your Crew Family")}'s log. Is this one yours too? <span class="tagrow"><button class="btn sm red" data-famyes="${esc(id)}">Yes, keep it</button><button class="btn sm" data-famnot="${esc(id)}">Not mine, remove it</button></span></div>` : "";
  const key = owner + "__" + id;
  const body = pre ? details + jump + festBox(d, ro, up) + bill + notes + media + crewPics : jump + media + crewPics + festBox(d, ro, up) + bill + details + notes;

  const html = `<div class="panel sview svp">${top}${fam}${hero}${offBox(d, ro)}${ro && S.openFriend !== ME.uid ? extraBox(d, owner) : ""}${r && !pre ? rates + actRow : actRow + rates}
    ${own && !gone ? showNudges(d) + sameDayNote(d) + (pre ? "" : dupOffer(d)) : ""}${own && !d.poster && (!d.posterSkip || posterOffersOf(d).length) ? `<div id="poOffer"></div>` : ""}
    ${body}
    <section class="svsec svcm quiet" id="vj-cmts"><h3>Comments</h3><div class="svc"><div class="socrow" data-soc="${esc(key)}">${hornsBtn(key, SOC.get(key))}<span class="likers ro"></span></div><div id="cmts"></div>
      ${S.openFriend === ME.uid ? "" : `<div class="cform"><input id="cin" maxlength="500" placeholder="${own ? "Add a note for your crew…" : "Say something…"}" aria-label="Write a comment"><button class="btn red" data-cpost>Post</button></div>`}</div></section></div>`; // your own show in a preview is for looking only
  const typed = sheet && $("#cin") ? $("#cin").value : "";
  $("#sheetRoot").innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="Show details">${html}</div>`;
  const sh = $("#sheetRoot .sheet"); if (sh && !fresh) { sh.scrollTop = scroll; document.querySelectorAll("#sheetRoot .svstrip").forEach((x, i) => { x.scrollLeft = strips[i] || 0; }); if (typed && $("#cin")) $("#cin").value = typed; }
  if (SOC.has(key)) paintSocial(key); // what we already have, so the page doesn't jump while it checks for more
  loadComments(); resolveSpotify(lu);
  if (!up && !gone) fillCrewRatings(d, owner);
  if ($("#poOffer")) posterCandidates(d).then(list => { const box = $("#poOffer"); if (!box || !list.length || draft !== d) return;
    box.innerHTML = `<button class="pobanner" data-poopen><img src="${esc(src(list[0].url))}" alt=""><span><b>Tour poster available</b><br><span class="ro">From ${esc(list[0].who.handle ? handleLabel(list[0].who.handle) : "someone")}${list.length > 1 ? ` +${list.length - 1} more` : ""}. Tap to preview.</span></span></button>`; });
}
// Horns and the comment box share one line until someone has said something.
function svQuiet(c){ const el = $("#vj-cmts"); if (el) el.classList.toggle("quiet", !c || (!c.likes.length && !c.comments.length)); }
// Edit, opened at the part you tapped.
function editAt(at){
  S.editing = true; renderSheet(true); const q = { rate: "[data-rate]", crew: "#f-crew", spend: "#f-ticketQty" }[at], el = q && $("#sheetRoot " + q); if (!el) return;
  for (let p = el.parentElement; p; p = p.parentElement) if (p.tagName === "DETAILS") p.open = true;
  requestAnimationFrame(() => el.scrollIntoView({ block: "center" }));
}
function svModal(title, body){ const root = $("#modalRoot"), close = () => { root.innerHTML = ""; root.onclick = null; };
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${title}"><div class="mbox svm"><h3>${title}</h3>${body}<div class="mbtns"><button type="button" class="btn ghost" data-svx>Close</button></div></div></div>`;
  root.onclick = e => { if (e.target.closest("[data-svx]") || e.target.classList.contains("modal")) close(); }; return close; }
// Told once, before anything changes for them: your crew sees your name as you typed it, your pick covers everyone else.
let NAMENOTE_T = 0;
function nameNoteSoon(ms = 1500){ clearTimeout(NAMENOTE_T); NAMENOTE_T = setTimeout(nameNote, ms); }
function nameNote(){
  if (!ME || !PROFILE || !S.loaded) return; const none = !firstWordOf(PROFILE.name); if (!none && (PROFILE.tagShow !== "handle" || PROFILE.nameNote)) return; if (none && tipHidden("name")) return;
  if (S.open || LB || $("#modalRoot").innerHTML.trim() || ["search", "chat", "first"].includes(S.tab) || !WN_DONE) return nameNoteSoon(4000); // never on top of something else
  const root = $("#modalRoot"), title = none ? "Add your name" : "Your crew will see your name", h = "@" + esc(PROFILE.handle || "");
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${title}"><div class="mbox svm"><h3>${title}</h3><p>${none ? `Your crew sees you as ${h}. Add a name and they'll see that instead, exactly as you type it.` : `On tags, chats and ratings, your crew will now see <b>${esc(String(PROFILE.name).trim())}</b>, exactly as you typed it. Outside your crew you're still <b>${h}</b>, on your public profile and shared images too.`}</p><p class="ro">Don't want your real name used? Put a nickname in the name field.</p><div class="mbtns"><button type="button" class="btn ghost" data-nnedit>${none ? "Add my name" : "Change my name"}</button><button type="button" class="btn red" data-nnok>${none ? "Not now" : "Got it"}</button></div></div></div>`;
  root.onclick = async e => { const b = e.target.closest("button"); if (!b) return; root.innerHTML = ""; root.onclick = null;
    if (none) tipHide("name"); if (b.hasAttribute("data-nnedit")) return editProfile(); // saving there counts as told
    if (!none) { PROFILE.nameNote = Date.now(); try { await updateDoc(doc(fdb, "users", ME.uid), { nameNote: PROFILE.nameNote }); } catch (err) { handleWriteErr(err); } } };
}
function svAdd(){
  if (!assets || !draft) return; const up = (k, l, acc) => `<label class="btn">${l}<input class="vh" type="file" multiple data-upkind="${k}" accept="${acc}" aria-label="${l}"></label>`;
  const close = svModal("What are you adding?", up("photos", "Photos or videos", ACCEPT_MEDIA) + up("merch", "Merch", "image/*")); $("#modalRoot").addEventListener("change", () => setTimeout(close, 0), { once: true });
}
document.addEventListener("click", e => {
  const t = e.target.closest && e.target.closest("[data-crewp],[data-svcal],[data-svadd],[data-cmore],[data-svics],[data-svday]");
  document.querySelectorAll(".cmpop:not([hidden])").forEach(p => { if (!t || p.previousElementSibling !== t) { p.hidden = true; p.previousElementSibling.setAttribute("aria-expanded", "false"); } });
  if (!t) return; const ds = t.dataset;
  if ("cmore" in ds) { const p = t.nextElementSibling; p.hidden = !p.hidden; t.setAttribute("aria-expanded", String(!p.hidden)); return; }
  if (!draft) return;
  if (ds.svday) { closeSheet(); openNext(ds.svday); }
  else if ("svcal" in ds) svModal("Add to your calendar", `<a class="btn" href="${esc(googleCalUrl(draft))}" target="_blank" rel="noopener" data-svx>Google Calendar</a><button type="button" class="btn" data-svics data-svx>Apple or other (.ics file)</button>`);
  else if ("svics" in ds) deliverIcs([draft], `${slug(draft)}-${draft.date}.ics`);
  else if (ds.crewp) { const u = ds.crewp; if (S.open) closeSheet(); openProfile(u); }
  else if ("svadd" in ds) svAdd();
});

/* ---------- Show day: tonight on one screen, in the order you need it ----------
   Getting in (tickets, directions, chat, weather), the lineup, the setlist as it happens, then the night. Each band is
   one line: tap it to rate. Everything saves as you tap. Opening today's show anywhere in your log lands here. */
function svRate(k, label, val, picker, small = "", bar = ""){
  return `<details class="svd svrt" data-slopen="${esc(k)}"${svOpen(k)}><summary class="hr"><span class="svt"><b>${label}</b>${small ? `<span class="s">${small}</span>` : ""}</span>${val ? bar || oneSkull(val) : `<span class="svgo">Rate</span>`}<span class="svch" aria-hidden="true">›</span></summary><div class="svbody">${picker}</div></details>`;
}
function renderShowDay(){
  const list = showsToday(), x = list.find(y => y.id === S.showDayId) || list[0];
  if (!x) { $("#view").innerHTML = `<div class="crew"><button class="backlink" data-hback>‹ Home</button><div class="empty"><h3>No show today</h3><div>Show day mode opens on the day of a show in your log.</div></div></div>`; return; }
  S.showDayId = x.id; const id = x.id;
  const cat = catalogFor(x), time = x.time || (cat && cat.h) || "", url = webUrl(x.ticketUrl) || (cat && cat.u) || "";
  if (!cat && !SD_LOADED.has(x.date)) { SD_LOADED.add(x.date); loadDiscover("").then(() => { if (S.tab === "showday" && catalogFor(x)) renderShowDay(); }); }
  let when = "Check your ticket for the start time";
  if (time) { const [h, m] = time.split(":").map(Number), start = new Date(); start.setHours(h, m || 0, 0, 0); const mins = Math.round((start - Date.now()) / 60000);
    when = mins > 0 ? `Starts ${fmtTime(time)}, in ${mins >= 60 ? Math.floor(mins / 60) + "h " : ""}${mins % 60}m` : mins > -240 ? `Started ${fmtTime(time)}. You should be in there 🤘` : `Started ${fmtTime(time)}`; }
  const tg = tagsOf(x).filter(t => !tagDeclined(x, t.uid, ME.uid)), tn = new Set(tg.map(t => String(t.name).trim().toLowerCase())), fam = togetherWith(x).filter(f => !tg.some(t => t.uid === f.uid));
  const people = [...crew(x).filter(n => !tn.has(n.trim().toLowerCase())).map(n => ({ n })), ...tg.map(t => ({ n: personLabel(t.uid, t.name), uid: t.uid, wait: !tagConfirmedBy(x, t.uid) })), ...fam.map(f => ({ n: personLabel(f.uid, "@" + f.handle), uid: f.uid }))].filter((p, i, a) => a.findIndex(q => q.n.toLowerCase() === p.n.toLowerCase()) === i);
  const today = isFest(x) && x.bandDay ? lineup(x).filter(b => x.bandDay[b] === todayISO) : [], order = (today.length ? today : lineup(x)).slice().reverse(), br = x.bandRatings || {}, rating = Number(x.rating) || 0, pit = Number(x.pit) || 0;
  const skulls = (attr, val, n) => `<span class="picker svpk" role="group">${[1, 2, 3, 4, 5].map(i => `<button data-${attr}="${n !== undefined ? esc(n) + "|" : ""}${i}" aria-pressed="${val >= i - 0.5}" aria-label="${i} skull${i > 1 ? "s" : ""}">${SKULLV(val, i)}</button>`).join("")}</span><span class="ro">Tap again for a half, a third time to clear.</span>`;
  const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([x.venue, x.city].filter(Boolean).join(", "))}`, link = (ic, label, u, cls = "") => `<a class="svact ${cls}" href="${esc(u)}" target="_blank" rel="noopener">${hic(ic, 24)}<span>${label}</span></a>`;
  const tv = tixOf(id), from = tv ? (tv.from || "").trim() : "", copies = tv ? (tv.tickets || []).length : 0, vurl = from && TIX_URL[from], qty = Number(x.ticketQty) || 0;
  const tixTile = vurl ? link("ticket", `Open ${esc(from)}`, vurl, "red") : copies ? svAct("ticket", "Saved copy", `data-tixopen="${esc(id)}:0"`, "red") : url ? link("ticket", "Tickets", url, "red") : "";
  const wx = wxLine(x), bars = `<span class="vbars" aria-hidden="true">${[1,2,3,4,5].map(i => `<i class="${pit >= i ? "on" : pit >= i - 0.5 ? "half" : ""}"></i>`).join("")}</span>`, nPics = items(x, "photos").length + items(x, "merch").length;
  const songs = Object.values(x.songs || {}).reduce((n, a) => n + (Array.isArray(a) ? a.length : 0), 0), live = liveSetlist(x);
  const y = window.scrollY, typed = $("#sdslIn") ? $("#sdslIn").value : "";
  $("#view").innerHTML = `<div class="showday svp">
    <div class="ptop"><button class="backlink" data-hback>‹ ${HOME_TABS.has(prevTab()) && prevTab() === "home" ? "Home" : "Back"}</button><span class="tagrow"><button class="btn" data-sdshare>Share</button></span></div>
    ${list.length > 1 ? `<div class="seg" role="group" aria-label="Today's shows" style="margin-top:12px">${list.map(z => `<button data-sdpick="${esc(z.id)}" aria-pressed="${z.id === x.id}">${esc(headline(z))}</button>`).join("")}</div>` : ""}
    ${svHero(x, true, `<span class="chip up">${x.date === todayISO ? "Tonight" : "On now"}</span>`, "", true)}
    <div class="sdnow"><b>${esc(when)}</b>${wx}</div>
    ${svActs([tixTile, link("near", "Directions", maps, tixTile ? "" : "red"), svChat(x)])}
    <section class="svsec"><h3>Your plan</h3><div class="hbox">
      ${people.length ? svRow({ k: id + ":who", ic: "crew", t: "Going with", s: shortNames(people), body: people.length > 4 || people.some(p => p.uid) ? `${svPeople(people)}` : "" }) : ""}
      ${svRow({ k: id + ":tix", id: "vj-tix", ic: "ticket", t: "Your tickets", s: [qty ? `${qty} ticket${qty > 1 ? "s" : ""}` : "", esc(from), copies ? "copy saved" : ""].filter(Boolean).join(" · ") || "Add where you bought them", body: `${ticketStrip(x, { edit: true, page: true })}<div class="ro">Only you can see this.</div>` })}</div></section>
    <section class="svsec"><h3>The lineup</h3><div class="hbox sdlu">${order.map((b, i) => svRate(`${id}:b:${normBand(b)}`, esc(b), Number(br[b]) || 0, `${skulls("sdband", Number(br[b]) || 0, b)}<button type="button" class="linkbtn" data-bandp="${esc(b)}">Band page</button>`, order.length > 1 ? (i === order.length - 1 ? "Headliner" : i === 0 ? "Opener" : "") : "")).join("")}
      ${live ? svRow({ k: id + ":live", ic: "note", t: "Setlist as it happens", s: songs ? `${songs} song${songs === 1 ? "" : "s"} so far` : "Tap songs as they're played", body: live }) : ""}</div></section>
    <section class="svsec"><h3>The night</h3><div class="hbox">
      ${svRate(id + ":all", "The show", rating, skulls("sdall", rating))}
      ${svRate(id + ":pit", "The pit", pit, `<span class="picker meter svpk" role="group">${[1, 2, 3, 4, 5].map(i => `<button data-sdpit="${i}" aria-pressed="${pit >= i - 0.5}" aria-label="Pit ${i}"><i style="background:${pit >= i ? "var(--blood)" : pit >= i - 0.5 ? "linear-gradient(90deg,var(--blood) 50%,var(--slab) 50%)" : "var(--slab)"}"></i></button>`).join("")}</span>`, "", bars)}
      ${svRow({ ic: "cam", t: "Add photos", s: nPics ? `${nPics} so far` : "", attr: "data-sdphotos" })}</div>
      <label class="field sdmo"><span class="lbl">Moment to remember</span><input id="sdHigh" value="${esc(x.highlight || "")}" placeholder="Ex: Wall of death during the last song"></label></section>
    <button class="btn ghost sdfull" data-open="${esc(id)}">Full show page: comments, notes and edits</button>
  </div>`;
  if (typed && $("#sdslIn")) $("#sdslIn").value = typed; if (window.scrollY !== y) window.scrollTo(0, y);
}
