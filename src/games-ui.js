// Calm, mobile- and E-ink-friendly UI for Helder's Spelen mode.
import { escapeHTML as e, countLabel } from "./utils.js?v=3.1.75";
import { icon } from "./icons.js?v=3.1.75";
import { markdown } from "./markdown.js?v=3.1.75";
import { button, routeURL } from "./app-helpers.js?v=3.1.75";
import { chapterLabel, facet, levelLabel } from "./curriculum.js?v=3.1.75";
import { availableGames } from "./games.js?v=3.1.75";

function scopeHeader(state, set, gameScope, notesCount) {
  const activeNotes = state.notes.filter(
    (n) =>
      n.setId === set.id &&
      set.curriculum?.archived?.[facet(n, "hoofdstuk") || "__none"] !== true,
  );
  const chapters = [
    ...new Set(activeNotes.map((n) => facet(n, "hoofdstuk") || "__none")),
  ].sort((a, b) => a.localeCompare(b, "nl", { numeric: true }));
  const levels = [
    ...new Set(activeNotes.map((n) => facet(n, "niveau")).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b, "nl", { numeric: true }));

  const modeBtn = (mode, label) =>
    `<button type="button" class="game-chip ${gameScope.mode === mode ? "active" : ""}" data-action="game-scope-mode" data-mode="${mode}" aria-pressed="${gameScope.mode === mode}">${label}</button>`;

  return `<div class="game-scope">
    <div class="game-scope-row">
      ${modeBtn("all", "Hele set")}
      ${chapters.length >= 2 ? modeBtn("chapters", "Hoofdstukken") : ""}
      ${modeBtn("weak", "Zwakke kaarten")}
      ${levels.length >= 2 ? `<select id="game-level-filter" aria-label="Niveau"><option value="">Alle niveaus</option>${levels.map((v) => `<option value="${e(v)}" ${gameScope.level === v ? "selected" : ""}>${e(levelLabel(set, v))}</option>`).join("")}</select>` : ""}
    </div>
    ${
      gameScope.mode === "chapters" && chapters.length >= 2
        ? `<div class="game-chapter-chips">${chapters
            .map((ch) => {
              const on = gameScope.chapters.includes(ch);
              const label =
                ch === "__none" ? "Zonder hoofdstuk" : chapterLabel(set, ch);
              return `<button type="button" class="game-chip small ${on ? "active" : ""}" data-action="game-toggle-chapter" data-chapter="${e(ch)}" aria-pressed="${on}">${e(label)}</button>`;
            })
            .join("")}</div>`
        : ""
    }
    <p class="small muted">${countLabel(notesCount, "kaart", "kaarten")} in deze ronde · spellen wijzigen je FSRS-planning nooit.</p>
  </div>`;
}

export function playLobbyView(state, set, notes, gameScope) {
  const games = availableGames(state, set, notes);
  return `<div class="page game-page">
    <header class="page-head">
      <div>
        <div class="breadcrumb"><a href="#/library">Bibliotheek</a><span>/</span><a href="${routeURL("set", set.id)}">${e(set.title)}</a></div>
        <h1>Spelen</h1>
        <p>Oefen chronologie, stromingen en dwarsverbanden over hoofdstukken heen.</p>
      </div>
      <div class="head-actions"><a class="btn" href="${routeURL("set", set.id)}">${icon("back")} Terug naar set</a></div>
    </header>
    ${scopeHeader(state, set, gameScope, notes.length)}
    <div class="game-grid">
      ${games
        .map((g) => {
          const extraControls =
            g.enabled && g.id === "match" && g.hasThinkerMode
              ? `<div class="game-card-opts">
                  <button type="button" class="btn soft" data-action="game-start" data-game="match" data-mode="def">Definitie</button>
                  <button type="button" class="btn soft" data-action="game-start" data-game="match" data-mode="thinker">Denker</button>
                </div>`
              : g.enabled && g.id === "sort"
                ? `<div class="game-card-opts">
                    <select class="game-inline-select" id="game-sort-axis" aria-label="Sorteer op">${g.axes.map((a) => `<option value="${e(a.axis)}">${e(a.label)}</option>`).join("")}</select>
                    <button type="button" class="btn soft" data-action="game-start" data-game="sort" data-board="quick">Snel</button>
                    <button type="button" class="btn soft" data-action="game-start" data-game="sort" data-board="board">Bord</button>
                  </div>`
                : g.enabled && g.id === "intruder"
                  ? `<div class="game-card-opts">
                      <select class="game-inline-select" id="game-intruder-axis" aria-label="As">${g.axes.map((a) => `<option value="${e(a.axis)}">${e(a.label)}</option>`).join("")}</select>
                      <button type="button" class="btn soft" data-action="game-start" data-game="intruder">Start</button>
                    </div>`
                  : g.enabled && g.id === "detective"
                    ? `<div class="game-card-opts">
                        <button type="button" class="btn soft" data-action="game-start" data-game="detective" data-mode="mix">Mix</button>
                        ${g.hasQuotes ? `<button type="button" class="btn soft" data-action="game-start" data-game="detective" data-mode="quotes">Uitspraken</button>` : ""}
                        ${g.hasTerms ? `<button type="button" class="btn soft" data-action="game-start" data-game="detective" data-mode="terms">Termen</button>` : ""}
                      </div>`
                    : g.enabled && g.id === "line"
                      ? `<div class="game-card-opts">
                          <select class="game-inline-select" id="game-line-name" aria-label="Themalijn">${(() => {
                            const themeLines = g.lines.filter(
                              (l) => l.source === "lijn",
                            );
                            const termLines = g.lines.filter(
                              (l) => l.source !== "lijn",
                            );
                            const opt = (l) =>
                              `<option value="${e(l.id)}">${e(l.label)} (${l.count})</option>`;
                            return `${themeLines.length ? `<optgroup label="Themalijnen (denkers)">${themeLines.map(opt).join("")}</optgroup>` : ""}${termLines.length ? `<optgroup label="Termen per stroming/tijdvak">${termLines.map(opt).join("")}</optgroup>` : ""}`;
                          })()}</select>
                          <button type="button" class="btn soft" data-action="game-start" data-game="line">Start</button>
                        </div>`
                    : g.enabled
                      ? `<div class="game-card-opts">${button("Start", "game-start", "soft", `data-game="${g.id}"`, "play")}</div>`
                      : `<p class="small muted game-disabled-reason">${e(g.reason)}</p>`;
          return `<article class="game-card ${g.enabled ? "" : "is-disabled"}">
            <div class="game-card-head">
              <strong>${e(g.title)}</strong>
              <span class="pill">${e(g.duration)}</span>
            </div>
            <p class="small muted">${e(g.desc)}</p>
            ${extraControls}
          </article>`;
        })
        .join("")}
    </div>
  </div>`;
}

function roundFrame(set, title, progressPct, meta, body) {
  return `<div class="page game-page game-active">
    <header class="game-top">
      <button type="button" class="btn ghost" data-action="game-exit">${icon("back")} Spellen</button>
      <div class="game-top-title"><strong>${e(title)}</strong><span class="small muted">${e(meta)}</span></div>
      <a class="btn ghost" href="${routeURL("set", set.id)}">Stoppen</a>
    </header>
    <div class="game-progress" aria-hidden="true"><span style="width:${Math.max(0, Math.min(100, progressPct))}%"></span></div>
    <section class="game-stage">${body}</section>
  </div>`;
}

function finishView(set, g) {
  const total = g.total || 1;
  const pct = Math.round((g.correct / total) * 100);
  const msg =
    g.correct === total
      ? "Alles direct raak."
      : g.correct >= Math.ceil(total * 0.7)
        ? "Sterke ronde — de lastige begrippen blijven nu beter hangen."
        : "Goed geoefend — probeer nog een snelle ronde voor de laatste dwarsverbanden.";
  return roundFrame(
    set,
    g.title,
    100,
    "Ronde af",
    `<div class="game-finish">
      <div class="game-score">${g.correct} / ${total} <span>(${pct}%)</span></div>
      <h2>${e(msg)}</h2>
      <p class="small muted">Je FSRS-planning en due dates zijn niet gewijzigd. Deze oefening is wel bewaard in je activiteitenlog.</p>
      <div class="actions">
        ${g.wrongQuestions?.length ? button(`Fouten herhalen (${g.wrongQuestions.length})`, "game-retry-wrong", "primary", "", "refresh") : ""}
        ${button("Opnieuw spelen", "game-replay", g.wrongQuestions?.length ? "" : "primary", "", "refresh")}
        ${button("Ander spel", "game-exit", "", "", "play")}
        <a class="btn ghost" href="${routeURL("set", set.id)}">Terug naar set</a>
      </div>
    </div>`,
  );
}

function matchBody(g) {
  const byId = new Map(g.data.pairs.map((p) => [p.noteId, p]));
  const doneCount = g.matched.length;
  const feedback = g.feedback
    ? `<p class="game-feedback ${g.feedback.ok ? "is-ok" : "is-wrong"}" role="status">${e(g.feedback.text)}</p>`
    : "";
  return `${feedback}
  <p class="small muted game-hint">Kies een kaart links en het passende antwoord rechts (${doneCount}/${g.data.pairs.length} gekoppeld).</p>
  <div class="match-grid">
    <div class="match-col">
      ${g.data.leftOrder
        .map((id) => {
          const p = byId.get(id);
          const matched = g.matched.includes(id);
          const selected = g.selectedLeft === id;
          const wrong = g.wrongPair?.left === id;
          return `<button type="button" class="match-item ${matched ? "is-matched" : ""} ${selected ? "is-selected" : ""} ${wrong ? "is-wrong" : ""}" data-action="game-match-left" data-note="${e(id)}" ${matched ? "disabled" : ""}><strong>${e(p.left)}</strong></button>`;
        })
        .join("")}
    </div>
    <div class="match-col">
      ${g.data.rightOrder
        .map((id) => {
          const p = byId.get(id);
          const matched = g.matched.includes(id);
          const selected = g.selectedRight === id;
          const wrong = g.wrongPair?.right === id;
          return `<button type="button" class="match-item ${matched ? "is-matched" : ""} ${selected ? "is-selected" : ""} ${wrong ? "is-wrong" : ""}" data-action="game-match-right" data-note="${e(id)}" ${matched ? "disabled" : ""}><span>${e(p.right)}</span></button>`;
        })
        .join("")}
    </div>
  </div>`;
}

function sortBody(g) {
  const feedback = g.feedback
    ? `<div class="game-feedback ${g.feedback.ok ? "is-ok" : "is-wrong"}" role="status"><strong>${g.feedback.ok ? "Juist." : "Niet helemaal."}</strong> ${e(g.feedback.text)}</div>`
    : "";
  if (g.data.boardMode === "board") {
    const remaining = g.queue.filter((id) => !g.placed[id]);
    const current = g.selectedItem;
    const itemById = new Map(g.data.items.map((i) => [i.noteId, i]));
    return `${feedback}
    <p class="small muted game-hint">Kies een kaart en tik op de juiste bak (${g.data.items.length - remaining.length}/${g.data.items.length} geplaatst).</p>
    <div class="sort-board-pool">
      ${remaining
        .map((id) => {
          const item = itemById.get(id);
          return `<button type="button" class="game-chip ${current === id ? "active" : ""}" data-action="game-sort-select" data-note="${e(id)}">${e(item.front)}</button>`;
        })
        .join("")}
    </div>
    <div class="bucket-grid">
      ${g.data.buckets
        .map((b) => {
          const inside = g.data.items.filter(
            (i) => g.placed[i.noteId] === b.value,
          );
          return `<button type="button" class="bucket-card" data-action="game-sort-drop" data-bucket="${e(b.value)}" ${!current ? "disabled" : ""}>
            <strong>${e(b.label)}</strong>
            <span class="small muted">${inside.length} geplaatst</span>
            ${inside.length ? `<div class="bucket-items">${inside.map((i) => `<span class="pill">${e(i.front)}</span>`).join("")}</div>` : ""}
          </button>`;
        })
        .join("")}
    </div>`;
  }
  const currentId = g.queue[g.index];
  const item = g.data.items.find((i) => i.noteId === currentId);
  return `${feedback}
  <div class="game-prompt-card">
    <span class="small muted">Plaats in de juiste bak</span>
    <h2>${e(item.front)}</h2>
  </div>
  <div class="bucket-grid">
    ${g.data.buckets
      .map(
        (b, idx) =>
          `<button type="button" class="bucket-btn" data-action="game-sort-pick" data-bucket="${e(b.value)}"><kbd>${idx + 1}</kbd><span>${e(b.label)}</span></button>`,
      )
      .join("")}
  </div>`;
}

function timelineBody(g, items = g.data.items, orderIds = g.orderIds) {
  const byId = new Map(items.map((i) => [i.noteId, i]));
  const placedSet = new Set(orderIds);
  const unplaced = items.filter((i) => !placedSet.has(i.noteId));
  const wrongSet = new Set(g.wrongIds ?? []);
  const allPlaced = orderIds.length === items.length;
  const feedback = g.feedback
    ? `<div class="game-feedback ${g.feedback.ok ? "is-ok" : "is-wrong"}" role="status"><strong>${g.feedback.ok ? "Volgorde klopt." : "Nog even schuiven."}</strong> ${e(g.feedback.text)}</div>`
    : "";
  return `${feedback}
  <p class="small muted game-hint">${
    g.checked
      ? "Controleer de volgorde en eeuwaanduidingen."
      : allPlaced
        ? "Alles staat op de as — tik op een rij om terug te zetten, of controleer."
        : `Tik de kaarten hieronder aan van <strong>oud → nieuw</strong> (${orderIds.length}/${items.length} geplaatst).`
  }</p>
  <ol class="timeline-list">
    ${orderIds
      .map((id, idx) => {
        const item = byId.get(id);
        const wrong = wrongSet.has(id);
        return `<li class="timeline-row ${wrong ? "is-wrong" : ""}">
          <button type="button" class="timeline-pick" data-action="game-tl-remove" data-note="${e(id)}" ${g.checked ? "disabled" : ""} title="Terugzetten naar de lijst">
            <span class="timeline-num">${idx + 1}</span>
            <div>
              <strong>${e(item.label)}</strong>
              ${item.thinker && item.thinker !== item.label ? `<span class="small muted"> · ${e(item.thinker)}</span>` : ""}
              ${g.checked && item.centuryLabel ? `<span class="pill timeline-century">${e(item.centuryLabel)}</span>` : ""}
            </div>
          </button>
          ${
            g.checked
              ? ""
              : `<div class="timeline-arrows">
                  <button type="button" class="icon-button" data-action="game-tl-move" data-index="${idx}" data-dir="-1" aria-label="Omhoog" ${idx === 0 ? "disabled" : ""}>${icon("down", "flip-up")}</button>
                  <button type="button" class="icon-button" data-action="game-tl-move" data-index="${idx}" data-dir="1" aria-label="Omlaag" ${idx === orderIds.length - 1 ? "disabled" : ""}>${icon("down")}</button>
                </div>`
          }
        </li>`;
      })
      .join("")}
  </ol>
  ${
    !g.checked && unplaced.length
      ? `<div class="timeline-pool" aria-label="Nog te plaatsen">
          ${unplaced
            .map(
              (item) =>
                `<button type="button" class="timeline-pool-btn" data-action="game-tl-place" data-note="${e(item.noteId)}"><strong>${e(item.label)}</strong>${item.thinker && item.thinker !== item.label ? `<span class="small muted"> · ${e(item.thinker)}</span>` : ""}</button>`,
            )
            .join("")}
        </div>`
      : ""
  }
  <div class="actions game-actions">
    ${
      g.checked
        ? g.nextStep
          ? button(g.nextStepLabel || "Volgende stap", "game-line-next", "primary", "", "arrow")
          : button("Afronden", "game-finish", "primary", "", "check")
        : `${orderIds.length ? button("Opnieuw", "game-tl-reset", "ghost", "", "refresh") : ""}${button("Controleer volgorde", "game-tl-check", "primary", allPlaced ? "" : "disabled", "check")}`
    }
  </div>`;
}

function intruderQuestionBody(g, q) {
  const answered = g.answered != null;
  const feedback = answered
    ? `<div class="game-feedback ${g.answered === q.intruderId ? "is-ok" : "is-wrong"}" role="status"><strong>${g.answered === q.intruderId ? "Goed gezien." : "Niet de indringer."}</strong> De andere 3 horen bij <strong>${e(q.majLabel)}</strong>; <strong>${e(q.intruderFront)}</strong> hoort bij <strong>${e(q.intruderLabel)}</strong>.</div>`
    : `<p class="small muted game-hint">Kies de ene kaart die niet bij de andere 3 hoort.</p>`;
  return `${feedback}
  <div class="choice-grid">
    ${q.options
      .map((opt, idx) => {
        const isPicked = g.answered === opt.noteId;
        const isRight = answered && opt.noteId === q.intruderId;
        const isWrong = answered && isPicked && opt.noteId !== q.intruderId;
        return `<button type="button" class="choice-card ${isRight ? "is-ok" : ""} ${isWrong ? "is-wrong" : ""}" data-action="game-intruder-pick" data-note="${e(opt.noteId)}" ${answered ? "disabled" : ""}>
          <kbd>${idx + 1}</kbd>
          <div>
            <strong>${e(opt.front)}</strong>
            ${answered ? `<span class="small muted">${e(opt.groupLabel)}${opt.thinker ? ` · ${e(opt.thinker)}` : ""}</span>` : ""}
          </div>
        </button>`;
      })
      .join("")}
  </div>
  ${answered ? `<div class="actions game-actions">${button(g.index + 1 < g.data.questions.length ? "Volgende vraag" : "Ronde afronden", "game-next", "primary", "", "arrow")}</div>` : ""}`;
}
function intruderBody(g) {
  return intruderQuestionBody(g, g.data.questions[g.index]);
}

function detectiveQuestionBody(g, q) {
  const answered = g.answered != null;
  const ok = g.answered === q.answer;
  const feedback = answered
    ? `<div class="game-feedback ${ok ? "is-ok" : "is-wrong"}" role="status"><strong>${ok ? "Juist." : `Antwoord: ${e(q.answer)}.`}</strong> ${q.centuryLabel ? `(${e(q.centuryLabel)}) ` : ""}${e(q.back)}</div>`
    : "";
  return `${feedback}
  <div class="game-prompt-card">
    <span class="small muted">${q.isQuote ? "Wie zou dit zeggen?" : "Bij welke denker hoort dit begrip?"}</span>
    <h2>${e(q.front)}</h2>
  </div>
  <div class="choice-grid">
    ${q.choices
      .map((choice, idx) => {
        const isPicked = g.answered === choice;
        const isRight = answered && choice === q.answer;
        const isWrong = answered && isPicked && choice !== q.answer;
        return `<button type="button" class="choice-card ${isRight ? "is-ok" : ""} ${isWrong ? "is-wrong" : ""}" data-action="game-detective-pick" data-choice="${e(choice)}" ${answered ? "disabled" : ""}>
          <kbd>${idx + 1}</kbd>
          <strong>${e(choice)}</strong>
        </button>`;
      })
      .join("")}
  </div>
  ${answered ? `<div class="actions game-actions">${button(g.index + 1 < g.data.questions.length ? "Volgende vraag" : "Ronde afronden", "game-next", "primary", "", "arrow")}</div>` : ""}`;
}
function detectiveBody(g) {
  return detectiveQuestionBody(g, g.data.questions[g.index]);
}

function duelQuestionBody(g, q) {
  const answered = g.answered != null;
  const ok = g.answered === q.answerId;
  const feedback = answered
    ? `<div class="game-feedback ${ok ? "is-ok" : "is-wrong"}" role="status"><strong>${ok ? "Juist." : `Het juiste antwoord is ${e(q.answerFront)}.`}</strong> ${e(q.answerFront)}: ${e(q.answerBack)} <em>Verschil met ${e(q.rivalFront)}:</em> ${e(q.rivalBack)}</div>`
    : "";
  return `${feedback}
  <div class="game-prompt-card">
    <span class="small muted">A of B — welk begrip past hierbij?</span>
    <p class="tf-statement">${e(q.prompt)}</p>
  </div>
  <div class="choice-grid">
    ${q.options
      .map((opt, idx) => {
        const isPicked = g.answered === opt.noteId;
        const isRight = answered && opt.noteId === q.answerId;
        const isWrong = answered && isPicked && opt.noteId !== q.answerId;
        return `<button type="button" class="choice-card ${isRight ? "is-ok" : ""} ${isWrong ? "is-wrong" : ""}" data-action="game-duel-pick" data-note="${e(opt.noteId)}" ${answered ? "disabled" : ""}>
          <kbd>${idx + 1}</kbd>
          <strong>${e(opt.front)}</strong>
        </button>`;
      })
      .join("")}
  </div>
  ${answered ? `<div class="actions game-actions">${button(g.index + 1 < g.data.questions.length ? "Volgende vraag" : "Ronde afronden", "game-next", "primary", "", "arrow")}</div>` : ""}`;
}

function trueFalseQuestionBody(g, q) {
  const answered = g.answered != null;
  const ok = g.answered === q.isTrue;
  const feedback = answered
    ? `<div class="game-feedback ${ok ? "is-ok" : "is-wrong"}" role="status"><strong>${ok ? "Goed." : "Niet helemaal."}</strong> ${e(q.explanation)}</div>`
    : "";
  return `${feedback}
  <div class="game-prompt-card">
    <span class="small muted">${q.statementKind === "thinker" ? "Klopt deze denker?" : "Klopt deze definitie?"}</span>
    <h2>${e(q.front)}</h2>
    <p class="tf-statement">${q.statementKind === "thinker" ? `Hoort bij <strong>${e(q.shown)}</strong>` : e(q.shown)}</p>
  </div>
  <div class="choice-grid">
    <button type="button" class="choice-card ${answered && q.isTrue ? "is-ok" : ""} ${answered && g.answered === true && !q.isTrue ? "is-wrong" : ""}" data-action="game-tf-pick" data-value="true" ${answered ? "disabled" : ""}><kbd>1</kbd><strong>Waar</strong></button>
    <button type="button" class="choice-card ${answered && !q.isTrue ? "is-ok" : ""} ${answered && g.answered === false && q.isTrue ? "is-wrong" : ""}" data-action="game-tf-pick" data-value="false" ${answered ? "disabled" : ""}><kbd>2</kbd><strong>Niet waar</strong></button>
  </div>
  ${answered ? `<div class="actions game-actions">${button(g.index + 1 < g.data.questions.length ? "Volgende vraag" : "Ronde afronden", "game-next", "primary", "", "arrow")}</div>` : ""}`;
}

function typeQuestionBody(g, q) {
  const answered = g.answered != null;
  const ok = Boolean(g.typeOk);
  const feedback = answered
    ? `<div class="game-feedback ${ok ? "is-ok" : "is-wrong"}" role="status"><strong>${ok ? "Juist." : `Antwoord: ${e(q.answer)}.`}</strong> ${q.thinker ? `(${e(q.thinker)}) ` : ""}${e(q.back)}</div>`
    : "";
  return `${feedback}
  <div class="game-prompt-card">
    <span class="small muted">${q.chapter ? `Hoofdstuk ${e(q.chapter)} · ` : ""}Typ het passende begrip</span>
    <p class="tf-statement">${e(q.prompt)}</p>
    ${g.hintShown && !answered ? `<p class="small muted">${e(q.hint)}</p>` : ""}
  </div>
  ${
    answered
      ? `<div class="actions game-actions">${button(g.index + 1 < g.data.questions.length ? "Volgende vraag" : "Ronde afronden", "game-next", "primary", "", "arrow")}</div>`
      : `<form id="game-type-form" class="type-form">
          <input type="text" id="game-type-input" class="type-input" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="Typ je antwoord…" value="${e(g.draftInput ?? "")}">
          <div class="actions game-actions">
            ${g.hintShown ? "" : button("Hint", "game-type-hint", "ghost", "", "bulb")}
            ${button("Weet ik niet", "game-type-skip", "ghost", "", "arrow")}
            <button type="submit" class="btn primary">${icon("check")} Controleer</button>
          </div>
        </form>`
  }`;
}

function examBody(g) {
  const q = g.data.questions[g.index];
  const label = {
    duel: "Verwar-duel",
    truefalse: "Waar / Niet waar",
    detective: "Wie zou dit zeggen?",
    intruder: "De Indringer",
    type: "Typen",
  }[q.kind] ?? "Vraag";
  const inner =
    q.kind === "duel"
      ? duelQuestionBody(g, q)
      : q.kind === "truefalse"
        ? trueFalseQuestionBody(g, q)
        : q.kind === "detective"
          ? detectiveQuestionBody(g, q)
          : q.kind === "intruder"
            ? intruderQuestionBody(g, q)
            : typeQuestionBody(g, q);
  return `<div class="exam-kind"><span class="pill">${e(label)}</span></div>${inner}`;
}

function lineBody(g) {
  if (g.phase === "order") {
    g.nextStep = true;
    g.nextStepLabel = "Koppel verschuivingen";
    return `<p class="small muted game-hint">Themalijn: <strong>${e(g.data.lineName)}</strong> — stap 1: zet de scharnierdenkers van oud naar nieuw.</p>` + timelineBody(g, g.data.items, g.orderIds);
  }
  const byId = new Map(g.data.orderedItems.map((i) => [i.noteId, i]));
  const doneCount = g.matched.length;
  const feedback = g.feedback
    ? `<p class="game-feedback ${g.feedback.ok ? "is-ok" : "is-wrong"}" role="status">${e(g.feedback.text)}</p>`
    : "";
  return `${feedback}
  <p class="small muted game-hint">Themalijn: <strong>${e(g.data.lineName)}</strong> — stap 2: koppel elke scharnier aan zijn kernverschuiving (${doneCount}/${g.data.orderedItems.length}).</p>
  <div class="match-grid">
    <div class="match-col">
      ${g.data.orderedItems
        .map(
          (item) => `<button type="button" class="match-item ${g.matched.includes(item.noteId) ? "is-matched" : ""} ${g.selectedLeft === item.noteId ? "is-selected" : ""}" data-action="game-match-left" data-note="${e(item.noteId)}" ${g.matched.includes(item.noteId) ? "disabled" : ""}><strong>${e(item.label)}</strong>${item.centuryLabel ? `<span class="small muted">${e(item.centuryLabel)}</span>` : ""}</button>`,
        )
        .join("")}
    </div>
    <div class="match-col">
      ${g.rightOrder
        .map((id) => {
          const item = byId.get(id);
          return `<button type="button" class="match-item ${g.matched.includes(id) ? "is-matched" : ""} ${g.selectedRight === id ? "is-selected" : ""}" data-action="game-match-right" data-note="${e(id)}" ${g.matched.includes(id) ? "disabled" : ""}><span>${e(item.back)}</span></button>`;
        })
        .join("")}
    </div>
  </div>`;
}

function sprintBody(g, isEink) {
  const item = g.data.items[g.index];
  const timer =
    !isEink && !g.revealed
      ? `<div class="sprint-timer" aria-hidden="true"><span style="width:${Math.max(0, Math.min(100, (g.remaining / 25) * 100))}%"></span></div>`
      : "";
  return `${timer}
  <div class="game-prompt-card sprint-card">
    <span class="small muted">${item.chapter ? `Hoofdstuk ${e(item.chapter)} · ` : ""}Formuleer wie + 1 kernidee</span>
    <h2>${e(item.front)}</h2>
    ${
      g.revealed
        ? `<div class="sprint-answer">${item.thinker || item.centuryLabel ? `<p class="small muted">${e([item.thinker, item.centuryLabel].filter(Boolean).join(" · "))}</p>` : ""}<div class="answer-text">${markdown(item.back)}</div></div>`
        : ""
    }
  </div>
  <div class="actions game-actions">
    ${
      g.revealed
        ? `${button("Nog eens", "game-sprint-rate", "", 'data-ok="0"', "refresh")}${button("Raak", "game-sprint-rate", "primary", 'data-ok="1"', "check")}`
        : button("Toon kern", "game-sprint-reveal", "primary", "", "arrow")
    }
  </div>`;
}

export function playRoundView(state, set, g) {
  if (g.finished) return finishView(set, g);
  const isEink = state?.settings?.theme === "eink";
  let pct = 0;
  let meta = "";
  let body = "";
  if (g.type === "match") {
    pct = (g.matched.length / g.data.pairs.length) * 100;
    meta = `${g.matched.length}/${g.data.pairs.length} paren`;
    body = matchBody(g);
  } else if (g.type === "sort") {
    const done =
      g.data.boardMode === "board" ? Object.keys(g.placed).length : g.index;
    pct = (done / g.queue.length) * 100;
    meta = `${done}/${g.queue.length} kaarten`;
    body = sortBody(g);
  } else if (g.type === "timeline") {
    pct =
      g.checked
        ? 100
        : Math.round((g.orderIds.length / Math.max(1, g.data.items.length)) * 80);
    meta = `${g.orderIds.length}/${g.data.items.length} op de as`;
    body = timelineBody(g);
  } else if (g.type === "intruder") {
    pct = (g.index / g.data.questions.length) * 100;
    meta = `Vraag ${g.index + 1}/${g.data.questions.length}`;
    body = intruderBody(g);
  } else if (g.type === "detective") {
    pct = (g.index / g.data.questions.length) * 100;
    meta = `Vraag ${g.index + 1}/${g.data.questions.length}`;
    body = detectiveBody(g);
  } else if (g.type === "line") {
    pct =
      g.phase === "order"
        ? g.checked
          ? 50
          : 20
        : 50 + (g.matched.length / g.data.orderedItems.length) * 50;
    meta = g.phase === "order" ? "Stap 1/2" : "Stap 2/2";
    body = lineBody(g);
  } else if (g.type === "sprint") {
    pct = (g.index / g.data.items.length) * 100;
    meta = `${g.index + 1}/${g.data.items.length}`;
    body = sprintBody(g, isEink);
  } else if (g.type === "duel") {
    pct = (g.index / g.data.questions.length) * 100;
    meta = `Vraag ${g.index + 1}/${g.data.questions.length}`;
    body = duelQuestionBody(g, g.data.questions[g.index]);
  } else if (g.type === "truefalse") {
    pct = (g.index / g.data.questions.length) * 100;
    meta = `Vraag ${g.index + 1}/${g.data.questions.length}`;
    body = trueFalseQuestionBody(g, g.data.questions[g.index]);
  } else if (g.type === "type") {
    pct = (g.index / g.data.questions.length) * 100;
    meta = `Vraag ${g.index + 1}/${g.data.questions.length}`;
    body = typeQuestionBody(g, g.data.questions[g.index]);
  } else if (g.type === "exam") {
    pct = (g.index / g.data.questions.length) * 100;
    meta = `Vraag ${g.index + 1}/${g.data.questions.length}`;
    body = examBody(g);
  }
  return roundFrame(set, g.title, pct, meta, body);
}
