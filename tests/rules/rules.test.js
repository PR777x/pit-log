// Who can read and write what, checked against firestore.rules in the Firestore emulator. Runs before every rules deploy.
const { initializeTestEnvironment, assertFails, assertSucceeds } = require("@firebase/rules-unit-testing");
const { doc, getDoc, setDoc, updateDoc, deleteDoc, collection, getDocs, query, where, addDoc, serverTimestamp, writeBatch, runTransaction, arrayUnion } = require("firebase/firestore");
const fs = require("fs"), path = require("path");
const rules = fs.readFileSync(path.join(__dirname, "../../firestore.rules"), "utf8");
const { NOW, LATER } = require("./later.js"), OPEN = rules.includes(NOW); // the crew can still read each other's account record
let n = 0; const bad = [];
const yes = async (label, p) => { n++; try { await assertSucceeds(p); } catch (e) { bad.push("should be allowed: " + label + " (" + (e.code || e.message) + ")"); } };
const no = async (label, p) => { n++; try { await assertFails(p); } catch (e) { bad.push("should be refused: " + label); } };

(async () => {
  const start = r => initializeTestEnvironment({ projectId: "demo-pitlog", firestore: { rules: r, host: "127.0.0.1", port: 8080 } });
  let env = await start(rules), guest = env.unauthenticatedContext().firestore(); const as = uid => env.authenticatedContext(uid, { email_verified: true }).firestore();
  /* Not live yet: the step that closes the account record to the crew (tools/later/close-account-record.md). Checked here against a
     patched copy of the rules, so it's known to work before anyone switches it on. Once it's live, the copy is the same as the rules. */
  const later = async (cardChecks, seed) => { const closed = rules.replace(NOW, LATER); if (!closed.includes(LATER) || closed.includes(NOW)) bad.push("should be possible: the later step fits today's rules");
    env = await start(closed); guest = env.unauthenticatedContext().firestore(); await env.clearFirestore(); await seed(); const L = "later: ";
    await yes(L + "owner reads their record", getDoc(doc(as("ann"), "users/ann"))); for (const who of ["bob", "fay", "pip", "sam", "zed"]) await no(L + who + " reads the account record", getDoc(doc(as(who), "users/ann"))); await no(L + "signed-out visitor reads the account record", getDoc(doc(guest, "users/ann"))); await no(L + "crew searches the records", getDocs(query(collection(as("bob"), "users"), where("handle", "==", "ann"))));
    await cardChecks(L); await yes(L + "owner saves their profile", updateDoc(doc(as("ann"), "users/ann"), { bio: "hi" })); await no(L + "crew writes the record", updateDoc(doc(as("bob"), "users/ann"), { bio: "hi" }));
    // What leans on the record inside the rules still works: ratings settings, public copies, family links
    await yes(L + "crew reads the top 5", getDoc(doc(as("bob"), "users/ann/lists/top5"))); await yes(L + "owner publishes a show", setDoc(doc(as("ann"), "publicShows/ann_s2"), { ownerUid: "ann" })); await yes(L + "crew reads crew copies", getDocs(collection(as("bob"), "users/ann/crewShows"))); await yes(L + "family links a show", updateDoc(doc(as("fay"), "users/ann/shows/s1"), { linkId: "L9" }));
    await seed(async put => { await put("users/ann", { name: "ann", handle: "ann", settings: { ratings: "family" } }); }); await no(L + "crew reads a family only top 5", getDoc(doc(as("bob"), "users/ann/lists/top5"))); await yes(L + "family reads it", getDoc(doc(as("fay"), "users/ann/lists/top5")));
    await env.cleanup(); };
  // ann: the owner. bob: her crew. fay: her Crew Family. sam: a stranger. pip: asked to join her crew, not accepted. zed: blocked by ann.
  const seed = extra => env.withSecurityRulesDisabled(async c => { const d = c.firestore(), put = (p, v) => setDoc(doc(d, p), v);
    for (const u of ["ann", "bob", "fay", "sam", "pip", "zed"]) await put("users/" + u, { name: u, handle: u, settings: {} });
    await put("friendRequests/bob_ann", { from: "bob", to: "ann", status: "accepted" });
    await put("friendRequests/ann_fay", { from: "ann", to: "fay", status: "accepted", family: "active", familyBy: "ann" });
    await put("friendRequests/pip_ann", { from: "pip", to: "ann", status: "pending", family: "active" }); // the old hole: family on a request nobody accepted
    await put("users/ann/blocks/zed", { at: 1 }); await put("profiles/ann", { handle: "ann" });
    await put("users/ann/shows/s1", { date: "2026-01-01", lineup: ["A"], addedBy: "ann" });
    await put("users/ann/crewShows/s1", { date: "2026-01-01" }); await put("users/ann/famShows/s1", { date: "2026-01-01" });
    await put("users/ann/meta/crewIndex", { v: 3, s: {} }); await put("users/ann/meta/showIndex", { v: 2, s: {} }); await put("users/ann/meta/crewWear", { pins: ["s1"], patches: [] }); await put("users/ann/meta/famWear", { pins: ["s1"], patches: [] }); await put("users/ann/meta/crewCard", { name: "ann", settings: {} }); await put("users/ann/private/wear", { pins: ["s1"], patches: [], at: 1 }); await put("users/ann/crewTags/bob", { ids: { s1: 1 } });
    await put("users/ann/lists/top5", { y: {} }); await put("users/ann/private/tix_s1", { from: "x" }); await put("showComments/ann__s1/c/c1", { uid: "bob", text: "hi" });
    if (extra) await extra(put);
  });
  await seed();
  const S = "users/ann/shows/s1", copy = { date: "2026-02-02", lineup: ["B"], addedBy: "pip" };

  // Shows and their copies
  await yes("owner reads own show", getDoc(doc(as("ann"), S)));
  await no("stranger reads a show", getDoc(doc(as("sam"), S))); await no("signed-out visitor reads a show", getDoc(doc(guest, S)));
  await no("pending request reads a show", getDoc(doc(as("pip"), S)));
  for (const [who, ok] of [["bob", 1], ["fay", 1], ["sam", 0], ["pip", 0], ["zed", 0]]) await (ok ? yes : no)(`${who} reads crew copies`, getDocs(collection(as(who), "users/ann/crewShows")));
  for (const [who, ok] of [["fay", 1], ["bob", 0], ["pip", 0], ["sam", 0]]) await (ok ? yes : no)(`${who} reads family copies`, getDocs(collection(as(who), "users/ann/famShows")));
  await yes("crew reads the crew index", getDoc(doc(as("bob"), "users/ann/meta/crewIndex"))); await no("stranger reads the crew index", getDoc(doc(as("sam"), "users/ann/meta/crewIndex")));
  for (const p of ["crewShows/s1", "famShows/s1", "crewTags/bob", "meta/crewIndex"]) await no("owner writes " + p, setDoc(doc(as("ann"), "users/ann/" + p), { x: 1 }));
  await yes("tagged person reads their own tag list", getDoc(doc(as("bob"), "users/ann/crewTags/bob"))); await no("someone else reads it", getDoc(doc(as("fay"), "users/ann/crewTags/bob")));
  // The crew's card: crew and Crew Family only, nobody writes it
  const cardChecks = async label => { for (const [who, ok] of [["ann", 1], ["bob", 1], ["fay", 1], ["pip", 0], ["sam", 0], ["zed", 0]]) await (ok ? yes : no)(`${label}${who} reads the crew's card`, getDoc(doc(as(who), "users/ann/meta/crewCard")));
    await no(label + "signed-out visitor reads the crew's card", getDoc(doc(guest, "users/ann/meta/crewCard"))); for (const who of ["ann", "bob", "fay", "sam"]) { await no(`${label}${who} writes the crew's card`, setDoc(doc(as(who), "users/ann/meta/crewCard"), { name: "x" })); await no(`${label}${who} deletes the crew's card`, deleteDoc(doc(as(who), "users/ann/meta/crewCard"))); } };
  await cardChecks(""); for (const [who, ok] of [["ann", 1], ["bob", OPEN], ["fay", OPEN], ["pip", 0], ["sam", 0], ["zed", 0]]) await (ok ? yes : no)(`${who} reads the account record`, getDoc(doc(as(who), "users/ann")));
  // Pinned shows and worn patches: the crew's copy for the crew, the family's for Crew Family, the owner's own picks for nobody else
  for (const [who, crew, fam] of [["ann", 1, 1], ["bob", 1, 0], ["fay", 1, 1], ["pip", 0, 0], ["sam", 0, 0], ["zed", 0, 0]]) { await (crew ? yes : no)(`${who} reads crewWear`, getDoc(doc(as(who), "users/ann/meta/crewWear"))); await (fam ? yes : no)(`${who} reads famWear`, getDoc(doc(as(who), "users/ann/meta/famWear"))); }
  for (const who of ["bob", "fay", "pip", "sam"]) { await no(`${who} reads the owner's picks`, getDoc(doc(as(who), "users/ann/private/wear"))); await no(`${who} writes the owner's picks`, setDoc(doc(as(who), "users/ann/private/wear"), { pins: [] })); await no(`${who} lists meta`, getDocs(collection(as(who), "users/ann/meta"))); }
  await no("signed-out visitor reads crewWear", getDoc(doc(guest, "users/ann/meta/crewWear"))); await yes("owner picks", setDoc(doc(as("ann"), "users/ann/private/wear"), { pins: ["s1"], patches: [{ id: "shows", t: 1 }], at: 2 })); await yes("owner reads their picks", getDoc(doc(as("ann"), "users/ann/private/wear")));
  for (const who of ["ann", "bob", "fay"]) for (const id of ["crewWear", "famWear"]) { await no(`${who} writes ${id}`, setDoc(doc(as(who), "users/ann/meta/" + id), { pins: [] })); await no(`${who} deletes ${id}`, deleteDoc(doc(as(who), "users/ann/meta/" + id))); }
  // Crew Family writes
  await yes("family adds a show", setDoc(doc(as("fay"), "users/ann/shows/f1"), { ...copy, addedBy: "fay" }));
  await no("crew adds a show", setDoc(doc(as("bob"), "users/ann/shows/b1"), { ...copy, addedBy: "bob" }));
  await no("unaccepted 'family' request adds a show", setDoc(doc(as("pip"), "users/ann/shows/p1"), copy));
  await no("unaccepted 'family' request edits a show", updateDoc(doc(as("pip"), S), { venue: "X" }));
  await yes("family edits a shared field", updateDoc(doc(as("fay"), S), { venue: "X" })); await no("family edits a rating", updateDoc(doc(as("fay"), S), { rating: 1 })); await no("family deletes a show", deleteDoc(doc(as("fay"), S)));
  // The app shares a show in one go with marking its own (one copy, however many phones are open). A copy that's already there isn't written over.
  const share = (who, to, id) => { const d = as(who); return runTransaction(d, async t => { await t.get(doc(d, `users/${who}/shows/own`)); t.set(doc(d, `users/${to}/shows/${id}`), { ...copy, linkId: id, addedBy: who, addedAt: Date.now() }); t.update(doc(d, `users/${who}/shows/own`), { linkId: id, familySynced: arrayUnion(to) }); }); };
  await seed(async put => { for (const u of ["ann", "bob", "fay"]) await put(`users/${u}/shows/own`, { date: "2020-02-02", lineup: ["B"] }); });
  await yes("family shares a show in one go", share("fay", "ann", "L77")); await no("crew shares a show", share("bob", "ann", "L78")); await no("family writes over a copy that's there", share("fay", "ann", "L77"));
  await yes("family writes the same link id again", updateDoc(doc(as("fay"), "users/ann/shows/L77"), { linkId: "L77" })); await no("family writes a link id to a copy that's gone", updateDoc(doc(as("fay"), "users/ann/shows/Lgone"), { linkId: "Lgone" }));
  for (const who of ["ann", "fay", "sam"]) await no(`${who} reads the list of links that ended`, getDoc(doc(as(who), "familyEnds/ann_fay")));
  // What leaving Crew Family took out is kept for 30 days, for nobody but the server
  await seed(put => put("users/ann/familyLeft/L1", { at: 1, from: "fay", show: copy }));
  for (const who of ["ann", "bob", "fay", "sam"]) { await no(`${who} reads what leaving took out`, getDoc(doc(as(who), "users/ann/familyLeft/L1"))); await no(`${who} writes there`, setDoc(doc(as(who), "users/ann/familyLeft/L2"), { at: 1 })); }
  await yes("either one leaves", updateDoc(doc(as("fay"), "friendRequests/ann_fay"), { family: "off", familyAt: 2 })); await no("a show shared after leaving", share("fay", "ann", "L79")); await no("an edit synced after leaving", updateDoc(doc(as("fay"), S), { venue: "Y" }));
  await seed(put => put("friendRequests/ann_fay", { from: "ann", to: "fay", status: "accepted", family: "active", familyBy: "ann" }));
  // Requests
  const req = (from, to, more) => ({ from, to, status: "pending", createdAt: 1, fromName: "", fromHandle: from, fromPhoto: "", toName: "", toHandle: to, toPhoto: "", ...more });
  await yes("sending a request", setDoc(doc(as("sam"), "friendRequests/sam_ann"), req("sam", "ann")));
  await no("request that claims family", setDoc(doc(as("sam"), "friendRequests/sam_bob"), req("sam", "bob", { family: "active" })));
  await no("request already accepted", setDoc(doc(as("sam"), "friendRequests/sam_fay"), req("sam", "fay", { status: "accepted" })));
  await no("blocked person sends a request", setDoc(doc(as("zed"), "friendRequests/zed_ann"), req("zed", "ann")));
  await no("sender accepts their own request", updateDoc(doc(as("sam"), "friendRequests/sam_ann"), { status: "accepted" }));
  await yes("the other person accepts", updateDoc(doc(as("ann"), "friendRequests/sam_ann"), { status: "accepted", acceptedAt: 1 }));
  // Blocks
  await yes("owner lists blocks", getDocs(collection(as("ann"), "users/ann/blocks"))); await no("others list blocks", getDocs(collection(as("bob"), "users/ann/blocks")));
  await yes("checking if I'm blocked", getDoc(doc(as("zed"), "users/ann/blocks/zed"))); await no("checking if someone else is", getDoc(doc(as("bob"), "users/ann/blocks/zed")));
  await yes("owner blocks", setDoc(doc(as("ann"), "users/ann/blocks/sam"), { at: 1 })); await no("someone else adds a block", setDoc(doc(as("bob"), "users/ann/blocks/sam"), { at: 1 }));
  await no("blocked person unblocks themselves", deleteDoc(doc(as("zed"), "users/ann/blocks/zed")));
  // Profiles, private things
  await yes("anyone signed in reads a card", getDoc(doc(as("sam"), "profiles/ann"))); await no("signed-out visitor reads a card", getDoc(doc(guest, "profiles/ann"))); await no("owner writes the card", setDoc(doc(as("ann"), "profiles/ann"), { handle: "x" }));
  await no("crew reads tickets", getDoc(doc(as("fay"), "users/ann/private/tix_s1"))); await no("someone else edits a profile", updateDoc(doc(as("bob"), "users/ann"), { name: "x" }));
  await no("lifting your own suspension", updateDoc(doc(as("ann"), "users/ann"), { suspended: false }));
  // Top 5 follows the ratings setting
  await yes("crew reads the top 5", getDoc(doc(as("bob"), "users/ann/lists/top5"))); await seed(put => put("users/ann", { name: "ann", handle: "ann", settings: { ratings: "family" } }));
  await no("crew reads it when ratings are Family only", getDoc(doc(as("bob"), "users/ann/lists/top5"))); await yes("family still reads it", getDoc(doc(as("fay"), "users/ann/lists/top5")));
  // Comments
  await yes("crew comments", addDoc(collection(as("bob"), "showComments/ann__s1/c"), { uid: "bob", name: "b", handle: "b", text: "x", at: 1 })); await no("stranger comments", addDoc(collection(as("pip"), "showComments/ann__s1/c"), { uid: "pip", name: "b", handle: "b", text: "x", at: 1 }));
  await no("commenting as someone else", addDoc(collection(as("bob"), "showComments/ann__s1/c"), { uid: "ann", name: "b", handle: "b", text: "x", at: 1 }));
  await no("deleting someone else's comment", deleteDoc(doc(as("fay"), "showComments/ann__s1/c/c1")));
  // Spare tickets
  const ask = u => ({ uid: u, name: u, handle: u, at: 1 });
  await yes("crew asks for a spare ticket", setDoc(doc(as("bob"), "ticketAsks/ann__s1/u/bob"), ask("bob"))); await no("stranger asks", setDoc(doc(as("pip"), "ticketAsks/ann__s1/u/pip"), ask("pip")));
  await no("asking for someone else", setDoc(doc(as("bob"), "ticketAsks/ann__s1/u/fay"), ask("fay"))); await yes("owner sees who asked", getDocs(collection(as("ann"), "ticketAsks/ann__s1/u")));
  await no("other crew see who asked", getDoc(doc(as("fay"), "ticketAsks/ann__s1/u/bob"))); await yes("taking it back", deleteDoc(doc(as("bob"), "ticketAsks/ann__s1/u/bob")));
  // Show chat
  await seed(async put => { await put("chats/c1", { date: "2027-01-01", members: ["ann", "bob"], by: "ann", names: {} }); await put("chats/c1/m/m1", { uid: "bob", text: "hi" }); });
  const M = "chats/c1/m", say = (u, more) => ({ uid: u, name: u, handle: u, text: "x", at: serverTimestamp(), ...more });
  await yes("member finds their chats", getDocs(query(collection(as("bob"), "chats"), where("members", "array-contains", "bob")))); await no("listing someone else's chats", getDocs(query(collection(as("sam"), "chats"), where("members", "array-contains", "bob"))));
  await yes("member reads messages", getDocs(collection(as("ann"), M))); await no("crew who isn't in it reads messages", getDocs(collection(as("fay"), M)));
  await yes("member writes", addDoc(collection(as("bob"), M), say("bob"))); await no("non-member writes", addDoc(collection(as("fay"), M), say("fay"))); await no("writing as someone else", addDoc(collection(as("bob"), M), say("ann")));
  await no("faking a system line", addDoc(collection(as("bob"), M), say("bob", { sys: true }))); await no("backdating a message", addDoc(collection(as("bob"), M), say("bob", { at: 1 }))); await no("over 500 characters", addDoc(collection(as("bob"), M), say("bob", { text: "x".repeat(501) })));
  await no("deleting someone else's message", deleteDoc(doc(as("ann"), M + "/m1"))); await yes("deleting your own", deleteDoc(doc(as("bob"), M + "/m1")));
  await yes("member sets the plan line", updateDoc(doc(as("bob"), "chats/c1"), { pin: { text: "Doors 6", by: "bob", at: serverTimestamp() } })); await no("member adds people directly", updateDoc(doc(as("bob"), "chats/c1"), { members: ["ann", "bob", "sam"] }));
  await no("non-member sets the plan line", updateDoc(doc(as("fay"), "chats/c1"), { pin: { text: "x", by: "fay", at: serverTimestamp() } })); await no("creating a chat directly", setDoc(doc(as("sam"), "chats/c2"), { members: ["sam", "ann"] }));
  await yes("reporting a message", addDoc(collection(as("bob"), "reports"), { by: "bob", target: "ann", reason: "Spam", note: "", at: 1, path: "chats/c1/m/m2" })); await no("reading reports", getDocs(collection(as("bob"), "reports")));
  // Only the owner reads full shows, the full index and the whole profile doc; crew read the profile doc and trimmed copies.
  for (const who of ["bob", "fay", "sam"]) { await no(`${who} reads a full show`, getDoc(doc(as(who), S))); await no(`${who} lists full shows`, getDocs(collection(as(who), "users/ann/shows"))); await no(`${who} reads the full index`, getDoc(doc(as(who), "users/ann/meta/showIndex"))); }
  await yes("crew reads the profile doc", getDoc(doc(as("bob"), "users/ann"))); await no("stranger reads the profile doc", getDoc(doc(as("zed"), "users/ann"))); await no("pending request reads the profile doc", getDoc(doc(as("pip"), "users/ann"))); await no("listing all profiles", getDocs(collection(as("bob"), "users")));
  await yes("family can still link a show they can't read", updateDoc(doc(as("fay"), S), { linkId: "L9" }));
  // Usernames: a profile can only carry the username its account holds
  await seed(async put => { await put("handles/ann", { uid: "ann" }); await put("handles/spare", { uid: "bob" }); await put("users/old", { name: "Old", handle: "oldname", settings: {} }); });
  await no("taking someone else's username", updateDoc(doc(as("bob"), "users/bob"), { handle: "ann" })); await no("a username nobody claimed", updateDoc(doc(as("bob"), "users/bob"), { handle: "nobody" }));
  await yes("switching to one you hold", updateDoc(doc(as("bob"), "users/bob"), { handle: "spare" })); await yes("saving a profile without touching it", updateDoc(doc(as("ann"), "users/ann"), { bio: "hi" })); await yes("an older account without a claim can still save", updateDoc(doc(as("old"), "users/old"), { bio: "hi" }));
  { const f = as("newb"), b = writeBatch(f); b.set(doc(f, "handles/newb"), { uid: "newb" }); b.set(doc(f, "users/newb"), { name: "New", handle: "newb" }); await yes("signing up (username and profile together)", b.commit()); }
  { const f = as("fake"), b = writeBatch(f); b.set(doc(f, "users/fake"), { name: "Fake", handle: "ann" }); await no("signing up as someone else", b.commit()); }
  // Crew requests: not to someone who blocked you, nor to someone you blocked
  { const req = (a, b) => setDoc(doc(as(a), `friendRequests/${a}_${b}`), { from: a, to: b, status: "pending" }); await no("asking someone who blocked you", req("zed", "ann")); await no("asking someone you blocked", req("ann", "zed")); await yes("asking anyone else", req("zed", "old")); }
  // Public copies: only yours, only while your shows are set to Public (a second phone can't put them back)
  await seed(async put => { await put("users/priv", { name: "P", handle: "priv", settings: { publicShows: "private" } }); await put("publicShows/priv_s1", { ownerUid: "priv" }); await put("publicShows/ann_s1", { ownerUid: "ann" }); });
  await yes("publishing with the default setting", setDoc(doc(as("ann"), "publicShows/ann_s2"), { ownerUid: "ann" })); await yes("updating one", setDoc(doc(as("ann"), "publicShows/ann_s1"), { ownerUid: "ann", date: "x" }));
  await no("publishing while private", setDoc(doc(as("priv"), "publicShows/priv_s2"), { ownerUid: "priv" })); await no("updating while private", setDoc(doc(as("priv"), "publicShows/priv_s1"), { ownerUid: "priv", date: "x" }));
  await yes("taking one down while private", deleteDoc(doc(as("priv"), "publicShows/priv_s1"))); await yes("taking down one that's already gone", deleteDoc(doc(as("priv"), "publicShows/priv_s1")));
  await no("taking down someone else's", deleteDoc(doc(as("bob"), "publicShows/ann_s1"))); await no("someone else's that isn't there", deleteDoc(doc(as("bob"), "publicShows/ann_nope"))); await no("publishing under someone else's name", setDoc(doc(as("bob"), "publicShows/bob_x"), { ownerUid: "ann" }));
  { const f = as("ann"), b = writeBatch(f); for (let i = 0; i < 400; i++) b.set(doc(f, "publicShows/ann_n" + i), { ownerUid: "ann", date: "2026-01-01" }); await yes("a whole log at once (400 copies)", b.commit()); }
  for (const who of ["ann", "bob"]) await no(who + " reads the list of removed copies", getDoc(doc(as(who), "pubRemoved/ann")));
  // Error reports stay small
  const er = more => ({ msg: "x", where: "", build: "170", ua: "t", at: serverTimestamp(), ...more });
  await yes("signed-out visitor reports an app error", addDoc(collection(guest, "errors"), er())); await no("a huge field in an error report", addDoc(collection(guest, "errors"), er({ build: "x".repeat(500) }))); await no("a made-up time in one", addDoc(collection(guest, "errors"), er({ at: "x".repeat(500) })));
  await no("a huge name on a crew request", setDoc(doc(as("sam"), "friendRequests/sam_fay"), req("sam", "fay", { fromName: "x".repeat(400) })));
  await env.cleanup();
  await later(cardChecks, seed);
  if (bad.length) { console.log(bad.join("\n")); console.log(`${bad.length} of ${n} rules checks failed`); process.exit(1); }
  console.log(`All ${n} rules checks passed.`);
})().catch(e => { console.error(e); process.exit(1); });
