import { el } from "./dom.mjs";

const SVG_NS = "http://www.w3.org/2000/svg";
let activeDropdown = null;

function chevronDown() {
  const svg = document.createElementNS(SVG_NS, "svg");
  for (const [k, v] of Object.entries({
    viewBox: "0 0 24 24",
    width: 14,
    height: 14,
    fill: "none",
    stroke: "currentColor",
    "stroke-width": 2,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  }))
    svg.setAttribute(k, v);
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", "M7 10L12 15L17 10");
  svg.append(path);
  return svg;
}

export function closeActiveDropdown({ restoreFocus = false } = {}) {
  if (!activeDropdown) return;
  const current = activeDropdown;
  activeDropdown = null;
  current.cleanup();
  current.menu.remove();
  current.trigger.setAttribute("aria-expanded", "false");
  current.trigger.classList.remove("is-open");
  if (restoreFocus && current.trigger.isConnected) current.trigger.focus();
}

export function hasOpenDropdown(container) {
  if (!activeDropdown) return false;
  if (!activeDropdown.trigger.isConnected) {
    closeActiveDropdown();
    return false;
  }
  return !container || container.contains(activeDropdown.trigger);
}

/**
 * Custom scrollable dropdown that lives inside #app (respecting --ui-scale & theme),
 * opens on click (never on mousedown), and positions strictly below or above the trigger
 * so releasing the mouse button can never accidentally pick an option underneath.
 */
export function createDropdown({
  label = "",
  options = [],
  value,
  onChange = () => {},
  className = "",
  title,
  disabled = false,
  onBlur,
} = {}) {
  const normalized = options.map((entry) =>
    Array.isArray(entry)
      ? { value: String(entry[0]), label: String(entry[1]), badge: "" }
      : {
          value: String(entry.value),
          label: String(entry.label),
          badge:
            entry.badge !== undefined && entry.badge !== null
              ? String(entry.badge)
              : "",
        },
  );
  let currentValue =
    value !== undefined && value !== null
      ? String(value)
      : (normalized[0]?.value ?? "");

  const findOption = (v) => normalized.find((o) => o.value === v);
  const findLabel = (v) => findOption(v)?.label ?? String(v ?? "");
  const formatOptionTitle = (opt, fallback) =>
    opt?.badge ? `#${opt.badge} ${opt.label}` : opt?.label ?? fallback;

  const labelSpan = el("span", {
    class: "ui-dropdown-label",
  });
  const arrowSpan = el(
    "span",
    { class: "ui-dropdown-arrow", "aria-hidden": "true" },
    chevronDown(),
  );

  const renderLabelContent = (target, opt, fallbackText) => {
    if (opt?.badge) {
      target.replaceChildren(
        el("span", {
          class: "fx-slot-badge",
          text: opt.badge,
          "aria-hidden": "true",
        }),
        el("span", { class: "ui-dropdown-text", text: opt.label }),
      );
    } else {
      target.textContent = opt ? opt.label : fallbackText;
    }
  };

  const trigger = el(
    "button",
    {
      type: "button",
      class: `ui-dropdown${className ? ` ${className}` : ""}`,
      role: "combobox",
      "aria-haspopup": "listbox",
      "aria-expanded": "false",
      "aria-label": label || undefined,
      disabled,
    },
    [labelSpan, arrowSpan],
  );

  const syncDisplay = () => {
    const opt = findOption(currentValue);
    const fallback = findLabel(currentValue);
    renderLabelContent(labelSpan, opt, fallback);
    const displayTitle = formatOptionTitle(opt, fallback);
    trigger.title = title ? `${title}: ${displayTitle}` : displayTitle || label;
  };
  syncDisplay();

  Object.defineProperty(trigger, "value", {
    get: () => currentValue,
    set: (v) => {
      currentValue = String(v ?? "");
      syncDisplay();
    },
    configurable: true,
  });

  function open() {
    if (trigger.disabled || !normalized.length) return;
    if (activeDropdown?.trigger === trigger) {
      closeActiveDropdown({ restoreFocus: true });
      return;
    }
    closeActiveDropdown();

    const app = trigger.closest("#app") || document.body;
    const menu = el("div", {
      class: "ui-dropdown-menu",
      role: "listbox",
      "aria-label": label || undefined,
      tabIndex: -1,
    });

    let highlightedIndex = Math.max(
      0,
      normalized.findIndex((o) => o.value === currentValue),
    );
    const optionButtons = [];

    const setHighlight = (idx) => {
      highlightedIndex = Math.max(0, Math.min(normalized.length - 1, idx));
      optionButtons.forEach((btn, i) => {
        btn.classList.toggle("is-highlighted", i === highlightedIndex);
      });
      optionButtons[highlightedIndex]?.scrollIntoView({ block: "nearest" });
    };

    const pick = (optValue) => {
      const changed = optValue !== currentValue;
      currentValue = optValue;
      syncDisplay();
      closeActiveDropdown({ restoreFocus: true });
      if (changed) {
        onChange(currentValue);
        trigger.dispatchEvent(new Event("change", { bubbles: true }));
      }
      onBlur?.();
    };

    for (const [index, opt] of normalized.entries()) {
      const isSelected = opt.value === currentValue;
      const item = el(
        "button",
        {
          type: "button",
          class: `ui-dropdown-option${isSelected ? " selected" : ""}${index === highlightedIndex ? " is-highlighted" : ""}`,
          role: "option",
          "aria-selected": isSelected,
          "data-value": opt.value,
          title: formatOptionTitle(opt, opt.label),
          onPointerenter: () => setHighlight(index),
          onClick: (e) => {
            e.preventDefault();
            e.stopPropagation();
            pick(opt.value);
          },
        },
        opt.badge
          ? [
              el("span", {
                class: "fx-slot-badge",
                text: opt.badge,
                "aria-hidden": "true",
              }),
              el("span", { class: "ui-dropdown-text", text: opt.label }),
            ]
          : opt.label,
      );
      optionButtons.push(item);
      menu.append(item);
    }

    app.append(menu);
    trigger.setAttribute("aria-expanded", "true");
    trigger.classList.add("is-open");

    const position = () => {
      if (!trigger.isConnected) {
        closeActiveDropdown();
        return;
      }
      const appRect = app.getBoundingClientRect();
      const scale = appRect.width / (app.offsetWidth || 1) || 1;
      const tRect = trigger.getBoundingClientRect();
      const left = (tRect.left - appRect.left) / scale;
      const top = (tRect.top - appRect.top) / scale;
      const bottom = (tRect.bottom - appRect.top) / scale;
      const triggerW = tRect.width / scale;
      const viewW = app.clientWidth;
      const viewH = app.clientHeight;
      const margin = 8;
      const gap = 4;

      const minW = Math.min(Math.max(triggerW, 76), viewW - margin * 2);
      const maxW = Math.min(360, viewW - margin * 2);
      menu.style.minWidth = `${Math.round(minW)}px`;
      menu.style.maxWidth = `${Math.round(maxW)}px`;

      const spaceBelow = Math.max(0, viewH - bottom - gap - margin);
      const spaceAbove = Math.max(0, top - gap - margin);
      const naturalH = Math.min(260, menu.scrollHeight + 8);
      const placeBelow =
        spaceBelow >= Math.min(naturalH, 140) || spaceBelow >= spaceAbove;
      const availH = Math.max(
        64,
        Math.min(260, placeBelow ? spaceBelow : spaceAbove),
      );
      menu.style.maxHeight = `${Math.round(availH)}px`;

      const menuW = Math.min(maxW, Math.max(minW, menu.offsetWidth));
      const menuH = Math.min(availH, menu.offsetHeight);
      const clampedLeft = Math.max(
        margin,
        Math.min(viewW - menuW - margin, left),
      );
      const clampedTop = placeBelow
        ? Math.min(viewH - menuH - margin, bottom + gap)
        : Math.max(margin, top - gap - menuH);

      menu.style.left = `${Math.round(clampedLeft)}px`;
      menu.style.top = `${Math.round(clampedTop)}px`;
    };

    position();
    optionButtons[highlightedIndex]?.scrollIntoView({ block: "nearest" });

    const onDocPointerDown = (e) => {
      if (menu.contains(e.target) || trigger.contains(e.target)) return;
      closeActiveDropdown();
      onBlur?.();
    };
    const onDocKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeActiveDropdown({ restoreFocus: true });
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setHighlight(highlightedIndex + 1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setHighlight(highlightedIndex - 1);
      } else if (e.key === "Home") {
        e.preventDefault();
        setHighlight(0);
      } else if (e.key === "End") {
        e.preventDefault();
        setHighlight(normalized.length - 1);
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        const opt = normalized[highlightedIndex];
        if (opt) pick(opt.value);
      } else if (e.key === "Tab") {
        closeActiveDropdown();
      }
    };
    const onResize = () => position();
    const onScroll = (e) => {
      if (e.target === menu || menu.contains(e.target)) return;
      position();
    };

    document.addEventListener("pointerdown", onDocPointerDown, true);
    document.addEventListener("keydown", onDocKeyDown, true);
    document.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);

    activeDropdown = {
      trigger,
      menu,
      cleanup() {
        document.removeEventListener("pointerdown", onDocPointerDown, true);
        document.removeEventListener("keydown", onDocKeyDown, true);
        document.removeEventListener("scroll", onScroll, true);
        window.removeEventListener("resize", onResize);
      },
    };
  }

  trigger.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    open();
  });
  trigger.addEventListener("keydown", (e) => {
    if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
      e.preventDefault();
      e.stopPropagation();
      open();
    }
  });

  return trigger;
}
