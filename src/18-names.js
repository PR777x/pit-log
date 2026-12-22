/* ---------- "Is this one of the people in your log?" ----------
   When someone new joins your crew and your log has typed names that aren't linked to anyone, ask once whether any of
   them is this person, most likely first. Linking tags them on those shows. Answers are kept in prefs/names (private). */
// Each line is one name and its everyday short forms. A short form can be on several lines (Al, Chris, Sam...).
const NICKS = `aaron ron ronnie|abigail abby abbie gail|abraham abe bram|adam ad addy|addison addie addy|adrian ade|agnes aggie|alan allan allen al|albert al bert bertie|alberta bertie|alexander alex al xander zander sandy lex alec alejandro sasha|alexandra alexandria alex lexi lexie lexy sandra sandy alexa allie ali sasha|alfred al alf alfie fred freddie|alice ali allie|alicia ali allie lisha|allison alison ali allie ally|amanda mandy manda|amelia amy millie mia|amy ames|andrea andi andie drea dre|andrew andy drew andi andre andres dre|angela angie ang angel|angelina angie lina|ann anne anna annie ana nan nancy|annabelle anna annie belle bella|anthony antonio tony ant toni|antoinette toni nettie|archibald archie|arthur art artie|ashley ashleigh ash lee|audrey aud|augustus gus august|austin aus|barbara barb barbie babs|bartholomew bart|beatrice bea trixie bee|benjamin ben benji benny benjy|bernard bernie barney|bernadette bernie detta|beth bethany beth|beverly bev|blake|bradley brad|brandon bran|brendan bren|brenda bren|brian bryan bri|brianna brie bri breanna|bridget bridgette bridie biddy|brittany britt brit|brooklyn brooke|bruce|calvin cal|cameron cam|camille cam cami millie|candace candice candy|carl karl|caroline carolyn carol carrie caro lina|carter|casey case kc|cassandra cass cassie sandra|catherine katherine kathryn katharine cathy kathy kate katie katy kat cat kitty kay kit|cecilia cece celia|charles charlie chuck chas chip charley carlos|charlotte charlie lottie char|chelsea chels|cheryl cher sherry|chester chet|christian chris|christina kristina christine kristine chris chrissy tina kris krissy kristy christy|christopher chris topher kit cristopher kristopher kris|cindy cynthia cyn|clarence clare|claire clare clara|clayton clay|clifford cliff|clinton clint|cody codey|colin col|connor conor con|constance connie|corey cory cor|courtney court|craig|crystal krystal crys|curtis curt kurt|cassidy cass cassie|daniel dan danny dani|danielle dani dan danny ellie|darlene dar|darren daz|david dave davey davy|dawn|dean|deborah debra deb debbie debby|delilah lila|dennis denny den|derek derrick rick|desiree desi|destiny des|diana diane di|dominic dominick dom nick|dominique dom nikki|donald don donnie donny|donna|dorothy dot dottie dolly|douglas doug|dustin dusty|dylan dyl|edgar ed eddie|edward ed eddie ted teddy ned eduardo|edwin ed eddie|eleanor elle ellie nell nora lenore ella|elijah eli|elizabeth elisabeth liz lizzie lizzy beth betsy betty eliza lisa libby ellie elle bess lil lizbeth|ellen ellie nell|emily em emmy emmie millie|emma em emmy|emmanuel manny manuel|enrique rick ricky kiki|eric erik erick rick|erica erika ricki|ernest ernie|esther essie|ethan eth|eugene gene|evan ev|evelyn evie eve lyn|felicia fel lisha|florence flo flossie|frances fran frannie francie frankie|francesca fran frankie chess cesca|francis frank frankie fran francisco paco pancho|frank franklin frankie|frederick fred freddie freddy rick|gabriel gabe|gabriella gabrielle gabby gab ella bella brielle|garrett gary|gary gaz|genevieve gen viv eve evie|geoffrey jeffrey jeff geoff|george georgie jorge|georgia georgina georgie gina|gerald geraldine gerry jerry|gilbert gil bert gillbert|gillian jillian jill gill|giovanni gio gianni vanni|gloria glo|gordon gord gordy|grace gracie|graham gray|gregory greg gregg|gretchen gretch|guillermo memo bill will|gwendolyn gwen wendy|hannah han|harold hal harry|harrison harry|harriet hattie|harvey harv|hayden|heather heath|helen helena nell lena|henry hank harry hal|herbert herb bert|howard howie|hunter hunt|ian iain|ignacio nacho|isaac ike zac|isabel isabelle isabella izzy bella belle izzie|jackson jack jax|jacob jake jakob coby|jacqueline jackie jacqui jacky|james jim jimmy jimbo jamie jaime jay jem|janet jan|janice jan|jared jare|jasmine jas jazz jazzy|jason jay jase|jean jeanne jeannie|jeanette jeannie nettie jean|jeffrey jeff|jenna jen|jennifer jen jenny jenn jennie jenna|jeremiah jerry jeremy|jeremy jer jem|jerome jerry|jessica jess jessie jessi|jesse jess|jill jillian|joan joanie|joanna joanne jo joan annie|jocelyn joss jo|jodi jody|joel|john johnny jon jack johnnie juan ian sean|jonathan jon jonny john johnny nathan johnathan jono|jordan jordy jord|joseph joe joey jo jose pepe|josephine jo josie joey|joshua josh|joyce joy|judith judy jude|julia julie jules|julian jules|juliana julianne jules julie ana|justin jus|justine tina|kaitlyn caitlin katelyn kate katie kait cait kaity|karen kar|kayla kay|keith|kelly kel kells|kelsey kels|kendall ken|kenneth ken kenny|kevin kev|kimberly kim kimmy kimber|kirsten kristen kristin kris kirstie kristy krissy|kyle ky|lance|larry lawrence laurence larry laurie|laura laurie laur lori|lauren laurie ren laur|leah lee|leonard leo len lenny|leonardo leo lenny|leroy roy|leslie lesley les|lester les|lewis louis lou louie luis|lillian lily lil lilly|linda lindy lin|lindsay lindsey linds|logan loge|lorraine lori rainey|louise louisa lou lulu|lucas luke luca|lucille lucy lucia lu|lucinda cindy lucy|lydia lyd|mackenzie mckenzie kenzie mack kenz|madeline madeleine madelyn maddie maddy mads|madison maddie maddy mads|malcolm mal|marcus marc mark|margaret maggie meg megan peggy peg marge margie greta rita daisy margo|maria marie mary mia ria mari|mariana marianna mari ana|marilyn mari lyn|marissa mari rissa|marjorie marge margie|mark marc marky marco|marshall marsh|martha marty mattie|martin marty mart|martina marty tina|marvin marv|mary molly polly mae maria marie|matilda tilly mattie tilda|matthew matt matty mat mateo|maureen mo reenie|maurice mo moe|maxwell maximilian max|maxine max|megan meghan meg meggie|melanie mel|melinda mel mindy|melissa mel missy lissa|melvin mel|mercedes mercy sadie|meredith mer|michael mike mikey mick mickey mitch micky miguel mikael|michaela mikayla makayla kayla mick|michelle shell shelly mich elle micki|mildred millie|miles myles|miranda randi mandy mira|miriam mim mimi|mitchell mitch|mohammed muhammad mohamed mo|monica mon|morgan mo|natalie nat nattie natasha|natasha nat tasha|nathan nathaniel nate nat|neil neal|nicholas nick nicky nico nicolas nik cole klaus|nicole nicky nikki nic nik cole nicola|nora norah|norman norm|oliver ollie oli|olivia liv livvy livie ollie|oscar ozzie oz|owen|pamela pam pammy|parker park|patricia pat patty patti trish tricia patsy trisha|patrick pat paddy patty rick pads|paul paulie pablo|paula pauline polly|penelope penny nell|perry|peter pete petey pedro|peyton pey|philip phillip phil pip felipe|phoebe pheebs|priscilla cilla pris|rachel rachael rach rae|ralph ralphie|ramona mona|randall randolph randy|raymond ray|rebecca becca becky beck bec reba|regina gina reggie|reginald reg reggie|renee ren nay|reuben rube ruben|rhonda ron|richard rick ricky rich richie dick ricardo rico|riley ri|robert rob bob bobby robbie robby bert roberto bobbie|roberta bobbie robbie bert|robin robyn rob|roderick rod roddy rick|rodney rod|roger rog|roland rollie|ronald ron ronnie ronny|rosalie rose rosie|rosemary rose rosie romy|roxanne roxy rox|russell russ rusty|ruth ruthie|ryan ry|sabrina bri brina|salvatore sal sally|samantha sam sammy sammie|samuel sam sammy|sandra sandy sandi|sarah sara sally sadie|savannah sav anna vanna|scott scotty scottie|sean shaun shawn shane|sebastian seb bash bastian|serena rena|seth|shannon shan|sharon shari shaz|shelby shel|sheila shel|sheldon shel shelly|sherman sherm|shirley shirl|sidney sydney sid syd|silvia sylvia syl|simon si|sophia sophie sofia soph|spencer spence|stacey stacy stacie stace anastasia|stanley stan|stephanie steph stephie stevie steffi fanny|steven stephen steve stevie stefan esteban|stuart stewart stu|susan suzanne sue suzie susie suzy|tabitha tabby|tamara tammy tam tara|tammy tam|tanner tan|taylor tay|teresa theresa terry tess tessa tracy resa|terrence terry terrance|thaddeus thad tad|theodore ted teddy theo|theodora thea dora theo|thomas tom tommy thom tomas|tiffany tiff tiffy|timothy tim timmy|tobias toby|todd|tracy tracey trace|travis trav|trevor trev|tristan tris|tyler ty|tyrone ty|valerie val|vanessa nessa van ness|veronica ronnie vera ron roni|victor vic|victoria vicky vicki vic tori tory vickie|vincent vince vinny vinnie vin|violet vi|virginia ginny ginger gina|vivian viv vivienne|walter walt wally|wanda|warren|wayne|wendy wen|wesley wes|whitney whit|william will bill billy willy liam willie wills|winifred winnie fred|winston win|wyatt|yolanda yoli|yvonne vonnie|zachary zach zack zac zak zachariah|zoe zoey zo`
  .split("|").map(l => new Set(l.split(" ")));
const plainName = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/^@/, "").replace(/[^a-z0-9\s'-]/g, " ").replace(/['-]/g, "").replace(/\s+/g, " ").trim();
const sameNick = (a, b) => NICKS.some(g => g.has(a) && g.has(b));
// 0 to 1: how likely a typed name is this crew member.
function nameScore(f, typed){
  const n = plainName(typed), full = plainName(f.name), h = plainName(f.handle).replace(/[^a-z]/g, ""); if (!n) return 0;
  if (n === full || n === plainName(f.handle)) return 1;
  const [a, ...ar] = n.split(" "), [b, ...br] = full.split(" "), al = ar[ar.length - 1] || "", bl = br[br.length - 1] || "";
  let s = 0;
  if (b && a === b) s = .95;
  else if (b && sameNick(a, b)) s = .88;
  else if (b && a.length >= 4 && b.length >= 4 && lev(a, b) === 1) s = .76;
  else if (b && Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a))) s = .74;
  else if (b && a.length >= 7 && b.length >= 7 && lev(a, b) === 2) s = .6;
  else if (!al && bl && (a === bl || (bl.length >= 5 && a.length >= 5 && lev(a, bl) === 1))) s = .72; // goes by their last name
  else if (!al && b && bl && a === b[0] + bl[0]) s = .62; // initials
  if (s && al && bl && s < 1) { const ok = al === bl || (al.length === 1 && bl[0] === al) || (bl.length === 1 && al[0] === bl) || (al.length >= 4 && lev(al, bl) <= 1); s = ok ? Math.max(s, .97) : s * .4; } // both have a last name
  if (h && s < .7) { const w = n.replace(/ /g, ""); if (w.length >= 4 && h.includes(w)) s = Math.max(s, .7); else if (!al && NICKS.some(g => g.has(a) && [...g].some(x => x.length >= 4 && h.startsWith(x)))) s = Math.max(s, .57); }
  return s;
}
const NAME_LIKELY = .55;
// Typed names, most likely first. A name that already fits someone else in your crew drops down.
function rankNames(f){
  const others = friendList().filter(x => x.uid !== f.uid);
  return untaggedNames().map(e => { const raw = nameScore(f, e.name), taken = raw < 1 && others.some(o => nameMatches(o, e.name)); return { ...e, score: taken ? Math.min(raw, .3) : raw }; })
    .sort((a, b) => b.score - a.score || b.n - a.n || a.name.localeCompare(b.name));
}
// Tags one person on every show where any of these names is typed. They get one alert for the lot, not one per show.
// Where they're already tagged under another name, the two entries become one: the typed name stays and carries the tag.
async function linkNames(names, uid){
  const f = FR[uid]; if (!f || !names.length) return;
  const rows = [];
  for (const s of S.shows) {
    const hit = crew(s).filter(c => !tagFor(s, c) && names.some(x => ieq(x, c))); if (!hit.length) continue;
    const n = hit[0], was = tagsOf(s).filter(t => t.uid === uid), drop = [...was.map(t => t.name), ...hit.slice(1)];
    rows.push({ s, fresh: !was.length, now: { tagged: tagsOf(s).filter(t => t.uid !== uid).concat({ name: n, uid }), ...(drop.length ? { wentWith: crew(s).filter(c => c === n || !drop.some(d => ieq(d, c))) } : {}) },
      old: { tagged: tagsOf(s), ...(drop.length ? { wentWith: crew(s) } : {}) } });
  }
  if (!rows.length) { toast("Those names are already matched"); return; }
  const fresh = rows.filter(r => r.fresh).sort((a, b) => (b.s.date || "").localeCompare(a.s.date || "")), lead = fresh.find(r => r.s.date <= todayISO) || fresh[0], at = Date.now();
  const save = async (k, bulk) => { for (let i = 0; i < rows.length; i += 400) { const b = writeBatch(fdb); for (const r of rows.slice(i, i + 400)) b.update(myShow(r.s.id), { ...r[k], taggedUids: [...new Set(r[k].tagged.map(t => t.uid))], ...(bulk && r.fresh && fresh.length > 1 ? { tagBulk: { at, uid, n: fresh.length, lead: r === lead } } : {}) }); await b.commit(); } };
  const redraw = () => { if (S.tab === "settings" && S.setSec === "crewnames") renderSettings(); };
  try { await save("now", true); redraw();
    toastUndo(`Matched ${names.map(n => `"${n}"`).join(", ")} to @${f.handle} on ${rows.length} show${rows.length === 1 ? "" : "s"}`, async () => { await save("old", false); redraw(); toast("Match undone"); }); } catch (e) { handleWriteErr(e); }
}
// The name already typed on a show that's clearly this person, so tagging them uses it instead of listing them twice.
function typedNameFor(f, names, tags){
  const free = names.filter(n => !tags.some(t => ieq(t.name, n))), others = friendList().filter(o => o.uid !== f.uid);
  const best = free.map(n => ({ n, v: nameScore(f, n) })).filter(x => x.v >= .7 && (x.v === 1 || !others.some(o => nameScore(o, x.n) >= x.v))).sort((a, b) => b.v - a.v)[0];
  return best ? best.n : "";
}
let NAMEQ = { asked: null, t: 0 };
const NAMES_FROM = Date.UTC(2026, 11, 22, 12); // crew added before this existed aren't asked about; Settings → Crew names in your log looks back
function watchNameAsk(){
  NAMEQ = { asked: null, t: 0 }; const uid = ME.uid;
  getDoc(doc(fdb, "users", uid, "prefs", "names")).then(d => { if (ME && ME.uid === uid) { NAMEQ.asked = (d.exists() && d.data().asked) || {}; askNamesSoon(); } }).catch(() => {});
  UNSUBS.push(() => { clearTimeout(NAMEQ.t); NAMEQ = { asked: null, t: 0 }; });
}
function askNamesSoon(ms = 1200){ clearTimeout(NAMEQ.t); NAMEQ.t = setTimeout(askNames, ms); }
function nameAsked(uid){ NAMEQ.asked[uid] = Date.now(); setDoc(doc(fdb, "users", ME.uid, "prefs", "names"), { asked: { [uid]: Date.now() } }, { merge: true }).catch(() => {}); }
function askNames(){
  if (!ME || !NAMEQ.asked || !S.loaded) return;
  const since = r => actMs({ at: r.acceptedAt || r.createdAt });
  const fresh = REQ.in.concat(REQ.out).filter(r => r.status === "accepted" && r.acceptedAt && since(r) >= NAMES_FROM && Date.now() - since(r) < 30 * 864e5).map(r => (r.from === ME.uid ? r.to : r.from)).filter(u => FR[u] && !NAMEQ.asked[u]);
  if (!fresh.length) return;
  if (S.open || LB || $("#modalRoot").innerHTML.trim() || ["search", "chat", "first"].includes(S.tab) || !WN_DONE) return askNamesSoon(4000); // never on top of something else
  const f = FR[fresh[0]]; if (!f.name && !f.handle) return askNamesSoon(1500);
  if (!untaggedNames().length || !canSee(settingsOf(f), "tagMe", f)) { nameAsked(f.uid); return askNamesSoon(300); }
  nameModal(f);
}
// opts.walk: looking back from Settings; { left, next } goes on to the next person.
function nameModal(f, opts){
  const walk = opts && opts.walk;
  const list = rankNames(f), likely = list.filter(e => e.score >= NAME_LIKELY), rest = list.filter(e => e.score < NAME_LIKELY), root = $("#modalRoot");
  const row = (e, on) => `<label class="wcheck"><input type="checkbox" value="${esc(e.name)}" ${on ? "checked" : ""}><span>${esc(e.name)} <span class="ro">· ${e.n} show${e.n === 1 ? "" : "s"}</span></span></label>`;
  root.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Is this someone in your log?"><div class="mbox namebox">
    <div class="nmhead">${avatar(f.photo, f.name || f.handle)}<div><h3>Is ${esc(firstName(f))} already in your log?</h3><div class="ro">${walk ? "" : `@${esc(f.handle)} just joined your crew. `}Tick any names you've typed that are really them, and those shows get tagged.</div></div></div>
    <div class="nmlist">${likely.length ? `<div class="lbl">Most likely</div>${likely.map((e, i) => row(e, i === 0 && e.score >= .85)).join("")}` : ""}
    ${rest.length ? `<div class="lbl">${likely.length ? "Other names" : "Names in your log"}</div>${rest.map(e => row(e, false)).join("")}` : ""}</div>
    ${walk && walk.left ? `<div class="ro">${walk.left} more after this. <button type="button" class="linkbtn" data-nmstop>Stop here</button></div>` : ""}<div class="mbtns"><button type="button" class="btn ghost" data-nmno>None of these</button><button type="button" class="btn red" data-nmgo></button></div></div></div>`;
  const go = root.querySelector("[data-nmgo]"), picked = () => [...root.querySelectorAll(".nmlist input:checked")].map(i => i.value);
  const paint = () => { const n = picked(); go.disabled = !n.length; go.textContent = n.length ? "That's them" : "Tick a name"; }; paint(); root.onchange = paint;
  const done = () => { root.innerHTML = ""; root.onclick = root.onchange = null; nameAsked(f.uid); askNamesSoon(5000); };
  root.onclick = async e => { const b = e.target.closest("button"); if (!b) return;
    if (b.hasAttribute("data-nmstop")) { root.innerHTML = ""; root.onclick = root.onchange = null; return; }
    if (b.hasAttribute("data-nmno")) { done(); if (walk) walk.next(); else toast("Got it. You can link names later from their profile.", 3000); }
    else if (b.hasAttribute("data-nmgo")) { const n = picked(); done(); await linkNames(n, f.uid); if (walk) walk.next(); } };
}
/* ---------- Settings → Crew names in your log ----------
   The same question for crew you already have: everyone who takes tags, best match first. "Go through them" asks about
   each person with a likely name, one after another. */
const nameCrew = () => friendList().filter(f => canSee(settingsOf(f), "tagMe", f)).map(f => ({ f, likely: rankNames(f).filter(e => e.score >= NAME_LIKELY), linked: linkedNames(f.uid) }))
  .sort((a, b) => ((b.likely[0] || {}).score || 0) - ((a.likely[0] || {}).score || 0) || String(a.f.name || a.f.handle).localeCompare(String(b.f.name || b.f.handle)));
function crewNamesBody(){
  const free = untaggedNames(), all = nameCrew(), hits = all.filter(x => x.likely.length);
  const intro = `<div class="ro" style="margin:4px 0 12px">Names you typed under "Went with" before your crew joined Pit Log. Match them to the real person and every show with that name gets tagged. They get one alert to check them.</div>`;
  if (!all.length) return intro + `<div class="ro">Add someone to your crew first.</div>`;
  if (!free.length) return intro + `<div class="ro">Every name in your log is already matched. 🤘</div>`;
  const row = ({ f, likely, linked }) => `<div class="prow">${avatar(f.photo, f.name || f.handle)}<div class="pt"><div class="nm" style="font-size:18px">${esc(f.name || "@" + f.handle)}</div><div class="ro">${likely.length ? `Maybe ${likely.slice(0, 3).map(e => `“${esc(e.name)}”`).join(", ")}` : linked.length ? `Matched: ${linked.slice(0, 3).map(e => esc(e.name)).join(", ")}` : "No close match"}</div></div><button type="button" class="btn sm${likely.length ? " red" : ""}" data-nmone="${esc(f.uid)}">Check</button></div>`;
  return intro + `${hits.length ? `<button type="button" class="btn red" data-nmall style="margin-bottom:12px">Go through ${hits.length === 1 ? "1 likely match" : `${hits.length} likely matches`}</button>` : `<div class="ro" style="margin-bottom:10px">No obvious matches. Check anyone below if you typed a nickname for them.</div>`}
    <div class="plist">${all.map(row).join("")}</div><div class="ro" style="margin-top:12px">Not matched yet: ${free.slice(0, 30).map(e => `${esc(e.name)} (${e.n})`).join(", ")}${free.length > 30 ? ` and ${free.length - 30} more` : ""}</div>`;
}
function walkNames(uids, likelyOnly){
  // Checked again each time: a name just matched to one person may have been the next person's only likely one.
  const left = uids.filter(u => { const top = FR[u] && rankNames(FR[u])[0]; return top && (!likelyOnly || top.score >= NAME_LIKELY); });
  if (S.tab !== "settings") return;
  if (!left.length) { renderSettings(); return; }
  const rest = left.slice(1); nameModal(FR[left[0]], { walk: { left: rest.length, next: () => setTimeout(() => walkNames(rest, likelyOnly), 450) } });
}
document.addEventListener("click", e => { const t = e.target.closest && e.target.closest("[data-nmone],[data-nmall]"); if (!t) return;
  walkNames(t.dataset.nmone ? [t.dataset.nmone] : nameCrew().filter(x => x.likely.length).map(x => x.f.uid), !t.dataset.nmone); });
