// Pure UI and routing helpers shared across app.js, views.js, and modals.js.
import { escapeHTML as e } from "./utils.js?v=3.1.66";
import { icon } from "./icons.js?v=3.1.66";
import { folderDescendants, folderPath } from "./model.js?v=3.1.66";

export const routeURL = (type, id = "") =>
  `#/${type}${id ? "/" + encodeURIComponent(id) : ""}`;

export function route(hash = location.hash) {
  try {
    const parts = hash.replace(/^#\/?/, "").split("/");
    return {
      type: parts[0] || "today",
      id: decodeURIComponent(parts[1] || ""),
    };
  } catch {
    return { type: "today", id: "" };
  }
}

export function routeScope(r = route()) {
  return ["set", "folder", "tag", "difficult"].includes(r.type)
    ? { type: r.type, id: r.id }
    : { type: "all" };
}

export function scopeTitle(state, scope) {
  if (scope.type === "set")
    return state.sets.find((s) => s.id === scope.id)?.title ?? "Set";
  if (scope.type === "folder")
    return state.folders.find((f) => f.id === scope.id)?.name ?? "Map";
  if (scope.type === "tag") return scope.id;
  if (scope.type === "difficult") return "Moeilijke kaarten";
  return "Je hele bibliotheek";
}

export function button(label, action, kind = "", extra = "", ico = "") {
  return `<button type="button" class="btn ${kind}" data-action="${action}" ${extra}>${ico ? icon(ico) : ""}${label}</button>`;
}

export function actionScope(scope) {
  return `data-scope="${e(scope.type)}" data-id="${e(scope.id ?? "")}"${scope.level ? ` data-level="${e(scope.level)}"` : ""}${scope.chapter ? ` data-chapter="${e(scope.chapter)}"` : ""}${scope.tag ? ` data-tag="${e(scope.tag)}"` : ""}${scope.query ? ` data-query="${e(scope.query)}"` : ""}`;
}

export function getActionScope(el) {
  return {
    type: el.dataset.scope || "all",
    id: el.dataset.id || "",
    level: el.dataset.level || "",
    chapter: el.dataset.chapter || "",
    tag: el.dataset.tag || "",
    query: el.dataset.query || "",
  };
}

export function emptyHTML(title, text, label = "", action = "") {
  return `<div class="empty-state"><div class="empty-icon">${icon("stack")}</div><h2>${e(title)}</h2><p>${e(text)}</p>${action ? button(e(label), action, "primary") : ""}</div>`;
}

export function folderOptions(state, selected = null, exclude = null) {
  const blocked = exclude ? folderDescendants(state, exclude) : new Set();
  return (
    `<option value="" ${!selected ? "selected" : ""}>Zonder map</option>` +
    state.folders
      .filter((f) => !blocked.has(f.id))
      .sort((a, b) =>
        folderPath(state, a.id).localeCompare(folderPath(state, b.id), "nl"),
      )
      .map(
        (f) =>
          `<option value="${e(f.id)}" ${f.id === selected ? "selected" : ""}>${e(folderPath(state, f.id).replaceAll("::", " / "))}</option>`,
      )
      .join("")
  );
}

export function tagOptions(notes, selectedTag = "") {
  return (
    `<option value="">Alle tags</option>` +
    [
      ...new Set(
        notes
          .flatMap((n) => n.tags)
          .filter(
            (t) => !t.startsWith("niveau::") && !t.startsWith("hoofdstuk::"),
          ),
      ),
    ]
      .sort((a, b) => a.localeCompare(b, "nl", { numeric: true }))
      .map(
        (t) =>
          `<option value="${e(t)}" ${selectedTag === t ? "selected" : ""}>${e(t)}</option>`,
      )
      .join("")
  );
}
