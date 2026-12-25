import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { glossPanels, panelSolidAngle, buildGlossRoom, ROOM_RADIUS } from "../public/js/scene/gloss-room.js";

const LAMP = [0, 90, 70]; // the spotlight's lamp in stage-scene.js
const PALETTE = { beam: "#fff0d0", highlight: "#c9a24d" };

test("glossPanels puts the lamp panel where the spotlight's lamp is, and every panel at the room's radius", () => {
  const panels = glossPanels(LAMP);
  const lamp = panels.find((panel) => panel.name === "lamp");
  const towardLamp = new THREE.Vector3(...LAMP).normalize();
  assert.ok(lamp.position.clone().normalize().distanceTo(towardLamp) < 1e-9);
  for (const panel of panels) {
    assert.ok(Math.abs(panel.position.length() - ROOM_RADIUS) < 1e-9, panel.name);
    assert.ok(panel.strength > 0 && panel.width > 0 && panel.height > 0, panel.name);
    assert.ok(panel.color in PALETTE, `${panel.name} uses a palette color`);
  }
});

test("the room stays mostly dark: the panels cover a small part of the sphere around the violin", () => {
  const covered = glossPanels(LAMP).reduce((sum, panel) => sum + panelSolidAngle(panel), 0);
  assert.ok(covered / (4 * Math.PI) < 0.05, `panels cover ${(covered / (4 * Math.PI) * 100).toFixed(1)}% of the sphere`);
});

test("buildGlossRoom makes one black room with a glowing panel per entry, each facing the violin", () => {
  const panels = glossPanels(LAMP);
  const room = buildGlossRoom(panels, PALETTE);
  assert.ok(room.background.equals(new THREE.Color(0x000000)));
  assert.equal(room.children.length, panels.length);
  for (const [i, mesh] of room.children.entries()) {
    const panel = panels[i];
    assert.equal(mesh.name, panel.name);
    // The plane's front (+Z) points back at the middle, where the violin is.
    const front = new THREE.Vector3(0, 0, 1).applyQuaternion(mesh.quaternion);
    const toMiddle = mesh.position.clone().negate().normalize();
    assert.ok(front.dot(toMiddle) > 0.999, `${panel.name} faces the violin`);
    // The color comes from the palette, brightened by the panel's strength.
    const expected = new THREE.Color(PALETTE[panel.color]).multiplyScalar(panel.strength);
    assert.ok(mesh.material.color.equals(expected), `${panel.name} color`);
  }
});
