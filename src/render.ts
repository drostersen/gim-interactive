import {
  TIER_COLORS,
  UNIT_COLORS,
  byId,
  edges,
  nodes,
  tierOf,
  type GimNode,
} from "./graph";
import { COLUMN_WIDTH as COL_W, type Layout } from "./layout";

export type ColorMode = "unit" | "certainty";

export interface Emphasis {
  nodes: Set<number>;
  edges: Set<string>;
}

export interface RenderState {
  hover: number | null;
  selected: number | null;
  colorMode: ColorMode;
  visible: Set<number> | null;
  emphasis: Emphasis | null;
  query: string;
}

let BG: string, INK: string, MUTED: string, accent: string;
const daylight = {...UNIT_COLORS};
const night = {
  'Exploration and Development':'#ff996b', 'Geology Process Optimization':'#5ed4c1',
  'Mine Plan Optimization':'#f0c061', 'Metallurgical Process Optimization':'#b7a6fc',
};
let palette = daylight;

function hexToRgb(hex: string): [number, number, number] {
  const value = hex.replace("#", "");
  return [
    parseInt(value.slice(0, 2), 16),
    parseInt(value.slice(2, 4), 16),
    parseInt(value.slice(4, 6), 16),
  ];
}

export function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

export function colorOf(node: GimNode, mode: ColorMode): string {
  return mode === "unit" ? palette[node.unit] : TIER_COLORS[tierOf(node)];
}

export function radiusOf(node: GimNode): number {
  return Math.min(8.5, 3.4 + Math.sqrt(node.in + node.out) * 0.62);
}

interface Transform {
  scale: number;
  tx: number;
  ty: number;
}

export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private width = 0;
  private height = 0;
  private dpr = 1;

  constructor(
    private canvas: HTMLCanvasElement,
    public layout: Layout,
  ) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas 2d context unavailable");
    this.ctx = ctx;
    this.resize();
  }

  setLayout(layout: Layout): void {
    this.layout = layout;
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    if (width === this.width && height === this.height && dpr === this.dpr) return;
    this.dpr = dpr;
    this.width = width;
    this.height = height;
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
  }

  get size(): { width: number; height: number } {
    return { width: this.width, height: this.height };
  }

  draw(view: Transform, state: RenderState): void {
    const { ctx } = this;
    const style = getComputedStyle(document.documentElement);
    palette = document.documentElement.dataset.theme === 'dark' ? night : daylight;
    BG = style.getPropertyValue('--bg').trim();
    INK = style.getPropertyValue('--ink').trim();
    MUTED = style.getPropertyValue('--muted').trim();
    accent = style.getPropertyValue('--accent').trim();
    this.resize();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, this.width, this.height);

    const { scale, tx, ty } = view;
    ctx.save();
    ctx.translate(tx, ty);
    ctx.scale(scale, scale);

    this.drawBands(view);
    this.drawStageHeaders(view);
    this.drawEdges(view, state);
    this.drawNodes(view, state);
    this.drawEmphasisLabels(view, state);

    ctx.restore();
    this.drawBandLabels(view);
  }

  private visibleViewport({ scale, tx, ty }: Transform) {
    return {
      x0: -tx / scale,
      y0: -ty / scale,
      x1: (this.width - tx) / scale,
      y1: (this.height - ty) / scale,
    };
  }

  private drawBands(view: Transform): void {
    const { ctx } = this;
    const vp = this.visibleViewport(view);
    for (const band of this.layout.bands) {
      if (band.x + band.width < vp.x0 || band.x > vp.x1) continue;
      ctx.fillStyle = rgba(palette[band.unit], 0.045);
      ctx.fillRect(band.x, band.y, band.width, band.height);
    }
  }

  /**
   * Unit names pinned to the top of the viewport, so orientation survives any
   * zoom level. Labels are truncated to the visible slice of their band.
   */
  private drawBandLabels(view: Transform): void {
    const { ctx } = this;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.font = "600 11.5px ui-sans-serif, system-ui, sans-serif";

    for (const band of this.layout.bands) {
      const x0 = band.x * view.scale + view.tx;
      const x1 = (band.x + band.width) * view.scale + view.tx;
      const left = Math.max(x0, 0);
      const right = Math.min(x1, this.width);
      if (right - left < 72) continue;

      let text: string = band.unit;
      const room = right - left - 26;
      if (ctx.measureText(text).width > room) {
        while (text.length > 3 && ctx.measureText(`${text}…`).width > room) {
          text = text.slice(0, -1);
        }
        text = `${text}…`;
      }

      // Clear the sidebar toggle on narrow screens.
      const y = this.width < 860 ? 46 : 14;
      ctx.fillStyle = palette[band.unit];
      ctx.fillRect(left + 8, y - 3, 6, 6);
      ctx.fillText(text, left + 19, y + 0.5);
    }
  }

  private drawStageHeaders(view: Transform): void {
    const columnPx = COL_W * view.scale;
    if (columnPx < 62) return;
    const { ctx } = this;
    const vp = this.visibleViewport(view);
    const size = Math.max(10.5, 11 / view.scale);
    const lineHeight = size * 1.18;
    const room = COL_W - 14;

    ctx.font = `500 ${size}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "top";

    for (const column of this.layout.columns) {
      if (column.x + COL_W < vp.x0 || column.x > vp.x1) continue;

      // Wrap the stage name to the column width, at most two lines.
      const lines: string[] = [];
      let line = "";
      for (const word of column.label.split(" ")) {
        const candidate = line ? `${line} ${word}` : word;
        if (ctx.measureText(candidate).width > room && line) {
          lines.push(line);
          line = word;
        } else {
          line = candidate;
        }
      }
      if (line) lines.push(line);
      const shown = lines.slice(0, 2);
      const clamped = shown.map((text, i) => {
        if (ctx.measureText(text).width <= room) return text;
        let cut = text;
        while (cut.length > 3 && ctx.measureText(`${cut}…`).width > room) cut = cut.slice(0, -1);
        return i === shown.length - 1 || lines.length > 2 ? `${cut}…` : cut;
      });

      const top = this.layout.headerHeight - clamped.length * lineHeight + 3;
      ctx.fillStyle = MUTED;
      clamped.forEach((text, i) => {
        ctx.fillText(text, column.x + 6, top + i * lineHeight);
      });
      ctx.fillStyle = rgba(palette[column.unit], 0.55);
      ctx.fillRect(column.x + 6, top - size * 0.75, Math.min(30, room * 0.4), 1.4);
    }
  }

  private edgePath(state: RenderState, filter: (key: string, s: number, t: number) => boolean) {
    const path = new Path2D();
    for (const [s, t] of edges) {
      const a = this.layout.pos.get(s);
      const b = this.layout.pos.get(t);
      if (!a || !b) continue;
      if (state.visible && (!state.visible.has(s) || !state.visible.has(t))) continue;
      if (!filter(`${s}>${t}`, s, t)) continue;
      const dx = (b.x - a.x) * 0.45;
      path.moveTo(a.x, a.y);
      path.bezierCurveTo(a.x + dx, a.y, b.x - dx, b.y, b.x, b.y);
    }
    return path;
  }

  private drawEdges(view: Transform, state: RenderState): void {
    const { ctx } = this;
    const scale = view.scale;
    const emphasized = state.emphasis?.edges;
    const hasEmphasis = emphasized && emphasized.size > 0;

    // Dimmed base layer: everything that is not part of the current emphasis.
    const baseAlpha = hasEmphasis ? 0.07 : state.visible ? 0.16 : 0.13;
    const base = this.edgePath(state, (key) => !hasEmphasis || !emphasized!.has(key));
    ctx.strokeStyle = rgba(MUTED, baseAlpha);
    ctx.lineWidth = Math.max(0.5, 0.9 / scale);
    ctx.stroke(base);

    if (hasEmphasis) {
      // A trace can light up most of the graph; thin it out as the set grows.
      const strength = Math.min(0.75, Math.max(0.16, 700 / emphasized!.size));
      const hot = this.edgePath(state, (key) => emphasized!.has(key));
      ctx.strokeStyle = rgba(accent, strength);
      ctx.lineWidth = Math.max(0.7, (0.9 + strength) / scale);
      ctx.stroke(hot);
    }

    // Hover edges ride on top.
    if (state.hover !== null && !hasEmphasis) {
      const hover = state.hover;
      const hot = this.edgePath(
        state,
        (_key, s, t) => s === hover || t === hover,
      );
      ctx.strokeStyle = rgba(accent, 0.6);
      ctx.lineWidth = Math.max(0.9, 1.3 / scale);
      ctx.stroke(hot);
    }
  }

  private drawNodes(view: Transform, state: RenderState): void {
    const { ctx } = this;
    const scale = view.scale;
    const vp = this.visibleViewport(view);
    const pad = 24 / scale;
    const emphasized = state.emphasis?.nodes;
    const focus = emphasized ?? (state.hover !== null ? new Set([state.hover]) : null);

    for (const node of nodes) {
      const p = this.layout.pos.get(node.id);
      if (!p) continue;
      if (p.x < vp.x0 - pad || p.x > vp.x1 + pad || p.y < vp.y0 - pad || p.y > vp.y1 + pad) {
        continue;
      }
      if (state.visible && !state.visible.has(node.id)) continue;

      const dim = focus ? !focus.has(node.id) : false;
      const r = Math.max(radiusOf(node), 1.6 / scale);
      const fill = colorOf(node, state.colorMode);

      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = dim ? rgba(fill, 0.22) : fill;
      ctx.fill();
      if (!dim && scale > 0.3) {
        ctx.lineWidth = Math.max(0.4, 0.7 / scale);
        ctx.strokeStyle = rgba("#1d1a17", 0.22);
        ctx.stroke();
      }

      if (node.id === state.selected || node.id === state.hover) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, r + Math.max(2, 2.5 / scale), 0, Math.PI * 2);
        ctx.strokeStyle = node.id === state.selected ? INK : rgba("#b4462c", 0.9);
        ctx.lineWidth = Math.max(1, 1.6 / scale);
        ctx.stroke();
      }
    }

    // Node labels appear at reading zoom, decluttered column by column.
    if (scale < 0.85) return;
    const size = 10.5;
    const room = COL_W - 34;
    const gap = size * 1.2;
    ctx.font = `500 ${size}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";

    for (const column of this.layout.columns) {
      if (column.x + COL_W < vp.x0 || column.x > vp.x1) continue;
      let lastY = -Infinity;
      for (const id of column.nodes) {
        const node = byId.get(id);
        const p = this.layout.pos.get(id);
        if (!node || !p) continue;
        if (p.y < vp.y0 - pad || p.y > vp.y1 + pad) continue;
        if (state.visible && !state.visible.has(id)) continue;
        if (focus && !focus.has(id)) continue;
        if (p.y - lastY < gap) continue;
        lastY = p.y;
        const text = this.truncate(node.label, room);
        const x = p.x + radiusOf(node) + 3;
        ctx.lineWidth = Math.max(1.4, 2 / scale);
        ctx.strokeStyle = rgba(BG, 0.9);
        ctx.strokeText(text, x, p.y);
        ctx.fillStyle = rgba(INK, 0.88);
        ctx.fillText(text, x, p.y);
      }
    }
  }

  private drawEmphasisLabels(view: Transform, state: RenderState): void {
    const { ctx } = this;
    // Below reading zoom, emphasis labels carry the information; above it the
    // base label pass already writes every visible label.
    const readingZoom = view.scale >= 0.85;
    const ids = new Set<number>();
    if (state.emphasis && !readingZoom) for (const id of state.emphasis.nodes) ids.add(id);
    if (state.selected !== null) ids.add(state.selected);
    if (state.hover !== null) ids.add(state.hover);
    if (!ids.size) return;

    const size = Math.min(15, Math.max(11, 12 / view.scale));
    const limit = Math.max(30, Math.min(ids.size, 220));

    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    let drawn = 0;

    for (const id of ids) {
      if (drawn++ > limit) break;
      const node = byId.get(id);
      const p = this.layout.pos.get(id);
      if (!node || !p) continue;
      const r = radiusOf(node) + 4;
      const maxWidth = 190 / view.scale;

      ctx.font = `${id === state.selected ? 600 : 500} ${size}px ui-sans-serif, system-ui, sans-serif`;
      const text = this.truncate(node.label, maxWidth);

      ctx.lineWidth = Math.max(2, 2.6 / view.scale);
      ctx.strokeStyle = rgba(BG, 0.92);
      ctx.strokeText(text, p.x + r, p.y);
      ctx.fillStyle = INK;
      ctx.fillText(text, p.x + r, p.y);
    }
  }

  private truncate(text: string, maxWidth: number): string {
    const { ctx } = this;
    if (ctx.measureText(text).width <= maxWidth) return text;
    let cut = text;
    while (cut.length > 4 && ctx.measureText(`${cut}…`).width > maxWidth) {
      cut = cut.slice(0, -1);
    }
    return `${cut}…`;
  }
}
