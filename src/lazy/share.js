/* Lazy chunk "share": share images (Instagram story size) and Year in review. Loaded on first use; see lazy() in
   00-core.js and tools/split.js. */
/* ---------- Share images (Instagram story size) ---------- */
function wrapText(ctx, text, x, y, maxW, lh, maxLines){
  const words = String(text || "").split(/\s+/); let line = "", n = 0;
  for (let i = 0; i < words.length; i++) {
    const t = line ? line + " " + words[i] : words[i];
    if (ctx.measureText(t).width > maxW && line) { if (++n >= maxLines) { ctx.fillText(line.replace(/.{0,2}$/, "…"), x, y); return y + lh; } ctx.fillText(line, x, y); y += lh; line = words[i]; }
    else line = t;
  }
  if (line) { ctx.fillText(line, x, y); y += lh; } return y;
}
function drawSkulls(ctx, x, y, size, v){
  const p = new Path2D(SKULL_D);
  for (let i = 1; i <= 5; i++) {
    ctx.save(); ctx.translate(x + (i - 1) * (size + 10), y); ctx.scale(size / 24, size / 24);
    ctx.fillStyle = "#3a2f30"; ctx.fill(p);
    if (v >= i - 0.5) { ctx.save(); if (v < i) { ctx.beginPath(); ctx.rect(0, 0, 12, 24); ctx.clip(); } ctx.fillStyle = "#ece4d4"; ctx.fill(p); ctx.restore(); }
    ctx.restore();
  }
}
async function baseCanvas(){
  try { await Promise.all(['400 90px "Pirata One"', '700 40px "Barlow Condensed"', '400 36px "Barlow"'].map(f => document.fonts.load(f))); } catch (_) {}
  const c = document.createElement("canvas"); c.width = 1080; c.height = 1920; const x = c.getContext("2d");
  x.fillStyle = "#0e0b0c"; x.fillRect(0, 0, 1080, 1920);
  const g = x.createRadialGradient(780, 260, 40, 780, 260, 1100); g.addColorStop(0, "rgba(181,18,27,.45)"); g.addColorStop(1, "rgba(181,18,27,0)"); x.fillStyle = g; x.fillRect(0, 0, 1080, 1920);
  const em = await loadImg("brand/emblem-256.webp"), wm = await loadImg("brand/wordmark-180.webp");
  if (em) x.drawImage(em, 70, 1700, 150, 150);
  if (wm) x.drawImage(wm, 236, 1730, 188, 90);
  x.fillStyle = "#a2958d"; x.font = '700 30px "Barlow Condensed", sans-serif'; x.textAlign = "right"; x.fillText("THEPITLOG.COM", 1010, 1790);
  if (PROFILE && PROFILE.handle) { x.fillStyle = "#e0313a"; x.font = '700 40px "Barlow Condensed", sans-serif'; x.fillText("@" + PROFILE.handle, 1010, 1744); }
  x.textAlign = "left";
  return { c, x };
}
// Show the finished image first, then let people send it anywhere (the phone's own share sheet:
// Instagram / Facebook stories, Messages, Gmail…) or save it.
async function deliverImage(c, name, title){
  const blob = await new Promise(r => { try { c.toBlob(r, "image/png"); } catch (_) { r(null); } });
  if (!blob) { toast("Couldn't make the image on this device."); return; }
  const file = new File([blob], name, { type: "image/png" }), url = URL.createObjectURL(blob);
  let canShare = false; try { canShare = !!(navigator.canShare && navigator.canShare({ files: [file] })); } catch (_) {}
  const root = document.createElement("div"); root.className = "sharemodal";
  root.innerHTML = `<div class="sharebox" role="dialog" aria-modal="true" aria-label="Share image">
    <div class="sharetop"><h3>Ready to share</h3><button class="btn ghost sm" data-shx aria-label="Close">Close</button></div>
    <div class="shareimg"><img src="${url}" alt="${esc(title || "Share image")}"></div>
    <div class="sharebtns">${canShare ? `<button class="btn red" data-shgo>Share to…</button>` : ""}<button class="btn${canShare ? "" : " red"}" data-shdl>Download</button></div>
    ${canShare ? `<div class="ro">Share to opens your phone's options: Instagram or Facebook stories, Messages, Gmail and more${/iphone|ipad/i.test(navigator.userAgent) ? `, plus <b>Save Image</b> to put it in Photos` : ""}.</div>` : `<div class="ro">Download the image, then post it from your photos.</div>`}</div>`;
  document.body.appendChild(root);
  const close = () => { document.removeEventListener("keydown", key, true); root.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); };
  const key = e => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  document.addEventListener("keydown", key, true);
  root.addEventListener("click", e => { if (e.target === root) close(); });
  root.querySelector("[data-shx]").onclick = close;
  root.querySelector("[data-shdl]").onclick = () => { const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    toast(/android/i.test(navigator.userAgent) ? "Saved to Downloads. It shows in Gallery / Google Photos under Downloads. If a preview opens, tap back." : /iphone|ipad/i.test(navigator.userAgent) ? "Saved to Files. For Photos, use Share to → Save Image." : "Image saved", 6000); };
  const go = root.querySelector("[data-shgo]");
  if (go) go.onclick = async () => { try { await navigator.share({ files: [file], title }); } catch (e) { if (!e || e.name !== "AbortError") toast("Couldn't open sharing. Use Download instead.", 3500); } };
}
async function shareShowNow(d){
  toast("Making your image…", 1500);
  await Promise.all(tagsOf(d).filter(t => !FR[t.uid] && t.uid !== ME.uid).map(t => person(t.uid, "", "", "").ready)); // how they want to be named
  const { c, x } = await baseCanvas();
  let y = 140;
  if (d.poster) { const im = await canvasImg(src(pid(d.poster)));
    if (im) { const m = document.createElement("canvas").getContext("2d"), textH = paintShowText(m, d, 0, true);
      const maxH = Math.max(380, Math.min(900, 1640 - 140 - 60 - textH)), sc = Math.min(860 / im.width, maxH / im.height), w = im.width * sc, h = im.height * sc; try { x.save(); x.shadowColor = "rgba(0,0,0,.6)"; x.shadowBlur = 40; x.drawImage(im, (1080 - w) / 2, y, w, h); x.restore(); x.getImageData(0, 0, 1, 1); y += h + 60; } catch (_) { x.restore(); const r = await baseCanvas(); return drawShowText(r, d, 260); } } }
  return drawShowText({ c, x }, d, d.poster && y > 140 ? y : 300);
}
function shareMates(d, owner){
  const out = new Map(), fl = friendList();
  const owner0 = owner ? owner.uid : ME && ME.uid;
  const label = f => outsideLabel(f.uid, f.handle ? "@" + f.handle : f.name); // the image can go anywhere
  const add = (k, v) => { if (v && !out.has(k)) out.set(k, v); };
  const tagNames0 = new Set();
  for (const t of tagsOf(d)) {
    if (owner && t.uid === owner.uid) continue;
    if (tagDeclined(d, t.uid, owner0)) { tagNames0.add(String(t.name).trim().toLowerCase()); continue; }
    const l = outsideLabel(t.uid, t.name); add("u:" + t.uid, l === "…" ? "" : l);
  }
  const tagNames = new Set([...tagsOf(d).map(t => String(t.name).trim().toLowerCase()), ...tagNames0]);
  for (const n of crew(d)) { if (tagNames.has(n.trim().toLowerCase())) continue; const f = fl.find(x => nameMatches(x, n)); if (f) { if (!owner || f.uid !== owner.uid) add("u:" + f.uid, label(f)); } else add("n:" + n.trim().toLowerCase(), n.trim()); }
  return [...out.values()];
}
async function drawShowText({ c, x }, d, y){
  paintShowText(x, d, y);
  await deliverImage(c, `pit-log-${slug(d)}.png`, headline(d));
}
// Draws the show's text block starting at y and returns where it ended (also used on a scratch canvas to measure).
function paintShowText(x, d, y, measuring){
  const p = parse(d.date), r = Number(d.rating) || 0;
  // A show dated today (or a festival running today) that isn't rated yet is still ahead of you: "tonight".
  const tonight = !r && !isUpcoming(d) && (d.date === todayISO || (d.endDate && d.date <= todayISO && d.endDate >= todayISO));
  const up = isUpcoming(d) || tonight;
  // Status line: going vs. went, said as "we" when someone else came along, or by name for a crew member's show.
  const other = S.openFriend && ME && S.openFriend !== ME.uid ? FR[S.openFriend] : null;
  const who = other ? firstWordOf(outsideName(other)) || "They" : null;
  const group = tagsOf(d).length || (d.wentWith || []).filter(Boolean).length;
  const days = Math.round((Date.parse(d.date) - Date.parse(todayISO)) / 864e5);
  const when = days <= 0 ? "TONIGHT" : days === 1 ? "TOMORROW" : `IN ${days} DAYS`;
  const status = tonight ? (who ? `${who.toUpperCase()} WILL BE THERE TONIGHT` : group ? "WE'LL BE THERE TONIGHT!" : "I'LL BE THERE TONIGHT!")
    : up ? (who ? `${who.toUpperCase()} IS GOING` : group ? "WE'RE GOING" : "I'M GOING") + " · " + when
    : (who ? `${who.toUpperCase()} WAS THERE` : group ? "WE WERE THERE" : "I WAS THERE") + " · " + (days >= 0 ? "TONIGHT" : days === -1 ? "LAST NIGHT" : days > -7 ? `${-days} DAYS AGO` : String(p.y));
  x.font = '700 40px "Barlow Condensed", sans-serif'; const sw = x.measureText(status).width + 48;
  x.fillStyle = up ? "#e0313a" : "#ece4d4"; x.fillRect(80, y - 44, sw, 64);
  x.fillStyle = up ? "#ece4d4" : "#0e0b0c"; x.fillText(status, 104, y + 2); y += 100;
  x.fillStyle = "#e0313a"; x.font = '700 44px "Barlow Condensed", sans-serif'; x.fillText(new Date(p.dt).toLocaleDateString(undefined, { weekday: "short", month: "long", day: "numeric", year: "numeric" }).toUpperCase(), 80, y); y += 110;
  x.fillStyle = "#ece4d4"; x.font = '400 120px "Pirata One", Georgia, serif'; y = wrapText(x, headline(d) || "A show", 80, y, 920, 118, 2);
  if (support(d).length) { x.fillStyle = "#c9bfb3"; x.font = '500 44px "Barlow", sans-serif'; y = wrapText(x, "w/ " + support(d).join(" · "), 80, y + 6, 920, 56, 2); }
  x.fillStyle = "#a2958d"; x.font = '500 42px "Barlow", sans-serif'; y = wrapText(x, [d.venue, d.city].filter(Boolean).join(" · "), 80, y + 20, 920, 54, 2);
  // Who came along: crew the way they picked for outside their crew (plain names for people not on Pit Log), up to 3, then "+N other crew members".
  const mates = shareMates(d, other);
  if (mates.length) {
    const shown = mates.slice(0, 3), more = mates.length - shown.length;
    const lead = who ? `${who} ${up ? "is going" : "went"} with` : up ? "I'm going with" : "I went with";
    x.fillStyle = "#e0313a"; x.font = '700 38px "Barlow Condensed", sans-serif'; x.fillText(lead.toUpperCase(), 80, y + 64);
    x.fillStyle = "#ece4d4"; x.font = '600 46px "Barlow Condensed", sans-serif';
    y = wrapText(x, shown.join(", ") + (more ? ` +${more} other crew member${more > 1 ? "s" : ""}` : ""), 80, y + 120, 920, 56, 2);
  }
  if (r && !up) { y += 40; drawSkulls(x, 80, y, 70, r); x.fillStyle = "#ece4d4"; x.font = '700 56px "Barlow Condensed", sans-serif'; x.fillText(`${fmtRating(r)} / 5`, 500, y + 56); y += 120; }
  if (d.highlight && !up && (measuring || y < 1580)) { x.fillStyle = "#ece4d4"; x.font = 'italic 400 44px "Barlow", sans-serif'; y = wrapText(x, "“" + d.highlight + "”", 80, y + 10, 920, 58, 3); }
  if (up) { x.fillStyle = "#e0313a"; x.font = '700 50px "Barlow Condensed", sans-serif'; x.fillText("SEE YOU IN THE PIT", 80, y + 60); y += 80; }
  return y;
}

/* ---------- Year in review ---------- */
// Four picture-led cards, each drawn once as a story-sized image, so what you see is exactly what you share.
function coverDraw(x, im, dx, dy, dw, dh){
  const iw = im.width, ih = im.height, s = Math.max(dw / iw, dh / ih), sw = dw / s, sh = dh / s;
  x.drawImage(im, (iw - sw) / 2, (ih - sh) / 2, sw, sh, dx, dy, dw, dh);
}
// Photo across the top of a card that fades into the card's own background (no hard edge).
function fadeHero(x, im, h){
  const o = document.createElement("canvas"); o.width = 1080; o.height = h; const ox = o.getContext("2d");
  coverDraw(ox, im, 0, 0, 1080, h);
  ox.globalCompositeOperation = "destination-in"; const g = ox.createLinearGradient(0, 0, 0, h); g.addColorStop(0, "rgba(0,0,0,.95)"); g.addColorStop(.55, "rgba(0,0,0,.75)"); g.addColorStop(1, "rgba(0,0,0,0)"); ox.fillStyle = g; ox.fillRect(0, 0, 1080, h);
  x.drawImage(o, 0, 0);
}
function containDraw(x, im, cx, top, maxW, maxH){
  const s = Math.min(maxW / im.width, maxH / im.height), w = im.width * s, h = im.height * s;
  x.save(); x.shadowColor = "rgba(0,0,0,.65)"; x.shadowBlur = 40; x.drawImage(im, cx - w / 2, top, w, h); x.restore();
  return top + h;
}
const fitFont = (x, text, font, maxW, start, min) => { let n = start; do { x.font = font.replace("@", n + "px"); if (x.measureText(text).width <= maxW) break; n -= 6; } while (n > min); return n; };
async function openWrappedNow(year){
  const yr = String(year === "all" ? parse(todayISO).y : year);
  const done = S.shows.filter(s => countsAsShow(s) && (s.date || "").startsWith(yr)).sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  if (!done.length) { toast(`No shows logged in ${yr} yet.`); return; }
  const root = $("#modalRoot");
  root.innerHTML = `<div class="modal wrapped" role="dialog" aria-modal="true" aria-label="Your ${yr} in review"><div class="wbox"><div class="wtop"><span class="lbl">Your ${yr} in review</span><button class="btn ghost sm" data-wclose>Close</button></div><div class="wload"><div class="spin"></div><div class="ro">Pulling your posters and photos…</div></div></div></div>`;
  let closed = false;
  root.onclick = e => { const b = e.target.closest("button"); if (b && b.hasAttribute("data-wclose")) { closed = true; root.innerHTML = ""; root.onclick = null; } };

  const bands = counts(done.flatMap(counted)), venues = counts(done.map(s => s.venue || "")).filter(v => v.name), people = counts(done.flatMap(companions));
  const cities = new Set(done.map(s => (s.city || "").trim()).filter(Boolean));
  const rated = done.filter(s => Number(s.rating) > 0).sort((a, b) => Number(b.rating) - Number(a.rating) || (Number(b.pit) || 0) - (Number(a.pit) || 0) || (b.date || "").localeCompare(a.date || ""));
  const pit = done.filter(s => Number(s.pit) > 0).sort((a, b) => Number(b.pit) - Number(a.pit));
  const months = Array(12).fill(0); done.forEach(s => months[parse(s.date).m - 1]++); const bm = months.indexOf(Math.max(...months));
  const songs = done.reduce((n, s) => n + Object.values(s.songs || {}).reduce((a, l) => a + (Array.isArray(l) ? l.length : 0), 0), 0);
  const spend = done.reduce((a, s) => a + orderSpend(s) + (Number(s.merchSpend) || 0), 0), miles = done.reduce((a, s) => a + (Number(s.miles) || 0), 0);
  const firstYear = {}; for (const s of S.shows) if (countsAsShow(s)) for (const b of counted(s)) { const k = b.toLowerCase(), y = parse(s.date).y; if (!firstYear[k] || y < firstYear[k]) firstYear[k] = y; }
  const newBands = bands.filter(b => firstYear[b.name.toLowerCase()] === Number(yr)).length;

  // Pictures: posters first (they look best in a collage), then photos.
  const posters = done.filter(s => s.poster).map(s => ({ url: src(pid(s.poster)), show: s }));
  const photos = done.flatMap(s => items(s, "photos").filter(m => m.type !== "video").map(m => ({ url: src(m.url || m.id), show: s, bands: m.bands || [] })));
  const cache = new Map(), get = async u => { if (!u) return null; if (!cache.has(u)) cache.set(u, canvasImg(u).catch(() => null)); return cache.get(u); };
  const loadAll = async list => (await Promise.all(list.map(p => get(p.url)))).filter(Boolean);

  const top = rated[0];
  const topPic = top ? (top.poster ? src(pid(top.poster)) : src((items(top, "photos").find(m => m.type !== "video") || {}).url)) : null;
  const bandShows = new Set(done.filter(s => counted(s).some(b => b.toLowerCase() === (bands[0] || {}).name?.toLowerCase())).map(s => s.id));
  const bandPic = (photos.find(p => (p.bands || []).some(b => b.toLowerCase() === (bands[0] || {}).name?.toLowerCase())) || photos.find(p => bandShows.has(p.show.id)) || posters.find(p => bandShows.has(p.show.id)) || {}).url;
  const [collage, strip, topIm, bandIm] = await Promise.all([loadAll([...posters, ...photos].slice(0, 9)), loadAll([...photos, ...posters].slice(0, 4)), get(topPic), get(bandPic)]);
  if (closed || !root.querySelector(".wrapped")) return;

  const BONE = "#ece4d4", RED = "#e0313a", ASH = "#a2958d", SOFT = "#c9bfb3";
  const head = (x, t) => { x.fillStyle = RED; x.font = '700 46px "Barlow Condensed", sans-serif'; x.fillText(t.toUpperCase(), 80, 150); };
  const cards = [];

  // 1. The year: poster/photo wall + the headline numbers
  cards.push(async () => {
    const { c, x } = await baseCanvas(); head(x, `My ${yr} in the pit`);
    let y = 220;
    if (collage.length) {
      const n = collage.length, cols = n >= 5 ? 3 : n >= 2 ? 2 : 1, gap = 14, tw = (920 - gap * (cols - 1)) / cols, rows = Math.ceil(n / cols);
      const rowsShown = Math.min(rows, 3), th = Math.min(n === 1 ? 900 : tw * 1.3, (1010 - gap * (rowsShown - 1)) / rowsShown);
      collage.slice(0, rowsShown * cols).forEach((im, k) => { const cx = 80 + (k % cols) * (tw + gap), cy = y + Math.floor(k / cols) * (th + gap); x.save(); x.shadowColor = "rgba(0,0,0,.5)"; x.shadowBlur = 24; coverDraw(x, im, cx, cy, tw, th); x.restore(); });
      y += rowsShown * (th + gap) + 30;
    } else y = 560;
    x.fillStyle = BONE; x.font = '400 300px "Pirata One", Georgia, serif'; x.fillText(String(done.length), 70, y + 210);
    const nw = x.measureText(String(done.length)).width;
    x.fillStyle = RED; x.font = '700 70px "Barlow Condensed", sans-serif'; x.fillText(done.length > 1 ? "SHOWS" : "SHOW", 100 + nw, y + 120);
    x.fillStyle = SOFT; x.font = '600 44px "Barlow Condensed", sans-serif'; x.fillText(`${bands.length} BANDS · ${venues.length} VENUES${cities.size > 1 ? ` · ${cities.size} CITIES` : ""}`, 100 + nw, y + 190);
    x.fillStyle = ASH; x.font = '500 42px "Barlow", sans-serif'; wrapText(x, `Busiest month: ${MONTHS[bm]} (${months[bm]} show${months[bm] > 1 ? "s" : ""})${newBands ? ` · ${newBands} band${newBands > 1 ? "s" : ""} seen for the first time` : ""}`, 80, y + 300, 920, 54, 3);
    return c;
  });

  // My top 5 (when it's picked): ranked, with the venue and date under each.
  const t5 = top5Of(ME.uid, yr);
  if (t5.length) cards.push(async () => {
    const { c, x } = await baseCanvas(); head(x, `My top ${t5.length} of ${yr}`);
    const step = 260; let y = 330 + (T5_MAX - t5.length) * 110; // fewer picks sit lower, so the card isn't top-heavy
    t5.forEach((s, k) => {
      x.fillStyle = RED; x.font = '400 150px "Pirata One", Georgia, serif'; x.fillText(String(k + 1), 80, y + 40);
      x.fillStyle = BONE; fitFont(x, headline(s), '400 @ "Pirata One", Georgia, serif', 780, k ? 92 : 112, 46); x.fillText(headline(s), 220, y);
      x.fillStyle = ASH; x.font = '500 40px "Barlow", sans-serif'; wrapText(x, [s.venue, fmtDate(s.date)].filter(Boolean).join(" · "), 220, y + 60, 780, 48, 1);
      y += step;
    });
    return c;
  });

  // 2. Show of the year
  if (top) cards.push(async () => {
    const { c, x } = await baseCanvas(); head(x, "Show of the year");
    let y = 210;
    if (topIm) y = containDraw(x, topIm, 540, 200, 860, 820) + 70; else { x.fillStyle = "rgba(236,228,212,.05)"; x.font = '400 600px "Pirata One", Georgia, serif'; x.fillText(yr.slice(2), 60, 760); y = 560; }
    x.fillStyle = BONE; const hs = fitFont(x, headline(top), '400 @ "Pirata One", Georgia, serif', 920, topIm ? 130 : 170, 70); y = wrapText(x, headline(top), 80, y + hs * 0.6, 920, hs, 2);
    x.fillStyle = ASH; x.font = '500 42px "Barlow", sans-serif'; y = wrapText(x, [fmtDate(top.date), top.venue].filter(Boolean).join(" · "), 80, y + 6, 920, 54, 2);
    drawSkulls(x, 80, y + 20, 64, Number(top.rating)); x.fillStyle = BONE; x.font = '700 54px "Barlow Condensed", sans-serif'; x.fillText(`${fmtRating(Number(top.rating))} / 5`, 460, y + 72); y += 140;
    if (top.highlight && y < 1560) { x.fillStyle = BONE; x.font = 'italic 400 42px "Barlow", sans-serif'; y = wrapText(x, "“" + top.highlight + "”", 80, y + 10, 920, 56, 2); }
    // Pit intensity is rated for the whole night, so name the show (date, venue, full bill), not one band.
    if (pit[0] && pit[0] !== top && y < 1560) { const ps = pit[0], lu = lineup(ps);
      x.fillStyle = RED; x.font = '700 40px "Barlow Condensed", sans-serif'; x.fillText(`WILDEST PIT OF THE YEAR · ${fmtRating(Number(ps.pit))}/5`, 80, y + 40);
      x.fillStyle = SOFT; x.font = '500 38px "Barlow", sans-serif'; y = wrapText(x, `${fmtDate(ps.date)}${ps.venue ? " at " + ps.venue : ""}: ${lu.slice(0, 3).join(", ")}${lu.length > 3 ? ` +${lu.length - 3}` : ""}`, 80, y + 92, 920, 48, 2); }
    const runners = rated.slice(1, 4);
    if (runners.length && y < 1400) {
      x.fillStyle = ASH; x.font = '700 38px "Barlow Condensed", sans-serif'; x.fillText("RUNNERS-UP", 80, y + 70); y += 140;
      for (const r of runners) { if (y > 1620) break; x.fillStyle = BONE; fitFont(x, headline(r), '400 @ "Pirata One", Georgia, serif', 640, 64, 40); x.fillText(headline(r), 80, y); drawSkulls(x, 740, y - 40, 40, Number(r.rating)); y += 86; }
    }
    return c;
  });

  // 3. On repeat: top bands over a photo of the #1
  cards.push(async () => {
    const { c, x } = await baseCanvas();
    if (bandIm) fadeHero(x, bandIm, 1000);
    head(x, "On repeat");
    const list = bands.slice(0, 5); let y = bandIm ? 760 : 380;
    list.forEach((b, k) => {
      const big = k === 0, size = big ? 120 : 76;
      x.fillStyle = RED; x.font = `700 ${big ? 64 : 48}px "Barlow Condensed", sans-serif`; x.fillText(String(k + 1), 80, y);
      x.fillStyle = BONE; fitFont(x, b.name, '400 @ "Pirata One", Georgia, serif', 720, size, 44); x.fillText(b.name, 150, y);
      x.fillStyle = SOFT; x.font = `700 ${big ? 54 : 42}px "Barlow Condensed", sans-serif`; x.textAlign = "right"; x.fillText(b.n > 1 ? `×${b.n}` : "", 1000, y); x.textAlign = "left";
      y += big ? 150 : 108;
    });
    if (venues[0]) { x.fillStyle = ASH; x.font = '500 42px "Barlow", sans-serif'; wrapText(x, `Home turf: ${venues[0].name} · ${venues[0].n} show${venues[0].n > 1 ? "s" : ""}`, 80, Math.min(y + 40, 1620), 920, 54, 2); }
    return c;
  });

  // 4. Crew and receipts
  cards.push(async () => {
    const { c, x } = await baseCanvas(); head(x, "The crew & the receipts");
    let y = 200;
    if (strip.length) { const n = strip.length, cols = n === 1 ? 1 : 2, gap = 14, tw = (920 - gap * (cols - 1)) / cols, th = n <= 2 ? 520 : 300;
      strip.forEach((im, k) => coverDraw(x, im, 80 + (k % cols) * (tw + gap), y + Math.floor(k / cols) * (th + gap), tw, th)); y += Math.ceil(n / cols) * (th + gap) + 60; }
    else y = 300;
    if (people.length) {
      x.fillStyle = ASH; x.font = '700 40px "Barlow Condensed", sans-serif'; x.fillText("YOUR PIT CREW", 80, y); y += 90;
      people.slice(0, 3).forEach(p => { x.fillStyle = BONE; fitFont(x, p.name, '400 @ "Pirata One", Georgia, serif', 700, 80, 44); x.fillText(p.name, 80, y); x.fillStyle = RED; x.font = '700 46px "Barlow Condensed", sans-serif'; x.textAlign = "right"; x.fillText(`${p.n} show${p.n > 1 ? "s" : ""}`, 1000, y); x.textAlign = "left"; y += 96; });
      y += 20;
    }
    const tiles = [songs && [songs, "songs heard live"], newBands && [newBands, "first-time bands"], spend && [money(spend), "on tickets & merch"], miles && [`${Math.round(dist(miles))}`, `${distLbl()} driven`], [venues.length, venues.length > 1 ? "venues" : "venue"]].filter(Boolean).slice(0, 4);
    const tw = 445; tiles.forEach(([v, l], k) => { const tx = 80 + (k % 2) * (tw + 30), ty = y + Math.floor(k / 2) * 190; if (ty > 1560) return;
      x.fillStyle = "rgba(236,228,212,.06)"; x.fillRect(tx, ty, tw, 165); x.fillStyle = BONE; x.font = '400 84px "Pirata One", Georgia, serif'; x.fillText(String(v), tx + 28, ty + 92); x.fillStyle = ASH; x.font = '600 34px "Barlow Condensed", sans-serif'; x.fillText(l.toUpperCase(), tx + 28, ty + 140); });
    return c;
  });

  const canvases = []; for (const f of cards) { try { canvases.push(await f()); } catch (e) { console.error("wrapped card", e); } }
  if (closed || !canvases.length || !root.querySelector(".wrapped")) return;
  const urls = await Promise.all(canvases.map(cv => new Promise(r => { try { cv.toBlob(b => r(b ? URL.createObjectURL(b) : cv.toDataURL("image/png")), "image/png"); } catch (_) { r(""); } })));
  // Closed while the cards were drawing (Close, Escape, or another screen took over): don't pop back open.
  if (closed || !root.querySelector(".wrapped")) { urls.forEach(u => u.startsWith("blob:") && URL.revokeObjectURL(u)); return; }
  let i = 0;
  const draw = () => {
    root.innerHTML = `<div class="modal wrapped" role="dialog" aria-modal="true" aria-label="Your ${yr} in review"><div class="wbox">
      <div class="wtop"><span class="lbl">Your ${yr} in review</span><button class="btn ghost sm" data-wclose>Close</button></div>
      <div class="wimg"><img src="${urls[i]}" alt="Year in review card ${i + 1} of ${urls.length}" draggable="false"></div>
      <div class="wdots">${urls.map((_, k) => `<button class="wdot${k === i ? " on" : ""}" data-wgo="${k}" aria-label="Card ${k + 1}"></button>`).join("")}</div>
      <div class="wnav"><button class="lfa" data-wprev ${i === 0 ? "disabled" : ""} aria-label="Previous">‹</button><button class="btn red" data-wshare>Share this</button><button class="lfa" data-wnext ${i === urls.length - 1 ? "disabled" : ""} aria-label="Next">›</button></div>
    </div></div>`;
    const im = root.querySelector(".wimg"); let sx = null;
    im.addEventListener("pointerdown", e => { sx = e.clientX; });
    im.addEventListener("pointerup", e => { if (sx === null) return; const dx = e.clientX - sx; sx = null; if (dx < -40 && i < urls.length - 1) { i++; draw(); } else if (dx > 40 && i > 0) { i--; draw(); } });
  };
  draw();
  root.onclick = async e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.hasAttribute("data-wclose")) { root.innerHTML = ""; root.onclick = null; setTimeout(() => urls.forEach(u => u.startsWith("blob:") && URL.revokeObjectURL(u)), 500); return; }
    if (b.hasAttribute("data-wprev")) { i = Math.max(0, i - 1); draw(); }
    if (b.hasAttribute("data-wnext")) { i = Math.min(urls.length - 1, i + 1); draw(); }
    if (b.dataset.wgo) { i = Number(b.dataset.wgo); draw(); }
    if (b.hasAttribute("data-wshare")) await deliverImage(canvases[i], `pit-log-${yr}-${i + 1}.png`, `My ${yr} in the pit`);
  };
  document.addEventListener("keydown", function k(e){ if (!$("#modalRoot .wrapped")) { document.removeEventListener("keydown", k); return; } if ($(".sharemodal")) return; if (e.key === "ArrowRight") root.querySelector("[data-wnext]")?.click(); if (e.key === "ArrowLeft") root.querySelector("[data-wprev]")?.click(); if (e.key === "Escape") root.querySelector("[data-wclose]")?.click(); });
}

