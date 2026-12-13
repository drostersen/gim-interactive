#!/usr/bin/env python3
"""Convert the GiM Map database (Online Resource 1) into the JSON the app loads.

Input : papers/GiM-Map_database_v2_OR1.xlsx   (Marín et al. 2026, CC BY 4.0)
Output: src/data/gim.json

Notes
-----
The published workbook's `Weight` column is an =INDEX(#REF!,...) lookup into a
sheet that did not survive publication, so it evaluates to 0 for every node.
Weights are therefore rebuilt here from Tables 2 and 3 of the paper:

  data classes (Table 2)   Empirical 5 | Calculated/Derived 3 | Interpretive 1
  test classes (Table 3)   Highly Robust Empirical 5 | Empirical 4 |
                           Semi-Quantitative / Multi-Step 3 |
                           Field-Controlled Test 2 | Interpretive / Mixed 1

'Empirical' is a label in both schemes, so tests are disambiguated by
Category == 'Test'.
"""

import json
import pathlib
import sys

import openpyxl

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "papers" / "GiM-Map_database_v2_OR1.xlsx"
OUT = ROOT / "src" / "data" / "gim.json"

UNITS = [
    "Exploration and Development",
    "Geology Process Optimization",
    "Mine Plan Optimization",
    "Metallurgical Process Optimization",
]

DATA_WEIGHTS = {"Empirical": 5, "Calculated/Derived": 3, "Interpretive": 1}
TEST_WEIGHTS = {
    "Highly Robust Empirical": 5,
    "Empirical": 4,
    "Semi-Quantitative / Multi-Step": 3,
    "Field-Controlled Test": 2,
    "Interpretive / Mixed": 1,
}


def rows(sheet):
    header = [c.value for c in next(sheet.iter_rows(min_row=1, max_row=1))]
    for row in sheet.iter_rows(min_row=2, values_only=True):
        yield dict(zip(header, row))


def clean(value):
    if value is None:
        return None
    if isinstance(value, str):
        value = value.strip()
        return value or None
    return value


def main():
    if not SRC.exists():
        sys.exit(f"missing {SRC}")

    wb = openpyxl.load_workbook(SRC, data_only=True)
    nodes, edges = [], []
    in_deg, out_deg = {}, {}

    for r in rows(wb["Nodes"]):
        nid = int(clean(r["Id"]))
        category = clean(r["Category"])
        scoring = clean(r["Scoring_Class"])
        if category == "Test":
            weight = TEST_WEIGHTS.get(scoring)
        else:
            weight = DATA_WEIGHTS.get(scoring)

        stage = clean(r["Stage"])
        stage_num = int(stage.split(".")[0]) if stage and stage[0].isdigit() else 999

        nodes.append(
            {
                "id": nid,
                "label": clean(r["Label"]),
                "category": category,
                "unit": clean(r["Main Activity"]),
                "stage": stage,
                "stageNum": stage_num,
                "group": clean(r["Data"]),
                "dataClass": clean(r["Data_Classification"]),
                "testClass": clean(r["Test_Classification"]),
                "certainty": scoring,
                "weight": weight,
                "color": clean(r["Color"]),
                "size": round(float(r["Size"]), 2) if r["Size"] is not None else None,
            }
        )

    for r in rows(wb["Edges"]):
        s, t = int(clean(r["Source"])), int(clean(r["Target"]))
        edges.append([s, t])
        out_deg[s] = out_deg.get(s, 0) + 1
        in_deg[t] = in_deg.get(t, 0) + 1

    for n in nodes:
        n["in"] = in_deg.get(n["id"], 0)
        n["out"] = out_deg.get(n["id"], 0)

    nodes.sort(key=lambda n: n["id"])
    edges.sort()

    payload = {
        "meta": {
            "title": "Geological Information in the Mining Value Chain Map (GiM Map)",
            "shortTitle": "GiM Map",
            "version": "v.MME (database version 2, Online Resource 1)",
            "units": UNITS,
            "paper": {
                "authors": "Marín C., Barker S.L.L., Harraden C.L., Heagy L.J., Grema H.M., Rutley A.J.",
                "year": 2026,
                "title": "Mapping Geological Information Flow in the Mining Value Chain: "
                "Strengthening Downstream Decision-Making with Robust Orebody Knowledge",
                "journal": "Mining, Metallurgy & Exploration",
                "doi": "10.1007/s42461-026-01765-z",
                "url": "https://doi.org/10.1007/s42461-026-01765-z",
                "licence": "CC BY 4.0",
            },
            "source": "Node and edge lists from Online Resource 1 of the paper.",
            "nodeCount": len(nodes),
            "edgeCount": len(edges),
        },
        "nodes": nodes,
        "edges": edges,
    }

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, separators=(",", ":"), ensure_ascii=False))
    print(
        f"{OUT.relative_to(ROOT)}: {len(nodes)} nodes, {len(edges)} edges, "
        f"{OUT.stat().st_size / 1024:.0f} KB"
    )


if __name__ == "__main__":
    main()
