// Gloss: what the varnish and the strings reflect (PLAN.md, Light and sparkle: "glossy strings and
// varnish when rotating"). Without something to reflect, a shiny surface only shows the small
// highlight of each light, so the metal strings looked dull grey and the varnish flat.
// This is a tiny dark theatre made of a few glowing panels where the stage's lights are: the lamp
// above (the spotlight), a gold rim light behind and a faint strip of footlights in front.
// It is drawn once at load into an environment map (PMREMGenerator), never per frame. The room
// stays still while the camera orbits, so the reflections glide over the wood and the strings as
// you rotate. The room is mostly black, so the stage stays dark and only the shine changes.
import * as THREE from "three";

// How far the panels are from the violin. Only their angle matters to a reflection, so any
// distance inside the capture camera's far plane (100) does.
export const ROOM_RADIUS = 60;

// Directions from the violin, matching the lights in stage-scene.js (rim behind, footlights in front).
const RIM_DIRECTION = [-40, 20, -60];
const FOOTLIGHT_DIRECTION = [0, -12, 60];

// The panels, as plain numbers (tested without a graphics card).
// lamp: where the spotlight's lamp is. color is a palette key (tokens.css); strength brightens it.
export function glossPanels(lamp) {
  const at = (direction) => new THREE.Vector3(...direction).normalize().multiplyScalar(ROOM_RADIUS);
  return [
    { name: "lamp", position: at(lamp), width: 26, height: 26, color: "beam", strength: 5 },
    { name: "rim", position: at(RIM_DIRECTION), width: 6, height: 44, color: "highlight", strength: 2.5 },
    { name: "footlights", position: at(FOOTLIGHT_DIRECTION), width: 70, height: 4, color: "beam", strength: 1.2 },
  ];
}

// The share of the whole sphere around the violin a flat panel covers (in steradians, about).
export function panelSolidAngle({ position, width, height }) {
  return (width * height) / position.lengthSq();
}

// The room as a Three.js scene: black, with one glowing rectangle per panel, each facing the violin.
export function buildGlossRoom(panels, palette) {
  const room = new THREE.Scene();
  room.background = new THREE.Color(0x000000);
  for (const panel of panels) {
    const color = new THREE.Color(palette[panel.color]).multiplyScalar(panel.strength);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(panel.width, panel.height), new THREE.MeshBasicMaterial({ color }));
    mesh.name = panel.name;
    mesh.position.copy(panel.position);
    mesh.lookAt(0, 0, 0); // a plane's front (+Z) turns to face the violin
    room.add(mesh);
  }
  return room;
}

function disposeRoom(room) {
  room.traverse((object) => {
    object.geometry?.dispose();
    object.material?.dispose();
  });
}

// Draws the room once into an environment map for `renderer`. Returns the render target: put its
// texture in scene.environment and dispose it with the stage.
export function createGlossEnvironment(renderer, { lamp, palette }) {
  const room = buildGlossRoom(glossPanels(lamp), palette);
  const generator = new THREE.PMREMGenerator(renderer);
  const target = generator.fromScene(room, 0.02);
  generator.dispose();
  disposeRoom(room);
  return target;
}
