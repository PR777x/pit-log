// The step that closes users/{uid} to the crew, as it would be typed into firestore.rules. NOT live: see tools/later/close-account-record.md.
// rules.test.js tries it on a copy of the rules; functions/test.js checks that the page and this file say the same.
exports.NOW = `      // Your crew only. Everyone else sees the small card at profiles/{uid}.
      allow read: if signedIn() && (me() == uid || friends(me(), uid));`;
exports.LATER = `      // Only its owner. The crew read users/{uid}/meta/crewCard, everyone else the small card at profiles/{uid}.
      allow read: if signedIn() && me() == uid;`;
