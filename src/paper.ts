// Findings from Marín et al. (2026), recomputed from Online Resource 1.
import { byId, edges, nodes, units } from "./graph";

/** The 26 models evaluated in Table 6. */
const MODEL_IDS = [
  384, 381, 113, 229, 464, 198, 362, 213, 95, 247, 170, 187, 218, 93, 92, 100,
  89, 94, 101, 207, 88, 91, 99, 97, 98, 118,
];

export type Support = "High" | "Moderate" | "Low";
export interface ModelScore {
  id: number;
  rank: number;
  test: number;
  data: number;
  tests: number;
  inputs: number;
  score: number;
  support: Support;
}

// Eq. 2: weighted sum of incoming tests and data inputs.
// Incoming nodes without a test or data class carry weight 0.
const raw = MODEL_IDS.map((id) => {
  let test = 0,
    data = 0,
    tests = 0,
    inputs = 0;
  for (const [s, t] of edges) {
    if (t !== id) continue;
    const n = byId.get(s)!;
    if (!n.weight) continue;
    if (n.category === "Test") {
      test += n.weight;
      tests++;
    } else {
      data += n.weight;
      inputs++;
    }
  }
  return { id, test, data, tests, inputs, score: test + data };
}).sort((a, b) => b.score - a.score);

// Quartiles as in the paper (inclusive method, Q1 = 67.25, Q3 = 129).
function quartile(p: number) {
  const s = raw.map((m) => m.score).sort((a, b) => a - b);
  const i = (s.length - 1) * p,
    f = Math.floor(i);
  return s[f] + (i - f) * ((s[f + 1] ?? s[f]) - s[f]);
}
export const Q1 = quartile(0.25),
  Q3 = quartile(0.75);
export const models: ModelScore[] = raw.map((m, i) => ({
  ...m,
  rank: i + 1,
  support: m.score > Q3 ? "High" : m.score < Q1 ? "Low" : "Moderate",
}));
export const modelScore = new Map(models.map((m) => [m.id, m]));

/** Share of empirical, calculated and interpretive data nodes per unit (§4.1, Fig. 5). */
export const dataMix = units.map((u) => {
  const data = nodes.filter(
    (n) =>
      n.unit === u &&
      n.category !== "Test" &&
      ["Empirical", "Calculated/Derived", "Interpretive"].includes(
        n.dataClass ?? "",
      ),
  );
  const pct = (c: string) =>
    Math.round(
      (100 * data.filter((n) => n.dataClass === c).length) / data.length,
    );
  return {
    empirical: pct("Empirical"),
    calculated: pct("Calculated/Derived"),
    interpretive: pct("Interpretive"),
  };
});

/** Short descriptions of the four operational units, after §3.2. */
export const unitNotes = [
  "Mapping, geophysics, geochemistry and drilling produce the assay, logging, hyperspectral, geotechnical and environmental datasets every later model depends on. Most datasets here are generated rather than combined.",
  "Collected data become 3D orebody models. Structural, lithological, alteration and ore models define the domains for estimation, and the resource block model aggregates them. Domaining is the pivotal interpretive step: errors here propagate downstream.",
  "Models become design decisions: block models feed bench heights, drill layouts, blast design and daily sequences. Blasthole assays, fragmentation and sensor data refine ore–waste boundaries and are reconciled against production.",
  "Ore hardness, clays and mineralogy set comminution energy, flotation recovery, reagent use and concentrate quality. Net Smelter Return is where data quality is finally expressed in money.",
];

/** Bulk-density error example (§5.1, Table 7, Online Resource 3). */
export const DENSITY = {
  tonnage: 100, // Mt at the assumed density (V ≈ 37.3 Mm³)
  assumed: 2.68,
  grade: 0.005,
  recovery: 0.85,
  price: 8000, // US$/t Cu
};
export function densityError(actual: number) {
  const { assumed, grade, recovery, price } = DENSITY;
  // As in Table 7, the relative error is rounded to 0.1% and every
  // downstream quantity scales by it.
  const error = Math.round((1000 * (assumed - actual)) / assumed) / 1000;
  const row = (scale: number) => {
    const tonnage = DENSITY.tonnage * scale;
    const contained = tonnage * 1e6 * grade;
    const recoverable = contained * recovery;
    return { tonnage, contained, recoverable, revenue: recoverable * price };
  };
  return { error, estimated: row(1), actual: row(1 - error) };
}

export interface Step {
  title: string;
  text: string;
  nodes: number[];
  focus?: number;
  extra?: "density";
}
export interface Story {
  id: string;
  title: string;
  summary: string;
  steps: Step[];
}

const downstream = (ids: number[]) => [
  ...new Set(edges.filter(([s]) => ids.includes(s)).map(([, t]) => t)),
];
const inStages = (ids: number[], stages: number[]) =>
  ids.filter((id) => stages.includes(byId.get(id)!.stageNum));

const densityOut = downstream([118]);
const densityTwo = downstream(densityOut);

export const stories: Story[] = [
  {
    id: "density",
    title: "A 3% density error",
    summary:
      "The least-supported model in the map feeds tonnage, metal and revenue. Follow the error downstream.",
    steps: [
      {
        title: "How density is measured",
        text: "Density tests are collected opportunistically from competent, less altered core, so fractured and altered zones are under-sampled. A deposit may have tens of thousands of assays but only dozens of density measurements.",
        nodes: [7, 461, 508, 459, 46],
        focus: 7,
      },
      {
        title: "The Density Model scores lowest of all 26 models",
        text: "With 7 incoming connections, one test and four scored data inputs, it has an input-support score of 20 (rank 26 of 26), yet density is as important as grade for contained metal.",
        nodes: [118, 7, 88, 107, 459, 461, 504, 508],
        focus: 118,
      },
      {
        title: "Straight into the block models",
        text: "The Density Model feeds the long-term resource, mining, short-term and dynamic block models, as well as throughput and flotation inputs in the plant.",
        nodes: [118, ...densityOut],
        focus: 118,
      },
      {
        title: "Tonnage, metal and revenue",
        text: "Assume 2.68 t/m³ when the true density is 2.60 t/m³: a 3% error in a 100 Mt, 0.50% Cu orebody. Drag the slider to change the actual density.",
        nodes: [118, ...densityOut, ...inStages(densityTwo, [12, 20, 30])],
        focus: 118,
        extra: "density",
      },
      {
        title: "Beyond the resource: waste and tailings",
        text: "Density also sets handled volumes. A 3.7% error can add about 1.5 Mm³ of material, pushing tailings facilities beyond design capacity. The paper argues density deserves the same sampling rigour and QA/QC as assays.",
        nodes: [
          118,
          ...inStages(densityTwo, [19, 25]),
          ...nodes.filter((n) => n.stageNum === 25).map((n) => n.id),
        ],
        focus: 118,
      },
    ],
  },
  {
    id: "hyperspectral",
    title: "Hyperspectral data across the chain",
    summary:
      "One VNIR–SWIR scan at the drill core supports domaining, clay models, blasting, ML/ARD and flotation (Fig. 4, A–F).",
    steps: [
      {
        title: "A · Logging and domaining",
        text: "VNIR–SWIR spectra from drill core and chips identify clays, carbonates, sulfates and iron oxides that are hard to see by eye or assay. Uncalibrated, they are good enough for logging and alteration vectoring.",
        nodes: [27, 67, 68, 89, 107, 109, 135],
        focus: 27,
      },
      {
        title: "B–C · Calibrated mineralogy and clay models",
        text: "Calibrated against XRD or SEM mineralogy on the same samples, spectra become mineral abundances in wt.%. These feed the Clays and Calculated Mineralogical models and the long- and short-term block models.",
        nodes: [27, 525, 526, 94, 100, 163, 208, 113, 213, 126],
        focus: 526,
      },
      {
        title: "D · Grade control and blasting",
        text: "Scans of blasthole and RC samples update the short-term model. Clay maps help delineate blasting domains and reduce fines, oversize and dilution, once proxies are calibrated against UCS or point-load tests.",
        nodes: [347, 307, 152, 153, 206, 213, 276, 188, 225],
        focus: 347,
      },
      {
        title: "E · Water and acid rock drainage",
        text: "Clay and alteration patterns indicate permeability for hydrogeological models. Distinguishing calcite and dolomite from Fe-Mn carbonates refines neutralisation potential for ML/ARD models.",
        nodes: [27, 248, 247, 92, 357, 362, 358, 359, 447],
        focus: 362,
      },
      {
        title: "F · Plant performance",
        text: "Calibrated clay content and type feed throughput, recovery and acid or lime consumption models, so operators can blend and route ore ahead of time. The value shows up in recovery, concentrate quality and NSR.",
        nodes: [
          526, 366, 367, 374, 381, 384, 382, 383, 464, 394, 395, 407, 441,
        ],
        focus: 384,
      },
    ],
  },
];
