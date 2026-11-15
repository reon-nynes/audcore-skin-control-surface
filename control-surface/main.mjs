import { createHostAdapter } from "./host/adapter.mjs";
import { createHostStore } from "./host/store.mjs";
import { startSurface, createResourceScope } from "./host/startup.mjs";
import {
  createProject,
  createButton,
  updateProject,
} from "./project/model.mjs";
import {
  createRecoveryStore,
  createBrowserDatabase,
  createRecoveryGate,
} from "./project/storage.mjs";
import { createExecutor } from "./operations/executor.mjs";
import { createRecorder } from "./operations/recorder.mjs";
import { getOperationDefinitions } from "./operations/catalog.mjs";
import { reconcileMixer } from "./mixer/model.mjs";
import { mountMixer } from "./mixer/view.mjs";
import { mountPanel } from "./panel/view.mjs";
import { createEditorModel } from "./editor/model.mjs";
import { mountEditor } from "./editor/view.mjs";
import { mountNotices } from "./ui/notices.mjs";
import { mountShell } from "./ui/shell.mjs";
import { createFileActions } from "./ui/files.mjs";
import { el, iconButton } from "./ui/dom.mjs";
import { setLanguage, getLanguage, t } from "./ui/i18n.mjs";
import { uiScale } from "./ui/scale.mjs";

const host = window.audcore,
  status = document.querySelector("#status"),
  workspace = document.querySelector("#workspace");
let closeSurface = () => {},
  lastError;
const blockContextMenu = (e) => e.preventDefault();
document.addEventListener("contextmenu", blockContextMenu);
function showError(error) {
  lastError = error;
  const text = Number.isInteger(error?.applied)
    ? t("{detail} ({applied}/{total} accepted{unknown})", {
        detail: t(error.cause?.message || error.message),
        applied: error.applied,
        total: error.total,
        unknown: error.unknown ? t(", last command outcome unknown") : "",
      })
    : t(error?.message || String(error));
  status.hidden = false;
  status.replaceChildren(
    el("span", { text }),
    iconButton("close", "Dismiss message", () => (status.hidden = true)),
  );
  status.dataset.tone = "error";
}
if (!host) {
  showError(t("Open this skin in audcore."));
} else {
  const adapter = createHostAdapter(host),
    store = createHostStore(adapter, { onError: showError });
  adapter.currentState = () => store.getState();
  let shellView, noticeView;
  let project,
    sourceName = "",
    editing = false,
    transientMode = null,
    frame,
    closed = false,
    recovery,
    executor,
    recorder,
    editorModel,
    surfaceGeneration = 0;
  const views = [],
    history = [],
    resources = createResourceScope(showError);
  const getProject = () => project;
  const render = () => {
    if (closed) return;
    const previousLanguage = getLanguage();
    setLanguage(
      store.getState().raw?.i18n?.language || host.i18n?.getLanguage(),
    );
    document.documentElement.lang = getLanguage();
    if (previousLanguage !== getLanguage() && !status.hidden && lastError)
      showError(lastError);
    document.title = t("Audcore Control Surface");
    for (const [id, label] of [
      ["toolbar", "Surface controls"],
      ["mixer", "Mixer"],
      ["panel", "Scenario buttons"],
      ["editor", "Button editor"],
    ])
      document.getElementById(id).setAttribute("aria-label", t(label));
    const scale = store.getState().raw?.appearance?.scale;
    document
      .querySelector("#app")
      .style.setProperty("--ui-scale", String(uiScale(scale)));
    for (const view of views) view.render();
    workspace.classList.toggle("waiting", !store.getState().ready);
  };
  const schedule = () => {
    if (closed) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(render);
  };
  const persist = () => {
    if (!recovery) return;
    try {
      recovery.save(project, sourceName).catch((e) =>
        showError(
          Error(
            t("Recovery could not save: {detail}. Export your surface.", {
              detail: e.message,
            }),
          ),
        ),
      );
    } catch (e) {
      showError(e);
    }
  };
  const commitProject = (next) => {
    if (next === project) return;
    updateProject(next, (p) => p);
    project = next;
    persist();
    schedule();
  };
  const editProject = (update) => {
    try {
      const next = updateProject(project, update);
      history.push(structuredClone(project));
      if (history.length > 40) history.shift();
      commitProject(next);
    } catch (error) {
      showError(error);
      throw error;
    }
  };
  const setEditing = (value) => {
    editing = value;
    schedule();
  };
  let stopStarted;
  closeSurface = () => {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(frame);
    recorder?.dispose();
    executor?.dispose();
    resources.dispose();
    for (const view of views) view.dispose();
    recovery?.flush().catch(() => {});
    stopStarted?.();
    store.stop();
    document.removeEventListener("contextmenu", blockContextMenu);
  };
  window.addEventListener("pagehide", closeSurface, { once: true });
  try {
    const stop = await startSurface({
      adapter,
      store,
      renderFirstFrame: async () => {
        setLanguage(
          store.getState().raw?.i18n?.language || host.i18n?.getLanguage(),
        );
        try {
          recovery = createRecoveryGate(
            createRecoveryStore({
              metadataStorage: localStorage,
              projectDatabase: createBrowserDatabase(indexedDB),
            }),
          );
          const saved = await recovery.loadActive();
          if (saved) {
            project = saved.project;
            sourceName = saved.sourceName || "";
          }
        } catch (e) {
          showError(
            Error(
              t("Recovery unavailable: {detail}. Import your .audctl file.", {
                detail: e.message,
              }),
            ),
          );
        }
        project = reconcileMixer(
          project || createProject(store.getState()),
          store.getState(),
        );
        executor = createExecutor({
          adapter,
          store,
          getProject,
          commitProject,
          onError: showError,
        });
        recorder = createRecorder({
          store,
          definitions: getOperationDefinitions(adapter.capabilities),
          getProject,
          commitProject,
          onStatus: (s) => {
            if (!s.recording) transientMode = null;
            schedule();
          },
          onWarning: showError,
        });
        editorModel = createEditorModel({
          getProject,
          editProject,
          store,
          recorder,
          onChange: schedule,
          onRecordingChange: (enabled) => {
            transientMode =
              enabled && project.panel.mode === "fullscreen"
                ? "floating"
                : null;
            schedule();
          },
        });
        const replaceProject = (next, name) => {
          const replacement = updateProject(
            reconcileMixer(next, store.getState()),
            (p) => p,
          );
          surfaceGeneration++;
          editorModel.close();
          editing = false;
          executor.cancel("Surface replaced");
          history.push(structuredClone(project));
          sourceName = name || "";
          recovery?.allowReplacement();
          commitProject(replacement);
        };
        const files = createFileActions({
          getProject,
          replaceProject,
          onSaved: (name, id) => {
            if (project.id === id) {
              sourceName = name;
              persist();
            }
          },
        });
        const onAddButton = () => {
          const button = createButton("toggle");
          editProject((p) => ({ ...p, buttons: [...p.buttons, button] }));
          editing = true;
          editorModel.open(button.id);
        };
        noticeView = mountNotices(document.querySelector("#notices"), {
          adapter,
          onError: showError,
        });
        views.push(noticeView);
        const mixer = mountMixer(document.querySelector("#mixer"), {
          store,
          getProject,
          editProject,
          adapter,
          onError: showError,
          onEditSpacer: (id) => shellView?.openLayout(id),
          getGeneration: () => surfaceGeneration,
        });
        views.push(mixer);
        views.push(
          mountPanel(document.querySelector("#panel"), {
            store,
            getProject,
            editProject,
            executor,
            adapter,
            onEditButton: (id) => editorModel.open(id),
            onAddButton,
            onError: showError,
            isEditing: () => editing && !recorder.isRecording(),
            setEditing,
            getMode: () => transientMode || project.panel.mode,
          }),
        );
        views.push(
          mountEditor(document.querySelector("#editor"), {
            model: editorModel,
            store,
            catalog: getOperationDefinitions(adapter.capabilities),
            onError: showError,
            onIconUpload: async (file, buttonId) => {
              const generation = surfaceGeneration;
              const icon = await files.importIcon(file);
              if (generation !== surfaceGeneration)
                throw Error(
                  "Surface changed while the icon was loading; choose it again",
                );
              editorModel.setIcon(icon, buttonId);
            },
            onDelete: (id) => {
              editorModel.close();
              editProject((p) => ({
                ...p,
                buttons: p.buttons.filter((b) => b.id !== id),
              }));
            },
          }),
        );
        views.push(
          (shellView = mountShell(document.querySelector("#toolbar"), {
            fileActions: files,
            getProject,
            editProject,
            store,
            adapter,
            onUndo: () => {
              const previous = history.pop();
              if (previous) {
                surfaceGeneration++;
                editorModel.close();
                executor.cancel("Surface undo");
                commitProject(previous);
              }
            },
            canUndo: () => history.length > 0,
            onError: showError,
          })),
        );
        await resources.add(
          store.subscribe(({ after, reason, error }) => {
            if (reason === "gap" && !error?.transient)
              showError(error || Error("Waiting for audcore state"));
            if (after.ready) {
              const next = reconcileMixer(project, after);
              if (
                JSON.stringify(next.channels) !==
                JSON.stringify(project.channels)
              )
                commitProject(next);
            }
            schedule();
          }),
        );
        await resources.add(
          adapter.subscribeNotifications((event) => {
            noticeView.notify(event);
            if (event.type === "error")
              showError(
                event.message || event.error || "Audcore operation failed",
              );
          }),
        );
        await resources.add(
          adapter.subscribeMeters((frame) => mixer.updateMeters(frame)),
        );
        persist();
        render();
        await document.fonts.ready;
        await new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        );
      },
    });
    stopStarted = stop;
  } catch (error) {
    showError(error);
    closeSurface();
  }
}
