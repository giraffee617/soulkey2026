import { test } from "node:test";
import assert from "node:assert/strict";
import { createBottomSheet, contentIsInert } from "../public/js/page/bottom-sheet.js";

// Tiny stand-ins for the DOM pieces the sheet touches (node has EventTarget, not elements).
class FakeElement extends EventTarget {
  dataset = {};
  attributes = {};
  textContent = "";
  inert = false;
  focused = false;
  setAttribute(name, value) { this.attributes[name] = value; }
  focus() { this.focused = true; }
}

class FakeMedia extends EventTarget {
  constructor(matches) { super(); this.matches = matches; }
  flip(matches) { this.matches = matches; this.dispatchEvent(new Event("change")); }
}

const keydown = (key) => Object.assign(new Event("keydown"), { key });

function setup(isSheet = true) {
  const parts = { sheet: new FakeElement(), handle: new FakeElement(), content: [new FakeElement(), new FakeElement()] };
  parts.sheet.dataset.open = "false";
  const media = new FakeMedia(isSheet);
  const controller = createBottomSheet({ ...parts, media, labels: { open: "Show parts", close: "Hide parts" } });
  return { ...parts, media, controller };
}

test("sheet content is hidden from keyboard and screen readers only while the sheet is closed", () => {
  assert.equal(contentIsInert({ isSheet: true, open: false }), true);
  assert.equal(contentIsInert({ isSheet: true, open: true }), false);
  assert.equal(contentIsInert({ isSheet: false, open: false }), false);
});

test("opening the sheet with its handle makes the content reachable again", () => {
  const { handle, content, controller: sheet } = setup();
  assert.ok(content.every((element) => element.inert));
  handle.dispatchEvent(new Event("click"));
  assert.equal(sheet.isOpen(), true);
  assert.equal(handle.attributes["aria-expanded"], "true");
  assert.equal(handle.textContent, "Hide parts");
  assert.ok(content.every((element) => !element.inert));
});

test("Escape closes an open sheet and puts focus back on the handle", () => {
  const { sheet: sheetElement, handle, content, controller: sheet } = setup();
  sheet.setOpen(true);
  sheetElement.dispatchEvent(keydown("Escape"));
  assert.equal(sheet.isOpen(), false);
  assert.equal(sheetElement.dataset.open, "false");
  assert.equal(handle.focused, true);
  assert.ok(content.every((element) => element.inert));
});

test("on a wide screen the side panel is never inert, and Escape leaves it alone", () => {
  const { sheet: sheetElement, handle, content, media, controller: sheet } = setup(false);
  assert.ok(content.every((element) => !element.inert));
  sheet.setOpen(true);
  sheetElement.dispatchEvent(keydown("Escape"));
  assert.equal(sheet.isOpen(), true);
  assert.equal(handle.focused, false);
  media.flip(true);
  sheet.setOpen(false);
  assert.ok(content.every((element) => element.inert));
  media.flip(false);
  assert.ok(content.every((element) => !element.inert));
});

test("the stage hears how much the sheet covers (the handle when closed, all of it when open, nothing as a side panel), and only when it changes", () => {
  const sheetElement = Object.assign(new FakeElement(), { offsetHeight: 480 });
  const handle = Object.assign(new FakeElement(), { offsetHeight: 56 });
  sheetElement.dataset.open = "false";
  const media = new FakeMedia(true);
  const heard = [];
  const sheet = createBottomSheet({ sheet: sheetElement, handle, content: [], media, labels: { open: "Show", close: "Hide" }, onCover: (px) => heard.push(px) });
  sheet.setOpen(true);
  sheet.setLabels({ open: "Харах", close: "Хаах" }); // same cover: not reported again
  media.flip(false);
  assert.deepEqual(heard, [56, 480, 0]);
});

test("changing language relabels the handle, and dispose stops listening", () => {
  const { handle, controller: sheet } = setup();
  sheet.setLabels({ open: "Хэсгүүдийг харах", close: "Хэсгүүдийг хаах" });
  assert.equal(handle.textContent, "Хэсгүүдийг харах");
  sheet.dispose();
  handle.dispatchEvent(new Event("click"));
  assert.equal(sheet.isOpen(), false);
});

// On a phone the open sheet leaves only a strip of stage, where the camera frames the chosen part.
// In Assemble the step strip sat on top of that spot and hid the part, so it steps aside while the
// sheet is open. The rule must live under the same media query as the sheet itself.
test("on a phone the Assemble step strip steps aside while the sheet is open", async () => {
  const { readFile } = await import("node:fs/promises");
  const { SHEET_QUERY } = await import("../public/js/page/bottom-sheet.js");
  const css = await readFile(new URL("../public/css/components.css", import.meta.url), "utf8");
  const block = css.slice(css.indexOf(".assemble-bar[hidden]"), css.indexOf(".assemble-bar__strip"));
  assert.ok(block.includes(`@media ${SHEET_QUERY}`), "the rule sits in the sheet's media query");
  const rule = /\.layout:has\(> \.layout__panel\[data-open="true"\]\) \.assemble-bar \{([^}]*)\}/.exec(block);
  assert.ok(rule, "the strip has a rule for the open sheet");
  assert.match(rule[1], /visibility:\s*hidden/, "hidden from Tab and screen readers");
  assert.match(rule[1], /opacity:\s*0/);
  assert.doesNotMatch(rule[1], /\b(display|top|height|margin)\s*:/, "no layout change, only opacity and transform");
});
