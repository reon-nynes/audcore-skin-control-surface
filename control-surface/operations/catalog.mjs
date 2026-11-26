import { validateOperation } from "../project/codec.mjs";
import { t } from "../ui/i18n.mjs";
const definitions = [
  ["transport.playing", "Transport", "boolean", "playing"],
  ["channel.mute", "Mute", "boolean", "muted"],
  ["channel.hidden", "Hidden", "boolean", "hidden"],
  ["channel.solo", "Solo", "boolean", "solo"],
  ["channel.soloSafe", "Solo safe", "boolean", "soloSafe"],
  ["channel.gain", "Gain (dB)", "number", "gainDb", -60, 12, 0.1],
  ["channel.recording", "Recording", "boolean", "recording"],
  ["channel.phase", "Phase (°)", "number", "phase", 0, 360, 1],
  ["channel.fxBypass", "FX bypass", "boolean", "fxBypass"],
  ["channel.name", "Name", "string", "name"],
  ["send.level", "Send level (dB)", "number", "levelDb", -60, 6, 0.1],
  ["send.enabled", "Send enabled", "boolean", "enabled"],
  ["send.tap", "Send tap", "number", "tap", 0, 2, 1],
  ["effect.bypass", "Effect bypass", "boolean", "bypass"],
  ["effect.offline", "Effect offline", "boolean", "offline"],
  ["effect.wet", "Effect wet", "number", "wet", 0, 1, 0.01],
  ["effect.primary", "Effect parameter", "number", "normalized", 0, 1, 0.001],
].map(([kind, label, type, field, min, max, step]) => ({
  kind,
  label,
  type,
  field,
  min,
  max,
  step,
  scope: kind.split(".")[0],
  recordable: true,
}));
export function getOperationDefinitions(capabilities = {}) {
  return definitions.filter(
    (d) =>
      (d.kind !== "effect.primary" || capabilities.primary !== false) &&
      (d.kind !== "effect.offline" || capabilities.effectOffline !== false),
  );
}
export function operationKey(op) {
  return JSON.stringify([
    op.kind,
    op.channel ?? null,
    op.instance ?? null,
    op.sendTarget ?? null,
    op.sendDiscriminator ?? null,
    op.parameter ?? null,
  ]);
}
export function resolveOperation(op, state) {
  validateOperation(op);
  if (!state.ready) throw Error("Waiting for audcore state");
  const definition = definitions.find((d) => d.kind === op.kind);
  if (!definition)
    throw Error(`Operation unavailable in this host: ${op.kind}`);
  if (
    definition.type === "number" &&
    (op.value < definition.min || op.value > definition.max)
  )
    throw Error("Operation value is out of range");
  if (definition.scope === "transport") return { definition };
  const channel = state.channels.get(op.channel);
  if (!channel) throw Error("Channel is missing");
  if (definition.scope === "channel") return { definition, channel };
  if (definition.scope === "effect") {
    const matches = channel.effects.filter((e) => e.instance === op.instance);
    if (matches.length !== 1) throw Error("Effect is missing or ambiguous");
    const effect = matches[0];
    if (op.kind === "effect.primary") {
      const parameter = effect.primaries.find((p) => p.id === op.parameter);
      if (!parameter)
        throw Error(
          "Effect parameter is unavailable or its primary selection changed",
        );
      return { definition, channel, effect, parameter };
    }
    return { definition, channel, effect };
  }
  const matches = channel.sends.filter(
    (s) =>
      s.discriminator === op.sendDiscriminator &&
      s.targetChannelId === op.sendTarget,
  );
  if (matches.length !== 1) throw Error("Send is missing or its route changed");
  if (matches[0].replayable === false)
    throw Error(
      "Send destination has no stable replay identity; use its native control",
    );
  return { definition, channel, send: matches[0] };
}
export function readOperationValue(op, state) {
  const t = resolveOperation(op, state),
    d = t.definition;
  if (d.scope === "transport") return state.playing;
  if (op.kind === "channel.name") return t.channel.identity.name;
  if (op.kind === "effect.primary") return t.parameter.normalized;
  return (t.effect || t.send || t.channel)[d.field];
}
export function enumerateOperations(state, defs = definitions) {
  const result = [];
  for (const d of defs) {
    if (d.scope === "transport") {
      result.push({ kind: d.kind, value: state.playing });
      continue;
    }
    for (const c of state.channels.values()) {
      if (d.scope === "channel")
        result.push({
          kind: d.kind,
          channel: c.id,
          value: d.kind === "channel.name" ? c.identity.name : c[d.field],
        });
      if (d.scope === "effect")
        for (const e of c.effects) {
          if (d.kind === "effect.primary") {
            for (const parameter of e.primaries)
              result.push({
                kind: d.kind,
                channel: c.id,
                instance: e.instance,
                parameter: parameter.id,
                value: parameter.normalized,
              });
          } else
            result.push({
              kind: d.kind,
              channel: c.id,
              instance: e.instance,
              value: e[d.field],
            });
        }
      if (d.scope === "send")
        for (const s of c.sends)
          if (s.discriminator && s.replayable !== false)
            result.push({
              kind: d.kind,
              channel: c.id,
              sendTarget: s.targetChannelId,
              sendDiscriminator: s.discriminator,
              value: s[d.field],
            });
    }
  }
  return result;
}
export function diffRecordable(before, after, defs = definitions) {
  const previous = new Map(
    enumerateOperations(before, defs).map((op) => [operationKey(op), op]),
  );
  return enumerateOperations(after, defs).flatMap((op) => {
    const key = operationKey(op),
      old = previous.get(key);
    if (!old || Object.is(old.value, op.value)) return [];
    const { kind, value, ...target } = op;
    return [
      {
        key,
        kind,
        target,
        before: old.value,
        after: value,
        epoch: after.epoch,
      },
    ];
  });
}
export function describeOperation(op, state) {
  const d = definitions.find((d) => d.kind === op.kind);
  const c = state.channels.get(op.channel);
  const e = c?.effects.find((e) => e.instance === op.instance);
  const send = c?.sends.find((s) => s.discriminator === op.sendDiscriminator);
  const dest = send && state.channels.get(send.targetChannelId);
  return [
    c?.name || (op.channel ? t("Missing channel") : null),
    e?.name || (op.instance ? t("Missing effect") : null),
    op.kind === "effect.primary"
      ? e?.primaries.find((p) => p.id === op.parameter)?.name ||
        t("Parameter {id}", { id: op.parameter })
      : null,
    send ? dest?.name || send.targetChannelId : null,
    d ? t(d.label) : op.kind,
  ]
    .filter(Boolean)
    .join(" · ");
}
