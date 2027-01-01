import {
  escapeHTML as e,
  uid,
  clone,
  countLabel,
  stripImages,
  localDay,
  nextMidnight,
  dateLabel,
  intervalLabel,
  shuffle,
  downloadText,
  safeURL,
} from "./utils.js?v=3.1.75";
import { icon } from "./icons.js?v=3.1.75";
import { markdown } from "./markdown.js?v=3.1.75";
import {
  parseImport,
  validateNote,
  toMarkdown,
  toTSV,
  planImportUpdates,
} from "./parser.js?v=3.1.75";
import {
  emptyCollection,
  validateCollection,
  ensureFolderPath,
  folderPath,
  folderDescendants,
  newSet,
  upsertNote,
  deleteNotes,
  duplicateGroupsForSet,
  mergeDuplicateNotes,
  resetSet,
  swapSetQA,
  setChapter,
  setChapterArchived,
  setAllChaptersArchived,
  isChapterArchived,
  setDeadline,
  noteDeadline,
  deadlinePace,
  deadlineLabel,
  clampDueToDeadline,
  scopeNotes,
  scopeCards,
  stats,
  roundsByDay,
  queueFor,
  isAvailable,
  faces,
  burySiblings,
} from "./model.js?v=3.1.75";
import {
  loadCollection,
  saveCollection,
  requestPersistentStorage,
  getDeviceValue,
  setDeviceValue,
} from "./storage.js?v=3.1.75";
import {
  previewRatings,
  scheduleRating,
  schedulePartial,
  State,
} from "./scheduler.js?v=3.1.75";
import {
  createSession,
  currentCardId,
  advanceSession,
} from "./study.js?v=3.1.75";
import { guideView } from "./guide.js?v=3.1.75";
import {
  prepareStep,
  startExploration,
  nextExploration,
  finishExploration,
  requeueExploration,
  dropExploredCard,
  beginRecall,
  recognitionOptions,
  shouldApply,
} from "./learning.js?v=3.1.75";
import {
  chapterLabel,
  levelLabel,
  labelMap,
  labelText,
} from "./curriculum.js?v=3.1.75";
import { studyScreen } from "./study-ui.js?v=3.1.75";
import { explorationScreen } from "./exploration-ui.js?v=3.1.75";
import { emailView } from "./email-ui.js?v=3.1.75";
import { setupSwipe } from "./swipe.js?v=3.1.75";
import { CloudConnection } from "./cloud.js?v=3.1.75";
import { cloudPanel, conflictBody } from "./cloud-ui.js?v=3.1.75";
import { LocalChangedError, localFromCloud } from "./sync-core.js?v=3.1.75";
import {
  setupInterface,
  syncInterface,
  closeNav,
  observeOfflineInstallation,
  offlineUpdateReady,
} from "./interface.js?v=3.1.75";
import {
  routeURL,
  route,
  routeScope,
  scopeTitle as scopeTitleFor,
  button,
  actionScope,
  getActionScope,
  emptyHTML,
  folderOptions as folderOptionsFor,
} from "./app-helpers.js?v=3.1.75";
import {
  sidebarHTML,
  todayView,
  libraryView,
  notesView,
  settingsView,
  notFoundView,
} from "./views.js?v=3.1.75";
import { noteFields, readNoteFields } from "./modals.js?v=3.1.75";
import {
  persistSession,
  restoreSession,
  shouldLogRound,
} from "./session-store.js?v=3.1.75";
import {
  scopeNotesForGame,
  noteCardId,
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
} from "./games.js?v=3.1.75";
import { playLobbyView, playRoundView } from "./games-ui.js?v=3.1.75";

let cloud;
let state,
  session = null,
  game = null,
  gameTimer = null,
  gameScope = { mode: "all", chapters: [], level: "" },
  draft = null,
  lastArchiveUndo = null,
  preserveFilterOnce = false,
  writeChain = Promise.resolve(),
  installPrompt = null,
  toastTimer,
  searchTimer,
  refreshTimer;
const ui = {
  query: "",
  tag: "",
  page: 0,
  collapsed: new Set(),
  grading: false,
  level: "",
  levelChoice: false,
  chapter: "",
  detailTab: "overview",
};
const main = document.querySelector("#main"),
  sidebar = document.querySelector("#sidebar"),
  modal = document.querySelector("#modal");
const channel =
  "BroadcastChannel" in window
    ? new BroadcastChannel("helder-collection")
    : null;
const $ = (selector, root = document) => root.querySelector(selector);
const scopeTitle = (scope) => scopeTitleFor(state, scope);
const folderOptions = (selected = null, exclude = null) =>
  folderOptionsFor(state, selected, exclude);
function applyTheme() {
  const theme = state.settings.theme;
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta)
    meta.setAttribute(
      "content",
      theme === "eink" ? "#ffffff" : theme === "dark" ? "#17171a" : "#f8f7f5",
    );
}
function toast(
  message,
  { error = false, action = "", label = "", sticky = false } = {},
) {
  clearTimeout(toastTimer);
  const box = $("#toast");
  box.hidden = false;
  box.className = `toast${error ? " error" : ""}`;
  box.innerHTML = `<span>${e(message)}</span>${action ? button(label, action, "soft") : ""}<button class="icon-button" data-action="dismiss-toast" aria-label="Melding sluiten">${icon("close")}</button>`;
  if (!sticky)
    toastTimer = setTimeout(() => (box.hidden = true), error ? 9000 : 4500);
}
function errorMessage(error) {
  console.error(error);
  toast(
    error?.name === "QuotaExceededError"
      ? "De lokale opslag is vol. Exporteer een back-up voordat je gegevens verwijdert."
      : (error?.message ?? "Er ging iets mis."),
    {
      error: true,
      action: error?.name === "ConflictError" ? "reload" : "",
      label: "Herlaad",
      sticky: error?.name === "ConflictError",
    },
  );
}
async function mutate(updater, { render = true, remote = false } = {}) {
  const operation = writeChain
    .catch(() => {})
    .then(async () => {
      const next = clone(state);
      const result = updater(next);
      next.revision = state.revision + 1;
      await saveCollection(next, state.revision, { cloned: true });
      state = next;
      if (!remote) cloud?.markDirty();
      applyTheme();
      channel?.postMessage({ revision: next.revision });
      if (render) renderApp();
      return result;
    });
  writeChain = operation;
  return operation;
}
function renderSidebar() {
  sidebar.innerHTML = sidebarHTML(state, ui);
}
function renderApp({ keepFocus = false } = {}) {
  if (!state) return;
  const old = keepFocus ? document.activeElement : null,
    position = old?.selectionStart,
    id = old?.id;
  renderSidebar();
  const r = route();
  let content;
  if (r.type === "study" && session) content = studyView();
  else if (r.type === "study")
    content = `<div class="page">${emptyHTML("Je antwoorden zijn bewaard.", "Na een herlaadbeurt maak je een nieuwe ronde op basis van je actuele planning.", "Naar Vandaag", "go-today")}</div>`;
  else if (r.type === "today") content = todayView(state);
  else if (["library", "folder"].includes(r.type))
    content = libraryView(state, ui, r);
  else if (["set", "tag", "difficult"].includes(r.type))
    content = notesView(state, ui, r);
  else if (r.type === "play") content = playView(r.id);
  else if (r.type === "settings") content = settingsView(state, cloud, installPrompt);
  else if (r.type === "guide") content = guideView();
  else content = notFoundView();
  main.innerHTML = content;
  syncInterface(r, stats(state));
  persistSession(session);
  refreshCloudUI();
  document.title = `${r.type === "study" ? "Oefenen" : r.type === "play" ? "Spelen" : r.type === "today" ? "Vandaag" : r.type === "settings" ? "Instellingen" : r.type === "guide" ? "Zo werkt het" : r.type === "library" ? "Bibliotheek" : scopeTitle(routeScope(r))} · Helder`;
  if (keepFocus && id) {
    const replacement = document.getElementById(id);
    if (replacement) {
      replacement.focus({ preventScroll: true });
      if (position != null)
        try {
          replacement.setSelectionRange(position, position);
        } catch {}
    }
  }
}
function startStudy(scope, mode = "learn", practice = false) {
  session = createSession(state, scope, { mode, practice });
  ui.grading = false;
  if (!session.total && ["flash", "explore"].includes(mode)) {
    session = null;
    toast(
      "Geen actieve kaarten in deze selectie. Controleer je filter of gepauzeerde kaarten.",
    );
    return;
  }
  location.hash = "#/study";
  renderApp();
  window.scrollTo(0, 0);
}
function learningPending() {
  if (!session) return [];
  return scopeCards(state, session.scope)
    .filter(
      (c) =>
        isAvailable(c) &&
        [State.Learning, State.Relearning].includes(c.schedule.state),
    )
    .sort((a, b) => a.schedule.due - b.schedule.due);
}
function studyView() {
  prepareStep(session, state);
  if (session.exploration)
    return explorationScreen(state, session, { button, scopeTitle });
  return studyScreen(state, session, {
    button,
    scopeTitle,
    finishedView,
    grading: ui.grading,
  });
}
async function logRoundIfDone() {
  if (!shouldLogRound(session)) return;
  session.roundLogged = true;
  await mutate(
    (next) => {
      next.rounds ??= [];
      next.rounds.push({
        id: uid(),
        day: localDay(),
        scope: {
          type: session.scope?.type ?? "all",
          id: session.scope?.id ?? "",
        },
      });
      if (next.rounds.length > 2000) next.rounds = next.rounds.slice(-2000);
    },
    { render: false },
  );
}
function finishedView() {
  if (session.mode === "explore")
    return `<div class="study-page"><header class="study-header">${button("Terug", "end-study", "ghost", "", "back")}<div class="study-context"><h1>Je verkenningsronde</h1><p>${e(scopeTitle(session.scope))}</p></div><span></span></header><section class="finish-card"><div class="finish-icon">${icon("book")}</div><h1>Een eerste kennismaking.</h1><p>${session.exploredIds?.length ?? 0} kaarten verkend.</p><div class="actions">${button("Nu zelf ophalen", "start-learn", "primary", actionScope(session.scope), "arrow")}${button("Terug naar overzicht", "end-study")}</div></section></div>`;
  const goal = state.settings.dailyGoal ?? 1,
    goalMet = (roundsByDay(state.rounds).get(localDay()) ?? 0) >= goal;
  if (session.mode === "flash") {
    const marks = session.flashMarks ?? {},
      known = Object.values(marks).filter((v) => v === "known").length,
      unknown = Object.values(marks).filter((v) => v === "unknown").length,
      skipped = session.total - known - unknown;
    return `<div class="study-page"><header class="study-header">${button("Terug", "end-study", "ghost", "", "back")}<div class="study-context"><h1>Je sorteerronde</h1><p>${e(scopeTitle(session.scope))}</p></div><span></span></header><section class="finish-card"><div class="finish-icon">${icon("check")}</div><h1>Wat wil je nog oefenen?</h1><div class="finish-stats"><div><strong>${known}</strong><span>gekend</span></div><div><strong>${unknown}</strong><span>nog niet</span></div><div><strong>${Math.max(0, skipped)}</strong><span>overgeslagen</span></div></div><div class="actions">${unknown ? button("De moeilijke opnieuw", "repeat-unknown", "primary", "", "refresh") : ""}${button("Terug naar overzicht", "end-study", unknown ? "" : "primary")}${button("Alle kaarten opnieuw", "restart-flash", "ghost", "", "stack")}</div>${session.flashUndo ? button("Laatste swipe ongedaan", "undo-flash", "ghost", "", "undo") : ""}</section></div>`;
  }
  const completed = session.completed.length,
    good = session.completed.filter((r) => r.rating > 1).length,
    pending = !session.practice ? learningPending() : [],
    next = pending[0],
    canContinue =
      !session.practice && queueFor(state, session.scope).length > 0;
  const minutes = Math.max(
    1,
    Math.round((Date.now() - session.startedAt) / 60000),
  );
  return `<div class="study-page"><header class="study-header">${button("Terug", "end-study", "ghost", "", "back")}<div class="study-context"><h1>${e(scopeTitle(session.scope))}</h1></div><span></span></header><section class="finish-card"><div class="finish-icon">${icon("check")}</div><h1>${completed ? "Deze ronde zit erop." : "Voor nu is er niets aan de beurt."}</h1>${session.practice ? "<p>Vrij geoefend, zonder je planning te wijzigen.</p>" : ""}${completed ? `<div class="finish-stats"><div><strong>${completed}</strong><span>beoordeeld</span></div><div><strong>${good}</strong><span>als correct beoordeeld</span></div><div><strong>${minutes}</strong><span>${minutes === 1 ? "minuut" : "minuten"}</span></div></div>` : ""}${next ? `<div class="timer-line" id="pending-time" data-due="${next.schedule.due}">${countLabel(pending.length, "kaart", "kaarten")} in de leerfase. Volgende ${next.schedule.due <= Date.now() ? "is nu beschikbaar" : "over " + intervalLabel(next.schedule.due)}.</div>` : ""}<div class="actions">${canContinue ? button("Volgende ronde", "continue-learning", "primary", "", "arrow") : ""}${button("Terug naar overzicht", "end-study", canContinue ? "" : "primary")}${button("Vrij oefenen", "switch-flash", "ghost", "", "stack")}</div>${session.lastUndo ? `<div class="actions" style="margin-top:16px">${button("Laatste beoordeling ongedaan", "undo-grade", "ghost", "", "undo")}</div>` : ""}${goalMet ? `<p class="goal-met">${icon("check")} Dagdoel gehaald</p>` : ""}</section></div>`;
}
async function grade(rating, { partial = false } = {}) {
  if (
    ui.grading ||
    !session?.revealed ||
    session.mode !== "learn" ||
    session.exploration ||
    session.phase !== "recall"
  )
    return;
  if ((session.hintUsed && rating !== 1) || (session.introSeen && rating === 4))
    return;
  ui.grading = true;
  document.querySelectorAll(".grade").forEach((b) => (b.disabled = true));
  const id = currentCardId(session),
    oldSession = clone(session),
    now = Date.now();
  oldSession.lastUndo = null; // Keep only one reversible action, not an ever-growing history chain.
  try {
    if (!session.practice) {
      const reviewId = uid();
      let snapshot;
      await mutate(
        (next) => {
          const card = next.cards.find((c) => c.id === id);
          if (!card) throw new Error("Deze kaart is verwijderd.");
          snapshot = next.cards
            .filter((c) => c.noteId === card.noteId)
            .map(clone);
          const result = partial
              ? schedulePartial(card, next.settings.retention, now)
              : scheduleRating(card, rating, next.settings.retention, now),
            wasNew = card.schedule.state === State.New;
          const note = next.notes.find((n) => n.id === card.noteId);
          const set = note ? next.sets.find((s) => s.id === note.setId) : null;
          const dl = note && set ? noteDeadline(set, note) : null;
          card.schedule = dl
            ? clampDueToDeadline(result.schedule, dl, now)
            : result.schedule;
          burySiblings(next, card, now);
          next.reviews.push({
            id: reviewId,
            cardId: id,
            time: now,
            day: localDay(now),
            rating,
            ...(partial ? { partial: true } : {}),
            wasNew,
            hintUsed: session.hintUsed,
            assisted: !!(session.hintUsed || session.introSeen),
            form: "recall",
            retention: next.settings.retention,
            ms: Math.min(900000, now - session.cardStartedAt),
          });
        },
        { render: false },
      );
      advanceSession(session, id, rating);
      session.lastUndo = { reviewId, snapshot, session: oldSession };
    } else {
      advanceSession(session, id, rating);
      session.lastUndo = null;
    }
    const studiedCard = state.cards.find((c) => c.id === id),
      studiedNote = state.notes.find((n) => n.id === studiedCard?.noteId);
    const applicationNext =
      !session.practice &&
      studiedCard?.template === "forward" &&
      shouldApply(state, studiedCard, studiedNote, rating);
    session.intro = false;
    session.introSeen = false;
    session.preparedId = null;
    if (applicationNext)
      session.application = {
        cardId: id,
        answer: "",
        revealed: false,
        fromRecall: true,
      };
    ui.grading = false;
    // Bring back short-term cards only when truly due, never early and never above round size.
    const due = queueFor(state, session.scope, Date.now());
    if (
      !session.practice &&
      session.completed.length + session.queue.length < session.total
    ) {
      const extra = due.filter((cardId) => !session.queue.includes(cardId));
      session.queue.push(
        ...extra.slice(
          0,
          session.total - session.completed.length - session.queue.length,
        ),
      );
    }
    await logRoundIfDone();
    renderApp();
    window.scrollTo(0, 0);
  } catch (error) {
    ui.grading = false;
    renderApp();
    throw error;
  }
}
async function undoGrade() {
  const undo = session?.lastUndo;
  if (!undo || ui.grading) return;
  ui.grading = true;
  try {
    await mutate(
      (next) => {
        const log = next.reviews.find((r) => r.id === undo.reviewId);
        if (!log) throw new Error("Deze beoordeling is niet meer beschikbaar.");
        const latest = next.reviews
          .filter((r) => r.cardId === log.cardId)
          .at(-1);
        if (latest.id !== log.id)
          throw new Error("Deze kaart is later al opnieuw beoordeeld.");
        for (const saved of undo.snapshot) {
          const idx = next.cards.findIndex((c) => c.id === saved.id);
          if (idx >= 0) next.cards[idx] = saved;
        }
        next.reviews = next.reviews.filter((r) => r.id !== undo.reviewId);
      },
      { render: false },
    );
    session = undo.session;
    session.lastUndo = null;
    ui.grading = false;
    renderApp();
  } catch (error) {
    ui.grading = false;
    throw error;
  }
}
function navigateBack() {
  const scope = session?.scope;
  session = null;
  persistSession(null);
  ui.grading = false;
  location.hash =
    scope &&
    ["set", "folder", "tag", "difficult"].includes(scope.type)
      ? routeURL(scope.type, scope.id)
      : "#/today";
  renderApp();
}
function stopGameTimer() {
  if (gameTimer) {
    clearInterval(gameTimer);
    gameTimer = null;
  }
}
async function flushGameLogs(g) {
  if (!g?.pendingLogs?.length) return;
  const entries = g.pendingLogs.splice(0);
  await mutate(
    (next) => {
      next.activities ??= [];
      for (const entry of entries) {
        if (next.cards.some((c) => c.id === entry.cardId))
          next.activities.push(entry);
      }
    },
    { render: false },
  );
}
function recordGameLog(g, noteId, success) {
  const cardId = noteCardId(state, noteId);
  if (!cardId) return;
  g.pendingLogs.push({
    id: uid(),
    cardId,
    time: Date.now(),
    form: "practice",
    round: "game",
    gameType: g.type,
    success: Boolean(success),
  });
}
function startSprintTimer() {
  stopGameTimer();
  if (!game || game.type !== "sprint" || game.revealed || game.finished) return;
  if (state?.settings?.theme === "eink") return;
  gameTimer = setInterval(() => {
    if (!game || game.type !== "sprint" || game.revealed || game.finished) {
      stopGameTimer();
      return;
    }
    game.remaining = Math.max(0, game.remaining - 1);
    const bar = $(".sprint-timer span");
    if (bar) bar.style.width = `${(game.remaining / 25) * 100}%`;
    if (game.remaining <= 0) {
      stopGameTimer();
      game.revealed = true;
      renderApp();
    }
  }, 1000);
}
function startGameRound(setId, type, opts = {}) {
  stopGameTimer();
  const set = state.sets.find((s) => s.id === setId);
  if (!set) return;
  const notes = scopeNotesForGame(state, setId, gameScope);
  const base = {
    setId,
    type,
    opts,
    title: {
      match: "Koppel-bord",
      sort: "Stromingen-sorteerder",
      timeline: "Tijdlijn-bouwer",
      intruder: "De Indringer",
      detective: "Wie zou dit zeggen?",
      line: "De Grote Lijn",
      sprint: "2-Zinnen-Sprint",
      duel: "Verwar-duel (A of B)",
      truefalse: "Waar / Niet waar",
      type: "Typen (Write)",
      exam: "Mini-Examentest",
    }[type],
    correct: 0,
    total: 0,
    finished: false,
    feedback: null,
    pendingLogs: [],
    wrongQuestions: [],
  };
  if (type === "match") {
    const data = buildMatchRound(notes, { mode: opts.mode || "def" });
    if (!data) {
      toast("Te weinig kaarten voor een koppelronde.");
      return;
    }
    game = {
      ...base,
      data,
      total: data.pairs.length,
      matched: [],
      missed: new Set(),
      selectedLeft: null,
      selectedRight: null,
      wrongPair: null,
    };
  } else if (type === "sort") {
    const data = buildSortRound(notes, {
      axis: opts.axis || "stroming",
      set,
      boardMode: opts.boardMode || "quick",
    });
    if (!data) {
      toast("Te weinig kaarten voor deze sorteer-as.");
      return;
    }
    game = {
      ...base,
      data,
      total: data.items.length,
      queue: data.items.map((i) => i.noteId),
      retried: new Set(),
      missed: new Set(),
      index: 0,
      placed: {},
      selectedItem: data.items[0]?.noteId ?? null,
    };
  } else if (type === "timeline") {
    const data = buildTimelineRound(notes);
    if (!data) {
      toast("Minstens 4 kaarten met eeuw:: tag nodig.");
      return;
    }
    game = {
      ...base,
      data,
      total: 1,
      orderIds: [],
      checked: false,
      wrongIds: [],
    };
  } else if (type === "intruder") {
    const data = buildIntruderRound(notes, {
      axis: opts.axis || "stroming",
      set,
    });
    if (!data) {
      toast("Geen eenduidige indringervragen mogelijk in deze selectie.");
      return;
    }
    game = {
      ...base,
      data,
      total: data.questions.length,
      index: 0,
      answered: null,
    };
  } else if (type === "detective") {
    const data = buildDetectiveRound(notes, { mode: opts.mode || "mix" });
    if (!data) {
      toast("Minstens 4 unieke denker:: tags nodig.");
      return;
    }
    game = {
      ...base,
      data,
      total: data.questions.length,
      index: 0,
      answered: null,
    };
  } else if (type === "line") {
    const data = buildLineRound(notes, opts.lineName);
    if (!data) {
      toast("Minstens 3 kaarten met deze lijn:: tag nodig.");
      return;
    }
    game = {
      ...base,
      data,
      total: (data.hasChronology ? 1 : 0) + data.orderedItems.length,
      phase: data.hasChronology ? "order" : "match",
      orderIds: [],
      checked: false,
      wrongIds: [],
      matched: [],
      missed: new Set(),
      selectedLeft: null,
      selectedRight: null,
      rightOrder: shuffle(data.orderedItems.map((i) => i.noteId)),
    };
  } else if (type === "sprint") {
    const data = buildSprintRound(notes);
    if (!data) {
      toast("Geen kaarten in deze selectie.");
      return;
    }
    game = {
      ...base,
      data,
      total: data.items.length,
      index: 0,
      revealed: false,
      remaining: 25,
    };
    renderApp();
    startSprintTimer();
    return;
  } else if (type === "duel") {
    const data = buildDuelRound(notes);
    if (!data) {
      toast("Geen verwar:: koppelingen gevonden.");
      return;
    }
    game = { ...base, data, total: data.questions.length, index: 0, answered: null };
  } else if (type === "truefalse") {
    const data = buildTrueFalseRound(notes);
    if (!data) {
      toast("Minstens 2 kaarten nodig.");
      return;
    }
    game = { ...base, data, total: data.questions.length, index: 0, answered: null };
  } else if (type === "type") {
    const data = buildTypeRound(notes);
    if (!data) {
      toast("Geen kaarten in deze selectie.");
      return;
    }
    game = {
      ...base,
      data,
      total: data.questions.length,
      index: 0,
      answered: null,
      typeOk: false,
      hintShown: false,
      draftInput: "",
    };
    renderApp();
    setTimeout(() => $("#game-type-input")?.focus(), 0);
    return;
  } else if (type === "exam") {
    const data = buildExamRound(notes, { set });
    if (!data) {
      toast("Minstens 4 kaarten nodig.");
      return;
    }
    game = {
      ...base,
      data,
      total: data.questions.length,
      index: 0,
      answered: null,
      typeOk: false,
      hintShown: false,
      draftInput: "",
    };
    renderApp();
    if (data.questions[0]?.kind === "type")
      setTimeout(() => $("#game-type-input")?.focus(), 0);
    return;
  }
  renderApp();
}
async function finishGameRound() {
  stopGameTimer();
  if (!game) return;
  game.finished = true;
  await flushGameLogs(game);
  renderApp();
}
function playView(setId) {
  const set = state.sets.find((s) => s.id === setId);
  if (!set) return notFoundView();
  if (game && game.setId === setId) return playRoundView(state, set, game);
  const notes = scopeNotesForGame(state, setId, gameScope);
  return playLobbyView(state, set, notes, gameScope);
}
function openModal(title, subtitle, body, footer = "") {
  modal.innerHTML = `<header class="modal-head"><div><h2 id="modal-title">${e(title)}</h2>${subtitle ? `<p>${e(subtitle)}</p>` : ""}</div><button class="icon-button" data-action="close-modal" aria-label="Venster sluiten">${icon("close")}</button></header><div class="modal-body">${body}<p class="inline-error" id="modal-error" role="alert" hidden></p></div>${footer ? `<footer class="modal-foot">${footer}</footer>` : ""}`;
  if (!modal.open) modal.showModal();
}
function modalError(error) {
  const box = $("#modal-error");
  if (box) {
    box.hidden = false;
    box.textContent = error.message ?? String(error);
    box.scrollIntoView({ block: "nearest" });
  } else errorMessage(error);
}
function confirmModal(
  title,
  text,
  callback,
  { label = "Verwijderen", danger = true } = {},
) {
  draft = { type: "confirm", callback };
  openModal(
    title,
    "",
    `<p>${e(text)}</p>`,
    `<div class="actions">${button("Annuleren", "close-modal")}${button(label, "confirm", danger ? "danger" : "primary")}</div>`,
  );
}
function openEmail(mode = "login", email = "") {
  if (!["login", "register", "forgot", "update"].includes(mode)) return;
  if (mode === "update" && !cloud?.recovering) {
    toast("Gebruik eerst een geldige herstellink.", { error: true });
    return;
  }
  const view = emailView(mode, email);
  draft = { type: "email", mode };
  openModal(
    view.title,
    view.subtitle,
    view.body,
    `<div class="actions">${button("Annuleren", "close-modal")}<button class="btn primary" type="submit" form="email-auth-form" data-auth-submit>${view.action}</button></div>`,
  );
  setTimeout(
    () => $(mode === "update" ? "#auth-password" : "#auth-email")?.focus(),
    0,
  );
}
async function submitEmail(event) {
  event.preventDefault();
  const form = event.target,
    submit = $("[data-auth-submit]");
  if (!form.reportValidity() || submit?.disabled) return;
  const mode = form.dataset.mode,
    email = $("#auth-email")?.value.trim() ?? "",
    password = $("#auth-password")?.value ?? "";
  if (
    ["register", "update"].includes(mode) &&
    (password.length < 8 || password !== $("#auth-password-confirm").value)
  ) {
    modalError(
      new Error("Gebruik minstens 8 tekens en herhaal hetzelfde wachtwoord."),
    );
    return;
  }
  if (submit) submit.disabled = true;
  try {
    const result = await cloud.emailAuth(mode, email, password);
    form
      .querySelectorAll('input[type="password"]')
      .forEach((el) => (el.value = ""));
    if (mode === "forgot" || (mode === "register" && !result.session)) {
      draft = { type: "email-notice" };
      openModal(
        mode === "forgot" ? "Controleer je e-mail" : "Bevestig je e-mailadres",
        "Je lokale bibliotheek is niet veranderd.",
        `<p>${mode === "forgot" ? "Als dit adres een account heeft, ontvang je een herstellink. Controleer ook je spammap." : "Als de registratie is geaccepteerd, ontvang je een bevestigingsmail. Open de link en meld je daarna aan. Heb je al een account? Gebruik aanmelden of wachtwoordherstel."}</p><p class="small muted">Geen mail? De projecteigenaar controleert SMTP, quota en de Site URL in Supabase. Zet verificatie niet uit.</p>`,
        button("Naar aanmelden", "email-mode", "primary", 'data-mode="login"'),
      );
    } else {
      modal.close();
      draft = null;
      refreshCloudUI();
      await cloud.sync();
      toast(
        mode === "update"
          ? "Je nieuwe wachtwoord is bewaard."
          : "Aangemeld. Verbind je bibliotheek om sync in te schakelen.",
      );
    }
  } catch (error) {
    form
      .querySelectorAll('input[type="password"]')
      .forEach((el) => (el.value = ""));
    modalError(error);
  } finally {
    if (submit?.isConnected) submit.disabled = false;
  }
}
function openBuilder({ setId = null, folderId = null } = {}) {
  const existing = state.sets.find((s) => s.id === setId);
  draft = {
    type: "builder",
    setId: existing?.id ?? null,
    tab: "manual",
    notes: [],
    folderId:
      folderId ??
      existing?.folderId ??
      (route().type === "folder" ? route().id : null),
    title: existing?.title ?? "",
    description: existing?.description ?? "",
    importText: "",
    format: "auto",
    updateExisting: Boolean(existing),
    parsed: null,
  };
  renderBuilder();
}
function builderSync() {
  if (draft?.type !== "builder") return;
  draft.title = $("#set-title")?.value ?? draft.title;
  draft.description = $("#set-description")?.value ?? draft.description;
  draft.folderId = $("#set-folder")?.value || null;
  if ($("#import-update-existing"))
    draft.updateExisting = $("#import-update-existing").checked;
  if ($("#import-text")) {
    draft.importText = $("#import-text").value;
    draft.format = $("#import-format").value;
  }
  if ($("#note-front")) draft.pending = readNoteFields();
}
function renderBuilder() {
  const manual = draft.tab === "manual";
  const body = `${!draft.setId ? `<div class="field"><label for="set-title">Naam van je set</label><input type="text" id="set-title" maxlength="200" placeholder="Bijvoorbeeld: Algemene filosofie" value="${e(draft.title)}"></div><details class="editor-extras set-options" ${draft.folderId || draft.description ? "open" : ""}><summary>${icon("folder")}<span>Map & beschrijving</span>${icon("down")}</summary><div class="form-row"><div class="field"><label for="set-folder">Map</label><select id="set-folder">${folderOptions(draft.folderId)}</select></div><div class="field"><label for="set-description">Korte beschrijving</label><input type="text" id="set-description" value="${e(draft.description)}" maxlength="500"></div></div></details>` : ""}<div class="tabs" role="tablist" aria-label="Kaarten invoeren"><button class="tab ${manual ? "active" : ""}" role="tab" aria-selected="${manual}" data-action="builder-tab" data-tab="manual">Handmatig</button><button class="tab ${manual ? "" : "active"}" role="tab" aria-selected="${!manual}" data-action="builder-tab" data-tab="import">Markdown / import</button></div>${manual ? `${noteFields(draft.pending)}<div class="actions">${button("Voeg kaart toe", "draft-add", "soft", "", "plus")}${button("Voorbeeld", "note-preview", "ghost", "", "book")}</div><div id="note-preview"></div><ul class="draft-list">${draft.notes.map((n, i) => `<li><span>${i + 1}. ${e(stripImages(n.front))}</span><button class="icon-button" data-action="draft-remove" data-index="${i}" aria-label="Conceptkaart verwijderen">${icon("close")}</button></li>`).join("")}</ul>` : `<div class="form-row"><div class="field"><label for="import-format">Formaat</label><select id="import-format"><option value="auto" ${draft.format === "auto" ? "selected" : ""}>Automatisch herkennen</option><option value="markdown" ${draft.format === "markdown" ? "selected" : ""}>Markdown</option><option value="tsv" ${draft.format === "tsv" ? "selected" : ""}>TSV / Quizlet (tab)</option><option value="csv" ${draft.format === "csv" ? "selected" : ""}>CSV (komma)</option></select></div><div class="field"><label for="import-file">Of open een bestand</label><input class="input" type="file" id="import-file" accept=".md,.txt,.tsv,.csv,text/plain,text/markdown,text/csv"></div></div>${draft.setId ? `<div class="check-field"><input type="checkbox" id="import-update-existing" ${draft.updateExisting !== false ? "checked" : ""}><label for="import-update-existing">Bestaande kaarten bijwerken<div class="help">Kaarten met dezelfde vraag worden bijgewerkt; je planning, voortgang en sterren blijven bewaard.</div></label></div>` : ""}<div class="field"><label for="import-text">Plak je kaarten</label><textarea id="import-text" class="code-input" placeholder="# Mijn set&#10;&#10;## Wat is kennis?&#10;Een goed onderbouwde overtuiging.&#10;&#10;---&#10;&#10;## Volgende vraag&#10;Het antwoord.">${e(draft.importText)}</textarea><span class="help">Markdown: ## Vraag gevolgd door het antwoord. TSV: term [tab] definitie. <a href="#" data-action="import-example">Vul een voorbeeld in</a>.</span></div><div id="import-preview"></div>`}`;
  openModal(
    draft.setId ? "Kaarten toevoegen" : "Een nieuwe set",
    draft.setId ? `Toevoegen aan ${draft.title}` : "Eén helder idee per kaart.",
    body,
    `<span class="save-status" id="builder-status">${countLabel(draft.notes.length, "kaart", "kaarten")} in concept</span><div class="actions">${button("Annuleren", "close-modal")}${button("Opslaan", "builder-save", "primary")}</div>`,
  );
  if (!manual && draft.importText) updateImportPreview();
}
function importListHTML(
  title,
  items,
  renderItem,
  { limit = 25, note = "" } = {},
) {
  if (!items.length) return "";
  const shown = items.slice(0, limit);
  const rest = items.length - shown.length;
  return `<div class="import-group"><strong>${e(title)} (${items.length})</strong>${note ? `<p class="small muted">${e(note)}</p>` : ""}<ul>${shown.map(renderItem).join("")}</ul>${rest ? `<p class="small muted">En ${rest} andere.</p>` : ""}</div>`;
}
function importDetailsHTML(plan) {
  if (!plan) return "";
  const total =
    plan.add.length +
    plan.update.length +
    plan.ambiguousList.length +
    plan.missing.length;
  if (!total) return "";
  const short = (text) => {
    const s = String(text ?? "")
      .replace(/\s+/g, " ")
      .trim();
    return s.length > 90 ? s.slice(0, 89) + "…" : s;
  };
  const chTag = (n) => {
    const t = (n.tags ?? []).find((v) => v.startsWith("hoofdstuk::"));
    return t ? t.slice(11) : "";
  };
  const warn = plan.ambiguousList.length
    ? `<p class="import-warning" role="status">Let op: ${countLabel(plan.ambiguousList.length, "vraag staat", "vragen staan")} al meerdere keren in deze set. Gebruik eerst ‘Dubbele kaarten samenvoegen’ in Set beheren om geen extra kopie aan te maken.</p>`
    : "";
  const body =
    importListHTML(
      "Dubbel in deze set",
      plan.ambiguousList,
      ({ note, matches }) =>
        `<li><strong>${e(stripImages(note.front))}</strong> <span class="small muted">(${matches.length} kopieën${chTag(note) ? ` · ${e(chTag(note))}` : ""})</span></li>`,
    ) +
    importListHTML(
      "Nieuw",
      plan.add,
      (n) =>
        `<li>${e(stripImages(n.front))}${chTag(n) ? ` <span class="small muted">(${e(chTag(n))})</span>` : ""}</li>`,
    ) +
    importListHTML("Bijwerken", plan.update, ({ target, note }) => {
      const backChanged =
        (target.back ?? "").trim() !== (note.back ?? "").trim();
      return `<li><strong>${e(stripImages(note.front))}</strong><span class="import-diff">${backChanged ? `${e(short(target.back))} → ${e(short(note.back))}` : "Alleen tags of extra velden aangepast"}</span></li>`;
    }) +
    importListHTML(
      "Niet meer in dit bestand",
      plan.missing,
      (n) =>
        `<li>${e(stripImages(n.front))}${chTag(n) ? ` <span class="small muted">(${e(chTag(n))})</span>` : ""}</li>`,
      {
        note: "Deze bestaande kaarten blijven gewoon staan; verwijder ze handmatig als ze hernoemd of overbodig zijn.",
      },
    );
  return `${warn}<details class="import-details" ${plan.ambiguousList.length ? "open" : ""}><summary>${icon("down")}<span>Details bekijken</span></summary>${body}</details>`;
}
function updateImportPreview() {
  if (draft?.type !== "builder" || !$("#import-text")) return;
  builderSync();
  const box = $("#import-preview"),
    input = $("#import-text"),
    status = $("#builder-status");
  input.removeAttribute("aria-invalid");
  input.removeAttribute("aria-describedby");
  status.classList.remove("has-error");
  if (!draft.importText.trim()) {
    box.innerHTML = "";
    draft.parsed = null;
    status.textContent = "Plak kaarten om te importeren";
    return;
  }
  try {
    draft.parsed = parseImport(draft.importText, draft.format);
    if (!draft.title && draft.parsed.title) {
      draft.title = draft.parsed.title;
      if ($("#set-title")) $("#set-title").value = draft.title;
    }
    const p = draft.parsed;
    const plan = draft.setId
      ? planImportUpdates(
          state.notes.filter((n) => n.setId === draft.setId),
          p.notes,
          { updateExisting: draft.updateExisting !== false },
        )
      : null;
    const sameTitleSet =
      !draft.setId && draft.title
        ? state.sets.find(
            (s) => s.title.toLowerCase() === draft.title.trim().toLowerCase(),
          )
        : null;
    const summaryParts = plan
      ? [
          plan.add.length ? `${plan.add.length} nieuw` : "",
          plan.update.length ? `${plan.update.length} bijwerken` : "",
          plan.unchanged ? `${plan.unchanged} ongewijzigd` : "",
          plan.missing.length ? `${plan.missing.length} niet in bestand` : "",
        ].filter(Boolean)
      : [];
    box.innerHTML = `<div class="preview-box"><strong>${countLabel(p.notes.length, "kaart", "kaarten")} gevonden</strong>${summaryParts.length ? `<p class="small muted">${summaryParts.join(" · ")}${plan.update.length ? " (planning blijft bewaard)" : ""}.</p>` : ""}${importDetailsHTML(plan)}${sameTitleSet ? `<p class="small muted">Tip: de set ‘${e(sameTitleSet.title)}’ bestaat al. Open die set → Kaarten toevoegen om bestaande kaarten bij te werken met behoud van je voortgang.</p>` : ""}${p.duplicates ? `<p class="small muted">${p.duplicates} exacte duplicaten in de import overgeslagen.</p>` : ""}${p.folderPath ? `<p class="small muted">Markdown-map: ${e(p.folderPath)}. Wordt gebruikt als hierboven geen map gekozen is.</p>` : ""}${p.notes
      .slice(0, 3)
      .map(
        (n) =>
          `<div class="preview-row"><strong>${e(stripImages(n.front))}</strong><p>${e(n.back.slice(0, 200) || "Invulkaart")}</p></div>`,
      )
      .join(
        "",
      )}${p.notes.length > 3 ? `<p class="small muted">En ${p.notes.length - 3} andere kaarten.</p>` : ""}</div>`;
    $("#builder-status").textContent = summaryParts.length
      ? summaryParts.join(" · ")
      : `${countLabel(p.notes.length, "kaart", "kaarten")} klaar voor import`;
  } catch (error) {
    draft.parsed = null;
    box.innerHTML = `<p class="inline-error" id="import-error" role="status">${e(error.message)}</p>`;
    input.setAttribute("aria-invalid", "true");
    input.setAttribute("aria-describedby", "import-error");
    status.classList.add("has-error");
    status.textContent = "Import niet geldig";
  }
}
async function saveBuilder() {
  builderSync();
  const d = draft;
  let notes =
    d.tab === "import"
      ? parseImport(d.importText, d.format).notes
      : [...d.notes];
  if (
    d.tab === "manual" &&
    d.pending &&
    (d.pending.front.trim() || d.pending.back.trim())
  ) {
    validateNote(d.pending);
    notes.push(d.pending);
  }
  if (!d.setId && !d.title.trim())
    throw new Error("Geef je set eerst een naam.");
  if (!notes.length) throw new Error("Voeg minstens één kaart toe.");
  let targetId,
    added = 0,
    updated = 0,
    unchanged = 0;
  await mutate(
    (next) => {
      const parsed =
        d.tab === "import" ? parseImport(d.importText, d.format) : null;
      const set = d.setId
        ? next.sets.find((s) => s.id === d.setId)
        : newSet(next, {
            title: d.title,
            curriculum: parsed?.curriculum,
            description: d.description || parsed?.description || "",
            folderId:
              d.folderId ??
              (parsed?.folderPath
                ? ensureFolderPath(next, parsed.folderPath)
                : null),
          });
      if (!set) throw new Error("De set bestaat niet meer.");
      targetId = set.id;
      const existing = next.notes.filter((n) => n.setId === set.id);
      const plan = planImportUpdates(existing, notes, {
        updateExisting:
          d.tab === "import" && Boolean(d.setId) && d.updateExisting !== false,
      });
      for (const note of plan.add) {
        upsertNote(next, set.id, note);
        added++;
      }
      for (const { target, note } of plan.update) {
        upsertNote(next, set.id, note, target.id);
        updated++;
      }
      unchanged = plan.unchanged;
    },
    { render: false },
  );
  modal.close();
  draft = null;
  location.hash = routeURL("set", targetId);
  renderApp();
  const parts = [
    added ? `${countLabel(added, "kaart", "kaarten")} toegevoegd` : "",
    updated ? `${updated} bijgewerkt (voortgang bewaard)` : "",
    unchanged ? `${unchanged} ongewijzigd` : "",
  ].filter(Boolean);
  toast(parts.length ? `${parts.join(", ")}.` : "Niets te wijzigen.");
}
function openNoteEditor(id) {
  const note = state.notes.find((n) => n.id === id);
  if (!note) return;
  draft = { type: "note", id };
  openModal(
    "Kaart bewerken",
    "Typo aanpassen? Je planning blijft staan. Nieuwe betekenis? Start de planning opnieuw.",
    `<form id="note-edit-form">${noteFields(note)}<div class="check-field"><input type="checkbox" id="note-reset"><label for="note-reset">Leerplanning opnieuw starten<div class="help">Wist de beoordelingen en planning van alle kaarten van deze notitie.</div></label></div><div class="actions">${button("Voorbeeld", "note-preview", "ghost", "", "book")}${button(state.cards.filter((c) => c.noteId === id).every((c) => c.suspended) ? "Hervatten" : "Pauzeren", "pause-note", "ghost", `data-id="${e(id)}"`, "pause")}</div><div id="note-preview"></div></form>`,
    `<div class="actions">${button("Verwijderen", "delete-note", "danger", `data-id="${e(id)}"`, "trash")}${button("Annuleren", "close-modal")}${button("Bewaren", "save-note", "primary")}</div>`,
  );
}
function openBulkChapter(id) {
  const selected = scopeNotes(state, {
    ...routeScope(),
    query: ui.query,
    tag: ui.tag,
    level: ui.level,
    chapter: ui.chapter,
  });
  if (!selected.length) {
    toast("Geen kaarten in deze selectie.");
    return;
  }
  const current = ui.chapter && ui.chapter !== "__none" ? ui.chapter : "";
  draft = { type: "bulk-chapter", id };
  openModal(
    "Hoofdstuk instellen",
    `${selected.length} kaarten in deze selectie krijgen samen één hoofdstuk. Bestaande hoofdstukken worden vervangen; andere tags en je planning blijven staan. Met Wissen haal je het hoofdstuk weg (terug naar Zonder hoofdstuk).`,
    `<div class="field"><label for="bulk-chapter">Hoofdstuk</label><input id="bulk-chapter" maxlength="100" placeholder="Bijv. H1" value="${e(current)}"></div>`,
    `<div class="actions">${button("Annuleren", "close-modal")}${button("Wissen", "bulk-chapter-clear", "ghost")}${button("Bewaren", "bulk-chapter-save", "primary")}</div>`,
  );
}
function openSetEditor(id) {
  const set = state.sets.find((s) => s.id === id);
  if (!set) return;
  const hasActiveNotes = scopeNotes(state, { type: "set", id }).length > 0;
  const hasAnyNotes = state.notes.some((n) => n.setId === id);
  const dupInfo = duplicateGroupsForSet(state, id);
  draft = { type: "set", id };
  openModal(
    "Set beheren",
    "Verplaatsen of exporteren verandert de leerplanning niet.",
    `<div class="field"><label for="set-title">Naam</label><input type="text" id="set-title" maxlength="200" value="${e(set.title)}"></div><div class="field"><label for="set-description">Beschrijving</label><textarea id="set-description">${e(set.description)}</textarea></div><div class="field"><label for="set-folder">Map</label><select id="set-folder">${folderOptions(set.folderId)}</select></div><div class="check-field"><input type="checkbox" id="set-daily" ${set.daily ? "checked" : ""}><label for="set-daily">Elke dag oefenen<div class="help">Toont deze set als verplichte rij in je weekraster op Vandaag. Standaard uit.</div></label></div><details class="editor-extras"><summary>${icon("folder")}<span>Niveau- en hoofdstuknamen</span>${icon("down")}</summary><p class="small muted">Dit verandert alleen de namen in het overzicht, niet de tags of planning.</p><div class="field"><label for="set-levels">Niveaus</label><textarea id="set-levels" placeholder="1 = Basis&#10;2 = Verdieping&#10;3 = Toepassen">${e(labelText(state, set, "levels"))}</textarea></div><div class="field"><label for="set-chapters">Hoofdstukken</label><textarea id="set-chapters" placeholder="H1 = Inleiding">${e(labelText(state, set, "chapters"))}</textarea></div></details><div class="actions">${button("Markdown exporteren", "export-set", "", `data-id="${e(id)}" data-format="markdown"`, "download")}${button("TSV exporteren", "export-set", "", `data-id="${e(id)}" data-format="tsv"`, "download")}</div><p class="small muted" style="margin-top:12px">Deze exports bewaren kaartinhoud, geen voortgang. Gebruik voor voortgang de volledige back-up.</p>`,
    `<div class="actions">${dupInfo.removableCount ? button(`Dubbele kaarten samenvoegen (${dupInfo.removableCount})`, "dedupe-set", "ghost", `data-id="${e(id)}"`, "stack") : ""}${hasAnyNotes ? button(hasActiveNotes ? "Alle hoofdstukken archiveren" : "Alle hoofdstukken herstellen", hasActiveNotes ? "archive-all-chapters" : "unarchive-all-chapters", "ghost", `data-id="${e(id)}"`, hasActiveNotes ? "archive" : "undo") : ""}${button("Opnieuw beginnen", "reset-set", "ghost", `data-id="${e(id)}"`, "refresh")}${button("Vraag en antwoord omdraaien", "swap-set", "ghost", `data-id="${e(id)}"`, "swap")}${button("Set verwijderen", "delete-set", "danger", `data-id="${e(id)}"`, "trash")}${button("Annuleren", "close-modal")}${button("Bewaren", "save-set", "primary")}</div>`,
  );
}
function openDeadlineEditor(setId, kind, key) {
  const set = state.sets.find((s) => s.id === setId);
  if (!set) return;
  const k = key || "__none";
  const current = set.curriculum?.deadlines?.[kind]?.[k] ?? "";
  const title =
    kind === "levels"
      ? levelLabel(set, k)
      : chapterLabel(set, k === "__none" ? "" : k);
  const scope =
    kind === "levels"
      ? { type: "set", id: setId, level: k }
      : { type: "set", id: setId, chapter: k };
  const renderSummary = (dateStr) => {
    if (!dateStr) return "Geen deadline ingesteld.";
    const pace = deadlinePace(state, scope, dateStr);
    if (!pace) return "";
    if (pace.expired) return `Verlopen (${dateStr}).`;
    return `Nog ${pace.days === 0 ? "vandaag" : pace.days === 1 ? "1 dag" : `${pace.days} dagen`} · ${pace.newNotes} nieuw, ${pace.dueNotes} te herhalen${pace.pastDeadline ? `, ${pace.pastDeadline} na deadline` : ""} → <strong>${pace.perDay} termen/dag</strong>`;
  };
  draft = { type: "deadline", id: setId, kind, key: k };
  openModal(
    `Deadline — ${title}`,
    "Termen worden niet pas ná je deadline ingepland; zwakkere kaarten komen eerst.",
    `<div class="field"><label for="deadline-date">Datum (bijv. examen)</label><input type="date" id="deadline-date" value="${e(current)}"></div><p class="small muted" id="deadline-summary">${renderSummary(current)}</p>`,
    `<div class="actions">${button("Annuleren", "close-modal")}${current ? button("Wissen", "deadline-clear", "ghost") : ""}${button("Bewaren", "deadline-save", "primary")}</div>`,
  );
  const input = $("#deadline-date");
  input?.addEventListener("input", () => {
    const box = $("#deadline-summary");
    if (box) box.innerHTML = renderSummary(input.value);
  });
}
function openFolderEditor(id = null) {
  const folder = state.folders.find((f) => f.id === id);
  draft = { type: "folder", id: folder?.id ?? null };
  openModal(
    folder ? "Map beheren" : "Een nieuwe map",
    "Brede categorieën in mappen, hoofdstukken en niveaus in tags.",
    `<div class="field"><label for="folder-name">Naam</label><input type="text" id="folder-name" value="${e(folder?.name ?? "")}" maxlength="200" placeholder="Bijvoorbeeld: Filosofie"></div><div class="field"><label for="folder-parent">Bovenliggende map</label><select id="folder-parent">${folderOptions(folder?.parentId ?? (route().type === "folder" && !id ? route().id : null), id)}</select></div>`,
    `<div class="actions">${folder ? button("Map verwijderen", "delete-folder", "danger", `data-id="${e(folder.id)}"`, "trash") : ""}${button("Annuleren", "close-modal")}${button("Bewaren", "save-folder", "primary")}</div>`,
  );
}
async function exportBackup() {
  const backup = clone(state);
  backup.lastBackup = Date.now();
  downloadText(
    `helder-backup-${localDay()}.json`,
    JSON.stringify(backup, null, 2),
    "application/json",
  );
  await mutate((next) => {
    next.lastBackup = backup.lastBackup;
  });
  toast(
    "Back-up aangeboden als download. Bewaar het JSON-bestand op een veilige plek.",
  );
}
function pickRestore() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.addEventListener("change", async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      if (file.size > 50_000_000)
        throw new Error("Back-up te groot (maximaal 50 MB).");
      const data = validateCollection(JSON.parse(await file.text()));
      confirmModal(
        "Back-up herstellen?",
        `Dit vervangt je hele huidige collectie door ${data.sets.length} sets, ${data.cards.length} kaarten en ${data.reviews.length} beoordelingen. Exporteer eerst je huidige back-up als je die wilt bewaren.${cloud?.engine?.meta?.enabled ? " Sync is actief: deze vervanging wordt ook naar je account gesynchroniseerd." : ""}`,
        async () => {
          await mutate((next) => {
            const revision = next.revision;
            Object.keys(next).forEach((k) => delete next[k]);
            Object.assign(next, data, { revision });
          });
          session = null;
          persistSession(null);
          modal.close();
          draft = null;
          location.hash = "#/today";
          renderApp();
          toast("Back-up hersteld.");
        },
        { label: "Collectie vervangen" },
      );
    } catch (error) {
      errorMessage(error);
    }
  });
  input.click();
}
async function handleClick(event) {
  const el = event.target.closest("[data-action]");
  if (!el || el.disabled) return;
  event.preventDefault();
  const action = el.dataset.action,
    id = el.dataset.id;
  const local = [
    "builder-save",
    "draft-add",
    "save-note",
    "save-set",
    "save-folder",
    "confirm",
  ];
  try {
    switch (action) {
      case "skip-main":
        main.focus({ preventScroll: true });
        main.scrollIntoView({ block: "start" });
        break;
      case "close-nav":
        closeNav();
        break;
      case "connection-info":
        if (offlineUpdateReady()) {
          toast(
            "Nieuwe versie klaar. Sluit alle Helder-vensters en open opnieuw.",
          );
          break;
        }
        openModal(
          "Offline gebruik",
          "",
          `<p class="small muted">Je kaarten staan op dit apparaat. Een back-up maak je bij Instellingen → Je gegevens.</p>`,
          button("Sluiten", "close-modal", "primary"),
        );
        break;
      case "dismiss-toast":
        $("#toast").hidden = true;
        break;
      case "reload":
        location.reload();
        break;
      case "go-library":
        location.hash = "#/library";
        break;
      case "go-today":
        location.hash = "#/today";
        break;
      case "new-import":
        openBuilder();
        draft.tab = "import";
        renderBuilder();
        break;
      case "course-tab":
        ui.detailTab = el.dataset.view;
        ui.chapter = "";
        renderApp();
        break;
      case "select-level":
        ui.level = el.dataset.level || "";
        ui.levelChoice = true;
        ui.chapter = "";
        ui.page = 0;
        renderApp();
        break;
      case "open-chapter": {
        const setId = el.dataset.id || "",
          lvl = el.dataset.level || "",
          ch = el.dataset.chapter || "";
        ui.query = "";
        ui.tag = "";
        ui.level = lvl;
        ui.levelChoice = true;
        ui.chapter = ch;
        ui.detailTab = "cards";
        ui.page = 0;
        preserveFilterOnce = true;
        const target = routeURL("set", setId);
        if (location.hash === target) {
          preserveFilterOnce = false;
          renderApp();
        } else {
          location.hash = target;
        }
        break;
      }
      case "select-chapter": {
        const ch = el.dataset.chapter || "";
        ui.chapter = ch;
        const currentSet =
          route().type === "set"
            ? state.sets.find((s) => s.id === route().id)
            : null;
        if (
          currentSet &&
          ch &&
          ui.level &&
          !scopeNotes(state, {
            type: "set",
            id: currentSet.id,
            level: ui.level,
            chapter: ch,
          }).length
        ) {
          ui.level = "";
          ui.levelChoice = true;
        }
        ui.detailTab = "cards";
        ui.page = 0;
        renderApp();
        break;
      }
      case "archive-chapter": {
        const chapter = el.dataset.chapter || "__none",
          set = state.sets.find((s) => s.id === id);
        if (!set) break;
        const label = chapterLabel(set, chapter === "__none" ? "" : chapter);
        lastArchiveUndo = {
          setId: id,
          chapter,
          prevArchived: isChapterArchived(set, chapter),
        };
        if (ui.chapter === chapter) ui.chapter = "";
        await mutate((next) => setChapterArchived(next, id, chapter, true));
        toast(
          `${label} gearchiveerd. Kaarten en voortgang blijven bewaard.`,
          { action: "undo-archive", label: "Ongedaan" },
        );
        break;
      }
      case "unarchive-chapter": {
        const chapter = el.dataset.chapter || "__none",
          set = state.sets.find((s) => s.id === id);
        if (!set) break;
        const label = chapterLabel(set, chapter === "__none" ? "" : chapter);
        lastArchiveUndo = {
          setId: id,
          chapter,
          prevArchived: isChapterArchived(set, chapter),
        };
        await mutate((next) => setChapterArchived(next, id, chapter, false));
        toast(`${label} hersteld.`, {
          action: "undo-archive",
          label: "Ongedaan",
        });
        break;
      }
      case "archive-all-chapters":
      case "unarchive-all-chapters": {
        const archive = action === "archive-all-chapters",
          set = state.sets.find((s) => s.id === id);
        if (!set) break;
        const result = await mutate((next) =>
          setAllChaptersArchived(next, id, archive),
        );
        lastArchiveUndo = {
          setId: id,
          prevMap: result.previous,
          all: true,
          archived: archive,
        };
        ui.chapter = "";
        modal.close();
        draft = null;
        toast(
          archive
            ? `Alle hoofdstukken (${result.count}) gearchiveerd. Kaarten en voortgang blijven bewaard.`
            : "Alle hoofdstukken hersteld.",
          { action: "undo-archive", label: "Ongedaan" },
        );
        break;
      }
      case "undo-archive": {
        if (!lastArchiveUndo) break;
        const u = lastArchiveUndo;
        lastArchiveUndo = null;
        await mutate((next) => {
          if (u.all) {
            const s = next.sets.find((x) => x.id === u.setId);
            if (!s) return;
            s.curriculum ??= {};
            s.curriculum.archived = structuredClone(u.prevMap);
            s.updatedAt = Date.now();
          } else {
            setChapterArchived(next, u.setId, u.chapter, u.prevArchived);
          }
        });
        toast(
          u.all
            ? u.archived
              ? "Archiveren ongedaan gemaakt."
              : "Herstellen ongedaan gemaakt."
            : u.prevArchived
              ? "Hoofdstuk weer gearchiveerd."
              : "Hoofdstuk hersteld.",
        );
        break;
      }
      case "start-transfer":
        startTransfer(getActionScope(el));
        break;
      case "open-play":
        stopGameTimer();
        game = null;
        gameScope = { mode: "all", chapters: [], level: "" };
        location.hash = routeURL("play", id);
        break;
      case "game-scope-mode":
        gameScope = {
          ...gameScope,
          mode: el.dataset.mode,
          ...(el.dataset.mode !== "chapters" ? { chapters: [] } : {}),
        };
        renderApp();
        break;
      case "game-toggle-chapter": {
        const ch = el.dataset.chapter;
        const setCh = new Set(gameScope.chapters);
        if (setCh.has(ch)) setCh.delete(ch);
        else setCh.add(ch);
        gameScope = { ...gameScope, chapters: [...setCh] };
        renderApp();
        break;
      }
      case "game-start": {
        const setId = route().id;
        const gType = el.dataset.game;
        startGameRound(setId, gType, {
          mode: el.dataset.mode || "def",
          boardMode: el.dataset.board || "quick",
          axis:
            gType === "sort"
              ? $("#game-sort-axis")?.value
              : gType === "intruder"
                ? $("#game-intruder-axis")?.value
                : undefined,
          lineName: gType === "line" ? $("#game-line-name")?.value : undefined,
        });
        break;
      }
      case "game-exit":
        stopGameTimer();
        if (game) await flushGameLogs(game);
        game = null;
        renderApp();
        break;
      case "game-replay":
        if (game) startGameRound(game.setId, game.type, game.opts);
        break;
      case "game-retry-wrong": {
        if (!game?.wrongQuestions?.length) break;
        const retryQs = game.wrongQuestions.slice();
        game = {
          ...game,
          data: { ...game.data, questions: retryQs },
          total: retryQs.length,
          correct: 0,
          index: 0,
          answered: null,
          typeOk: false,
          hintShown: false,
          draftInput: "",
          finished: false,
          feedback: null,
          pendingLogs: [],
          wrongQuestions: [],
        };
        renderApp();
        if (retryQs[0]?.kind === "type")
          setTimeout(() => $("#game-type-input")?.focus(), 0);
        break;
      }
      case "game-finish":
        await finishGameRound();
        break;
      case "game-match-left":
      case "game-match-right": {
        if (!game) break;
        const isLeft = action === "game-match-left";
        const noteId = el.dataset.note;
        if (isLeft) game.selectedLeft = game.selectedLeft === noteId ? null : noteId;
        else game.selectedRight = game.selectedRight === noteId ? null : noteId;
        game.wrongPair = null;
        if (game.selectedLeft && game.selectedRight) {
          const leftId = game.selectedLeft;
          const rightId = game.selectedRight;
          const items =
            game.type === "line" ? game.data.orderedItems : game.data.pairs;
          const textOf = (item) =>
            game.type === "line" ? item?.back : item?.right;
          const leftItem = items.find((i) => i.noteId === leftId);
          const rightItem = items.find((i) => i.noteId === rightId);
          const ok =
            leftId === rightId ||
            isMatchAnswerEqual(textOf(leftItem), textOf(rightItem));
          if (ok) {
            if (leftId !== rightId) {
              const order =
                game.type === "line" ? game.rightOrder : game.data.rightOrder;
              const i = order.indexOf(leftId);
              const j = order.indexOf(rightId);
              if (i >= 0 && j >= 0) [order[i], order[j]] = [order[j], order[i]];
            }
            game.matched.push(leftId);
            if (!game.missed.has(leftId)) game.correct++;
            recordGameLog(game, leftId, !game.missed.has(leftId));
            game.feedback = { ok: true, text: "Juist gekoppeld." };
            const targetLen = items.length;
            game.selectedLeft = null;
            game.selectedRight = null;
            if (game.matched.length >= targetLen) {
              await finishGameRound();
              break;
            }
          } else {
            game.missed.add(leftId);
            game.wrongPair = { left: leftId, right: rightId };
            game.feedback = { ok: false, text: "Nog niet het juiste paar — probeer opnieuw." };
            game.selectedLeft = null;
            game.selectedRight = null;
          }
        }
        renderApp();
        break;
      }
      case "game-sort-select":
        if (game) {
          game.selectedItem = el.dataset.note;
          renderApp();
        }
        break;
      case "game-sort-drop": {
        if (!game || !game.selectedItem) break;
        const item = game.data.items.find((i) => i.noteId === game.selectedItem);
        if (!item) break;
        const ok = el.dataset.bucket === item.bucket;
        if (ok) {
          game.placed[item.noteId] = item.bucket;
          if (!game.missed.has(item.noteId)) game.correct++;
          recordGameLog(game, item.noteId, !game.missed.has(item.noteId));
          game.feedback = { ok: true, text: `${item.front} hoort bij ${item.bucketLabel}.` };
          const next = game.queue.find((id) => !game.placed[id]);
          game.selectedItem = next ?? null;
          if (!next) {
            await finishGameRound();
            break;
          }
        } else {
          game.missed.add(item.noteId);
          game.feedback = {
            ok: false,
            text: `${item.front} hoort bij ${item.bucketLabel}: ${item.back}`,
          };
        }
        renderApp();
        break;
      }
      case "game-sort-pick": {
        if (!game) break;
        const curId = game.queue[game.index];
        const item = game.data.items.find((i) => i.noteId === curId);
        if (!item) break;
        const ok = el.dataset.bucket === item.bucket;
        if (ok) {
          if (!game.missed.has(curId)) game.correct++;
          recordGameLog(game, curId, !game.missed.has(curId));
          game.feedback = { ok: true, text: `${item.front} → ${item.bucketLabel}.` };
        } else {
          game.missed.add(curId);
          if (!game.retried.has(curId)) {
            game.retried.add(curId);
            game.queue.push(curId);
          }
          game.feedback = {
            ok: false,
            text: `${item.front} hoort bij ${item.bucketLabel}. ${item.back}`,
          };
        }
        game.index++;
        if (game.index >= game.queue.length) {
          await finishGameRound();
          break;
        }
        renderApp();
        break;
      }
      case "game-tl-place": {
        if (!game || game.checked) break;
        const noteId = el.dataset.note;
        if (!game.orderIds.includes(noteId)) {
          game.orderIds.push(noteId);
          renderApp();
        }
        break;
      }
      case "game-tl-remove": {
        if (!game || game.checked) break;
        game.orderIds = game.orderIds.filter((id) => id !== el.dataset.note);
        renderApp();
        break;
      }
      case "game-tl-reset": {
        if (!game || game.checked) break;
        game.orderIds = [];
        renderApp();
        break;
      }
      case "game-tl-move": {
        if (!game || game.checked) break;
        const idx = Number(el.dataset.index);
        const target = idx + Number(el.dataset.dir);
        if (target >= 0 && target < game.orderIds.length) {
          [game.orderIds[idx], game.orderIds[target]] = [
            game.orderIds[target],
            game.orderIds[idx],
          ];
          renderApp();
        }
        break;
      }
      case "game-tl-check": {
        if (!game || game.orderIds.length !== game.data.items.length) break;
        const res = checkTimelineOrder(game.data.items, game.orderIds);
        game.checked = true;
        game.wrongIds = res.wrongIds;
        if (res.correct) {
          game.correct++;
          game.feedback = {
            ok: true,
            text: "Alle eeuwen staan in chronologische volgorde.",
          };
        } else {
          const correctText = (game.data.orderedItems ?? game.data.items.slice().sort((a, b) => a.century.mid - b.century.mid || (a.order ?? 9999) - (b.order ?? 9999)))
            .map((i) => `${i.label} (${i.centuryLabel})`)
            .join(" → ");
          game.feedback = {
            ok: false,
            text: `Juiste volgorde: ${correctText}`,
          };
        }
        for (const item of game.data.items)
          recordGameLog(game, item.noteId, res.correct);
        renderApp();
        break;
      }
      case "game-line-next":
        if (!game) break;
        game.phase = "match";
        game.feedback = null;
        game.selectedLeft = null;
        game.selectedRight = null;
        renderApp();
        break;
      case "game-intruder-pick": {
        if (!game || game.answered != null) break;
        const q = game.data.questions[game.index];
        game.answered = el.dataset.note;
        const ok = game.answered === q.intruderId;
        if (ok) game.correct++;
        else game.wrongQuestions.push(q);
        recordGameLog(game, q.intruderId, ok);
        renderApp();
        break;
      }
      case "game-detective-pick": {
        if (!game || game.answered != null) break;
        const q = game.data.questions[game.index];
        game.answered = el.dataset.choice;
        const ok = game.answered === q.answer;
        if (ok) game.correct++;
        else game.wrongQuestions.push(q);
        recordGameLog(game, q.noteId, ok);
        renderApp();
        break;
      }
      case "game-duel-pick": {
        if (!game || game.answered != null) break;
        const q = game.data.questions[game.index];
        game.answered = el.dataset.note;
        const ok = game.answered === q.answerId;
        if (ok) game.correct++;
        else game.wrongQuestions.push(q);
        recordGameLog(game, q.noteId, ok);
        renderApp();
        break;
      }
      case "game-tf-pick": {
        if (!game || game.answered != null) break;
        const q = game.data.questions[game.index];
        game.answered = el.dataset.value === "true";
        const ok = game.answered === q.isTrue;
        if (ok) game.correct++;
        else game.wrongQuestions.push(q);
        recordGameLog(game, q.noteId, ok);
        renderApp();
        break;
      }
      case "game-type-hint":
        if (!game) break;
        game.draftInput = $("#game-type-input")?.value ?? game.draftInput ?? "";
        game.hintShown = true;
        renderApp();
        setTimeout(() => $("#game-type-input")?.focus(), 0);
        break;
      case "game-type-skip": {
        if (!game || game.answered != null) break;
        const q = game.data.questions[game.index];
        game.answered = "";
        game.typeOk = false;
        game.wrongQuestions.push(q);
        recordGameLog(game, q.noteId, false);
        renderApp();
        break;
      }
      case "game-next": {
        if (!game) break;
        game.index++;
        game.answered = null;
        game.typeOk = false;
        game.hintShown = false;
        game.draftInput = "";
        const len = game.data.questions.length;
        if (game.index >= len) {
          await finishGameRound();
          break;
        }
        renderApp();
        if (game.data.questions[game.index]?.kind === "type")
          setTimeout(() => $("#game-type-input")?.focus(), 0);
        break;
      }
      case "game-sprint-reveal":
        if (!game) break;
        stopGameTimer();
        game.revealed = true;
        renderApp();
        break;
      case "game-sprint-rate": {
        if (!game) break;
        stopGameTimer();
        const ok = el.dataset.ok === "1";
        const item = game.data.items[game.index];
        if (ok) game.correct++;
        recordGameLog(game, item.noteId, ok);
        game.index++;
        game.revealed = false;
        game.remaining = 25;
        if (game.index >= game.data.items.length) {
          await finishGameRound();
          break;
        }
        renderApp();
        startSprintTimer();
        break;
      }
      case "flash-mark":
        await markFlash(el.dataset.mark);
        break;
      case "undo-flash":
        await undoFlash();
        break;
      case "repeat-unknown": {
        const ids = session.queue.filter(
            (id) => session.flashMarks?.[id] === "unknown",
          ),
          scope = session.scope;
        session = createSession(state, scope, { mode: "flash" });
        session.queue = shuffle(ids);
        session.total = ids.length;
        session.flashMarks = {};
        renderApp();
        window.scrollTo(0, 0);
        break;
      }
      case "intro-skip":
        if (session.exploration) finishExploration(session);
        else beginRecall(session);
        renderApp();
        break;
      case "choose-answer": {
        if (session.exploration) {
          const active = session,
            warm = session.exploration,
            c = warm.task.choice;
          if (
            warm.task.kind !== "choice" ||
            warm.revealed ||
            !c.options[Number(el.dataset.choice)]
          )
            break;
          warm.selected = Number(el.dataset.choice);
          warm.revealed = true;
          await recordActivity(
            currentCardId(active),
            "recognition",
            warm.selected === c.correct,
            { round: "exploration", exercise: "choice", attempted: true },
          );
          if (session === active) renderApp();
          break;
        }
        if (session.phase !== "choice" || session.choiceSelection != null)
          break;
        const card = state.cards.find((c) => c.id === currentCardId(session)),
          note = state.notes.find((n) => n.id === card.noteId);
        session.choiceSelection = Number(el.dataset.choice);
        session.introSeen = true;
        await recordActivity(
          card.id,
          "recognition",
          session.choiceSelection === note.learning.choice.correct,
        );
        renderApp();
        break;
      }
      case "choice-done":
      case "choice-skip":
        beginRecall(session);
        renderApp();
        window.scrollTo(0, 0);
        break;
      case "explore-reveal":
        if (session.exploration) {
          session.exploration.revealed = true;
          renderApp();
        }
        break;
      case "explore-explain": {
        const active = session,
          warm = active?.exploration;
        if (!warm || warm.revealed || warm.task.kind !== "choice") break;
        warm.revealed = true;
        await recordActivity(currentCardId(active), "recognition", false, {
          round: "exploration",
          exercise: "choice",
          attempted: false,
        });
        if (session === active) renderApp();
        break;
      }
      case "explore-rate":
        await rateExploration(el.dataset.success === "true");
        break;
      case "explore-next":
        if (session.exploration?.revealed) {
          nextExploration(session, state);
          renderApp();
          window.scrollTo(0, 0);
        }
        break;
      case "explore-finish":
        if (session.exploration?.screen === "bridge") {
          finishExploration(session);
          renderApp();
          window.scrollTo(0, 0);
        }
        break;
      case "application-reveal":
        session.application.revealed = true;
        renderApp();
        window.scrollTo(0, 0);
        break;
      case "application-rate": {
        const task = session.application;
        await recordActivity(
          task.cardId,
          "application",
          el.dataset.success === "true",
        );
        if (!task.fromRecall)
          advanceSession(
            session,
            task.cardId,
            el.dataset.success === "true" ? 3 : 1,
          );
        delete session.application;
        session.preparedId = null;
        if (session.transferOnly && currentCardId(session))
          session.application = {
            cardId: currentCardId(session),
            answer: "",
            revealed: false,
            fromRecall: false,
          };
        await logRoundIfDone();
        renderApp();
        window.scrollTo(0, 0);
        break;
      }
      case "daily-preset":
        $("#new-per-day").value = el.dataset.value;
        $("#daily-limit").checked = true;
        $("#new-per-day").disabled = false;
        break;
      case "cloud-status":
        location.hash = "#/settings";
        setTimeout(
          () => $("#cloud-panel")?.scrollIntoView({ block: "center" }),
          50,
        );
        break;
      case "cloud-login":
        if (el.dataset.provider === "email") openEmail("login");
        else await cloud.signIn(el.dataset.provider);
        break;
      case "email-mode":
        openEmail(el.dataset.mode, $("#auth-email")?.value ?? "");
        break;
      case "cloud-help":
        openModal(
          "Sync op je eigen backend",
          "De app blijft ook zonder sync bruikbaar.",
          `<p>Een statische website kan geen privéleerdata opslaan. De meegeleverde koppeling gebruikt Supabase Auth en een afgeschermde Postgres-tabel.</p><ol class="connection-steps"><li><strong>Maak een eigen Supabase-project.</strong><p>Voer <code>backend/supabase.sql</code> uit. Dit zet accountafscherming en versiecontrole klaar.</p></li><li><strong>Stel e-mail of OAuth in.</strong><p>E-mailaanmelding werkt met wachtwoord, bevestiging en herstel. Gebruik je eigen appadres als Site URL; voor publieke bevestigingsmails is eigen SMTP nodig. Google/GitHub blijven optioneel.</p></li><li><strong>Vul config.json in.</strong><p>Alleen de project-URL en publieke publishable key. Nooit een secret- of service-role-key.</p></li><li><strong>Test met twee accounts en twee apparaten.</strong><p>Meld je aan, verbind bewust je collectie en controleer dat accounts elkaars kaarten niet zien.</p></li></ol><p><a class="btn" href="./docs/SYNC.md" target="_blank" rel="noopener">${icon("book")} Volledige setup & beperkingen</a></p>`,
          button("Begrepen", "close-modal", "primary"),
        );
        break;
      case "cloud-connect":
        confirmModal(
          "Deze bibliotheek verbinden?",
          "Je lokale kaarten en planning worden naar jouw account gestuurd en met diens cloudcollectie samengevoegd. Andere accounts krijgen geen toegang. Een bestaande cloudcollectie met andere kaart-ID’s kan extra sets opleveren. Maak eerst een JSON-back-up.",
          async () => {
            modal.close();
            draft = null;
            await cloud.connect();
            refreshCloudUI();
          },
          { label: "Sync inschakelen", danger: false },
        );
        break;
      case "cloud-sync":
        await cloud.sync();
        refreshCloudUI();
        break;
      case "cloud-conflicts":
        if (!cloud.engine?.pending) break;
        openModal(
          "Vergelijk je wijzigingen",
          "Geen stille overschrijving.",
          conflictBody(cloud.engine.pending, button),
          button("Annuleren", "close-modal") +
            button("Keuzes bewaren", "cloud-resolve", "primary"),
        );
        break;
      case "cloud-resolve": {
        const form = $("#sync-conflicts-form");
        if (!form.reportValidity()) break;
        const f = new FormData(form),
          choices = {};
        cloud.engine.pending.conflicts.forEach(
          (c, i) => (choices[c.key] = f.get("conflict-" + i)),
        );
        modal.close();
        draft = null;
        await cloud.resolve(choices);
        refreshCloudUI();
        break;
      }
      case "cloud-recovery": {
        const snap = cloud.engine.pending[el.dataset.side];
        downloadText(
          "Helder_sync_" + el.dataset.side + ".json",
          JSON.stringify(localFromCloud(snap, state), null, 2),
          "application/json",
        );
        break;
      }
      case "cloud-logout":
        confirmModal(
          "Afmelden en lokale kopie wissen?",
          "De cloudcollectie blijft bestaan. Kaarten en voortgang in deze browser worden gewist, ook wijzigingen die nog niet gesynchroniseerd zijn. Download eerst een JSON-back-up wanneer je die wilt bewaren.",
          async () => {
            modal.close();
            draft = null;
            clearTimeout(cloud.timer);
            cloud.engine?.cancel();
            await mutate(
              (next) => {
                const revision = next.revision;
                Object.keys(next).forEach((k) => delete next[k]);
                Object.assign(next, emptyCollection(), {
                  revision,
                  seeded: true,
                });
              },
              { remote: true },
            );
            await cloud.signOut();
            session = null;
            persistSession(null);
            location.hash = "#/today";
            renderApp();
          },
          { label: "Afmelden & lokaal wissen", danger: true },
        );
        break;
      case "new-set":
        openBuilder({ folderId: el.dataset.folder });
        break;
      case "add-cards":
        openBuilder({ setId: id });
        break;
      case "new-folder":
        openFolderEditor();
        break;
      case "edit-folder":
        openFolderEditor(id);
        break;
      case "toggle-folder":
        ui.collapsed.has(id) ? ui.collapsed.delete(id) : ui.collapsed.add(id);
        renderSidebar();
        break;
      case "page-prev":
        ui.page = Math.max(0, ui.page - 1);
        renderApp();
        break;
      case "page-next":
        ui.page++;
        renderApp();
        break;
      case "start-learn":
        startStudy(getActionScope(el));
        break;
      case "start-explore":
        startStudy(getActionScope(el), "explore");
        break;
      case "start-flash":
        startStudy(getActionScope(el), "flash");
        break;
      case "start-practice":
        startStudy(getActionScope(el), "learn", true);
        break;
      case "end-study":
        navigateBack();
        break;
      case "continue-learning":
        startStudy(session.scope);
        break;
      case "switch-flash":
        startStudy(session.scope, "flash");
        break;
      case "restart-flash":
        startStudy(session.scope, "flash");
        break;
      case "flip":
        session.revealed = !session.revealed;
        renderApp();
        break;
      case "flash-prev":
        session.index = Math.max(0, session.index - 1);
        session.revealed = false;
        renderApp();
        break;
      case "flash-next":
        session.index++;
        session.revealed = false;
        renderApp();
        break;
      case "flash-shuffle":
        session.queue = shuffle(session.queue);
        session.index = 0;
        session.revealed = false;
        renderApp();
        break;
      case "intro":
        if (session.exploration) {
          startExploration(session, state);
          renderApp();
          window.scrollTo(0, 0);
          break;
        }
        session.phase = "introduce";
        session.intro = true;
        session.introSeen = true;
        renderApp();
        break;
      case "intro-done": {
        const card = state.cards.find((c) => c.id === currentCardId(session)),
          note = state.notes.find((n) => n.id === card.noteId);
        session.intro = false;
        session.introSeen = true;
        if (note.learning?.choice && card.template === "forward") {
          session.phase = "choice";
          session.choiceOptions = recognitionOptions(note);
          session.choiceSelection = null;
        } else beginRecall(session);
        renderApp();
        window.scrollTo(0, 0);
        break;
      }
      case "reveal":
        if (event.target.closest("textarea, input, select")) break;
        session.revealed = true;
        renderApp();
        break;
      case "show-hint":
        session.hintUsed = true;
        renderApp();
        break;
      case "rate":
        if (el.dataset.rating === "partial") await grade(2, { partial: true });
        else await grade(Number(el.dataset.rating));
        break;
      case "undo-grade":
        await undoGrade();
        break;
      case "edit-note":
        openNoteEditor(id);
        break;
      case "edit-set":
        openSetEditor(id);
        break;
      case "edit-deadline":
        openDeadlineEditor(id, el.dataset.kind, el.dataset.key);
        break;
      case "deadline-save": {
        const val = $("#deadline-date").value.trim();
        if (!val) throw new Error("Kies een datum of klik op Wissen.");
        const { id: setId, kind, key } = draft;
        await mutate((next) => setDeadline(next, setId, kind, key, val));
        modal.close();
        draft = null;
        toast(`Deadline ingesteld op ${deadlineLabel(val)}.`);
        break;
      }
      case "deadline-clear": {
        const { id: setId, kind, key } = draft;
        await mutate((next) => setDeadline(next, setId, kind, key, ""));
        modal.close();
        draft = null;
        toast("Deadline gewist.");
        break;
      }
      case "edit-names":
        openSetEditor(id);
        modal
          .querySelectorAll("details.editor-extras")
          .forEach((d) => (d.open = true));
        break;
      case "close-modal":
        modal.close();
        draft = null;
        break;
      case "builder-tab":
        builderSync();
        draft.tab = el.dataset.tab;
        renderBuilder();
        break;
      case "draft-add": {
        const note = readNoteFields();
        validateNote(note);
        builderSync();
        draft.notes.push(note);
        draft.pending = null;
        renderBuilder();
        $("#note-front").focus();
        break;
      }
      case "draft-remove":
        builderSync();
        draft.notes.splice(Number(el.dataset.index), 1);
        renderBuilder();
        break;
      case "builder-save":
        el.disabled = true;
        try {
          await saveBuilder();
        } finally {
          el.disabled = false;
        }
        break;
      case "import-example":
        $("#import-text").value =
          "# Mijn filosofieset\n\n## Wat onderzoekt epistemologie?\ntags: kennisleer, niveau::1\n\nEpistemologie onderzoekt **kennis**: wat je weet, hoe je het weet en waarom je overtuiging goed onderbouwd is.\n\n---\n\n## Ervaringskennis heet {{c1::a posteriori}}.\ntype: cloze\ntags: kennisleer\n\nBijvoorbeeld: weten dat het regent doordat je naar buiten kijkt.";
        $("#import-format").value = "markdown";
        updateImportPreview();
        break;
      case "note-preview": {
        const note = readNoteFields();
        validateNote(note);
        const card = {
          template: note.kind === "cloze" ? "cloze:1" : "forward",
        };
        const face = faces(note, card);
        $("#note-preview").innerHTML =
          `<div class="preview-box"><span class="label">VRAAG</span><div class="answer-text">${markdown(face.question)}</div><hr class="answer-divider"><span class="label">ANTWOORD</span><div class="answer-text">${markdown(face.answer)}</div></div>`;
        break;
      }
      case "save-note": {
        const input = readNoteFields(),
          noteId = draft.id,
          note = state.notes.find((n) => n.id === noteId),
          reset = $("#note-reset").checked;
        validateNote(input);
        el.disabled = true;
        await mutate((next) =>
          upsertNote(next, note.setId, input, noteId, { reset }),
        );
        modal.close();
        draft = null;
        toast("Kaart bewaard.");
        break;
      }
      case "pause-note":
        await mutate((next) => {
          const cards = next.cards.filter((c) => c.noteId === id),
            paused = cards.every((c) => c.suspended);
          for (const c of cards) c.suspended = !paused;
        });
        el.innerHTML =
          icon("pause") +
          (state.cards.filter((c) => c.noteId === id).every((c) => c.suspended)
            ? "Hervatten"
            : "Pauzeren");
        break;
      case "delete-note":
        confirmModal(
          "Kaart verwijderen?",
          "Dit verwijdert de notitie, haar oefenkaarten en bijbehorende voortgang.",
          async () => {
            await mutate((next) => deleteNotes(next, [id]));
            modal.close();
            draft = null;
            toast("Kaart verwijderd.");
          },
        );
        break;
      case "dedupe-set": {
        const dupInfo = duplicateGroupsForSet(state, id);
        if (!dupInfo.removableCount) {
          toast("Geen veilige duplicaten om samen te voegen.");
          break;
        }
        confirmModal(
          "Dubbele kaarten samenvoegen?",
          `Er worden ${countLabel(dupInfo.removableCount, "dubbele kopie", "dubbele kopieën")} zonder reviews verwijderd in ${countLabel(dupInfo.groups.length, "groep", "groepen")}. Per groep blijft de kaart met de oudste/meeste voortgang staan en wordt de nieuwste tekst overgenomen.${dupInfo.skippedCount ? ` ${dupInfo.skippedCount} extra kopieën met eigen reviews blijven bewaard.` : ""}`,
          async () => {
            const result = await mutate((next) =>
              mergeDuplicateNotes(next, id),
            );
            modal.close();
            draft = null;
            toast(
              `${countLabel(result.removed, "dubbele kaart", "dubbele kaarten")} samengevoegd${result.skipped ? ` (${result.skipped} met eigen reviews bewaard)` : ""}.`,
            );
          },
          { label: "Samenvoegen", danger: false },
        );
        break;
      }
      case "save-set": {
        const title = $("#set-title").value.trim(),
          description = $("#set-description").value.trim(),
          folderId = $("#set-folder").value || null;
        if (!title) throw new Error("Geef je set een naam.");
        const setId = draft.id;
        const levels = labelMap($("#set-levels").value),
          chapters = labelMap($("#set-chapters").value),
          daily = $("#set-daily").checked;
        await mutate((next) => {
          const s = next.sets.find((s) => s.id === setId);
          Object.assign(s, {
            title,
            description,
            folderId,
            curriculum: {
              ...(s.curriculum?.archived
                ? { archived: structuredClone(s.curriculum.archived) }
                : {}),
              ...(s.curriculum?.deadlines
                ? { deadlines: structuredClone(s.curriculum.deadlines) }
                : {}),
              levels,
              chapters,
            },
            daily,
            updatedAt: Date.now(),
          });
        });
        modal.close();
        draft = null;
        toast("Set bewaard.");
        break;
      }
      case "export-set": {
        const set = state.sets.find((s) => s.id === id),
          notes = state.notes.filter((n) => n.setId === id),
          md = el.dataset.format === "markdown",
          name = set.title.replace(/[^\p{L}\p{N} _-]/gu, "");
        downloadText(
          `${name}.${md ? "md" : "tsv"}`,
          md
            ? toMarkdown(set, notes, folderPath(state, set.folderId))
            : toTSV(notes),
        );
        toast("Export aangeboden als download.");
        break;
      }
      case "delete-set":
        confirmModal(
          "Set verwijderen?",
          "Alle kaarten en hun voortgang in deze set worden verwijderd. Andere sets blijven staan.",
          async () => {
            await mutate((next) => {
              deleteNotes(
                next,
                next.notes.filter((n) => n.setId === id).map((n) => n.id),
              );
              next.sets = next.sets.filter((s) => s.id !== id);
            });
            modal.close();
            draft = null;
            location.hash = "#/library";
            toast("Set verwijderd.");
          },
        );
        break;
      case "reset-set":
        confirmModal(
          "Opnieuw beginnen?",
          "De planning en beoordelingen van alle kaarten in deze set worden gewist. De kaarten zelf blijven staan.",
          async () => {
            await mutate((next) => resetSet(next, id));
            modal.close();
            draft = null;
            toast("Set staat weer op nul.");
          },
        );
        break;
      case "swap-set":
        confirmModal(
          "Vraag en antwoord omdraaien?",
          "Alle gewone kaarten in deze set wisselen van richting. Je planning blijft bewaard. Invulkaarten worden overgeslagen.",
          async () => {
            let result = { swapped: 0, skipped: 0 };
            await mutate((next) => {
              result = swapSetQA(next, id);
            });
            modal.close();
            draft = null;
            toast(
              `${result.swapped} omgedraaid${result.skipped ? `, ${result.skipped} invulkaarten overgeslagen` : ""}.`,
            );
          },
        );
        break;
      case "bulk-chapter":
        openBulkChapter(id);
        break;
      case "bulk-chapter-save": {
        const raw = $("#bulk-chapter")
          .value.trim()
          .replace(/^hoofdstuk::/i, "");
        if (!raw)
          throw new Error("Geef een hoofdstuk, bijvoorbeeld H1.");
        if (/[,;\n]/.test(raw) || raw.includes("::") || raw.length > 100)
          throw new Error(
            "Gebruik een korte naam zonder leestekens, bijvoorbeeld H1.",
          );
        const ids = scopeNotes(state, {
          ...routeScope(),
          query: ui.query,
          tag: ui.tag,
          level: ui.level,
          chapter: ui.chapter,
        }).map((n) => n.id);
        const n = await mutate((next) => setChapter(next, ids, raw));
        ui.chapter = raw;
        modal.close();
        draft = null;
        toast(`${n} kaarten in ${raw} gezet.`);
        break;
      }
      case "bulk-chapter-clear": {
        const ids = scopeNotes(state, {
          ...routeScope(),
          query: ui.query,
          tag: ui.tag,
          level: ui.level,
          chapter: ui.chapter,
        }).map((n) => n.id);
        const n = await mutate((next) => setChapter(next, ids, ""));
        ui.chapter = "";
        modal.close();
        draft = null;
        toast(`Hoofdstuk gewist bij ${n} kaarten.`);
        break;
      }
      case "save-folder": {
        const name = $("#folder-name").value.trim(),
          parentId = $("#folder-parent").value || null,
          folderId = draft.id;
        if (!name) throw new Error("Geef de map een naam.");
        if (folderId && folderDescendants(state, folderId).has(parentId))
          throw new Error("Een map kan niet onder zichzelf worden geplaatst.");
        if (
          state.folders.some(
            (f) =>
              f.id !== folderId && f.name === name && f.parentId === parentId,
          )
        )
          throw new Error("Er bestaat al een map met deze naam op deze plek.");
        await mutate((next) => {
          if (folderId) {
            Object.assign(
              next.folders.find((f) => f.id === folderId),
              { name, parentId },
            );
          } else next.folders.push({ id: uid(), name, parentId });
        });
        modal.close();
        draft = null;
        toast("Map bewaard.");
        break;
      }
      case "delete-folder":
        confirmModal(
          "Map verwijderen?",
          "De map verdwijnt. Haar sets en submappen blijven bewaard en schuiven één niveau omhoog.",
          async () => {
            await mutate((next) => {
              const f = next.folders.find((f) => f.id === id);
              for (const s of next.sets)
                if (s.folderId === id) s.folderId = f.parentId;
              for (const child of next.folders)
                if (child.parentId === id) child.parentId = f.parentId;
              next.folders = next.folders.filter((f) => f.id !== id);
            });
            modal.close();
            draft = null;
            location.hash = "#/library";
            toast("Map verwijderd; sets en submappen bewaard.");
          },
        );
        break;
      case "confirm":
        el.disabled = true;
        await draft.callback();
        break;
      case "submit-settings":
        $("#settings-form").requestSubmit();
        break;
      case "backup":
        await exportBackup();
        break;
      case "restore":
        pickRestore();
        break;
      case "persist": {
        const result = await requestPersistentStorage();
        toast(
          result
            ? "De browser beschermt de opslag tegen automatisch opruimen. Maak nog steeds back-ups."
            : "De browser kon blijvende opslag niet toezeggen. Bewaar regelmatig een back-up.",
        );
        break;
      }
      case "install":
        if (installPrompt) {
          await installPrompt.prompt();
          await installPrompt.userChoice;
          installPrompt = null;
          renderApp();
        }
        break;
    }
  } catch (error) {
    if (modal.open && (local.includes(action) || action === "note-preview"))
      modalError(error);
    else errorMessage(error);
    el.disabled = false;
  }
}

function refreshCloudUI() {
  const indicator = document.querySelector(".cloud-status-button");
  if (indicator) {
    indicator.hidden = !cloud?.config;
    const text =
      {
        synced: "Gesynchroniseerd",
        syncing: "Sync bezig",
        pending: "Sync wacht",
        offline: "Offline wijzigingen",
        conflict: "Syncconflict",
        error: "Syncfout",
        "signed-out": "Aanmelden voor sync",
        unbound: "Sync inschakelen",
        "account-mismatch": "Account controleren",
      }[cloud?.phase] || "Je apparaten";
    indicator.setAttribute("aria-label", text + ". Je apparaten bekijken");
    indicator.title = text;
    indicator.dataset.phase = cloud?.phase || "local";
    indicator.innerHTML = icon(
      cloud?.phase === "synced" ? "devices" : "refresh",
    );
  }
  const panel = $("#cloud-panel");
  if (panel) panel.innerHTML = cloudPanel(cloud, button);
  document.querySelectorAll("[data-sync-state]").forEach((el) => {
    el.dataset.syncState = cloud?.phase ?? "local";
  });
}
async function recordActivity(cardId, form, success, extra = {}) {
  await mutate(
    (next) => {
      next.activities ??= [];
      next.activities.push({
        ...extra,
        id: uid(),
        cardId,
        form,
        success,
        time: Date.now(),
        day: localDay(),
        independent: false,
      });
    },
    { render: false },
  );
}
function startTransfer(scope) {
  session = createSession(state, scope, { mode: "learn", practice: true });
  session.transferOnly = true;
  if (currentCardId(session))
    session.application = {
      cardId: currentCardId(session),
      answer: "",
      revealed: false,
      fromRecall: false,
    };
  location.hash = "#/study";
  renderApp();
  window.scrollTo(0, 0);
}
async function markFlash(mark) {
  if (
    !session ||
    session.mode !== "flash" ||
    ui.grading ||
    !["known", "unknown"].includes(mark)
  )
    return;
  const id = currentCardId(session);
  if (!id) return;
  const previous = clone(session);
  previous.flashUndo = null;
  ui.grading = true;
  try {
    let old;
    await mutate(
      (next) => {
        const c = next.cards.find((c) => c.id === id);
        if (!c) throw new Error("Kaart verwijderd.");
        old = { mark: c.practiceMark ?? null, time: c.practiceAt ?? 0 };
        c.practiceMark = mark;
        c.practiceAt = Date.now();
      },
      { render: false },
    );
    session.flashMarks ??= {};
    session.flashMarks[id] = mark;
    session.flashUndo = { id, old, session: previous };
    session.index++;
    session.revealed = false;
    await logRoundIfDone();
    ui.grading = false;
    renderApp();
    window.scrollTo(0, 0);
  } catch (error) {
    ui.grading = false;
    renderApp();
    throw error;
  }
}
async function rateExploration(success) {
  const active = session,
    warm = active?.exploration;
  if (!warm || !warm.revealed || warm.busy) return;
  warm.busy = true;
  try {
    let dropped = false;
    if (
      !success &&
      warm.task.kind === "reverse" &&
      !requeueExploration(active)
    ) {
      dropped = true;
      dropExploredCard(active);
    }
    await recordActivity(currentCardId(active), "practice", success, {
      round: "exploration",
      exercise: warm.task.kind,
      selfRated: warm.task.kind === "reverse",
      ...(dropped ? { dropped: true } : {}),
    });
    if (session === active) {
      nextExploration(active, state);
      renderApp();
      window.scrollTo(0, 0);
    }
  } finally {
    warm.busy = false;
  }
}
async function swipeExploration(mark) {
  const warm = session?.exploration;
  if (!warm || !warm.revealed || warm.task.kind !== "reverse") return;
  await rateExploration(mark === "known");
}
async function undoFlash() {
  const u = session?.flashUndo;
  if (!u || ui.grading) return;
  await mutate(
    (next) => {
      const c = next.cards.find((c) => c.id === u.id);
      if (c) {
        if (u.old.mark) c.practiceMark = u.old.mark;
        else delete c.practiceMark;
        c.practiceAt = u.old.time;
      }
    },
    { render: false },
  );
  session = u.session;
  session.flashUndo = null;
  renderApp();
  window.scrollTo(0, 0);
}
setupSwipe(
  (mark) => markFlash(mark).catch(errorMessage),
  (mark) => swipeExploration(mark).catch(errorMessage),
);

document.addEventListener("click", handleClick);
document.addEventListener("input", (event) => {
  const el = event.target;
  if (el.id === "application-answer" && session?.application)
    session.application.answer = el.value;
  if (el.dataset.liveSearch) {
    ui.query = el.value;
    ui.page = 0;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => renderApp({ keepFocus: true }), 150);
  }
  if (el.id === "import-text") {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(updateImportPreview, 180);
  }
});
document.addEventListener("change", async (event) => {
  const el = event.target;
  try {
    if (el.id === "daily-limit") $("#new-per-day").disabled = !el.checked;
    if (el.id === "level-filter" || el.id === "chapter-filter") {
      ui[el.id === "level-filter" ? "level" : "chapter"] = el.value;
      if (el.id === "chapter-filter" && el.value && ui.level) {
        const currentSet =
          route().type === "set"
            ? state.sets.find((s) => s.id === route().id)
            : null;
        if (
          currentSet &&
          !scopeNotes(state, {
            type: "set",
            id: currentSet.id,
            level: ui.level,
            chapter: el.value,
          }).length
        ) {
          ui.level = "";
          ui.levelChoice = true;
        }
      }
      ui.page = 0;
      renderApp();
    }
    if (el.id === "tag-filter") {
      ui.tag = el.value;
      ui.page = 0;
      renderApp();
    }
    if (el.id === "game-level-filter") {
      gameScope = { ...gameScope, level: el.value };
      renderApp();
    }
    if (el.id === "import-format" || el.id === "import-update-existing")
      updateImportPreview();
    if (el.id === "import-file" && draft?.type === "builder") {
      const file = el.files?.[0];
      if (!file) return;
      if (file.size > 5_000_000)
        throw new Error("Bestand te groot (maximaal 5 MB).");
      $("#import-text").value = await file.text();
      if (file.name.endsWith(".md")) $("#import-format").value = "markdown";
      else if (file.name.endsWith(".tsv")) $("#import-format").value = "tsv";
      else if (file.name.endsWith(".csv")) $("#import-format").value = "csv";
      else $("#import-format").value = "auto";
      updateImportPreview();
    }
  } catch (error) {
    modalError(error);
  }
});
document.addEventListener("submit", async (event) => {
  if (event.target.id === "game-type-form") {
    event.preventDefault();
    if (!game || game.answered != null) return;
    const q = game.data.questions[game.index];
    const value = $("#game-type-input")?.value ?? "";
    const ok = checkTypedAnswer(value, q.answer);
    game.answered = value;
    game.typeOk = ok;
    if (ok) game.correct++;
    else game.wrongQuestions.push(q);
    recordGameLog(game, q.noteId, ok);
    renderApp();
    return;
  }
  if (event.target.id === "email-auth-form") {
    await submitEmail(event);
    return;
  }
  if (event.target.id !== "settings-form") return;
  event.preventDefault();
  try {
    const f = new FormData(event.target);
    const settings = {
      newPerDay: Number(f.get("newPerDay") ?? state.settings.newPerDay),
      dailyLimit: f.get("dailyLimit") === "on",
      scaffold: f.get("scaffold") === "on",
      exploreSize: Number(f.get("exploreSize") ?? 3),
      application: f.get("application") === "on",
      sessionSize: Number(f.get("sessionSize")),
      retention: Number(f.get("retention")),
      answerMode: "think",
      theme: f.get("theme"),
      mix: f.get("mix") === "on",
      flashShuffle: f.get("flashShuffle") === "on",
      dailyGoal: Number(f.get("dailyGoal") ?? 1),
    };
    validateCollection({ ...state, settings });
    await mutate((next) => (next.settings = settings));
    toast("Instellingen bewaard.");
  } catch (error) {
    errorMessage(error);
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && document.body.classList.contains("nav-open")) {
    closeNav();
    return;
  }
  if (!modal.open && route().type === "play" && game && !game.finished) {
    const typing =
      ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName) ||
      event.target.isContentEditable;
    if (!typing) {
      if (event.key === "Escape") {
        event.preventDefault();
        $('[data-action="game-exit"]')?.click();
        return;
      }
      if (["1", "2", "3", "4"].includes(event.key)) {
        const idx = Number(event.key) - 1;
        const buttons = document.querySelectorAll(
          ".choice-card:not(:disabled), .bucket-btn:not(:disabled)",
        );
        if (buttons[idx]) {
          event.preventDefault();
          buttons[idx].click();
          return;
        }
      }
      if (event.key === "Enter") {
        const nextBtn = $(
          '[data-action="game-next"], [data-action="game-sprint-reveal"], [data-action="game-tl-check"], [data-action="game-line-next"], [data-action="game-finish"]',
        );
        if (nextBtn) {
          event.preventDefault();
          nextBtn.click();
          return;
        }
      }
    }
  }
  if (modal.open || route().type !== "study" || !session || ui.grading) return;
  const typing =
    ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName) ||
    event.target.isContentEditable;
  if (session.mode === "flash" && !typing) {
    if (event.key === " ") {
      event.preventDefault();
      session.revealed = !session.revealed;
      renderApp();
    } else if (event.key === "ArrowRight") {
      $(
        event.altKey
          ? '[data-action="flash-next"]'
          : '[data-action="flash-mark"][data-mark="known"]',
      )?.click();
    } else if (event.key === "ArrowLeft") {
      $(
        event.altKey
          ? '[data-action="flash-prev"]'
          : '[data-action="flash-mark"][data-mark="unknown"]',
      )?.click();
    } else if (
      event.key === "Enter" &&
      event.target.classList.contains("flip-surface")
    ) {
      event.preventDefault();
      $('[data-action="flip"]')?.click();
    }
    return;
  }
  if (
    session.exploration ||
    session.intro ||
    session.phase === "orient" ||
    session.phase === "choice" ||
    session.application
  )
    return;
  if (
    !session.revealed &&
    ((event.key === "Enter" && (event.ctrlKey || event.metaKey)) ||
      (!typing && event.key === " ") ||
      (!typing &&
        event.key === "Enter" &&
        event.target.classList.contains("learn-flip")))
  ) {
    event.preventDefault();
    $('[data-action="reveal"]')?.click();
  } else if (
    session.revealed &&
    !typing &&
    ["1", "2", "3", "4", "5"].includes(event.key)
  ) {
    event.preventDefault();
    const map = { 1: "1", 2: "2", 3: "partial", 4: "3", 5: "4" };
    $(`[data-rating="${map[event.key]}"]`)?.click();
  }
});
setupInterface();
window.addEventListener("hashchange", () => {
  stopGameTimer();
  if (game && route().type !== "play") {
    flushGameLogs(game).catch(() => {});
    game = null;
  }
  if (preserveFilterOnce) {
    preserveFilterOnce = false;
  } else {
    ui.query = "";
    ui.tag = "";
    ui.level = "";
    ui.levelChoice = false;
    ui.chapter = "";
    ui.detailTab = "overview";
    ui.page = 0;
  }
  closeNav();
  if (state) renderApp();
  if (state?.settings?.theme !== "eink") cloud?.sync().catch(() => {});
  window.scrollTo(0, 0);
});
modal.addEventListener("close", () => {
  draft = null;
});
window.addEventListener("beforeunload", (event) => {
  if (
    modal.open &&
    draft &&
    ["builder", "note", "set", "folder"].includes(draft.type)
  ) {
    event.preventDefault();
    event.returnValue = "";
  }
});
channel?.addEventListener("message", (event) => {
  if (state && event.data.revision > state.revision)
    toast(
      "Je collectie is gewijzigd in een andere tab. Herlaad voordat je verdergaat.",
      { action: "reload", label: "Herlaad", sticky: true },
    );
});
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
  if (route().type === "settings") renderApp();
});
async function boot() {
  if (location.protocol === "file:") {
    main.innerHTML = `<div class="page narrow"><h1>Start Helder via de lokale server.</h1><div class="readable"><p>De app gebruikt modules, lokale opslag en offline caching. Dubbelklikken op index.html werkt daarom niet.</p><p>Open een terminal in deze map en voer uit:</p><pre>node server.mjs</pre><p>Of, als je Python gebruikt:</p><pre>python start.py</pre><p>Open daarna <strong>http://localhost:4173</strong>.</p></div></div>`;
    return;
  }
  try {
    const saved = await loadCollection();
    state = saved ? validateCollection(saved) : emptyCollection();
    if (!saved) {
      try {
        const response = await fetch("./data/starter.json?v=3.1.75");
        if (!response.ok) throw new Error("Starterbestand ontbreekt.");
        const starters = await response.json();
        for (const data of starters) {
          const set = newSet(state, {
            title: data.title,
            description: data.description,
            folderId: ensureFolderPath(state, data.folderPath),
          });
          for (const note of data.notes) upsertNote(state, set.id, note);
        }
        state.seeded = true;
      } catch (error) {
        console.warn("Startmateriaal niet geladen:", error);
        toast("Startmateriaal niet geladen. Je kunt wel eigen sets maken.", {
          error: true,
        });
      }
      state.revision = 1;
      await saveCollection(state, 0);
    }
    cloud = new CloudConnection({
      getLocal: () => state,
      isBatterySaver: () => state?.settings?.theme === "eink",
      canSync: () =>
        !modal.open &&
        route().type !== "study" &&
        document.visibilityState === "visible",
      applyLocal: async (next, expected) => {
        await mutate(
          (current) => {
            if (current.revision !== expected) throw new LocalChangedError();
            const revision = current.revision;
            Object.keys(current).forEach((k) => delete current[k]);
            Object.assign(current, next, { revision });
          },
          { render: false, remote: true },
        );
        renderApp();
      },
      onStatus: refreshCloudUI,
    });
    cloud.start();
    applyTheme();
    if (!location.hash) location.hash = "#/today";
    if (route().type === "study" && !session) session = restoreSession(state);
    renderApp();
    let lastTodayDay = localDay();
    refreshTimer = setInterval(() => {
      const today = localDay();
      if (
        route().type === "today" &&
        !modal.open &&
        document.visibilityState === "visible" &&
        today !== lastTodayDay
      ) {
        lastTodayDay = today;
        renderApp();
      } else if (today !== lastTodayDay) {
        lastTodayDay = today;
      }
      if (
        route().type === "study" &&
        session &&
        !currentCardId(session) &&
        !modal.open
      ) {
        const before = $("#pending-time")?.dataset.due;
        if (
          before &&
          Number(before) <= Date.now() &&
          !$('.finish-card [data-action="continue-learning"]')
        )
          renderApp();
      }
    }, 15000);
    if ("serviceWorker" in navigator && window.isSecureContext) {
      try {
        const registration = await navigator.serviceWorker.register("./sw.js", {
          updateViaCache: "none",
        });
        observeOfflineInstallation(registration);
        // Registering the same worker URL can defer an update check. Check now,
        // but keep a working cached app usable when the network is unavailable.
        registration.update().catch(() => {});
      } catch (error) {
        console.warn("Offlinecache niet beschikbaar:", error);
      }
    }
  } catch (error) {
    main.innerHTML = `<div class="page narrow"><h1>Je bibliotheek kon niet worden geopend.</h1><div class="note-banner error"><p>${e(error.message)}</p></div><div class="readable"><p>Er is niets overschreven. Probeer een recente browser buiten de privémodus, sluit andere Helder-tabs, en herlaad.</p>${button("Opnieuw proberen", "reload", "primary")}</div></div>`;
    console.error(error);
  }
}
boot();
