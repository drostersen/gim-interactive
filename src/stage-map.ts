import { edges, predecessors, successors, units, byId } from "./graph";
import type { GimNode } from "./graph";
import type { View } from "./explorer";
import { computeLayout } from "./layout";

const names = ["Exploration", "Geology", "Mine planning", "Metallurgy"];
const mobile = matchMedia("(max-width: 900px)");
type Point = { x: number; y: number };

export class StageMap implements View {
  readonly columns = computeLayout().columns;
  private positions = new Map<number, Point>();
  private vertical = mobile.matches;
  private step = 0;
  private matches = new Set<number>();
  private selected = -1;
  private offset = 0;

  constructor(
    private viewport: HTMLElement,
    private map: HTMLElement,
    nav: HTMLElement,
    inspect: (id: number) => void,
  ) {
    const buttons =
      document.querySelectorAll<HTMLButtonElement>("[data-layout]");
    const orient = (vertical: boolean) => {
      this.vertical = vertical;
      buttons.forEach((b) =>
        b.setAttribute(
          "aria-pressed",
          String((b.dataset.layout === "vertical") === vertical),
        ),
      );
      this.draw(this.matches, this.selected);
    };
    const auto = () => orient(mobile.matches);
    mobile.addEventListener("change", auto);
    buttons.forEach(
      (b) =>
        (b.onclick = () => {
          mobile.removeEventListener("change", auto);
          orient(b.dataset.layout === "vertical");
        }),
    );
    nav.innerHTML = names
      .map(
        (name, i) =>
          `<button class="u${i}" title="Jump to ${units[i]}">${name}</button>`,
      )
      .join("");
    const jumps = nav.querySelectorAll("button");
    jumps.forEach(
      (b, i) =>
        (b.onclick = () =>
          this.jump(this.columns.findIndex((c) => c.unit === units[i]))),
    );
    viewport.onscroll = () => {
      this.offset =
        (this.vertical ? viewport.scrollTop : viewport.scrollLeft) / this.step;
      const unit = this.columns[Math.max(0, Math.round(this.offset))]?.unit;
      jumps.forEach((b, i) => b.classList.toggle("active", units[i] === unit));
    };
    jumps[0].classList.add("active");
    map.onclick = (e) => {
      if ((e.target as Element).closest("button")) return;
      const rect = map.getBoundingClientRect();
      let distance = 12,
        nearest: number | undefined;
      for (const id of this.matches) {
        const p = this.positions.get(id)!;
        const d = Math.hypot(
          e.clientX - rect.left - p.x,
          e.clientY - rect.top - p.y,
        );
        if (d < distance) {
          nearest = id;
          distance = d;
        }
      }
      if (nearest) inspect(nearest);
    };
    auto();
    new ResizeObserver(() => this.draw(this.matches, this.selected)).observe(
      viewport,
    );
  }

  inArea(n: GimNode, area: number) {
    return this.columns[area].nodes.includes(n.id);
  }

  areaLabel(area: number) {
    return this.columns[area].stage;
  }

  areaUnit(area: number) {
    return units.indexOf(this.columns[area].unit);
  }

  private jump(index: number) {
    const value = index * this.step;
    this.viewport.scrollTo(
      this.vertical ? 0 : value,
      this.vertical ? value : 0,
    );
  }

  private curve(a: Point, b: Point) {
    const mid = this.vertical ? (a.y + b.y) / 2 : (a.x + b.x) / 2;
    const controls = this.vertical
      ? `${a.x} ${mid} ${b.x} ${mid}`
      : `${mid} ${a.y} ${mid} ${b.y}`;
    return `M${a.x} ${a.y}C${controls} ${b.x} ${b.y}`;
  }

  draw(matches: Set<number>, selected: number) {
    this.matches = matches;
    this.selected = selected;
    const v = this.vertical;
    this.viewport.classList.toggle("vertical", v);
    const cross = v ? this.viewport.clientWidth : this.viewport.clientHeight;
    const gutter = v ? Math.min(124, Math.round(cross * 0.33)) : 82;
    this.step = v ? 72 : 134;
    const length = this.step * this.columns.length;
    const width = v ? cross : length,
      height = v ? length : cross;
    this.map.style.width = `${width}px`;
    this.map.style.height = `${height}px`;
    const paths = ["", "", ""];
    const dots: string[] = [];
    const labels = this.columns.map((column, i) => {
      const u = units.indexOf(column.unit);
      const start = i * this.step;
      const axis = start + this.step / 2;
      const count = column.nodes.length;
      // Wrap dense stages into parallel lines rather than shrinking touch targets.
      const available = cross - gutter - 24;
      const lines = Math.ceil(count / Math.max(1, Math.floor(available / 11)));
      const perLine = Math.ceil(count / lines);
      const spacing = Math.min(v ? 13 : 18, available / perLine);
      const middle = (cross + gutter) / 2;
      column.nodes.forEach((id, j) => {
        const n = byId.get(id)!;
        const line = Math.floor(j / perLine);
        const lineCount = Math.min(perLine, count - line * perLine);
        const along = axis + (line - (lines - 1) / 2) * 15;
        const across = Math.round(
          middle + ((j % perLine) - (lineCount - 1) / 2) * spacing,
        );
        const p = v ? { x: across, y: along } : { x: along, y: across };
        this.positions.set(id, p);
        const r = Math.min(spacing * 0.47, 3 + Math.sqrt(n.in + n.out) * 0.6);
        dots.push(
          `<circle class="u${u} ${matches.has(id) ? "" : "dim"}" data-id="${id}" cx="${p.x}" cy="${p.y}" r="${r}"><title>${n.label.replaceAll("&", "&amp;").replaceAll("<", "&lt;")}</title></circle>`,
        );
      });
      const style = v
        ? `top:${start}px;width:${gutter}px;height:${this.step}px`
        : `left:${start}px;height:${gutter}px;width:${this.step}px`;
      return `<button class="u${u}" data-area="${i}" aria-pressed="${selected === i}" style="${style}">${column.label}</button>`;
    });
    for (const [s, t] of edges) {
      const a = this.positions.get(s)!,
        b = this.positions.get(t)!;
      const layer =
        !matches.has(s) && !matches.has(t)
          ? 0
          : matches.size === this.positions.size
            ? 1
            : 2;
      paths[layer] += this.curve(a, b);
    }
    this.map.innerHTML = `<svg width="${width}" height="${height}" aria-hidden="true">
      ${paths.map((d, i) => `<path class="flow f${i}" d="${d}"/>`).join("")}
      <g id="focus"></g>${dots.join("")}</svg>${labels.join("")}`;
    this.jump(this.offset);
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
      (other) => this.curve(a, this.positions.get(other)!),
    );
    focus.innerHTML = `<path d="${links.join("")}"/><circle cx="${a.x}" cy="${a.y}" r="10"/>`;
  }
}
