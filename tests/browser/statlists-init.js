// A longer log for statlists.js: 2025 has two Imminence nights with setlists, one with none, a festival with one band ticked, and 130 one-off bands.
(() => { const S = window.__STORE; if (!S) return;
  const put = (id, date, lineup, venue, city, more) => { S["users/me/shows/" + id] = { date, lineup, venue, city, rating: 0, photos: [], merch: [], ...more }; };
  put("a1", "2025-03-02", ["Imminence", "Dying Wish"], "Theatre of Living Arts", "Philadelphia, PA", { bandRatings: { Imminence: 5 }, songs: { Imminence: ["Heaven Shall Burn", "Come Hell or High Water", "Desolation", "Outro (tape)"], "Dying Wish": ["Lost Ones"] } });
  put("a2", "2025-09-20", ["Imminence"], "Reverb", "Reading, PA", { bandRatings: { Imminence: 4 }, songs: { Imminence: ["Come Hell or High Water", "Desolation"] }, slFrom: { Imminence: { date: "2025-09-18", venue: "Elsewhere" } } });
  put("a3", "2024-05-01", ["Imminence"], "Union Transfer", "Philadelphia, PA");
  put("fx", "2025-06-10", ["Seen Band", "Skipped Band"], "Festival Field", "Dover, DE", { endDate: "2025-06-11", fest: true, festName: "Big Fest", watched: ["Seen Band"], songs: { "Seen Band": ["Yes Song"], "Skipped Band": ["No Song"] } });
  for (let i = 0; i < 130; i++) put("o" + i, `2025-${String(1 + i % 12).padStart(2, "0")}-${String(1 + i % 28).padStart(2, "0")}`, ["Opener " + String(i).padStart(3, "0")], "Hall " + (i % 9), "Trenton, NJ");
})();
