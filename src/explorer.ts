import "./explorer.css";
import "./theme";
import {
  byId,
  edges,
  nodes,
  predecessors,
  successors,
  trace,
  units,
  type GimNode,
} from "./graph";
import { dataMix, modelScore, Q1, Q3, unitNotes } from "./paper";

/** A map that the shared filters and node panel drive. */
export interface View {
  draw(matches: Set<number>, area: number): void;
  preview(id?: number): void;
  inArea(n: GimNode, area: number): boolean;
  areaLabel(area: number): string;
  areaUnit(area: number): number;
}

/** Lets a walkthrough take over the highlight; null hands it back to the filters. */
export interface Explorer {
  spotlight(ids: number[] | null, focus?: number, label?: string): void;
}

export const get = (id: string) => document.getElementById(id)!;
export const unit = (n: GimNode) => units.indexOf(n.unit);
export const escape = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

// Functional categories from OR1, independent of the paper's certainty scheme.
const roles: Record<string, string[]> = {
  Datasets: ["Data Input", "Data Output", "Interpretive data"],
  Processes: [
    "Main Activity",
    "Activity or process",
    "Sub-Activity or Process",
    "Reconciliation",
  ],
  Tests: ["Test"],
  "Models & domains": [
    "Model",
    "Sub Model",
    "Estimation/Geological domain or Unit",
  ],
  Reports: ["Document/Report", "Information"],
};
function role(n: GimNode) {
  return (
    Object.keys(roles).find((key) => roles[key].includes(n.category ?? "")) ??
    "Other"
  );
}
const classes: Record<string, string> = {
  Empirical: "Empirical",
  "Calculated/Derived": "Calculated",
  Interpretive: "Interpretive",
  Test: "Test-based",
};
const classification = (n: GimNode) => classes[n.dataClass ?? ""] ?? "Unscored";
// Test robustness classes and weights (Table 3).
const robustness: Record<string, string> = {
  "Highly Robust Empirical": "Highly robust · 5",
  Empirical: "Empirical · 4",
  "Semi-Quantitative / Multi-Step": "Multi-step · 3",
  "Field-Controlled Test": "Field-controlled · 2",
  "Interpretive / Mixed": "Interpretive · 1",
};
const robust = (n: GimNode) =>
  n.category === "Test" ? (robustness[n.testClass ?? ""] ?? "") : "";
const groups = [
  [...Object.keys(roles), "Other"],
  [...Object.values(classes), "Unscored"],
  Object.values(robustness),
];
const titles = ["Node type", "Data class", "Test class"];
const narrow = matchMedia("(max-width: 900px)");

export function startExplorer(
  create: (inspect: (id: number) => void) => View,
): Explorer {
  const input = document.querySelector<HTMLInputElement>("#explore input")!;
  const browse = get("browse");
  const detail = get("detail");
  const chosen = groups.map(() => new Set<string>());
  let area = -1;
  let current: number | undefined;
  const trail: number[] = [];
  const ordered = [...nodes].sort((a, b) => b.in + b.out - a.in - a.out);
  let spot: { ids: Set<number>; label: string } | null = null;
  let held: number | undefined; // a walkthrough's focus node
  const view = create((id) => inspect(id));

  // Hovering previews a node; leaving falls back to the selected node.
  for (const panel of [get("map"), get("explore")]) {
    panel.onpointerover = (e) => {
      if (e.pointerType === "touch") return;
      const item = (e.target as Element).closest<HTMLElement>(
        "[data-id],[data-node]",
      );
      view.preview(
        item ? Number(item.dataset.id ?? item.dataset.node) : (current ?? held),
      );
    };
    panel.onpointerleave = () => view.preview(current ?? held);
  }

  function list(items: GimNode[]) {
    return items
      .map(
        (n) =>
          `<button class="node u${unit(n)}" data-node="${n.id}"><i></i><span>${escape(n.label)}<em>${escape(n.stage)} · ${role(n)}</em></span>›</button>`,
      )
      .join("");
  }
  function render() {
    const q = input.value.trim().toLowerCase();
    if (!chosen[1].has("Test-based")) chosen[2].clear();
    const filtered = ordered.filter((n) =>
      spot
        ? spot.ids.has(n.id)
        : (area === -1 || view.inArea(n, area)) &&
          (!chosen[0].size || chosen[0].has(role(n))) &&
          (!chosen[1].size || chosen[1].has(classification(n))) &&
          (!chosen[2].size || chosen[2].has(robust(n))) &&
          `${n.label} ${n.stage}`.toLowerCase().includes(q),
    );
    const ids = new Set(filtered.map((n) => n.id));
    const count = edges.filter(([s, t]) => ids.has(s) || ids.has(t)).length;
    get("summary").textContent =
      `${spot ? `${spot.label} · ` : ""}${ids.size} nodes · ${count.toLocaleString("en-US")} connections in or out`;
    get("results").innerHTML =
      list(filtered) || "<p>No matches. Try removing a filter.</p>";
    get("results").scrollTop = 0;
    document
      .querySelectorAll<HTMLElement>("[data-group]")
      .forEach((b) =>
        b.setAttribute(
          "aria-pressed",
          String(chosen[Number(b.dataset.group)].has(b.textContent!)),
        ),
      );
    get("filters").querySelector<HTMLElement>(".sub")!.hidden =
      !chosen[1].has("Test-based") || !!spot;
    get("filters").classList.toggle("paused", !!spot);
    const u = area < 0 ? -1 : view.areaUnit(area);
    get("areas").innerHTML =
      area < 0 || spot
        ? ""
        : `<button data-area="${area}">${escape(view.areaLabel(area))} ×</button>
          <p class="note u${u}"><b>${units[u]}</b> ${unitNotes[u]}
          <span>Data nodes: ${dataMix[u].empirical}% empirical · ${dataMix[u].calculated}% calculated · ${dataMix[u].interpretive}% interpretive</span></p>`;
    view.draw(ids, spot ? -1 : area);
    view.preview(current ?? held);
  }
  get("filters").innerHTML = groups
    .map(
      (group, i) =>
        `<div${i === 2 ? ' class="sub" hidden' : ""}><small>${titles[i]}</small>${group.map((label) => `<button data-group="${i}">${label}</button>`).join("")}</div>`,
    )
    .join("");
  input.oninput = render;
  get("reset").onclick = () => {
    chosen.forEach((s) => s.clear());
    area = -1;
    input.value = "";
    render();
  };

  // Node details replace the list inside the side panel rather than covering the map.
  function inspect(id: number, direction?: "up" | "down") {
    const n = byId.get(id)!;
    if (current && current !== id) trail.push(current);
    current = id;
    const hash = `#node=${id}${direction ? `&trace=${direction}` : ""}`;
    history.replaceState(null, "", hash);
    get("back").hidden = !trail.length;
    const inputs = predecessors.get(id)!,
      outputs = successors.get(id)!;
    const related = (title: string, ids: number[]) =>
      `<h3>${title} · ${ids.length}</h3>${list(ids.map((i) => byId.get(i)!))}`;
    let content =
      related("Inputs → this node", inputs) +
      related("This node → outputs", outputs);
    if (direction) {
      const reached = trace(id, direction).nodes;
      reached.delete(id);
      content = related(
        direction === "up" ? "All upstream nodes" : "All downstream nodes",
        [...reached],
      );
    }
    const other = document.body.dataset.page === "overview";
    const m = modelScore.get(id);
    const score = m
      ? `<div class="score"><p><b>Input support: ${m.support}</b> · score ${m.score} · rank ${m.rank} of 26</p>
        <div class="bar" role="img" aria-label="Test score ${m.test}, data score ${m.data}"><i class="t" style="width:${(m.test / 2.4).toFixed(1)}%"></i><i class="d" style="width:${(m.data / 2.4).toFixed(1)}%"></i><s style="left:${(Q1 / 2.4).toFixed(1)}%"></s><s style="left:${(Q3 / 2.4).toFixed(1)}%"></s></div>
        <p><span class="key t"></span>${m.tests} test${m.tests === 1 ? "" : "s"} → ${m.test} · <span class="key d"></span>${m.inputs} data input${m.inputs === 1 ? "" : "s"} → ${m.data}</p>
        <p>Weighted sum of scored inputs (Eq. 2, Table 6). It measures how much and how certain the information feeding the model is, not the model's accuracy. Dashed lines mark Q1 (67.25) and Q3 (129).</p></div>`
      : "";
    get("article").innerHTML =
      `<small class="u${unit(n)}">${n.unit} · #${id}</small><h2>${escape(n.label)}</h2>
    <p>${escape(n.stage)} · ${escape(n.category ?? "")}</p>
    <p>${escape(n.testClass ?? n.dataClass ?? "")} · ${n.weight ? `Certainty ${n.weight}/5` : "Unscored"} · ${inputs.length} in / ${outputs.length} out</p>
    ${score}<div class="actions">${["Direct", "Upstream", "Downstream"].map((title, i) => `<button data-trace="${["", "up", "down"][i]}" aria-pressed="${["", "up", "down"][i] === (direction ?? "")}">${title}</button>`).join("")}</div>
    <p><a href="${other ? "stages.html" : "./"}${hash}">${other ? "Show in detailed stage map →" : "Show in overview →"}</a> · <button id="copy">Copy link</button></p>${content}`;
    get("copy").onclick = async () => {
      try {
        await navigator.clipboard.writeText(location.href);
        get("copy").textContent = "Copied";
      } catch {
        get("copy").textContent = "Copy the address bar";
      }
    };
    browse.hidden = true;
    detail.hidden = false;
    detail.scrollTop = 0;
    view.preview(id);
    if (narrow.matches) get("explore").scrollIntoView({ block: "start" });
  }
  function close() {
    current = undefined;
    trail.length = 0;
    detail.hidden = true;
    browse.hidden = false;
    view.preview(held);
    history.replaceState(null, "", location.pathname + location.search);
  }
  get("close").onclick = close;
  get("back").onclick = () => {
    current = undefined;
    inspect(trail.pop()!);
  };
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && current) close();
  });
  document.addEventListener("click", (e) => {
    const button = (e.target as Element).closest("button");
    if (!button) return;
    const data = button.dataset;
    if (data.group !== undefined) {
      const set = chosen[Number(data.group)],
        label = button.textContent!;
      if (set.has(label)) set.delete(label);
      else set.add(label);
      render();
    } else if (data.area !== undefined) {
      area = area === Number(data.area) ? -1 : Number(data.area);
      if (current) close();
      render();
      if (area !== -1 && narrow.matches) get("explore").scrollIntoView();
    } else if (data.node) inspect(Number(data.node));
    else if (data.trace !== undefined && current)
      inspect(
        current,
        data.trace === "up" || data.trace === "down" ? data.trace : undefined,
      );
  });
  render();
  const params = new URLSearchParams(location.hash.slice(1));
  const start = Number(params.get("node")),
    direction = params.get("trace");
  if (byId.has(start))
    inspect(
      start,
      direction === "up" || direction === "down" ? direction : undefined,
    );
  return {
    spotlight(ids, focus, label = "") {
      spot = ids ? { ids: new Set(ids), label } : null;
      held = ids ? focus : undefined;
      if (current) close();
      render();
    },
  };
}
