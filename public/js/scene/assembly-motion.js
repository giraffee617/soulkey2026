// Assemble mode motion: the parts float away from their places and come back one build step
// (a group of parts from the API) at a time. Only each part's position changes (a transform);
// nothing is created per frame. Without animation (reduced motion) the parts jump.
// Works for any model whose top-level parts carry the plan's part ids.
import * as THREE from "three";

const MOVE_MS = 900;
const STAGGER_MS = 140; // between steps that move together, so groups leave and return one after another
// How far parts float out: across and along the violin by their distance from the middle, and forward
// or back by how far in front they sit, so stacked parts (strings, fingerboard, top, ribs, back) form layers.
const SPREAD = { across: 1.6, along: 0.45, depth: 0.8 };
// The Assemble camera looks from the front, turned towards the bass side and a little from above,
// so the layers fan out from left (back, bow) to right (top, fingerboard, strings).
export const ASSEMBLE_DIRECTION = new THREE.Vector3(-Math.sin(0.66), 0.22, Math.cos(0.66)).normalize();
const FIT_MARGIN = 1.12;
const BAR_ROOM = 0.06; // aim a little higher, so the parts sit below the step buttons at the top

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

function worldBox(object) {
  object.updateWorldMatrix(true, true);
  return new THREE.Box3().setFromObject(object);
}

// Part id -> how far (in the part's parent space) it moves when the violin is fully taken apart.
export function explodedOffsets(parts) {
  const boxes = new Map();
  const whole = new THREE.Box3();
  parts.forEach((part, id) => {
    const box = worldBox(part);
    if (box.isEmpty()) return;
    boxes.set(id, box);
    whole.union(box);
  });
  const offsets = new Map();
  if (whole.isEmpty()) return offsets;
  const middle = whole.getCenter(new THREE.Vector3());
  const size = whole.getSize(new THREE.Vector3());
  const depthScale = (size.y * SPREAD.depth) / Math.max(size.z, 1e-6);
  boxes.forEach((box, id) => {
    const center = box.getCenter(new THREE.Vector3());
    const worldOffset = new THREE.Vector3(
      (center.x - middle.x) * SPREAD.across,
      (center.y - middle.y) * SPREAD.along,
      (box.max.z - middle.z) * depthScale,
    );
    const parent = parts.get(id).parent;
    const local = parent
      ? parent.worldToLocal(center.clone().add(worldOffset)).sub(parent.worldToLocal(center.clone()))
      : worldOffset;
    offsets.set(id, local);
  });
  return offsets;
}

// Camera target and position that fit `box` (every part where it comes to rest) on the stage, from ASSEMBLE_DIRECTION.
export function assemblyView(box, aspect, fov) {
  if (!box || box.isEmpty()) return null;
  const size = box.getSize(new THREE.Vector3());
  const target = box.getCenter(new THREE.Vector3()).add(new THREE.Vector3(0, size.y * BAR_ROOM, 0));
  const turn = Math.atan2(ASSEMBLE_DIRECTION.x, ASSEMBLE_DIRECTION.z);
  const width = Math.abs(size.x * Math.cos(turn)) + Math.abs(size.z * Math.sin(turn));
  const depth = Math.abs(size.x * Math.sin(turn)) + Math.abs(size.z * Math.cos(turn));
  const halfHeight = Math.tan(THREE.MathUtils.degToRad(fov / 2));
  const halfWidth = halfHeight * aspect;
  const distance = Math.max(size.y * (0.5 + BAR_ROOM) / halfHeight, width / 2 / halfWidth) * FIT_MARGIN + depth / 3;
  return { target, position: target.clone().addScaledVector(ASSEMBLE_DIRECTION, distance) };
}

export class AssemblyMotion {
  constructor({ animate = true } = {}) {
    this.animate = animate;
    this.parts = new Map();
    this.home = new Map();
    this.offsets = new Map();
    this.amount = new Map(); // part id -> 0 (in place) to 1 (fully apart)
    this.moves = new Map();
    this.stepOf = new Map(); // part id -> index of its build step
    this.built = null; // steps in place, or null outside Assemble (every part in place)
  }

  // The violin's parts, all in place. Measures how far each one floats out.
  setParts(parts) {
    this.moves.clear();
    this.parts = parts;
    this.home = new Map([...parts].map(([id, part]) => [id, part.position.clone()]));
    this.offsets = explodedOffsets(parts);
    this.amount = new Map([...parts.keys()].map((id) => [id, 0]));
    this.goTo({ instant: true });
  }

  // The build steps from the API, in build order: [{ group, parts: [part ids] }].
  setSteps(steps) {
    this.stepOf = new Map();
    steps.forEach((step, index) => step.parts.forEach((id) => this.stepOf.set(id, index)));
    this.goTo({ instant: true });
  }

  // built: how many steps are in place (0 means fully apart), or null to put every part back.
  setBuilt(built, now = performance.now(), { instant = false } = {}) {
    this.built = built;
    this.goTo({ now, instant });
  }

  // Where a part should end up: 0 in place, 1 apart.
  targetOf(id) {
    if (this.built === null) return 0;
    const index = this.stepOf.get(id);
    return index === undefined || index < this.built ? 0 : 1;
  }

  goTo({ now = 0, instant = false }) {
    const changing = [...this.parts.keys()].filter((id) => this.targetOf(id) !== (this.moves.get(id)?.to ?? this.amount.get(id)));
    // Taking apart starts with the last step, putting together with the first.
    const order = [...new Set(changing.map((id) => this.stepOf.get(id) ?? 0))].sort((a, b) => a - b);
    changing.forEach((id) => {
      const to = this.targetOf(id);
      const rank = order.indexOf(this.stepOf.get(id) ?? 0);
      const delay = (to === 1 ? order.length - 1 - rank : rank) * STAGGER_MS;
      this.moves.set(id, { from: this.amount.get(id), to, start: now + delay });
    });
    if (instant || !this.animate) this.settle();
  }

  // Moves the parts for this frame. Returns true while any part still moves.
  step(now) {
    this.moves.forEach((move, id) => {
      const t = THREE.MathUtils.clamp((now - move.start) / MOVE_MS, 0, 1);
      this.place(id, move.from + (move.to - move.from) * easeInOut(t));
      if (t === 1) this.moves.delete(id);
    });
    return this.moves.size > 0;
  }

  // Finishes every move at once.
  settle() {
    this.moves.forEach((move, id) => this.place(id, move.to));
    this.moves.clear();
  }

  place(id, amount) {
    const part = this.parts.get(id);
    const offset = this.offsets.get(id);
    this.amount.set(id, amount);
    if (part && offset) part.position.copy(this.home.get(id)).addScaledVector(offset, amount);
  }

  // How far (in world space) a part moves between now and `amount`, or null if it never moves.
  worldShift(id, amount) {
    const part = this.parts.get(id);
    const offset = this.offsets.get(id);
    if (!part || !offset) return null;
    const local = offset.clone().multiplyScalar(amount - this.amount.get(id));
    if (!part.parent) return local;
    part.parent.updateWorldMatrix(true, false);
    const from = part.position.clone();
    return part.parent.localToWorld(from.clone().add(local)).sub(part.parent.localToWorld(from));
  }

  // The part's box where it will come to rest, for the camera to fly to while it is still moving.
  restingBox(id) {
    const part = this.parts.get(id);
    if (!part) return null;
    const box = worldBox(part);
    const shift = this.worldShift(id, this.moves.get(id)?.to ?? this.amount.get(id));
    return shift ? box.translate(shift) : box;
  }

  // The box around every part where it will come to rest, for the camera to fit.
  restingBounds() {
    const bounds = new THREE.Box3();
    this.parts.forEach((part, id) => bounds.union(this.restingBox(id)));
    return bounds;
  }
}
