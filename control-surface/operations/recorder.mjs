import { getOperationDefinitions, diffRecordable, operationKey, readOperationValue } from "./catalog.mjs";
import { authorOperation } from "./pairing.mjs";
const structure = (state) =>
  JSON.stringify(
    [...state.channels.values()].map((c) => [
      c.id,
      c.effects.map((e) => e.instance),
      c.sends.map((s) => [s.discriminator, s.targetChannelId]),
    ]),
  );
export function createRecorder({
  store,
  definitions = getOperationDefinitions(),
  getProject,
  commitProject,
  onStatus = () => {},
  onWarning = () => {},
}) {
  let session,
    directDepth = 0;
  const stop = (reason) => {
    if (!session) return;
    session = undefined;
    onStatus({ recording: false, reason });
  };
  const apply = (project, changes, current) => {
    for (const change of changes) {
      if (!current.baselines.has(change.key))
        current.baselines.set(change.key, change.before);
      project = authorOperation(project, {
        buttonId: current.buttonId,
        list: current.list,
        operation: { kind: change.kind, ...change.target, value: change.after },
        before: current.baselines.get(change.key),
        state: store.getState(),
        source: "recorded",
      });
    }
    return project;
  };
  const unlisten = store.subscribe(({ before, after, reason }) => {
    if (!session) return;
    if (
      reason !== "change" ||
      !after.ready ||
      after.epoch !== session.epoch ||
      getProject().id !== session.projectId
    ) {
      onWarning("Recording stopped: audcore state or project changed");
      stop("state");
      return;
    }
    if (session.capture) {
      const exists = session.hasTarget
        ? session.hasTarget()
        : getProject().linkGroups.some((group) => group.id === session.buttonId);
      if (!exists) {
        stop("group removed");
        return;
      }
      // Capture plugin parameters adjusted directly inside native VST/CLAP windows.
      if (directDepth === 0) {
        for (const change of diffRecordable(before, after, definitions)) {
          if (change.kind !== "effect.primary" && change.kind !== "effect.wet") continue;
          if (!session.baselines.has(change.key))
            session.baselines.set(change.key, change.before);
          session.capture(
            { kind: change.kind, ...change.target, value: change.after },
            session.baselines.get(change.key),
          );
        }
      }
      return;
    }
    if (structure(before) !== structure(after))
      onWarning(
        "Channel, effect or send structure changed; structural edits were not recorded",
      );
    const unsupported = [...after.channels.values()].some((c) => {
      const old = before.channels.get(c.id);
      if (!old) return false;
      const nativeSendChange = c.sends.some((s) => {
        if (s.replayable !== false) return false;
        const previous = old.sends.find(
          (p) => p.discriminator === s.discriminator,
        );
        return (
          previous &&
          JSON.stringify([s.levelDb, s.enabled, s.tap]) !==
            JSON.stringify([previous.levelDb, previous.enabled, previous.tap])
        );
      });
      return (
        nativeSendChange ||
        JSON.stringify([
          c.input,
          c.alignRight,
          c.identity.channel_mode,
          c.identity.source_uuid,
          c.identity.color,
          c.identity.icon,
          c.effects.map((e) => e.primaries.map((p) => p.id)),
        ]) !==
          JSON.stringify([
            old.input,
            old.alignRight,
            old.identity.channel_mode,
            old.identity.source_uuid,
            old.identity.color,
            old.identity.icon,
            old.effects.map((e) => e.primaries.map((p) => p.id)),
          ])
      );
    });
    if (unsupported)
      onWarning(
        "Some input, display, primary-selection or send changes are not replayable and were not recorded",
      );
    let project = getProject();
    const exists = session.hasTarget
      ? session.hasTarget()
      : project.buttons.some((b) => b.id === session.buttonId);
    if (!exists) {
      stop("button removed");
      return;
    }
    const changes = diffRecordable(before, after, definitions);
    if (session.gesture?.ownsChange()) {
      const updates = session.gesture.updates;
      for (const change of changes) {
        const first = updates.get(change.key);
        updates.set(
          change.key,
          first ? { ...first, after: change.after } : change,
        );
      }
      return;
    }
    if (session.onRecord) {
      for (const change of changes) {
        if (!session.baselines.has(change.key))
          session.baselines.set(change.key, change.before);
        session.onRecord(
          { kind: change.kind, ...change.target, value: change.after },
          session.baselines.get(change.key),
        );
      }
      return;
    }
    project = apply(project, changes, session);
    if (project !== getProject()) commitProject(project);
  });
  return {
    async captureDirect(operation, run) {
      const current = session;
      if (!current?.capture || operation.kind === "channel.recording") return run();
      const op = {...operation,id:"capture"};
      const before = readOperationValue(op,store.getState());
      directDepth++;
      let result;
      try {
        result = await run();
      } finally {
        directDepth--;
      }
      if (current !== session) return result;
      const value = readOperationValue(op,store.getState());
      if (value !== before) {
        const key = operationKey(op);
        if (!current.baselines.has(key)) current.baselines.set(key,before);
        const {id, ...target} = op;
        current.capture({...target,value},current.baselines.get(key));
      }
      return result;
    },
    isCapturingLink: () => !!session?.capture,
    beginGesture(ownsChange) {
      const current = session;
      if (!current || current.capture) return;
      const group = (current.gesture = { ownsChange, updates: new Map() });
      const discard = () => {
        if (current.gesture === group) current.gesture = undefined;
      };
      return {
        commit(edit) {
          if (session !== current || current.gesture !== group) return;
          discard();
          const changes = [...group.updates.values()].filter(
            (c) => c.before !== c.after,
          );
          if (!changes.length) return;
          if (current.onRecord) {
            for (const change of changes) {
              if (!current.baselines.has(change.key))
                current.baselines.set(change.key, change.before);
              current.onRecord(
                { kind: change.kind, ...change.target, value: change.after },
                current.baselines.get(change.key),
              );
            }
          } else {
            edit.project((project) => apply(project, changes, current));
          }
        },
        discard,
      };
    },
    start({
      buttonId,
      list,
      collection = "buttons",
      capture,
      target,
      hasTarget,
      onRecord,
    }) {
      stop("restart");
      const state = store.getState(),
        project = getProject(),
        button = target ?? project[collection]?.find((b) => b.id === buttonId);
      if (
        !state.ready ||
        !button ||
        !["actions", "on", "off", "targets"].includes(list) ||
        !Array.isArray(button[list])
      )
        throw Error("Cannot record into this list");
      session = {
        capture,
        hasTarget,
        onRecord,
        buttonId,
        list,
        epoch: state.epoch,
        projectId: project.id,
        baselines: new Map(),
      };
      onStatus({ recording: true, buttonId, list });
    },
    stop,
    isRecording: () => !!session,
    dispose() {
      stop("closed");
      unlisten();
    },
  };
}
