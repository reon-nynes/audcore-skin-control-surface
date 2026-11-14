/** Pointer-only mixer drag. Native HTML dragging and text selection are deliberately unused. */
export function createMixerDrag(
  root,
  { onDrop, onKeyboard, onError, onActive },
) {
  let cancel,
    ignoreClickUntil = 0,
    ignoredNode,
    keyboardBusy = false,
    pending = false;
  const swallow = (e) => {
    if (
      performance.now() < ignoreClickUntil &&
      ignoredNode?.contains(e.target)
    ) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  };
  root.addEventListener("click", swallow, true);
  return {
    bind(node, payload) {
      node.draggable = false;
      node.setAttribute(
        "aria-keyshortcuts",
        payload.kind === "track"
          ? "Alt+ArrowLeft Alt+ArrowRight"
          : "Alt+ArrowUp Alt+ArrowDown",
      );
      node.onkeydown = (e) => {
        const keys =
          payload.kind === "track"
            ? ["ArrowLeft", "ArrowRight"]
            : ["ArrowUp", "ArrowDown"];
        if (!e.altKey || !keys.includes(e.key)) return;
        e.preventDefault();
        e.stopPropagation();
        if (keyboardBusy || pending) return;
        keyboardBusy = true;
        onActive(true);
        Promise.resolve(onKeyboard(payload, keys.indexOf(e.key) === 0 ? -1 : 1))
          .catch(onError)
          .finally(() => {
            keyboardBusy = false;
            onActive(false);
          });
      };
      node.onpointerdown = (e) => {
        if (e.button !== 0 || pending || keyboardBusy) return;
        e.preventDefault();
        e.stopPropagation();
        cancel?.();
        const start = { x: e.clientX, y: e.clientY };
        let active = false,
          ghost,
          drop;
        node.setPointerCapture(e.pointerId);
        const clearDrop = () => {
          drop?.classList.remove(
            "drop-target",
            "insert-before",
            "insert-after",
            "track-insert-before",
            "track-insert-after",
          );
          drop = undefined;
        };
        const move = (ev) => {
          if (
            !active &&
            Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 4
          )
            return;
          if (!active) {
            active = true;
            pending = true;
            onActive(true);
            ghost = node.cloneNode(true);
            ghost.classList.add("mixer-drag-ghost");
            ghost.style.width = `${node.getBoundingClientRect().width}px`;
            document.body.append(ghost);
          }
          Object.assign(ghost.style, {
            left: `${ev.clientX + 10}px`,
            top: `${ev.clientY + 10}px`,
          });
          clearDrop();
          const hit = document.elementFromPoint(ev.clientX, ev.clientY);
          const candidate = hit?.closest(
            payload.kind === "track" ? ".channel-strip" : "[data-drop-kind]",
          );
          if (
            candidate &&
            root.contains(candidate) &&
            (payload.kind === "track" ||
              candidate.dataset.dropKind === payload.kind)
          ) {
            drop = candidate;
            if (payload.kind === "track" || drop.dataset.occupied === "true") {
              const bounds = drop.getBoundingClientRect(),
                track = payload.kind === "track";
              const after = track
                ? ev.clientX > bounds.left + bounds.width / 2
                : ev.clientY > bounds.top + bounds.height / 2;
              drop.dataset.insert = after ? "after" : "before";
              drop.classList.add(
                `${track ? "track-" : ""}insert-${drop.dataset.insert}`,
              );
            } else {
              delete drop.dataset.insert;
              drop.classList.add("drop-target");
            }
          }
        };
        const finish = (ev) => {
          node.removeEventListener("pointermove", move);
          node.removeEventListener("pointerup", finish);
          node.removeEventListener("pointercancel", abort);
          ghost?.remove();
          const target = drop;
          clearDrop();
          cancel = undefined;
          if (active) {
            ignoredNode = node;
            ignoreClickUntil = performance.now() + 250;
            Promise.resolve(
              ev.type !== "pointercancel" && target
                ? onDrop(payload, target)
                : undefined,
            )
              .catch(onError)
              .finally(() => {
                pending = false;
                onActive(false);
              });
          }
        };
        const abort = () => finish({ type: "pointercancel" });
        cancel = abort;
        node.addEventListener("pointermove", move);
        node.addEventListener("pointerup", finish);
        node.addEventListener("pointercancel", abort);
      };
    },
    dispose() {
      cancel?.();
      root.removeEventListener("click", swallow, true);
    },
  };
}
