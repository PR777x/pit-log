/* ---------- Logged-show matches for a new show ----------
   As you type a band or tour name, look through shows already logged (yours, your crew's, public ones)
   and offer to fill in the rest: full lineup, tour, venue, city and date. */
const MATCH = { timer: 0, pub: new Map(), dismissed: new Set(), list: [], dateTouched: false, sl: new Map() };
// Quick pass from data already here; setlist.fm only once typing pauses (it has a small daily allowance).
function scheduleMatches(){ clearTimeout(MATCH.timer); clearTimeout(MATCH.slTimer); MATCH.timer = setTimeout(() => updateMatches(false), 250); MATCH.slTimer = setTimeout(() => updateMatches(true), 1300); }
function matchInputs(){
  const bands = [...document.querySelectorAll(".lu-in")].map(x => normBand(x.value)).filter(k => k.length >= 3);
  const tour = normBand($("#f-tour")?.value || ""), date = $("#f-date")?.value || "";
  const raw = [...document.querySelectorAll(".lu-in")].map(x => x.value.trim()).filter(x => normBand(x).length >= 3);
  return { bands, raw, tour: tour.length >= 4 ? tour : "", words: tourWords($("#f-tour")?.value || "").slice(0, 3), date };
}
async function fetchPublicBand(key, field){
  field = field || "bandKeys";
  const ck = field + ":" + key;
  if (MATCH.pub.has(ck)) return;
  MATCH.pub.set(ck, []);
  try { const snap = await getDocs(query(collection(fdb, "publicShows"), where(field, "array-contains", key), limit(60)));
    MATCH.pub.set(ck, snap.docs.map(d => d.data()).filter(x => x.ownerUid !== ME.uid && !FR[x.ownerUid]).map(x => ({ ...x, id: x.showId, _who: { uid: x.ownerUid, handle: x.ownerHandle } })));
  } catch (e) { console.warn("match lookup", e); }
}
async function updateMatches(askSetlist){
  const box = $("#matchbox"); if (!box || !draft || draft.id !== "__new") return;
  const inp = matchInputs();
  if (!inp.bands.length && !inp.tour) { box.hidden = true; box.innerHTML = ""; return; }
  const [,, ...catLists] = await Promise.all([Promise.all(inp.bands.map(k => fetchPublicBand(k))), Promise.all(inp.words.map(w => fetchPublicBand(w, "tourWords"))),
    ...inp.bands.map(k => fetchCatalog("bandKeys", k)), ...inp.words.map(w => fetchCatalog("tourWords", w))]);
  if (!$("#matchbox")) return;
  const bandHit = sh => lineup(sh).some(b => { const k = normBand(b); return inp.bands.some(t => k === t || k.startsWith(t)); });
  const tourHit = sh => inp.tour && sh.tour && normBand(sh.tour).includes(inp.tour);
  const groups = new Map();
  const add = (sh, who) => {
    if (!sh || !sh.date || !lineup(sh).length) return;
    const bh = bandHit(sh), th = tourHit(sh); if (!bh && !th) return;
    const k = sh.date + "|" + normBand(sh.venue) + "|" + normBand(lineup(sh)[0]);
    if (MATCH.dismissed.has(k)) return;
    const g = groups.get(k) || { key: k, show: sh, people: [], tour: th, band: bh }; groups.set(k, g);
    if (lineup(sh).length > lineup(g.show).length || (!g.show.tour && sh.tour) || (!g.show.venue && sh.venue)) g.show = { ...g.show, ...Object.fromEntries(["lineup", "tour", "venue", "city", "coHead"].filter(f => sh[f] && (f !== "lineup" || lineup(sh).length > lineup(g.show).length)).map(f => [f, sh[f]])) };
    if (who.me) g.mine = sh.id; else if (who.catalog) g.catalog = sh.url || true; else if (who.setlistfm) g.setlistfm = true; else if (!g.people.some(p => p.uid === who.uid)) g.people.push(who);
  };
  for (const sh of S.shows) add(sh, { me: true });
  for (const f of friendList()) for (const sh of (f.shows || [])) add(sh, { uid: f.uid, handle: f.handle });
  for (const ck of [...inp.bands.map(k => "bandKeys:" + k), ...inp.words.map(w => "tourWords:" + w)]) for (const sh of (MATCH.pub.get(ck) || [])) add(sh, sh._who);
  for (const list of catLists) for (const sh of list) add(sh, { catalog: true });
  // Past date + a band: the night as setlist.fm has it (venue, tour, the whole bill).
  if (FEAT.setlist && inp.date && inp.date <= todayISO) for (const raw of inp.raw.slice(0, 2)) {
    const k = inp.date + "|" + normBand(raw);
    if (!MATCH.sl.has(k) && askSetlist) { MATCH.sl.set(k, null); callAccount("nightMatch", { date: inp.date, band: raw }).then(r => { MATCH.sl.set(k, (r && r.night) || false); if (r && r.night) updateMatches(false); }).catch(() => MATCH.sl.delete(k)); }
    const n = MATCH.sl.get(k); if (n) add(n, { setlistfm: true });
  }
  const day = d => Math.abs((parse(d).dt - parse(todayISO).dt) / 864e5);
  // Same date first; then shows on the same tour; announced/upcoming before old ones.
  const rank = g => (g.show.date === inp.date ? 0 : 1e6) + (g.tour && g.band ? 0 : 1e5) + (g.mine && g.show.date !== inp.date ? 5e5 : 0) + (g.show.date < todayISO ? 2e4 : 0) + day(g.show.date) - g.people.length * 10 - (g.catalog ? 5 : 0);
  MATCH.list = [...groups.values()].sort((a, b) => rank(a) - rank(b)).slice(0, 3);
  if (!MATCH.list.length) { box.hidden = true; box.innerHTML = ""; return; }
  box.hidden = false;
  box.innerHTML = `<div class="lbl">Matching shows — tap to fill in the rest</div>` + MATCH.list.map((g, i) => {
    const sh = g.show, same = sh.date === inp.date, sup = support(sh);
    const who = g.mine ? "In your log" : g.people.length ? (g.people.slice(0, 2).map(p => "@" + p.handle).join(", ") + (g.people.length > 2 ? ` +${g.people.length - 2}` : "")) + " logged this" : g.setlistfm ? "From setlist.fm" : "Announced on Ticketmaster";
    const tag = same ? `<span class="chip up">Same date</span>` : g.tour && inp.tour ? `<span class="chip">Same tour</span>` : "";
    return `<div class="mcard"><div class="mm-b"><div class="mm-h">${esc(headline(sh))}</div>${sup.length ? `<div class="ro">w/ ${esc(sup.join(" · "))}</div>` : ""}
      <div class="ro">${esc(fmtDate(sh.date))}${sh.venue ? " · " + esc([sh.venue, sh.city].filter(Boolean).join(", ")) : ""}${sh.tour ? " · " + esc(sh.tour) : ""}</div>
      <div class="ro mm-w">${tag}${esc(who)}</div></div>
      <div class="mm-a">${g.mine && same ? `<button type="button" class="btn" data-open="${esc(g.mine)}">Open it</button>` : `<button type="button" class="btn red" data-matchfill="${i}">Use</button>`}
      <button type="button" class="btn ghost" data-matchskip="${i}" aria-label="Not this show">✕</button></div></div>`; }).join("");
}
function applyMatch(i){
  const g = MATCH.list[i]; if (!g || !draft) return;
  readForm();
  const sh = g.show, inp = matchInputs();
  // Same stop (or you haven't picked a date yet): take everything. Different date you set yourself: same tour, other stop,
  // so only take the lineup and tour, not the venue or date.
  const whole = !MATCH.dateTouched || inp.date === sh.date || !draft.date;
  const typed = lineup(draft), lu = lineup(sh).slice();
  for (const b of typed) if (!lu.some(x => normBand(x) === normBand(b))) lu.push(b);
  draft.lineup = lu; draft.coHead = !!sh.coHead;
  if (sh.tour && (!draft.tour || normBand(sh.tour).includes(normBand(draft.tour)))) draft.tour = sh.tour;
  if (whole) { draft.date = sh.date; if (sh.venue) draft.venue = sh.venue; if (sh.city) draft.city = sh.city; }
  else { if (!draft.venue && sh.venue && inp.date === sh.date) draft.venue = sh.venue; }
  S.luExtra = 0; MATCH.dismissed.add(g.key); renderSheet();
  toast(whole ? "Filled in from the logged show" : "Filled in the lineup and tour — venue and date are yours", 3000);
}
document.addEventListener("click", e => {
  const f = e.target.closest && e.target.closest("[data-matchfill]"); if (f) { applyMatch(Number(f.dataset.matchfill)); return; }
  const k = e.target.closest && e.target.closest("[data-matchskip]"); if (k) { const g = MATCH.list[Number(k.dataset.matchskip)]; if (g) MATCH.dismissed.add(g.key); updateMatches(); }
});

/* ---------- Lineup fields + venue/band suggestions ---------- */
// Four band boxes (headliner first) with an "Add another band" button for bigger bills.
function lineupFields(d, ro){
  const lu = lineup(d);
  if (ro) return `<div class="field"><span class="lbl">Lineup</span><div class="ro" style="color:var(--bone)">${[headline(d), ...support(d)].filter(Boolean).map(esc).join(" · ") || "—"}</div>${isCoHead(d) ? `<div class="ro">Co-headliners</div>` : ""}</div>`;
  const n = Math.max(4, lu.length + (S.luExtra || 0));
  const slots = Array.from({ length: n }, (_, i) => lu[i] || "");
  return `<div class="field"><span class="lbl">Lineup</span><div class="lugrid">${slots.map((b, i) =>
    `<label class="acwrap luslot${i === 1 ? " lu2" : ""}"><span class="lunum">${i === 1 && d.coHead ? "CO" : i ? i + 1 : "HL"}</span><input class="lu-in" data-ac="band" autocomplete="off" value="${esc(b)}" placeholder="${i ? `Band ${i + 1}` : "Headliner"}" aria-label="${i ? `Band ${i + 1}` : "Headliner"}"><div class="acbox" hidden></div></label>${i === 1 ? `<label class="cohead"><input type="checkbox" id="f-cohead" ${d.coHead ? "checked" : ""}><span class="sw" aria-hidden="true"></span><span>Band 2 is a co-headliner</span></label>` : ""}`).join("")}</div>
    <button type="button" class="btn ghost addband" data-addband>+ Add another band</button></div>`;
}
function refreshBest(){
  const sel = $("#f-best"); if (!sel || !draft) return;
  const cur = sel.value;
  sel.innerHTML = `<option value="">—</option>` + lineup(draft).map(b => `<option ${cur === b ? "selected" : ""}>${esc(b)}</option>`).join("");
}
const normV = x => String(x || "").toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, "");
// Suggestions: your own most-used first, then your crew's, then the built-in venue list.
function acOptions(kind, q){
  const k = normV(q), seen = new Set(), out = [];
  const cityHit = sub => String(sub || "").toLowerCase().split(/[^a-z0-9]+/).some(w => w && w.startsWith(k));
  const push = (label, sub, extra, score) => { const n = normV(label); if (!n || seen.has(n)) return; if (k && !n.includes(k) && !cityHit(sub)) return; seen.add(n); out.push({ label, sub, score, ...extra }); };
  const crewShows = friendList().flatMap(f => f.shows || []);
  if (kind === "venue") {
    const mine = {}, cityOf = {};
    for (const sh of S.shows) if (sh.venue) { const n = normV(sh.venue); mine[n] = (mine[n] || 0) + 1; cityOf[n] = cityOf[n] || sh.city || ""; }
    const ranked = (list) => { const m = new Map(); for (const sh of list) if (sh.venue) { const n = normV(sh.venue); const e = m.get(n) || { name: sh.venue, city: sh.city || "", n: 0 }; e.n++; if (!e.city && sh.city) e.city = sh.city; m.set(n, e); } return [...m.values()].sort((a, b) => b.n - a.n); };
    for (const v of ranked(S.shows)) push(v.name, v.city, { city: v.city, tag: `${v.n} show${v.n > 1 ? "s" : ""}` }, 3);
    for (const v of ranked(crewShows)) push(v.name, v.city, { city: v.city, tag: "Crew" }, 2);
    for (const v of VENUES) push(v.name, v.city, { city: v.city }, 1);
  } else {
    const ranked = list => counts(list.flatMap(lineup));
    for (const b of ranked(S.shows)) push(b.name, "", { tag: `seen ${b.n}×` }, 3);
    for (const b of ranked(crewShows)) push(b.name, "", { tag: "Crew" }, 2);
  }
  // Starts-with matches float up within each group.
  return out.map((o, i) => ({ ...o, i, starts: normV(o.label).startsWith(k) ? 1 : 0 }))
    .sort((a, b) => b.score - a.score || (k ? b.starts - a.starts : 0) || a.i - b.i).slice(0, 8);
}
function showAc(input){
  const box = input.parentElement.querySelector(".acbox"); if (!box) return;
  const opts = acOptions(input.dataset.ac, input.value.trim());
  const exact = opts.some(o => ieq(o.label, input.value.trim()));
  if (!opts.length || (exact && opts.length === 1)) { box.hidden = true; return; }
  box.innerHTML = opts.map((o, i) => `<button type="button" class="acopt" data-acpick="${i}"><span>${esc(o.label)}</span><span class="acsub">${esc([o.sub, o.tag].filter(Boolean).join(" · "))}</span></button>`).join("");
  box._opts = opts; box.hidden = false;
}
function hideAllAc(except){ for (const b of document.querySelectorAll(".acbox")) if (b !== except) b.hidden = true; }
document.addEventListener("focusin", e => { if (e.target.dataset && e.target.dataset.ac) { hideAllAc(e.target.parentElement.querySelector(".acbox")); showAc(e.target); } });
document.addEventListener("input", e => { if (e.target.dataset && e.target.dataset.ac) showAc(e.target); if (e.target.id === "f-city") e.target.dataset.auto = "0";
  if (e.target.id === "f-date") MATCH.dateTouched = true;
  if (draft && draft.id === "__new" && (e.target.id === "f-date" || e.target.id === "f-tour" || e.target.classList.contains("lu-in"))) scheduleMatches(); });
document.addEventListener("focusout", e => { if (e.target.dataset && e.target.dataset.ac) setTimeout(() => { const box = e.target.parentElement && e.target.parentElement.querySelector(".acbox"); if (box && !box.contains(document.activeElement)) box.hidden = true; }, 180); });
// pointerdown so the pick lands before the input loses focus
document.addEventListener("pointerdown", e => {
  const b = e.target.closest && e.target.closest("[data-acpick]"); if (!b) return;
  e.preventDefault();
  const box = b.closest(".acbox"), input = box.parentElement.querySelector("[data-ac]"), o = box._opts[Number(b.dataset.acpick)];
  input.value = o.label; box.hidden = true; if (draft && draft.id === "__new" && input.dataset.ac === "band") scheduleMatches();
  if (input.dataset.ac === "venue" && o.city) { const c = $("#f-city"); if (c && (!c.value.trim() || c.dataset.auto === "1")) { c.value = o.city; c.dataset.auto = "1"; } }
  if (input.classList.contains("lu-in")) { readForm(); refreshBest(); const ins = [...document.querySelectorAll(".lu-in")], nx = ins[ins.indexOf(input) + 1]; if (nx && !nx.value) nx.focus(); else input.blur(); }
  else input.blur();
});
document.addEventListener("keydown", e => { if (e.key === "Escape" && e.target.dataset && e.target.dataset.ac) { const box = e.target.parentElement.querySelector(".acbox"); if (box && !box.hidden) { box.hidden = true; e.stopPropagation(); } } }, true);

/* ---------- Calendar export (.ics + Google link) ---------- */
// Shows have no start time, so each is an all-day event. UIDs are stable per show,
// so importing the file again updates events instead of doubling them (Apple, Outlook).
const icsDay = iso => String(iso || "").replace(/-/g, "");
const nextDay = iso => { const p = parse(iso); const d = new Date(p.y, p.m - 1, p.d + 1); return d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0"); };
const icsText = v => String(v || "").replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");
function icsFold(line){ const out = []; let l = line; while (l.length > 74) { out.push(l.slice(0, 74)); l = " " + l.slice(74); } out.push(l); return out.join("\r\n"); }
function eventTitle(s){ const sup = support(s); return (headline(s) || "Show") + (sup.length ? " w/ " + sup.join(", ") : "") + (s.unsure ? " (maybe)" : ""); }
function eventDetails(s){
  const lu = lineup(s), bits = [];
  if (s.tour) bits.push("Tour: " + s.tour);
  if (lu.length) bits.push("Lineup: " + lu.join(", "));
  if (crew(s).length) bits.push((isUpcoming(s) ? "Going with: " : "Went with: ") + crew(s).join(", "));
  bits.push("Logged in Pit Log");
  return bits.join("\n");
}
const eventPlace = s => [s.venue, s.city].filter(Boolean).join(", ");
function buildIcs(list){
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Pit Log//Shows//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:Pit Log shows"];
  for (const s of list) {
    if (!s.date) continue;
    L.push("BEGIN:VEVENT", "UID:" + (s.linkId || s.id) + "@pitlog", "DTSTAMP:" + stamp,
      "DTSTART;VALUE=DATE:" + icsDay(s.date), "DTEND;VALUE=DATE:" + nextDay(s.date),
      "SUMMARY:" + icsText(eventTitle(s)));
    if (eventPlace(s)) L.push("LOCATION:" + icsText(eventPlace(s)));
    L.push("DESCRIPTION:" + icsText(eventDetails(s)), "TRANSP:TRANSPARENT", "END:VEVENT");
  }
  L.push("END:VCALENDAR");
  return L.map(icsFold).join("\r\n") + "\r\n";
}
async function deliverIcs(list, name){
  if (!list.length) { toast("No shows to export"); return; }
  const file = new File([buildIcs(list)], name, { type: "text/calendar" });
  // Installed iPhone apps can't download files, so hand it to the share sheet there.
  const standalone = window.navigator.standalone || matchMedia("(display-mode: standalone)").matches;
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (ios && standalone && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: "Pit Log shows" }); return; } catch (e) { if (e && e.name === "AbortError") return; }
  }
  const url = URL.createObjectURL(file), a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  toast(`Calendar file ready · ${list.length} show${list.length === 1 ? "" : "s"}`, 3500);
}
function googleCalUrl(s){
  const q = new URLSearchParams({ action: "TEMPLATE", text: eventTitle(s), dates: icsDay(s.date) + "/" + nextDay(s.date), details: eventDetails(s) });
  if (eventPlace(s)) q.set("location", eventPlace(s));
  return "https://calendar.google.com/calendar/render?" + q.toString();
}
const slug = s => (lineup(s)[0] || "show").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "show";
function exportMenu(){
  const mine = sorted(), up = mine.filter(isUpcoming), yr = S.cal.y, inYr = mine.filter(s => parse(s.date).y === yr);
  const opts = [["up", "Upcoming shows", up], ["year", `All of ${yr}`, inYr], ["all", "Everything I've logged", mine]];
  const root = $("#modalRoot");
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Export calendar"><div class="mbox">
    <h3>Export calendar</h3>
    <div class="ro">Makes a calendar file of your shows as all-day events, with the lineup, venue and who you went with.</div>
    ${opts.map(([k, l, list]) => `<button class="btn ${k === "up" ? "red" : ""}" data-exp="${k}" ${list.length ? "" : "disabled"} style="text-align:left">${l} <span class="lbl">${list.length}</span></button>`).join("")}
    <div class="ro"><b>iPhone:</b> open the file and tap Add All. <b>Android:</b> open it with your calendar app. <b>Google Calendar:</b> on a computer, go to calendar.google.com, Settings, Import &amp; export, and import the file.</div>
    <div class="ro">Exporting again later updates the same events in Apple Calendar instead of adding copies. It's a snapshot, so new shows need another export.</div>
    <button class="btn" data-explive style="text-align:left">Keep it in sync instead <span class="ro">(live calendar link)</span></button>
    <div class="mbtns"><button class="btn ghost" data-mclose>Close</button></div>
  </div></div>`;
  root.querySelector("[data-mclose]").onclick = () => root.innerHTML = "";
  root.querySelector("[data-explive]").onclick = () => { root.innerHTML = ""; S.tab = "settings"; S.setSec = "data"; renderTab(); setTimeout(() => { const c = $("#calfeed"); if (c) c.scrollIntoView({ block: "center" }); calGet(false); }, 80); };
  for (const b of root.querySelectorAll("[data-exp]")) b.onclick = () => {
    const [k, , list] = opts.find(o => o[0] === b.dataset.exp);
    root.innerHTML = ""; deliverIcs(list, `pit-log-${k === "year" ? yr : k === "up" ? "upcoming" : "all"}.ics`);
  };
}

/* ---------- Crew tagging ---------- */
const splitKey = k => { const i = k.indexOf("|"); return [k.slice(0, i), k.slice(i + 1)]; };
function tagPicker(d, ro){
  const on = new Set(tagsOf(d).map(t => t.uid));
  const fl = friendList().filter(f => on.has(f.uid) || canSee(settingsOf(f), "tagMe", f)); if (!fl.length) return "";
  if (ro) { const tg = tagsOf(d); return tg.length ? `<div class="tagrow">${tg.map(t => `<span class="chip crew tg">${esc(personLabel(t.uid, t.name))}</span>`).join("")}</div>` : ""; }
  return `<div class="field"><span class="lbl">Tag crew with an account</span><div class="tagrow">${fl.map(f =>
    `<button type="button" class="tagbtn tagf" data-tagf="${esc(f.uid)}" aria-pressed="${on.has(f.uid)}">${avatar(f.photo, f.name, "sm")}@${esc(f.handle)}</button>`).join("")}</div></div>`;
}
function toggleTag(uid){
  const f = FR[uid]; if (!f || !draft) return;
  const names = crew(draft), tags = tagsOf(draft);
  if (tags.some(t => t.uid === uid)) {
    const gone = tags.filter(t => t.uid === uid).map(t => t.name.toLowerCase());
    draft.wentWith = names.filter(n => !gone.includes(n.toLowerCase()));
    draft.tagged = tags.filter(t => t.uid !== uid);
  } else {
    let name = names.find(n => nameMatches(f, n) && !tagFor(draft, n));
    if (!name) { name = firstName(f); if (names.some(n => ieq(n, name))) name = f.name || f.handle; draft.wentWith = names.concat(name); }
    draft.tagged = tags.concat({ name, uid });
  }
  draft.taggedUids = [...new Set(draft.tagged.map(t => t.uid))];
  renderSheet();
}

// Names in your log that aren't linked to anyone yet, with how many shows each is on.
function untaggedNames(){
  const m = new Map();
  for (const s of S.shows) for (const n of crew(s)) {
    if (tagFor(s, n)) continue;
    const k = n.toLowerCase(); const e = m.get(k) || { name: n, n: 0 }; e.n++; m.set(k, e);
  }
  return [...m.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
}
function linkedNames(uid){
  const m = new Map();
  for (const s of S.shows) for (const t of tagsOf(s)) if (t.uid === uid) { const k = t.name.toLowerCase(); const e = m.get(k) || { name: t.name, n: 0 }; e.n++; m.set(k, e); }
  return [...m.values()].sort((a, b) => b.n - a.n);
}
async function writeTags(changes, msg){
  if (!changes.length) return;
  try {
    for (let i = 0; i < changes.length; i += 400) {
      const b = writeBatch(fdb);
      for (const [id, tagged] of changes.slice(i, i + 400)) b.update(myShow(id), { tagged, taggedUids: [...new Set(tagged.map(t => t.uid))] });
      await b.commit();
    }
    toast(msg, 3000);
  } catch (e) { handleWriteErr(e); }
}
function linkName(name, uid){
  const f = FR[uid]; if (!f) return;
  const ch = S.shows.filter(s => crew(s).some(n => ieq(n, name)) && !tagFor(s, name))
    .map(s => [s.id, tagsOf(s).concat({ name: crew(s).find(n => ieq(n, name)), uid })]);
  writeTags(ch, `Tagged @${f.handle} on ${ch.length} show${ch.length === 1 ? "" : "s"}`);
}
function unlinkName(name, uid){
  const ch = S.shows.filter(s => tagsOf(s).some(t => t.uid === uid && ieq(t.name, name)))
    .map(s => [s.id, tagsOf(s).filter(t => !(t.uid === uid && ieq(t.name, name)))]);
  writeTags(ch, `Unlinked "${name}" from ${ch.length} show${ch.length === 1 ? "" : "s"}`);
}
function pastTagsBlock(f){
  const linked = linkedNames(f.uid), free = untaggedNames();
  const sugg = free.filter(e => nameMatches(f, e.name)), rest = free.filter(e => !nameMatches(f, e.name));
  const row = (e, btn) => `<div class="prow"><div class="pt"><div class="nm" style="font-size:18px">${esc(e.name)}</div><div class="ro">${e.n} show${e.n === 1 ? "" : "s"} in your log</div></div>${btn}</div>`;
  const key = e => esc(f.uid + "|" + e.name);
  let h = `<section class="sect"><h3>Tags</h3><div class="ro" style="margin-bottom:8px">Link names from your "Went with" lists to @${esc(f.handle)}. Every show with that name gets tagged.</div>`;
  if (linked.length) h += `<div class="plist">${linked.map(e => row(e, `<button class="btn ghost" data-tagunlink="${key(e)}">Unlink</button>`)).join("")}</div>`;
  if (sugg.length) h += `<div class="lbl" style="margin:10px 0 6px">Looks like @${esc(f.handle)}</div><div class="plist">${sugg.map(e => row(e, `<button class="btn red" data-taglink="${key(e)}">Link</button>`)).join("")}</div>`;
  if (rest.length) h += `<details style="margin-top:10px"><summary class="lbl">Other names in your log (${rest.length})</summary><div class="plist" style="margin-top:6px">${rest.map(e => row(e, `<button class="btn" data-taglink="${key(e)}">Link</button>`)).join("")}</div></details>`;
  if (!linked.length && !free.length) h += `<div class="ro">No names to link yet.</div>`;
  return h + `</section>`;
}
// Crew tab nudge: a friend's name already appears on shows logged before they joined.
function pastTagSuggestBlock(){
  const free = untaggedNames(), rows = [];
  for (const f of friendList()) for (const e of free) if (nameMatches(f, e.name)) rows.push({ f, e });
  if (!rows.length) return "";
  return `<section class="sect"><h3>Link past tags <span class="lbl">${rows.length}</span></h3><div class="plist">${rows.map(({ f, e }) => `
    <div class="prow">${avatar(f.photo, f.name)}<div class="pt"><div class="nm" style="font-size:18px">"${esc(e.name)}" → @${esc(f.handle)}</div><div class="ro">On ${e.n} show${e.n === 1 ? "" : "s"} in your log</div></div>
    <button class="btn red" data-taglink="${esc(f.uid + "|" + e.name)}">Link</button></div>`).join("")}</div></section>`;
}

// Tags on friends' shows. Each one waits for you: "I was there" (then optionally add it to your log) or "Not me".
// Shows already in your log count as a yes. tagYes / tagNo / tagSeen live on your profile, so friends see a "Not me".
let TAGC = null;
function tagInbox(){
  if (!PROFILE || !ME) return [];
  const fl = friendList(), refs = [S.shows, PROFILE, PROFILE.settings, ...["tagYes", "tagNo", "tagSeen", "mediaYes", "mediaNo"].map(k => (PROFILE[k] || []).length), fl.length, ...fl.map(f => f.shows)];
  if (TAGC && TAGC.refs.length === refs.length && TAGC.refs.every((r, i) => r === refs[i])) return TAGC.out;
  const out = tagInboxNow(); TAGC = { refs, out }; return out;
}
function tagInboxNow(){
  const L = k => new Set((PROFILE && PROFILE[k]) || []), yes = L("tagYes"), no = L("tagNo"), seen = L("tagSeen"), out = [];
  // One request per night: if two crew members tagged you on the same show (say one of them accepted someone else's
  // tag and the copy carried yours along), keep the original and drop the copy.
  const nights = new Set(), nightOf = s => (s.date || "") + "|" + normBand(lineup(s)[0] || "");
  const tagShows = friendList().flatMap(f => (f.shows || []).map(s => ({ f, s }))).sort((a, b) => (a.s.copiedFrom ? 1 : 0) - (b.s.copiedFrom ? 1 : 0));
  for (const { f, s } of tagShows) {
    if (!(Array.isArray(s.taggedUids) && s.taggedUids.includes(ME.uid))) continue;
    if (!canSee(MY(), "tagMe", f)) continue;
    const key = f.uid + "|" + s.id;
    if (no.has(key) || seen.has(key)) continue;
    // Already in your log: the request only asks whether you went together. Done once your show tags them back.
    const mine = showsOn(S.shows, s.date).find(x => sameShow(x, s));
    if (mine && (tagsOf(mine).some(t => t.uid === f.uid) || yes.has(key))) continue;
    if (nights.has(nightOf(s) + "|" + f.uid)) continue; nights.add(nightOf(s) + "|" + f.uid);
    out.push({ f, s, key, mine: mine ? mine.id : "", stage: !mine && yes.has(key) ? "add" : "ask" });
  }
  // Photos/videos you're tagged in (one prompt per show).
  const myes = L("mediaYes"), mno = L("mediaNo");
  for (const f of friendList()) for (const s of (f.shows || [])) {
    const key = f.uid + "|" + s.id; if (myes.has(key) || mno.has(key)) continue;
    const media = items(s, "photos").filter(m => (m.people || []).some(p => p.uid === ME.uid)); if (!media.length) continue;
    out.push({ f, s, key, media, stage: "ask", kind: "media" });
  }
  return out.sort((a, b) => (a.stage === "ask" ? 0 : 1) - (b.stage === "ask" ? 0 : 1) || (b.s.date || "").localeCompare(a.s.date || ""));
}
const acctBadge = () => { const n = ME && S.loaded ? tagInbox().filter(x => x.stage === "ask").length : 0; return n ? `<span class="badge-n acctb" aria-label="${n} tag${n > 1 ? "s" : ""} to review">${n}</span>` : ""; };
function updateAcctBadge(){ updateBell(); }
async function answerMediaTag(key, yes){
  const field = yes ? "mediaYes" : "mediaNo";
  PROFILE[field] = [...new Set([...(PROFILE[field] || []), key])];
  rerenderSoft(); updateAcctBadge();
  try { await updateDoc(doc(fdb, "users", ME.uid), { [field]: arrayUnion(key) }); toast(yes ? "They'll show on your log of this show." : "Got it. You're untagged on their side.", 3000); } catch (e) { handleWriteErr(e); }
}
// Crew photos/videos you accepted, for one of your own shows.
function crewMediaFor(d){
  const yes = new Set(PROFILE.mediaYes || []), out = [];
  for (const f of friendList()) for (const s of (f.shows || [])) {
    if (!yes.has(f.uid + "|" + s.id) || !sameShow(s, d)) continue;
    for (const m of items(s, "photos")) if ((m.people || []).some(p => p.uid === ME.uid)) out.push({ it: m, show: s, kind: "photos", owner: f.uid });
  }
  return out;
}
// Yes: the tagger is told it's confirmed, and (if the show is already in your log) your copy is tagged back to them.
// Not me: the tag comes off their show, so it shows on neither page.
async function answerTag(key, yes){
  const field = yes ? "tagYes" : "tagNo", [owner, id] = key.split("|");
  const theirs = ((FR[owner] || {}).shows || []).find(x => x.id === id), mine = theirs && showsOn(S.shows, theirs.date).find(x => sameShow(x, theirs));
  PROFILE[field] = [...new Set([...(PROFILE[field] || []), key])];
  rerenderSoft(); updateAcctBadge(); updateCrewBadge();
  try {
    await updateDoc(doc(fdb, "users", ME.uid), { [field]: arrayUnion(key) });
    if (yes && mine) await tagOne(mine.id, owner, true);
    callAccount("tagAnswer", { owner, id, yes }).catch(() => {});
    toast(yes ? (mine ? "Confirmed. It shows you went together on both pages." : "Confirmed. Add it to your log below if you want.") : "Got it. The tag's removed.", 3000);
  } catch (e) { handleWriteErr(e); }
}
function tagInboxBlock(){
  const list = tagInbox(); if (!list.length) return "";
  const asks = list.filter(x => x.stage === "ask").length;
  return `<section class="sect taginbox" id="tagInbox"><h3>Tagged by your crew <span class="lbl">${list.length}</span></h3>
    <div class="ro" style="margin-bottom:8px">${asks ? "Confirm the ones you went to or are going to. Nothing shows up in your stats or on their show as you until you say yes." : "You confirmed these. Add them to your log, or skip."}</div>
    <div class="plist">${list.map(({ f, s, key, stage, kind, media, mine }) => {
    const k = esc(key);
    if (kind === "media") { const m = media;
      return `<div class="tagin ask">${showRow(s, f.uid, `@${f.handle} tagged you in ${m.length} ${m.length > 1 ? "photos/videos" : m[0].type === "video" ? "video" : "photo"}`)}<div class="tagthumbs">${m.slice(0, 4).map(x => `<img src="${esc(src(x.thumb || (x.type === "video" ? "" : x.url || x.id)))}" alt="" onerror="this.remove()">`).join("")}</div>
        <div class="tagact"><button class="btn red" data-mtyes="${k}">Add to my show</button><button class="btn ghost" data-mtno="${k}">Not me</button></div></div>`; }
    return `<div class="tagin${stage === "ask" ? " ask" : ""}">${showRow(s, f.uid, "@" + f.handle + " tagged you" + (mine ? " · already in your log" : ""))}<div class="tagact">${stage === "ask"
      ? `<button class="btn red" data-tagyes="${k}">${isUpcoming(s) ? "I'm going too" : "I was there"}</button><button class="btn ghost" data-tagno="${k}">${isUpcoming(s) ? "Not going" : "Not me"}</button>`
      : `<button class="btn red" data-tagadd="${k}">Add show only</button><button class="btn" data-tagfull="${k}">Add with their details</button><button class="btn ghost" data-tagdis="${k}">Skip</button>`}</div></div>`; }).join("")}</div>
    <div class="ro" style="margin-top:8px"><b>Show only</b> adds the date, bands and venue. Your rating, notes, spend and photos start blank. <b>With their details</b> also copies their rating, notes, spend and photos, which you can edit after.</div></section>`;
}
