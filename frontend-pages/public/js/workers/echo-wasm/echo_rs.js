// Placeholder. `npm run build:echo` replaces this folder's files with the WebAssembly echo
// builder compiled from echo-rs/ by wasm-pack. Until then the echo Worker sees no `default`
// export here and builds the echo with the JavaScript recipe instead (same sound).
// Keeping this file means the page never asks the server for a file that is not there.
export default null;
