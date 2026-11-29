import {defaultTiming, supportsRamp} from "./timing.mjs";
import { operationKey } from "./catalog.mjs";
import { validateOperation } from "../project/codec.mjs";
export function authorButton(
  button,
  list,
  operation,
  before,
  state,
  { forcePairBoolean = false } = {},
) {
  const next = structuredClone(button);
  if (!Array.isArray(next[list])) throw Error("Invalid action list");
  const key = operationKey(operation),
    index = next[list].findIndex((op) => operationKey(op) === key),
    existing = next[list][index];
  const pairId = existing?.pairId || crypto.randomUUID();
  const op = {
    ...defaultTiming(supportsRamp(operation, state)),
    ...existing,
    ...operation,
    id: existing?.id || operation.id || crypto.randomUUID(),
    origin: "explicit",
    pairId,
  };
  validateOperation(op);
  if (index < 0) next[list].push(op);
  else next[list][index] = op;
  if (next.type === "toggle" && next.autoGenerateOpposite) {
    const other = list === "on" ? "off" : "on",
      partnerIndex = next[other].findIndex((v) => operationKey(v) === key),
      partner = next[other][partnerIndex];
    if (
      !partner ||
      partner.origin === "generated" ||
      (forcePairBoolean && typeof op.value === "boolean")
    ) {
      const paired = {
        ...op,
        id: partner?.id || crypto.randomUUID(),
        origin: "generated",
        value:
          typeof op.value === "boolean"
            ? !op.value
            : (partner?.value ?? before),
      };
      validateOperation(paired);
      if (partnerIndex < 0) next[other].push(paired);
      else next[other][partnerIndex] = paired;
    }
  }
  return next;
}
export function authorOperation(
  project,
  {
    collection = "buttons",
    buttonId,
    list,
    operation,
    before,
    state,
    forcePairBoolean = false,
  },
) {
  return {
    ...project,
    [collection]: project[collection].map((b) =>
      b.id === buttonId
        ? authorButton(b, list, operation, before, state, { forcePairBoolean })
        : b,
    ),
  };
}
export function editOperation(
  project,
  {
    collection = "buttons",
    buttonId,
    list,
    operationId,
    value,
    before,
    forcePairBoolean = false,
  },
) {
  return {
    ...project,
    [collection]: project[collection].map((b) => {
      if (b.id !== buttonId) return b;
      const operation = b[list].find((op) => op.id === operationId);
      return operation
        ? authorButton(
            b,
            list,
            { ...operation, value },
            before ?? operation.value,
            undefined,
            { forcePairBoolean },
          )
        : b;
    }),
  };
}
export function removeOperation(project, { collection = "buttons", buttonId, list, operationId }) {
  return {
    ...project,
    [collection]: project[collection].map((b) => {
      if (b.id !== buttonId) return b;
      const removed = b[list].find((op) => op.id === operationId);
      if (!removed) return b;
      const next = {
        ...b,
        [list]: b[list].filter((op) => op.id !== operationId),
      };
      if (b.type === "toggle") {
        const other = list === "on" ? "off" : "on";
        next[other] = b[other].filter(
          (op) =>
            !(
              removed.pairId &&
              op.pairId === removed.pairId &&
              op.origin === "generated"
            ),
        );
      }
      return next;
    }),
  };
}
