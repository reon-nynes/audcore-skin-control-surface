import { createMidiInputs } from "./inputs.mjs";
import { createMidiLearn } from "./learn.mjs";
import { createMidiPlayback } from "./playback.mjs";
import { readOperationValue } from "../operations/catalog.mjs";
import {
  operationFor,
  targetAvailable,
  sourceKey,
  defaultRange,
  effectiveRange,
} from "./mappings.mjs";
import { mountMidiView } from "./view.mjs";

export function liveSourceKey(source) {
  return `${source.portId}:${source.channel}:${source.family}:${source.number}`;
}

export function mountMidi({
  getProject,
  editProject,
  store,
  actionHistory,
  executor,
  blocked,
  onError,
  onContinuousPreview = () => {},
  getWindowState = () => null,
  onWindowChange = () => {},
}) {
  const getState = store.getState;
  let ports = { status: "idle", inputs: [] },
    view,
    learnPortId = "";
  const liveValues = new Map();
  const available = (ref) => targetAvailable(ref, getProject(), getState());
  const playback = createMidiPlayback({
    getMappings: () => getProject().midiMappings,
    isAvailable: (ref) => !blocked() && available(ref),
    rangeFor: ({ ref, range }) =>
      effectiveRange(range, defaultRange(ref, getState())),
    matchesCurrent: (ref, mapped) => {
      try {
        const op = operationFor(ref, mapped);
        return Object.is(readOperationValue(op, getState()), op.value);
      } catch {
        return false;
      }
    },
    pressButton: (id) => executor.press(id, { trackHistory: false }),
    writeTarget: (ref, value, owned, kind) => {
      if (kind === "continuous" && owned()) {
        onContinuousPreview(ref, value);
      }
      const run = async (edit) => {
        if (!owned()) return;
        const op = operationFor(ref, value);
        executor.takeManual(op);
        return edit.operation(op, owned);
      };
      return actionHistory.runUntracked
        ? actionHistory.runUntracked(run)
        : actionHistory.runEdit(run);
    },
    onError,
  });
  const learn = createMidiLearn({ getProject, getState, editProject });
  const learnBaselines = new Map();
  const inputs = createMidiInputs({
    requestAccess: (options) => navigator.requestMIDIAccess(options),
    preferences: localStorage,
    listenAll: true,
    onPorts: (next) => {
      ports = next;
      view?.render();
    },
    onDisconnect: (portId) => {
      playback.forgetPort(portId);
      const prefix = `${portId}:`;
      for (const k of liveValues.keys()) {
        if (k.startsWith(prefix)) liveValues.delete(k);
      }
      view?.updateLiveMonitor?.();
    },
    onSample: (sample) => {
      liveValues.set(liveSourceKey(sample.source), sample.value);
      view?.updateLiveMonitor?.(sample);
      if (blocked()) return;
      const draft = learn.snapshot();
      if (draft.mode === "learning") {
        if (learnPortId && sample.source.portId !== learnPortId) return;
        // Ignore bare Note Off releases when learning so pressing a key learns Note On cleanly.
        if (sample.source.family === "note" && sample.value === 0) return;
        const key = sourceKey(sample.source);
        if (sample.source.family === "cc") {
          const prev = learnBaselines.get(key);
          if (prev !== undefined && Math.abs(sample.value - prev) < 2) return;
          learnBaselines.set(key, sample.value);
        }
        if (!draft.source || sourceKey(draft.source) !== key) {
          learn.sample(sample);
          view.render(true);
        }
      } else {
        playback.receive(sample);
      }
    },
  });
  view = mountMidiView({
    getProject,
    getState,
    editProject,
    learn,
    inputs,
    getPorts: () => ports,
    getLearnPortId: () => learnPortId,
    setLearnPortId: (id) => {
      learnPortId = id || "";
    },
    getLiveValue: (source) => liveValues.get(liveSourceKey(source)),
    available,
    onError,
    onLearn: (active) => {
      learnBaselines.clear();
      if (active) {
        playback.reset();
        inputs.setLearning(true);
      } else {
        inputs.setLearning(false);
      }
    },
    getWindowState,
    onWindowChange,
    blocked,
  });
  if (getProject().midiMappings.length > 0) inputs.connect();
  return {
    ...view,
    refreshMappings() {
      playback.refreshMappings();
      if (getProject().midiMappings.length > 0) inputs.connect();
    },
    reset() {
      playback.reset();
      inputs.setLearning(false);
      learn.discard();
      view.close({ silent: true });
    },
    dispose() {
      inputs.dispose();
      playback.reset();
      view.dispose();
    },
  };
}
