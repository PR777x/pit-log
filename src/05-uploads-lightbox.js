/* ---------- Uploads ---------- */
/* ---------- Photo compressor ----------
   Every photo is re-encoded before upload: longest side capped, quality stepped down until
   it fits the target size, WebP where the browser can write it (else JPEG). Re-encoding also
   strips hidden metadata such as GPS location. iPhone HEIC photos are converted first. */
const COMPRESS = { maxSide: 2048, posterSide: 2400, target: 900 * 1024, minQ: 0.55 };
const fmtBytes = n => n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
const isHeic = f => /image\/hei[cf]/i.test(f.type) || /\.(heic|heif)$/i.test(f.name || "");
let webpOK = null;
async function canWebp(){
  if (webpOK !== null) return webpOK;
  try { const c = document.createElement("canvas"); c.width = c.height = 2; const b = await new Promise(r => c.toBlob(r, "image/webp", 0.8)); webpOK = !!b && b.type === "image/webp"; }
  catch (_) { webpOK = false; }
  return webpOK;
}
function loadScript(src){ return new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }
async function decodeImage(blob){
  if (window.createImageBitmap) { try { return await createImageBitmap(blob, { imageOrientation: "from-image" }); } catch (_) {} }
  const url = URL.createObjectURL(blob);
  try { return await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; }); }
  finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
async function heicToJpeg(file){
  if (!window.heic2any) await loadScript("https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js");
  const out = await window.heic2any({ blob: file, toType: "image/jpeg", quality: 0.9 });
  return Array.isArray(out) ? out[0] : out;
}
async function compress(file, kind){
  if (/image\/gif/.test(file.type)) return file; // keep animation
  let src = file, img;
  try { img = await decodeImage(src); }
  catch (e) { if (!isHeic(file)) throw e; src = await heicToJpeg(file); img = await decodeImage(src); }
  const w = img.width || img.naturalWidth, h = img.height || img.naturalHeight;
  const side = kind === "poster" ? COMPRESS.posterSide : COMPRESS.maxSide;
  const sc = Math.min(1, side / Math.max(w, h));
  const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w * sc)); c.height = Math.max(1, Math.round(h * sc));
  const ctx = c.getContext("2d"); ctx.imageSmoothingQuality = "high"; ctx.drawImage(img, 0, 0, c.width, c.height);
  if (img.close) img.close();
  const type = (await canWebp()) ? "image/webp" : "image/jpeg";
  let q = 0.86, blob = null;
  for (;;) {
    blob = await new Promise(r => c.toBlob(r, type, q));
    if (!blob || blob.size <= COMPRESS.target || q <= COMPRESS.minQ) break;
    q = Math.max(COMPRESS.minQ, q - 0.08);
  }
  if (!blob) return file;
  // Only keep the original if it's already a small, metadata-free-safe format and smaller
  return blob.size < file.size || isHeic(file) || file.size > COMPRESS.target ? blob : (file.type === "image/png" || file.type === "image/webp" || file.type === "image/jpeg" ? blob : file);
}

// A small copy (480 px) for grids and cards, so lists don't download full-size photos.
async function makeThumb(blob, canvasIn){
  let c = canvasIn;
  if (!c) { const img = await decodeImage(blob); const w = img.width || img.naturalWidth, h = img.height || img.naturalHeight, sc = Math.min(1, 480 / Math.max(w, h));
    c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w * sc)); c.height = Math.max(1, Math.round(h * sc)); const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(img, 0, 0, c.width, c.height); if (img.close) img.close(); }
  else if (Math.max(c.width, c.height) > 480) { const sc = 480 / Math.max(c.width, c.height), d = document.createElement("canvas"); d.width = Math.round(c.width * sc); d.height = Math.round(c.height * sc); const x = d.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(c, 0, 0, d.width, d.height); c = d; }
  return await new Promise(r => c.toBlob(r, "image/webp", 0.72)) || await new Promise(r => c.toBlob(r, "image/jpeg", 0.72));
}
function isVideo(f){ return /^video\//.test(f.type) || /\.(mp4|m4v|mov|webm)$/i.test(f.name||""); }
function videoType(f){ return f.type && /^video\//.test(f.type) ? f.type : /\.webm$/i.test(f.name||"") ? "video/webm" : /\.mov$/i.test(f.name||"") ? "video/quicktime" : "video/mp4"; }
const MAX_VIDEO_SECS = 60, MAX_VIDEO_BYTES = 100 * 1024 * 1024;
// Read a video's length and grab a frame for its thumbnail (some formats can't be drawn on some phones: then no thumbnail).
function videoMeta(file){
  return new Promise(resolve => {
    const v = document.createElement("video"), url = URL.createObjectURL(file); let done = false;
    const finish = (dur, thumb) => { if (done) return; done = true; URL.revokeObjectURL(url); resolve({ dur, thumb }); };
    v.preload = "metadata"; v.muted = true; v.playsInline = true; v.src = url;
    v.onloadedmetadata = () => { const d = v.duration; if (!isFinite(d)) { finish(0, null); return; } try { v.currentTime = Math.min(1, d / 3); } catch (_) { finish(d, null); } };
    v.onseeked = () => { try { const w = Math.min(640, v.videoWidth || 640), h = Math.round(w * ((v.videoHeight || 360) / (v.videoWidth || 640))); const c = document.createElement("canvas"); c.width = w; c.height = h;
      c.getContext("2d").drawImage(v, 0, 0, w, h); c.toBlob(b => finish(v.duration, b && b.size > 2000 ? b : null), "image/jpeg", 0.8); } catch (_) { finish(v.duration, null); } };
    v.onerror = () => finish(0, null);
    setTimeout(() => finish(isFinite(v.duration) ? v.duration : 0, null), 8000);
  });
}
const ACCEPT_MEDIA = "image/*,.heic,.heif,video/*,.mov,.mp4,.m4v,.webm";
function handleFiles(kind, files){
  if (!draft || !assets) return;
  const vids = files.filter(isVideo).length;
  if (kind !== "photos") files = files.filter(f => !isVideo(f));
  if (!files.length) { toast(vids ? "Videos go in Show photos" : "Nothing selected", 3500); return; }
  const nv = files.filter(isVideo).length, ni = files.length - nv;
  toast([ni ? `${ni} photo${ni > 1 ? "s" : ""}` : "", nv ? `${nv} video${nv > 1 ? "s" : ""}` : ""].filter(Boolean).join(" and ") + " ready", 2500);
  const lu = lineup(draft), crew = mediaCrew(draft);
  if (kind === "poster" || (!lu.length && !crew.length)) return doUpload(kind, files, files.map(() => ({ bands: [], people: [] })));
  tagModal(files, lu, crew, tags => doUpload(kind, files, tags));
}
// Crew you can tag in a photo: people already tagged on the show first, then the rest of your crew.
function mediaCrew(d){
  const on = new Set(tagsOf(d || {}).map(t => t.uid));
  return friendList().filter(f => on.has(f.uid) || canSee(settingsOf(f), "tagMe", f)).sort((a, b) => on.has(b.uid) - on.has(a.uid) || String(a.name).localeCompare(String(b.name))).slice(0, 16);
}

// Tag bands and crew in new photos/videos. With several files, each one can be tagged on its own;
// the "All" row tags every file at once. Any number of tags per file.
function tagModal(files, lu, crew, onGo){
  const one = lu.length === 1 ? [lu[0]] : [];
  const T = files.map(() => ({ bands: new Set(one), people: new Set() }));
  const urls = files.map(f => isVideo(f) ? "" : URL.createObjectURL(f));
  const multi = files.length > 1;
  const chips = (i, set, list, attr, label) => list.map(x => { const v = typeof x === "string" ? x : x.uid, l = typeof x === "string" ? x : personLabel(x.uid, "@" + x.handle);
    const on = i === "all" ? T.every(t => t[set].has(v)) : T[i][set].has(v);
    return `<button class="tagbtn${set === "people" ? " ptag" : ""}" data-${attr}="${i}|${esc(v)}" aria-pressed="${on}">${set === "people" ? "@ " : ""}${esc(l)}</button>`; }).join("");
  const row = i => `${lu.length ? `<div class="tagrow">${chips(i, "bands", lu, "mtb", "")}</div>` : ""}${crew.length ? `<div class="tagrow">${chips(i, "people", crew, "mtp", "")}</div>` : ""}`;
  const draw = () => {
    const vids = files.filter(isVideo).length, imgs = files.length - vids;
    $("#modalRoot").innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Tag bands and crew"><div class="mbox tagmodal">
      <h3>Who's in ${multi ? "these" : "this"}?</h3>
      <div class="ro">${[imgs ? `${imgs} photo${imgs > 1 ? "s" : ""}` : "", vids ? `${vids} video${vids > 1 ? "s" : ""}` : ""].filter(Boolean).join(" and ")}. Tag the bands and crew in ${multi ? "each one" : "it"}. Crew you tag can add it to their own log of this show.</div>
      ${multi ? `<div class="tmall"><div class="lbl">All ${files.length}</div>${row("all")}</div>` : ""}
      <div class="tmlist">${files.map((f, i) => `<div class="tmrow">${multi ? `<div class="tmthumb">${urls[i] ? `<img src="${urls[i]}" alt="">` : `<span>▶</span>`}</div>` : ""}<div class="tmtags">${multi ? `<div class="lbl">${isVideo(f) ? "Video" : "Photo"} ${i + 1}</div>` : ""}${row(i)}</div></div>`).join("")}</div>
      <div class="mbtns"><button class="btn ghost" data-mcancel>Cancel</button><button class="btn red" data-mgo>Upload</button></div>
    </div></div>`;
    const root = $("#modalRoot");
    const toggle = (attr, set) => root.querySelectorAll(`[data-${attr}]`).forEach(btn => btn.onclick = () => {
      const [i, v] = [btn.dataset[attr].slice(0, btn.dataset[attr].indexOf("|")), btn.dataset[attr].slice(btn.dataset[attr].indexOf("|") + 1)];
      if (i === "all") { const all = T.every(t => t[set].has(v)); T.forEach(t => all ? t[set].delete(v) : t[set].add(v)); }
      else { const t = T[Number(i)][set]; t.has(v) ? t.delete(v) : t.add(v); }
      const st = root.querySelector(".tmlist").scrollTop; draw(); root.querySelector(".tmlist").scrollTop = st; });
    toggle("mtb", "bands"); toggle("mtp", "people");
    const done = () => urls.forEach(u => u && URL.revokeObjectURL(u));
    root.querySelector("[data-mcancel]").onclick = () => { done(); root.innerHTML = ""; };
    root.querySelector("[data-mgo]").onclick = () => { done(); root.innerHTML = "";
      onGo(T.map(t => ({ bands: [...t.bands], people: [...t.people].map(uid => ({ uid, name: (FR[uid] && (FR[uid].name || FR[uid].handle)) || "" })) }))); };
  };
  draw();
}

async function doUpload(kind, files, tags){
  const tagFor = i => (Array.isArray(tags) ? tags[i] : null) || { bands: Array.isArray(tags) && typeof tags[0] === "string" ? tags : [], people: [] };
  const showId = draft && draft.id; if (!showId || showId === "__new") return;
  const out = []; let skipped = 0, n = 0, before = 0, after = 0;
  let tooLong = 0, tooBig = 0;
  for (const f of files) {
    n++;
    const { bands, people } = tagFor(n - 1), ppl = people && people.length ? { people } : {};
    if (isVideo(f)) {
      try {
        if (f.size > MAX_VIDEO_BYTES) { tooBig++; skipped++; continue; }
        toast(`Checking video ${n} of ${files.length}…`, 60000);
        const meta = await videoMeta(f);
        if (meta.dur > MAX_VIDEO_SECS + 1) { tooLong++; skipped++; continue; }
        const v = await putVideo(f, showId, pct => toast(`Uploading video ${n} of ${files.length}… ${pct}%`, 60000));
        let thumb = null; if (meta.thumb) try { thumb = await putImage(meta.thumb, showId, "thumb"); } catch (_) {}
        out.push({ url: v.url, path: v.path, type: "video", bands, ...ppl, dur: Math.round(meta.dur || 0), ...(thumb ? { thumb: thumb.url, thumbPath: thumb.path } : {}) });
        before += f.size; after += f.size;
      } catch (e) { skipped++; console.error(e); if (e?.code === "storage/unauthorized") { toast("Video upload blocked. Storage rules may still be updating; try again in a minute.", 5000); break; } }
      continue;
    }
    toast(`Compressing & uploading ${n} of ${files.length}…`, 60000);
    try {
      const b = await compress(f, kind);
      before += f.size; after += b.size;
      if (b.size > MAX_BYTES) { skipped++; continue; }
      const [r, th] = await Promise.all([putImage(b, showId, kind), kind === "poster" ? null : makeThumb(b).then(t => t && putImage(t, showId, "thumb")).catch(() => null)]);
      out.push({ url: r.url, path: r.path, type: "image", bands, ...ppl, ...(th ? { thumb: th.url, thumbPath: th.path } : {}) });
    } catch(e){
      skipped++;
      console.error(e);
      if (e?.code === "storage/unauthorized") { toast("Upload blocked — check the Storage rules are published", 5000); break; }
      if (e?.code === "storage/quota-exceeded") { toast("Storage quota reached", 4000); break; }
    }
  }
  const why = [tooLong ? `${tooLong} video${tooLong > 1 ? "s" : ""} over ${MAX_VIDEO_SECS} seconds` : "", tooBig ? `${tooBig} video${tooBig > 1 ? "s" : ""} over 100 MB` : ""].filter(Boolean).join(", ");
  if (!out.length) { toast(why ? `Nothing uploaded: ${why}. Trim it on your phone and try again.` : skipped ? "Nothing uploaded. Use photos under 20 MB, or videos up to 60 seconds." : "Nothing uploaded", 6000); return; }
  const s = S.shows.find(x=>x.id===showId); if (!s) return;
  const old = s.poster;
  const patch = kind === "poster" ? { poster: { url: out[0].url, path: out[0].path }, posterAt: Date.now() } : { [kind]: [...items(s,kind), ...out], ...(kind === "photos" ? { photosAt: Date.now() } : {}) };
  try {
    await updateDoc(myShow(s.id), patch); if (draft && draft.id === s.id) { readForm(); Object.assign(draft, patch); renderSheet(); }
    const saved = before > after ? ` · ${fmtBytes(before)} → ${fmtBytes(after)}` : "";
    toast(skipped ? `Added ${out.length}${saved}. Skipped ${why || `${skipped} that couldn't upload`}.` : `Added ${out.length}${saved}`, skipped ? 6000 : 3500);
    if (kind === "poster") { await pushPoster(s, patch.poster); if (old && old.path) await removeFile(old.path); }
    if (typeof PTS !== "undefined" && (PTS.groups.length || PTS.loose.length)) setTimeout(ptsModal, 900); // more photos waiting for other shows
  } catch(e){ handleWriteErr(e); }
}

/* ---------- Lightbox ---------- */
let LB = null; // { list, i, confirm }
/* The small copy from the grid shows at once and the full photo replaces it when it's ready. The full one starts loading
   as your finger goes down, and the photos either side load once the current one is in. FULL keeps the last few ready. */
const FULL = new Map();
function fullPhoto(u){
  let f = FULL.get(u); if (f) { FULL.delete(u); FULL.set(u, f); return f; }
  const im = new Image(); im.decoding = "async"; f = { im, ok: false }; im.src = u;
  f.ready = new Promise((res, rej) => { im.onload = res; im.onerror = rej; }).then(() => im.decode ? im.decode().catch(() => {}) : 0).then(() => { f.ok = true; }, e => { FULL.delete(u); throw e; }); f.ready.catch(() => {});
  FULL.set(u, f); while (FULL.size > 6) FULL.delete(FULL.keys().next().value); return f;
}
// Puts the loaded photo itself on screen (not a second <img> with the same address, which can blink), keeping any zoom.
let LBTOUCH = false;
function lbSwap(old, im, keep){
  const z = keep && ZOOM.get(old); ZOOM.delete(im); if (z) ZOOM.set(im, z); im.style.cssText = keep ? old.style.cssText : ""; im.className = keep && old.classList.contains("zoomed") ? "zoomed" : ""; im.alt = ""; im.dataset.zoom = ""; old.replaceWith(im);
}
const isPhoto = e => !!(e && e.it && e.it.type !== "video" && e.it.id);
function lbFull(){
  const e = LB && LB.list[LB.i]; if (!isPhoto(e)) return; const u = src(e.it.id), near = () => { if (LB && LB.list[LB.i] === e) for (const x of [LB.list[LB.i + 1], LB.list[LB.i - 1]]) if (isPhoto(x)) fullPhoto(src(x.it.id)); }, f = fullPhoto(u); if (f.ok) { const i = $("#lbRoot .lbimg img"); if (i) lbSwap(i, f.im); return near(); }
  const here = () => { const i = $("#lbRoot .lbimg img"); return i && i.dataset.full === u ? i : null; }, slow = setTimeout(() => { const i = here(); if (i) i.parentNode.classList.add("wait"); }, 350);
  const swap = () => { const i = here(); if (!i) return; if (LBTOUCH) return setTimeout(swap, 120); i.parentNode.classList.remove("wait"); lbSwap(i, f.im, true); }; // never under a finger mid-pinch
  f.ready.then(() => { clearTimeout(slow); swap(); near(); },
    () => { clearTimeout(slow); const i = here(); if (i) { i.parentNode.classList.remove("wait"); toast("Couldn't load the full photo. Check your connection and try again.", 4000); } });
}
document.addEventListener("pointerdown", e => { const t = e.target.closest && e.target.closest("[data-lbi]"); if (!t) return; const x = (S.open ? SHEET_LIST : VIEW_LIST)[Number(t.dataset.lbi)]; if (isPhoto(x)) fullPhoto(src(x.it.id)); }, { passive: true });
function closeLightbox(){ LB = null; $("#lbRoot").innerHTML = ""; }
function openLightbox(list, i){ if (!list[i]) return; LB = { list, i, confirm: false }; drawLB(); }

function drawLB(){
  if (!LB) return;
  const e = LB.list[LB.i]; if (!e) { closeLightbox(); return; }
  const s = (S.openFriend ? null : S.shows.find(x=>x.id===e.show.id)) || e.show;
  const canEdit = !!assets && S.canWrite && !S.openFriend && !e.owner;
  const tagEditable = canEdit && e.kind !== "poster";
  const lu = lineup(s), bands = e.it.bands || [], ppl = (e.it.people || []), owner = e.owner || (ME && ME.uid);
  const rot = Number(e.it.rot) || 0, rs = rot ? ` style="transform:rotate(${rot}deg)" class="rot${rot}"` : "";
  const media = e.it.type === "video"
    ? `<video src="${src(e.it.id)}" data-zoom controls playsinline preload="metadata"${e.it.thumb ? ` poster="${esc(src(e.it.thumb))}"` : ""}${rs}></video>`
    : (u => FULL.get(u) && FULL.get(u).ok ? `<img src="${esc(u)}" alt="" data-zoom>` : `<img${e.it.thumb ? ` src="${esc(src(e.it.thumb))}"` : ""} class="lq" data-full="${esc(u)}" alt="" data-zoom>`)(src(e.it.id));
  const pplShown = ppl.filter(p => !mediaDeclined(p.uid, owner, s.id));
  const crewRow = tagEditable ? mediaCrew(s) : [];
  $("#lbRoot").innerHTML = `<div class="lightbox" role="dialog" aria-modal="true" aria-label="Media viewer">
    <div class="lt"><button class="btn ghost" data-lbclose>Close</button>
      <span class="lbl num">${LB.i+1} / ${LB.list.length}</span>
      <span style="display:flex;gap:8px">${!S.open && (!e.owner || FR[e.owner]) ? `<button class="btn" data-lbshow>Open show</button>` : ""}
      ${canEdit && e.kind !== "poster" && e.it.type !== "video" ? `<button class="btn${s.cover && s.cover.id === e.it.id ? " on" : ""}" data-lbcover aria-pressed="${!!(s.cover && s.cover.id === e.it.id)}">${s.cover && s.cover.id === e.it.id ? "✓ Cover" : "Use as cover"}</button>` : ""}
      ${canEdit ? `<button class="btn" data-lbrot aria-label="Rotate 90 degrees">⟳ Rotate</button><button class="btn warn" data-lbdel>${LB.confirm?"Tap again to remove":"Remove"}</button>` : ""}</span></div>
    <div class="lbimg">${media}
      ${LB.i>0?`<button class="lbnav p" data-lbprev aria-label="Previous">‹</button>`:""}
      ${LB.i<LB.list.length-1?`<button class="lbnav n" data-lbnext aria-label="Next">›</button>`:""}</div>
    <div class="lbcap">
      <div class="c1">${esc(e.kind==="poster" ? "Tour poster · " + (lu[0]||"") : bands.length ? bands.join(" · ") : (lu[0] || "Show"))}</div>
      <div class="c2">${esc([kindLabel(e), fmtDate(s.date), s.venue, e.owner && FR[e.owner] ? "from " + personLabel(e.owner, "@" + FR[e.owner].handle) : ""].filter(Boolean).join(" · "))}</div>
      ${pplShown.length && !tagEditable ? `<div class="c2">With ${pplShown.map(p => esc(personLabel(p.uid, p.name))).join(", ")}</div>` : ""}
      ${tagEditable && lu.length ? `<div class="tagrow"><span class="lbl">Tag:</span>${lu.map(b=>`<button class="tagbtn" data-lbtag="${esc(b)}" aria-pressed="${bands.some(x=>ieq(x,b))}">${esc(b)}</button>`).join("")}</div>` : ""}
      ${tagEditable && crewRow.length ? `<div class="tagrow"><span class="lbl">Crew:</span>${crewRow.map(f => `<button class="tagbtn ptag${mediaDeclined(f.uid, owner, s.id) && ppl.some(p => p.uid === f.uid) ? " tagno" : ""}" data-lbppl="${esc(f.uid)}" aria-pressed="${ppl.some(p => p.uid === f.uid)}">@ ${esc(personLabel(f.uid, "@" + f.handle))}</button>`).join("")}</div>` : ""}
    </div></div>`;
  lbFull();
}

async function retag(band){
  const e = LB.list[LB.i]; const s = S.shows.find(x=>x.id===e.show.id); if (!s) return;
  const cur = e.it.bands || [];
  const next = cur.some(x=>ieq(x,band)) ? cur.filter(x=>!ieq(x,band)) : [...cur, band];
  const arr = items(s, e.kind).map(m => m.id === e.it.id ? { ...m, bands: next } : m);
  try { await updateDoc(myShow(s.id), { [e.kind]: arr }); e.it = { ...e.it, bands: next }; if (draft && draft.id === s.id) draft[e.kind] = arr; drawLB(); }
  catch(err){ handleWriteErr(err); }
}

async function retagPerson(uid){
  const e = LB.list[LB.i]; const s = S.shows.find(x => x.id === e.show.id); if (!s) return;
  const cur = e.it.people || [], f = FR[uid];
  const next = cur.some(p => p.uid === uid) ? cur.filter(p => p.uid !== uid) : [...cur, { uid, name: (f && (f.name || f.handle)) || "" }];
  const arr = items(s, e.kind).map(m => m.id === e.it.id ? { ...m, people: next } : m);
  try { await updateDoc(myShow(s.id), { [e.kind]: arr }); e.it = { ...e.it, people: next }; if (draft && draft.id === s.id) draft[e.kind] = arr; drawLB(); }
  catch (err) { handleWriteErr(err); }
}
// Rotate 90° clockwise. Photos are redrawn and re-saved; videos keep a rotation setting applied when they play.
async function rotateMedia(){
  const e = LB.list[LB.i]; const s = S.shows.find(x => x.id === e.show.id); if (!s || LB.busy) return;
  const field = e.kind === "poster" ? "poster" : e.kind;
  const save = async upd => { const patch = field === "poster" ? { poster: { ...s.poster, ...upd } } : { [field]: items(s, field).map(m => m.id === e.it.id ? { ...m, ...upd } : m) };
    await updateDoc(myShow(s.id), patch); if (draft && draft.id === s.id) Object.assign(draft, patch); };
  LB.busy = true;
  try {
    if (e.it.type === "video") { const rot = ((Number(e.it.rot) || 0) + 90) % 360; await save({ rot }); e.it = { ...e.it, rot }; }
    else {
      toast("Rotating…", 8000);
      const im = await canvasImg(src(e.it.id)); if (!im) throw new Error("couldn't load the photo");
      const c = document.createElement("canvas"); c.width = im.height; c.height = im.width;
      const x = c.getContext("2d"); x.translate(c.width, 0); x.rotate(Math.PI / 2); x.drawImage(im, 0, 0);
      const blob = await new Promise(r => c.toBlob(r, "image/jpeg", 0.9));
      const put = await putImage(blob, s.id, e.kind === "poster" ? "poster" : e.kind);
      let th = null; if (e.kind !== "poster") try { const tb = await makeThumb(null, c); th = tb && await putImage(tb, s.id, "thumb"); } catch (_) {}
      const oldPath = e.it.path, oldThumb = e.it.thumbPath; await save({ url: put.url, path: put.path, ...(e.kind !== "poster" ? { thumb: th ? th.url : null, thumbPath: th ? th.path : null } : {}) });
      e.it = { ...e.it, url: put.url, id: put.url, path: put.path, thumb: th ? th.url : null, thumbPath: th ? th.path : null }; if (oldPath) removeFile(oldPath); if (oldThumb) removeFile(oldThumb);
      toast("Rotated");
    }
  } catch (err) { console.error(err); toast("Couldn't rotate that one. Try again.", 3500); }
  LB.busy = false; drawLB();
}
async function lbRemove(){
  const e = LB.list[LB.i]; const s = S.shows.find(x=>x.id===e.show.id); if (!s) return;
  const before = e.kind === "poster" ? { poster: s.poster || null } : { [e.kind]: JSON.parse(JSON.stringify(items(s, e.kind))) };
  const patch = e.kind === "poster" ? { poster: null } : { [e.kind]: items(s, e.kind).filter(m => m.id !== e.it.id) };
  try {
    await updateDoc(myShow(s.id), e.kind === "poster" && s.linkId && s.poster ? { ...patch, posterCleared: arrayUnion(s.poster.url) } : patch);
    if (e.kind === "poster") await pushPoster(s, null);
    if (draft && draft.id === s.id) Object.assign(draft, patch);
    LB.list.splice(LB.i, 1); LB.confirm = false;
    if (!LB.list.length) closeLightbox(); else { LB.i = Math.min(LB.i, LB.list.length-1); drawLB(); }
    if (S.open) renderSheet();
    const label = e.kind === "poster" ? "Poster" : e.it.type === "video" ? "Video" : e.kind === "merch" ? "Merch photo" : "Photo";
    toastUndo(`${label} removed`, async () => {
      await updateDoc(myShow(s.id), before); if (e.kind === "poster" && before.poster) await pushPoster(s, before.poster);
      if (draft && draft.id === s.id) { readForm(); Object.assign(draft, before); if (S.open) renderSheet(); } toast(`${label} is back`);
    }, async () => { await removeFile(e.it.path); if (e.it.thumbPath) await removeFile(e.it.thumbPath); });
  } catch(err){ handleWriteErr(err); }
}


/* ---------- Ticket wallet ----------
   A screenshot or PDF of your ticket and where you bought it, kept in a private document (users/{uid}/private/tix_<show>)
   that only you can read: your crew can read your shows, but never this. Images are kept sharp (barcodes need it);
   HEIC photos become JPEG. Show day opens the ticket full screen. */
const MAX_TICKET = 10 * 1024 * 1024;
const TIX_FROM = ["Ticketmaster", "Live Nation", "AXS", "DICE", "Eventbrite", "See Tickets", "Etix", "Ticketweb", "Tixr", "SeatGeek", "StubHub", "Vivid Seats", "Venue box office", "From a friend", "Gift"];
const TIXP = new Map();
// A saved copy is a reminder, not a ticket: venues scan the live ticket in the seller's app.
const TIX_NOTE = "This is a saved copy to remind you, not your ticket. Most venues only scan the live ticket in the seller's app or site, so use that at the door.";
const TIX_URL = { "Ticketmaster": "https://www.ticketmaster.com/user/orders", "Live Nation": "https://www.livenation.com", "AXS": "https://www.axs.com", "DICE": "https://dice.fm", "Eventbrite": "https://www.eventbrite.com/mytickets", "See Tickets": "https://www.seetickets.us", "Etix": "https://www.etix.com", "Ticketweb": "https://www.ticketweb.com", "Tixr": "https://www.tixr.com", "SeatGeek": "https://seatgeek.com", "StubHub": "https://www.stubhub.com", "Vivid Seats": "https://www.vividseats.com" };
// "Open AXS for your tickets" when you've noted where you bought them.
function tixVendorBtn(s, cls, short){ const v = tixOf(s.id), f = v && (v.from || "").trim(); if (!f) return ""; const u = TIX_URL[f];
  return u ? `<a class="${cls || "btn"}" href="${u}" target="_blank" rel="noopener">Open ${esc(f)}${short ? "" : " for your tickets"}</a>` : `<span class="ro">Your tickets: ${esc(f)}</span>`; }
const tixRef = id => doc(fdb, "users", ME.uid, "private", "tix_" + id);
function tixOf(id){
  if (TIXP.has(id)) { const v = TIXP.get(id); return v === "loading" ? null : v; }
  TIXP.set(id, "loading");
  (async () => {
    let v = {}; try { const d = await getDoc(tixRef(id)); v = d.exists() ? d.data() : {}; } catch (_) {}
    // Tickets saved on the show itself (Build 132, before they moved here) are moved into the private document.
    const s = S.shows.find(x => x.id === id);
    if (s && Array.isArray(s.tickets) && s.tickets.length) { v = { ...v, tickets: [...(v.tickets || []), ...s.tickets] }; try { await setDoc(tixRef(id), v, { merge: true }); await updateDoc(myShow(id), { tickets: [] }); s.tickets = []; } catch (_) {} }
    TIXP.set(id, v); tixRedraw(id);
  })();
  return null;
}
function tixRedraw(id){ if (S.tab === "showday" && S.showDayId === id) renderShowDay(); else if (S.open === id && draft && !S.editing) renderSheet(); }
async function saveTix(id, patch){
  const cur = tixOf(id) || {}, v = { ...cur, ...patch }; TIXP.set(id, v); tixRedraw(id);
  try { await setDoc(tixRef(id), v); return true; } catch (e) { handleWriteErr(e); return false; }
}
async function addTickets(showId, files){
  if (!files.length) return; const out = [];
  for (const f0 of files.slice(0, 6)) {
    try {
      const pdf = f0.type === "application/pdf" || /\.pdf$/i.test(f0.name || "");
      let f = f0; if (!pdf && isHeic(f0)) f = await heicToJpeg(f0);
      if (!pdf && !/^image\//.test(f.type)) { toast("Use a screenshot or a PDF of the ticket"); continue; }
      if (f.size > MAX_TICKET) { toast("That file is over 10 MB"); continue; }
      toast(`Saving ticket ${out.length + 1}…`, 20000);
      const ext = pdf ? "pdf" : /png/.test(f.type) ? "png" : /webp/.test(f.type) ? "webp" : "jpg";
      const path = `users/${ME.uid}/shows/${showId}/ticket-${rid()}.${ext}`, r = sref(storage, path);
      await uploadBytes(r, f, { contentType: pdf ? "application/pdf" : f.type || "image/jpeg", cacheControl: "private,max-age=31536000" });
      out.push({ url: await getDownloadURL(r), path, type: pdf ? "pdf" : "image", name: String(f0.name || "").slice(0, 80) });
    } catch (e) { console.error(e); toast(e && e.code === "storage/unauthorized" ? "Couldn't save that file type yet. Try a screenshot." : "Couldn't save the ticket. Check your connection."); }
  }
  if (!out.length) return;
  const cur = tixOf(showId) || {};
  if (await saveTix(showId, { tickets: [...(cur.tickets || []), ...out] })) toast(out.length > 1 ? `${out.length} copies saved for reference` : "Saved for reference. At the door, use the seller's app.", 5000);
}
async function removeTicket(showId, i){
  const cur = tixOf(showId) || {}, t = (cur.tickets || [])[i]; if (!t) return;
  if (await saveTix(showId, { tickets: cur.tickets.filter((_, j) => j !== i) })) { removeFile(t.path); toast("Ticket removed"); }
}
function openTicket(showId, i){
  const s = S.shows.find(x => x.id === showId), list = ((tixOf(showId) || {}).tickets) || [], t = list[i || 0]; if (!t) return;
  if (t.type === "pdf") { window.open(t.url, "_blank", "noopener"); return; }
  const root = $("#modalRoot");
  root.innerHTML = `<div class="modal tixview" role="dialog" aria-modal="true" aria-label="Saved ticket copy"><div class="tixbox"><div class="tixtop"><span class="lbl">${esc(headline(s || {}))} · saved copy ${(i || 0) + 1} of ${list.length}</span><button class="btn ghost sm" data-tixclose>Close</button></div>
    <div class="tixwarn">${esc(TIX_NOTE)}</div><img src="${esc(t.url)}" alt="Saved ticket copy" data-zoom>
    ${list.length > 1 ? `<div class="tagrow">${list.map((_, j) => `<button class="chip${j === (i || 0) ? " on" : ""}" data-tixgo="${j}">Ticket ${j + 1}</button>`).join("")}</div>` : ""}</div></div>`;
  root.onclick = e => { const b = e.target.closest("button"); if (!b) return; if (b.hasAttribute("data-tixclose")) { root.innerHTML = ""; root.onclick = null; } else if (b.dataset.tixgo) openTicket(showId, Number(b.dataset.tixgo)); };
}
const hasTickets = s => !!(((tixOf(s.id) || {}).tickets || []).length);
// The private ticket box on a show page and on Show day: where you bought it, plus the ticket files (upcoming shows).
function ticketStrip(s, opts = {}){
  const v = tixOf(s.id); if (!v) return `<div class="ro">Loading…</div>`;
  const list = v.tickets || [], from = v.from || "", known = !from || TIX_FROM.includes(from), up = isUpcoming(s) || s.date === todayISO;
  return `<label class="field tixfrom"><span class="lbl">Bought from</span><select data-tixfrom="${esc(s.id)}" aria-label="Where you bought the tickets"><option value="">Not set</option>${TIX_FROM.map(x => `<option${x === from ? " selected" : ""}>${esc(x)}</option>`).join("")}<option value="__other"${!known ? " selected" : ""}>Somewhere else…</option></select></label>
    ${!known ? `<input class="tixother" data-tixother="${esc(s.id)}" value="${esc(from)}" maxlength="60" placeholder="Where?" aria-label="Where you bought the tickets">` : ""}
    ${up || list.length ? `<div class="tixstrip">${list.map((t, i) => `<span class="tixitem"><button class="chip tixopen" data-tixopen="${esc(s.id)}:${i}">${t.type === "pdf" ? "PDF" : "Copy"} ${i + 1}</button>${opts.edit ? `<button class="tixdel" data-tixdel="${esc(s.id)}:${i}" aria-label="Remove ticket ${i + 1}">×</button>` : ""}</span>`).join("")}
      ${tixVendorBtn(s, opts.page ? "btn red" : "chip blink", opts.page)}${up ? `<label class="btn${list.length ? " sm" : ""}">${list.length ? "+ Another" : opts.page ? "Save a copy" : "Save a copy for reference"}<input class="vh" type="file" data-tixfile="${esc(s.id)}" accept="image/*,.heic,.heif,application/pdf,.pdf" multiple aria-label="Save a ticket screenshot or PDF for reference"></label>` : ""}</div>` : ""}
    ${list.length ? `<div class="tixwarn">${esc(TIX_NOTE)}</div>` : ""}`;
}
document.addEventListener("change", e => { const t = e.target, ds = t.dataset || {};
  if (ds.tixfile) { const files = [...(t.files || [])]; t.value = ""; addTickets(ds.tixfile, files); }
  else if (ds.tixfrom) { if (t.value === "__other") { const cur = tixOf(ds.tixfrom) || {}; TIXP.set(ds.tixfrom, { ...cur, from: cur.from && !TIX_FROM.includes(cur.from) ? cur.from : " " }); tixRedraw(ds.tixfrom); setTimeout(() => { const i = document.querySelector(`[data-tixother="${CSS.escape(ds.tixfrom)}"]`); if (i) { i.value = ""; i.focus(); } }, 50); }
    else saveTix(ds.tixfrom, { from: t.value }).then(ok => ok && toast("Saved")); }
  else if (ds.tixother) saveTix(ds.tixother, { from: t.value.trim().slice(0, 60) }).then(ok => ok && toast("Saved")); });
document.addEventListener("click", e => { const b = e.target.closest && e.target.closest("[data-tixopen],[data-tixdel]"); if (!b || b.closest("#modalRoot")) return;
  const [id, i] = (b.dataset.tixopen || b.dataset.tixdel).split(":"); if (b.dataset.tixopen) openTicket(id, Number(i)); else removeTicket(id, Number(i)); });

/* ---------- Photos to shows: add from the Vault and each photo finds its show by the date it was taken ----------
   The date comes from the photo's EXIF data (JPEG), else the file's date. Photos taken before 5 AM count toward
   the night before. Photos from one show go straight in; several shows get a short list to work through. */
async function photoDate(f){
  try {
    if (/jpe?g/i.test(f.type) || /\.jpe?g$/i.test(f.name || "")) {
      const v = new DataView(await f.slice(0, 256 * 1024).arrayBuffer());
      if (v.getUint16(0) === 0xFFD8) { let o = 2;
        while (o < v.byteLength - 4) { const m = v.getUint16(o), len = v.getUint16(o + 2);
          if (m === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) { const t = o + 10, le = v.getUint16(t) === 0x4949, u16 = p => v.getUint16(p, le), u32 = p => v.getUint32(p, le);
            const findTag = (ifd, want) => { const n = u16(t + ifd); for (let i = 0; i < n; i++) { const e = t + ifd + 2 + i * 12; if (u16(e) === want) return e; } return 0; };
            const ifd0 = u32(t + 4), ex = findTag(ifd0, 0x8769); const sub = ex ? u32(ex + 8) : 0; const dt = sub ? findTag(sub, 0x9003) : findTag(ifd0, 0x0132);
            if (dt) { const off = u32(dt + 8), s = Array.from({ length: 19 }, (_, i) => String.fromCharCode(v.getUint8(t + off + i))).join(""); const mm = /^(\d{4}):(\d{2}):(\d{2}) (\d{2})/.exec(s); if (mm) return { date: `${mm[1]}-${mm[2]}-${mm[3]}`, hour: Number(mm[4]) }; }
            break; }
          if ((m & 0xFF00) !== 0xFF00) break; o += 2 + len; } }
    }
  } catch (_) {}
  if (f.lastModified) { const d = new Date(f.lastModified); return { date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`, hour: d.getHours(), guess: true }; }
  return null;
}
async function photosToShows(files){
  if (!files.length) return;
  toast("Matching photos to your shows…", 4000);
  const groups = new Map(), loose = [];
  for (const f of files) {
    const pd = await photoDate(f); let id = null;
    if (pd) { let day = pd.date; if (pd.hour < 5) { const d = new Date(day + "T12:00:00"); d.setDate(d.getDate() - 1); day = d.toISOString().slice(0, 10); }
      const hit = S.shows.filter(s => s.date === day || (s.endDate && s.date <= day && day <= s.endDate)); if (hit.length === 1) id = hit[0].id; }
    if (id) { const g = groups.get(id) || []; g.push(f); groups.set(id, g); } else loose.push(f);
  }
  PTS.groups = [...groups.entries()]; PTS.loose = loose;
  if (PTS.groups.length === 1 && !loose.length) { ptsAdd(0); return; }
  ptsModal();
}
const PTS = { groups: [], loose: [] };
function ptsModal(){
  const root = $("#modalRoot"); const recent = sorted().filter(s => !isUpcoming(s)).slice(-40).reverse();
  if (!PTS.groups.length && !PTS.loose.length) { root.innerHTML = ""; root.onclick = null; return; }
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Photos to shows"><div class="mbox"><h3>Photos to shows</h3>
    ${PTS.groups.map(([id, fs], i) => { const s = S.shows.find(x => x.id === id); return `<button class="fscopt" data-ptsgo="${i}"><b>${fs.length} photo${fs.length > 1 ? "s" : ""} → ${esc(headline(s))}</b><span class="ro">${esc(fmtDate(s.date))} · ${esc(s.venue || "")}</span></button>`; }).join("")}
    ${PTS.loose.length ? `<div class="ro">${PTS.loose.length} photo${PTS.loose.length > 1 ? "s" : ""} didn't match a show date. Pick the show:</div><div class="bkadd"><select id="ptsSel" aria-label="Show">${recent.map(s => `<option value="${esc(s.id)}">${esc(fmtDate(s.date))} · ${esc(headline(s))}</option>`).join("")}</select><button class="btn" data-ptsloose>Add</button></div>` : ""}
    <div class="mbtns"><button class="btn ghost" data-ptsclose>Done</button></div></div></div>`;
  root.onclick = e => { const b = e.target.closest("button"); if (!b) return;
    if (b.hasAttribute("data-ptsclose")) { root.innerHTML = ""; root.onclick = null; PTS.groups = []; PTS.loose = []; }
    else if (b.dataset.ptsgo !== undefined) ptsAdd(Number(b.dataset.ptsgo));
    else if (b.hasAttribute("data-ptsloose")) { const id = ($("#ptsSel") || {}).value; if (!id) return; PTS.groups.push([id, PTS.loose]); PTS.loose = []; ptsAdd(PTS.groups.length - 1); } };
}
function ptsAdd(i){
  if (holdForm(() => ptsAdd(i))) return;
  const g = PTS.groups[i]; if (!g) return; PTS.groups.splice(i, 1);
  const root = $("#modalRoot"); root.innerHTML = ""; root.onclick = null;
  openSheet(g[0]); setTimeout(() => { if (draft && draft.id === g[0]) handleFiles("photos", g[1]); }, 120);
}
document.addEventListener("change", e => { if (e.target.id !== "ptsFiles") return; const files = [...(e.target.files || [])]; e.target.value = ""; photosToShows(files); });

/* ---------- Pinch to zoom on photos, videos and saved tickets ----------
   The app itself doesn't zoom (viewport meta + touch-action, both set in showOnly), so screens stay put. Media marked data-zoom gets its own
   pinch-zoom: two fingers to zoom (up to 5×), one finger to pan while zoomed, double-tap to jump to 2.5× and back.
   The touch listeners sit on the viewer roots only, never on document: a non-passive touch listener on the whole page
   makes iPhone Safari wait on the app before every scroll, which feels laggy. */
const ZOOM = new WeakMap();
const zoomOf = el => { let z = ZOOM.get(el); if (!z) { z = { s: 1, x: 0, y: 0, base: el.style.transform || "" }; ZOOM.set(el, z); } return z; };
function zoomSet(el, z){
  const r = el.getBoundingClientRect(), w = r.width / z.s, h = r.height / z.s, mx = (z.s - 1) * w / 2, my = (z.s - 1) * h / 2;
  if (z.s <= 1.02) { z.s = 1; z.x = 0; z.y = 0; } else { z.x = Math.max(-mx, Math.min(mx, z.x)); z.y = Math.max(-my, Math.min(my, z.y)); }
  el.style.transform = (z.s > 1 ? `translate(${z.x}px,${z.y}px) scale(${z.s}) ` : "") + z.base;
  el.classList.toggle("zoomed", z.s > 1);
}
let ZG = null, ZTAP = { t: 0, x: 0, y: 0 };
const zMid = t => ({ x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 }), zDist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) || 1;
const ZROOTS = ["#lbRoot", "#modalRoot"].map(q => document.querySelector(q)).filter(Boolean);
const onZoomRoots = (type, fn, opts) => ZROOTS.forEach(r => r.addEventListener(type, fn, opts));
for (const k of ["touchstart", "touchend", "touchcancel"]) onZoomRoots(k, e => { LBTOUCH = e.touches.length > 0; }, { passive: true });
onZoomRoots("touchstart", e => {
  const el = e.target.closest && e.target.closest("[data-zoom]"); if (!el) { ZG = null; return; }
  const z = zoomOf(el), r = el.getBoundingClientRect(), c = { x: r.left + r.width / 2 - z.x, y: r.top + r.height / 2 - z.y };
  if (e.touches.length === 2) { e.preventDefault(); ZG = { el, pinch: true, d0: zDist(e.touches), m0: zMid(e.touches), s0: z.s, x0: z.x, y0: z.y, c }; return; }
  if (e.touches.length === 1) {
    const t = e.touches[0], now = Date.now();
    if (now - ZTAP.t < 300 && Math.hypot(t.clientX - ZTAP.x, t.clientY - ZTAP.y) < 30 && !e.target.closest("video")) { // double-tap
      e.preventDefault(); ZTAP.t = 0;
      if (z.s > 1) z.s = 1; else { const s = 2.5; z.x = (c.x - t.clientX) * (s - 1); z.y = (c.y - t.clientY) * (s - 1); z.s = s; }
      zoomSet(el, z); ZG = null; return; }
    ZTAP = { t: now, x: t.clientX, y: t.clientY };
    ZG = z.s > 1 ? { el, pinch: false, p0: { x: t.clientX, y: t.clientY }, x0: z.x, y0: z.y } : null;
  }
}, { passive: false });
onZoomRoots("touchmove", e => {
  if (!ZG) return; const z = zoomOf(ZG.el);
  if (ZG.pinch && e.touches.length === 2) { e.preventDefault();
    const s = Math.max(1, Math.min(5, ZG.s0 * zDist(e.touches) / ZG.d0)), m = zMid(e.touches);
    // keep the spot that was under your fingers under them
    z.x = m.x - ZG.c.x - s * (ZG.m0.x - ZG.c.x - ZG.x0) / ZG.s0; z.y = m.y - ZG.c.y - s * (ZG.m0.y - ZG.c.y - ZG.y0) / ZG.s0; z.s = s; zoomSet(ZG.el, z); }
  else if (!ZG.pinch && e.touches.length === 1 && z.s > 1) { e.preventDefault(); z.x = ZG.x0 + e.touches[0].clientX - ZG.p0.x; z.y = ZG.y0 + e.touches[0].clientY - ZG.p0.y; zoomSet(ZG.el, z); }
}, { passive: false });
onZoomRoots("touchend", e => { if (ZG && e.touches.length === 0) { zoomSet(ZG.el, zoomOf(ZG.el)); ZG = null; } }, { passive: true });
// iPhone Safari ignores user-scalable=no; its pinch gestures are stopped here (media zoom above uses touch events).
// Not on the signed-out page, which zooms like any website.
const stopPinch = e => { if (document.documentElement.classList.contains("nozoom")) e.preventDefault(); };
document.addEventListener("gesturestart", stopPinch);
document.addEventListener("gesturechange", stopPinch);
