// Extra old shows so the Shows list has 5+ years with shows (year stepper, drop-down, one-list mode).
(() => { const S = window.__STORE; if (!S) return;
  [["y1", "2017-05-02", "Polaris"], ["y2", "2016-04-09", "Thornhill"], ["y3", "2010-08-27", "Miss May I"], ["y4", "2009-03-14", "Underoath"], ["y5", "2006-11-03", "Norma Jean"], ["y6", "2006-07-21", "Zao"]]
    .forEach(([id, date, band]) => { S["users/me/shows/" + id] = { date, lineup: [band], venue: "Crocodile Rock Cafe", city: "Allentown, PA", photos: [], merch: [] }; }); })();
