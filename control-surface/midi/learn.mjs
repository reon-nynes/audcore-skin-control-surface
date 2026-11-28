import { sourceKey, targetKey, defaultRange } from "./mappings.mjs";

export function createMidiLearn({ getProject, editProject, getState }) {
  const empty = () => ({
    mode: "idle",
    source: null,
    targets: [],
    conflicts: [],
    message: "",
  });
  let draft = empty();
  function finish(confirmed = false) {
    if (!["learning", "review", "warning"].includes(draft.mode)) return;
    const { source, targets } = draft;
    if (!source || !targets.length) {
      draft = {
        ...empty(),
        message: !source
          ? "Move a MIDI control"
          : "Touch a mixer or surface control",
      };
      return;
    }
    const key = sourceKey(source),
      mappings = getProject().midiMappings;
    const existing = mappings.find((m) => sourceKey(m.source) === key);
    const known = new Set(existing?.targets.map((t) => targetKey(t.ref)));
    const extra = targets.filter((t) => !known.has(targetKey(t.ref)));
    const conflicts = [];
    for (const { ref } of extra) {
      const sources = mappings
        .filter(
          (m) =>
            sourceKey(m.source) !== key &&
            m.targets.some((t) => targetKey(t.ref) === targetKey(ref)),
        )
        .map((m) => m.source);
      if (sources.length) conflicts.push({ ref, sources });
    }
    if (
      conflicts.length &&
      (!confirmed ||
        JSON.stringify(conflicts) !== JSON.stringify(draft.conflicts))
    ) {
      draft = { ...draft, mode: "warning", conflicts };
      return;
    }
    if (extra.length)
      editProject((p) => ({
        ...p,
        midiMappings: existing
          ? p.midiMappings.map((m) =>
              sourceKey(m.source) === key
                ? { ...m, targets: [...m.targets, ...extra] }
                : m,
            )
          : [...p.midiMappings, { source, targets: extra }],
      }));
    draft = { ...empty(), source };
  }
  return {
    snapshot: () => draft,
    start() {
      draft = { ...empty(), mode: "learning" };
    },
    sample({ source }) {
      if (draft.mode === "learning") draft = { ...draft, source };
    },
    touch(ref) {
      if (draft.mode !== "learning") return false;
      if (!draft.targets.some((t) => targetKey(t.ref) === targetKey(ref))) {
        draft = {
          ...draft,
          targets: [
            ...draft.targets,
            { ref, range: defaultRange(ref, getState()) },
          ],
        };
      }
      return true;
    },
    stop: () => finish(),
    confirm() {
      if (draft.mode === "warning") finish(true);
    },
    back() {
      if (draft.mode === "warning")
        draft = { ...draft, mode: "review", conflicts: [] };
    },
    removeTarget(ref) {
      draft = {
        ...draft,
        targets: draft.targets.filter(
          (t) => targetKey(t.ref) !== targetKey(ref),
        ),
      };
    },
    discard() {
      draft = empty();
    },
  };
}
