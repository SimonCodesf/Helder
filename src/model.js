import { uid, localDay, nextMidnight, normalize } from "./utils.js?v=3.1.73";
import {
  emptySchedule,
  State,
  retrievability,
  MAX_INTERVAL_DAYS,
} from "./scheduler.js?v=3.1.73";
import {
  validateNote,
  clozeMatches,
  noteMatchKey,
  noteImportKey,
} from "./parser.js?v=3.1.73";
import { exploredCardIds } from "./learning.js?v=3.1.73";
export const SCHEMA_VERSION = 1;
export const DEFAULT_SETTINGS = {
  newPerDay: 15,
  sessionSize: 20,
  retention: 0.9,
  answerMode: "think",
  mix: true,
  theme: "system",
  dailyLimit: true,
  scaffold: true,
  exploreSize: 3,
  application: true,
  flashShuffle: true,
  dailyGoal: 1,
};
export function emptyCollection() {
  return {
    version: SCHEMA_VERSION,
    revision: 0,
    folders: [],
    sets: [],
    notes: [],
    cards: [],
    reviews: [],
    activities: [],
    rounds: [],
    settings: { ...DEFAULT_SETTINGS },
    seeded: false,
    lastBackup: null,
  };
}
export function folderDescendants(state, id) {
  const ids = new Set(id ? [id] : []);
  let changed = true;
  while (changed) {
    changed = false;
    for (const f of state.folders)
      if (ids.has(f.parentId) && !ids.has(f.id)) {
        ids.add(f.id);
        changed = true;
      }
  }
  return ids;
}
export function folderPath(state, id) {
  const names = [],
    visited = new Set();
  let current = state.folders.find((f) => f.id === id);
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    names.unshift(current.name);
    current = state.folders.find((f) => f.id === current.parentId);
  }
  return names.join("::");
}
export function ensureFolderPath(state, path) {
  let parentId = null;
  for (const name of String(path)
    .split("::")
    .map((s) => s.trim())
    .filter(Boolean)) {
    let folder = state.folders.find(
      (f) => f.parentId === parentId && f.name === name,
    );
    if (!folder) {
      folder = { id: uid(), name, parentId };
      state.folders.push(folder);
    }
    parentId = folder.id;
  }
  return parentId;
}
function validateCurriculum(curriculum) {
  if (curriculum == null) return;
  if (typeof curriculum !== "object" || Array.isArray(curriculum))
    throw new Error("Ongeldige vakstructuur.");
  for (const map of [curriculum.levels ?? {}, curriculum.chapters ?? {}])
    if (
      typeof map !== "object" ||
      Array.isArray(map) ||
      Object.entries(map).some(
        ([key, value]) =>
          ["__proto__", "constructor", "prototype"].includes(key) ||
          typeof value !== "string" ||
          value.length > 200 ||
          key.length > 100,
      )
    )
      throw new Error("Ongeldige niveau- of hoofdstuknamen.");
  const archived = curriculum.archived ?? {};
  if (
    typeof archived !== "object" ||
    Array.isArray(archived) ||
    Object.entries(archived).some(
      ([key, value]) =>
        ["__proto__", "constructor", "prototype"].includes(key) ||
        typeof value !== "boolean" ||
        key.length > 100,
    )
  )
    throw new Error("Ongeldige gearchiveerde hoofdstukken.");
  const deadlines = curriculum.deadlines ?? {};
  if (typeof deadlines !== "object" || Array.isArray(deadlines))
    throw new Error("Ongeldige deadlines.");
  for (const map of [deadlines.levels ?? {}, deadlines.chapters ?? {}])
    if (
      typeof map !== "object" ||
      Array.isArray(map) ||
      Object.entries(map).some(
        ([key, value]) =>
          ["__proto__", "constructor", "prototype"].includes(key) ||
          typeof value !== "string" ||
          !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
          key.length > 100,
      )
    )
      throw new Error("Ongeldige deadline (gebruik JJJJ-MM-DD).");
}
export function newSet(
  state,
  { title, description = "", folderId = null, curriculum },
) {
  if (!title.trim()) throw new Error("Geef je set een naam.");
  if (title.trim().length > 200)
    throw new Error("Een setnaam mag maximaal 200 tekens bevatten.");
  if (folderId && !state.folders.some((f) => f.id === folderId))
    throw new Error("De gekozen map bestaat niet meer.");
  validateCurriculum(curriculum);
  const set = {
    id: uid(),
    title: title.trim(),
    ...(curriculum ? { curriculum: structuredClone(curriculum) } : {}),
    description: description.trim(),
    folderId,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  state.sets.push(set);
  return set;
}
export function templatesFor(note) {
  if (note.kind === "cloze")
    return [...new Set(clozeMatches(note.front).map((m) => `cloze:${m[1]}`))];
  return note.kind === "reverse" ? ["forward", "reverse"] : ["forward"];
}
export function upsertNote(
  state,
  setId,
  input,
  noteId = null,
  { reset = false } = {},
) {
  if (!state.sets.some((s) => s.id === setId))
    throw new Error("De set bestaat niet meer.");
  validateNote(input);
  const existing = state.notes.find((n) => n.id === noteId);
  const note = {
    ...existing,
    id: existing?.id ?? uid(),
    setId,
    front: input.front.trim(),
    back: input.back?.trim() ?? "",
    hint: input.hint?.trim() ?? "",
    explain: input.explain?.trim() ?? "",
    source: input.source?.trim() ?? "",
    kind: input.kind,
    ...(input.learning && Object.keys(input.learning).length
      ? { learning: structuredClone(input.learning) }
      : { learning: undefined }),
    tags: [...new Set(input.tags ?? [])],
    starred: input.starred ?? existing?.starred ?? false,
    createdAt: existing?.createdAt ?? Date.now(),
    updatedAt: Date.now(),
  };
  if (existing) state.notes[state.notes.indexOf(existing)] = note;
  else state.notes.push(note);
  const templates = templatesFor(note),
    obsolete = state.cards
      .filter((c) => c.noteId === note.id && !templates.includes(c.template))
      .map((c) => c.id);
  state.cards = state.cards.filter((c) => !obsolete.includes(c.id));
  state.reviews = state.reviews.filter((r) => !obsolete.includes(r.cardId));
  state.activities = (state.activities ?? []).filter(
    (a) => !obsolete.includes(a.cardId),
  );
  for (const template of templates) {
    const card = state.cards.find(
      (c) => c.noteId === note.id && c.template === template,
    );
    if (!card)
      state.cards.push({
        id: uid(),
        noteId: note.id,
        template,
        schedule: emptySchedule(),
        buriedUntil: 0,
        suspended: false,
      });
    else if (reset) {
      card.schedule = emptySchedule();
      card.buriedUntil = 0;
      state.reviews = state.reviews.filter((r) => r.cardId !== card.id);
      state.activities = (state.activities ?? []).filter(
        (a) => a.cardId !== card.id,
      );
      delete card.practiceMark;
      delete card.practiceAt;
    }
  }
  const set = state.sets.find((s) => s.id === setId);
  set.updatedAt = Date.now();
  return note;
}
export function deleteNotes(state, ids) {
  const wanted = new Set(ids),
    cards = new Set(
      state.cards.filter((c) => wanted.has(c.noteId)).map((c) => c.id),
    );
  state.notes = state.notes.filter((n) => !wanted.has(n.id));
  state.cards = state.cards.filter((c) => !cards.has(c.id));
  state.reviews = state.reviews.filter((r) => !cards.has(r.cardId));
  state.activities = (state.activities ?? []).filter(
    (a) => !cards.has(a.cardId),
  );
}
// Find duplicate notes inside one set sharing [kind, normalized front, chapter].
// Homonyms in different chapters (e.g. doxa T2 vs T4) stay separate.
export function duplicateGroupsForSet(state, setId) {
  const cardsByNote = new Map();
  for (const c of state.cards) {
    const list = cardsByNote.get(c.noteId);
    if (list) list.push(c.id);
    else cardsByNote.set(c.noteId, [c.id]);
  }
  const revCounts = new Map();
  for (const r of state.reviews ?? [])
    revCounts.set(r.cardId, (revCounts.get(r.cardId) ?? 0) + 1);
  const actCounts = new Map();
  for (const a of state.activities ?? [])
    actCounts.set(a.cardId, (actCounts.get(a.cardId) ?? 0) + 1);
  const historyScore = (noteId) => {
    let score = 0;
    for (const cid of cardsByNote.get(noteId) ?? [])
      score += (revCounts.get(cid) ?? 0) + (actCounts.get(cid) ?? 0);
    return score;
  };
  const byKey = new Map();
  for (const n of state.notes) {
    if (n.setId !== setId) continue;
    const key = `${noteMatchKey(n)}\0${noteChapterKey(n)}`;
    const list = byKey.get(key);
    if (list) list.push(n);
    else byKey.set(key, [n]);
  }
  const groups = [];
  let removableCount = 0;
  let skippedCount = 0;
  for (const list of byKey.values()) {
    if (list.length < 2) continue;
    const ranked = [...list]
      .map((note) => ({ note, history: historyScore(note.id) }))
      .sort(
        (a, b) => b.history - a.history || a.note.createdAt - b.note.createdAt,
      );
    const keep = ranked[0].note;
    const latest = [...list].sort(
      (a, b) =>
        (b.updatedAt ?? b.createdAt) - (a.updatedAt ?? a.createdAt) ||
        b.createdAt - a.createdAt,
    )[0];
    const removable = ranked
      .slice(1)
      .filter((item) => item.history === 0)
      .map((item) => item.note);
    const skipped = ranked
      .slice(1)
      .filter((item) => item.history > 0)
      .map((item) => item.note);
    removableCount += removable.length;
    skippedCount += skipped.length;
    groups.push({ keep, latest, removable, skipped });
  }
  return { groups, removableCount, skippedCount };
}
// Safely merge duplicate notes inside a set: keep the note with learning history
// (or oldest), apply the latest copy's content, preserve starred/schedule/reviews,
// and only delete extra copies that have zero reviews and zero activities.
export function mergeDuplicateNotes(state, setId) {
  const { groups, skippedCount } = duplicateGroupsForSet(state, setId);
  const toDelete = [];
  let updated = 0;
  for (const { keep, latest, removable } of groups) {
    const starred =
      Boolean(keep.starred) ||
      Boolean(latest.starred) ||
      removable.some((n) => n.starred);
    if (
      (latest.id !== keep.id &&
        noteImportKey(latest) !== noteImportKey(keep)) ||
      starred !== Boolean(keep.starred)
    ) {
      upsertNote(state, setId, { ...latest, starred }, keep.id);
      updated++;
    }
    for (const extra of removable) toDelete.push(extra.id);
  }
  if (toDelete.length) {
    deleteNotes(state, toDelete);
    const set = state.sets.find((s) => s.id === setId);
    if (set) set.updatedAt = Date.now();
  }
  return {
    groups: groups.length,
    updated,
    removed: toDelete.length,
    skipped: skippedCount,
  };
}
// Swap question and answer for a whole set (e.g. French term to Dutch term).
// Basic and reverse notes flip; cloze notes are skipped because their
// fill-in markers live in the question. Planning is kept: only the
// direction changes.
export function swapSetQA(state, setId) {
  let swapped = 0,
    skipped = 0;
  for (const note of state.notes) {
    if (note.setId !== setId) continue;
    if (note.kind === "cloze") {
      skipped++;
      continue;
    }
    const front = note.front;
    note.front = note.back;
    note.back = front;
    note.updatedAt = Date.now();
    swapped++;
  }
  const set = state.sets.find((s) => s.id === setId);
  if (set) set.updatedAt = Date.now();
  return { swapped, skipped };
}
// Give a whole selection one chapter at once. Existing chapter tags are
// replaced; all other tags stay untouched.
export function setChapter(state, ids, chapter) {
  const wanted = new Set(ids);
  let changed = 0;
  for (const note of state.notes) {
    if (!wanted.has(note.id)) continue;
    // Tags only: schedules, reviews and planning are never touched.
    note.tags = chapter
      ? [
          ...note.tags.filter((t) => !t.startsWith("hoofdstuk::")),
          `hoofdstuk::${chapter}`,
        ]
      : note.tags.filter((t) => !t.startsWith("hoofdstuk::"));
    note.updatedAt = Date.now();
    changed++;
  }
  return changed;
}
export function resetSet(state, setId) {
  const wanted = new Set(
    state.notes.filter((n) => n.setId === setId).map((n) => n.id),
  );
  if (!state.sets.some((s) => s.id === setId)) return 0;
  const ids = new Set();
  for (const card of state.cards) {
    if (!wanted.has(card.noteId)) continue;
    ids.add(card.id);
    card.schedule = emptySchedule();
    card.buriedUntil = 0;
    delete card.practiceMark;
    delete card.practiceAt;
  }
  state.reviews = state.reviews.filter((r) => !ids.has(r.cardId));
  state.activities = (state.activities ?? []).filter(
    (a) => !ids.has(a.cardId),
  );
  const set = state.sets.find((s) => s.id === setId);
  if (set) set.updatedAt = Date.now();
  return ids.size;
}
export function noteChapterKey(note) {
  const tag = note.tags.find((t) => t.startsWith("hoofdstuk::"));
  return tag ? tag.slice(11) : "__none";
}
export function isChapterArchived(set, chapter) {
  return set?.curriculum?.archived?.[chapter || "__none"] === true;
}
// Archive or restore one chapter inside a set without touching notes, tags,
// card schedules, reviews or manual per-card suspension.
export function setChapterArchived(state, setId, chapter, archived = true) {
  const set = state.sets.find((s) => s.id === setId);
  if (!set) throw new Error("De set bestaat niet meer.");
  const key = chapter || "__none";
  if (
    ["__proto__", "constructor", "prototype"].includes(key) ||
    key.length > 100
  )
    throw new Error("Ongeldig hoofdstuk.");
  set.curriculum ??= {};
  if (archived) {
    set.curriculum.archived ??= {};
    set.curriculum.archived[key] = true;
  } else if (set.curriculum.archived) {
    delete set.curriculum.archived[key];
  }
  set.updatedAt = Date.now();
  return archived;
}
// Archive or restore every chapter currently used in a set without touching
// notes, tags, schedules, reviews or manual per-card suspension.
export function setAllChaptersArchived(state, setId, archived = true) {
  const set = state.sets.find((s) => s.id === setId);
  if (!set) throw new Error("De set bestaat niet meer.");
  const chapters = [
    ...new Set(
      state.notes.filter((n) => n.setId === setId).map(noteChapterKey),
    ),
  ];
  set.curriculum ??= {};
  const previous = set.curriculum.archived
    ? structuredClone(set.curriculum.archived)
    : {};
  if (archived) {
    set.curriculum.archived ??= {};
    for (const ch of chapters) {
      if (["__proto__", "constructor", "prototype"].includes(ch) || ch.length > 100)
        continue;
      set.curriculum.archived[ch] = true;
    }
  } else if (set.curriculum.archived) {
    for (const ch of chapters) delete set.curriculum.archived[ch];
    for (const ch of Object.keys(set.curriculum.archived))
      delete set.curriculum.archived[ch];
  }
  set.updatedAt = Date.now();
  return { count: chapters.length, previous };
}
// Single-pass index of each card's most recent active FSRS rating.
// Inactive parallel-conflict reviews are always skipped.
export function lastRatingsByCard(state) {
  const last = new Map();
  for (const r of state.reviews ?? []) {
    if (r?.inactive) continue;
    const prev = last.get(r.cardId);
    if (!prev || r.time >= prev.time) last.set(r.cardId, r);
  }
  return last;
}
// Quiet forecast of active due reviews for today, tomorrow, and the next 7 days.
// Counts unique notes (same rule as stats()) and excludes archived/suspended cards.
export function reviewForecast(state, now = Date.now()) {
  const todayEnd = nextMidnight(now);
  const tomorrowEnd = nextMidnight(todayEnd + 3600000);
  const weekEnd = nextMidnight(now + 6 * 86400000);
  const today = new Set(),
    tomorrow = new Set(),
    week = new Set();
  for (const c of scopeCards(state, { type: "all" })) {
    if (c.suspended || c.schedule.state === State.New) continue;
    const due = c.schedule.due;
    if (due <= now) today.add(c.noteId);
    else if (due < todayEnd) today.add(c.noteId);
    else if (due < tomorrowEnd) tomorrow.add(c.noteId);
    if (due < weekEnd) week.add(c.noteId);
  }
  return { today: today.size, tomorrow: tomorrow.size, week: week.size };
}
export function scopeNotes(state, scope = { type: "all" }) {
  let notes = state.notes;
  if (scope.type === "set") notes = notes.filter((n) => n.setId === scope.id);
  if (scope.type === "folder") {
    const folders = folderDescendants(state, scope.id),
      sets = new Set(
        state.sets.filter((s) => folders.has(s.folderId)).map((s) => s.id),
      );
    notes = notes.filter((n) => sets.has(n.setId));
  }
  if (!scope.chapter && !scope.includeArchived) {
    const archivedBySet = new Map();
    for (const s of state.sets) {
      const a = s.curriculum?.archived;
      if (a && Object.values(a).some(Boolean)) archivedBySet.set(s.id, a);
    }
    if (archivedBySet.size) {
      notes = notes.filter((n) => {
        const a = archivedBySet.get(n.setId);
        return !a || a[noteChapterKey(n)] !== true;
      });
    }
  }
  if (scope.type === "difficult") {
    const ids = new Set(
      state.cards
        .filter(
          (c) =>
            c.practiceMark === "unknown" ||
            c.schedule.lapses >= 3 ||
            (c.schedule.reps > 0 && c.schedule.difficulty >= 7),
        )
        .map((c) => c.noteId),
    );
    notes = notes.filter((n) => ids.has(n.id));
  }
  if (scope.type === "tag")
    notes = notes.filter((n) =>
      n.tags.some((t) => t === scope.id || t.startsWith(scope.id + "::")),
    );
  if (scope.level)
    notes = notes.filter((n) => n.tags.includes("niveau::" + scope.level));
  if (scope.chapter)
    notes = notes.filter((n) =>
      scope.chapter === "__none"
        ? !n.tags.some((t) => t.startsWith("hoofdstuk::"))
        : n.tags.includes("hoofdstuk::" + scope.chapter),
    );
  if (scope.tag)
    notes = notes.filter((n) =>
      n.tags.some((t) => t === scope.tag || t.startsWith(scope.tag + "::")),
    );
  if (scope.query) {
    const q = normalize(scope.query);
    notes = notes.filter((n) =>
      normalize(`${n.front} ${n.back} ${n.tags.join(" ")}`).includes(q),
    );
  }
  return notes;
}
export function scopeCards(state, scope) {
  const ids = new Set(scopeNotes(state, scope).map((n) => n.id));
  return state.cards.filter((c) => ids.has(c.noteId));
}
export function isAvailable(card, now = Date.now()) {
  return !card.suspended && (card.buriedUntil || 0) <= now;
}
export function stats(state, scope = { type: "all" }, now = Date.now()) {
  const cards = scopeCards(state, scope),
    available = cards.filter((c) => isAvailable(c, now));
  const today = state.reviews.filter(
    (r) => !r.inactive && r.day === localDay(now),
  );
  const introduced = new Set(today.filter((r) => r.wasNew).map((r) => r.cardId))
    .size;
  const fresh = available.filter((c) => c.schedule.state === State.New);
  const dueNotes = new Set(
    available
      .filter((c) => c.schedule.state !== State.New && c.schedule.due <= now)
      .map((c) => c.noteId),
  );
  const freshNotes = new Set(
    fresh.filter((c) => !dueNotes.has(c.noteId)).map((c) => c.noteId),
  );
  // Explored but never rated: already introduced to learning, still awaiting
  // a first FSRS rating. Shown separately and blocking new exploration.
  const explored = new Set(exploredCardIds(state));
  return {
    total: cards.length,
    notes: scopeNotes(state, scope).length,
    due: dueNotes.size,
    new: fresh.length,
    learning: available.filter(
      (c) => c.schedule.state === State.New && explored.has(c.id),
    ).length,
    newToday: Math.min(
      freshNotes.size,
      state.settings.dailyLimit === false
        ? freshNotes.size
        : Math.max(0, state.settings.newPerDay - introduced),
    ),
    introduced,
    done: today.length,
    suspended: cards.filter((c) => c.suspended).length,
  };
}
export function noteLevelKey(note) {
  const tag = note.tags.find((t) => t.startsWith("niveau::"));
  return tag ? tag.slice(8) : "";
}
function isValidDateKey(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}
export function setDeadline(state, setId, kind, key, dateStr) {
  if (!["levels", "chapters"].includes(kind))
    throw new Error("Ongeldig deadlinetype.");
  const set = state.sets.find((s) => s.id === setId);
  if (!set) throw new Error("De set bestaat niet meer.");
  const k = key || "__none";
  if (["__proto__", "constructor", "prototype"].includes(k) || k.length > 100)
    throw new Error("Ongeldig niveau of hoofdstuk.");
  const clean = String(dateStr ?? "").trim();
  if (clean && !isValidDateKey(clean))
    throw new Error("Kies een geldige datum (JJJJ-MM-DD).");
  set.curriculum ??= {};
  set.curriculum.deadlines ??= {};
  if (clean) {
    set.curriculum.deadlines[kind] ??= {};
    set.curriculum.deadlines[kind][k] = clean;
  } else if (set.curriculum.deadlines[kind]) {
    delete set.curriculum.deadlines[kind][k];
  }
  set.updatedAt = Date.now();
  return clean || null;
}
// Specific chapter deadline wins; otherwise inherit the level deadline.
export function noteDeadline(set, note) {
  const d = set?.curriculum?.deadlines;
  if (!d) return null;
  const ch = noteChapterKey(note);
  if (isValidDateKey(d.chapters?.[ch])) return d.chapters[ch];
  const lvl = noteLevelKey(note);
  if (lvl && isValidDateKey(d.levels?.[lvl])) return d.levels[lvl];
  return null;
}
export function deadlineFor(set, { level = "", chapter = "" } = {}) {
  const d = set?.curriculum?.deadlines;
  if (!d) return null;
  if (chapter && isValidDateKey(d.chapters?.[chapter]))
    return d.chapters[chapter];
  if (level && isValidDateKey(d.levels?.[level])) return d.levels[level];
  return null;
}
export function daysUntilDeadline(dateStr, now = Date.now()) {
  if (!isValidDateKey(dateStr)) return null;
  const [y, m, d] = dateStr.split("-").map(Number);
  const target = new Date(y, m - 1, d, 0, 0, 0, 0);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}
export function deadlineCutoff(dateStr) {
  if (!isValidDateKey(dateStr)) return null;
  const [y, m, d] = dateStr.split("-").map(Number);
  // End of the day before the exam so every item is reviewed before exam day.
  return new Date(y, m - 1, d, 0, 0, 0, 0).getTime() - 1;
}
export function clampDueToDeadline(schedule, dateStr, now = Date.now()) {
  const cutoff = deadlineCutoff(dateStr);
  if (!cutoff || cutoff <= now || !schedule || schedule.state === State.New)
    return schedule;
  if (schedule.due <= cutoff) return schedule;
  const cappedDue = Math.max(now + 60000, cutoff);
  return {
    ...schedule,
    due: cappedDue,
    scheduled_days: Math.max(1, Math.round((cappedDue - now) / 86400000)),
  };
}
// Daily pace needed to finish a level/chapter before its deadline.
export function deadlinePace(state, scope, dateStr, now = Date.now()) {
  const days = daysUntilDeadline(dateStr, now);
  if (days === null) return null;
  const cutoff = deadlineCutoff(dateStr);
  const cards = scopeCards(state, scope).filter((c) => !c.suspended);
  const notesMap = new Map();
  for (const c of cards) {
    let list = notesMap.get(c.noteId);
    if (!list) notesMap.set(c.noteId, (list = []));
    list.push(c);
  }
  let newNotes = 0,
    dueNotes = 0,
    pastDeadline = 0;
  for (const list of notesMap.values()) {
    if (list.every((c) => c.schedule.state === State.New)) newNotes++;
    else if (
      list.some((c) => c.schedule.state !== State.New && c.schedule.due <= now)
    )
      dueNotes++;
    else if (
      cutoff &&
      cutoff > now &&
      list.some(
        (c) => c.schedule.state !== State.New && c.schedule.due > cutoff,
      )
    )
      pastDeadline++;
  }
  const remaining = newNotes + dueNotes + pastDeadline;
  const remainingDays = Math.max(1, days);
  return {
    date: dateStr,
    days,
    expired: days < 0,
    newNotes,
    dueNotes,
    pastDeadline,
    remaining,
    perDay: remaining > 0 ? Math.ceil(remaining / remainingDays) : 0,
  };
}
export function deadlineLabel(dateStr, now = Date.now()) {
  const days = daysUntilDeadline(dateStr, now);
  if (days === null) return "";
  if (days < 0) return "Verlopen";
  if (days === 0) return "Vandaag";
  if (days === 1) return "Morgen";
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Intl.DateTimeFormat("nl-BE", {
    day: "numeric",
    month: "short",
  }).format(new Date(y, m - 1, d));
}
export function queueFor(
  state,
  scope = { type: "all" },
  now = Date.now(),
  { practice = false } = {},
) {
  const available = scopeCards(state, scope).filter(
    (c) => !c.suspended && (practice || isAvailable(c, now)),
  );
  if (practice) return available.map((c) => c.id);
  const noteById = new Map(state.notes.map((n) => [n.id, n]));
  const setById = new Map(state.sets.map((s) => [s.id, s]));
  const cardDeadline = (c) => {
    const n = noteById.get(c.noteId);
    if (!n) return null;
    const dl = noteDeadline(setById.get(n.setId), n);
    return dl && deadlineCutoff(dl) > now ? dl : null;
  };
  const due = available.filter(
    (c) => c.schedule.state !== State.New && c.schedule.due <= now,
  );
  // Cards previously scheduled AFTER an upcoming exam are pulled forward
  // behind truly-due cards, ordered weakest-first so known items stay last.
  const pulledForExam = available.filter((c) => {
    if (c.schedule.state === State.New || c.schedule.due <= now) return false;
    const dl = cardDeadline(c);
    return dl !== null && c.schedule.due > deadlineCutoff(dl);
  });
  const byRecall = (a, b) =>
    retrievability(a, state.settings.retention, now) -
    retrievability(b, state.settings.retention, now);
  // Intraday learning first; older reviews prioritized by estimated recall probability.
  due.sort((a, b) => {
    const aLearning = [State.Learning, State.Relearning].includes(
        a.schedule.state,
      ),
      bLearning = [State.Learning, State.Relearning].includes(b.schedule.state);
    if (aLearning !== bLearning) return aLearning ? -1 : 1;
    return aLearning ? a.schedule.due - b.schedule.due : byRecall(a, b);
  });
  pulledForExam.sort(byRecall);
  const order = new Map(state.notes.map((n, i) => [n.id, i]));
  const setOrder = new Map(state.sets.map((set, i) => [set.id, i]));
  const level = (note) => {
    const t = note.tags.find((t) => t.startsWith("niveau::"));
    return t ? t.slice(8) : "";
  };
  const fresh = available
    .filter((c) => c.schedule.state === State.New)
    .sort((a, b) => {
      const na = noteById.get(a.noteId),
        nb = noteById.get(b.noteId);
      const da = cardDeadline(a) ?? "9999-99-99",
        db = cardDeadline(b) ?? "9999-99-99";
      return (
        da.localeCompare(db) ||
        setOrder.get(na.setId) - setOrder.get(nb.setId) ||
        level(na).localeCompare(level(nb), "nl", { numeric: true }) ||
        order.get(a.noteId) - order.get(b.noteId)
      );
    });
  const seenNotes = new Set();
  const distinct = (cards) =>
    cards.filter((c) => {
      if (seenNotes.has(c.noteId)) return false;
      seenNotes.add(c.noteId);
      return true;
    });
  const dueCards = distinct(due),
    freshCards = distinct(fresh).slice(0, stats(state, scope, now).newToday),
    examCards = distinct(pulledForExam);
  return [...dueCards, ...freshCards, ...examCards].map((c) => c.id);
}
export function faces(note, card) {
  if (card.template === "reverse")
    return {
      question: note.back,
      answer: note.front,
      label: "Omgekeerde kaart",
    };
  if (card.template.startsWith("cloze:")) {
    const target = card.template.split(":")[1];
    const replace = (show) =>
      note.front.replace(
        /\{\{c([1-9]\d*)::([^{}]+?)\}\}/g,
        (_, index, payload) => {
          const [answer, ...hint] = payload.split("::");
          return show || index !== target
            ? answer
            : hint.length
              ? `[${hint.join("::")}]`
              : "[…]";
        },
      );
    return {
      question: replace(false),
      answer: replace(true) + (note.back ? `\n\n${note.back}` : ""),
      label: "Invulkaart",
    };
  }
  return { question: note.front, answer: note.back, label: "Begrip of vraag" };
}
export function burySiblings(state, card, now = Date.now()) {
  for (const sibling of state.cards)
    if (sibling.noteId === card.noteId && sibling.id !== card.id)
      sibling.buriedUntil = nextMidnight(now);
}
export function validateCollection(raw) {
  if (!raw || typeof raw !== "object" || raw.version !== SCHEMA_VERSION)
    throw new Error("Dit is geen ondersteunde Helder-back-up (versie 1).");
  for (const name of ["folders", "sets", "notes", "cards", "reviews"])
    if (!Array.isArray(raw[name])) throw new Error(`De back-up mist ${name}.`);
  if (
    raw.notes.length > 100000 ||
    raw.cards.length > 300000 ||
    raw.reviews.length > 1000000
  )
    throw new Error("Deze back-up is te groot.");
  const requireUnique = (items, name) => {
    const set = new Set();
    for (const item of items) {
      if (typeof item.id !== "string" || !item.id || set.has(item.id))
        throw new Error(`Dubbele of ontbrekende ID in ${name}.`);
      set.add(item.id);
    }
    return set;
  };
  const folders = requireUnique(raw.folders, "mappen"),
    sets = requireUnique(raw.sets, "sets"),
    notes = requireUnique(raw.notes, "notities"),
    cards = requireUnique(raw.cards, "kaarten");
  requireUnique(raw.reviews, "beoordelingen");
  requireUnique(raw.activities ?? [], "oefenlogboek");
  for (const f of raw.folders) {
    if (
      typeof f.name !== "string" ||
      !f.name.trim() ||
      f.name.length > 200 ||
      (f.parentId && !folders.has(f.parentId)) ||
      (f.daily != null && typeof f.daily !== "boolean")
    )
      throw new Error("Ongeldige map.");
    const seen = new Set([f.id]);
    let parent = f.parentId;
    while (parent) {
      if (seen.has(parent))
        throw new Error("Mappen kunnen niet in elkaar blijven rondlopen.");
      seen.add(parent);
      parent = raw.folders.find((p) => p.id === parent)?.parentId;
    }
  }
  for (const s of raw.sets)
    if (
      typeof s.title !== "string" ||
      !s.title.trim() ||
      s.title.length > 200 ||
      (s.folderId && !folders.has(s.folderId)) ||
      (s.daily != null && typeof s.daily !== "boolean")
    )
      throw new Error("Ongeldige set of mapverwijzing.");
  for (const s of raw.sets) validateCurriculum(s.curriculum);
  for (const n of raw.notes) {
    if (
      !sets.has(n.setId) ||
      !Array.isArray(n.tags) ||
      n.tags.some((t) => typeof t !== "string") ||
      typeof n.front !== "string" ||
      typeof n.back !== "string"
    )
      throw new Error("Ongeldige notitie.");
    validateNote(n);
  }
  const templateKeys = new Set();
  const noteMap = new Map(raw.notes.map((n) => [n.id, n]));
  for (const c of raw.cards) {
    if (!notes.has(c.noteId))
      throw new Error("Kaart zonder bijbehorende notitie.");
    if (!templatesFor(noteMap.get(c.noteId)).includes(c.template))
      throw new Error("Ongeldig kaartsjabloon.");
    const key = `${c.noteId}|${c.template}`;
    if (templateKeys.has(key)) throw new Error("Dubbel kaartsjabloon.");
    templateKeys.add(key);
    const s = c.schedule;
    if (typeof c.suspended !== "boolean")
      throw new Error("Ongeldige pauzestatus.");
    if (
      !s ||
      ![0, 1, 2, 3].includes(s.state) ||
      !Number.isFinite(s.due) ||
      Math.abs(s.due) > 8.64e15
    )
      throw new Error("Ongeldige herhalingsplanning.");
    for (const k of [
      "stability",
      "difficulty",
      "elapsed_days",
      "scheduled_days",
      "reps",
      "lapses",
      "learning_steps",
    ])
      if (!Number.isFinite(s[k]) || s[k] < 0)
        throw new Error(`Ongeldige planningwaarde: ${k}.`);
    if (
      s.difficulty > 10 ||
      (s.last_review !== null &&
        (!Number.isFinite(s.last_review) ||
          Math.abs(s.last_review) > 8.64e15)) ||
      !Number.isFinite(c.buriedUntil ?? 0)
    )
      throw new Error("Ongeldige geheugentoestand.");
  }
  for (const n of raw.notes)
    for (const t of templatesFor(n))
      if (!templateKeys.has(`${n.id}|${t}`))
        throw new Error("Er ontbreekt een kaart bij een notitie.");
  if (
    raw.activities != null &&
    (!Array.isArray(raw.activities) || raw.activities.length > 1000000)
  )
    throw new Error("Ongeldig oefenlogboek.");
  for (const a of raw.activities ?? [])
    if (
      !cards.has(a.cardId) ||
      typeof a.id !== "string" ||
      !Number.isFinite(a.time) ||
      !["recognition", "application", "practice"].includes(a.form) ||
      typeof a.success !== "boolean"
    )
      throw new Error("Ongeldig oefenlogboek.");
  if (raw.rounds != null && (!Array.isArray(raw.rounds) || raw.rounds.length > 10000))
    throw new Error("Ongeldig rondelogboek.");
  for (const rd of raw.rounds ?? [])
    if (
      typeof rd?.id !== "string" ||
      typeof rd?.day !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(rd.day) ||
      (rd.scope != null &&
        (typeof rd.scope?.type !== "string" ||
          typeof rd.scope?.id !== "string"))
    )
      throw new Error("Ongeldig rondelogboek.");
  for (const c of raw.cards)
    if (
      (c.practiceMark && !["known", "unknown"].includes(c.practiceMark)) ||
      !Number.isFinite(c.practiceAt ?? 0)
    )
      throw new Error("Ongeldige swipe-markering.");
  for (const r of raw.reviews)
    if (
      !cards.has(r.cardId) ||
      !Number.isFinite(r.time) ||
      ![1, 2, 3, 4].includes(r.rating) ||
      typeof r.day !== "string" ||
      (r.partial != null && typeof r.partial !== "boolean")
    )
      throw new Error("Ongeldig leerlogboek.");
  const settings = { ...DEFAULT_SETTINGS, ...raw.settings };
  if (
    !Number.isInteger(settings.newPerDay) ||
    settings.newPerDay < 0 ||
    settings.newPerDay > 100000 ||
    !Number.isInteger(settings.sessionSize) ||
    settings.sessionSize < 5 ||
    settings.sessionSize > 200 ||
    !Number.isFinite(settings.retention) ||
    settings.retention < 0.8 ||
    settings.retention > 0.95 ||
    !["think", "write"].includes(settings.answerMode) ||
    !["system", "light", "dark", "eink"].includes(settings.theme) ||
    typeof settings.mix !== "boolean" ||
    typeof settings.dailyLimit !== "boolean" ||
    typeof settings.scaffold !== "boolean" ||
    ![1, 3, 5].includes(settings.exploreSize) ||
    typeof settings.application !== "boolean" ||
    typeof settings.flashShuffle !== "boolean" ||
    !Number.isInteger(settings.dailyGoal) ||
    settings.dailyGoal < 1 ||
    settings.dailyGoal > 10
  )
    throw new Error("Ongeldige instellingen.");
  const migratedSets = (raw.sets ?? []).map((s) => {
    if (
      s.daily == null &&
      raw.folders.some((f) => f.id === s.folderId && f.daily)
    )
      return { ...s, daily: true };
    return s;
  });
  const migratedFolders = (raw.folders ?? []).map((f) =>
    f.daily ? { ...f, daily: false } : f,
  );
  // Cards planned before the three-month ceiling existed may still point
  // years ahead. Pull those in once, relative to their last review.
  const cap = MAX_INTERVAL_DAYS * 86400000;
  const migratedCards = (raw.cards ?? []).map((c) => {
    const s = c.schedule;
    if (
      !s ||
      s.state === State.New ||
      !Number.isFinite(s.last_review) ||
      !Number.isFinite(s.due) ||
      s.due <= s.last_review + cap
    )
      return c;
    return {
      ...c,
      schedule: { ...s, due: s.last_review + cap },
    };
  });
  return {
    ...raw,
    sets: migratedSets,
    folders: migratedFolders,
    cards: migratedCards,
    activities: raw.activities ?? [],
    rounds: raw.rounds ?? [],
    settings,
    revision: Number.isInteger(raw.revision) ? raw.revision : 0,
  };
}

// Dagdoel and week rhythm derive purely from finished rounds: no extra
// counters to maintain, nothing to migrate, and merges stay trivial.
export function roundsByDay(rounds) {
  const counts = new Map();
  for (const r of rounds ?? []) {
    const day = r?.day;
    if (typeof day !== "string") continue;
    counts.set(day, (counts.get(day) ?? 0) + 1);
  }
  return counts;
}
const WEEKDAY_INITIALS = ["zo", "ma", "di", "wo", "do", "vr", "za"];
function weekColumns(now = Date.now()) {
  const out = [],
    base = new Date(now);
  for (let i = 6; i >= 0; i--) {
    const t = new Date(base);
    t.setDate(base.getDate() - i);
    out.push({
      day: localDay(t.getTime()),
      initial: WEEKDAY_INITIALS[t.getDay()],
      today: i === 0,
    });
  }
  return out;
}
export function habitWeek(rounds, now = Date.now()) {
  const counts = roundsByDay(rounds);
  return weekColumns(now).map((c) => ({
    ...c,
    done: (counts.get(c.day) ?? 0) > 0,
  }));
}
function mondayKey(time) {
  const d = new Date(time);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return localDay(d.getTime());
}
// Consecutive days with a finished round. Forgiving by design: an empty
// today is still open, and each calendar week absorbs one missed day
// instead of resetting to zero.
export function streakDays(rounds, now = Date.now()) {
  const days = new Set(roundsByDay(rounds).keys()),
    graced = new Set(),
    cursor = new Date(now);
  let streak = 0,
    first = true;
  for (let guard = 0; guard < 4000; guard++) {
    const key = localDay(cursor.getTime());
    if (days.has(key)) streak++;
    else if (first) {
      // Today may still happen.
    } else {
      const week = mondayKey(cursor.getTime());
      if (graced.has(week)) break;
      graced.add(week);
    }
    first = false;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

// Which mandatory sets does a finished round count for? Set rounds
// resolve exactly; folder rounds count every set inside; tag selections
// and legacy entries without a scope count everywhere studied.
export function roundSets(round, state) {
  const scope = round?.scope ?? { type: "all" };
  if (scope.type === "set")
    return new Set(
      state.sets.some((x) => x.id === scope.id) ? [scope.id] : [],
    );
  if (scope.type === "folder") {
    const inside = folderDescendants(state, scope.id);
    return new Set(
      state.sets.filter((x) => inside.has(x.folderId)).map((x) => x.id),
    );
  }
  return new Set(state.sets.map((x) => x.id));
}
// Week grid: days on X, mandatory sets on Y. Sets opt in with daily;
// without any, a single "Alles" row keeps the previous overview.
export function dailyGrid(state, now = Date.now()) {
  const columns = weekColumns(now),
    mandatory = state.sets.filter((x) => x.daily),
    rows =
      mandatory.length > 0
        ? mandatory.map((x) => ({ key: x.id, title: x.title }))
        : [{ key: "all", title: "Alles" }];
  const counts = roundsByDay(state.rounds),
    byVakDay = new Map();
  for (const r of state.rounds ?? []) {
    const day = r?.day;
    if (typeof day !== "string") continue;
    for (const id of roundSets(r, state)) byVakDay.set(id + "|" + day, true);
  }
  return {
    columns,
    rows: rows.map((row) => ({
      ...row,
      cells: columns.map((c) =>
        row.key === "all"
          ? (counts.get(c.day) ?? 0) > 0
          : byVakDay.has(row.key + "|" + c.day),
      ),
    })),
  };
}
