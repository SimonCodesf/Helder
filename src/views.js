// Pure view renderers extracted from app.js. No state mutations or global listeners.
import { escapeHTML as e, countLabel, stripImages, localDay } from "./utils.js?v=3.1.75";
import { icon } from "./icons.js?v=3.1.75";
import { markdown } from "./markdown.js?v=3.1.75";
import {
  folderPath,
  folderDescendants,
  isChapterArchived,
  noteChapterKey,
  lastRatingsByCard,
  reviewForecast,
  deadlineFor,
  deadlinePace,
  deadlineLabel,
  scopeNotes,
  scopeCards,
  stats,
  roundsByDay,
  habitWeek,
  streakDays,
  dailyGrid,
  isAvailable,
} from "./model.js?v=3.1.75";
import { State } from "./scheduler.js?v=3.1.75";
import {
  facet,
  isInternalTag,
  structureFor,
  archivedChaptersFor,
  archivedNoteCount,
  levelLabel,
  chapterLabel,
  resumeLevel,
  resumeChapter,
  lastActive,
} from "./curriculum.js?v=3.1.75";
import {
  progressStrip,
  courseStructure,
  folderTile,
  groupStrip,
} from "./curriculum-ui.js?v=3.1.75";
import { cloudPanel } from "./cloud-ui.js?v=3.1.75";
import { statusButton } from "./interface.js?v=3.1.75";
import {
  routeURL,
  route,
  routeScope,
  scopeTitle,
  button,
  actionScope,
  emptyHTML,
  tagOptions,
} from "./app-helpers.js?v=3.1.75";

function navLink(currentRoute, type, name, ico, id = "", count = "") {
  return `<a class="nav-item${currentRoute.type === type && currentRoute.id === id ? " active" : ""}" href="${routeURL(type, id)}">${icon(ico)}<span>${e(name)}</span>${count !== "" ? `<span class="nav-count">${count}</span>` : ""}</a>`;
}

function renderTree(state, ui, currentRoute, parentId = null, depth = 0) {
  if (depth > 25) return "";
  const folders = state.folders
    .filter((f) => f.parentId === parentId)
    .sort((a, b) => a.name.localeCompare(b.name, "nl", { numeric: true }));
  const sets = state.sets
    .filter((s) => s.folderId === parentId)
    .sort((a, b) => a.title.localeCompare(b.title, "nl", { numeric: true }));
  return `<ul class="tree-level">${folders.map((f) => `<li><div class="tree-row"><button class="tree-toggle" data-action="toggle-folder" data-id="${e(f.id)}" aria-label="${ui.collapsed.has(f.id) ? "Open" : "Sluit"} ${e(f.name)}" aria-expanded="${!ui.collapsed.has(f.id)}">${icon(ui.collapsed.has(f.id) ? "chevron" : "down")}</button>${navLink(currentRoute, "folder", f.name, "folder", f.id)}</div>${ui.collapsed.has(f.id) ? "" : renderTree(state, ui, currentRoute, f.id, depth + 1)}</li>`).join("")}${sets.map((s) => `<li class="tree-set">${navLink(currentRoute, "set", s.title, "stack", s.id)}</li>`).join("")}</ul>`;
}

export function sidebarHTML(state, ui) {
  const s = stats(state),
    r = route();
  return `
    <div class="brand-row">
      <div class="brand-heading"><a class="wordmark" href="#/today">helder<span>.</span></a>
        <button class="icon-button drawer-close" data-action="close-nav" aria-label="Navigatie sluiten">${icon("close")}</button></div>
    </div>
    <nav class="side-nav" aria-label="Studeren">
      ${navLink(r, "today", "Vandaag", "today", "", s.due)}
      ${navLink(r, "library", "Bibliotheek", "stack")}
      ${navLink(r, "difficult", "Moeilijke kaarten", "bulb")}
    </nav>
    <section class="sidebar-folders"><div class="side-section-head"><span>JE MAPPEN</span>
      <button class="icon-button" data-action="new-folder" aria-label="Nieuwe map">${icon("plus")}</button></div>
      <nav class="folder-tree" aria-label="Mappen en sets">${state.folders.length || state.sets.length ? renderTree(state, ui, r) : '<p class="tree-empty">Hier komt je bibliotheek.</p>'}</nav>
    </section>
    <div class="side-bottom"><nav class="side-nav" aria-label="Instellingen">
      ${navLink(r, "settings", "Instellingen", "settings")}
      </nav>${statusButton("sidebar-status")}
    </div>`;
}

function setTile(state, set) {
  const sc = { type: "set", id: set.id },
    s = stats(state, sc),
    archivedCount = archivedNoteCount(state, set);
  return `<article class="set-card course-tile"><div class="set-card-top"><div class="set-icon">${icon("book")}</div><div class="set-card-title"><h3><a href="${routeURL("set", set.id)}">${e(set.title)}</a></h3></div><a class="icon-button set-open" href="${routeURL("set", set.id)}" aria-label="${e(set.title)} openen">${icon("chevron")}</a></div>${progressStrip(state, sc, { labels: false })}<div class="set-card-foot"><span>${countLabel(s.total, "kaart", "kaarten")}${s.due ? ` · ${s.due} te herhalen` : ""}${archivedCount ? ` · ${archivedCount} gearchiveerd` : ""}</span></div></article>`;
}

function vakRow(state, row, ratings = null) {
  const strip = groupStrip(state, row.scope, ratings);
  const archivedOnly =
    !strip &&
    scopeNotes(state, { ...row.scope, includeArchived: true }).length > 0;
  return `<article class="vak-card${strip ? " has-strip" : ""}"><div class="vak-head"><div class="vak-info"><h3><a href="${row.href}">${e(row.title)}</a></h3>${strip ? "" : `<p>${archivedOnly ? "Alle hoofdstukken gearchiveerd" : "Nog geen kaarten"}</p>`}</div><a class="icon-button" href="${row.href}" aria-label="${e(row.title)} openen">${icon("chevron")}</a></div>${strip}</article>`;
}

function chapterRow(state, set, chapter, scope, last, ratings = null) {
  const label = chapterLabel(set, chapter === "__none" ? "" : chapter),
    due = stats(state, scope).due,
    levelNote = scope.level ? ` · N${scope.level}` : "",
    dl = deadlineFor(set, { level: scope.level, chapter }),
    pace = dl ? deadlinePace(state, scope, dl) : null,
    dlNote =
      pace && !pace.expired
        ? ` · ${deadlineLabel(dl)}${pace.perDay ? ` (${pace.perDay}/dag)` : ""}`
        : "",
    strip = groupStrip(state, scope, ratings);
  return `<article class="vak-card${strip ? " has-strip" : ""}"><div class="vak-head"><div class="vak-info"><h3><button type="button" class="chapter-link" data-action="open-chapter" data-id="${e(set.id)}" data-level="${e(scope.level ?? "")}" data-chapter="${e(chapter)}">${e(label)}</button>${due ? `<span class="due-badge" title="${due} te herhalen">${icon("refresh")}<b>${due}</b></span>` : ""}</h3><p>${e(set.title)}${e(levelNote)}${e(dlNote)}${last ? " · laatst geoefend" : ""}</p></div>${button("Leren", "start-learn", "primary", actionScope(scope) + ` aria-label="${e(label)} leren"`, "play")}</div>${strip}</article>`;
}

function habitCard(state) {
  const grid = dailyGrid(state),
    week = habitWeek(state.rounds),
    met = week.filter((w) => w.done).length,
    streak = streakDays(state.rounds),
    goal = state.settings.dailyGoal ?? 1,
    today = (roundsByDay(state.rounds).get(localDay()) ?? 0) >= goal,
    forecast = reviewForecast(state);
  return `<section class="habit-card" aria-label="Je weekritme"><div class="habit-grid"><div class="habit-row habit-head"><span></span>${grid.columns.map((c) => `<span title="${c.day}">${c.initial}</span>`).join("")}</div>${grid.rows
    .map((r) => {
      const href = r.key === "all" ? "#/library" : routeURL("set", r.key);
      return `<div class="habit-row"><a class="habit-name" href="${href}" title="${e(r.title)}">${e(r.title)}</a>${r.cells.map((done, i) => `<span class="week-dot${done ? " done" : ""}${grid.columns[i].today ? " today" : ""}" title="${r.title} · ${grid.columns[i].day}"></span>`).join("")}</div>`;
    })
    .join("")}</div><p>${met} van 7 dagen${streak ? ` · ${streak} ${streak === 1 ? "dag" : "dagen"} op rij` : ""} · ${today ? "Doel gehaald ✓" : `Nog ${goal} ${goal === 1 ? "ronde" : "rondes"} voor je doel`}</p><div class="today-forecast"><span><strong>${forecast.today}</strong> vandaag</span><span><strong>${forecast.tomorrow}</strong> morgen</span><span><strong>${forecast.week}</strong> komende 7 dagen</span></div></section>`;
}

export function todayView(state) {
  const rows = [
      ...state.folders
        .filter((f) => !f.parentId)
        .map((f) => ({
          title: f.name,
          href: routeURL("folder", f.id),
          scope: { type: "folder", id: f.id },
        })),
      ...state.sets
        .filter((st) => !st.folderId)
        .map((st) => ({
          title: st.title,
          href: routeURL("set", st.id),
          scope: { type: "set", id: st.id },
        })),
    ]
      .map((r) => ({ ...r, open: stats(state, r.scope) }))
      .sort(
        (a, b) =>
          b.open.due +
          b.open.newToday +
          b.open.learning -
          (a.open.due + a.open.newToday + a.open.learning),
      );
  const openChapters = [];
  for (const set of state.sets) {
    const base = { type: "set", id: set.id },
      levels = structureFor(state, base).levels;
    const levelScopes = levels.length
      ? levels.map((level) => ({ ...base, level }))
      : [base];
    for (const ls of levelScopes) {
      const names = [...structureFor(state, ls).chapters];
      if (
        scopeNotes(state, ls).some(
          (n) => !n.tags.some((t) => t.startsWith("hoofdstuk::")),
        )
      )
        names.push("__none");
      for (const chapter of names) {
        const scope = { ...ls, chapter },
          st = stats(state, scope);
        if (st.due + st.learning > 0)
          openChapters.push({
            set,
            chapter,
            scope,
            stats: st,
            active: lastActive(state, scope),
          });
      }
    }
  }
  openChapters.sort(
    (a, b) =>
      b.active - a.active ||
      b.stats.due +
        b.stats.learning -
        (a.stats.due + a.stats.learning),
  );
  const topChapters = openChapters.slice(0, 6);
  const date = new Intl.DateTimeFormat("nl-BE", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());
  if (!state.notes.length)
    return `<div class="page today-page welcome-page"><header class="page-head"><div><div class="eyebrow">Jouw eigen leerplek</div><h1>Welkom bij helder<span class="accent-dot">.</span></h1><p>Van een eerste begrip naar kennis die je zelf kunt gebruiken.</p></div></header><section class="welcome-card"><div class="welcome-symbol">${icon("book")}</div><span class="eyebrow">Begin met één onderwerp</span><h2>Wat wil je leren?</h2><p>Maak je eerste set, of importeer kaarten die je al hebt. Geen account nodig om te beginnen.</p><div class="welcome-actions">${button("Maak een set", "new-set", "primary large", "", "plus")}${button("Importeer kaarten", "new-import", "large", "", "upload")}</div><div class="welcome-features"><span>${icon("lock")} Privé op dit apparaat</span><span>${icon("refresh")} Werkt ook offline</span></div></section><div class="section-head"><h2>Een rustige leerroute</h2></div><ol class="welcome-steps"><li><span>01</span><div><h3>Begrijp de kern</h3><p>Begin met uitleg en een goed voorbeeld.</p></div></li><li><span>02</span><div><h3>Probeer zonder hulp</h3><p>De steun verdwijnt; jij haalt de kennis op.</p></div></li><li><span>03</span><div><h3>Kom erop terug</h3><p>Gespreid herhalen. Daarna ook toepassen.</p></div></li></ol><a class="section-link" href="#/guide">Zo werkt Helder ${icon("arrow")}</a></div>`;
  const ratings = lastRatingsByCard(state);
  return `<div class="page today-page"><header class="page-head"><div><div class="eyebrow">${e(date.charAt(0).toUpperCase() + date.slice(1))}</div><h1>Vandaag</h1></div><div class="head-actions">${button("Nieuwe set", "new-set", "", "", "plus")}</div></header>${habitCard(state)}${topChapters.length ? `<div class="section-head"><h2>Verder gaan</h2></div><div class="vak-list">${topChapters.map((c, i) => chapterRow(state, c.set, c.chapter, c.scope, i === 0 && c.active > 0, ratings)).join("")}${openChapters.length > 6 ? `<p class="small muted">Nog ${openChapters.length - 6} hoofdstukken open — zie <a href="#/library">Bibliotheek</a></p>` : ""}</div>` : ""}<div class="section-head"><h2>Je vakken</h2></div><div class="vak-list">${rows.map((r) => vakRow(state, r, ratings)).join("")}</div></div>`;
}

export function notFoundView() {
  return `<div class="page">${emptyHTML("Deze plek bestaat niet meer.", "Misschien is de set of map verwijderd.", "Naar de bibliotheek", "go-library")}</div>`;
}

export function libraryView(state, ui, r) {
  const inFolder = r.type === "folder",
    folder = inFolder ? state.folders.find((f) => f.id === r.id) : null;
  if (inFolder && !folder) return notFoundView();
  let sets = inFolder
    ? state.sets.filter((s) => folderDescendants(state, r.id).has(s.folderId))
    : state.sets;
  if (ui.query)
    sets = sets.filter((s) =>
      `${s.title} ${s.description} ${folderPath(state, s.folderId)}`
        .toLowerCase()
        .includes(ui.query.toLowerCase()),
    );
  const children = state.folders.filter(
      (f) => f.parentId === (folder?.id ?? null),
    ),
    subtitle = inFolder
      ? `${sets.length} ${sets.length === 1 ? "set" : "sets"}`
      : `${state.sets.length} sets · ${countLabel(stats(state).total, "kaart", "kaarten")}`;
  const activeSets = [],
    archivedSets = [];
  for (const s of sets) {
    const activeCount = stats(state, { type: "set", id: s.id }).total;
    if (activeCount === 0 && archivedNoteCount(state, s) > 0)
      archivedSets.push(s);
    else activeSets.push(s);
  }
  const query = ui.query.trim();
  const matchingNotes = query
    ? scopeNotes(state, {
        ...(inFolder ? { type: "folder", id: r.id } : { type: "all" }),
        includeArchived: true,
        query,
      })
    : [];
  const setById = query ? new Map(state.sets.map((s) => [s.id, s])) : null;
  const shownNotes = matchingNotes.slice(0, 30);
  const noteResultsHTML = shownNotes.length
    ? `<div class="section-head"><h2>Gevonden kaarten</h2><span class="small muted">${matchingNotes.length}${matchingNotes.length > shownNotes.length ? ` (eerste ${shownNotes.length} getoond)` : ""}</span></div><div class="global-search-list">${shownNotes
        .map((n) => {
          const set = setById.get(n.setId),
            ch = noteChapterKey(n),
            lvl = facet(n, "niveau"),
            archived = isChapterArchived(set, ch),
            chLabel = chapterLabel(set, ch === "__none" ? "" : ch);
          return `<button type="button" class="global-search-row" data-action="open-chapter" data-id="${e(n.setId)}" data-level="${e(lvl)}" data-chapter="${e(ch)}"><div class="global-search-main"><strong>${e(stripImages(n.front))}</strong><span class="global-search-preview">${e(stripImages(n.back || "Invulkaart").slice(0, 120))}</span><span class="global-search-meta"><span>${e(set?.title ?? "")} · ${e(chLabel)}</span>${archived ? '<span class="pill pill-archived">Gearchiveerd</span>' : ""}</span></div>${icon("chevron")}</button>`;
        })
        .join("")}</div>`
    : "";
  const hasSets = activeSets.length || archivedSets.length;
  const openArchived =
    (!activeSets.length && archivedSets.length > 0) ||
    Boolean(query && archivedSets.length > 0);
  return `<div class="page"><header class="page-head"><div>${inFolder ? `<div class="breadcrumb"><a href="#/library">Bibliotheek</a><span>/</span><span>${e(folderPath(state, folder.id).replaceAll("::", " / "))}</span></div>` : ""}<h1>${e(folder?.name ?? "Bibliotheek")}</h1><p>${subtitle}</p></div><div class="head-actions">${inFolder ? button("Map beheren", "edit-folder", "", `data-id="${e(folder.id)}"`, "folder") : button("Nieuwe map", "new-folder", "", "", "folder")}${button("Nieuwe set", "new-set", "primary", inFolder ? `data-folder="${e(folder.id)}"` : "", "plus")}</div></header>${inFolder ? `<div class="actions">${button("Leren", "start-learn", "soft", actionScope({ type: "folder", id: r.id }), "arrow")}${button("Flashcards", "start-flash", "", actionScope({ type: "folder", id: r.id }), "stack")}</div>` : ""}<div class="toolbar"><label class="search-field">${icon("search")}<input id="live-query" type="search" data-live-search="sets" placeholder="Zoek een set of kaart…" aria-label="Sets en kaarten zoeken" value="${e(ui.query)}"></label></div>${children.length && !query ? `<div class="subject-grid">${children.map((f) => folderTile(state, f)).join("")}</div>` : ""}${noteResultsHTML}${hasSets ? `${activeSets.length ? `${children.length || noteResultsHTML ? `<div class="section-head"><h2>${inFolder ? "Sets in deze map" : "Sets"}</h2></div>` : ""}<div class="set-grid">${activeSets.map((s) => setTile(state, s)).join("")}</div>` : ""}${archivedSets.length ? `<details class="archived-section archived-sets-section"${openArchived ? " open" : ""}><summary>${icon("archive")}<span>Gearchiveerde sets</span><span class="archived-count">${archivedSets.length}</span>${icon("down")}</summary><p class="small muted archived-note">Alle hoofdstukken in deze sets zijn gearchiveerd. Al je kaarten en voortgang blijven bewaard.</p><div class="set-grid archived-sets-grid">${archivedSets.map((s) => setTile(state, s)).join("")}</div></details>` : ""}` : noteResultsHTML ? "" : emptyHTML(ui.query ? "Geen sets of kaarten gevonden." : "Nog geen sets.", ui.query ? "Pas je zoekopdracht aan." : "Maak je eerste set.", "Nieuwe set", "new-set")}</div>`;
}

function noteRow(state, note, cardsByNote = null) {
  const cards = cardsByNote
      ? (cardsByNote.get(note.id) ?? [])
      : state.cards.filter((c) => c.noteId === note.id),
    level = facet(note, "niveau"),
    chapter = facet(note, "hoofdstuk"),
    set = state.sets.find((s) => s.id === note.setId);
  const fresh = cards.every((c) => c.schedule.state === State.New),
    due = cards.some(
      (c) =>
        c.schedule.state !== State.New &&
        c.schedule.due <= Date.now() &&
        isAvailable(c),
    );
  const generic = note.tags.filter((t) => !isInternalTag(t));
  return `<article class="note-row"><div class="note-title"><strong>${e(stripImages(note.front))}</strong><div class="tags">${level ? `<span class="pill blue">${e(levelLabel(set, level))}</span>` : ""}${chapter ? `<span class="pill">${e(chapterLabel(set, chapter))}</span>` : ""}${generic
    .slice(0, 3)
    .map((t) => `<a class="tag-link" href="${routeURL("tag", t)}">${e(t)}</a>`)
    .join(
      "",
    )}</div><div class="note-state"><span class="pill">${cards.every((c) => c.suspended) ? "Gepauzeerd" : due ? "Te herhalen" : fresh ? "Nieuw" : "In je planning"}</span>${cards.some((c) => c.practiceMark === "unknown") ? '<span class="small attention">Nog oefenen</span>' : ""}${note.learning?.choice || note.learning?.application ? '<span class="small muted">Extra oefeningen</span>' : ""}</div></div><div class="note-answer">${markdown(note.back || "Invulkaart")}</div><div class="note-actions"><button class="icon-button" data-action="edit-note" data-id="${e(note.id)}" aria-label="Kaart bewerken">${icon("edit")}</button></div></article>`;
}

function setContinue(state, ui, set, fallbackScope) {
  const found = resumeChapter(state, set, ui.level || "");
  if (!found)
    return button(
      "Vrij oefenen",
      "start-practice",
      "primary large",
      actionScope(fallbackScope),
      "refresh",
    );
  const label = `${ui.level ? levelLabel(set, ui.level) + " · " : ""}${chapterLabel(set, found.chapter === "__none" ? "" : found.chapter)}`;
  return `<p class="continue-now">Verder met <strong>${e(label)}</strong></p>` + button(
    "Ga verder",
    "start-learn",
    "primary large",
    actionScope(found.scope) + ` aria-label="Ga verder met ${e(label)}"`,
    "arrow",
  );
}

export function notesView(state, ui, r) {
  const scope = routeScope(r),
    set = r.type === "set" ? state.sets.find((s) => s.id === r.id) : null;
  if (r.type === "set" && !set) return notFoundView();
  if (set && !ui.level && !ui.chapter && !ui.levelChoice) {
    const busy = resumeLevel(state, set);
    if (busy) ui.level = busy;
  }
  const allNotes = scopeNotes(state, scope),
    selectedScope = {
      ...scope,
      query: ui.query,
      tag: ui.tag,
      level: ui.level,
      chapter: ui.chapter,
    },
    filtered = scopeNotes(state, selectedScope),
    perPage = 25,
    s = stats(state, selectedScope),
    structure = structureFor(state, scope),
    archivedChapters = set ? archivedChaptersFor(state, set) : [],
    archivedCount = set ? archivedNoteCount(state, set) : 0,
    viewingArchived = Boolean(
      set && ui.chapter && isChapterArchived(set, ui.chapter),
    ),
    hasStructure =
      set &&
      (structure.levels.length ||
        structure.chapters.length ||
        archivedChapters.length),
    overview = hasStructure && ui.detailTab === "overview";
  const filterChapters = ui.level
    ? structureFor(state, { ...scope, level: ui.level }).chapters
    : structure.chapters;
  const hasFilterChapters =
    filterChapters.length ||
    archivedChapters.length ||
    allNotes.some((n) => !n.tags.some((t) => t.startsWith("hoofdstuk::")));
  const onlyArchived = Boolean(set && !allNotes.length && archivedChapters.length);
  ui.page = Math.min(
    ui.page,
    Math.max(0, Math.ceil(filtered.length / perPage) - 1),
  );
  const shown = filtered.slice(ui.page * perPage, (ui.page + 1) * perPage),
    cardsByNote = new Map(),
    shownIds = new Set(shown.map((n) => n.id));
  for (const c of state.cards) {
    if (!shownIds.has(c.noteId)) continue;
    let list = cardsByNote.get(c.noteId);
    if (!list) cardsByNote.set(c.noteId, (list = []));
    list.push(c);
  }
  const subtitle =
    set?.description ||
    (r.type === "difficult" ? "Kaarten die je vaker moeilijk vond." : "");
  return `<div class="page set-page"><header class="page-head"><div><div class="breadcrumb"><a href="#/library">Bibliotheek</a>${set?.folderId ? `<span>/</span><a href="${routeURL("folder", set.folderId)}">${e(folderPath(state, set.folderId).replaceAll("::", " / "))}</a>` : ""}</div><h1>${e(scopeTitle(state, scope))}</h1>${subtitle ? `<p>${e(subtitle)}</p>` : ""}</div><div class="head-actions detail-actions">${set ? button('<span class="btn-label">Kaarten toevoegen</span>', "add-cards", "detail-action", `data-id="${e(set.id)}" aria-label="Kaarten toevoegen"`, "plus") + button('<span class="btn-label">Set beheren</span>', "edit-set", "detail-action", `data-id="${e(set.id)}" aria-label="Set beheren"`, "more") : ""}</div></header>${hasStructure ? `<nav class="course-tabs" aria-label="Setweergave"><button class="${overview ? "active" : ""}" data-action="course-tab" data-view="overview" aria-pressed="${overview}">Overzicht</button><button class="${!overview ? "active" : ""}" data-action="course-tab" data-view="cards" aria-pressed="${!overview}">Kaarten <span>${allNotes.length}</span></button></nav>` : ""}${onlyArchived ? `<p class="small muted">Alle hoofdstukken zijn gearchiveerd (${archivedCount} ${archivedCount === 1 ? "notitie" : "notities"} bewaard).</p>` : `<div class="set-study-actions">${set && hasStructure ? setContinue(state, ui, set, selectedScope) : button("Leren", "start-learn", "primary large", actionScope(selectedScope), "arrow")}${button("Flashcards", "start-flash", "large", actionScope(selectedScope), "stack")}</div><div class="set-study-meta"><span class="small muted">${s.due} te herhalen${s.learning ? ` · ${s.learning} in leren` : ""}${archivedCount ? ` · ${archivedCount} gearchiveerd` : ""}</span><div class="practice-modes">${button("Verkennen", "start-explore", "ghost", actionScope(selectedScope), "book")}${button("Toepassen", "start-transfer", "ghost", actionScope(selectedScope), "bulb")}${set ? button("Spelen", "open-play", "ghost", `data-id="${e(set.id)}"`, "play") : ""}</div></div>`}
  ${overview ? courseStructure(state, set, ui, button, actionScope) : `<div class="toolbar course-filters"><label class="search-field">${icon("search")}<input type="search" id="live-query" data-live-search="notes" placeholder="Zoek een kaart…" aria-label="Kaarten zoeken" value="${e(ui.query)}"></label>${structure.levels.length ? `<select id="level-filter" aria-label="Niveau"><option value="">Alle niveaus</option>${structure.levels.map((v) => `<option value="${e(v)}" ${ui.level === v ? "selected" : ""}>${e(levelLabel(set, v))}</option>`).join("")}</select>` : ""}${hasFilterChapters ? `<select id="chapter-filter" aria-label="Hoofdstuk"><option value="">Alle hoofdstukken</option>${filterChapters.map((v) => `<option value="${e(v)}" ${ui.chapter === v ? "selected" : ""}>${e(chapterLabel(set, v))}</option>`).join("")}${allNotes.some((n) => !n.tags.some((t) => t.startsWith("hoofdstuk::"))) ? `<option value="__none" ${ui.chapter === "__none" ? "selected" : ""}>Zonder hoofdstuk</option>` : ""}${archivedChapters.length ? `<optgroup label="Gearchiveerd">${archivedChapters.map((v) => `<option value="${e(v)}" ${ui.chapter === v ? "selected" : ""}>${e(chapterLabel(set, v === "__none" ? "" : v))}</option>`).join("")}</optgroup>` : ""}</select>` : ""}<select id="tag-filter" aria-label="Overige tags">${tagOptions(allNotes, ui.tag)}</select></div>${viewingArchived ? `<div class="archive-banner"><span>${icon("archive")} Dit hoofdstuk is gearchiveerd. Het staat niet in Vandaag of je herhalingen.</span>${button("Herstellen", "unarchive-chapter", "soft", `data-id="${e(set.id)}" data-chapter="${e(ui.chapter)}"`, "undo")}</div>` : ""}<div class="section-head"><h2>Kaarten</h2><span class="small muted">${filtered.length} notities · ${scopeCards(state, selectedScope).length} kaarten</span>${set && ui.chapter && !viewingArchived ? button("Archiveren", "archive-chapter", "ghost", `data-id="${e(set.id)}" data-chapter="${e(ui.chapter)}"`, "archive") : ""}${set ? button("Hoofdstuk instellen", "bulk-chapter", "soft", `data-id="${e(set.id)}"`, "folder") : ""}</div>${shown.length ? `<div class="cards-list">${shown.map((n) => noteRow(state, n, cardsByNote)).join("")}</div><div class="pagination"><span>${ui.page * perPage + 1}–${Math.min((ui.page + 1) * perPage, filtered.length)} van ${filtered.length}</span><div class="actions">${button("Vorige", "page-prev", "", ui.page ? "" : "disabled", "back")}${button("Volgende", "page-next", "", (ui.page + 1) * perPage < filtered.length ? "" : "disabled", "chevron")}</div></div>` : emptyHTML("Geen kaarten in deze selectie.", "Kies een ander niveau of hoofdstuk, of maak een kaart.")}`}
  ${onlyArchived ? "" : `<div class="scope-practice">${button("Extra oefenen", "start-practice", "ghost", actionScope(selectedScope), "refresh")}</div>`}</div>`;
}

export function settingsView(state, cloud, installPrompt) {
  const s = state.settings;
  return `<div class="page narrow settings"><header class="page-head"><h1>Instellingen</h1></header><form id="settings-form"><section class="setting-section"><h2>Leren</h2><div class="check-field"><input type="checkbox" id="daily-limit" name="dailyLimit" ${s.dailyLimit ? "checked" : ""}><label for="daily-limit">Daglimiet voor nieuwe kaarten<div class="help">Uit = geen daglimiet.</div></label></div><div class="daily-presets">${[5, 10, 15, 25].map((v) => button(String(v), "daily-preset", "", `data-value="${v}"`)).join("")}<span class="small muted">nieuwe kaarten</span></div><div class="form-row"><div class="field"><label for="new-per-day">Nieuwe kaarten per dag</label><input type="number" id="new-per-day" name="newPerDay" min="0" max="100000" step="1" value="${s.newPerDay}" ${s.dailyLimit ? "" : "disabled"} required></div><div class="field"><label for="session-size">Kaarten per ronde</label><input type="number" id="session-size" name="sessionSize" min="5" max="200" step="1" value="${s.sessionSize}" required></div></div><div class="field"><label for="retention">Gewenste herinnering</label><select id="retention" name="retention">${[
    ...new Set([0.8, 0.85, 0.9, 0.95, s.retention]),
  ]
    .sort((a, b) => a - b)
    .map(
      (v) =>
        `<option value="${v}" ${s.retention === v ? "selected" : ""}>${Math.round(v * 100)}%</option>`,
    )
    .join(
      "",
    )}</select><span class="help">Hoger = vaker oefenen. Maximaal 3 maanden tussen herhalingen.</span></div><div class="check-field"><input type="checkbox" id="scaffold" name="scaffold" ${s.scaffold ? "checked" : ""}><label for="scaffold">Nieuwe stof eerst verkennen<div class="help">Daarna verdwijnen opties en uitleg.</div></label></div><div class="field"><label for="explore-size">Kaarten per verkenningsgroep</label><select id="explore-size" name="exploreSize">${[1, 3, 5].map((n) => `<option value="${n}" ${s.exploreSize === n ? "selected" : ""}>${n} ${n === 1 ? "kaart" : "kaarten"}</option>`).join("")}</select></div><div class="check-field"><input type="checkbox" id="application" name="application" ${s.application ? "checked" : ""}><label for="application">Toepassingen aanbieden<div class="help">Alleen als een kaart een eigen scenario heeft.</div></label></div><div class="check-field"><input type="checkbox" id="mix" name="mix" ${s.mix ? "checked" : ""}><label for="mix">Herhalingen door elkaar<div class="help">Nieuwe kaarten blijven per set op niveau.</div></label></div><div class="field"><label for="daily-goal">Rondes per dag</label><input type="number" id="daily-goal" name="dailyGoal" min="1" max="10" step="1" value="${s.dailyGoal ?? 1}" required></div><div class="check-field"><input type="checkbox" id="flash-shuffle" name="flashShuffle" ${s.flashShuffle !== false ? "checked" : ""}><label for="flash-shuffle">Flashcards husselen<div class="help">Uit = vaste volgorde.</div></label></div></section><section class="setting-section"><h2>Weergave</h2><div class="field"><label for="theme">Thema</label><select id="theme" name="theme"><option value="system" ${s.theme === "system" ? "selected" : ""}>Volg mijn apparaat</option><option value="light" ${s.theme === "light" ? "selected" : ""}>Licht</option><option value="dark" ${s.theme === "dark" ? "selected" : ""}>Donker</option><option value="eink" ${s.theme === "eink" ? "selected" : ""}>E-ink (grijswaarden)</option></select><span class="help">E-ink: hoog contrast voor zwart-witschermen, geen animaties en geen automatische achtergrond-sync om je batterij te sparen. Blijft per apparaat.</span></div>${button("Opslaan", "submit-settings", "primary")}</section></form><section class="setting-section"><h2>Apparaten</h2><div id="cloud-panel">${cloudPanel(cloud, button)}</div></section><section class="setting-section"><h2>Gegevens</h2><p>Alles staat lokaal. Sync en back-ups zijn optioneel.</p><div class="actions">${button("Volledige back-up", "backup", "primary", "", "download")}${button("Back-up herstellen", "restore", "", "", "upload")}${button("Opslag beschermen", "persist", "", "", "lock")}</div><p class="backup-note">Laatste export: ${state.lastBackup ? e(new Intl.DateTimeFormat("nl-BE", { dateStyle: "medium", timeStyle: "short" }).format(new Date(state.lastBackup))) : "nog geen back-up gemaakt"}.</p></section><section class="setting-section"><h2>App</h2><p>Installeer Helder op je beginscherm om offline te werken.</p><div class="actions">${installPrompt ? button("App installeren", "install", "soft", "", "download") : ""}<a class="btn" href="#/guide">${icon("help")} Uitleg</a></div><p class="backup-note">Helder 3.1.75 · ts-fsrs 5.4.2</p></section></div>`;
}
