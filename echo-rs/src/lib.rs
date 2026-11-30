//! Concert hall echo builder in Rust, compiled to WebAssembly with wasm-pack (Week 8).
//!
//! It follows exactly the same steps as `frontend-pages/public/js/audio/echo-recipe.js`,
//! so the JavaScript and WebAssembly builders give the same echo. The settings stay in that
//! JavaScript file and arrive here as arguments, so there is one place to tune the hall.

use wasm_bindgen::prelude::*;

const LN_1000: f64 = 6.907_755_278_982_137; // 60 dB

/// The settings of one echo, the same names as `HALL_ECHO` in echo-recipe.js.
#[derive(Clone, Copy, Debug)]
pub struct Hall {
    pub length_seconds: f64,
    pub decay_seconds: f64,
    pub pre_delay_seconds: f64,
    pub bright_start_hz: f64,
    pub bright_end_hz: f64,
    pub seed: u32,
}

/// The seed for the right channel, so left and right are different noise (that gives width).
pub fn right_seed(seed: u32) -> u32 {
    seed ^ 0x9e37_79b9
}

/// Number of samples in the echo, and where the sound starts after the gap.
pub fn echo_size(sample_rate: f64, hall: &Hall) -> (usize, usize) {
    let total = (hall.length_seconds * sample_rate).round() as usize;
    let start = (hall.pre_delay_seconds * sample_rate).round() as usize;
    (total, start.min(total))
}

/// xorshift32: a tiny random number recipe that gives the same numbers in JS and in Rust.
fn next_state(mut x: u32) -> u32 {
    x ^= x << 13;
    x ^= x >> 17;
    x ^ (x << 5)
}

/// One-pole low-pass amount for a cutoff frequency (1 = keeps every high sound).
fn low_pass_amount(hz: f64, sample_rate: f64) -> f64 {
    1.0 - (-2.0 * std::f64::consts::PI * hz / sample_rate).exp()
}

/// Fills one channel. `out` must be `total` samples long; the gap before `start` stays silent.
pub fn fill_channel(out: &mut [f32], sample_rate: f64, hall: &Hall, seed: u32) {
    let (total, start) = echo_size(sample_rate, hall);
    let fade = (-LN_1000 / (hall.decay_seconds * sample_rate)).exp();
    let bright_start = low_pass_amount(hall.bright_start_hz, sample_rate);
    let bright_end = low_pass_amount(hall.bright_end_hz, sample_rate);
    let span = (total - start) as f64;
    let mut state = seed;
    let mut level = 1.0_f64;
    let mut low = 0.0_f64;
    for (i, sample) in out.iter_mut().enumerate().take(total).skip(start) {
        state = next_state(state);
        let noise = state as f64 / 2_147_483_648.0 - 1.0;
        let amount = bright_start + (bright_end - bright_start) * ((i - start) as f64 / span);
        low += amount * (noise - low);
        *sample = (low * level) as f32;
        level *= fade;
    }
}

/// Builds the echo. Returns the left channel followed by the right channel in one array
/// (JavaScript receives it as one Float32Array and splits it in half).
#[wasm_bindgen]
pub fn build_hall_echo(
    sample_rate: f64,
    length_seconds: f64,
    decay_seconds: f64,
    pre_delay_seconds: f64,
    bright_start_hz: f64,
    bright_end_hz: f64,
    seed: u32,
) -> Vec<f32> {
    let hall = Hall { length_seconds, decay_seconds, pre_delay_seconds, bright_start_hz, bright_end_hz, seed };
    let (total, _) = echo_size(sample_rate, &hall);
    let mut both = vec![0.0_f32; total * 2];
    let (left, right) = both.split_at_mut(total);
    fill_channel(left, sample_rate, &hall, seed);
    fill_channel(right, sample_rate, &hall, right_seed(seed));
    both
}
