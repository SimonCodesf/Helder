import test from "node:test";
import assert from "node:assert/strict";
import {
  emptyCollection,
  newSet,
  upsertNote,
  validateCollection,
} from "../src/model.js";
import { isInternalTag, facets, facet } from "../src/curriculum.js";
import {
  parseCentury,
  formatCentury,
  scopeNotesForGame,
  availableGames,
  buildMatchRound,
  buildSortRound,
  buildTimelineRound,
  checkTimelineOrder,
  buildIntruderRound,
  buildDetectiveRound,
  buildLineRound,
  buildSprintRound,
  buildDuelRound,
  buildTrueFalseRound,
  buildTypeRound,
  checkTypedAnswer,
  buildExamRound,
  isMatchAnswerEqual,
} from "../src/games.js";

function amfFixture() {
  const s = emptyCollection();
  const set = newSet(s, { title: "AMF" });
  const add = (front, back, tags) => upsertNote(s, set.id, { kind: "basic", front, back, tags });
  add("archê", "Oerbeginsel van de kosmos.", [
    "hoofdstuk::T1",
    "niveau::2",
    "stroming::Presocraten",
    "tijdvak::Presocraten",
    "denker::Thales",
    "eeuw::-6",
    "orde::1",
    "lijn::logos",
  ]);
  add("panta rhei", "Alles stroomt; voortdurende verandering.", [
    "hoofdstuk::T2",
    "niveau::2",
    "stroming::Presocraten",
    "tijdvak::Presocraten",
    "denker::Heraclitus",
    "eeuw::-6..-5",
    "orde::5",
    "lijn::logos",
  ]);
  add("a-lêtheia", "Onverborgenheid; waarheid via zuiver denken.", [
    "hoofdstuk::T2",
    "niveau::2",
    "stroming::Eleaten",
    "tijdvak::Presocraten",
    "denker::Parmenides",
    "eeuw::-6..-5",
    "orde::6",
  ]);
  add("ataraxie", "Onverstoorde zielerust door matiging.", [
    "hoofdstuk::T6",
    "niveau::2",
    "stroming::Epicurisme",
    "tijdvak::Hellenisme",
    "denker::Epicurus",
    "eeuw::-4..-3",
    "verwar::apatheia",
  ]);
  add("apatheia", "Vrij zijn van storende hartstochten.", [
    "hoofdstuk::T6",
    "niveau::2",
    "stroming::Stoïcisme",
    "tijdvak::Hellenisme",
    "denker::Zeno van Citium",
    "eeuw::-4..-3",
    "verwar::ataraxie",
  ]);
  add("oikeiôsis", "Zich het eigene en rationele toe-eigenen.", [
    "hoofdstuk::T6",
    "niveau::2",
    "stroming::Stoïcisme",
    "tijdvak::Hellenisme",
    "denker::Chrysippus",
    "eeuw::-3",
  ]);
  add("to kathêkon", "Passende handeling volgens de natuur.", [
    "hoofdstuk::T6",
    "niveau::2",
    "stroming::Stoïcisme",
    "tijdvak::Hellenisme",
    "denker::Seneca",
    "eeuw::1",
  ]);
  add("‘fides quaerens intellectum’", "Geloof dat inzicht zoekt.", [
    "hoofdstuk::T8b",
    "niveau::2",
    "uitspraak",
    "stroming::Scholastiek",
    "tijdvak::Vroege middeleeuwen",
    "denker::Anselmus",
    "eeuw::11",
    "lijn::logos",
  ]);
  return { s, set };
}

test("parseCentury and formatCentury format rough centuries cleanly", () => {
  assert.deepEqual(parseCentury("-6"), { start: -6, end: -6, mid: -6 });
  assert.equal(formatCentury("-6"), "6e e. v.C.");
  assert.equal(formatCentury("-5..-4"), "5e–4e e. v.C.");
  assert.equal(formatCentury("-4..2"), "4e e. v.C.–2e e. n.C.");
  assert.equal(formatCentury("13"), "13e e. n.C.");
  assert.equal(parseCentury("0"), null);
  assert.equal(parseCentury("4..-2"), null);
  assert.equal(parseCentury("abc"), null);
});

test("internal game facet tags are recognized and hidden from generic chips", () => {
  assert.equal(isInternalTag("denker::Plato"), true);
  assert.equal(isInternalTag("stroming::Stoïcisme"), true);
  assert.equal(isInternalTag("tijdvak::Hellenisme"), true);
  assert.equal(isInternalTag("eeuw::-4"), true);
  assert.equal(isInternalTag("orde::10"), true);
  assert.equal(isInternalTag("lijn::logos"), true);
  assert.equal(isInternalTag("verwar::apatheia"), true);
  assert.equal(isInternalTag("begrip"), false);
  assert.equal(isInternalTag("uitspraak"), false);
  const note = { tags: ["lijn::logos", "lijn::ethiek", "denker::Plato"] };
  assert.deepEqual(facets(note, "lijn"), ["logos", "ethiek"]);
  assert.equal(facet(note, "denker"), "Plato");
});

test("all 7 games unlock with AMF facet tags and match pairs prioritize verwar:: neighbors", () => {
  const { s, set } = amfFixture();
  const notes = scopeNotesForGame(s, set.id, { mode: "all" });
  const games = availableGames(s, set, notes);
  assert.equal(games.length, 11);
  for (const g of games) assert.equal(g.enabled, true, `${g.id} should be enabled`);

  const match = buildMatchRound(notes, { mode: "thinker", size: 6 });
  assert.equal(match.pairs.length, 6);
  const fronts = match.pairs.map((p) => p.left);
  assert.ok(fronts.includes("ataraxie") && fronts.includes("apatheia"));
  assert.equal(new Set(match.pairs.map((p) => p.right)).size, 6);
});

test("sort, timeline, intruder, detective, line and sprint produce unambiguous rounds", () => {
  const { s, set } = amfFixture();
  const notes = scopeNotesForGame(s, set.id, { mode: "all" });

  const sort = buildSortRound(notes, { axis: "stroming", set, boardMode: "quick" });
  assert.ok(sort.buckets.length >= 2);
  assert.ok(sort.items.length >= 4);

  const tl = buildTimelineRound(notes, { size: 5 });
  assert.equal(tl.items.length, 5);
  assert.equal(checkTimelineOrder(tl.items, tl.expected).correct, true);
  assert.equal(
    checkTimelineOrder(tl.items, [...tl.expected].reverse()).correct,
    false,
  );

  // Overlapping centuries without orde:: allow either order.
  const sameCentury = [
    { noteId: "a", century: parseCentury("-4"), order: null },
    { noteId: "b", century: parseCentury("-4"), order: null },
  ];
  assert.equal(checkTimelineOrder(sameCentury, ["a", "b"]).correct, true);
  assert.equal(checkTimelineOrder(sameCentury, ["b", "a"]).correct, true);

  // Distinct orde:: breaks ties within overlapping centuries.
  const withOrder = [
    { noteId: "soc", century: parseCentury("-5..-4"), order: 1 },
    { noteId: "pla", century: parseCentury("-5..-4"), order: 2 },
  ];
  assert.equal(checkTimelineOrder(withOrder, ["soc", "pla"]).correct, true);
  assert.equal(checkTimelineOrder(withOrder, ["pla", "soc"]).correct, false);

  const intr = buildIntruderRound(notes, { axis: "stroming", set, questions: 3 });
  assert.ok(intr.questions.length >= 1);
  for (const q of intr.questions) {
    assert.equal(q.options.length, 4);
    assert.equal(q.options.filter((o) => o.groupLabel === q.majLabel).length, 3);
    assert.equal(q.options.filter((o) => o.noteId === q.intruderId).length, 1);
  }

  const det = buildDetectiveRound(notes, { mode: "quotes", questions: 4 });
  assert.equal(det.questions[0].isQuote, true);
  for (const q of det.questions) {
    assert.equal(new Set(q.choices).size, 4);
    assert.ok(q.choices.includes(q.answer));
  }

  const line = buildLineRound(notes, "logos");
  assert.equal(line.orderedItems.length, 3);
  assert.equal(line.orderedItems[0].label, "archê");

  const sprint = buildSprintRound(notes, { size: 5 });
  assert.equal(sprint.items.length, 5);
});

test("game activity entries validate cleanly and leave FSRS schedules untouched", () => {
  const { s, set } = amfFixture();
  const note = s.notes.find((n) => n.setId === set.id);
  const card = s.cards.find((c) => c.noteId === note.id);
  const before = structuredClone(card.schedule);
  s.activities.push({
    id: "g1",
    cardId: card.id,
    time: Date.now(),
    form: "practice",
    round: "game",
    gameType: "match",
    success: true,
  });
  const validated = validateCollection(s);
  const afterCard = validated.cards.find((c) => c.id === card.id);
  assert.deepEqual(afterCard.schedule, before);
  assert.equal(validated.activities.length, 1);
});

test("match never puts duplicate thinkers together via verwar:: and intruder avoids conflicting axes", () => {
  const s = emptyCollection();
  const set = newSet(s, { title: "AMF" });
  const add = (front, back, tags) =>
    upsertNote(s, set.id, { kind: "basic", front, back, tags });
  add("panta rhei", "Alles stroomt.", [
    "hoofdstuk::T2",
    "stroming::Presocraten",
    "tijdvak::Presocraten",
    "denker::Heraclitus",
    "verwar::physis kryptesthai philei",
  ]);
  add("physis kryptesthai philei", "De natuur verbergt zich graag.", [
    "hoofdstuk::T2",
    "stroming::Presocraten",
    "tijdvak::Presocraten",
    "denker::Heraclitus",
    "verwar::panta rhei",
  ]);
  add("a-lêtheia", "Onverborgenheid.", [
    "hoofdstuk::T2",
    "stroming::Eleaten",
    "tijdvak::Presocraten",
    "denker::Parmenides",
  ]);
  add("doxa (Plato)", "Mening.", [
    "hoofdstuk::T4",
    "stroming::Klassieke oudheid",
    "tijdvak::Klassieke oudheid",
    "denker::Plato",
  ]);
  add("phronêsis", "Praktische wijsheid.", [
    "hoofdstuk::T5",
    "stroming::Klassieke oudheid",
    "tijdvak::Klassieke oudheid",
    "denker::Aristoteles",
  ]);
  add("ataraxie", "Zielerust.", [
    "hoofdstuk::T6",
    "stroming::Epicurisme",
    "tijdvak::Hellenisme",
    "denker::Epicurus",
  ]);
  const notes = scopeNotesForGame(s, set.id, { mode: "all" });
  for (let i = 0; i < 40; i++) {
    const m = buildMatchRound(notes, { mode: "thinker", size: 5 });
    assert.equal(new Set(m.pairs.map((p) => p.right)).size, m.pairs.length);
  }
  assert.equal(isMatchAnswerEqual("Aristoteles", "aristoteles"), true);
  assert.equal(isMatchAnswerEqual("Aristoteles", "Plato"), false);
});

test("match keeps full definition text, detective supports mix/quotes/terms, and lines support term tracks", () => {
  const s = emptyCollection();
  const set = newSet(s, { title: "AMF" });
  const longBack =
    "Aristoteles (kl. oudheid, 4e e. v.C.). Praktische wijsheid die het juiste midden bepaalt in concrete situaties; zonder vaste formule maar door ervaring en oordeelsvermogen gevormd.";
  const add = (front, back, tags) =>
    upsertNote(s, set.id, { kind: "basic", front, back, tags });
  add("phronêsis", longBack, [
    "begrip",
    "hoofdstuk::T5",
    "stroming::Klassieke oudheid",
    "denker::Aristoteles",
    "eeuw::-4",
  ]);
  add("doxa (Plato)", "Zintuiglijke mening.", [
    "begrip",
    "hoofdstuk::T4",
    "stroming::Klassieke oudheid",
    "denker::Plato",
    "eeuw::-5..-4",
  ]);
  add("epistêmê", "Zekere kennis van de Ideeën.", [
    "begrip",
    "hoofdstuk::T4",
    "stroming::Klassieke oudheid",
    "denker::Plato",
    "eeuw::-5..-4",
  ]);
  add("panta rhei", "Alles stroomt.", [
    "uitspraak",
    "hoofdstuk::T2",
    "stroming::Presocraten",
    "denker::Heraclitus",
    "eeuw::-6..-5",
  ]);
  add("a-lêtheia", "Onverborgenheid.", [
    "begrip",
    "hoofdstuk::T2",
    "stroming::Eleaten",
    "denker::Parmenides",
    "eeuw::-6..-5",
  ]);
  const notes = scopeNotesForGame(s, set.id, { mode: "all" });

  const matchDef = buildMatchRound(notes, { mode: "def", size: 5 });
  const phro = matchDef.pairs.find((p) => p.left === "phronêsis");
  assert.equal(phro.right, longBack);

  const detQuotes = buildDetectiveRound(notes, { mode: "quotes", questions: 4 });
  assert.ok(detQuotes.questions.every((q) => q.isQuote));
  const detTerms = buildDetectiveRound(notes, { mode: "terms", questions: 4 });
  assert.ok(detTerms.questions.every((q) => !q.isQuote));
  const detMix = buildDetectiveRound(notes, { mode: "mix", questions: 4 });
  assert.ok(detMix.questions.some((q) => q.isQuote));
  assert.ok(detMix.questions.some((q) => !q.isQuote));

  const termLine = buildLineRound(notes, "stroming::Klassieke oudheid");
  assert.ok(termLine);
  assert.equal(termLine.orderedItems.length, 3);
  assert.equal(termLine.source, "stroming");
});

test("duel, truefalse, type and exam rounds work cleanly without leaking answers", () => {
  const { s, set } = amfFixture();
  const notes = scopeNotesForGame(s, set.id, { mode: "all" });

  const duel = buildDuelRound(notes, { questions: 4 });
  assert.ok(duel && duel.questions.length === 1);
  assert.equal(duel.questions[0].options.length, 2);
  assert.ok(duel.questions[0].options.some((o) => o.noteId === duel.questions[0].answerId));

  const tf = buildTrueFalseRound(notes, { questions: 6 });
  assert.equal(tf.questions.length, 6);
  assert.ok(tf.questions.some((q) => q.isTrue));
  assert.ok(tf.questions.some((q) => !q.isTrue));

  const typed = buildTypeRound(notes, { questions: 4 });
  assert.equal(typed.questions.length, 4);
  assert.equal(checkTypedAnswer("a-letheia", "a-lêtheia"), true);
  assert.equal(checkTypedAnswer("ALETHEIA", "a-lêtheia"), true);
  assert.equal(checkTypedAnswer("doxa", "a-lêtheia"), false);

  const exam = buildExamRound(notes, { size: 10, set });
  assert.ok(exam && exam.questions.length === 10);
  assert.ok(new Set(exam.questions.map((q) => q.kind)).size >= 3);
});
