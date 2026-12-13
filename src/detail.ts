import { get, startExplorer } from "./explorer";
import { StageMap } from "./stage-map";

startExplorer(
  (inspect) => new StageMap(get("viewport"), get("map"), get("units"), inspect),
);
