import {addPage,firstFreeCell} from "./project/pages.mjs";
import { createHostAdapter, hasNativeMixerLinks } from "./host/adapter.mjs";
import { createHostStore } from "./host/store.mjs";
import { startSurface, createResourceScope } from "./host/startup.mjs";
import {
  createProject,
  createButton,
  updateProject,
} from "./project/model.mjs";
import { createExecutor } from "./operations/executor.mjs";
import { createActionHistory } from "./operations/history.mjs";
import { createRecorder } from "./operations/recorder.mjs";
import { getOperationDefinitions } from "./operations/catalog.mjs";
import { reconcileMixer } from "./mixer/model.mjs";
import {createMixerDispatcher} from "./mixer/link-dispatch.mjs";
import { mountMixer } from "./mixer/view.mjs";
import { mountShortcutHelp } from "./mixer/shortcut-help.mjs";
import { mountPanel } from "./panel/view.mjs";
import { createEditorModel } from "./editor/model.mjs";
import { mountEditor } from "./editor/view.mjs";
import { createNoticeState, mountNotices } from "./ui/notices.mjs";
import { mountShell } from "./ui/shell.mjs";
import {mountMidi} from "./midi/controller.mjs";
import { createFileActions } from "./ui/files.mjs";
import { el, iconButton, loadIcons } from "./ui/dom.mjs";
import { setLanguage, getLanguage, t } from "./ui/i18n.mjs";
import { uiScale } from "./ui/scale.mjs";
import {
  createDocumentPersistence,
  prepareEmbeddedProject,
} from "./project/embedded.mjs";
import { createProjectCommands } from "./project/commands.mjs";
import { mountShortcuts } from "./ui/shortcuts.mjs";

const host = window.audcore,
  status = document.querySelector("#status"),
  workspace = document.querySelector("#workspace");
let closeSurface = () => {};
const blockContextMenu = (e) => e.preventDefault();
document.addEventListener("contextmenu", blockContextMenu);
const errors = createNoticeState({ onChange: renderError });
const showError = (error) => errors.show(error);
function renderError() {
  const error = errors.get();
  status.hidden = error === null;
  if (status.hidden) {
    status.replaceChildren();
    return;
  }
  const text = Number.isInteger(error?.applied)
    ? t("{detail} ({applied}/{total} accepted{unknown})", {
        detail: t(error.cause?.message || error.message),
        applied: error.applied,
        total: error.total,
        unknown: error.unknown ? t(", last command outcome unknown") : "",
      })
    : t(error?.message || String(error));
  status.replaceChildren(
    el("span", { text }),
    iconButton("close", "Dismiss message", errors.dismiss),
  );
}
if (!host) {
  showError(t("Open this skin in audcore."));
} else {
  const adapter = createHostAdapter(host),
    store = createHostStore(adapter, { onError: showError });
  adapter.currentState = () => store.getState();
  const nativeWarning = document.querySelector("#native-link-warning");
  const linksBlocked = () => hasNativeMixerLinks(store.getState());
  nativeWarning.oncancel = event => event.preventDefault();
  nativeWarning.querySelector("button").onclick = () => adapter.bridge.settings.open().catch(showError);
  let shellView,
    midi,
    editorView,
    linkEditorView,
    noticeView,
    documentPersistence,
    commands,
    documentLoading = false,
    storageBlocked = false,
    checking = false,
    checkAgain = false,
    loadBinding,
    drainingHistory = false,
    lastSnapshotRevision;
  let project,
    activePageId,
    restoringUi = false,
    editing = false,
    transientMode = null,
    frame,
    closed = false,
    executor,
    actionHistory,
    recorder,
    editorModel,
    linkEditorModel,
    surfaceGeneration = 0;
  const views = [],
    recoveries = [],
    resources = createResourceScope(showError);
  // Committing a send edit can trigger a host repaint before the outside click lands.
  let outsidePress;
  function holdClickTarget(pointerId) {
    outsidePress?.abort();
    const listeners = new AbortController();
    outsidePress = listeners;
    const release = (event) => {
      if (event.pointerId !== undefined && event.pointerId !== pointerId) return;
      setTimeout(() => {
        listeners.abort();
        if (outsidePress === listeners) {
          outsidePress = undefined;
          schedule();
        }
      }, 0);
    };
    for (const type of ["pointerup", "pointercancel", "blur"])
      window.addEventListener(type, release, {capture: type !== "blur", signal: listeners.signal});
  }
  const getProject = () => project;
  const getPage = () => project.pages.find(p => p.id === activePageId) ?? project.pages[0];
  const savePanelUi = (patch) => {
    if (
      documentLoading ||
      storageBlocked ||
      restoringUi ||
      commands?.busy ||
      !project
    )
      return;
    const nextPanel = { ...project.panel, ...patch };
    if (JSON.stringify(nextPanel) === JSON.stringify(project.panel)) return;
    try {
      commitProject({ ...project, panel: nextPanel });
    } catch {
      /* ignore transient storage-lock races on UI geometry saves */
    }
  };
  const saveWindowState = (name, patch) => {
    const prev = project?.panel?.windows?.[name] || {};
    const merged = { ...prev, ...patch };
    if (JSON.stringify(prev) === JSON.stringify(merged)) return;
    savePanelUi({
      windows: { ...(project.panel.windows || {}), [name]: merged },
    });
  };
  const restoreSavedUiState = () => {
    if (!project) return;
    restoringUi = true;
    try {
      const savedPage = project.panel?.activePageId;
      activePageId = project.pages.some((p) => p.id === savedPage)
        ? savedPage
        : project.pages[0]?.id;
      editorView?.syncWindowState();
      linkEditorView?.syncWindowState();
      midi?.syncWindowState();
      if (!linksBlocked()) {
        const wins = project.panel?.windows;
        if (
          wins?.editor?.open &&
          wins.editor.buttonId &&
          project.buttons.some((b) => b.id === wins.editor.buttonId)
        ) {
          editorModel?.open(wins.editor.buttonId);
        }
        if (
          wins?.link?.open &&
          wins.link.channelId &&
          store.getState().channels.has(wins.link.channelId)
        ) {
          linkEditorModel?.openLink(
            wins.link.channelId,
            wins.link.groupId ?? undefined,
          );
        }
        if (wins?.midi?.open) {
          midi?.open({ silent: true });
        }
      }
    } finally {
      restoringUi = false;
    }
  };
  const selectPage = (id) => {
    if (id !== getPage().id) {
      activePageId = id;
      for (const view of views) view.pageChanged?.();
      savePanelUi({ activePageId: id });
    }
    editorModel?.close();
    schedule();
  };
  const render = () => {
    if (closed || outsidePress) return;
    const previousLanguage = getLanguage();
    setLanguage(
      store.getState().raw?.i18n?.language || host.i18n?.getLanguage(),
    );
    document.documentElement.lang = getLanguage();
    document.documentElement.dataset.theme =
      store.getState().raw?.appearance?.theme === "light" ? "light" : "dark";
    if (previousLanguage !== getLanguage() && !status.hidden) renderError();
    document.title = t("Audcore Control Surface");
    for (const [id, label] of [
      ["toolbar", "Surface controls"],
      ["mixer", "Mixer"],
      ["panel", "Scenario buttons"],
      ["editor", "Button editor"],
      ["link-editor", "Link setup"],
    ])
      document.getElementById(id).setAttribute("aria-label", t(label));
    const scale = store.getState().raw?.appearance?.scale;
    document
      .querySelector("#app")
      .style.setProperty("--ui-scale", String(uiScale(scale)));
    const incompatible = linksBlocked();
    if (incompatible) {
      nativeWarning.querySelector("h2").textContent = t("Native mixer links");
      nativeWarning.querySelector("p").textContent = t("Remove all mixer links in Audcore’s native interface to use this skin. You can keep recording groups.");
      nativeWarning.querySelector("button").textContent = t("Audcore settings");
      if (!nativeWarning.open) nativeWarning.showModal();
    } else if (nativeWarning.open) nativeWarning.close();
    const locked = incompatible || documentLoading || storageBlocked || !!commands?.busy;
    for (const id of ["panel", "editor", "link-editor", "mixer"])
      document.getElementById(id).inert = locked;
    for (const popup of document.querySelectorAll(".shell-popover"))
      popup.inert = locked;
    for (const view of views) view.render();
    workspace.classList.toggle(
      "waiting",
      !store.getState().ready || documentLoading,
    );
  };
  const schedule = () => {
    if (closed) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(render);
  };
  const persist = () => {
    if (!documentPersistence || documentLoading) return;
    try {
      documentPersistence.save(project);
      documentPersistence.flush().catch((error) => {
        if (!error.cancelled) showError(error);
      });
    } catch (error) {
      if (!error.cancelled) showError(error);
    }
  };
  const beginDocumentTransition = () => {
    midi?.reset();
    documentLoading = true;
    activePageId = undefined;
    surfaceGeneration++;
    recorder?.stop();
    editorModel?.close();
    linkEditorModel?.close();
    executor?.cancel("Native project changed");
    actionHistory?.invalidatePending();
    const draft = documentPersistence.rebind();
    if (draft) {
      const text = JSON.stringify(draft);
      if (!recoveries.some((item) => item.text === text))
        recoveries.unshift({
          id: crypto.randomUUID(),
          name: draft.name,
          project: draft,
          text,
        });
      recoveries.length = Math.min(5, recoveries.length);
    }
    workspace.classList.add("waiting");
    for (const id of ["panel", "editor", "link-editor", "mixer"])
      document.getElementById(id).inert = true;
    for (const popup of document.querySelectorAll(".shell-popover"))
      popup.inert = true;
    schedule();
  };
  const loadNativeSurface = async () => {
    midi?.reset();
    const binding = loadBinding;
    documentLoading = true;
    storageBlocked = false;
    const generation = ++surfaceGeneration;
    recorder?.stop();
    editorModel?.close();
    linkEditorModel?.close();
    executor?.cancel("Native project changed");
    editing = false;
    schedule();
    try {
      const saved = await documentPersistence.load();
      if (saved === undefined || generation !== surfaceGeneration) return;
      if (saved)
        for (let i = recoveries.length - 1; i >= 0; i--)
          if (recoveries[i].text === JSON.stringify(saved))
            recoveries.splice(i, 1);
      project = prepareEmbeddedProject(
        reconcileMixer(
          saved ||
            createProject(store.getState(), {
              name: store.getState().raw?.document?.name || t("Untitled"),
            }),
          store.getState(),
        ),
      );
      errors.dismiss();
      checkAgain = false;
    } catch (error) {
      if (error.cancelled || generation !== surfaceGeneration) return;
      storageBlocked = true;
      documentPersistence.protect();
      project = createProject(store.getState());
      showError(error);
    } finally {
      if (generation === surfaceGeneration) {
        documentLoading = false;
        if (binding && !storageBlocked && binding === loadBinding) {
          actionHistory?.bindDocument(binding);
          loadBinding = undefined;
        }
        if (!storageBlocked) restoreSavedUiState();
        schedule();
      }
    }
    if (!storageBlocked) persist();
  };
  const reconcileCurrent = (previousState) => {
    const next = reconcileMixer(project, store.getState(), previousState);
    if (storageBlocked) {
      project = next;
      schedule();
      return;
    }
    if (JSON.stringify(next.channels) !== JSON.stringify(project.channels)) {
      const previous = project;
      commitProject(next);
      actionHistory?.recordDerived(previous, project);
    }
    schedule();
  };
  const syncEmbeddedDocument = async () => {
    if (commands?.busy || checking) {
      checkAgain = true;
      return;
    }
    checking = true;
    try {
      do {
        checkAgain = false;
        if (!store.getState().ready) break;
        try {
          await loadNativeSurface();
        } catch (error) {
          if (!error.cancelled) {
            storageBlocked = true;
            documentPersistence.protect();
            showError(error);
          }
        }
      } while (checkAgain);
    } finally {
      checking = false;
      schedule();
    }
  };
  const commitProject = (next) => {
    if (
      documentLoading ||
      (commands?.busy && !drainingHistory) ||
      storageBlocked
    )
      throw Error("Waiting for project storage");
    if (next === project) return;
    updateProject(next, (p) => p);
    const mappingsChanged = JSON.stringify(project?.midiMappings) !== JSON.stringify(next.midiMappings);
    project = prepareEmbeddedProject(next);
    if (mappingsChanged) midi?.refreshMappings();
    persist();
    schedule();
  };
  const editProject = (update) => {
    try {
      const next = updateProject(project, update);
      const previous = project;
      commitProject(next);
      actionHistory?.recordProject(previous, project);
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
    actionHistory?.dispose();
    resources.dispose();
    for (const view of views) view.dispose();
    documentPersistence?.flush().catch(() => {});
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
        const iconsReady = loadIcons();
        setLanguage(
          store.getState().raw?.i18n?.language || host.i18n?.getLanguage(),
        );
        if (!host.document?.storage)
          throw Error("This skin requires audcore 4110 or newer");
        documentPersistence = createDocumentPersistence(host.document.storage, {
          onError: showError,
        });
        await loadNativeSurface();
        commands = createProjectCommands({
          document: host.document,
          flush: (kind) => {
            if (storageBlocked && ["new", "open", "save"].includes(kind))
              return Promise.resolve();
            persist();
            return documentPersistence.flush();
          },
          beforeDispatch: async (kind) => {
            drainingHistory = true;
            try {
              await actionHistory?.idle();
            } finally {
              drainingHistory = false;
            }
            if (kind !== "save") {
              midi?.reset();
              surfaceGeneration++;
              recorder?.stop();
              editorModel?.close();
              linkEditorModel?.close();
              executor?.cancel("Native project action");
            }
          },
          load: async () => {
            if (checkAgain) await loadNativeSurface();
          },
          onBusy: (value) => {
            if (value) {
              for (const id of ["panel", "editor", "link-editor", "mixer"])
                document.getElementById(id).inert = true;
              for (const popup of document.querySelectorAll(".shell-popover"))
                popup.inert = true;
            }
            document
              .querySelector("#toolbar")
              .setAttribute("aria-busy", String(value));
            schedule();
            if (checkAgain)
              queueMicrotask(() => syncEmbeddedDocument().catch(showError));
          },
        });
        const historyStorage =
          host.local?.storage ||
          (typeof sessionStorage !== "undefined"
            ? {
                get: async (key) => sessionStorage.getItem(key),
                set: async (key, value) => sessionStorage.setItem(key, value),
                remove: async (key) => sessionStorage.removeItem(key),
              }
            : undefined);
        actionHistory = createActionHistory({
          adapter,
          store,
          getProject,
          commitProject,
          storage: historyStorage,
          onStatusChange: schedule,
          beginRecording: (ownsChange) => recorder?.beginGesture(ownsChange),
          freezePlayback: () => executor?.freeze(),
          playbackActive: () => executor?.playing,
          beforeNavigate() {
            if (documentLoading || commands.busy || storageBlocked)
              throw Error("Waiting for project storage");
            recorder?.stop();
          },
          restoreProject: (next) =>
            commitProject(reconcileMixer(next, store.getState())),
        });
        await actionHistory.restorePersisted();
        let mixer;
        executor = createExecutor({
          blocked: linksBlocked,
          adapter,
          store,
          getProject,
          commitProject,
          actionHistory,
          onPlaybackChange: schedule,
          onPreview: (op) => mixer?.previewContinuous?.(op, op.value),
          onError: showError,
        });
        recorder = createRecorder({
          store,
          definitions: getOperationDefinitions(adapter.capabilities),
          getProject,
          commitProject: (next) => editProject(() => next),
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
          onChange: () => {
            const st = editorModel.getState();
            saveWindowState("editor", {
              open: Boolean(st.button),
              buttonId: st.button?.id ?? null,
            });
            schedule();
          },
          onRecordingChange: (enabled) => {
            transientMode =
              enabled && project.panel.mode === "fullscreen"
                ? "floating"
                : null;
            schedule();
          },
        });
        linkEditorModel = createEditorModel({
          getProject,
          editProject,
          store,
          recorder,
          onChange: () => {
            const st = linkEditorModel.getState();
            saveWindowState("link", {
              open: Boolean(st.link && st.button),
              channelId: st.linkChannelId ?? null,
              groupId: (!st.draft && st.button?.id) || null,
            });
            schedule();
          },
          onRecordingChange: (enabled) => {
            transientMode =
              enabled && project.panel.mode === "fullscreen"
                ? "floating"
                : null;
            schedule();
          },
        });
        const replaceProject = (next) => {
          if (documentLoading || commands?.busy)
            throw Error("Waiting for project storage");
          const replacement = prepareEmbeddedProject(
            updateProject(reconcileMixer(next, store.getState()), (p) => p),
          );
          surfaceGeneration++;
          restoringUi = true;
          try {
            midi?.reset();
            editorModel.close();
            linkEditorModel.close();
          } finally {
            restoringUi = false;
          }
          editing = false;
          executor.cancel("Surface replaced");
          actionHistory.invalidatePending();
          const previous = project;
          activePageId = undefined;
          documentLoading = false;
          documentPersistence.rebind();
          storageBlocked = false;
          // Explicit import/reset is a successful binding to the current document.
          documentPersistence.allowReplacement();
          commitProject(replacement);
          actionHistory.recordProject(previous, project);
          restoreSavedUiState();
        };
        const files = createFileActions({
          getProject,
          replaceProject,
          getGeneration: () => surfaceGeneration,
        });
        const onAddButton = (targetCell = null) => {
          const currentPage = getPage();
          const button = createButton("toggle", currentPage.id);
          let cell =
            targetCell &&
            Number.isInteger(targetCell.row) &&
            Number.isInteger(targetCell.column)
              ? { row: targetCell.row, column: targetCell.column }
              : firstFreeCell(project, button.pageId, button);
          let destination = project;
          if (!cell) {
            destination = addPage(project, currentPage);
            button.pageId = destination.pages.at(-1).id;
            cell = { row: 0, column: 0 };
          }
          Object.assign(button, cell);
          editProject(() => ({
            ...destination,
            buttons: [...destination.buttons, button],
          }));
          activePageId = button.pageId;
          savePanelUi({ activePageId: button.pageId });
          editing = true;
          editorModel.open(button.id);
          editorView?.bringToFront();
        };
        const onDeleteButton = (id) => {
          if (editorModel.getState().buttonId === id) editorModel.close();
          editProject((p) => ({
            ...p,
            buttons: p.buttons.filter((b) => b.id !== id),
          }));
        };
        noticeView = mountNotices(document.querySelector("#notices"), {
          adapter,
          onError: showError,
        });
        views.push(noticeView);
        midi = mountMidi({
          getProject,
          editProject,
          store,
          actionHistory,
          executor,
          onError: showError,
          onContinuousPreview: (ref, value) =>
            mixer?.previewContinuous?.(ref, value),
          getWindowState: () => project?.panel?.windows?.midi ?? null,
          onWindowChange: (patch) => saveWindowState("midi", patch),
          blocked: () =>
            closed ||
            !store.getState().ready ||
            linksBlocked() ||
            documentLoading ||
            storageBlocked ||
            commands.busy,
        });
        views.push(midi);
        mixer = mountMixer(document.querySelector("#mixer"), {
          store,
          getProject,
          editProject,
          adapter,
          runHistoryEdit: actionHistory.runEdit,
          beginHistoryGesture: actionHistory.beginGesture,
          takeManual: op => executor.takeManual(op),
          onError: showError,
          onOutsidePress: holdClickTarget,
          holdingClickTarget: () => !!outsidePress,
          blocked: linksBlocked,
          dispatchLink: createMixerDispatcher({getProject, activate: executor.activateLink,
            capturing: recorder.isCapturingLink}),
          captureDirect: recorder.captureDirect,
          onOpenLink: (id) => {
            linkEditorModel.openLink(id);
            linkEditorView?.bringToFront();
          },
          onEditSpacer: (id, anchor) => shellView?.openSpacer(id, anchor),
          getGeneration: () => surfaceGeneration,
        });
        views.push(mixer);
        const panel = document.querySelector("#panel");
        panel.addEventListener("pointerdown", mixer.clearSelection, true);
        panel.addEventListener("focusin", mixer.clearSelection);
        await resources.add(() => {
          panel.removeEventListener("pointerdown", mixer.clearSelection, true);
          panel.removeEventListener("focusin", mixer.clearSelection);
          outsidePress?.abort();
        });
        views.push(
          mountPanel(document.querySelector("#panel"), {
            store,
            getProject,
            editProject,
            executor,
            adapter,
            onEditButton: (id) => {
              editorModel.open(id);
              editorView?.bringToFront();
            },
            onAddButton,
            onDeleteButton,
            getPage,
            selectPage,
            onLayout: () => shellView?.toggleLayout(),
            getRecoveries: () => recoveries,
            onGeometryChange: () => shellView?.repositionPopover(),
            onError: showError,
            isEditing: () => editing && !recorder.isRecording(),
            setEditing,
            getMode: () => transientMode || project.panel.mode,
            getGeneration: () => surfaceGeneration,
          }),
        );
        editorView = mountEditor(document.querySelector("#editor"), {
          model: editorModel,
          store,
          catalog: getOperationDefinitions(adapter.capabilities),
          onError: showError,
          onMoved: selectPage,
          onDelete: onDeleteButton,
          getWindowState: () => project?.panel?.windows?.editor ?? null,
          onWindowChange: (patch) => saveWindowState("editor", patch),
        });
        views.push(editorView);
        linkEditorView = mountEditor(document.querySelector("#link-editor"), {
          model: linkEditorModel,
          store,
          catalog: getOperationDefinitions(adapter.capabilities),
          onError: showError,
          defaultOffset: { x: 80, y: 36 },
          getWindowState: () => project?.panel?.windows?.link ?? null,
          onWindowChange: (patch) => saveWindowState("link", patch),
        });
        views.push(linkEditorView);
        views.push(
          (shellView = mountShell(document.querySelector("#toolbar"), {
            onMidi: midi.open,
            fileActions: files, getPage, selectPage, isEditing: () => editing,
            getSelectedChannelId: mixer.getSelectedChannelId,
            dispatchMixerOperation:mixer.dispatchMixerOperation,
            projectCommands: commands,
            getProject,
            editProject,
            store,
            adapter,
            actionHistory,
            onError: showError,
            getRecoveries: () => recoveries,
            onRecover: (id) => {
              const item = recoveries.find((item) => item.id === id);
              if (!item) return;
              replaceProject(item.project);
              recoveries.splice(recoveries.indexOf(item), 1);
              schedule();
            },
          })),
        );
        await resources.add(
          mountShortcutHelp(
            document.querySelector("#mixer"),
            document.querySelector("#shortcut-help"),
            document.querySelector("#app"),
          ),
        );
        await resources.add(
          mountShortcuts(document, {
            blocked: linksBlocked,
            commands,
            adapter,
            actionHistory,
            onError: showError,
          }),
        );
        let meterSubscribed = false;
        await resources.add(
          store.subscribe(({ before, after, reason, error, hostEvent }) => {
            if (!after.ready || (hasNativeMixerLinks(after) && !hasNativeMixerLinks(before))) midi.reset();
            if (hasNativeMixerLinks(after) && !hasNativeMixerLinks(before)) {
              surfaceGeneration++;
              actionHistory.invalidatePending();
              executor.cancel("Native mixer links");
              mixer.cancelGestures();
              editorModel.close();
              linkEditorModel.close();
            }
            const loudness = after.raw?.meterOptions?.loudness === true;
            if (after.ready && loudness !== (before.raw?.meterOptions?.loudness === true)) {
              mixer.invalidateLoudness();
              if (meterSubscribed)
                adapter.bridge.meters?.setLoudness?.(loudness)?.catch(showError);
            }
            if (reason === "gap" && error?.transient && after.identityPending) {
              schedule();
              return;
            }
            if (reason === "gap" && !error?.transient)
              showError(error || Error("Waiting for audcore state"));
            if (reason === "gap") {
              beginDocumentTransition();
              return;
            }
            if (after.ready) {
              if (reason === "snapshot" || hostEvent?.type === "snapshot")
                lastSnapshotRevision = after.revision;
              // 4317 publishes a loaded snapshot followed by a document change.
              // Resync alone supplies only the snapshot.
              const loaded =
                hostEvent?.documentLoaded === true ||
                (hostEvent?.type === "change" &&
                  hostEvent.key === "document" &&
                  lastSnapshotRevision === after.revision - 1);
              if (loaded) loadBinding = {};
              const changedName =
                before.raw?.document?.name !== after.raw?.document?.name;
              const transientResolved =
                reason === "snapshot" &&
                before.identityPending &&
                !loaded &&
                !changedName;
              const boundary =
                !transientResolved &&
                (reason === "snapshot" || loaded || changedName || !before.ready);
              if (boundary) beginDocumentTransition();
              if (commands.busy && !drainingHistory) {
                checkAgain = true;
              } else if (boundary) {
                syncEmbeddedDocument().catch(showError);
              } else if (!checking && !documentLoading) {
                if (!(hostEvent?.type === "channel" && hostEvent.field === "gainDb"))
                  reconcileCurrent(before);
              }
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
          adapter.subscribeMeters((frame) => mixer.updateMeters(frame), !!store.getState().raw?.meterOptions?.loudness),
        );
        meterSubscribed = true;
        await iconsReady;
        if (!storageBlocked) restoreSavedUiState();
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
