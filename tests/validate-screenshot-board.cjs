const assert = require("node:assert/strict");
const fs = require("node:fs");
const html = fs.readFileSync("screenshot-board.html", "utf8");
const js = fs.readFileSync("screenshot-board.js", "utf8");
const cleanup = fs.readFileSync(".github/workflows/cleanup-temporary-screenshots.yml", "utf8");

for (const marker of [
  'id="screenshotUploadForm"',
  'id="screenshotFile"',
  'multiple hidden',
  'id="screenshotSelectedFiles"',
  'id="screenshotDocumentFile"',
  'id="screenshotSelectedDocuments"',
  'id="screenshotFolderInput"',
  'webkitdirectory',
  'id="screenshotGallery"',
  'id="githubToken"',
  'id="connectGithub"',
  'screenshot-board.js'
]) assert.ok(html.includes(marker), "Missing screenshot board UI: " + marker);

for (const marker of [
  'api.github.com',
  'raw.githubusercontent.com',
  'MAX_IMAGE_BYTES=15*1024*1024',
  'MAX_VIDEO_BYTES=120*1024*1024',
  'MAX_IMAGES=10',
  'MAX_VIDEOS=3',
  'MAX_DOCUMENTS=20',
  'screenshotFolderInput',
  'addDocuments(incoming)',
  'MAX_DOCUMENT_BYTES=120*1024*1024',
  'RETENTION_DAYS=7',
  'Copy links for ChatGPT',
  'screenshotVideoFile',
  'record.videos',
  'MEDIA_RELEASE_TAG',
  'uploadReleaseAsset',
  'deleteReleaseAsset',
  'record.attachments',
  'video.preload="none"',
]) {
  assert.ok(js.includes(marker), "Missing GitHub screenshot behavior: " + marker);
}

assert.ok(js.includes('screenshots/') || js.includes('ROOT="screenshots"'), "Uploads must go into the screenshots repository folder.");
assert.ok(js.includes('putFile(path,base64'), "Image bytes must be uploaded to GitHub.");
assert.ok(js.includes('removeFile(path,item.sha'), "Manual delete must remove repository files.");
assert.ok(!js.includes("service_role"), "Browser code must not contain a service role key.");
assert.ok(!js.includes("supabase"), "Screenshot board upload must no longer use Supabase.");

for (const marker of [
  'schedule:',
  'workflow_dispatch:',
  'permissions:',
  'contents: write',
  'Expired screenshot/video files and metadata removed',
  '(?:video|file)',
  '/releases/assets/'
]) assert.ok(cleanup.includes(marker), "Missing expiry cleanup workflow: " + marker);

console.log("GitHub screenshot board checks passed.");
