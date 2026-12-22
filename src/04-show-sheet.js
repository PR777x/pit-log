/* ---------- Detail sheet ---------- */
let draft = null, confirmDel = false, busy = false;
let SHEET_LIST = [];

function openSheet(id){
  setTimeout(savePlace, 0); S.openFriend = null; S.luExtra = 0; MATCH.dateTouched = false; MATCH.dismissed = new Set(); MATCH.list = [];
  const s = id === "__new" ? { id:"__new", date: todayISO, lineup: [], wentWith: [], photos: [], merch: [] } : S.shows.find(x=>x.id===id);
  if (!s) return;
  closeLightbox();
  S.open = id; draft = JSON.parse(JSON.stringify(s)); confirmDel = false; SHOW_MENU = false; S.editing = id === "__new"; S.formOpen = new Map(); trackScreen(id === "__new" ? "add" : "show");
  renderSheet(true);
  document.body.style.overflow = "hidden";
  if (id !== "__new") autoSetlist(s);
}
function closeSheet(){ S.open = null; S.openFriend = null; draft = null; $("#sheetRoot").innerHTML = ""; document.body.style.overflow = ""; renderTab(); }

// Photos/videos your crew tagged you in and you accepted, shown on your own copy of the show.
function crewGallery(d){
  const list = crewMediaFor(d); if (!list.length) return "";
  const base = SHEET_LIST.length; SHEET_LIST.push(...list);
  return `<div class="sect"><h3>Crew photos of you <span class="lbl">${list.length}</span></h3><div class="gal">${list.map((e, i) => tile(e.it, { i: base + i, tag: FR[e.owner] ? "@" + FR[e.owner].handle : "" })).join("")}</div></div>`;
}
// Gentle prompts on your own shows: share it when it's close (or just happened), rate it for a week after.
function showNudges(d){
  if (!d.date) return "";
  const days = Math.round((parse(d.date).dt - parse(todayISO).dt) / 864e5), r = Number(d.rating) || 0, out = [];
  if (days < 0 && days >= -7 && !r) out.push(`<div class="nudge"><span><b>How was it?</b> Rate the night while it's fresh.</span><button class="btn red sm" data-editmode>Rate it</button></div>`);
  if ((days >= 0 && days <= 14) || (days < 0 && days >= -3)) out.push(`<div class="nudge"><span><b>${days > 0 ? `${days === 1 ? "Tomorrow" : `${days} days out`}.` : days === 0 ? "It's tonight." : "Just happened."}</b> ${days >= 0 ? "Let your crew know you're going." : "Show off the night."}</span><button class="btn sm" data-share>Share it</button></div>`);
  return out.length ? `<div class="nudges">${out.join("")}</div>` : "";
}
// Your rating next to everyone else who logged the same show: crew one by one, plus the overall average.
async function fillRatingCompare(d, owner){
  const box = $("#rcmp"); if (!box) return;
  const mineShow = owner === ME.uid ? d : S.shows.find(o => sameShow(o, d));
  const me = mineShow ? Number(mineShow.rating) || 0 : 0;
  const rows = new Map();
  if (owner !== ME.uid && Number(d.rating) > 0) rows.set(owner, { uid: owner, n: Number(d.rating), crew: true });
  for (const f of friendList()) { if (f.uid === owner) continue; const o = (f.shows || []).find(x => sameShow(x, d)); if (o && Number(o.rating) > 0) rows.set(f.uid, { uid: f.uid, n: Number(o.rating), crew: true }); }
  const draw = () => {
    if (!$("#rcmp") || draft !== d) return;
    const all = [...rows.values()], crewR = all.filter(x => x.crew);
    if (!all.length || (!me && all.length < 2)) { $("#rcmp").innerHTML = ""; return; }
    const avg = all.reduce((a, x) => a + x.n, 0) / all.length;
    const sk = v => `<span class="skulls">${[1,2,3,4,5].map(i => SKULLV(v, i)).join("")}</span>`;
    const diff = me ? me - avg : 0;
    $("#rcmp").innerHTML = `<div class="sect rcmp"><h3>How it rates</h3>
      ${me ? `<div class="rrow you"><span>You</span>${sk(me)}<b>${fmtRating(me)}</b></div>` : ""}
      <div class="rrow"><span>Everyone else <span class="ro">(${all.length})</span></span>${sk(avg)}<b>${(Math.round(avg * 10) / 10).toFixed(1)}</b></div>
      ${crewR.map(x => `<div class="rrow crew"><span>${esc(personLabel(x.uid, FR[x.uid] ? "@" + FR[x.uid].handle : "Crew"))}</span>${sk(x.n)}<b>${fmtRating(x.n)}</b></div>`).join("")}
      ${me && all.length ? `<div class="ro" style="margin-top:6px">${Math.abs(diff) < 0.25 ? "You're right in line with everyone else." : diff > 0 ? `You liked it more than most (+${(Math.round(diff * 10) / 10).toFixed(1)}).` : `Tougher crowd than most (${(Math.round(diff * 10) / 10).toFixed(1)}).`}</div>` : ""}</div>`;
  };
  draw();
  // Public ratings from people outside your crew.
  const head = normBand(lineup(d)[0] || ""); if (!head) return;
  try { await fetchPublicBand(head); for (const o of (MATCH.pub.get("bandKeys:" + head) || [])) if (o.ownerUid !== ME.uid && o.ownerUid !== owner && !rows.has(o.ownerUid) && Number(o.rating) > 0 && sameShow(o, d)) rows.set(o.ownerUid, { uid: o.ownerUid, n: Number(o.rating) }); } catch (_) {}
  draw();
}
function gallery(kind, label, hint){
  const its = items(draft, kind);
  const base = SHEET_LIST.length;
  for (const it of its) SHEET_LIST.push({ it, show: draft, kind });
  return `<div class="sect"><h3>${label} <span class="lbl">${its.length}</span></h3>
    ${hint ? `<div class="ro">${hint}</div>` : ""}
    <div class="gal">${its.map((it,i)=>tile(it, { i: base+i, tag: (it.bands||[]).join(", ") })).join("")}
    ${assets && !S.openFriend && draft.id!=="__new" ? `<label class="upl">+ Add<input class="vh" type="file" multiple data-upkind="${kind}" accept="${kind==="photos" ? ACCEPT_MEDIA : "image/*"}" aria-label="Add ${kind}"></label>` : ""}</div>
    ${S.openFriend ? "" : draft.id==="__new" ? `<div class="ro">Save the show first, then add media.</div>` : ""}
  </div>`;
}

function renderSheet(fresh){
  const d = draft; if (!d) return;
  const isNew = d.id === "__new", up = d.date > todayISO, ro = !S.canWrite || !!S.openFriend;
  if (!isNew && (ro || !S.editing)) return renderShowView(fresh);
  const scroll = $("#sheetRoot .sheet")?.scrollTop || 0;
  SHEET_LIST = [];
  if (d.poster) SHEET_LIST.push({ it: { id: pid(d.poster), url: pid(d.poster), path: d.poster.path, type: "image", bands: [] }, show: d, kind: "poster" });
  const media = gallery("photos", "Show photos") + gallery("merch", "Merch haul");
  // Shorter forms: an upcoming show only asks for planning details; the "after the show" fields wait in a
  // collapsed section (still on the page, so nothing already filled in is lost). Past shows lead with the night.
  const FO = S.formOpen || (S.formOpen = new Map());
  const has = (...ks) => ks.some(k => { const x = d[k]; return Array.isArray(x) ? x.length : x && typeof x === "object" ? Object.keys(x).length : x !== undefined && x !== null && x !== "" && x !== 0; });
  const fsec = (id, title, hint, def, body) => `<details class="fsec" data-fsec="${id}" ${(FO.has(id) ? FO.get(id) : def) ? "open" : ""}><summary><span class="fst"><h3>${title}</h3>${hint ? `<span class="ro">${esc(hint)}</span>` : ""}</span><span class="chev" aria-hidden="true">›</span></summary><div class="fbody">${body}</div></details>`;
  const spendHint = () => [d.ticketTotal ? money2(Number(d.ticketTotal)) + " tickets" : "", d.merchSpend ? money2(Number(d.merchSpend)) + " merch" : "", d.miles ? Math.round(dist(Number(d.miles))) + " " + distLbl() : ""].filter(Boolean).join(" · ");
  $("#sheetRoot").innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="Show details"><div class="panel">
    <div class="ptop"><button class="backlink" data-close>‹ Back</button>
      ${ro ? `<span class="ro">${S.openFriend ? esc(S.openFriend === ME.uid ? "Crew view of your show · read-only" : (FR[S.openFriend]?.name || "Friend") + "'s show · read-only") : "Read-only"}</span>` : `<span class="tagrow">${isNew ? "" : `<button class="btn ghost" data-viewmode>Cancel</button>`}<button class="btn red" data-save ${busy?"disabled":""}>${isNew?"Add show":"Save"}</button></span>`}</div>
    <div class="ptitle">${esc(headline(d) || "New show")}</div>
    <div class="psub">${esc([d.venue, d.city].filter(Boolean).join(" · "))}${d.date?` · ${esc(new Date(parse(d.date).dt).toLocaleDateString(undefined,{weekday:"short",month:"short",day:"numeric",year:"numeric"}))}`:""}</div>

    ${isNew && !ro ? `<div class="discnote">Tip: you can also find shows on <b>Discover</b> and add them in one tap. <button type="button" class="linkbtn" data-godisc="up">Upcoming tours</button> · <button type="button" class="linkbtn" data-godisc="past">Past shows</button></div>` : ""}
    <div class="sect"><h3>The bill</h3>
      <div class="grid2">
        <label class="field"><span class="lbl">Date</span><input id="f-date" type="date" value="${esc(d.date)}" ${ro?"disabled":""}></label>
        <label class="field"><span class="lbl">Tour name</span><input id="f-tour" value="${esc(d.tour||"")}" placeholder="Ex: Mega Monsters Tour" ${ro?"disabled":""}></label>
      </div>
      ${lineupFields(d, ro)}
      ${isNew && !ro ? `<div id="matchbox" class="matchbox" aria-live="polite" hidden></div>` : ""}
      <div class="grid2">
        <label class="field acwrap"><span class="lbl">Venue</span><input id="f-venue" data-ac="venue" autocomplete="off" value="${esc(d.venue||"")}" placeholder="Search or type a venue" ${ro?"disabled":""}><div class="acbox" hidden></div></label>
        <label class="field"><span class="lbl">City</span><input id="f-city" value="${esc(d.city||"")}" ${ro?"disabled":""}></label>
      </div>
      ${fsec("billmore", "More options", "Maybe, festival" + (up && !isNew ? ", add to calendar" : ""), d.unsure || isFest(d) || S.multiOpen, `
      <label style="display:flex;gap:8px;align-items:center"><input id="f-unsure" type="checkbox" ${d.unsure?"checked":""} ${ro?"disabled":""}> <span class="lbl">Not confirmed / maybe</span></label>
      <label style="display:flex;gap:8px;align-items:center"><input id="f-multi" type="checkbox" ${isFest(d)?"checked":""} ${ro?"disabled":""}> <span class="lbl">This is a festival</span></label>
      ${isFest(d) || S.multiOpen ? `<label class="field"><span class="lbl">Festival name</span><input id="f-festName" value="${esc(d.festName || "")}" placeholder="Ex: Sonic Temple" maxlength="80" ${ro?"disabled":""}></label>
        <label class="field"><span class="lbl">Last day (leave empty for a one-day festival)</span><input id="f-endDate" type="date" min="${esc(d.date)}" value="${esc(d.endDate||"")}" ${ro?"disabled":""}></label>
        <div class="ro">Add the whole bill above. After the festival you'll tick the bands you actually saw; only those count in your stats.</div>` : ""}
      ${!isNew && d.date && up ? `<div class="field"><span class="lbl">Add to calendar</span><div class="tagrow"><a class="btn" href="${esc(googleCalUrl(d))}" target="_blank" rel="noopener">Google Calendar</a><button class="btn" data-ics1>Apple / other (.ics)</button></div></div>` : ""}`)}
    </div>

    <div class="sect"><h3>${up ? "Going with" : "Went with"}</h3>
      <label class="field"><span class="lbl">Names, comma separated</span><input id="f-crew" value="${esc(crew(d).join(", "))}" placeholder="${up ? "Who's coming with you?" : "Who was in your crew?"}" ${ro?"disabled":""}></label>
      ${tagPicker(d, ro)}
      ${isNew && !ro ? famShare(d) : ""}
    </div>

    ${up ? `<div class="sect"><h3>Tickets and plans <span class="chip up">Upcoming</span></h3>
      <div class="grid2">
        <label class="field"><span class="lbl">Tickets bought</span><input id="f-ticketQty" type="number" min="0" step="1" inputmode="numeric" value="${esc(d.ticketQty??"")}" ${ro?"disabled":""}></label>
        <label class="field"><span class="lbl">Order total ${esc(CUR())} (with fees)</span><input id="f-ticketTotal" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(d.ticketTotal??(d.ticket!=null&&d.ticketQty==null?d.ticket:""))}" ${ro?"disabled":""}></label>
        <div class="field"><span class="lbl">Per ticket</span><div class="ro num" id="f-perTicket" style="padding:10px 0;font-size:18px">${perTicket(d)!=null?money2(perTicket(d)):"–"}</div></div>
        <label class="field"><span class="lbl">Merch ${esc(CUR())}</span><input id="f-merchSpend" type="number" min="0" step="1" inputmode="decimal" value="${esc(d.merchSpend??"")}" ${ro?"disabled":""}></label>
        <label class="field"><span class="lbl">Round-trip ${distLbl()} (est.)</span><input id="f-miles" type="number" min="0" step="1" value="${esc(d.miles!=null&&d.miles!==""?Math.round(dist(Number(d.miles))):"")}" ${ro?"disabled":""}></label>
      </div>
      <label class="field"><span class="lbl">Ticket or event link (optional)</span><input id="f-ticketUrl" type="url" inputmode="url" maxlength="400" value="${esc(d.ticketUrl||"")}" placeholder="https://…" ${ro?"disabled":""}></label>
      ${friendList().length && !ro ? `<div class="ro" style="margin-top:-4px">Your crew sees this show${isNew ? "" : " and the link"} in their Discover too, even if it isn't on Ticketmaster.</div>` : ""}
      <label class="field"><span class="lbl">Notes</span><textarea id="f-notes" ${ro?"disabled":""}>${esc(d.notes||"")}</textarea></label>
    </div>
    ${fsec("night", "After the show", "Rating, pit, where you stood, setlist. Fill these in once you've been.", has("rating", "pit", "spot", "best", "highlight", "setlist", "bandRatings"), `
      <div class="grid2">
        <div class="field"><span class="lbl">Rating${Number(d.rating) ? ` · ${fmtRating(Number(d.rating))}` : ""}</span><div class="picker" role="group" aria-label="Rating">${[1,2,3,4,5].map(i=>`<button data-rate="${i}" aria-pressed="${(Number(d.rating)||0)>=i-0.5}" aria-label="${i} skull${i>1?'s':''}" ${ro?"disabled":""}>${SKULLV(Number(d.rating)||0, i)}</button>`).join("")}</div></div>
        <div class="field"><span class="lbl">Pit intensity${Number(d.pit) ? ` · ${fmtRating(Number(d.pit))}` : ""}</span><div class="picker meter" role="group" aria-label="Pit intensity">${[1,2,3,4,5].map(i=>{ const pv = Number(d.pit)||0, c = `color-mix(in srgb, var(--blood) ${40+i*12}%, var(--rust))`; return `<button data-pit="${i}" aria-pressed="${pv>=i-0.5}" aria-label="Level ${i}" ${ro?"disabled":""}><i style="background:${pv>=i ? c : pv>=i-0.5 ? `linear-gradient(90deg, ${c} 50%, var(--slab) 50%)` : 'var(--slab)'}"></i></button>`; }).join("")}</div></div>
      </div>
      ${ro ? "" : `<div class="ro" style="margin-top:-4px">Tap a skull or bar again for a half, a third time to clear.</div>`}
      <div class="grid2">
        <label class="field"><span class="lbl">Where you stood</span><select id="f-spot" ${ro?"disabled":""}>${SPOTS.map(o=>`<option value="${esc(o)}" ${d.spot===o?"selected":""}>${o||"—"}</option>`).join("")}</select></label>
        <label class="field"><span class="lbl">Best band of the night</span><select id="f-best" ${ro?"disabled":""}><option value="">—</option>${(isFest(d) ? counted(d) : lineup(d)).map(b=>`<option ${d.best===b?"selected":""}>${esc(b)}</option>`).join("")}</select></label>
      </div>
      ${(isFest(d) ? counted(d) : lineup(d)).length > (isFest(d) ? 0 : 1) ? `<div class="field"><span class="lbl">Rate each band</span><div class="brates">${(isFest(d) ? counted(d) : lineup(d)).map(b => { const r = Number((d.bandRatings || {})[b]) || 0;
        return `<div class="brate"><span class="bn">${esc(b)}</span><span class="picker sm" role="group" aria-label="Rate ${esc(b)}">${[1,2,3,4,5].map(i => `<button data-brate="${esc(b)}|${i}" aria-pressed="${r>=i-0.5}" aria-label="${esc(b)} ${i}">${SKULLV(r, i)}</button>`).join("")}</span></div>`; }).join("")}</div></div>` : ""}
      <label class="field"><span class="lbl">Highlight moment</span><input id="f-highlight" value="${esc(d.highlight||"")}" placeholder="Ex: Wall of death during…" ${ro?"disabled":""}></label>
      <label class="field"><span class="lbl">Setlist notes</span><textarea id="f-setlist" placeholder="Ex: Opened with… closed with…" ${ro?"disabled":""}>${esc(d.setlist||"")}</textarea></label>
`)}` : `<div class="sect"><h3>The night</h3>
      <div class="grid2">
        <div class="field"><span class="lbl">Rating${Number(d.rating) ? ` · ${fmtRating(Number(d.rating))}` : ""}</span><div class="picker" role="group" aria-label="Rating">${[1,2,3,4,5].map(i=>`<button data-rate="${i}" aria-pressed="${(Number(d.rating)||0)>=i-0.5}" aria-label="${i} skull${i>1?'s':''}" ${ro?"disabled":""}>${SKULLV(Number(d.rating)||0, i)}</button>`).join("")}</div></div>
        <div class="field"><span class="lbl">Pit intensity${Number(d.pit) ? ` · ${fmtRating(Number(d.pit))}` : ""}</span><div class="picker meter" role="group" aria-label="Pit intensity">${[1,2,3,4,5].map(i=>{ const pv = Number(d.pit)||0, c = `color-mix(in srgb, var(--blood) ${40+i*12}%, var(--rust))`; return `<button data-pit="${i}" aria-pressed="${pv>=i-0.5}" aria-label="Level ${i}" ${ro?"disabled":""}><i style="background:${pv>=i ? c : pv>=i-0.5 ? `linear-gradient(90deg, ${c} 50%, var(--slab) 50%)` : 'var(--slab)'}"></i></button>`; }).join("")}</div></div>
      </div>
      ${ro ? "" : `<div class="ro" style="margin-top:-4px">Tap a skull or bar again for a half, a third time to clear.</div>`}
      <div class="grid2">
        <label class="field"><span class="lbl">Where you stood</span><select id="f-spot" ${ro?"disabled":""}>${SPOTS.map(o=>`<option value="${esc(o)}" ${d.spot===o?"selected":""}>${o||"—"}</option>`).join("")}</select></label>
        <label class="field"><span class="lbl">Best band of the night</span><select id="f-best" ${ro?"disabled":""}><option value="">—</option>${(isFest(d) ? counted(d) : lineup(d)).map(b=>`<option ${d.best===b?"selected":""}>${esc(b)}</option>`).join("")}</select></label>
      </div>
      ${(isFest(d) ? counted(d) : lineup(d)).length > (isFest(d) ? 0 : 1) ? `<div class="field"><span class="lbl">Rate each band</span><div class="brates">${(isFest(d) ? counted(d) : lineup(d)).map(b => { const r = Number((d.bandRatings || {})[b]) || 0;
        return `<div class="brate"><span class="bn">${esc(b)}</span><span class="picker sm" role="group" aria-label="Rate ${esc(b)}">${[1,2,3,4,5].map(i => `<button data-brate="${esc(b)}|${i}" aria-pressed="${r>=i-0.5}" aria-label="${esc(b)} ${i}">${SKULLV(r, i)}</button>`).join("")}</span></div>`; }).join("")}</div></div>` : ""}
      <label class="field"><span class="lbl">Highlight moment</span><input id="f-highlight" value="${esc(d.highlight||"")}" placeholder="Ex: Wall of death during…" ${ro?"disabled":""}></label>
    </div>
    ${fsec("notes", "Setlist and notes", "", has("setlist", "notes"), `
      <label class="field"><span class="lbl">Setlist notes</span><textarea id="f-setlist" placeholder="Ex: Opened with… closed with…" ${ro?"disabled":""}>${esc(d.setlist||"")}</textarea></label>
      <label class="field"><span class="lbl">Notes</span><textarea id="f-notes" ${ro?"disabled":""}>${esc(d.notes||"")}</textarea></label>
`)}
    ${fsec("spend", "Spend and travel", spendHint() || "Tickets, merch, miles", false, `
      <div class="grid2">
        <label class="field"><span class="lbl">Tickets bought</span><input id="f-ticketQty" type="number" min="0" step="1" inputmode="numeric" value="${esc(d.ticketQty??"")}" ${ro?"disabled":""}></label>
        <label class="field"><span class="lbl">Order total ${esc(CUR())} (with fees)</span><input id="f-ticketTotal" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(d.ticketTotal??(d.ticket!=null&&d.ticketQty==null?d.ticket:""))}" ${ro?"disabled":""}></label>
        <div class="field"><span class="lbl">Per ticket</span><div class="ro num" id="f-perTicket" style="padding:10px 0;font-size:18px">${perTicket(d)!=null?money2(perTicket(d)):"–"}</div></div>
        <label class="field"><span class="lbl">Merch ${esc(CUR())}</span><input id="f-merchSpend" type="number" min="0" step="1" inputmode="decimal" value="${esc(d.merchSpend??"")}" ${ro?"disabled":""}></label>
        <label class="field"><span class="lbl">Round-trip ${distLbl()} (est.)</span><input id="f-miles" type="number" min="0" step="1" value="${esc(d.miles!=null&&d.miles!==""?Math.round(dist(Number(d.miles))):"")}" ${ro?"disabled":""}></label>
      </div>
`)}`}

    <div class="sect"><h3>Tour poster</h3>
      <div class="poster">
        ${d.poster ? `<button class="posterbox" data-lbi="0" aria-label="View poster"><img src="${src(pid(d.poster))}" alt="Tour poster"></button>`
          : `<div class="posterbox"><span class="lbl">No poster yet</span></div>`}
        <div class="ro">${S.openFriend ? "" : assets && !isNew ? `<label class="btn">${d.poster?"Replace poster":"Upload poster"}<input class="vh" type="file" data-upkind="poster" accept="image/*,.heic,.heif" aria-label="Upload poster"></label>` : isNew ? "Save the show first, then add a poster." : ""}</div>
      </div>
    </div>
    ${up ? fsec("media", "Photos and merch haul", "For after the show", has("photos", "merch"), media) : media}

    ${!isNew && !ro ? `<div class="sect"><div><button class="btn warn" data-del>Delete show</button>${draft.linkId && friendList().some(f=>f.family) ? `<div class="ro" style="margin-top:6px">Deletes it from your log only. Your Crew Family keeps theirs.</div>` : ""}</div></div>` : ""}
  </div></div>`;
  const sh = $("#sheetRoot .sheet"); if (sh && !fresh) sh.scrollTop = scroll;
}

function readForm(){
  if (!$("#f-date")) return;
  const v = id => $("#"+id)?.value ?? "";
  const list = s => s.split(",").map(x=>x.trim()).filter(Boolean);
  const n = s => s === "" ? null : Number(s);
  Object.assign(draft, {
    date: v("f-date"), tour: v("f-tour").trim(), lineup: [...document.querySelectorAll(".lu-in")].map(x => x.value.trim()).filter(Boolean), venue: v("f-venue").trim(), city: v("f-city").trim(),
    unsure: !!$("#f-unsure")?.checked, coHead: !!$("#f-cohead")?.checked, endDate: ($("#f-multi")?.checked && v("f-endDate") > v("f-date")) ? v("f-endDate") : "", fest: !!$("#f-multi")?.checked, festName: $("#f-multi")?.checked ? (v("f-festName") || "").trim().slice(0, 80) : "", wentWith: list(v("f-crew")), spot: v("f-spot"), best: v("f-best"),
    highlight: v("f-highlight").trim(), setlist: v("f-setlist"), notes: v("f-notes"),
    ticketQty: n(v("f-ticketQty")), ticketTotal: n(v("f-ticketTotal")), merchSpend: n(v("f-merchSpend")), miles: (x => x == null ? null : KM() ? Math.round(x / 1.609344) : x)(n(v("f-miles"))),
  });
  if ($("#f-ticketUrl")) { const t = v("f-ticketUrl").trim(); draft.ticketUrl = webUrl(t) || (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(t) ? webUrl("https://" + t) : ""); }
  draft.ticket = perTicket({ ticketQty: draft.ticketQty, ticketTotal: draft.ticketTotal });
  draft.tagged = tagsOf(draft).filter(t => draft.wentWith.some(n => ieq(n, t.name)));
  draft.taggedUids = [...new Set(draft.tagged.map(t => t.uid))];
  // New show: Crew Family members unticked here don't get a copy in their log.
  if (draft.id === "__new" && document.querySelector("[data-famshare]")) draft.familySkip = [...document.querySelectorAll("[data-famshare]")].filter(c => !c.checked).map(c => c.dataset.famshare);
}
// Crew Family on a new show: everyone ticked by default; untick someone to keep it out of their log.
function famShare(d){
  const fam = friendList().filter(f => f.family); if (!fam.length) return "";
  const skip = d.familySkip || [];
  return `<div class="field famshare"><span class="lbl">Crew Family</span>${fam.map(f => `<label class="fcheck"><input type="checkbox" data-famshare="${esc(f.uid)}" ${skip.includes(f.uid) ? "" : "checked"}> <span>Add to @${esc(f.handle)}'s log too</span></label>`).join("")}<div class="ro">Untick anyone who wasn't there. They won't get a copy.</div></div>`;
}

async function save(){
  if (!db || busy) return;
  readForm();
  if (!draft.date || !lineup(draft).length) { toast("Add a date and at least one band"); return; }
  busy = true; renderSheet();
  const body = {...draft}; delete body.id; const posterFrom = body.posterFrom; delete body.posterFrom;
  // When the rating changes, note it for your crew's feed ("rated").
  { const prev = S.shows.find(x => x.id === draft.id); if (Number(body.rating) > 0 && (!prev || Number(prev.rating) !== Number(body.rating))) body.ratedAt = Date.now();
    if (prev && prev.date !== body.date) { body.cancelled = null; body.stillOn = null; } } // moved to a new date: it's on again
  try {
    if (draft.id === "__new") { body.addedAt = Date.now(); const ref = await addDoc(myShows(), body); draft.id = ref.id; S.open = ref.id; delete draft.posterFrom; toast("Show added"); if (posterFrom) finishCopiedPoster(ref.id, posterFrom); }
    else { await setDoc(myShow(draft.id), body); toast("Saved"); pushShared(body); }
    S.editing = false; clearTimeout(checkNewPatches.t); checkNewPatches.t = setTimeout(checkNewPatches, 1600);
    if (!body.poster && !body.posterSkip) { const saved = { ...body, id: draft.id }; setTimeout(() => offerPoster(saved, true), 700); }
  } catch(e){ handleWriteErr(e); }
  busy = false; renderSheet(true);
}

function handleWriteErr(e){
  console.error(e);
  if (e && e.code === "permission-denied") toast("Not allowed — check the Firestore rules are published", 4000);
  else if (e && e.code === "unavailable") toast("You're offline — it'll sync when you reconnect", 3500);
  else toast("Couldn't save — try again");
}

async function del(){
  const s = S.shows.find(x=>x.id===draft.id); if (!s) return;
  try { await deleteDoc(myShow(s.id)); } catch(e){ handleWriteErr(e); return; }
  const files = [!s.linkId && s.poster && s.poster.path, ...items(s,"photos").flatMap(m=>[m.path, m.thumbPath]), ...items(s,"merch").flatMap(m=>[m.path, m.thumbPath])].filter(Boolean);
  const { id, ...data } = JSON.parse(JSON.stringify(s));
  closeSheet();
  toastUndo(`Deleted ${headline(s) || "show"}`, async () => { await setDoc(myShow(id), data); toast("Show restored"); }, async () => { for (const p of files) await removeFile(p); });
}

