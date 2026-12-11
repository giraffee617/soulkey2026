// The curtain and scroll intro (PLAN.md, Experience flow): when it plays, and what each
// stretch of the scroll does. Pure functions, so the timing is tested without a browser.
//
// progress 0 to 1 is how far the visitor has scrolled through the intro (about two screens):
//   curtain  0 → 1 while the velvet curtain opens
//   title    1 → 0 while the title and sheet music fade away
//   camera   0 → 1 while the camera turns from the violin's head to face it and zooms out
//   settle   0 → 1 while the violin settles on the left and the panel slides in
export const INTRO_DONE_AT = 0.995;

const SEEN_KEY = "soulkey.introSeen";

const clamp01 = (value) => Math.min(1, Math.max(0, value));
const stretch = (progress, from, to) => clamp01((progress - from) / (to - from));
const smooth = (t) => t * t * (3 - 2 * t);

export function introPhases(progress) {
  const p = clamp01(Number(progress) || 0);
  return {
    curtain: smooth(stretch(p, 0.02, 0.4)),
    title: 1 - smooth(stretch(p, 0, 0.22)),
    camera: stretch(p, 0.28, 0.86),
    settle: smooth(stretch(p, 0.8, 0.99)),
  };
}

// The full intro plays on the first visit only, never with reduced motion, and not when the
// visitor arrives on a link to one part (#/part/bridge): they came to see that part.
export function shouldPlayIntro({ seen, reducedMotion, partLink }) {
  return !seen && !reducedMotion && !partLink;
}

// Storage can be unavailable (private mode). Then the intro simply plays again next time.
export function introSeen(storage = globalThis.localStorage) {
  try {
    return storage?.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

export function rememberIntroSeen(storage = globalThis.localStorage) {
  try {
    storage?.setItem(SEEN_KEY, "1");
  } catch {
    // Nothing to do: the intro shows once more on the next visit.
  }
}
