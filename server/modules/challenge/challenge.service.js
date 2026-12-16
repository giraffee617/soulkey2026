// Challenge rules that are not about one running game: hall codes, player ids and building
// the 10 questions from the bank. The game itself is in hall-game.js.
import * as repository from "./challenge.repository.js";

export const QUESTION_COUNT = 10;
const CODE_LETTERS = "BCDFGHJKLMNPQRSTVWXZ"; // no vowels, so a code never spells a word
const LETTERS = ["C", "D", "E", "F", "G", "A", "B"];

export const isCode = (value) => typeof value === "string" && /^[BCDFGHJKLMNPQRSTVWXZ]{4}$/.test(value);
export const isPlayerId = (value) => typeof value === "string" && /^[a-z0-9-]{8,40}$/.test(value);

export function newCode(random = Math.random) {
  return Array.from({ length: 4 }, () => CODE_LETTERS[Math.floor(random() * CODE_LETTERS.length)]).join("");
}

function shuffle(list, random) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// One right choice and three wrong ones, in a random order; answer is the right one's place.
function withChoices(right, wrongPool, random, label) {
  const wrong = shuffle(wrongPool.filter((item) => item !== right), random).slice(0, 3);
  const choices = shuffle([right, ...wrong], random);
  return { choices: choices.map(label), answer: choices.indexOf(right) };
}

// "Which note is this?" A note drawn on the treble staff; the choices are note letters.
function noteQuestion(note, solfege, random) {
  const { choices, answer } = withChoices(note.letter, LETTERS, random, (letter) => ({ en: letter, mn: `${solfege[letter]} (${letter})` }));
  return { kind: "note", prompt: { en: "Which note is this?", mn: "Энэ ямар нот вэ?" }, note: { id: note.id, step: note.step }, choices, answer };
}

// "Who composed ...?" or, when the bank has a portrait, "Who is this composer?"
function composerQuestion(composer, work, composers, random) {
  const { choices, answer } = withChoices(composer, composers, random, (item) => ({ en: item.name_en, mn: item.name_mn }));
  if (!work) {
    return { kind: "portrait", prompt: { en: "Who is this composer?", mn: "Энэ ямар хөгжмийн зохиолч вэ?" }, image: composer.image, choices, answer };
  }
  return { kind: "work", prompt: { en: `Who composed “${work.title}”?`, mn: `«${work.title}» бүтээлийг хэн зохиосон бэ?` }, choices, answer };
}

// Ten questions: five notes and five composers, never the same note or composer twice, mixed up.
export function buildQuestions(bank, random = Math.random, count = QUESTION_COUNT) {
  const solfege = Object.fromEntries(bank.notes.map((note) => [note.letter, note.solfege_mn]));
  const noteCount = Math.ceil(count / 2);
  const notes = shuffle(bank.notes, random).slice(0, noteCount).map((note) => noteQuestion(note, solfege, random));

  const byId = new Map(bank.composers.map((composer) => [composer.id, composer]));
  const asked = shuffle(bank.composers, random).slice(0, count - notes.length);
  const composers = asked.map((composer) => {
    const works = bank.works.filter((work) => work.composer_id === composer.id);
    const portrait = composer.image && (!works.length || random() < 0.5);
    const work = portrait ? null : works[Math.floor(random() * works.length)];
    return work || portrait ? composerQuestion(byId.get(composer.id), work, bank.composers, random) : null;
  }).filter(Boolean);

  return shuffle([...notes, ...composers], random);
}

export async function questionsFor(db, random = Math.random) {
  return buildQuestions(await repository.findBank(db), random);
}
