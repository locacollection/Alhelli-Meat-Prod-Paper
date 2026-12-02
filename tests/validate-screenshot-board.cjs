const assert = require("node:assert/strict");
const fs = require("node:fs");
const html = fs.readFileSync("screenshot-board.html", "utf8");
const js = fs.readFileSync("screenshot-board.js", "utf8");
const sql = fs.readFileSync("supabase/reference-screenshots.sql", "utf8");

for (const marker of [
  'id="screenshotUploadForm"',
  'id="screenshotFile"',
  'id="screenshotGallery"',
  'id="screenshotLoginForm"',
  'screenshot-board.js'
]) assert.ok(html.includes(marker), "Missing screenshot board UI: " + marker);

for (const marker of [
  'temporary-reference-screenshots',
  'createSignedUrl',
  'Copy link for ChatGPT',
  'signInWithPassword',
  'expires_at',
  '86400',
  'MAX_BYTES'
]) assert.ok(js.includes(marker), "Missing screenshot board behavior: " + marker);

for (const marker of [
  'ENABLE ROW LEVEL SECURITY',
  'reference_screenshots_select_own',
  'reference_screenshots_insert_own',
  'reference_screenshots_delete_own',
  'public = false'
]) assert.ok(sql.includes(marker), "Missing private storage policy: " + marker);

assert.ok(!js.includes("service_role"), "Browser code must not contain a service role key.");
console.log("Screenshot reference board checks passed.");
