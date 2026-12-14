// On a phone the info panel is a bottom sheet that covers the lower part of the stage. The camera
// frames what it looks at in the part of the stage that is still visible: the projection is cut
// as if the stage ended at the sheet's top edge, and the rest of the canvas, under the sheet,
// simply shows more of the scene below. Nothing is resized, so opening the sheet never relayouts.
const MIN_VISIBLE = 0.25; // never squeeze the view into less than a quarter of the stage

// width and height: the stage in CSS pixels. insetBottom: how many of its bottom pixels are covered.
// Returns the camera aspect for the visible part, its height, and the arguments for
// camera.setViewOffset (null when nothing is covered).
export function insetView(width, height, insetBottom = 0) {
  const covered = Math.min(Math.max(0, Number(insetBottom) || 0), height * (1 - MIN_VISIBLE));
  const visibleHeight = height - covered;
  return {
    aspect: width / visibleHeight,
    visibleHeight,
    offset: covered > 0 ? [width, visibleHeight, 0, 0, width, height] : null,
  };
}
