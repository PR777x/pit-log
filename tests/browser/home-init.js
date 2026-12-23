// Reshapes the sample data into one kind of member (window.__CASE, set by home.js in front of this file).
(() => { const S = window.__STORE, C = window.__CASE || "full"; if (!S) return;
  const d = n => { const x = new Date(); x.setDate(x.getDate() + n); return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0"); };
  const drop = re => { for (const k of Object.keys(S)) if (re.test(k)) delete S[k]; };
  const solo = () => { drop(/^friendRequests\//); drop(/^users\/fr/); drop(/^plans\//); };
  if (C === "stack") { // three crew members have picked, you haven't rated the latest night
    S["users/fr2/shows/t1"] = { date: d(-120), lineup: ["Knocked Loose"], venue: "Union Transfer", city: "Philadelphia, PA", rating: 5 }; S["users/fr2/shows/t2"] = { date: d(-90), lineup: ["Lorna Shore"], venue: "Starland Ballroom", city: "Sayreville, NJ", rating: 4 };
    S["users/fr2/lists/top5"] = { y: { [d(-90).slice(0, 4)]: { ids: ["t1", "t2"], at: Date.now() - 1e6 } } };
    S["users/fr3/lists/top5"] = { y: { [d(-2).slice(0, 4)]: { ids: ["fe2", "fe1"], at: Date.now() - 9e6 } } };
    S["users/me/shows/s0"].rating = 0; }
  if (C === "solo") solo();
  if (C === "quiet") { drop(/^plans\//); drop(/lists\/top5/); drop(/^users\/me\/shows\/fest1/); for (const [k, v] of Object.entries(S)) if (/^users\/fr\d\/shows\//.test(k)) { delete v.addedAt; delete v.ratedAt; delete v.photosAt; delete v.extra; delete v.taggedUids; delete v.tagged; if (v.date > d(-20) && v.date < d(1)) delete S[k]; } delete S["users/fr1/meta/showIndex"]; }
  if (C === "day1" || C === "philly") { solo(); drop(/^users\/me\/shows/); drop(/^users\/me\/prefs\/home/); S["users/me"] = { name: "Sam Reed", handle: "samr", seenBuild: 999, settings: {}, bucket: [], follow: [], welcomed: true }; }
  if (C === "noarea") drop(/^users\/me\/prefs\/home/);
  if (C === "showday") S["users/me/shows/today"] = { date: d(0), lineup: ["Insomnium", "Omnium Gatherum"], venue: "Reverb", city: "Reading, PA", time: "19:00", photos: [], merch: [], tagged: [{ name: "Dana", uid: "fr1" }], taggedUids: ["fr1"], wentWith: ["Dana"] }, S["users/fr1/shows/today"] = { date: d(0), lineup: ["Insomnium"], venue: "Reverb", city: "Reading, PA" };
  if (C === "spring") S["users/me/shows/s0"].rating = 0;
})();
