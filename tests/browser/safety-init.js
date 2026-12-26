// Things another account could write that the app must not act on: a script link, and an ask from a stranger.
(() => { const S = window.__STORE, d = n => { const x = new Date(); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
  for (const p of ["shows", "crewShows"]) S["users/fr1/" + p + "/bad1"] = { date: d(-3), lineup: ["Script Link Band"], venue: "Reverb", city: "Reading, PA", photos: [], merch: [], setlistUrl: "javascript:window.__PWNED=1", songs: { "Script Link Band": ["One"] } };
  delete S["users/fr1/meta/showIndex"];
  S["plans/stranger"] = { by: "nobody9", byHandle: "patpit", byName: "Not Crew", date: d(9), venue: "Nowhere Hall", city: "X", lineup: ["Stranger Danger Band"], tour: "", url: "", crew: ["nobody9", "me"], answers: { nobody9: "going" } };
})();
