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
export function resolveHorizontalDropBoundary(items, pointerX) {
  if (!items.length) return undefined;
  const candidates = [
    {
      x: items[0].left,
      beforeItem: items[0].key,
      alignRight: items[0].alignRight,
    },
  ];
  for (let index = 1; index < items.length; index++) {
    const previous = items[index - 1],
      item = items[index];
    if (previous.alignRight !== item.alignRight) {
      candidates.push(
        {
          x: previous.right,
          beforeItem: item.key,
          alignRight: previous.alignRight,
        },
        {
          x: item.left,
          beforeItem: item.key,
          alignRight: item.alignRight,
        },
      );
    } else {
      candidates.push({
        x: (previous.right + item.left) / 2,
        beforeItem: item.key,
        alignRight: item.alignRight,
      });
    }
  }
  const last = items.at(-1);
  candidates.push({
    x: last.right,
    beforeItem: "",
    alignRight: last.alignRight,
  });
  return candidates.reduce((closest, candidate) =>
    Math.abs(candidate.x - pointerX) < Math.abs(closest.x - pointerX)
      ? candidate
      : closest,
  );
}
/** One fixed cue. Hovering never inserts or clones mixer content. */
export function createMixerDrag(
  root,
  { onDrop, onKeyboard, onError, onActive, canDrop = () => true },
) {
  const horizontal = (payload) =>
    payload.kind === "track" || payload.kind === "spacer";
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
        horizontal(payload)
          ? "Alt+ArrowLeft Alt+ArrowRight"
          : "Alt+ArrowUp Alt+ArrowDown",
      );
      node.onkeydown = (e) => {
        const keys = horizontal(payload)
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
        const pointerId = e.pointerId,
          start = { x: e.clientX, y: e.clientY };
        let active = false,
          drop,
          finished = false;
        const move = (ev) => {
          if (ev.pointerId !== pointerId) return;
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
          let candidate = document
            .elementFromPoint(ev.clientX, ev.clientY)
            ?.closest(horizontal(payload) ? ".mixer" : "[data-drop-kind]");
          let boundary;
          if (horizontal(payload) && candidate === root) {
            const nodes = [...root.querySelectorAll("[data-mixer-item]")],
              items = nodes.map((node) => {
                const rect = node.getBoundingClientRect();
                return {
                  key: node.dataset.mixerItem,
                  alignRight: node.dataset.alignRight === "true",
                  left: rect.left,
                  right: rect.right,
                };
              });
            boundary = resolveHorizontalDropBoundary(items, ev.clientX);
            const index = nodes.findIndex(
              (node) => node.dataset.mixerItem === boundary?.beforeItem,
            );
            candidate = index >= 0 ? nodes[index] : nodes.at(-1);
          }
          if (
            !candidate ||
            !root.contains(candidate) ||
            (!horizontal(payload) &&
              candidate.dataset.dropKind !== payload.kind)
          )
            return;
          const rect = candidate.getBoundingClientRect(),
            track = horizontal(payload),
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
          const target = {
            dataset: boundary
              ? {
                  beforeItem: boundary.beforeItem,
                  targetAlignRight: String(boundary.alignRight),
                }
              : { ...candidate.dataset, insert },
          };
          if (!canDrop(payload, target)) return;
          drop = target;
          const bounds = visibleBounds(candidate),
            rootRect = root.getBoundingClientRect(),
            left = track ? boundary.x : rect.left,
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
        const cleanup = (commit = false, ev) => {
          if (finished) return;
          if (ev?.pointerId !== undefined && ev.pointerId !== pointerId) return;
          if (active && commit && ev) move(ev);
          finished = true;
          window.removeEventListener("pointermove", move, true);
          window.removeEventListener("pointerup", finish, true);
          window.removeEventListener("pointercancel", abort, true);
          node.removeEventListener("lostpointercapture", abort);
          window.removeEventListener("blur", abort);
          window.removeEventListener("pagehide", abort);
          cancel = undefined;
          cue.hidden = true;
          node.classList.remove("drag-source");
          delete root.dataset.dragging;
          const validDrop = active && commit && drop;
          if (active) {
            ignoredNode = node;
            ignoreUntil = performance.now() + 250;
            onActive(false);
          }
          if (validDrop) {
            Promise.resolve()
              .then(() => onDrop(payload, drop))
              .catch(onError)
              .finally(() => {
                pending = false;
              });
          } else pending = false;
        };
        const finish = (ev) => cleanup(true, ev),
          abort = (ev) => cleanup(false, ev);
        cancel = () => cleanup();
        window.addEventListener("pointermove", move, true);
        window.addEventListener("pointerup", finish, true);
        window.addEventListener("pointercancel", abort, true);
        node.addEventListener("lostpointercapture", abort);
        window.addEventListener("blur", abort);
        window.addEventListener("pagehide", abort);
        node.setPointerCapture(pointerId);
      };
    },
    dispose() {
      cancel?.();
      cue.remove();
      root.removeEventListener("click", swallow, true);
    },
  };
}
