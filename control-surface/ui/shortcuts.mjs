export function mountShortcuts(
  root,
  { commands, adapter, blocked = () => false, actionHistory = adapter.bridge.history, onError },
) {
  const keydown = (e) => {
    if (blocked() || e.isComposing || e.defaultPrevented || e.altKey) return;
    const key = e.key.toLowerCase(),
      mod = e.ctrlKey || e.metaKey,
      typing =
        e.target instanceof Element &&
        !!e.target.closest(
          'input:not([type="range"]),textarea,select,[contenteditable]:not([contenteditable="false"])',
        );
    if (!typing && mod && (key === "z" || (key === "y" && !e.shiftKey))) {
      e.preventDefault();
      if (e.repeat || actionHistory.getStatus?.().disabled) return;
      const direction = key === "y" || e.shiftKey ? "redo" : "undo";
      try {
        Promise.resolve(actionHistory[direction]()).catch(onError);
      } catch (error) {
        onError(error);
      }
      return;
    }
    if (e.repeat) return;
    let action;
    if (mod && !e.shiftKey && ["s", "o", "n"].includes(key)) {
      action = () => {
        if (typing) e.target.blur();
        return commands.run({ s: "save", o: "open", n: "new" }[key]);
      };
    } else if (!typing && mod && key === "p" && !e.shiftKey)
      action = () => adapter.bridge.performance.open();
    else if (mod && key === "w" && !e.shiftKey)
      action = async () => {
        await commands.flush();
        await adapter.window.close();
      };
    else if (
      !typing &&
      !mod &&
      !e.shiftKey &&
      key === " " &&
      !(
        e.target instanceof Element &&
        e.target.closest('button,[role="button"]')
      )
    )
      action = () =>
        adapter.bridge.transport.setPlaying(!adapter.currentState().playing);
    if (!action) return;
    e.preventDefault();
    try {
      Promise.resolve(action()).catch(onError);
    } catch (error) {
      onError(error);
    }
  };
  root.addEventListener("keydown", keydown);
  return () => root.removeEventListener("keydown", keydown);
}
