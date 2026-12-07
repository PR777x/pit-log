// Private show lookup (run by hand from the "Show lookup" workflow).
// The repo is public, so the request and the answer are both sealed: the request to a key derived from a repo
// secret, the answer to the requester's own public key. The log shows only sealed text and counts.
// mode=pubkey prints the public key to seal requests to. mode=run reads a sealed JSON list of
// { i, date, q: [names], up } and returns, per entry, matching setlist.fm nights (with the full bill at that venue)
// or upcoming catalog rows; if no name matches, the night's setlists in PA/NJ/NY/DE so it can be matched by hand.
const crypto = require("crypto");
const PK8 = Buffer.from("302e020100300506032b656e04220420", "hex"), SPKI = Buffer.from("302a300506032b656e032100", "hex");
const privFromSeed = seed => crypto.createPrivateKey({ key: Buffer.concat([PK8, crypto.createHash("sha256").update(seed + "|pitlog-lookup").digest()]), format: "der", type: "pkcs8" });
const rawPub = k => Buffer.from((k.type === "public" ? k : crypto.createPublicKey(k)).export({ format: "der", type: "spki" })).subarray(12).toString("base64");
const pubFromRaw = b64 => crypto.createPublicKey({ key: Buffer.concat([SPKI, Buffer.from(b64, "base64")]), format: "der", type: "spki" });
function seal(pubB64, text){
  const e = crypto.generateKeyPairSync("x25519"), key = crypto.createHash("sha256").update(crypto.diffieHellman({ privateKey: e.privateKey, publicKey: pubFromRaw(pubB64) })).digest();
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", key, iv), ct = Buffer.concat([c.update(require("zlib").gzipSync(text)), c.final()]);
  return Buffer.from(JSON.stringify({ e: rawPub(e.publicKey), iv: iv.toString("base64"), t: c.getAuthTag().toString("base64"), ct: ct.toString("base64") })).toString("base64");
}
function open(priv, b64){
  const o = JSON.parse(Buffer.from(b64, "base64").toString()), key = crypto.createHash("sha256").update(crypto.diffieHellman({ privateKey: priv, publicKey: pubFromRaw(o.e) })).digest();
  const d = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(o.iv, "base64")); d.setAuthTag(Buffer.from(o.t, "base64"));
  return require("zlib").gunzipSync(Buffer.concat([d.update(Buffer.from(o.ct, "base64")), d.final()])).toString();
}
module.exports = { seal, open, privFromSeed, rawPub };
if (require.main !== module) return;

const SL = process.env.SL_KEY, priv = privFromSeed(SL);
if (process.env.MODE === "pubkey") { console.log("PUBKEY " + rawPub(priv)); return; }
const STATES = new Set(["PA", "NJ", "NY", "DE"]);
let last = 0, calls = 0;
async function sl(path){
  for (let a = 0; a < 4; a++) {
    const w = last + 650 - Date.now(); if (w > 0) await new Promise(r => setTimeout(r, w)); last = Date.now(); calls++;
    const r = await fetch("https://api.setlist.fm/rest/1.0" + path, { headers: { "x-api-key": SL, Accept: "application/json", "Accept-Language": "en" } });
    if (r.status === 404) return { setlist: [] };
    if (r.status === 429) { await new Promise(res => setTimeout(res, 1500 * (a + 1))); continue; }
    if (!r.ok) throw new Error("setlist.fm " + r.status);
    return r.json();
  }
  return { setlist: [] };
}
const dmy = iso => iso.slice(8, 10) + "-" + iso.slice(5, 7) + "-" + iso.slice(0, 4);
const row = x => ({ a: x.artist && x.artist.name, v: x.venue && x.venue.name, vid: x.venue && x.venue.id, c: x.venue && x.venue.city && x.venue.city.name, s: x.venue && x.venue.city && x.venue.city.stateCode,
  t: x.tour && x.tour.name, n: ((x.sets && x.sets.set) || []).reduce((k, s) => k + (s.song || []).length, 0) });
(async () => {
  const req = JSON.parse(open(priv, process.env.PAYLOAD)), out = [];
  let db = null;
  if (req.list.some(e => e.up)) { const admin = require("firebase-admin"); admin.initializeApp(); db = require("firebase-admin/firestore").getFirestore("pit-log"); }
  for (const e of req.list) {
    const res = { i: e.i, date: e.date, hits: [], bill: {}, sweep: [] };
    try {
      if (e.up) {
        const s = await db.collection("catalog").where("date", "==", e.date).get();
        res.hits = s.docs.map(d => d.data()).map(x => ({ l: x.lineup, v: x.venue, c: x.city, t: x.tour || "" }));
      } else {
        for (const name of e.q) {
          const j = await sl(`/search/setlists?artistName=${encodeURIComponent(name)}&date=${dmy(e.date)}`);
          for (const x of (j.setlist || []).map(row)) if (!res.hits.some(h => h.a === x.a && h.vid === x.vid)) res.hits.push(x);
        }
        for (const vid of [...new Set(res.hits.map(h => h.vid))].slice(0, 3)) {
          const j = await sl(`/search/setlists?venueId=${vid}&date=${dmy(e.date)}`); res.bill[vid] = (j.setlist || []).map(row).map(x => x.a + (x.n ? ` (${x.n})` : ""));
        }
        if (!res.hits.length && e.sweep !== false) for (const st of STATES) for (let p = 1; p <= (st === "NY" ? 6 : 4); p++) {
          const j = await sl(`/search/setlists?date=${dmy(e.date)}&stateCode=${st}&p=${p}`), list = (j.setlist || []).map(row);
          for (const x of list) res.sweep.push(`${x.a} @ ${x.v}, ${x.c} ${x.s}`);
          if (list.length < 20) break;
        }
      }
    } catch (err) { res.err = err.message; }
    out.push(res);
  }
  const sealed = seal(req.reply, JSON.stringify(out));
  console.log(`entries=${out.length} calls=${calls}`);
  console.log("BEGIN"); for (let i = 0; i < sealed.length; i += 8000) console.log("L " + sealed.slice(i, i + 8000)); console.log("END");
})().catch(e => { console.error("lookup failed:", e.message); process.exit(1); });
