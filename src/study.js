import {
  queueFor,
  scopeCards,
  stats,
  noteDeadline,
  deadlineCutoff,
  daysUntilDeadline,
} from "./model.js?v=3.1.76";
import { shuffle, uid } from "./utils.js?v=3.1.76";
import { exploredCardIds } from "./learning.js?v=3.1.76";
// A learn round stays steady: new terms are only explored while due
// reviews plus terms still awaiting their first rating stay below this
// total. Nothing new is added mid-round; the rest waits for later rounds.
const MAX_OPEN_BEFORE_NEW = 10;
function hasUpcomingDeadline(state, queueIds, now = Date.now()) {
  const cardById = new Map(state.cards.map((c) => [c.id, c]));
  const noteById = new Map(state.notes.map((n) => [n.id, n]));
  const setById = new Map(state.sets.map((s) => [s.id, s]));
  for (const id of queueIds) {
    const c = cardById.get(id);
    const n = c && noteById.get(c.noteId);
    if (!n) continue;
    const dl = noteDeadline(setById.get(n.setId), n);
    if (!dl) continue;
    const days = daysUntilDeadline(dl, now);
    if (days !== null && days >= 0 && days <= 14 && deadlineCutoff(dl) > now)
      return true;
  }
  return false;
}
// Sessions are a UI concern, not a second scheduling algorithm. Only FSRS changes due dates.
export function createSession(
  state,
  scope,
  { mode = "learn", practice = false } = {},
) {
  const now = Date.now();
  let queue = queueFor(state, scope, now, {
    practice: mode === "flash" || mode === "explore" || practice,
  });
  if (mode === "explore") {
    const seen = new Set();
    queue = queue.filter((id) => {
      const c = state.cards.find((c) => c.id === id);
      if (!c || seen.has(c.noteId)) return false;
      seen.add(c.noteId);
      return true;
    });
  }
  const cardById = new Map(state.cards.map((c) => [c.id, c]));
  const isNew = (id) => cardById.get(id)?.schedule.state === 0;
  const isTrulyDue = (id) => {
    const c = cardById.get(id);
    return Boolean(c && c.schedule.state !== 0 && c.schedule.due <= now);
  };
  const upcomingDeadline =
    mode === "learn" && !practice && hasUpcomingDeadline(state, queue, now);
  const targetLimit = state.settings.sessionSize ?? 10;
  // One batch of new cards per learn round: explored once up front, then
  // recalled together with due reviews. Without a deadline, ten or more
  // truly-due reviews means a reviews-only round; future exam-pulled cards
  // never block new material. With an upcoming deadline (<= 14 days),
  // reserve up to half the round for new cards so the syllabus still finishes.
  let batch = [];
  if (mode === "learn" && !practice && state.settings.scaffold) {
    const warmed = new Set(exploredCardIds(state)),
      dueCount = queue.filter(isTrulyDue).length,
      inLearning = stats(state, scope, now).learning,
      freshCandidates = queue.filter((id) => isNew(id) && !warmed.has(id)),
      wantSize = state.settings.exploreSize ?? 3;
    const allowNew =
      dueCount + inLearning < MAX_OPEN_BEFORE_NEW || upcomingDeadline;
    const maxForDeadline = upcomingDeadline
      ? Math.max(1, Math.floor(targetLimit / 2))
      : wantSize;
    batch = allowNew
      ? freshCandidates.slice(0, Math.min(wantSize, maxForDeadline))
      : [];
    const keep = new Set(batch);
    queue = queue.filter(
      (id) => !isNew(id) || warmed.has(id) || keep.has(id),
    );
  } else if (upcomingDeadline && queue.some(isNew)) {
    const maxNew = Math.max(
      1,
      Math.min(state.settings.exploreSize ?? 3, Math.floor(targetLimit / 2)),
    );
    batch = queue.filter(isNew).slice(0, maxNew);
  }
  if (mode === "flash" ? state.settings.flashShuffle !== false : practice)
    queue = shuffle(queue);
  else if (state.settings.mix) {
    // Keep reserved new batch even when mixing urgent reviews into sessionSize.
    const inBatch = new Set(batch);
    const nonBatch = queue.filter((id) => !inBatch.has(id));
    const room = Math.max(0, targetLimit - batch.length);
    const sliced = nonBatch.slice(0, room);
    const fresh = sliced.filter(isNew);
    const review = sliced.filter((id) => !isNew(id));
    queue = [...shuffle(review), ...fresh];
  }
  if (batch.length) {
    // The new batch is explored first, then recalled with the reviews.
    const inBatch = new Set(batch);
    queue = [...batch, ...queue.filter((id) => !inBatch.has(id))];
  }
  // Nothing due and nothing new: freely practice up to ten random known
  // terms instead of an empty round. Planning stays untouched.
  let fallback = false;
  if (mode === "learn" && !practice && queue.length === 0) {
    const pool = shuffle(
      scopeCards(state, scope).filter((c) => !c.suspended),
    );
    const known = pool.filter((c) => c.schedule.state !== 0);
    const fresh = pool.filter((c) => c.schedule.state === 0);
    const picked = [...known, ...fresh].slice(0, 10);
    if (picked.length) {
      fallback = true;
      queue = picked.map((c) => c.id);
    }
  }
  const limit = fallback
    ? 10
    : mode === "flash"
      ? queue.length
      : state.settings.sessionSize;
  return {
    id: uid(),
    scope,
    mode,
    practice: practice || fallback,
    fallback,
    queue: queue.slice(0, limit),
    total: Math.min(queue.length, limit),
    completed: [],
    revealed: false,
    hintUsed: false,
    answer: "",
    index: 0,
    // Exploration is remembered across rounds: cards explored earlier
    // (persisted as exploration activities) are not warmed up again.
    warmedIds: exploredCardIds(state),
    startedAt: Date.now(),
    cardStartedAt: Date.now(),
    lastUndo: null,
  };
}
export function currentCardId(session) {
  if (session.exploration)
    return session.exploration.ids[session.exploration.index];
  return session.mode === "flash"
    ? session.queue[session.index]
    : session.queue[0];
}
export function advanceSession(session, cardId, rating) {
  session.completed.push({ cardId, rating });
  session.queue.shift();
  session.revealed = false;
  session.answer = "";
  session.hintUsed = false;
  session.cardStartedAt = Date.now();
}
