# Soul Key (Соль түлхүүр): web project plan

This file is the source of truth for every scheduled Claude run. Read it fully before changing anything.
The same plan lives in the Claude project doc "Soul Key (Соль түлхүүр): web project plan".

## Overview

Soul Key is an interactive 3D violin website for beginners: a violin on the left you can rotate, zoom, pluck and bow, and an elegant panel on the right that explains every part.

* **Name:** Soul Key (Соль түлхүүр). It sounds like both soul and sol. Sol is G, the violin's lowest string, and the treble clef is the G clef. The site is the key that opens the violin.
* **Logo:** a treble clef shaped like a key.
* **Audience:** beginners and people who love classical music.
* **Business goal:** sell it later to classical music lovers. This semester it is the web class final project.
* **Feeling:** dressing up to see Tchaikovsky at the theatre. Woody, rich, sparkly and elegant, with a 2000s glossy classical mood.

## Scope this semester

Demo due mid December 2026 (exact date to confirm).

In scope:

* 3D violin and bow: rotate, zoom, click any part to learn about it
* Parts that separate and reassemble (only if the bought model has ready parts; until then a stand-in model with the same part ids)
* Pluck and bow the 4 open strings only: G, D, A, E
* Concert hall echo on every sound
* Curtain and scroll intro
* English and Mongolian
* Works on desktop and phone
* Challenge (added Dec 16): live quiz with no accounts, like Kahoot. Create a hall (4-letter code) or join one with a nickname; the host starts once 2 or more are in; 10 questions of 15 seconds (5 notes drawn on a treble staff, 5 composer questions), 4 choices, 500 to 1000 points for a right answer (faster is more), leaderboard after each question, podium at the end

Out of scope for now: finger notes, scales, the 7 notes lesson, accounts, payments, background music that plays by itself. Later for Challenge: composer portraits (Maralgua adds public domain pictures; the bank already has an `image` field) and 10-second listening questions (needs recordings whose license allows it).

## Experience flow

Intro, driven by scroll (about two screens):

1. Closed burgundy velvet curtain, a faint sepia sheet music layer, the Soul Key title in the script font.
2. Scrolling opens the curtain with a silky ripple.
3. Camera is close on the violin head (scroll and pegs) from the side, lit by the spotlight.
4. Scrolling turns the head to face forward, zooms out and rotates the violin.
5. The violin settles on the left and the panel slides in on the right: Explore mode.

Rules: a "Skip intro" button is always visible. The full intro plays on the first visit only. With reduced motion, go straight to Explore.

Three modes (tabs at the top), so a drag never means two things:

| Mode | Drag does | Click or tap does |
| --- | --- | --- |
| Explore | Rotates the violin | Selects a part and opens its info |
| Assemble | Rotates the floating parts | Selects a floating part and opens its info |
| Play | Bows the string under the pointer | Plucks a string |

In Play, the camera locks to a player's view of the strings.

## Interaction rules

| Action | Desktop | Phone | Keyboard |
| --- | --- | --- | --- |
| Rotate | Drag | One finger drag | Arrow keys |
| Zoom | Scroll wheel | Pinch | + and - |
| Select a part | Click the part or the parts list | Tap the part or the parts list | Tab through the parts list, Enter |
| Pluck (Play) | Click a string | Tap a string | 1 to 4 for G, D, A, E |
| Bow (Play) | Drag across a string near the bridge | Swipe across a string | Hold Shift + 1 to 4 |

* Selecting a part: the camera flies to it, the part glows gold, the panel opens.
* Pluck and bow: the string vibrates, the note name shows, a tiny shimmer or rosin dust appears.
* Desktop layout: violin left 60%, panel right 40%. Phone: violin fills the screen, panel slides up as a bottom sheet.
* Parts list groups: Body, Neck and scroll, Fittings, Inside, Bow.

## Visual style

The page uses Maralgua's **Manor palette**, made fresh (Dec 16, her choice "light panel"): the dark wood only behind the violin and in the header, a light champagne reading panel with espresso text and wine labels, and a clean metallic gold built from the champagne (the card's brown antique gold looked dirty).

| Palette token | Hex | Used for |
| --- | --- | --- |
| `--manor-wood` | #150C0C | Stage behind the violin, header (wood brown) |
| `--manor-ivory` | #F8EFE2 | The info panel and the phone's parts sheet (champagne lifted to paper) |
| `--manor-champagne` | #EACEAA | Text on dark, raised chips and placeholders on the panel |
| `--manor-espresso-deep` | #34150F | Text on the light panel |
| `--manor-espresso` | #5E3417 | Raised dark surfaces |
| `--manor-gold` / `-light` / `-deep` | #C9A24D / #F4E2B4 / #8E6A24 | Gold leaf: hairlines, corner flourishes, chosen chips, the brand |
| `--manor-wine` / `-light` | #3A1014 / #5E1F1A | Active mode tab, curtain, labels on the light panel |
| | #7A3E1B | Stand-in violin wood (not part of the page palette) |

The light panel is one attribute, `data-surface="light"`, which gives the same role tokens (`--text`, `--surface`, `--accent-text`, `--hairline`...) their light values, so components need no colors of their own. All text reads at 4.5:1 or better. Gold fills use `--gold-foil`, and gold and velvet controls get a soft sheen on hover and once when chosen (transform only; none with reduced motion).

Fonts: fancy titles in English only use Great Vibes. Everything else, including all Mongolian text and Mongolian titles, uses Arial, Helvetica, sans-serif.

Light and sparkle: one spotlight from above with a soft cone; gold dust drifting mostly inside the beam; glossy strings and varnish when rotating; shimmer on pluck; rosin dust following the bow; sparkle burst when assembly completes. All decorative effects turn off with reduced motion.

Elegant info table: no boxes or grid lines; small gold labels in spaced capitals; cream Arial values; thin gold hairlines that fade at both ends; rows fade in one after another; small gold flourishes at the panel corners.

## Part content

One id per part, shared by the 3D model, the server data and the URL (`#/part/bridge`).

All part data (names, groups, info table text, sources, open strings, sounds) lives in the D1 database. Its source file is `db/seed/violin.json` (instrument > groups > parts), loaded by `npm run db:local` or `npm run db:remote`. The site gets it as JSON from `GET /api/instruments/violin` and, for the info panel, every part's texts at once from `GET /api/instruments/violin/parts` (one request per visit, kept by the browser with an ETag). Nothing about the parts is hard-coded in the frontend.

| Group | Parts (id) |
| --- | --- |
| Body | top, back, ribs, f-holes, purfling, end-button |
| Neck and scroll | neck, scroll, pegbox, pegs, nut, fingerboard |
| Fittings | bridge, tailpiece, fine-tuners, chinrest, saddle, string-g, string-d, string-a, string-e |
| Inside | soundpost, bass-bar |
| Bow | stick, hair, frog, screw, tip |

Table rows for every part: name (EN and MN), what it does, made of, where it sits, fun fact (hidden if none), sources (folded).

Source rules: official sources only, every fact double checked against a second source, every fact keeps its link. Claude writes Mongolian from English; Maralgua checks violin terms. Never invent Mongolian violin terms: Mongolian part names come from violin.mn ("Хийл хөгжмийн эд ангийн нэршил", chosen by Maralgua, kept as a source on each part it names); for a part the page does not name, the Russian term used in Mongolian (Maralgua's choice, Dec 25), from Yamaha's Russian violin guide and the Great Russian Encyclopedia, kept as sources; anything with no source stays empty (the Fittings group name for now). A Mongolian text exists only where its English fact exists and says the same thing (`npm test` checks this).

## Tech stack by lecture

| Lecture | Job in Soul Key |
| --- | --- |
| W1 UI/UX | Goal first, most important facts first, parts list for recognition over recall |
| W2 CSS architecture | `@layer`, semantic and component tokens, container queries, visible focus states |
| W3 Rendering and animation | Only transform and opacity for UI motion, scroll timeline intro, View Transitions, reduced motion, DevTools traces as proof |
| W4 Web Components | `sk-*` custom elements: attributes in, events out, cleanup in `disconnectedCallback` |
| W5 Tiny framework | ES modules, no bundler, signals and store, hash router |
| W6 Runtime and state | One status value, ignore stale results, AbortController cleanup, size limited cache |
| W7 Web Workers | Module Worker builds the concert hall echo at load time |
| W8 WebAssembly | Echo builder in Rust, compiled with wasm-pack, runs in that Worker |
| W9 Cloudflare | One Worker (modular monolith) serving the site and the API, D1 database, R2 sounds, KV settings, Durable Object live audience counter |

Three.js is loaded through an import map from `public/vendor/three/` (copied from npm by `npm run vendor`), so there is no bundler.

## Architecture

A modular monolith: one Cloudflare Worker serves the site (`public/`) and the API (`/api/...`) from the same address, so there is one deploy and no CORS.

```
soulkey2026/
├─ public/                         the site (static files)
│  ├─ index.html                   import map for Three.js
│  ├─ css/                         tokens, base, components (@layer)
│  ├─ js/
│  │  ├─ framework/                signals, store, router
│  │  ├─ data/                     loaders for the API's JSON, interface text
│  │  ├─ components/               sk-stage, sk-panel, sk-parts-list, sk-mode-tabs, sk-lang-switch
│  │  ├─ scene/                    violin, camera, lights
│  │  ├─ audio/                    pluck, bow, echo, sound bank
│  │  ├─ page/                     page behaviour main.js wires up: bottom sheet, panel scroll, intro timeline
│  │  └─ workers/                  echo-worker.js
│  └─ vendor/three/                generated, not committed
├─ server/                         the API
│  ├─ index.js                     routes: /api/* to the modules, everything else to public/
│  ├─ http.js                      JSON answers, 404s, the router
│  ├─ rules.js                     the checks every record must pass
│  └─ modules/
│     ├─ instruments/              instrument > groups > parts, texts, sources
│     ├─ play/                     open strings, recorded sounds (R2)
│     ├─ assemble/                 build and take-apart order
│     └─ challenge/                live halls: question bank (D1), game rules (hall-game.js), one Durable Object per hall
├─ db/
│  ├─ migrations/                  D1 tables, foreign keys and CHECK rules
│  ├─ seed/                        violin.json (the content), evidence for each fact, challenge/bank.json
│  └─ sounds/                      recordings to upload into R2
├─ echo-rs/                        Rust source for the hall echo
├─ scripts/                        dev, db, vendor, check, sounds, model converter
├─ tests/
├─ wrangler.jsonc                  the one Worker: assets, D1, Durable Objects (R2 when there are recordings)
├─ CHANGELOG-AI.md                 log of every Claude run
└─ package.json
```

Each module has three layers, named by file:

| File | Job |
| --- | --- |
| `*.controller.js` | Request in, JSON out. No SQL, no rules |
| `*.service.js` | The rules. A record that fails them is not shown; a part asked for under the wrong instrument is a 404 |
| `*.repository.js` | The only file that talks to D1 (or R2). Every query names the instrument |

API routes:

| Route | Module |
| --- | --- |
| `GET /api/instruments` | instruments |
| `GET /api/instruments/:instrument` (groups with their parts) | instruments |
| `GET /api/instruments/:instrument/parts` (every part with texts and sources, ETag) | instruments |
| `GET /api/instruments/:instrument/parts/:part` | instruments |
| `GET /api/instruments/:instrument/strings` | play |
| `GET /api/instruments/:instrument/sounds` and `/sounds/:sound` | play |
| `GET /api/instruments/:instrument/assembly` | assemble |
| `POST /api/challenge/halls` (a new hall and its 10 questions) | challenge |
| `GET /api/challenge/halls/:code` (does it exist, which phase) | challenge |
| `GET /api/challenge/halls/:code/socket` (the live WebSocket) | challenge |

Challenge stays light on purpose: each hall is one Durable Object that holds the players' WebSockets with the hibernation API (it sleeps between messages and costs nothing), the clock is one alarm, the game rules are plain functions in `hall-game.js` (tested without a server), and players only receive what they may see (never the right answer before the reveal). In the browser, Challenge hides the stage and the panel and the 3D stage draws no frames at all until you come back.

Database rules: every table carries `instrument_id`, and the foreign keys use it, so a part can only belong to a group of the same instrument. CHECKs refuse other languages than `en` and `mn`, non-https sources, empty English names, pitches of 0 Hz and unknown techniques. `npm run check` makes sure only repository files run SQL.

## Performance, memory and accessibility

* One particle system with a fixed, reused set of particles; nothing created per frame.
* Render only when something changes; pause when the tab is hidden.
* Pixel ratio capped at 2, lower on phones.
* Curtain ripple is a shader, not a cloth simulation.
* Dispose Three.js objects when a component is removed.
* Every 3D action has a keyboard and parts list path. Visible gold focus ring. Reduced motion skips the intro and decoration.

Evidence for the report: frame gaps during the intro, memory after opening and closing parts 20 times, main thread time with and without the echo Worker, echo build time JS versus WebAssembly (5 runs, median), layout shift on first load.

## Schedule

1. Foundation (Nov 19 to Nov 25): monorepo, Pages and API Worker running, tokens and layers, stand-in violin, Explore mode with rotate, zoom and click.
2. Content and sound (Nov 26 to Dec 2): D1 part texts EN and MN, elegant table, parts list, router, Play mode pluck and bow, sounds in R2, echo Worker with Rust to WebAssembly.
3. Intro and effects (Dec 3 to Dec 9): curtain and scroll intro, Assemble mode, spotlight, dust, gloss, rosin, KV settings, live audience counter. Model bought by Dec 3.
4. Model, proof, deploy (Dec 10 to Dec 14): swap in the bought model, collect evidence, accessibility pass, deploy, report. Demo Dec 15 (to confirm).

## Rules for scheduled Claude runs

1. Read this plan first. If a change goes against it, stop and write the question in the pull request instead of guessing.
2. One focus per run: one schedule item, or one bug, finished and checked. Don't mix unrelated changes.
3. Change only what the task needs. Don't add features, labels or content beyond the plan, and don't remove anything else.
4. Keep the folder structure, part ids and tokens exactly as written here.
5. Clean, reusable code: small modules, one reason to change per file.
6. Run `npm run check` and `npm test` before finishing.
7. Add an entry to `CHANGELOG-AI.md`: date, branch, what changed, why, which files.
8. Never commit secrets.
9. Every run works on its own branch `claude/daily-YYYY-MM-DD` and opens a pull request into `main`. Never push to `main`, never merge, never force push.
10. If 3 or more Claude pull requests are still open, start nothing new: fix problems on those branches, then stop.
11. Leave decisions that belong to Maralgua (Mongolian violin terms, buying the model, deploying, the deadline) as questions in the pull request.

## Current 3D model

The site uses the "Realistic violin" Blender model Maralgua provided (`uploads_files_2252524_realistic-violin.blend`, by Anxhelo24j), converted to `public/models/violin.glb` by `scripts/model/convert-blend-violin.py`. The f-holes are cut into its top, and the purfling is part of the top too, so both highlight the top. Nut, saddle, soundpost and bass bar were added as simple shapes. The bow is still the one from the earlier free model (`VIOLIN_L.3DS`, converted by `scripts/model/convert-free-violin.mjs`). The stand-in violin is the fallback if the model fails to load.

## Open decisions

* Source and license of the free violin model (needed before selling or crediting)
* Buy a better 3D model later?
* Exact deadline date in December?
* Written final project rubric? More lectures coming?
* Tchaikovsky edition for the sheet music texture
* Mongolian violin terms for each part (Maralgua)
* Check the name Soul Key and its web address are free
