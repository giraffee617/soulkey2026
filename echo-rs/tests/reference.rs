// Checks that the Rust builder gives the same echo as the JavaScript one.
// The settings and the expected samples come from tests/fixtures/hall-echo-reference.txt,
// written from the JavaScript builder by `node scripts/echo-fixture.mjs`.
// Run with `cargo test` inside echo-rs (works without the WebAssembly target).

use echo_rs::{build_hall_echo, echo_size, Hall};

const FIXTURE: &str = include_str!("../../tests/fixtures/hall-echo-reference.txt");

struct Reference {
    sample_rate: f64,
    hall: Hall,
    total: usize,
    samples: Vec<(usize, f32, f32)>,
}

fn read_reference() -> Reference {
    let mut settings = std::collections::HashMap::new();
    let mut samples = Vec::new();
    for line in FIXTURE.lines().filter(|line| !line.is_empty() && !line.starts_with('#')) {
        let parts: Vec<&str> = line.split_whitespace().collect();
        match parts.as_slice() {
            [name, value] => {
                settings.insert(name.to_string(), value.parse::<f64>().unwrap());
            }
            [index, left, right] => samples.push((index.parse().unwrap(), left.parse().unwrap(), right.parse().unwrap())),
            _ => panic!("unexpected fixture line: {line}"),
        }
    }
    let get = |name: &str| *settings.get(name).unwrap_or_else(|| panic!("fixture has no {name}"));
    Reference {
        sample_rate: get("sampleRate"),
        hall: Hall {
            length_seconds: get("lengthSeconds"),
            decay_seconds: get("decaySeconds"),
            pre_delay_seconds: get("preDelaySeconds"),
            bright_start_hz: get("brightStartHz"),
            bright_end_hz: get("brightEndHz"),
            seed: get("seed") as u32,
        },
        total: get("total") as usize,
        samples,
    }
}

fn build(reference: &Reference) -> Vec<f32> {
    let h = reference.hall;
    build_hall_echo(reference.sample_rate, h.length_seconds, h.decay_seconds, h.pre_delay_seconds, h.bright_start_hz, h.bright_end_hz, h.seed)
}

#[test]
fn same_length_as_javascript() {
    let reference = read_reference();
    assert_eq!(echo_size(reference.sample_rate, &reference.hall).0, reference.total);
    assert_eq!(build(&reference).len(), reference.total * 2);
}

#[test]
fn same_samples_as_javascript() {
    let reference = read_reference();
    let both = build(&reference);
    let (left, right) = both.split_at(reference.total);
    assert!(!reference.samples.is_empty());
    for &(index, want_left, want_right) in &reference.samples {
        assert!((left[index] - want_left).abs() < 1e-6, "left[{index}] = {}, JavaScript has {want_left}", left[index]);
        assert!((right[index] - want_right).abs() < 1e-6, "right[{index}] = {}, JavaScript has {want_right}", right[index]);
    }
}

#[test]
fn silent_gap_then_a_fading_tail() {
    let reference = read_reference();
    let both = build(&reference);
    let (left, _) = both.split_at(reference.total);
    let (_, start) = echo_size(reference.sample_rate, &reference.hall);
    assert!(left[..start].iter().all(|&s| s == 0.0));
    let loudest = |part: &[f32]| part.iter().fold(0.0_f32, |max, s| max.max(s.abs()));
    let tenth = reference.total / 10;
    assert!(loudest(&left[start..start + tenth]) > 100.0 * loudest(&left[reference.total - tenth..]));
}
