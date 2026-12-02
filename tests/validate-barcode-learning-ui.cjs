const fs = require("node:fs");
const assert = require("node:assert/strict");

const html = fs.readFileSync("barcode-learning.html", "utf8");
const js = fs.readFileSync("barcode-learning.js", "utf8");
const css = fs.readFileSync("barcode-learning.css", "utf8");

for (const id of ["profileChooser", "verifiedProfilesSection", "verifiedProfilesList", "learnCreateEntry", "learnCreateProfileOpen", "learnProfiles", "learnCreatePanel"]) {
  assert.match(html, new RegExp('id="' + id + '"'), "missing #" + id);
}
assert.match(html, /Choose a validated profile/);
assert.match(html, /Create New Profile/);
assert.match(js, /let desired=preferred\|\|linkedPriceProfile\|\|"";/, "profiles should not auto-select on normal page load");
assert.match(js, /if\(entry\)entry\.hidden=view!=="choose";/, "create-profile entry should only appear on chooser");
assert.match(js, /child===entry/, "view controller should preserve the create-profile entry on chooser");
assert.match(css, /\.create-profile-entry/);
console.log("Barcode Learning profile landing checks passed.");
