/* Band pictures the site owner controls: a logo (the icon on lists) and a background (the photo behind a band's page).
   What a band shows, for each of the two: your upload → what we found on our own (bandInfo) → nothing. "Take down"
   hides both kinds of picture for good, deletes the upload and keeps a note of when and why.
     bandArt/{key}     your uploads with where they came from, who said yes, and the takedown log (server only)
     bandArtPublic/all what the app needs, for every band with a change, in one read
     bandArtPublic/rev goes up with each change, so phones know to check again */
const crypto = require("crypto");
const A = require("./artists");
const KINDS = ["logo", "bg"], FROM = { permission: "Used with permission", presskit: "From the band's press kit", open: "Openly licensed", own: "Pit Log's own photo", other: "" };
const keyOf = b => A.norm(b).slice(0, 80);
module.exports = ({ db, FieldValue, bucket, bucketName, logger }) => {
  let cache = { at: 0, map: {} };
  const publicMap = async fresh => { if (!fresh && Date.now() - cache.at < 20e3) return cache.map; const d = await db.doc("bandArtPublic/all").get().catch(() => null); cache = { at: Date.now(), map: (d && d.exists && d.data().bands) || {} }; return cache.map; };
  const rev = async () => { try { const d = await db.doc("bandArtPublic/rev").get(); return (d.exists && d.data().rev) || 0; } catch (_) { return 0; } };
  // What to show for a band, from the automatic lookup and your changes. Never includes your private notes.
  function show(info, a){
    a = a || {}; info = info || {}; const auto = info.logo && info.logo.url ? { url: info.logo.url, tone: info.logo.tone || "", credit: [info.logo.credit, info.logo.license].filter(Boolean).join(", "), page: info.logo.page || "", src: "commons" } : null;
    const logo = a.hideLogo ? null : a.logo || auto, bg = a.hideBg ? null : a.bg || null, out = { ...info, logo };
    if (a.hideBg) Object.assign(out, { image: "", imageSmall: "", imageCredit: "" }); else if (bg) Object.assign(out, { image: bg.url, imageSmall: "", imageCredit: bg.credit || "Pit Log" });
    return out;
  }
  // Your upload lands in your own folder first (that's all the storage rules allow); this moves it to the bands folder.
  async function keep(uid, path, key, kind){
    if (!new RegExp(`^users/${uid}/bandart-[a-z0-9]+\\.(jpg|png|webp)$`).test(path)) throw new Error("that upload didn't come through. Try again.");
    const src = bucket().file(path), [ok] = await src.exists(); if (!ok) throw new Error("that upload didn't come through. Try again.");
    const token = crypto.randomUUID(), ext = path.split(".").pop(), to = `bands/${key}/${kind}-${Date.now().toString(36)}.${ext}`, dest = bucket().file(to); await src.copy(dest);
    await dest.setMetadata({ contentType: ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg", cacheControl: "public,max-age=31536000", metadata: { firebaseStorageDownloadTokens: token } });
    await src.delete().catch(() => {}); return { path: to, url: `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodeURIComponent(to)}?alt=media&token=${token}` };
  }
  const drop = p => p && /^bands\//.test(p) ? bucket().file(p).delete().catch(e => logger.warn("band art delete", e.message)) : null;
  async function save(key, name, doc){
    await db.doc(`bandArt/${key}`).set({ ...doc, name, at: Date.now() });
    const pub = {}; for (const k of KINDS) if (doc[k]) pub[k] = { url: doc[k].url, credit: doc[k].credit || "", ...(k === "logo" ? { tone: "", src: "upload" } : {}) }; if (doc.hideLogo) pub.hideLogo = true; if (doc.hideBg) pub.hideBg = true;
    const all = { ...(await publicMap(true)) }; if (Object.keys(pub).length) all[key] = pub; else delete all[key];
    await db.doc("bandArtPublic/all").set({ bands: all }); await db.doc("bandArtPublic/rev").set({ rev: Date.now() }); cache = { at: 0, map: {} };
  }
  async function change(uid, b){
    const name = String(b.band || "").trim().slice(0, 80), key = keyOf(name), kind = String(b.kind || ""), op = String(b.op || ""); if (key.length < 1) return { error: "which band?" };
    const cur = await db.doc(`bandArt/${key}`).get(), doc = cur.exists ? cur.data() : {}, hide = kind === "logo" ? "hideLogo" : "hideBg", log = doc.log || [];
    if (op === "find") { const info = await A.bandInfo(name); await db.doc(`bandInfo/b3_${key}`).set({ at: Date.now(), info }); await db.doc("bandArtPublic/rev").set({ rev: Date.now() }); return { ok: true, band: await one(key, name) }; }
    if (!KINDS.includes(kind)) return { error: "logo or background?" };
    if (op === "set") { if (!(b.from in FROM)) return { error: "Say where the picture came from first." };
      const file = await keep(uid, String(b.path || ""), key, kind), credit = String(b.credit || "").trim().slice(0, 120), old = doc[kind];
      doc[kind] = { ...file, from: b.from, credit: [credit, FROM[b.from]].filter(Boolean).join(". "), note: String(b.note || "").trim().slice(0, 500), at: Date.now() }; delete doc[hide]; await save(key, name, doc); if (old) await drop(old.path); }
    else if (op === "auto") { const old = doc[kind]; delete doc[kind]; delete doc[hide]; await save(key, name, doc); if (old) await drop(old.path); }
    else if (op === "takedown") { const old = doc[kind]; delete doc[kind]; doc[hide] = true; doc.log = [{ kind, at: Date.now(), why: String(b.why || "").trim().slice(0, 300), was: old ? "upload" : "found" }, ...log].slice(0, 30); await save(key, name, doc); if (old) await drop(old.path); }
    else return { error: "unknown change" };
    return { ok: true, band: await one(key, name) };
  }
  const row = (key, name, info, a) => { const s = show(info, a), up = (a || {}); return { key, name, logo: s.logo ? { url: s.logo.url, tone: s.logo.tone || "", src: up.logo ? "upload" : "commons", credit: s.logo.credit || "", page: s.logo.page || "" } : null, bg: s.image ? { url: s.imageSmall || s.image, src: up.bg ? "upload" : "found", credit: s.imageCredit || (/wikimedia|wikipedia/.test(s.image) ? "Wikimedia Commons" : "") } : null,
    looked: !!info, site: ((info || {}).links || {}).site || "", ig: ((info || {}).links || {}).instagram || "", hideLogo: !!up.hideLogo, hideBg: !!up.hideBg, ...(up.logo ? { logoFrom: up.logo.from, logoNote: up.logo.note } : {}), ...(up.bg ? { bgFrom: up.bg.from, bgNote: up.bg.note } : {}), log: up.log || [] }; };
  async function one(key, name){ const [i, a] = await Promise.all([db.doc(`bandInfo/b3_${key}`).get(), db.doc(`bandArt/${key}`).get()]); return row(key, name, i.exists ? i.data().info : null, a.exists ? a.data() : null); }
  // Every band in anyone's log, most-logged first, with what it shows now. names: key → { name, shows, people:Set }.
  async function list(names){
    const [infos, arts] = await Promise.all([db.collection("bandInfo").get(), db.collection("bandArt").get()]), I = new Map(infos.docs.filter(d => d.id.startsWith("b3_")).map(d => [d.id.slice(3), d.data().info])), Z = new Map(arts.docs.map(d => [d.id, d.data()]));
    for (const [k, a] of Z) if (!names.has(k)) names.set(k, { name: a.name || k, shows: 0, people: new Set() });
    return [...names].map(([k, n]) => ({ ...row(k, n.name, I.get(k), Z.get(k)), shows: n.shows, people: n.people.size })).sort((a, b) => b.people - a.people || b.shows - a.shows || a.name.localeCompare(b.name));
  }
  return { show, publicMap, rev, change, list, keyOf };
};
