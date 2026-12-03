// The concert hall echo recipe (PLAN.md: "Concert hall echo on every sound").
// The echo is an "impulse": what one short clap sounds like in a big hall. It is stereo noise that
// starts after a short gap, fades until it is 60 dB quieter after `decaySeconds`, and gets darker
// as it fades, because walls and air soak up high sounds faster than low ones.
// A ConvolverNode then gives every note that same hall around it.
//
// echo-rs/src/lib.rs follows exactly the same steps (Week 8), so the JavaScript and WebAssembly
// builders give the same echo. tests/fixtures/hall-echo-reference.txt holds sample values that
// both are tested against.

// Design choices, tuned by ear. Change them here; the Rust builder receives them as arguments.
export const HALL_ECHO = Object.freeze({
  lengthSeconds: 2.4,
  decaySeconds: 2.0,
  preDelaySeconds: 0.02,
  brightStartHz: 8000,
  brightEndHz: 1200,
  seed: 20261130,
});

const LN_1000 = Math.log(1000); // 60 dB

// The seed for the right channel, so left and right are different noise (that gives width).
export const rightSeed = (seed) => (seed ^ 0x9e3779b9) >>> 0;

// Number of samples in the echo, and where the sound starts after the gap.
export function echoSize(sampleRate, settings = HALL_ECHO) {
  return {
    total: Math.round(settings.lengthSeconds * sampleRate),
    start: Math.round(settings.preDelaySeconds * sampleRate),
  };
}

// xorshift32: a tiny random number recipe that gives the same numbers in JS and in Rust.
const nextState = (x) => {
  x = (x ^ (x << 13)) >>> 0;
  x = (x ^ (x >>> 17)) >>> 0;
  return (x ^ (x << 5)) >>> 0;
};

// One-pole low-pass amount for a cutoff frequency (1 = keeps every high sound).
const lowPassAmount = (hz, sampleRate) => 1 - Math.exp((-2 * Math.PI * hz) / sampleRate);

function fillChannel(out, sampleRate, settings, seed) {
  const { total, start } = echoSize(sampleRate, settings);
  const fade = Math.exp(-LN_1000 / (settings.decaySeconds * sampleRate));
  const brightStart = lowPassAmount(settings.brightStartHz, sampleRate);
  const brightEnd = lowPassAmount(settings.brightEndHz, sampleRate);
  const span = total - start;
  let state = seed >>> 0;
  let level = 1;
  let low = 0;
  for (let i = start; i < total; i++) {
    state = nextState(state);
    const noise = state / 2147483648 - 1;
    const amount = brightStart + (brightEnd - brightStart) * ((i - start) / span);
    low += amount * (noise - low);
    out[i] = low * level;
    level *= fade;
  }
}

// Builds the echo in JavaScript. Returns two Float32Arrays of the same length.
export function buildHallEcho(sampleRate, settings = HALL_ECHO) {
  const { total } = echoSize(sampleRate, settings);
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  fillChannel(left, sampleRate, settings, settings.seed);
  fillChannel(right, sampleRate, settings, rightSeed(settings.seed));
  return { left, right };
}
