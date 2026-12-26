// Small number helpers for `npm run evidence` (PLAN.md, "Evidence for the report").
// Pure functions, so they are tested without a browser (tests/evidence-stats.test.js).

const round1 = (value) => Math.round(value * 10) / 10;

export function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

// Nearest rank percentile: the value that `share` (0 to 1) of the values are at or below.
export function percentile(values, share) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil(share * sorted.length));
  return sorted[rank - 1];
}

// Times of animation frames (ms, in order) to the gaps between them.
export function frameGaps(times) {
  const gaps = [];
  for (let i = 1; i < times.length; i++) gaps.push(times[i] - times[i - 1]);
  return gaps;
}

// A gap over 50 ms is a stutter people notice (the same line Chrome uses for a long task).
export const LONG_GAP_MS = 50;

export function summarizeGaps(gaps) {
  return {
    frames: gaps.length,
    medianMs: gaps.length ? round1(median(gaps)) : null,
    p95Ms: gaps.length ? round1(percentile(gaps, 0.95)) : null,
    maxMs: gaps.length ? round1(Math.max(...gaps)) : null,
    longGaps: gaps.filter((gap) => gap > LONG_GAP_MS).length,
  };
}

// Cumulative layout shift: the sum of shifts that did not follow the visitor's own input.
// (Chrome's newer score keeps only the worst 5 second window; on a first load the two agree.)
export function layoutShiftScore(entries) {
  const total = entries.filter((entry) => !entry.hadRecentInput).reduce((sum, entry) => sum + entry.value, 0);
  return Math.round(total * 1000) / 1000;
}

const KIB = 1024;
export const toMiB = (bytes) => Math.round((bytes / (KIB * KIB)) * 100) / 100;

// Rows of cells to a Markdown table; the first row is the header.
export function markdownTable(rows) {
  const line = (cells) => `| ${cells.map((cell) => String(cell ?? "")).join(" | ")} |`;
  const [header, ...body] = rows;
  return [line(header), line(header.map(() => "---")), ...body.map(line)].join("\n");
}
