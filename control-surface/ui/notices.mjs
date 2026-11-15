import { el, iconButton } from "./dom.mjs";
import { t } from "./i18n.mjs";
export function createNoticeState({
  onChange,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  let current = null,
    timer,
    generation = 0;
  const dismiss = () => {
    generation++;
    clearTimer(timer);
    current = null;
    onChange();
  };
  return {
    get: () => current,
    show(value) {
      clearTimer(timer);
      current = value;
      const ticket = ++generation;
      timer = setTimer(() => {
        if (ticket === generation) dismiss();
      }, 6000);
      onChange();
    },
    dismiss,
    dispose() {
      generation++;
      clearTimer(timer);
      current = null;
    },
  };
}
export function mountNotices(root, { adapter, onError }) {
  const model = createNoticeState({ onChange: render });
  function render() {
    root.replaceChildren();
    const event = model.get();
    root.hidden = !event;
    if (!event) return;
    root.append(
      el("span", {
        text: event.name
          ? t("Recording saved: {name}", { name: event.name })
          : t("Recording saved"),
      }),
    );
    if (event.token !== null && event.token !== undefined)
      root.append(
        el("button", {
          text: t("Show folder"),
          onClick: async () => {
            try {
              await adapter.bridge.recording.revealSaved(event.token);
            } catch (error) {
              onError(error);
            }
          },
        }),
      );
    root.append(
      iconButton("close", t("Dismiss message"), () => model.dismiss()),
    );
  }
  return {
    render,
    notify(event) {
      if (event.type === "recording_saved") model.show(event);
      if (
        event.type === "recording_expired" &&
        (event.token === undefined || model.get()?.token === event.token)
      )
        model.dismiss();
    },
    dispose() {
      model.dispose();
      root.replaceChildren();
    },
  };
}
