// Accessibility pass (PLAN.md, Schedule week 4): screen reader users jump between headings,
// so the page has one level-one heading, the site name, and every screen below it starts at h2.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("the page has exactly one h1, the site name", () => {
  const html = read("public/index.html");
  const h1s = html.match(/<h1\b[^>]*>[^<]*<\/h1>/g) ?? [];
  assert.equal(h1s.length, 1);
  assert.match(h1s[0], />Soul Key<\/h1>/);
});

test("no component makes a second h1", () => {
  for (const file of readdirSync(new URL("../public/js/components/", import.meta.url))) {
    if (!file.endsWith(".js")) continue;
    assert.doesNotMatch(read(`public/js/components/${file}`), /["']h1["']/, file);
  }
});

test("each Challenge screen starts at h2, never skipping a level under the h1", () => {
  // Entry, lobby, question and podium are separate cards; only one shows at a time.
  assert.doesNotMatch(read("public/js/components/sk-challenge.js"), /make\(\s*["']h3["']/);
});
