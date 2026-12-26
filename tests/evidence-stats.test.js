import { test } from "node:test";
import assert from "node:assert/strict";
import { frameGaps, layoutShiftScore, markdownTable, median, percentile, summarizeGaps, toMiB } from "../scripts/evidence-stats.mjs";

test("median of an odd and an even number of runs, in any order", () => {
  assert.equal(median([9, 4, 6, 5, 30]), 6); // 5 echo builds: one slow run does not move it
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.equal(median([]), null);
});

test("95th percentile uses the nearest rank", () => {
  const values = Array.from({ length: 20 }, (_, i) => i + 1); // 1 to 20
  assert.equal(percentile(values, 0.95), 19);
  assert.equal(percentile([7], 0.95), 7);
});

test("frame times become gaps, and gaps over 50 ms count as stutters", () => {
  const gaps = frameGaps([0, 16.7, 33.4, 50.1, 130.1, 146.8]);
  assert.equal(gaps.length, 5);
  const summary = summarizeGaps(gaps);
  assert.equal(summary.frames, 5);
  assert.equal(summary.medianMs, 16.7);
  assert.equal(summary.maxMs, 80);
  assert.equal(summary.longGaps, 1);
});

test("layout shift leaves out shifts that came right after the visitor's input", () => {
  const score = layoutShiftScore([
    { value: 0.01, hadRecentInput: false },
    { value: 0.5, hadRecentInput: true },
    { value: 0.0042, hadRecentInput: false },
  ]);
  assert.equal(score, 0.014);
  assert.equal(layoutShiftScore([]), 0);
});

test("bytes to MiB and rows to a Markdown table", () => {
  assert.equal(toMiB(3 * 1024 * 1024 + 512 * 1024), 3.5);
  assert.equal(markdownTable([["What", "Result"], ["Frames", 12]]), "| What | Result |\n| --- | --- |\n| Frames | 12 |");
});
