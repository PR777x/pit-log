// fr2 is Crew Family (linked logs).
(() => { const S = window.__STORE; if (!S) return; S["friendRequests/fr2_me"] = { ...(S["friendRequests/fr2_me"] || { from: "fr2", to: "me", status: "accepted" }), family: "active", familyBy: "fr2" }; })();
