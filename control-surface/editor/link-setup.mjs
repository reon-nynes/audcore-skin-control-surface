import { el, iconButton } from "../ui/dom.mjs";
import { t } from "../ui/i18n.mjs";

export function renderLinkSidebar(sidebar, model, state, safe) {
  const { button, draft, linkGroups } = model.getState();
  const title = (id) => state.channels.get(id)?.name ?? id;

  const head = el("div", { class: "split-sidebar-head" }, [
    el("h3", { text: t("Link groups") }),
    iconButton(
      "plus",
      t("New link group"),
      () =>
        safe(() => {
          if (draft) model.createGroup();
          else model.createNewGroup();
        }),
      { class: "icon-button add-op-btn settings-primary" },
    ),
  ]);

  const list = el("div", {
    class: "split-sidebar-list",
    role: "listbox",
    "aria-label": t("Link groups"),
  });

  if (!linkGroups.length) {
    list.append(
      el("div", { class: "split-empty", text: t("No link groups yet") }),
    );
  } else {
    for (const [index, group] of linkGroups.entries()) {
      const selected = !draft && group.id === button?.id;
      const enabled = group.enabled !== false;
      const memberNames = group.members.map(title).join(", ");
      const item = el(
        "div",
        {
          class: `split-item${selected ? " selected" : ""}${enabled ? "" : " is-disabled"}`,
          role: "option",
          tabIndex: 0,
          "aria-selected": selected,
          onClick: (e) => {
            if (e.target.closest("button")) return;
            safe(() => model.selectLinkGroup(group.id));
          },
          onKeydown: (e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              safe(() => model.selectLinkGroup(group.id));
            }
          },
        },
        [
          el("div", { class: "split-item-main" }, [
            el("span", {
              class: "split-item-title",
              text: t("Link group {n}", { n: index + 1 }),
            }),
            el("div", { class: "split-item-meta" }, [
              el("span", {
                class: `link-type-badge${group.type === "relative" ? " is-relative" : ""}`,
                text: t(group.type === "relative" ? "Value link" : "State link"),
              }),
              el("span", {
                class: "split-item-sub",
                text: memberNames,
                title: memberNames,
              }),
            ]),
          ]),
          iconButton(
            "trash",
            t("Delete link group"),
            (e) => {
              e.stopPropagation();
              safe(() => model.deleteGroup(group.id));
            },
            { class: "icon-button danger-icon-btn row-trash-btn" },
          ),
        ],
      );
      list.append(item);
    }
  }

  sidebar.append(head, list);
}

export function renderLinkDraft(container, model, safe) {
  container.append(
    el("div", { class: "link-empty-create" }, [
      el("button", {
        type: "button",
        class: "settings-primary link-create-btn",
        text: t("Create link group"),
        onClick: () => safe(() => model.createGroup()),
      }),
    ]),
  );
}
