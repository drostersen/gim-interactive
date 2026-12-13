import raw from "./data/gim.json";

export type Unit =
  | "Exploration and Development"
  | "Geology Process Optimization"
  | "Mine Plan Optimization"
  | "Metallurgical Process Optimization";

export type Tier =
  "Empirical" | "Calculated/Derived" | "Interpretive" | "Test" | "Unscored";

export interface GimNode {
  id: number;
  label: string;
  category: string | null;
  unit: Unit;
  stage: string;
  stageNum: number;
  group: string | null;
  dataClass: string | null;
  testClass: string | null;
  certainty: string | null;
  weight: number | null;
  color: string | null;
  size: number | null;
  in: number;
  out: number;
}

export interface Paper {
  authors: string;
  year: number;
  title: string;
  journal: string;
  doi: string;
  url: string;
  licence: string;
}

export interface GimMeta {
  title: string;
  shortTitle: string;
  version: string;
  units: Unit[];
  paper: Paper;
  source: string;
  nodeCount: number;
  edgeCount: number;
}

export const meta = raw.meta as unknown as GimMeta;
export const nodes = raw.nodes as GimNode[];
export const edges = raw.edges as unknown as Array<[number, number]>;

/** Palette for the four operational units. */
export const UNIT_COLORS: Record<Unit, string> = {
  "Exploration and Development": "#aa4825",
  "Geology Process Optimization": "#087b75",
  "Mine Plan Optimization": "#ac730b",
  "Metallurgical Process Optimization": "#66568e",
};

/** Palette for the certainty tiers (weights from Tables 2–3 of the paper). */
export const TIER_COLORS: Record<Tier, string> = {
  Empirical: "#1a7f4b",
  "Calculated/Derived": "#b8860b",
  Interpretive: "#b0554c",
  Test: "#2f8fa8",
  Unscored: "#9a948a",
};

export const TIER_LABELS: Record<Tier, string> = {
  Empirical: "Empirical (5)",
  "Calculated/Derived": "Calculated (3)",
  Interpretive: "Interpretive (1)",
  Test: "Test-based (1–5)",
  Unscored: "Unscored",
};

export const TIERS: Tier[] = [
  "Empirical",
  "Calculated/Derived",
  "Interpretive",
  "Test",
  "Unscored",
];

export function tierOf(node: GimNode): Tier {
  if (node.category === "Test") return "Test";
  if (node.certainty === "Empirical") return "Empirical";
  if (node.certainty === "Calculated/Derived") return "Calculated/Derived";
  if (node.certainty === "Interpretive") return "Interpretive";
  return "Unscored";
}

export const byId = new Map<number, GimNode>(nodes.map((n) => [n.id, n]));

export const successors = new Map<number, number[]>();
export const predecessors = new Map<number, number[]>();
for (const n of nodes) {
  successors.set(n.id, []);
  predecessors.set(n.id, []);
}
for (const [s, t] of edges) {
  successors.get(s)?.push(t);
  predecessors.get(t)?.push(s);
}

export const units: Unit[] = meta.units;

export const unitCounts = new Map<Unit, number>();
export const tierCounts = new Map<Tier, number>();
for (const n of nodes) {
  unitCounts.set(n.unit, (unitCounts.get(n.unit) ?? 0) + 1);
  const t = tierOf(n);
  tierCounts.set(t, (tierCounts.get(t) ?? 0) + 1);
}

export interface Trace {
  nodes: Set<number>;
  edges: Set<string>;
}

export function edgeKey(s: number, t: number): string {
  return `${s}>${t}`;
}

/** All nodes reachable from `start` (downstream) or reaching it (upstream). */
export function trace(start: number, direction: "down" | "up"): Trace {
  const next = direction === "down" ? successors : predecessors;
  const seen = new Set<number>([start]);
  const queue = [start];
  const reachedEdges = new Set<string>();
  while (queue.length) {
    const id = queue.pop() as number;
    for (const neighbour of next.get(id) ?? []) {
      if (direction === "down") reachedEdges.add(edgeKey(id, neighbour));
      else reachedEdges.add(edgeKey(neighbour, id));
      if (!seen.has(neighbour)) {
        seen.add(neighbour);
        queue.push(neighbour);
      }
    }
  }
  return { nodes: seen, edges: reachedEdges };
}

export function search(query: string, limit = 12): GimNode[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const starts: GimNode[] = [];
  const contains: GimNode[] = [];
  for (const n of nodes) {
    const label = n.label.toLowerCase();
    if (label.startsWith(q)) starts.push(n);
    else if (label.includes(q)) contains.push(n);
    if (starts.length + contains.length > 200) break;
  }
  return [...starts, ...contains]
    .sort((a, b) => b.in + b.out - (a.in + a.out))
    .slice(0, limit);
}
