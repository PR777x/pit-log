/* ---------- Shows tab ---------- */
const festChip = s => isFest(s) ? `<span class="chip">Festival${multiDay(s) ? ` · ${daysBetweenIso(s.date, s.endDate) + 1} days` : ""}</span>` : "";
function ticket(s, firsts, opts){
  opts = opts || {};
  const p = parse(s.date), up = isUpcoming(s), lu = lineup(s);
  const sup = support(s), firstsHere = (firsts[s.id]||[]), rating = Number(s.rating)||0;
  const media = [...items(s,"photos"), ...items(s,"merch")];
  const vids = media.filter(m=>m.type==="video").length;
  const ci = coverInfo(s), cov = ci.u, npics = media.filter(m => m.type !== "video").length;
  const thumbs = cov ? [] : [pid(s.poster), ...media.filter(m=>m.type!=="video").map(m=>m.thumb || m.id)].filter(Boolean).slice(0,5);
  const stub = cov
    ? `<div class="stub cov${ci.logo ? " lgc" + picCls(ci) : ""}">${ci.logo && ci.tone !== "own" ? "" : `<img class="cbg" src="${esc(cov)}" alt="" aria-hidden="true" loading="lazy">`}<img class="cimg" src="${esc(cov)}" alt="" loading="lazy" onerror="this.parentNode.classList.add('noimg')"><div class="cdate"><span class="mo">${MONTHS[(p.m||1)-1].toUpperCase()}</span><span class="dd num">${p.d||"?"}</span><span class="dw">${DAYS[p.dt.getDay()]}</span></div>${npics ? `<span class="ccount">${npics} photo${npics > 1 ? "s" : ""}</span>` : ""}</div>`
    : `<div class="stub"><div class="mo">${MONTHS[(p.m||1)-1].toUpperCase()}</div><div class="dd num">${p.d||"?"}</div><div class="dw">${DAYS[p.dt.getDay()]}</div></div>`;
  return `<button class="ticket ${up?'upcoming':''}${cov ? " hascov" : ""}${opts.friend && S.tab!=="crew" && opts.friend !== ME.uid ? " crewt" : ""}" ${opts.friend ? `data-fopen="${esc(opts.friend)}|${esc(s.id)}"` : `data-open="${esc(s.id)}"`} aria-label="Open ${esc(lu[0]||'show')}">
    ${stub}
    <div class="tbody">
      <div class="head">${esc(headline(s)||"Untitled show")}</div>
      ${sup.length ? `<div class="sup"><b>w/</b> ${esc(sup.join(" · "))}</div>` : ""}
      ${s.tour ? `<div class="ttour">${esc(s.tour)}</div>` : ""}
      <div class="venue">${esc([s.venue, s.city].filter(Boolean).join(" — ") || "Venue unknown")}</div>
      <div class="chips">
        ${s.cancelled ? `<span class="chip off">${offWord(s.cancelled)}</span>` : upOrToday(s) ? `<span class="chip up">${aheadWord(s)}</span>` : ""}${(x => x && x.n > 0 ? `<span class="chip tixx">${extraText(x.n)}</span>` : "")(extraOf(s))}${isFest(s) ? `${festChip(s)}${up ? "" : festPending(s) ? (opts.friend ? "" : `<span class="chip up">Tick who you saw</span>`) : `<span class="chip">Saw ${counted(s).length} of ${billOf(s).length}</span>`}` : ""}${familyPending(s) ? `<span class="chip unsure">Yours too?</span>` : ""}
        ${s.unsure ? `<span class="chip unsure">Unconfirmed</span>` : ""}
        ${!up && rating ? `<span class="skulls" aria-label="${fmtRating(rating)} of 5">${[1,2,3,4,5].map(i=>SKULLV(rating, i)).join("")}</span>` : ""}
        ${crew(s).map(c=>{ const tg = tagFor(s, c); const h = tg && FR[tg.uid] ? FR[tg.uid].handle : ""; return `<span class="chip crew${tg?" tg":""}"${h?` title="@${esc(h)}"`:""}>${esc(tg ? personLabel(tg.uid, c) : c)}</span>`; }).join("")}
        ${firstsHere.length && firstsHere.length < lu.length ? `<span class="chip first">${firstsHere.length} new band${firstsHere.length>1?"s":""}</span>` : ""}
        ${s.spot ? `<span class="chip">${esc(s.spot)}</span>` : ""}
        ${togetherChips(s, opts)}
        ${vids ? `<span class="chip vid">${vids} video${vids>1?"s":""}</span>` : ""}
        ${!opts.friend && posterOffersOf(s).length ? `<span class="chip poav">Poster available</span>` : ""}
      </div>
      ${thumbs.length ? `<div class="thumbs">${thumbs.map(id=>`<img src="${src(id)}" alt="" loading="lazy" onerror="this.remove()">`).join("")}</div>` : ""}
    </div>
  </button>`;
}

function statusBlock(){
  let html = S.error ? `<div class="note">${esc(S.error)}</div>` : "";
  if (!S.loaded) html += S.slow ? `<div class="empty"><h3>Still loading…</h3><div>The log can't be reached yet. Check your connection.${DB_SAFE ? " If you're on a work or school network, it may be blocking Pit Log; try your phone's data." : " Close any other Pit Log tabs or app windows, then reload."}</div></div>` : skel("tickets");
  return html;
}
/* Grey outlines of the page while data loads (instead of "Loading…"). */
function skel(kind, n = 3){
  const line = (w, h = 12) => `<span class="sk" style="width:${w};height:${h}px"></span>`;
  const ticket = () => `<div class="skcard skticket"><span class="sk skdate"></span><div class="skcol">${line("55%", 20)}${line("35%")}${line("70%")}</div></div>`;
  const tour = () => `<div class="skcard"><div class="skcol">${line("50%", 20)}${line("70%")}${line("40%")}<div class="skrow">${line("30%", 22)}${line("26%", 22)}</div></div></div>`;
  const kpis = `<div class="skkpis">${[1, 2, 3, 4].map(() => `<span class="sk" style="height:64px"></span>`).join("")}</div>`;
  const body = kind === "tours" ? Array.from({ length: n }, tour).join("") : kind === "home" ? kpis + Array.from({ length: n }, ticket).join("") : Array.from({ length: n }, ticket).join("");
  return `<div class="skel" aria-busy="true" aria-label="Loading">${body}</div>`;
}

const SORTS = { newest: "Newest first", oldest: "Oldest first", rating: "Top rated", venue: "Venue A–Z", band: "Band A–Z" };
const sortKey = s => String(s||"").replace(/^the\s+/i, "").toLowerCase();
function sortShows(list){
  const byDateDesc = (a,b) => (b.date||"").localeCompare(a.date||"");
  const k = S.sort;
  if (k === "oldest") return list.sort((a,b) => (a.date||"").localeCompare(b.date||""));
  if (k === "rating") { const ahead = s => isUpcoming(s) || (upOrToday(s) && !Number(s.rating)); return list.sort((a,b) => (ahead(a) - ahead(b)) || ((Number(b.rating)||0) - (Number(a.rating)||0)) || byDateDesc(a,b)); }
  if (k === "venue") return list.sort((a,b) => (!a.venue - !b.venue) || sortKey(a.venue).localeCompare(sortKey(b.venue)) || byDateDesc(a,b));
  if (k === "band") return list.sort((a,b) => sortKey(lineup(a)[0]).localeCompare(sortKey(lineup(b)[0])) || byDateDesc(a,b));
  return list.sort(byDateDesc);
}
function groupOf(s){
  const k = S.sort, p = parse(s.date);
  if (k === "rating") { if (isUpcoming(s) || (upOrToday(s) && !Number(s.rating))) return ["Upcoming", ""]; const r = Number(s.rating)||0; return r ? [`${fmtRating(r)} skull${r>1?"s":""}`, ""] : ["Unrated", ""]; }
  if (k === "venue") return [s.venue || "Venue unknown", s.city || ""];
  if (k === "band") { const c = sortKey(lineup(s)[0]).charAt(0).toUpperCase(); return [/[A-Z]/.test(c) ? c : "#", ""]; }
  if (S.lview === "wall" && S.showView !== "cal") return upOrToday(s) ? ["Upcoming", ""] : [String(p.y||"Undated"), ""];
  return [MONTHS[(p.m||1)-1], String(p.y||"")];
}

/* Someone's shows under headings like the ones above: what's coming up first (soonest first; a show counts through its last
   day), then the past by month and year, newest first. Long logs draw 30, then more as you scroll near the end. key says
   which list it is, so another one starts at the top again. After drawing, call autoMore("[data-datemore]"). */
const byDate = shows => [shows.filter(upOrToday).sort((a, b) => a.date.localeCompare(b.date)), shows.filter(s => !upOrToday(s)).sort((a, b) => (b.date || "").localeCompare(a.date || ""))];
function dateList(up, past, row, key, upLabel = "Coming up"){
  if (S.moreKey !== key) { S.moreKey = key; S.moreN = 30; }
  const all = [...up, ...past]; let last = ""; if (!all.length) return "";
  return `<div class="list">${all.slice(0, S.moreN).map((s, i) => { const p = parse(s.date), g = i < up.length ? upLabel : p.y ? MONTHS[p.m - 1] : "No date", k = g + "|" + p.y, h = k === last ? "" : `<div class="month">${esc(g)} <span class="lbl" style="font-size:13px">${p.y || ""}</span></div>`; last = k; return h + row(s); }).join("")}</div>
    ${all.length > S.moreN ? `<button class="btn ghost dmore" data-datemore>Show more (${all.length - S.moreN} left)</button>` : ""}`;
}

function renderShows(){
  if (S.showView === "cal") return renderCal();
  if (!S.listYear) { if (!S.loaded) S.listYear = String(new Date().getFullYear()); else S.listYear = defListYear(); S.listYearAuto = !S.loaded; }
  else if (S.listYearAuto && S.loaded) { S.listYear = defListYear(); S.listYearAuto = false; }
  let list = [...S.shows, ...(S.crewOn ? crewOverlay() : [])].filter(inListYear);
  if (S.filter === "attended") list = list.filter(s => !upOrToday(s));
  if (S.filter === "upcoming") list = list.filter(upOrToday);
  const q = S.q.trim().toLowerCase();
  if (q) list = list.filter(s => [...lineup(s), s.venue, s.city, ...crew(s), s.tour, s._f && FR[s._f] ? crewLabel(FR[s._f]) + " @" + FR[s._f].handle : ""].join(" ").toLowerCase().includes(q));
  sortShows(list);
  const firsts = firstSightings();
  // One search box + a Filter panel (folded away) instead of four rows of controls; what's on shows as chips.
  const active = [];
  if (S.filter !== "all") active.push([S.filter === "attended" ? "Attended" : "Upcoming", "data-filter", "all"]);
  if (S.crewOn) active.push(["Crew shows on", "data-crewtoggle", ""]);
  if (S.sort !== "newest") active.push([`Sort: ${SORTS[S.sort]}`, "data-sortreset", ""]);
  if (!yearScroll() && S.listYear !== defListYear()) active.push([S.listYear === "all" ? "All years" : S.listYear, "data-lyear", defListYear()]);
  const anyOn = active.length || S.q.trim();
  let html = `<div class="vrow">${viewSwitch()}</div>
  <div class="fbar"><input class="search" id="q" type="search" placeholder="Search band, venue, crew…" value="${esc(S.q)}" aria-label="Search shows">
    <button class="btn fbtn${S.fopen ? " on" : ""}" data-fpanel aria-expanded="${!!S.fopen}">Filter${active.length ? ` <b>${active.length}</b>` : ""}</button></div>
  ${S.fopen ? `<div class="fpanel">
    <div class="frow"><span class="lbl">Show</span><div class="seg" role="group" aria-label="Filter">${["all","attended","upcoming"].map(f=>`<button data-filter="${f}" aria-pressed="${S.filter===f}">${f}</button>`).join("")}</div></div>
    ${friendList().length ? `<div class="frow"><span class="lbl">Crew</span>${crewToggle()}</div>` : ""}
    <div class="frow"><span class="lbl">Sort</span><select id="sort" aria-label="Sort shows">${Object.entries(SORTS).map(([v,l])=>`<option value="${v}" ${S.sort===v?"selected":""}>${l}</option>`).join("")}</select></div>
    <label class="frow fcheck"><input type="checkbox" data-yearscroll ${yearScroll() ? "checked" : ""}> <span>One list, all years, with a break at each year</span></label>
    ${anyOn ? `<button class="btn ghost sm" data-fclear>Clear filters</button>` : ""}
  </div>` : ""}
  ${yearBar()}${yearSum()}
  ${top5Notice()}
  ${anyOn ? `<div class="tagrow fchips">${active.map(([l, a, v]) => `<button class="chip fchip" ${a}="${v}" aria-label="Remove filter ${esc(l)}">${esc(l)} ×</button>`).join("")}${active.length + (S.q.trim() ? 1 : 0) > 1 || (S.q.trim() && !active.length) ? `<button class="linkbtn fclear" data-fclear>Clear all</button>` : ""}</div>` : ""}` + statusBlock();
  const famN = S.shows.filter(familyPending).length;
  if (famN) html += `<button class="fambanner" data-famreview><b>${famN} show${famN > 1 ? "s" : ""} added from your Crew Family's log.</b> Are they yours too? Tap to review.</button>`;
  if (!S.loaded) {}
  else if (!S.shows.length) html += `<div class="empty bfempty"><h3>No shows logged yet</h3><div>Add one night with <b>+</b>, or catch up on years of shows in a few minutes.</div><div class="tagrow" style="justify-content:center"><button class="btn red" data-backfill>Add past shows fast</button><button class="btn" data-newshow>Add one show</button></div></div>`;
  else if (!list.length) html += S.listYear !== "all" && !q && S.filter === "all" ? `<div class="empty"><h3>No shows in ${esc(S.listYear)}</h3><div>Pick another year above, or <button class="linkbtn" data-lyear="all">show all years</button>.</div></div>`
    : `<div class="empty"><h3>Nothing matches</h3><div>Try another band, venue or name${S.listYear !== "all" ? `, or <button class="linkbtn" data-lyear="all">search all years</button>` : ""}.</div></div>`;
  else {
    const counts = {}; for (const s of list) { const g = groupOf(s).join("|"); counts[g] = (counts[g]||0) + 1; }
    // Long lists draw 30 cards first (quick on phones), then 60 more each time you scroll near the end.
    const lkey = [S.listYear, S.filter, S.sort, q, S.crewOn].join("|"); if (S.listKey !== lkey) { S.listKey = lkey; S.listN = 30; }
    const shown = list.slice(0, S.listN || 30);
    let lastKey = null, lastY = null; html += `<div class="list${S.lview === "wall" ? " wall" : ""}">`;
    const breaks = yearScroll() && (S.sort === "newest" || S.sort === "oldest"), perY = {}; if (breaks) for (const s of list) { const y = parse(s.date).y; (perY[y] = perY[y] || []).push(s); }
    for (const s of shown) {
      const [g, sub] = groupOf(s), key = g + "|" + sub;
      if (breaks && parse(s.date).y !== lastY) { lastY = parse(s.date).y; html += `<div class="yearbreak" id="yb-${lastY}"><b>${lastY}</b><span class="lbl">${seenText(perY[lastY])}</span></div>`; }
      if (key !== lastKey) { html += `<div class="month">${esc(g)} <span class="lbl" style="font-size:13px">${esc(sub)}${S.sort!=="newest"&&S.sort!=="oldest" ? `${sub?" · ":""}${counts[key]}` : ""}</span></div>`; lastKey = key; }
      html += S.lview === "wall" ? wallTile(s, s._f ? { friend: s._f } : null) : ticket(s, firsts, s._f ? { friend: s._f } : null);
    }
    html += `</div>`;
    if (list.length > shown.length) html += `<button class="btn ghost dmore" data-listmore>Show more (${list.length - shown.length} left)</button>`;
  }
  $("#view").innerHTML = html;
  autoMore("[data-listmore]");
  // Keep the picked year in view: the bar is redrawn on every change and would jump back to the first year.
  const yb = $("#view .yearbar"), on = yb && yb.querySelector('[aria-pressed="true"]');
  if (on) yb.scrollLeft = Math.max(0, on.offsetLeft - (yb.clientWidth - on.offsetWidth) / 2);
}

/* ---------- Vault tab ---------- */
// Every media entry, with the show it came from
function allMedia(){
  const out = [];
  for (const s of sorted()) {
    if (s.poster) out.push({ it: { id: pid(s.poster), url: pid(s.poster), path: s.poster.path, type: "image", bands: [] }, show: s, kind: "poster" });
    for (const k of ["photos","merch"]) for (const it of items(s,k)) out.push({ it, show: s, kind: k });
  }
  return out;
}
const kindLabel = (e) => e.kind === "poster" ? "Poster" : e.kind === "merch" ? "Merch" : e.it.type === "video" ? "Video" : "Photo";
const typeMatch = (e, t) => t === "all" || (t === "photos" && e.kind === "photos" && e.it.type !== "video") || (t === "videos" && e.it.type === "video") || (t === "merch" && e.kind === "merch") || (t === "posters" && e.kind === "poster");
const ieq = (a,b) => String(a||"").toLowerCase() === String(b||"").toLowerCase();

// Photos nobody tagged count toward the headliner, so band counts aren't stuck at 0.
const bandsOf = e => (e.it.bands && e.it.bands.length) ? e.it.bands : e.kind === "poster" ? [] : [lineup(e.show)[0]].filter(Boolean);
function vaultIndex(){
  const media = allMedia(), has = new Set(media.map(e => e.show)), shows = sorted().filter(s => countsAsShow(s) || has.has(s));
  const map = new Map();
  const bump = (name, field, extra) => { if (!name) return; const k = name.toLowerCase(); const r = map.get(k) || { name, shows: new Set(), media: 0, vids: 0 }; if (field === "show") r.shows.add(extra); else { r.media++; if (extra) r.vids++; } map.set(k, r); };
  if (S.vault.by === "band") {
    for (const s of shows) for (const b of countsAsShow(s) ? counted(s) : lineup(s)) bump(b, "show", s.id);
    for (const e of media) for (const b of bandsOf(e)) bump(b, "media", e.it.type==="video");
  } else {
    for (const s of shows) bump(s.venue, "show", s.id);
    for (const e of media) bump(e.show.venue, "media", e.it.type==="video");
  }
  return [...map.values()].sort((a,b)=> b.media - a.media || b.shows.size - a.shows.size || a.name.localeCompare(b.name));
}

let VIEW_LIST = []; // entries currently shown in the vault grid, for lightbox paging

function renderVault(){
  const V = S.vault;
  let html = `<div class="vault">${statusBlock()}`;
  if (!S.loaded) { $("#view").innerHTML = html + `</div>`; return; }
  if (!V.sel) {
    const rows = vaultIndex();
    const q = V.q.trim().toLowerCase();
    const totalMedia = allMedia().length, empties = rows.filter(r => !r.media).length;
    // Bands or venues with nothing in them stay out of the list unless you search or ask for them.
    const shown = q ? rows.filter(r=>r.name.toLowerCase().includes(q)) : V.all ? rows : rows.filter(r => r.media);
    html += `<div class="filters" style="margin:0">
      <div class="seg big" role="group" aria-label="Browse by">
        <button data-vby="band" aria-pressed="${V.by==="band"}">By band</button>
        <button data-vby="venue" aria-pressed="${V.by==="venue"}">By venue</button>
      </div>
      <input class="search" id="vq" type="search" placeholder="Find a ${V.by}…" value="${esc(V.q)}" aria-label="Find a ${V.by}">
      ${assets && S.shows.some(x => !isUpcoming(x)) ? `<label class="btn red vaddp">Add photos<input class="vh" type="file" id="ptsFiles" multiple accept="${ACCEPT_MEDIA}" aria-label="Add photos; they go to the show on the date they were taken"></label>` : ""}
    </div>
    ${totalMedia ? `<div class="ro">${totalMedia} item${totalMedia>1?"s":""} in the vault. ${V.by==="band" ? "Untagged photos count toward the headliner." : "Venue counts include everything from shows there."}</div>` : ""}`;
    if (!totalMedia && !q) { const last = sorted().filter(x => !isUpcoming(x)).pop();
      html += `<div class="empty vempty"><h3>Nothing in the vault yet</h3><div>Photos, videos, merch and tour posters you add to a show collect here by band and venue.</div>${last ? `<button class="btn red" data-vopen="${esc(last.id)}">Add photos to ${esc(headline(last))}</button>` : ""}</div>`; $("#view").innerHTML = html + `</div>`; return; }
    if (!shown.length) html += `<div class="empty"><h3>No ${V.by}s match</h3></div>`;
    else html += `<div class="idx">${shown.map(r=>`<button data-vsel="${esc(r.name)}" class="${r.media?'':'none'}">
        <span class="nm">${esc(r.name)}</span><span class="ct">${r.media}</span>
        <span class="meta">${r.shows.size} show${r.shows.size!==1?"s":""}${r.vids?` · ${r.vids} video${r.vids>1?"s":""}`:""}</span></button>`).join("")}</div>`;
    if (!q && empties && totalMedia) html += `<button type="button" class="linkbtn" data-vall>${V.all ? `Hide ${V.by}s with nothing yet` : `Show ${empties} more ${V.by}${empties > 1 ? "s" : ""} with nothing yet`}</button>`;
    $("#view").innerHTML = html + `</div>`;
    return;
  }
  // Detail: one band or venue
  const isBand = V.by === "band";
  const shows = sorted().filter(s => isBand ? lineup(s).some(b=>ieq(b,V.sel)) : ieq(s.venue, V.sel));
  const media = allMedia().filter(e => (isBand ? bandsOf(e).some(b=>ieq(b,V.sel)) : ieq(e.show.venue, V.sel)));
  const filtered = media.filter(e => typeMatch(e, V.type));
  const vids = media.filter(e=>e.it.type==="video").length;
  const types = isBand ? ["all","photos","merch"] : ["all","photos","merch","posters"];
  VIEW_LIST = filtered;
  const attended = shows.filter(s => countsAsShow(s) && (!isBand || counted(s).some(b => ieq(b, V.sel)))).length, coming = shows.filter(toCome).length;
  html += `<div class="vhead">
      <button class="backlink back" data-vback>‹ All ${isBand?"bands":"venues"}</button>
      <h2 class="vtitle">${esc(V.sel)}</h2>
      <div class="vsum">${isBand ? `Seen live ${attended}×` : `${attended} show${attended!==1?"s":""} here`}${coming ? ` · ${coming} upcoming` : ""} · ${media.length} item${media.length!==1?"s":""}${vids?` · ${vids} video${vids>1?"s":""}`:""}</div>
    </div>
    <div class="seg" role="group" aria-label="Media type">${types.map(t=>`<button data-vtype="${t}" aria-pressed="${V.type===t}">${t}</button>`).join("")}</div>`;
  let i = 0;
  for (const s of [...shows].reverse()) {
    const here = filtered.filter(e=>e.show.id===s.id);
    const other = isBand ? lineup(s).filter(b=>!ieq(b,V.sel)) : lineup(s);
    html += `<section class="vgroup"><div class="vgh"><div style="min-width:0"><div class="d">${esc(fmtDate(s.date))}${s.cancelled ? ` <span class="chip off">${offWord(s.cancelled)}</span>` : upOrToday(s) ? ` <span class="chip up">${aheadWord(s)}</span>` : ""}</div>
      <div class="w">${isBand ? esc([s.venue, s.city].filter(Boolean).join(" · ") || "Venue unknown") + (other.length?` · w/ ${esc(other.join(", "))}`:"") : esc(other.join(" · "))}</div></div>
      <button data-open="${esc(s.id)}">Open show →</button></div>
      ${here.length ? `<div class="gal">${here.map(e=>{ const idx = VIEW_LIST.indexOf(e); i++;
          const tag = isBand ? kindLabel(e) : ((e.it.bands||[]).join(", ") || (e.kind==="poster"?"Tour poster":""));
          return tile(e.it, { i: idx, tag, kind: isBand ? "" : kindLabel(e) }); }).join("")}</div>`
        : `<div class="vnone">${isUpcoming(s) ? "Hasn't happened yet." : media.length && V.type!=="all" ? "Nothing of this type from this night." : isBand ? "Nothing tagged with this band from this night yet." : "No media from this night yet."}</div>`}
    </section>`;
  }
  $("#view").innerHTML = html + `</div>`;
}

/* ---------- Stats tab ---------- */
function counts(arr){ const m = new Map(); for (const x of arr){ const k = String(x||"").trim(); if(!k) continue; const key = k.toLowerCase(); const cur = m.get(key) || {name:k,n:0}; cur.n++; m.set(key,cur);} return [...m.values()].sort((a,b)=>b.n-a.n||a.name.localeCompare(b.name)); }
/* ---------- Settings (stored on users/{uid}.settings so they follow the account) ---------- */
const LEVELS = [["public", "Public"], ["crew", "Crew only"], ["family", "Family only"], ["private", "Private"]];
const LV = { private: 0, family: 1, crew: 2, public: 3 };
const PRIVACY = [
  ["ticketCost", "Ticket cost", "Order totals and price per ticket."],
  ["merchCost", "Merch cost", "What you spent on merch."],
  ["photos", "Photos and videos", "Show photos, videos and merch photos, including in the Vault."],
  ["poster", "Tour posters", "Linked Crew Family shows always share their poster."],
  ["ratings", "Ratings", "Skulls, pit intensity and best band of the night."],
  ["notes", "Notes and setlists", "Notes, highlight moment and setlist notes."],
  ["wentWith", "Who you went with", "Names under Went with. Anyone you tag still sees their own tag."],
  ["spot", "Where you stood and miles", "Your spot in the crowd and miles driven."],
  ["upcoming", "Upcoming shows", "Shows that haven't happened yet, tonight's included, so people can't see where you'll be."],
  ["stats", "Profile stats", "Show, band and venue counts, and your spot in Crew standings."],
  ["tagMe", "Who can tag me", "Who can tag you on their shows. People you block from tagging won't see you in their tag list."],
  ["searchable", "Find me in search", "Public lets anyone on Pit Log find you by name or username, and by band if your shows are public. Anything else keeps you out of both."],
  ["publicShows", "Shows on my public profile", "Public lets people outside your crew see your shows (date, bands, venue) on your profile, and in band search if people can find you in search. The settings above decide which extra details come with them."],
];
// Spending, notes, where you stood and upcoming shows start at Crew; everything else Public. People can change any of it.
// (functions/privacy.js has the same list.)
const PRIVATE_BY_DEFAULT = { ticketCost: "crew", merchCost: "crew", notes: "crew", spot: "crew", upcoming: "crew" };
const SETTING_DEFAULTS = { ...Object.fromEntries(PRIVACY.map(([k]) => [k, PRIVATE_BY_DEFAULT[k] || "public"])),
  textSize: "1", yearScroll: "off", defaultView: "list", defaultSort: "newest", crewDefault: "off", weekStart: "sun", currency: "$", distance: "mi",
  emailRequests: "on", emailTags: "on", emailDigest: "daily", emailReminders: "on", emailWeekly: "on",
  pushRequests: "on", pushTags: "on", pushComments: "on", pushLikes: "off", pushReminders: "on", pushOnsale: "on", pushPlans: "on", pushChat: "on", pushTickets: "on", pushAfter: "on", pushCancelled: "on", pushMemories: "on", pushPosters: "on" };
const settingsOf = prof => ({ ...SETTING_DEFAULTS, ...((prof && prof.settings) || {}) });
const MY = () => settingsOf(PROFILE);
/* Text size (Settings → Display). Pinch-zoom is off for screens, so this is how to make everything bigger or
   smaller. --z lets styles.css keep small labels readable and full-height areas full height at any size. Kept on this
   device too, so the app opens at the right size before your profile loads. */
function applyTextSize(v){ const z = ["0.8", "0.9", "1", "1.1", "1.2", "1.3", "1.4"].includes(String(v)) ? String(v) : "1", r = document.documentElement.style; r.zoom = z === "1" ? "" : z; z === "1" ? r.removeProperty("--z") : r.setProperty("--z", z);
  try { localStorage.setItem("pitlog.textSize", z); } catch (_) {} }
try { applyTextSize(localStorage.getItem("pitlog.textSize") || "1"); } catch (_) {}
// Family sees what's "family" and up; the rest of the crew sees "crew" and up.
const canSee = (set, key, f) => LV[set[key] || "public"] >= (f && f.family ? LV.family : LV.crew);
const CUR = () => MY().currency;
const KM = () => MY().distance === "km";
const dist = mi => KM() ? mi * 1.609344 : mi;
const distLbl = () => KM() ? "km" : "miles";
const money = n => CUR() + Math.round(n).toLocaleString();
const money2 = n => CUR() + Number(n).toFixed(2);
// Per-ticket price: order total / tickets bought; falls back to an older single "ticket" value.
function perTicket(s){
  const q = Number(s.ticketQty), t = Number(s.ticketTotal);
  if (t > 0 && q > 0) return t / q;
  if (s.ticketTotal == null && Number(s.ticket) > 0) return Number(s.ticket);
  return null;
}
// What the whole order cost (everyone's tickets plus fees).
function orderSpend(s){
  if (Number(s.ticketTotal) > 0) return Number(s.ticketTotal);
  return Number(s.ticket) > 0 ? Number(s.ticket) * (Number(s.ticketQty) || 1) : 0;
}

/* ---------- Patches ----------
   Ladders (each with tiers you climb, e.g. 5 → 10 → 20 → 50 shows) plus one-off patches for moments.
   Always counted across your whole log, whatever year Stats is showing. */
const LADDERS = [
  { id: "shows", icon: "🎟️", t: "Shows", unit: "shows", tiers: [[1, "First Blood"], [5, "Regular"], [10, "Devoted"], [20, "Lifer"], [50, "Veteran"], [100, "Legend"], [250, "Immortal"], [500, "Pit Deity"]] },
  { id: "bands", icon: "🎸", t: "Bands seen", unit: "bands", tiers: [[10, "Crate Digger"], [25, "Scene Kid"], [50, "Lineup Junkie"], [100, "Encyclopedia"], [250, "Walking Festival"], [500, "Everybody"]] },
  { id: "venues", icon: "🏛️", t: "Venues", unit: "venues", tiers: [[3, "Wanderer"], [5, "Venue Hopper"], [10, "Room Collector"], [25, "Hall Crawler"], [50, "Every Stage"]] },
  { id: "states", icon: "🗺️", t: "States", unit: "states", tiers: [[2, "Border Run"], [3, "Road Trip"], [5, "Interstate"], [10, "Coast to Coast"]] },
  { id: "repeat", icon: "🔁", t: "Same band", unit: "times one band", tiers: [[2, "Repeat Offender"], [3, "Superfan"], [5, "Disciple"], [10, "Cult Member"]] },
  { id: "regular", icon: "🏠", t: "Same venue", unit: "shows at one venue", tiers: [[3, "Familiar Face"], [5, "House Regular"], [10, "Furniture"], [25, "Owns the Place"]] },
  { id: "year", icon: "📅", t: "Shows in a year", unit: "shows in one year", tiers: [[5, "Busy Year"], [10, "Packed Calendar"], [20, "Twenty Strong"], [30, "No Days Off"], [52, "Every Week"]] },
  { id: "crew", icon: "🤘", t: "With the crew", unit: "shows with company", tiers: [[1, "Plus One"], [5, "Pack Mentality"], [10, "Wolf Pack"], [25, "Family Business"], [50, "Ride or Die"]] },
  { id: "vault", icon: "📸", t: "Vault", unit: "photos, posters and merch", tiers: [[10, "Shutterbug"], [50, "Archivist"], [100, "Curator"], [250, "Museum"]] },
  { id: "posters", icon: "🖼️", t: "Posters", unit: "tour posters", tiers: [[1, "First Print"], [5, "Wall Starter"], [10, "Gallery"], [25, "Poster Hoarder"]] },
  { id: "songs", icon: "🎶", t: "Songs heard", unit: "songs from setlists", tiers: [[50, "Earful"], [250, "Ringing Ears"], [500, "Setlist Nerd"], [1000, "Human Jukebox"]] },
  { id: "miles", icon: "🚐", t: "Miles driven", unit: "miles", tiers: [[250, "Road Dog"], [1000, "Highway Hound"], [5000, "Tour Van"]] },
  { id: "rated5", icon: "💀", t: "Five-skull nights", unit: "5-skull shows", tiers: [[1, "Perfect Night"], [5, "Spoiled"], [10, "Connoisseur"]] },
  { id: "fest", icon: "⛺", t: "Festivals", unit: "festivals", tiers: [[1, "Festival Survivor"], [3, "Mud Veteran"], [5, "Field General"]] },
];
/* The only patches that can be worn on a profile, and the privacy settings each one gives something away about, on top of "stats".
   functions/privacy.js has the same list (functions/test.js compares them). Never miles, far, merch, rail, family or pack. */
const WEARABLE = { shows: [], bands: [], venues: [], states: [], repeat: [], regular: [], year: [], fest: [], b2b: [], triple: [], halloween: [], nye: [], valentine: [], arena: [], tiny: [], climb: [],
  crew: ["wentWith"], vault: ["photos", "poster"], posters: ["poster"], songs: ["notes"], setlist: ["notes"], rated5: ["ratings"], pit5: ["ratings"] };
function patchStats(){
  const done = S.shows.filter(s => countsAsShow(s) && s.date).sort((a, b) => a.date.localeCompare(b.date));
  const bandN = counts(done.flatMap(counted)), venueN = counts(done.map(s => s.venue || "")).filter(v => v.name);
  const states = new Set(done.map(s => ((s.city || "").split(",")[1] || "").trim().toUpperCase()).filter(x => /^[A-Z]{2}$/.test(x)));
  const perYear = counts(done.map(s => String(parse(s.date).y)));
  const vault = done.reduce((n, s) => n + (s.poster ? 1 : 0) + items(s, "photos").length + items(s, "merch").length, 0);
  const songs = done.reduce((n, s) => n + Object.values(s.songs || {}).reduce((a, l) => a + (Array.isArray(l) ? l.length : 0), 0), 0);
  const v = { shows: done.length, bands: bandN.length, venues: venueN.length, states: states.size, repeat: bandN[0] ? bandN[0].n : 0, regular: venueN[0] ? venueN[0].n : 0,
    year: perYear.length ? Math.max(...perYear.map(c => c.n)) : 0, crew: done.filter(s => companions(s).length).length, vault, posters: done.filter(s => s.poster).length, songs,
    miles: Math.round(done.reduce((a, s) => a + (Number(s.miles) || 0), 0)), rated5: done.filter(s => Number(s.rating) >= 5).length, fest: done.filter(s => s.endDate && s.endDate > s.date).length };
  const day = s => parse(s.date).dt.getTime() / 864e5, dates = done.map(day);
  // Saw a band as support, then later headlining.
  const firstSupport = new Map(); let climbed = "";
  for (const s of done) { const lu = lineup(s); lu.slice(s.coHead ? 2 : 1).forEach(b => { const k = normBand(b); if (!firstSupport.has(k)) firstSupport.set(k, b); }); const h = normBand(lu[0] || ""); if (!climbed && firstSupport.has(h) && day(s) > 0) climbed = lu[0]; }
  const single = [
    { id: "b2b", icon: "🌙", t: "Back-to-Back", d: "Shows on consecutive nights", on: dates.some((d, i) => i && d - dates[i - 1] === 1) },
    { id: "triple", icon: "🔥", t: "Hell Week", d: "3 shows in 7 days", on: dates.some((d, i) => i >= 2 && d - dates[i - 2] <= 6) },
    { id: "halloween", icon: "🎃", t: "Hallowed Night", d: "A show on Halloween", on: done.some(s => s.date.slice(5) === "10-31") },
    { id: "nye", icon: "🎆", t: "Countdown", d: "A show on New Year's Eve", on: done.some(s => s.date.slice(5) === "12-31") },
    { id: "valentine", icon: "🖤", t: "Blood Valentine", d: "A show on Valentine's Day", on: done.some(s => s.date.slice(5) === "02-14") },
    { id: "rail", icon: "🚧", t: "Barricade Bound", d: "Logged a show on the rail", on: done.some(s => s.spot === "Barricade") },
    { id: "pit5", icon: "🌀", t: "Pit Rat", d: "Max pit intensity at a show", on: done.some(s => Number(s.pit) >= 5) },
    { id: "arena", icon: "🏟️", t: "Arena Mass", d: "An arena or amphitheater show", on: done.some(s => /arena|pavilion|amphitheat|center|stadium/i.test(s.venue || "")) },
    { id: "tiny", icon: "🕯️", t: "Basement Dweller", d: "A show at a bar, club or basement", on: done.some(s => /\b(bar|club|basement|tavern|pub|lounge|saloon)\b/i.test(s.venue || "")) },
    { id: "far", icon: "🛣️", t: "Long Haul", d: "One show 200+ miles round trip", on: done.some(s => Number(s.miles) >= 200) },
    { id: "climb", icon: "📈", t: "Called It", d: climbed ? `Saw ${climbed} open, then headline` : "Saw a band open, then later headline", on: !!climbed },
    { id: "merch", icon: "👕", t: "Merch Table Raid", d: "$100+ on merch in one night", on: done.some(s => Number(s.merchSpend) >= 100) },
    { id: "setlist", icon: "📝", t: "Setlist Keeper", d: "Setlists saved for 10 shows", on: done.filter(s => Object.keys(s.songs || {}).length).length >= 10 },
    { id: "family", icon: "🩸", t: "Blood Bond", d: "Linked logs with Crew Family", on: friendList().some(f => f.family) },
    { id: "pack", icon: "📣", t: "Pack Leader", d: "3 or more people in your crew", on: friendList().length >= 3 },
  ];
  const ladders = LADDERS.map(L => { const have = v[L.id] || 0; let tier = -1; L.tiers.forEach(([n], i) => { if (have >= n) tier = i; });
    const next = L.tiers[tier + 1]; return { ...L, have, tier, name: tier >= 0 ? L.tiers[tier][1] : L.tiers[0][1], at: tier >= 0 ? L.tiers[tier][0] : 0, next: next ? next[0] : 0, nextName: next ? next[1] : "" }; });
  return { ladders, single, earned: ladders.reduce((n, l) => n + l.tier + 1, 0) + single.filter(x => x.on).length, total: LADDERS.reduce((n, l) => n + l.tiers.length, 0) + single.length };
}
function patchesSection(){
  const P = patchStats();
  const lad = P.ladders.map(l => { const on = l.tier >= 0, pct = l.next ? Math.min(100, Math.round(l.have / l.next * 100)) : 100;
    return `<div class="patch ladder${on ? " on" : ""}${!l.next && on ? " maxed" : ""}" title="${esc(l.t)}"><div class="pemb"><span class="pic">${l.icon}</span>${on ? `<span class="ptier">${roman(l.tier + 1)}</span>` : ""}</div>
      <div class="pt"><div class="t">${esc(on ? l.name : l.t)}</div><div class="d">${on ? esc(patchInfo({ id: l.id, t: l.tier }).says) : `Locked · ${esc(l.unit)}`}</div>
      ${l.next ? `<div class="pbar"><i style="width:${pct}%"></i></div><div class="d">${l.have.toLocaleString()} / ${l.next.toLocaleString()} to <b>${esc(l.nextName)}</b></div>` : `<div class="d">Top tier 🤘</div>`}</div></div>`; }).join("");
  const one = P.single.slice().sort((a, b) => b.on - a.on).map(x => `<div class="patch one${x.on ? " on" : ""}"><div class="pemb"><span class="pic">${x.icon}</span></div><div class="pt"><div class="t">${esc(x.t)}</div><div class="d">${esc(x.d)}</div></div></div>`).join("");
  return `<section id="patches"><h2>Patches <span class="lbl">${P.earned} of ${P.total}</span></h2><div class="ro" style="margin:-4px 0 10px">Counted across your whole log. Climb a ladder to level up its patch.</div><button class="linkbtn wearlink" data-wearpick>Wear on your profile</button>
    <div class="patches">${lad}</div><h3 class="psub">One-offs</h3><div class="patches small">${one}</div></section>`;
}
const roman = n => ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"][n] || String(n);
// New patch since last time: celebrate once.
function checkNewPatches(){
  if (!S.loaded || !ME) return;
  const P = patchStats(), now = [...P.ladders.filter(l => l.tier >= 0).map(l => l.id + ":" + l.tier), ...P.single.filter(x => x.on).map(x => x.id)];
  const key = "pitlog.patches." + ME.uid; let prev = null; try { prev = JSON.parse(localStorage.getItem(key) || "null"); } catch (_) {}
  try { localStorage.setItem(key, JSON.stringify(now)); } catch (_) {}
  if (!prev) return; // first run: don't flood with everything already earned
  const fresh = now.filter(x => !prev.includes(x)); if (!fresh.length) return;
  const f = fresh[fresh.length - 1], [id, tier] = f.split(":"), L = P.ladders.find(l => l.id === id), one = P.single.find(x => x.id === id);
  const name = L ? `${L.icon} ${L.tiers[Number(tier)][1]}` : one ? `${one.icon} ${one.t}` : "";
  if (name) toast(`New patch: ${name}${fresh.length > 1 ? ` (+${fresh.length - 1} more)` : ""}`, 4500);
}
function renderStats(){
  const all = sorted().filter(inYear), done = all.filter(countsAsShow), up = all.filter(toCome);
  if (!S.loaded || !all.length) { $("#view").innerHTML = `<div class="statbar2">${yearPick()}${crewToggle()}</div><div class="empty" style="margin-top:16px"><h3>No stats yet</h3><div>Stats build up as shows are logged.</div></div>`; return; }
  const bands = counts(done.flatMap(counted)), venues = counts(done.map(s=>s.venue||"")), people = counts(done.flatMap(companions));
  const miles = done.reduce((a,s)=>a+(Number(s.miles)||0),0), tix = done.reduce((a,s)=>a+orderSpend(s),0), share = done.reduce((a,s)=>a+(perTicket(s)||0),0), withQty = done.filter(s=>Number(s.ticketQty)>0&&Number(s.ticketTotal)>0), qtySum = withQty.reduce((a,s)=>a+Number(s.ticketQty),0), avgTix = qtySum ? withQty.reduce((a,s)=>a+Number(s.ticketTotal),0)/qtySum : 0, merch = done.reduce((a,s)=>a+(Number(s.merchSpend)||0),0);
  const rated = done.filter(s=>Number(s.rating)>0);
  const avg = rated.length ? (rated.reduce((a,s)=>a+Number(s.rating),0)/rated.length).toFixed(1) : "–";
  const media = allMedia().filter(e=>inYear(e.show)), vids = media.filter(e=>e.it.type==="video").length;
  const yr = S.year === "all" ? parse(todayISO).y : Number(S.year);
  const byM = Array(12).fill(0), byMf = Array(12).fill(0);
  for (const s of sorted()){ const p = parse(s.date); if (p.y !== yr) continue; if (countsAsShow(s)) byM[p.m-1]++; else if (toCome(s)) byMf[p.m-1]++; }
  const maxM = Math.max(1, ...byM.map((v,i)=>v+byMf[i]));
  const repeats = bands.filter(b=>b.n>1);
  const dates = new Set(done.map(s=>s.date));
  const backToBack = done.some(s=>{ const d = parse(s.date).dt; d.setDate(d.getDate()+1); const k = d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); return dates.has(k); });
  const rank = (rows, max, band) => rows.length ? `<div class="rank">${rows.slice(0,8).map(r=>`<div class="row">${band === "venue" ? `<button class="n bandlink" data-venuep="${esc(r.name)}">${esc(r.name)}</button>` : band ? `<button class="n bandlink" data-bandp="${esc(r.name)}">${esc(r.name)}</button>` : `<span class="n">${esc(r.name)}</span>`}<span class="num lbl" style="color:var(--bone)">${r.n}×</span><div class="track"><i style="width:${(r.n/max*100).toFixed(1)}%"></i></div></div>`).join("")}</div>` : `<div class="ro">Nothing logged yet.</div>`;
  // Lighter Stats: one view at a time instead of everything in one long scroll.
  const V = ["overview", "bands", "map", "money", "patches", "all"].includes(S.statView) ? S.statView : "overview";
  const seg = `<div class="seg big statseg" role="group" aria-label="Stats view">${[["overview", "Overview"], ["bands", "Bands"], ["map", "Map"], ["money", "Spend"], ["patches", "Patches"], ["all", "All"]].map(([k, l]) => `<button data-statv="${k}" aria-pressed="${V === k}">${l}</button>`).join("")}</div>`;
  const tile = (l, v) => `<div class="tile"><div class="lbl">${l}</div><div class="v num">${v}</div></div>`;
  const songAll = statSongs(done).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)), songs = songAll.length, venueN = venues.filter(v => v.name).length;
  // Totals that open the full list, and the button under each top list.
  const tileTo = (l, v, list) => `<button type="button" class="tile tto" data-statlist="${list}"><span class="lbl">${l}</span><span class="v num">${v}</span>${hic("fwd", 16, 2.2)}</button>`;
  const allBtn = (n, what, list, extra = "") => n ? `<button type="button" class="btn ghost slall" data-statlist="${list}"${extra}>See ${n === 1 ? "the full list" : `all ${n.toLocaleString()} ${what}`}</button>` : "";
  const parts = {};
  parts.overview = `
    <button class="wrapbtn" data-wrapped><span class="lbl">Your ${S.year === "all" ? parse(todayISO).y : S.year}</span><b>Year in review</b><span>Your shows, top bands and pit crew as shareable cards ›</span></button>
    ${S.crewOn ? crewStats() : ""}
    <div class="tiles">${tile("Shows attended", done.length)}${tile("Still to come", up.length)}${tileTo("Bands seen", bands.length, "bands")}${tile("Avg rating", `${avg}<small>/5</small>`)}</div>
    ${top5Stats(yr)}
    <section><h2>${yr} by month</h2>
      <div class="bars">${byM.map((v,i)=>{const f=byMf[i]; const t=v+f; return `<div class="bar">${t?`<span>${t}</span>`:""}${f?`<i class="fut" style="height:${f/maxM*100}%"></i>`:""}<i style="height:${v/maxM*100}%"></i></div>`}).join("")}</div>
      <div class="barx">${MONTHS.map(m=>`<span>${m[0]}</span>`).join("")}</div>
      <div class="ro" style="margin-top:6px">Solid = attended · hatched = upcoming</div>
    </section>${firstsStreaks(done)}`;
  parts.bands = `
    <div class="tiles">${tileTo("Bands seen", bands.length, "bands")}${tile("Seen 2+ times", repeats.length)}${tileTo("Venues", venueN, "venues")}${tile("Vault items", `${media.length}${vids?`<small> · ${vids} vid</small>`:""}`)}${songs ? tileTo("Songs heard live", songs.toLocaleString(), "songs") : ""}</div>
    <div class="two">
      <section><h2>Repeat offenders</h2>${rank(repeats, repeats[0]?.n||1, true)}${allBtn(bands.length, "bands", "bands", ` data-slsort="n"`)}</section>
      <section><h2>Venues</h2>${rank(venues.filter(v=>v.name), venues[0]?.n||1, "venue")}${allBtn(venueN, "venues", "venues", ` data-slsort="n"`)}</section>
    </div>
    ${(() => { const br = new Map(); for (const s of done) for (const [b, v] of Object.entries(s.bandRatings || {})) { const e = br.get(b.toLowerCase()) || { name: b, sum: 0, n: 0 }; e.sum += Number(v) || 0; e.n++; br.set(b.toLowerCase(), e); }
      const top = [...br.values()].filter(e => e.sum).map(e => ({ name: e.name, n: Math.round(e.sum / e.n * 2) / 2 })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).slice(0, 8);
      return top.length ? `<section><h2>Top-rated bands</h2><div class="rank">${top.map(r => `<div class="row"><button class="n bandlink" data-bandp="${esc(r.name)}">${esc(r.name)}</button><span class="skulls">${[1,2,3,4,5].map(i => SKULLV(r.n, i)).join("")}</span></div>`).join("")}</div>${allBtn(bands.length, "bands", "bands", ` data-slsort="rate"`)}</section>` : ""; })()}
    ${(() => { if (!songs) return `<section><h2>Songs heard live</h2><div class="ro">Pull setlists on your past shows (Get the setlist) and your most-heard songs show up here.</div></section>`;
      const once = songAll.filter(x => x.n === 1).length, top = songAll.filter(x => x.n > 1).slice(0, 10);
      return `<section><h2>Songs heard live</h2><div class="ro" style="margin-bottom:8px">${songs.toLocaleString()} different songs across ${done.filter(s => hasSongs(s)).length} shows with setlists${once ? ` · ${once} heard just once` : ""}</div>
        ${top.length ? `<div class="rank">${top.map(x => `<div class="row"><button type="button" class="n bandlink" data-slband="${esc(x.b)}" data-slkey="${esc(x.k)}">${esc(x.name)} <span class="ro">· ${esc(x.b)}</span></button><span class="num lbl" style="color:var(--bone)">${x.n}×</span><div class="track"><i style="width:${(x.n / top[0].n * 100).toFixed(1)}%"></i></div></div>`).join("")}</div>` : `<div class="ro">No repeats yet: every song you've heard live, you've heard once.</div>`}${allBtn(songs, "songs", "songs", ` data-slsort="n"`)}</section>`; })()}
    <section><h2>The crew</h2>${people.length ? rank(people, people[0].n) + `<div class="ro" style="margin-top:6px">Counts names in Went with, crew you tagged, and Crew Family shows that are in both your logs.</div>` : `<div class="ro">Add who you went with on each show and the crew leaderboard fills in.</div>`}</section>`;
  parts.money = `
    <div class="tiles">${tile("Ticket spend", tix?money(tix):"–")}${tile("Your seats", share?money(share):"–")}${tile("Avg per ticket", avgTix?money2(avgTix):"–")}${tile("Merch haul", merch?money(merch):"–")}${miles ? tile(`Est. ${distLbl()} driven`, Math.round(dist(miles)).toLocaleString()) : ""}${(() => { const n = done.filter(s => orderSpend(s) > 0 || Number(s.merchSpend) > 0).length; return n ? tile("Avg per show", money((tix + merch) / n)) : ""; })()}</div>
    ${tix || merch ? "" : `<div class="ro" style="margin-top:10px">Add ticket totals and merch on your shows (under Spend and travel) and this fills in.</div>`}`;
  const body = V === "all" ? [["Overview", parts.overview], ["Bands", parts.bands], ["Map", venueMapSection()], ["Spend", parts.money], ["", patchesSection()]].map(([h, b], i) => `${i && h ? `<h2 class="stath">${h}</h2>` : ""}${b}`).join("")
    : V === "patches" ? patchesSection() : V === "map" ? venueMapSection() : parts[V];
  $("#view").innerHTML = `${seg}<div class="statbar2">${yearPick()}${crewToggle()}</div><div class="stats" style="margin-top:0">${body}</div>`;
  if (V === "map" || V === "all") drawVenueMap(done);
}


/* ---------- Firsts and streaks (Stats overview) ---------- */
function firstsStreaks(done){
  if (done.length < 2) return "";
  const firsts = firstSightings(), nFirst = done.reduce((n, s) => n + (firsts[s.id] || []).length, 0);
  const ids = new Set(done.map(s => s.id)), last = new Map(); let gap = null;
  for (const s of sorted().filter(x => countsAsShow(x) && x.date)) for (const b of counted(s)) { const k = normBand(b), prev = last.get(k);
    if (prev && ids.has(s.id)) { const d = Math.round((parse(s.date).dt - parse(prev).dt) / 864e5); if (d > 365 && (!gap || d > gap.d)) gap = { b, d, date: s.date }; }
    last.set(k, s.date); }
  const months = [...new Set(done.map(s => s.date.slice(0, 7)))].sort(); let run = 1, best = 1, bestEnd = months[0];
  for (let i = 1; i < months.length; i++) { const [y0, m0] = months[i - 1].split("-").map(Number), [y1, m1] = months[i].split("-").map(Number); run = (y1 * 12 + m1) - (y0 * 12 + m0) === 1 ? run + 1 : 1; if (run > best) { best = run; bestEnd = months[i]; } }
  const ds = done.map(s => parse(s.date).dt.getTime()).sort((a, b) => a - b); let wk = 1, wkAt = ds[0];
  for (let i = 0, j = 0; i < ds.length; i++) { while (ds[i] - ds[j] > 6 * 864e5) j++; if (i - j + 1 > wk) { wk = i - j + 1; wkAt = ds[j]; } }
  const tile = (l, v, sub) => `<div class="tile"><div class="lbl">${l}</div><div class="v num">${v}</div>${sub ? `<div class="ro tsub">${sub}</div>` : ""}</div>`;
  const mlabel = ym => { const [y, m] = ym.split("-").map(Number); return `${MONTHS[m - 1]} ${y}`; };
  return `<section><h2>Firsts and streaks</h2><div class="tiles">${tile("Bands seen for the first time", nFirst)}${tile("Months in a row with a show", best, best > 1 ? `ending ${esc(mlabel(bestEnd))}` : "")}${tile("Most shows in a week", wk, wk > 1 ? `week of ${esc(fmtDate(new Date(wkAt).toISOString().slice(0, 10)))}` : "")}${gap ? tile("Longest wait to see a band again", `${Math.floor(gap.d / 365)}<small> yr${gap.d >= 730 ? "s" : ""}</small>`, `${esc(gap.b)}, back in ${parse(gap.date).y}`) : ""}</div></section>`;
}
// Shows: the "one list, all years" setting, and the year drop-down closing on Escape or a tap elsewhere.
document.addEventListener("change", e => { if (e.target.matches && e.target.matches("[data-yearscroll]")) { const on = e.target.checked; saveSetting("yearScroll", on ? "on" : "off"); S.ypick = false; renderShows(); } });
document.addEventListener("click", e => { if (S.ypick && S.tab === "shows" && !(e.target.closest && e.target.closest(".ystep,.ydrop"))) { S.ypick = false; renderShows(); } }, true);
document.addEventListener("keydown", e => { if (e.key === "Escape" && S.ypick) { S.ypick = false; renderShows(); } });
