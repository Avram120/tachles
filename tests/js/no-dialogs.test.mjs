import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

// Ruling 5: no browser dialogs (confirm/alert/prompt) anywhere in the app's client or admin screens.
// Comments are stripped first, so a word in a comment doesn't count; "//" inside a URL is kept.
const strip = (s) => s.replace(/<!--[\s\S]*?-->/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");

test("no confirm( / alert( / prompt( calls in the app", () => {
  const dir = new URL("../../app/js/", import.meta.url);
  const files = fs.readdirSync(dir).filter((f) => /^client.*\.js$/.test(f)).map((f) => new URL(f, dir));
  for (const f of ["js/pulse-model.js", "js/publish-ui.js", "index.html", "messages.html", "client.html"]) files.push(new URL("../../app/" + f, import.meta.url));
  assert.ok(files.length >= 9);
  for (const f of files) {
    const hit = strip(fs.readFileSync(f, "utf8")).match(/(?<![\w$])(?:confirm|alert|prompt)\s*\(/);
    assert.equal(hit, null, String(f) + ": " + (hit && hit[0]));
  }
  assert.ok(strip("x(); // confirm(1)\n/* alert(2) */ fetch('https://a')").includes("https://a"));
  assert.match(strip("if (!confirm('x')) return;"), /confirm\(/);
});
