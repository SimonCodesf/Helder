// Pure game generators and validators for Helder's Spelen mode.
// Games never mutate FSRS schedules or guess answers from vague prose:
// distractors and groupings come strictly from explicit tags/fields.
import { normalize, shuffle, stripImages } from "./utils.js?v=3.1.76";
import { facet, facets, chapterLabel } from "./curriculum.js?v=3.1.76";
import { retrievability, State } from "./scheduler.js?v=3.1.76";

export function parseCentury(raw) {
  const s = String(raw ?? "").trim();
  const m = /^(-?\d{1,2})(?:\.\.(-?\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const start = Number(m[1]);
  const end = m[2] != null ? Number(m[2]) : start;
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start === 0 ||
    end === 0 ||
    start > end
  )
    return null;
  return { start, end, mid: (start + end) / 2 };
}

export function formatCentury(raw) {
  const c = typeof raw === "string" ? parseCentury(raw) : raw;
  if (!c) return "";
  const ord = (n) => `${Math.abs(n)}e`;
  if (c.start === c.end) {
    return `${ord(c.start)} e. ${c.start < 0 ? "v.C." : "n.C."}`;
  }
  if (c.start < 0 && c.end < 0)
    return `${ord(c.start)}–${ord(c.end)} e. v.C.`;
  if (c.start > 0 && c.end > 0)
    return `${ord(c.start)}–${ord(c.end)} e. n.C.`;
  return `${ord(c.start)} e. v.C.–${ord(c.end)} e. n.C.`;
}

function parseOrder(note) {
  const raw = facet(note, "orde");
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function cleanText(text) {
  return stripImages(text).replace(/\s+/g, " ").trim();
}

export function noteCardId(state, noteId) {
  return state.cards.find((c) => c.noteId === noteId)?.id ?? null;
}

export function scopeNotesForGame(
  state,
  setId,
  { mode = "all", chapters = [], level = "" } = {},
  now = Date.now(),
) {
  const set = state.sets.find((s) => s.id === setId);
  if (!set) return [];
  const archived = set.curriculum?.archived ?? {};
  let notes = state.notes.filter((n) => {
    if (n.setId !== setId) return false;
    const ch = facet(n, "hoofdstuk") || "__none";
    if (archived[ch] === true && !(mode === "chapters" && chapters.includes(ch)))
      return false;
    return true;
  });
  if (level) notes = notes.filter((n) => facet(n, "niveau") === level);
  if (mode === "chapters" && chapters.length) {
    const wanted = new Set(chapters);
    notes = notes.filter((n) =>
      wanted.has(facet(n, "hoofdstuk") || "__none"),
    );
  }
  if (mode === "weak") {
    const cardsByNote = new Map();
    for (const c of state.cards) {
      const list = cardsByNote.get(c.noteId);
      if (list) list.push(c);
      else cardsByNote.set(c.noteId, [c]);
    }
    const recentMiss = new Set();
    const recentCutoff = now - 14 * 86400000;
    for (const r of state.reviews ?? []) {
      if (r.inactive) continue;
      if (
        (r.rating === 1 || r.rating === 2) &&
        new Date(r.reviewedAt).getTime() >= recentCutoff
      )
        recentMiss.add(r.cardId);
    }
    const weak = notes.filter((n) => {
      const cards = cardsByNote.get(n.id) ?? [];
      return cards.some((c) => {
        if (c.practiceMark === "unknown") return true;
        if (recentMiss.has(c.id)) return true;
        if (c.schedule.state === State.New) return false;
        return retrievability(c.schedule, now) < 0.88;
      });
    });
    if (weak.length) return weak;
  }
  return notes;
}

export function availableSortAxes(notes, set = null) {
  const axes = [];
  for (const [axis, label] of [
    ["stroming", "Stroming"],
    ["tijdvak", "Tijdvak"],
    ["hoofdstuk", "Hoofdstuk"],
  ]) {
    const counts = new Map();
    for (const n of notes) {
      const val = facet(n, axis);
      if (!val) continue;
      counts.set(val, (counts.get(val) ?? 0) + 1);
    }
    const usable = [...counts.entries()].filter(([, c]) => c >= 1);
    if (usable.length >= 2 && usable.reduce((s, [, c]) => s + c, 0) >= 4) {
      axes.push({
        axis,
        label,
        values: usable.map(([v]) => ({
          value: v,
          label: axis === "hoofdstuk" ? chapterLabel(set, v) : v,
        })),
      });
    }
  }
  return axes;
}

export function availableLines(notes) {
  const lineCounts = new Map();
  for (const n of notes) {
    for (const line of facets(n, "lijn")) {
      lineCounts.set(line, (lineCounts.get(line) ?? 0) + 1);
    }
  }
  const result = [...lineCounts.entries()]
    .filter(([, count]) => count >= 3)
    .sort((a, b) => a[0].localeCompare(b[0], "nl"))
    .map(([name, count]) => ({
      id: `lijn::${name}`,
      source: "lijn",
      name,
      label: name,
      count,
    }));
  // Also unlock term-based chronological lines from stroming:: and tijdvak::
  for (const [axis, axisLabel] of [
    ["stroming", "Stroming"],
    ["tijdvak", "Tijdvak"],
  ]) {
    const counts = new Map();
    for (const n of notes) {
      const val = facet(n, axis);
      if (!val) continue;
      if (!parseCentury(facet(n, "eeuw"))) continue;
      const tags = n.tags ?? [];
      if (!tags.includes("begrip") && !tags.includes("uitspraak")) continue;
      counts.set(val, (counts.get(val) ?? 0) + 1);
    }
    for (const [name, count] of [...counts.entries()].sort((a, b) =>
      a[0].localeCompare(b[0], "nl"),
    )) {
      if (count >= 3) {
        result.push({
          id: `${axis}::${name}`,
          source: axis,
          name,
          label: `${axisLabel}: ${name} (termen)`,
          count,
        });
      }
    }
  }
  return result;
}

export function availableGames(state, set, notes) {
  const withThinker = notes.filter((n) => facet(n, "denker"));
  const uniqueThinkers = new Set(withThinker.map((n) => facet(n, "denker")));
  const quoteThinkers = withThinker.filter((n) =>
    (n.tags ?? []).includes("uitspraak"),
  ).length;
  const termThinkers = withThinker.length - quoteThinkers;
  const withCentury = notes.filter((n) => parseCentury(facet(n, "eeuw")));
  const byNorm = new Map(notes.map((n) => [normalize(n.front), n]));
  const hasDuelPairs = notes.some((n) =>
    facets(n, "verwar").some((ref) => {
      const o = byNorm.get(normalize(ref));
      return o && o.id !== n.id;
    }),
  );
  const sortAxes = availableSortAxes(notes, set);
  const lines = availableLines(notes);
  const intruderAxes = sortAxes.filter((a) => {
    const counts = new Map();
    for (const n of notes) {
      const v = facet(n, a.axis);
      if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    return [...counts.values()].some((c) => c >= 3) && counts.size >= 2;
  });
  const hasThinkerIntruder = (() => {
    const counts = new Map();
    for (const n of withThinker) {
      const v = facet(n, "denker");
      counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    return [...counts.values()].some((c) => c >= 3) && counts.size >= 2;
  })();

  return [
    {
      id: "match",
      phase: 1,
      title: "Koppel-bord",
      desc: "Koppel 6 termen aan de juiste denker of korte definitie. Verwarrende buren komen bewust samen.",
      duration: "2–3 min",
      enabled: notes.length >= 4,
      reason: notes.length < 4 ? "Minstens 4 kaarten nodig." : "",
      hasThinkerMode: uniqueThinkers.size >= 4,
    },
    {
      id: "sort",
      phase: 1,
      title: "Stromingen-sorteerder",
      desc: "Zet termen en namen in de juiste bak — snel één voor één of op een groot overzichtsbord.",
      duration: "2–4 min",
      enabled: sortAxes.length > 0,
      reason:
        sortAxes.length === 0
          ? "Voeg stroming::, tijdvak:: of hoofdstuk:: tags toe."
          : "",
      axes: sortAxes,
    },
    {
      id: "timeline",
      phase: 1,
      title: "Tijdlijn-bouwer",
      desc: "Zet 5 denkers of begrippen van oud naar nieuw op de as (met ruwe eeuwaanduiding).",
      duration: "2 min",
      enabled: withCentury.length >= 4,
      reason:
        withCentury.length < 4
          ? "Minstens 4 kaarten met eeuw:: tag nodig."
          : "",
    },
    {
      id: "intruder",
      phase: 2,
      title: "De Indringer",
      desc: "Vier kaarten, drie delen dezelfde stroming, tijdvak of denker. Wie hoort er niet bij?",
      duration: "2 min",
      enabled: intruderAxes.length > 0 || hasThinkerIntruder,
      reason:
        !intruderAxes.length && !hasThinkerIntruder
          ? "Minstens 3 kaarten met dezelfde stroming::, tijdvak::, denker:: of hoofdstuk:: tag nodig."
          : "",
      axes: [
        ...intruderAxes,
        ...(hasThinkerIntruder
          ? [{ axis: "denker", label: "Denker" }]
          : []),
      ],
    },
    {
      id: "detective",
      phase: 2,
      title: "Wie zou dit zeggen?",
      desc: "Herken de juiste denker bij uitspraken, begrippen of beide door elkaar.",
      duration: "2–3 min",
      enabled: withThinker.length >= 4 && uniqueThinkers.size >= 4,
      hasQuotes: quoteThinkers > 0,
      hasTerms: termThinkers > 0,
      reason:
        withThinker.length < 4 || uniqueThinkers.size < 4
          ? "Minstens 4 unieke denker:: tags nodig."
          : "",
    },
    {
      id: "line",
      phase: 2,
      title: "De Grote Lijn",
      desc: "Bouw een themalijn (denkers of termen per stroming/tijdvak) chronologisch op en koppel elke kern.",
      duration: "3–4 min",
      enabled: lines.length > 0,
      reason:
        lines.length === 0
          ? "Minstens 3 kaarten met dezelfde lijn::, stroming:: of tijdvak:: tag nodig."
          : "",
      lines,
    },
    {
      id: "sprint",
      phase: 2,
      title: "2-Zinnen-Sprint",
      desc: "5 willekeurige kaarten door elkaar: wie + 1 kernidee in je hoofd, omdraaien en afvinken.",
      duration: "2 min",
      enabled: notes.length >= 1,
      reason: notes.length < 1 ? "Geen kaarten in deze selectie." : "",
    },
    {
      id: "duel",
      phase: 2,
      title: "Verwar-duel (A of B)",
      desc: "Twee verwarrende buren naast elkaar (bv. ataraxie vs apatheia). Kies de juiste bij de definitie.",
      duration: "2 min",
      enabled: hasDuelPairs,
      reason: hasDuelPairs
        ? ""
        : "Geen verwar:: koppelingen gevonden in deze selectie.",
    },
    {
      id: "truefalse",
      phase: 2,
      title: "Waar / Niet waar",
      desc: "Snelle check: klopt deze definitie of denker bij het begrip? Soms subtiel verwisseld met een buur.",
      duration: "2 min",
      enabled: notes.length >= 2,
      reason: notes.length < 2 ? "Minstens 2 kaarten nodig." : "",
    },
    {
      id: "type",
      phase: 2,
      title: "Typen (Write)",
      desc: "Lees de definitie en typ de exacte term. Accent- en hoofdlettertolerant; ideaal voor termen en Frans.",
      duration: "3 min",
      enabled: notes.filter((n) => String(n.back ?? "").trim()).length >= 1,
      reason: notes.length < 1 ? "Geen kaarten in deze selectie." : "",
    },
    {
      id: "exam",
      phase: 2,
      title: "Mini-Examentest",
      desc: "10 gemengde vragen (duel, waar/niet waar, detective, indringer en typen) + fouten direct herhalen.",
      duration: "4–5 min",
      enabled: notes.length >= 4,
      reason: notes.length < 4 ? "Minstens 4 kaarten nodig." : "",
    },
  ];
}

// 1. Koppel-bord: prioritizes verwar:: neighbors so easily confused pairs appear together.
export function buildMatchRound(
  notes,
  { mode = "def", size = 6, random = Math.random } = {},
) {
  const usable = notes.filter((n) =>
    mode === "thinker"
      ? Boolean(facet(n, "denker"))
      : Boolean(String(n.back ?? "").trim()),
  );
  if (usable.length < 2) return null;
  const targetSize = Math.min(size, usable.length);
  const byNorm = new Map(usable.map((n) => [normalize(n.front), n]));
  const picked = [];
  const usedIds = new Set();
  const usedRight = new Set();
  const rightValue = (n) =>
    mode === "thinker" ? facet(n, "denker") : cleanText(n.back);
  const canAdd = (n) => {
    if (!n || usedIds.has(n.id)) return false;
    const rv = normalize(rightValue(n));
    if (!rv || usedRight.has(rv)) return false;
    return true;
  };
  const add = (n) => {
    usedIds.add(n.id);
    usedRight.add(normalize(rightValue(n)));
    picked.push(n);
  };

  // First pull in confusing neighbor pairs declared via verwar::,
  // ensuring the neighbor does not share the exact same right-hand answer.
  for (const n of shuffle(usable, random)) {
    if (picked.length + 2 > targetSize) break;
    const neighbors = facets(n, "verwar")
      .map((ref) => byNorm.get(normalize(ref)))
      .filter((other) => other && other.id !== n.id);
    if (!neighbors.length || !canAdd(n)) continue;
    const nRight = normalize(rightValue(n));
    const other = neighbors.find(
      (cand) => canAdd(cand) && normalize(rightValue(cand)) !== nRight,
    );
    if (!other) continue;
    add(n);
    add(other);
  }

  // Spread the rest across different chapters first.
  const byChapter = new Map();
  for (const n of shuffle(usable, random)) {
    const ch = facet(n, "hoofdstuk") || "__none";
    const list = byChapter.get(ch);
    if (list) list.push(n);
    else byChapter.set(ch, [n]);
  }
  const chapterQueues = shuffle([...byChapter.values()], random);
  let progressed = true;
  while (picked.length < targetSize && progressed) {
    progressed = false;
    for (const q of chapterQueues) {
      while (q.length && !canAdd(q[0])) q.shift();
      if (q.length && picked.length < targetSize) {
        add(q.shift());
        progressed = true;
      }
    }
  }

  const pairs = picked.map((n) => ({
    noteId: n.id,
    left: stripImages(n.front),
    right: rightValue(n),
    chapter: facet(n, "hoofdstuk"),
    thinker: facet(n, "denker"),
  }));
  return {
    type: "match",
    mode,
    pairs,
    leftOrder: shuffle(
      pairs.map((p) => p.noteId),
      random,
    ),
    rightOrder: shuffle(
      pairs.map((p) => p.noteId),
      random,
    ),
  };
}

// 2. Stromingen- & Namen-sorteerder
export function buildSortRound(
  notes,
  {
    axis = "stroming",
    set = null,
    boardMode = "quick",
    maxBuckets = 4,
    maxItems = 12,
    random = Math.random,
  } = {},
) {
  const byVal = new Map();
  for (const n of notes) {
    const v = facet(n, axis);
    if (!v) continue;
    const list = byVal.get(v);
    if (list) list.push(n);
    else byVal.set(v, [n]);
  }
  const allBuckets = [...byVal.entries()].filter(([, list]) => list.length > 0);
  if (allBuckets.length < 2) return null;
  const chosenBuckets = shuffle(allBuckets, random).slice(
    0,
    Math.min(boardMode === "board" ? 6 : maxBuckets, allBuckets.length),
  );
  const buckets = chosenBuckets.map(([value]) => ({
    value,
    label: axis === "hoofdstuk" ? chapterLabel(set, value) : value,
  }));
  const pool = chosenBuckets.flatMap(([value, list]) =>
    shuffle(list, random).map((n) => ({
      noteId: n.id,
      front: stripImages(n.front),
      back: cleanText(n.back),
      bucket: value,
      bucketLabel: axis === "hoofdstuk" ? chapterLabel(set, value) : value,
      thinker: facet(n, "denker"),
    })),
  );
  const items = shuffle(pool, random).slice(
    0,
    Math.min(maxItems, pool.length),
  );
  return {
    type: "sort",
    axis,
    boardMode,
    buckets,
    items,
  };
}

// 3. Tijdlijn-bouwer: orders by rough century (and optional orde:: tie-breaker).
export function buildTimelineRound(
  notes,
  { size = 5, random = Math.random } = {},
) {
  const dated = [];
  for (const n of notes) {
    const raw = facet(n, "eeuw");
    const century = parseCentury(raw);
    if (!century) continue;
    dated.push({
      noteId: n.id,
      label: stripImages(n.front),
      thinker: facet(n, "denker"),
      back: cleanText(n.back),
      centuryRaw: raw,
      century,
      centuryLabel: formatCentury(century),
      order: parseOrder(n),
    });
  }
  if (dated.length < 4) return null;
  // Prefer distinct thinkers/labels so the timeline feels varied.
  const picked = [];
  const usedThinkers = new Set();
  for (const item of shuffle(dated, random)) {
    if (picked.length >= size) break;
    const tk = item.thinker ? normalize(item.thinker) : "";
    if (tk && usedThinkers.has(tk)) continue;
    picked.push(item);
    if (tk) usedThinkers.add(tk);
  }
  for (const item of shuffle(dated, random)) {
    if (picked.length >= size) break;
    if (!picked.some((p) => p.noteId === item.noteId)) picked.push(item);
  }
  const sorted = [...picked].sort(
    (a, b) =>
      a.century.mid - b.century.mid ||
      (a.order ?? 9999) - (b.order ?? 9999) ||
      a.label.localeCompare(b.label, "nl"),
  );
  return {
    type: "timeline",
    items: shuffle(picked, random),
    expected: sorted.map((i) => i.noteId),
  };
}

export function checkTimelineOrder(items, orderedIds) {
  const byId = new Map(items.map((i) => [i.noteId, i]));
  const ordered = orderedIds.map((id) => byId.get(id)).filter(Boolean);
  let pairsOk = true;
  const wrongIds = new Set();
  for (let i = 0; i < ordered.length; i++) {
    for (let j = i + 1; j < ordered.length; j++) {
      const a = ordered[i];
      const b = ordered[j];
      const disjoint = a.century.end < b.century.start || b.century.end < a.century.start;
      if (disjoint) {
        if (a.century.mid > b.century.mid) {
          pairsOk = false;
          wrongIds.add(a.noteId);
          wrongIds.add(b.noteId);
        }
      } else if (a.order != null && b.order != null && a.order !== b.order) {
        if (a.order > b.order) {
          pairsOk = false;
          wrongIds.add(a.noteId);
          wrongIds.add(b.noteId);
        }
      } else if (a.century.start > b.century.start && a.century.end > b.century.end) {
        pairsOk = false;
        wrongIds.add(a.noteId);
        wrongIds.add(b.noteId);
      }
    }
  }
  return { correct: pairsOk, wrongIds: [...wrongIds] };
}

// 4. De Indringer: guaranteed unambiguous 3-vs-1 on the chosen facet axis.
export function buildIntruderRound(
  notes,
  { axis = "stroming", set = null, questions = 5, random = Math.random } = {},
) {
  const byVal = new Map();
  for (const n of notes) {
    const v = facet(n, axis);
    if (!v) continue;
    const list = byVal.get(v);
    if (list) list.push(n);
    else byVal.set(v, [n]);
  }
  const eligibleGroups = [...byVal.entries()].filter(
    ([, list]) => list.length >= 3,
  );
  if (!eligibleGroups.length || byVal.size < 2) return null;

  const built = [];
  const usedMaj = new Set();
  for (let attempt = 0; attempt < questions * 6 && built.length < questions; attempt++) {
    const groupPool = shuffle(eligibleGroups, random);
    const pick =
      groupPool.find(([v]) => !usedMaj.has(v)) ?? groupPool[0];
    const [majVal, majNotes] = pick;
    const trio = shuffle(majNotes, random).slice(0, 3);
    const otherVals = shuffle(
      [...byVal.entries()].filter(([v]) => v !== majVal),
      random,
    );
    const otherNotes = otherVals.flatMap(([, list]) => list);
    const otherAxes = ["stroming", "tijdvak", "denker", "hoofdstuk"].filter(
      (ax) => ax !== axis,
    );
    const intruder = shuffle(otherNotes, random).find((cand) => {
      const candVal = facet(cand, axis);
      if (candVal === majVal) return false;
      const four = [...trio, cand];
      if (new Set(four.map((n) => normalize(n.front))).size !== 4) return false;
      // Ensure no secondary 3-vs-1 ambiguity on the same axis.
      const counts = new Map();
      for (const n of four) {
        const v = facet(n, axis);
        counts.set(v, (counts.get(v) ?? 0) + 1);
      }
      if (counts.get(majVal) !== 3 || counts.get(candVal) !== 1) return false;
      // Also reject if another axis forms a conflicting 3-vs-1 pointing to a different card.
      for (const ax of otherAxes) {
        const axCounts = new Map();
        for (const n of four) {
          const v = facet(n, ax);
          if (v) axCounts.set(v, (axCounts.get(v) ?? 0) + 1);
        }
        for (const [v, c] of axCounts) {
          if (c === 3) {
            const odd = four.find((n) => facet(n, ax) !== v);
            if (odd && odd.id !== cand.id) return false;
          }
        }
      }
      return true;
    });
    if (!intruder) continue;
    usedMaj.add(majVal);
    const labelOf = (v) => (axis === "hoofdstuk" ? chapterLabel(set, v) : v);
    const options = shuffle([...trio, intruder], random).map((n) => ({
      noteId: n.id,
      front: stripImages(n.front),
      thinker: facet(n, "denker"),
      groupLabel: labelOf(facet(n, axis)),
      back: cleanText(n.back),
    }));
    built.push({
      majLabel: labelOf(majVal),
      intruderId: intruder.id,
      intruderLabel: labelOf(facet(intruder, axis)),
      intruderFront: stripImages(intruder.front),
      options,
    });
  }
  return built.length ? { type: "intruder", axis, questions: built } : null;
}

// 5. Wie zou dit zeggen? (quotes, terms, or mix -> 4 unique thinkers)
export function buildDetectiveRound(
  notes,
  { questions = 6, mode = "mix", random = Math.random } = {},
) {
  const withThinker = notes.filter((n) => facet(n, "denker"));
  const thinkers = [...new Set(withThinker.map((n) => facet(n, "denker")))];
  if (thinkers.length < 4) return null;
  const quotes = shuffle(
    withThinker.filter((n) => (n.tags ?? []).includes("uitspraak")),
    random,
  );
  const terms = shuffle(
    withThinker.filter((n) => !(n.tags ?? []).includes("uitspraak")),
    random,
  );
  let ordered;
  if (mode === "quotes" && quotes.length) {
    ordered = quotes.slice(0, questions);
  } else if (mode === "terms" && terms.length) {
    ordered = terms.slice(0, questions);
  } else {
    const half = Math.ceil(questions / 2);
    const pickQ = quotes.slice(0, half);
    const pickT = terms.slice(0, questions - pickQ.length);
    const pickedIds = new Set([...pickQ, ...pickT].map((n) => n.id));
    const filler = shuffle(
      [...quotes, ...terms].filter((n) => !pickedIds.has(n.id)),
      random,
    );
    ordered = shuffle([...pickQ, ...pickT, ...filler].slice(0, questions), random);
  }
  return {
    type: "detective",
    mode,
    questions: ordered.map((n) => {
      const answer = facet(n, "denker");
      const distractors = shuffle(
        thinkers.filter((t) => t !== answer),
        random,
      ).slice(0, 3);
      return {
        noteId: n.id,
        front: stripImages(n.front),
        isQuote: (n.tags ?? []).includes("uitspraak"),
        answer,
        centuryLabel: formatCentury(facet(n, "eeuw")),
        back: cleanText(n.back),
        choices: shuffle([answer, ...distractors], random),
      };
    }),
  };
}

// 6. De Grote Lijn (chronological ladder + core shift matching for lijn::, stroming:: or tijdvak::)
export function buildLineRound(notes, lineSpec, { size = 6, random = Math.random } = {}) {
  let source = "lijn";
  let lineName = String(lineSpec ?? "");
  const sep = lineName.indexOf("::");
  if (sep > 0) {
    source = lineName.slice(0, sep);
    lineName = lineName.slice(sep + 2);
  }
  const members =
    source === "lijn"
      ? notes.filter((n) => facets(n, "lijn").includes(lineName))
      : notes.filter((n) => {
          if (facet(n, source) !== lineName) return false;
          if (!parseCentury(facet(n, "eeuw"))) return false;
          const tags = n.tags ?? [];
          return tags.includes("begrip") || tags.includes("uitspraak");
        });
  if (members.length < 3) return null;
  const sampled =
    members.length > size ? shuffle(members, random).slice(0, size) : members;
  const sorted = [...sampled].sort((a, b) => {
    const ca = parseCentury(facet(a, "eeuw"));
    const cb = parseCentury(facet(b, "eeuw"));
    if (ca && cb && ca.mid !== cb.mid) return ca.mid - cb.mid;
    const oa = parseOrder(a);
    const ob = parseOrder(b);
    if (oa != null && ob != null && oa !== ob) return oa - ob;
    return stripImages(a.front).localeCompare(stripImages(b.front), "nl");
  });
  const items = sorted.map((n) => ({
    noteId: n.id,
    label: stripImages(n.front),
    thinker: facet(n, "denker"),
    back: cleanText(n.back),
    centuryRaw: facet(n, "eeuw"),
    century: parseCentury(facet(n, "eeuw")),
    centuryLabel: formatCentury(facet(n, "eeuw")),
    order: parseOrder(n),
  }));
  const hasChronology = items.filter((i) => i.century).length >= 3;
  return {
    type: "line",
    lineName: source === "lijn" ? lineName : `${lineName} (termen)`,
    source,
    items: hasChronology ? shuffle(items, random) : items,
    orderedItems: items,
    hasChronology,
  };
}

export function isMatchAnswerEqual(leftText, rightText) {
  const a = normalize(leftText);
  const b = normalize(rightText);
  return Boolean(a) && a === b;
}

// 7. 2-Zinnen-Sprint: 5 quick recall cards across all chapters.
export function buildSprintRound(
  notes,
  { size = 5, random = Math.random } = {},
) {
  if (!notes.length) return null;
  const chosen = shuffle(notes, random).slice(0, Math.min(size, notes.length));
  return {
    type: "sprint",
    items: chosen.map((n) => ({
      noteId: n.id,
      front: stripImages(n.front),
      back: stripImages(n.back),
      thinker: facet(n, "denker"),
      chapter: facet(n, "hoofdstuk"),
      centuryLabel: formatCentury(facet(n, "eeuw")),
    })),
  };
}

function maskTerm(text, term) {
  const clean = cleanText(text);
  const needle = stripImages(term).trim();
  if (needle.length < 3) return clean;
  // Mask exact term (case-insensitive) so prompts don't give away the answer.
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  try {
    return clean.replace(new RegExp(escaped, "gi"), "___");
  } catch {
    return clean;
  }
}

// 8. Verwar-duel (A of B?): direct head-to-head between verwar:: neighbors.
export function buildDuelRound(
  notes,
  { questions = 6, random = Math.random } = {},
) {
  const byNorm = new Map(notes.map((n) => [normalize(n.front), n]));
  const pairs = [];
  const seenPairs = new Set();
  for (const n of notes) {
    if (!String(n.back ?? "").trim()) continue;
    for (const ref of facets(n, "verwar")) {
      const other = byNorm.get(normalize(ref));
      if (!other || other.id === n.id || !String(other.back ?? "").trim())
        continue;
      const pk = [n.id, other.id].sort().join("|");
      if (seenPairs.has(pk)) continue;
      seenPairs.add(pk);
      pairs.push([n, other]);
    }
  }
  if (!pairs.length) return null;
  const chosen = shuffle(pairs, random).slice(0, Math.min(questions, pairs.length));
  return {
    type: "duel",
    questions: chosen.map(([a, b]) => {
      const swap = random() < 0.5;
      const target = swap ? b : a;
      const rival = swap ? a : b;
      const options = shuffle([target, rival], random).map((n) => ({
        noteId: n.id,
        front: stripImages(n.front),
        back: cleanText(n.back),
      }));
      return {
        kind: "duel",
        noteId: target.id,
        prompt: maskTerm(target.back, target.front),
        answerId: target.id,
        answerFront: stripImages(target.front),
        answerBack: cleanText(target.back),
        rivalFront: stripImages(rival.front),
        rivalBack: cleanText(rival.back),
        options,
      };
    }),
  };
}

// 9. Waar / Niet waar: mixes true cards with swaps (preferring verwar:: neighbors).
export function buildTrueFalseRound(
  notes,
  { questions = 6, random = Math.random } = {},
) {
  const usable = notes.filter((n) => String(n.back ?? "").trim());
  if (usable.length < 2) return null;
  const byNorm = new Map(usable.map((n) => [normalize(n.front), n]));
  const picked = shuffle(usable, random).slice(0, Math.min(questions, usable.length));
  const out = [];
  for (let i = 0; i < picked.length; i++) {
    const n = picked[i];
    const shouldBeTrue = i % 2 === 0;
    const thinker = facet(n, "denker");
    const useThinker =
      Boolean(thinker) &&
      new Set(usable.map((x) => facet(x, "denker")).filter(Boolean)).size >= 2 &&
      random() < 0.45;
    if (shouldBeTrue) {
      out.push({
        kind: "truefalse",
        noteId: n.id,
        statementKind: useThinker ? "thinker" : "def",
        front: stripImages(n.front),
        shown: useThinker ? thinker : cleanText(n.back),
        isTrue: true,
        explanation: useThinker
          ? `Klopt: ${stripImages(n.front)} hoort bij ${thinker}.`
          : `Klopt: ${cleanText(n.back)}`,
      });
      continue;
    }
    const confusers = facets(n, "verwar")
      .map((ref) => byNorm.get(normalize(ref)))
      .filter((o) => o && o.id !== n.id);
    if (useThinker) {
      const candidates = [
        ...confusers.filter((o) => facet(o, "denker") && facet(o, "denker") !== thinker),
        ...shuffle(
          usable.filter((o) => facet(o, "denker") && facet(o, "denker") !== thinker),
          random,
        ),
      ];
      const fake = candidates[0];
      if (fake) {
        const fakeThinker = facet(fake, "denker");
        out.push({
          kind: "truefalse",
          noteId: n.id,
          statementKind: "thinker",
          front: stripImages(n.front),
          shown: fakeThinker,
          isTrue: false,
          explanation: `Niet waar: ${stripImages(n.front)} hoort bij ${thinker} (niet bij ${fakeThinker}).`,
        });
        continue;
      }
    }
    const fakeCandidates = [
      ...confusers.filter((o) => normalize(o.back) !== normalize(n.back)),
      ...shuffle(
        usable.filter((o) => o.id !== n.id && normalize(o.back) !== normalize(n.back)),
        random,
      ),
    ];
    const fake = fakeCandidates[0];
    if (!fake) continue;
    out.push({
      kind: "truefalse",
      noteId: n.id,
      statementKind: "def",
      front: stripImages(n.front),
      shown: cleanText(fake.back),
      isTrue: false,
      explanation: `Niet waar (dat was ${stripImages(fake.front)}). Juist: ${cleanText(n.back)}`,
    });
  }
  return out.length ? { type: "truefalse", questions: shuffle(out, random) } : null;
}

// 10. Typen (Quizlet Write): accent-, case- and hyphen-tolerant exact-term recall.
export function checkTypedAnswer(input, expected) {
  const got = normalize(input).replace(/\s+/g, "");
  const want = normalize(expected).replace(/\s+/g, "");
  return Boolean(want) && got === want;
}

export function buildTypeRound(
  notes,
  { questions = 6, random = Math.random } = {},
) {
  const usable = notes.filter(
    (n) => String(n.back ?? "").trim() && String(n.front ?? "").trim(),
  );
  if (!usable.length) return null;
  const chosen = shuffle(usable, random).slice(0, Math.min(questions, usable.length));
  return {
    type: "type",
    questions: chosen.map((n) => {
      const answer = stripImages(n.front).trim();
      const firstChar = answer.charAt(0);
      return {
        kind: "type",
        noteId: n.id,
        prompt: maskTerm(n.back, answer),
        answer,
        back: cleanText(n.back),
        hint: `Begint met “${firstChar}” (${answer.length} tekens)`,
        thinker: facet(n, "denker"),
        chapter: facet(n, "hoofdstuk"),
      };
    }),
  };
}

// 11. Mini-Examentest: 10 mixed questions across available game types.
export function buildExamRound(
  notes,
  { size = 10, set = null, random = Math.random } = {},
) {
  if (notes.length < 4) return null;
  const pool = [];
  const duel = buildDuelRound(notes, { questions: 2, random });
  if (duel) pool.push(...duel.questions);
  const detective = buildDetectiveRound(notes, {
    questions: 2,
    mode: "mix",
    random,
  });
  if (detective)
    pool.push(
      ...detective.questions.map((q) => ({ kind: "detective", ...q })),
    );
  const intruder = buildIntruderRound(notes, {
    axis: notes.some((n) => facet(n, "stroming")) ? "stroming" : "hoofdstuk",
    set,
    questions: 1,
    random,
  });
  if (intruder)
    pool.push(...intruder.questions.map((q) => ({ kind: "intruder", ...q })));
  const tf = buildTrueFalseRound(notes, { questions: 3, random });
  if (tf) pool.push(...tf.questions);
  const typed = buildTypeRound(notes, { questions: 2, random });
  if (typed) pool.push(...typed.questions);

  // Fill up to `size` cleanly if a set lacked some optional facet tags.
  if (pool.length < size) {
    const extraTf = buildTrueFalseRound(notes, {
      questions: size - pool.length,
      random,
    });
    if (extraTf) pool.push(...extraTf.questions);
  }
  if (pool.length < size) {
    const extraType = buildTypeRound(notes, {
      questions: size - pool.length,
      random,
    });
    if (extraType) pool.push(...extraType.questions);
  }

  return pool.length
    ? { type: "exam", questions: shuffle(pool, random).slice(0, size) }
    : null;
}
