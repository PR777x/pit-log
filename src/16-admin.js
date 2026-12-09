/* ---------- Admin (site owner only) ----------
   One place to run Pit Log: what needs attention, who's using it and which screens, what's being tracked and what
   it costs to store, past nights still missing a setlist (fill them one at a time or in a batch), and health checks.
   Site traffic and Reports and moderation open from here too. The server refuses all of it for anyone else. */
const ADM = { data: null, err: "", tab: "overview", sort: "last", open: "", run: null, res: {}, showNone: false, q: "", arm: "", nudged: {}, busy: "" };
try { ADM.tab = localStorage.getItem("pitlog.admTab") || "overview"; } catch (_) {}
const ADM_TABS = [["overview", "Overview"], ["people", "People"], ["content", "Content"], ["setlists", "Setlists"], ["health", "Health"], ["tools", "Tools"]];
const SCREEN_NAMES = { landing: "Sign-in page", home: "Home", shows: "Shows", cal: "Calendar", disc: "Discover · Tours", "disc-bands": "Discover · Bands", "disc-past": "Discover · Past shows",
  vault: "Vault", stats: "Stats", crew: "Crew", friend: "Crew profile", me: "Profile", search: "Search", profile: "Public profile", band: "Band page", inbox: "Activity",
  settings: "Settings", showday: "Show day", show: "Show details", add: "Add / edit show", traffic: "Site traffic", admin: "Admin", other: "Other" };
const gb = b => b >= 1e9 ? (b / 1e9).toFixed(2) + " GB" : b >= 1e6 ? (b / 1e6).toFixed(1) + " MB" : b >= 1e3 ? Math.round(b / 1e3) + " KB" : (b || 0) + " B";
const usd = n => n >= 1 ? "$" + n.toFixed(2) : n > 0 ? (n < 0.01 ? "<$0.01" : "$" + n.toFixed(2)) : "$0";
const admPulseCount = () => { const p = FEAT.pulse; return p ? (p.setlists ? 1 : 0) + (p.reports || 0) + (p.errors ? 1 : 0) + (p.caps ? 1 : 0) + (p.dupShows ? 1 : 0) : 0; };
function lastSeen(d){ if (!d) return "Not in 30 days"; const n = Math.round((Date.parse(todayISO) - Date.parse(d)) / 864e5); return n <= 0 ? "Today" : n === 1 ? "Yesterday" : `${n} days ago`; }

async function renderAdmin(fresh){
  const shell = body => { $("#view").innerHTML = `<div class="crew setscreen admin"><button class="backlink" data-settings>‹ Settings</button><section class="sect"><h2 class="seth">Admin</h2>
    <div class="ro">Only you can see this page.</div>
    <div class="seg admseg" role="tablist">${ADM_TABS.map(([k, l]) => `<button type="button" role="tab" data-admtab="${k}" aria-selected="${ADM.tab === k}">${l}${k === "setlists" && ADM.data && ADM.data.setlists.todoCount ? ` <span class="badge-n">${ADM.data.setlists.todoCount}</span>` : ""}</button>`).join("")}</div>
    ${ADM.tab === "overview" ? `<div class="admtools"><button class="setmi" data-traffic><span><b>Site traffic</b><span class="ro">Visits, screens and sources by day</span></span><span class="chev" aria-hidden="true">›</span></button>
      <button class="setmi" data-moderation><span><b>Reports and moderation</b><span class="ro">${ADM.data && ADM.data.health.openReports ? `${ADM.data.health.openReports} open` : "Reports, suspensions"}</span></span><span class="chev" aria-hidden="true">›</span></button></div>` : ""}
    <div id="admBody">${body}</div></section></div>`; };
  if (!ADM.data || fresh) {
    shell(`<div class="ro">Loading everything… (this reads every account, show and file, so it takes a few seconds)</div>`);
    try { ADM.data = await callAccount("admin"); ADM.err = ""; FEAT.pulse = ADM.data.pulse; }
    catch (e) { ADM.err = e.message || String(e); }
    if (S.tab !== "admin") return;
  }
  if (ADM.err) { shell(`<div class="ro">Couldn't load: ${esc(ADM.err)}</div><button class="btn" data-admreload>Try again</button>`); return; }
  const body = { overview: admOverview, people: admPeople, content: admContent, setlists: admSetlists, health: admHealth, tools: admTools }[ADM.tab] || admOverview;
  shell(body(ADM.data) + `<div class="ro admfoot">Loaded ${esc(new Date(ADM.data.pulse.at).toLocaleTimeString())} · <button class="linkbtn" data-admreload>Refresh</button></div>`);
}
const admTile = (l, v, sub) => `<div class="tile"><div class="lbl">${l}</div><div class="v num">${v}</div>${sub ? `<div class="ro" style="font-size:12px">${sub}</div>` : ""}</div>`;

function admOverview(d){
  const t = d.totals, h = d.health, att = [];
  if (d.setlists.todoCount) att.push(["setlists", "🎶", `${d.setlists.todoCount} past night${d.setlists.todoCount > 1 ? "s" : ""} missing a setlist`, "Fill them from setlist.fm"]);
  if (h.openReports) att.push(["moderation", "🚩", `${h.openReports} open report${h.openReports > 1 ? "s" : ""}`, "Review in Reports and moderation"]);
  if (h.errors) att.push(["health", "⚠️", `${h.errors} app error${h.errors > 1 ? "s" : ""} in the last day`, (h.errorTop[0] || {}).m || ""]);
  if (h.caps.length) att.push(["health", "🛑", `${h.caps.length} daily limit${h.caps.length > 1 ? "s" : ""} hit today`, h.caps.map(c => `@${c.who} (${c.kind})`).join(", ")]);
  if (!h.catalogFresh) att.push(["health", "📅", "Discover catalog didn't refresh today", `Last update: ${h.catalog || "never"}`]);
  if ((d.dupShows || []).length) att.push(["content", "🧹", `${d.dupShows.length} possible duplicate show${d.dupShows.length > 1 ? "s" : ""}`, "Two confirmed shows on one day for the same person"]);
  const dupN = d.bandDupes.length + d.venueDupes.length; if (dupN) att.push(["content", "🔤", `${dupN} band or venue name${dupN > 1 ? "s" : ""} spelled more than one way`, "See Content"]);
  const monthly = d.cost.storage + d.cost.download;
  return `<h3>Needs attention</h3>${att.length ? `<div class="admatt">${att.map(([tab, ic, a, b]) => `<button type="button" class="tipcard admcard" ${tab === "moderation" ? "data-moderation" : `data-admtab="${tab}"`}><span class="tipic" aria-hidden="true">${ic}</span><span class="tipt"><b>${esc(a)}</b><span class="ro">${esc(b)}</span></span></button>`).join("")}</div>` : `<div class="ro">Nothing right now. 🤘</div>`}
    <h3 style="margin-top:18px">At a glance</h3>
    <div class="stats"><div class="tiles">${admTile("Accounts", t.users)}${admTile("Active · 7 days", t.active7)}${admTile("Active · 30 days", t.active30)}${admTile("Shows logged", t.shows)}
      ${admTile("Bands", t.bands)}${admTile("Venues", t.venues)}${admTile("Songs", t.songs, `${t.songPlays} in setlists`)}${admTile("Photos", t.photos)}${admTile("Videos", t.videos)}${admTile("Posters", t.posters)}
      ${admTile("Storage", gb(t.gb * 1e9))}${admTile("Est. cost / month", usd(monthly), monthly ? "" : "Inside the free tier")}</div></div>`;
}

function admPeople(d){
  const sorts = { last: ["Last seen", (a, b) => (b.last || "").localeCompare(a.last || "") || b.days30 - a.days30], days: ["Days active", (a, b) => b.days30 - a.days30], shows: ["Shows", (a, b) => b.shows - a.shows],
    media: ["Photos", (a, b) => (b.photos + b.videos) - (a.photos + a.videos)], bytes: ["Storage", (a, b) => b.bytes - a.bytes], joined: ["Newest", (a, b) => (b.joined || 0) - (a.joined || 0)] };
  const q = ADM.q.trim().toLowerCase(), list = d.people.filter(p => !q || p.handle.toLowerCase().includes(q) || p.name.toLowerCase().includes(q)).sort((sorts[ADM.sort] || sorts.last)[1]);
  const row = p => { const open = ADM.open === p.uid, scr = Object.entries(p.scr || {}).sort((a, b) => b[1] - a[1]), top = scr[0] ? scr[0][1] : 1;
    return `<div class="admp${open ? " open" : ""}"><button type="button" class="admprow" data-admopen="${esc(p.uid)}" aria-expanded="${open}">${avatar(p.photo, p.name)}
      <span class="admpt"><b>${esc(p.name)}</b><span class="ro">@${esc(p.handle)}${p.suspended ? " · suspended" : ""} · ${esc(lastSeen(p.last))}</span></span>
      <span class="admpn"><b class="num">${p.shows}</b><span class="lbl">shows</span></span><span class="admpn days"><b class="num">${p.days30}</b><span class="lbl">days</span></span><span class="admpn"><b class="num">${gb(p.bytes)}</b><span class="lbl">${usd(p.cost)}/mo</span></span></button>
      ${open ? `<div class="admpd">
        <div class="admkv"><span>Joined</span><b>${p.joined ? esc(fmtDate(new Date(p.joined).toISOString().slice(0, 10))) : "?"}</b><span>Crew</span><b>${p.crew}</b><span>Upcoming</span><b>${p.upcoming}</b><span>Setlists</span><b>${p.setlists} of ${p.shows}</b>
          <span>Bands / venues</span><b>${p.bands} / ${p.venues}</b><span>Photos · videos</span><b>${p.photos} · ${p.videos}</b><span>Posters · merch</span><b>${p.posters} · ${p.merch}</b><span>Phone alerts</span><b>${p.pushOn ? "On" : "Off"}</b></div>
        <div class="lbl" style="margin-top:10px">Storage</div><div class="ro">${["photo", "video", "poster", "merch", "thumb"].filter(k => p.byKind[k]).map(k => `${k} ${gb(p.byKind[k])}`).join(" · ") || "Nothing uploaded"}</div>
        <div class="lbl" style="margin-top:10px">Screens · last 30 days</div>${scr.length ? `<div class="rank">${scr.slice(0, 12).map(([k, v]) => `<div class="row"><span class="n">${esc(SCREEN_NAMES[k] || k)}</span><span class="num lbl" style="color:var(--bone)">${v}</span><div class="track"><i style="width:${(v / top * 100).toFixed(1)}%"></i></div></div>`).join("")}</div>` : `<div class="ro">No screen counts yet (they started with this update).</div>`}
      </div>` : ""}</div>`; };
  return `<div class="admbar"><input class="search" id="admq" placeholder="Find a person" value="${esc(ADM.q)}" autocomplete="off">
      <select id="admsort" aria-label="Sort">${Object.entries(sorts).map(([k, [l]]) => `<option value="${k}"${ADM.sort === k ? " selected" : ""}>${l}</option>`).join("")}</select>
      <button class="btn ghost sm" data-admcsv>Download CSV</button></div>
    <div class="ro">${list.length} of ${d.people.length} accounts. "Days" is days opened in the last 30. Cost is that person's share of storage and photo views at list price.</div>
    <div class="admplist">${list.map(row).join("")}</div>`;
}

function admContent(d){
  const t = d.totals, c = d.cost, rank = (rows, l, fmt) => rows.length ? `<div class="rank">${rows.map(r => `<div class="row"><span class="n">${esc(fmt(r))}</span><span class="num lbl" style="color:var(--bone)">${l(r)}</span><div class="track"><i style="width:${(l(r) / l(rows[0]) * 100).toFixed(1)}%"></i></div></div>`).join("")}</div>` : `<div class="ro">Nothing yet.</div>`;
  // Tap the spelling to keep, then tap again to rename the others in everyone's shows.
  const dup = (rows, what, kind) => rows.length ? rows.map((r, i) => `<div class="admdup">${r.spellings.map((x, j) => { const k = `${kind}|${i}|${j}`;
    return `<button type="button" class="chip${ADM.arm === k ? " arm" : ""}" data-admmerge="${esc(k)}"${ADM.busy ? " disabled" : ""}>${ADM.arm === k ? `Tap again: rename all to “${esc(x.s)}”` : `${esc(x.s)} <span class="lbl">${x.n}</span>`}</button>`; }).join("")}</div>`).join("") : `<div class="ro">No ${what} spelled two ways. 👌</div>`;
  const dl = d.dupShows || [];
  const k = t.kinds || {};
  return `<div class="stats"><div class="tiles">${admTile("Bands", t.bands)}${admTile("Venues", t.venues)}${admTile("Different songs", t.songs)}${admTile("Songs in setlists", t.songPlays)}${admTile("Photos", t.photos)}${admTile("Videos", t.videos)}${admTile("Posters", t.posters)}${admTile("Merch pics", t.merch)}</div></div>
    <h3 style="margin-top:18px">Storage and cost</h3>
    <div class="ro">${gb(t.gb * 1e9)} stored: ${["photo", "video", "poster", "merch", "thumb", "other"].filter(x => k[x]).map(x => `${x} ${gb(k[x])}`).join(" · ") || "nothing yet"}.</div>
    <div class="admcost"><div><span>Storage</span><b>${usd(c.storage)}</b><span class="ro">${usd(c.listStorage)} at list price; first ${c.price.freeGb} GB free</span></div>
      <div><span>Photo views (downloads)</span><b>${usd(c.download)}</b><span class="ro">${usd(c.listDownload)} at list price; first ${c.price.freeDownloadGb} GB/month free</span></div>
      <div><span>Per active person</span><b>${usd((c.listStorage + c.listDownload) / Math.max(1, t.active30))}</b><span class="ro">list price, before the free tier</span></div></div>
    <div class="ro">Assumes $${c.price.gbMonth}/GB-month stored and $${c.price.gbDownload}/GB downloaded, with every file viewed about ${c.price.viewsPerMonth}× a month. Firestore reads and Cloud Functions aren't included; at this size they're inside the free daily quota. Your Google Cloud billing page has the real bill.</div>
    <div class="two"><section><h3>Top bands</h3>${rank(d.topBands.slice(0, 15), r => r.people, r => `${r.name} · ${r.shows} show${r.shows > 1 ? "s" : ""}`)}</section>
      <section><h3>Top venues</h3>${rank(d.topVenues.slice(0, 15), r => r.people, r => `${r.name}${r.city ? ", " + r.city : ""}`)}</section></div>
    <section><h3>Most-logged songs</h3>${rank(d.topSongs, r => r.n, r => r.s)}</section>
    <h3 style="margin-top:18px">Same band, different spellings</h3><div class="ro">Tap the spelling to keep, then tap again. Every show (and public copy) using the other spellings is renamed, ratings and setlists included.</div>${dup(d.bandDupes, "bands", "band")}
    <h3 style="margin-top:18px">Same venue, different spellings</h3>${dup(d.venueDupes, "venues", "venue")}
    <h3 style="margin-top:18px">Possible duplicate shows <span class="lbl">${dl.length}</span></h3><div class="ro">One person with two or more confirmed shows on the same day. Shows marked "Not confirmed / maybe" don't count, and people can tap "Not a duplicate" on the show. They also see a note on the show itself; Let them know adds a reminder to their Activity.</div>
    ${dl.length ? dl.map(x => `<div class="admdl"><div class="admsld"><b>${esc(shortDate(x.date))}</b><span class="lbl">${esc(x.date.slice(0, 4))}</span></div><div class="admslt"><b>@${esc(x.handle)}${x.same ? " · same headliner twice" : ""}</b><span class="ro">${x.shows.map(e => esc(e.band + (e.venue ? " @ " + e.venue : ""))).join(" · ")}</span></div>
      ${ADM.nudged[x.uid + x.date] ? `<span class="ro">Sent ✓</span>` : `<button class="btn sm ghost" data-admnudge="${esc(x.uid + "|" + x.date)}">Let them know</button>`}</div>`).join("") : `<div class="ro">None. 👌</div>`}`;
}

function admSetlists(d){
  const s = d.setlists, run = ADM.run;
  const row = (n, recheck) => { const r = ADM.res[n.id];
    return `<div class="admsl${r ? (r.found ? " ok" : " miss") : ""}"><div class="admsld"><b>${esc(shortDate(n.date))}</b><span class="lbl">${esc(n.date.slice(0, 4))}</span></div>
      <div class="admslt"><b>${esc(n.bands.join(" · "))}</b><span class="ro">${esc([n.venue, n.city].filter(Boolean).join(", "))} · ${n.copies} cop${n.copies > 1 ? "ies" : "y"} (${n.who.map(h => "@" + esc(h)).join(", ")})${n.borrow ? " · someone already has it" : ""}</span>
        ${r ? `<span class="admslr">${r.busy ? "Checking setlist.fm…" : r.error ? esc(r.error) : r.found ? `✓ ${r.songs} songs for ${r.found} band${r.found > 1 ? "s" : ""}, filled ${r.updated} cop${r.updated === 1 ? "y" : "ies"}` : "Not on setlist.fm yet"}</span>` : ""}</div>
      ${r && !r.busy && (r.found || r.error) ? "" : `<button class="btn sm${recheck ? " ghost" : " red"}" data-admsl="${esc(n.id)}"${run || (r && r.busy) ? " disabled" : ""}>${recheck ? "Check again" : "Get setlist"}</button>`}</div>`; };
  const left = s.todo.filter(n => !(ADM.res[n.id] && !ADM.res[n.id].busy)).length;
  return `<div class="ro">Past nights in anyone's log with no setlist. Get setlist looks up every band on the bill for that date on setlist.fm (or copies it from someone who already has it) and fills every copy that's empty. The daily job only covers the last 2 weeks; this covers everything. setlist.fm allows about 2 lookups a second, so a batch of 25 takes a minute or two.</div>
    <div class="admbar">${run ? `<span class="ro"><b>${run.done} of ${run.total}</b> checked · ${run.found} found</span><button class="btn ghost sm" data-admstop>Stop</button>` : left ? `<button class="btn red" data-admbulk="25">Get the next ${Math.min(25, left)}</button>${left > 25 ? `<button class="btn ghost" data-admbulk="${left}">All ${left}</button>` : ""}` : `<span class="ro">Queue is empty. 🤘</span>`}</div>
    <h3>To check <span class="lbl">${s.todoCount}</span></h3>${s.todo.length ? `<div class="admsllist">${s.todo.map(n => row(n)).join("")}</div>` : `<div class="ro">Nothing waiting.</div>`}
    ${s.todoCount > s.todo.length ? `<div class="ro">Showing the newest ${s.todo.length}. Refresh after a batch to load more.</div>` : ""}
    <h3 style="margin-top:18px"><button class="linkbtn" data-admnone aria-expanded="${ADM.showNone}">Not on setlist.fm (checked in the last 30 days) <span class="lbl">${s.noneCount}</span> ${ADM.showNone ? "▴" : "▾"}</button></h3>
    ${ADM.showNone ? (s.none.length ? `<div class="admsllist">${s.none.map(n => row(n, true)).join("")}</div>` : `<div class="ro">None.</div>`) : ""}`;
}

function admHealth(d){
  const h = d.health, ac = h.appCheck || [], acSum = k => ac.reduce((a, x) => a + (x[k] || 0), 0), acAll = acSum("valid") + acSum("invalid") + acSum("missing");
  return `<div class="stats"><div class="tiles">${admTile("Open reports", h.openReports)}${admTile("Suspended", h.suspended)}${admTile("App errors · 24h", h.errors)}${admTile("Limits hit today", h.caps.length)}
      ${admTile("Discover catalog", h.catalogFresh ? "Fresh" : "Stale", h.catalog ? `Updated ${esc(h.catalog)}` : "Never updated")}${admTile("setlist.fm", FEAT.setlist ? "On" : "Off")}${admTile("App build", MY_BUILD)}</div></div>
    <h3 style="margin-top:18px">App errors · last 24 hours</h3>${h.errorTop.length ? `<div class="rank">${h.errorTop.map(e => `<div class="row"><span class="n">${esc(e.m)}</span><span class="num lbl" style="color:var(--bone)">${e.n}</span></div>`).join("")}</div>` : `<div class="ro">None. 🤘</div>`}
    <h3 style="margin-top:18px">Daily limits hit today</h3><div class="ro">Limits per person per day: ${Object.entries({ requests: "crew requests", plans: "plans", comments: "comments", likes: "🤘s", reports: "reports" }).map(([, l]) => l).join(", ")}. Hitting one now and then is fine; the same person every day is worth a look.</div>
    ${h.caps.length ? h.caps.map(c => `<div class="ro">@${esc(c.who)}: ${esc(c.kind)} (${c.n})</div>`).join("") : `<div class="ro">Nobody today.</div>`}
    <h3 style="margin-top:18px">App Check · last 7 days</h3><div class="ro">Requests with a valid app token vs. without. Turn enforcement on once nearly all are valid.${acAll ? ` ${Math.round(acSum("valid") / acAll * 100)}% valid this week.` : " Not set up yet (needs the reCAPTCHA site key)."}</div>
    ${acAll ? `<div class="ttable"><div class="tr th"><span>Day</span><span>Valid</span><span>Invalid</span><span>Missing</span></div>${ac.slice().reverse().map(x => `<div class="tr"><span>${esc(shortDate(x.day))}</span><span>${x.valid || 0}</span><span>${x.invalid || 0}</span><span>${x.missing || 0}</span></div>`).join("")}</div>` : ""}`;
}

async function admFill(id){
  ADM.res[id] = { busy: true }; if (S.tab === "admin") renderAdmin();
  try { const r = await callAccount("adminSetlist", { id }); ADM.res[id] = r.error ? { error: r.error } : r; }
  catch (e) { ADM.res[id] = { error: e.message || "Couldn't reach setlist.fm" }; }
  if (S.tab === "admin" && ADM.tab === "setlists") renderAdmin();
  return ADM.res[id];
}
async function admBulk(n){
  const ids = ADM.data.setlists.todo.filter(x => !ADM.res[x.id]).slice(0, n).map(x => x.id); if (!ids.length) return;
  ADM.run = { done: 0, total: ids.length, found: 0, stop: false }; renderAdmin();
  for (const id of ids) { if (!ADM.run || ADM.run.stop) break; const r = await admFill(id); ADM.run.done++; if (r && r.found) ADM.run.found++; }
  const sum = ADM.run; ADM.run = null; if (S.tab === "admin") renderAdmin();
  toast(`Checked ${sum.done} night${sum.done > 1 ? "s" : ""}: ${sum.found} setlist${sum.found === 1 ? "" : "s"} found`, 4000);
}
function admCsv(){
  const cols = ["handle", "name", "joined", "last", "days30", "shows", "upcoming", "photos", "videos", "posters", "merch", "setlists", "bands", "venues", "crew", "bytes", "cost"];
  const q = v => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`;
  const rows = ADM.data.people.map(p => cols.map(c => q(c === "joined" ? (p.joined ? new Date(p.joined).toISOString().slice(0, 10) : "") : p[c])).join(","));
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([[cols.join(","), ...rows].join("\n")], { type: "text/csv" })); a.download = `pitlog-people-${todayISO}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
document.addEventListener("click", e => {
  const t = e.target.closest && e.target.closest("[data-admin],[data-admtab],[data-admreload],[data-admopen],[data-admsl],[data-admbulk],[data-admstop],[data-admnone],[data-admcsv]"); if (!t) return;
  if (t.hasAttribute("data-admin")) { S.tab = "admin"; renderTab(); window.scrollTo(0, 0); return; }
  if (S.tab !== "admin") return;
  if (t.dataset.admtab) { ADM.arm = ""; ADM.tab = t.dataset.admtab; try { localStorage.setItem("pitlog.admTab", ADM.tab); } catch (_) {} renderAdmin(); }
  else if (t.hasAttribute("data-admreload")) { ADM.res = {}; renderAdmin(true); }
  else if (t.dataset.admopen) { ADM.open = ADM.open === t.dataset.admopen ? "" : t.dataset.admopen; renderAdmin(); }
  else if (t.dataset.admsl) admFill(t.dataset.admsl);
  else if (t.dataset.admbulk) admBulk(Number(t.dataset.admbulk) || 25);
  else if (t.hasAttribute("data-admstop")) { if (ADM.run) ADM.run.stop = true; }
  else if (t.hasAttribute("data-admnone")) { ADM.showNone = !ADM.showNone; renderAdmin(); }
  else if (t.hasAttribute("data-admcsv")) admCsv();
});
document.addEventListener("input", e => { if (e.target.id === "admq") { ADM.q = e.target.value; clearTimeout(admCsv.t); admCsv.t = setTimeout(() => { renderAdmin(); const i = $("#admq"); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250); } });
document.addEventListener("change", e => { if (e.target.id === "admsort") { ADM.sort = e.target.value; renderAdmin(); } });

function admTools(){
  const a = (typeof ANNOUNCE !== "undefined" && ANNOUNCE && ANNOUNCE.text) ? ANNOUNCE : null;
  return `<h3>Banner for everyone</h3><div class="ro">Shows across the top of the app for every visitor until the end date or until you remove it. Each person can hide it with ×.</div>
    ${a ? `<div class="annbar${a.tone === "warn" ? " warn" : ""}" style="margin:10px 0"><span class="annic">${a.tone === "warn" ? "⚠️" : "📣"}</span><span class="annt">${esc(a.text)}${a.until ? ` <span class="ro">(until ${esc(fmtDate(a.until))})</span>` : ""}</span><span></span></div>` : `<div class="ro" style="margin:8px 0">No banner up right now.</div>`}
    <div class="admform"><label class="field"><span class="lbl">Message</span><textarea id="anText" maxlength="280" placeholder="Ex: Pit Log will be down for maintenance tonight 11 PM–midnight.">${esc(a ? a.text : "")}</textarea></label>
      <div class="row2"><label class="field"><span class="lbl">Link (optional)</span><input id="anLink" placeholder="https://… or ./?go=disc" value="${esc(a ? a.link || "" : "")}"></label><label class="field"><span class="lbl">Link text</span><input id="anLinkText" maxlength="40" placeholder="More" value="${esc(a ? a.linkText || "" : "")}"></label></div>
      <div class="row2"><label class="field"><span class="lbl">Show until (optional)</span><input id="anUntil" type="date" value="${esc(a ? a.until || "" : "")}"></label><label class="field"><span class="lbl">Style</span><select id="anTone"><option value="info">📣 News</option><option value="warn"${a && a.tone === "warn" ? " selected" : ""}>⚠️ Heads-up</option></select></label></div>
      <div class="tagrow"><button class="btn red" data-admann>${a ? "Update banner" : "Post banner"}</button>${a ? `<button class="btn ghost" data-admannclear>Remove banner</button>` : ""}</div></div>
    <h3 style="margin-top:22px">Message everyone</h3><div class="ro">Goes to every account (not suspended ones). Phone alerts and emails respect each person's "News from Pit Log" setting, and every email has an unsubscribe link. Send yourself a test first.</div>
    <div class="admform"><label class="field"><span class="lbl">Title</span><input id="bcTitle" maxlength="80" placeholder="Ex: Tour posters from your crew"></label>
      <label class="field"><span class="lbl">Message</span><textarea id="bcBody" maxlength="600" placeholder="What's new, in a sentence or two."></textarea></label>
      <label class="field"><span class="lbl">Link (optional)</span><input id="bcLink" placeholder="https://thepitlog.com/… or ./?go=disc"></label>
      <div class="admchecks"><label><input type="checkbox" id="bcAct" checked> Activity (bell)</label><label><input type="checkbox" id="bcPush" checked> Phone alert</label><label><input type="checkbox" id="bcMail"> Email</label></div>
      <div class="tagrow"><button class="btn" data-admbc="test">Send a test to me</button><button class="btn red" data-admbc="all">${ADM.arm === "bc" ? `Tap again to send to all ${ADM.data.totals.users}` : "Send to everyone"}</button></div><div class="ro" id="bcMsg"></div></div>
    <h3 style="margin-top:22px">Backups</h3><div class="ro">The database is backed up automatically every day (kept 14 days), and can be rolled back to any minute in the last 7 days. Download a copy to keep yourself: every profile, show, crew link and plan as one JSON file (no emails or phone tokens; photos stay in storage).</div>
    <div class="tagrow" style="margin-top:8px"><button class="btn" data-admexport${ADM.busy === "export" ? " disabled" : ""}>${ADM.busy === "export" ? "Preparing…" : "Download everything (JSON)"}</button></div>`;
}
async function admMerge(key){
  const [kind, i, j] = key.split("|"), rows = kind === "band" ? ADM.data.bandDupes : ADM.data.venueDupes, r = rows[Number(i)]; if (!r) return;
  if (ADM.arm !== key) { ADM.arm = key; renderAdmin(); return; }
  const to = r.spellings[Number(j)].s, from = r.spellings.map(x => x.s).filter(x => x !== to);
  ADM.arm = ""; ADM.busy = "merge"; renderAdmin();
  try { const res = await callAccount("adminMerge", { kind, to, from }); if (res.error) throw new Error(res.error); toast(`Renamed in ${res.changed} show${res.changed === 1 ? "" : "s"}`, 3500); ADM.busy = ""; renderAdmin(true); }
  catch (e) { ADM.busy = ""; toast(e.message || "Couldn't rename"); renderAdmin(); }
}
async function admBroadcast(mode){
  const v = id => ($("#" + id) || {}).value || "", msg = $("#bcMsg"), body = { title: v("bcTitle").trim(), body: v("bcBody").trim(), link: v("bcLink").trim(), activity: !!$("#bcAct")?.checked, push: !!$("#bcPush")?.checked, email: !!$("#bcMail")?.checked };
  if (!body.title || !body.body) { msg.textContent = "Add a title and a message."; return; }
  if (!body.activity && !body.push && !body.email) { msg.textContent = "Pick at least one way to send it."; return; }
  if (mode === "all" && ADM.arm !== "bc") { ADM.arm = "bc"; const keep = { ...body }; renderAdmin(); ["bcTitle", "bcBody", "bcLink"].forEach((id, k) => { const el = $("#" + id); if (el) el.value = [keep.title, keep.body, keep.link][k]; }); $("#bcAct").checked = keep.activity; $("#bcPush").checked = keep.push; $("#bcMail").checked = keep.email; return; }
  ADM.arm = ""; msg.textContent = mode === "test" ? "Sending you a test…" : "Sending to everyone… (this can take a minute)";
  try { const r = await callAccount("adminBroadcast", { ...body, test: mode === "test" }); if (r.error) throw new Error(r.error);
    msg.textContent = `${r.test ? "Test sent" : "Sent"}: ${r.activity} in Activity, ${r.push} phone alert${r.push === 1 ? "" : "s"}, ${r.email} email${r.email === 1 ? "" : "s"}.`; }
  catch (e) { msg.textContent = "Couldn't send: " + (e.message || e); }
}
async function admAnnounce(clear){
  const v = id => ($("#" + id) || {}).value || "";
  const body = clear ? { text: "" } : { text: v("anText"), link: v("anLink").trim(), linkText: v("anLinkText"), until: v("anUntil"), tone: v("anTone") };
  if (!clear && !body.text.trim()) { toast("Write the message first"); return; }
  try { const r = await callAccount("adminAnnounce", body); if (r.error) throw new Error(r.error); ANNOUNCE = r.cleared ? null : r.announce; try { localStorage.removeItem("pitlog.annGone"); } catch (_) {} drawAnnounce(); toast(r.cleared ? "Banner removed" : "Banner is up"); renderAdmin(); }
  catch (e) { toast(e.message || "Couldn't save the banner"); }
}
async function admExport(){
  ADM.busy = "export"; renderAdmin();
  try { const r = await callAccount("adminExport"); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(r, null, 1)], { type: "application/json" })); a.download = `pitlog-backup-${todayISO}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); toast(`Downloaded ${r.users.length} accounts`); }
  catch (e) { toast("Couldn't export: " + (e.message || e)); }
  ADM.busy = ""; if (S.tab === "admin") renderAdmin();
}
document.addEventListener("click", async e => {
  const t = e.target.closest && e.target.closest("[data-admmerge],[data-admnudge],[data-admbc],[data-admann],[data-admannclear],[data-admexport]"); if (!t || S.tab !== "admin") return;
  if (t.dataset.admmerge) admMerge(t.dataset.admmerge);
  else if (t.dataset.admnudge) { const [uid, date] = t.dataset.admnudge.split("|"); t.disabled = true; try { await callAccount("adminNudge", { uid, date }); ADM.nudged[uid + date] = 1; renderAdmin(); } catch (err) { toast(err.message || "Couldn't send"); t.disabled = false; } }
  else if (t.dataset.admbc) admBroadcast(t.dataset.admbc);
  else if (t.hasAttribute("data-admann")) admAnnounce(false);
  else if (t.hasAttribute("data-admannclear")) admAnnounce(true);
  else if (t.hasAttribute("data-admexport")) admExport();
});
