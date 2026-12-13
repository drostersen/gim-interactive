import { ClusterMap } from "./clusters";
import { get, startExplorer } from "./explorer";
import { startFindings } from "./findings";

const explorer = startExplorer(
  (inspect) => new ClusterMap(get("map"), inspect),
);
startFindings(explorer);
