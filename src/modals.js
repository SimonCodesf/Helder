// Note editor field rendering and reading helpers extracted from app.js.
import { escapeHTML as e } from "./utils.js?v=3.1.76";
import { icon } from "./icons.js?v=3.1.76";
import { splitTags } from "./parser.js?v=3.1.76";
import { explorationTerm } from "./learning.js?v=3.1.76";
import { facet } from "./curriculum.js?v=3.1.76";

export function noteFields(note = {}) {
  const kind = note.kind || "basic",
    c = note.learning?.choice,
    a = note.learning?.application;
  return `<div class="field"><label for="note-kind">Kaarttype</label><select id="note-kind"><option value="basic" ${kind === "basic" ? "selected" : ""}>Vraag & antwoord</option><option value="reverse" ${kind === "reverse" ? "selected" : ""}>Omgekeerd — beide richtingen</option><option value="cloze" ${kind === "cloze" ? "selected" : ""}>Invul — {{c1::antwoord}}</option></select></div><div class="field"><label for="note-front">Vraag / term / invultekst</label><textarea id="note-front" placeholder="Eén vraag, één helder idee" required>${e(note.front ?? "")}</textarea></div><div class="field"><label for="note-back">Modelantwoord <span class="muted">(bij invul: extra uitleg)</span></label><textarea id="note-back" placeholder="De kern, eventueel met een voorbeeld">${e(note.back ?? "")}</textarea><span class="help">Markdown: **vet**, *cursief*, - lijstjes. Geen HTML-uitvoering.</span></div><div class="form-row"><div class="field"><label for="note-level">Niveau <span class="muted">(optioneel)</span></label><input id="note-level" placeholder="1, 2 of 3" value="${e(facet(note.tags ? note : { tags: [] }, "niveau"))}"></div><div class="field"><label for="note-chapter">Hoofdstuk <span class="muted">(optioneel)</span></label><input id="note-chapter" placeholder="Bijv. H1" value="${e(facet(note.tags ? note : { tags: [] }, "hoofdstuk"))}"></div></div><div class="field"><label for="note-tags">Overige tags</label><input id="note-tags" placeholder="kennisleer, begrippen" value="${e((note.tags ?? []).filter((t) => !t.startsWith("niveau::") && !t.startsWith("hoofdstuk::")).join(", "))}"></div><details class="editor-extras" ${note.hint || note.explain || note.source ? "open" : ""}><summary>${icon("settings")}<span>Hint, begripscheck & bron</span>${icon("down")}</summary><div class="field"><label for="note-hint">Hint</label><input id="note-hint" value="${e(note.hint ?? "")}"></div><div class="field"><label for="note-explain">Begripscheck</label><input id="note-explain" value="${e(note.explain ?? "")}" placeholder="Leg het verschil uit met een verwant begrip."></div><div class="field"><label for="note-source">Bron-URL</label><input type="url" id="note-source" value="${e(note.source ?? "")}" placeholder="https://…"></div></details>
  <div class="field"><label for="warm-term">Term voor omgekeerd verkennen <span class="muted">(optioneel)</span></label><input type="text" id="warm-term" maxlength="200" value="${e(note.learning?.term ?? "")}" placeholder="${e(explorationTerm(note.front ? note : { front: "", back: "" }) ?? "Bijv. Premisse")}"><span class="help">Bij korte begripsnamen automatisch: definitie → term. Bij een gewone vraag alleen als je hier een term invult.</span></div><details class="editor-extras" ${c ? "open" : ""}><summary>${icon("target")}<span>Herkenningsvraag</span>${icon("down")}</summary><p class="small muted">Steun bij nieuwe stof. Schrijf zelf plausibele, duidelijk onjuiste afleiders.</p><div class="field"><label for="choice-prompt">Vraag</label><input id="choice-prompt" value="${e(c?.prompt ?? "")}"></div><div class="field"><label for="choice-correct">Juiste optie</label><input id="choice-correct" value="${e(c?.options[c.correct] ?? "")}"></div><div class="field"><label for="choice-wrong">Afleiders</label><textarea id="choice-wrong" placeholder="Minstens twee afleiders, elk op één regel">${e(c?.options.filter((_, i) => i !== c.correct).join("\n") ?? "")}</textarea></div><div class="field"><label for="choice-feedback">Waarom is dit juist?</label><input id="choice-feedback" value="${e(c?.feedback ?? "")}"></div></details>
  <details class="editor-extras" ${a ? "open" : ""}><summary>${icon("bulb")}<span>Toepassingsvraag</span>${icon("down")}</summary><p class="small muted">Een scenario, voorbeeld of vergelijking. Geen automatische beoordeling van vrije tekst.</p><div class="field"><label for="apply-prompt">Vraag / scenario</label><input id="apply-prompt" value="${e(a?.prompt ?? "")}"></div><div class="field"><label for="apply-answer">Voorbeeldredenering</label><textarea id="apply-answer">${e(a?.answer ?? "")}</textarea></div><div class="field"><label for="apply-rubric">Kernpunten voor zelfcontrole</label><textarea id="apply-rubric" placeholder="Eén kernpunt per regel">${e(a?.rubric?.join("\n") ?? "")}</textarea></div></details>`;
}

export function readNoteFields($ = (sel) => document.querySelector(sel)) {
  const level = $("#note-level").value.trim(),
    chapter = $("#note-chapter").value.trim(),
    tags = splitTags($("#note-tags").value),
    learning = {};
  const warmTerm = $("#warm-term").value.trim();
  if (warmTerm) learning.term = warmTerm;
  if (level) tags.push("niveau::" + level);
  if (chapter) tags.push("hoofdstuk::" + chapter);
  const cp = $("#choice-prompt").value.trim(),
    correct = $("#choice-correct").value.trim(),
    wrong = $("#choice-wrong")
      .value.split("\n")
      .map((v) => v.trim())
      .filter(Boolean),
    feedback = $("#choice-feedback").value.trim();
  if (cp || correct || wrong.length || feedback)
    learning.choice = {
      prompt: cp,
      options: [correct, ...wrong],
      correct: 0,
      feedback,
    };
  const ap = $("#apply-prompt").value.trim(),
    answer = $("#apply-answer").value.trim(),
    rubric = $("#apply-rubric")
      .value.split("\n")
      .map((v) => v.trim())
      .filter(Boolean);
  if (ap || answer || rubric.length)
    learning.application = { prompt: ap, answer, rubric };
  return {
    kind: $("#note-kind").value,
    front: $("#note-front").value,
    back: $("#note-back").value,
    tags,
    hint: $("#note-hint").value,
    explain: $("#note-explain").value,
    source: $("#note-source").value,
    ...(Object.keys(learning).length ? { learning } : {}),
  };
}
