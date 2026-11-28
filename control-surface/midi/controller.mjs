import { createMidiInputs } from "./inputs.mjs";
import { createMidiLearn } from "./learn.mjs";
import { createMidiPlayback } from "./playback.mjs";
import {
  operationFor,
  targetAvailable,
  sourceKey,
  defaultRange,
  effectiveRange,
} from "./mappings.mjs";
import { mountMidiView } from "./view.mjs";

export function mountMidi({
  getProject,
  editProject,
  store,
  actionHistory,
  executor,
  blocked,
  onError,
}) {
  const getState = store.getState;
  let ports = { status: "idle", inputs: [] },
    view;
  const available = (ref) => targetAvailable(ref, getProject(), getState());
  const playback = createMidiPlayback({
    getMappings: () => getProject().midiMappings,
    isAvailable: (ref) => !blocked() && available(ref),
    rangeFor: ({ ref, range }) =>
      effectiveRange(range, defaultRange(ref, getState())),
    pressButton: (id) => executor.press(id),
    writeTarget: (ref, value, owned) =>
      actionHistory.runEdit((edit) => {
        if (!owned()) return;
        const op = operationFor(ref, value);
        executor.takeManual(op);
        return edit.operation(op, owned);
      }),
    onError,
  });
  const learn = createMidiLearn({ getProject, getState, editProject });
  const inputs = createMidiInputs({
    requestAccess: (options) => navigator.requestMIDIAccess(options),
    preferences: localStorage,
    onPorts: (next) => {
      ports = next;
      view?.render();
    },
    onDisconnect: playback.forgetPort,
    onSample: (sample) => {
      if (blocked()) return;
      const draft = learn.snapshot();
      if (draft.mode === "learning") {
        if (
          !draft.source ||
          sourceKey(draft.source) !== sourceKey(sample.source)
        ) {
          learn.sample(sample);
          view.render();
        }
      } else playback.receive(sample);
    },
  });
  view = mountMidiView({
    getProject,
    getState,
    editProject,
    learn,
    inputs,
    getPorts: () => ports,
    available,
    onError,
    onLearn: () => playback.reset(),
    blocked,
  });
  if (inputs.hasEnabled()) inputs.connect();
  return {
    ...view,
    refreshMappings: playback.refreshMappings,
    reset() {
      playback.reset();
      learn.discard();
      view.close();
    },
    dispose() {
      inputs.dispose();
      playback.reset();
      view.dispose();
    },
  };
}
