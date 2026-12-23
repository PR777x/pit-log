// Band logos that are openly licensed. Two places are checked, both on Wikimedia Commons, which only hosts files that
// are public domain or under a free license:
//   1. the logo linked from the band's Wikidata entry (P154), 2. a Commons file named "<Band> logo".
// Every logo keeps its credit, license and page, so the app can show them. Nothing is taken from fan sites or image
// search. Files whose license isn't one of the free ones below are skipped.
const zlib = require("zlib");
const UA = "PitLog/1.0 (https://thepitlog.com; support@thepitlog.com)";
const API = "https://commons.wikimedia.org/w/api.php";
const norm = b => String(b || "").toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, "");
const FREE = /^(public domain|pd\b|pd-|cc0|cc[ -]by([ -]sa)?([ -]|$)|attribution|no restrictions|copyrighted free use)/i;
const isFree = l => FREE.test(String(l || "").trim()) && !/\b(nc|nd)\b/i.test(l);
const strip = h => String(h || "").replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim();
async function getJSON(url, fetchImpl){ const r = await fetchImpl(url, { headers: { "User-Agent": UA, Accept: "application/json" } }); if (!r.ok) { const e = new Error("commons " + r.status); e.status = r.status; throw e; } return r.json(); }

// The logo file named on a Wikidata entry: the preferred one, else the newest that hasn't been retired (end date).
function logoFile(entity){
  const c = ((entity && entity.claims) || {}).P154 || [], val = x => x.mainsnak && x.mainsnak.datavalue && x.mainsnak.datavalue.value;
  const live = c.filter(x => x.rank !== "deprecated" && !(x.qualifiers && x.qualifiers.P582) && val(x)); const best = live.find(x => x.rank === "preferred") || live[live.length - 1]; return best ? String(val(best)) : "";
}
// Commons details for up to 50 files: a 500px copy, license, credit and page. Only free files come back.
async function fileInfo(files, fetchImpl = fetch){
  const out = new Map(); for (let i = 0; i < files.length; i += 40) {
    const j = await getJSON(`${API}?action=query&format=json&origin=*&prop=imageinfo&iiprop=url%7Csize%7Cmime%7Cextmetadata&iiurlwidth=500&titles=${encodeURIComponent(files.slice(i, i + 40).map(f => "File:" + f).join("|"))}`, fetchImpl);
    const back = new Map(((j.query || {}).normalized || []).map(n => [n.to, n.from]));
    for (const p of Object.values((j.query || {}).pages || {})) { const ii = (p.imageinfo || [])[0]; if (!ii || !/^image\//.test(ii.mime || "")) continue; const m = ii.extmetadata || {}, v = k => strip((m[k] || {}).value);
      const license = v("LicenseShortName"); if (!isFree(license)) continue;
      out.set((back.get(p.title) || p.title).replace(/^File:/, ""), { url: String(ii.thumburl || ii.url || "").replace(/\?.*$/, ""), w: ii.thumbwidth || ii.width || 0, h: ii.thumbheight || ii.height || 0, license: license.slice(0, 60), licenseUrl: /^https?:/.test((m.LicenseUrl || {}).value || "") ? m.LicenseUrl.value : "",
        credit: v("Artist").slice(0, 120), page: ii.descriptionurl || "", src: "commons", about: [p.title, v("ImageDescription"), v("Categories")].join(" ") }); } }
  return out;
}
// "Imminence band logo (white).svg" → "imminence": what's left of a file name once the usual logo words are gone.
const EXTRA = /\b(logo|logotype|wordmark|band|group|official|musical|music|metal|rock|black|white|red|gold|new|old|current|transparent|text|name|vector|png|svg|bandlogo|19\d\d|20\d\d)\b/gi;
const fileBand = f => norm(String(f).replace(/\.[a-z]+$/i, "").replace(/[_()\-–,]+/g, " ").replace(EXTRA, " "));
const MUSIC = /\b(band|bands|metal|metalcore|deathcore|hardcore|rock|punk|music|musical|musicians?|heavy metal|tour|album)\b/i;
async function searchLogo(name, fetchImpl = fetch){
  if (norm(name).length < 3) return null;
  const j = await getJSON(`${API}?action=query&format=json&origin=*&list=search&srnamespace=6&srlimit=20&srsearch=${encodeURIComponent(`intitle:"${String(name).replace(/"/g, "")}" intitle:logo`)}`, fetchImpl);
  const want = new Set([norm(name), norm(String(name).replace(EXTRA, " "))].filter(x => x.length > 2)), hits = ((j.query || {}).search || []).map(s => s.title.replace(/^File:/, "")).filter(f => want.has(fileBand(f))).slice(0, 8);
  if (!hits.length) return null; const info = await fileInfo(hits, fetchImpl);
  // The name alone isn't enough (plenty of companies share a band's name): the file has to say it's about a band.
  return hits.map(f => info.get(f)).find(x => x && MUSIC.test(x.about.replace(/^File:\S*/, ""))) || null;
}
/* Most metal logos are one color on a see-through background, so a black one would vanish on Pit Log's dark tiles.
   Reads the PNG and says what to put behind it: "bone" (dark logo), "void" (light logo), or "" (it has its own background). */
function pngTone(buf){
  try {
    if (buf.readUInt32BE(0) !== 0x89504e47) return ""; let p = 8, w = 0, h = 0, bit = 0, type = 0, lace = 0, pal = null, trns = null; const idat = [];
    while (p < buf.length) { const n = buf.readUInt32BE(p), t = buf.toString("latin1", p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + n); if (t === "IHDR") { w = d.readUInt32BE(0); h = d.readUInt32BE(4); bit = d[8]; type = d[9]; lace = d[12]; } else if (t === "PLTE") pal = d; else if (t === "tRNS") trns = d; else if (t === "IDAT") idat.push(d); else if (t === "IEND") break; p += 12 + n; }
    if (lace || w * h > 4e6 || ![1, 2, 4, 8].includes(bit) || (bit < 8 && type !== 3 && type !== 0)) return ""; const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type]; if (!ch) return "";
    const raw = zlib.inflateSync(Buffer.concat(idat)), bpp = Math.max(1, ch * bit >> 3), row = Math.ceil(w * ch * bit / 8); let prev = Buffer.alloc(row), q = 0, seen = 0, all = 0, sum = 0;
    for (let y = 0; y < h; y++) { const f = raw[q++], cur = Buffer.from(raw.subarray(q, q + row)); q += row;
      for (let i = 0; i < row; i++) { const a = i >= bpp ? cur[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0; let x = 0; if (f === 1) x = a; else if (f === 2) x = b; else if (f === 3) x = (a + b) >> 1; else if (f === 4) { const s = a + b - c, pa = Math.abs(s - a), pb = Math.abs(s - b), pc = Math.abs(s - c); x = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; } cur[i] = (cur[i] + x) & 255; }
      for (let x = 0; x < w; x += 2) { let r, g, b, al = 255; const at = bit === 8 ? cur[x * ch] : (cur[x * bit >> 3] >> (8 - bit - (x * bit & 7))) & ((1 << bit) - 1);
        if (type === 3) { r = pal[at * 3]; g = pal[at * 3 + 1]; b = pal[at * 3 + 2]; if (trns && at < trns.length) al = trns[at]; } else if (type === 0) { r = g = b = bit === 8 ? at : at * 255 / ((1 << bit) - 1); if (trns && at === trns.readUInt16BE(0)) al = 0; } else if (type === 4) { r = g = b = at; al = cur[x * 2 + 1]; } else { const o = x * ch; r = cur[o]; g = cur[o + 1]; b = cur[o + 2]; if (ch === 4) al = cur[o + 3]; }
        all++; const k = al / 255; seen += k; sum += k * (0.2126 * r + 0.7152 * g + 0.0722 * b); } prev = cur; }
    if (!seen || seen / all > .93) return ""; return sum / seen < 95 ? "bone" : "void";
  } catch (_) { return ""; }
}
async function withTone(logo, fetchImpl = fetch){
  if (!logo) return null; const { about, ...x } = logo; if (!/\.png$/i.test(x.url)) return { ...x, tone: "" };
  try { const r = await fetchImpl(x.url, { headers: { "User-Agent": UA } }); return { ...x, tone: r.ok ? pngTone(Buffer.from(await r.arrayBuffer())) : "" }; } catch (_) { return { ...x, tone: "" }; }
}
// The whole search for one band. file = the logo on its Wikidata entry, when we already have it.
async function findLogo(name, file, fetchImpl = fetch){
  if (file) { const hit = (await fileInfo([file], fetchImpl)).get(file); if (hit) return withTone(hit, fetchImpl); }
  return withTone(await searchLogo(name, fetchImpl), fetchImpl);
}
module.exports = { findLogo, fileInfo, searchLogo, logoFile, pngTone, withTone, fileBand, isFree };
