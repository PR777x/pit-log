// Extra tickets, chats, cancelled shows and a crew show Ticketmaster doesn't list (for nights.js).
(() => { const S = window.__STORE; if (!S) return; const d = n => { const x = new Date(); x.setDate(x.getDate() + n); return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0"); };
  S["users/fr1/shows/ex1"] = { date: d(12), lineup: ["Spare Ticket Band"], venue: "Union Transfer", city: "Philadelphia, PA", addedAt: Date.now() - 9e6, extra: { n: 1, note: "GA floor", at: Date.now() - 60000, to: [] } };
  S["users/fr1/shows/off1"] = { date: d(20), lineup: ["Cancelled Band"], venue: "Reverb", city: "Reading, PA", addedAt: Date.now() - 9e6, cancelled: { status: "cancelled", at: Date.now() - 120000, src: "tm" } };
  S["users/fr1/shows/diy1"] = { date: d(9), lineup: ["Basement Band"], venue: "The Church Basement", city: "Philadelphia, PA", addedAt: Date.now() - 9e6, ticketUrl: "https://example.org/show" };
  S["users/me/shows/mine1"] = { date: d(25), lineup: ["My Headliner"], venue: "Franklin Music Hall", city: "Philadelphia, PA", wentWith: [], photos: [], merch: [] };
  S["users/me/shows/mine2"] = { date: d(30), lineup: ["Gone Band"], venue: "TLA", city: "Philadelphia, PA", wentWith: [], photos: [], merch: [], cancelled: { status: "cancelled", at: Date.now(), src: "tm" } };
  S["users/me/shows/mine4"] = { date: d(41), lineup: ["Moved Band"], venue: "TLA", city: "Philadelphia, PA", wentWith: [], photos: [], merch: [], cancelled: { status: "moved", to: d(90), at: Date.now(), src: "tm" } };
  S["users/me/shows/mine3"] = { date: d(40), lineup: ["Hand Marked"], venue: "TLA", city: "Philadelphia, PA", wentWith: [], photos: [], merch: [] };
  S["chats/c1"] = { date: d(12), lineup: ["Spare Ticket Band"], venue: "Union Transfer", city: "Philadelphia, PA", members: ["fr1", "me", "zz"], names: { fr1: "dana", me: "pat", zz: "zed_pit" }, by: "fr1", last: { uid: "zz", h: "zed_pit", text: "Doors at 6", at: Date.now() - 1000 } };
  S["chats/c1/m/a"] = { uid: "", sys: true, text: "@dana added you", at: Date.now() - 5000 }; S["chats/c1/m/b"] = { uid: "zz", handle: "zed_pit", text: "Doors at 6 https://example.org/x?a=1&b=2 <img src=x onerror=alert(1)>", at: Date.now() - 1000 };
  S["users/me/activity/r1"] = { type: "reply", from: "fr1", owner: "fr1", ownerHandle: "dana", fromHandle: "dana", show: { id: "ex1", date: d(12), lineup: ["Spare Ticket Band"] }, text: "Same!", read: false, at: Date.now() };
  S["showComments/fr1__ex1/c/k1"] = { uid: "fr1", handle: "dana", text: "Rude comment", at: 1 };
})();
