import fs from "node:fs";
import { normalizeState } from "../../control-surface/host/adapter.mjs";
const raw = JSON.parse(
  fs.readFileSync(new URL("../fixtures/host/snapshot.json", import.meta.url)),
).state;
export const state = () => normalizeState(structuredClone(raw), 1, 1);
