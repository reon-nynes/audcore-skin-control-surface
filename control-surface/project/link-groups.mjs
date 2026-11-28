export function createLinkGroup(channelId) {
  return {id: crypto.randomUUID(), type: "toggle", members: [channelId], state: false,
    autoGenerateOpposite: true, on: [], off: []};
}

export function groupForChannel(project, channelId) {
  return project.linkGroups?.find(group => group.members.includes(channelId));
}
