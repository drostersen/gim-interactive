import { ClusterMap } from "./clusters";
import { get, startExplorer } from "./explorer";

startExplorer((inspect) => new ClusterMap(get("map"), inspect));
