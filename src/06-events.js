/* ---------- Events ---------- */
const goTab = tab => { S.tab = tab; renderTab(); window.scrollTo(0, 0); }; // a tab opens at its top, however far down you were
document.addEventListener("click", e => {
  const t = e.target.closest("button"); if (!t) return;
  const inLB = !!t.closest("#lbRoot"), inModal = !!t.closest("#modalRoot");
  if (inModal) return;
  if (inLB) {
    if (t.hasAttribute("data-lbclose")) closeLightbox();
    else if (t.hasAttribute("data-lbprev")) { LB.i--; LB.confirm=false; drawLB(); }
    else if (t.hasAttribute("data-lbnext")) { LB.i++; LB.confirm=false; drawLB(); }
    else if (t.hasAttribute("data-lbdel")) lbRemove();
    else if (t.hasAttribute("data-lbshow")) { const e = LB.list[LB.i], id = e.show.id; if (e.owner) { if (FR[e.owner] || e.owner === ME.uid) { closeLightbox(); openFriendSheet(e.owner, id); } } else openSheet(id); }
    else if (t.dataset.lbtag) retag(t.dataset.lbtag);
    else if (t.dataset.lbppl) retagPerson(t.dataset.lbppl);
    else if (t.hasAttribute("data-lbrot")) rotateMedia();
    return;
  }
  if (showDayClick(t)) {}
  else if (t.id === "tab-shows") { goTab("shows"); }
  else if (t.id === "tab-vault") { goTab("vault"); }
  else if (t.id === "tab-disc") { goTab("disc"); }
  else if (t.id === "homeBtn" || t.id === "navHome") { S.tab = "home"; S.search.profile = null; renderTab(); window.scrollTo({ top: 0, behavior: "smooth" }); }
  else if (t.dataset.gotab) { S.tab = t.dataset.gotab; renderTab(); scrollToContent(); }
  else if (t.dataset.rateopen) { openSheet(t.dataset.rateopen); S.editing = true; renderSheet(true); }
  else if (t.dataset.like) toggleLike(t.dataset.like);
  else if (t.dataset.fcmt) { const k = t.dataset.fcmt; FEED_OPEN.has(k) ? FEED_OPEN.delete(k) : FEED_OPEN.add(k); redrawHome(); loadSocial(k, true).then(() => paintSocial(k)); setTimeout(() => { const i = document.querySelector(`[data-fin="${CSS.escape(k)}"]`); if (i && FEED_OPEN.has(k)) i.focus(); }, 60); }
  else if (t.dataset.fpost) postComment2(t.dataset.fpost, document.querySelector(`[data-fin="${CSS.escape(t.dataset.fpost)}"]`));
  else if (t.dataset.cdel2) { const i = t.dataset.cdel2.lastIndexOf("|"); deleteComment2(t.dataset.cdel2.slice(0, i), t.dataset.cdel2.slice(i + 1)); }
  else if (t.hasAttribute("data-feedmore")) { S.feedN = (S.feedN || 15) + 15; redrawHome(); }
  else if (t.dataset.feedadd) { const [u, id] = splitKey(t.dataset.feedadd); const f = FR[u], sh = f && (f.shows || []).find(x => x.id === id); if (sh) openSheetFrom(sh); }
  else if (t.dataset.sview) { if (t.dataset.sview !== "cal") { S.lview = t.dataset.sview; try { localStorage.setItem("pitlog.lview", S.lview); } catch (_) {} } S.showView = t.dataset.sview === "cal" ? "cal" : "list"; try { localStorage.setItem("pitlog.showView", S.showView); } catch (_) {} renderShows(); window.scrollTo(0, 0); }
  else if (t.dataset.year) { S.year = t.dataset.year; renderTab(); }
  else if (t.dataset.lyear) { S.listYear = t.dataset.lyear; S.listYearAuto = false; S.ypick = false; renderShows(); }
  else if ("ypick" in t.dataset) { S.ypick = !S.ypick; renderShows(); }
  else if ("fclear" in t.dataset) { S.q = ""; S.filter = "all"; S.crewOn = false; S.sort = "newest"; S.listYear = defListYear(); S.ypick = false; try { localStorage.setItem("pitlog.sort", "newest"); localStorage.setItem("pitlog.crewOn", "0"); } catch (_) {} renderShows(); }
  else if (t.hasAttribute("data-listmore")) { const y = window.scrollY; S.listN = (S.listN || 30) + 60; renderShows(); window.scrollTo(0, y); }
  else if (t.hasAttribute("data-datemore")) { const y = window.scrollY; S.moreN = (S.moreN || 30) + 60; t.remove(); patchRender(S.tab === "search" ? () => renderPublicProfile(S.search.profile) : renderCrew); window.scrollTo(0, y); }
  else if (t.dataset.caly) { S.cal.y = Number(t.dataset.caly); renderCal(); }
  else if (t.dataset.calm) { S.cal.m = Number(t.dataset.calm); renderCal(); }
  else if (t.dataset.calnav) { let m = S.cal.m + Number(t.dataset.calnav), y = S.cal.y; if (m < 0) { m = 11; y--; } if (m > 11) { m = 0; y++; } S.cal = { y, m }; renderCal(); }
  else if (t.hasAttribute("data-calexport")) exportMenu();
  else if (t.hasAttribute("data-addband")) { readForm(); S.luExtra = (S.luExtra || 0) + 1; renderSheet(); const ins = document.querySelectorAll(".lu-in"); if (ins.length) ins[ins.length - 1].focus(); }
  else if (t.hasAttribute("data-backup")) downloadBackup();
  else if (t.hasAttribute("data-csv")) downloadCsv();
  else if (t.hasAttribute("data-viewpublic")) { S.pubView = "public"; S.crewView = "shows"; openProfile(ME.uid, true); }
  else if (t.dataset.pubview) { S.pubView = t.dataset.pubview; S.crewView = "shows"; S.moreKey = ""; renderPublicProfile(ME.uid); window.scrollTo(0, 0); }
  else if (t.hasAttribute("data-slimport")) importSetlistFm();
  else if (t.hasAttribute("data-delacct")) deleteAccountFlow();
  else if (t.hasAttribute("data-mbunlink")) mbUnlink(t);
  else if (t.hasAttribute("data-ics1")) { if (draft) { readForm(); deliverIcs([draft], `${slug(draft)}-${draft.date}.ics`); } }
  else if (t.hasAttribute("data-caltoday")) { const d = new Date(); S.cal = { y: d.getFullYear(), m: d.getMonth() }; renderCal(); }
  else if (t.id === "tab-stats") { goTab("stats"); }
  else if (t.dataset.statv) { S.statView = t.dataset.statv; try { localStorage.setItem("pitlog.statView", S.statView); } catch (_) {} renderStats(); }
  else if (t.id === "addBtn") openSheet("__new");
  else if (t.dataset.filter) { S.filter = t.dataset.filter; renderShows(); }
  else if (t.hasAttribute("data-fpanel")) { S.fopen = !S.fopen; renderShows(); }
  else if (t.hasAttribute("data-sortreset")) { S.sort = "newest"; try { localStorage.setItem("pitlog.sort", S.sort); } catch(_){} renderShows(); }
  else if (t.dataset.vby) { S.vault.by = t.dataset.vby; S.vault.q = ""; renderVault(); }
  else if (t.dataset.vsel) { S.vault.sel = t.dataset.vsel; S.vault.type = "all"; renderVault(); scrollToContent(); }
  else if (t.hasAttribute("data-vback")) { S.vault.sel = null; renderVault(); }
  else if (t.dataset.vtype) { S.vault.type = t.dataset.vtype; renderVault(); }
  else if (t.dataset.open) { const o = S.shows.find(x => x.id === t.dataset.open); if (o && S.tab !== "showday" && !S.open && !familyPending(o)) openNext(o.id); else openSheet(t.dataset.open); } // on the day itself, your show opens in Show day
  else if (t.dataset.fopen) { const [u, id] = t.dataset.fopen.split("|"); openFriendSheet(u, id); }
  else if (t.id === "tab-crew") { if (S.tab === "crew") S.crewSel = null; goTab("crew"); }
  else if (t.id === "acct") accountMenu();
  else if (t.id === "searchBtn") { S.tab = "search"; S.search.profile = null; renderTab(); window.scrollTo(0, 0); setTimeout(() => $("#sq") && $("#sq").focus(), 50); }
  else if (searchClick(t)) {}
  else if (t.hasAttribute("data-editprofile")) editProfile();
  else if (t.hasAttribute("data-settings")) { S.tab = "settings"; S.setSec = ""; renderTab(); window.scrollTo(0, 0); }
  else if (t.dataset.setsec !== undefined) { S.setSec = t.dataset.setsec; S.setFrom = ""; renderTab(); window.scrollTo(0, 0); }
  else if (t.hasAttribute("data-signout2")) { try { localStorage.removeItem(profKey(ME.uid)); } catch (_) {} signOut(auth); }
  else if (t.hasAttribute("data-whatsnew2")) showWhatsNew(true);
  else if (t.hasAttribute("data-homearea2")) homeAreaModal();
  else if (t.dataset.pymkadd) { sendRequest(t.dataset.pymkadd).then(() => { const b = $("#pymk"); if (b) b.innerHTML = pymkBlock(); redrawHome(); }); }
  else if (t.dataset.pymkx) pymkHide(t.dataset.pymkx);
  else if (t.dataset.tipx) tipHide(t.dataset.tipx);
  else if (t.hasAttribute("data-install")) { const ev = INSTALL_EVT; if (ev) { ev.prompt(); ev.userChoice.then(c => { INSTALL_EVT = null; if (c && c.outcome === "accepted") tipHide("install"); else tipRerender(); }).catch(() => {}); } }
  else if (t.hasAttribute("data-traffic")) { S.tab = "traffic"; renderTab(); window.scrollTo(0, 0); }
  else if (namesClick(t)) {}
  else if (t.id === "bellBtn") { S.tab = "inbox"; renderTab(); window.scrollTo(0, 0); }
  else if (t.dataset.actgo) actGo(t.dataset.actgo);
  else if (t.dataset.gs) gsGo(t.dataset.gs);
  else if (t.hasAttribute("data-gshide")) gsHide();
  else if (t.dataset.vjump) { const el = document.getElementById("vj-" + t.dataset.vjump); if (el) el.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }); }
  else if (t.hasAttribute("data-vall")) { S.vault.all = !S.vault.all; renderTab(); }
  else if (t.dataset.vopen) { openSheet(t.dataset.vopen); S.editing = true; renderSheet(true); setTimeout(() => { const g = document.querySelector('#sheetRoot input[data-upkind="photos"]'); if (g) g.closest(".sect")?.scrollIntoView({ block: "start" }); }, 80); }
  else if (t.hasAttribute("data-backfill")) startBackfill();
  else if (t.dataset.wrapy) openWrapped(t.dataset.wrapy);
  else if (t.hasAttribute("data-newshow")) { $("#modalRoot").innerHTML = ""; openSheet("__new"); }
  else if (t.hasAttribute("data-bfimport")) { $("#modalRoot").innerHTML = ""; S.tab = "settings"; S.setSec = "data"; renderTab(); window.scrollTo(0, 0); setTimeout(() => { const i = $("#slUser"); if (i) { i.scrollIntoView({ block: "center" }); i.focus(); } }, 80); }
  else if (t.hasAttribute("data-gsall")) { S.gsAll = !S.gsAll; redrawHome(); }
  else if (t.hasAttribute("data-myprofile") && S.tab === "search") { S.search.profile = null; S.search.pub = null; S.pubView = "public"; S.tab = "me"; renderTab(); window.scrollTo(0, 0); }
  else if (t.hasAttribute("data-myprofile2")) { S.tab = "me"; renderTab(); window.scrollTo(0, 0); }
  else if (t.hasAttribute("data-crewtoggle")) { S.crewOn = !S.crewOn; /* crew shows use the short index; a show loads in full when opened */ try { localStorage.setItem("pitlog.crewOn", S.crewOn ? "1" : "0"); } catch (_) {} renderTab(); }
  else if (t.dataset.tagf) { readForm(); toggleTag(t.dataset.tagf); }
  else if (bandClick(t)) {}
  else if (venueClick(t)) {}
  else if (crewClick(t)) {}
  else if (pushClick(t)) {}
  else if (t.hasAttribute("data-close")) leaveForm(closeSheet);
  else if (t.hasAttribute("data-save")) save();
  else if (t.hasAttribute("data-del")) del();
  else if (t.hasAttribute("data-famreview")) familyReview();
  else if (t.hasAttribute("data-wrapped")) openWrapped(S.year);
  else if (t.dataset.famyes || t.dataset.famno) { familyAnswer(t.dataset.famyes || t.dataset.famno, !!t.dataset.famyes).then(() => { if (S.open && draft && draft.id === (t.dataset.famyes)) { draft.familyOk = true; renderSheet(); } }); }
  else if (t.hasAttribute("data-editmode")) editAt(t.dataset.editmode);
  else if (t.hasAttribute("data-viewmode")) leaveForm(() => { const s0 = S.shows.find(x => x.id === draft.id); if (s0) draft = JSON.parse(JSON.stringify(s0)); S.editing = false; S.multiOpen = false; renderSheet(true); });
  else if (t.dataset.brate) { readForm(); const [b, i] = [t.dataset.brate.slice(0, t.dataset.brate.lastIndexOf("|")), Number(t.dataset.brate.split("|").pop())]; draft.bandRatings = { ...(draft.bandRatings || {}) }; const nv = stepRating(Number(draft.bandRatings[b]) || 0, i); if (nv) draft.bandRatings[b] = nv; else delete draft.bandRatings[b]; renderSheet(); }
  else if (t.hasAttribute("data-share")) { if (!(S.openFriend && ME && S.openFriend !== ME.uid)) shareShow(draft); } // share cards: your own shows only
  else if (t.hasAttribute("data-shmenu")) { SHOW_MENU = !SHOW_MENU; renderSheet(); }
  else if (t.hasAttribute("data-copyshow")) copyFriendShow(draft, S.openFriend);
  else if (t.dataset.openmine) { const id = t.dataset.openmine; SHOW_MENU = false; closeSheet(); openSheet(id); }
  else if (t.hasAttribute("data-poopen")) offerPoster(S.shows.find(x => x.id === draft.id));
  else if (t.hasAttribute("data-getsetlist")) fetchSetlists(draft);
  else if (t.hasAttribute("data-cpost")) postComment();
  else if (t.dataset.cdel) deleteComment(t.dataset.cdel);
  else if (t.dataset.rate) { readForm(); const v = Number(t.dataset.rate); draft.rating = stepRating(Number(draft.rating)||0, v); renderSheet(); }
  else if (t.dataset.pit) { readForm(); const v = Number(t.dataset.pit); draft.pit = stepRating(Number(draft.pit)||0, v); renderSheet(); }
  else if (t.dataset.lbi !== undefined) { if (S.open) { readForm(); openLightbox(SHEET_LIST, Number(t.dataset.lbi)); } else openLightbox(VIEW_LIST, Number(t.dataset.lbi)); }
});
function keepFocus(id, fn){ const el = $("#"+id); const pos = el.selectionStart; fn(); const n = $("#"+id); if (n) { n.focus(); try{n.setSelectionRange(pos,pos);}catch(_){} } }
document.addEventListener("input", e => {
  if (e.target.id === "q") { S.q = e.target.value; keepFocus("q", renderShows); }
  else if (e.target.id === "vq") { S.vault.q = e.target.value; keepFocus("vq", renderVault); }
  else if (e.target.id === "f-ticketQty" || e.target.id === "f-ticketTotal") {
    const q = Number($("#f-ticketQty")?.value), t = Number($("#f-ticketTotal")?.value), out = $("#f-perTicket");
    if (out) out.textContent = q > 0 && t > 0 ? money2(t / q) : "–";
  }
});
document.addEventListener("change", e => {
  if (e.target.id === "pf-tagshow" && PEDIT) { PEDIT.tagShow = e.target.value; return; }
  if (e.target.dataset && e.target.dataset.setting) { saveSetting(e.target.dataset.setting, e.target.value).then(rerenderSettingsish); return; }
  if (e.target.id === "sort") { S.sort = e.target.value; try { localStorage.setItem("pitlog.sort", S.sort); } catch(_){} renderShows(); return; }
  const up = e.target.dataset && e.target.dataset.upkind;
  if (up) { const files = [...(e.target.files || [])]; e.target.value = ""; readForm(); handleFiles(up, files); return; }
  if (e.target.classList && e.target.classList.contains("lu-in") && draft) { readForm(); refreshBest(); }
  if (e.target.id === "f-date" && draft) { const was = draft.date > todayISO; readForm(); if ((draft.date > todayISO) !== was) renderSheet(); }
  if (e.target.id === "f-multi" && draft) { readForm(); S.multiOpen = e.target.checked; if (!e.target.checked) draft.endDate = ""; renderSheet(); }
  if (e.target.id === "f-cohead" && draft) { readForm(); const n = $(".lu2 .lunum"); if (n) n.textContent = draft.coHead ? "CO" : "2"; const t = $(".ptitle"); if (t) t.textContent = headline(draft) || "New show"; }
  if (e.target.id === "coverFile") { const f = e.target.files && e.target.files[0]; e.target.value = ""; if (f) uploadCover(f); }
  if (e.target.id === "avatarFile") { const f = e.target.files && e.target.files[0]; e.target.value = ""; if (f) uploadAvatar(f); }
  if (e.target.id === "importFile") { const f = e.target.files && e.target.files[0]; e.target.value = ""; if (f) importFile(f); }
});
document.addEventListener("toggle", e => { const d = e.target; if (d && d.dataset && d.dataset.fsec && S.formOpen) S.formOpen.set(d.dataset.fsec, d.open); }, true);
document.addEventListener("keydown", e => {
  if (askTab(e)) return;
  if ($("#modalRoot").innerHTML) { if (e.key === "Escape") { if (editOpen()) leaveEdit(); else if (pickOpen()) leavePick(); else $("#modalRoot").innerHTML = ""; } return; }
  if (LB) {
    if (e.key === "Escape") closeLightbox();
    else if (e.key === "ArrowLeft" && LB.i > 0) { LB.i--; LB.confirm=false; drawLB(); }
    else if (e.key === "ArrowRight" && LB.i < LB.list.length-1) { LB.i++; LB.confirm=false; drawLB(); }
    return;
  }
  if (e.key === "Escape" && S.open) leaveForm(closeSheet);
});
// Swipe between items in the viewer
let tx = null;
// Not while a photo is zoomed in or being pinched: then the finger is panning the photo.
document.addEventListener("touchstart", e => { if (LB && e.touches.length === 1 && e.target.closest(".lbimg") && !e.target.closest("video") && !e.target.closest(".zoomed")) tx = e.touches[0].clientX; else tx = null; }, { passive: true });
document.addEventListener("touchend", e => { if (tx === null || !LB) return; const dx = e.changedTouches[0].clientX - tx; tx = null;
  if (dx > 50 && LB.i > 0) { LB.i--; LB.confirm=false; drawLB(); } else if (dx < -50 && LB.i < LB.list.length-1) { LB.i++; LB.confirm=false; drawLB(); } }, { passive: true });


