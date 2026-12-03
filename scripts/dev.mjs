// Starts the whole site on this computer: http://127.0.0.1:8787
// One Worker serves the pages and the API together (same as on Cloudflare). Ctrl+C stops it.
// First the local D1 database is built and filled, and any recordings in db/sounds/
// go into the local R2 bucket.
import { spawn } from "node:child_process";
import { join } from "node:path";
import { buildDatabase, root } from "./db.mjs";
import { uploadSounds } from "./sounds-r2.mjs";

await buildDatabase();
await uploadSounds();

const wrangler = join(root, "node_modules", "wrangler", "bin", "wrangler.js");
const server = spawn(process.execPath, [wrangler, "dev", "--ip", "127.0.0.1", "--port", "8787"], { cwd: root, stdio: "inherit" });
process.on("SIGINT", () => server.kill("SIGINT"));
process.on("SIGTERM", () => server.kill("SIGTERM"));
