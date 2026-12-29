/* ---------- Activity inbox (the bell) ----------
   "Needs you" holds anything waiting on an answer (crew requests, Family invites, tags).
   "Recent" is everything the server logged for you: comments, horns, accepts, tags. */
let ACT = [];
const actMs = x => { const a = x && x.at; return !a ? Date.now() : typeof a.toMillis === "function" ? a.toMillis() : a.seconds ? a.seconds * 1000 : Date.parse(a) || Date.now(); };
const ACTIONABLE = new Set(["request", "familyInvite", "tagged", "photoTag", "plan", "chat", "chatAdd"]); // counted from the live request, tag, plan or chat instead
function needsYou(){
  if (!ME) return { inc: [], fam: [], tags: [] };
  return { inc: REQ.in.filter(r => r.status === "pending"), fam: friendList().filter(f => f.famState === "pending" && f.famBy && f.famBy !== ME.uid), tags: S.loaded ? tagInbox() : [] };
}
function bellCount(){
  const n = needsYou(); return n.inc.length + n.fam.length + n.tags.filter(x => x.stage === "ask").length + plansWaiting().length + chatsWaiting().length + ACT.filter(a => !a.read && !ACTIONABLE.has(a.type)).length;
}
function updateBell(){
  const b = $("#bellBtn"); if (!b || b.hidden) return; const n = bellCount();
  b.querySelector(".bslot").innerHTML = n ? `<span class="badge-n">${n > 99 ? "99+" : n}</span>` : "";
  b.setAttribute("aria-label", n ? `Activity, ${n} new` : "Activity");
}
function agoText(ms){
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return "just now"; if (m < 60) return m + "m"; const h = Math.round(m / 60); if (h < 24) return h + "h";
  const d = Math.round(h / 24); if (d < 7) return d + "d"; const dt = new Date(ms); return MONTHS[dt.getMonth()] + " " + dt.getDate();
}
function actLine(a){
  const who = a.anon ? `<b>Someone who was there</b>` : `<b>${esc(FR[a.from] ? crewLabel(FR[a.from]) : "@" + (a.fromHandle || "someone"))}</b>`, sh = a.show ? ` <span class="ro">${esc((a.show.lineup || [])[0] || a.show.headline || "a show")}${a.show.date ? " · " + esc(fmtDate(a.show.date)) : ""}</span>` : "";
  switch (a.type) {
    case "request": return ["👋", `${who} wants you in their crew`];
    case "requestReminder": return ["⏳", `${who} is still waiting on your crew request`];
    case "accepted": return ["🤝", `${who} accepted your crew request`];
    case "familyInvite": return ["🔗", `${who} wants to link logs with you (Crew Family)`];
    case "familyApproved": return ["🔗", `${who} linked logs with you`];
    case "tagged": return ["🏷️", `${who} tagged you on${sh}`];
    case "taggedMany": return ["🏷️", `${who} tagged you on ${a.n} shows from their log. Tap to check them`];
    case "photoTag": return ["📸", `${who} tagged you in a photo from${sh}`];
    case "comment": return ["💬", `${who} commented on${sh}<span class="actq">"${esc(a.text || "")}"</span>`];
    case "like": return ["🤘", `${who} threw the horns on${sh}`];
    case "posterOffer": return ["🖼️", `${who} added a tour poster for${sh}. Tap to preview`];
    case "tagConfirmed": return ["✅", `${who} confirmed ${isUpcoming(a.show || {}) ? "they're going" : "they went"} with you to${sh}`];
    case "news": return ["📣", `<b>${esc(a.title || "News from Pit Log")}</b><span class="actq">${esc(a.text || "")}</span>`];
    case "dupShows": return ["🧹", `You have more than one show logged on ${esc(fmtDate(a.date))}. If one's a duplicate, open it and delete it.`];
    case "firstShows": return ["🎟️", `<b>Your log is empty.</b> Add the shows you've been to in a couple of minutes: pick a band, tick the nights. Tap to start`];
    case "tourReady": return ["🚌", `Full tour history for <b>${esc(a.band || "that band")}</b> is ready${a.partners ? `: ${a.partners} bands they've toured with` : ""}. Tap to see it`];
    case "admin": return ["🛠️", `Admin: ${esc(a.text || "something needs a look")}`];
    case "plan": return ["🙋", `${who} asked who's in for${sh}`];
    case "reply": return ["💬", `${who} replied on ${a.owner === a.from ? "their show" : a.ownerHandle ? `${esc(handleLabel(a.ownerHandle))}'s show` : "a show"}${sh}<span class="actq">"${esc(a.text || "")}"</span>`];
    case "extra": return ["🎟️", `${who} has ${extraText(a.n || 1)} for${sh}${a.text ? `<span class="actq">"${esc(a.text)}"</span>` : ""}`];
    case "extraAsk": return ["🎟️", `${who} wants your extra ticket for${sh}. Tap to answer`];
    case "extraYours": return ["🎟️", `${who}'s extra ticket is yours:${sh}`];
    case "chat": return ["💬", `${who} in your show chat${sh}<span class="actq">"${esc(a.text || "")}"</span>`];
    case "chatAdd": return ["💬", `${who} added you to the show chat for${sh}`];
    case "afterShow": return ["🤘", `<b>How was it?</b> ${a.rate && a.photos ? "Rate it and add your photos" : a.rate ? "Rate it" : "Add your photos"}:${sh}`];
    case "cancelled": return ["🚫", `<b>${offWord(a)}:</b>${sh}${a.to ? `. Now ${esc(fmtDate(a.to))}. Tap to update your log` : ". Check with where you bought tickets"}`];
    case "backOn": return ["✅", `<b>Back on:</b>${sh}`];
    case "cancelSaid": return ["🚫", `${who} says this one's cancelled:${sh}. Check with the venue`];
    case "planAnswer": return ["🙋", `${who} ${a.answer === "going" ? "is in for" : a.answer === "maybe" ? "is a maybe for" : "can't make"}${sh}`];
    default: return ["•", `${who}${sh}`];
  }
}
// Small reminders at the top of Activity: phone notifications (if this phone doesn't have them on) and
// adding Pit Log to the home screen (phones only, when it isn't opened that way already).
let INSTALL_EVT = null;
const tipRerender = () => { if (S.tab === "inbox") renderInbox(); else redrawHome(); };
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); INSTALL_EVT = e; tipRerender(); });
window.addEventListener("appinstalled", () => { INSTALL_EVT = null; tipHide("install"); });
// Phone that hasn't opened Pit Log from its home screen. In-app browsers (Instagram, Facebook…) can't install,
// so they're told to open the page in Chrome or Safari first.
const PHONE_UA = (ua => ({ ios: /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), android: /Android/i.test(ua), inApp: /; wv\)|FBAN|FBAV|Instagram|Line\/|GSA\//.test(ua) }))(navigator.userAgent);
const canInstallHere = () => (PHONE_UA.ios || PHONE_UA.android) && !STANDALONE;
function installHow(){
  if (PHONE_UA.inApp) return `<span class="ro">You're in another app's browser, which can't add apps. Tap <b>⋮</b> or <b>…</b> and choose <b>Open in ${PHONE_UA.ios ? "Safari" : "Chrome"}</b>, then add Pit Log from there.</span>`;
  if (INSTALL_EVT) return `<button class="btn red sm" data-install>Add to home screen</button>`;
  return PHONE_UA.ios ? `<span class="ro">In <b>Safari</b>, tap <b>Share</b> (the square with the arrow), then <b>Add to Home Screen</b>.${pushSupported() ? "" : " On iPhone, notifications only work once Pit Log is added this way."}</span>`
    : `<span class="ro">In <b>Chrome</b>, tap <b>⋮</b> (top right), then <b>Add to Home screen</b> or <b>Install app</b>.</span>`;
}
function installCard(id){
  return `<div class="tipcard"${id ? ` id="${id}"` : ""}><span class="tipic" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="2.5" width="11" height="19" rx="2.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M10.5 18.5h3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></span><div class="tipt"><b>Put Pit Log on your home screen</b><span class="ro">It opens full screen like an app, loads faster, and updates itself.</span>${installHow()}
      <div class="tipbtns"><button class="linkbtn" data-tipx="install">Not now</button></div></div></div>`;
}
const tipHidden = k => { try { return Number(localStorage.getItem("pitlog.tip." + k) || 0) > Date.now(); } catch (_) { return false; } };
function tipHide(k){ try { localStorage.setItem("pitlog.tip." + k, String(Date.now() + 14 * 864e5)); } catch (_) {} if (k === "install") S.showInstall = false; tipRerender(); }
function alertTips(){
  const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), android = /Android/i.test(ua), installed = STANDALONE;
  const out = [];
  if (pushSupported() && !pushOnHere() && !tipHidden("push"))
    out.push(`<div class="tipcard"><span class="tipic" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.6 2.2H4.4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></span><div class="tipt"><b>Get alerts on your phone</b><span class="ro">Crew requests, tags, comments and show day reminders, even when Pit Log is closed. You pick which ones in Settings.</span>
      <div class="tipbtns"><button class="btn red sm" data-pushon>Turn on notifications</button><button class="linkbtn" data-tipx="push">Not now</button></div></div></div>`);
  if ((ios || android) && !installed && !tipHidden("install")) out.push(installCard());
  return out.length ? `<div class="tips">${out.join("")}</div>` : "";
}
function renderInbox(){
  const { inc, fam, tags } = needsYou();
  let html = `<div class="crew inbox"><h2 class="seth">Activity</h2>${alertTips()}`;
  if (inc.length) html += `<section class="sect"><h3>Crew requests <span class="lbl">${inc.length}</span></h3><div class="plist">${inc.map(r => { const q = person(r.from, r.fromName, r.fromHandle, r.fromPhoto); return `
      <div class="prow">${avatar(q.photo, q.name)}<div class="pt"><div class="nm">${esc(q.name || q.handle)}</div><div class="hd">@${esc(q.handle)}</div></div>
      <span class="two"><button class="btn red" data-accept="${esc(r.id)}">Accept</button><button class="btn ghost" data-decline="${esc(r.id)}">Decline</button></span></div>`; }).join("")}</div></section>`;
  if (fam.length) html += `<section class="sect"><h3>Family invites <span class="lbl">${fam.length}</span></h3><div class="plist">${fam.map(f => `
      <div class="prow">${avatar(f.photo, f.name)}<div class="pt"><div class="nm">${esc(f.name || f.handle)}</div><div class="hd">@${esc(f.handle)} wants to link logs</div></div>
      <span class="two"><button class="btn red" data-famok="${esc(f.uid)}">Approve</button><button class="btn ghost" data-famno="${esc(f.uid)}">Not now</button></span></div>`).join("")}</div></section>`;
  if (tags.length) html += tagInboxBlock();
  html += chatsBlock() + plansInbox() + dupInbox();
  const list = ACT.slice(0, 40);
  html += `<section class="sect"><h3>Recent</h3>${list.length ? `<div class="actlist">${list.map(a => { const [ic, txt] = actLine(a); return `<button class="actrow${a.read ? "" : " unread"}" data-actgo="${esc(a.id)}"><span class="actic" aria-hidden="true">${ic}</span><span class="actt">${txt}</span><span class="actago">${agoText(actMs(a))}</span></button>`; }).join("")}</div>`
    : `<div class="empty"><h3>All quiet</h3><div>Comments, 🤘s, tags and crew requests show up here.</div></div>`}</section></div>`;
  $("#view").innerHTML = html;
  clearTimeout(renderInbox.t); renderInbox.t = setTimeout(markActRead, 1500);
}
async function markActRead(){
  if (S.tab !== "inbox" || !ME) return; const un = ACT.filter(a => !a.read); if (!un.length) return;
  un.forEach(a => a.read = true); updateBell();
  try { const b = writeBatch(fdb); un.slice(0, 400).forEach(a => b.update(doc(fdb, "users", ME.uid, "activity", a.id), { read: true })); await b.commit(); } catch (e) { console.warn("activity read", e); }
}
function actGo(id){
  const a = ACT.find(x => x.id === id); if (!a) return;
  if (["plan", "planAnswer"].includes(a.type)) { S.tab = "inbox"; renderTab(); setTimeout(() => $(".sect.plans")?.scrollIntoView({ block: "start" }), 50); return; }
  if (["request", "familyInvite", "requestReminder"].includes(a.type)) { S.tab = "crew"; S.crewSel = null; renderTab(); return; }
  if (a.type === "news") { if (a.link) { if (a.link.startsWith("./")) location.href = a.link; else window.open(a.link, "_blank", "noopener"); } return; }
  if (a.type === "dupShows") { const s = S.shows.find(x => x.date === a.date); if (s) openSheet(s.id); else toast("Already sorted. Thanks!"); return; }
  if (a.type === "taggedMany") { goTo("./?go=tags"); return; }
  if (a.type === "tourReady") { openBand(a.band); return; }
  if (a.type === "firstShows") { startBackfill(); return; }
  if (a.type === "admin") { if (a.tab) { ADM.tab = a.tab; ADM.data = null; } S.tab = "admin"; renderTab(); window.scrollTo(0, 0); return; }
  if (["accepted", "familyApproved"].includes(a.type)) { S.tab = "crew"; S.crewSel = FR[a.from] ? a.from : null; renderTab(); window.scrollTo(0, 0); return; }
  if (a.chat) { if (CHATS.some(c => c.id === a.chat)) goChat(a.chat); else toast("That chat has cleared, or you left it"); return; }
  const sid = a.show && a.show.id; if (!sid) return;
  if (a.type === "reply" && /^top5-\d{4}$/.test(sid)) { openTop5View(a.owner === ME.uid || !FR[a.owner] ? null : a.owner, sid.slice(5)); return; }
  if (/^top5-\d{4}$/.test(sid)) { openTop5View(null, sid.slice(5)); return; }
  if (a.type === "posterOffer") { openPosterOffer(sid); return; }
  if (a.owner === ME.uid || ["comment", "like"].includes(a.type)) { if (S.shows.some(x => x.id === sid)) openSheet(sid); else toast("That show was deleted"); return; }
  if (FR[a.owner || a.from]) openFriendSheet(a.owner || a.from, sid); else toast("That show isn't available anymore");
}
function watchActivity(){
  UNSUBS.push(onSnapshot(query(collection(fdb, "users", ME.uid, "activity"), orderBy("at", "desc"), limit(40)), snap => {
    ACT = snap.docs.map(d => ({ id: d.id, ...d.data() })); updateBell();
    if (S.tab === "inbox" && !S.open && !LB && !$("#modalRoot").innerHTML) renderInbox();
  }, err => console.warn("activity", err)));
}
// Accept a tag. "Show only" copies the date, bands and venue and leaves your own night blank.
// "Everything" also brings over their rating, notes, spend, poster and photos.
const PERSONAL = ["rating", "pit", "spot", "best", "highlight", "setlist", "notes", "ticket", "ticketQty", "ticketTotal", "merchSpend", "miles"];
async function copyMedia(m, showId, kind, owner){
  // Videos stay where they are (copying 100 MB on a phone isn't worth it); point at theirs.
  if (m.type === "video") return { url: m.url, path: "", type: "video", bands: m.bands || [], sharedFrom: owner, ...(m.thumb ? { thumb: m.thumb } : {}), ...(m.dur ? { dur: m.dur } : {}) };
  try {
    const r = await fetch(m.url); if (!r.ok) throw new Error(r.status);
    const put = await putImage(await r.blob(), showId, kind);
    return { url: put.url, path: put.path, type: m.type || "image", bands: m.bands || [] };
  } catch (_) {
    // Couldn't copy the file (offline or blocked): point at theirs instead. path "" means we never delete it.
    return { url: m.url, path: "", type: m.type || "image", bands: m.bands || [], sharedFrom: owner };
  }
}
let COPYING = false; // one show with its photos at a time
async function addTaggedShow(uid, id, full){
  const f = FR[uid]; const s = f && (f.shows || []).find(x => x.id === id); if (!s || COPYING) return;
  if (sameAny(s, S.shows)) { toast("That show is already in your log"); return; }
  // Tags are one-to-one: your copy is tagged back to the person who tagged you, nobody else on their show.
  const tagged = [{ name: firstName(f), uid }];
  const names = tagged.map(t => t.name);
  const body = { wentWith: names, tagged, taggedUids: tagged.map(t => t.uid), rating: 0, pit: 0, spot: "", best: "", highlight: "", setlist: "", notes: "",
    ticket: null, ticketQty: null, ticketTotal: null, merchSpend: null, miles: null, poster: null, photos: [], merch: [],
    copiedFrom: { uid, id, full: !!full } };
  for (const k of SHARED) body[k] = s[k] ?? (k === "lineup" ? [] : k === "unsure" || k === "coHead" ? false : "");
  Object.assign(body, festOf(s)); // a festival stays one, and you're asked who you saw
  const newId = rid();
  COPYING = true;
  try {
    if (full) {
      for (const k of PERSONAL) if (s[k] != null) body[k] = s[k];
      const media = [...items(s, "photos").map(m => ["photos", m]), ...items(s, "merch").map(m => ["merch", m])];
      if (s.poster) media.unshift(["poster", { url: pid(s.poster), type: "image" }]);
      let n = 0;
      for (const [kind, m] of media) {
        toast(`Copying photos ${++n} of ${media.length}…`, 60000);
        const c = await copyMedia(m, newId, kind, uid);
        if (kind === "poster") body.poster = { url: c.url, path: c.path, ...(c.sharedFrom ? { sharedFrom: c.sharedFrom } : {}) };
        else body[kind].push(c);
      }
    }
    body.addedAt = Date.now(); await setDoc(myShow(newId), body);
    toast(`Added ${headline(s) || "the show"} to your log${full ? " with their details" : ""}${isFest(s) && !isUpcoming(s) ? ". Open it to tick who you saw" : ""}`, 3500);
  } catch (e) { handleWriteErr(e); }
  COPYING = false;
}
async function dismissTag(key){
  PROFILE.tagSeen = [...new Set([...(PROFILE.tagSeen || []), key])];
  rerenderSoft();
  try { await updateDoc(doc(fdb, "users", ME.uid), { tagSeen: arrayUnion(key) }); } catch (e) { handleWriteErr(e); }
}

// Current name/handle for someone in a pending request (the request stores what they were at the time).
const PEOPLE = {};
function person(uid, name, handle, photo){
  const p = PEOPLE[uid];
  if (!p) { const q = PEOPLE[uid] = { name, handle, photo, loading: true }, done = x => { Object.assign(q, x, { loading: false }); rerenderSoft(); if (S.open && !S.editing && $("#sheetRoot .svp")) renderShowView(); };
    q.ready = getDoc(doc(fdb, "profiles", uid)).then(d => { const x = d.exists() ? d.data() : null; done(x ? { name: x.handle ? x.name || "" : x.name || name, handle: x.handle || handle, photo: x.photoURL || photo } : {}); }).catch(() => done({})); }
  return PEOPLE[uid];
}

/* ---------- Crew tab ---------- */
const avatar = (p, name, cls) => p ? `<img class="av ${cls||""}" src="${esc(p)}" alt="" referrerpolicy="no-referrer">` : `<span class="av ${cls||""}">${esc((name||"?").trim().charAt(0).toUpperCase())}</span>`;

function renderCrew(){
  navScreen();
  const split = isDesk() && S.crewSel && FR[S.crewSel];
  if (S.crewSel && FR[S.crewSel] && !split) return renderFriend(FR[S.crewSel]);
  if (!split) S.crewSel = null;
  const inc = REQ.in.filter(r => r.status === "pending"), out = REQ.out.filter(r => r.status === "pending");
  const fl = friendList();
  let html = `<div class="crew">
    <section class="me-slim">${avatar(PROFILE.photoURL, PROFILE.name)}<div class="pt"><div class="nm">${esc(PROFILE.name || "You")}</div><button type="button" class="hd linkbtn" data-copyhandle aria-label="Copy your username">@${esc(PROFILE.handle)}</button></div>
      <span class="two"><button class="btn ghost sm" data-myprofile2>Profile</button><button class="btn red sm" data-crewadd>+ Add</button></span></section>
    <div id="pymk" data-async>${pymkBlock()}</div>`;
  if (inc.length) html += `<section class="sect"><h3>Requests <span class="lbl">${inc.length}</span></h3><div class="plist">${inc.map(r => { const q = person(r.from, r.fromName, r.fromHandle, r.fromPhoto); return `
      <div class="prow">${avatar(q.photo, q.name)}<div class="pt"><div class="nm">${esc(q.name || q.handle)}</div><div class="hd">@${esc(q.handle)}</div></div>
      <span class="two"><button class="btn red" data-accept="${esc(r.id)}">Accept</button><button class="btn ghost" data-decline="${esc(r.id)}">Decline</button></span></div>`; }).join("")}</div></section>`;
  const famInc = fl.filter(f => f.famState === "pending" && f.famBy && f.famBy !== ME.uid);
  if (famInc.length) html += `<section class="sect"><h3>Family invites <span class="lbl">${famInc.length}</span></h3><div class="plist">${famInc.map(f => `
      <div class="prow">${avatar(f.photo, f.name)}<div class="pt"><div class="nm">${esc(f.name || f.handle)}</div><div class="hd">@${esc(f.handle)} wants to link logs</div>
      <div class="ro">Every show either of you adds lands in both logs.</div></div>
      <span class="two"><button class="btn red" data-famok="${esc(f.uid)}">Approve</button><button class="btn ghost" data-famno="${esc(f.uid)}">Not now</button></span></div>`).join("")}</div></section>`;
  const tq = ME && S.loaded ? tagInbox().length : 0;
  if (tq) html += `<button class="fambanner" data-tagsgo><b>${tq} tag${tq > 1 ? "s" : ""} from your crew.</b> Review ${tq > 1 ? "them" : "it"} in your activity ›</button>`;
  html += pastTagSuggestBlock();
  html += `<section class="sect"><h3 class="crewhd">The crew <span class="lbl">${fl.length}</span>${crewHowTip()}</h3>`;
  if (!fl.length) html += `<div class="empty"><h3>No crew yet</h3><div>Tap + Add to send a friend a request or invite them by text. Once they accept, you can see each other's shows and the ones you hit together.</div></div>`;
  else html += (fl.length > CREW_TOOLS_AT ? crewTools() : "") + `<div class="plist" id="crewlist">${crewRows(fl)}</div>`;
  html += `</section>`;
  if (out.length) html += `<details class="spoil sentfold"><summary><span class="fst"><b>${out.length} request${out.length > 1 ? "s" : ""} sent</b><span class="ro">Waiting for them to accept</span></span><span class="chev" aria-hidden="true">›</span></summary><div class="plist">${out.map(r => { const q = person(r.to, r.toName, r.toHandle, r.toPhoto); return `
      <div class="prow">${avatar(q.photo, q.name)}<div class="pt"><div class="nm">${esc(q.name || q.handle)}</div><div class="hd">@${esc(q.handle)} · waiting</div></div>
      <button class="btn ghost" data-decline="${esc(r.id)}">Cancel</button></div>`; }).join("")}</div></details>`;
  // Wide screens: the crew list stays on the left and the person you picked opens on the right.
  if (split) { $("#view").innerHTML = `<div class="crewsplit"><div class="cslist">${html}</div></div><div id="crewProf" class="csprof"></div></div>`;
    $("#view").querySelector(`.cslist [data-friend="${CSS.escape(S.crewSel)}"]`)?.classList.add("sel"); renderFriend(FR[S.crewSel]); return; }
  $("#view").innerHTML = html + `</div>`;
}
/* Crew list: search + sort once it's long; family pinned first. */
const CREW_TOOLS_AT = 8;
const crewTogether = f => nightsBoth(f).past.length;
function crewLast(f){ return (f.shows || []).reduce((m, s) => Math.max(m, Number(s.addedAt) || 0, s.date && !isUpcoming(s) ? Date.parse(s.date) || 0 : 0), 0); }
function crewTools(){
  const v = S.crewSort || "together";
  return `<div class="crewtools"><input class="search" id="crewQ" type="search" placeholder="Search your crew" value="${esc(S.crewQ || "")}" autocapitalize="none" spellcheck="false" aria-label="Search your crew">
    <div class="seg" role="group" aria-label="Sort crew">${[["together", "Together"], ["az", "A–Z"], ["recent", "Recent"]].map(([k, l]) => `<button type="button" data-crewsort="${k}" aria-pressed="${v === k}">${l}</button>`).join("")}</div></div>`;
}
function crewRows(fl){
  const q = (S.crewQ || "").trim().toLowerCase().replace(/^@/, ""), sort = fl.length > CREW_TOOLS_AT ? (S.crewSort || "together") : "together";
  let list = fl.filter(f => !q || (f.name || "").toLowerCase().includes(q) || (f.handle || "").toLowerCase().includes(q)).map(f => ({ f, tog: crewTogether(f) }));
  const by = { together: (a, b) => b.tog - a.tog, az: (a, b) => (a.f.name || a.f.handle).localeCompare(b.f.name || b.f.handle), recent: (a, b) => crewLast(b.f) - crewLast(a.f) }[sort];
  list.sort((a, b) => (b.f.family ? 1 : 0) - (a.f.family ? 1 : 0) || by(a, b) || (a.f.name || "").localeCompare(b.f.name || ""));
  if (!list.length) return `<div class="ro" style="padding:10px 2px">No one in your crew matches "${esc(S.crewQ)}".</div>`;
  return list.map(({ f, tog }) => {
      return `<button class="prow tap" data-friend="${esc(f.uid)}">${avatar(f.photo, f.name)}<div class="pt"><div class="nm">${esc(f.name || f.handle)}</div><div class="hd">@${esc(f.handle)}${f.family ? ` <span class="chip fam">Family</span>` : f.famState === "pending" ? ` <span class="chip unsure">Family pending</span>` : ""}</div>
        <div class="ro">${f.err ? esc(f.err) : !f.loaded || !f.live ? "Loading…" : f.statsHidden ? (tog ? `${tog} together` : "Keeps their stats private") : f.family ? (n => `${n} show${n === 1 ? "" : "s"} · logs linked`)(f.shows.filter(countsAsShow).length) : (n => !n ? (f.shows.some(toCome) ? `${f.shows.filter(toCome).length} coming up` : "No shows logged yet") : `${n} show${n > 1 ? "s" : ""}${tog ? ` · ${tog} together` : ""}`)(f.shows.filter(countsAsShow).length)}</div></div><span class="ct">${tog || ""}</span></button>`; }).join("");
}
function crewHowTip(){
  return `<span class="iwrap"><button type="button" class="ibtn" data-itip aria-expanded="false" aria-label="How the crew works">i</button><span class="ipop" role="tooltip">
    <b>Crew</b>: friends who can see each other's shows (read-only). Turn on Crew on Shows, Calendar or Stats to mix their shows into your view.<br><br>
    <b>Tagging</b>: in a show's "Went with", tap a friend to tag them. They can add just the show, or the show with your rating, notes, spend and photos. Names you logged before a friend joined can be linked from their profile.<br><br>
    <b>Crew Family</b>: links two logs, so any show either of you adds shows up in both. Ratings, notes, photos and spend stay your own. Both people approve, and either can leave. Then shows you never answered go out of your log, and the ones you kept stay.</span></span>`;
}
function openCrewAdd(){
  const root = $("#modalRoot"), close = () => { root.innerHTML = ""; root.onclick = root.onsubmit = null; };
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Add to your crew"><div class="mbox">
    <h3>Add to your crew</h3>
    <form class="addrow" id="crewAddForm" autocomplete="off"><input class="search" id="crewAddHandle" placeholder="@username" value="${esc(S.crewAdd || "")}" autocapitalize="none" spellcheck="false" aria-label="Friend's username"><button class="btn red" type="submit">Send</button></form>
    <div class="ro" style="margin:12px 0 6px">Not on Pit Log yet? Text them an invite. When they sign up from your link, their crew request comes to you automatically.</div>
    <button type="button" class="btn" data-cainv style="width:100%">Invite by text</button>
    <div class="ro" style="margin-top:12px">Your username is <b>@${esc(PROFILE.handle)}</b> <button type="button" class="linkbtn" data-cacopy>Copy</button></div>
    <div class="mbtns"><button type="button" class="btn ghost" data-cax>Done</button></div></div></div>`;
  setTimeout(() => $("#crewAddHandle") && $("#crewAddHandle").focus(), 50);
  root.onsubmit = async e => { if (e.target.id !== "crewAddForm") return; e.preventDefault(); const v = $("#crewAddHandle").value; S.crewAdd = v; await sendRequest(v); if (!e.target.isConnected) return;
    if (v.trim() && !S.crewAdd) close(); else $("#crewAddHandle").focus(); }; // not sent: stays open so it can be fixed
  root.onclick = e => { const b = e.target.closest("button"); if (!b) return;
    if (b.hasAttribute("data-cax")) close();
    else if (b.hasAttribute("data-cainv")) { root.onsubmit = null; openInvite(); }
    else if (b.hasAttribute("data-cacopy")) { const h = "@" + PROFILE.handle; (navigator.clipboard ? navigator.clipboard.writeText(h) : Promise.reject()).then(() => toast("Copied " + h), () => toast("Your username is " + h, 4000)); } };
}

/* ---------- People you may know (server picks; cached 12 h there, once per visit here) ---------- */
const PYMK = { list: null, loading: false };
function pymkList(){ const skip = new Set((PROFILE && PROFILE.pymkSkip) || []), out = new Set(REQ.out.map(r => r.to)), inn = new Set(REQ.in.map(r => r.from));
  return (PYMK.list || []).filter(p => !skip.has(p.uid) && !FR[p.uid] && !out.has(p.uid) && !inn.has(p.uid) && !myBlocks().includes(p.uid)); }
const pymkWhy = p => p.mutual ? `${p.mutual} mutual crew${p.mutualNames && p.mutualNames.length ? ": " + p.mutualNames.join(", ") : ""}` : p.shows && p.shows[0] ? `Also at ${p.shows[0].band || p.shows[0].venue} · ${shortDate(p.shows[0].date)}${p.shows.length > 1 ? ` (+${p.shows.length - 1} more)` : ""}` : "";
function pymkBlock(){
  if (PYMK.list === null) { if (!PYMK.loading) { PYMK.loading = true; callAccount("suggestPeople").then(j => { PYMK.list = j.list || []; }).catch(() => { PYMK.list = []; }).finally(() => { PYMK.loading = false; const b = $("#pymk"); if (b) b.innerHTML = pymkBlock(); redrawHome(); }); } return ""; }
  const list = pymkList().slice(0, 6); if (!list.length) return "";
  return `<section class="sect pymk"><h3>People you may know</h3><div class="plist">${list.map(p => {
    const why = pymkWhy(p);
    return `<div class="prow">${avatar(p.photo, p.name || p.handle)}<div class="pt"><div class="nm">${esc(p.name || p.handle)}</div><div class="hd">@${esc(p.handle)}</div>${why ? `<div class="ro">${esc(why)}</div>` : ""}</div>
      <button class="btn red sm" data-pymkadd="${esc(p.handle)}">Add</button><button class="btn ghost sm" data-pymkx="${esc(p.uid)}" aria-label="Hide ${esc(p.handle)}">✕</button></div>`; }).join("")}</div></section>`;
}
async function pymkHide(uid){
  PROFILE.pymkSkip = [...new Set([...(PROFILE.pymkSkip || []), uid])]; cacheProfile(); const b = $("#pymk"); if (b) b.innerHTML = pymkBlock();
  try { await updateDoc(doc(fdb, "users", ME.uid), { pymkSkip: arrayUnion(uid) }); } catch (_) {}
}
function familyBlock(f){
  const h = esc(crewLabel(f));
  if (f.family) return `<section class="famcard on"><div><div class="ft">Crew Family</div><div class="ro">Your logs are linked with ${h}. New shows and changes to date, bands or venue sync both ways.</div>${S.famConfirm ? leaveNote(f.uid) : ""}</div>
    <button class="btn warn" data-famleave="${esc(f.uid)}">${S.famConfirm ? "Tap again to leave" : "Leave Crew Family"}</button></section>`;
  if (f.famState === "pending" && f.famBy === ME.uid) return `<section class="famcard"><div><div class="ft">Family invite sent</div><div class="ro">Waiting for ${h} to approve.</div></div><button class="btn ghost" data-famno="${esc(f.uid)}">Cancel invite</button></section>`;
  if (f.famState === "pending") return `<section class="famcard"><div><div class="ft">${h} invited you to Crew Family</div><div class="ro">Approving links your logs: every show either of you adds lands in both. Your ratings, notes and photos stay yours.</div></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn red" data-famok="${esc(f.uid)}">Approve</button><button class="btn ghost" data-famno="${esc(f.uid)}">Not now</button></div></section>`;
  return `<section class="famcard"><div><div class="ft">Crew Family</div><div class="ro">Link logs with ${h} so shows either of you adds land in both. They'll need to approve.</div></div><button class="btn" data-famprop="${esc(f.uid)}">Invite to Crew Family</button></section>`;
}

/* ---------- Profiles ---------- */
// Top 5 bands (older profiles only have a single favBand) and a favorite venue.
const favList = x => (x ? (Array.isArray(x.favBands) && x.favBands.filter(Boolean).length ? x.favBands : x.favBand ? [x.favBand] : []) : []).filter(Boolean).slice(0, 5);
function profileTop(p, isMe, f){
  return `${p.cover ? `<div class="pcover" style="background-image:url('${esc(src(p.cover))}')" role="img" aria-label="Profile background"></div>` : ""}<div class="prof-top${p.cover ? " hascover" : ""}">${avatar(p.photo, p.name, "xl")}
    <div class="prof-id"><div class="pname">${esc(p.name || p.handle || "")}</div>
      <div class="hd">@${esc(p.handle || "")}${f && f.family ? ` <span class="chip fam">Crew Family</span>` : ""}</div>${wornRow(p.patches)}${isMe && (p.patches || []).length ? wornNote() : ""}
      ${p.bio ? `<p class="pbio">${esc(p.bio)}</p>` : isMe ? `<p class="pbio ro">Add a short bio so your crew knows what you're about.</p>` : ""}
      ${(p.favBands || []).length ? `<div class="pfav"><span class="lbl">${p.favBands.length > 1 ? `Top ${p.favBands.length} bands` : "Favorite band"}</span><ol class="top5">${p.favBands.map((b, i) => `<li><span class="num">${i + 1}</span>${esc(b)}</li>`).join("")}</ol></div>` : ""}
      ${p.favVenue ? `<div class="pfav"><span class="lbl">Favorite venue</span> <b>${esc(p.favVenue)}</b></div>` : ""}
    </div></div>
    ${isMe ? `<div class="prof-act"><button class="btn red" data-editprofile>Edit profile</button>${S.loaded && WEAR.loaded ? `<button class="btn wbtn" data-wearpick>${WEAR.patches.length ? "Change patches" : "Wear patches"}</button>` : ""}<button class="btn" data-viewpublic>View public profile</button><span class="ro">See what the public or your crew sees.</span></div>` : ""}`;
}
function showRow(s, ownerUid, label){
  if (!s) return "";
  const p = parse(s.date), lu = lineup(s), opener = ownerUid ? `data-fopen="${esc(ownerUid)}|${esc(s.id)}"` : `data-open="${esc(s.id)}"`;
  return `<button class="prow tap prow-show" ${opener}><span class="pdate"><b class="num">${p.d}</b>${MONTHS[(p.m||1)-1]} ${p.y}</span>
    <div class="pt"><div class="lbl">${esc(label)}</div><div class="nm" style="font-size:22px">${esc(headline(s) || "Show")}</div>${multiDay(s) ? `<div class="ro">${esc(dateRange(s))}</div>` : ""}<div class="ro">${esc(s.venue || "Venue unknown")}</div></div></button>`;
}
// extra.under: anything that belongs right under the tiles.
function profileBlock(p, isMe, f, extra){
  const shows = p.shows || [], done = shows.filter(countsAsShow).sort((a,b) => (b.date||"").localeCompare(a.date||""));
  const bands = counts(done.flatMap(counted)), venues = counts(done.map(s => s.venue || "")).filter(v => v.name);
  const yrs = done.map(s => parse(s.date).y).filter(Boolean);
  const rated = done.filter(s => Number(s.rating) > 0);
  const avg = rated.length ? (rated.reduce((a,s) => a + Number(s.rating), 0) / rated.length).toFixed(1) : "–";
  // Next includes tonight and a festival that's still on; the rest is over. extra.skip: already shown above.
  const next = shows.filter(s => upOrToday(s) && !s.cancelled).sort((a,b) => a.date.localeCompare(b.date))[0];
  const best = done.filter(s => Number(s.rating) >= 5)[0], skipNext = next && extra.skip && (next === extra.skip || sameShow(next, extra.skip));
  const owner = isMe ? null : p.uid;
  const tile = (l, v) => `<div class="tile"><div class="lbl">${l}</div><div class="v num">${v}</div></div>`;
  if (f && f.live === false) return `<section class="prof">${profileTop(p, isMe, f)}</section>${extra.under || ""}`; // no numbers until we know they're not private
  if (f && f.statsHidden) return `<section class="prof">${profileTop(p, isMe, f)}</section><div class="ro">${esc(crewLabel(f))} keeps their stats private.</div>${extra.under || ""}`;
  return `<section class="prof">${profileTop(p, isMe, f)}</section>
    <div class="tiles">
      ${tile("Shows", done.length)}${tile("Bands seen", bands.length)}${tile("Venues", venues.length)}
      ${isMe ? tile("Crew", friendList().length) + tile("Avg rating", avg) : extra.together === undefined ? "" : tile("Together", extra.together) + tile("Shared bands", extra.shared)}
      ${tile("Going since", yrs.length ? Math.min(...yrs) : "–")}
    </div>${extra.under || ""}
    ${bands.filter(b => b.n > 1).length ? `<section class="sect" style="margin-top:0"><h3>Most seen</h3><div class="tagrow">${bands.filter(b => b.n > 1).slice(0, 8).map(b => `<button class="tagbtn seenband" data-bandp="${esc(b.name)}">${esc(b.name)}&nbsp;<span class="num" style="opacity:.75">×${b.n}</span></button>`).join("")}</div></section>` : ""}
    ${venues[0] ? `<div class="ro">Home venue: <b style="color:var(--bone)">${esc(venues[0].name)}</b> · ${venues[0].n} show${venues[0].n > 1 ? "s" : ""}</div>` : ""}
    <div class="plist">${skipNext ? "" : showRow(next, owner, "Next show")}${showRow(done[0], owner, "Last show")}${best && best !== done[0] ? showRow(best, owner, "Latest 5-skull night") : ""}</div>`;
}

function renderMe(){
  if (!PROFILE) return;
  const tq = S.loaded ? tagInbox().length : 0;
  $("#view").innerHTML = `<div class="crew">${tq ? `<button class="fambanner" data-tagsgo><b>${tq} tag${tq > 1 ? "s" : ""} from your crew.</b> Review ${tq > 1 ? "them" : "it"} in your activity ›</button>` : ""}${profileBlock({ uid: ME.uid, name: PROFILE.name, handle: PROFILE.handle, photo: PROFILE.photoURL, cover: PROFILE.coverURL || "", bio: PROFILE.bio, favBands: favList(PROFILE), favVenue: PROFILE.favVenue || "", patches: WEAR.patches, shows: S.shows }, true, null, { under: madeMine() })}${bucketBlock()}${followBlock()}<button class="setgo" data-settings><span><b>Settings</b><span class="ro">Privacy, notifications, email, display, your data</span></span><span class="chev" aria-hidden="true">›</span></button></div>`;
  drawBucketShows(); drawFollowShows();
}
/* ---------- Bucket list: bands you want to see. New dates for them show up in Just announced and the Sunday recap. ---------- */
const bucketOf = p => (p && Array.isArray(p.bucket) ? p.bucket.filter(Boolean) : []);
/* Bands you follow by hand (from You might like or a band page): tour alerts only, no bucket list. */
const followOf = p => { if (!p || !Array.isArray(p.follow)) return []; const off = new Set(p.followOff || []), bk = new Set(bucketOf(p).map(normBand));
  return p.follow.filter(b => b && !off.has(normBand(b)) && !bk.has(normBand(b))); };
const alertsOn = () => !!(PROFILE && PROFILE.pushOn) || (typeof pushOnHere === "function" && pushOnHere());
// How new tour dates reach their phone: "now", "week" or "off" for each kind of band (functions/tourdates.js has the same defaults).
const DATE_OPTS = [["now", "Right away"], ["week", "Weekly"], ["off", "Off"]];
const dateMode = kind => { const s = (PROFILE && PROFILE.settings) || {}, v = s[{ bucket: "datesBucket", follow: "datesFollow", seen: "datesSeen" }[kind]]; return v || (s.pushAnnounce === "off" ? "off" : kind === "bucket" ? "now" : "week"); };
const emailDatesOn = () => { const s = (PROFILE && PROFILE.settings) || {}; return s.emailDates ? s.emailDates !== "off" : dateMode("bucket") === "now" && s.emailWeekly !== "off"; };
const dateWhere = kind => { const m = alertsOn() ? dateMode(kind) : kind === "bucket" && emailDatesOn() ? "mail" : "off"; return m === "mail" ? "New tour dates near you are emailed to you right away" : m === "now" ? "New tour dates near you go to your phone right away" : m === "week" ? "New tour dates near you come to your phone every Sunday" : "New tour dates near you show in Discover and your Sunday recap"; };
function followBlock(){
  const list = followOf(PROFILE); if (!list.length) return "";
  return `<section class="sect follow"><h3>Following <span class="lbl">${list.length}</span></h3>
    <div class="ro" style="margin:-4px 0 10px">Bands you want to keep an eye on without putting them on your bucket list. ${dateWhere("follow")}.</div>
    ${alertsOn() || typeof pushSupported !== "function" || !pushSupported() ? "" : `<div class="tagrow" style="margin-bottom:10px"><button class="btn sm" data-pushon>Get them on your phone too</button></div>`}
    <div class="fol-list">${list.map(b => `<div class="folrow"><button type="button" class="linkbtn folname" data-bandp="${esc(b)}">${esc(b)}</button>${trackBtns(b, "mini")}</div>`).join("")}</div><div id="folshows" data-async></div></section>`;
}
function bucketBlock(){
  const list = bucketOf(PROFILE);
  const seen = new Set(S.shows.filter(countsAsShow).flatMap(counted).map(normBand)), going = new Set(S.shows.filter(toCome).flatMap(lineup).map(normBand));
  return `<section class="sect bucket"><h3>Bucket list <span class="lbl">${list.length}</span></h3>
    <div class="ro" style="margin:-4px 0 10px">The bands you most want to see: a step up from Following. ${dateWhere("bucket")}, and they go to the top of every list.</div>
    <div class="bkadd acwrap"><input id="bk-in" data-ac="band" autocomplete="off" maxlength="60" placeholder="Ex: Gojira" aria-label="Add a bucket list band"><div class="acbox" hidden></div><button class="btn red" data-bkadd>Add</button></div>
    ${list.length ? `<div class="fol-list bklist">${list.map(b => { const k = normBand(b), st = going.has(k) ? "going" : seen.has(k) ? "seen" : "";
      return `<div class="folrow"><span class="folname"><button type="button" class="linkbtn" data-bandp="${esc(b)}">${esc(b)}</button>${st ? ` <span class="chip ${st === "going" ? "up" : ""}">${st === "going" ? "Got tickets" : "Seen"}</span>` : ""}</span>${trackBtns(b, "mini")}</div>`; }).join("")}</div>`
      : `<div class="ro">Nothing yet. Try the bands you keep missing.</div>`}
    ${list.length ? `<div id="bkshows" data-async></div>` : ""}</section>`;
}
// Every announced date on sale for your bucket list bands, not just this week's (so nothing is missed),
// but only within your Discover area (ZIP + how far you'll travel), the same reach Discover uses.
const BK = { key: "", p: null, list: [] };
// Dates on sale for a list of bands, within your Discover area. One cache per list (bucket list, Following).
async function onSaleFor(bands, C, tag){
  if (HOME_READY.p) await HOME_READY.p.catch(() => {});
  const keys = [...new Set(bands.map(normBand).filter(Boolean))], h = S.home || {}, ck = keys.join(",") + "|" + [h.lat, h.lng, h.state, h.radius].join(",");
  if (!keys.length) return [];
  if (C.key === ck && C.p) return C.p;
  C.key = ck;
  const chunks = []; for (let i = 0; i < keys.length; i += 30) chunks.push(keys.slice(i, i + 30));
  C.p = Promise.all(chunks.map(c => getDocs(query(collection(fdb, "catalog"), where("bandKeys", "array-contains-any", c), limit(500)))
      .then(snap => snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(x => inRadius({ a: x.lat, n: x.lng, y: x.city || "" })).map(catShow))
      .catch(e => { console.warn(tag, e); return []; })))
    .then(lists => { const seen = new Set();
      return lists.flat().filter(sh => sh.date >= todayISO && sh.status !== "cancelled" && !seen.has(sh.id) && seen.add(sh.id))
        .sort((a, b) => a.date.localeCompare(b.date)); });
  return C.p;
}
const bucketOnSale = () => onSaleFor(bucketOf(PROFILE), BK, "bucket");
const FS = { key: "", p: null, list: [] };
const followOnSale = () => onSaleFor(followOf(PROFILE), FS, "following");
const haveShow = sh => showsOn(S.shows, sh.date).some(s => lineup(s).some(b => lineup(sh).some(x => normBand(x) === normBand(b))));
function onSaleRows(list, attr){
  return list.map((sh, i) => { const p = parse(sh.date), sup = support(sh), mine = haveShow(sh);
    return `<div class="bandhit"><button class="prow tap prow-show" ${mine ? "" : `${attr}="${i}"`}><span class="pdate"><b class="num">${p.d}</b>${MONTHS[(p.m||1)-1]} ${p.y}</span>
      <div class="pt"><div class="nm" style="font-size:20px">${esc(headline(sh))}</div>${sup.length ? `<div class="ro">w/ ${esc(sup.join(" · "))}</div>` : ""}<div class="ro">${esc([sh.venue, sh.city].filter(Boolean).join(" — "))}</div></div></button>
      <div class="tagrow who">${mine ? `<span class="chip tog">In your log</span>` : `${ticketLink(sh.url)}<button class="chip catadd" ${attr}="${i}">+ Add to my log</button>`}</div></div>`; }).join("");
}
// Tours you already have a date for (an upcoming show in your log): matched by headliner/co-headliners,
// or by tour name. Every date of such a tour is left out of the bucket list and Just announced lists.
function myTourKeys(){
  const keys = new Set();
  for (const s of S.shows) if (isUpcoming(s) || s.date === todayISO) {
    const lu = lineup(s); if (!lu.length) continue;
    keys.add(tourGroupKey(lu, s.coHead)); keys.add("h:" + normBand(lu[0]));
    if (s.tour && normBand(s.tour).length >= 4) keys.add("t:" + normBand(s.tour));
  }
  return keys;
}
const onMyTour = (keys, lu, co, tour) => keys.has(tourGroupKey(lu, co)) || keys.has("h:" + normBand(lu[0])) || (!!tour && keys.has("t:" + normBand(tour)));
async function drawBucketShows(){
  const box = $("#bkshows"); if (!box) return;
  const K = myTourKeys(), all = await bucketOnSale(); const b2 = $("#bkshows"); if (!b2) return;
  const list = all.filter(sh => !onMyTour(K, lineup(sh), sh.coHead, sh.tour));
  BK.list = list.slice(0, 20);
  b2.innerHTML = `<h4 class="lbl" style="margin:16px 0 6px">On sale now · ${list.length} date${list.length === 1 ? "" : "s"}</h4>` +
    (list.length ? onSaleRows(BK.list, "data-bkcat") + (list.length > 20 ? `<div class="ro">and ${list.length - 20} more</div>` : "")
      : `<div class="ro">No dates on sale near you yet for these bands. You'll see them here (and in your Sunday recap) as soon as they're announced.</div>`);
}
// Following → On sale now: the same tracker as the bucket list, for the bands you follow.
async function drawFollowShows(){
  if (!$("#folshows")) return;
  const K = myTourKeys(), all = await followOnSale(); const box = $("#folshows"); if (!box) return;
  const list = all.filter(sh => !onMyTour(K, lineup(sh), sh.coHead, sh.tour));
  FS.list = list.slice(0, 20);
  box.innerHTML = list.length ? `<h4 class="lbl" style="margin:16px 0 6px">On sale now · ${list.length} date${list.length === 1 ? "" : "s"}</h4>` + onSaleRows(FS.list, "data-folcat") + (list.length > 20 ? `<div class="ro">and ${list.length - 20} more</div>` : "")
    : `<div class="ro" style="margin-top:12px">No dates on sale near you right now for the bands you follow.</div>`;
}
// A band added to the bucket list stops being "followed": the bucket list already covers its alerts.
async function saveBucket(list){
  const fk = new Set(list.map(normBand)), fol = Array.isArray(PROFILE.follow) ? PROFILE.follow : [], nf = fol.filter(b => !fk.has(normBand(b))), patch = { bucket: list };
  if (nf.length !== fol.length) patch.follow = nf;
  const p = saveLists(patch); if (S.tab === "me") renderMe();
  try { await p; } catch (e) { console.warn(e); toast("Couldn't save your bucket list. Check your connection."); }
}
function addBucket(){
  const inp = $("#bk-in"); if (!inp) return;
  const name = inp.value.trim().slice(0, 60); if (!name) return;
  const list = bucketOf(PROFILE);
  if (list.some(b => normBand(b) === normBand(name))) { toast("Already on your bucket list"); inp.value = ""; return; }
  if (list.length >= 50) { toast("Bucket list is full (50 bands)"); return; }
  saveBucket([...list, name]).then(() => { const i = $("#bk-in"); if (i) i.focus(); });
}
document.addEventListener("click", e => {
  const a = e.target.closest && e.target.closest("[data-bkadd]"); if (a) { addBucket(); return; }
  const c = e.target.closest && e.target.closest("[data-bkcat]"); if (c) { const sh = BK.list[Number(c.dataset.bkcat)]; if (sh) openSheetFrom(sh); return; }
  const fc = e.target.closest && e.target.closest("[data-folcat]"); if (fc) { const sh = FS.list[Number(fc.dataset.folcat)]; if (sh) openSheetFrom(sh); return; }
  const d = e.target.closest && e.target.closest("[data-bkdel]"); if (d) { const old = bucketOf(PROFILE).slice(), l = old.slice(), [gone] = l.splice(Number(d.dataset.bkdel), 1); saveBucket(l); toastUndo(`${gone} off your bucket list`, () => saveBucket(putBack(bucketOf(PROFILE), old, normBand(gone)))); }
});
document.addEventListener("keydown", e => { if (e.key !== "Enter") return; if (e.target.dataset && e.target.dataset.fin) { e.preventDefault(); postComment2(e.target.dataset.fin, e.target); } else if (e.target.id === "cin") { e.preventDefault(); postComment(); } });
document.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.id === "bk-in") { const box = e.target.parentElement.querySelector(".acbox"); if (box) box.hidden = true; e.preventDefault(); addBucket(); } });
const selectRow = (key, label, help, opts, val) => `<label class="setrow"><span class="st"><b>${esc(label)}</b>${help ? `<span class="ro">${esc(help)}</span>` : ""}</span>
  <select data-setting="${key}" aria-label="${esc(label)}">${opts.map(([v, l]) => `<option value="${v}" ${val === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
// Text size: the usual phone pattern, a row of A's from small to big with the percentage, and a live preview.
const TEXT_SIZES = ["0.8", "0.9", "1", "1.1", "1.2", "1.3", "1.4"];
const textSizeRow = val => { const cur = TEXT_SIZES.includes(String(val)) ? String(val) : "1";
  return `<div class="setrow tsrow"><span class="st"><b>Text size</b><span class="ro">Scales text and buttons across Pit Log. Saved to your account, so it follows you to your other devices.</span></span>
    <div class="tsseg" role="radiogroup" aria-label="Text size">${TEXT_SIZES.map((v, i) => `<button type="button" role="radio" aria-checked="${v === cur}" data-textsize="${v}" aria-label="${Math.round(v * 100)}%${v === "1" ? ", standard" : ""}"><span class="tsa" style="font-size:${13 + i * 2}px">A</span><span class="tsp">${Math.round(v * 100)}%</span></button>`).join("")}</div>
    <div class="tsprev ro">Preview: <b class="bone">Polaris</b> w/ Thornhill · Union Transfer · Dec 20</div></div>`; };
document.addEventListener("click", e => { const b = e.target.closest && e.target.closest("[data-textsize]"); if (!b) return; saveSetting("textSize", b.dataset.textsize).then(() => rerenderSettingsish()); });
// Settings live on their own screen: a short menu, and one section at a time.
const SET_SECS = [["privacy", "Privacy", "Who sees each part of your log"], ["push", "Phone notifications", "Tour dates, tags, comments and more"], ["notify", "Email", "Daily digest and Sunday recap"],
  ["display", "Display", "Text size, default views, area, currency, hidden suggestions"], ["crewnames", "Crew names in your log", "Match names you've typed to your crew"], ["names", "Band and venue names", "Merge duplicates and fix spellings"], ["linked", "Linked sites", "MerchBabes"], ["data", "Your data", "Download, import, delete account"], ["help", "Help and legal", "Support, privacy policy, terms"]];
// Bands hidden from You might like (✕), with a way to bring each one back.
function hiddenLikes(){
  const list = (PROFILE.likeNo || []).filter(Boolean); if (!list.length) return "";
  return `<div class="setrow likehid"><span class="st"><b>Hidden suggestions</b><span class="ro">Bands you told You might like to stop suggesting. Bring one back and it can be suggested again.</span>
    <span class="tagrow">${list.slice().reverse().map(b => `<span class="chip">${esc(b)}<button class="bkx" data-likeun="${esc(b)}" aria-label="Suggest ${esc(b)} again">↺</button></span>`).join("")}</span></span></div>`;
}
document.addEventListener("click", async e => {
  const b = e.target.closest && e.target.closest("[data-likeun]"); if (!b) return;
  const name = b.dataset.likeun, list = (PROFILE.likeNo || []).filter(x => normBand(x) !== normBand(name));
  PROFILE.likeNo = list; cacheProfile(); rerenderSettingsish(); toast(`${name} can be suggested again`);
  try { await updateDoc(doc(fdb, "users", ME.uid), { likeNo: list }); } catch (err) { handleWriteErr(err); }
});
function settingsBody(id){
  const set = MY();
  if (id === "privacy") return `<div class="ro" style="margin:4px 0 10px">Choose who sees each part of your log. Family only means people you've linked with Crew Family. Public means anyone signed in to Pit Log.</div>
      ${PRIVACY.map(([k, l, h]) => selectRow(k, l, h, LEVELS, set[k])).join("")}
      ${selectRow("suggestMe", "Suggest me to others", "Show you under People you may know for friends of your crew and people who logged the same show.", [["on", "On"], ["off", "Off"]], set.suggestMe || "on")}
      <h3 class="mh" style="margin-top:18px">Tour posters</h3>
      ${selectRow("posterCredit", "Show my username on posters I share", "When your poster is offered to people outside your crew who logged the same tour, they see your @username and can open your profile. Off: it says someone who was there shared it. Your crew always sees who shared it. Posters are only offered outside your crew when your Tour poster setting above is Public.", [["hide", "Off"], ["show", "On"]], set.posterCredit || "hide")}
      ${selectRow("posterOffersFrom", "Poster offers for my shows", "Who can offer you a tour poster for a show of yours that doesn't have one.", [["anyone", "Anyone who went"], ["crew", "Only my crew"]], set.posterOffersFrom || "anyone")}
      <h3 class="mh" style="margin-top:18px">Blocked people</h3><div id="blklist" data-async></div>`;
  if (id === "push") return pushBlock() + [
      `<h3 class="mh" style="margin-top:18px">New tour dates near you</h3><div class="ro" style="margin:0 0 6px">Right away means soon after Ticketmaster lists the show, between 8 AM and 10 PM. Weekly is one alert on Sunday, around 10 AM.</div>`,
      selectRow("datesBucket", "Bucket list", "", DATE_OPTS, dateMode("bucket")),
      selectRow("datesFollow", "Bands you follow", "", DATE_OPTS, dateMode("follow")),
      selectRow("datesSeen", "Bands you've seen", "", DATE_OPTS, dateMode("seen")),
      `<h3 class="mh" style="margin-top:18px">Everything else</h3>`,
      selectRow("pushRequests", "Crew requests", "Crew requests and Crew Family invites.", [["on", "On"], ["off", "Off"]], set.pushRequests),
      selectRow("pushTags", "Tags", "When someone tags you on a show.", [["on", "On"], ["off", "Off"]], set.pushTags),
      selectRow("pushComments", "Comments", "Comments on your shows, and replies where you've commented.", [["on", "On"], ["off", "Off"]], set.pushComments),
      selectRow("pushLikes", "🤘 on your shows", "Each time someone throws you the horns.", [["on", "On"], ["off", "Off"]], set.pushLikes),
      selectRow("pushReminders", "Show day", "Around noon on the day of a show you're going to.", [["on", "On"], ["off", "Off"]], set.pushReminders),
      selectRow("pushAfter", "Day after a show", "Around 11 AM, to rate it and add photos while it's fresh.", [["on", "On"], ["off", "Off"]], set.pushAfter),
      selectRow("pushCancelled", "Cancelled shows", "When a show in your log is cancelled, postponed or moved to a new date.", [["on", "On"], ["off", "Off"]], set.pushCancelled),
      selectRow("pushTickets", "Extra tickets", "When someone in your crew has a spare, or wants yours.", [["on", "On"], ["off", "Off"]], set.pushTickets),
      selectRow("pushChat", "Show chats", "New messages, once per burst. You can also mute one chat.", [["on", "On"], ["off", "Off"]], set.pushChat),
      selectRow("pushOnsale", "Tickets on sale", "About an hour before tickets go on sale for tours you marked Interested.", [["on", "On"], ["off", "Off"]], set.pushOnsale),
      selectRow("pushNews", "News from Pit Log", "Rare: big new features or planned downtime.", [["on", "On"], ["off", "Off"]], set.pushNews),
      selectRow("pushPosters", "Tour posters", "When someone in your crew adds a poster for a tour you logged without one.", [["on", "On"], ["off", "Off"]], set.pushPosters),
      selectRow("pushPlans", "Who's in?", "When your crew asks who's going to a show, and when people answer yours.", [["on", "On"], ["off", "Off"]], set.pushPlans),
      selectRow("pushMemories", "On this day", "Around 9 AM when you saw a show on this date in an earlier year.", [["on", "On"], ["off", "Off"]], set.pushMemories)].join("");
  if (id === "notify") return `<div class="ro" style="margin:4px 0 10px">Emails come from alerts@thepitlog.com and go to ${esc((ME && ME.email) || "the address you sign in with")}.</div>` + [
      selectRow("emailDigest", "Daily digest", "One email around 6 PM, only on days something happened: crew requests, tags, shows your crew adds, and show reminders. Weekly sends it Sundays instead.", [["daily", "Daily"], ["weekly", "Weekly"], ["off", "Off"]], set.emailDigest),
      selectRow("emailRequests", "Include crew requests", "Crew requests, accepts and Crew Family invites, in the digest.", [["on", "Include"], ["off", "Leave out"]], set.emailRequests),
      selectRow("emailTags", "Include tags", "When someone tags you on a show, in the digest.", [["on", "Include"], ["off", "Leave out"]], set.emailTags),
      selectRow("emailReminders", "Include show reminders", "7 days and 1 day before a show, the evening after to rate it, and right away if a show is cancelled.", [["on", "Include"], ["off", "Leave out"]], set.emailReminders),
      selectRow("emailNews", "News from Pit Log", "The occasional email about big new features. Rare.", [["on", "Email me"], ["off", "Off"]], set.emailNews),
      selectRow("emailDates", "Bucket list tour dates", "Right away, when a bucket list band lists a date near you. Only if you don't have phone alerts on; otherwise it goes to your phone.", [["on", "Email me"], ["off", "Off"]], emailDatesOn() ? "on" : "off"),
      selectRow("emailWeekly", "Weekly recap", "Sunday mornings: open crew requests, your upcoming shows, crew going too, and new tour announcements for your bucket list, bands you follow and bands you've seen.", [["on", "Email me"], ["off", "Off"]], set.emailWeekly)].join("");
  if (id === "display") return [
      textSizeRow(set.textSize),
      selectRow("defaultView", "Shows opens to", "", [["list", "List"], ["cal", "Calendar"]], set.defaultView),
      selectRow("defaultSort", "Default sort", "", Object.entries(SORTS), set.defaultSort),
      selectRow("crewDefault", "Crew shows mixed in", "Starting state of the Crew toggle.", [["off", "Off"], ["on", "On"]], set.crewDefault),
      selectRow("weekStart", "Week starts on", "", [["sun", "Sunday"], ["mon", "Monday"]], set.weekStart),
      selectRow("currency", "Currency", "", [["$", "$ Dollar"], ["€", "€ Euro"], ["£", "£ Pound"]], set.currency),
      selectRow("distance", "Distance", "", [["mi", "Miles"], ["km", "Kilometers"]], set.distance)].join("")
      + `<div class="setrow"><span class="st"><b>Discover area</b><span class="ro">${S.home ? esc(S.home.zip ? `${S.home.place || S.home.zip}, ${S.home.state} · within ${radiusLabel(S.home.radius)}` : `${S.home.state}`) : "Not set. Discover shows every state we cover."}</span></span><button class="btn sm" data-homearea2>${S.home ? "Change" : "Set"}</button></div>`
      + hiddenLikes()
      + `<div class="ro" style="margin-top:12px">How your name shows outside your crew is under <button class="linkbtn" data-editprofile>Edit profile</button>.</div>`;
  if (id === "data") return `<div class="ro" style="margin:4px 0 10px">Download a backup of every show you've logged.</div>
      <div class="tagrow"><button class="btn" data-backup>Download my data</button><button class="btn" data-csv>Download as a spreadsheet (CSV)</button></div>
      <div class="ro" style="margin-top:6px">The spreadsheet opens in Excel, Numbers or Google Sheets: one row per show.</div>
      <div class="ro" style="margin:16px 0 8px" id="calfeed"><b class="bone">Live calendar.</b> Your shows in Google Calendar, Apple Calendar or Outlook, updated by itself when you add or change a show. The link is private: anyone who has it can see your show dates.</div>
      <div id="calbox"><button class="btn" data-calget>Get my calendar link</button></div>
      <div class="ro" style="margin:16px 0 8px"><b class="bone">Import a file.</b> A Pit Log backup, or a ticket-cost file. A cost file only fills in ticket totals on shows you've already logged.</div>
      <label class="btn" style="text-align:center">Import Pit Log file<input class="vh" type="file" id="importFile" accept=".json,application/json"></label>
      <div class="ro" style="margin:16px 0 8px"><b class="bone">Import from setlist.fm.</b> Already log shows there? Bring your whole attended history over, setlists included. Shows you already have are skipped.${FEAT.setlist ? "" : ` <b>Coming soon:</b> we're finishing the setlist.fm connection.`}</div>
      <div class="bkadd"><input id="slUser" placeholder="Your setlist.fm username" autocapitalize="none" spellcheck="false" aria-label="setlist.fm username"><button class="btn red" data-slimport>Import</button></div>
      <div class="ro" id="slImportMsg"></div>
      <div class="ro" style="margin:18px 0 8px"><b class="bone">Delete my account.</b> Permanently removes your profile, shows, photos and crew links. Shows you shared with Crew Family stay in their log.</div>
      <button class="btn warn" data-delacct>Delete my account</button>`;
  if (id === "names") return namesBody();
  if (id === "crewnames") return crewNamesBody();
  if (id === "linked") { setTimeout(loadMbStatus, 0); return `<div class="ro" style="margin:4px 0 10px"><b class="bone">MerchBabes</b> is a fan-to-fan concert merch board. Link it and your show listings (date, bands, venue, city) stay in step on both sites, so fans and heroes heading to the same shows can find you there. Your crew, notes, photos, ratings and "maybe" shows never leave Pit Log.</div><div id="mbBox"><div class="ro">Checking…</div></div>`; }
  if (id === "help") return `<div class="support"><b>Need a hand?</b> Questions, bugs, ideas, or a show that won't save: email <a href="mailto:support@thepitlog.com?subject=Pit%20Log%20help%20(%40${encodeURIComponent(PROFILE.handle || "")})">support@thepitlog.com</a>. A real person reads every one.</div>
      <div class="setlinks"><button class="btn" data-whatsnew2>What's new in Pit Log</button><a class="btn" href="version-history.html">Full version history</a><a class="btn" href="privacy.html">Privacy policy</a><a class="btn" href="terms.html">Terms</a><a class="btn" href="rules.html">Community rules</a></div>`;
  return "";
}
function renderSettings(){
  if (!PROFILE) return;
  const sec = SET_SECS.find(x => x[0] === S.setSec);
  if (sec) { $("#view").innerHTML = `<div class="crew setscreen">${sec[0] === "privacy" && S.setFrom === "preview" ? `<button class="backlink" data-pvback>‹ Preview</button>` : `<button class="backlink" data-setsec="">‹ Settings</button>`}<section class="sect settings"><h2 class="seth">${esc(sec[1])}</h2>${settingsBody(sec[0])}</section></div>`; if (sec[0] === "privacy") drawBlocked(); return; }
  $("#view").innerHTML = `<div class="crew setscreen"><button class="backlink" data-myprofile2>‹ Profile</button><section class="sect settings"><h2 class="seth">Settings</h2>
    <div class="setmenu">${SET_SECS.map(([id, t, sub]) => `<button class="setmi" data-setsec="${id}"><span><b>${esc(t)}</b><span class="ro">${esc(sub)}</span></span><span class="chev" aria-hidden="true">›</span></button>`).join("")}</div>
    ${FEAT.admin ? `<button class="setmi" data-admin><span><b>Admin${admPulseCount() ? ` <span class="badge-n">${admPulseCount()}</span>` : ""}</b><span class="ro">People, content, setlists, traffic, reports. Only you can see this</span></span><span class="chev" aria-hidden="true">›</span></button>` : ""}
    <button class="btn warn setout" data-signout2>Sign out</button></section></div>`;
}
/* ---------- Band and venue name clean-up ----------
   Finds names in your log that are probably the same thing spelled differently ("The Acacia Strain" /
   "Acacia Strain", "TLA" / "TLA (Theatre of Living Arts)", one-letter typos) and merges them across every
   show: lineup, best band, band ratings, setlists and photo tags, or the venue. Undo puts it all back. */
function lev(a, b){ if (a === b) return 0; if (Math.abs(a.length - b.length) > 2) return 9; let p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const c = [i]; for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; } return p[b.length]; }
function nameCounts(kind){ const m = new Map(); for (const x of S.shows) for (const n of (kind === "band" ? lineup(x) : [x.venue]).filter(Boolean)) m.set(n, (m.get(n) || 0) + 1); return m; }
function nameGroups(kind){
  const counts = nameCounts(kind), names = [...counts.keys()], key = kind === "band" ? normBand : venueKey;
  const parent = new Map(names.map(n => [n, n])), find = n => { while (parent.get(n) !== n) n = parent.get(n); return n; }, join = (a, b) => parent.set(find(a), find(b));
  const ks = names.map(n => [n, key(n)]);
  for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) {
    const [a, ka] = ks[i], [b, kb] = ks[j]; if (!ka || !kb) continue;
    const same = ka === kb || (ka.length >= 6 && kb.length >= 6 && lev(ka, kb) <= (Math.min(ka.length, kb.length) >= 10 ? 2 : 1))
      || (kind === "venue" && Math.min(ka.length, kb.length) >= 5 && (ka.startsWith(kb) || kb.startsWith(ka)));
    if (same) join(a, b);
  }
  const by = new Map(); for (const n of names) { const r = find(n); (by.get(r) || by.set(r, []).get(r)).push(n); }
  const skip = new Set((PROFILE && PROFILE.mergeSkip) || []);
  return [...by.values()].filter(g => g.length > 1).map(g => g.sort((a, b) => counts.get(b) - counts.get(a) || b.length - a.length))
    .filter(g => !skip.has(kind + ":" + [...g].sort().join("|"))).map(g => ({ names: g, counts: g.map(n => counts.get(n)) }));
}
let NAMEG = { band: [], venue: [] };
function namesBody(){
  NAMEG = { band: nameGroups("band"), venue: nameGroups("venue") };
  const grp = (kind, g, gi) => `<div class="mgroup"><div class="ro">Pick the name to keep:</div>${g.names.map((n, i) => `<label class="mopt"><input type="radio" name="mg-${kind}-${gi}" value="${i}" ${i === 0 ? "checked" : ""}> <span>${esc(n)}</span> <span class="ro">${g.counts[i]} show${g.counts[i] > 1 ? "s" : ""}</span></label>`).join("")}
    <div class="tagrow"><button class="btn red sm" data-mg="${kind}|${gi}">Merge</button><button class="btn ghost sm" data-mgskip="${kind}|${gi}">Not the same</button></div></div>`;
  const list = (kind, label) => `<h3 class="mh">${label}</h3>${NAMEG[kind].length ? NAMEG[kind].map((g, gi) => grp(kind, g, gi)).join("") : `<div class="ro">No look-alike ${kind} names found.</div>`}`;
  const all = kind => [...nameCounts(kind).keys()].sort((a, b) => a.localeCompare(b));
  return `<div class="ro" style="margin:4px 0 10px">Names that look like the same ${"band or venue"} spelled differently. Merging updates every show that uses them, including ratings, best band, setlists and photo tags.</div>
    ${list("band", "Bands")}${list("venue", "Venues")}
    <h3 class="mh">Rename one yourself</h3>
    <div class="renrow"><select id="rnKind" aria-label="Band or venue"><option value="band">Band</option><option value="venue">Venue</option></select>
      <input id="rnFrom" list="rnFromList" placeholder="Name in your log" aria-label="Current name"><datalist id="rnFromList">${[...all("band"), ...all("venue")].map(n => `<option value="${esc(n)}">`).join("")}</datalist>
      <input id="rnTo" placeholder="Change it to" aria-label="New name"><button class="btn red" data-rename>Rename</button></div>`;
}
async function renameNames(kind, from, to){
  const fromSet = new Set(from.filter(n => n && n !== to)); if (!fromSet.size || !to) return 0;
  const fix = n => fromSet.has(n) ? to : n, undo = [], b = writeBatch(fdb); let n = 0;
  for (const x of S.shows) {
    const patch = {};
    if (kind === "venue") { if (fromSet.has(x.venue)) patch.venue = to; }
    else {
      const lu = lineup(x); if (!lu.some(b => fromSet.has(b)) && !fromSet.has(x.best) && !Object.keys(x.bandRatings || {}).some(k => fromSet.has(k))) continue;
      patch.lineup = [...new Set(lu.map(fix))];
      if (fromSet.has(x.best)) patch.best = to;
      if (x.bandRatings && Object.keys(x.bandRatings).some(k => fromSet.has(k))) { const r = {}; for (const [k, v] of Object.entries(x.bandRatings)) r[fix(k)] = Math.max(Number(r[fix(k)]) || 0, Number(v) || 0); patch.bandRatings = r; }
      if (x.songs && Object.keys(x.songs).some(k => fromSet.has(k))) { const r = {}; for (const [k, v] of Object.entries(x.songs)) r[fix(k)] = [...(r[fix(k)] || []), ...(Array.isArray(v) ? v : [])]; patch.songs = r; }
      for (const kd of ["photos", "merch"]) if (items(x, kd).some(m => (m.bands || []).some(b => fromSet.has(b)))) patch[kd] = items(x, kd).map(m => ({ ...m, bands: [...new Set((m.bands || []).map(fix))] }));
    }
    if (!Object.keys(patch).length) continue;
    undo.push([x.id, Object.fromEntries(Object.keys(patch).map(k => [k, x[k] === undefined ? null : JSON.parse(JSON.stringify(x[k]))]))]);
    b.update(myShow(x.id), patch); n++;
    if (n >= 450) break;
  }
  // Band lists on your profile (bucket list, follows, hidden suggestions, favourites) get the new name too.
  let lists = null;
  if (kind !== "venue") { const fixL = a => Array.isArray(a) ? [...new Map(a.filter(Boolean).map(x => [normBand(fix(x)), fix(x)])).values()] : a;
    const keysFrom = new Set([...fromSet].map(normBand)), toK = normBand(to);
    const offFix = a => Array.isArray(a) ? [...new Set(a.map(k => keysFrom.has(k) ? toK : k))] : a;
    const before = { bucket: PROFILE.bucket, follow: PROFILE.follow, likeNo: PROFILE.likeNo, favBands: PROFILE.favBands, followOff: PROFILE.followOff };
    const after = { bucket: fixL(PROFILE.bucket), follow: fixL(PROFILE.follow), likeNo: fixL(PROFILE.likeNo), favBands: fixL(PROFILE.favBands), followOff: offFix(PROFILE.followOff) };
    const changed = Object.fromEntries(Object.entries(after).filter(([k, v]) => v !== undefined && JSON.stringify(v) !== JSON.stringify(before[k])));
    if (Object.keys(changed).length) { lists = { old: Object.fromEntries(Object.keys(changed).map(k => [k, before[k] === undefined ? [] : before[k]])), now: changed };
      try { await updateDoc(doc(fdb, "users", ME.uid), changed); Object.assign(PROFILE, changed); cacheProfile(); } catch (e) { handleWriteErr(e); lists = null; } } }
  if (!n) { if (lists) toast(`${[...fromSet].join(", ")} → ${to} on your lists`); return lists ? 1 : 0; }
  try { await b.commit(); } catch (e) { handleWriteErr(e); return 0; }
  toastUndo(`${[...fromSet].join(", ")} → ${to} on ${n} show${n > 1 ? "s" : ""}${lists ? " and your lists" : ""}`, async () => { const u = writeBatch(fdb); for (const [id, old] of undo) u.update(myShow(id), old); await u.commit(); if (lists) { await updateDoc(doc(fdb, "users", ME.uid), lists.old); Object.assign(PROFILE, lists.old); cacheProfile(); } toast("Names put back"); if (S.tab === "settings") renderSettings(); });
  if (S.tab === "settings") renderSettings();
  return n;
}
async function mergeSkip(kind, g){
  const sig = kind + ":" + [...g.names].sort().join("|");
  PROFILE.mergeSkip = [...new Set([...(PROFILE.mergeSkip || []), sig])]; cacheProfile(); renderSettings();
  try { await updateDoc(doc(fdb, "users", ME.uid), { mergeSkip: arrayUnion(sig) }); } catch (_) {}
}
function namesClick(t){
  if (t.dataset.mg) { const [kind, gi] = t.dataset.mg.split("|"), g = NAMEG[kind][Number(gi)]; if (!g) return true;
    const pick = Number((document.querySelector(`input[name="mg-${kind}-${gi}"]:checked`) || {}).value || 0); renameNames(kind, g.names, g.names[pick]); return true; }
  if (t.dataset.mgskip) { const [kind, gi] = t.dataset.mgskip.split("|"), g = NAMEG[kind][Number(gi)]; if (g) mergeSkip(kind, g); return true; }
  if (t.hasAttribute("data-rename")) { const kind = $("#rnKind").value, from = $("#rnFrom").value.trim(), to = $("#rnTo").value.trim();
    const have = nameCounts(kind); if (!have.has(from)) { toast(`No ${kind} called "${from}" in your log`); return true; } if (!to) { toast("Type the new name"); return true; }
    renameNames(kind, [from], to); return true; }
  return false;
}
/* ---------- Site traffic (owner only; the server checks) ---------- */
async function renderTraffic(){
  $("#view").innerHTML = `<div class="crew setscreen"><button class="backlink" data-admin>‹ Admin</button><section class="sect"><h2 class="seth">Site traffic</h2><div class="ro">Loading…</div></section></div>`;
  let r; try { r = await callAccount("traffic"); } catch (e) { if (S.tab === "traffic") $("#view .ro").textContent = "Couldn't load traffic: " + (e.message || e); return; }
  if (S.tab !== "traffic") return;
  const D = r.days || [], sum = (k, n) => D.slice(-n).reduce((a, d) => a + (d[k] || 0), 0), max = Math.max(1, ...D.map(d => d.people || d.uniques));
  const tot = key => { const m = {}; for (const d of D) for (const [k, v] of Object.entries(d[key] || {})) m[k] = (m[k] || 0) + v; return Object.entries(m).sort((a, b) => b[1] - a[1]); };
  const tile = (l, v) => `<div class="tile"><div class="lbl">${l}</div><div class="v num">${v}</div></div>`;
  const U = r.unique || {}, ptile = (l, x) => `<div class="tile"><div class="lbl">${l}</div><div class="v num">${x ? x.all : 0}</div><div class="ro" style="font-size:12px">${x ? `${x.signedIn} signed in · ${x.guests} signed out` : ""}</div></div>`;
  const list = (rows, fmt) => rows.length ? `<div class="rank">${rows.slice(0, 10).map(([k, v]) => `<div class="row"><span class="n">${esc(fmt ? fmt(k) : k)}</span><span class="num lbl" style="color:var(--bone)">${v}</span><div class="track"><i style="width:${(v / rows[0][1] * 100).toFixed(1)}%"></i></div></div>`).join("")}</div>` : `<div class="ro">Nothing yet.</div>`;
  $("#view").innerHTML = `<div class="crew setscreen traffic"><button class="backlink" data-admin>‹ Admin</button><section class="sect"><h2 class="seth">Site traffic</h2>
    <div class="ro">Unique people: each account counts once across all its phones and browsers, and each signed-out browser counts once. ${U.since ? `Counted since ${esc(fmtDate(U.since))}.` : "Counting starts with the next visit."} Days are Eastern time.</div>
    <div class="stats" style="margin-top:10px"><div class="tiles">${ptile("People today", U.d1)}${ptile("People · 7 days", U.d7)}${ptile("People · 30 days", U.d30)}${tile("Sign-ups · 30 days", sum("signups", 30))}${tile("Screen views · 7 days", sum("views", 7))}${tile("App opens · 7 days", sum("opens", 7))}${r.users != null ? tile("Accounts", r.users) : ""}${r.shows != null ? tile("Shows logged", r.shows) : ""}</div>
    <section><h2>People per day</h2><div class="bars tbars">${D.map(d => { const n = d.people || d.uniques; return `<div class="bar" title="${esc(d.day)}: ${n}">${n ? `<span>${n}</span>` : ""}<i style="height:${n / max * 100}%"></i></div>`; }).join("")}</div>
      <div class="barx tbx"><span>${esc(fmtDate(D[0] && D[0].day))}</span><span>Today</span></div></section>
    <div class="two"><section><h2>Screens · 30 days</h2>${list(tot("screens"))}</section><section><h2>Came from · 30 days</h2>${list(tot("refs"), k => k.replace(/_/g, "."))}</section></div>
    <section><h2>Devices · 30 days</h2>${list(tot("dev"), k => ({ phone: "Phone", desktop: "Desktop", app: "Opened as installed app" })[k] || k)}</section>
    <section><h2>By day</h2><div class="ttable"><div class="tr th"><span>Day</span><span>People</span><span>Signed in</span><span>Opens</span><span>Views</span><span>Sign-ups</span></div>${D.slice().reverse().filter(d => d.opens || d.signups || d.views).map(d => `<div class="tr"><span>${esc(shortDate(d.day))}</span><span>${d.people || d.uniques}</span><span>${d.uniquesIn}</span><span>${d.opens}</span><span>${d.views}</span><span>${d.signups}</span></div>`).join("") || `<div class="ro">No visits counted yet.</div>`}</div></section></div></section></div>`;
}
const rerenderSettingsish = () => { if (S.tab === "me") renderMe(); else if (S.tab === "settings") renderSettings(); else if (S.tab === "inbox") renderInbox(); };
// Settings that change what's on your public profile.
const PUBLIC_KEYS = new Set(["publicShows", "upcoming", "searchable", "posterCredit", ...Object.keys(PUBLIC_FIELDS)]);
async function saveSetting(key, val){
  PROFILE.settings = { ...(PROFILE.settings || {}), [key]: val }; cacheProfile();
  if (key === "textSize") applyTextSize(val);
  if (key === "defaultView") { S.showView = val; try { localStorage.setItem("pitlog.showView", val); } catch (_) {} }
  if (key === "defaultSort") { S.sort = val; try { localStorage.setItem("pitlog.sort", val); } catch (_) {} }
  if (key === "crewDefault") { S.crewOn = val === "on"; try { localStorage.setItem("pitlog.crewOn", S.crewOn ? "1" : "0"); } catch (_) {} }
  try { await updateDoc(doc(fdb, "users", ME.uid), { ["settings." + key]: val }); toast("Saved"); PUBLIC_KEYS.has(key) ? schedulePublish(true, 0) : schedulePublish(); }
  catch (e) { handleWriteErr(e); }
}
async function importSetlistFm(){
  if (FEAT.setlist === false) { toast("setlist.fm import is coming soon", 3000); return; }
  const user = ($("#slUser")?.value || "").trim(), msg = $("#slImportMsg"); if (!user) { msg.textContent = "Type your setlist.fm username first."; return; }
  msg.textContent = "Reading your setlist.fm history… (big histories take a minute)";
  let res; try { res = await callAccount("setlistImport", { username: user }); }
  catch (e) { msg.textContent = /connected/.test(e.message) ? "setlist.fm import isn't switched on yet." : e.message; return; }
  const have = sh => S.shows.some(s => s.date === sh.date && lineup(s).some(b => sh.bands.some(x => normBand(x) === normBand(b))));
  const fresh = (res.shows || []).filter(sh => sh.date && sh.bands.length && !have(sh));
  if (!fresh.length) { msg.textContent = `Nothing new: all ${res.shows.length} shows are already in your log.`; return; }
  msg.textContent = `Adding ${fresh.length} shows…`;
  for (let i = 0; i < fresh.length; i += 400) {
    const bt = writeBatch(fdb);
    for (const sh of fresh.slice(i, i + 400)) bt.set(doc(myShows()), { addedAt: Date.now(), date: sh.date, lineup: sh.bands, venue: sh.venue, city: sh.city, tour: sh.tour || "", songs: sh.songs || {}, wentWith: [], photos: [], merch: [], rating: 0, pit: 0, source: "setlist.fm" });
    try { await bt.commit(); } catch (e) { handleWriteErr(e); return; }
  }
  msg.textContent = `Added ${fresh.length} show${fresh.length > 1 ? "s" : ""} from setlist.fm. ${res.shows.length - fresh.length} were already in your log.`;
}
function deleteAccountFlow(){
  $("#modalRoot").innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Delete account"><div class="mbox">
    <h3>Delete your account?</h3><div class="ro">This permanently deletes your profile, every show, your photos, posters and merch pics, your username and your crew links. It can't be undone. Download your data first if you might want it.</div>
    <label class="field"><span class="lbl">Type DELETE to confirm</span><input id="delconf" autocapitalize="characters" autocomplete="off"></label>
    <div class="mbtns"><button class="btn ghost" data-mclose>Keep my account</button><button class="btn warn" data-delgo disabled>Delete forever</button></div><div class="ro" id="delmsg"></div></div></div>`;
  const root = $("#modalRoot"), inp = $("#delconf"), go = root.querySelector("[data-delgo]");
  inp.addEventListener("input", () => { go.disabled = inp.value.trim() !== "DELETE"; });
  root.onclick = async e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.hasAttribute("data-mclose")) { root.innerHTML = ""; root.onclick = null; }
    if (b.hasAttribute("data-delgo")) { b.disabled = true; $("#delmsg").textContent = "Deleting…";
      try { await callAccount("delete", { confirm: "DELETE" }); try { localStorage.removeItem(profKey(ME.uid)); } catch (_) {} root.innerHTML = ""; root.onclick = null; await signOut(auth).catch(() => {}); $("#signinMsg").textContent = "Your account and everything in it has been deleted."; }
      catch (err) { $("#delmsg").textContent = "Couldn't delete right now: " + err.message + ". Email support@thepitlog.com and we'll do it for you."; b.disabled = false; } }
  };
}
function downloadBackup(){
  const shows = S.shows.map(x => { const o = { ...x }; delete o._f; return o; });
  const lists = { bucket: bucketOf(PROFILE), follow: PROFILE.follow || [], followOff: PROFILE.followOff || [], likeNo: PROFILE.likeNo || [], top5: TOP5.mine }; // band lists and top 5 picks come along too
  const blob = new Blob([JSON.stringify({ app: "pitlog", exportedAt: new Date().toISOString(), owner: PROFILE.handle, shows, lists }, null, 1)], { type: "application/json" });
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = `pit-log-backup-${todayISO}.json`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  toast(`Backup ready · ${shows.length} shows`);
}

let PEDIT = null;
function editProfile(){
  PEDIT = { tagShow: PROFILE.tagShow || "name", name: PROFILE.name || "", handle: PROFILE.handle || "", bio: PROFILE.bio || "", favBands: [...favList(PROFILE), "", "", "", "", ""].slice(0, 5), favVenue: PROFILE.favVenue || "", photoURL: PROFILE.photoURL || "", photoPath: PROFILE.photoPath || "", coverURL: PROFILE.coverURL || "", coverPath: PROFILE.coverPath || "", busy: false };
  PEDIT.was = editPatch(PEDIT); PEDIT.spare = SPARE;
  drawEdit();
}
function drawEdit(){
  const root = $("#modalRoot"), e = PEDIT, g = ME.photoURL || "";
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Edit profile"><div class="mbox">
    <h3>Edit profile</h3>
    <div class="avedit">${avatar(e.photoURL, e.name, "xl")}
      <div class="avbtns">
        <label class="btn">${e.busy ? "Uploading…" : "Change photo"}<input class="vh" type="file" id="avatarFile" accept="image/*,.heic,.heif" ${e.busy ? "disabled" : ""}></label>
        ${g && e.photoURL !== g ? `<button class="btn ghost" data-avgoogle>Use Google photo</button>` : ""}
        ${e.photoURL && (e.avSrc || e.photoPath) ? `<button class="btn ghost" data-avadjust>Reposition</button>` : ""}
        ${e.photoURL ? `<button class="btn ghost" data-avnone>Use my initial</button>` : ""}
      </div></div>
    <div class="field"><span class="lbl">Background picture</span>
      <div class="coveredit${e.coverURL ? "" : " empty"}" ${e.coverURL ? `style="background-image:url('${esc(e.coverURL)}')"` : ""}>${e.coverURL ? "" : `<span class="ro">A wide photo behind your name: a crowd shot, a stage, a favorite poster.</span>`}</div>
      <div class="avbtns"><label class="btn">${e.coverBusy ? "Uploading…" : e.coverURL ? "Change background" : "Add background"}<input class="vh" type="file" id="coverFile" accept="image/*,.heic,.heif" ${e.coverBusy ? "disabled" : ""}></label>${e.coverURL ? `<button class="btn ghost" data-coveradjust>Reposition</button><button class="btn ghost" data-covernone>Remove</button>` : ""}</div></div>
    <label class="field"><span class="lbl">Name</span><input id="pf-name" maxlength="40" value="${esc(e.name)}" placeholder="Ex: Sam Rivera"></label>
    <label class="field"><span class="lbl">Bio <span id="pf-count">${(e.bio||"").length}/140</span></span><textarea id="pf-bio" maxlength="140" placeholder="Ex: Doom, deathcore and barricade spots.">${esc(e.bio)}</textarea></label>
    <div class="field"><span class="lbl">Top 5 bands</span><div class="top5edit">${e.favBands.map((b, i) => `<label><span class="num">${i + 1}</span><input id="pf-fav${i}" maxlength="40" list="dl-bands" value="${esc(b)}" placeholder="${i ? "" : "Ex: Katatonia"}" aria-label="Favorite band ${i + 1}"></label>`).join("")}</div></div>
    <label class="field"><span class="lbl">Outside your crew, show me as</span><select id="pf-tagshow">${[["name", `First name + last initial (${esc(initialName(e.name) || "Sam R.")})`], ["handle", `Username (@${esc(e.handle || "username")})`]].map(([v, l]) => `<option value="${v}" ${(e.tagShow || "name") === v ? "selected" : ""}>${l}</option>`).join("")}</select><span class="ro">For your public profile and images people share. With username, people can only find you by @username. Your crew sees your name exactly as you typed it above.</span></label>
    <label class="field"><span class="lbl">Favorite venue</span><input id="pf-venue" maxlength="60" list="dl-venues" value="${esc(e.favVenue)}" placeholder="Ex: Union Transfer"></label>
    <datalist id="dl-bands">${counts(S.shows.flatMap(lineup)).slice(0, 200).map(b => `<option value="${esc(b.name)}">`).join("")}</datalist>
    <datalist id="dl-venues">${[...new Set([...counts(S.shows.map(x => x.venue || "")).filter(v => v.name).map(v => v.name), ...VENUES.map(v => v.name)])].map(v => `<option value="${esc(v)}">`).join("")}</datalist>
    <label class="field"><span class="lbl">Username</span><div class="hrow"><span>@</span><input id="pf-handle" maxlength="20" value="${esc(e.handle)}" autocapitalize="none" spellcheck="false" ${handleLock() ? "disabled" : ""}></div></label>
    <div class="ro">${handleLock() ? `You changed your username recently. You can change it again on ${handleLock()}.` : `Changing it keeps your shows, crew and tags. Your old username keeps pointing to you, so friends who type it still find you. You can change it once every ${HANDLE_COOLDOWN_DAYS} days.`}</div>
    <div class="ro" style="opacity:.6">Account ID: <span class="num">${esc(ME.uid)}</span> (never changes)</div>
    <div class="mbtns"><button class="btn ghost" data-pcancel>Cancel</button><button class="btn red" data-psave ${e.busy || e.coverBusy ? "disabled" : ""}>Save</button></div>
  </div></div>`;
  const keep = keepEdit;
  root.querySelector("[data-pcancel]").onclick = leaveEdit; guardEdit(root.querySelector(".modal"));
  const ca = root.querySelector("[data-coveradjust]"); if (ca) ca.onclick = async () => {
    keep(); const img = PEDIT.coverSrc || await canvasImg(PEDIT.coverURL);
    if (!img) { toast("Couldn't load your background. Choose it again with Change background.", 4000); return; }
    uploadCover(img);
  };
  const cn = root.querySelector("[data-covernone]"); if (cn) cn.onclick = () => { keep(); if (PEDIT.coverPath && PEDIT.coverPath !== PROFILE.coverPath) removeFile(PEDIT.coverPath); PEDIT.coverURL = ""; PEDIT.coverPath = ""; drawEdit(); };
  root.querySelector("[data-psave]").onclick = () => { keep(); saveProfileEdit(); };
  const gb = root.querySelector("[data-avgoogle]"); if (gb) gb.onclick = () => { keep(); dropPendingAvatar(); PEDIT.photoURL = g; PEDIT.photoPath = ""; drawEdit(); };
  const ab = root.querySelector("[data-avadjust]"); if (ab) ab.onclick = async () => {
    const img = PEDIT.avSrc || await canvasImg(PEDIT.photoURL);
    if (!img) { toast("Couldn't load your photo. Choose it again with Change photo.", 4000); return; }
    uploadAvatar(img);
  };
  const nb = root.querySelector("[data-avnone]"); if (nb) nb.onclick = () => { keep(); dropPendingAvatar(); PEDIT.photoURL = ""; PEDIT.photoPath = ""; drawEdit(); };
  $("#pf-bio").oninput = ev => { $("#pf-count").textContent = ev.target.value.length + "/140"; };
}
// What's typed right now, read from the form.
function keepEdit(){ const e = PEDIT; if (!e || !$("#pf-name")) return; Object.assign(e, { handle: $("#pf-handle").value, name: $("#pf-name").value, bio: $("#pf-bio").value, favBands: [0,1,2,3,4].map(i => $("#pf-fav" + i).value), favVenue: $("#pf-venue").value }); }
/* Leaving Edit profile: Cancel, Escape, a tap outside and the phone's back button all come through leaveEdit, which asks first when
   something isn't saved. Back uses up a history entry each time and Chrome skips entries made without a tap, so the form holds a few
   spare ones (heldSpare, counted in overlayCount) and refills them at the next tap or key. */
const SPARE = 3;
function editOpen(){ return !!(PEDIT && $("#pf-name")); }
function refillEdit(){ if (editOpen() && PEDIT.spare < SPARE) { PEDIT.spare = SPARE; navSync(); } }
function editChanged(){ keepEdit(); const e = PEDIT, now = editPatch(e); return !!(e.busy || e.coverBusy || e.handle.trim().replace(/^@/, "").toLowerCase() !== PROFILE.handle || Object.keys(now).some(k => stable(now[k]) !== stable(e.was[k]))); }
function guardEdit(m){
  let down = null; m.addEventListener("pointerdown", ev => { down = ev.target; });
  m.addEventListener("click", ev => { if (ev.target === m && down === m) leaveEdit(); else refillEdit(); });
  m.addEventListener("keydown", ev => { if (ev.key !== "Escape") refillEdit(); });
  m.addEventListener("focusin", ev => { if (PEDIT && ev.target.id && ev.target.type !== "file") PEDIT.at = ev.target.id; });
}
function leaveEdit(){
  const e = PEDIT; if (!e) return;
  if ($("#modalRoot .leaveask")) return keepEditing();
  // A save that's on its way finishes by itself. Offline that can take long, so then the form may close: the phone sends it later.
  if (e.saving) { if (navigator.onLine !== false && Date.now() - e.saving < 1e4) return toast("Still saving. One moment."); toast("Your changes save when you're back online.", 4000); return closeEdit(true); }
  editChanged() ? askLeave() : closeEdit();
}
function askLeave(){
  const root = $("#modalRoot"), form = root.querySelector(".modal"), up = PEDIT.busy || PEDIT.coverBusy; form.inert = true;
  root.insertAdjacentHTML("beforeend", `<div class="modal leaveask" role="alertdialog" aria-modal="true" aria-labelledby="lv-h" aria-describedby="lv-t"><div class="mbox"><h3 id="lv-h">Leave without saving?</h3><div class="ro" id="lv-t">${up ? "Your picture is still uploading, and your changes aren't saved yet." : "Your changes to your profile aren't saved yet."}</div>
    <div class="mbtns"><button type="button" class="btn ghost" data-lvgo>Leave without saving</button><button type="button" class="btn red" data-lvkeep>Keep editing</button></div></div></div>`);
  const m = root.querySelector(".leaveask"); m.onclick = ev => { if (ev.target.closest("[data-lvgo]")) closeEdit(); else if (ev.target === m || ev.target.closest("[data-lvkeep]")) { keepEditing(); refillEdit(); } };
  m.querySelector("[data-lvkeep]").focus();
}
function keepEditing(){
  const root = $("#modalRoot"), q = root.querySelector(".leaveask"); if (q) q.remove(); const form = root.querySelector(".modal"); if (form) form.inert = false;
  const f = PEDIT && PEDIT.at && document.getElementById(PEDIT.at); if (f) f.focus({ preventScroll: true });
}
// Closes the form. A picture that was uploaded but not saved goes too, unless a save that needs it is still on its way.
function closeEdit(sent){
  const e = PEDIT; if (!e) return; if (!sent) for (const k of ["photoPath", "coverPath"]) if (e[k] && e[k] !== PROFILE[k] && e[k] !== e.was[k]) removeFile(e[k]);
  PEDIT = null; $("#modalRoot").innerHTML = "";
}
// Drawn again when a picture is done, without losing what was typed meanwhile, the place in the form or an open question.
function redrawEdit(){
  keepEdit(); const box = $("#modalRoot .mbox"), y = box ? box.scrollTop : 0, asking = $("#modalRoot .leaveask"), a = document.activeElement, id = a && /^pf-/.test(a.id) ? a.id : "", pos = id && a.setSelectionRange ? a.selectionStart : null;
  drawEdit(); $("#modalRoot .mbox").scrollTop = y; if (asking) return askLeave();
  const f = id && document.getElementById(id); if (f) { f.focus({ preventScroll: true }); if (pos !== null) f.setSelectionRange(pos, pos); }
}
/* The same question for the show form and the pickers for your shows and patches. The question sits on top of everything (HOLD.box),
   so a redraw underneath can't take it away. Spare history entries work as above; they're made once there is something to lose. */
const HOLD = { spare: 0, box: null, at: null };
function formOpen(){ return !!(S.open && draft && S.formWas && $("#f-date")); }
const formDirty = () => formOpen() && !busy() && formNow() !== S.formWas;
function held(){ return editOpen() || pickOpen() || formOpen(); }
function heldSpare(){ return editOpen() ? PEDIT.spare : pickOpen() || formOpen() ? HOLD.spare : 0; }
function refillHeld(){ if (editOpen()) return refillEdit(); if (HOLD.spare < SPARE && (pickOpen() ? pickChanged() : formDirty())) { HOLD.spare = SPARE; navSync(); } }
for (const ev of ["input", "change", "click", "keydown"]) document.addEventListener(ev, e => { if (e.key !== "Escape" && !editOpen() && HOLD.spare < SPARE && held()) setTimeout(refillHeld, 0); });
document.addEventListener("focusin", e => { if (!HOLD.box && held() && e.target.matches("input,textarea,select")) HOLD.at = { el: e.target, id: e.target.id, i: [...document.querySelectorAll(".lu-in")].indexOf(e.target) }; }); // band rows have no id: their place in the list
// Leaves the show form (go does the leaving), after asking when something you filled in isn't saved.
function leaveForm(go){
  if (HOLD.box) return dropAsk(); if (!formDirty()) return go();
  readForm(); askFirst(draft.id === "__new" ? "This show isn't in your log yet." : "Your changes to this show aren't saved yet.", () => { S.formWas = null; go(); });
}
function holdForm(go){ if (!formDirty()) return false; if (!HOLD.box) leaveForm(go); return true; }
function askFirst(says, go, stay = "Keep editing"){
  dropAsk(true); const m = HOLD.box = document.createElement("div"); m.className = "modal leaveask"; m.setAttribute("role", "alertdialog"); m.setAttribute("aria-modal", "true"); m.setAttribute("aria-labelledby", "lv-h"); m.setAttribute("aria-describedby", "lv-t");
  m.innerHTML = `<div class="mbox"><h3 id="lv-h">Leave without saving?</h3><div class="ro" id="lv-t">${esc(says)}</div>
    <div class="mbtns"><button type="button" class="btn ghost" data-lvgo>Leave without saving</button><button type="button" class="btn red" data-lvkeep>${esc(stay)}</button></div></div>`;
  m.onclick = ev => { ev.stopPropagation(); if (ev.target.closest("[data-lvgo]")) { dropAsk(true); go(); } else if (ev.target === m || ev.target.closest("[data-lvkeep]")) { dropAsk(); refillHeld(); } };
  for (const id of ["sheetRoot", "modalRoot"]) $("#" + id).inert = true; document.body.appendChild(m); m.querySelector("[data-lvkeep]").focus();
}
// Takes the question away again: back to what you were typing, unless the form is closing.
function dropAsk(closing){
  if (!HOLD.box) return; HOLD.box.remove(); HOLD.box = null; for (const id of ["sheetRoot", "modalRoot"]) $("#" + id).inert = false;
  const a = HOLD.at, f = !closing && a && (a.el.isConnected ? a.el : a.id ? document.getElementById(a.id) : document.querySelectorAll(".lu-in")[a.i]); if (f) f.focus({ preventScroll: true });
}
// While a question is up: Tab stays on its two buttons, Escape goes back to the form.
function askTab(e){
  const q = document.querySelector(".leaveask"); if (!q) return false;
  if (e.key === "Tab") { const b = [...q.querySelectorAll("button")], i = b.indexOf(document.activeElement); e.preventDefault(); b[(i + (e.shiftKey ? b.length - 1 : 1)) % b.length].focus(); return true; }
  if (HOLD.box && e.key === "Escape") { dropAsk(); return true; } return !!HOLD.box;
}
function dropPendingAvatar(){ if (PEDIT.photoPath && PEDIT.photoPath !== PROFILE.photoPath) removeFile(PEDIT.photoPath); }
async function avatarSource(file){
  try { return await decodeImage(file); } catch (e) { if (!isHeic(file)) throw e; return await decodeImage(await heicToJpeg(file)); }
}
// Drag to move, pinch / wheel / slider to zoom, inside a round frame. Resolves a square JPEG blob, or null if cancelled.
// Same frame, wide and square-cornered, for the profile background (opts.aspect = width / height).
function cropAvatar(img, opts){
  opts = opts || {};
  const aspect = opts.aspect || 1, round = aspect === 1 && !opts.logo; let back = "#0e0b0c";
  return new Promise(resolve => {
    const W = img.width || img.naturalWidth, H = img.height || img.naturalHeight;
    const VW = Math.round(Math.min(round ? 300 : 360, window.innerWidth / (Number(settingsOf(PROFILE).textSize) || 1) - 72)), VH = Math.round(VW / aspect);
    const base = Math.max(VW / W, VH / H), MAXZ = 5, MINZ = opts.logo ? Math.min(VW / W, VH / H) * .86 / base : 1; // a logo can shrink until all of it fits
    let z = MINZ, ox = 0, oy = 0;
    const root = document.createElement("div"); root.className = "cropmodal";
    root.innerHTML = `<div class="cropbox" role="dialog" aria-modal="true" aria-label="Position your photo"><h3>${opts.title || "Position your photo"}</h3>
      <div class="cropview" style="width:${VW}px;height:${VH}px"><canvas width="${VW * 2}" height="${VH * 2}"></canvas><div class="cropring${round ? "" : " wide"}"></div></div>
      <label class="cropzoom"><span class="lbl">Zoom</span><input type="range" min="${MINZ}" max="${MAXZ}" step="0.01" value="${MINZ}" aria-label="Zoom"></label>${opts.logo ? `<div class="seg cropback" role="group" aria-label="Behind the logo"><button type="button" data-cback="#0e0b0c" aria-pressed="true">Dark behind</button><button type="button" data-cback="#ece4d4" aria-pressed="false">Light behind</button></div>` : ""}
      <div class="ro">Drag the photo to move it. Pinch or slide to zoom.</div>
      <div class="cropbtns"><button class="btn ghost" data-cc>Cancel</button><button class="btn red" data-cok>${opts.ok || "Use photo"}</button></div></div>`;
    document.body.appendChild(root);
    const cv = root.querySelector("canvas"), ctx = cv.getContext("2d"), rng = root.querySelector("input[type=range]");
    const clamp = () => { const s = base * z, hw = W * s / 2, hh = H * s / 2; const mx = Math.abs(hw - VW / 2), my = Math.abs(hh - VH / 2); ox = Math.max(-mx, Math.min(mx, ox)); oy = Math.max(-my, Math.min(my, oy)); };
    const paint = (c, w, h) => { const k = w / VW, s = base * z * k; c.fillStyle = opts.logo ? back : "#000"; c.fillRect(0, 0, w, h); c.imageSmoothingQuality = "high"; c.drawImage(img, w / 2 - W * s / 2 + ox * k, h / 2 - H * s / 2 + oy * k, W * s, H * s); };
    const draw = () => { clamp(); paint(ctx, VW * 2, VH * 2); };
    const zoomTo = (nz, cx = 0, cy = 0) => { nz = Math.max(MINZ, Math.min(MAXZ, nz)); const r = nz / z; ox = cx + (ox - cx) * r; oy = cy + (oy - cy) * r; z = nz; rng.value = z; draw(); };
    const pts = new Map(); let last = null;
    const rel = e => { const b = cv.getBoundingClientRect(); return [e.clientX - b.left - VW / 2, e.clientY - b.top - VH / 2]; };
    cv.addEventListener("pointerdown", e => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, rel(e)); last = null; });
    cv.addEventListener("pointermove", e => {
      if (!pts.has(e.pointerId)) return; const prev = pts.get(e.pointerId), cur = rel(e); pts.set(e.pointerId, cur);
      if (pts.size === 1) { ox += cur[0] - prev[0]; oy += cur[1] - prev[1]; draw(); return; }
      const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (last) zoomTo(z * d / last, mid[0], mid[1]); last = d;
    });
    const up = e => { pts.delete(e.pointerId); last = null; };
    cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
    cv.addEventListener("wheel", e => { e.preventDefault(); const [cx, cy] = rel(e); zoomTo(z * Math.exp(-e.deltaY / 400), cx, cy); }, { passive: false });
    rng.addEventListener("input", () => zoomTo(Number(rng.value)));
    const done = blob => { document.removeEventListener("keydown", key, true); root.remove(); resolve(blob); };
    const key = e => { if (e.key === "Escape") { e.stopPropagation(); done(null); } };
    document.addEventListener("keydown", key, true);
    root.querySelectorAll("[data-cback]").forEach(b => b.onclick = () => { back = b.dataset.cback; root.querySelectorAll("[data-cback]").forEach(x => x.setAttribute("aria-pressed", String(x === b))); draw(); });
    root.querySelector("[data-cc]").onclick = () => done(null);
    root.querySelector("[data-cok]").onclick = () => {
      const ow = opts.outW || 400, oh = Math.round(ow / aspect), c = document.createElement("canvas"); c.width = ow; c.height = oh;
      paint(c.getContext("2d"), ow, oh); c.toBlob(b => done(b), "image/jpeg", 0.86);
    };
    draw();
  });
}
const COVER_ASPECT = 3;   // profile background is shown at 3:1 everywhere, so what you frame is what people see
async function uploadCover(file){
  if (!PEDIT) return;
  const e = PEDIT; keepEdit();
  let blob;
  try {
    const img = file instanceof Blob ? await avatarSource(file) : file;
    if (file instanceof Blob) e.coverSrc = img;
    blob = await cropAvatar(img, { aspect: COVER_ASPECT, outW: 1500, title: "Position your background", ok: "Use background" });
  } catch (e) { console.error(e); toast("Couldn't open that image. Try a JPG or PNG.", 4000); return; }
  if (!blob || PEDIT !== e) return;
  e.coverBusy = true; redrawEdit();
  try {
    const path = `users/${ME.uid}/cover-${rid()}.jpg`, r = sref(storage, path);
    await uploadBytes(r, blob, { contentType: blob.type || "image/jpeg", cacheControl: "public,max-age=31536000" });
    const url = await getDownloadURL(r); if (PEDIT !== e) return removeFile(path); // they left meanwhile
    if (e.coverPath && e.coverPath !== PROFILE.coverPath) removeFile(e.coverPath);
    e.coverURL = url; e.coverPath = path;
  } catch (err) { console.error(err); toast("Couldn't use that image. Try a JPG or PNG.", 4000); }
  if (PEDIT === e) { e.coverBusy = false; redrawEdit(); }
}
async function uploadAvatar(file){
  if (!PEDIT) return;
  const e = PEDIT; keepEdit();
  let blob;
  try {
    const img = file instanceof Blob ? await avatarSource(file) : file;
    if (file instanceof Blob) e.avSrc = img;
    blob = await cropAvatar(img);
  } catch (e) { console.error(e); toast("Couldn't open that image. Try a JPG or PNG.", 4000); return; }
  if (!blob || PEDIT !== e) return;
  e.busy = true; redrawEdit();
  try {
    const path = `users/${ME.uid}/avatar-${rid()}.jpg`, r = sref(storage, path);
    await uploadBytes(r, blob, { contentType: "image/jpeg", cacheControl: "public,max-age=31536000" });
    const url = await getDownloadURL(r); if (PEDIT !== e) return removeFile(path); // they left meanwhile
    dropPendingAvatar(); e.photoURL = url; e.photoPath = path;
  } catch (err) { console.error(err); toast(err && err.code === "storage/unauthorized" ? "Upload blocked: check the Storage rules" : "Couldn't use that image. Try a JPG or PNG.", 4000); }
  if (PEDIT === e) { e.busy = false; redrawEdit(); }
}
const HANDLE_COOLDOWN_DAYS = 30;
// Date the next username change is allowed, or "" if it's allowed now.
function handleLock(){
  const t = PROFILE && PROFILE.handleChangedAt; if (!t) return "";
  const ms = typeof t.toMillis === "function" ? t.toMillis() : Number(t) || Date.parse(t) || 0; if (!ms) return "";
  const next = ms + HANDLE_COOLDOWN_DAYS * 864e5;
  return Date.now() < next ? new Date(next).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "";
}
// The form as it would be saved. PEDIT.was is the same thing from when the form opened: only what's different gets written,
// so an edit from another phone isn't undone by a field you didn't touch.
function editPatch(e){
  const favBands = ((seen) => e.favBands.map(b => String(b || "").trim().slice(0, 40)).filter(b => b && !seen.has(b.toLowerCase()) && seen.add(b.toLowerCase())))(new Set()).slice(0, 5);
  return { tagShow: e.tagShow === "handle" ? "handle" : "name", name: (e.name || "").trim(), bio: (e.bio || "").trim().slice(0, 140), favBands, favVenue: (e.favVenue || "").trim().slice(0, 60), photoURL: e.photoURL || "", photoPath: e.photoPath || "", coverURL: e.coverURL || "", coverPath: e.coverPath || "" };
}
// Top 5 edited on two phones at once: the spots you changed are yours, the others stay as they are now.
function mergeTop(was, mine, now){
  const seen = new Set();
  return [0, 1, 2, 3, 4].map(i => (mine[i] || "") !== (was[i] || "") ? mine[i] : now[i]).filter(b => b && !seen.has(b.toLowerCase()) && seen.add(b.toLowerCase()));
}
// Read and written in one go, so two saves in the same moment both count. Offline there's nothing to compare with: save as is.
async function saveTop(patch, was){
  const me = doc(fdb, "users", ME.uid), put = now => { patch.favBands = mergeTop(was, patch.favBands, favList(now)); patch.favBand = patch.favBands[0] || ""; };
  const mine = patch.favBands; put(PROFILE);
  if (navigator.onLine === false) return updateDoc(me, patch);
  try { await runTransaction(fdb, async t => { const d = await t.get(me); patch.favBands = mine; put(d.data()); t.update(me, patch); }); }
  catch (e) { if (e && e.code === "permission-denied") throw e; await updateDoc(me, patch); }
}
/* A picture you replaced or took off is deleted, but only when your account as it is now doesn't use it: another phone may have put it
   back meanwhile. */
async function dropOldPictures(paths){
  const old = paths.filter(Boolean); if (!old.length) return; let now = PROFILE;
  try { const d = await getDoc(doc(fdb, "users", ME.uid)); if (d.exists()) now = d.data(); } catch (_) {} // no answer: go by what this phone knows
  for (const p of old) if (now && p !== now.photoPath && p !== now.coverPath) removeFile(p);
}
async function saveProfileEdit(){
  const e = PEDIT, name = (e.name || "").trim(); if (e.saving) return;
  if (!name) { toast("Add your name"); return; }
  const now = editPatch(e), patch = { nameNote: Date.now() };
  for (const k of Object.keys(now)) if (stable(now[k]) !== stable(e.was[k])) patch[k] = now[k];
  const h = String(e.handle || "").trim().replace(/^@/, "").toLowerCase(), oldH = PROFILE.handle;
  const changing = h && h !== oldH;
  if (changing && handleLock()) { toast(`You can change your username again on ${handleLock()}`, 4000); return; }
  if (changing && !HANDLE_RE.test(h)) { toast("Usernames are 3–20 lowercase letters, numbers or _", 4000); return; }
  if (patch.favBands) { if (changing) patch.favBands = mergeTop(e.was.favBands, patch.favBands, favList(PROFILE)); patch.favBand = patch.favBands[0] || ""; } // older app versions read favBand
  // Read before the save starts: once it does, watchMe swaps PROFILE for the new version and the old paths are gone.
  const old = ["photoPath", "coverPath"].filter(k => k in patch && PROFILE[k] !== patch[k]).map(k => PROFILE[k]);
  const btn = $("#modalRoot [data-psave]"); e.saving = Date.now(); if (btn) btn.disabled = true;
  try {
    if (changing) {
      // The account is keyed by uid everywhere (friends, tags, family), so only the lookup changes.
      // The old handle doc is kept so it still resolves to this account and nobody else can grab it.
      const taken = await getDoc(doc(fdb, "handles", h));
      if (taken.exists() && taken.data().uid !== ME.uid) { toast(`@${h} is taken. Try another.`, 4000); return; }
      const ts = Date.now();
      const b = writeBatch(fdb);
      if (!taken.exists()) b.set(doc(fdb, "handles", h), { uid: ME.uid });
      b.update(doc(fdb, "users", ME.uid), { ...patch, handle: h, handleChangedAt: ts, prevHandles: arrayUnion(oldH) });
      await b.commit();
      Object.assign(patch, { handle: h, handleChangedAt: ts, prevHandles: [...new Set([...(PROFILE.prevHandles || []), oldH])] });
    } else if (patch.favBands) await saveTop(patch, e.was.favBands);
    else await updateDoc(doc(fdb, "users", ME.uid), patch);
    if (!(PROFILE.nameNote > patch.nameNote)) Object.assign(PROFILE, patch); // newer: another phone saved after this one, and that's already here
    dropOldPictures(old);
    if (PEDIT === e) { PEDIT = null; $("#modalRoot").innerHTML = ""; }
    $("#acct").innerHTML = avatar(PROFILE.photoURL, PROFILE.name);
    toast(changing ? `You're now @${patch.handle}` : "Profile saved"); renderTab(); syncSearchFields(); schedulePublish(true); cacheProfile();
  } catch (err) { handleWriteErr(err); }
  finally { e.saving = 0; if (btn) btn.disabled = false; }
}

// Every photo and video someone added (not posters), newest show first, as one grid.
function mediaGrid(shows, owner, empty, title = "No photos yet"){
  const list = [];
  for (const s of [...shows].filter(x => !isUpcoming(x)).sort((a, b) => (b.date || "").localeCompare(a.date || ""))) for (const it of items(s, "photos")) list.push({ it, show: s, kind: "photos", owner });
  VIEW_LIST = list;
  if (!list.length) return `<div class="empty"><h3>${title}</h3><div>${empty}</div></div>`;
  return `<div class="ro" style="margin:2px 0 8px">${list.length} photo${list.length > 1 ? "s" : ""} and video${list.length > 1 ? "s" : ""} from ${(n => `${n} show${n > 1 ? "s" : ""}`)(new Set(list.map(e => e.show.id)).size)}</div><div class="gal pgal">${list.map((e, i) => tile(e.it, { i, tag: headline(e.show) })).join("")}</div>`;
}
// Shows you both rated: how your skulls compare with theirs.
function ratingVs(nights, f){
  const pairs = nights.map(({ m, o }) => [Number(m.rating), Number(o.rating)]).filter(p => p[0] > 0 && p[1] > 0);
  if (!pairs.length) return "";
  const a = pairs.reduce((n, p) => n + p[0], 0) / pairs.length, b = pairs.reduce((n, p) => n + p[1], 0) / pairs.length, same = pairs.filter(p => p[0] === p[1]).length;
  const who = esc(personLabel(f.uid, "@" + f.handle)), d = a - b;
  return `<div class="sect rcmp" style="margin-top:0"><h3>Ratings vs ${who}</h3><div class="ro">On ${pairs.length} show${pairs.length > 1 ? "s" : ""} you both rated:</div>
    <div class="rrow you"><span>You</span><span></span><b>${a.toFixed(1)}</b></div><div class="rrow crew"><span>${who}</span><span></span><b>${b.toFixed(1)}</b></div>
    <div class="ro" style="margin-top:6px">${Math.abs(d) < 0.25 ? "You two rate shows about the same." : d > 0 ? "You're the easier crowd." : `${who} is the easier crowd.`} Exact match on ${same} of ${pairs.length}.</div></div>`;
}
// Bands you've both seen, once each however either of you spells them ("The Ghost Inside" and "Ghost Inside").
function sharedBands(theirs){
  const mine = new Set(S.shows.filter(countsAsShow).flatMap(counted).map(bandKey)), out = new Map();
  for (const b of counts(theirs.filter(countsAsShow).flatMap(counted))) { const k = bandKey(b.name); if (mine.has(k) && !out.has(k)) out.set(k, b.name); }
  return [...out.values()];
}
// The next night you're both going to, tonight included. Only when each of you lets the other see upcoming shows
// (theirs is already applied to f.shows). Opens your copy.
const nextTogetherOf = (f, tog) => (canSee(MY(), "upcoming", f) && tog.next[0]) || null;
function nextTogether(x){
  if (!x) return ""; const s = x.m, n = daysTo(s.date), named = [x.m, x.o].find(y => isFest(y) && y.festName) || s, end = [lastDayOf(x.m), lastDayOf(x.o)].sort()[1]; // a festival's name and last day, if either of you has them
  return `<button class="nxtog" data-open="${esc(s.id)}"><span class="nxt"><span class="lbl">${n < 0 ? "Together right now" : "Next one together"}</span><b>${esc(headline(named) || "Show")}</b><span class="ro">${esc(s.venue || "Venue unknown")}</span><span class="ro">${esc(dateRange({ date: s.date, endDate: end }))}</span></span>
    <span class="chip up">${n < 0 ? "On now" : !n ? "Tonight" : n === 1 ? "Tomorrow" : `In ${n} days`}</span></button>`;
}
/* A crew mate's page: everything they let you see of their log. v is the open tab. The buttons that change something
   (tags, Crew Family, Remove, Block) are added around it by renderFriend, so "View public profile", Crew shows this very page:
   f is then you (f.preview), and what compares you with yourself is left out. */
function friendPage(f, v){
  const pv = !!f.preview, tabs = [["shows", "Shows"], ["media", "Photos"], ...(pv ? [] : [["together", "Together"], ["bands", "Bands"]])]; if (!tabs.some(([k]) => k === v)) v = "shows";
  const theirs = f.shows || [], who = esc(f.name || "@" + f.handle), tog = pv ? { past: [], next: [] } : nightsBoth(f), shared = pv ? [] : sharedBands(theirs), wear = wearOfFriend(f), soon = nextTogetherOf(f, tog), row = s => ticket(s, {}, { friend: f.uid });
  const top = { uid: f.uid, name: f.name, handle: f.handle, photo: f.photo, cover: f.cover || "", bio: f.bio, favBands: favList(f), favVenue: f.favVenue || "", patches: wear.patches, shows: theirs };
  let body = "";
  if (f.err) body = `<div class="empty"><h3>Locked</h3><div>${esc(f.err)}</div></div>`;
  else if (v === "media") { const shut = (pv || f.live) && !canSee(settingsOf(f), "photos", f);
    body = mediaGrid(theirs, f.uid, shut ? (pv ? "You keep photos private from your crew." : `${who} keeps photos private.`) : pv ? "Photos and videos you add to your shows go here." : `${who} hasn't added photos or videos yet.`, shut ? "Photos are private" : undefined); }
  else if (v === "together") body = (tog.past.length ? ratingVs(tog.past, f) : `<div class="empty"><h3>No shows together yet</h3><div>${tog.next.length ? "Your first one is coming up." : "Shows match when you both logged the same date and venue or band."}</div></div>`)
    + dateList(tog.next.map(x => x.o), tog.past.map(x => x.o), s => row(s) + togetherTagRow(s, f), f.uid + "|together", "Coming up together");
  else if (v === "bands") body = `<div class="lbl" style="margin:10px 0 6px">Bands you've both seen</div>` + (shared.length ? `<div class="tagrow">${shared.map(b => `<button class="tagbtn shband" data-bandp="${esc(b)}">${esc(b)}</button>`).join("")}</div>` : `<div class="ro">No bands you've both seen yet.</div>`);
  else body = theirs.length ? dateList(...byDate(theirs), row, f.uid + "|shows") : `<div class="empty"><h3>Nothing logged</h3><div>${pv ? "Your crew will see your shows here once you log some." : `${who} hasn't logged any shows yet.`}</div></div>`;
  return `${f.err ? `<section class="prof">${profileTop(top, false, f)}</section>` : profileBlock(top, false, f, { ...(pv ? {} : { together: tog.past.length, shared: shared.length }), under: nextTogether(soon) + madeBlock(wear.pins, theirs, { uid: f.uid }), skip: soon && soon.o })}
    ${f.err ? "" : top5Friend(f)}
    <div class="seg big cvseg" role="group" aria-label="View">${tabs.map(([k, l]) => `<button data-crewview="${k}" aria-pressed="${v === k}">${l}</button>`).join("")}</div>
    ${body}`;
}
function renderFriend(f){
  ensureFriendFull(f.uid); loadWear(f);
  ($("#crewProf") || $("#view")).innerHTML = `<div class="crew">
    <button class="backlink" data-crewback>‹ The crew</button>
    ${friendPage(f, S.crewView || "shows")}
    ${f.err ? "" : pastTagsBlock(f)}
    ${familyBlock(f)}
    <div style="margin-top:18px">${S.unfriendConfirm && f.family ? leaveNote(f.uid) : ""}<button class="btn warn" data-unfriend="${esc(f.uid)}">${S.unfriendConfirm ? "Tap again to remove from crew" : "Remove from crew"}</button></div>
    ${safetyRow(f.uid, f.handle)}
  </div>`;
  autoMore("[data-datemore]");
}

// Invite text with a link that carries your username; the new account sends you a crew request after sign-up.
const inviteLink = () => `https://thepitlog.com/?invite=${encodeURIComponent(PROFILE.handle)}`;
const inviteText = () => `Join me on Pit Log 🤘 It's a free concert tracker for metal, rock and punk shows. Log every show you've been to, rate the pit, and see which ones we went to together. Sign up here and you'll be in my crew (I'm @${PROFILE.handle}): ${inviteLink()}`;
function openInvite(){
  const root = $("#modalRoot"), canShare = !!navigator.share;
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Invite a friend"><div class="mbox">
    <h3>Invite a friend</h3>
    <label class="field"><span class="lbl">Your message (edit it if you want)</span><textarea id="invMsg" rows="6">${esc(inviteText())}</textarea></label>
    <div class="invbtns"><a class="btn red" id="invSms" href="#">Send as text</a>${canShare ? `<button class="btn" data-invshare>More apps…</button>` : ""}<button class="btn" data-invcopy>Copy</button></div>
    <div class="ro">When they sign up from this link, you'll get their crew request to accept. Anyone can still find you as @${esc(PROFILE.handle)}.</div>
    <div class="mbtns"><button class="btn ghost" data-invclose>Done</button></div></div></div>`;
  const msg = () => $("#invMsg").value.trim() || inviteText();
  const sms = root.querySelector("#invSms");
  const setSms = () => { sms.href = (/iphone|ipad/i.test(navigator.userAgent) ? "sms:&body=" : "sms:?body=") + encodeURIComponent(msg()); };
  setSms(); $("#invMsg").addEventListener("input", setSms);
  root.querySelector("[data-invclose]").onclick = () => { root.innerHTML = ""; };
  root.querySelector("[data-invcopy]").onclick = () => (navigator.clipboard ? navigator.clipboard.writeText(msg()) : Promise.reject()).then(() => toast("Invite copied. Paste it in any chat."), () => toast("Couldn't copy. Press and hold the message to copy it.", 4000));
  const sh = root.querySelector("[data-invshare]");
  if (sh) sh.onclick = async () => { try { await navigator.share({ text: msg() }); } catch (_) {} };
}
function crewClick(t){
  if (t.hasAttribute("data-invite")) { openInvite(); return true; }
  if (t.hasAttribute("data-crewadd")) { openCrewAdd(); return true; }
  if (t.dataset.crewsort) { S.crewSort = t.dataset.crewsort; document.querySelectorAll("[data-crewsort]").forEach(x => x.setAttribute("aria-pressed", String(x === t))); const l = $("#crewlist"); if (l) l.innerHTML = crewRows(friendList()); return true; }
  if (t.hasAttribute("data-tagsgo")) { S.tab = "inbox"; renderTab(); window.scrollTo(0, 0); return true; }
  if (t.dataset.mtyes) { answerMediaTag(t.dataset.mtyes, true); return true; }
  if (t.dataset.mtno) { answerMediaTag(t.dataset.mtno, false); return true; }
  if (t.dataset.tagyes) { answerTag(t.dataset.tagyes, true); return true; }
  if (t.dataset.tagno) { answerTag(t.dataset.tagno, false); return true; }
  if (t.hasAttribute("data-copyhandle")) { const h = "@" + PROFILE.handle; (navigator.clipboard ? navigator.clipboard.writeText(h) : Promise.reject()).then(() => toast("Copied " + h), () => toast("Your username is " + h, 4000)); return true; }
  if (t.dataset.accept) { const r = REQ.in.find(x => x.id === t.dataset.accept); if (r) acceptRequest(r); return true; }
  if (t.dataset.decline) { removeRequest(t.dataset.decline); return true; }
  if (t.dataset.friend) { S.crewSel = t.dataset.friend; S.crewView = "shows"; S.moreKey = ""; S.unfriendConfirm = false; S.famConfirm = false; renderCrew(); window.scrollTo(0, 0); return true; }
  if (t.hasAttribute("data-crewback")) { S.crewSel = null; renderCrew(); return true; }
  if (t.dataset.crewview) { S.crewView = t.dataset.crewview; S.tab === "search" ? renderPublicProfile(ME.uid) : renderCrew(); return true; } // search: your own preview
  if (t.dataset.taglink) { const [uid, name] = splitKey(t.dataset.taglink); linkName(name, uid); return true; }
  if (t.dataset.tagunlink) { const [uid, name] = splitKey(t.dataset.tagunlink); unlinkName(name, uid); return true; }
  if (t.dataset.tagadd) { const [uid, id] = splitKey(t.dataset.tagadd); addTaggedShow(uid, id, false); return true; }
  if (t.dataset.tagfull) { const [uid, id] = splitKey(t.dataset.tagfull); addTaggedShow(uid, id, true); return true; }
  if (t.dataset.tagdis) { dismissTag(t.dataset.tagdis); return true; }
  if (t.dataset.famprop) { setFamily(t.dataset.famprop, "pending"); return true; }
  if (t.dataset.famok) { setFamily(t.dataset.famok, "active"); return true; }
  if (t.dataset.famno) { setFamily(t.dataset.famno, "off"); return true; }
  if (t.dataset.famleave) { if (!S.famConfirm) { S.famConfirm = true; S.unfriendConfirm = false; if (S.blockConfirm) { S.blockConfirm = null; $("#toastRoot").innerHTML = ""; } renderCrew(); return true; } S.famConfirm = false; setFamily(t.dataset.famleave, "off"); return true; }
  if (t.dataset.block) { blockUser(t.dataset.block); return true; }
  if (t.dataset.unblock) { unblockUser(t.dataset.unblock); return true; }
  if (t.dataset.report) { reportUser(t.dataset.report); return true; }
  if (t.dataset.unfriend) {
    if (!S.unfriendConfirm) { S.unfriendConfirm = true; S.famConfirm = false; if (S.blockConfirm) { S.blockConfirm = null; $("#toastRoot").innerHTML = ""; } renderCrew(); return true; }
    const uid = t.dataset.unfriend; S.unfriendConfirm = false; S.crewSel = null;
    for (const r of REQ.in.concat(REQ.out)) if (r.from === uid || r.to === uid) removeRequest(r.id);
    toast("Removed from your crew"); return true;
  }
  return false;
}
document.addEventListener("submit", e => {
  if (e.target.id === "addForm") { e.preventDefault(); S.crewAdd = $("#addHandle").value; sendRequest(S.crewAdd); }
  if (e.target.id === "setupForm") { e.preventDefault(); saveProfile(); }
});
document.addEventListener("input", e => { if (e.target.id === "addHandle" || e.target.id === "crewAddHandle") S.crewAdd = e.target.value;
  if (e.target.id === "crewQ") { S.crewQ = e.target.value; const l = $("#crewlist"); if (l) l.innerHTML = crewRows(friendList()); } });


/* ---------- Linked sites: MerchBabes ---------- */
const MB_SETTINGS = "https://merchbabes.com/me/settings#pitlog";
async function loadMbStatus(){
  const box = $("#mbBox"); if (!box) return;
  let j = null; try { j = await callAccount("mbStatus"); } catch (_) {}
  if (!$("#mbBox")) return;
  if (!j) { box.innerHTML = `<div class="ro">Couldn't check right now. Try again in a minute.</div>`; return; }
  box.innerHTML = j.linked
    ? `<div class="setrow"><span class="st"><b>Linked</b><span class="ro">Since ${esc(fmtDate(new Date(j.at || Date.now()).toISOString().slice(0, 10)))}. New and edited shows sync both ways.</span></span><button class="btn sm warn" data-mbunlink>Unlink</button></div>`
    : `<div class="setrow"><span class="st"><b>Not linked</b><span class="ro">Linking starts on MerchBabes. Sign in there with the same email you use here (${esc((ME && ME.email) || "your Pit Log email")}), then open Settings → Pit Log → Connect.</span></span><a class="btn sm" href="${MB_SETTINGS}" target="_blank" rel="noopener">Open MerchBabes ↗</a></div>`;
}
async function mbUnlink(btn){
  if (btn.dataset.sure !== "1") { btn.dataset.sure = "1"; btn.textContent = "Tap again to unlink"; setTimeout(() => { if (btn.isConnected) { btn.dataset.sure = ""; btn.textContent = "Unlink"; } }, 4000); return; }
  btn.disabled = true;
  try { await callAccount("mbUnlink"); toast("Unlinked from MerchBabes. Shows already in your log stay."); } catch (_) { toast("Couldn't unlink. Try again."); }
  loadMbStatus();
}

/* ---------- Reports and moderation (admin only) ---------- */
async function renderModeration(){
  const shell = body => { $("#view").innerHTML = `<div class="crew setscreen modr"><button class="backlink" data-admin>‹ Admin</button><section class="sect"><h2 class="seth">Reports and moderation</h2>${body}</section></div>`; };
  shell(`<div class="ro">Loading…</div>`);
  let r; try { r = await callAccount("adminReports"); } catch (e) { if (S.tab === "moderation") shell(`<div class="ro">Couldn't load reports: ${esc(e.message || e)}</div>`); return; }
  if (S.tab !== "moderation") return;
  const who = (u, lbl) => `<div class="prow">${avatar(u.photo, u.name)}<div class="pt"><div class="nm">${esc(u.name || u.handle)}${u.suspended ? ` <span class="chip tagno">Suspended</span>` : ""}</div><div class="hd">@${esc(u.handle)}${lbl ? ` · ${lbl}` : ""}</div></div></div>`;
  const reps = r.reports || [], sus = r.suspended || [];
  shell(`<div class="ro">Reports people sent from profiles. <b>Suspend</b> signs them out and blocks sign-in until you unsuspend. <b>Remove photo</b> clears their profile picture. <b>Dismiss</b> closes the report without action.</div>
    <h3 style="margin-top:16px">Open reports <span class="lbl">${reps.length}</span></h3>
    ${reps.length ? reps.map(x => `<div class="mreport">
      ${who(x.target, x.count > 1 ? `${x.count} open reports` : "")}
      <div class="mrwhy"><b>${esc(x.reason)}</b>${x.note ? `: ${esc(x.note)}` : ""}${x.quote ? `<blockquote class="vquote repq">${esc(x.quote)}</blockquote>` : ""}<div class="ro">From @${esc(x.by.handle)}${x.at ? ` · ${esc(new Date(x.at).toLocaleString())}` : ""}</div></div>
      <div class="tagrow">${x.canDelete ? `<button class="btn sm" data-mod="deleteItem|${esc(x.target.uid)}|${esc(x.id)}">Delete what they wrote</button>` : ""}${x.target.suspended ? "" : `<button class="btn red sm" data-mod="suspend|${esc(x.target.uid)}|${esc(x.id)}">Suspend</button>`}${x.target.photo ? `<button class="btn sm" data-mod="clearPhoto|${esc(x.target.uid)}|${esc(x.id)}">Remove photo</button>` : ""}<button class="btn ghost sm" data-mod="dismiss|${esc(x.target.uid)}|${esc(x.id)}">Dismiss</button></div></div>`).join("") : `<div class="ro">Nothing open. 🤘</div>`}
    <h3 style="margin-top:20px">Suspended accounts <span class="lbl">${sus.length}</span></h3>
    ${sus.length ? sus.map(u => `<div class="mreport">${who(u, u.since ? "since " + esc(fmtDate(new Date(u.since).toISOString().slice(0, 10))) : "")}<div class="tagrow"><button class="btn sm" data-mod="unsuspend|${esc(u.uid)}|">Unsuspend</button></div></div>`).join("") : `<div class="ro">None.</div>`}`);
}
document.addEventListener("click", async e => {
  const b = e.target.closest && e.target.closest("[data-mod],[data-moderation]"); if (!b) return;
  if (b.hasAttribute("data-moderation")) { S.tab = "moderation"; renderTab(); window.scrollTo(0, 0); return; }
  const [act, target, id] = b.dataset.mod.split("|");
  if (act === "suspend" && !b.classList.contains("arm")) { b.classList.add("arm"); b.textContent = "Tap again to suspend"; setTimeout(() => { if (b.isConnected) { b.classList.remove("arm"); b.textContent = "Suspend"; } }, 4000); return; }
  b.disabled = true;
  try { const r = await callAccount("adminAct", { act, target, id }); if (r.error) throw new Error(r.error);
    toast({ suspend: "Suspended", unsuspend: "Unsuspended", clearPhoto: "Photo removed", dismiss: "Dismissed", deleteItem: "Deleted" }[act] || "Done"); renderModeration(); }
  catch (err) { b.disabled = false; toast("Couldn't do that: " + (err.message || err)); }
});

/* ---------- Spreadsheet export: one row per show ---------- */
async function downloadCsv(){
  const from = new Map(); try { const q = await getDocs(collection(fdb, "users", ME.uid, "private")); q.docs.forEach(d => { if (d.id.startsWith("tix_") && d.data().from) from.set(d.id.slice(4), String(d.data().from).trim()); }); } catch (_) {}
  const q = v => { const t = v == null ? "" : String(v); return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const head = ["Date", "Headliner", "Support", "Venue", "City", "Tour", "Status", "Rating", "Pit", "Ticket total", "Tickets", "Bought from", "Merch spend", "Went with", "Songs in setlist", "Moment to remember", "Notes"];
  const rows = sorted().map(s => { const lu = lineup(s), songs = Object.values(s.songs || {}).reduce((n, a) => n + (Array.isArray(a) ? a.length : 0), 0);
    return [s.date || "", lu[0] || "", lu.slice(1).join("; "), s.venue || "", s.city || "", s.tour || "", s.cancelled ? offWord(s.cancelled) : upOrToday(s) ? "Upcoming" : "Went", Number(s.rating) || "", Number(s.pit) || "", Number(s.ticketTotal) || "", Number(s.ticketQty) || "", from.get(s.id) || "", Number(s.merchSpend) || "", companions(s).join("; "), songs || "", s.highlight || "", s.notes || ""]; });
  const csv = "\ufeff" + [head, ...rows].map(r => r.map(q).join(",")).join("\r\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })); a.download = `pit-log-shows-${todayISO}.csv`; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  toast(`Downloaded ${rows.length} show${rows.length === 1 ? "" : "s"}`);
}

/* ---------- Live calendar link ---------- */
async function calGet(reset){
  const box = $("#calbox"); if (box) box.innerHTML = `<div class="ro">Getting your link…</div>`;
  let r; try { r = await callAccount("calFeed", reset ? { reset: true } : {}); } catch (e) { if (box) box.innerHTML = `<div class="ro">${esc(e.message || "Couldn't get the link")}</div><button class="btn" data-calget>Try again</button>`; return; }
  const url = r.url, webcal = url.replace(/^https:/, "webcal:"), g = `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`;
  if (box) box.innerHTML = `<div class="tagrow"><a class="btn red" href="${esc(g)}" target="_blank" rel="noopener">Add to Google Calendar</a><a class="btn" href="${esc(webcal)}">Apple / Outlook</a><button class="btn" data-calcopy="${esc(url)}">Copy link</button></div>
    <div class="ro" style="margin-top:6px">Calendar apps check for changes every few hours. <button class="linkbtn" data-calreset>Turn off this link and make a new one</button></div>`;
}
document.addEventListener("click", e => { const b = e.target.closest && e.target.closest("[data-calget],[data-calcopy],[data-calreset]"); if (!b) return;
  if (b.hasAttribute("data-calget")) calGet(false);
  else if (b.hasAttribute("data-calreset")) calGet(true);
  else if (b.dataset.calcopy) navigator.clipboard.writeText(b.dataset.calcopy).then(() => toast("Link copied"), () => toast("Couldn't copy. Press and hold the link instead.")); });
