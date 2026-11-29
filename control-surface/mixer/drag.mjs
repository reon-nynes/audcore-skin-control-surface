import { icon } from "../ui/dom.mjs";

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
export function resolveSendCreateHover({
  stripChannelId,
  overFxList,
  fxCandidates,
  hoveredFxInstance,
  canAccept,
}) {
  if (!stripChannelId) return { mode: "none", highlights: [], drop: undefined };
  if (overFxList) {
    const accepting = (fxCandidates || []).filter((effectInstance) =>
      canAccept({
        kind: "sidechain",
        channelId: stripChannelId,
        effectInstance,
      }),
    );
    if (accepting.length) {
      const drop = accepting.includes(hoveredFxInstance)
        ? {
            kind: "sidechain",
            channelId: stripChannelId,
            effectInstance: hoveredFxInstance,
          }
        : undefined;
      return {
        mode: "fx",
        highlights: accepting.map((effectInstance) => ({
          kind: "fx",
          channelId: stripChannelId,
          effectInstance,
          active: effectInstance === hoveredFxInstance,
        })),
        drop,
      };
    }
  }
  const chainTarget = { kind: "chain", channelId: stripChannelId };
  if (canAccept(chainTarget)) {
    return {
      mode: "track",
      highlights: [{ kind: "track", channelId: stripChannelId, active: true }],
      drop: chainTarget,
    };
  }
  return { mode: "none", highlights: [], drop: undefined };
}
/** One fixed cue. Hovering never inserts or clones mixer content. */
export function createMixerDrag(
  root,
  {
    onDrop,
    onKeyboard,
    onError,
    onActive,
    canDrop = () => true,
    canAddSend = () => false,
  },
) {
  const horizontal = (payload) =>
    payload.kind === "track" || payload.kind === "spacer";
  const cue = document.createElement("div");
  cue.className = "mixer-drop-cue";
  cue.setAttribute("aria-hidden", "true");
  cue.hidden = true;
  document.body.append(cue);
  const sendGhost = document.createElement("div");
  sendGhost.className = "mixer-send-drag-ghost";
  sendGhost.setAttribute("aria-hidden", "true");
  sendGhost.append(icon("plus"));
  sendGhost.hidden = true;
  document.body.append(sendGhost);
  const highlightPool = [];
  const clearHighlights = () => {
    for (const box of highlightPool) box.hidden = true;
  };
  const showHighlight = (index, element, className) => {
    const rect = element.getBoundingClientRect();
    const bounds = visibleBounds(element);
    const left = Math.max(rect.left, bounds.left);
    const top = Math.max(rect.top, bounds.top);
    const right = Math.min(rect.right, bounds.right);
    const bottom = Math.min(rect.bottom, bounds.bottom);
    if (right <= left || bottom <= top) return false;
    let box = highlightPool[index];
    if (!box) {
      box = document.createElement("div");
      box.setAttribute("aria-hidden", "true");
      document.body.append(box);
      highlightPool[index] = box;
    }
    box.className = `mixer-send-highlight ${className}`;
    Object.assign(box.style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${right - left}px`,
      height: `${bottom - top}px`,
    });
    box.hidden = false;
    return true;
  };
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
      const sendCreate = payload.kind === "send-create";
      if (!sendCreate) {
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
      }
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
            root.dataset.dragging = sendCreate ? "send-create" : "true";
          }
          cue.hidden = true;
          clearHighlights();
          drop = undefined;
          if (sendCreate) {
            sendGhost.style.left = `${ev.clientX + 12}px`;
            sendGhost.style.top = `${ev.clientY + 12}px`;
            sendGhost.hidden = false;
            sendGhost.classList.remove("can-drop");
            const hit = document.elementFromPoint(ev.clientX, ev.clientY);
            const strip = hit?.closest(".channel-strip");
            if (!strip || !root.contains(strip)) return;
            const stripChannelId = strip.dataset.channel;
            const fxList = hit?.closest(".fx-list");
            const overFxList = Boolean(fxList && strip.contains(fxList));
            const fxNodes = overFxList
              ? [...fxList.querySelectorAll(".effect-row[data-effect-instance]")]
              : [];
            const fxByInstance = new Map();
            const fxCandidates = [];
            for (const fxNode of fxNodes) {
              const inst = Number(fxNode.dataset.effectInstance);
              if (Number.isSafeInteger(inst)) {
                fxByInstance.set(inst, fxNode);
                fxCandidates.push(inst);
              }
            }
            const hoveredFx = overFxList
              ? hit?.closest(".effect-row[data-effect-instance]")
              : null;
            const hoveredFxInstance =
              hoveredFx && fxList.contains(hoveredFx)
                ? Number(hoveredFx.dataset.effectInstance)
                : null;
            const resolved = resolveSendCreateHover({
              stripChannelId,
              overFxList,
              fxCandidates,
              hoveredFxInstance: Number.isSafeInteger(hoveredFxInstance)
                ? hoveredFxInstance
                : null,
              canAccept: (target) => canAddSend(payload, target),
            });
            drop = resolved.drop;
            sendGhost.classList.toggle("can-drop", Boolean(drop));
            let poolIndex = 0;
            for (const hl of resolved.highlights) {
              const targetEl =
                hl.kind === "track"
                  ? strip
                  : fxByInstance.get(hl.effectInstance);
              if (!targetEl) continue;
              const cls =
                hl.kind === "track" ? "track" : hl.active ? "fx active" : "fx";
              if (showHighlight(poolIndex, targetEl, cls)) poolIndex++;
            }
            return;
          }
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
          window.removeEventListener("pointerdown", cancelOnRightClick, true);
          window.removeEventListener("contextmenu", suppressContextMenu, true);
          window.removeEventListener("pointercancel", abort, true);
          node.removeEventListener("lostpointercapture", abort);
          window.removeEventListener("blur", abort);
          window.removeEventListener("pagehide", abort);
          cancel = undefined;
          cue.hidden = true;
          sendGhost.hidden = true;
          sendGhost.classList.remove("can-drop");
          clearHighlights();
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
        const cancelOnRightClick = (ev) => {
          if (ev.button !== 2) return;
          ev.preventDefault();
          ev.stopImmediatePropagation();
          cleanup(false);
        };
        const suppressContextMenu = (ev) => {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          cleanup(false);
        };
        cancel = () => cleanup();
        window.addEventListener("pointermove", move, true);
        window.addEventListener("pointerup", finish, true);
        window.addEventListener("pointerdown", cancelOnRightClick, true);
        window.addEventListener("contextmenu", suppressContextMenu, true);
        window.addEventListener("pointercancel", abort, true);
        node.addEventListener("lostpointercapture", abort);
        window.addEventListener("blur", abort);
        window.addEventListener("pagehide", abort);
        node.setPointerCapture(pointerId);
      };
    },
    cancel: () => cancel?.(),
    dispose() {
      cancel?.();
      cue.remove();
      sendGhost.remove();
      for (const box of highlightPool) box.remove();
      highlightPool.length = 0;
      root.removeEventListener("click", swallow, true);
    },
  };
}
