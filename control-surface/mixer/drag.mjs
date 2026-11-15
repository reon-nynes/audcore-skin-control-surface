// Fixed overlays need the same clipping as the rows they describe, including
// nested FX/send scrollports, mixer scrollbars and the scaled app viewport.
function visibleBounds(element) {
  const bounds = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
  for (let node = element.parentElement; node; node = node.parentElement) {
    const style = getComputedStyle(node),
      rect = node.getBoundingClientRect(),
      sx = rect.width / Math.max(1, node.offsetWidth),
      sy = rect.height / Math.max(1, node.offsetHeight);
    if (style.overflowX !== "visible") {
      bounds.left = Math.max(bounds.left, rect.left + node.clientLeft * sx);
      bounds.right = Math.min(
        bounds.right,
        rect.left + (node.clientLeft + node.clientWidth) * sx,
      );
    }
    if (style.overflowY !== "visible") {
      bounds.top = Math.max(bounds.top, rect.top + node.clientTop * sy);
      bounds.bottom = Math.min(
        bounds.bottom,
        rect.top + (node.clientTop + node.clientHeight) * sy,
      );
    }
  }
  return bounds;
}
/** One fixed cue. Hovering never inserts or clones mixer content. */
export function createMixerDrag(
  root,
  { onDrop, onKeyboard, onError, onActive, canDrop = () => true },
) {
  const cue = document.createElement("div");
  cue.className = "mixer-drop-cue";
  cue.setAttribute("aria-hidden", "true");
  cue.hidden = true;
  document.body.append(cue);
  let cancel,
    ignoredNode,
    ignoreUntil = 0,
    keyboardBusy = false,
    pending = false;
  const swallow = (e) => {
    if (performance.now() < ignoreUntil && ignoredNode?.contains(e.target)) {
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
        if (pending || keyboardBusy) return;
        keyboardBusy = true;
        onActive(true);
        Promise.resolve(onKeyboard(payload, keys.indexOf(e.key) ? 1 : -1))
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
        node.setPointerCapture(e.pointerId);
        const start = { x: e.clientX, y: e.clientY };
        let active = false,
          drop;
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
            node.classList.add("drag-source");
            root.dataset.dragging = "true";
          }
          cue.hidden = true;
          drop = undefined;
          const candidate = document
            .elementFromPoint(ev.clientX, ev.clientY)
            ?.closest(
              payload.kind === "track" ? ".channel-strip" : "[data-drop-kind]",
            );
          if (
            !candidate ||
            !root.contains(candidate) ||
            (payload.kind !== "track" &&
              candidate.dataset.dropKind !== payload.kind)
          )
            return;
          const rect = candidate.getBoundingClientRect(),
            track = payload.kind === "track",
            occupied = track || candidate.dataset.occupied === "true";
          const insert = occupied
            ? (
                track
                  ? ev.clientX > rect.left + rect.width / 2
                  : ev.clientY > rect.top + rect.height / 2
              )
              ? "after"
              : "before"
            : undefined;
          const target = { dataset: { ...candidate.dataset, insert } };
          if (!canDrop(payload, target)) return;
          drop = target;
          const bounds = visibleBounds(candidate),
            rootRect = root.getBoundingClientRect(),
            left = track
              ? insert === "after"
                ? rect.right
                : rect.left
              : rect.left,
            top = track
              ? rootRect.top
              : occupied && insert === "after"
                ? rect.bottom - 2
                : rect.top,
            right = left + (track ? 2 : rect.width),
            bottom = track
              ? rootRect.bottom
              : top + (occupied ? 2 : rect.height),
            clipped = {
              left: Math.max(left, bounds.left),
              top: Math.max(top, bounds.top),
              right: Math.min(right, bounds.right),
              bottom: Math.min(bottom, bounds.bottom),
            };
          if (clipped.right <= clipped.left || clipped.bottom <= clipped.top)
            return;
          cue.className = `mixer-drop-cue ${track ? "track" : occupied ? "insert" : "slot"}`;
          cue.dataset.kind = track ? "track" : occupied ? "insert" : "slot";
          Object.assign(cue.style, {
            left: `${clipped.left}px`,
            top: `${clipped.top}px`,
            width: `${clipped.right - clipped.left}px`,
            height: `${clipped.bottom - clipped.top}px`,
          });
          cue.hidden = false;
        };
        const finish = (ev) => {
          if (active && ev.type === "pointerup") move(ev);
          node.removeEventListener("pointermove", move);
          node.removeEventListener("pointerup", finish);
          node.removeEventListener("pointercancel", abort);
          cancel = undefined;
          cue.hidden = true;
          node.classList.remove("drag-source");
          delete root.dataset.dragging;
          if (active) {
            ignoredNode = node;
            ignoreUntil = performance.now() + 250;
            Promise.resolve(
              ev.type === "pointerup" && drop
                ? onDrop(payload, drop)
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
      cue.remove();
      root.removeEventListener("click", swallow, true);
    },
  };
}
