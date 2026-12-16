// <sk-note-staff step="0" label="A note on the treble staff">
// In:  step (where the note sits: 0 is the bottom line E4, each step up is the next line or space;
//      -5 is G3 below the staff, 10 is A5 above it), label (what a screen reader hears)
// Out: nothing, it only draws.
// A small SVG staff drawn by the page itself (no picture files), with ledger lines when the note
// sits below or above the five lines. The SVG is made once; a new step only moves the note.
const SVG = "http://www.w3.org/2000/svg";
const GAP = 12; // space between two staff lines
const BOTTOM = 92; // y of the bottom line (step 0)
const NOTE_X = 150;
const yOf = (step) => BOTTOM - (step * GAP) / 2;

function svg(tag, attributes) {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  return node;
}

class SkNoteStaff extends HTMLElement {
  static observedAttributes = ["step", "label"];

  connectedCallback() {
    this.classList.add("note-staff");
    if (!this.drawing) this.build();
    this.render();
  }

  attributeChangedCallback() {
    if (this.drawing) this.render();
  }

  build() {
    this.drawing = svg("svg", { viewBox: "0 0 240 150", role: "img" });
    for (let step = 0; step <= 8; step += 2) {
      this.drawing.append(svg("line", { x1: 12, x2: 228, y1: yOf(step), y2: yOf(step), class: "note-staff__line" }));
    }
    const clef = svg("text", { x: 18, y: yOf(2) + 17, class: "note-staff__clef", "aria-hidden": "true" });
    clef.textContent = "\u{1D11E}"; // the treble clef (Noto Music, only this one sign is downloaded)
    this.ledgers = svg("g", { class: "note-staff__ledgers" });
    this.note = svg("ellipse", { cx: NOTE_X, rx: 8.5, ry: 6, transform: "", class: "note-staff__note" });
    this.drawing.append(clef, this.ledgers, this.note);
    this.replaceChildren(this.drawing);
  }

  render() {
    const step = Math.max(-8, Math.min(14, Number.parseInt(this.getAttribute("step"), 10) || 0));
    const y = yOf(step);
    this.note.setAttribute("cy", String(y));
    this.note.setAttribute("transform", `rotate(-20 ${NOTE_X} ${y})`);
    // Ledger lines: the short lines for notes below the bottom line or above the top line.
    const ledgers = [];
    for (let line = -2; line >= step; line -= 2) ledgers.push(line);
    for (let line = 10; line <= step; line += 2) ledgers.push(line);
    this.ledgers.replaceChildren(...ledgers.map((line) => svg("line", { x1: NOTE_X - 15, x2: NOTE_X + 15, y1: yOf(line), y2: yOf(line), class: "note-staff__line" })));
    this.drawing.setAttribute("aria-label", this.getAttribute("label") || "");
  }
}

customElements.define("sk-note-staff", SkNoteStaff);
