/* ---------- Admin (site owner only; lazy chunk "admin", loaded on first visit) ----------
   One place to run Pit Log: what needs attention, who's using it and which screens, what's being tracked and what
   it costs to store, past nights still missing a setlist (fill them one at a time or in a batch), and health checks.
   Site traffic and Reports and moderation open from here too. The server refuses all of it for anyone else. */
const ADM_TABS = [["overview", "Overview"], ["people", "People"], ["content", "Content"], ["bands", "Bands"], ["setlists", "Setlists"], ["health", "Health"], ["tours", "Tours"], ["tools", "Tools"]];
const SCREEN_NAMES = { "stats-bands": "Stats · All bands", "stats-venues": "Stats · All venues", "stats-songs": "Stats · All songs", landing: "Sign-in page", home: "Home", recap: "Home · Recap", foryou: "Home · For you", crewfeed: "Home · Your crew", whosin: "Home · Who's in", likes: "Home · You might like", newshows: "Home · Just announced", tags: "Home · Tags", shows: "Shows", cal: "Calendar", disc: "Discover · Tours", "disc-bands": "Discover · Bands", "disc-past": "Discover · Past shows",
  vault: "Vault", stats: "Stats", crew: "Crew", friend: "Crew profile", me: "Profile", search: "Search", profile: "Public profile", band: "Band page", inbox: "Activity",
  settings: "Settings", showday: "Show day", show: "Show details", add: "Add / edit show", traffic: "Site traffic", admin: "Admin", other: "Other" };
const gb = b => b >= 1e9 ? (b / 1e9).toFixed(2) + " GB" : b >= 1e6 ? (b / 1e6).toFixed(1) + " MB" : b >= 1e3 ? Math.round(b / 1e3) + " KB" : (b || 0) + " B";
const usd = n => n >= 1 ? "$" + n.toFixed(2) : n > 0 ? (n < 0.01 ? "<$0.01" : "$" + n.toFixed(2)) : "$0";
function lastSeen(d){ if (!d) return "Not in 30 days"; const n = Math.round((Date.parse(todayISO) - Date.parse(d)) / 864e5); return n <= 0 ? "Today" : n === 1 ? "Yesterday" : `${n} days ago`; }

async function renderAdminNow(fresh){
  const shell = body => { $("#view").innerHTML = `<div class="crew setscreen admin"><button class="backlink" data-settings>‹ Settings</button><section class="sect"><h2 class="seth">Admin</h2>
    <div class="ro">Only you can see this page.</div>
    <div class="seg admseg" role="tablist">${ADM_TABS.map(([k, l]) => `<button type="button" role="tab" data-admtab="${k}" aria-selected="${ADM.tab === k}">${l}${k === "setlists" && ADM.data && ADM.data.setlists.todoCount ? ` <span class="badge-n">${ADM.data.setlists.todoCount}</span>` : ""}</button>`).join("")}</div>
    ${ADM.tab === "overview" ? `<div class="admtools"><button class="setmi" data-traffic><span><b>Site traffic</b><span class="ro">Visits, screens and sources by day</span></span><span class="chev" aria-hidden="true">›</span></button>
      <button class="setmi" data-moderation><span><b>Reports and moderation</b><span class="ro">${ADM.data && ADM.data.health.openReports ? `${ADM.data.health.openReports} open` : "Reports, suspensions"}</span></span><span class="chev" aria-hidden="true">›</span></button></div>` : ""}
    <div id="admBody">${body}</div></section></div>`; };
  if (ADM.tab === "bands") { if (fresh) AB.list = null; shell(admBandsHtml()); if (!AB.list && !AB.busy) admBandsLoad(); return; } // needs only its own list, so it opens quickly
  if (!ADM.data || fresh) {
    shell(`<div class="ro">Loading everything… (this reads every account, show and file, so it takes a few seconds)</div>`);
    try { ADM.data = await callAccount("admin"); ADM.err = ""; FEAT.pulse = ADM.data.pulse; }
    catch (e) { ADM.err = e.message || String(e); }
    if (S.tab !== "admin") return;
  }
  if (ADM.err) { shell(`<div class="ro">Couldn't load: ${esc(ADM.err)}</div><button class="btn" data-admreload>Try again</button>`); return; }
  const body = { overview: admOverview, people: admPeople, content: admContent, setlists: admSetlists, health: admHealth, tours: admTours, tools: admTools }[ADM.tab] || admOverview;
  shell(body(ADM.data) + `<div class="ro admfoot">Loaded ${esc(new Date(ADM.data.pulse.at).toLocaleTimeString())} · <button class="linkbtn" data-admreload>Refresh</button></div>`);
}
// Tiles that go somewhere: go = "people:<sort>" or a tab name.
const admTile = (l, v, sub, go) => `<${go ? `button type="button" data-admgo="${go}"` : "div"} class="tile${go ? " admlink" : ""}"><div class="lbl">${l}</div><div class="v num">${v}</div>${sub ? `<div class="ro" style="font-size:12px">${sub}</div>` : ""}</${go ? "button" : "div"}>`;
// A ranked row you can open to see who logged it and on which shows.
function admRank(rows, kind, count, label){
  if (!rows.length) return `<div class="ro">Nothing yet.</div>`;
  return `<div class="rank admrank">${rows.map((r, i) => { const k = kind + "|" + i, open = ADM.open === k;
    return `<button type="button" class="row" data-admopen="${esc(k)}" aria-expanded="${open}"><span class="n">${esc(label(r))}</span><span class="num lbl" style="color:var(--bone)">${count(r)}</span><div class="track"><i style="width:${(count(r) / count(rows[0]) * 100).toFixed(1)}%"></i></div></button>${open ? admHits(r.hits, kind) : ""}`; }).join("")}</div>`;
}
function admHits(hits, kind){
  if (!hits || !hits.length) return `<div class="admhits ro">No details.</div>`;
  const people = {}; for (const h of hits) people[h.handle] = (people[h.handle] || 0) + 1;
  return `<div class="admhits"><div class="ro">${Object.entries(people).sort((a, b) => b[1] - a[1]).map(([h, n]) => `@${esc(h)} ${n}`).join(" · ")}</div>
    ${hits.slice(0, 60).map(h => `<div class="admhit"><span class="lbl">${esc(h.date)}</span><span>@${esc(h.handle)}</span><span class="ro">${esc(h.band)}${h.venue ? " @ " + esc(h.venue) : ""}${kind === "song" && h.by && h.by !== h.band ? ` · played by ${esc(h.by)}` : ""}${(kind === "bdup" || kind === "vdup") && h.as ? ` · spelled “${esc(h.as)}”` : ""}</span></div>`).join("")}
    ${hits.length > 60 ? `<div class="ro">…and ${hits.length - 60} more</div>` : ""}</div>`;
}

function admOverview(d){
  const t = d.totals, h = d.health, att = [], eg = h.errorGroups || [];
  if (d.setlists.todoCount) att.push(["setlists", "🎶", `${d.setlists.todoCount} past night${d.setlists.todoCount > 1 ? "s" : ""} missing a setlist`, "Fill them from setlist.fm"]);
  if (h.openReports) att.push(["moderation", "🚩", `${h.openReports} open report${h.openReports > 1 ? "s" : ""}`, "Review in Reports and moderation"]);
  if (h.errors) att.push(["health", "⚠️", `${h.errors} app error${h.errors > 1 ? "s" : ""} in the last day`, eg[0] ? `${eg[0].msg.slice(0, 90)} · tap for what it means` : ""]);
  if (h.caps.length) att.push(["health", "🛑", `${h.caps.length} daily limit${h.caps.length > 1 ? "s" : ""} hit today`, h.caps.map(c => `@${c.who} (${c.kind})`).join(", ")]);
  if (!h.catalogFresh) att.push(["health", "📅", "Discover catalog didn't refresh today", `Last update: ${h.catalog || "never"}`]);
  const dd = (d.dupShows || []).filter(x => !x.handled), strong = dd.filter(x => x.level >= 2).length;
  if (dd.length) att.push(["content", "🧹", `${dd.length} possible duplicate show${dd.length > 1 ? "s" : ""}`, `${strong} likely · same person, same or nearby night`]);
  if ((d.pulse || {}).tourAsks) att.unshift(["tours", "🚌", `${d.pulse.tourAsks} band tour histor${d.pulse.tourAsks > 1 ? "ies" : "y"} requested`, "People asked from band pages. They're at the top of Tours"]);
  const dupN = [...d.bandDupes, ...d.venueDupes].filter(x => !x.handled).length; if (dupN) att.push(["content", "🔤", `${dupN} band or venue name${dupN > 1 ? "s" : ""} spelled more than one way`, "Usually capital letters or a stray space. See Content"]);
  if (d.noLogo) att.push(["bands", "🎸", `${d.noLogo.toLocaleString()} of ${d.bandsAll.toLocaleString()} bands have no logo`, "They show a photo or a letter on lists. Most-logged first in Bands"]);
  const monthly = d.cost.storage + d.cost.download;
  return `<h3>Needs attention</h3>${att.length ? `<div class="admatt">${att.map(([tab, ic, a, b]) => `<button type="button" class="tipcard admcard" ${tab === "moderation" ? "data-moderation" : `data-admtab="${tab}"`}><span class="tipic" aria-hidden="true">${ic}</span><span class="tipt"><b>${esc(a)}</b><span class="ro">${esc(b)}</span></span></button>`).join("")}</div>` : `<div class="ro">Nothing right now. 🤘</div>`}
    <h3 style="margin-top:18px">At a glance</h3><div class="ro">Tap a number to see the people or details behind it.</div>
    <div class="stats"><div class="tiles">${admTile("Accounts", t.users, "", "people:joined")}${admTile("Active · 7 days", t.active7, "", "people:last")}${admTile("Active · 30 days", t.active30, "", "people:days")}${admTile("Shows logged", t.shows, "", "people:shows")}
      ${admTile("Bands", t.bands, "", "content:bands")}${admTile("Venues", t.venues, "", "content:venues")}${admTile("Songs", t.songs, `${t.songPlays} in setlists`, "content:songs")}${admTile("Photos", t.photos, "", "people:media")}${admTile("Videos", t.videos, "", "people:media")}${admTile("Posters", t.posters, "", "people:media")}
      ${admTile("Storage", gb(t.gb * 1e9), "", "people:bytes")}${admTile("Est. cost / month", usd(monthly), monthly ? "" : "Inside the free tier", "content:cost")}</div></div>`;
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

// Shows a spelling as it's really stored: capitals kept and stray spaces made visible.
const rawName = x => esc(x).replace(/^ +| +$/g, m => "␣".repeat(m.length)).replace(/ {2,}/g, m => "␣".repeat(m.length));
/* Suggested spellings (setlist.fm, Wikipedia, Ticketmaster), fetched a few at a time and saved on the server. */
ADM.sug = ADM.sug || {}; ADM.sugRun = false;
async function admSpellLoad(d){
  if (ADM.sugRun) return; const groups = [...d.bandDupes, ...d.venueDupes].filter(g => !ADM.sug[g.key]).map(g => ({ key: g.key, city: g.city || "", spellings: g.spellings.map(x => ({ s: x.s, n: x.n })) }));
  if (!groups.length) return; ADM.sugRun = true;
  try { for (let i = 0; i < 12; i++) { const r = await callAccount("adminSpell", { groups: groups.filter(g => !ADM.sug[g.key]) }); Object.assign(ADM.sug, r.sug || {}); ADM.sugQuota = !!r.quotaOut;
      if (ADM.tab === "content" && S.tab === "admin") renderAdmin(); if (!r.left) break; } } catch (_) {}
  ADM.sugRun = false;
}
function admSugLine(r, i, kind){
  const g = ADM.sug[r.key]; if (!g) return `<div class="ro admsug">${ADM.sugRun ? "Looking up the right spelling…" : ""}</div>`;
  const k = `${kind}|${i}|s`, arm = ADM.arm === k, why = g.from.length ? g.from.join(" + ") : "most-logged spelling (no outside source matched)";
  const diff = (g.others || []).filter(o => o.name !== g.s).map(o => `${esc(o.src)}: “${rawName(o.name)}”`).join(" · ");
  return `<div class="admsug"><span class="ro">Suggested:</span> <b class="bone">${rawName(g.s)}</b> <span class="ro">· ${esc(why)}${g.inLog ? "" : " · not used in any log yet"}${diff ? ` · ${diff}` : ""}</span>
    <button type="button" class="chip sm${arm ? " arm" : ""}" data-admmerge="${esc(k)}"${ADM.busy ? " disabled" : ""}>${arm ? `Tap again: rename all to “${rawName(g.s)}”` : "Use this"}</button></div>`;
}
function admContent(d){
  const t = d.totals, c = d.cost; admSpellLoad(d);
  // Tap the spelling to keep, then tap again to rename the others in everyone's shows.
  const dup = (rows, what, kind) => admSplit(rows, kind + "spell", r => r.handled, (r, i) => { const ok = `${kind === "band" ? "bdup" : "vdup"}|${i}`, open = ADM.open === ok;
    return `<div class="admdup">${r.spellings.map((x, j) => { const k = `${kind}|${i}|${j}`;
      return `<button type="button" class="chip raw${ADM.arm === k ? " arm" : ""}" data-admmerge="${esc(k)}"${ADM.busy ? " disabled" : ""}>${ADM.arm === k ? `Tap again: rename all to “${rawName(x.s)}”` : `${rawName(x.s)} <span class="lbl">${x.n}</span>`}</button>`; }).join("")}
      <span class="ro admwhy">${esc(r.spellings.filter(x => x.why).map(x => x.why).filter((v, k, a) => a.indexOf(v) === k).join(", ") || "")}</span>
      <button type="button" class="linkbtn" data-admopen="${esc(ok)}" aria-expanded="${open}">${open ? "Hide" : "Where"}</button>${admHandleBtn(r)}</div>${admSugLine(r, i, kind)}${open ? admHits(r.hits, kind === "band" ? "bdup" : "vdup") : ""}`; }, `No ${what} spelled two ways. 👌`);
  const dl = d.dupShows || [], lvl = ["Probably a two-night run", "Worth a look", "Likely duplicate", "Almost certainly a duplicate"];
  return `<div class="stats"><div class="tiles">${admTile("Bands", t.bands)}${admTile("Venues", t.venues)}${admTile("Different songs", t.songs)}${admTile("Songs in setlists", t.songPlays)}${admTile("Photos", t.photos, "", "people:media")}${admTile("Videos", t.videos, "", "people:media")}${admTile("Posters", t.posters, "", "people:media")}${admTile("Merch pics", t.merch, "", "people:media")}</div></div>
    <h3 style="margin-top:18px" id="adm-cost">Storage and cost</h3>
    <div class="ro">${gb(t.gb * 1e9)} stored: ${["photo", "video", "poster", "merch", "thumb", "other"].filter(x => (t.kinds || {})[x]).map(x => `${x} ${gb(t.kinds[x])}`).join(" · ") || "nothing yet"}. <button class="linkbtn" data-admgo="people:bytes">Who uses the most ›</button></div>
    <div class="admcost"><div><span>Storage</span><b>${usd(c.storage)}</b><span class="ro">${usd(c.listStorage)} at list price; first ${c.price.freeGb} GB free</span></div>
      <div><span>Photo views (downloads)</span><b>${usd(c.download)}</b><span class="ro">${usd(c.listDownload)} at list price; first ${c.price.freeDownloadGb} GB/month free</span></div>
      <div><span>Per active person</span><b>${usd((c.listStorage + c.listDownload) / Math.max(1, t.active30))}</b><span class="ro">list price, before the free tier</span></div></div>
    <div class="ro">Assumes $${c.price.gbMonth}/GB-month stored and $${c.price.gbDownload}/GB downloaded, with every file viewed about ${c.price.viewsPerMonth}× a month. Firestore reads and Cloud Functions aren't included; at this size they're inside the free daily quota. Your Google Cloud billing page has the real bill.</div>
    <div class="ro" style="margin-top:14px">Tap any band, venue or song to see who logged it and on which shows.</div>
    <div class="two"><section id="adm-bands"><h3>Top bands</h3>${admRank(d.topBands.slice(0, 15), "band", r => r.people, r => `${r.name} · ${r.shows} show${r.shows > 1 ? "s" : ""}`)}</section>
      <section id="adm-venues"><h3>Top venues</h3>${admRank(d.topVenues.slice(0, 15), "venue", r => r.people, r => `${r.name}${r.city ? ", " + r.city : ""}`)}</section></div>
    <section id="adm-songs"><h3>Most-logged songs</h3>${admRank(d.topSongs, "song", r => r.n, r => `${r.band ? r.band + " – " : ""}${r.s} · ${r.people} ${r.people === 1 ? "person" : "people"}`)}</section>
    <h3 style="margin-top:18px">Same band, different spellings</h3><div class="ro">Most look identical in a list: the difference is capital letters ("Motionless In White" vs "Motionless in White") or a stray space (shown as ␣). Tap the spelling to keep, then tap again; every show (and public copy) is renamed, ratings and setlists included.</div>${dup(d.bandDupes, "bands", "band")}
    <h3 style="margin-top:18px">Same venue, different spellings</h3>${dup(d.venueDupes, "venues", "venue")}
    <h3 style="margin-top:18px" id="adm-dups">Possible duplicate shows <span class="lbl">${dl.filter(x => !x.handled).length}</span></h3><div class="ro">One person's shows that look like the same night: two on the same day, or within 3 days sharing a band even when the venue, date or rest of the bill don't match. "Not confirmed / maybe" shows and ones they marked "Not a duplicate" are skipped. Let them know puts a reminder in their Activity.</div>
    ${admSplit(dl, "dups", x => x.handled, x => `<div class="admdl lvl${x.level}${x.handled ? " done" : ""}"><div class="admsld"><b>${esc(shortDate(x.date))}</b><span class="lbl">${esc(x.date.slice(0, 4))}</span></div><div class="admslt"><b>@${esc(x.handle)} · ${esc(lvl[x.level] || "")}</b>
      ${x.shows.map(e => `<span class="ro">${esc(shortDate(e.date))}: ${esc(e.bill.join(", "))}${e.venue ? " @ " + esc(e.venue) : ""}</span>`).join("")}<span class="admslr">${esc(x.why.join(" · "))}</span></div>
      <div class="admacts">${x.handled ? "" : ADM.nudged[x.uid + x.date] ? `<span class="ro">Sent ✓</span>` : `<button class="btn sm ghost" data-admnudge="${esc(x.uid + "|" + x.date)}">Let them know</button>`}${admHandleBtn(x)}</div></div>`, "None. 👌")}`;
}

function admSetlists(d){
  const s = d.setlists, any = ADM.run, run = any && !any.near ? any : null, nrun = any && any.near ? any : null;
  const row = (n, recheck) => { const r = ADM.res[n.id];
    return `<div class="admsl${r ? (r.found ? " ok" : " miss") : ""}"><div class="admsld"><b>${esc(shortDate(n.date))}</b><span class="lbl">${esc(n.date.slice(0, 4))}</span></div>
      <div class="admslt"><b>${esc(n.bands.join(" · "))}</b><span class="ro">${esc([n.venue, n.city].filter(Boolean).join(", "))} · ${n.copies} cop${n.copies > 1 ? "ies" : "y"} (${n.who.map(h => "@" + esc(h)).join(", ")})${n.borrow ? " · someone already has it" : ""}</span>
        ${r ? `<span class="admslr">${r.busy ? "Checking setlist.fm…" : r.error ? esc(r.error) : r.found ? `✓ ${r.songs} songs for ${r.found} band${r.found > 1 ? "s" : ""}, filled ${r.updated} cop${r.updated === 1 ? "y" : "ies"}` : "Not on setlist.fm yet"}${r.gaps && r.gaps.length ? `. ${r.gaps.length} band${r.gaps.length > 1 ? "s" : ""} added to the list below` : ""}</span>` : ""}</div>
      ${r && !r.busy && (r.found || r.error) ? "" : `<button class="btn sm${recheck ? " ghost" : " red"}" data-admsl="${esc(n.id)}"${any || (r && r.busy) ? " disabled" : ""}>${recheck ? "Check again" : "Get setlist"}</button>`}</div>`; };
  const left = s.todo.filter(n => !(ADM.res[n.id] && !ADM.res[n.id].busy)).length;
  return `<div class="ro">Past nights in anyone's log with no setlist. Get setlist looks up every band on the bill for that date on setlist.fm (or copies it from someone who already has it) and fills every copy that's empty. The daily job only covers the last 2 weeks; this covers everything. setlist.fm allows about 2 lookups a second, so a batch of 25 takes a minute or two.</div>
    <div class="admbar">${run ? `<span class="ro"><b>${run.done} of ${run.total}</b> checked · ${run.found} found</span><button class="btn ghost sm" data-admstop>Stop</button>` : nrun ? `<span class="ro">Waiting for the other pull to finish.</span>` : left ? `<button class="btn red" data-admbulk="25">Get the next ${Math.min(25, left)}</button>${left > 25 ? `<button class="btn ghost" data-admbulk="${left}">All ${left}</button>` : ""}` : `<span class="ro">Queue is empty. 🤘</span>`}</div>
    <h3>To check <span class="lbl">${s.todoCount}</span></h3>${s.todo.length ? `<div class="admsllist">${s.todo.map(n => row(n)).join("")}</div>` : `<div class="ro">Nothing waiting.</div>`}
    ${s.todoCount > s.todo.length ? `<div class="ro">Showing the newest ${s.todo.length}. Refresh after a batch to load more.</div>` : ""}
    ${admGaps(s, any, nrun)}
    <h3 style="margin-top:18px"><button class="linkbtn" data-admnone aria-expanded="${ADM.showNone}">Not on setlist.fm (checked in the last 30 days) <span class="lbl">${s.noneCount}</span> ${ADM.showNone ? "▴" : "▾"}</button></h3>
    ${ADM.showNone ? (s.none.length ? `<div class="admsllist">${s.none.map(n => row(n, true)).join("")}</div>` : `<div class="ro">None.</div>`) : ""}`;
}

/* Bands with no setlist for their night: take the closest other night's, one at a time or in a batch. */
const admDays = g => g === 0 ? "same day" : `${Math.abs(g)} day${Math.abs(g) > 1 ? "s" : ""} ${g < 0 ? "before" : "after"}`;
function admGapRow(n, any){
  const r = ADM.res[n.id], ok = r && (r.from || r.original), f = r && r.from;
  const say = !r ? "" : r.busy ? "Checking the night, then the closest one…" : r.error ? esc(r.error) : r.removed != null ? "Taken back" : r.none ? "No setlist within 60 days" : r.original ? `✓ The real one turned up: ${r.songs} songs, filled ${r.updated} cop${r.updated === 1 ? "y" : "ies"}`
    : `✓ ${r.songs} songs from ${esc(fmtDate(f.date))}, ${esc(admDays(f.gap))}${f.venue ? ` · ${esc(f.venue)}` : ""} · filled ${r.updated} cop${r.updated === 1 ? "y" : "ies"}`;
  return `<div class="admsl admgap${ok ? " ok" : r && r.none ? " miss" : ""}"><div class="admsld"><b>${esc(shortDate(n.date))}</b><span class="lbl">${esc(n.date.slice(0, 4))}</span></div>
    <div class="admslt"><b>${esc(n.band)}</b><span class="ro">${esc([n.venue, n.city].filter(Boolean).join(", "))} · ${n.copies} cop${n.copies > 1 ? "ies" : "y"}</span>${say ? `<span class="admslr">${say}</span>` : ""}</div>
    <div class="admgb">${ok || (r && (r.busy || r.none)) ? "" : `<button class="btn sm red" data-admnear="${esc(n.id)}"${any ? " disabled" : ""}>Use closest</button>`}${r && (r.original || r.none || r.busy) ? "" : `<button class="btn sm ghost" data-admnearpick="${esc(n.id)}"${any ? " disabled" : ""}>${f ? "Change" : "Choose"}</button>`}</div></div>`;
}
function admGaps(s, any, nrun){
  const gaps = s.gaps || [], left = gaps.filter(n => { const r = ADM.res[n.id]; return !r || (r.error && !r.busy); }).length;
  return `<h3 style="margin-top:18px">Bands still missing one <span class="lbl">${s.gapCount || 0}</span></h3>
    <div class="ro">Nights that were checked, but these bands had no setlist. A pull looks for the real night once more, then uses the closest date within 60 days. People see it marked as from another night.</div>
    <div class="admbar">${nrun ? `<span class="ro"><b>${nrun.done} of ${nrun.total}</b> done · ${nrun.found} filled</span><button class="btn ghost sm" data-admstop>Stop</button>` : any ? `<span class="ro">Waiting for the other pull to finish.</span>` : left ? `<button class="btn red" data-admnearbulk="25">Fill the next ${Math.min(25, left)} from the closest night</button>${left > 25 ? `<button class="btn ghost" data-admnearbulk="${left}">All ${left}</button>` : ""}` : `<span class="ro">${gaps.length ? "All done here." : "Nothing missing. 🤘"}</span>`}</div>
    ${gaps.length ? `<div class="admsllist">${gaps.map(n => admGapRow(n, any)).join("")}</div>` : ""}${(s.gapCount || 0) > gaps.length ? `<div class="ro">Showing the newest ${gaps.length}. Refresh after a batch to load more.</div>` : ""}
    ${s.noNearCount ? `<details><summary class="lbl">No other night found (checked in the last 30 days) ${s.noNearCount}</summary><div class="admsllist">${s.noNear.map(n => admGapRow(n, any)).join("")}</div></details>` : ""}`;
}
async function admNear(id, opt = {}){
  const had = ADM.res[id]; ADM.res[id] = { busy: true }; if (S.tab === "admin") renderAdmin(); let r;
  try { r = await callAccount("adminNear", { id, ...opt }); } catch (e) { r = { error: e.message || "Couldn't reach setlist.fm" }; }
  ADM.res[id] = r.error && had && had.from ? had : r; if (r.error && had && had.from) toast(r.error, 4000); // a failed change keeps what's there
  if (S.tab === "admin" && ADM.tab === "setlists") renderAdmin(); return r;
}
async function admNearBulk(n){
  const ids = (ADM.data.setlists.gaps || []).filter(x => { const r = ADM.res[x.id]; return !r || r.error; }).slice(0, n).map(x => x.id); if (!ids.length) return;
  const run = ADM.run = { near: true, done: 0, total: ids.length, found: 0, stop: false }; let limit = ""; renderAdmin();
  for (const id of ids) { if (run.stop) break; const r = await admNear(id); if (r && r.limit) { limit = r.error; break; } run.done++; if (r && (r.from || r.original)) run.found++; }
  ADM.run = null; if (S.tab === "admin") renderAdmin();
  toast(limit || `Checked ${run.done} band${run.done === 1 ? "" : "s"}: ${run.found} filled`, limit ? 7000 : 4000);
}
// Every nearby night, closest first and already picked.
async function admNearPick(id){
  const n = [...(ADM.data.setlists.gaps || []), ...(ADM.data.setlists.noNear || [])].find(x => x.id === id); if (!n) return; const root = $("#modalRoot"), had = ADM.res[id] && ADM.res[id].from, close = () => { root.innerHTML = ""; root.onclick = null; };
  const draw = (body, go) => { root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Pick a night"><div class="mbox"><h3>${esc(n.band)}</h3><div class="ro">Missing for ${esc(fmtDate(n.date))}${n.venue ? ` at ${esc(n.venue)}` : ""}.</div>${body}<div class="mbtns">${had ? `<button type="button" class="btn warn" data-anoff>Take it back</button>` : ""}<button type="button" class="btn ghost" data-anx>Cancel</button>${go ? `<button type="button" class="btn red" data-ango>Use this night</button>` : ""}</div></div></div>`; };
  draw(`<div class="ro" role="status">Looking for nearby nights…</div>`);
  root.onclick = e => { const b = e.target.closest("button"); if (!b) return; if (b.hasAttribute("data-anx")) return close(); if (b.hasAttribute("data-anoff")) { close(); return admNear(id, { off: true }); }
    if (b.hasAttribute("data-ango")) { const v = root.querySelector("input[name=annight]:checked"); if (!v) return; const date = v.value; close(); admNear(id, { date }); } };
  let r; try { r = await callAccount("adminNear", { id, look: true }); } catch (e) { r = { error: e.message || "Couldn't reach setlist.fm" }; } if (!root.querySelector("[data-anx]")) return;
  if (r.error || r.none || !r.picks) return draw(`<div class="ro">${esc(r.error || "No setlist within 60 days of this one.")}</div>`);
  const cur = had ? had.date : r.picks[0].date;
  draw(`<div class="plist">${r.picks.map((x, i) => `<div class="annight"><label class="wcheck"><input type="radio" name="annight" value="${esc(x.date)}"${x.date === cur ? " checked" : ""}><span><b>${esc(fmtDate(x.date))}</b>${i ? "" : ` <span class="chip">Closest</span>`}<br><span class="ro">${esc([admDays(x.gap), x.venue, x.city].filter(Boolean).join(" · "))}${x.tour ? `<br>${esc(x.tour)}` : ""}</span></span></label><details><summary>${x.n} songs</summary><ol>${x.songs.map(sg => `<li>${esc(sg)}</li>`).join("")}</ol></details></div>`).join("")}</div>`, true);
}

function admHealth(d){
  const h = d.health, ac = h.appCheck || [], acSum = k => ac.reduce((a, x) => a + (x[k] || 0), 0), acAll = acSum("valid") + acSum("invalid") + acSum("missing"), eg = h.errorGroups || [];
  const when = ms => ms ? new Date(ms).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "?";
  const list = a => (a || []).filter(x => x.k).map(x => `${esc(SCREEN_NAMES[x.k] || x.k)}${x.n > 1 ? ` (${x.n})` : ""}`).join(", ") || "not recorded";
  const errCard = (e, i) => { const k = "err|" + i, open = ADM.open === k;
    return `<div class="admerr"><button type="button" class="admerrh" data-admopen="${esc(k)}" aria-expanded="${open}"><b>${esc(e.msg)}</b><span class="ro">${e.n}× · ${e.people} ${e.people === 1 ? "person" : "people"} · last ${esc(when(e.last))}</span></button>
      <div class="admerrhint">${esc(e.hint)}</div>
      ${open ? `<div class="admkv"><span>People</span><b>${e.who.map(w => "@" + esc(w)).join(", ") || "signed out"}</b><span>Builds</span><b>${(e.builds || []).map(x => esc(x.k) + (x.n > 1 ? ` (${x.n})` : "")).join(", ")}${(e.builds || []).some(x => String(x.k) === String(MY_BUILD)) ? " · includes the current build" : " · older builds only"}</b>
        <span>Screen</span><b>${list(e.screens)}</b><span>Browser</span><b>${(e.ua || []).map(x => esc(x.k) + (x.n > 1 ? ` (${x.n})` : "")).join(", ")}</b>
        <span>Where</span><b>${(e.where || []).map(x => esc(x.k)).join(", ") || "?"}</b><span>First seen</span><b>${esc(when(e.first))}</b></div>
        ${e.stack ? `<pre class="admstack">${esc(e.stack)}</pre>` : `<div class="ro">No stack trace (errors logged before this update don't have one).</div>`}
        <button class="btn sm" data-admcopyerr="${i}">Copy details to send me</button>` : ""}<div class="admacts">${admHandleBtn(e, "err:" + e.key)}</div></div>`; };
  return `<div class="stats"><div class="tiles">${admTile("Open reports", h.openReports)}${admTile("Suspended", h.suspended)}${admTile("App errors · 24h", h.errors, `${h.errors7 || 0} this week`)}${admTile("Limits hit today", h.caps.length)}
      ${admTile("Discover catalog", h.catalogTotal ? `${h.catalogStates || 0}/${h.catalogTotal}` : (h.catalogFresh ? "Fresh" : "Stale"), h.catalogTotal ? "states refreshed today" : (h.catalog ? `Updated ${esc(h.catalog)}` : "Never updated"))}${admTile("setlist.fm", FEAT.setlist ? "On" : "Off")}${admTile("App build", MY_BUILD)}</div></div>
    <h3 style="margin-top:18px">App errors · last 7 days</h3><div class="ro">Grouped by message, newest first. Each says what it usually means; tap one for who, which build, screen and browser, and the code location. Errors only on builds older than the current one are usually already fixed.</div>
    ${admSplit(eg, "errs", e => e.handled, errCard, "None. 🤘")}
    <h3 style="margin-top:18px">Daily limits hit today</h3><div class="ro">Limits per person per day: crew requests, plans, comments, 🤘s, reports. Hitting one now and then is fine; the same person every day is worth a look.</div>
    ${h.caps.length ? h.caps.map(c => `<div class="ro">@${esc(c.who)}: ${esc(c.kind)} (${c.n})</div>`).join("") : `<div class="ro">Nobody today.</div>`}
    <h3 style="margin-top:18px">App Check · last 7 days</h3><div class="ro">Requests with a valid app token vs. without. Turn enforcement on once nearly all are valid.${acAll ? ` ${Math.round(acSum("valid") / acAll * 100)}% valid this week.` : " Not set up yet (needs the reCAPTCHA site key)."}</div>
    ${acAll ? `<div class="ttable"><div class="tr th"><span>Day</span><span>Valid</span><span>Invalid</span><span>Missing</span></div>${ac.slice().reverse().map(x => `<div class="tr"><span>${esc(shortDate(x.day))}</span><span>${x.valid || 0}</span><span>${x.invalid || 0}</span><span>${x.missing || 0}</span></div>`).join("")}</div>` : ""}`;
}
// Bands a pull came back without go straight into the "still missing" list.
function admAddGaps(id, list){
  const s = ADM.data.setlists, n = [...s.todo, ...s.none].find(x => x.id === id); if (!n || !list || !list.length) return; s.gaps = s.gaps || [];
  for (const g of list) if (!s.gaps.some(x => x.id === g.id)) { s.gaps.push({ id: g.id, band: g.band, date: n.date, venue: n.venue, city: n.city, who: n.who, copies: g.copies }); s.gapCount = (s.gapCount || 0) + 1; }
  s.gaps.sort((a, b) => b.date.localeCompare(a.date));
}
async function admFill(id){
  ADM.res[id] = { busy: true }; if (S.tab === "admin") renderAdmin();
  try { const r = await callAccount("adminSetlist", { id }); ADM.res[id] = r.error ? { error: r.error } : r; admAddGaps(id, r.gaps); }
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
  const t = e.target.closest && e.target.closest("[data-admin],[data-admtab],[data-admreload],[data-admopen],[data-admsl],[data-admbulk],[data-admnear],[data-admnearpick],[data-admnearbulk],[data-admstop],[data-admnone],[data-admcsv]"); if (!t) return;
  if (t.hasAttribute("data-admin")) { S.tab = "admin"; renderTab(); window.scrollTo(0, 0); return; }
  if (S.tab !== "admin") return;
  if (t.dataset.admtab) { ADM.arm = ""; ADM.tab = t.dataset.admtab; try { localStorage.setItem("pitlog.admTab", ADM.tab); } catch (_) {} renderAdmin(); }
  else if (t.hasAttribute("data-admreload")) { ADM.res = {}; renderAdmin(true); }
  else if (t.dataset.admopen) { ADM.open = ADM.open === t.dataset.admopen ? "" : t.dataset.admopen; renderAdmin(); }
  else if (t.dataset.admsl) admFill(t.dataset.admsl);
  else if (t.dataset.admbulk) admBulk(Number(t.dataset.admbulk) || 25);
  else if (t.dataset.admnear) admNear(t.dataset.admnear);
  else if (t.dataset.admnearpick) admNearPick(t.dataset.admnearpick);
  else if (t.dataset.admnearbulk) admNearBulk(Number(t.dataset.admnearbulk) || 25);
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
    <h3 style="margin-top:22px">Gifted tickets, December 26</h3><div class="ro">Goes out on its own every December 26 at 1:13 PM Eastern to every member: a phone alert and an email (both under News in their notification settings). It asks people who got tickets as a gift to log them and see who from their crew will be there. The email lists the crew's next shows and ends with a line about picking a top 5. Each person gets it once a year.</div>
    <div class="tagrow" style="margin-top:8px"><button class="btn" data-admgift="dry">Who gets which</button><button class="btn" data-admgift="preview">Send me a preview</button></div><div class="ro" id="giftMsg"></div>
    <h3 style="margin-top:22px">Top 5, December 30</h3><div class="ro">Goes out on its own every December 30 at 1:13 PM Eastern to every member: a phone alert and an email (both under News in their notification settings). People who already picked get "see how your crew compares", people with shows get "pick your top 5", people with no shows that year get "log your shows, then pick". Each person gets it once a year.</div>
    <div class="tagrow" style="margin-top:8px"><button class="btn" data-admt5="dry">Who gets which</button><button class="btn" data-admt5="preview">Send me a preview</button></div><div class="ro" id="t5Msg"></div>
    <h3 style="margin-top:22px">Backups</h3><div class="ro">The database is backed up automatically every day (kept 14 days), and can be rolled back to any minute in the last 7 days. Download a copy to keep yourself: every profile, show, crew link and plan as one JSON file (no emails or phone tokens; photos stay in storage).</div>
    <div class="tagrow" style="margin-top:8px"><button class="btn" data-admexport${ADM.busy === "export" ? " disabled" : ""}>${ADM.busy === "export" ? "Preparing…" : "Download everything (JSON)"}</button></div>`;
}
async function admMerge(key){
  const [kind, i, j] = key.split("|"), rows = kind === "band" ? ADM.data.bandDupes : ADM.data.venueDupes, r = rows[Number(i)]; if (!r) return;
  if (ADM.arm !== key) { ADM.arm = key; renderAdmin(); return; }
  const to = j === "s" ? (ADM.sug[r.key] || {}).s : r.spellings[Number(j)].s, from = r.spellings.map(x => x.s).filter(x => x !== to); if (!to) return;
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
async function admTop5(mode){
  const msg = $("#t5Msg"); if (msg) msg.textContent = mode === "preview" ? "Sending you the preview…" : "Counting…";
  try { const r = await callAccount("adminTop5", { preview: mode === "preview" }); if (r.error) throw new Error(r.error);
    if (msg) msg.textContent = mode === "preview" ? `Preview sent: ${r.email} email${r.email === 1 ? "" : "s"} (one for each version) and ${r.push} phone alert${r.push === 1 ? "" : "s"} (your version).`
      : `${r.people} members: ${r.picked} already picked, ${r.pick} with shows to rank, ${r.empty} with no shows this year${r.skipped ? ` · ${r.skipped} skipped (unfinished or suspended accounts, or already sent)` : ""}.`; }
  catch (e) { if (msg) msg.textContent = "Couldn't run: " + (e.message || e); }
}
async function admGift(mode){
  const msg = $("#giftMsg"); if (msg) msg.textContent = mode === "preview" ? "Sending you the preview…" : "Counting…";
  try { const r = await callAccount("adminGift", { preview: mode === "preview" }); if (r.error) throw new Error(r.error);
    if (msg) msg.textContent = mode === "preview" ? `Preview sent: ${r.email} email${r.email === 1 ? "" : "s"} (one for each version) and ${r.push} phone alert${r.push === 1 ? "" : "s"} (your version).`
      : `${r.people} members: ${r.going} whose crew has shows coming up, ${r.quiet} whose crew has none, ${r.solo} with no crew yet${r.skipped ? ` · ${r.skipped} skipped (unfinished or suspended accounts, or already sent)` : ""}.`; }
  catch (e) { if (msg) msg.textContent = "Couldn't run: " + (e.message || e); }
}
async function admAnnounce(clear){
  const v = id => ($("#" + id) || {}).value || "";
  const body = clear ? { text: "" } : { text: v("anText"), link: v("anLink").trim(), linkText: v("anLinkText"), until: v("anUntil"), tone: v("anTone") };
  if (!clear && !body.text.trim()) { toast("Write the message first"); return; }
  try { const r = await callAccount("adminAnnounce", body); if (r.error) throw new Error(r.error); setAnnounce(r.cleared ? null : r.announce); try { localStorage.removeItem("pitlog.annGone"); } catch (_) {} drawAnnounce(); toast(r.cleared ? "Banner removed" : "Banner is up"); renderAdmin(); }
  catch (e) { toast(e.message || "Couldn't save the banner"); }
}
async function admExport(){
  ADM.busy = "export"; renderAdmin();
  try { const r = await callAccount("adminExport"); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(r, null, 1)], { type: "application/json" })); a.download = `pitlog-backup-${todayISO}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); toast(`Downloaded ${r.users.length} accounts`); }
  catch (e) { toast("Couldn't export: " + (e.message || e)); }
  ADM.busy = ""; if (S.tab === "admin") renderAdmin();
}
document.addEventListener("click", async e => {
  const t = e.target.closest && e.target.closest("[data-admmerge],[data-admnudge],[data-admbc],[data-admgift],[data-admt5],[data-admann],[data-admannclear],[data-admexport]"); if (!t || S.tab !== "admin") return;
  if (t.dataset.admmerge) admMerge(t.dataset.admmerge);
  else if (t.dataset.admnudge) { const [uid, date] = t.dataset.admnudge.split("|"); t.disabled = true; try { await callAccount("adminNudge", { uid, date }); ADM.nudged[uid + date] = 1; renderAdmin(); } catch (err) { toast(err.message || "Couldn't send"); t.disabled = false; } }
  else if (t.dataset.admbc) admBroadcast(t.dataset.admbc);
  else if (t.dataset.admgift) admGift(t.dataset.admgift);
  else if (t.dataset.admt5) admTop5(t.dataset.admt5);
  else if (t.hasAttribute("data-admann")) admAnnounce(false);
  else if (t.hasAttribute("data-admannclear")) admAnnounce(true);
  else if (t.hasAttribute("data-admexport")) admExport();
});

document.addEventListener("click", e => {
  const t = e.target.closest && e.target.closest("[data-admgo],[data-admcopyerr]"); if (!t || S.tab !== "admin") return;
  if (t.dataset.admgo) { const [tab, what] = t.dataset.admgo.split(":"); ADM.tab = tab; ADM.open = "";
    if (tab === "people" && what) ADM.sort = what; renderAdmin();
    if (tab === "content" && what) setTimeout(() => { const el = $("#adm-" + what); if (el) el.scrollIntoView({ block: "start", behavior: "smooth" }); }, 60); else window.scrollTo(0, 0); return; }
  const g = ((ADM.data.health || {}).errorGroups || [])[Number(t.dataset.admcopyerr)]; if (!g) return;
  const txt = [`Pit Log error: ${g.msg}`, `${g.n}x, ${g.people} people, builds ${g.builds.map(x => x.k).join(",")}`, `Screens: ${g.screens.map(x => x.k).join(",") || "?"}`, `Browsers: ${g.ua.map(x => x.k).join(", ")}`, `Where: ${g.where.map(x => x.k).join(", ")}`, g.stack || ""].join("\n");
  navigator.clipboard.writeText(txt).then(() => toast("Copied. Paste it to me in chat.")).catch(() => toast("Couldn't copy"));
});

/* ---------- Mark as handled ----------
   Duplicate shows, spelling groups and errors can be marked handled. They drop out of the counts and alerts and
   fold into "Show N handled" (with Undo). An error comes back if it happens again; a spelling group comes back if
   a new spelling turns up. */
function admSplit(rows, sec, isDone, row, empty){
  const open = [], done = []; rows.forEach((r, i) => (isDone(r) ? done : open).push([r, i]));
  if (!rows.length) return `<div class="ro">${empty}</div>`;
  const show = ADM.showHandled[sec];
  return `${open.length ? open.map(([r, i]) => row(r, i)).join("") : `<div class="ro">${empty}</div>`}
    ${done.length ? `<button type="button" class="linkbtn admshowdone" data-admdone="${sec}" aria-expanded="${!!show}">${show ? "Hide" : "Show"} ${done.length} handled</button>${show ? `<div class="admdone">${done.map(([r, i]) => row(r, i)).join("")}</div>` : ""}` : ""}`;
}
const admHandleBtn = (x, key) => { key = key || x.key; if (!key) return "";
  return x.handled ? `<button type="button" class="btn sm ghost" data-admhandle="${esc(key)}" data-undo="1">Undo handled</button>` : `<button type="button" class="btn sm ghost" data-admhandle="${esc(key)}">✓ Mark handled</button>`; };
document.addEventListener("click", async e => {
  const t = e.target.closest && e.target.closest("[data-admhandle],[data-admdone]"); if (!t || S.tab !== "admin") return;
  if (t.dataset.admdone) { ADM.showHandled[t.dataset.admdone] = !ADM.showHandled[t.dataset.admdone]; renderAdmin(); return; }
  const key = t.dataset.admhandle, undo = !!t.dataset.undo; t.disabled = true;
  try {
    const r = await callAccount("adminHandle", { key, undo }); if (r.error) throw new Error(r.error);
    const d = ADM.data, h = d.health || {};
    for (const x of [...(d.dupShows || []), ...d.bandDupes, ...d.venueDupes]) if (x.key === key) x.handled = !undo;
    for (const g of (h.errorGroups || [])) if ("err:" + g.key === key) g.handled = !undo;
    if (key.startsWith("dup:") && d.pulse) d.pulse.dupShows = (d.dupShows || []).filter(x => !x.handled).length;
    if (key.startsWith("err:")) { const g = (h.errorGroups || []).find(x => "err:" + x.key === key); if (g && g.last >= Date.now() - 864e5) h.errors = Math.max(0, (h.errors || 0) + (undo ? g.n : -g.n)); if (d.pulse) d.pulse.errors = h.errors; }
    FEAT.pulse = d.pulse; renderAdmin(); toast(undo ? "Back on the list" : "Marked handled");
  } catch (err) { t.disabled = false; toast(err.message || "Couldn't save"); }
});

/* ---------- Tours: deep tour history ----------
   The band page's "Toured with" checks a band's 8 most recent named tours. A deep pull here reads their whole
   setlist.fm history and checks every named tour, in small steps you can watch and stop. The result replaces
   the band page's list and doesn't expire. setlist.fm calls are counted, since the API key has a daily limit. */
const TD = { list: null, q: "", run: null, err: "", sel: new Set(), batch: null };
const TD_MAX = 5;
function admTours(){
  if (!TD.list && !TD.loading) { TD.loading = true; callAccount("adminTourList").then(r => { TD.list = r; TD.loading = false; if (ADM.tab === "tours") renderAdmin(); }).catch(e => { TD.err = e.message; TD.loading = false; if (ADM.tab === "tours") renderAdmin(); }); }
  const r = TD.run, B = TD.batch, busy = !!(B && !B.over), L0 = TD.list, q = TD.q.trim().toLowerCase();
  const bands = L0 ? L0.bands.filter(b => !q || b.band.toLowerCase().includes(q)) : [];
  const st = b => b.deep ? `Full history · ${b.tours} tours · ${b.partners} bands` : b.at ? `Quick look-up · ${b.tours} tours · ${b.partners} bands` : "Not looked up";
  const next5 = L0 ? L0.bands.filter(b => !b.deep).slice(0, TD_MAX) : [], old5 = L0 ? L0.bands.filter(b => b.old).slice(0, TD_MAX) : [];
  const icon = it => ({ wait: "·", run: "⏳", done: "✓", stopped: "■", error: "✗" })[it.status] || "·";
  return `<div class="ro">A deep pull reads a band's whole setlist.fm history and checks every named tour (the band page only checks the 8 most recent). It runs in small steps; you can stop any time and pick up later. A big band can take 100–300 setlist.fm calls, so up to ${TD_MAX} at a time.</div>
    <div class="admbar"><span class="ro">setlist.fm calls today, every feature: <b>${L0 ? (L0.callsToday + (B ? B.calls : 0)).toLocaleString() : "…"}</b>${L0 && L0.daily ? ` of ${L0.daily.toLocaleString()}` : ""} · deep pulls pause at ${L0 && L0.deepCap ? L0.deepCap.toLocaleString() : "1,100"} · resets 7 PM Eastern (midnight UTC)</span></div>
    ${L0 && L0.limitOut ? `<div class="tdold"><b>setlist.fm's daily limit is used up</b><div class="ro">setlist.fm is refusing calls until midnight UTC (7 PM Eastern). Deep pulls, band-page tour look-ups and new setlists will wait until then.</div></div>` : ""}
    ${B ? `<div class="admrun"><b>${B.over ? "Batch finished" : `Pulling ${B.items.length} band${B.items.length > 1 ? "s" : ""}`}</b>
      ${B.items.map(it => `<div class="tdrow ${it.status}"><span class="tdic">${icon(it)}</span><b>${esc(it.band)}</b><span class="ro">${esc(it.msg || "Waiting")}</span>${it.status === "run" ? `<div class="track"><i style="width:${Math.round((it.pct || 0) * 100)}%"></i></div>` : ""}</div>`).join("")}
      ${B.over ? `<button class="btn ghost sm" data-tdclose>OK</button>` : `<button class="btn ghost sm" data-tdstop>${B.stop ? "Stopping after this step…" : "Stop"}</button>`}</div>` : ""}
    ${L0 && L0.old ? `<div class="tdold"><b>${L0.old} deep pull${L0.old > 1 ? "s" : ""} made before the festival fix</b><div class="ro">These ran before festival bills were skipped, so their "Toured with" may list bands that only shared a festival day. They're flagged below and listed right after requests; pulling again fixes them.</div>
      <button class="btn sm" data-tdold${busy ? " disabled" : ""}>Re-pull the next ${old5.length} flagged</button></div>` : ""}
    <div class="admbar">${L0 && next5.length ? `<button class="btn red" data-tdnext${busy ? " disabled" : ""}>Pull the next ${next5.length} not pulled</button>` : ""}
      ${TD.sel.size ? `<button class="btn" data-tdsel${busy ? " disabled" : ""}>Pull ${TD.sel.size} selected</button><button class="linkbtn" data-tdclear>Clear</button>` : `<span class="ro">or tick up to ${TD_MAX} below</span>`}</div>
    <div class="admbar"><input class="search" id="tdq" placeholder="Find a band, or type any band to pull" value="${esc(TD.q)}" autocomplete="off">
      ${TD.q.trim() && !bands.some(b => b.band.toLowerCase() === q) ? `<button class="btn red sm" data-tdpull="${esc(TD.q.trim())}"${busy ? " disabled" : ""}>Deep pull “${esc(TD.q.trim())}”</button>` : ""}</div>
    ${TD.err ? `<div class="ro">${esc(TD.err)}</div>` : !L0 ? `<div class="ro">Loading bands…</div>` : `<div class="ro">${L0.bands.length} bands: requested first${L0.requests ? ` (${L0.requests})` : ""}, then ones needing a re-pull${L0.old ? ` (${L0.old})` : ""}, then not-yet-pulled, then most-logged. "Pull the next 5" takes requests first.</div>
    <div class="admsllist">${bands.slice(0, 150).map(b => { const on = TD.sel.has(b.band);
      return `<div class="admsl tdsel"><label class="tdck"><input type="checkbox" data-tdck="${esc(b.band)}"${on ? " checked" : ""}${!on && TD.sel.size >= TD_MAX ? " disabled" : ""}${busy ? " disabled" : ""} aria-label="Select ${esc(b.band)}"></label>
        <div class="admslt"><b>${esc(b.band)}${b.asks ? ` <span class="chip poav">Requested by ${b.asks}</span>` : ""}${b.old ? ` <span class="chip tdflag" title="Pulled before festival bills were skipped">Re-pull: festival fix</span>` : ""}</b><span class="ro">${b.shows} logged show${b.shows === 1 ? "" : "s"} · ${esc(st(b))}</span></div>
        <button class="btn sm${b.deep ? " ghost" : ""}" data-tdpull="${esc(b.band)}"${b.deep ? ' data-fresh="1"' : ""}${busy ? " disabled" : ""}>${b.deep ? "Pull again" : "Deep pull"}</button></div>`; }).join("")}</div>`}`;
}
// One band, start to finish (or until Stop / an error). Updates `it` for the progress list.
async function tdOne(it, B){
  const set = x => { if (x.calls) { B.calls += Math.max(0, x.calls - (it.calls || 0)); it.calls = x.calls; }
    if (x.pages && x.page < x.pages) { it.msg = `Reading setlists: page ${x.page} of ${x.pages} (${x.shows} shows)`; it.pct = 0.4 * x.page / x.pages; }
    else if (x.toursTotal) { it.msg = `Checking tours: ${x.tour} of ${x.toursTotal}`; it.pct = 0.4 + 0.6 * x.tour / x.toursTotal; }
    if (ADM.tab === "tours") renderAdmin(); };
  it.status = "run"; it.msg = "Finding them on setlist.fm…"; renderAdmin();
  let x = await callAccount("adminTourDeep", { band: it.band, step: "start", fresh: !!it.fresh }).catch(e => ({ error: e.message }));
  while (x && !x.error && !x.done) { if (B.stop) { it.status = "stopped"; it.msg = (it.msg || "") + " · stopped; pull again to continue"; return; } set(x); x = await callAccount("adminTourDeep", { band: it.band, step: "next" }).catch(e => ({ error: e.message })); }
  if (x && x.error) { it.status = "error"; it.msg = x.error + (x.page ? ` (at ${x.page}/${x.pages} pages, ${x.tour || 0}/${x.toursTotal || 0} tours; pull again to continue)` : ""); if (/busy|429|limit/i.test(x.error)) B.stop = true; return; }
  set(x); it.status = "done"; it.pct = 1; it.msg = (x.tours ? `${x.tours} tours from ${x.shows} shows · ${x.partners} bands toured with` : `${x.shows || 0} shows, no named tours on setlist.fm`) + (x.told ? ` · told ${x.told} who asked` : "");
  try { TOURS.delete(normBand(it.band)); saveTours(); } catch (_) {}
}
// Runs bands one after another (setlist.fm only allows about 2 calls a second, so in parallel wouldn't be faster).
async function tdBatch(list){
  if (TD.batch && !TD.batch.over) return;
  const B = TD.batch = { items: list.slice(0, TD_MAX).map(x => ({ band: x.band, fresh: x.fresh, status: "wait" })), calls: 0 };
  for (const it of B.items) { if (B.stop) { if (it.status === "wait") { it.status = "stopped"; it.msg = "Not started"; } continue; } await tdOne(it, B); }
  B.over = true; TD.sel.clear(); TD.list = null; if (ADM.tab === "tours") renderAdmin();
  const ok = B.items.filter(i => i.status === "done").length; toast(`Deep pull: ${ok} of ${B.items.length} done`, 3500);
}
document.addEventListener("click", e => {
  const t = e.target.closest && e.target.closest("[data-tdpull],[data-tdstop],[data-tdclose],[data-tdnext],[data-tdold],[data-tdsel],[data-tdclear]"); if (!t || S.tab !== "admin") return;
  if (t.dataset.tdpull) tdBatch([{ band: t.dataset.tdpull, fresh: !!t.dataset.fresh }]);
  else if (t.hasAttribute("data-tdnext")) tdBatch((TD.list ? TD.list.bands : []).filter(b => !b.deep).slice(0, TD_MAX).map(b => ({ band: b.band })));
  else if (t.hasAttribute("data-tdold")) tdBatch((TD.list ? TD.list.bands : []).filter(b => b.old).slice(0, TD_MAX).map(b => ({ band: b.band, fresh: true })));
  else if (t.hasAttribute("data-tdsel")) { const deep = new Set((TD.list ? TD.list.bands : []).filter(b => b.deep).map(b => b.band)); tdBatch([...TD.sel].map(b => ({ band: b, fresh: deep.has(b) }))); }
  else if (t.hasAttribute("data-tdclear")) { TD.sel.clear(); renderAdmin(); }
  else if (t.hasAttribute("data-tdstop")) { if (TD.batch) TD.batch.stop = true; renderAdmin(); }
  else { TD.batch = null; renderAdmin(); }
});
document.addEventListener("change", e => { const c = e.target; if (!c.dataset || c.dataset.tdck === undefined) return; const b = c.dataset.tdck;
  if (c.checked) { if (TD.sel.size >= TD_MAX) { c.checked = false; toast(`Up to ${TD_MAX} at a time`); return; } TD.sel.add(b); } else TD.sel.delete(b); renderAdmin(); });
document.addEventListener("input", e => { if (e.target.id !== "tdq") return; TD.q = e.target.value; clearTimeout(admTours.t); admTours.t = setTimeout(() => { renderAdmin(); const i = $("#tdq"); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 250); });

/* ---------- Bands: logos and backgrounds ----------
   Two pictures per band: the logo (icon on lists) and the background (behind the band's page). Upload your own, go
   back to what was found automatically, or take one down for good. Every upload records where it came from. */
const AB = { list: null, err: "", busy: false, q: "", f: "nologo", n: 40, open: "", form: null, arm: "" };
const AB_FROM = [["", "Where is it from?"], ["permission", "The band or label said yes"], ["presskit", "The band's press kit"], ["open", "Openly licensed (Creative Commons, public domain)"], ["own", "I took or made it"], ["other", "Somewhere else"]];
const AB_FILTERS = [["nologo", "No logo", b => !b.logo && !b.hideLogo], ["nobg", "No background", b => !b.bg && !b.hideBg], ["found", "Logo found for you", b => b.logo && b.logo.src === "commons"], ["mine", "Yours", b => (b.logo && b.logo.src === "upload") || (b.bg && b.bg.src === "upload")], ["down", "Taken down", b => b.hideLogo || b.hideBg], ["all", "All", () => true]];
async function admBandsLoad(){
  AB.busy = true; AB.err = ""; try { AB.list = (await callAccount("adminBands")).bands || []; } catch (e) { AB.err = e.message || String(e); } AB.busy = false; if (S.tab === "admin" && ADM.tab === "bands") { renderAdmin(); abShow(); }
}
// Coming from a band's page: bring that band into view.
function abShow(){ if (!AB.jump) return; AB.jump = false; const q = $("#abq"); if (q) window.scrollTo(0, Math.max(0, q.getBoundingClientRect().top + window.scrollY - 90)); }
function admBandsHtml(){
  if (AB.err) return `<div class="ro">Couldn't load: ${esc(AB.err)}</div><button class="btn" data-admreload>Try again</button>`;
  if (!AB.list) return `<div class="ro">Loading every band…</div>`;
  const n = k => AB.list.filter(AB_FILTERS.find(x => x[0] === k)[2]).length;
  return `<div class="ro" style="margin:10px 0">Lists show the logo first, then the background. Shows uses the tour poster first. Logos found for you are openly licensed, from Wikimedia Commons.</div>
    <div class="fchips abf" role="group" aria-label="Filter">${AB_FILTERS.map(([k, l]) => `<button type="button" class="dchip${AB.f === k ? " on" : ""}" data-abf="${k}" aria-pressed="${AB.f === k}">${l} ${n(k)}</button>`).join("")}</div>
    <input class="search abq" id="abq" type="search" placeholder="Find a band" aria-label="Find a band" value="${esc(AB.q)}" autocomplete="off"><div id="abList">${admBandRows()}</div>`;
}
function admBandRows(){
  const q = AB.q.trim().toLowerCase(), pick = q ? () => true : AB_FILTERS.find(x => x[0] === AB.f)[2], rows = AB.list.filter(b => pick(b) && (!q || b.name.toLowerCase().includes(q)) || (b.key === AB.open && !q));
  if (!rows.length) return `<div class="ro">${q ? "No band by that name in anyone's log." : "None. 🤘"}</div>`;
  return `<div class="hbox">${rows.slice(0, AB.n).map(b => { const on = AB.open === b.key, x = b.logo ? { u: b.logo.url, logo: true, tone: b.logo.tone || "own" } : { u: b.bg ? b.bg.url : "" };
    return `<div class="slw" data-key="ab-${esc(b.key)}"><button type="button" class="slr" data-abopen="${esc(b.key)}" aria-expanded="${on}">${rowPic(b.name, "", x)}<span class="slt"><b>${esc(b.name)}</b><span class="ro">${b.shows} show${b.shows === 1 ? "" : "s"}${b.people > 1 ? ` · ${b.people} people` : ""}</span></span>
      ${b.hideLogo ? `<span class="chip off">Logo down</span>` : !b.logo ? `<span class="chip unsure">No logo</span>` : ""}</button>${on ? admBandEdit(b) : ""}</div>`; }).join("")}</div>${rows.length > AB.n ? `<button type="button" class="btn ghost dmore" data-abmore>Show more (${rows.length - AB.n} left)</button>` : ""}`;
}
function admBandSlot(b, kind){
  const logo = kind === "logo", cur = logo ? b.logo : b.bg, hid = logo ? b.hideLogo : b.hideBg, up = cur && cur.src === "upload", F = AB.form && AB.form.key === b.key && AB.form.kind === kind ? AB.form : null, from = up ? AB_FROM.find(x => x[0] === (logo ? b.logoFrom : b.bgFrom)) : null, note = logo ? b.logoNote : b.bgNote, down = `${kind}|${b.key}`;
  const img = F ? { u: F.url, logo, tone: "own" } : cur ? { u: cur.url, logo, tone: cur.tone || "own" } : { u: "" };
  if (F) return `<div class="abslot"><h4>${logo ? "Logo" : "Background"}</h4>${rowPic(b.name, logo ? "big" : "wide", img)}
      <select class="slsort abfrom" id="abFrom" aria-label="Where is it from?">${AB_FROM.map(([k, l]) => `<option value="${k}"${F.from === k ? " selected" : ""}>${l}</option>`).join("")}</select>
      <input class="search" id="abCredit" maxlength="120" placeholder="Credit to show (optional)" aria-label="Credit to show" value="${esc(F.credit)}">
      <textarea class="search" id="abNote" rows="2" maxlength="500" placeholder="Private note: who said yes, when, or the link" aria-label="Private note">${esc(F.note)}</textarea>
      ${F.from === "other" ? `<div class="ro abwarn">Using a picture without permission or a license is the risky case. Best to ask the band first.</div>` : ""}
      <div class="tagrow"><button type="button" class="btn red" data-absave${AB.busy ? " disabled" : ""}>${AB.busy ? "Saving…" : "Save"}</button><button type="button" class="btn ghost" data-abcancel>Cancel</button></div></div>`;
  return `<div class="abslot"><h4>${logo ? "Logo" : "Background"}</h4>${rowPic(b.name, logo ? "big" : "wide", img)}
    <div class="ro">${hid ? "Taken down. Nothing shows here until you upload one or bring back the automatic one." : up ? `Yours${from && from[0] ? ": " + esc(from[1].toLowerCase()) : ""}${note ? `. ${esc(note)}` : ""}` : cur ? `Found for you${cur.credit ? ": " + esc(cur.credit) : ""}${cur.page ? ` · <a href="${esc(cur.page)}" target="_blank" rel="noopener">source</a>` : ""}` : "None found"}</div>
    <div class="tagrow"><label class="btn sm${cur ? "" : " red"}">${cur ? "Replace" : "Upload"}<input type="file" accept="image/*" hidden data-abfile="${kind}|${esc(b.key)}"></label>
      ${up || hid ? `<button type="button" class="btn sm ghost" data-abdo="auto|${kind}|${esc(b.key)}">Use automatic</button>` : ""}${cur ? `<button type="button" class="btn sm ghost" data-abdown="${esc(down)}">Take down</button>` : ""}</div>
    ${AB.arm === down ? `<div class="abdown"><input class="search" id="abWhy" maxlength="300" placeholder="Who asked, and when (kept private)" aria-label="Who asked, and when"><button type="button" class="btn red sm" data-abdo="takedown|${kind}|${esc(b.key)}">Take it down everywhere</button></div>` : ""}</div>`;
}
function admBandEdit(b){
  return `<div class="abedit"><div class="abslots">${admBandSlot(b, "logo")}${admBandSlot(b, "bg")}</div>
    <div class="tagrow">${b.site ? `<a class="chip blink" href="${esc(b.site)}" target="_blank" rel="noopener">Their website ›</a>` : ""}${b.ig ? `<a class="chip blink" href="${esc(b.ig)}" target="_blank" rel="noopener">Instagram ›</a>` : ""}<a class="chip blink" href="https://commons.wikimedia.org/w/index.php?ns6=1&search=${encodeURIComponent(`"${b.name}" logo`)}" target="_blank" rel="noopener">Search Commons ›</a>
      <button type="button" class="chip" data-abdo="find||${esc(b.key)}"${AB.busy ? " disabled" : ""}>Look again</button><button type="button" class="chip" data-bandp="${esc(b.name)}">Band page ›</button></div>
    ${b.log.length ? `<div class="ro">${b.log.map(x => `${x.kind === "logo" ? "Logo" : "Background"} taken down ${esc(new Date(x.at).toLocaleDateString())}${x.why ? `: ${esc(x.why)}` : ""}`).join("<br>")}</div>` : ""}</div>`;
}
const abDraw = () => { const l = $("#abList"); if (l) l.innerHTML = admBandRows(); }, abKeep = () => { const F = AB.form; if (F && $("#abFrom")) Object.assign(F, { from: $("#abFrom").value, credit: $("#abCredit").value, note: $("#abNote").value }); };
async function abSend(b, extra, done){
  AB.busy = true; abDraw(); try { const r = await callAccount("adminBandArt", { band: b.name, ...extra }); if (r.error) throw new Error(r.error);
    const i = AB.list.findIndex(x => x.key === b.key); if (i >= 0) AB.list[i] = { ...AB.list[i], ...r.band, name: b.name, logoFrom: r.band.logoFrom, logoNote: r.band.logoNote, bgFrom: r.band.bgFrom, bgNote: r.band.bgNote };
    const k = normBand(b.name); BANDIMG.delete(k); BANDINFO.delete(k); AB.form = null; AB.arm = ""; toast(done); }
  catch (e) { toast(e.message || "Couldn't save that", 4500); }
  AB.busy = false; if (S.tab === "admin" && ADM.tab === "bands") renderAdmin();
}
document.addEventListener("click", async e => {
  const t = e.target.closest && e.target.closest("[data-abf],[data-abopen],[data-abmore],[data-absave],[data-abcancel],[data-abdo],[data-abdown]"); if (!t || S.tab !== "admin" || ADM.tab !== "bands" || !AB.list) return; const d = t.dataset;
  if (d.abf) { AB.f = d.abf; AB.q = ""; AB.n = 40; AB.open = ""; AB.form = null; renderAdmin(); }
  else if (d.abopen) { AB.open = AB.open === d.abopen ? "" : d.abopen; AB.form = null; AB.arm = ""; abDraw(); }
  else if ("abmore" in d) { AB.n += 80; abDraw(); }
  else if ("abcancel" in d) { AB.form = null; abDraw(); }
  else if (d.abdown) { AB.arm = AB.arm === d.abdown ? "" : d.abdown; abDraw(); $("#abWhy")?.focus(); }
  else if (d.abdo) { const [op, kind, key] = d.abdo.split("|"), b = AB.list.find(x => x.key === key); if (b && !AB.busy) abSend(b, { op, kind, why: op === "takedown" ? ($("#abWhy") || {}).value || "" : "" }, op === "takedown" ? "Taken down. Phones drop it the next time they open Pit Log." : op === "find" ? "Checked again" : "Back to the automatic one"); }
  else if ("absave" in d) { abKeep(); const F = AB.form, b = F && AB.list.find(x => x.key === F.key); if (!b || AB.busy) return; if (!F.from) { toast("Say where it's from first"); return; }
    AB.busy = true; abDraw(); try { const path = `users/${ME.uid}/bandart-${rid()}.jpg`; await uploadBytes(sref(storage, path), F.blob, { contentType: "image/jpeg" }); await abSend(b, { op: "set", kind: F.kind, path, from: F.from, credit: F.credit, note: F.note }, `${b.name}'s ${F.kind === "logo" ? "logo" : "background"} is set`); }
    catch (err) { console.error(err); AB.busy = false; abDraw(); toast("Couldn't upload that. Try again.", 4000); } }
});
document.addEventListener("change", async e => {
  if (e.target.id === "abFrom") { abKeep(); abDraw(); return; } const f = e.target.dataset && e.target.dataset.abfile; if (!f || !e.target.files || !e.target.files[0]) return;
  const [kind, key] = f.split("|"); let blob; try { const img = await avatarSource(e.target.files[0]); blob = await cropAvatar(img, kind === "logo" ? { logo: true, outW: 480, title: "Position the logo", ok: "Use logo" } : { aspect: 1.5, outW: 1280, title: "Position the background", ok: "Use background" }); }
  catch (err) { console.error(err); toast("Couldn't open that image. Try a JPG or PNG.", 4000); return; }
  if (!blob) { e.target.value = ""; return; } AB.arm = ""; AB.form = { key, kind, blob, url: URL.createObjectURL(blob), from: "", credit: "", note: "" }; abDraw();
});
document.addEventListener("input", e => { if (e.target.id === "abq") { AB.q = e.target.value; AB.n = 40; abDraw(); } });
// From a band's page: straight to that band here.
function openAdminBand(name){ ADM.tab = "bands"; AB.q = name; AB.open = normBand(name); AB.form = null; AB.jump = true; S.tab = "admin"; renderTab(); window.scrollTo(0, 0); if (AB.list && !AB.busy) abShow(); }
