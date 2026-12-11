// Camera path of the scroll intro (PLAN.md, Experience flow, steps 3 to 5): it starts close on
// the violin's head (scroll and pegs) from the side, then turns to face the violin and zooms
// out to the overview. Works for any model whose parts use the plan's ids.
import * as THREE from "three";

const HEAD_PARTS = ["scroll", "pegbox", "pegs"];
const START = {
  distance: 30,
  theta: THREE.MathUtils.degToRad(100), // around the violin: 0 is straight in front, 90 is its side
  phi: THREE.MathUtils.degToRad(78), // from straight above: a little above the head, looking down
};

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

// Center of the violin's head, or null while the model has no head parts yet.
export function headPoint(parts) {
  const box = new THREE.Box3();
  HEAD_PARTS.forEach((id) => {
    const part = parts.get(id);
    if (!part) return;
    part.updateWorldMatrix(true, true);
    box.expandByObject(part);
  });
  return box.isEmpty() ? null : box.getCenter(new THREE.Vector3());
}

// k 0 to 1 → { target, position } for the camera. At 1 it is the overview, straight in front.
export function introPose(k, head, overview) {
  const e = easeInOut(Math.min(1, Math.max(0, k)));
  const target = head.clone().lerp(overview.target, e);
  // Zoom by ratio, not by distance, so the pull back feels even from close up to far away.
  const distance = START.distance * (overview.distance / START.distance) ** e;
  const spherical = new THREE.Spherical(
    distance,
    THREE.MathUtils.lerp(START.phi, Math.PI / 2, e),
    THREE.MathUtils.lerp(START.theta, 0, e),
  );
  return { target, position: target.clone().add(new THREE.Vector3().setFromSpherical(spherical)) };
}
