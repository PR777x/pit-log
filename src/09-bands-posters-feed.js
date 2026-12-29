/* ---------- Band profile: photo + bio (MusicBrainz / Wikipedia), your history, crew, upcoming dates ---------- */
const BANDINFO = new Map();
function openBand(name){
  if (!name || holdForm(() => openBand(name))) return;
  if (S.open) { try { closeSheet(); } catch (_) {} }
  if (S.tab !== "band") S.bandBack = S.tab;
  S.band = name; S.tab = "band"; renderTab(); window.scrollTo(0, 0);
}
async function bandInfoFor(name){
  const k = normBand(name); if (BANDINFO.has(k)) return BANDINFO.get(k);
  const p = callAccount("bandInfo", { band: name }).catch(() => ({ found: false, name, err: true }));
  BANDINFO.set(k, p); const v = await p; BANDINFO.set(k, v); return v;
}
/* Band page: "What they've been playing" stays closed until tapped (no spoilers, and no lookup unless asked). */
const RECENT = { open: new Set(), data: new Map() };
function recentBody(name){
  const k = normBand(name), r = RECENT.data.get(k);
  if (r === undefined) { RECENT.data.set(k, null); callAccount("recentSetlists", { band: name }).then(j => RECENT.data.set(k, j.recent || false)).catch(e => RECENT.data.set(k, { err: e.message })).finally(() => { if (S.tab === "band" && normBand(S.band || "") === k) { const box = document.querySelector(".brecent"); if (box) box.innerHTML = recentBody(name); } }); }
  const cur = RECENT.data.get(k);
  if (cur === null) return `<div class="ro">Checking setlist.fm…</div>`;
  if (cur === false) return `<div class="ro">No recent setlists on setlist.fm for them yet.</div>`;
  if (cur.err) return `<div class="ro">Couldn't reach setlist.fm. Close and open this again in a minute.</div>`;
  const L = cur.last;
  return `<div class="ro">Last show with a setlist: <b class="bone">${esc(fmtDate(L.date))}</b> · ${esc([L.venue, L.city].filter(Boolean).join(", "))}${L.tour ? ` · ${esc(L.tour)}` : ""}</div>
    <ol class="setl">${L.songs.map(x => `<li>${esc(x)}</li>`).join("")}</ol>
    ${cur.of > 1 ? `<div class="lbl" style="margin-top:12px">Most played, last ${cur.of} shows</div><div class="rank">${cur.top.slice(0, 8).map(([song, n]) => `<div class="row"><span class="n">${esc(song)}</span><span class="num lbl" style="color:var(--bone)">${n}/${cur.of}</span><div class="track"><i style="width:${(n / cur.of * 100).toFixed(0)}%"></i></div></div>`).join("")}</div>` : ""}
    <div class="ro" style="margin-top:8px">From <a href="${esc(L.url || "https://www.setlist.fm")}" target="_blank" rel="noopener">setlist.fm</a></div>`;
}
document.addEventListener("toggle", e => { const d = e.target; if (!d || !d.dataset || d.dataset.brecent === undefined) return; const name = d.dataset.brecent, k = normBand(name);
  if (d.open) { RECENT.open.add(k); const box = d.querySelector(".brecent"); if (box && !box.innerHTML.trim()) box.innerHTML = recentBody(name); } else RECENT.open.delete(k); }, true);
/* Following a band: new tour dates near you as a phone alert, weekly unless they change it in Settings. */
function bandAvg(name){ const k = normBand(name); const r = S.shows.filter(s => !isUpcoming(s)).map(s => Number((s.bandRatings || {})[lineup(s).find(b => normBand(b) === k)]) || 0).filter(Boolean); return r.length ? r.reduce((a, b) => a + b, 0) / r.length : 0; }
// Followed = you chose to follow them (a high rating no longer follows a band on its own).
function follows(name){ const k = normBand(name); if ((PROFILE.followOff || []).includes(k)) return false; return (PROFILE.follow || []).some(b => normBand(b) === k); }
/* ---------- Follow and Bucket list: one control, everywhere a band shows up ----------
   A band is exactly one of: neither, Following, or Bucket list, and only that one button is lit. Bucket list is the
   step up from Following: it gets everything Following does (new tour dates near you in Discover, Just announced,
   the Sunday recap and on your phone) plus the top of every list and the On sale now tracker. Tap the lit button to
   turn it off; tap the other one to switch. */
function trackOf(name){ const k = normBand(name);
  if (bucketOf(PROFILE).some(b => normBand(b) === k)) return "bucket";
  return follows(name) ? "follow" : ""; }
function trackBtns(name, v){
  const st = trackOf(name), f = st === "follow", b = st === "bucket", n = esc(name);
  const fa = f ? `Stop following ${n}` : b ? `Move ${n} from your bucket list to Following` : `Follow ${n}`, ba = b ? `Take ${n} off your bucket list` : `Add ${n} to your bucket list`;
  if (v === "mini") return `<span class="track mini st-${st || "none"}" data-tband="${n}" data-tv="mini" role="group" aria-label="${n}">
    <button type="button" class="tkb${f ? " on" : ""}" data-trk="follow" aria-pressed="${f}" aria-label="${fa}"><i>${f ? "★" : "☆"}</i><span>${f ? "Following" : "Follow"}</span></button>
    <button type="button" class="tkb bk${b ? " on" : ""}" data-trk="bucket" aria-pressed="${b}" aria-label="${ba}"><i>${b ? "✓" : "+"}</i><span>Bucket</span></button></span>`;
  return `<span class="track st-${st || "none"}" data-tband="${n}" data-tv="${v || "full"}" role="group" aria-label="${n}">
    <button type="button" class="btn sm tkb${f ? " on" : ""}" data-trk="follow" aria-pressed="${f}" aria-label="${fa}">${f ? "★ Following" : "☆ Follow"}</button>
    <button type="button" class="btn sm tkb bk${b ? " on" : ""}" data-trk="bucket" aria-pressed="${b}" aria-label="${ba}">${b ? "✓ Bucket list" : "+ Bucket list"}</button></span>`;
}
/* Saving band lists: only what you added or removed is sent, so a change made on another phone in the meantime stays.
   The whole list is written only when something goes back into the middle of it (Undo), from the list as it is now. */
async function saveLists(next){
  const uni = {}, rem = {}, whole = {};
  for (const [f, list] of Object.entries(next)) { const cur = Array.isArray(PROFILE[f]) ? PROFILE[f] : [], add = list.filter(x => !cur.includes(x)), gone = cur.filter(x => !list.includes(x));
    if (!add.length && !gone.length && cur.length === list.length) continue;
    if (stable([...cur.filter(x => list.includes(x)), ...add]) !== stable(list)) { whole[f] = list; continue; }
    if (gone.length) rem[f] = arrayRemove(...gone); if (add.length) uni[f] = arrayUnion(...add); }
  Object.assign(PROFILE, next); cacheProfile();
  const parts = [rem, { ...uni, ...whole }].filter(x => Object.keys(x).length); if (!parts.length) return;
  const b = writeBatch(fdb); for (const x of parts) b.update(doc(fdb, "users", ME.uid), x); await b.commit();
}
// Puts one band back where it was, in the list as it is now.
const putBack = (now, old, k, keyOf = normBand) => { const i = old.findIndex(b => keyOf(b) === k), l = now.filter(b => keyOf(b) !== k); if (i >= 0) l.splice(Math.min(i, l.length), 0, old[i]); return l; };
const TRACK_HELP = "Following: new tour dates near you, once a week. Bucket list: a step up. You hear right away, and they go to the top of every list and the On sale now tracker.";
async function setTrack(name, next, quiet){
  const k = normBand(name), old = { bucket: bucketOf(PROFILE).slice(), follow: (PROFILE.follow || []).slice(), followOff: (PROFILE.followOff || []).slice() };
  const was = trackOf(name);
  let bucket = old.bucket.filter(b => normBand(b) !== k), follow = old.follow.filter(b => normBand(b) !== k), off = old.followOff.filter(x => x !== k);
  if (next === "bucket") { if (bucket.length >= 50) { toast("Bucket list is full (50 bands)"); return; } bucket.push(name); }
  else if (next === "follow") follow.push(name);
  const v = { bucket, follow: follow.slice(-300), followOff: off.slice(-300) };
  const put = async val => { const p = saveLists(val); refreshTrack(name); try { await p; } catch (e) { handleWriteErr(e); } };
  await put(v);
  if (quiet) return;
  const where = dateWhere(next === "bucket" ? "bucket" : "follow");
  const msg = next === "bucket" ? (was === "follow" ? `${name} moved up to your bucket list` : `${name} is on your bucket list. ${where}.`)
    : next === "follow" ? (was === "bucket" ? `${name} moved from your bucket list to Following` : `Following ${name}. ${where}.`)
    : was === "bucket" ? `${name} is off your bucket list` : `Not following ${name}`;
  toastUndo(msg, () => put({ bucket: putBack(bucketOf(PROFILE), old.bucket, k), follow: putBack(PROFILE.follow || [], old.follow, k), followOff: putBack(PROFILE.followOff || [], old.followOff, k, x => x) }));
}
// Redraw every control for that band in place (keeps scroll), then the screens whose lists depend on it.
function refreshTrack(name){
  const k = normBand(name);
  document.querySelectorAll(".track[data-tband]").forEach(el => { if (normBand(el.dataset.tband) !== k) return; const w = document.createElement("span"); w.innerHTML = trackBtns(el.dataset.tband, el.dataset.tv); el.replaceWith(w.firstElementChild); });
  if (S.tab === "me") renderMe(); else if (HOME_TABS.has(S.tab)) redrawHome(); else if (S.tab === "band" && normBand(S.band) === k) renderBand();
}
document.addEventListener("click", e => {
  const b = e.target.closest && e.target.closest("[data-trk]"); if (!b) return; const box = b.closest(".track"); if (!box) return;
  e.preventDefault(); e.stopPropagation();
  const name = box.dataset.tband, st = trackOf(name);
  const want = b.dataset.trk === "follow" ? "follow" : "bucket";
  setTrack(name, st === want ? "" : want);
}, true);

// Whose pictures these are, and how a band gets them changed or taken down.
function bandCredits(I){
  const link = (u, l) => u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${l}</a>` : l, bits = [];
  if (I && I.logo) bits.push(`Logo: ${esc(I.logo.credit || "")}${I.logo.credit && I.logo.src === "commons" ? ", " : ""}${I.logo.src === "commons" ? link(I.logo.page, "Wikimedia Commons") : ""}`.replace(/: $/, ": added by Pit Log"));
  if (I && I.image && I.imageCredit !== "your Vault") bits.push(`Photo: ${esc(I.imageCredit || "")}${I.imageCredit ? "" : link(I.wiki, "Wikimedia Commons")}`);
  return `<div class="bcred ro">${bits.length ? bits.join(". ") + ". " : ""}Band names, logos and photos belong to their owners and are only here to show who's who. Your band or your picture? <a href="terms.html#band-pictures" target="_blank" rel="noopener">Ask us to change it or take it down</a>.</div>`;
}
function renderBand(){
  const name = S.band || "", k = normBand(name);
  const has = s => (upOrToday(s) ? lineup(s) : counted(s)).some(b => normBand(b) === k);
  const mine = S.shows.filter(has).sort((a, b) => (b.date || "").localeCompare(a.date || "")), seen = mine.filter(countsAsShow), coming = mine.filter(toCome);
  const brs = mine.filter(onceStarted).map(s => Number((s.bandRatings || {})[lineup(s).find(b => normBand(b) === k)]) || 0).filter(Boolean);
  const avgB = brs.length ? brs.reduce((a, b) => a + b, 0) / brs.length : 0;
  const head = seen.filter(s => normBand(lineup(s)[0]) === k || (s.coHead && normBand(lineup(s)[1]) === k)).length;
  const crewSeen = friendList().map(f => ({ f, n: (f.shows || []).filter(s => countsAsShow(s) && has(s)).length })).filter(x => x.n).sort((a, b) => (countsShown(b.f) ? b.n : 1) - (countsShown(a.f) ? a.n : 1)); // the order gives nothing away either
  const crewGoing = friendList().filter(f => (f.shows || []).some(s => toCome(s) && has(s)));
  const inBucket = (PROFILE.bucket || []).some(b => normBand(b) === k);
  // Upcoming dates from the Discover catalog (Ticketmaster, PA/NJ/DE/NY).
  const dates = []; for (const r of discRows()) if (r.d >= todayISO && (r.l || []).some(b => normBand(b) === k)) dates.push(r);
  dates.sort((a, b) => a.d.localeCompare(b.d));
  const tours = [...new Set(dates.map(r => r.t).filter(Boolean))];
  const myV = myVenues();
  const info = BANDINFO.get(k), ready = info && !(info instanceof Promise);
  let I = ready ? info : null;
  // No photo out there: use one of your own (a photo tagged with them, else a poster from a show they played).
  if (I && !I.image) { const own = seen.flatMap(s => items(s, "photos").filter(m => m.type !== "video" && (m.bands || []).some(b => normBand(b) === k)).map(m => m.url || m.id))[0] || (seen.find(s => s.poster) && pid(seen.find(s => s.poster).poster));
    if (own) I = { ...I, image: src(own), imageSmall: "", imageCredit: "your Vault" }; }
  const tile = (l, v) => `<div class="tile"><div class="lbl">${l}</div><div class="v num">${v}</div></div>`;
  const link = (u, l) => u ? `<a class="chip blink" href="${esc(u)}" target="_blank" rel="noopener">${l}</a>` : "";
  $("#view").innerHTML = `<div class="bandp">
    <button class="backlink" data-bandback>‹ Back</button>
    <section class="bhero${I && I.image ? " hasimg" : ""}">${I && I.image ? `<div class="bimg"><img src="${esc(I.image)}" alt="${esc(name)}" referrerpolicy="no-referrer" data-alt="${esc(I.imageSmall || "")}" onerror="if(this.dataset.alt&&this.src!==this.dataset.alt){this.src=this.dataset.alt}else{this.closest('.bhero').classList.remove('hasimg');this.parentNode.remove()}"></div>` : ""}
      <div class="bhead">${I && I.logo ? rowPic(name, "big blogo", { u: I.logo.url, logo: true, tone: I.logo.tone || "own" }) : ""}<h2 class="bname">${esc((I && I.name) || name)}</h2>
        <div class="bmeta">${I ? esc([I.origin, I.formed ? (I.ended ? `${I.formed}–${I.ended === "yes" ? "" : I.ended}` : `since ${I.formed}`) : ""].filter(Boolean).join(" · ")) : `<span class="ro">Looking them up…</span>`}</div>
        ${I && I.genres && I.genres.length ? `<div class="tagrow">${I.genres.map(g => `<span class="chip dim">${esc(g)}</span>`).join("")}</div>` : ""}</div></section>
    <div class="tagrow">${link(spotifyUrl(name) && (I && I.links && I.links.spotify || spotifyUrl(name)), "▶ Spotify")}${I && I.links ? link(I.links.site, "Website") + link(I.links.instagram, "Instagram") + link(I.links.bandcamp, "Bandcamp") + link(I.links.youtube, "YouTube") : ""}
</div>
    <div class="btrack">${trackBtns(name, "full")}<div class="ro">${TRACK_HELP}</div></div>
    ${I && I.about ? `<section class="sect"><h3>About</h3><p class="babout">${esc(I.about)}</p>${I.wiki ? `<div class="ro">From <a href="${esc(I.wiki)}" target="_blank" rel="noopener">Wikipedia</a>${I.image ? `, photo ${I.imageCredit === "your Vault" ? "from your Vault" : "via " + esc(I.imageCredit || "Wikimedia Commons")}` : ""}.</div>` : ""}</section>` : ready && !I.found ? `<div class="ro" style="margin-top:8px">No profile found for this band yet.</div>` : ""}
    <section class="sect"><h3>You and ${esc((I && I.name) || name)}</h3>
      ${seen.length || coming.length ? `<div class="tiles">${tile("Times seen", seen.length)}${tile("As headliner", head)}${tile("First seen", seen.length ? parse(seen[seen.length - 1].date).y : "–")}${tile("Your rating", avgB ? fmtRating(avgB) : "–")}</div>
        <div class="plist">${coming.map(s => showRow(s, null, isUpcoming(s) ? "Coming up" : aheadWord(s))).join("")}${seen.slice(0, 6).map(s => showRow(s, null, "")).join("")}</div>${seen.length > 6 ? `<div class="ro">+${seen.length - 6} more in your log</div>` : ""}`
        : `<div class="ro">Not in your log yet.${inBucket ? " They're on your bucket list." : ""}</div>`}</section>
    ${crewSeen.length || crewGoing.length ? `<section class="sect"><h3>Your crew</h3>${crewGoing.length ? `<div class="ro">Going: <b class="bone">${crewGoing.map(f => esc(personLabel(f.uid, "@" + f.handle))).join(", ")}</b></div>` : ""}
      ${crewSeen.length ? `<div class="ro">Seen them: ${crewSeen.slice(0, 6).map(x => `<b class="bone">${esc(personLabel(x.f.uid, "@" + x.f.handle))}</b>${crewTimes(x.f, x.n)}`).join(" · ")}</div>` : ""}</section>` : ""}
    <section class="sect"><h3>Upcoming dates <span class="lbl">${dates.length}</span></h3>
      ${tours.length ? `<div class="ro" style="margin-bottom:6px">${esc(tours.slice(0, 2).join(" · "))}</div>` : ""}
      ${dates.length ? `<div class="tdates">${dates.slice(0, 8).map((r, i) => { const p = parse(r.d), inLog = S.shows.some(o => sameShow(o, { date: r.d, venue: r.v, lineup: r.l }));
        return `<div class="ddate${venueVisits(r.v, r.y, myV) ? " pv" : ""}"><span class="pdate"><b class="num">${p.d}</b>${MONTHS[p.m - 1]} · ${DAYS[p.dt.getDay()]}</span><div class="pt"><div class="dv"><button class="bandlink" data-venuep="${esc(r.v)}" data-vcity="${esc(r.y || "")}">${esc(r.v)}</button></div><div class="ro">${esc(r.y)}${normBand(r.l[0]) !== k ? ` · with ${esc(r.l[0])}` : ""}</div>
          <div class="tagrow">${inLog ? `<span class="chip tog">In your log</span>` : `${ticketLink(r.u)}<button class="chip catadd" data-bandadd="${i}">+ Add to my shows</button>`}</div></div></div>`; }).join("")}</div>${dates.length > 8 ? `<button class="btn ghost dmore" data-bandmore>See all ${dates.length} in Discover</button>` : ""}`
        : `<div class="ro">${DISC.months ? "No upcoming dates in the areas Pit Log covers right now." : "Loading tour dates…"}</div>`}</section>
    ${FEAT.setlist ? `<section class="sect"><details class="spoil" data-brecent="${esc(name)}" ${RECENT.open.has(k) ? "open" : ""}><summary><span class="fst"><h3>What they've been playing</h3><span class="ro">Hidden in case you'd rather be surprised. Tap to show their latest setlist.</span></span><span class="chev" aria-hidden="true">›</span></summary><div class="brecent">${RECENT.open.has(k) ? recentBody(name) : ""}</div></details>${bandSongsLink(name, seen)}</section>` : bandSongsLink(name, seen)}
    <section class="sect"><h3>Past tours</h3><div class="ro" style="margin-bottom:8px">Find a night you were at, with the full bill and setlists.</div>${FEAT.setlist ? `<button class="btn" data-bandpast>Search past shows</button>` : `<div class="soon"><b>Coming soon:</b> past tours from setlist.fm.</div>`}</section>
    ${touredWith(name, dates)}
    ${bandCredits(I)}${FEAT.admin ? `<button type="button" class="linkbtn" data-admbandgo="${esc(name)}">Change this band's pictures (admin)</button>` : ""}
  </div>`;
  S.bandDates = dates.slice(0, 8); savedTours(name);
  if (!info) bandInfoFor(name).then(() => { if (S.tab === "band" && normBand(S.band) === k) renderBand(); });
  if (!DISC.months) loadDiscover().then(() => { if (S.tab === "band" && normBand(S.band) === k) renderBand(); });
}
// Discover → Bands: every band you know of, whether or not they're touring. Search any band to open its profile.
const BANDQ = { q: "", list: "all", n: 40, key: "" };
document.addEventListener("click", e => { const m = e.target.closest && e.target.closest("[data-bmore]"); if (m && S.tab === "disc") { const y = window.scrollY; BANDQ.n += 60; drawBands(); window.scrollTo(0, y); } });
document.addEventListener("click", e => { const b = e.target.closest && e.target.closest("[data-blist]"); if (!b || S.tab !== "disc") return; BANDQ.list = b.dataset.blist; drawBands(); window.scrollTo({ top: 0, behavior: "smooth" }); });
function bandDirectory(){
  const m = new Map(), add = (name, f) => { const k = normBand(name); if (!k) return; const e = m.get(k) || { name, k, seen: 0, up: 0, crew: new Set(), bucket: false, fol: false, dates: 0 }; f(e); m.set(k, e); };
  for (const s of S.shows) for (const b of toCome(s) ? billOf(s) : countsAsShow(s) ? counted(s) : []) add(b, e => toCome(s) ? e.up++ : e.seen++);
  for (const b of (PROFILE.bucket || [])) add(b, e => { e.bucket = true; });
  for (const b of followOf(PROFILE)) add(b, e => { e.fol = true; });
  for (const f of friendList()) for (const s of (f.shows || [])) for (const b of lineup(s)) add(b, e => e.crew.add(f.uid));
  for (const r of discRows()) if (r.d >= todayISO) for (const b of (r.l || []).slice(0, 4)) add(b, e => { e.dates++; });
  return [...m.values()];
}
function renderBands(){
  $("#view").innerHTML = `<div class="disc">${dviewSeg()}
    <form id="bandForm" class="dsearch" autocomplete="off"><input class="search" id="bq" value="${esc(BANDQ.q)}" placeholder="Find any band" autocapitalize="none" spellcheck="false" aria-label="Band"><button class="dfbtn" type="submit" aria-label="Open band">Go ›</button></form>
    <div id="bres"></div></div>`;
  drawBands();
  if (!DISC.months) loadDiscover().then(() => { if (S.tab === "disc" && S.disc.view === "bands") drawBands(); });
}
function drawBands(){
  const box = $("#bres"); if (!box) return;
  const q = BANDQ.q.trim().toLowerCase(), all = bandDirectory().filter(e => !q || e.name.toLowerCase().includes(q));
  const card = e => `<div class="bandcard"><button type="button" class="bc-main" data-bandp="${esc(e.name)}"><span class="bc-n">${esc(e.name)}</span><span class="bc-m">${[ e.seen ? `<span class="chip">Seen ${e.seen}×</span>` : "", e.up ? `<span class="chip up">Going</span>` : "", e.dates ? `<span class="chip pvc">${e.dates} date${e.dates > 1 ? "s" : ""}</span>` : "", e.crew.size && !e.seen ? `<span class="chip tog">${e.crew.size} crew</span>` : ""].join("")}</span></button>${trackBtns(e.name, "mini")}</div>`;
  const sect = (title, list, note, lim) => list.length ? `<section class="sect"><h3>${title} <span class="lbl">${list.length}</span></h3>${note ? `<div class="ro" style="margin-bottom:6px">${note}</div>` : ""}<div class="bandlist">${list.slice(0, lim || list.length).map(card).join("")}</div></section>` : "";
  const by = f => (a, b) => f(b) - f(a) || a.name.localeCompare(b.name);
  const bucket = all.filter(e => e.bucket).sort(by(e => e.dates * 10 + e.crew.size));
  const following = all.filter(e => e.fol && !e.bucket).sort(by(e => e.dates * 10 + e.crew.size));
  const mine = all.filter(e => e.seen && !e.bucket).sort(by(e => e.seen * 100 + e.dates));
  const crewOnly = all.filter(e => !e.seen && !e.bucket && !e.fol && e.crew.size).sort(by(e => e.crew.size * 10 + e.dates));
  const touring = all.filter(e => e.dates && !e.seen && !e.bucket && !e.fol && !e.crew.size).sort(by(e => e.dates));
  const exact = q && !all.some(e => e.name.toLowerCase() === q) ? `<button class="bandcard any" data-bandp="${esc(BANDQ.q.trim())}"><span class="bc-n">${esc(BANDQ.q.trim())}</span><span class="bc-m ro">Open band profile</span><span class="chev">›</span></button>` : "";
  // One list at a time, picked from a swipeable row (All shows a few of each).
  const lists = [["all", "All"], ["bucket", "Bucket list", bucket], ["following", "Following", following], ["seen", "Seen", mine], ["crew", "Crew's bands", crewOnly], ["touring", "Touring near you", touring]].filter(x => !x[2] || x[2].length);
  const pick = lists.some(x => x[0] === BANDQ.list) ? BANDQ.list : "all";
  if (BANDQ.key !== pick + "|" + q) { BANDQ.key = pick + "|" + q; BANDQ.n = 40; } // one list shows 40 bands, then more as you scroll
  const chips = q ? "" : `<div class="dchips" role="group" aria-label="Which bands">${lists.map(([k, l, arr]) => `<button class="dchip${pick === k ? " on" : ""}" data-blist="${k}" aria-pressed="${pick === k}">${l}${arr ? ` <span class="dcn">${arr.length}</span>` : ""}</button>`).join("")}</div>`;
  const one = (title, list, note, k) => pick === "all" || q ? sect(title, list, note, q ? 60 : 4) + (!q && list.length > 4 ? `<button class="linkbtn seeall" data-blist="${k}">See all ${list.length} ›</button>` : "") : pick === k ? sect(title, list, note, BANDQ.n) + (list.length > BANDQ.n ? `<button class="btn ghost dmore" data-bmore>Show more bands (${list.length - BANDQ.n} left)</button>` : "") : "";
  box.innerHTML = chips + exact + one("Bucket list", bucket, "", "bucket") + one("Following", following, "Tour alerts only, not on your bucket list.", "following") + one("Bands you've seen", mine, "", "seen") + one("Your crew's bands", crewOnly, "Bands your crew has seen or is going to, that you haven't.", "crew") + one("Touring near you", touring, "Bands with upcoming dates near you that you haven't seen yet.", "touring")
    || `<div class="empty"><h3>No bands match</h3><div>Tap <b>Go</b> to look up "${esc(BANDQ.q)}" anyway.</div></div>`;
  autoMore("[data-bmore]");
}
document.addEventListener("input", e => { if (e.target.id === "bq") { BANDQ.q = e.target.value; clearTimeout(BANDQ.t); BANDQ.t = setTimeout(drawBands, 120); } });
document.addEventListener("submit", e => { if (e.target.id === "bandForm") { e.preventDefault(); const v = ($("#bq").value || "").trim(); if (v) openBand(v); } });
function bandClick(t){
  if (t.dataset.bandp) { openBand(t.dataset.bandp); return true; }
  if (S.tab !== "band") return false;
  if (t.hasAttribute("data-bandback")) { if (NAV.stack.length) { history.back(); return true; } S.tab = S.bandBack && S.bandBack !== "band" ? S.bandBack : "home"; renderTab(); return true; }
  if (t.dataset.bandadd !== undefined) { const r = (S.bandDates || [])[Number(t.dataset.bandadd)]; if (r) openSheetFrom({ date: r.d, lineup: r.l, coHead: !!r.c, venue: r.v, city: r.y, tour: r.t || "" }); return true; }
  if (t.hasAttribute("data-bandmore")) { S.disc.view = "up"; S.disc.q = S.band; S.disc.mode = "all"; S.tab = "disc"; renderTab(); return true; }
  if (t.hasAttribute("data-bandpast")) { S.disc.view = "past"; PAST.q = S.band; S.tab = "disc"; renderTab(); searchPast(false); return true; }
  return false;
}

/* ---------- Tour poster offers ----------
   When you save a show without a poster, look for the same tour logged by someone else (your crew, or anyone's
   public shows): same headliner, plus the same tour name or a date within ~6 weeks. Offer their poster with a preview. */
// Posters your crew offered on this show (the server adds these when someone in your crew adds one), minus any you turned down.
const posterOffersOf = s => !s || s.poster ? [] : (Array.isArray(s.posterOffers) ? s.posterOffers : []).filter(o => o && o.url && !(s.posterDeclined || []).includes(o.url));
async function posterCandidates(s){
  const offered = posterOffersOf(s).map(o => ({ url: o.url, who: o.anon ? { uid: "", handle: "" } : { uid: o.from, handle: o.handle || "" }, show: { date: o.date || s.date, venue: o.venue || "" } }));
  const head = normBand(lineup(s)[0] || ""); if (!head || !s.date) return offered;
  const tour = normBand(s.tour || ""), day = iso => parse(iso).dt.getTime() / 864e5;
  const fits = o => { if (!o || !o.poster || !o.date) return false; const lu = lineup(o).map(normBand); if (!lu.includes(head)) return false;
    const t2 = normBand(o.tour || ""), near = Math.abs(day(o.date) - day(s.date)) <= 45;
    return tour && t2 ? (t2 === tour || t2.includes(tour) || tour.includes(t2)) && Math.abs(day(o.date) - day(s.date)) <= 400 : near; };
  const out = [...offered], seen = new Set([...(s.posterDeclined || []), ...offered.map(o => o.url)]);
  const push = (o, who) => { const u = pid(o.poster); if (!u || seen.has(u)) return; seen.add(u); out.push({ url: u, who, show: o }); };
  for (const f of friendList()) for (const o of (f.shows || [])) if (fits(o)) push(o, f);
  try { await fetchPublicBand(head); for (const o of (MATCH.pub.get("bandKeys:" + head) || [])) if (fits(o) && o.ownerUid !== (ME && ME.uid)) push(o, o.posterCredit ? { uid: o.ownerUid, handle: o.ownerHandle || "" } : { uid: "", handle: "" }); } catch (_) {}
  return out.slice(0, 4);
}
async function offerPoster(s, afterSave){
  if (!s || !s.id || s.poster || (s.posterSkip && !posterOffersOf(s).length)) return;
  const list = await posterCandidates(s); if (!list.length) return;
  const cur = S.shows.find(x => x.id === s.id); if (!cur || cur.poster) return;
  if (afterSave && $("#modalRoot").innerHTML) return;
  let pick = 0;
  const root = $("#modalRoot");
  const draw = () => { root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Tour poster available"><div class="mbox posteroffer">
    <h3>Tour poster available</h3>
    <div class="ro">${list.length > 1 ? `${list.length} people logged this tour with a poster. Pick one for` : `${list[0].who.handle ? esc(handleLabel(list[0].who.handle)) : "Someone who was there"} logged this tour with a poster. Use it for`} <b class="bone">${esc(headline(s))}</b> on ${esc(fmtDate(s.date))}?</div>
    <div class="poprev"><img src="${esc(src(list[pick].url))}" alt="Tour poster${list[pick].who.handle ? " from " + esc(handleLabel(list[pick].who.handle)) : ""}" onerror="this.alt='Preview unavailable'"></div>
    <div class="ro" style="text-align:center">From ${list[pick].who.handle ? esc(handleLabel(list[pick].who.handle)) + "'s" : "a"} ${esc(fmtDate(list[pick].show.date))} show${list[pick].show.venue ? " at " + esc(list[pick].show.venue) : ""}</div>
    ${list.length > 1 ? `<div class="pothumbs">${list.map((c, i) => `<button class="pothumb${i === pick ? " on" : ""}" data-popick="${i}" aria-label="Poster ${i + 1}"><img src="${esc(src(c.url))}" alt=""></button>`).join("")}</div>` : ""}
    <div class="mbtns"><button class="btn ghost" data-pono>No thanks</button><button class="btn red" data-poyes>Use this poster</button></div></div></div>`; };
  draw();
  root.onclick = async e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.popick) { pick = Number(b.dataset.popick); draw(); return; }
    // No thanks turns down just the posters shown here; a different poster for this tour can still be offered later.
    if (b.hasAttribute("data-pono")) { root.innerHTML = ""; root.onclick = null; const urls = list.map(c => c.url);
      try { const cur = S.shows.find(x => x.id === s.id) || s; await updateDoc(myShow(s.id), { posterDeclined: [...new Set([...(cur.posterDeclined || []), ...urls])].slice(-50), posterOffers: (cur.posterOffers || []).filter(o => o && !urls.includes(o.url)) }); } catch (_) {} return; }
    if (b.hasAttribute("data-poyes")) {
      const c = list[pick]; b.disabled = true; b.textContent = "Adding…";
      try { const m = await copyMedia({ url: c.url, type: "image" }, s.id, "poster", c.who.uid);
        await updateDoc(myShow(s.id), { poster: { url: m.url, path: m.path, ...(m.sharedFrom ? { sharedFrom: m.sharedFrom } : {}) }, posterOffers: [], posterAt: Date.now() });
        toast("Poster added 🤘"); } catch (err) { handleWriteErr(err); }
      root.innerHTML = ""; root.onclick = null;
    }
  };
}

// From an Activity item or a phone alert: open the show, then the poster preview.
function openPosterOffer(id){
  const s = S.shows.find(x => x.id === id); if (!s) { toast("That show was deleted"); return; }
  S.tab = "shows"; renderTab(); openSheet(id);
  if (s.poster) { toast("This show already has a poster"); return; }
  setTimeout(() => offerPoster(S.shows.find(x => x.id === id) || s), 350);
}

/* ---------- Crew feed: what your crew added lately ---------- */
const relTime = ms => { const m = Math.round((Date.now() - ms) / 60000); if (m < 1) return "just now"; if (m < 60) return m + "m ago"; const h = Math.round(m / 60); if (h < 24) return h + "h ago"; const d = Math.round(h / 24); return d < 7 ? d + "d ago" : fmtDate(new Date(ms).toISOString().slice(0, 10)); };
/* Feed events: logged / going, rated, photos added, tour poster added, and "just saw" for shows from the last few
   days. Several things one person did to one show within two hours read as one line ("logged and rated"). */
const KIND_ORDER = ["cancelled", "extra", "logged", "going", "attended", "rated", "photos", "poster"];
const FEED_SORTS = [["recent", "Most recent"], ["relevant", "Most relevant"], ["dateDesc", "Show date, newest first"], ["dateAsc", "Show date, oldest first"]];
function feedItems(){
  const raw = [], dayMs = iso => parse(iso).dt.getTime();
  const myBands = new Set([...S.shows.flatMap(x => isUpcoming(x) ? [] : counted(x)), ...bucketOf(PROFILE), ...followOf(PROFILE)].map(normBand));
  for (const f of friendList()) for (const s of (f.shows || [])) {
    if (ME && s.addedBy === ME.uid) continue; // shows you put in their log (Crew Family)
    if (!s.date) continue;
    const up = isUpcoming(s) || s.date === todayISO, ago = (dayMs(todayISO) - dayMs(s.date)) / 864e5;
    const ev = (kind, at) => raw.push({ kind, at, s, f });
    if (s.cancelled) { if (Number(s.cancelled.at) && Date.now() - s.cancelled.at < 30 * 864e5) ev("cancelled", Number(s.cancelled.at)); continue; } // a cancelled night only says so
    { const x = extraOf(s); if (x && x.n > 0) ev("extra", Number(x.at)); }
    if (Number(s.addedAt)) ev(up ? "going" : "logged", Number(s.addedAt));
    if (Number(s.ratedAt) && Number(s.rating) && !up) ev("rated", Number(s.ratedAt));
    if (Number(s.photosAt) && items(s, "photos").length) ev("photos", Number(s.photosAt));
    if (Number(s.posterAt) && s.poster) ev("poster", Number(s.posterAt));
    if (!up && ago >= 0 && ago <= 3 && !raw.some(e => e.s === s)) ev("attended", dayMs(s.date) + 23 * 36e5); // "just saw", when nothing else happened
    if (!raw.some(e => e.s === s) && Math.abs(ago) <= 60) ev(up ? "going" : "attended", 0); // older shows with no timestamps
  }
  // One person, one show, close together: one line.
  const merged = [];
  for (const e of raw.sort((a, b) => b.at - a.at)) {
    const m = merged.find(x => x.f.uid === e.f.uid && x.s === e.s && (Math.abs(x.at - e.at) < 2 * 36e5 || !e.at || e.kind === "attended"));
    if (m) { if (!m.kinds.includes(e.kind) && e.kind !== "attended") { m.kinds.push(e.kind); m.kinds.sort((p, q) => KIND_ORDER.indexOf(p) - KIND_ORDER.indexOf(q)); } continue; }
    merged.push({ ...e, kinds: [e.kind] });
  }
  // The same night logged by several of your crew reads as one line.
  const out = [];
  for (const e of merged) {
    const same = out.find(x => x.kinds.join() === e.kinds.join() && ["logged", "going", "attended", "cancelled"].includes(e.kinds[0]) && e.kinds.length === 1 && sameShow(x.s, e.s));
    if (same) { if (!same.who.some(w => w.uid === e.f.uid)) same.who.push(e.f); same.at = Math.max(same.at, e.at); continue; }
    out.push({ ...e, who: [e.f] });
  }
  out.push(...top5FeedItems()); // "picked their top 5 of 2026"
  const score = x => { const s = x.s, up = isUpcoming(s) || s.date === todayISO, age = x.at ? (Date.now() - x.at) / 864e5 : 30;
    let v = 4 * Math.exp(-age / 10);
    if (sameAny(s, S.shows)) v += 3; if (Array.isArray(s.taggedUids) && ME && s.taggedUids.includes(ME.uid)) v += 3;
    if (lineup(s).some(b => myBands.has(normBand(b)))) v += 2; if (up && !sameAny(s, S.shows)) v += 1.5;
    if (x.top5) { const sc = t5Score(top5Of(ME.uid, x.year), x.list); v += 2 + (sc ? sc.nights + sc.bands * .5 : 0); }
    if (x.kinds.includes("photos") || x.kinds.includes("poster")) v += 1; if (Number(s.rating) >= 4.5) v += .5; if (x.who.length > 1) v += .5 * (x.who.length - 1);
    return v; };
  const sort = S.feedSort, byDate = (a, b) => (a.s.date || "").localeCompare(b.s.date || "");
  const cmp = sort === "relevant" ? (a, b) => score(b) - score(a) : sort === "dateDesc" ? (a, b) => byDate(b, a) || b.at - a.at : sort === "dateAsc" ? (a, b) => byDate(a, b) || b.at - a.at : (a, b) => (b.at - a.at) || byDate(b, a);
  return out.sort(cmp);
}
function feedVerb(x, plural){
  const s = x.s, n = items(s, "photos").length, words = { logged: "logged", going: plural ? "are going to" : "is going to", rated: "rated", photos: `added ${n} photo${n === 1 ? "" : "s"} from`, poster: "added a tour poster for", attended: "just saw", extra: `has ${extraText((s.extra || {}).n || 1)} for`, cancelled: `had a show ${({ postponed: "postponed", moved: "moved" })[(s.cancelled || {}).status] || "cancelled"}:` };
  const k = x.kinds; if (k.length === 1) return k[0] === "logged" && x.at && Date.now() - x.at < 864e5 ? "just logged" : words[k[0]];
  const parts = k.map(t => ({ logged: "logged", going: "is going to", rated: "rated", photos: `added ${n} photo${n === 1 ? "" : "s"} to`, poster: "added a poster to", attended: "saw", extra: `has ${extraText((s.extra || {}).n || 1)} for` })[t]).filter(Boolean);
  return parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1];
}
const FEED_OPEN = new Set();
// One line of the crew feed (Home shows the newest two; the Your crew page has them all).
function feedRow(item){
  if (item.top5) return top5FeedRow(item); const { s, f, who, at } = item, skull = skullRow;
    const up = isUpcoming(s) || s.date === todayISO, mine = sameAny(s, S.shows);
    const tagged = Array.isArray(s.taggedUids) && ME && s.taggedUids.includes(ME.uid);
    const names = who.map(w => esc(personLabel(w.uid, "@" + w.handle)));
    const whoTxt = names.length > 2 ? `${names[0]}, ${names[1]} +${names.length - 2}` : names.join(" and ");
    const verb = feedVerb(item, names.length > 1);
    const thumb = item.kinds.includes("photos") ? (m0 => m0.thumb || m0.url)(items(s, "photos").filter(m => m.type !== "video").slice(-1)[0] || {}) : s.poster ? pid(s.poster) : (m0 => m0.thumb || m0.url)(items(s, "photos").find(m => m.type !== "video") || {});
    const chips = [];
    if (s.cancelled) chips.push(`<span class="chip off">${offWord(s.cancelled)}${s.cancelled.to ? ` · ${esc(fmtDate(s.cancelled.to))}` : ""}</span>`); else if (item.kinds.includes("extra")) chips.push(`<button type="button" class="chip tixx" data-fopen="${esc(f.uid)}|${esc(s.id)}">See the ticket ›</button>`);
    if (mine) chips.push(`<span class="chip tog">${up ? "You're going too" : "You were there too"}</span>`);
    else if (tagged) chips.push(`<span class="chip up">You're tagged</span>`);
    if (up && !mine && !s.cancelled) chips.push(`<span class="chip up">${s.date === todayISO ? "Tonight" : "Upcoming"}</span>`);
    return `<article class="fitem">${avatar(f.photo, f.name, "sm")}
      <button class="fmain" data-fopen="${esc(f.uid)}|${esc(s.id)}" aria-label="Open ${esc(headline(s))}">
        ${(m => m ? `<div class="fmile">${esc(m)}</div>` : "")(feedMilestone(f, s))}<div class="fwho"><b>${whoTxt}</b> ${verb}${at ? ` <span class="ro">· ${esc(relTime(at))}</span>` : ""}</div>
        <div class="fshow">${esc(headline(s) || "A show")}</div>
        <div class="ro">${esc([support(s).length ? "w/ " + support(s).slice(0, 3).join(", ") : "", s.venue, fmtDate(s.date)].filter(Boolean).join(" · "))}</div>
        ${!up && Number(s.rating) ? `<div>${skull(Number(s.rating))}</div>` : ""}
      </button>
      ${thumb ? `<img class="fthumb" src="${esc(src(thumb))}" alt="" loading="lazy" onerror="this.remove()">` : ""}
      ${chips.length || (up && !mine) ? `<div class="tagrow fact">${chips.join("")}${up && !mine && !s.cancelled ? `<button class="chip catadd" data-feedadd="${esc(f.uid)}|${esc(s.id)}">+ Add to my shows</button>` : ""}</div>` : ""}
      ${(() => { const key = f.uid + "__" + s.id, c = SOC.get(key), open = FEED_OPEN.has(key);
        return `<div class="fsoc" data-soc="${esc(key)}">${hornsBtn(key, c)}<button class="fcm${open ? " on" : ""}" data-fcmt="${esc(key)}" aria-expanded="${open}"><span>💬</span><b>${c && c.comments.length || ""}</b></button><span class="likers ro">${c && c.likes.length ? "🤘 " + esc(likeNames(c)) : ""}</span></div>
        ${open ? `<div class="fthread" data-thread="${esc(key)}"><div class="cmlist">${c ? commentHTML(key, c) : `<div class="ro">Loading…</div>`}</div><div class="cform"><input class="fin" data-fin="${esc(key)}" maxlength="500" placeholder="Say something…" aria-label="Write a comment"><button class="btn red" data-fpost="${esc(key)}">Post</button></div></div>` : ""}`; })()}
    </article>`;
}
async function fillHomeDiscover(){
  await loadDiscover(S.home ? "near" : "");
  const box = $("#hdisc"); if (!box || S.tab !== "recap") return;
  if (!DISC.months || !DISC.months.length) { box.innerHTML = `<div class="ro">Tour dates load every day.</div>`; return; }
  const keep = S.disc; S.disc = { ...keep, mode: "foryou", q: "", st: S.home ? "near" : "", g: "", minDates: 1, sameTour: false, showHidden: false, sort: "soon" };
  let res; try { res = buildGroups(); } finally { S.disc = keep; }
  const list = res.shown, bk = list.filter(g => g.bk), fl = list.filter(g => g.fol), fresh = list.filter(g => g.isNew), pv = list.filter(g => g.pv.length);
  const nums = `<div class="hrow">${[[list.length, "tours for you"], [bk.length, "bucket list"], [fresh.length, "just announced"]].map(([n, l]) => `<div class="hnum"><b class="num">${n}</b><span>${l}</span></div>`).join("")}</div>`;
  const top = [...bk, ...fl, ...fresh, ...pv, ...list].filter((g, i, a) => a.indexOf(g) === i).slice(0, 3);
  box.innerHTML = nums + (top.length ? top.map(g => `<div class="hdline"><span class="ro"><b class="bone">${esc(headline(g.show))}</b> · ${esc(rangeText(g))}</span>${g.bk ? `<span class="chip bkc">Bucket list</span>` : g.fol ? `<span class="chip bkc">Following</span>` : g.isNew ? `<span class="chip up">New</span>` : g.pv.length ? `<span class="chip pvc">Your venue</span>` : ""}</div>`).join("") : `<div class="ro">Nothing new for your bands yet. Add some to your bucket list.</div>`);
}


/* ---------- Band page: toured with ----------
   Bands this band has shared a tour with, counted in tours (not nights). Past tours come from setlist.fm (looked
   up on request, then kept for a month); upcoming ones from Discover. Tap a band to see the tours; each tour
   opens the full list of dates in Discover. */
/* The same tour often appears under slightly different names ("Impericon Never Say Die! Tour" and "… Tour 2022",
   "Darker Still USA 2023 Tour"). Names are compared without years, "tour", region words and punctuation, and
   tours with the same core name within a year of each other count as one. */
const TOUR_NOISE = /\b(?:19|20)\d{2}\b|\b(?:the|tour|tours|north|american|america|usa|us|na|eu|europe|european|uk|leg|part|pt|world|headline|headlining|dates|edition|run)\b/g;
const tourKey = n => String(n || "").toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").replace(TOUR_NOISE, " ").replace(/\s+/g, " ").trim() || String(n || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
const tourDay = d => d ? Date.parse(d + "T12:00:00Z") / 864e5 : NaN;
function mergeTours(list){
  const out = [];
  for (const t of list.slice().sort((a, b) => (a.first || "").localeCompare(b.first || ""))) {
    const k = tourKey(t.name), hit = out.find(o => o._k === k && (!(o.last && t.first) || tourDay(t.first) - tourDay(o.last) <= 365));
    if (!hit) { out.push({ ...t, _k: k, _n: { [t.name]: t.shows || 0 } }); continue; }
    hit._n[t.name] = (hit._n[t.name] || 0) + (t.shows || 0);
    if (t.first && (!hit.first || t.first < hit.first)) hit.first = t.first; if (t.last && (!hit.last || t.last > hit.last)) hit.last = t.last;
    hit.shows = (hit.shows || 0) + (t.shows || 0); if (t.together || hit.together) hit.together = (hit.together || 0) + (t.together || 0); if (t.upcoming) hit.upcoming = true;
  }
  // Keep the name used most, or the shorter one on a tie.
  return out.map(({ _k, _n, ...t }) => ({ ...t, name: Object.entries(_n).sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0] }));
}
const TOURS = new Map(), TOURS_OPEN = new Set();
try { const c = JSON.parse(localStorage.getItem("pitlog.bandTours") || "{}"); for (const [k, v] of Object.entries(c)) if (Date.now() - (v.at || 0) < (v.d && v.d.deep ? 7 : 1) * 864e5) TOURS.set(k, v.d); } catch (_) {}
function saveTours(){ try { const o = {}; [...TOURS.entries()].filter(([, v]) => v && !(v instanceof Promise) && !v.err).slice(-40).forEach(([k, v]) => { o[k] = { at: Date.now(), d: v }; }); localStorage.setItem("pitlog.bandTours", JSON.stringify(o)); } catch (_) {} }
/* A festival listing puts the whole bill on one Ticketmaster event, so sharing it doesn't mean two bands toured together. */
const FEST_RE = /\b(festival|fest)\b/i;
const isFestRow = r => !!(r && (r.x || FEST_RE.test(r.t || "") || (r.l || []).some(b => FEST_RE.test(b)) || (r.l || []).length >= 8));
function touredWith(name, dates){
  if (!FEAT.setlist && !dates.length) return "";
  const k = normBand(name), past = TOURS.get(k), me = k;
  // Upcoming: whoever is on the same Discover dates, grouped by tour name (or "Upcoming dates").
  const up = new Map();
  for (const r of dates) { if (isFestRow(r)) continue; const t = r.t || "Upcoming dates"; for (const b of (r.l || [])) { const bk = normBand(b); if (!bk || bk === me) continue;
    const e = up.get(bk) || { band: b, tours: new Map() }; const x = e.tours.get(t) || { name: t, first: r.d, last: r.d, shows: 0, together: 0, upcoming: true }; x.together++; if (r.d > x.last) x.last = r.d; if (r.d < x.first) x.first = r.d; e.tours.set(t, x); up.set(bk, e); } }
  const all = new Map();
  for (const [bk, e] of up) all.set(bk, { band: e.band, tours: [...e.tours.values()] });
  if (past && past.partners) for (const p of past.partners) { const bk = normBand(p.band), e = all.get(bk) || { band: p.band, tours: [] };
    for (const t of p.tours) if (!e.tours.some(x => tourKey(x.name) === tourKey(t.name) && x.first === t.first)) e.tours.push(t); all.set(bk, e); }
  const list = [...all.values()].map(e => ({ ...e, tours: mergeTours(e.tours).sort((a, b) => (b.last || "").localeCompare(a.last || "")) })).sort((a, b) => b.tours.length - a.tours.length || (b.tours[0].last || "").localeCompare(a.tours[0].last || ""));
  const yrs = t => { const a = (t.first || "").slice(0, 4), b = (t.last || "").slice(0, 4); return a && b && a !== b ? `${a}–${b}` : a || b; };
  const row = (p, i) => { const open = TOURS_OPEN.has(k + "|" + normBand(p.band)), n = p.tours.length;
    return `<div class="twrow${open ? " open" : ""}"><button type="button" class="twhead" data-twopen="${esc(normBand(p.band))}" aria-expanded="${open}"><b>${esc(p.band)}</b><span class="lbl">${n} tour${n > 1 ? "s" : ""}</span><span class="chev" aria-hidden="true">›</span></button>
      ${open ? `<div class="twtours">${p.tours.map(t => `<div class="twtour"><div><b>${esc(t.name)}</b><div class="ro">${esc(yrs(t))}${t.upcoming ? " · upcoming" : ""}${t.together ? ` · ${t.together} night${t.together > 1 ? "s" : ""} together${t.shows ? ` (of ${t.shows} we found)` : ""}` : ""}</div></div>
        <button class="chip" data-twgo="${esc(JSON.stringify({ b: name, t: t.name, y: (t.last || "").slice(0, 4), up: !!t.upcoming }))}">${t.upcoming ? "See dates" : "See the tour"} ›</button></div>`).join("")}</div>` : ""}</div>`; };
  const loading = past instanceof Promise, err = past && past.err;
  return `<section class="sect"><h3>Toured with${list.length ? ` <span class="lbl">${list.length}</span>` : ""}</h3>
    <div class="ro" style="margin-bottom:8px">Bands they've shared a tour with, by number of tours. Tap one to see which tours.</div>
    ${list.length ? `<div class="twlist">${list.slice(0, 30).map(row).join("")}</div>` : ""}
    ${FEAT.setlist ? (!past ? `<button class="btn" data-twload>${list.length ? "Add their past tours" : "Look up who they've toured with"}</button><div class="ro" style="font-size:12px;margin-top:4px">From setlist.fm. The first look-up for a band takes 10–20 seconds.</div>`
      : loading ? `<div class="ro">Checking their past tours on setlist.fm… (10–20 seconds)</div>`
      : err ? `<div class="ro">${esc(err)}</div><button class="btn ghost sm" data-twload>Try again</button>`
      : !past.partners.length && !list.length ? `<div class="ro">setlist.fm doesn't have tour names on their recent shows, so there's nothing to match yet.</div>` : `<div class="ro" style="font-size:12px">Past tours from setlist.fm (${past.deep ? `their full history: ${past.tours.length} named tours` : `their ${past.tours.length} most recent named tours`}).</div>`) : ""}
    ${FEAT.setlist && !(past && past.deep) ? tourAskBox(name) : ""}
  </section>`;
}
// On opening a band page: pick up anything already saved on the server (a deep pull, or someone's earlier
// look-up). Costs no setlist.fm calls; if nothing is saved the "Look up" button stays.
const TOURS_ASKED = new Set();
function savedTours(name){
  const k = normBand(name); if (!FEAT.setlist || TOURS.has(k) || TOURS_ASKED.has(k)) return; TOURS_ASKED.add(k);
  callAccount("bandTours", { band: name, saved: true }).then(r => { if (r && !r.none && !r.busy && r.partners) { TOURS.set(k, r); saveTours(); if (S.tab === "band" && normBand(S.band) === k) renderBand(); } }).catch(() => {});
}
// Ask for a band's full tour history (done from the admin page, since each one uses a lot of setlist.fm calls).
const TOURASK = new Map();
function tourAskBox(name){
  const k = normBand(name), a = TOURASK.get(k);
  if (a === undefined) { TOURASK.set(k, null); callAccount("tourRequest", { band: name, check: true }).then(r => { TOURASK.set(k, r || {}); if (S.tab === "band" && normBand(S.band) === k) renderBand(); }).catch(() => TOURASK.set(k, {})); }
  if (a && a.asked) return `<div class="ro twask">✓ Full tour history requested${a.asks > 1 ? ` (${a.asks} people asked)` : ""}. You'll get a notification in Activity when it's ready.</div>`;
  return `<div class="twask"><button class="btn ghost sm" data-twask${a && a.busy ? " disabled" : ""}>Request their full tour history</button><div class="ro" style="font-size:12px">This only covers their most recent tours. Full histories take a lot of setlist.fm look-ups, so they're run in batches; we'll let you know when it's in.</div></div>`;
}
async function loadTours(name){
  const k = normBand(name); if (TOURS.get(k) instanceof Promise) return;
  const p = callAccount("bandTours", { band: name }).then(r => { TOURS.set(k, r.busy ? { err: "Too many look-ups today. Try again tomorrow." } : r); saveTours(); })
    .catch(e => { TOURS.set(k, { err: e.message || "Couldn't reach setlist.fm" }); });
  TOURS.set(k, p); renderBand(); await p; if (S.tab === "band" && normBand(S.band) === k) renderBand();
}
document.addEventListener("click", async e => {
  const t = e.target.closest && e.target.closest("[data-twopen],[data-twload],[data-twgo],[data-twask]"); if (!t || S.tab !== "band") return;
  const k = normBand(S.band);
  if (t.hasAttribute("data-twload")) { TOURS.delete(k); loadTours(S.band); return; }
  if (t.hasAttribute("data-twask")) { TOURASK.set(k, { busy: true }); renderBand();
    try { const r = await callAccount("tourRequest", { band: S.band }); if (r.error) throw new Error(r.error); TOURASK.set(k, r); toast("Requested. We'll let you know when it's ready."); }
    catch (err) { TOURASK.set(k, {}); toast(err.message || "Couldn't send the request"); } renderBand(); return; }
  if (t.dataset.twopen) { const key = k + "|" + t.dataset.twopen; TOURS_OPEN.has(key) ? TOURS_OPEN.delete(key) : TOURS_OPEN.add(key); renderBand(); return; }
  let g = {}; try { g = JSON.parse(t.dataset.twgo); } catch (_) { return; }
  if (g.up) { S.disc.view = "up"; S.disc.q = g.b; S.disc.mode = "all"; S.tab = "disc"; renderTab(); window.scrollTo(0, 0); return; }
  // Past: search the band's shows for that year in Discover → Past shows, then open that tour.
  S.disc.view = "past"; PAST.bands = []; PAST.q = g.b; PAST.year = g.y || ""; PAST.by = "tour"; S.tab = "disc"; renderTab(); window.scrollTo(0, 0);
  const sel = $("#pyear"); if (sel) sel.value = PAST.year;
  await searchPast(false);
  const want = normBand(g.t), grp = (PAST.groups || []).find(x => normBand(x.name) === want);
  if (grp) { PAST.open.add(grp.key); drawPast(); setTimeout(() => { const el = [...document.querySelectorAll("[data-gkey]")].find(x => x.dataset.gkey === grp.key); if (el) el.scrollIntoView({ block: "start", behavior: "smooth" }); }, 80); }
});

/* ---------- Venue page: your nights there, your crew's, what's coming up, photos and directions ---------- */
const cityKey = c => String(c || "").split(",")[0].trim().toLowerCase();
const atVenue = (s, V) => vkey(s.venue) === vkey(V.name) && (!V.city || !s.city || cityKey(s.city) === cityKey(V.city));
function openVenue(name, city){
  if (!name || holdForm(() => openVenue(name, city))) return;
  if (S.open) { try { closeSheet(); } catch (_) {} }
  if (S.tab !== "venue") S.venueBack = S.tab;
  S.venue = { name, city: city || "" }; S.tab = "venue"; renderTab(); window.scrollTo(0, 0); setTimeout(() => window.scrollTo(0, 0), 60);
}
function renderVenue(){
  const V = S.venue || { name: "", city: "" };
  const mine = S.shows.filter(s => atVenue(s, V)).sort((a, b) => (b.date || "").localeCompare(a.date || "")), seen = mine.filter(countsAsShow), coming = mine.filter(toCome);
  const city = V.city || (mine.find(s => s.city) || {}).city || "";
  const been = mine.filter(onceStarted), rated = been.filter(s => Number(s.rating) > 0), avg = rated.length ? rated.reduce((a, s) => a + Number(s.rating), 0) / rated.length : 0;
  const bands = counts(seen.flatMap(counted)).slice(0, 10);
  const crew = friendList().map(f => ({ f, n: (f.shows || []).filter(s => countsAsShow(s) && atVenue(s, { name: V.name, city })).length })).filter(x => x.n).sort((a, b) => (countsShown(b.f) ? b.n : 1) - (countsShown(a.f) ? a.n : 1)); // the order gives nothing away either
  const dates = discRows().filter(r => r.d >= todayISO && vkey(r.v) === vkey(V.name) && (!city || cityKey(r.y) === cityKey(city))).sort((a, b) => a.d.localeCompare(b.d));
  const pics = mine.filter(s => !isUpcoming(s)).flatMap(s => items(s, "photos").filter(m => m.type !== "video").map(m => ({ m, s }))).slice(0, 12);
  const tile = (l, v) => `<div class="tile"><div class="lbl">${l}</div><div class="v num">${v}</div></div>`;
  const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([V.name, city].filter(Boolean).join(", "))}`;
  S.venueDates = dates.slice(0, 10);
  $("#view").innerHTML = `<div class="bandp venuep">
    <button class="backlink" data-venueback>‹ Back</button>
    <section class="vphead"><h2 class="bname">${esc(V.name)}</h2><div class="bmeta">${esc(city || "City unknown")}</div>
      <div class="tagrow"><a class="chip blink" href="${esc(maps)}" target="_blank" rel="noopener">Directions ›</a>${pics.length ? `<button class="chip" data-venuevault>Photos in the Vault ›</button>` : ""}</div></section>
    <section class="sect"><h3>You and ${esc(V.name)}</h3>
      ${mine.length ? `<div class="tiles">${tile("Nights here", seen.length)}${tile("First time", seen.length ? parse(seen[seen.length - 1].date).y : "–")}${tile("Last time", seen.length ? parse(seen[0].date).y : "–")}${tile("Avg rating", avg ? fmtRating(avg) : "–")}</div>
        <div class="plist">${coming.map(s => showRow(s, null, isUpcoming(s) ? "Coming up" : aheadWord(s))).join("")}${seen.slice(0, 8).map(s => showRow(s, null, "")).join("")}</div>${seen.length > 8 ? `<div class="ro">+${seen.length - 8} more nights here in your log</div>` : ""}`
        : `<div class="ro">You haven't logged a show here yet.</div>`}</section>
    ${bands.length ? `<section class="sect"><h3>Bands you've seen here</h3><div class="tagrow">${bands.map(b => `<button class="chip bandlink2" data-bandp="${esc(b.name)}">${esc(b.name)}${b.n > 1 ? ` · ${b.n}×` : ""}</button>`).join("")}</div></section>` : ""}
    ${crew.length ? `<section class="sect"><h3>Your crew here</h3><div class="ro">${crew.slice(0, 8).map(x => `<b class="bone">${esc(personLabel(x.f.uid, "@" + x.f.handle))}</b>${crewTimes(x.f, x.n)}`).join(" · ")}</div></section>` : ""}
    ${pics.length ? `<section class="sect"><h3>Your photos here</h3><div class="vpgal">${pics.map(({ m, s }) => `<button class="vpic" data-venueshow="${esc(s.id)}" aria-label="Open ${esc(headline(s))}, ${esc(fmtDate(s.date))}"><img src="${esc(src(m.thumb || m.id))}" alt="" loading="lazy"></button>`).join("")}</div></section>` : ""}
    <section class="sect"><h3>Coming up here <span class="lbl">${dates.length}</span></h3>
      ${dates.length ? `<div class="tdates">${dates.slice(0, 10).map((r, i) => { const p = parse(r.d), inLog = S.shows.some(o => sameShow(o, { date: r.d, venue: r.v, lineup: r.l }));
        return `<div class="ddate"><span class="pdate"><b class="num">${p.d}</b>${MONTHS[p.m - 1]} · ${DAYS[p.dt.getDay()]}</span><div class="pt"><div class="dv"><button class="bandlink" data-bandp="${esc(r.l[0])}">${esc(r.l[0])}</button></div><div class="ro">${esc((r.l || []).slice(1, 4).join(" · "))}${r.t ? `${r.l.length > 1 ? " · " : ""}${esc(r.t)}` : ""}</div>
          <div class="tagrow">${inLog ? `<span class="chip tog">In your log</span>` : `${ticketLink(r.u)}<button class="chip catadd" data-venueadd="${i}">+ Add to my shows</button>`}</div></div></div>`; }).join("")}</div>`
        : `<div class="ro">${DISC.months ? "Nothing announced here in the areas Pit Log covers right now." : "Loading upcoming shows…"}</div>`}</section>
  </div>`;
  if (!DISC.months) loadDiscover().then(() => { if (S.tab === "venue") renderVenue(); });
}
function venueClick(t){
  if (t.dataset.venuep !== undefined) { openVenue(t.dataset.venuep, t.dataset.vcity || ""); return true; }
  if (S.tab !== "venue") return false;
  if (t.hasAttribute("data-venueback")) { if (NAV.stack.length) { history.back(); return true; } S.tab = S.venueBack && S.venueBack !== "venue" ? S.venueBack : "home"; renderTab(); return true; }
  if (t.dataset.venueadd !== undefined) { const r = (S.venueDates || [])[Number(t.dataset.venueadd)]; if (r) openSheetFrom({ date: r.d, lineup: r.l, coHead: !!r.c, venue: r.v, city: r.y, tour: r.t || "" }); return true; }
  if (t.dataset.venueshow) { openSheet(t.dataset.venueshow); return true; }
  if (t.hasAttribute("data-venuevault")) { S.vault.by = "venue"; S.vault.sel = S.venue.name; S.tab = "vault"; renderTab(); return true; }
  return false;
}

document.addEventListener("change", e => { if (!e.target.matches || !e.target.matches("select[data-feedsortsel]")) return; S.feedSort = e.target.value; S.feedN = 15; try { localStorage.setItem("pitlog.feedSort", S.feedSort); } catch (_) {} redrawHome(); });
