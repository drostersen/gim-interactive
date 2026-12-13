import { nodes, predecessors, successors, type Unit, units } from "./graph";

export interface Column {
  key: string;
  unit: Unit;
  stage: string;
  /** Stage name without its numeric prefix. */
  label: string;
  x: number;
  nodes: number[];
}

export interface Band {
  unit: Unit;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Layout {
  columns: Column[];
  bands: Band[];
  pos: Map<number, { x: number; y: number }>;
  width: number;
  height: number;
  /** World y where the stage headers sit. */
  headerHeight: number;
}

const PAD_X = 90;
const PAD_Y = 92;
const COL_W = 232;
const COL_DOT_INSET = 18;
const SPACING = 26;
const BAND_GAP = 84;

/** "3. Drill Processing" -> { num: 3, label: "Drill Processing" } */
function splitStage(stage: string): { num: number; label: string } {
  const match = /^(\d+)\.\s*(.*)$/.exec(stage);
  return match
    ? { num: Number(match[1]), label: match[2] }
    : { num: 999, label: stage };
}

/** One column per stage, in stage order, grouped by operational unit. */
function buildColumns(): Column[] {
  const columns: Column[] = [];
  for (const unit of units) {
    const stages = new Map<string, number[]>();
    for (const node of nodes) {
      if (node.unit !== unit) continue;
      const list = stages.get(node.stage) ?? [];
      list.push(node.id);
      stages.set(node.stage, list);
    }
    const ordered = [...stages.entries()].sort((a, b) => {
      const sa = splitStage(a[0]);
      const sb = splitStage(b[0]);
      return sa.num - sb.num || sa.label.localeCompare(sb.label);
    });
    for (const [stage, ids] of ordered) {
      columns.push({
        key: `${unit}|${stage}`,
        unit,
        stage,
        label: splitStage(stage).label,
        x: 0,
        nodes: ids.sort((a, b) => a - b),
      });
    }
  }
  return columns;
}

function neighboursOf(id: number): number[] {
  return [...(successors.get(id) ?? []), ...(predecessors.get(id) ?? [])];
}

/**
 * Stage columns, left to right, with a barycentre sweep to reduce edge
 * crossings. The result mirrors the paper's map: exploration on the left,
 * mining in the middle, metallurgy on the right.
 */
export function computeLayout(): Layout {
  const columns = buildColumns();
  const pos = new Map<number, { x: number; y: number }>();

  const byUnit = new Map<Unit, Column[]>();
  for (const column of columns) {
    const list = byUnit.get(column.unit) ?? [];
    list.push(column);
    byUnit.set(column.unit, list);
  }

  // ------------------------------------------------------------- x positions
  let cursorX = PAD_X;
  const bands: Band[] = [];
  for (const unit of units) {
    const unitColumns = byUnit.get(unit) ?? [];
    const startX = cursorX;
    for (const column of unitColumns) {
      column.x = cursorX;
      cursorX += COL_W;
    }
    bands.push({
      unit,
      x: startX,
      y: 0,
      width: cursorX - startX,
      height: 1,
    });
    cursorX += BAND_GAP;
  }

  // ------------------------------------------------------------- y positions
  const tallest = Math.max(...columns.map((c) => c.nodes.length), 1);
  const centerY = PAD_Y + (tallest * SPACING) / 2;

  for (const column of columns) {
    const count = column.nodes.length;
    column.nodes.forEach((id, i) => {
      pos.set(id, {
        // Dots sit on the left edge of the column so the label has the whole
        // column width to itself.
        x: column.x + COL_DOT_INSET,
        y: centerY + (i - (count - 1) / 2) * SPACING,
      });
    });
  }

  // --------------------------------------------------------- crossing reduction
  for (let pass = 0; pass < 4; pass++) {
    const sequence = pass % 2 === 0 ? columns : [...columns].reverse();
    for (const column of sequence) {
      const desired = new Map<number, number>();
      for (const id of column.nodes) {
        const current = pos.get(id)!.y;
        const neighbours = neighboursOf(id).filter((other) => pos.has(other));
        if (!neighbours.length) {
          desired.set(id, current);
          continue;
        }
        desired.set(
          id,
          neighbours.reduce((sum, other) => sum + pos.get(other)!.y, 0) /
            neighbours.length,
        );
      }

      const sorted = [...column.nodes].sort(
        (a, b) => desired.get(a)! - desired.get(b)! || a - b,
      );
      const mean =
        sorted.reduce((sum, id) => sum + desired.get(id)!, 0) / sorted.length;
      const start = mean - ((sorted.length - 1) / 2) * SPACING;
      sorted.forEach((id, i) => {
        pos.get(id)!.y = start + i * SPACING;
      });
      column.nodes = sorted;
    }
  }

  // ---------------------------------------------------------------- frame
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pos.values()) {
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const shift = PAD_Y - minY;
  for (const p of pos.values()) p.y += shift;

  const width = cursorX - BAND_GAP + PAD_X;
  for (const band of bands) {
    band.y = PAD_Y - 12;
    band.height = maxY + shift - band.y + 24;
  }

  return {
    columns,
    bands,
    pos,
    width,
    height: maxY + shift + 60,
    headerHeight: PAD_Y,
  };
}

export const COLUMN_WIDTH = COL_W;
