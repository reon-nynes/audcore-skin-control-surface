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
