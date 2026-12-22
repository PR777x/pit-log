// How likely a typed name is a given crew member (src/18-names.js).
const fs = require("fs"), path = require("path"), assert = require("assert"), src = f => fs.readFileSync(path.join(__dirname, "../src", f), "utf8");
const act = src("12-activity-crew-profiles.js"), i = act.indexOf("function lev(a, b)"), lev = act.slice(i, act.indexOf("\n}", i) > 0 && act.slice(i, i + 600).indexOf("\nfunction") < 0 ? act.indexOf("\n}", i) + 2 : i + act.slice(i).indexOf("\nfunction"));
const body = src("18-names.js"), upto = body.slice(0, body.indexOf("// Typed names, most likely first."));
const { nameScore, NAME_LIKELY, NICKS } = new Function(lev + "\n" + upto + "\nreturn { nameScore, NAME_LIKELY, NICKS };")();
const f = (name, handle = "zzz") => ({ name, handle });
const likely = [["Robert Smith", "Rob"], ["Robert Smith", "Bob"], ["Robert Smith", "Bobby"], ["Bob Smith", "Robbie"], ["Bobby Smith", "Robert"], ["Bill Jones", "Will"], ["William Jones", "Billy"], ["Stacie Ray", "Stacy"], ["Stacie Ray", "Stace"], ["Kate Lin", "Katherine"], ["Katie Lin", "Cathy"], ["Mike Orr", "Michael O"],
  ["Mike Orr", "michael orr"], ["Tony Vega", "Anthony"], ["Peggy Hall", "Margaret"], ["Jack Dunn", "John"], ["Liz Shaw", "Beth"], ["Dick Poe", "Rick"], ["Jose Cruz", "Joseph"], ["José Cruz", "Jose"], ["Corey Miller", "Miller"], ["Corey Miller", "Cory"], ["Pat Reeves", "PR"], ["", "Corey", "corey_metal"], ["DJ", "Bob", "bobby_pit"], ["Ken Wu", "@kenwu", "kenwu"], ["Christopher Lee", "Topher"], ["Jonathon Hale", "Jonathan"]];
for (const [name, typed, h] of likely) assert.ok(nameScore(f(name, h), typed) >= NAME_LIKELY, `${typed} should look like ${name || h}: ${nameScore(f(name, h), typed)}`);
const not = [["Robert Smith", "Bob Jones"], ["Robert Smith", "Rachel"], ["Mike Orr", "Mark"], ["Stacie Ray", "Tracy"], ["Ken Wu", "Dad"], ["Dan Poe", "Dana"], ["Corey Miller", "Bacon"], ["Ann Lee", "Dan"]];
for (const [name, typed] of not) { const s = nameScore(f(name), typed); if (name === "Dan Poe") { assert.ok(s < .85, "Dana isn't ticked for Dan"); continue; } assert.ok(s < NAME_LIKELY, `${typed} shouldn't look like ${name}: ${s}`); }
const s = (a, b) => nameScore(f(a), b); assert.ok(s("Robert Smith", "Robert") > s("Robert Smith", "Bob") && s("Robert Smith", "Bob") > s("Robert Smith", "Robret") && s("Robert Smith", "Bob S") > s("Robert Smith", "Robert"), "order");
console.log(`names ok (${NICKS.length} name groups)`);
