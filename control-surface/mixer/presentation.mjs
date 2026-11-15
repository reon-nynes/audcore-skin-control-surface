export const SPACER_WIDTHS = [1 / 6, 1 / 4, 1 / 3, 1 / 2, 1];
export function formatSendLevel(value) {
  if (!Number.isFinite(value)) throw Error("Invalid send level");
  const text = value.toFixed(1);
  return Number(text) === 0 ? "0.0" : text;
}
export function linkGroups(channel) {
  return [
    ...new Set(
      [channel.identity.mute_group, channel.identity.recording_group]
        .filter((g) => g !== null && g !== undefined && String(g) !== "")
        .map(String),
    ),
  ];
}
export function mixerItems(project, state) {
  const result = [],
    pending = new Map((project.mixer?.spacers || []).map((s) => [s.id, s]));
  for (const channel of state.channels.values()) {
    for (const [id, spacer] of pending)
      if (spacer.beforeChannel === channel.id) {
        result.push({ kind: "spacer", spacer, width: 110 * spacer.fraction });
        pending.delete(id);
      }
    if (!channel.hidden) result.push({ kind: "channel", channel });
  }
  for (const spacer of pending.values())
    result.push({ kind: "spacer", spacer, width: 110 * spacer.fraction });
  return result;
}
