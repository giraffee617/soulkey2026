# Recorded string sounds

Put the recordings for Play mode here. `npm run dev` uploads them into the local R2 bucket;
`npm run sounds:upload:remote` uploads them to the real Cloudflare bucket (only on purpose).

Each file is named after its `file` in `../seed/violin.json` (the `sounds` list), without the `sounds/` part:

| File | Sound |
| --- | --- |
| `string-g-pluck.mp3`, `string-d-pluck.mp3`, `string-a-pluck.mp3`, `string-e-pluck.mp3` | Open string, plucked (pizzicato) |
| `string-g-bow.mp3`, `string-d-bow.mp3`, `string-a-bow.mp3`, `string-e-bow.mp3` | Open string, bowed (arco) |

Use mp3 or m4a (every browser plays them). If you use another format, change the `file` in
`violin.json` to match. A missing file is fine: that string keeps its synthesized sound.

After adding a recording, fill in its `credit` in `violin.json`: `{ "title", "url", "license" }`.
