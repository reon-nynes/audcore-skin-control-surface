import { t } from "./i18n.mjs";
export function surfaceScale(element) {
  return (
    Number.parseFloat(
      getComputedStyle(element).getPropertyValue("--ui-scale"),
    ) || 1
  );
}
export function el(tag, attributes = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (value === undefined || value === null) continue;
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key.startsWith("on"))
      node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key in node && !key.startsWith("aria")) node[key] = value;
    else node.setAttribute(key, String(value));
  }
  for (const child of [children].flat()) {
    if (child !== null && child !== undefined)
      node.append(
        typeof child === "string" ? document.createTextNode(child) : child,
      );
  }
  return node;
}
const paths = {
  recLabel:
    "M2 17V3H8Q13 3 13 7T8 11H2M8 11 14 17M27 3H18V17H27M18 10H25M39 4Q36 2 33 3Q29 5 29 10Q29 16 34 17Q37 18 39 15",
  link: "M10 14 14 10M8 16l-1 1a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0M16 8l1-1a4 4 0 0 1 6 6l-5 5a4 4 0 0 1-6 0",
  settings:
    "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1z",
  keyboard:
    "M3 5h18v14H3zM6 9h1m3 0h1m3 0h1m3 0h1M6 13h1m3 0h1m3 0h1m3 0h1M7 16h10",
  record:
    "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8",
  volume: "M3 9v6h4l5 4V5L7 9zM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14",
  play: "m8 4 12 8-12 8z",
  pause: "M8 5v14M16 5v14",
  plus: "M12 5v14M5 12h14",
  close: "m6 6 12 12M6 18 18 6",
  edit: "m4 16-1 5 5-1L20 8l-4-4zM14 6l4 4",
  dock: "M3 4h18v16H3zM14 4v16",
  float: "M3 4h14v12H3zM8 9h13v12H8z",
  full: "M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5",
  grip: "M8 5h.01M16 5h.01M8 12h.01M16 12h.01M8 19h.01M16 19h.01",
  undo: "M9 5 3 11l6 6M3 11h11a6 6 0 0 1 6 6",
  resize: "m10 21 11-11M16 21l5-5",
};
export function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [k, v] of Object.entries({
    viewBox: name === "recLabel" ? "0 0 40 20" : "0 0 24 24",
    width: 20,
    height: 20,
    fill: "none",
    stroke: "currentColor",
    "stroke-width": 1.7,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  }))
    svg.setAttribute(k, v);
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", paths[name] || paths.settings);
  svg.append(path);
  return svg;
}
export function iconButton(name, label, handler, attributes = {}) {
  label = t(label);
  return el(
    "button",
    {
      type: "button",
      class: "icon-button",
      title: label,
      "aria-label": label,
      onClick: handler,
      ...attributes,
    },
    icon(name),
  );
}
export function field(label, node) {
  const wrapper = el("label", { class: "field" }, [
    el("span", { text: t(label) }),
    node,
  ]);
  return wrapper;
}
