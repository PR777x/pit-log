// fr2 is Crew Family (linked logs).
(() => { const S = window.__STORE; if (!S) return; S["friendRequests/fr2_me"] = { ...(S["friendRequests/fr2_me"] || { from: "fr2", to: "me", status: "accepted" }), family: "active", familyBy: "fr2" }; 
  // A crew show you weren't at, with their rating, crew, photos and a tour poster (for "Add to my shows").
  S["users/fr1/shows/f9"] = { date: "2016-05-10", lineup: ["Bullet for My Valentine", "Asking Alexandria", "Cane Hill"], venue: "Starland Ballroom", city: "Sayreville, NJ", tour: "Venom", rating: 5, pit: 4, wentWith: ["Oscar"], tagged: [{ uid: "me", handle: "patpit" }], notes: "Their notes", songs: { "Bullet for My Valentine": ["Tears Don't Fall"] }, setlistUrl: "https://www.setlist.fm/x", photos: [{ id: "p1", url: "https://x/p1.jpg", path: "users/fr1/p1.jpg", type: "image" }], poster: { url: "https://x/poster.jpg", path: "users/fr1/poster.jpg" } };
})();
