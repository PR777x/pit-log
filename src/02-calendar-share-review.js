/* ---------- Calendar tab ---------- */
const MONTHS_LONG = ["January","February","March","April","May","June","July","August","September","October","November","December"];
function renderCal(){
  if (!S.loaded) { $("#view").innerHTML = `<div class="vrow">${viewSwitch()}</div><div class="calwrap">${statusBlock()}</div>`; return; }
  const { y, m } = S.cal;
  const key = (dd) => y+"-"+String(m+1).padStart(2,"0")+"-"+String(dd).padStart(2,"0");
  const all = [...sorted(), ...(S.crewOn ? crewOverlay() : [])];
  const byDate = {}; for (const s of all) (byDate[s.date] = byDate[s.date] || []).push(s);
  const mon = MY().weekStart === "mon", first = (new Date(y, m, 1).getDay() + (mon ? 6 : 0)) % 7, dim = new Date(y, m+1, 0).getDate();
  const cells = [];
  for (let i = 0; i < first; i++) cells.push(`<div class="day out" aria-hidden="true"></div>`);
  for (let d = 1; d <= dim; d++) {
    const k = key(d), list = byDate[k] || [], today = k === todayISO;
    if (!list.length) { cells.push(`<div class="day${today?" today":""}"><span class="dn">${d}</span></div>`); continue; }
    const mineL = list.filter(x => !x._f), crewL = list.filter(x => x._f);
    const s = mineL[0] || crewL[0], up = upOrToday(s), onlyCrew = !mineL.length;
    const opener = s._f ? `data-fopen="${esc(s._f)}|${esc(s.id)}"` : `data-open="${esc(s.id)}"`;
    const dots = crewL.length ? `<span class="cdots">${[...new Set(crewL.map(x => x._f))].slice(0,3).map(u => `<i>${esc((FR[u] ? crewLabel(FR[u]).replace(/^@/, "") : "?").charAt(0).toUpperCase())}</i>`).join("")}</span>` : "";
    cells.push(`<button class="day has${up?" up":""}${onlyCrew?" crewday":""}${today?" today":""}" ${opener} aria-label="${esc(fmtDate(k))}: ${esc(list.map(x=>(x._f && FR[x._f] ? crewLabel(FR[x._f])+" " : "")+lineup(x)[0]).join(", "))}">
      <span class="dn">${d}</span><span class="sk">${SKULLC(onlyCrew ? "var(--dim)" : up ? "var(--rust)" : "var(--bone)")}</span>
      <span class="hl">${esc(lineup(s)[0]||"Show")}${mineL.length>1?` +${mineL.length-1}`:""}</span>${dots}</button>`);
  }
  while (cells.length % 7) cells.push(`<div class="day out" aria-hidden="true"></div>`);
  const mc = Array(12).fill(0); for (const s of S.shows) { const p = parse(s.date); if (p.y === y) mc[p.m-1]++; }
  const inMonth = all.filter(s => { const p = parse(s.date); return p.y === y && p.m === m+1; }).sort((a,b) => (a.date||"").localeCompare(b.date||"") || (!!a._f - !!b._f));
  const yrs = years(); if (!yrs.includes(y)) yrs.push(y);
  $("#view").innerHTML = `<div class="vrow">${viewSwitch()}</div><div class="calwrap">
    <div class="filters" style="margin:0"><div class="seg" role="group" aria-label="Year">${yrs.sort((a,b)=>b-a).map(yy=>`<button data-caly="${yy}" aria-pressed="${yy===y}">${yy}</button>`).join("")}</div>
      <button class="btn ghost" data-caltoday>Today</button><button class="btn ghost" data-calexport>Export</button>${crewToggle()}</div>
    <div class="mstrip" role="group" aria-label="Months of ${y}">${MONTHS.map((mn,i)=>`<button data-calm="${i}" aria-pressed="${i===m}" aria-label="${MONTHS_LONG[i]}: ${mc[i]} show${mc[i]!==1?"s":""}"><span class="ml">${mn[0]}</span><span class="mc ${mc[i]?"":"z"}">${mc[i]||"·"}</span></button>`).join("")}</div>
    <div class="calnav"><button class="arw" data-calnav="-1" aria-label="Previous month">‹</button>
      <div class="mt-title">${MONTHS_LONG[m]} <span style="color:var(--ash)">${y}</span></div>
      <button class="arw" data-calnav="1" aria-label="Next month">›</button></div>
    <div class="cal">${(mon ? [...DAYS.slice(1), DAYS[0]] : DAYS).map(d=>`<div class="dow">${d.slice(0,2)}</div>`).join("")}${cells.join("")}</div>
    ${inMonth.length ? `<div class="mlist">${inMonth.map(s=>{ const p = parse(s.date), lu = lineup(s);
        const opener = s._f ? `data-fopen="${esc(s._f)}|${esc(s.id)}"` : `data-open="${esc(s.id)}"`;
        return `<button ${opener} class="${upOrToday(s)?"up":""}${s._f?" crewrow":""}"><span class="dd num">${p.d}</span><span style="min-width:0"><div class="t1">${s._f && FR[s._f] ? `<span class="chip crewtag">${esc(crewLabel(FR[s._f]))}</span> ` : ""}${esc(lu[0]||"Show")}${s.cancelled ? ` <span class="chip off">${offWord(s.cancelled)}</span>` : upOrToday(s) ? ` <span class="chip up">${aheadWord(s)}</span>` : ""}</div><div class="t2">${esc([lu.slice(1).join(" · "), s.venue].filter(Boolean).join(" — ") || "Venue unknown")}</div></span></button>`; }).join("")}</div>`
      : `<div class="empty"><h3>Silent month</h3><div>No shows logged in ${MONTHS_LONG[m]} ${y}.</div></div>`}
  </div>`;
}

function renderTab(){
  NAV.at = Math.round(window.scrollY); // before the header changes height and moves the page
  updateCrewBadge(); setTimeout(savePlace, 0);
  if (S.tab === "cal") { S.tab = "shows"; S.showView = "cal"; }
  for (const t of ["shows","disc","vault","stats","crew"]) $("#tab-"+t).setAttribute("aria-selected", S.tab===t || (t === "stats" && S.tab === "statlist"));
  if (typeof drawSelBar === "function" && S.tab !== "disc") drawSelBar();
  document.body.classList.toggle("tab-home", S.tab === "home"); document.body.dataset.tab = S.tab; // the countdown banner and tagline only show on Home
  $("#navHome")?.classList.toggle("on", HOME_TABS.has(S.tab)); if (S.tab !== "home") HRATE.id = ""; $("#bellBtn")?.classList.toggle("on", S.tab === "inbox");
  // Keep the current tab in view (measured on the next frame, so drawing the screen isn't held up by a layout).
  requestAnimationFrame(() => { const cur = $("#tab-" + S.tab), sc = $("#tabScroll");
    if (cur && sc) { const l = cur.offsetLeft - sc.offsetLeft, r = l + cur.offsetWidth; if (l < sc.scrollLeft || r > sc.scrollLeft + sc.clientWidth) sc.scrollTo({ left: l - 12, behavior: "smooth" }); } });
  navArrows();
  navScreen();
  trackScreen(S.tab === "disc" && S.disc && S.disc.view && S.disc.view !== "up" ? "disc-" + S.disc.view : S.tab === "crew" && S.crewSel ? "friend" : S.tab === "statlist" ? "stats-" + (S.statList || "bands") : S.tab);
  if (S.tab === "band") renderBand();
  else if (S.tab === "venue") renderVenue();
  else if (S.tab === "statlist") renderStatList();
  else if (HOME_TABS.has(S.tab)) HOME_DRAW[S.tab]();
  else if (S.tab === "chat") renderChat();
  else if (S.tab === "first") renderFirst();
  else if (S.tab === "disc") { renderDiscover(); if (!S.home) setTimeout(askArea, 900); }
  else if (S.tab === "search") renderSearch(); else if (S.tab === "me") renderMe(); else if (S.tab === "settings") { renderSettings(); if (!FEAT_OK) loadFeatures(); } else if (S.tab === "inbox") renderInbox(); else if (S.tab === "traffic") renderTraffic(); else if (S.tab === "moderation") renderModeration(); else if (S.tab === "admin") renderAdmin(); else if (S.tab === "showday") renderShowDay(); else if (S.tab === "crew") renderCrew(); else if (S.tab === "shows") renderShows(); else if (S.tab === "cal") renderCal(); else if (S.tab === "vault") renderVault(); else renderStats();
}
function render(){ renderNext(); renderTab(); if (S.open) renderSheet(); }

/* ---------- Phone back button ----------
   Every screen change and every overlay (show, photo viewer, pop-up) gets a history entry, so Android's back
   button (and swipe-back) steps back one layer at a time instead of leaving the app. */
const NAV = { ov: 0, skip: 0, pend: [], stack: [], cur: null, popping: false, y: {}, at: 0 } /* y: how far down each screen was when you left it */;
const overlayCount = () => ["#lbRoot", "#sheetRoot", "#modalRoot"].filter(sel => { const el = $(sel); return el && el.innerHTML.trim(); }).length + document.querySelectorAll("body > .sharemodal, body > .cropmodal").length + heldSpare();
function navPush(kind){ if (NAV.skip) { NAV.pend.push(kind); return; } try { history.pushState({ pl: kind }, ""); } catch (_) {} }
function navSync(){
  const n = overlayCount();
  if (n > NAV.ov) { for (let i = NAV.ov; i < n; i++) navPush("ov"); }
  else if (n < NAV.ov && !NAV.popping) { NAV.skip++; try { history.go(-(NAV.ov - n)); } catch (_) { NAV.skip--; } }
  NAV.ov = n;
}
function navScreen(){
  navSync();
  const key = JSON.stringify([S.tab, S.tab === "band" ? S.band || "" : S.tab === "chat" ? S.chatId || "" : S.tab === "whosin" ? S.planId || "" : S.tab === "statlist" ? `${S.statList || "bands"}|${S.statBand || ""}` : S.tab === "venue" ? (S.venue || {}).name || "" : "", S.tab === "crew" ? S.crewSel || "" : "", S.tab === "settings" ? S.setSec || "" : ""]);
  if (key !== NAV.cur) { S.blockConfirm = null; S.famConfirm = S.unfriendConfirm = false; } // "Tap again" doesn't wait for you
  if (NAV.cur && key !== NAV.cur && !NAV.popping) { NAV.y[NAV.cur] = NAV.at; NAV.stack.push(NAV.cur); if (NAV.stack.length > 40) NAV.stack.shift(); navPush("scr"); }
  NAV.cur = key;
}
function closeTopOverlay(){
  const crop = document.querySelector("body > .cropmodal"); if (crop) { crop.querySelector("[data-cc]")?.click(); return; }
  const sh = document.querySelector("body > .sharemodal"); if (sh) { sh.querySelector("[data-shx]")?.click(); return; }
  if (LB) { closeLightbox(); return; }
  if (editOpen()) { PEDIT.spare--; leaveEdit(); return; } // may stay open and ask first
  if (HOLD.box) { HOLD.spare--; dropAsk(); return; }
  if (pickOpen()) { HOLD.spare--; leavePick(); return; }
  const m = $("#modalRoot"); if (m && m.innerHTML.trim()) { m.innerHTML = ""; m.onclick = null; return; }
  if (formOpen()) { HOLD.spare--; leaveForm(closeSheet); return; }
  if (S.open) closeSheet();
}
window.addEventListener("popstate", () => {
  if (NAV.skip) { NAV.skip--; NAV.pend.splice(0).forEach(k => navPush(k)); return; }
  NAV.popping = true;
  try {
    if (overlayCount() || held()) { const form = held(); closeTopOverlay(); NAV.ov = form ? NAV.ov - 1 : overlayCount(); }
    else if (NAV.stack.length) { const prev = JSON.parse(NAV.stack.pop()); S.tab = prev[0]; if (prev[1]) { if (prev[0] === "chat") S.chatId = prev[1]; else if (prev[0] === "whosin") S.planId = prev[1]; else if (prev[0] === "statlist") { const i = prev[1].indexOf("|"); S.statList = prev[1].slice(0, i); S.statBand = prev[1].slice(i + 1); } else if (prev[0] === "venue") { if ((S.venue || {}).name !== prev[1]) S.venue = { name: prev[1], city: "" }; } else S.band = prev[1]; } S.crewSel = prev[2] || null; S.setSec = prev[3] || ""; S.blockConfirm = null; NAV.cur = JSON.stringify(prev); renderTab(); window.scrollTo(0, HOME_TABS.has(S.tab) || ["stats", "statlist", "band", "venue"].includes(S.tab) ? NAV.y[NAV.cur] || 0 : 0); } // Home, Stats and the pages behind them reopen where you left them
  } catch (e) { console.error("back", e); }
  NAV.popping = false; if (heldSpare() < 0) refillHeld(); // out of spare entries, many Backs in a row
  if (NAV.ov !== overlayCount()) navSync(); // a form that closed: its spare entries go too
});
new MutationObserver(() => navSync()).observe(document.body, { childList: true });
for (const id of ["lbRoot", "sheetRoot", "modalRoot"]) { const el = document.getElementById(id); if (el) new MutationObserver(() => navSync()).observe(el, { childList: true }); }

/* Picture loading for canvases (share images, Year in review, rotate and crop). The share and Year in review code
   itself loads on first use (lazy chunk "share"); these stay here because rotate and crop need them too. */
const loadImg = (url, cors) => new Promise(res => { const im = new Image(); if (cors) im.crossOrigin = "anonymous"; im.onload = () => res(im); im.onerror = () => res(null); im.src = url; });
// Load a picture so it can be drawn into a share image. The poster on screen was loaded without CORS, and
// some phones reuse that cached copy, which then can't go on a canvas, so fetch a fresh copy as a blob first.
async function canvasImg(url){
  if (!url) return null;
  try {
    const r = await fetch(url, { mode: "cors", cache: "no-store", credentials: "omit" });
    if (r.ok) { const b = await r.blob(); const u = URL.createObjectURL(b); const im = await loadImg(u); setTimeout(() => URL.revokeObjectURL(u), 60000); if (im) return im; }
  } catch (_) {}
  return await loadImg(url + (url.includes("?") ? "&" : "?") + "pl=" + Date.now(), true);
}
// Share images and Year in review load the first time someone uses them.
function shareShow(d){ if (S.openFriend && ME && S.openFriend !== ME.uid) return; return lazy("share").then(m => m.shareShowNow(d)).catch(lazyFail); }
function openWrapped(y){ return lazy("share").then(m => m.openWrappedNow(y)).catch(lazyFail); }
