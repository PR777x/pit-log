# Later: close the account record to the crew

**Not live. Nothing here runs by itself.** Build 183 made everything ready; this page is the last step.

Today the rules let everyone in someone's crew read their whole account record (`users/{uid}`): every setting, bucket list,
follows, hidden suggestions, time zone. Since build 183 the app no longer needs that. It reads a short card the server keeps for
the crew, `users/{uid}/meta/crewCard`, with only the fields named in `crewCard` in `functions/privacy.js`. This step takes the old way away.

## The change

In `firestore.rules`, inside `match /users/{uid}`, replace

```
      // Your crew only. Everyone else sees the small card at profiles/{uid}.
      allow read: if signedIn() && (me() == uid || friends(me(), uid));
```

with

```
      // Only its owner. The crew read users/{uid}/meta/crewCard, everyone else the small card at profiles/{uid}.
      allow read: if signedIn() && me() == uid;
```

Nothing else changes. `tests/rules/rules.test.js` already tries exactly this on a copy of the rules, every time it runs (the two
texts are in `tests/rules/later.js`): crew and strangers can't read the record, crew can read the card, strangers can't, the owner
reads both, and the rules that look at someone's settings themselves (top 5, public copies) still work.

## Who still reads another person's record

| Reader | Reads it? | If this is switched on |
|---|---|---|
| App, build 183 and newer | Only when there's no card yet or the card is refused | Nothing changes, as long as every account has a card |
| App, build 182 and older, still open or cached on a phone | Yes, for every crew mate | See below |
| `/classic/` | Yes, for every crew mate, and it never updates itself | See below. It already can't open crew mates' shows ("Their log isn't shared with you yet") |
| `u/` pages, `tour/`, lazy parts (admin, share) | No | Nothing |
| Server functions, maintenance jobs | Yes, but rules don't apply to them | Nothing |
| The rules themselves (`levelOf`) | Yes, and rules may always look | Nothing |

### What breaks if it's switched on too early

On an older build or `/classic/`, each crew mate falls back to what was on their crew request, which can be years old:

- Old name and photo; no bio, background, top bands or favorite venue, no "Interested" on tours.
- Their privacy choices are unknown. Older builds show their counts on the Crew list and profile as if stats were public. (The shows are trimmed by the server either way, so nothing else private shows.) They also appear in the tag list even if they turned tags off; the server still won't alert them.
- "Not me" answers and "show me as @username" are unknown. If the person using the old build shares "Who you went with" publicly, their public copies can name someone who said no, or show "First L." for someone who picked their username. **This is the one that matters: it puts something in public.**
- Error reports ("friend profile listen: permission-denied") from every open of an old build.

On build 183 and newer, an account without a card shows the old name, "Loading…" and no numbers until its card is made.

## What has to be true first

1. Build 183 or newer has been live for a while. Suggested: 30 days. The site loads the newest build on every normal open; only a phone that was offline or never closed the app stays behind.
2. GitHub, Actions, Maintenance, task `crew-copies` ends with `RESULT check {...}` showing `noCrewCard: 0` and `crewCardWrong: 0`. (It makes missing cards first. The nightly job does the same.)
3. In the same line, `olderApp` counts the people who have never opened build 183 or newer. It should be only accounts that don't use the app any more. It goes by the newest build someone opened, so it can't see a second phone that stayed behind. It also can't see `/classic/`.
4. `/classic/` is decided: taken down, or it's fine that crew mates there show with old names. This page can't be switched on without one of the two.
5. No errors with "friend profile" from build 183 or newer in Admin, Health for a week.

## Switching it on

1. Run the `crew-copies` task and check point 2 once more.
2. Make the change above in `firestore.rules` and push. The rules tests run before the rules go live.
3. Open the app with an account that has crew: names, photos, bios and a crew mate's private stats are right.
4. Watch Admin, Health for "friend profile" errors for a few days. Each one names the build it came from.

## Undoing it

Put the two old lines back and push (rules only). It works again within a minute or so, for every version. Nothing was moved or deleted, so there's nothing to restore.

If build 183 itself is ever undone: its rules, functions and app belong together, so take out the whole commit. Phones that still
run 183 are then refused the card and read the account record again, by themselves. Cards already made stay behind unused; before
bringing 183 back, run `crew-copies` first, so nobody is shown by an old card.
