// Keyboard moves for the Assemble step strip (Week 4, keyboard first).
// Pure function, easy to test: which step comes after a key press, or null when the key does nothing.
// Steps run from 0 (all apart) to total (the whole violin). Arrows stop at the ends, they don't wrap,
// because "after the last step" is not "the first step again" when you build something.
export function nextStep(key, built, total) {
  if (total < 1 || built < 0 || built > total) return null;
  switch (key) {
    case "ArrowRight":
      return built < total ? built + 1 : null;
    case "ArrowLeft":
      return built > 0 ? built - 1 : null;
    case "Home":
      return built === 0 ? null : 0;
    case "End":
      return built === total ? null : total;
    default:
      return null;
  }
}
