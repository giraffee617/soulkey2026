// Compiles the Rust echo builder (echo-rs/) to WebAssembly with wasm-pack (Week 8).
// Output: frontend-pages/public/js/workers/echo-wasm/ (echo_rs.js and echo_rs_bg.wasm),
// which the echo Worker loads. Commit that folder so the live site uses WebAssembly too.
//
// Needs Rust (https://rustup.rs), the WebAssembly target and wasm-pack, once:
//   rustup target add wasm32-unknown-unknown
//   cargo install wasm-pack
import { spawnSync } from "node:child_process";
import { rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "frontend-pages", "public", "js", "workers", "echo-wasm");

const version = spawnSync("wasm-pack", ["--version"], { encoding: "utf8" });
if (version.status !== 0) {
  console.error("wasm-pack was not found. Install it once with `cargo install wasm-pack`,");
  console.error("and the target with `rustup target add wasm32-unknown-unknown`, then run this again.");
  process.exit(1);
}

const build = spawnSync(
  "wasm-pack",
  ["build", "echo-rs", "--release", "--target", "web", "--no-typescript", "--no-pack", "--out-dir", outDir, "--out-name", "echo_rs"],
  { cwd: root, stdio: "inherit" },
);
if (build.status !== 0) process.exit(build.status ?? 1);

// wasm-pack adds a .gitignore that hides the output from git; the site needs these files committed.
await rm(join(outDir, ".gitignore"), { force: true });
console.log(`WebAssembly echo builder written to ${outDir}`);
