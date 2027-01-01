import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {
  emptyCollection,
  newSet,
  upsertNote,
  duplicateGroupsForSet,
  mergeDuplicateNotes,
  setChapterArchived,
  setAllChaptersArchived,
  isChapterArchived,
  setDeadline,
  noteDeadline,
  clampDueToDeadline,
  deadlinePace,
  deadlineCutoff,
  lastRatingsByCard,
  reviewForecast,
  stats,
  queueFor,
  scopeNotes,
  scopeCards,
  validateCollection,
} from "../src/model.js";
import {
  parseImport,
  toMarkdown,
  validateNote,
  planImportUpdates,
} from "../src/parser.js";
import {
  progressFor,
  structureFor,
  archivedChaptersFor,
  archivedNoteCount,
  labelMap,
  labelText,
  resumeLevel,
  resumeChapter,
  lastActive,
} from "../src/curriculum.js";
import { courseStructure, groupStrip } from "../src/curriculum-ui.js";
import {
  persistSession,
  restoreSession,
  shouldLogRound,
} from "../src/session-store.js";
import { prepareStep, evidenceState } from "../src/learning.js";
import { createSession } from "../src/study.js";
import {
  cloudSnapshot,
  mergeCollections,
  SyncEngine,
} from "../src/sync-core.js";
import { scheduleRating, schedulePartial, previewRatings } from "../src/scheduler.js";
import { studyScreen } from "../src/study-ui.js";
import { intervalLabel } from "../src/utils.js";
const clone = (v) => structuredClone(v);
const fixture = () => {
  const s = emptyCollection(),
    set = newSet(s, { title: "Vak" });
  upsertNote(s, set.id, {
    front: "Wat is een kwart?",
    back: "25%",
    kind: "basic",
    tags: ["niveau::1", "hoofdstuk::H1"],
  });
  return s;
};
test("V3 public collection is empty", async () =>
  assert.deepEqual(
    JSON.parse(
      await fs.readFile(new URL("../data/starter.json", import.meta.url)),
    ),
    [],
  ));
test("Authored exercise Markdown round-trips exactly", async () => {
  const p = parseImport(
    await fs.readFile(new URL("../data/voorbeeld.md", import.meta.url), "utf8"),
  );
  assert.deepEqual(
    parseImport(
      toMarkdown(
        { title: p.title, description: p.description },
        p.notes,
        p.folderPath,
      ),
    ).notes,
    p.notes,
  );
});
test("Invalid recognition answers are rejected", () => {
  for (const c of [
    { prompt: "Q", options: ["A", "A", "C"], correct: 0 },
    { prompt: "Q", options: ["A", "B"], correct: 0 },
    { prompt: "Q", options: ["A", "B", "C"], correct: 5 },
  ])
    assert.throws(() =>
      validateNote({
        front: "Q",
        back: "A",
        kind: "basic",
        learning: { choice: c },
      }),
    );
});
test("Unclosed teaching block is rejected", () =>
  assert.throws(() =>
    parseImport("## Q\nA\n:::toepassen\nvraag: X\nantwoord: Y"),
  ));
test("Unlimited switch is not capped at fifteen", () => {
  const s = fixture();
  for (let i = 0; i < 30; i++)
    upsertNote(s, s.sets[0].id, {
      front: "Q" + i,
      back: "A",
      kind: "basic",
      tags: [],
    });
  s.settings.dailyLimit = false;
  assert.equal(stats(s).newToday, 31);
  s.settings.dailyLimit = true;
  s.settings.newPerDay = 0;
  assert.equal(stats(s).newToday, 0);
});
test("New cards progress in numeric level order within each set", () => {
  const s = fixture();
  s.notes[0].tags = ["niveau::3"];
  const n = upsertNote(s, s.sets[0].id, {
    front: "Basis",
    back: "A",
    kind: "basic",
    tags: ["niveau::1"],
  });
  assert.equal(s.cards.find((c) => c.id === queueFor(s)[0]).noteId, n.id);
});
test("Level and chapter filters intersect", () => {
  const s = fixture();
  assert.equal(
    scopeNotes(s, { type: "all", level: "1", chapter: "H1" }).length,
    1,
  );
  assert.equal(
    scopeNotes(s, { type: "all", level: "2", chapter: "H1" }).length,
    0,
  );
});
test("First-time learner enters exploration; known reviews do not reread", () => {
  const s = fixture(),
    session = createSession(s, { type: "all" });
  prepareStep(session, s);
  assert.equal(session.phase, "explore");
  s.settings.scaffold = false;
  const plain = createSession(s, { type: "all" });
  prepareStep(plain, s);
  assert.equal(plain.phase, "recall");
});
test("Recognizing and same-day retries are not spaced evidence", () => {
  const s = fixture(),
    c = s.cards[0];
  c.schedule.reps = 3;
  s.reviews = [
    {
      cardId: c.id,
      rating: 3,
      day: "2026-01-01",
      time: 1767225600000,
      wasNew: false,
    },
    {
      cardId: c.id,
      rating: 3,
      day: "2026-01-01",
      time: 1767225600000,
      wasNew: false,
    },
    {
      cardId: c.id,
      rating: 3,
      day: "2026-01-02",
      time: 1767312000000,
      wasNew: false,
      assisted: true,
    },
  ];
  assert.equal(evidenceState(s, c), "building");
  s.reviews.push({
    cardId: c.id,
    rating: 3,
    day: "2026-01-03",
    time: 1767398400000,
    wasNew: false,
  });
  assert.equal(evidenceState(s, c), "spaced");
});
test("Curriculum label maps do not allow prototype mutation", () => {
  assert.throws(() => labelMap("__proto__ = X"));
  assert.equal(labelMap("1 = Basis")["1"], "Basis");
});
test("Cloud snapshots exclude local preferences and authentication", () => {
  const s = fixture();
  s.settings.theme = "dark";
  const p = cloudSnapshot(s);
  assert.equal(p.settings.theme, undefined);
  assert.equal(p.revision, undefined);
  assert.equal(p.lastBackup, undefined);
});
test("Different device edits merge without data loss", () => {
  const b = fixture(),
    l = clone(b),
    r = clone(b);
  l.notes[0].front = "Lokale vraag";
  r.notes[0].back = "Cloudantwoord";
  const m = mergeCollections(b, l, r);
  assert.equal(m.conflicts.length, 0);
  assert.equal(m.collection.notes[0].front, "Lokale vraag");
  assert.equal(m.collection.notes[0].back, "Cloudantwoord");
});
test("Same text edited twice requires explicit resolution", () => {
  const b = fixture(),
    l = clone(b),
    r = clone(b);
  l.notes[0].front = "L";
  r.notes[0].front = "R";
  const m = mergeCollections(b, l, r);
  assert.equal(m.conflicts.length, 1);
  const resolved = mergeCollections(b, l, r, {
    [m.conflicts[0].key]: "remote",
  });
  assert.equal(resolved.collection.notes[0].front, "R");
});
test("FSRS schedules are coherent atomic branches, never field-merged", () => {
  const b = fixture(),
    l = clone(b),
    r = clone(b);
  l.cards[0].schedule = scheduleRating(l.cards[0], 1, 0.9, Date.now()).schedule;
  r.cards[0].schedule = scheduleRating(r.cards[0], 4, 0.9, Date.now()).schedule;
  const m = mergeCollections(b, l, r);
  assert.equal(m.conflicts[0].key, `cards:${b.cards[0].id}:schedule`);
  const resolved = mergeCollections(b, l, r, { [m.conflicts[0].key]: "local" });
  assert.deepEqual(resolved.collection.cards[0].schedule, l.cards[0].schedule);
});
test("Inactive parallel attempt is preserved, not counted as daily progress", () => {
  const b = fixture(),
    l = clone(b),
    r = clone(b),
    time = Date.now(),
    id = b.cards[0].id;
  for (const [s, rating] of [
    [l, 1],
    [r, 4],
  ]) {
    s.cards[0].schedule = scheduleRating(
      s.cards[0],
      rating,
      0.9,
      time,
    ).schedule;
    s.reviews.push({
      id: "review" + rating,
      cardId: id,
      time,
      day: "2026-01-01",
      rating,
      wasNew: true,
    });
  }
  const m = mergeCollections(b, l, r),
    resolved = mergeCollections(b, l, r, { [m.conflicts[0].key]: "local" });
  assert.equal(resolved.collection.reviews.length, 2);
  assert.equal(
    resolved.collection.reviews.filter((x) => !x.inactive).length,
    1,
  );
  validateCollection(resolved.collection);
});
test("Concurrent folder cycle pauses safely", () => {
  const b = fixture();
  b.folders = [
    { id: "a", name: "A", parentId: null },
    { id: "b", name: "B", parentId: null },
  ];
  const l = clone(b),
    r = clone(b);
  l.folders[0].parentId = "b";
  r.folders[1].parentId = "a";
  const m = mergeCollections(b, l, r);
  assert.equal(m.conflicts[0].key, "structure");
});
test("New users never inherit another account binding", async () => {
  const saved = { userId: "owner-A", endpoint: "test", enabled: true },
    store = { get: async () => saved, set: async () => {} },
    engine = new SyncEngine({
      store,
      transport: {},
      getLocal: fixture,
      applyLocal: async () => {},
    });
  await engine.init("owner-B", "test");
  assert.equal(engine.phase, "account-mismatch");
  await assert.rejects(() => engine.connect());
});
test("Offline two-device sync merges different cards through optimistic CAS", async () => {
  const initial = fixture();
  let remote = null,
    revision = 0;
  const transport = {
    metadata: async () => (remote ? { revision } : null),
    read: async () => (remote ? { payload: clone(remote), revision } : null),
    push: async (payload, expected) => {
      if (expected !== revision) return { ok: false, revision };
      remote = clone(payload);
      return { ok: true, revision: ++revision };
    },
  };
  const make = (state) => {
    const data = new Map();
    let local = clone(state);
    return {
      engine: new SyncEngine({
        transport,
        store: {
          get: async (k) => data.get(k),
          set: async (k, v) => data.set(k, clone(v)),
        },
        getLocal: () => local,
        applyLocal: async (next, expected) => {
          assert.equal(local.revision, expected);
          local = { ...next, revision: expected + 1 };
        },
      }),
      read: () => local,
      edit: (fn) => {
        fn(local);
        local.revision++;
      },
    };
  };
  const a = make(initial),
    b = make(emptyCollection());
  await a.engine.init("u", "test");
  await a.engine.connect();
  await b.engine.init("u", "test");
  await b.engine.connect();
  assert.equal(b.read().notes.length, 1);
  a.edit((s) => (s.notes[0].front = "Offline A"));
  b.edit((s) => (s.notes[0].back = "Offline B"));
  await a.engine.sync();
  await b.engine.sync();
  await a.engine.sync();
  assert.equal(a.read().notes[0].back, "Offline B");
  assert.equal(b.read().notes[0].front, "Offline A");
});

test("New recognition content with same canonical prompt is not silently deduplicated", () => {
  const text = "## Q\nA\n\n---\n\n## Q\ntags: niveau::2\nA";
  assert.equal(parseImport(text).notes.length, 2);
});
test("Spaced evidence does not reward attempts across midnight two minutes apart", () => {
  const s = fixture(),
    c = s.cards[0];
  c.schedule.reps = 2;
  s.reviews = [
    {
      id: "a",
      cardId: c.id,
      rating: 3,
      day: "2026-01-01",
      time: 1767311940000,
      wasNew: false,
    },
    {
      id: "b",
      cardId: c.id,
      rating: 3,
      day: "2026-01-02",
      time: 1767312060000,
      wasNew: false,
    },
  ];
  assert.equal(evidenceState(s, c), "building");
});
test("Content edits on different devices ignore updatedAt metadata conflict", () => {
  const b = fixture(),
    l = clone(b),
    r = clone(b);
  l.notes[0].front = "L";
  l.notes[0].updatedAt += 10;
  r.notes[0].back = "R";
  r.notes[0].updatedAt += 20;
  const m = mergeCollections(b, l, r);
  assert.equal(m.conflicts.length, 0);
  assert.equal(m.collection.notes[0].updatedAt, r.notes[0].updatedAt);
});
test("Late network response cannot restore a logged-out local collection", async () => {
  const s = fixture();
  let release,
    reads = 0,
    applied = 0,
    pushed = 0;
  const gate = new Promise((resolve) => (release = resolve));
  const data = new Map([
    [
      "sync-meta",
      {
        userId: "u",
        endpoint: "x",
        enabled: true,
        base: cloudSnapshot(emptyCollection()),
        revision: 0,
      },
    ],
  ]);
  const engine = new SyncEngine({
    store: {
      get: async (k) => data.get(k),
      set: async (k, v) => data.set(k, v),
    },
    getLocal: () => s,
    applyLocal: async () => applied++,
    transport: {
      metadata: async () => {
        await gate;
        return { revision: 1 };
      },
      read: async () => {
        reads++;
        return { revision: 1, payload: cloudSnapshot(s) };
      },
      push: async () => {
        pushed++;
        return { ok: true, revision: 2 };
      },
    },
  });
  await engine.init("u", "x");
  const request = engine.sync();
  engine.cancel();
  release();
  await request;
  assert.equal(applied, 0);
  assert.equal(pushed, 0);
});
test("Invalid imported curriculum is rejected before a set is written", () => {
  const s = emptyCollection();
  for (const curriculum of [
    [],
    "bad metadata",
    false,
    { levels: ["Basis"] },
    { levels: { 1: 42 } },
    JSON.parse('{"chapters":{"__proto__":"bad"}}'),
  ]) {
    assert.throws(() => newSet(s, { title: "Vak", curriculum }));
    assert.equal(s.sets.length, 0);
  }
});
test("Valid curriculum is cloned and survives collection validation", () => {
  const s = emptyCollection(),
    curriculum = { levels: { 1: "Basis" }, chapters: { H1: "Inleiding" } };
  const set = newSet(s, { title: "Vak", curriculum });
  curriculum.levels[1] = "Changed outside the collection";
  assert.equal(set.curriculum.levels[1], "Basis");
  assert.equal(
    validateCollection(s).sets[0].curriculum.chapters.H1,
    "Inleiding",
  );
});

test("Rename fields are prefilled with values in use", () => {
  const s = fixture(),
    set = s.sets[0];
  assert.equal(labelText(s, set, "chapters"), "H1 = Hoofdstuk H1");
  assert.equal(labelText(s, set, "levels"), "1 = Niveau 1");
  set.curriculum = { chapters: { H1: "Inleiding" } };
  assert.equal(labelText(s, set, "chapters"), "H1 = Inleiding");
  assert.equal(labelMap(labelText(s, set, "chapters"))["H1"], "Inleiding");
});

test("Resume prefers engaged levels and chapters over pristine new", () => {
  const s = emptyCollection(),
    set = newSet(s, { title: "Vak" });
  upsertNote(s, set.id, {
    kind: "basic",
    front: "Oud",
    back: "O",
    tags: ["niveau::1", "hoofdstuk::H1"],
  });
  for (let i = 0; i < 5; i++)
    upsertNote(s, set.id, {
      kind: "basic",
      front: "Nieuw " + i,
      back: "N" + i,
      tags: ["niveau::2", "hoofdstuk::H9"],
    });
  const due = s.cards[0];
  due.schedule.state = 2;
  due.schedule.reps = 5;
  due.schedule.due = Date.now() - 1000;
  assert.equal(resumeLevel(s, set), "1");
  assert.equal(resumeChapter(s, set, "").chapter, "H1");
});

test("Resume falls back to first new, then to nothing when done", () => {
  const s = emptyCollection(),
    set = newSet(s, { title: "Vak" });
  upsertNote(s, set.id, {
    kind: "basic",
    front: "Nieuw",
    back: "N",
    tags: ["niveau::2", "hoofdstuk::H9"],
  });
  assert.equal(resumeLevel(s, set), "2");
  assert.equal(resumeChapter(s, set, "").chapter, "H9");
  const c = s.cards[0];
  c.schedule.state = 2;
  c.schedule.reps = 5;
  c.schedule.due = Date.now() + 86400000;
  assert.equal(resumeLevel(s, set), "");
  assert.equal(resumeChapter(s, set, ""), null);
});

test("Resume follows most recent activity, not biggest pile", () => {
  const s = emptyCollection(),
    set = newSet(s, { title: "Vak" });
  upsertNote(s, set.id, {
    kind: "basic",
    front: "Oud",
    back: "O",
    tags: ["niveau::1", "hoofdstuk::H1"],
  });
  upsertNote(s, set.id, {
    kind: "basic",
    front: "Recent",
    back: "R",
    tags: ["niveau::2", "hoofdstuk::H9"],
  });
  for (const c of s.cards) {
    c.schedule.state = 2;
    c.schedule.reps = 5;
    c.schedule.due = Date.now() - 1000;
  }
  const now = Date.now();
  s.reviews.push(
    { id: "old", cardId: s.cards[0].id, time: now - 100000, rating: 3, day: "2026-10-01" },
    { id: "new", cardId: s.cards[1].id, time: now - 1000, rating: 3, day: "2026-10-12" },
  );
  assert.equal(resumeLevel(s, set), "2");
  assert.equal(resumeChapter(s, set, "").chapter, "H9");
});

test("Archiving a chapter hides it everywhere without losing data or suspension state", () => {
  const s = emptyCollection(),
    set = newSet(s, {
      title: "Vak",
      curriculum: { chapters: { H1: "Inleiding", H2: "Vervolg" } },
    });
  const n1 = upsertNote(s, set.id, {
    kind: "basic",
    front: "Vraag 1",
    back: "Antwoord 1",
    tags: ["niveau::1", "hoofdstuk::H1", "thema"],
  });
  const n2 = upsertNote(s, set.id, {
    kind: "basic",
    front: "Vraag 2",
    back: "Antwoord 2",
    tags: ["niveau::2", "hoofdstuk::H2", "thema"],
  });
  const c1 = s.cards.find((c) => c.noteId === n1.id);
  c1.suspended = true;
  c1.schedule.state = 2;
  c1.schedule.reps = 3;
  c1.schedule.lapses = 4;
  c1.schedule.due = Date.now() - 1000;
  s.reviews.push({
    id: "r1",
    cardId: c1.id,
    time: Date.now() - 1000,
    rating: 3,
    day: "2026-10-01",
  });

  setChapterArchived(s, set.id, "H1", true);
  assert.equal(isChapterArchived(set, "H1"), true);
  assert.equal(isChapterArchived(set, "H2"), false);

  // Active views exclude archived chapter
  assert.equal(scopeNotes(s, { type: "all" }).length, 1);
  assert.equal(scopeNotes(s, { type: "set", id: set.id }).length, 1);
  assert.equal(scopeNotes(s, { type: "tag", id: "thema" }).length, 1);
  assert.equal(scopeNotes(s, { type: "difficult" }).length, 0);
  assert.equal(stats(s, { type: "set", id: set.id }).total, 1);
  assert.equal(queueFor(s, { type: "set", id: set.id }).length, 1);
  assert.deepEqual(structureFor(s, { type: "set", id: set.id }).chapters, ["H2"]);
  assert.equal(resumeLevel(s, set), "2");
  assert.equal(resumeChapter(s, set, "").chapter, "H2");

  // Explicit chapter access and labelText still see archived chapters
  assert.equal(
    scopeNotes(s, { type: "set", id: set.id, chapter: "H1" }).length,
    1,
  );
  assert.equal(
    scopeCards(s, { type: "set", id: set.id, chapter: "H1" }).length,
    1,
  );
  assert.match(labelText(s, set, "chapters"), /H1 = Inleiding/);
  assert.deepEqual(archivedChaptersFor(s, set), ["H1"]);
  assert.equal(archivedNoteCount(s, set), 1);

  // All data and manual suspension survive archive + restore
  assert.equal(s.notes.length, 2);
  assert.equal(s.reviews.length, 1);
  assert.equal(c1.suspended, true);
  setChapterArchived(s, set.id, "H1", false);
  assert.equal(scopeNotes(s, { type: "set", id: set.id }).length, 2);
  assert.equal(c1.suspended, true);
  assert.equal(c1.schedule.reps, 3);
  assert.deepEqual(archivedChaptersFor(s, set), []);
});

test("Archiving ungrouped cards (__none) and validation rules work", () => {
  const s = emptyCollection(),
    set = newSet(s, { title: "Vak" });
  upsertNote(s, set.id, {
    kind: "basic",
    front: "Losse vraag",
    back: "Los antwoord",
    tags: [],
  });
  setChapterArchived(s, set.id, "__none", true);
  assert.equal(scopeNotes(s, { type: "set", id: set.id }).length, 0);
  assert.equal(
    scopeNotes(s, { type: "set", id: set.id, chapter: "__none" }).length,
    1,
  );
  assert.deepEqual(archivedChaptersFor(s, set), ["__none"]);
  validateCollection(s);

  const html = courseStructure(
    s,
    set,
    { level: "" },
    (label, action, cls = "", extra = "") =>
      `<button class="${cls}" data-action="${action}" ${extra}>${label}</button>`,
    (sc) => `data-chapter="${sc.chapter ?? ""}"`,
  );
  assert.match(html, /class="archived-section" open/);
  assert.match(html, /data-action="unarchive-chapter"/);
  assert.match(html, /Zonder hoofdstuk/);

  assert.throws(() => setChapterArchived(s, set.id, "__proto__", true));
  const bad = clone(s);
  bad.sets[0].curriculum.archived = { H1: "yes" };
  assert.throws(() => validateCollection(bad));
  const badProto = clone(s);
  badProto.sets[0].curriculum.archived = JSON.parse('{"__proto__":true}');
  assert.throws(() => validateCollection(badProto));
});

test("Concurrent archive and unarchive of different chapters merge cleanly", () => {
  const b = fixture(),
    setId = b.sets[0].id;
  upsertNote(b, setId, {
    kind: "basic",
    front: "Tweede",
    back: "B",
    tags: ["hoofdstuk::H2"],
  });
  setChapterArchived(b, setId, "H1", true);
  const l = clone(b),
    r = clone(b);
  setChapterArchived(l, setId, "H1", false);
  setChapterArchived(r, setId, "H2", true);
  const m = mergeCollections(b, l, r);
  assert.equal(m.conflicts.length, 0);
  assert.equal(isChapterArchived(m.collection.sets[0], "H1"), false);
  assert.equal(isChapterArchived(m.collection.sets[0], "H2"), true);
});

test("Inactive parallel reviews are ignored by lastRatingsByCard, groupStrip and lastActive", () => {
  const s = fixture(),
    card = s.cards[0],
    now = Date.now();
  s.reviews.push(
    {
      id: "active-good",
      cardId: card.id,
      time: now - 5000,
      day: "2026-10-01",
      rating: 3,
      wasNew: false,
    },
    {
      id: "inactive-again",
      cardId: card.id,
      time: now - 1000,
      day: "2026-10-02",
      rating: 1,
      wasNew: false,
      inactive: true,
    },
  );
  const last = lastRatingsByCard(s);
  assert.equal(last.get(card.id).id, "active-good");
  assert.equal(last.get(card.id).rating, 3);
  assert.equal(lastActive(s, { type: "set", id: s.sets[0].id }), now - 5000);
  const strip = groupStrip(s, { type: "set", id: s.sets[0].id }, last);
  assert.match(strip, /1 goed/);
  assert.match(strip, /0 opnieuw/);
});

test("setAllChaptersArchived archives and restores every chapter without touching data or suspension", () => {
  const s = emptyCollection(),
    set = newSet(s, { title: "Vak" });
  const n1 = upsertNote(s, set.id, {
    kind: "basic",
    front: "Vraag 1",
    back: "A1",
    tags: ["hoofdstuk::H1"],
  });
  upsertNote(s, set.id, {
    kind: "basic",
    front: "Vraag 2",
    back: "A2",
    tags: [],
  });
  const c1 = s.cards.find((c) => c.noteId === n1.id);
  c1.suspended = true;
  const archived = setAllChaptersArchived(s, set.id, true);
  assert.equal(archived.count, 2);
  assert.equal(scopeNotes(s, { type: "set", id: set.id }).length, 0);
  assert.equal(s.notes.length, 2);
  assert.equal(c1.suspended, true);
  setAllChaptersArchived(s, set.id, false);
  assert.equal(scopeNotes(s, { type: "set", id: set.id }).length, 2);
  assert.equal(c1.suspended, true);
  validateCollection(s);
});

test("Compact review entries without log/previous pass validation", () => {
  const s = fixture(),
    card = s.cards[0];
  s.reviews.push({
    id: "compact-1",
    cardId: card.id,
    time: Date.now(),
    day: "2026-12-26",
    rating: 3,
    wasNew: true,
    hintUsed: false,
    assisted: false,
    form: "recall",
    retention: 0.9,
    ms: 1200,
  });
  assert.equal(validateCollection(s).reviews.length, 1);
});

test("reviewForecast counts active unique notes for today, tomorrow and 7 days", () => {
  const s = emptyCollection(),
    set = newSet(s, { title: "Vak" }),
    now = new Date(2026, 11, 26, 12, 0, 0).getTime();
  const nToday = upsertNote(s, set.id, {
    kind: "basic",
    front: "Vandaag",
    back: "A",
    tags: ["hoofdstuk::H1"],
  });
  const nTomorrow = upsertNote(s, set.id, {
    kind: "basic",
    front: "Morgen",
    back: "B",
    tags: ["hoofdstuk::H1"],
  });
  const nWeek = upsertNote(s, set.id, {
    kind: "basic",
    front: "Over 4 dagen",
    back: "C",
    tags: ["hoofdstuk::H1"],
  });
  const nArchived = upsertNote(s, set.id, {
    kind: "basic",
    front: "Archief",
    back: "D",
    tags: ["hoofdstuk::H2"],
  });
  const c = (id) => s.cards.find((x) => x.noteId === id);
  c(nToday.id).schedule.state = 2;
  c(nToday.id).schedule.due = now - 1000;
  c(nTomorrow.id).schedule.state = 2;
  c(nTomorrow.id).schedule.due = new Date(2026, 11, 27, 10, 0, 0).getTime();
  c(nWeek.id).schedule.state = 2;
  c(nWeek.id).schedule.due = new Date(2026, 11, 30, 10, 0, 0).getTime();
  c(nArchived.id).schedule.state = 2;
  c(nArchived.id).schedule.due = now - 1000;
  setChapterArchived(s, set.id, "H2", true);

  assert.deepEqual(reviewForecast(s, now), { today: 1, tomorrow: 1, week: 3 });
  assert.equal(
    scopeNotes(s, { type: "all", includeArchived: true, query: "archief" })
      .length,
    1,
  );
});

test("session-store persists cleanly without undo blobs, filters deleted cards, and decides round logging", () => {
  const s = fixture(),
    cardId = s.cards[0].id;
  const mem = new Map();
  const mockStorage = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => mem.set(k, v),
    removeItem: (k) => mem.delete(k),
  };

  const sess = {
    mode: "learn",
    scope: { type: "all" },
    queue: [cardId, "deleted-card"],
    completed: [],
    lastUndo: { huge: "snapshot" },
    flashUndo: { huge: "snapshot" },
  };
  persistSession(sess, mockStorage);
  const restored = restoreSession(s, mockStorage);
  assert.deepEqual(restored.queue, [cardId]);
  assert.equal(restored.lastUndo, null);
  assert.equal(restored.flashUndo, null);
  assert.equal(shouldLogRound(restored), false);

  restored.queue = [];
  restored.completed = [{ cardId, rating: 3 }];
  assert.equal(shouldLogRound(restored), true);
  restored.roundLogged = true;
  assert.equal(shouldLogRound(restored), false);

  persistSession(null, mockStorage);
  assert.equal(restoreSession(s, mockStorage), null);
});

test("schedulePartial blends between Hard and Good and matches preview", () => {
  const s = fixture(),
    card = s.cards[0],
    now = new Date(2026, 11, 26, 12, 0, 0).getTime();

  // New card: strictly between Hard and Good in minutes
  const np = previewRatings(card, 0.95, now);
  const na = schedulePartial(card, 0.95, now);
  assert.equal(na.schedule.due, np.partial.card.due.getTime());
  assert.ok(na.schedule.due >= np[2].card.due.getTime());
  assert.ok(na.schedule.due <= np[3].card.due.getTime());
  assert.equal(na.schedule.state, 1);

  // Review card: advance into review state first
  let t = now;
  for (const r of [3, 3, 3]) {
    const res = scheduleRating(card, r, 0.95, t);
    card.schedule = res.schedule;
    t = card.schedule.due + 1000;
  }
  const rp = previewRatings(card, 0.95, t);
  const ra = schedulePartial(card, 0.95, t);
  assert.equal(ra.schedule.due, rp.partial.card.due.getTime());
  assert.ok(ra.schedule.scheduled_days >= rp[2].card.scheduled_days);
  assert.ok(ra.schedule.scheduled_days <= rp[3].card.scheduled_days);
  assert.ok(ra.schedule.scheduled_days <= 90);
  assert.ok(ra.schedule.stability >= rp[2].card.stability - 1e-6);
  assert.ok(ra.schedule.stability <= rp[3].card.stability + 1e-6);
  assert.equal(ra.schedule.state, 2);

  // intervalLabel keeps 31 and 38 days distinct
  assert.equal(intervalLabel(now + 31 * 86400000, now), "31 dagen");
  assert.equal(intervalLabel(now + 38 * 86400000, now), "38 dagen");
  assert.equal(intervalLabel(now + 31 * 86400000, now, { short: true }), "31 d");
});

test("partial review validation, groupStrip segment, and 5-button studyScreen", () => {
  const s = fixture(),
    card = s.cards[0],
    now = Date.now();
  s.reviews.push({
    id: "p1",
    cardId: card.id,
    time: now,
    day: "2026-12-26",
    rating: 2,
    partial: true,
    wasNew: true,
  });
  validateCollection(s);

  const bad = clone(s);
  bad.reviews[0].partial = "ja";
  assert.throws(() => validateCollection(bad));

  const strip = groupStrip(s, { type: "set", id: s.sets[0].id });
  assert.match(strip, /1 deels/);
  assert.match(strip, /0 moeilijk/);
  assert.match(strip, /class="gp"/);

  const sess = {
    mode: "learn",
    scope: { type: "set", id: s.sets[0].id },
    queue: [card.id],
    total: 1,
    completed: [],
    revealed: true,
    hintUsed: false,
    introSeen: false,
    phase: "recall",
  };
  const html = studyScreen(s, sess, {
    button: (l, a, k = "", ex = "") => `<button data-action="${a}" ${ex}>${l}</button>`,
    scopeTitle: () => "Vak",
    finishedView: () => "",
    grading: false,
  });
  assert.match(html, /data-rating="partial"/);
  assert.match(html, /class="tally-partial"/);
  assert.match(
    html,
    /Opnieuw[\s\S]*Moeilijk[\s\S]*Deels[\s\S]*Goed[\s\S]*Makkelijk/,
  );

  sess.hintUsed = true;
  const hinted = studyScreen(s, sess, {
    button: (l, a, k = "", ex = "") => `<button data-action="${a}" ${ex}>${l}</button>`,
    scopeTitle: () => "Vak",
    finishedView: () => "",
    grading: false,
  });
  assert.match(hinted, /data-rating="partial" disabled/);
});

test("Deadlines validate, clamp due dates, compute daily pace, and order exam queue weakest-first", () => {
  const s = emptyCollection(),
    set = newSet(s, { title: "Vak" }),
    now = new Date(2026, 11, 27, 10, 0, 0).getTime();
  const nNew = upsertNote(s, set.id, {
    kind: "basic",
    front: "Nieuw",
    back: "N",
    tags: ["niveau::1", "hoofdstuk::H1"],
  });
  const nDueWeak = upsertNote(s, set.id, {
    kind: "basic",
    front: "Zwak due",
    back: "Z",
    tags: ["niveau::1", "hoofdstuk::H1"],
  });
  const nPastWeak = upsertNote(s, set.id, {
    kind: "basic",
    front: "Na examen zwak",
    back: "PW",
    tags: ["niveau::1", "hoofdstuk::H1"],
  });
  const nPastStrong = upsertNote(s, set.id, {
    kind: "basic",
    front: "Na examen sterk",
    back: "PS",
    tags: ["niveau::1", "hoofdstuk::H1"],
  });
  const nArchived = upsertNote(s, set.id, {
    kind: "basic",
    front: "Archief",
    back: "A",
    tags: ["niveau::1", "hoofdstuk::H2"],
  });

  const c = (note) => s.cards.find((x) => x.noteId === note.id);
  c(nDueWeak).schedule = {
    state: 2,
    due: now - 3600000,
    last_review: now - 10 * 86400000,
    stability: 5,
    difficulty: 7,
    elapsed_days: 10,
    scheduled_days: 8,
    reps: 3,
    lapses: 1,
    learning_steps: 0,
  };
  c(nPastWeak).schedule = {
    state: 2,
    due: now + 30 * 86400000,
    last_review: now - 5 * 86400000,
    stability: 6,
    difficulty: 6,
    elapsed_days: 5,
    scheduled_days: 35,
    reps: 3,
    lapses: 0,
    learning_steps: 0,
  };
  c(nPastStrong).schedule = {
    state: 2,
    due: now + 45 * 86400000,
    last_review: now - 1 * 86400000,
    stability: 60,
    difficulty: 2,
    elapsed_days: 1,
    scheduled_days: 46,
    reps: 6,
    lapses: 0,
    learning_steps: 0,
  };

  setChapterArchived(s, set.id, "H2", true);
  setDeadline(s, set.id, "levels", "1", "2027-01-06"); // 10 days from 2026-12-27
  setDeadline(s, set.id, "chapters", "H1", "2027-01-06");
  assert.equal(noteDeadline(set, nNew), "2027-01-06");
  assert.equal(noteDeadline(set, nArchived), "2027-01-06"); // inherits level deadline; excluded by archive filter
  validateCollection(s);

  assert.throws(() => setDeadline(s, set.id, "levels", "1", "06-01-2027"));
  assert.throws(() => setDeadline(s, set.id, "levels", "__proto__", "2027-01-06"));
  const bad = clone(s);
  bad.sets[0].curriculum.deadlines.levels["1"] = "invalid";
  assert.throws(() => validateCollection(bad));

  // clampDueToDeadline pulls a future due date back to end of day before exam
  const clamped = clampDueToDeadline(c(nPastStrong).schedule, "2027-01-06", now);
  assert.equal(clamped.due, deadlineCutoff("2027-01-06"));
  assert.ok(clamped.scheduled_days <= 10);

  // Expired deadline leaves schedules alone
  const exp = clampDueToDeadline(c(nPastStrong).schedule, "2026-12-20", now);
  assert.equal(exp.due, c(nPastStrong).schedule.due);

  // Daily pace excludes archived H2: 1 new + 1 due + 2 past = 4 over 10 days -> 1/dag
  const pace = deadlinePace(s, { type: "set", id: set.id, level: "1" }, "2027-01-06", now);
  assert.equal(pace.days, 10);
  assert.equal(pace.newNotes, 1);
  assert.equal(pace.dueNotes, 1);
  assert.equal(pace.pastDeadline, 2);
  assert.equal(pace.remaining, 4);
  assert.equal(pace.perDay, 1);

  // Queue order: truly-due FIRST, then new, then pulled-forward (weak BEFORE strong!)
  const q = queueFor(s, { type: "set", id: set.id, level: "1" }, now);
  assert.deepEqual(q, [
    c(nDueWeak).id,
    c(nNew).id,
    c(nPastWeak).id,
    c(nPastStrong).id,
  ]);
  assert.ok(!q.includes(c(nArchived).id));

  // Concurrent deadline edits on different keys merge without conflict
  const l = clone(s),
    r = clone(s);
  setDeadline(l, set.id, "levels", "2", "2027-02-01");
  setDeadline(r, set.id, "chapters", "H3", "2027-01-15");
  const m = mergeCollections(s, l, r);
  assert.equal(m.conflicts.length, 0);
  assert.equal(m.collection.sets[0].curriculum.deadlines.levels["2"], "2027-02-01");
  assert.equal(m.collection.sets[0].curriculum.deadlines.chapters.H3, "2027-01-15");
});

test("planImportUpdates updates existing notes in place while keeping FSRS progress, reviews, and flags", () => {
  const s = emptyCollection(),
    set = newSet(s, { title: "Vak" });
  const existing = upsertNote(s, set.id, {
    kind: "basic",
    front: "Achsenseit",
    back: "Oude uitleg",
    tags: ["hoofdstuk::H1"],
    starred: true,
  });
  const card = s.cards.find((c) => c.noteId === existing.id);
  card.schedule.state = 2;
  card.schedule.reps = 4;
  card.schedule.stability = 12;
  card.suspended = true;
  s.reviews.push({
    id: "r1",
    cardId: card.id,
    time: Date.now() - 86400000,
    day: "2026-12-31",
    rating: 3,
    wasNew: false,
  });

  const incoming = [
    {
      kind: "basic",
      front: "achsenseit!", // normalized match -> update
      back: "Verbeterde uitleg",
      tags: ["hoofdstuk::H1", "niveau::1"],
      hint: "Denk aan Jaspers",
    },
    {
      kind: "basic",
      front: "Nieuwe term",
      back: "Nieuw antwoord",
      tags: ["hoofdstuk::H2"],
    },
  ];

  const plan = planImportUpdates([existing], incoming, { updateExisting: true });
  assert.equal(plan.update.length, 1);
  assert.equal(plan.add.length, 1);
  assert.equal(plan.unchanged, 0);

  for (const { target, note } of plan.update)
    upsertNote(s, set.id, note, target.id);
  for (const note of plan.add) upsertNote(s, set.id, note);

  assert.equal(s.notes.length, 2);
  const updated = s.notes.find((n) => n.id === existing.id);
  assert.equal(updated.back, "Verbeterde uitleg");
  assert.equal(updated.hint, "Denk aan Jaspers");
  assert.equal(updated.starred, true);
  assert.equal(card.schedule.reps, 4);
  assert.equal(card.schedule.stability, 12);
  assert.equal(card.suspended, true);
  assert.equal(s.reviews.length, 1);

  // Re-importing the exact updated card counts as unchanged
  const reimport = planImportUpdates(
    s.notes,
    [
      {
        kind: "basic",
        front: "achsenseit!",
        back: "Verbeterde uitleg",
        tags: ["hoofdstuk::H1", "niveau::1"],
        hint: "Denk aan Jaspers",
      },
    ],
    { updateExisting: true },
  );
  assert.equal(reimport.unchanged, 1);
  assert.equal(reimport.update.length, 0);
  assert.equal(reimport.add.length, 0);

  // With updateExisting: false, changed card is added instead
  const noUpdate = planImportUpdates(
    [existing],
    [
      {
        kind: "basic",
        front: "Achsenseit",
        back: "Andere tekst",
        tags: ["hoofdstuk::H1"],
      },
    ],
    { updateExisting: false },
  );
  assert.equal(noUpdate.update.length, 0);
  assert.equal(noUpdate.add.length, 1);
});

test("planImportUpdates does not blindly overwrite ambiguous duplicate fronts", () => {
  const existing = [
    { id: "1", kind: "basic", front: "Bank", back: "Zitmeubel", tags: [] },
    { id: "2", kind: "basic", front: "Bank", back: "Geldinstelling", tags: [] },
  ];
  const incoming = [
    { kind: "basic", front: "Bank", back: "Rivieroever", tags: [] },
  ];
  const plan = planImportUpdates(existing, incoming, { updateExisting: true });
  assert.equal(plan.update.length, 0);
  assert.equal(plan.add.length, 1);
  assert.equal(plan.ambiguous, 1);
});

test("eink theme validates, stays device-local in sync snapshots, and suppresses auto-sync timer", async () => {
  const s = fixture();
  s.settings.theme = "eink";
  assert.equal(validateCollection(s).settings.theme, "eink");
  assert.equal(cloudSnapshot(s).settings.theme, undefined);

  const { CloudConnection } = await import("../src/cloud.js");
  const cc = new CloudConnection({
    getLocal: () => s,
    applyLocal: async () => {},
    canSync: () => true,
    onStatus: () => {},
    isBatterySaver: () => true,
  });
  cc.engine = { meta: { enabled: true }, phase: "synced" };
  cc.markDirty();
  assert.equal(cc.phase, "pending");
  assert.equal(cc.timer, null);
});

test("planImportUpdates narrows ambiguous fronts by chapter and scopes missing notes", () => {
  const existing = [
    {
      id: "d2",
      kind: "basic",
      front: "doxa",
      back: "Parmenides oud",
      tags: ["niveau::2", "hoofdstuk::T2"],
    },
    {
      id: "d4",
      kind: "basic",
      front: "doxa",
      back: "Plato oud",
      tags: ["niveau::2", "hoofdstuk::T4"],
    },
    {
      id: "old2",
      kind: "basic",
      front: "oud begrip",
      back: "weg",
      tags: ["niveau::2", "hoofdstuk::T2"],
    },
    {
      id: "lvl1",
      kind: "basic",
      front: "basis",
      back: "blijft",
      tags: ["niveau::1", "hoofdstuk::H1"],
    },
  ];
  const incoming = [
    {
      kind: "basic",
      front: "doxa",
      back: "Parmenides nieuw",
      tags: ["niveau::2", "hoofdstuk::T2"],
    },
  ];
  const plan = planImportUpdates(existing, incoming, { updateExisting: true });
  assert.equal(plan.ambiguous, 0);
  assert.equal(plan.update.length, 1);
  assert.equal(plan.update[0].target.id, "d2");
  assert.equal(plan.missing.length, 1);
  assert.equal(plan.missing[0].id, "old2");
});

test("duplicateGroupsForSet and mergeDuplicateNotes preserve history and skip reviewed extras", () => {
  const s = emptyCollection();
  const set = newSet(s, { title: "AMF" });
  const old = upsertNote(s, set.id, {
    kind: "basic",
    front: "a-lêtheia",
    back: "Oud",
    tags: ["niveau::2", "hoofdstuk::T2"],
  });
  old.createdAt = 1000;
  old.updatedAt = 1000;
  const oldCard = s.cards.find((c) => c.noteId === old.id);
  s.reviews.push({
    id: "r1",
    cardId: oldCard.id,
    rating: 3,
    reviewedAt: 1500,
    elapsedDays: 0,
  });
  const dup = upsertNote(s, set.id, {
    kind: "basic",
    front: "a-lêtheia",
    back: "Nieuw",
    tags: ["niveau::2", "hoofdstuk::T2"],
    starred: true,
  });
  dup.createdAt = 2000;
  dup.updatedAt = 2000;
  // Same front in another chapter must NOT be merged.
  const otherChapter = upsertNote(s, set.id, {
    kind: "basic",
    front: "a-lêtheia",
    back: "Ander hoofdstuk",
    tags: ["niveau::2", "hoofdstuk::T4"],
  });
  // Reviewed duplicate group: extra with review must be skipped, not deleted.
  const r1 = upsertNote(s, set.id, {
    kind: "basic",
    front: "logos",
    back: "v1",
    tags: ["niveau::2", "hoofdstuk::T2"],
  });
  const r2 = upsertNote(s, set.id, {
    kind: "basic",
    front: "logos",
    back: "v2",
    tags: ["niveau::2", "hoofdstuk::T2"],
  });
  s.reviews.push({
    id: "r2",
    cardId: s.cards.find((c) => c.noteId === r1.id).id,
    rating: 3,
    reviewedAt: 1600,
    elapsedDays: 0,
  });
  s.reviews.push({
    id: "r3",
    cardId: s.cards.find((c) => c.noteId === r2.id).id,
    rating: 3,
    reviewedAt: 1700,
    elapsedDays: 0,
  });

  const info = duplicateGroupsForSet(s, set.id);
  assert.equal(info.groups.length, 2);
  assert.equal(info.removableCount, 1);
  assert.equal(info.skippedCount, 1);

  const result = mergeDuplicateNotes(s, set.id);
  assert.equal(result.removed, 1);
  assert.equal(result.skipped, 1);
  assert.equal(s.reviews.length, 3);
  const kept = s.notes.find((n) => n.id === old.id);
  assert.equal(kept.back, "Nieuw");
  assert.equal(kept.starred, true);
  assert.ok(s.notes.some((n) => n.id === otherChapter.id));
  assert.ok(s.notes.some((n) => n.id === r1.id));
  assert.ok(s.notes.some((n) => n.id === r2.id));
});

test("upcoming deadline prevents old due cards from starving new cards in createSession", async () => {
  const { createSession } = await import("../src/study.js");
  const { localDay } = await import("../src/utils.js");
  const s = emptyCollection();
  s.settings.sessionSize = 10;
  s.settings.exploreSize = 5;
  s.settings.scaffold = true;
  s.settings.mix = true;
  s.settings.dailyLimit = false;
  const set = newSet(s, { title: "Exam" });
  const now = Date.now();
  // 12 overdue learning cards + 6 brand-new cards.
  for (let i = 0; i < 12; i++) {
    const n = upsertNote(s, set.id, {
      kind: "basic",
      front: `Oud ${i}`,
      back: `Antwoord ${i}`,
      tags: ["niveau::2", "hoofdstuk::T1"],
    });
    const c = s.cards.find((x) => x.noteId === n.id);
    c.schedule = {
      ...c.schedule,
      state: 1,
      due: now - 3600000 - i * 1000,
      reps: 1,
    };
  }
  for (let i = 0; i < 6; i++) {
    upsertNote(s, set.id, {
      kind: "basic",
      front: `Nieuw ${i}`,
      back: `Def ${i}`,
      tags: ["niveau::2", "hoofdstuk::T2"],
    });
  }
  // Without deadline: 12 due reviews -> reviews-only round (0 new).
  const noDl = createSession(s, { type: "set", id: set.id, level: "2" });
  assert.equal(
    noDl.queue.filter((id) => s.cards.find((c) => c.id === id).schedule.state === 0).length,
    0,
  );
  // With upcoming deadline (2 days away): reserves half the round for new cards!
  const dlDate = localDay(now + 2 * 86400000);
  setDeadline(s, set.id, "levels", "2", dlDate);
  const withDl = createSession(s, { type: "set", id: set.id, level: "2" });
  const newCount = withDl.queue.filter(
    (id) => s.cards.find((c) => c.id === id).schedule.state === 0,
  ).length;
  assert.equal(withDl.queue.length, 10);
  assert.equal(newCount, 5);
});
