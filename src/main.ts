import "./style.css";
import "./theme";
import {
  TIERS,
  TIER_COLORS,
  TIER_LABELS,
  UNIT_COLORS,
  byId,
  edges,
  meta,
  nodes,
  predecessors,
  search,
  successors,
  tierCounts,
  tierOf,
  trace,
  unitCounts,
  units,
  type Tier,
  type Unit,
} from "./graph";
import { computeLayout } from "./layout";
import { Renderer, radiusOf, type ColorMode, type Emphasis } from "./render";

const el = <T extends HTMLElement>(id: string): T => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`missing #${id}`);
  return found as T;
};

const canvas = el<HTMLCanvasElement>("canvas");
const tooltip = el<HTMLDivElement>("tooltip");
const hint = el<HTMLParagraphElement>("hint");
const detail = el<HTMLDivElement>("detail");
const detailBody = el<HTMLDivElement>("detail-body");
const resultsEl = el<HTMLUListElement>("results");
const searchEl = el<HTMLInputElement>("search");
const statsEl = el<HTMLParagraphElement>("stats");
const sidebar = el<HTMLElement>("sidebar");

const layout = computeLayout();
const renderer = new Renderer(canvas, layout);

const view = { scale: 1, tx: 0, ty: 0 };

interface AppState {
  hover: number | null;
  selected: number | null;
  colorMode: ColorMode;
  visible: Set<number> | null;
  emphasis: Emphasis | null;
  traceMode: "down" | "up" | null;
  unitsOn: Set<Unit>;
  tiersOn: Set<Tier>;
}

const state: AppState = {
  hover: null,
  selected: null,
  colorMode: "unit",
  visible: null,
  emphasis: null,
  traceMode: null,
  unitsOn: new Set(units),
  tiersOn: new Set(TIERS),
};

// ---------------------------------------------------------------- rendering

let frame = 0;
function schedule(): void {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    renderer.draw(view, {
      hover: state.hover,
      selected: state.selected,
      colorMode: state.colorMode,
      visible: state.visible,
      emphasis: state.emphasis,
      query: "",
    });
    updateHint();
    updateStats();
  });
}

function screenToWorld(sx: number, sy: number): { x: number; y: number } {
  return { x: (sx - view.tx) / view.scale, y: (sy - view.ty) / view.scale };
}

/** Bounding box of the nodes currently shown, in world units. */
function contentBounds(): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const node of nodes) {
    if (state.visible && !state.visible.has(node.id)) continue;
    const p = layout.pos.get(node.id);
    if (!p) continue;
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  if (!Number.isFinite(x0)) return { x0: 0, y0: 0, x1: layout.width, y1: layout.height };
  return { x0: x0 - 60, y0: y0 - 60, x1: x1 + 140, y1: y1 + 40 };
}

function fit(padding = 48): void {
  const { width, height } = renderer.size;
  const bounds = contentBounds();
  const w = bounds.x1 - bounds.x0;
  const h = bounds.y1 - bounds.y0;
  view.scale = Math.max(0.07, Math.min((width - padding * 2) / w, (height - padding * 2) / h, 1.1));
  view.tx = (width - w * view.scale) / 2 - bounds.x0 * view.scale;
  view.ty = (height - h * view.scale) / 2 - bounds.y0 * view.scale;
  schedule();
}

/**
 * Opening view: the tallest column roughly fills the viewport, anchored at the
 * start of the chain, so the first screen shows readable detail rather than a
 * four-to-one strip. "Fit" shows the whole map.
 */
function fitStart(): void {
  const { height } = renderer.size;
  const scale = Math.min(1.1, (height - 120) / layout.height);
  view.scale = Math.max(0.07, scale);
  view.tx = 40;
  view.ty = (height - layout.height * view.scale) / 2;
  schedule();
}

function zoomAt(factor: number, sx: number, sy: number): void {
  const next = Math.min(3.2, Math.max(0.07, view.scale * factor));
  const k = next / view.scale;
  view.tx = sx - (sx - view.tx) * k;
  view.ty = sy - (sy - view.ty) * k;
  view.scale = next;
  schedule();
}

function centerOn(id: number, targetScale?: number): void {
  const p = layout.pos.get(id);
  if (!p) return;
  const { width, height } = renderer.size;
  if (targetScale) view.scale = targetScale;
  // Leave room for the detail panel on wide screens.
  const panel = width > 860 ? 350 : 0;
  view.tx = (width - panel) / 2 - p.x * view.scale;
  view.ty = height / 2 - p.y * view.scale;
  schedule();
}

function fitRect(x: number, y: number, w: number, h: number): void {
  const { width, height } = renderer.size;
  const scale = Math.min((width - 80) / w, (height - 120) / h, 1.4);
  view.scale = Math.max(0.07, scale);
  view.tx = width / 2 - (x + w / 2) * view.scale;
  view.ty = height / 2 - (y + h / 2) * view.scale;
  schedule();
}

// ------------------------------------------------------------------ summary

function updateStats(): void {
  const shown = state.visible ? state.visible.size : nodes.length;
  const parts = [`${shown} of ${nodes.length} nodes`, `${edges.length} connections`];
  if (state.traceMode && state.selected !== null) {
    const t = trace(state.selected, state.traceMode);
    parts.push(
      `${state.traceMode === "down" ? "downstream" : "upstream"} ${t.nodes.size} · ${t.edges.size}`,
    );
  }
  statsEl.textContent = parts.join(" · ");
  statsEl.title = parts.join(" · ");
}

function unitAtViewportCenter(): Unit | null {
  const { width, height } = renderer.size;
  const world = screenToWorld(width / 2, height / 2);
  const band = layout.bands.find(
    (b) => world.x >= b.x && world.x <= b.x + b.width && world.y >= b.y - 40 && world.y <= b.y + b.height,
  );
  return band ? band.unit : null;
}

let hintKey = "";
function updateHint(): void {
  const unit = unitAtViewportCenter();
  const key = `${unit}|${state.traceMode}`;
  if (key === hintKey) return;
  hintKey = key;
  hint.innerHTML = unit
    ? `<span class="hint-unit" style="color:${UNIT_COLORS[unit]}">${unit}</span> · drag to pan · scroll to zoom · click a node`
    : "drag to pan · scroll to zoom · click a node";
}

// -------------------------------------------------------------- interaction

function hitTest(sx: number, sy: number): number | null {
  const world = screenToWorld(sx, sy);
  let best: number | null = null;
  let bestDistance = Infinity;
  for (const node of nodes) {
    if (state.visible && !state.visible.has(node.id)) continue;
    const p = layout.pos.get(node.id);
    if (!p) continue;
    const dx = p.x - world.x;
    const dy = p.y - world.y;
    const distance = Math.hypot(dx, dy);
    const limit = Math.max(radiusOf(node) + 3, 7 / view.scale);
    if (distance < limit && distance < bestDistance) {
      best = node.id;
      bestDistance = distance;
    }
  }
  return best;
}

function updateEmphasis(): void {
  const { selected, traceMode } = state;
  if (selected === null) {
    state.emphasis = null;
    return;
  }
  const node = byId.get(selected);
  if (!node) {
    state.emphasis = null;
    return;
  }
  if (traceMode) {
    const result = trace(selected, traceMode);
    result.nodes.add(selected);
    state.emphasis = { nodes: result.nodes, edges: result.edges };
    return;
  }
  const neighbours = new Set<number>([selected]);
  const hotEdges = new Set<string>();
  for (const t of successors.get(selected) ?? []) {
    neighbours.add(t);
    hotEdges.add(`${selected}>${t}`);
  }
  for (const s of predecessors.get(selected) ?? []) {
    neighbours.add(s);
    hotEdges.add(`${s}>${selected}`);
  }
  state.emphasis = { nodes: neighbours, edges: hotEdges };
}

function select(id: number | null, options: { center?: boolean } = {}): void {
  state.selected = id;
  if (id === null) state.traceMode = null;
  updateEmphasis();
  renderDetail();
  detail.hidden = id === null;
  if (id !== null) {
    if (options.center) centerOn(id, Math.max(view.scale, 0.55));
    detail.classList.add("open");
  } else {
    detail.classList.remove("open");
  }
  const url = new URL(window.location.href);
  if (id === null) {
    url.hash = "";
    history.replaceState(null, "", url.pathname + url.search);
  } else {
    url.hash = `node=${id}${state.traceMode ? `&trace=${state.traceMode}` : ""}`;
    history.replaceState(null, "", url.toString());
  }
  schedule();
}

function setTrace(mode: "down" | "up" | null): void {
  state.traceMode = mode;
  updateEmphasis();
  renderDetail();
  if (state.selected !== null) {
    const url = new URL(window.location.href);
    url.hash = `node=${state.selected}${mode ? `&trace=${mode}` : ""}`;
    history.replaceState(null, "", url.toString());
  }
  schedule();
}

// ------------------------------------------------------------------ detail

const escape = (value: string): string =>
  value.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

function neighbourList(title: string, ids: number[]): string {
  if (!ids.length) return `<h3>${title}</h3><p class="empty">none</p>`;
  const items = ids
    .slice()
    .sort((a, b) => (byId.get(a)?.label ?? "").localeCompare(byId.get(b)?.label ?? ""))
    .map((id) => {
      const n = byId.get(id);
      if (!n) return "";
      return `<li><button data-goto="${id}" title="${escape(n.unit)} · ${escape(n.stage)}">
        <span class="dot" style="background:${UNIT_COLORS[n.unit]}"></span>${escape(n.label)}
      </button></li>`;
    })
    .join("");
  return `<h3>${title} <span class="count">${ids.length}</span></h3><ul class="neighbours">${items}</ul>`;
}

function renderDetail(): void {
  if (state.selected === null) return;
  const node = byId.get(state.selected);
  if (!node) return;

  const tier = tierOf(node);
  const traceInfo =
    state.traceMode !== null
      ? (() => {
          const t = trace(node.id, state.traceMode);
          return `<div class="trace-banner">
            <span>${state.traceMode === "down" ? "Downstream" : "Upstream"} of this node: <b>${t.nodes.size}</b> nodes, <b>${t.edges.size}</b> connections</span>
            <button data-trace="none" class="ghost">clear</button>
          </div>`;
        })()
      : "";

  const weight =
    node.weight === null
      ? `<span class="muted">not scored (activity, model output or product)</span>`
      : `<b>${node.weight}</b> <span class="muted">(${escape(node.certainty ?? "")})</span>`;

  detailBody.innerHTML = `
    <p class="eyebrow" style="color:${UNIT_COLORS[node.unit]}">${escape(node.unit)}</p>
    <h2>${escape(node.label)}</h2>
    <p class="sub">${escape(node.stage)}${node.group ? ` · ${escape(node.group)}` : ""}</p>
    <dl class="facts">
      <div><dt>Type</dt><dd>${escape(node.category ?? "—")}</dd></div>
      <div><dt>Certainty weight</dt><dd>${weight}</dd></div>
      <div><dt>Connections</dt><dd><b>${node.in}</b> in · <b>${node.out}</b> out</dd></div>
      <div><dt>Tier</dt><dd><span class="dot" style="background:${TIER_COLORS[tier]}"></span>${TIER_LABELS[tier]}</dd></div>
    </dl>
    ${traceInfo}
    <div class="trace-actions">
      <button data-trace="down">Trace downstream</button>
      <button data-trace="up">Trace upstream</button>
      <button data-copy class="ghost">Copy link</button>
    </div>
    ${neighbourList("Inputs", predecessors.get(node.id) ?? [])}
    ${neighbourList("Outputs", successors.get(node.id) ?? [])}
    <p class="fine">Certainty weights follow Tables 2–3 of Marín et al. (2026). Node labels are quoted from Online Resource 1.</p>
  `;

  detailBody.querySelectorAll<HTMLButtonElement>("[data-goto]").forEach((button) => {
    button.addEventListener("click", () => {
      const id = Number(button.dataset.goto);
      select(id, { center: true });
    });
  });
  detailBody.querySelectorAll<HTMLButtonElement>("[data-trace]").forEach((button) => {
    button.addEventListener("click", () => {
      const mode = button.dataset.trace;
      if (mode === "none") setTrace(null);
      else if (mode === "down" || mode === "up") setTrace(mode);
    });
  });
  detailBody.querySelector<HTMLButtonElement>("[data-copy]")?.addEventListener("click", async (event) => {
    const button = event.currentTarget as HTMLButtonElement;
    try {
      await navigator.clipboard.writeText(window.location.href);
      button.textContent = "Copied";
      setTimeout(() => (button.textContent = "Copy link"), 1400);
    } catch {
      button.textContent = "Copy failed";
    }
  });
}

// -------------------------------------------------------------------- panes

function buildUnitFilters(): void {
  const list = el<HTMLUListElement>("unit-filters");
  list.innerHTML = "";
  for (const unit of units) {
    const li = document.createElement("li");
    li.className = "chip-row";
    const button = document.createElement("button");
    button.className = "chip on";
    button.dataset.unit = unit;
    button.innerHTML = `<span class="dot" style="background:${UNIT_COLORS[unit]}"></span>
      <span class="chip-label">${unit.replace(" Optimization", "")}</span>
      <span class="count">${unitCounts.get(unit) ?? 0}</span>`;
    button.addEventListener("click", () => toggleUnit(unit));
    const focus = document.createElement("button");
    focus.className = "icon-button";
    focus.title = `Zoom to ${unit}`;
    focus.textContent = "⌖";
    focus.addEventListener("click", () => {
      const band = layout.bands.find((b) => b.unit === unit);
      if (band) fitRect(band.x - 40, band.y - 70, band.width + 80, band.height + 120);
    });
    li.append(button, focus);
    list.append(li);
  }
}

function buildTierFilters(): void {
  const list = el<HTMLUListElement>("tier-filters");
  list.innerHTML = "";
  for (const tier of TIERS) {
    const li = document.createElement("li");
    li.className = "chip-row";
    const button = document.createElement("button");
    button.className = "chip on";
    button.dataset.tier = tier;
    button.innerHTML = `<span class="dot" style="background:${TIER_COLORS[tier]}"></span>
      <span class="chip-label">${TIER_LABELS[tier]}</span>
      <span class="count">${tierCounts.get(tier) ?? 0}</span>`;
    button.addEventListener("click", () => toggleTier(tier));
    li.append(button);
    list.append(li);
  }
}

function refreshChips(): void {
  document.querySelectorAll<HTMLButtonElement>("#unit-filters .chip").forEach((chip) => {
    chip.classList.toggle("on", state.unitsOn.has(chip.dataset.unit as Unit));
  });
  document.querySelectorAll<HTMLButtonElement>("#tier-filters .chip").forEach((chip) => {
    chip.classList.toggle("on", state.tiersOn.has(chip.dataset.tier as Tier));
  });
}

function recomputeVisible(): void {
  const allUnits = state.unitsOn.size === units.length;
  const allTiers = state.tiersOn.size === TIERS.length;
  if (allUnits && allTiers) {
    state.visible = null;
    return;
  }
  const visible = new Set<number>();
  for (const node of nodes) {
    if (!state.unitsOn.has(node.unit)) continue;
    if (!state.tiersOn.has(tierOf(node))) continue;
    visible.add(node.id);
  }
  state.visible = visible;
  if (state.selected !== null && !visible.has(state.selected)) select(null);
}

function toggleUnit(unit: Unit): void {
  if (state.unitsOn.has(unit)) {
    if (state.unitsOn.size === 1) return;
    state.unitsOn.delete(unit);
  } else {
    state.unitsOn.add(unit);
  }
  refreshChips();
  recomputeVisible();
  updateEmphasis();
  schedule();
}

function toggleTier(tier: Tier): void {
  if (state.tiersOn.has(tier)) {
    if (state.tiersOn.size === 1) return;
    state.tiersOn.delete(tier);
  } else {
    state.tiersOn.add(tier);
  }
  refreshChips();
  recomputeVisible();
  updateEmphasis();
  schedule();
}

// ------------------------------------------------------------------ events

let dragging = false;
let pointerStart = { x: 0, y: 0, tx: 0, ty: 0 };
let moved = false;
const activePointers = new Map<number, { x: number; y: number }>();

canvas.addEventListener("pointerdown", (event) => {
  canvas.setPointerCapture(event.pointerId);
  activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (activePointers.size === 1) {
    dragging = true;
    moved = false;
    pointerStart = { x: event.clientX, y: event.clientY, tx: view.tx, ty: view.ty };
    canvas.classList.add("grabbing");
  }
});

canvas.addEventListener("pointermove", (event) => {
  const rect = canvas.getBoundingClientRect();
  if (activePointers.has(event.pointerId)) activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

  if (activePointers.size >= 2) {
    // pinch zoom
    const [a, b] = [...activePointers.values()];
    const distance = Math.hypot(a.x - b.x, a.y - b.y);
    const previous = canvas.dataset.pinch ? Number(canvas.dataset.pinch) : distance;
    canvas.dataset.pinch = String(distance);
    if (previous > 0) zoomAt(distance / previous, a.x - rect.left, a.y - rect.top);
    moved = true;
    return;
  }

  if (dragging) {
    const dx = event.clientX - pointerStart.x;
    const dy = event.clientY - pointerStart.y;
    if (!moved && Math.hypot(dx, dy) > 3) moved = true;
    if (moved) {
      view.tx = pointerStart.tx + dx;
      view.ty = pointerStart.ty + dy;
      hideTooltip();
      schedule();
    }
    return;
  }

  const id = hitTest(event.clientX - rect.left, event.clientY - rect.top);
  if (id !== state.hover) {
    state.hover = id;
    canvas.style.cursor = id !== null ? "pointer" : "grab";
    schedule();
  }
  if (id !== null) showTooltip(id, event.clientX - rect.left, event.clientY - rect.top);
  else hideTooltip();
});

function endPointer(event: PointerEvent): void {
  activePointers.delete(event.pointerId);
  delete canvas.dataset.pinch;
  if (dragging && !moved && event.type === "pointerup") {
    const rect = canvas.getBoundingClientRect();
    const id = hitTest(event.clientX - rect.left, event.clientY - rect.top);
    select(id, { center: false });
  }
  if (activePointers.size === 1) {
    const [remaining] = activePointers.values();
    pointerStart = { ...remaining, tx: view.tx, ty: view.ty };
  } else if (activePointers.size === 0) {
    dragging = false;
    canvas.classList.remove("grabbing");
  }
}
canvas.addEventListener("pointerup", endPointer);
canvas.addEventListener("pointercancel", endPointer);
canvas.addEventListener("pointerleave", () => {
  if (!dragging) hideTooltip();
});

canvas.addEventListener(
  "wheel",
  (event) => {
    event.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const factor = Math.exp(-event.deltaY * (event.deltaMode === 1 ? 0.05 : 0.0016));
    zoomAt(factor, event.clientX - rect.left, event.clientY - rect.top);
  },
  { passive: false },
);

canvas.addEventListener("dblclick", (event) => {
  const rect = canvas.getBoundingClientRect();
  const id = hitTest(event.clientX - rect.left, event.clientY - rect.top);
  if (id !== null) centerOn(id, Math.max(view.scale * 1.6, 1));
  else fit();
});

function showTooltip(id: number, x: number, y: number): void {
  const node = byId.get(id);
  if (!node) return;
  tooltip.innerHTML = `<b>${escape(node.label)}</b>
    <span class="tt-meta">${escape(node.unit)} · ${escape(node.stage)}</span>
    <span class="tt-meta">${node.in} in · ${node.out} out · ${escape(node.certainty ?? "not scored")}</span>`;
  tooltip.hidden = false;
  const { width, height } = renderer.size;
  const box = tooltip.getBoundingClientRect();
  const left = Math.min(x + 14, width - box.width - 8);
  const top = Math.min(y + 14, height - box.height - 8);
  tooltip.style.transform = `translate(${Math.max(8, left)}px, ${Math.max(8, top)}px)`;
}

function hideTooltip(): void {
  tooltip.hidden = true;
}

searchEl.addEventListener("input", () => {
  const found = search(searchEl.value);
  resultsEl.innerHTML = found
    .map(
      (node) => `<li><button data-goto="${node.id}">
        <span class="dot" style="background:${UNIT_COLORS[node.unit]}"></span>
        <span class="result-label">${escape(node.label)}</span>
        <span class="result-meta">${escape(node.unit.replace(" Optimization", ""))}</span>
      </button></li>`,
    )
    .join("");
  resultsEl.querySelectorAll<HTMLButtonElement>("[data-goto]").forEach((button) => {
    button.addEventListener("click", () => {
      const id = Number(button.dataset.goto);
      select(id, { center: true });
      searchEl.value = "";
      resultsEl.innerHTML = "";
    });
  });
});

el<HTMLButtonElement>("units-all").addEventListener("click", () => {
  state.unitsOn = new Set(units);
  refreshChips();
  recomputeVisible();
  updateEmphasis();
  schedule();
});

el<HTMLButtonElement>("tiers-all").addEventListener("click", () => {
  state.tiersOn = new Set(TIERS);
  refreshChips();
  recomputeVisible();
  updateEmphasis();
  schedule();
});

el<HTMLButtonElement>("zoom-in").addEventListener("click", () => {
  const { width, height } = renderer.size;
  zoomAt(1.35, width / 2, height / 2);
});
el<HTMLButtonElement>("zoom-out").addEventListener("click", () => {
  const { width, height } = renderer.size;
  zoomAt(1 / 1.35, width / 2, height / 2);
});
el<HTMLButtonElement>("fit").addEventListener("click", () => fit());
el<HTMLButtonElement>("detail-close").addEventListener("click", () => select(null));
el<HTMLButtonElement>("sidebar-toggle").addEventListener("click", () => {
  sidebar.classList.toggle("open");
});

document.querySelectorAll<HTMLButtonElement>(".segmented button").forEach((button) => {
  button.addEventListener("click", () => {
    const mode = button.dataset.mode;
    if (mode) {
      state.colorMode = mode as ColorMode;
      document
        .querySelectorAll<HTMLButtonElement>('.segmented button[data-mode]')
        .forEach((b) => b.classList.toggle("active", b === button));
    }
    schedule();
  });
});

window.addEventListener("keydown", (event) => {
  if (event.target instanceof HTMLInputElement) return;
  const { width, height } = renderer.size;
  if (event.key === "+" || event.key === "=") zoomAt(1.3, width / 2, height / 2);
  else if (event.key === "-") zoomAt(1 / 1.3, width / 2, height / 2);
  else if (event.key === "0" || event.key.toLowerCase() === "f") fit();
  else if (event.key === "Escape") select(null);
});

window.addEventListener("themechange", schedule);
canvas.addEventListener("pointerdown", () => sidebar.classList.remove("open"));
window.addEventListener("resize", () => {
  const before = renderer.size;
  const centre = screenToWorld(before.width / 2, before.height / 2);
  renderer.resize();
  const after = renderer.size;
  view.tx = after.width / 2 - centre.x * view.scale;
  view.ty = after.height / 2 - centre.y * view.scale;
  schedule();
});

// --------------------------------------------------------------- bootstrap

function citation(): void {
  const paper = meta.paper;
  el<HTMLParagraphElement>("citation").innerHTML = `Source: ${escape(paper.authors)} (${paper.year}),
    <cite>${escape(paper.title)}</cite>, ${escape(paper.journal)}.
    <a href="${paper.url}" target="_blank" rel="noreferrer">doi:${paper.doi}</a>.
    Graph database: ${escape(meta.version)}.`;
}

function restoreFromHash(): void {
  const hash = window.location.hash.replace(/^#/, "");
  if (!hash) return;
  const params = new URLSearchParams(hash);
  const id = Number(params.get("node"));
  if (!Number.isFinite(id) || !byId.has(id)) return;
  const traceParam = params.get("trace");
  state.selected = id;
  state.traceMode = traceParam === "down" || traceParam === "up" ? traceParam : null;
  updateEmphasis();
  renderDetail();
  detail.hidden = false;
  detail.classList.add("open");
}

buildUnitFilters();
buildTierFilters();
citation();
fitStart();
restoreFromHash();
if (state.selected !== null) centerOn(state.selected, 0.9);
schedule();
