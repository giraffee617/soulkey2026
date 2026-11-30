// Module Worker (Week 7): builds the concert hall echo away from the main thread,
// so the page never freezes while the echo is made.
// In: { id, sampleRate }. Out: { id, sampleRate, engine, ms, left, right } (buffers moved, not copied),
// or { id, error } when building failed.
import { pickEchoBuilder, timedBuild } from "../audio/echo-engines.js";

const builder = pickEchoBuilder();

self.addEventListener("message", async ({ data }) => {
  const { id, sampleRate } = data ?? {};
  try {
    const echo = timedBuild(await builder, sampleRate);
    self.postMessage({ id, ...echo }, [echo.left.buffer, echo.right.buffer]);
  } catch (error) {
    self.postMessage({ id, error: String(error?.message ?? error) });
  }
});
