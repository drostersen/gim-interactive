import { byId } from "./graph";
import { escape, get, type Explorer } from "./explorer";
import {
  DENSITY,
  densityError,
  models,
  Q1,
  Q3,
  stories,
  type Story,
} from "./paper";

const max = 240;
const pct = (v: number) => `${((v / max) * 100).toFixed(2)}%`;
const groupsOf = [
  ["High", `High input support · above Q3 (${Q3})`],
  ["Moderate", `Moderate · Q1 (${Q1}) to Q3 (${Q3})`],
  ["Low", `Low · below Q1 (${Q1})`],
] as const;

/** Table 6 as a ranked bar chart; each row opens the model in the node panel. */
function chart() {
  get("models").innerHTML =
    `<div class="legend-keys"><span><i class="key t"></i>Test inputs</span><span><i class="key d"></i>Data inputs</span></div>` +
    groupsOf
      .map(
        ([support, title]) =>
          `<h4>${title}</h4>` +
          models
            .filter((m) => m.support === support)
            .map((m) => {
              const n = byId.get(m.id)!;
              return `<button class="model" data-node="${m.id}" title="${escape(n.label)}: ${m.tests} tests (${m.test}) + ${m.inputs} data inputs (${m.data}) = ${m.score}">
                <span>${m.rank}. ${escape(n.label)}</span>
                <span class="track"><i class="t" style="width:${pct(m.test)}"></i><i class="d" style="width:${pct(m.data)}"></i></span>
                <b>${m.score}</b></button>`;
            })
            .join(""),
      )
      .join("");
}

const money = (v: number) =>
  `US$${Math.round(v / 1e6).toLocaleString("en-US")}M`;
const tonnes = (v: number) => `${Math.round(v).toLocaleString("en-US")} t`;

function densityWidget(actual: number) {
  const { error, estimated: e, actual: a } = densityError(actual);
  const errorPct = error * 100;
  const rows: [string, string, string, number][] = [
    [
      "Bulk density",
      `${DENSITY.assumed.toFixed(2)} t/m³`,
      `${actual.toFixed(2)} t/m³`,
      DENSITY.assumed - actual,
    ],
    [
      "Tonnage",
      `${e.tonnage.toFixed(1)} Mt`,
      `${a.tonnage.toFixed(1)} Mt`,
      e.tonnage - a.tonnage,
    ],
    [
      "Contained Cu",
      tonnes(e.contained),
      tonnes(a.contained),
      e.contained - a.contained,
    ],
    [
      "Recoverable Cu",
      tonnes(e.recoverable),
      tonnes(a.recoverable),
      e.recoverable - a.recoverable,
    ],
    [
      "Gross revenue",
      money(e.revenue),
      money(a.revenue),
      e.revenue - a.revenue,
    ],
  ];
  const diff = (i: number, v: number) => {
    const sign = v >= 0 ? "+" : "−";
    const abs = Math.abs(v);
    return (
      sign +
      [
        `${abs.toFixed(2)} t/m³`,
        `${abs.toFixed(1)} Mt`,
        tonnes(abs),
        tonnes(abs),
        money(abs),
      ][i]
    );
  };
  return `<label class="slider">Actual density <b>${actual.toFixed(2)} t/m³</b>
      <input id="rho" type="range" min="2.40" max="2.80" step="0.01" value="${actual}" aria-label="Actual bulk density" /></label>
    <table><thead><tr><th></th><th>Estimated</th><th>Actual</th><th>Over-estimate</th></tr></thead><tbody>
    ${rows.map(([name, est, act, d], i) => `<tr><th>${name}</th><td>${est}</td><td>${act}</td><td>${diff(i, d)}</td></tr>`).join("")}
    </tbody></table>
    <p class="fine">Density error ${errorPct >= 0 ? "+" : "−"}${Math.abs(errorPct).toFixed(1)}% · 100 Mt at 0.50% Cu, 85% recovery, US$8,000/t Cu (Online Resource 3). Every line scales with the density error.</p>`;
}

export function startFindings(explorer: Explorer) {
  chart();
  get("stories").innerHTML = stories
    .map(
      (s) =>
        `<button class="story-card" data-story="${s.id}"><small>Walkthrough · ${s.steps.length} steps</small><b>${s.title}</b><span>${s.summary}</span><i aria-hidden="true">Start →</i></button>`,
    )
    .join("");

  const panel = get("story");
  let story: Story | undefined;
  let step = 0;
  let actual = 2.6;

  function show() {
    if (!story) return;
    const s = story.steps[step];
    panel.hidden = false;
    panel.innerHTML = `<div class="row"><small>${story.title} · step ${step + 1} of ${story.steps.length}</small><button id="story-exit">Exit ×</button></div>
      <h3>${s.title}</h3><p>${s.text}</p>
      ${s.extra === "density" ? `<div id="density">${densityWidget(actual)}</div>` : ""}
      <div class="row steps"><button id="story-prev" ${step ? "" : "disabled"}>← Back</button>
      <span>${story.steps.map((_, i) => `<i class="${i === step ? "on" : ""}"></i>`).join("")}</span>
      <button id="story-next">${step === story.steps.length - 1 ? "Finish" : "Next →"}</button></div>`;
    explorer.spotlight(s.nodes, s.focus, `${story.title}, step ${step + 1}`);
    history.replaceState(null, "", `#story=${story.id}&step=${step + 1}`);
    get("story-exit").onclick = exit;
    get("story-prev").onclick = () => {
      step--;
      show();
    };
    get("story-next").onclick = () => {
      if (step === story!.steps.length - 1) return exit();
      step++;
      show();
    };
    const rho = document.querySelector<HTMLInputElement>("#rho");
    if (rho)
      rho.oninput = () => {
        actual = Number(rho.value);
        get("density").innerHTML = densityWidget(actual);
        const again = document.querySelector<HTMLInputElement>("#rho")!;
        again.focus();
        again.oninput = rho.oninput;
      };
  }
  function exit() {
    story = undefined;
    panel.hidden = true;
    explorer.spotlight(null);
    history.replaceState(null, "", location.pathname + location.search);
  }
  function start(id: string, at = 0) {
    story = stories.find((s) => s.id === id);
    if (!story) return;
    step = Math.min(Math.max(at, 0), story.steps.length - 1);
    show();
    panel.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  document.addEventListener("click", (e) => {
    const card = (e.target as Element).closest<HTMLElement>("[data-story]");
    if (card) start(card.dataset.story!);
  });
  document.addEventListener("keydown", (e) => {
    if (
      e.key === "Escape" &&
      story &&
      !document.querySelector("#detail:not([hidden])")
    )
      exit();
  });
  const params = new URLSearchParams(location.hash.slice(1));
  if (params.get("story"))
    start(params.get("story")!, Number(params.get("step") ?? 1) - 1);
}
