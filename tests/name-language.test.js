// Language of parts (WCAG 3.1.2): a part or group name still empty in Mongolian shows in English,
// and the page marks it lang="en", so a screen reader reads it with an English voice.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pickName } from "../public/js/data/catalog.js";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("a name in the chosen language keeps that language", () => {
  assert.deepEqual(pickName({ name: { en: "Bridge", mn: "Гүүр" } }, "mn"), { text: "Гүүр", lang: "mn" });
  assert.deepEqual(pickName({ name: { en: "Bridge", mn: "Гүүр" } }, "en"), { text: "Bridge", lang: "en" });
});

test("a name still empty in Mongolian falls back to English and says it is English", () => {
  assert.deepEqual(pickName({ name: { en: "Fittings", mn: "" } }, "mn"), { text: "Fittings", lang: "en" });
  assert.deepEqual(pickName({ name: { en: "Fittings" } }, "mn"), { text: "Fittings", lang: "en" });
  assert.deepEqual(pickName(undefined, "mn"), { text: "", lang: "en" });
});

test("every group and part name in the seed is marked with the language it really is in", () => {
  const { groups } = JSON.parse(read("db/seed/violin.json"));
  for (const item of groups.flatMap((group) => [group, ...group.parts])) {
    const picked = pickName(item, "mn");
    assert.equal(picked.lang, item.name.mn ? "mn" : "en", item.id);
    assert.ok(picked.text, item.id);
  }
});

test("the panel, the parts list and the Assemble steps all show names through pickName", () => {
  for (const file of ["public/js/components/sk-panel.js", "public/js/components/sk-parts-list.js", "public/js/main.js"]) {
    assert.match(read(file), /pickName\(/, file);
  }
  // The step strip puts each name's language on its label and on the name in its status line.
  assert.match(read("public/js/components/sk-assemble-bar.js"), /setName\(this\.statusName/);
});
