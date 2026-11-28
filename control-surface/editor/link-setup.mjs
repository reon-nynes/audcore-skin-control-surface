import {el,field} from "../ui/dom.mjs";
import {t} from "../ui/i18n.mjs";
import {describeOperation} from "../operations/catalog.mjs";
import {mergeConflicts} from "../project/link-groups.mjs";

export function renderLinkSetup(container, model, state, select, safe) {
  const {button, draft, merge} = model.getState();
  const title = id => state.channels.get(id)?.name ?? id;
  const action = (text, run) => el("button",{text:t(text),onClick:()=>safe(run)});
  const members = el("ul",{class:"link-members"});
  for (const id of button.members) {
    const row = el("li",{},el("span",{text:title(id)}));
    if (!draft && !merge) row.append(action("Remove member",()=>model.removeMember(id)));
    members.append(row);
  }
  container.append(members);
  if (draft) {
    container.append(action("Create link group",()=>model.createGroup()));
    return;
  }
  if (!merge) {
    const available = [...state.channels.values()].filter(c=>!button.members.includes(c.id));
    if (available.length) {
      let channel = available[0].id;
      container.append(el("div",{class:"link-member-add"},[
        select(t("Channel"),available.map(c=>[c.id,c.name]),channel,id=>{channel=id;}),
        action("Add member",()=>model.addMember(channel))
      ]));
    }
    return;
  }
  let orientation = merge.orientation ?? "same";
  const choices = el("div",{class:"link-merge-conflicts"});
  const rows = {};
  const conflicts = () => {
    choices.replaceChildren();
    for (const conflict of mergeConflicts(merge,orientation)) {
      const label = describeOperation(conflict.current,state);
      const describe = row => [String(row.value), (row.delayMs??0)+" ms", (row.durationMs??0)+" ms", t(row.curve??"linear")].join(" · ");
      rows[conflict.key] = "current";
      choices.append(field(t(conflict.side === "on" ? "On" : "Off")+" · "+label,
        select(label,[["current",t("Current group")+" · "+describe(conflict.current)],["incoming",t("Incoming group")+" · "+describe(conflict.incoming)]],"current",v=>{rows[conflict.key]=v;})));
    }
  };
  container.append(el("div",{class:"link-merge"},[
    el("p",{class:"link-merge-summary",text:t("Merge groups")+" · "+merge.incoming.members.map(title).join(", ")}),
    field(t("Align sides"),select(t("Align sides"),[["same",t("Same sides")],["swap",t("Swap sides")]],orientation,value=>{orientation=value;conflicts();})),
    choices,
    el("div",{class:"link-merge-actions"},[
      action("Cancel",()=>model.resolveMerge(null)),
      action("Merge groups",()=>model.resolveMerge({orientation,rows}))
    ])
  ]));
  conflicts();
}
