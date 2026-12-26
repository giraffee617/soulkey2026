# Soul Key

An interactive 3D violin for beginners. Rotate it, take it apart, pluck and bow the open strings, and learn what every part does, in English and Mongolian.

Web class final project, 2026. See [PLAN.md](PLAN.md) for the full plan and [CHANGELOG-AI.md](CHANGELOG-AI.md) for the AI use log.

## Run it on your computer

You need Node.js 22.13 or newer.

```
npm install
npm run dev
```

Then open http://127.0.0.1:8787. One Worker serves both the site and the API at that address (try `/api/health`, `/api/instruments/violin`, `/api/instruments/violin/parts` and `/api/instruments/violin/parts/bridge`).

`npm install` also copies Three.js into `public/vendor/three/` (the import map loads it from there, so there is no bundler).

## Curtain intro

On the first visit a velvet curtain with the Soul Key title covers the page. Scrolling (about two screens) opens it, the camera turns from the violin's head to face it, and the panel slides in. "Skip intro" is always there. The intro never plays with reduced motion, or when the page is opened on a part link such as `#/part/bridge`.

To see it again (for a demo, say), open the site in a private window, or run this in the browser's DevTools console and reload:

```
localStorage.removeItem("soulkey.introSeen")
```

The pieces: `js/components/sk-intro.js` (the scroll and the "Skip intro" button), `js/scene/curtain.js` (the curtain, one WebGL shader), `js/scene/intro-camera.js` (the camera path) and `js/page/intro-timeline.js` (when it plays and what each stretch of the scroll does).

## How the server is organised

One Cloudflare Worker (a modular monolith) serves the site from `public/` and the API from `server/`. The API has four modules, and each one is split into the same three files:

| Module | What it serves |
| --- | --- |
| `server/modules/instruments/` | The instrument, its groups and the parts inside each group, with texts and sources |
| `server/modules/play/` | The open strings and the recorded sounds |
| `server/modules/assemble/` | The build order (taking apart is the same list backwards) |
| `server/modules/challenge/` | Live Challenge halls: the question bank, the game rules (`hall-game.js`) and one Durable Object per hall (`challenge-hall.js`, with `hall.repository.js` for its storage) |

| File | Job |
| --- | --- |
| `*.controller.js` | Request in, JSON out |
| `*.service.js` | The rules (in `server/rules.js`). If a record fails them, nothing is shown |
| `*.repository.js` | The only file that talks to the database (D1) or the media bucket (R2) |

Everything is asked for under one instrument, for example `/api/instruments/violin/parts/bridge`. A part of another instrument asked for under the violin is a 404, so the violin page can never show piano parts.

## Database (D1)

The tables are in `db/migrations/`: instruments, part groups, parts, part texts, part sources, open strings and sounds. Every table carries `instrument_id`, and the foreign keys use it. CHECK rules refuse other languages than English and Mongolian, links that are not https, empty English names, a pitch of 0 Hz and unknown techniques.

The content is `db/seed/violin.json`: the violin, its groups, the parts inside each group (names, texts in EN and MN, sources), the open strings and the sounds. `db/seed/violin-evidence.json` keeps the quotes that back each English fact. Another instrument would be one more file next to it.

`npm run dev` builds and fills a local copy every time it starts. After editing the JSON, restart `npm run dev` (or run `npm run db:local`).

For the real Cloudflare database (this creates the tables and loads the content; only on purpose):

```
npm run db:remote
```

## Assemble mode

The Assemble tab takes the violin apart: every part floats away from its place, and a step strip (Apart, then one step per group in the build order the API gives, `/api/instruments/violin/assembly`) puts the groups back. Tap any step to jump there, or use the arrows or the Left, Right, Home and End keys. Drag to rotate the floating parts, click one to read about it. How far each part floats is measured from the model itself (`js/scene/assembly-motion.js`), so a bought model works too as long as its parts keep their ids.

## Concert hall echo (Rust to WebAssembly)

Every note gets a concert hall around it. A Module Worker (`js/workers/echo-worker.js`) builds the echo once, away from the main thread, and `js/audio/hall-echo.js` puts it between the sound output and the speakers. The echo's settings live in `js/audio/echo-recipe.js`.

The echo is built in Rust (`echo-rs/`) compiled to WebAssembly. Until that is compiled, the worker uses the same recipe in JavaScript, so the site always has its echo. To compile it (needs [Rust](https://rustup.rs)):

```
rustup target add wasm32-unknown-unknown
cargo install wasm-pack
npm run build:echo
```

This writes `echo_rs.js` and `echo_rs_bg.wasm` into `public/js/workers/echo-wasm/`; commit them so the live site uses WebAssembly too. `npm run test:echo-rs` checks that the Rust builder gives the same samples as the JavaScript one (both are compared with `tests/fixtures/hall-echo-reference.txt`). After changing the settings, run `node scripts/echo-fixture.mjs` to update that file.

## Sounds (R2)

Play mode's recorded string sounds live in the R2 media bucket `soulkey-media`, under `sounds/`. The list of sounds (one pluck and one bow for each open string, with credits) is the `sounds` list in `db/seed/violin.json`. The API serves it at `/api/instruments/violin/sounds`, with a `url` only for sounds already uploaded, and each recording at `/api/instruments/violin/sounds/:sound`. Strings without a recording keep their synthesized sound.

Put recordings in `db/sounds/` (file names in its README). `npm run dev` uploads them to a local bucket every time it starts, or run `npm run sounds:local`.

R2 is off for now (no recordings yet), so the server lists every sound without a `url` and the site synthesizes them. To turn it on, enable R2 in the Cloudflare dashboard and add the bucket to `wrangler.jsonc` (the steps are in a comment there). Then create the bucket once and upload:

```
npx wrangler r2 bucket create soulkey-media
npm run sounds:upload:remote
```

## Check before every commit

```
npm run check
npm test
```

`check` guards the plan's rules: part ids, only repository files talking to the database, both languages, no raw colors outside `tokens.css`, no id selectors, motion only on transform and opacity, and cleanup in every component.

## Evidence for the report

`npm run evidence` opens the site in Chromium and prints the measurements PLAN.md asks for as Markdown tables: frame gaps while the intro is scrolled, memory (JS heap after garbage collection, DOM nodes, event listeners) after opening and closing parts 20 times, how long the main thread is busy when the echo is built on it versus in the echo Worker, the echo build time in JavaScript versus WebAssembly (5 runs, median) and layout shift on the first load (desktop and phone, first and return visit). It only reads the site; nothing changes.

```
npm install --no-save playwright && npx playwright install chromium   (once)
npm run dev                                                            (in one terminal)
npm run evidence -- --show > evidence.md                               (in another)
```

`--show` opens a real window, so the frame times come from your computer's graphics card (headless Chromium may draw without one, and then every frame is slow). `--url https://soulkey.shop` measures the live site instead. The WebAssembly row stays empty until `npm run build:echo` has compiled the Rust builder. The pure number helpers are in `scripts/evidence-stats.mjs` and tested in `tests/evidence-stats.test.js`.

## Folders

| Folder | What lives there |
| --- | --- |
| `public/` | The site: HTML, CSS layers, JS modules, the 3D model |
| `public/js/components/` | `sk-*` Web Components |
| `public/js/framework/` | Signals, store, hash router |
| `public/js/scene/` | Three.js scene and the stand-in violin |
| `public/js/data/` | Interface text (EN and MN) and the loaders for the API's JSON (catalog, part texts, open strings, sounds) |
| `public/js/page/` | Page behaviour that `main.js` wires up: the bottom sheet, the panel scroll and the intro timeline |
| `public/js/audio/` | Play mode sound: pluck and bow voices, the hall echo, and the sound bank |
| `public/js/workers/` | The echo Module Worker and the compiled WebAssembly echo builder |
| `server/` | The API: `index.js` (routes), `http.js`, `rules.js` and the four modules |
| `db/migrations/` | D1 tables with their foreign keys and rules |
| `db/seed/` | The content: `violin.json`, and the evidence for each fact |
| `db/sounds/` | Recordings to upload into R2 (see its README) |
| `scripts/` | Dev server, database build, Three.js vendoring, sound upload, model converter, structure checks, evidence for the report |
| `tests/` | Unit tests (`node --test`); `tests/helpers/test-db.js` runs the real migration and seed in an in-memory database |
| `echo-rs/` | Rust source of the echo builder (wasm-pack) |
| `wrangler.jsonc` | The one Worker: site files, D1 and R2 |

## 3D model

The site loads `public/models/violin.glb`. The rule for any model: every top-level node is named with a part id from `db/seed/violin.json`. Parts drawn on another part's texture point at that part (`PART_HOSTS` in `js/scene/violin-model.js`). If the model fails to load, the stand-in violin appears instead.

The violin is the "Realistic violin" Blender model, converted with [Blender](https://www.blender.org) 4.2 or newer:

```
blender -b -P scripts/model/convert-blend-violin.py -- <uploads_files_2252524_realistic-violin.blend>
```

It maps the model's pieces to the part ids, simplifies the heaviest ones, adds the nut, saddle, soundpost and bass bar as simple shapes, lines the inside of the back and ribs with a dark material (so the f-holes look like openings), turns and scales the violin to 59 cm with the scroll up, and keeps the bow from the current `violin.glb` (a second path after the `.blend` file takes the bow from another GLB).

The bow comes from the earlier free 3DS model, converted with:

```
node scripts/model/convert-free-violin.mjs <folder with VIOLIN_L.3DS and its JPGs>
```

The source files are not committed. A bought model can replace `violin.glb` as long as its nodes keep the part id names.

## Deploy (needs a Cloudflare account)

The whole site is one Worker called `soulkey`:

```
npx wrangler login
npm run deploy
```

It answers at https://soulkey.shop and https://www.soulkey.shop (the `routes` in `wrangler.jsonc`). The domain is registered at Spaceship, whose nameservers point to Cloudflare (gracie and johnny `.ns.cloudflare.com`), so Cloudflare makes the DNS records and the certificate when you deploy.

On Cloudflare's dashboard (Workers Builds, connected to GitHub), the Root directory is empty (the project root) and dependencies are installed, because `npm install` also copies Three.js into `public/vendor/`.
