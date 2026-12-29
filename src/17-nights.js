/* ---------- A night with your crew: extra tickets, show chat, cancelled shows ---------- */
const dayAfter = (iso, n) => L_addDaysISO(iso, n);
const lastDayOf = s => (s && s.endDate && s.endDate > s.date ? s.endDate : (s && s.date) || "");
const multiDay = s => !!(s && s.endDate && s.endDate > s.date);
// "Dec 28, 2026", or for more than one day "Dec 28 – 30, 2026", "Aug 30 – Sep 1, 2026", "Dec 31, 2026 – Jan 2, 2027".
function shortDates(s){ if (!multiDay(s)) return fmtDate(s.date); const a = parse(s.date), b = parse(s.endDate);
  return a.y !== b.y ? `${fmtDate(s.date)} – ${fmtDate(s.endDate)}` : `${MONTHS[a.m - 1]} ${a.d} – ${a.m === b.m ? "" : MONTHS[b.m - 1] + " "}${b.d}, ${b.y}`; }
// What a show that isn't over says on its card.
const aheadWord = s => isUpcoming(s) ? "Upcoming" : s.date === todayISO ? "Tonight" : "On now";
const upOrToday = s => !!(s && s.date && lastDayOf(s) >= todayISO);
// Your upcoming shows are hidden from your crew by your own setting: extra tickets couldn't reach anyone.
const crewSeesUpcoming = () => ["public", "crew"].includes(MY().upcoming);

/* ---------- Extra tickets ----------
   show.extra = { n, note, at, to } on your own upcoming show. Your crew sees it on the show, in the feed and on Home, and
   can tap "I want it" (ticketAsks/{owner__show}/u/{them}). You pick who gets it. No prices, seats or files. */
const extraOf = s => (s && s.extra && Number(s.extra.at) && upOrToday(s) && !s.cancelled ? s.extra : null);
const extraText = n => `${n} extra ticket${Number(n) === 1 ? "" : "s"}`;
const ASKS = new Map(); // "owner__show" -> [{uid, handle, name}] (your show) or [{you}] (theirs)
async function loadAsks(key, mine){
  try { if (mine) ASKS.set(key, (await getDocs(collection(fdb, "ticketAsks", key, "u"))).docs.map(d => d.data()));
    else { const d = await getDoc(doc(fdb, "ticketAsks", key, "u", ME.uid)); ASKS.set(key, d.exists() ? [d.data()] : []); } } catch (_) { ASKS.set(key, ASKS.get(key) || []); }
  const box = $("#extrabox"); if (box && draft && box.dataset.key === key) box.innerHTML = extraBody(draft, S.openFriend || ME.uid);
}
function extraBody(d, owner){
  const x = extraOf(d), key = owner + "__" + d.id, mine = owner === ME.uid, asks = ASKS.get(key) || [];
  if (mine) {
    if (!x) return `<button type="button" class="btn" data-exnew>I have an extra ticket</button><div class="ro">Tell your crew you've got a spare for this one.</div>`;
    const waiting = asks.filter(a => !(x.to || []).includes(a.uid) && !BLK.mine.has(a.uid)), gave = (x.to || []).map(u => FR[u] ? crewLabel(FR[u]) : "someone");
    return `<div class="exhead"><b>${x.n > 0 ? `You're offering ${extraText(x.n)}` : "Your extra ticket is taken"}</b>${x.note ? `<div class="ro">“${esc(x.note)}”</div>` : ""}${gave.length ? `<div class="ro">Went to ${esc(gave.join(", "))}</div>` : ""}</div>
      ${x.n > 0 ? (waiting.length ? waiting.map(a => `<div class="exask"><span>${avatar((FR[a.uid] || {}).photo, a.name || a.handle, "sm")} <b>${esc(personLabel(a.uid, "@" + a.handle))}</b> wants it</span><button type="button" class="btn red sm" data-exgive="${esc(a.uid)}">Give it to them</button></div>`).join("") : `<div class="ro">Nobody's asked yet. You'll get an alert when someone does.</div>`) : ""}
      <div class="tagrow">${x.n > 0 ? `<button type="button" class="btn sm" data-exnew>Change</button>` : ""}<button type="button" class="btn ghost sm" data-exoff>${x.n > 0 ? "Take it down" : "Clear this"}</button></div>`;
  }
  if (!x) return "";
  const f = FR[owner] || {}, yours = (x.to || []).includes(ME.uid), asked = asks.some(a => a.uid === ME.uid);
  return `<div class="exhead"><b>${yours ? `${esc(personLabel(owner, "They"))}'s extra ticket is yours 🤘` : x.n > 0 ? `${esc(personLabel(owner, "They"))} has ${extraText(x.n)}` : `${esc(personLabel(owner, "They"))}'s extra ticket is taken`}</b>${x.note ? `<div class="ro">“${esc(x.note)}”</div>` : ""}</div>
    ${yours ? `<div class="ro">Sort out the handoff between the two of you.</div>` : x.n > 0 ? (asked ? `<div class="tagrow"><span class="chip tog">You asked for it</span><button type="button" class="linkbtn" data-exunask>Never mind</button></div>` : `<div class="tagrow"><button type="button" class="btn red" data-exask>I want it</button></div>`) : ""}`;
}
function extraBox(d, owner){
  if (!d || d.id === "__new" || !upOrToday(d) || d.cancelled) return ""; const mine = owner === ME.uid; if (!mine && !extraOf(d)) return ""; if (mine && !friendList().length) return "";
  const key = owner + "__" + d.id; if (extraOf(d) && !ASKS.has(key)) { ASKS.set(key, []); loadAsks(key, mine); }
  return `<div class="extrabox${extraOf(d) ? " on" : ""}" id="extrabox" data-key="${esc(key)}">${extraBody(d, owner)}</div>`;
}
const redrawExtra = d => { const box = $("#extrabox"); if (box) { box.classList.toggle("on", !!extraOf(d)); box.innerHTML = extraBody(d, S.openFriend || ME.uid); } };
function extraModal(){
  const d = draft, root = $("#modalRoot"), x = extraOf(d) || { n: 1, note: "" }; let n = Math.max(1, Number(x.n) || 1);
  if (!crewSeesUpcoming()) { toast("Your crew can't see your upcoming shows right now. Set Upcoming shows to Crew only in Settings → Privacy first.", 5000); return; }
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Extra ticket"><div class="mbox">
    <h3>Extra ticket</h3><div class="ro"><b class="bone">${esc(headline(d) || "A show")}</b> · ${esc([fmtDate(d.date), d.venue].filter(Boolean).join(" · "))}</div>
    <div class="field"><span class="lbl">How many extra?</span><div class="stepper"><button type="button" class="btn" data-exn="-1" aria-label="One fewer">−</button><b class="num" id="exN" aria-live="polite">${n}</b><button type="button" class="btn" data-exn="1" aria-label="One more">+</button></div></div>
    <label class="field"><span class="lbl">Note (optional)</span><input id="exNote" maxlength="140" value="${esc(x.note || "")}" placeholder="Ex: GA floor, face value"></label>
    <div class="ro">Everyone in your crew gets an alert. Don't post barcodes, order numbers or account details.</div>
    <div class="mbtns"><button type="button" class="btn ghost" data-exx>Cancel</button><button type="button" class="btn red" data-exgo>Tell my crew</button></div></div></div>`;
  root.onclick = async e => {
    const b = e.target.closest("button"); if (!b) return; const close = () => { root.innerHTML = ""; root.onclick = null; };
    if (b.dataset.exn) { n = Math.min(8, Math.max(1, n + Number(b.dataset.exn))); $("#exN").textContent = n; return; }
    if (b.hasAttribute("data-exx")) return close();
    if (!b.hasAttribute("data-exgo")) return; b.disabled = true;
    const old = extraOf(d), note = ($("#exNote").value || "").trim().slice(0, 140), more = !old || n > Number(old.n || 0);
    const extra = { n, note, at: more ? Date.now() : old.at, to: old ? old.to || [] : [] }; // only a new or bigger offer alerts the crew again
    try { await saveExtra(d, extra); close(); toast(more ? "Your crew has been told" : "Updated"); } catch (err) { b.disabled = false; handleWriteErr(err); }
  };
}
async function saveExtra(d, extra){
  await updateDoc(myShow(d.id), { extra }); const s = S.shows.find(x => x.id === d.id); if (s) s.extra = extra; if (draft && draft.id === d.id) draft.extra = extra;
  const key = ME.uid + "__" + d.id; if (extra) loadAsks(key, true); redrawExtra(draft || d);
}
document.addEventListener("click", async e => {
  const t = e.target.closest && e.target.closest("[data-exnew],[data-exoff],[data-exgive],[data-exask],[data-exunask],[data-offgone],[data-offkeep],[data-offmark],[data-offmove]"); if (!t || t.closest("#modalRoot") || !draft) return;
  const d = draft, owner = S.openFriend || ME.uid, key = owner + "__" + d.id;
  try {
    if (t.hasAttribute("data-exnew")) return extraModal();
    if (t.hasAttribute("data-exoff")) { t.disabled = true; await saveExtra(d, null); toast("Taken down"); return; }
    if (t.dataset.exgive) { t.disabled = true; const x = extraOf(d); if (!x) return; await saveExtra(d, { ...x, n: Math.max(0, x.n - 1), to: [...new Set([...(x.to || []), t.dataset.exgive])].slice(-8) }); toast(`Told ${FR[t.dataset.exgive] ? crewLabel(FR[t.dataset.exgive]) : "them"} it's theirs`); return; }
    if (t.hasAttribute("data-exask")) { t.disabled = true; const me = { uid: ME.uid, name: PROFILE.name || "", handle: PROFILE.handle || "" }; await setDoc(doc(fdb, "ticketAsks", key, "u", ME.uid), { ...me, at: serverTimestamp() }); ASKS.set(key, [me]); redrawExtra(d); toast(`${FR[owner] ? crewLabel(FR[owner]) : "They"} will get an alert`); return; }
    if (t.hasAttribute("data-exunask")) { await deleteDoc(doc(fdb, "ticketAsks", key, "u", ME.uid)); ASKS.set(key, []); redrawExtra(d); return; }
    // Cancelled shows
    if (t.hasAttribute("data-offgone")) { await del(); return; }
    if (t.dataset.offmove) { const patch = { date: t.dataset.offmove, cancelled: null, stillOn: null, ...(d.endDate ? { endDate: "" } : {}) }; t.disabled = true; await updateDoc(myShow(d.id), patch); const s = S.shows.find(x => x.id === d.id); for (const o of [s, draft]) if (o) Object.assign(o, patch); renderSheet(); pushShared({ ...d, ...patch }); toast(`Moved to ${fmtDate(patch.date)}`); return; }
    if (t.hasAttribute("data-offkeep")) { const st = d.cancelled && (d.cancelled.status === "moved" ? "moved " + d.cancelled.to : d.cancelled.status); await updateDoc(myShow(d.id), { cancelled: null, stillOn: st || "cancelled" }); const s = S.shows.find(x => x.id === d.id); for (const o of [s, draft]) if (o) { o.cancelled = null; o.stillOn = st; } renderSheet(); toast("Got it. It's back on your calendar."); return; }
    if (t.hasAttribute("data-offmark")) {
      if (!t.classList.contains("arm")) { t.classList.add("arm"); t.textContent = "Tap again: it's cancelled"; setTimeout(() => { if (t.isConnected) { t.classList.remove("arm"); t.textContent = "Show cancelled?"; } }, 4000); return; }
      const cancelled = { status: "cancelled", at: Date.now(), src: "me" }; await updateDoc(myShow(d.id), { cancelled }); const s = S.shows.find(x => x.id === d.id); for (const o of [s, draft]) if (o) o.cancelled = cancelled; SHOW_MENU = false; renderSheet(); toast("Marked cancelled. Crew with this show will be told.", 3500);
    }
  } catch (err) { t.disabled = false; handleWriteErr(err); }
});
/* ---------- Cancelled and postponed shows ----------
   show.cancelled = { status, at, src: "tm" (Ticketmaster, set by the server) or "me", url }. A cancelled night never counts in stats. */
const offWord = c => ({ postponed: "Postponed", moved: "New date" })[c && c.status] || "Cancelled";
function offBox(d, ro){
  const c = d && d.cancelled; if (!c) return ""; const st = c.status, day = c.to ? fmtDate(c.to) : "";
  const text = c.src === "me" ? (ro ? "They marked this show as cancelled." : "You marked this show as cancelled. It won't count in your stats.")
    : st === "moved" ? `Ticketmaster now lists this show on <b class="bone">${esc(day)}</b>.${ro ? "" : " Tickets usually carry over, but check with wherever you bought yours."}`
    : st === "postponed" ? `Ticketmaster lists this show as postponed.${ro ? "" : " Edit the date once there's a new one."}` : `Ticketmaster lists this show as cancelled.${ro ? "" : " It won't count in your stats. Check with wherever you bought tickets about a refund."}`;
  return `<div class="sect offbox"><div><b>${offWord(c)}</b><div class="ro">${text}</div></div>
    ${ro ? "" : `<div class="tagrow">${st === "moved" && c.to ? `<button type="button" class="btn red sm" data-offmove="${esc(c.to)}">Move it to ${esc(day)}</button>` : ""}<button type="button" class="btn sm" data-offkeep>${c.src === "me" ? "It's back on" : st === "moved" ? "Keep my date" : "It's still on"}</button><button type="button" class="btn ghost sm" data-offgone>Remove from my shows</button></div>`}</div>`;
}

/* ---------- Show chat ----------
   One thread per night at chats/{id} (messages in /m) for the people going. The server decides who's in it (chatOpen,
   chatAdd, chatLeave); members write messages and keep the plan line. Read markers and mutes are private to you. */
let CHATS = [], CHATP = { seen: {}, mute: {} }, CHAT = { id: "", msgs: [], unsub: null, act: "", loaded: false };
function watchChats(){
  CHATS = []; CHATP = { seen: {}, mute: {} };
  UNSUBS.push(onSnapshot(query(collection(fdb, "chats"), where("members", "array-contains", ME.uid)), snap => {
    CHATS = snap.docs.map(d => ({ id: d.id, ...d.data() })); CHATS.loaded = true; updateBell();
    if (S.tab === "chat") { if (CHAT.id && !CHATS.some(c => c.id === CHAT.id) && CHAT.loaded && Date.now() - CHAT.since > 6000) { S.tab = "inbox"; renderTab(); return; } drawChatTop(); }
    if (S.open || LB || $("#modalRoot").innerHTML) return; if (S.tab === "inbox") renderInbox(); else if (HOME_TABS.has(S.tab)) rerenderSoft();
  }, err => console.warn("chats", err)));
  UNSUBS.push(onSnapshot(doc(fdb, "users", ME.uid, "prefs", "chat"), d => { const x = d.exists() ? d.data() : {}; CHATP = { seen: x.seen || {}, mute: x.mute || {} }; updateBell(); }, () => {}));
  UNSUBS.push(() => { if (CHAT.unsub) CHAT.unsub(); CHAT = { id: "", msgs: [], unsub: null, act: "", loaded: false }; });
}
const chatUnread = c => !!(c && c.last && c.last.uid !== ME.uid && Number(c.last.at) > (Number(CHATP.seen[c.id]) || 0) && !BLK.mine.has(c.last.uid));
// Chats stay after the show. Up front: nights still to come (soonest first), then past ones people are talking in.
const lastAt = c => Number(c.last && c.last.at) || Number(c.at) || 0, chatAhead = c => lastDayOf(c) >= dayAfter(todayISO, -2);
const aheadChats = () => CHATS.filter(chatAhead).sort((a, b) => a.date.localeCompare(b.date));
const pastChats = () => CHATS.filter(c => !chatAhead(c)).sort((a, b) => lastAt(b) - lastAt(a));
const liveChats = () => [...aheadChats(), ...pastChats().filter(c => chatUnread(c) || lastAt(c) > Date.now() - 14 * 864e5)];
const chatsWaiting = () => (ME ? CHATS.filter(c => chatUnread(c) && !CHATP.mute[c.id]) : []);
const chatFor = d => CHATS.find(c => sameShow(c, d));
const chatName = (c, uid) => uid === ME.uid ? "You" : FR[uid] ? crewLabel(FR[uid]) : "@" + ((c.names || {})[uid] || "someone");
function chatRow(c){
  const un = chatUnread(c), l = c.last && !BLK.mine.has(c.last.uid) ? c.last : null, n = (c.members || []).length;
  return `<button type="button" class="chatrow${un ? " unread" : ""}" data-chatgo="${esc(c.id)}"><span class="ct1"><b>${esc(headline(c) || "Show chat")}</b><span class="ro">${esc(fmtDate(c.date))} · ${n} ${n === 1 ? "person" : "people"}</span></span>
    <span class="ro ct2">${l ? `${esc(chatName(c, l.uid))}: ${esc(l.text)}` : "No messages yet"}</span>${un ? `<span class="ctdot" aria-label="New messages"></span>` : ""}</button>`;
}
const chatsBlock = () => { const l = liveChats(), old = pastChats().filter(c => !l.includes(c)); return l.length || old.length ? `<section class="sect"><h3>Show chats <span class="lbl">${l.length + old.length}</span></h3>${l.slice(0, 20).map(chatRow).join("")}${old.length ? `<details class="spoil choldd" data-slopen="chats:old"${SL_OPEN.has("chats:old") ? " open" : ""}><summary><span class="fst"><b>Earlier nights</b><span class="ro">${old.length} chat${old.length > 1 ? "s" : ""}</span></span><span class="chev" aria-hidden="true">›</span></summary>${old.map(chatRow).join("")}</details>` : ""}</section>` : ""; };
async function openChatFor(arg, btn){
  const was = btn && btn.innerHTML; if (btn) { btn.disabled = true; (btn.querySelector(".s") || btn.querySelector("svg ~ span") || btn).textContent = "Opening…"; }
  let r; try { r = await callAccount("chatOpen", arg); } catch (e) { r = { error: e.message }; }
  if (r.error || !r.id) { if (btn) { btn.disabled = false; btn.innerHTML = was; } toast(r.error || "Couldn't open the chat. Try again.", 4000); return; }
  goChat(r.id, r.created);
}
// Back from a chat goes where you came from.
const chatBack = () => HOME_TABS.has(prevTab()) ? `<button class="backlink" data-hback>‹ ${prevTab() === "home" ? "Home" : "Back"}</button>` : `<button class="backlink" data-gotab="inbox">‹ Activity</button>`;
function goChat(id, fresh){ if (holdForm(() => goChat(id, fresh))) return; if (S.open) closeSheet(); CHAT.fresh = !!fresh; S.chatId = id; S.tab = "chat"; renderTab(); window.scrollTo(0, 0); }
function markChatSeen(id){
  const c = CHATS.find(x => x.id === id), at = Math.max(Date.now(), Number(c && c.last && c.last.at) || 0); if (!c || !(Number(CHATP.seen[id]) < at) && CHATP.seen[id]) return; if (c && !chatUnread(c) && CHATP.seen[id]) return;
  CHATP.seen[id] = at; updateBell(); setDoc(doc(fdb, "users", ME.uid, "prefs", "chat"), { seen: { [id]: at } }, { merge: true }).catch(() => {});
}
const linkify = t => esc(t).replace(/https?:\/\/[^\s<]+/g, u => `<a href="${u}" target="_blank" rel="noopener noreferrer nofollow">${u}</a>`);
function renderChat(){
  const id = S.chatId, view = $("#view");
  if (CHAT.id !== id) { if (CHAT.unsub) CHAT.unsub(); const fresh = CHAT.fresh; CHAT = { id, msgs: [], unsub: null, act: "", loaded: false, fresh, since: Date.now() };
    CHAT.unsub = onSnapshot(query(collection(fdb, "chats", id, "m"), orderBy("at", "desc"), limit(200)), snap => { if (CHAT.id !== id) return; CHAT.msgs = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => actMs(a) - actMs(b)); CHAT.loaded = true; drawChatMsgs(); }, () => { if (CHAT.id === id) { CHAT.err = true; drawChatMsgs(); } }); }
  view.innerHTML = `<div class="chat"><div id="chtop"></div><div id="chmsgs" class="chmsgs" role="log" aria-live="polite" aria-label="Messages"></div>
    <form id="chform" class="cform chform" autocomplete="off"><input id="chin" maxlength="500" placeholder="Message…" aria-label="Message"><button class="btn red" type="submit">Send</button></form></div>`;
  drawChatTop(); drawChatMsgs(true);
  if (CHAT.fresh) { CHAT.fresh = false; setTimeout(() => chatPeople(true), 250); }
}
function drawChatTop(){
  const box = $("#chtop"); if (!box) return; const c = CHATS.find(x => x.id === CHAT.id);
  if (!c) { box.innerHTML = `${chatBack()}${Date.now() - CHAT.since < 6000 ? `<div class="ro" role="status">Opening the chat…</div>` : CHATS.loaded ? `<div class="empty"><h3>Not available</h3><div>You left this chat, or everyone did.</div></div>` : ""}`; if (Date.now() - CHAT.since < 6000) setTimeout(() => { if (S.tab === "chat") drawChatTop(); }, 6100); return; }
  const mine = S.shows.find(s => sameShow(s, c)), who = (c.members || []).map(u => chatName(c, u)), pin = c.pin && c.pin.text;
  box.innerHTML = `<div class="chhead">${chatBack()}<span class="tagrow"><button type="button" class="btn sm" data-chpeople>People</button><button type="button" class="btn sm ghost" data-chmute aria-pressed="${!!CHATP.mute[c.id]}">${CHATP.mute[c.id] ? "Unmute" : "Mute"}</button></span></div>
    <h2 class="chtitle">${mine ? `<button class="bandlink" data-open="${esc(mine.id)}">${esc(headline(c) || "Show chat")}</button>` : esc(headline(c) || "Show chat")}</h2>
    <div class="ro">${esc([fmtDate(c.date), c.venue, c.city].filter(Boolean).join(" · "))}</div><div class="ro chwho">${esc(who.slice(0, 6).join(", "))}${who.length > 6 ? ` +${who.length - 6}` : ""}</div>
    ${!pin && !chatAhead(c) ? "" : `<button type="button" class="chpin${pin ? " on" : ""}" data-chpin><span class="lbl">The plan</span>${pin ? `<span>${esc(c.pin.text)}</span>` : `<span class="ro">Pin where and when you're meeting</span>`}<span class="linkbtn">${pin ? "Edit" : "Add"}</span></button>`}`;
}
function drawChatMsgs(first){
  const box = $("#chmsgs"), c = CHATS.find(x => x.id === CHAT.id) || {}; if (!box) return;
  if (CHAT.err) { box.innerHTML = `<div class="ro">Couldn't load this chat.</div>`; return; } if (!CHAT.loaded) { box.innerHTML = `<div class="ro">Loading…</div>`; return; }
  const list = CHAT.msgs.filter(m => m.sys || !BLK.mine.has(m.uid)); let last = "", day = "";
  box.innerHTML = list.length ? list.map(m => { const ms = actMs(m), dt = new Date(ms), dk = dt.toDateString(), sep = dk !== day ? `<div class="chday lbl">${esc(dt.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }))}</div>` : ""; day = dk;
    if (m.sys) { last = ""; return `${sep}<div class="chsys ro">${esc(m.text)}</div>`; }
    const me = m.uid === ME.uid, head = m.uid !== last || sep; last = m.uid;
    return `${sep}<div class="chm${me ? " me" : ""}">${head && !me ? `<span class="chn">${esc(chatName(c, m.uid))}</span>` : ""}<span class="chline"><span class="chb" data-chact="${esc(m.id)}">${linkify(m.text)}</span><button type="button" class="chdots" data-chact="${esc(m.id)}" aria-expanded="${CHAT.act === m.id}" aria-label="Message options">⋯</button></span>
      ${CHAT.act === m.id ? `<span class="chacts"><span class="ro">${esc(dt.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }))}</span>${me ? `<button type="button" class="linkbtn" data-chdel="${esc(m.id)}">Delete</button>` : `<button type="button" class="linkbtn" data-chrep="${esc(m.id)}">Report</button>`}</span>` : ""}</div>`; }).join("")
    : `<div class="ro chempty">${c.date && lastDayOf(c) < todayISO ? "Nothing here yet. How was it?" : "Nothing here yet. Say when you're getting there."}</div>`;
  markChatSeen(CHAT.id);
  const near = document.documentElement.scrollHeight - window.innerHeight - window.scrollY < 260; if (first || near || CHAT.sent) { CHAT.sent = false; requestAnimationFrame(() => window.scrollTo(0, document.documentElement.scrollHeight)); }
}
document.addEventListener("submit", async e => {
  if (e.target.id !== "chform") return; e.preventDefault(); const i = $("#chin"), text = (i.value || "").trim().slice(0, 500); if (!text) return; i.value = ""; CHAT.sent = true;
  try { await addDoc(collection(fdb, "chats", CHAT.id, "m"), { uid: ME.uid, name: PROFILE.name || "", handle: PROFILE.handle || "", text, at: serverTimestamp() }); } catch (err) { i.value = text; handleWriteErr(err); }
});
document.addEventListener("click", async e => {
  const t = e.target.closest && e.target.closest("[data-chatgo],[data-chatopen],[data-chatplan],[data-chact],[data-chdel],[data-chrep],[data-chpin],[data-chmute],[data-chpeople]"); if (!t || t.closest("#modalRoot") || e.target.closest(".chb a")) return;
  if (t.dataset.chatgo) return goChat(t.dataset.chatgo);
  if (t.dataset.chatopen) return openChatFor({ show: t.dataset.chatopen }, t);
  if (t.dataset.chatplan) return openChatFor({ plan: t.dataset.chatplan }, t);
  if (t.dataset.chact) { CHAT.act = CHAT.act === t.dataset.chact ? "" : t.dataset.chact; drawChatMsgs(); return; }
  if (t.dataset.chdel) { try { await deleteDoc(doc(fdb, "chats", CHAT.id, "m", t.dataset.chdel)); } catch (err) { handleWriteErr(err); } return; }
  if (t.dataset.chrep) { const m = CHAT.msgs.find(x => x.id === t.dataset.chrep); if (m) reportUser(m.uid, { path: `chats/${CHAT.id}/m/${m.id}`, what: "message", text: m.text }); return; }
  if (t.hasAttribute("data-chmute")) { const on = !CHATP.mute[CHAT.id]; CHATP.mute[CHAT.id] = on; drawChatTop(); toast(on ? "Muted. No alerts from this chat." : "Alerts are back on for this chat"); setDoc(doc(fdb, "users", ME.uid, "prefs", "chat"), { mute: { [CHAT.id]: on } }, { merge: true }).catch(handleWriteErr); return; }
  if (t.hasAttribute("data-chpeople")) return chatPeople(false);
  if (t.hasAttribute("data-chpin")) return chatPin();
});
function chatPin(){
  const c = CHATS.find(x => x.id === CHAT.id), root = $("#modalRoot"), id = CHAT.id; if (!c) return;
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="The plan"><div class="mbox"><h3>The plan</h3><div class="ro">Stays at the top of the chat. Anyone here can edit it.</div>
    <label class="field"><span class="lbl">Where and when</span><textarea id="chpinT" maxlength="200" rows="3" placeholder="Ex: Doors 6. Meet at the bar across the street at 5.">${esc((c.pin && c.pin.text) || "")}</textarea></label>
    <div class="mbtns"><button type="button" class="btn ghost" data-pinx>Cancel</button><button type="button" class="btn red" data-pingo>Save</button></div></div></div>`;
  root.onclick = async e => { const b = e.target.closest("button"); if (!b) return; if (b.hasAttribute("data-pinx")) { root.innerHTML = ""; root.onclick = null; return; } if (!b.hasAttribute("data-pingo")) return; b.disabled = true;
    try { await updateDoc(doc(fdb, "chats", id), { pin: { text: $("#chpinT").value.trim().slice(0, 200), by: ME.uid, at: serverTimestamp() } }); root.innerHTML = ""; root.onclick = null; } catch (err) { b.disabled = false; handleWriteErr(err); } };
}
// Who's in the chat, and adding your own crew (people already going are ticked when a chat is new).
function chatPeople(fresh){
  const c = CHATS.find(x => x.id === CHAT.id), root = $("#modalRoot"), id = CHAT.id; if (!c) { if (fresh && !CHATS.some(x => x.id === id)) setTimeout(() => { if (S.tab === "chat" && CHAT.id === id && CHATS.some(x => x.id === id)) chatPeople(true); }, 900); return; }
  const inn = new Set(c.members || []), going = f => sameAny(c, f.shows || []) || PLANS.some(p => sameShow(p, c) && (p.answers || {})[f.uid] === "going"), rest = friendList().filter(f => !inn.has(f.uid)).sort((a, b) => going(b) - going(a));
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="People in this chat"><div class="mbox"><h3>${fresh ? (lastDayOf(c) < todayISO ? "Who was there?" : "Who's coming?") : "People"}</h3>
    ${fresh ? `<div class="ro">Add the crew you want in this chat. They get an alert.</div>` : `<div class="ro">In the chat: ${esc((c.members || []).map(u => chatName(c, u)).join(", "))}. People can be your crew's crew too.</div>`}
    ${rest.length ? `<div class="lbl" style="margin-top:10px">Add from your crew</div><div class="wlist">${rest.map(f => `<label class="wcheck"><input type="checkbox" value="${esc(f.uid)}" ${fresh && going(f) ? "checked" : ""}>${avatar(f.photo, f.name, "sm")}<span>${esc(f.name || f.handle)} <span class="ro">@${esc(f.handle)}${going(f) ? (lastDayOf(c) < todayISO ? " · was there" : " · going") : ""}</span></span></label>`).join("")}</div>` : `<div class="ro" style="margin-top:8px">Everyone in your crew is already here.</div>`}
    <div class="ro">The chat stays after the show, so you can talk about it.</div>
    <div class="mbtns">${fresh ? "" : `<button type="button" class="btn warn" data-chleave>Leave chat</button>`}<button type="button" class="btn ghost" data-cpx>${fresh ? "Skip" : "Close"}</button>${rest.length ? `<button type="button" class="btn red" data-cpgo>Add</button>` : ""}</div></div></div>`;
  root.onclick = async e => { const b = e.target.closest("button"); if (!b) return; const close = () => { root.innerHTML = ""; root.onclick = null; };
    if (b.hasAttribute("data-cpx")) return close();
    if (b.hasAttribute("data-chleave")) { if (!b.classList.contains("arm")) { b.classList.add("arm"); b.textContent = "Tap again to leave"; return; } b.disabled = true; try { await callAccount("chatLeave", { id }); close(); S.tab = "inbox"; renderTab(); toast("You left the chat"); } catch (err) { b.disabled = false; toast(err.message || "Couldn't leave. Try again."); } return; }
    if (!b.hasAttribute("data-cpgo")) return; const uids = [...root.querySelectorAll(".wlist input:checked")].map(i => i.value); if (!uids.length) { close(); return; } b.disabled = true;
    try { const r = await callAccount("chatAdd", { id, uids }); if (r.error) throw new Error(r.error); close(); toast(r.added ? `Added ${r.added} ${r.added === 1 ? "person" : "people"}${r.skipped ? `. ${r.skipped} couldn't be added` : ""}` : "They can't be added to this chat", 3500); } catch (err) { b.disabled = false; toast(err.message || "Couldn't add them. Try again."); } };
}

/* ---------- Your first shows ----------
   New here: name a band or two you've seen (up to three, with the venue if you remember it), tick the nights you were there (near you first), done. Runs once after
   sign-up, and from Get started. Nights come from setlist.fm through the same search as Discover → Past shows. */
const FIRST = { step: 0, names: ["", "", ""], venues: ["", "", ""], bands: [], sel: new Map(), all: new Set(), added: 0 };
function openFirst(){ $("#modalRoot").innerHTML = ""; Object.assign(FIRST, { step: 0, names: ["", "", ""], venues: ["", "", ""], bands: [], sel: new Map(), all: new Set(), added: 0 }); S.tab = "first"; renderTab(); window.scrollTo(0, 0); trackScreen("first"); }
const firstNear = x => { const st = homeState(); return !!st && nearStates(st, (S.home || {}).radius || 100).includes((String(x.city || "").match(/, ([A-Z]{2})$/) || [])[1]); };
function renderFirst(){
  const F = FIRST, view = $("#view");
  if (F.step === 0) { view.innerHTML = `<div class="first"><span class="lbl">Step 1 of 2</span><h2 class="hh2">Name a band or two you've seen live</h2><div class="ro">We'll find their shows${homeState() ? " near you" : ""} and you tick the nights you were there. Remember the venue? Add it and we'll go straight to that show.</div>
      <form id="firstForm" autocomplete="off">${F.names.map((n, i) => `<div class="fpair"><input class="search" data-fband="${i}" value="${esc(n)}" maxlength="80" placeholder="${["A band you've seen", "Another one (optional)", "One more (optional)"][i]}" aria-label="Band ${i + 1}"><input class="search" data-fvenue="${i}" value="${esc(F.venues[i])}" maxlength="80" placeholder="Venue, if you remember" aria-label="Venue for band ${i + 1}, if you remember"></div>`).join("")}
      <button class="btn red" type="submit">Find my shows</button></form><div class="tagrow"><button type="button" class="linkbtn" data-fmanual>Add one by hand</button><button type="button" class="linkbtn" data-fskip>Skip for now</button></div></div>`; return; }
  if (F.step === 1) {
    const row = (x, bi) => { const k = pselKey(x), on = F.sel.has(k), p = parse(x.date), have = S.shows.some(o => sameShow(o, { date: x.date, venue: x.venue, lineup: [x.artist] }));
      return `<button type="button" class="fnight${on ? " on" : ""}" ${have ? "disabled" : `data-fnight="${bi}|${esc(k)}"`} role="checkbox" aria-checked="${on || have}"><span class="psel${on || have ? " on" : ""}" aria-hidden="true">${on || have ? "✓" : ""}</span><span class="pdate"><b class="num">${p.d}</b>${MONTHS[p.m - 1]} ${p.y}</span><span><b>${esc(x.venue || "Venue unknown")}</b><span class="ro">${esc(x.city || "")}${x.tour ? " · " + esc(x.tour) : ""}${have ? " · in your log" : ""}</span></span></button>`; };
    view.innerHTML = `<div class="first"><span class="lbl">Step 2 of 2</span><h2 class="hh2">Which nights were you there?</h2>${F.bands.map((b, bi) => {
      if (b.loading && !b.shows.length) return `<section class="sect"><h3>${esc(b.name)}</h3><div class="ro">Looking up their shows…</div></section>`;
      if (b.err) return `<section class="sect"><h3>${esc(b.name)}</h3><div class="ro">${esc(b.err)}</div><button type="button" class="btn sm" data-fretry="${bi}">Try again</button></section>`;
      const near = b.shows.filter(firstNear), far = b.shows.filter(x => !firstNear(x)), open = F.all.has(bi) || !near.length || !!b.at, old = b.shows.length ? parse(b.shows[b.shows.length - 1].date) : null;
      return `<section class="sect"><h3>${esc(b.name)}</h3>${!b.shows.length ? `<div class="ro">setlist.fm doesn't have shows for this name. Check the spelling, or add it by hand later.</div>` : ""}
        ${b.at ? `<div class="ro">Shows at “${esc(b.at)}”</div>` : b.missed ? `<div class="ro">No shows listed at “${esc(b.missed)}”. Here are their recent ones.</div>` : ""}
        ${near.length ? `<div class="lbl">Near you</div>${near.map(x => row(x, bi)).join("")}` : b.shows.length && homeState() ? `<div class="ro">None near you in their recent shows.</div>` : ""}
        ${far.length ? (open ? `${near.length ? `<div class="lbl">Everywhere else</div>` : ""}${far.map(x => row(x, bi)).join("")}` : `<button type="button" class="linkbtn" data-fall="${bi}">Show ${far.length} more from other places</button>`) : ""}
        ${b.at ? `<button type="button" class="btn sm ghost" data-fwide="${bi}" ${b.loading ? "disabled" : ""}>${b.loading ? "Looking…" : "Not these? See all their shows"}</button>` : ""}
        ${b.more ? `<button type="button" class="btn sm ghost" data-fmore="${bi}" ${b.loading ? "disabled" : ""}>${b.loading ? "Digging…" : `Older shows${old ? ` (before ${MONTHS[old.m - 1]} ${old.y})` : ""}`}</button>` : ""}</section>`; }).join("")}
      <div class="firstbar"><button type="button" class="btn ghost" data-fback>Back</button><button type="button" class="btn red" data-fadd ${F.sel.size && !F.adding ? "" : "disabled"}>${F.adding ? "Adding…" : F.sel.size ? `Add ${F.sel.size} show${F.sel.size > 1 ? "s" : ""}` : "Tick a night"}</button></div><button type="button" class="linkbtn" data-fskip>None of these</button></div>`; return; }
  const past = S.shows.filter(countsAsShow), bands = counts(past.flatMap(counted)).length, ven = counts(past.map(s => s.venue || "")).filter(v => v.name).length;
  view.innerHTML = `<div class="first done"><h2 class="hh2">That's a start 🤘</h2><div class="kpis"><span class="kpi"><b class="num">${past.length}</b><span>shows</span></span><span class="kpi"><b class="num">${bands}</b><span>bands seen</span></span><span class="kpi"><b class="num">${ven}</b><span>venues</span></span></div>
    <button type="button" class="fscopt" data-fagain><b>Add more bands</b><span class="ro">Same thing again. It adds up fast.</span></button><button type="button" class="fscopt" data-fcrew><b>Find your crew</b><span class="ro">See who was at the same shows, and who's going next.</span></button><button type="button" class="fscopt" data-frate><b>Rate your latest one</b><span class="ro">Skulls for the show, bars for the pit.</span></button>
    <button type="button" class="btn ghost" data-fskip>Go to Home</button></div>`;
}
async function firstLoad(bi){
  const b = FIRST.bands[bi]; if (!b || b.loading) return; b.loading = true; b.err = ""; if (S.tab === "first") renderFirst();
  try {
    if (b.venue) { const r = await callAccount("pastShows", { artist: b.name, venue: b.venue }), hits = (r.shows || []).filter(x => x.date <= todayISO); b.mbid = r.mbid || ""; if (r.artist) b.name = r.artist; b[hits.length ? "at" : "missed"] = b.venue; b.venue = ""; b.shows = hits; }
    if (!b.at) { const r = await callAccount("pastShows", { ...(b.mbid ? { mbid: b.mbid } : {}), artist: b.name, year: "", page: (b.page || 0) + 1 }); b.page = (b.page || 0) + 1; b.mbid = r.mbid || b.mbid; if (r.artist) b.name = r.artist; b.shows.push(...(r.shows || []).filter(x => x.date <= todayISO)); b.more = !!r.more; } }
  catch (e) { b.err = /busy/.test(e.message) ? "setlist.fm is busy right now. Give it a minute." : "Couldn't look this one up."; }
  b.loading = false; if (S.tab === "first" && FIRST.step === 1) renderFirst();
}
document.addEventListener("submit", e => { if (e.target.id !== "firstForm") return; e.preventDefault(); const F = FIRST;
  F.names = [...document.querySelectorAll("[data-fband]")].map(i => i.value.trim()); F.venues = [...document.querySelectorAll("[data-fvenue]")].map(i => i.value.trim());
  const picks = F.names.map((name, i) => ({ name, venue: F.venues[i] })).filter((x, i, a) => x.name && a.findIndex(y => normBand(y.name) === normBand(x.name) && y.venue.toLowerCase() === x.venue.toLowerCase()) === i);
  if (!picks.length) { toast("Name at least one band"); return; }
  F.bands = picks.map(x => ({ ...x, shows: [], page: 0, more: false })); F.sel = new Map(); F.all = new Set(); F.step = 1; renderFirst(); window.scrollTo(0, 0); (async () => { for (let i = 0; i < F.bands.length; i++) await firstLoad(i); })(); });
document.addEventListener("click", async e => {
  const t = e.target.closest && e.target.closest("[data-fnight],[data-fall],[data-fmore],[data-fwide],[data-fretry],[data-fback],[data-fadd],[data-fskip],[data-fmanual],[data-fagain],[data-fcrew],[data-frate],[data-first]"); if (!t) return; const F = FIRST, keep = window.scrollY;
  if (t.hasAttribute("data-first")) return openFirst();
  if (t.closest("#modalRoot") || S.tab !== "first") return;
  if (t.dataset.fnight) { const i = t.dataset.fnight.indexOf("|"), b = F.bands[Number(t.dataset.fnight.slice(0, i))], k = t.dataset.fnight.slice(i + 1), x = b && b.shows.find(y => pselKey(y) === k); if (!x) return; F.sel.has(k) ? F.sel.delete(k) : F.sel.set(k, x); renderFirst(); window.scrollTo(0, keep); }
  else if (t.dataset.fall) { F.all.add(Number(t.dataset.fall)); renderFirst(); window.scrollTo(0, keep); }
  else if (t.dataset.fwide) { const b = F.bands[Number(t.dataset.fwide)]; if (!b || b.loading) return; b.at = ""; b.shows = []; F.all.add(Number(t.dataset.fwide)); firstLoad(Number(t.dataset.fwide)); }
  else if (t.dataset.fmore || t.dataset.fretry) { firstLoad(Number(t.dataset.fmore || t.dataset.fretry)); window.scrollTo(0, keep); }
  else if (t.hasAttribute("data-fback")) { F.step = 0; renderFirst(); window.scrollTo(0, 0); }
  else if (t.hasAttribute("data-fagain")) { openFirst(); }
  else if (t.hasAttribute("data-fadd")) { F.adding = true; renderFirst(); window.scrollTo(0, keep); const had = S.shows.length; PAST.sel = new Map(F.sel); await addSelectedPast(); F.adding = false; const failed = PAST.sel.size > 0; PAST.sel = new Map(); if (failed) { renderFirst(); return; }
    F.sel = new Map(); F.step = 2; for (let i = 0; i < 20 && S.shows.length === had; i++) await new Promise(r => setTimeout(r, 100)); renderFirst(); window.scrollTo(0, 0); }
  else if (t.hasAttribute("data-fcrew")) { S.tab = "crew"; S.crewSel = null; renderTab(); window.scrollTo(0, 0); }
  else if (t.hasAttribute("data-frate")) { const p = sorted().filter(onceStarted).pop(); S.tab = "home"; renderTab(); if (p) { openSheet(p.id); S.editing = true; renderSheet(true); } }
  else if (t.hasAttribute("data-fmanual")) { S.tab = "home"; renderTab(); openSheet("__new"); }
  else if (t.hasAttribute("data-fskip")) { S.tab = "home"; renderTab(); window.scrollTo(0, 0); }
});
// Straight after sign-up, once the (empty) log has loaded and setlist.fm look-ups are on.
function maybeFirst(tries = 0){
  if (!S.justJoined || !ME) return; if ((!S.loaded || !FEAT_OK) && tries < 12) { setTimeout(() => maybeFirst(tries + 1), 500); return; }
  S.justJoined = false; WN_DONE = true; if (S.shows.length || FEAT.setlist === false || S.open || $("#modalRoot").innerHTML || S.tab !== "home") return; openFirst();
}
