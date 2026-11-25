/** Pure routing-graph helpers, send-level fill, arrow geometry, and hover SVG overlay. */

export function sendLevelFillFraction(levelDb, maxDb = 0) {
  if (!Number.isFinite(levelDb)) return 0;
  return Math.max(0, Math.min(1, (levelDb + 60) / (60 + maxDb)));
}

export function effectAcceptsSidechain(effect, raw) {
  if (!effect?.identity) return false;
  const info = raw?.effectInfo?.[effect.identity.instance];
  if (typeof info?.hasSidechain === "boolean") return info.hasSidechain;
  if (typeof effect.identity.latency_cache?.has_sidechain === "boolean")
    return effect.identity.latency_cache.has_sidechain;
  return false;
}

export function connectedSidechainInstances(state) {
  const connected = new Set();
  if (!state?.channels) return connected;
  for (const channel of state.channels.values()) {
    for (const send of channel.sends || []) {
      if (send.enabled && send.identity?.dest?.kind === "sidechain") {
        const instance = send.identity.dest.instance;
        if (Number.isSafeInteger(instance)) connected.add(instance);
      }
    }
  }
  return connected;
}

export function receivingSidechainInstances(state) {
  const receiving = new Set();
  if (!state?.channels) return receiving;
  for (const channel of state.channels.values()) {
    for (const send of channel.sends || []) {
      if (send.identity?.dest?.kind === "sidechain") {
        const instance = send.identity.dest.instance;
        if (Number.isSafeInteger(instance)) receiving.add(instance);
      }
    }
  }
  return receiving;
}

export function connectedSignalChainChannels(state, startChannelId) {
  const result = new Set();
  if (!state?.channels?.has(startChannelId)) return result;
  const owners = buildEffectOwners(state);
  const undirected = new Map();
  const link = (a, b) => {
    if (!a || !b || a === b) return;
    if (!undirected.has(a)) undirected.set(a, new Set());
    if (!undirected.has(b)) undirected.set(b, new Set());
    undirected.get(a).add(b);
    undirected.get(b).add(a);
  };
  for (const channel of state.channels.values()) {
    for (const send of channel.sends || []) {
      const dest = send.identity?.dest;
      if (dest?.kind === "chain" && state.channels.has(send.targetChannelId)) {
        link(channel.id, send.targetChannelId);
      } else if (dest?.kind === "sidechain") {
        const owner = owners.get(dest.instance);
        if (owner) link(channel.id, owner);
      }
    }
  }
  result.add(startChannelId);
  const queue = [startChannelId];
  while (queue.length) {
    const current = queue.shift();
    for (const neighbor of undirected.get(current) || []) {
      if (!result.has(neighbor)) {
        result.add(neighbor);
        queue.push(neighbor);
      }
    }
  }
  return result;
}

function buildEffectOwners(state) {
  const owners = new Map();
  for (const channel of state.channels.values()) {
    for (const effect of channel.effects || []) {
      const instance = effect.identity?.instance;
      if (Number.isSafeInteger(instance)) owners.set(instance, channel.id);
    }
  }
  return owners;
}

function isReachable(state, fromChannelId, goalChannelId, owners) {
  if (fromChannelId === goalChannelId) return true;
  const adj = new Map();
  for (const channel of state.channels.values()) {
    const next = new Set();
    for (const send of channel.sends || []) {
      const dest = send.identity?.dest;
      if (dest?.kind === "chain" && state.channels.has(send.targetChannelId)) {
        next.add(send.targetChannelId);
      } else if (dest?.kind === "sidechain") {
        const owner = owners.get(dest.instance);
        if (owner) next.add(owner);
      }
    }
    adj.set(channel.id, next);
  }
  const visited = new Set([fromChannelId]);
  const queue = [fromChannelId];
  while (queue.length) {
    const current = queue.shift();
    for (const neighbor of adj.get(current) || []) {
      if (neighbor === goalChannelId) return true;
      if (!visited.has(neighbor)) {
        visited.add(neighbor);
        queue.push(neighbor);
      }
    }
  }
  return false;
}

export function canAddSendRoute(state, sourceChannelId, target) {
  if (!state?.ready || !sourceChannelId || !target) return false;
  const source = state.channels.get(sourceChannelId);
  const destination = state.channels.get(target.channelId);
  if (!source || !destination) return false;
  if (target.channelId === sourceChannelId) return false;
  if (target.kind === "chain") {
    if (
      (source.sends || []).some(
        (s) =>
          s.identity?.dest?.kind === "chain" &&
          s.targetChannelId === target.channelId,
      )
    )
      return false;
  } else if (target.kind === "sidechain") {
    const effect = (destination.effects || []).find(
      (e) => e.identity?.instance === target.effectInstance,
    );
    if (
      !effect ||
      effect.offline ||
      !effectAcceptsSidechain(effect, state.raw)
    )
      return false;
    if (
      (source.sends || []).some(
        (s) =>
          s.identity?.dest?.kind === "sidechain" &&
          s.identity.dest.instance === target.effectInstance,
      )
    )
      return false;
  } else {
    return false;
  }
  const owners = buildEffectOwners(state);
  return !isReachable(state, target.channelId, sourceChannelId, owners);
}

export function resolveHoverConnections(state, hover) {
  if (!state?.ready || !hover) return [];
  const owners = buildEffectOwners(state);
  const result = [];
  if (hover.kind === "send") {
    const source = state.channels.get(hover.channelId);
    if (!source || source.hidden) return [];
    const send = (source.sends || []).find(
      (s) => s.discriminator === hover.sendId,
    );
    const dest = send?.identity?.dest;
    if (!send || !dest) return [];
    if (dest.kind === "chain") {
      const target = state.channels.get(send.targetChannelId);
      if (!target || target.hidden) return [];
      result.push({
        sourceChannelId: source.id,
        sendId: send.discriminator,
        targetKind: "input",
        targetChannelId: target.id,
        color: source.displayColor,
        enabled: Boolean(send.enabled) && !source.muted,
      });
    } else if (dest.kind === "sidechain") {
      const targetId = owners.get(dest.instance);
      const target = targetId ? state.channels.get(targetId) : null;
      if (!target || target.hidden) return [];
      result.push({
        sourceChannelId: source.id,
        sendId: send.discriminator,
        targetKind: "effect",
        targetChannelId: target.id,
        targetEffectInstance: dest.instance,
        color: source.displayColor,
        enabled: Boolean(send.enabled) && !source.muted,
      });
    }
    return result;
  }
  if (hover.kind === "input") {
    const target = state.channels.get(hover.channelId);
    if (!target || target.hidden) return [];
    for (const source of state.channels.values()) {
      if (source.hidden) continue;
      for (const send of source.sends || []) {
        if (
          send.identity?.dest?.kind === "chain" &&
          send.targetChannelId === target.id
        ) {
          result.push({
            sourceChannelId: source.id,
            sendId: send.discriminator,
            targetKind: "input",
            targetChannelId: target.id,
            color: source.displayColor,
            enabled: Boolean(send.enabled) && !source.muted,
          });
        }
      }
    }
    return result;
  }
  if (hover.kind === "effect") {
    const target = state.channels.get(hover.channelId);
    if (!target || target.hidden) return [];
    for (const source of state.channels.values()) {
      if (source.hidden) continue;
      for (const send of source.sends || []) {
        if (
          send.identity?.dest?.kind === "sidechain" &&
          send.identity.dest.instance === hover.effectInstance
        ) {
          result.push({
            sourceChannelId: source.id,
            sendId: send.discriminator,
            targetKind: "effect",
            targetChannelId: target.id,
            targetEffectInstance: hover.effectInstance,
            color: source.displayColor,
            enabled: Boolean(send.enabled) && !source.muted,
          });
        }
      }
    }
  }
  return result;
}

const SVG_NS = "http://www.w3.org/2000/svg";

export function buildRoutingGeometry(
  items,
  { scale = 1, multiColorCap = "var(--accent)" } = {},
) {
  const s = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const headLen = 18 * s;
  const headHalfW = 11 * s;
  const stems = [];
  const capGroups = new Map();

  for (const item of items || []) {
    const { id, srcRect, dstRect, targetKey, color, enabled, mixerRect } = item;
    if (!srcRect || !dstRect) continue;
    const srcMidX = (srcRect.left + srcRect.right) / 2;
    const dstMidX = (dstRect.left + dstRect.right) / 2;
    const y1 = (srcRect.top + srcRect.bottom) / 2;
    const y2 = (dstRect.top + dstRect.bottom) / 2;

    let x1, dir1, arrivalSide, tipX, approachDir, sameColumn;
    if (dstMidX > srcMidX + 1) {
      x1 = srcRect.right;
      dir1 = 1;
      arrivalSide = "left";
      tipX = dstRect.left;
      approachDir = 1;
      sameColumn = false;
    } else if (dstMidX < srcMidX - 1) {
      x1 = srcRect.left;
      dir1 = -1;
      arrivalSide = "right";
      tipX = dstRect.right;
      approachDir = -1;
      sameColumn = false;
    } else {
      sameColumn = true;
      const useRight = mixerRect && srcRect.left - mixerRect.left < 48 * s;
      if (useRight) {
        x1 = srcRect.right;
        dir1 = 1;
        arrivalSide = "right";
        tipX = dstRect.right;
        approachDir = -1;
      } else {
        x1 = srcRect.left;
        dir1 = -1;
        arrivalSide = "left";
        tipX = dstRect.left;
        approachDir = 1;
      }
    }

    const baseX = tipX - approachDir * headLen;
    const x2 = baseX;
    const handle = sameColumn
      ? Math.max(40 * s, Math.min(96 * s, Math.abs(y2 - y1) * 0.35))
      : Math.max(40 * s, Math.min(220 * s, Math.abs(x2 - x1) * 0.5));
    const cx1 = x1 + dir1 * handle;
    const cy1 = y1;
    const cx2 = x2 - approachDir * handle;
    const cy2 = y2;
    const d = `M ${x1} ${y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x2} ${y2}`;

    stems.push({
      id,
      d,
      x1,
      y1,
      cx1,
      cy1,
      cx2,
      cy2,
      x2,
      y2,
      arrivalSide,
      color,
      enabled: Boolean(enabled),
      targetKey,
    });

    const groupKey = `${targetKey}|${arrivalSide}`;
    let group = capGroups.get(groupKey);
    if (!group) {
      group = {
        targetKey,
        arrivalSide,
        tipX,
        tipY: y2,
        baseX,
        colors: new Set(),
        enabled: false,
      };
      capGroups.set(groupKey, group);
    }
    group.colors.add(color);
    if (enabled) group.enabled = true;
  }

  const caps = [];
  for (const group of capGroups.values()) {
    const color =
      group.colors.size === 1 ? [...group.colors][0] : multiColorCap;
    const points = `${group.tipX},${group.tipY} ${group.baseX},${group.tipY - headHalfW} ${group.baseX},${group.tipY + headHalfW}`;
    caps.push({
      targetKey: group.targetKey,
      arrivalSide: group.arrivalSide,
      points,
      tipX: group.tipX,
      tipY: group.tipY,
      baseX: group.baseX,
      color,
      enabled: group.enabled,
    });
  }

  return { stems, caps };
}

function mixerInnerRect(root) {
  const rect = root.getBoundingClientRect();
  const sx = rect.width / Math.max(1, root.offsetWidth);
  const sy = rect.height / Math.max(1, root.offsetHeight);
  const left = rect.left + root.clientLeft * sx;
  const top = rect.top + root.clientTop * sy;
  const width = root.clientWidth * sx;
  const height = root.clientHeight * sy;
  return {
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
  };
}

function clampRectVertical(rect, container) {
  if (!container) return rect;
  const bounds = container.getBoundingClientRect();
  if (bounds.height <= 0) return rect;
  const mid = (rect.top + rect.bottom) / 2;
  const pad = Math.min(4, bounds.height / 2);
  const clampedMid = Math.max(bounds.top + pad, Math.min(bounds.bottom - pad, mid));
  if (clampedMid === mid) return rect;
  const half = (rect.bottom - rect.top) / 2;
  return {
    left: rect.left,
    right: rect.right,
    top: clampedMid - half,
    bottom: clampedMid + half,
  };
}

function resolveHoverDescriptor(root, target) {
  if (!target || !root.contains(target)) return null;
  const sendRow = target.closest?.(".send-row[data-occupied]");
  if (sendRow && root.contains(sendRow)) {
    const channelId = sendRow.dataset.channel;
    const sendId = sendRow.dataset.sendId;
    if (channelId && sendId) return { kind: "send", channelId, sendId };
  }
  const input = target.closest?.(".channel-input[data-channel]");
  if (input && root.contains(input)) {
    return { kind: "input", channelId: input.dataset.channel };
  }
  const fxRow = target.closest?.(".effect-row[data-occupied]");
  if (fxRow && root.contains(fxRow)) {
    const channelId = fxRow.dataset.channel;
    const effectInstance = Number(fxRow.dataset.effectInstance);
    if (channelId && Number.isSafeInteger(effectInstance))
      return { kind: "effect", channelId, effectInstance };
  }
  return null;
}

export function fallbackInputRect(stripRect) {
  return {
    left: stripRect.left,
    right: stripRect.right,
    top: stripRect.top,
    bottom: Math.min(stripRect.bottom, stripRect.top + 28),
    width: stripRect.width,
    height: Math.min(stripRect.height, 28),
  };
}

export function createRoutingOverlay(root, { getState, getScale }) {
  const host = root.parentElement || document.body;
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "mixer-routing-overlay");
  svg.setAttribute("aria-hidden", "true");
  svg.style.display = "none";
  host.append(svg);

  let activeHover = null;
  let disposed = false;

  const hide = () => {
    svg.style.display = "none";
    svg.replaceChildren();
  };

  const findSendNode = (channelId, sendId) => {
    for (const node of root.querySelectorAll(".send-row[data-occupied]")) {
      if (node.dataset.channel === channelId && node.dataset.sendId === sendId)
        return node;
    }
    return null;
  };

  const findInputNode = (channelId) => {
    for (const node of root.querySelectorAll(".channel-input[data-channel]")) {
      if (node.dataset.channel === channelId) return node;
    }
    return null;
  };

  const findStripNode = (channelId) => {
    for (const node of root.querySelectorAll(".channel-strip[data-channel]")) {
      if (node.dataset.channel === channelId) return node;
    }
    return null;
  };

  const findEffectNode = (effectInstance) => {
    const key = String(effectInstance);
    for (const node of root.querySelectorAll(
      ".effect-row[data-effect-instance]",
    )) {
      if (node.dataset.effectInstance === key) return node;
    }
    return null;
  };

  function draw() {
    if (
      disposed ||
      !activeHover ||
      root.dataset.dragging ||
      getComputedStyle(root).visibility === "hidden"
    ) {
      hide();
      return;
    }
    const state = getState();
    const connections = resolveHoverConnections(state, activeHover);
    if (!connections.length) {
      hide();
      return;
    }
    const scale = getScale?.() || 1;
    const hostRect = host.getBoundingClientRect();
    const toLocal = (rect) => ({
      left: (rect.left - hostRect.left) / scale,
      right: (rect.right - hostRect.left) / scale,
      top: (rect.top - hostRect.top) / scale,
      bottom: (rect.bottom - hostRect.top) / scale,
    });
    const rawMixerRect = mixerInnerRect(root);
    const localMixer = toLocal(rawMixerRect);
    const mixerRect = {
      ...localMixer,
      width: localMixer.right - localMixer.left,
      height: localMixer.bottom - localMixer.top,
    };
    if (mixerRect.width <= 0 || mixerRect.height <= 0) {
      hide();
      return;
    }
    const items = [];
    for (const conn of connections) {
      const srcEl = findSendNode(conn.sourceChannelId, conn.sendId);
      if (!srcEl) continue;
      let rawDstRect = null;
      if (conn.targetKind === "input") {
        const inputEl = findInputNode(conn.targetChannelId);
        if (inputEl) {
          rawDstRect = inputEl.getBoundingClientRect();
        } else {
          const stripEl = findStripNode(conn.targetChannelId);
          if (stripEl) {
            rawDstRect = fallbackInputRect(stripEl.getBoundingClientRect());
          }
        }
      } else {
        const dstEl = findEffectNode(conn.targetEffectInstance);
        if (dstEl) {
          rawDstRect = clampRectVertical(
            dstEl.getBoundingClientRect(),
            dstEl.closest(".fx-list"),
          );
        }
      }
      if (!rawDstRect) continue;
      const srcRect = toLocal(
        clampRectVertical(
          srcEl.getBoundingClientRect(),
          srcEl.closest(".send-list"),
        ),
      );
      const dstRect = toLocal(rawDstRect);
      const targetKey =
        conn.targetKind === "input"
          ? `input:${conn.targetChannelId}`
          : `effect:${conn.targetEffectInstance}`;
      items.push({
        id: `${conn.sourceChannelId}:${conn.sendId}->${targetKey}`,
        srcRect,
        dstRect,
        targetKey,
        color: conn.color,
        enabled: conn.enabled,
        mixerRect,
      });
    }
    if (!items.length) {
      hide();
      return;
    }

    const { stems, caps } = buildRoutingGeometry(items, { scale: 1 });
    const strokeWidth = 7;
    const activeGroup = document.createElementNS(SVG_NS, "g");
    activeGroup.setAttribute("class", "mixer-routing-active");
    const disabledGroup = document.createElementNS(SVG_NS, "g");
    disabledGroup.setAttribute("class", "mixer-routing-disabled");

    for (const stem of stems) {
      const path = document.createElementNS(SVG_NS, "path");
      path.setAttribute("class", "mixer-routing-stem");
      path.setAttribute("d", stem.d);
      path.setAttribute("stroke", stem.color);
      path.setAttribute("stroke-width", String(strokeWidth));
      path.dataset.arrivalSide = stem.arrivalSide;
      (stem.enabled ? activeGroup : disabledGroup).append(path);
    }

    for (const cap of caps) {
      const poly = document.createElementNS(SVG_NS, "polygon");
      poly.setAttribute("class", "mixer-routing-cap");
      poly.setAttribute("points", cap.points);
      poly.setAttribute("fill", cap.color);
      poly.dataset.arrivalSide = cap.arrivalSide;
      (cap.enabled ? activeGroup : disabledGroup).append(poly);
    }

    svg.replaceChildren();
    if (disabledGroup.childNodes.length) svg.append(disabledGroup);
    if (activeGroup.childNodes.length) svg.append(activeGroup);

    svg.style.left = `${mixerRect.left}px`;
    svg.style.top = `${mixerRect.top}px`;
    svg.style.width = `${mixerRect.width}px`;
    svg.style.height = `${mixerRect.height}px`;
    svg.setAttribute(
      "viewBox",
      `${mixerRect.left} ${mixerRect.top} ${mixerRect.width} ${mixerRect.height}`,
    );
    svg.style.display = "block";
  }

  const sameHover = (a, b) =>
    a === b ||
    (a &&
      b &&
      a.kind === b.kind &&
      a.channelId === b.channelId &&
      a.sendId === b.sendId &&
      a.effectInstance === b.effectInstance);

  const onPointerOver = (event) => {
    if (root.dataset.dragging) {
      activeHover = null;
      hide();
      return;
    }
    const next = resolveHoverDescriptor(root, event.target);
    if (sameHover(activeHover, next)) return;
    activeHover = next;
    draw();
  };

  const onClear = () => {
    activeHover = null;
    hide();
  };

  const onSync = () => {
    if (activeHover) draw();
  };

  root.addEventListener("pointerover", onPointerOver);
  root.addEventListener("pointerleave", onClear);
  root.addEventListener("scroll", onSync, true);
  window.addEventListener("resize", onSync);
  window.addEventListener("blur", onClear);

  return {
    refresh: onSync,
    clear: onClear,
    dispose() {
      disposed = true;
      activeHover = null;
      root.removeEventListener("pointerover", onPointerOver);
      root.removeEventListener("pointerleave", onClear);
      root.removeEventListener("scroll", onSync, true);
      window.removeEventListener("resize", onSync);
      window.removeEventListener("blur", onClear);
      svg.remove();
    },
  };
}
