/* ---------- "Shows that made me" and worn patches ----------
   Up to three shows and three patches someone puts on their profile. What they picked is theirs alone:
   users/{uid}/private/wear = { pins: [show id], patches: [{ id, t }], at }, t = the tier of a patch you climb.
   Other people never read that. The server writes trimmed copies that follow the owner's settings (functions/privacy.js):
   meta/crewWear for the crew, meta/famWear for Crew Family, and pins/patches on the public card. A pin is only ever drawn from
   a show the viewer can already see, so a missing or hidden one is simply not there. */
const WEAR = { pins: [], patches: [], loaded: false, srv: false, fresh: false, wrote: "", timer: 0 };
const WP = { kind: "", ids: [], q: "", n: 60, all: [] }; // the picker that's open
const WEAR_MAX = 3, WEAR_NONE = { pins: [], patches: [] };
const wearRef = () => doc(fdb, "users", ME.uid, "private", "wear");
// Only what this version knows how to draw, whatever is in the doc.
function wearClean(d){
  const pins = [...new Set((d && Array.isArray(d.pins) ? d.pins : []).filter(x => x && typeof x === "string"))].slice(0, WEAR_MAX), out = new Map();
  for (const p of (d && Array.isArray(d.patches) ? d.patches : [])) { const id = p && p.id; if (typeof id !== "string" || !Object.prototype.hasOwnProperty.call(WEARABLE, id) || out.has(id)) continue;
    const L = LADDERS.find(l => l.id === id); if (!L) out.set(id, { id }); else if (L.tiers[p.t]) out.set(id, { id, t: p.t }); }
  return { pins, patches: [...out.values()].slice(0, WEAR_MAX) };
}
// What one kind of viewer gets of it. see(k): may they see what setting k covers? The server trims the same way (wearCopy).
const wearTrim = (w, see) => ({ pins: w.pins, patches: see("stats") ? w.patches.filter(p => WEARABLE[p.id].every(see)) : [] });
const wearOfFriend = f => { const w = f.preview ? WEAR : f.wear, set = settingsOf(f); return w ? wearTrim(w, k => canSee(set, k, f)) : WEAR_NONE; };
const wearPublic = set => set.publicShows === "public" ? wearTrim(WEAR, k => set[k] === "public") : WEAR_NONE;

/* Your own picks, live. */
function watchWear(){
  Object.assign(WEAR, { pins: [], patches: [], loaded: false, srv: false, fresh: false, wrote: "" }); clearTimeout(WEAR.timer); const uid = ME.uid;
  UNSUBS.push(onSnapshot(wearRef(), { includeMetadataChanges: true }, snap => { if (!ME || ME.uid !== uid) return;
    WEAR.srv = !snap.metadata.fromCache; if (!snap.exists() && !WEAR.srv) return; // offline and never read: we don't know yet
    const was = JSON.stringify([WEAR.loaded, WEAR.pins, WEAR.patches]); Object.assign(WEAR, wearClean(snap.exists() ? snap.data() : null), { loaded: true });
    if (JSON.stringify([true, WEAR.pins, WEAR.patches]) !== was) wearRedraw(); wearCheckSoon(); }, () => {}));
  // The same question as the main listener on your shows, so it costs no extra reads. This one also hears when the server has
  // confirmed the list: worn patches are never changed going by a half-loaded or offline copy.
  UNSUBS.push(onSnapshot(myShows(), { includeMetadataChanges: true }, snap => { WEAR.fresh = !snap.metadata.fromCache; wearCheckSoon(); }, () => { WEAR.fresh = false; }));
}
function wearRedraw(){
  if (!PROFILE || S.open) return;
  if (S.tab === "me") patchRender(renderMe); else if (S.tab === "search" && S.search.profile === ME.uid) patchRender(() => renderPublicProfile(ME.uid));
}
// Where each worn patch stands now: the tier you've reached, and off if it isn't earned any more. "With the crew" counts people
// whose logs load on their own time, so until all of them are here it can only go up.
function wearNow(patches){
  const P = patchStats(), crewHere = REQ.inOk && REQ.outOk && friendList().every(f => f.loaded && f.live), out = [];
  for (const p of patches) { const l = P.ladders.find(x => x.id === p.id), up = p.id !== "crew" || crewHere;
    if (l) { const t = up ? l.tier : Math.max(l.tier, p.t); if (t >= 0) out.push({ id: p.id, t }); } else if (P.single.some(x => x.id === p.id && x.on)) out.push(p); }
  return out;
}
function wearCheckSoon(){ clearTimeout(WEAR.timer); if (WEAR.patches.length) WEAR.timer = setTimeout(wearCheck, 1800); }
async function wearCheck(){
  const ready = () => ME && PROFILE && S.loaded && !S.error && S.shows.length && WEAR.fresh && WEAR.srv && WEAR.patches.length;
  if (!ready() || $("#modalRoot .wearbox")) return;
  const next = JSON.stringify(wearNow(WEAR.patches)); if (next === JSON.stringify(WEAR.patches) || next === WEAR.wrote) return; // never the same change twice, so two phones can't go back and forth
  WEAR.wrote = next;
  try { await runTransaction(fdb, async tx => { const d = await tx.get(wearRef()); if (!d.exists() || !ready()) return; // from what's saved this moment, in case another phone just changed it
    const had = wearClean(d.data()).patches, now = wearNow(had); if (JSON.stringify(had) !== JSON.stringify(now)) tx.update(wearRef(), { patches: now, at: Date.now() }); }); }
  catch (e) { console.warn("worn patches", e.code || e); }
}
// A crew mate's, read once their profile is open. An old server or a refused read: nothing shows, and it's tried again a minute later at most.
function loadWear(f){
  const src = f.family ? "famWear" : "crewWear"; if (f.wearSrc === src && !(f.wearErr && Date.now() - f.wearErr > 6e4)) return;
  try { f.unsubW && f.unsubW(); } catch (_) {} f.wearSrc = src; f.wearErr = 0; f.wear = null;
  f.unsubW = onSnapshot(doc(fdb, "users", f.uid, "meta", src), d => { f.wear = d.exists() ? wearClean(d.data()) : null; rerenderSoft(); }, () => { f.wear = null; f.wearErr = Date.now(); rerenderSoft(); });
}

/* ----- Shows that made me ----- */
const pinnable = s => !!(s && s.date && !s.cancelled && !upOrToday(s)); // a night that's over
const pinsOf = (ids, shows) => ids.map(id => (shows || []).find(s => s.id === id)).filter(pinnable);
// how: { own } opens your show, { uid } a crew mate's, nothing: a plain card.
function madeCard(s, i, how){
  const ci = coverInfo(s), p = parse(s.date), r = Number(s.rating) || 0, tag = how.own || how.uid ? "button" : "div", go = how.own ? ` data-open="${esc(s.id)}"` : how.uid ? ` data-fopen="${esc(how.uid)}|${esc(s.id)}"` : "";
  const date = `<span class="madeno"><span class="mo">${MONTHS[(p.m || 1) - 1]}</span><span class="dd num">${p.d}</span></span>`;
  return `<${tag} class="madec"${go}>${ci.u && !ci.logo ? `<img class="madebg" src="${esc(ci.u)}" alt="" aria-hidden="true" loading="lazy" onerror="this.remove()">` : ""}
    <span class="madep${ci.logo ? " lgc" + picCls(ci) : ""}">${date}${ci.u ? `<img src="${esc(ci.u)}" alt="" loading="lazy" onerror="this.remove()">` : ""}</span>
    <span class="madet"><b>${esc(headline(s) || "Show")}</b><span class="ro">${esc(s.venue || "Venue unknown")}</span><span class="ro">${esc(dateRange(s))}</span>${r ? `<span class="skulls" aria-label="${fmtRating(r)} of 5">${[1, 2, 3, 4, 5].map(n => SKULLV(r, n)).join("")}</span>` : ""}</span>
    ${how.many ? `<span class="madern" aria-hidden="true">${roman(i + 1)}</span>` : ""}</${tag}>`;
}
function madeBlock(ids, shows, how){
  const list = pinsOf(ids, shows); if (!list.length) return "";
  return `<section class="sect made"><h3>${list.length > 1 ? "Shows that made me" : "The show that made me"}${how.own ? `<button class="btn wbtn" data-pinpick>Change</button>` : ""}</h3><div class="madel">${list.map((s, i) => madeCard(s, i, { ...how, many: list.length > 1 })).join("")}</div></section>`;
}
function madeMine(){
  if (!S.loaded || !WEAR.loaded) return "";
  return madeBlock(WEAR.pins, S.shows, { own: true }) || `<section class="sect made none"><h3>Shows that made me</h3><div class="ro">Pin up to three shows that made you the fan you are.</div><button class="btn wbtn" data-pinpick>Choose shows</button></section>`;
}

/* ----- Worn patches ----- */
// A patch as it's shown on a profile: never anything from the log itself, like which band.
const ONEOFF = new Map();
function patchInfo(p){
  const L = LADDERS.find(l => l.id === p.id);
  if (L) { const n = L.tiers[p.t][0], one = n === 1; return { icon: L.icon, name: L.tiers[p.t][1], tier: roman(p.t + 1), top: p.t === L.tiers.length - 1,
    says: L.id === "repeat" ? `Saw one band ${n} times` : L.id === "rated5" ? `${n} show${one ? "" : "s"} rated 5 skulls` : `${n.toLocaleString()} ${one ? L.unit.replace(/s\b/, "") : L.unit}` }; }
  if (!ONEOFF.size) for (const x of patchStats().single) ONEOFF.set(x.id, x);
  const x = ONEOFF.get(p.id); return { icon: x.icon, name: x.t, tier: "", says: p.id === "climb" ? "Saw a band open, then later headline" : x.d };
}
const wornRow = list => !(list || []).length ? "" : `<div class="worn" role="group" aria-label="Patches">${list.map(p => { const x = patchInfo(p), what = `${x.name}${x.tier ? " " + x.tier : ""}: ${x.says}`;
  return `<button class="wpat" data-wsays="${esc(what)}" title="${esc(x.says)}" aria-label="${esc(what)}"><span class="wpin${x.top ? " top" : ""}"><i aria-hidden="true">${x.icon}</i><b>${esc(x.name)}</b>${x.tier ? `<em>${x.tier}</em>` : ""}</span></button>`; }).join("")}</div>`;
// On your own profile, when "Profile stats" keeps your crew from seeing them.
const wornNote = () => { const v = MY().stats || "public"; return LV[v] >= LV.crew ? "" : `<div class="ro wornnote">${v === "family" ? "Only you and your Crew Family see these while your profile stats are shared with Crew Family only." : "Only you see these while your profile stats are private."}</div>`; };
// Earned ones that can be worn, as { id, t }.
const wearEarned = () => { const P = patchStats(); return [...P.ladders.filter(l => l.tier >= 0).map(l => ({ id: l.id, t: l.tier })), ...P.single.filter(x => x.on).map(x => ({ id: x.id }))].filter(p => WEARABLE[p.id]); };

/* ----- The two pickers ----- */
function openWearPick(kind){
  if (!S.loaded || !WEAR.loaded) { toast("Still loading. Try again in a second."); return; }
  WP.kind = kind; WP.q = ""; WP.n = 60;
  WP.all = kind === "pins" ? S.shows.filter(pinnable).sort((a, b) => b.date.localeCompare(a.date)) : wearEarned();
  WP.ids = (kind === "pins" ? WEAR.pins : WEAR.patches.map(p => p.id)).filter(id => WP.all.some(x => x.id === id)); WP.was = WP.ids.join(); HOLD.spare = 0; drawWearPick();
}
const pickOpen = () => !!($("#modalRoot .wearbox") && WP.kind), pickChanged = () => WP.ids.join() !== WP.was;
function leavePick(){ if (HOLD.box) return dropAsk(); if (!pickChanged()) return closeWearPick(); askFirst("Your picks aren't saved yet.", closeWearPick, "Keep picking"); }
function closeWearPick(){ dropAsk(true); WP.kind = ""; $("#modalRoot").innerHTML = ""; }
const wearTop = () => `<div class="lbl wpmsg" role="status">${WP.ids.length >= WEAR_MAX ? "That's three. Take one off to pick another." : WP.ids.length ? `${WP.ids.length} of ${WEAR_MAX} picked` : WP.kind === "pins" ? `Your shows · ${WP.all.length}` : "Your patches"}</div>`;
function pinRows(){
  const q = WP.q.trim().toLowerCase().split(/\s+/).filter(Boolean), list = q.length ? WP.all.filter(s => { const t = [headline(s), ...lineup(s), s.venue, s.city, s.tour, fmtDate(s.date)].join(" ").toLowerCase(); return q.every(w => t.includes(w)); }) : WP.all;
  if (!list.length) return `<div class="ro">No show matches. Try a band, a venue or a year.</div>`;
  return list.slice(0, WP.n).map(s => { const r = WP.ids.indexOf(s.id);
    return `<button class="t5row${r >= 0 ? " on" : ""}" data-wtog="${esc(s.id)}" aria-pressed="${r >= 0}"><span class="t5badge">${r >= 0 ? r + 1 : ""}</span><span class="t5t"><b>${esc(headline(s) || "Show")}</b><span class="ro">${esc(t5Line(s))}</span></span></button>`; }).join("")
    + (list.length > WP.n ? `<button class="btn ghost wbtn" data-wmore>Show older ones (${list.length - WP.n} left)</button>` : "");
}
function patchRows(){
  const set = MY();
  return WP.all.map(p => { const x = patchInfo(p), r = WP.ids.indexOf(p.id), hid = ![set.stats, ...WEARABLE[p.id].map(k => set[k])].every(v => LV[v || "public"] >= LV.crew);
    return `<button class="t5row wprow${r >= 0 ? " on" : ""}" data-wtog="${esc(p.id)}" aria-pressed="${r >= 0}"><span class="t5badge">${r >= 0 ? r + 1 : ""}</span><span class="t5t"><b><i aria-hidden="true">${x.icon}</i> ${esc(x.name)}${x.tier ? ` <em>${x.tier}</em>` : ""}</b><span class="ro">${esc(x.says)}${hid ? ". Hidden from your crew by your privacy settings." : ""}</span></span></button>`; }).join("");
}
function drawWearPick(){
  const pins = WP.kind === "pins", empty = !WP.all.length, by = id => WP.all.find(x => x.id === id), had = (pins ? WEAR.pins : WEAR.patches).length;
  const slot = (id, i) => { const s = by(id), n = esc(headline(s) || "Show");
    return `<li class="t5slot on wslot"><span class="t5n">${i + 1}</span><span class="t5t"><b>${n}</b><span class="ro">${esc(t5Line(s))}</span></span><span class="t5mv">${i ? `<button class="t5ic" data-wup="${i}" aria-label="Move ${n} up">▲</button>` : ""}<button class="t5ic" data-wrm="${i}" aria-label="Take ${n} off">✕</button></span></li>`; };
  const title = pins ? "Shows that made me" : "Wear your patches";
  $("#modalRoot").innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${title}"><div class="mbox wearbox"><h3>${title}</h3>
    ${empty ? `<div class="ro">${pins ? "Only nights that are over can go here. Log a show you've been to, then come back and pin it." : "You haven't earned one yet. Log a show you've been to and the first one is yours: First Blood."}</div>`
      : `<div class="ro">${pins ? "Pick up to three. Shown to whoever can see the show." : "Pick up to three to wear next to your name. They level up on their own as you earn more."}</div>
    ${pins && WP.ids.length ? `<ol class="t5slots">${WP.ids.map(slot).join("")}</ol>` : ""}
    ${pins && WP.all.length > 8 ? `<input class="search" id="wpq" type="search" autocomplete="off" placeholder="Band, venue or year" aria-label="Find a show" value="${esc(WP.q)}">` : ""}
    ${wearTop()}<div class="t5rows" id="wrows">${pins ? pinRows() : patchRows()}</div>`}
    ${pins ? "" : `<div class="ro">Patches about miles, spending, where you stood and Crew Family links stay private.</div>`}
    <div class="mbtns"><button class="btn ghost wbtn" data-wcancel>Cancel</button>${empty ? `<button class="btn red wbtn" data-wlog>Log a show</button>` : `<button class="btn red wbtn" data-wsave ${WP.ids.length || had ? "" : "disabled"}>Save</button>`}</div></div></div>`;
}
// Drawn again after a tap, without the list jumping under your finger or the keyboard losing its place.
function redrawWearPick(key){
  const at = () => { const r = $("#wrows"); return r ? r.offsetTop : 0; }, y = $("#modalRoot .mbox").scrollTop, was = at(); drawWearPick();
  const b = $("#modalRoot .mbox"); b.scrollTop = Math.max(0, y + (y > 40 ? at() - was : 0)); const f = key && b.querySelector(key); if (f && !f.disabled) f.focus({ preventScroll: true });
}
async function saveWearPick(){
  const kind = WP.kind, before = WEAR[kind], val = kind === "pins" ? WP.ids.slice(0, WEAR_MAX) : WP.ids.slice(0, WEAR_MAX).map(id => WP.all.find(p => p.id === id));
  closeWearPick(); if (JSON.stringify(val) === JSON.stringify(before)) return;
  WEAR[kind] = val; WEAR.wrote = ""; wearRedraw();
  // Only the list you changed: patches picked on another phone stay when you save your shows here, and the other way round.
  try { await setDoc(wearRef(), { [kind]: val, at: Date.now() }, { merge: true }); toast(!val.length ? "Taken off your profile" : kind === "pins" ? "Your shows are on your profile" : "Your patches are on your profile"); }
  catch (e) { WEAR[kind] = before; wearRedraw(); handleWriteErr(e); }
}
document.addEventListener("click", e => {
  if (e.target.classList && e.target.classList.contains("modal") && e.target.querySelector(".wearbox")) { leavePick(); return; }
  const b = e.target.closest && e.target.closest("[data-pinpick],[data-wearpick],[data-wsays],[data-wtog],[data-wup],[data-wrm],[data-wmore],[data-wcancel],[data-wsave],[data-wlog],[data-privgo],[data-pvback]"); if (!b || !ME) return; const d = b.dataset;
  if ("pinpick" in d) openWearPick("pins"); else if ("wearpick" in d) openWearPick("patches"); else if (d.wsays) toast(d.wsays, 3500);
  else if ("privgo" in d) { S.tab = "settings"; S.setSec = "privacy"; S.setFrom = "preview"; renderTab(); window.scrollTo(0, 0); }
  else if ("pvback" in d) { S.setFrom = ""; openProfile(ME.uid, true); }
  else if (d.wtog) { const i = WP.ids.indexOf(d.wtog); if (i < 0 && WP.ids.length >= WEAR_MAX) { toast("That's three. Take one off first."); return; }
    i >= 0 ? WP.ids.splice(i, 1) : WP.ids.push(d.wtog); redrawWearPick(`[data-wtog="${CSS.escape(d.wtog)}"]`); }
  else if (d.wup) { const i = Number(d.wup); [WP.ids[i - 1], WP.ids[i]] = [WP.ids[i], WP.ids[i - 1]]; redrawWearPick(`[data-wup="${i - 1 || i}"]`); }
  else if (d.wrm) { WP.ids.splice(Number(d.wrm), 1); redrawWearPick(); }
  else if ("wmore" in d) { WP.n += 100; redrawWearPick(); }
  else if ("wcancel" in d) leavePick(); else if ("wsave" in d) saveWearPick(); else if ("wlog" in d) { closeWearPick(); openSheet("__new"); }
});
document.addEventListener("input", e => { if (e.target.id === "wpq") { WP.q = e.target.value; WP.n = 60; const r = $("#wrows"); if (r) r.innerHTML = pinRows(); } });
