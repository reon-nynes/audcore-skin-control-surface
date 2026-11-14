import { getOperationDefinitions, diffRecordable } from "./catalog.mjs";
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
  let session;
  const stop = (reason) => {
    if (!session) return;
    session = undefined;
    onStatus({ recording: false, reason });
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
    if (structure(before) !== structure(after))
      onWarning(
        "Channel, effect or send structure changed; structural edits were not recorded",
      );
    let project = getProject();
    if (!project.buttons.some((b) => b.id === session.buttonId)) {
      stop("button removed");
      return;
    }
    for (const change of diffRecordable(before, after, definitions)) {
      if (!session.baselines.has(change.key))
        session.baselines.set(change.key, change.before);
      project = authorOperation(project, {
        buttonId: session.buttonId,
        list: session.list,
        operation: { kind: change.kind, ...change.target, value: change.after },
        before: session.baselines.get(change.key),
        source: "recorded",
      });
    }
    if (project !== getProject()) commitProject(project);
  });
  return {
    start({ buttonId, list }) {
      stop("restart");
      const state = store.getState(),
        project = getProject(),
        button = project.buttons.find((b) => b.id === buttonId);
      if (
        !state.ready ||
        !button ||
        !["actions", "on", "off"].includes(list) ||
        !Array.isArray(button[list])
      )
        throw Error("Cannot record into this list");
      session = {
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
