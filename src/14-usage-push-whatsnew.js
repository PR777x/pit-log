/* ---------- Usage counter (private) ----------
   One ping when the app opens and one when it's put away: a random ID for this browser (not your account),
   which screens were opened, the site that linked here, and phone or desktop. Only the site owner sees totals. */
const HIT_URL = "https://us-central1-pit-log.cloudfunctions.net/hit";
const TRK = { s: {}, opened: false, last: "" };
function visitorId(){ try { let v = localStorage.getItem("pitlog.vid"); if (!v) { v = (rid() + rid()).replace(/[^\w]/g, ""); localStorage.setItem("pitlog.vid", v); } return v; } catch (_) { return TRK.vid || (TRK.vid = (rid() + rid()).replace(/[^\w]/g, "")); } }
function hitSend(body){
  if (!/^https:/.test(location.protocol) && !/^localhost$/.test(location.hostname)) return;
  const b = JSON.stringify({ v: visitorId(), ...body });
  try { if (navigator.sendBeacon && navigator.sendBeacon(HIT_URL, new Blob([b], { type: "text/plain" }))) return; } catch (_) {}
  try { fetch(HIT_URL, { method: "POST", body: b, keepalive: true, headers: { "Content-Type": "text/plain" } }).catch(() => {}); } catch (_) {}
}
function trackOpen(signedIn, uid){
  if (TRK.opened) { if (uid && TRK.who !== uid) { TRK.who = uid; hitSend({ t: "who", a: uid }); } return; } TRK.opened = true; TRK.who = uid || "";
  let ref = ""; try { const r = document.referrer && new URL(document.referrer); if (r && r.hostname !== location.hostname) ref = r.hostname; } catch (_) {}
  const pwa = (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
  hitSend({ t: "open", u: !!signedIn, ...(uid ? { a: uid } : {}), m: /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent), pwa, r: ref });
}
function trackScreen(name){ if (!name || name === TRK.last) return; TRK.last = name; TRK.s[name] = (TRK.s[name] || 0) + 1; }
function flushScreens(){ if (!Object.keys(TRK.s).length) return; const s = TRK.s; TRK.s = {}; hitSend({ t: "screens", s }); }
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushScreens(); });
window.addEventListener("pagehide", flushScreens);

onAuthStateChanged(auth, async user => {
  trackOpen(!!user, user && user.uid); if (!user) trackScreen("landing");
  let wasRedirect = false; try { wasRedirect = sessionStorage.getItem("pitlog.redirect") === "1"; sessionStorage.removeItem("pitlog.redirect"); } catch(_){}
  if (!user) {
    resetState(); showOnly("gate");
    if (wasRedirect) $("#signinMsg").textContent = "Sign-in didn't finish. This browser blocked it. Open this page in Chrome (⋮ → Open in Chrome) or Safari and try again.";
    return;
  }
  ME = user;
  $("#signinMsg").textContent = "Signed in as " + (user.email || "you") + ". Opening your log…";
  const cached = !wasRedirect && cachedProfile(user.uid);
  if (cached) {
    // Open straight away from the saved profile, then quietly swap in the server copy.
    PROFILE = cached; enterApp();
    getDoc(doc(fdb, "users", user.uid)).then(p => { if (p.exists() && p.data().handle && ME && ME.uid === user.uid) { PROFILE = { ...p.data() }; cacheProfile(); const a = $("#acct"); if (a) a.innerHTML = avatar(PROFILE.photoURL, PROFILE.name); } }).catch(() => {});
    return;
  }
  if ($("#boot").hidden) showOnly("gate");
  try {
    const p = await Promise.race([
      getDoc(doc(fdb, "users", user.uid)),
      new Promise((_, rej) => setTimeout(() => rej({ code: "timeout" }), 12000))
    ]);
    if (p.exists() && p.data().handle) { PROFILE = p.data(); cacheProfile(); enterApp(); }
    else showSetup();
  } catch (e) {
    console.error(e); showSetup();
    const why = e.code === "permission-denied" ? "Firestore rules aren't published yet (Firestore → Rules → paste → Publish)."
      : e.code === "timeout" || e.code === "unavailable" || e.code === "failed-precondition" ? "Can't reach the database \"" + DB_ID + "\". Check it exists under Databases & Storage → Firestore and its Rules are published."
      : e.code === "not-found" ? "No Firestore database yet: Databases & Storage → Firestore → Create database."
      : "Database error: " + (e.code || e.message);
    showOnly("gate"); $("#signinMsg").textContent = why; return;
  }
});

if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));


/* ---------- Phone notifications (web push via Firebase Cloud Messaging) ---------- */
const VAPID = "BJz9SJHsKI4UKAejmHlehVPTEtzI0zudMDB7NACPDQeO8GSiRIZzGGvp7I6648B4a33L9P7IHo-u5-V8L27dK6w";
const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const IS_IOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const IS_STANDALONE = !!(window.navigator.standalone || (window.matchMedia && matchMedia("(display-mode: standalone)").matches));
const pushOnHere = () => { try { return !!localStorage.getItem("pitlog.pushTok") && Notification.permission === "granted"; } catch (_) { return false; } };
function pushBlock(){
  let state;
  if (IS_IOS && !IS_STANDALONE) state = `<div class="ro">On iPhone, notifications only work from the home-screen app. In Safari tap <b>Share → Add to Home Screen</b>, open Pit Log from there, and turn them on in this spot.</div>`;
  else if (!pushSupported()) state = `<div class="ro">This browser can't show notifications. Try Chrome on Android, or the home-screen app on iPhone.</div>`;
  else if (Notification.permission === "denied") state = `<div class="ro">Notifications are blocked for Pit Log on this phone. Allow them in your phone's settings for this app, then come back here.</div>`;
  else if (pushOnHere()) state = `<div class="pushon"><b>✓ On for this phone.</b> <button class="linkbtn" data-pushoff>Turn off here</button> · <button class="linkbtn" data-pushtest>Send a test</button></div>`;
  else state = `<button class="btn red" data-pushon>Turn on notifications on this phone</button>`;
  return `<div class="ro" style="margin:4px 0 10px">Alerts on this phone's lock screen, even when Pit Log is closed. Each phone is turned on separately. Pick what's worth a buzz below; everything else stays in email.</div>${state}<div style="height:10px"></div>`;
}
async function messagingMod(){ return await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging.js"); }
async function enablePush(){
  if (!pushSupported()) { toast("This browser can't show notifications"); return; }
  const perm = await Notification.requestPermission();
  if (perm !== "granted") { toast(perm === "denied" ? "Notifications are blocked. Allow them in your phone's settings." : "Notifications not turned on"); rerenderSettingsish(); return; }
  try {
    toast("Turning on notifications…", 4000);
    const reg = await navigator.serviceWorker.register("./sw.js"); await navigator.serviceWorker.ready;
    const { getMessaging, getToken } = await messagingMod();
    const token = await getToken(getMessaging(app), { vapidKey: VAPID, serviceWorkerRegistration: reg });
    if (!token) throw new Error("no token");
    let h1 = 0x811c9dc5, h2 = 0x9e3779b9; for (let i = 0; i < token.length; i++) { const c = token.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 ^ c, 2246822519); }
    const id = (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0"); // one doc per phone token
    await setDoc(doc(fdb, "users", ME.uid, "push", id), { token, ua: navigator.userAgent.slice(0, 160), at: serverTimestamp() });
    await updateDoc(doc(fdb, "users", ME.uid), { pushOn: true });
    try { localStorage.setItem("pitlog.pushTok", token); localStorage.setItem("pitlog.pushId", id); } catch (_) {}
    toast("Notifications on 🤘", 2500);
  } catch (e) { console.error("push", e); logError(String((e && e.message) || e), "enablePush"); toast("Couldn't turn on notifications. Try again in a minute.", 4000); }
  rerenderSettingsish();
}
async function disablePush(){
  let id = ""; try { id = localStorage.getItem("pitlog.pushId") || ""; localStorage.removeItem("pitlog.pushTok"); localStorage.removeItem("pitlog.pushId"); } catch (_) {}
  try { const { getMessaging, deleteToken } = await messagingMod(); await deleteToken(getMessaging(app)); } catch (_) {}
  if (id) try { await deleteDoc(doc(fdb, "users", ME.uid, "push", id)); } catch (_) {}
  toast("Notifications off for this phone"); rerenderSettingsish();
}
async function testPush(){
  try { const reg = await navigator.serviceWorker.ready; await reg.showNotification("Pit Log 🤘", { body: "This is what an alert looks like on this phone.", icon: "icons/icon-192.png", badge: "icons/favicon-64.png", tag: "test" }); }
  catch (_) { toast("Couldn't show a test notification"); }
}
// Notification taps land on ?go=… (or arrive as a message when the app is already open).
function goTo(url){
  let q; try { q = new URL(url, location.href).searchParams; } catch (_) { return; }
  const go = q.get("go"); if (!go || !ME || !PROFILE) return;
  if (go === "tags" || go === "inbox") { S.tab = "inbox"; renderTab(); window.scrollTo(0, 0); }
  else if (go === "disc" && (q.get("b") || q.get("m"))) { S.disc = { ...S.disc, view: "up", mode: q.get("m") === "mine" ? "mine" : "all", q: q.get("b") || "", st: S.home ? "near" : "", g: "", minDates: 1, sort: "listed" }; S.tab = "disc"; renderTab(); window.scrollTo(0, 0); } // a new-tour-dates alert
  else if (go === "crew" || go === "disc") { S.tab = go; renderTab(); }
  else if (go === "chat") { const id = q.get("c"); let n = 0; const open = () => { if (!CHATS.some(c => c.id === id) && n++ < 16) { setTimeout(open, 400); return; } if (CHATS.some(c => c.id === id)) goChat(id); else { S.tab = "inbox"; renderTab(); toast("That chat has cleared, or you left it"); } }; open(); }
  else if (go === "poster") openPosterOffer(q.get("s"));
  else if (go === "backfill") startBackfill();
  else if (go === "gift") { // the Dec 26 alert: search every upcoming show, one tap to add
    if (S.open) return; S.disc = { ...S.disc, view: "up", mode: "all", q: "", st: "", g: "", minDates: 1, sameTour: true, gift: true }; S.tab = "disc"; renderTab(); window.scrollTo(0, 0); setTimeout(() => { const i = $("#dq"); if (i) i.focus({ preventScroll: true }); }, 60); }
  else if (go === "top5") { const y = q.get("y") || String(top5Year() || parse(todayISO).y - 1); let n = 0; // wait for shows and picks to load
    const open = () => { if ((!S.loaded || !TOP5.loaded) && n++ < 20) { setTimeout(open, 500); return; } S.tab = "home"; renderTab(); if (q.get("pick") && !top5Of(ME.uid, y).length) openTop5Pick(y); else openTop5View(q.get("o") && q.get("o") !== ME.uid && FR[q.get("o")] ? q.get("o") : null, y); }; open(); }
  else if (go === "wrapped") { S.tab = "home"; renderTab(); openWrapped(wrapYear() || parse(todayISO).y); }
  else if (go === "showday") { S.tab = "showday"; renderTab(); window.scrollTo(0, 0); }
  else if (go === "show") { const o = q.get("o"), id = q.get("s"); if (o === ME.uid && showsToday().some(x => x.id === id)) { S.showDayId = id; S.tab = "showday"; renderTab(); return; } if (o === ME.uid) { if (S.shows.some(x => x.id === id)) { S.tab = "shows"; renderTab(); openSheet(id); } } else { let n = 0; const open = () => { const f = FR[o]; if (f && (f.shows || []).some(x => x.id === id)) openFriendSheet(o, id); else if (n++ < 16) setTimeout(open, 400); else toast("That show isn't available anymore"); }; open(); } }
}
if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", e => { if (e.data && e.data.go) goTo(e.data.go); });
const START_GO = (() => { try { const q = new URLSearchParams(location.search); if (!q.get("go")) return ""; const u = location.href; q.delete("go"); q.delete("o"); q.delete("s"); q.delete("c"); q.delete("b"); q.delete("m"); history.replaceState(null, "", location.pathname + (q.toString() ? "?" + q : "") + location.hash); return u; } catch (_) { return ""; } })();
function pushClick(t){
  if (t.hasAttribute("data-pushon")) { enablePush(); return true; }
  if (t.hasAttribute("data-pushoff")) { disablePush(); return true; }
  if (t.hasAttribute("data-pushtest")) { testPush(); return true; }
  return false;
}

/* ---------- What's new ----------
   One line per change people would notice, newest first. A fix only gets a line when it ships on a later day
   than the feature it fixes (same-day polish is part of the feature). b = the build it shipped in.
   Every build, user-facing or not (including removals), also gets an entry in version-history.html. */
const WHATS_NEW = [
  { b: 182, date: "2026-12-29", icon: "🩸", t: "Shows that made me", d: "Pin up to three shows to your profile: the nights that made you the fan you are. And wear up to three of your patches next to your name. Who sees them follows your privacy settings.", go: "me" },
  { b: 182, date: "2026-12-29", icon: "🪪", t: "Your name, the way you typed it", d: "Your crew now sees your name exactly as it is on your profile, last name included if you added one. People outside your crew still see your first name and last initial, or your username. Change it under Edit profile.", go: "crew" },
  { b: 181, date: "2026-12-29", icon: "🔒", t: "Private means private, right away", d: "If your upcoming shows are hidden, tonight's stays hidden too, until the day after. Changing who sees your shows takes effect at once, even if you close the app, and \"View public profile\" always shows what others see." },
  { b: 174, date: "2026-12-27", icon: "🤘", t: "Names in your crew", d: "Tags, chats and ratings now show names instead of a mix of names and @usernames. Tap someone under \"Went with\" to open their profile. If you picked username, you still show that way outside your crew. Change it under Edit profile.", go: "crew" },
  { b: 173, date: "2026-12-27", icon: "💬", t: "Show chats stay open", d: "Chats no longer close or clear after the show. Keep talking about the night, or start a chat for a show you've already been to.", go: "shows" },
  { b: 172, date: "2026-12-27", icon: "🎟️", t: "Show pages, before and after", d: "Redone around when you open them. Before a show: your plan, tickets and crew chat up top. On the day: getting in, the lineup and quick ratings. After: ratings, photos and the setlist first, so it's easier to look back on what you logged.", go: "shows" },
  { b: 169, date: "2026-12-24", icon: "✉️", t: "Bucket list dates by email", d: "No phone alerts? When a bucket list band lists a date near you, you'll get an email right away. Turn it off in Settings → Email." },
  { b: 168, date: "2026-12-24", icon: "🔥", t: "Choose your tour date alerts", d: "Bucket list bands alert you right away. Bands you follow and bands you've seen come in one summary on Sunday. Change any of them in Settings → Phone notifications." },
  { b: 165, date: "2026-12-23", icon: "🤘", t: "Band logos", d: "Bands with a logo now show it on lists, on their page and on shows without a tour poster. Posters still come first.", go: "stats" },
  { b: 163, date: "2026-12-23", icon: "🎶", t: "Every band, venue and song", d: "Stats now opens full lists of every band you've seen, every venue you've been to and every song you've heard live. Band photos throughout. Tap a song for the nights you heard it. Band pages link to the songs you've heard them play.", go: "stats" },
  { b: 162, date: "2026-12-22", icon: "🎸", t: "See who else is playing", d: "Tap the i on any show in Just announced or Discover for the full bill. Tap a band to open its page.", go: "home" },
  { b: 161, date: "2026-12-22", icon: "🏠", t: "A new Home", d: "Swipe through your crew's top 5s of the year and add your own. Below that: shows to rate, tags to answer, spare tickets and chats, what your crew's been up to, and shows just announced near you. Your recap has its own page now, and going back returns you to where you were.", go: "home" },
  { b: 159, date: "2026-12-22", icon: "🔎", t: "Match the crew you already have", d: "Typed your friends' names before they joined? Settings → Crew names in your log finds the likely matches and goes through them with you.", go: "me:crewnames" },
  { b: 158, date: "2026-12-22", icon: "🏷️", t: "Is that Bob in your log?", d: "When someone new joins your crew, you'll be asked if they're one of the names you've already typed, with the most likely at the top (Bob, Bobby and Rob can all be Robert). Tick them and every one of those shows gets tagged." },
  { b: 155, date: "2026-12-22", icon: "💬", t: "Show chat", d: "One thread per night for everyone going. Open it from any upcoming show: sort out rides and doors, pin the plan at the top, and mute or leave whenever." },
  { b: 155, date: "2026-12-22", icon: "🎟️", t: "Got an extra ticket?", d: "Open an upcoming show and tap \"I have an extra ticket\". Your crew gets an alert, anyone can say they want it, and you pick who it goes to." },
  { b: 155, date: "2026-12-22", icon: "🚫", t: "Know when a show's cancelled or moved", d: "If a show in your log is cancelled, postponed or moved on Ticketmaster, you'll get an alert that day. Cancelled nights don't count in your stats, and a new date is one tap to update. You can mark one cancelled yourself too, and crew with the same show are told." },
  { b: 155, date: "2026-12-22", icon: "🏚️", t: "Shows that aren't on Ticketmaster", d: "Add a basement show or small-room gig with its ticket link and it shows up in your crew's Discover too, marked with who added it." },
  { b: 155, date: "2026-12-22", icon: "🤘", t: "The morning after, and replies", d: "The day after a show you'll get a nudge to rate it and add photos while it's fresh. And when someone replies in a comment thread you're part of, you'll know. Pick which alerts you want in Settings → Phone notifications." },
  { b: 154, date: "2026-12-22", icon: "🔒", t: "Upcoming shows are Crew only", d: "People outside your crew no longer see where you'll be unless you choose Public in Settings → Privacy." },
  { b: 149, date: "2026-12-18", icon: "📅", t: "Easier years on your Shows list", d: "Logged 5 or more years? Step through them with the arrows or tap the year to jump straight to one. Only years you have shows in are listed. Prefer one long list? Filter → One list, all years, with a break at each year." },
  { b: 146, date: "2026-12-17", icon: "🏆", t: "Your top 5 of the year", d: "Rank the five best nights of your year from Home or Stats. Your crew sees your picks in their feed, and you can compare lists: nights you both picked, bands in both, and a match score. Older years can be ranked too." },
  { b: 141, date: "2026-12-13", icon: "★", t: "Follow or bucket list any band", d: "Every band now has Follow and Bucket list buttons, in Discover → Bands, on band pages and in You might like. Follow gets you their new tour dates near you. Bucket list does the same and keeps them at the top of every list. Your Following list is on your profile." },
  { b: 137, date: "2026-12-13", icon: "📰", t: "A livelier crew feed", d: "See when your crew rates a show, adds photos or a tour poster, or just saw a band, and sort the feed by most recent, most relevant, or show date either way." },
  { b: 137, date: "2026-12-13", icon: "🖼️", t: "Tour posters from anyone who was there", d: "If someone outside your crew logged the same tour with a poster, you'll be offered it. Sharing your username on posters you share is up to you in Settings → Privacy." },
  { b: 136, date: "2026-12-13", icon: "🎪", t: "Festivals done right", d: "Log a festival as one entry with the whole bill, put bands on their day, then tick the sets you actually saw. Only those count in your stats, and nothing counts until you've ticked them." },
  { b: 133, date: "2026-12-13", icon: "📆", t: "Your shows in your calendar, always up to date", d: "Settings → Your data has a private calendar link for Google, Apple or Outlook that updates itself. There's also a spreadsheet download of your whole log.", go: "me:data" },
  { b: 133, date: "2026-12-13", icon: "🔥", t: "Firsts, streaks and a live setlist", d: "Stats shows your longest streaks and first-timers, show pages say when you last saw each band, and on show day you can tap songs as they're played." },
  { b: 133, date: "2026-12-13", icon: "📸", t: "Photos find their show", d: "Add photos from the Vault and each one goes to the show on the day it was taken." },
  { b: 132, date: "2026-12-13", icon: "🎫", t: "Know where your tickets are", d: "Note where you bought tickets for a show and save a screenshot or PDF for reference. On show day, one tap opens the seller's app or site, where your real ticket lives. The week of the show you'll also see the weather there." },
  { b: 131, date: "2026-12-13", icon: "🏟️", t: "Venue pages", d: "Tap a venue anywhere for your nights there, the bands you've seen there, your crew, your photos, directions and what's coming up." },
  { b: 131, date: "2026-12-13", icon: "★", t: "Follow bands", d: "Follow a band from its page to get new tour dates near you on your phone. Bands you rate 4+ skulls are followed for you." },
  { b: 130, date: "2026-12-13", icon: "⏪", t: "Catch up on years of shows", d: "In Discover → Past shows, tick every night you were at and add them all at once, with the full bill and setlists. New here? Get started walks you through it.", go: "backfill" },
  { b: 129, date: "2026-12-13", icon: "🧹", t: "A cleaner look", d: "The countdown lives on Home, buttons and messages are easier to read, band names open their band page, and long show pages get jump links to the setlist, photos and comments." },
  { b: 118, date: "2026-12-09", icon: "🚌", t: "Who they've toured with", d: "Band pages now list the bands they've shared a tour with, by number of tours. Tap one to see which tours, then jump to the full list of dates in Discover." },
  { b: 116, date: "2026-12-09", icon: "📍", t: "Tours near you, anywhere in the US", d: "Discover now covers every state. Set your ZIP and how far you'll travel, and Discover and bucket list tour alerts stick to shows you can actually get to. New to an area? Its dates load right away." },
  { b: 108, date: "2026-12-08", icon: "🖼️", t: "Tour posters from your crew", d: "When someone in your crew adds a poster for a tour you logged without one, you get a notification and a Poster available tag on that show. Tap to preview it, then use it or say No thanks. Posters already in your crew's logs are waiting for you now too.", go: "inbox" },
  { b: 106, date: "2026-12-08", icon: "🔎", t: "Find the right night", d: "In Discover → Past shows, tap ⓘ Who played on any night to see everyone on the bill. Search more than one band at once with + Add another band, and choose whether to see only the nights they played together or all of their shows." },
  { b: 104, date: "2026-12-07", icon: "🖼️", t: "Show covers and the Wall", d: "Your shows now lead with a picture: the tour poster, or the headliner's band photo when there isn't one. Want your own shot instead? Open any of your photos and tap Use as cover. Switch Shows to Wall to scroll back through your nights as a gallery.", hero: true },
  { b: 102, date: "2026-12-07", icon: "✍️", t: "Shows fill themselves in", d: "Adding a past show? Enter the date and a band, and Pit Log finds that night on setlist.fm: tap Use to fill in the venue, city, tour and everyone on the bill. Or skip the typing: past and upcoming shows are on Discover, ready to add in one tap." },
  { b: 101, date: "2026-12-07", icon: "📜", t: "Community rules", d: "Pit Log now has short community rules: be real, be decent, only post what's yours. Find them in Settings → Help & feedback, and on every report." },
  { b: 99, date: "2026-12-07", icon: "🖥️", t: "Made for big screens", d: "On a computer, Pit Log now uses the whole screen: Home gets a side column, shows open in a panel beside your list, Discover and Stats spread into grids, and Crew shows your list and a friend's profile side by side. Phones are unchanged.", hero: true },
  { b: 98, date: "2026-12-07", icon: "🔗", t: "Link MerchBabes", d: "Settings → Linked sites shows whether your log is linked to MerchBabes, the fan-to-fan merch board, and lets you unlink. Only show listings ever sync.", go: "me:linked" },
  { b: 95, date: "2026-12-07", icon: "👥", t: "A tidier Crew page", d: "Add friends and send invites from one + Add button. Big crews get search and sorting, and sent requests fold away.", go: "crew" },
  { b: 94, date: "2026-12-07", icon: "🤝", t: "Together, fixed up", d: "On a crew member's profile, Together now shows their log of each night you shared, with a one-tap button to tag each other.", go: "crew" },
  { b: 92, date: "2026-12-05", icon: "💡", t: "You might like", d: "Home suggests bands your crew rates 4 skulls or more, from people who rate the same bands highly as you. Add one to your bucket list in a tap, or hide it for good.", go: "home" },
  { b: 91, date: "2026-12-05", icon: "🗺️", t: "Venue map fixed", d: "The map in Stats now shows streets and cities behind your venue dots.", go: "stats:map" },
  { b: 86, date: "2026-12-04", icon: "🙋", t: "Who's in?", d: "Ask your crew who's going to a show, from Discover or any upcoming show. They answer Going, Maybe or Can't, and you see everyone's answer in one place.", go: "inbox", hero: true },
  { b: 86, date: "2026-12-04", icon: "📼", t: "On this day", d: "Home shows the shows you saw on today's date in past years, with an optional morning notification.", go: "home" },
  { b: 86, date: "2026-12-04", icon: "🗺️", t: "Venue map", d: "Stats has a map of every venue you've been to. Bigger dots mean more shows.", go: "stats:map" },
  { b: 86, date: "2026-12-04", icon: "🏆", t: "Crew milestones", d: "The crew feed calls out big nights: someone's 50th show, or their 5th time seeing a band." },
  { b: 86, date: "2026-12-04", icon: "🤝", t: "Went together?", d: "If someone in your crew logged the same show on their own, we'll offer to tag them so it shows you went together." },
  { b: 86, date: "2026-12-04", icon: "🎧", t: "Setlists to Spotify", d: "Tap any song in a setlist to play it on Spotify, or copy the whole set to build a playlist." },
  { b: 85, date: "2026-12-04", icon: "🧭", t: "Bands and Past shows, tidied up", d: "Discover's Bands and Past shows views now match the cleaner Tours view: one search line and swipeable filters.", go: "disc:bands" },
  { b: 85, date: "2026-12-04", icon: "⏳", t: "Crew request reminders", d: "If a crew request sits for a week, we'll send one friendly reminder so it doesn't get lost." },
  { b: 85, date: "2026-12-04", icon: "📱", t: "Room to breathe", d: "The + button no longer covers the bottom of lists, and older photos now load faster in the Vault and feed." },
  { b: 84, date: "2026-12-04", icon: "🎶", t: "Songs heard live", d: "Stats → Bands now shows your most-heard songs live, from your shows' setlists.", go: "stats" },
  { b: 84, date: "2026-12-04", icon: "🙈", t: "What they've been playing", d: "Band pages can show a band's latest setlist and most-played songs. It stays hidden until you tap it, so no spoilers." },
  { b: 83, date: "2026-12-04", icon: "🎤", t: "Setlists, smoother", d: "Get the setlist works on the first tap now. If anyone already pulled a show's setlist, yours fills in when you open it, and recent shows fill in on their own once the setlist is posted." },
  { b: 82, date: "2026-12-04", icon: "🧭", t: "Cleaner Discover", d: "Search and a Filters button up top, one swipeable row of band filters, and tidier tour cards. Where, sort, genre and tour size are all in Filters.", go: "disc" },
  { b: 82, date: "2026-12-04", icon: "📍", t: "Smarter \"venues you've been to\"", d: "Now checks the city and state too, so a Fillmore in another city no longer counts." },
  { b: 81, date: "2026-12-04", hero: true, pin: true, icon: "🎤", t: "Setlists are live!", d: "setlist.fm is connected. Get the full setlist for any past show, search old tours in Discover → Past shows, and import your setlist.fm history in Settings.", go: "disc:past" },
  { b: 81, date: "2026-12-04", icon: "📝", t: "Missing setlists", d: "If a band's set isn't on setlist.fm yet, the show says so, links you to add it, and can check again later." },
  { b: 79, date: "2026-11-24", icon: "🩹", t: "Crew names and photos fixed", d: "Crew members who changed their name, username or photo now show up correctly for everyone.", go: "crew" },
  { b: 78, date: "2026-11-23", icon: "📊", t: "Stats: see it all", d: "A new All view shows every stat on one page, and Bands now counts the bands you've seen more than once.", go: "stats" },
  { b: 78, date: "2026-11-23", icon: "📲", t: "Alerts and home screen tips", d: "Activity reminds you to turn on phone alerts and shows how to add Pit Log to your home screen." },
  { b: 78, date: "2026-11-23", icon: "⚡", t: "Faster all around", d: "Quicker start-up, faster lists and screens, and smaller photo downloads." },
  { b: 77, date: "2026-11-23", icon: "📍", t: "Tours near you", d: "Set your ZIP and how far you'll travel. Discover shows tours in that radius, with the distance on each date.", go: "disc" },
  { b: 77, date: "2026-11-23", icon: "🤘", t: "Show day mode", d: "On the day of a show: start time, directions, your crew, and quick ratings for each band as the night goes." },
  { b: 77, date: "2026-11-23", icon: "👥", t: "People you may know", d: "Crew suggestions on the Crew tab: friends of your crew and people who were at your shows.", go: "crew" },
  { b: 77, date: "2026-11-23", icon: "🧹", t: "Clean up names", d: "Merge bands or venues spelled two ways in Settings → Band and venue names." },
  { b: 76, date: "2026-11-23", icon: "🔔", t: "Activity inbox", d: "Tap the bell for crew requests, tags, comments and 🤘s in one place.", go: "inbox" },
  { b: 76, date: "2026-11-23", icon: "✍️", t: "Shorter show forms", d: "Upcoming shows ask only for plans. Rating and memories wait until after the night." },
  { b: 76, date: "2026-11-23", icon: "⚙️", t: "Settings has its own screen", d: "Open it from your account menu or the bottom of your profile." },
  { b: 76, date: "2026-11-23", icon: "📊", t: "Lighter Stats", d: "Stats now split into Overview, Bands & crew, Spend and Patches." },
  { b: 76, date: "2026-11-23", icon: "↩️", t: "Undo", d: "Deleted a show or removed a photo by mistake? Tap Undo on the message that pops up." },
  { b: 75, date: "2026-11-23", icon: "📜", t: "Setlists are coming", d: "Setlist features show a coming-soon note until setlist.fm is connected. Privacy policy and terms were refreshed too." },
  { b: 74, date: "2026-11-22", icon: "🗺️", t: "Tour names on show cards", d: "Your Shows list now shows each show's tour name when it has one.", go: "shows" },
  { b: 73, date: "2026-11-22", icon: "📐", t: "Tidier show cards", d: "Names, ratings and tags on show cards now line up on clean rows." },
  { b: 72, date: "2026-11-22", icon: "🏷️", t: "Tag crew in photos", d: "Tag friends in photos and videos (each one on its own when you add several). They can add them to their own log of the show." },
  { b: 72, date: "2026-11-22", icon: "⭐", t: "How it rates", d: "See your rating next to everyone else's on a show, and how you rate compared with each crew member.", },
  { b: 72, date: "2026-11-22", icon: "📷", t: "Photos on profiles", d: "Crew profiles have a Photos view with everything they've shared in one place.", go: "crew" },
  { b: 72, date: "2026-11-22", icon: "🔃", t: "Rotate photos and videos", d: "Turn a sideways shot the right way from the photo viewer." },
  { b: 72, date: "2026-11-22", icon: "↩️", t: "Back button works", d: "The phone's back button now steps back one screen at a time instead of closing everything." },
  { b: 69, date: "2026-11-22", icon: "🎥", t: "Videos", d: "Add clips up to 60 seconds to any show's photos. They play in the Vault too.", go: "vault" },
  { b: 68, date: "2026-11-22", icon: "🏅", t: "77 patches", d: "Level up ladders for shows, bands, venues, states and more, plus one-offs like Hell Week and Called It.", go: "stats:patches" },
  { b: 67, date: "2026-11-22", icon: "🖼️", t: "Tour poster offers", d: "Logged a tour someone else has a poster for? Preview it and add it to your show in one tap." },
  { b: 66, date: "2026-11-22", icon: "🎸", t: "Band pages", d: "Tap any band for their photo, bio, your history with them, your crew and upcoming dates. Browse them in Discover → Bands.", go: "disc:bands" },
  { b: 66, date: "2026-11-22", icon: "⏳", t: "Countdown opens your show", d: "Tap \"Days until next show\" at the top to jump straight to it." },
  { b: 65, date: "2026-11-22", icon: "🏠", t: "Opens on Home", d: "Pit Log now starts on your recap and Crew feed." },
  { b: 64, date: "2026-11-22", icon: "🔔", t: "Phone notifications", d: "Tags, comments, crew requests, show day and tickets on sale. Turn them on in Settings → Phone notifications.", go: "me:push" },
  { b: 63, date: "2026-11-22", icon: "🔄", t: "Pull to refresh on iPhone", d: "Pull down in the home-screen app to refresh. New versions now load on their own." },
  { b: 62, date: "2026-11-22", icon: "🤘", t: "Horns up and comments", d: "Throw 🤘 and comment on your crew's shows, right from the feed." },
  { b: 61, date: "2026-11-22", icon: "📰", t: "Crew feed", d: "Home now shows what your crew logged lately, with quick stats on top.", go: "home" },
  { b: 60, date: "2026-11-22", icon: "🏷️", t: "Approve tags", d: "Confirm or decline when a friend tags you, and choose whether you show as First L. or @username.", go: "me" },
  { b: 58, date: "2026-11-17", icon: "🌙", t: "Tonight shares", d: "Sharing a show on the day says \"We'll be there tonight!\"" },
  { b: 57, date: "2026-11-17", icon: "📣", t: "Who you went with on shares", d: "Share images list up to 3 of your crew, plus how many more." },
];
const seenBuildOf = () => { const p = Number(PROFILE && PROFILE.seenBuild) || 0; let l = 0; try { l = Number(localStorage.getItem("pitlog.seenBuild." + (ME && ME.uid))) || 0; } catch (_) {} return Math.max(p, l); };
async function markSeen(){
  try { localStorage.setItem("pitlog.seenBuild." + ME.uid, String(MY_BUILD)); } catch (_) {}
  if ((Number(PROFILE.seenBuild) || 0) >= MY_BUILD) return;
  PROFILE.seenBuild = MY_BUILD; try { await updateDoc(doc(fdb, "users", ME.uid), { seenBuild: MY_BUILD }); } catch (_) {}
}
function showWhatsNew(all){
  const since = seenBuildOf();
  // People who've never been shown this get recent highlights, not the whole history.
  let list = all ? WHATS_NEW : WHATS_NEW.filter(x => x.b > since && x.b <= MY_BUILD);
  if (!all && !since) list = WHATS_NEW.slice(0, 6);
  // Big launches (pin) go first for anyone who hasn't seen them yet, ahead of newer, smaller updates.
  if (!all) { const pins = WHATS_NEW.filter(x => x.pin && x.b > since && x.b <= MY_BUILD); list = [...pins, ...list.filter(x => !pins.includes(x))]; }
  if (!list.length) { if (!all) markSeen(); return false; }
  const more = !all && list.length > 6, shown = all ? list : list.slice(0, 6);
  const root = $("#modalRoot");
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="What's new in Pit Log"><div class="mbox wnew">
    <h3>What's new in Pit Log</h3>
    ${!all ? `<div class="ro">Since you were last here:</div>` : ""}
    <div class="wnlist">${shown.map((x, i) => `<${x.go ? `button data-wngo="${esc(x.go)}"` : "div"} class="wnitem${x.hero ? " hero" : ""}"><span class="wni">${x.icon}</span><span><b>${esc(x.t)}</b><span class="ro">${esc(x.d)}</span>${all ? `<span class="wnd">${esc(fmtDate(x.date))}</span>` : ""}</span>${x.go ? `<span class="chev">›</span>` : ""}</${x.go ? "button" : "div"}>`).join("")}</div>
    ${more ? `<button class="linkbtn" data-wnall>See all ${list.length} updates</button>` : ""}
    <a class="wnhist" href="version-history.html" target="_blank" rel="noopener">Full version history ›</a>
    <div class="mbtns"><button class="btn red" data-wnok>Got it</button></div></div></div>`;
  root.onclick = e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.hasAttribute("data-wnall")) { showWhatsNew(true); return; }
    if (b.hasAttribute("data-wnok")) { root.innerHTML = ""; root.onclick = null; markSeen(); return; }
    if (b.dataset.wngo) { root.innerHTML = ""; root.onclick = null; markSeen(); whatsNewGo(b.dataset.wngo); }
  };
  return true;
}
function whatsNewGo(go){
  const [tab, sub] = go.split(":");
  if (tab === "backfill") { startBackfill(); return; }
  if (tab === "disc") { S.disc.view = sub || "up"; }
  if (tab === "vault" && S.vault) S.vault.type = "videos";
  if (tab === "stats" && sub) S.statView = sub;
  if (tab === "me" && (sub === "push" || sub === "linked" || sub === "crewnames" || sub === "data")) { S.tab = "settings"; S.setSec = sub; renderTab(); window.scrollTo(0, 0); return; }
  S.tab = tab; renderTab(); window.scrollTo(0, 0);
}
// Once per launch, after your log has loaded, if nothing else is open.
let WN_DONE = false;
function maybeWhatsNew(){
  if (WN_DONE || !S.loaded || !PROFILE || !MY_BUILD) return; WN_DONE = true;
  if (seenBuildOf() >= MY_BUILD) return;
  if (S.open || $("#modalRoot").innerHTML || START_GO) { markSeen(); return; }
  showWhatsNew(false);
}

/* ---------- Pull to refresh + update check ----------
   iPhone home-screen apps have no pull-to-refresh, so draw our own: pull down from the very top, let go to reload.
   Any installed copy also checks for a newer build when it comes back to the screen. */
const STANDALONE = !!(window.navigator.standalone || (window.matchMedia && matchMedia("(display-mode: standalone)").matches));
const IOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
if (STANDALONE && IOS) {
  const ptr = document.createElement("div"); ptr.className = "ptr"; ptr.innerHTML = `<span class="ptr-i">🤘</span><span class="ptr-t">Pull to refresh</span>`;
  document.body.appendChild(ptr);
  let y0 = null, dy = 0;
  const blocked = t => document.body.style.overflow === "hidden" || $("#modalRoot")?.innerHTML || $(".sharemodal") || $(".cropmodal") || (t && t.closest && t.closest("input,textarea,select,.cropview,.wimg"));
  document.addEventListener("touchstart", e => { y0 = (window.scrollY <= 0 && e.touches.length === 1 && !blocked(e.target)) ? e.touches[0].clientY : null; dy = 0; }, { passive: true });
  document.addEventListener("touchmove", e => {
    if (y0 === null) return; dy = e.touches[0].clientY - y0;
    if (dy <= 0 || window.scrollY > 0) { ptr.style.transform = ""; ptr.classList.remove("show", "ready"); return; }
    const d = Math.min(dy * 0.5, 90); ptr.classList.add("show"); ptr.classList.toggle("ready", d >= 64);
    ptr.style.transform = `translate(-50%, ${d}px)`; ptr.querySelector(".ptr-t").textContent = d >= 64 ? "Let go to refresh" : "Pull to refresh";
    ptr.querySelector(".ptr-i").style.transform = `rotate(${d * 4}deg)`;
  }, { passive: true });
  document.addEventListener("touchend", () => {
    if (y0 === null) return; const go = dy * 0.5 >= 64; y0 = null;
    if (go) { ptr.classList.add("spin"); ptr.querySelector(".ptr-t").textContent = "Refreshing…"; setTimeout(() => location.reload(), 150); }
    else { ptr.style.transform = ""; ptr.classList.remove("show", "ready"); }
  }, { passive: true });
}
// Newer build on the server? Reload quietly if nothing is open, otherwise offer it.
const MY_BUILD = Number(((document.querySelector('script[src*="app.min.js?v="], script[src*="app.js?v="]') || {}).src || "").split("v=")[1]) || 0;
let lastCheck = 0;
async function checkForUpdate(){
  if (!MY_BUILD || Date.now() - lastCheck < 60000) return; lastCheck = Date.now();
  try {
    const html = await (await fetch("./?u=" + Date.now(), { cache: "no-store" })).text();
    const v = Number((html.match(/app(?:\.min)?\.js\?v=(\d+)/) || [])[1]) || 0;
    if (v <= MY_BUILD) return;
    const busyNow = S.open || $("#modalRoot")?.innerHTML || $(".sharemodal") || $(".cropmodal") || document.activeElement?.matches?.("input,textarea");
    if (!busyNow) { location.reload(); return; }
    if (!$(".updbar")) { const b = document.createElement("button"); b.className = "updbar"; b.textContent = "A new version of Pit Log is ready. Tap to update."; b.onclick = () => { if (editOpen() && editChanged()) leaveEdit(); else if (!holdForm(() => location.reload())) location.reload(); }; document.body.appendChild(b); }
  } catch (_) {}
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && STANDALONE) checkForUpdate(); });
