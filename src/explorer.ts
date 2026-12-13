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

/** A map that the shared filters and node panel drive. */
export interface View {
  draw(matches: Set<number>, area: number): void;
  preview(id?: number): void;
  inArea(n: GimNode, area: number): boolean;
  areaLabel(area: number): string;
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
const groups = [
  [...Object.keys(roles), "Other"],
  [...Object.values(classes), "Unscored"],
];
const narrow = matchMedia("(max-width: 900px)");

export function startExplorer(create: (inspect: (id: number) => void) => View) {
  const input = document.querySelector<HTMLInputElement>("#explore input")!;
  const browse = get("browse");
  const detail = get("detail");
  const chosen = groups.map(() => new Set<string>());
  let area = -1;
  let current: number | undefined;
  const trail: number[] = [];
  const ordered = [...nodes].sort((a, b) => b.in + b.out - a.in - a.out);
  const view = create((id) => inspect(id));

  // Hovering previews a node; leaving falls back to the selected node.
  for (const panel of [get("map"), get("explore")]) {
    panel.onpointerover = (e) => {
      if (e.pointerType === "touch") return;
      const item = (e.target as Element).closest<HTMLElement>(
        "[data-id],[data-node]",
      );
      view.preview(
        item ? Number(item.dataset.id ?? item.dataset.node) : current,
      );
    };
    panel.onpointerleave = () => view.preview(current);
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
    const filtered = ordered.filter(
      (n) =>
        (area === -1 || view.inArea(n, area)) &&
        (!chosen[0].size || chosen[0].has(role(n))) &&
        (!chosen[1].size || chosen[1].has(classification(n))) &&
        `${n.label} ${n.stage}`.toLowerCase().includes(q),
    );
    const ids = new Set(filtered.map((n) => n.id));
    const count = edges.filter(([s, t]) => ids.has(s) || ids.has(t)).length;
    get("summary").textContent =
      `${ids.size} nodes · ${count.toLocaleString("en-US")} connections in or out`;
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
    get("areas").innerHTML =
      area < 0
        ? ""
        : `<button data-area="${area}">${escape(view.areaLabel(area))} ×</button>`;
    view.draw(ids, area);
    view.preview(current);
  }
  get("filters").innerHTML = groups
    .map(
      (group, i) =>
        `<div><small>${i ? "Data class" : "Node type"}</small>${group.map((label) => `<button data-group="${i}">${label}</button>`).join("")}</div>`,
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
    get("article").innerHTML =
      `<small class="u${unit(n)}">${n.unit} · #${id}</small><h2>${escape(n.label)}</h2>
    <p>${escape(n.stage)} · ${escape(n.category ?? "")}</p>
    <p>${escape(n.testClass ?? n.dataClass ?? "")} · ${n.weight ? `Certainty ${n.weight}/5` : "Unscored"} · ${inputs.length} in / ${outputs.length} out</p>
    <div class="actions">${["Direct", "Upstream", "Downstream"].map((title, i) => `<button data-trace="${["", "up", "down"][i]}" aria-pressed="${["", "up", "down"][i] === (direction ?? "")}">${title}</button>`).join("")}</div>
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
    view.preview();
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
}
