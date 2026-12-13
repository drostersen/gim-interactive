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

const get = (id: string) => document.getElementById(id)!;
const input = document.querySelector("input")!;
const dialog = document.querySelector("dialog")!;
const article = document.querySelector("article")!;
const names = ["Exploration", "Geology", "Mine planning", "Metallurgy"];
const unit = (n: GimNode) => units.indexOf(n.unit);
const escape = (s: string) =>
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
const chosen = groups.map(() => new Set<string>());
let area = -1;
let current: number | undefined;
const trail: number[] = [];
const ordered = [...nodes].sort((a, b) => b.in + b.out - a.in - a.out);
const clusters = names.map((_, i) => ordered.filter((n) => unit(n) === i));

// Golden-angle packing keeps the most connected nodes near the centre.
// Coordinates stay fixed while the user changes the highlight.
const positions = new Map<number, { x: number; y: number }>();
const centres = [
  [156, 108],
  [524, 108],
  [156, 366],
  [524, 366],
];
clusters.forEach((cluster, i) => {
  const [cx, cy] = centres[i];
  cluster.forEach((n, j) => {
    const r = Math.sqrt(j / cluster.length);
    positions.set(n.id, {
      x: Math.round(cx + Math.cos(j * 2.4) * r * 133),
      y: Math.round(cy + Math.sin(j * 2.4) * r * 92),
    });
  });
});

function draw(matches: Set<number>) {
  const paths = ["", "", ""];
  for (const [s, t] of edges) {
    const a = positions.get(s)!,
      b = positions.get(t)!;
    const hot = matches.has(s) || matches.has(t);
    const cross = unit(byId.get(s)!) !== unit(byId.get(t)!);
    const bend = cross ? (a.x < b.x ? -30 : 30) : 0;
    paths[!hot ? 0 : cross ? 1 : 2] +=
      `M${a.x},${a.y}Q${(a.x + b.x) / 2 + bend},${(a.y + b.y) / 2 + bend} ${b.x},${b.y}`;
  }
  get("map").innerHTML =
    `<svg viewBox="0 0 680 524" aria-hidden="true">
    ${centres
      .map(
        ([x, y], i) => `<g class="u${i}" transform="translate(${x} ${y})">
      ${[1, 1.055, 1.11].map((k) => `<ellipse rx="${136 * k}" ry="${95 * k}"/>`).join("")}</g>`,
      )
      .join("")}
    ${paths.map((d, i) => `<path class="flow f${i}" d="${d}"/>`).join("")}
    <g id="focus"></g>
    ${clusters
      .map(
        (cluster, i) =>
          `<g class="u${i}">${cluster
            .map((n) => {
              const { x, y } = positions.get(n.id)!;
              return `<circle data-id="${n.id}" cx="${x}" cy="${y}" r="${2.7 + Math.sqrt(n.in + n.out) * 0.61}" class="${matches.has(n.id) ? "" : "dim"}"><title>${escape(n.label)}</title></circle>`;
            })
            .join("")}</g>`,
      )
      .join("")}
  </svg>` +
    clusters
      .map(
        (cluster, i) =>
          `<button class="u${i} area" data-area="${i}" aria-pressed="${area === i}" style="left:${centres[i][0] / 6.8}%;top:${(centres[i][1] + 122) / 5.24}%">${names[i]} <b>${cluster.filter((n) => matches.has(n.id)).length}</b></button>`,
      )
      .join("");
}

// Preview immediate neighbours without losing the active filters.
function preview(id?: number) {
  const focus = get("focus");
  if (!id) {
    focus.replaceChildren();
    return;
  }
  const a = positions.get(id)!;
  const links = [...predecessors.get(id)!, ...successors.get(id)!].map(
    (other) => {
      const b = positions.get(other)!;
      return `M${a.x},${a.y}L${b.x},${b.y}`;
    },
  );
  focus.innerHTML = `<path d="${links.join("")}"/><circle cx="${a.x}" cy="${a.y}" r="13"/>`;
}
for (const panel of [get("map"), get("results")]) {
  panel.onpointerover = (e) => {
    if (e.pointerType === "touch") return;
    const item = (e.target as Element).closest<HTMLElement>(
      "[data-id],[data-node]",
    );
    preview(item ? Number(item.dataset.id ?? item.dataset.node) : undefined);
  };
  panel.onpointerleave = () => preview();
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
      (area === -1 || unit(n) === area) &&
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
    area < 0 ? "" : `<button data-area="${area}">${units[area]} ×</button>`;
  draw(ids);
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
get("map").onclick = (e) => {
  const svg = get("map").querySelector("svg")!;
  if (!svg.contains(e.target as Node)) return;
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(
    svg.getScreenCTM()!.inverse(),
  );
  let distance = 12,
    nearest: number | undefined;
  for (const dot of svg.querySelectorAll<SVGCircleElement>(
    "circle[data-id]:not(.dim)",
  )) {
    const id = Number(dot.dataset.id);
    const { x, y } = positions.get(id)!;
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < distance) {
      distance = d;
      nearest = id;
    }
  }
  if (nearest) inspect(nearest);
};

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
  article.innerHTML = `<small class="u${unit(n)}">${n.unit} · #${id}</small><h2>${escape(n.label)}</h2>
    <p>${escape(n.stage)} · ${escape(n.category ?? "")}</p>
    <p>${escape(n.testClass ?? n.dataClass ?? "")} · ${n.weight ? `Certainty ${n.weight}/5` : "Unscored"} · ${inputs.length} in / ${outputs.length} out</p>
    <div class="actions">${["Direct", "Upstream", "Downstream"].map((title, i) => `<button data-trace="${["", "up", "down"][i]}" aria-pressed="${["", "up", "down"][i] === (direction ?? "")}">${title}</button>`).join("")}</div>
    <p><a href="stages.html${hash}">View on stage map ↗</a> · <button id="copy">Copy link</button></p>${content}`;
  get("copy").onclick = async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      get("copy").textContent = "Copied";
    } catch {
      get("copy").textContent = "Copy the address bar";
    }
  };
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}
get("close").onclick = () => dialog.close();
dialog.onclose = () => {
  current = undefined;
  trail.length = 0;
  history.replaceState(null, "", location.pathname + location.search);
};
get("back").onclick = () => {
  current = undefined;
  inspect(trail.pop()!);
};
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
    render();
    if (area !== -1 && matchMedia("(max-width: 900px)").matches)
      get("explore").scrollIntoView();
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
