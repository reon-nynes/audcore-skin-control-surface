import { el, field, iconButton } from "../ui/dom.mjs";
import {
  getOperationDefinitions,
  readOperationValue,
  describeOperation,
  resolveOperation,
} from "../operations/catalog.mjs";
export function mountEditor(
  root,
  {
    model,
    store,
    catalog = getOperationDefinitions(),
    onIconUpload,
    onError = () => {},
    onDelete = () => {},
  },
) {
  let previousFocus,
    opened = false,
    position = { x: null, y: 12 },
    dragging = false;
  const safe = (action) => {
    try {
      const result = action();
      Promise.resolve(result).catch(onError);
    } catch (error) {
      onError(error);
    }
  };
  const select = (label, options, value, change) => {
    const node = el(
      "select",
      { "aria-label": label },
      options.map(([v, text]) => el("option", { value: v, text })),
    );
    node.value = value;
    node.onchange = () => safe(() => change(node.value));
    return node;
  };
  function valueInput(def, value, change, label = "Value") {
    if (def.type === "boolean")
      return select(
        label,
        [
          ["true", "On"],
          ["false", "Off"],
        ],
        String(value),
        (v) => change(v === "true"),
      );
    const input = el("input", {
      type: def.type === "number" ? "number" : "text",
      value,
      min: def.min,
      max: def.max,
      step: def.step,
      "aria-label": label,
    });
    const commit = () =>
      safe(() =>
        change(def.type === "number" ? Number(input.value) : input.value),
      );
    input.oninput = () => {
      if (def.type !== "number" || (input.value !== "" && input.validity.valid))
        commit();
    };
    input.onchange = commit;
    return input;
  }
  function buildPicker(container) {
    let draftKind = catalog[0].kind,
      channelId = [...store.getState().channels.keys()][0],
      effectId,
      sendId;
    function picker() {
      container.replaceChildren();
      const state = store.getState(),
        defs = catalog,
        def = defs.find((d) => d.kind === draftKind);
      container.append(
        field(
          "Operation",
          select(
            "Operation",
            defs.map((d) => [d.kind, d.label]),
            draftKind,
            (v) => {
              draftKind = v;
              picker();
            },
          ),
        ),
      );
      const op = { kind: draftKind, id: "draft" };
      if (def.scope !== "transport") {
        if (!state.channels.has(channelId))
          channelId = [...state.channels.keys()][0];
        container.append(
          field(
            "Channel",
            select(
              "Channel",
              [...state.channels.values()].map((c) => [c.id, c.name]),
              channelId,
              (v) => {
                channelId = v;
                effectId = undefined;
                sendId = undefined;
                picker();
              },
            ),
          ),
        );
        op.channel = channelId;
      }
      const c = state.channels.get(channelId);
      if (def.scope === "effect") {
        if (!c?.effects.some((e) => e.instance === effectId))
          effectId = c?.effects[0]?.instance;
        container.append(
          field(
            "Effect",
            select(
              "Effect",
              (c?.effects || []).map((e) => [e.instance, e.name]),
              effectId,
              (v) => {
                effectId = v;
                picker();
              },
            ),
          ),
        );
        op.instance = effectId;
        if (def.kind === "effect.primary") {
          const parameters =
            c?.effects.find((e) => e.instance === effectId)?.primaries || [];
          op.parameter = parameters[0]?.id;
          container.append(
            field(
              "Parameter",
              select(
                "Parameter",
                parameters.map((p) => [p.id, p.name]),
                op.parameter,
                (v) => {
                  op.parameter = v;
                },
              ),
            ),
          );
        }
      }
      if (def.scope === "send") {
        if (!c?.sends.some((s) => s.discriminator === sendId))
          sendId = c?.sends[0]?.discriminator;
        const s = c?.sends.find((s) => s.discriminator === sendId);
        container.append(
          field(
            "Send",
            select(
              "Send",
              (c?.sends || []).map((s) => [
                s.discriminator,
                state.channels.get(s.targetChannelId)?.name ||
                  s.targetChannelId,
              ]),
              sendId,
              (v) => {
                sendId = v;
                picker();
              },
            ),
          ),
        );
        op.sendDiscriminator = sendId;
        op.sendTarget = s?.targetChannelId;
      }
      let value =
        def.type === "boolean" ? false : def.type === "number" ? def.min : "";
      try {
        value = readOperationValue({ ...op, value }, state);
      } catch {
        /* missing target leaves Add unavailable */
      }
      const input = valueInput(
        def,
        value,
        (v) => {
          value = v;
        },
        "New value",
      );
      container.append(field("Value", input));
      let valid = true;
      try {
        resolveOperation({ ...op, value }, state);
      } catch {
        valid = false;
      }
      container.append(
        el("button", {
          class: "add-operation",
          text: "Add operation",
          disabled: !valid,
          onClick: () => safe(() => model.addOperation({ ...op, value })),
        }),
      );
    }
    picker();
  }
  function render() {
    if (dragging) return;
    const { button, list, recording } = model.getState();
    const active = document.activeElement;
    if (
      button &&
      root.contains(active) &&
      (active.tagName === "TEXTAREA" ||
        (active.tagName === "INPUT" &&
          ["text", "number"].includes(active.type)))
    )
      return;
    root.replaceChildren();
    root.hidden = !button;
    if (!button) {
      if (opened) {
        opened = false;
        previousFocus?.focus?.();
      }
      return;
    }
    if (!opened) {
      previousFocus = document.activeElement;
      opened = true;
    }
    const rect = root.parentElement.getBoundingClientRect();
    root.style.left = `${Math.max(0, Math.min(position.x ?? Math.max(8, rect.width - 376), rect.width - Math.min(360, rect.width)))}px`;
    const top = Math.max(0, Math.min(position.y, rect.height - 100));
    root.style.top = `${top}px`;
    root.style.maxHeight = `${Math.max(0, rect.height - top - 4)}px`;
    const header = el("header", { class: "editor-header" }, [
      el("strong", { text: "Button" }),
      iconButton("close", "Close button editor", () => model.close()),
    ]);
    header.onpointerdown = (e) => {
      if (e.button !== 0 || e.target.closest("button")) return;
      e.preventDefault();
      dragging = true;
      const start = {
        x: e.clientX,
        y: e.clientY,
        left: root.offsetLeft,
        top: root.offsetTop,
      };
      header.setPointerCapture(e.pointerId);
      const move = (ev) => {
        position = {
          x: Math.max(
            0,
            Math.min(
              rect.width - root.offsetWidth,
              start.left + ev.clientX - start.x,
            ),
          ),
          y: Math.max(
            0,
            Math.min(rect.height - 100, start.top + ev.clientY - start.y),
          ),
        };
        root.style.left = `${position.x}px`;
        root.style.top = `${position.y}px`;
        root.style.maxHeight = `${Math.max(0, rect.height - position.y - 4)}px`;
      };
      const end = () => {
        dragging = false;
        header.removeEventListener("pointermove", move);
      };
      header.addEventListener("pointermove", move);
      header.addEventListener("pointerup", end, { once: true });
      header.addEventListener("pointercancel", end, { once: true });
    };
    const content = el("div", { class: "editor-content" });
    const text = el("textarea", {
      rows: 2,
      value: button.text,
      "aria-label": "Button text",
    });
    text.oninput = () => safe(() => model.setField("text", text.value));
    content.append(field("Text", text));
    const type = select(
      "Button behavior",
      [
        ["normal", "Normal"],
        ["toggle", "Toggle"],
      ],
      button.type,
      (v) => model.setField("type", v),
    );
    const display = select(
      "Button display",
      [
        ["text", "Text"],
        ["icon", "Icon"],
        ["icon-and-text", "Icon + text"],
      ],
      button.display,
      (v) => model.setField("display", v),
    );
    content.append(
      el("div", { class: "field-row" }, [
        field("Behavior", type),
        field("Display", display),
      ]),
    );
    const iconFile = el("input", {
      type: "file",
      accept: "image/png,image/jpeg,image/webp,image/gif,image/bmp",
      hidden: true,
    });
    iconFile.onchange = () => {
      if (iconFile.files[0])
        safe(() => onIconUpload(iconFile.files[0], button.id));
    };
    const iconRow = el("div", { class: "editor-icon-row" }, [
      el("button", {
        text: button.icon ? "Replace icon" : "Choose icon",
        onClick: () => iconFile.click(),
      }),
      iconFile,
    ]);
    if (button.icon)
      iconRow.append(
        el("button", {
          text: "Remove icon",
          onClick: () => safe(() => model.setField("icon", null)),
        }),
      );
    content.append(iconRow);
    content.append(
      el(
        "div",
        { class: "field-row" },
        ["columnSpan", "rowSpan"].map((key, index) => {
          const input = el("input", {
            type: "number",
            min: 1,
            max: 32,
            value: button[key],
            "aria-label": index ? "Row span" : "Column span",
          });
          input.oninput = () => {
            if (input.value && input.validity.valid)
              safe(() => model.setField(key, Number(input.value)));
          };
          input.onchange = () =>
            safe(() => model.setField(key, Number(input.value)));
          return field(index ? "Rows" : "Columns", input);
        }),
      ),
    );
    if (button.type === "toggle") {
      const check = el("input", {
        type: "checkbox",
        checked: button.autoGenerateOpposite,
        onChange: (e) =>
          safe(() => model.setField("autoGenerateOpposite", e.target.checked)),
      });
      content.append(
        el("label", { class: "check-field" }, [
          check,
          "Auto-pair opposite values",
        ]),
      );
      content.append(
        el(
          "div",
          { class: "list-tabs" },
          ["on", "off"].map((tab) =>
            el("button", {
              text: tab === "on" ? "On" : "Off",
              "aria-pressed": list === tab,
              class: list === tab ? "selected" : "",
              onClick: () => model.selectList(tab),
            }),
          ),
        ),
      );
    }
    const record = el("button", {
      class: `record-control${recording ? " recording" : ""}`,
      text: recording ? "Stop recording" : "Record changes",
      "aria-pressed": recording,
      onClick: () => safe(() => model.setRecording(!recording)),
    });
    content.append(record);
    const operations = el("ol", { class: "operation-list" });
    for (const [index, op] of button[list].entries()) {
      const def = catalog.find((d) => d.kind === op.kind);
      let missing = false;
      try {
        resolveOperation(op, store.getState());
      } catch {
        missing = true;
      }
      const row = el(
        "li",
        { class: `operation-row${missing ? " missing" : ""}` },
        [
          el("span", {
            class: "operation-label",
            text: describeOperation(op, store.getState()),
            title: describeOperation(op, store.getState()),
          }),
        ],
      );
      row.append(
        def
          ? valueInput(
              def,
              op.value,
              (v) => model.editOperation(op.id, v),
              "Operation value",
            )
          : el("span", { text: String(op.value) }),
      );
      const buttons = el("div", { class: "operation-tools" }, [
        el("button", {
          text: "↑",
          "aria-label": "Move operation up",
          disabled: index === 0,
          onClick: () => model.moveOperation(op.id, -1),
        }),
        el("button", {
          text: "↓",
          "aria-label": "Move operation down",
          disabled: index === button[list].length - 1,
          onClick: () => model.moveOperation(op.id, 1),
        }),
        iconButton("close", "Remove operation", () =>
          model.removeOperation(op.id),
        ),
      ]);
      row.append(buttons);
      operations.append(row);
    }
    content.append(operations);
    const picker = el("div", { class: "operation-picker" });
    buildPicker(picker);
    content.append(picker);
    const capability = el("details", { class: "capability-note" }, [
      el("summary", { text: "Host capabilities" }),
      el("p", {
        text: "Recording captures exposed absolute values. Opaque plugin controls without replayable metadata and input-device changes are unavailable; channel, effect and send structure is excluded.",
      }),
    ]);
    content.append(capability);
    root.append(
      header,
      content,
      el("footer", { class: "editor-footer" }, [
        el("button", {
          class: "danger-text",
          text: "Delete button",
          onClick: () => onDelete(button.id),
        }),
        el("button", { text: "Done", onClick: () => model.close() }),
      ]),
    );
  }
  const escape = (e) => {
    if (e.key === "Escape" && opened) {
      e.stopPropagation();
      model.close();
    }
  };
  root.addEventListener("keydown", escape);
  return {
    render,
    dispose() {
      root.removeEventListener("keydown", escape);
      root.replaceChildren();
    },
  };
}
