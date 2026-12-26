// Lightweight sessionStorage persistence for an active mobile study round.
// Undo snapshots are omitted so stored JSON stays small.
export const SESSION_KEY = "helder-active-session";

export function serializeSession(session) {
  if (!session) return null;
  return JSON.stringify({ ...session, lastUndo: null, flashUndo: null });
}

export function persistSession(session, storage = globalThis.sessionStorage) {
  try {
    if (!storage) return;
    if (!session) storage.removeItem(SESSION_KEY);
    else storage.setItem(SESSION_KEY, serializeSession(session));
  } catch {}
}

export function restoreSession(state, storage = globalThis.sessionStorage) {
  try {
    if (!storage || !state) return null;
    const raw = storage.getItem(SESSION_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (
      !saved ||
      !Array.isArray(saved.queue) ||
      !saved.scope ||
      !["learn", "flash", "explore"].includes(saved.mode)
    )
      return null;
    const cardIds = new Set(state.cards.map((c) => c.id));
    saved.queue = saved.queue.filter((id) => cardIds.has(id));
    if (saved.exploration?.ids) {
      saved.exploration.ids = saved.exploration.ids.filter((id) =>
        cardIds.has(id),
      );
      if (!saved.exploration.ids.length) delete saved.exploration;
    }
    if (saved.application && !cardIds.has(saved.application.cardId))
      delete saved.application;
    if (!saved.queue.length && !saved.completed?.length) return null;
    return saved;
  } catch {
    return null;
  }
}

// Pure predicate: should finishing this session append a round entry?
export function shouldLogRound(session) {
  if (!session || session.mode === "explore" || session.roundLogged)
    return false;
  if (session.application) return false;
  const activeId =
    session.exploration
      ? session.exploration.ids[session.exploration.index]
      : session.mode === "flash"
        ? session.queue[session.index]
        : session.queue[0];
  if (activeId) return false;
  return session.mode === "flash"
    ? Object.keys(session.flashMarks ?? {}).length > 0
    : (session.completed?.length ?? 0) > 0;
}
