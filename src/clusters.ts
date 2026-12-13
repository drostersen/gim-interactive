import { byId, edges, nodes, predecessors, successors } from "./graph";
import { escape, unit, type View } from "./explorer";
import type { GimNode } from "./graph";

const names = ["Exploration", "Geology", "Mine planning", "Metallurgy"];
const centres = [
  [156, 108],
  [524, 108],
  [156, 366],
  [524, 366],
];

/** Four operational units as clusters, most connected nodes at the centre. */
export class ClusterMap implements View {
  private positions = new Map<number, { x: number; y: number }>();
  private clusters: GimNode[][];

  constructor(
    private map: HTMLElement,
    inspect: (id: number) => void,
  ) {
    const ordered = [...nodes].sort((a, b) => b.in + b.out - a.in - a.out);
    this.clusters = names.map((_, i) => ordered.filter((n) => unit(n) === i));
    // Golden-angle packing keeps coordinates fixed while highlights change.
    this.clusters.forEach((cluster, i) => {
      const [cx, cy] = centres[i];
      cluster.forEach((n, j) => {
        const r = Math.sqrt(j / cluster.length);
        this.positions.set(n.id, {
          x: Math.round(cx + Math.cos(j * 2.4) * r * 133),
          y: Math.round(cy + Math.sin(j * 2.4) * r * 92),
        });
      });
    });
    map.onclick = (e) => {
      const svg = map.querySelector("svg")!;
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
        const { x, y } = this.positions.get(id)!;
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < distance) {
          distance = d;
          nearest = id;
        }
      }
      if (nearest) inspect(nearest);
    };
  }

  inArea(n: GimNode, area: number) {
    return unit(n) === area;
  }

  areaLabel(area: number) {
    return names[area];
  }

  areaUnit(area: number) {
    return area;
  }

  draw(matches: Set<number>, area: number) {
    const paths = ["", "", ""];
    for (const [s, t] of edges) {
      const a = this.positions.get(s)!,
        b = this.positions.get(t)!;
      const hot = matches.has(s) || matches.has(t);
      const cross = unit(byId.get(s)!) !== unit(byId.get(t)!);
      const bend = cross ? (a.x < b.x ? -30 : 30) : 0;
      paths[!hot ? 0 : cross ? 1 : 2] +=
        `M${a.x},${a.y}Q${(a.x + b.x) / 2 + bend},${(a.y + b.y) / 2 + bend} ${b.x},${b.y}`;
    }
    this.map.innerHTML =
      `<svg viewBox="0 0 680 524" aria-hidden="true">
      ${centres
        .map(
          ([x, y], i) => `<g class="u${i}" transform="translate(${x} ${y})">
        ${[1, 1.055, 1.11].map((k) => `<ellipse rx="${136 * k}" ry="${95 * k}"/>`).join("")}</g>`,
        )
        .join("")}
      ${paths.map((d, i) => `<path class="flow f${i}" d="${d}"/>`).join("")}
      <g id="focus"></g>
      ${this.clusters
        .map(
          (cluster, i) =>
            `<g class="u${i}">${cluster
              .map((n) => {
                const { x, y } = this.positions.get(n.id)!;
                return `<circle data-id="${n.id}" cx="${x}" cy="${y}" r="${2.7 + Math.sqrt(n.in + n.out) * 0.61}" class="${matches.has(n.id) ? "" : "dim"}"><title>${escape(n.label)}</title></circle>`;
              })
              .join("")}</g>`,
        )
        .join("")}
    </svg>` +
      this.clusters
        .map(
          (cluster, i) =>
            `<button class="u${i} area" data-area="${i}" aria-pressed="${area === i}" style="left:${centres[i][0] / 6.8}%;top:${(centres[i][1] + 122) / 5.24}%">${names[i]} <b>${cluster.filter((n) => matches.has(n.id)).length}</b></button>`,
        )
        .join("");
  }

  preview(id?: number) {
    const focus = this.map.querySelector("#focus");
    if (!focus) return;
    if (!id) {
      focus.replaceChildren();
      return;
    }
    const a = this.positions.get(id)!;
    const links = [...predecessors.get(id)!, ...successors.get(id)!].map(
      (other) => {
        const b = this.positions.get(other)!;
        return `M${a.x},${a.y}L${b.x},${b.y}`;
      },
    );
    focus.innerHTML = `<path d="${links.join("")}"/><circle cx="${a.x}" cy="${a.y}" r="13"/>`;
  }
}
