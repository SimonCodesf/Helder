import { escapeHTML as e, countLabel } from "./utils.js?v=3.1.72";
import { icon } from "./icons.js?v=3.1.72";
import {
  scopeNotes,
  scopeCards,
  stats,
  folderDescendants,
  lastRatingsByCard,
  deadlineFor,
  deadlinePace,
  deadlineLabel,
} from "./model.js?v=3.1.72";
import {
  progressFor,
  structureFor,
  archivedChaptersFor,
  levelLabel,
  chapterLabel,
} from "./curriculum.js?v=3.1.72";
// Only the number that actually asks for action: terms due for review.
// Shown as a small pill; the title attribute carries the words.
const dueBadge = (n) =>
  n
    ? `<span class="due-badge" title="${n} te herhalen">${icon("refresh")}<b>${n}</b></span>`
    : "";
const deadlineBadge = (state, scope, dateStr) => {
  if (!dateStr) return "";
  const pace = deadlinePace(state, scope, dateStr);
  if (!pace) return "";
  const label = deadlineLabel(dateStr);
  const title = pace.expired
    ? `Deadline verlopen (${dateStr})`
    : `Deadline ${dateStr} · nog ${pace.days === 0 ? "vandaag" : pace.days === 1 ? "1 dag" : `${pace.days} dagen`} · ${pace.newNotes} nieuw, ${pace.dueNotes} te herhalen${pace.pastDeadline ? `, ${pace.pastDeadline} na deadline` : ""}`;
  return `<span class="deadline-badge${pace.expired ? " expired" : ""}" title="${e(title)}">${icon("today")}<b>${e(label)}</b>${!pace.expired && pace.perDay > 0 ? `<span>· ${pace.perDay}/dag</span>` : ""}</span>`;
};

export function progressStrip(state, scope, { labels = true } = {}) {
  const p = progressFor(state, scope);
  return `<div class="evidence"><div class="evidence-track" role="img" aria-label="${p.new} nieuw, ${p.building} in opbouw, ${p.spaced} op meerdere dagen correct beoordeeld">${p.total ? `<span class="evidence-spaced" style="width:${(p.spaced / p.total) * 100}%"></span><span class="evidence-building" style="width:${(p.building / p.total) * 100}%"></span>` : ""}</div>${labels ? `<div class="evidence-key"><span><i class="key-building"></i>${p.building} in opbouw</span><span><i class="key-spaced"></i>${p.spaced} gespreid opgehaald</span></div>` : ""}</div>`;
}
export function courseStructure(state, set, ui, button, actionScope) {
  const scope = { type: "set", id: set.id },
    structure = structureFor(state, scope),
    archived = archivedChaptersFor(state, set);
  if (!structure.levels.length && !structure.chapters.length && !archived.length)
    return "";
  const baseScope = { ...scope, level: ui.level };
  const notes = scopeNotes(state, baseScope),
    chapters = structureFor(state, baseScope).chapters,
    ratings = lastRatingsByCard(state);
  const activeRows = [
    ...chapters,
    ...(notes.some((n) => !n.tags.some((t) => t.startsWith("hoofdstuk::")))
      ? ["__none"]
      : []),
  ];
  return `<section class="curriculum-section" aria-labelledby="structure-title"><div class="section-head"><h2 id="structure-title">Opbouw</h2></div>
  ${
    structure.levels.length
      ? `<div class="level-grid">${structure.levels
          .map((value, index) => {
            const sc = { ...scope, level: value },
              s = stats(state, sc),
              open = s.due + s.newToday + s.learning,
              dl = deadlineFor(set, { level: value });
            const idx = `<span class="level-index">${String(index + 1).padStart(2, "0")}</span>`;
            return `<article class="level-card ${ui.level === value ? "selected" : ""}">${idx}<button class="level-main" data-action="select-level" data-level="${e(value)}" aria-pressed="${ui.level === value}" aria-label="${e(levelLabel(set, value))} filteren"><span class="level-heading"><span class="level-title">${e(levelLabel(set, value))}</span>${dueBadge(s.due)}${deadlineBadge(state, sc, dl)}</span>${groupStrip(state, sc, ratings)}</button><button class="icon-button row-deadline" data-action="edit-deadline" data-id="${e(set.id)}" data-kind="levels" data-key="${e(value)}" aria-label="Deadline voor ${e(levelLabel(set, value))}" title="${dl ? `Deadline: ${dl}` : "Deadline instellen"}">${icon("today")}</button>${open ? `<button class="icon-button level-play" data-action="start-learn" ${actionScope({ ...scope, level: value })} aria-label="${e(levelLabel(set, value))} leren">${icon("play")}</button>` : ""}</article>`;
          })
          .join(
            "",
          )}</div><div class="level-filter-row"><button class="text-button" data-action="select-level" data-level="" ${!ui.level ? "disabled" : ""}>Alle niveaus</button></div>`
      : ""
  }
  ${
    activeRows.length
      ? `<div class="section-head compact"><h3>${chapters.length ? "Hoofdstukken" : "Je selectie"}</h3><button class="text-button" data-action="edit-names" data-id="${e(set.id)}">Namen aanpassen</button><span class="small muted">${notes.length} notities</span></div>
  <div class="chapter-list">${activeRows
    .map((value) => {
      const sc = { ...baseScope, chapter: value },
        st = stats(state, sc),
        label = chapterLabel(set, value === "__none" ? "" : value),
        dl = deadlineFor(set, { level: ui.level, chapter: value });
      return `<article class="chapter-row"><div class="chapter-symbol">${icon("book")}</div><button class="chapter-open" data-action="select-chapter" data-chapter="${e(value)}"><span class="chapter-title"><strong>${e(label)}</strong>${dueBadge(st.due)}${deadlineBadge(state, sc, dl)}</span>${groupStrip(state, sc, ratings)}</button>${button("Leren", "start-learn", "chapter-learn", actionScope(sc) + ` aria-label="${e(label)} leren"`, "play")}<button class="icon-button row-deadline" data-action="edit-deadline" data-id="${e(set.id)}" data-kind="chapters" data-key="${e(value)}" aria-label="Deadline voor ${e(label)}" title="${dl ? `Deadline: ${dl}` : "Deadline instellen"}">${icon("today")}</button><button class="icon-button chapter-archive" data-action="archive-chapter" data-id="${e(set.id)}" data-chapter="${e(value)}" aria-label="${e(label)} archiveren" title="Hoofdstuk archiveren">${icon("archive")}</button><button class="icon-button chapter-chevron" data-action="select-chapter" data-chapter="${e(value)}" aria-label="${e(label)} bekijken">${icon("chevron")}</button></article>`;
    })
    .join("")}</div>`
      : ""
  }
  ${
    archived.length
      ? `<details class="archived-section"${!activeRows.length ? " open" : ""}><summary>${icon("archive")}<span>Gearchiveerd</span><span class="archived-count">${archived.length}</span>${icon("down")}</summary><p class="small muted archived-note">Staat niet in Vandaag of je herhalingen. Alle kaarten en voortgang blijven bewaard.</p><div class="chapter-list archived-list">${archived
          .map((value) => {
            const sc = { ...scope, chapter: value },
              st = stats(state, sc),
              label = chapterLabel(set, value === "__none" ? "" : value);
            return `<article class="chapter-row archived-row"><div class="chapter-symbol">${icon("archive")}</div><button class="chapter-open" data-action="select-chapter" data-chapter="${e(value)}"><span class="chapter-title"><strong>${e(label)}</strong></span><span class="small muted">${countLabel(st.total, "kaart", "kaarten")}</span></button>${button("Herstellen", "unarchive-chapter", "soft chapter-restore", `data-id="${e(set.id)}" data-chapter="${e(value)}" aria-label="${e(label)} herstellen"`, "undo")}<button class="icon-button chapter-chevron" data-action="select-chapter" data-chapter="${e(value)}" aria-label="${e(label)} bekijken">${icon("chevron")}</button></article>`;
          })
          .join("")}</div></details>`
      : ""
  }
  </section>`;
}

export function groupStrip(state, scope, ratings = null) {
  // One segment per term, colored by status: light gray without a rating,
  // then the last FSRS rating (with "Deels" in mid-gray between Hard and Good).
  const cards = scopeCards(state, scope);
  if (!cards.length) return "";
  const last = ratings ?? lastRatingsByCard(state);
  const counts = { 0: 0, 1: 0, 2: 0, p: 0, 3: 0, 4: 0 };
  for (const c of cards) {
    const l = last.get(c.id);
    if (!l || l.rating < 1 || l.rating > 4) counts[0]++;
    else if (l.rating === 2 && l.partial) counts.p++;
    else counts[l.rating]++;
  }
  const order = [
    ["1", "g1", `${counts[1]} opnieuw`],
    ["2", "g2", `${counts[2]} moeilijk`],
    ["p", "gp", `${counts.p} deels`],
    ["3", "g3", `${counts[3]} goed`],
    ["4", "g4", `${counts[4]} makkelijk`],
    ["0", "g0", `${counts[0]} zonder oordeel`],
  ];
  const aria = order.map(([, , w]) => w).join(", ");
  return `<span class="groups"><span class="groups-track" role="img" aria-label="${aria}">${order.map(([k, cls, w]) => (counts[k] ? `<span class="${cls}" style="width:${(counts[k] / cards.length) * 100}%" title="${w}"></span>` : "")).join("")}</span></span>`;
}
export function folderTile(state, folder) {
  const ids = folderDescendants(state, folder.id),
    sets = state.sets.filter((s) => ids.has(s.folderId));
  const p = progressFor(state, { type: "folder", id: folder.id });
  return `<a class="subject-tile" href="#/folder/${encodeURIComponent(folder.id)}"><span class="subject-symbol">${icon("folder")}</span><div><strong>${e(folder.name)}</strong><p>${sets.length} ${sets.length === 1 ? "set" : "sets"} · ${countLabel(p.total, "kaart", "kaarten")}</p></div>${icon("chevron")}</a>`;
}
