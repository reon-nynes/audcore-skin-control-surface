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
  spacer: "M4 9V13C4 14.1 4.9 15 6 15H18C19.1 15 20 14.1 20 13V9",
  surface:
    "M3 7C3 5.9 3.9 5 5 5H19C20.1 5 21 5.9 21 7V17C21 18.1 20.1 19 19 19H5C3.9 19 3 18.1 3 17ZM7 12H13M10 9V15M16 14H16.01M18 10H18.01",
  faceSmile:
    "M3 12C3 17 7 21 12 21C17 21 21 17 21 12C21 7 17 3 12 3C7 3 3 7 3 12ZM9 9H9.01M15 9H15.01M8 14C10.2 16.2 13.8 16.2 16 14",
  chevronLeft: "M14 8L10 12L14 16",
  chevronRight: "M10 16L14 12L10 8",
  new: "M4 3h11l5 5v13H4zM14 3v6h6M8 15h8M12 11v8",
  redo: "M15 5l6 6-6 6M21 11H10a6 6 0 0 0-6 6",
  open: "M2 8V4h7l3 3h8v3M2 8h7l3 3h10l-4 10H2z",
  save: "M3 3h14l4 4v14H3zM7 3v7h10V3M7 21v-8h10v8M14 5v3",
  tracks:
    "M5 3.5V19.5M10.5 3.5V13.5M16 3.5V11M11 18C12.3 15.6 14.3 14.6 16.5 14.6C18.7 14.6 20.7 15.6 22 18C20.7 20.4 18.7 21.4 16.5 21.4C14.3 21.4 12.3 20.4 11 18ZM16.5 18H16.51",
  controls:
    "M3 4H8.5M3 8.2H7.5M3 4V13M11 4L16.5 12M16.5 4L11 12M11 18C12.3 15.6 14.3 14.6 16.5 14.6C18.7 14.6 20.7 15.6 22 18C20.7 20.4 18.7 21.4 16.5 21.4C14.3 21.4 12.3 20.4 11 18ZM16.5 18H16.51",
  tracksHidden:
    "m2 2 20 20M9 5a12 12 0 0 1 3 0c6 0 10 7 10 7a19 19 0 0 1-4 4M6 6a24 24 0 0 0-4 6s4 7 10 7a12 12 0 0 0 5-1M9 9a4 4 0 0 0 6 6",
  midi: "M3 6H10M14 6H21M3 12H16M20 12H21M3 18H7M11 18H21M10 4V8M16 10V14M7 16V20",
  trash:
    "M6 6V19C6 20.1 6.9 21 8 21H16C17.1 21 18 20.1 18 19V6M4 6H20M8 6V5C8 3.9 8.9 3 10 3H14C15.1 3 16 3.9 16 5V6",
  "zoom-in":
    "M3 10a7 7 0 1 0 14 0 7 7 0 0 0-14 0m12 5 6 6m-14-11h6m-3-3v6",
  "zoom-out":
    "M3 10a7 7 0 1 0 14 0 7 7 0 0 0-14 0m12 5 6 6m-14-5h6",
  sun: "M9 12a3 3 0 1 0 6 0 3 3 0 0 0-6 0m10 0h2m-4.05 4.95 1.42 1.42M12 19v2m-4.95-4.05-1.42 1.42M5 12H3m4.05-4.95L5.64 5.64M12 5V3m4.95 4.05 1.42-1.42",
  moon: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 3a9 9 0 0 0 9 9",
  zen: "M6.5 14H17.5M8 14L8.9 19.6C9 20.4 9.7 21 10.5 21H13.5C14.3 21 15 20.4 15.1 19.6L16 14M12 14V9.5M12 11.5C8.5 11.5 6 9.2 6 6C9.2 6 12 8.3 12 11.5ZM12 10C12 6.8 14.8 4 18 4C18 7.2 15.5 10 12 10Z",
  "chart-treemap":
    "M4 6C4 4.89543 4.89543 4 6 4H18C19.10457 4 20 4.89543 20 6V18C20 19.10457 19.10457 20 18 20H6C4.89543 20 4 19.10457 4 18ZM12 4V20M4 13H12M12 10H20M16 10V20",
  import: "M4 3h16v18H4V3M12 6v10m-4-4 4 4 4-4",
  export: "M4 3h16v18H4V3M12 17V7m-4 4 4-4 4 4",
  recLabel:
    "M2 17V3H8Q13 3 13 7T8 11H2M8 11 14 17M27 3H18V17H27M18 10H25M39 4Q36 2 33 3Q29 5 29 10Q29 16 34 17Q37 18 39 15",
  lightning: "M13 2 4 14h7l-1 8 10-12h-7l1-8z",
  link: "M10 14 14 10M8 16l-1 1a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0M16 8l1-1a4 4 0 0 1 6 6l-5 5a4 4 0 0 1-6 0",
  linkBreak:
    "M8 16l-1 1a4 4 0 0 1-6-6l5-5a4 4 0 0 1 6 0M16 8l1-1a4 4 0 0 1 6 6l-5 5a4 4 0 0 1-6 0M8 4V7M4 8H7M16 20V17M20 16H17",
  settings:
    Array.from({ length: 32 }, (_, i) => {
      const a = -Math.PI / 2 + (i * Math.PI) / 16,
        r = i % 4 === 1 || i % 4 === 2 ? 10 : 8;
      return `${i ? "L" : "M"}${(12 + Math.cos(a) * r).toFixed(3)} ${(12 + Math.sin(a) * r).toFixed(3)}`;
    }).join(" ") + " Z M15.5 12a3.5 3.5 0 1 0-7 0 3.5 3.5 0 0 0 7 0",
  keyboard:
    "M3 5h18v14H3zM6 9h1m3 0h1m3 0h1m3 0h1M6 13h1m3 0h1m3 0h1m3 0h1M7 16h10",
  record:
    "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8",
  fx: "M3.5 5.5H10M3.5 11.8H8.8M3.5 5.5V18.5M13.5 5.5L20.5 18.5M20.5 5.5L13.5 18.5",
  solo: "M16 7.5c-.8-1.5-2.3-2.3-4.2-2.3-2.5 0-4.3 1.3-4.3 3.3 0 4.2 9 2.6 9 7 0 2.1-1.9 3.5-4.7 3.5-2.2 0-3.9-.9-4.8-2.5",
  polarity: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M5.5 19.5 18.5 4.5",
  alert: "M12 4.5v9.5M12 18.5h.01",
  mute: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16",
  volume: "M3 9v6h4l5 4V5L7 9zM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14",
  play: "m8 4 12 8-12 8z",
  pause: "M8 5v14M16 5v14",
  plus: "M6 12H18M12 6V18",
  close: "m6 6 12 12M6 18 18 6",
  edit: "m4 16-1 5 5-1L20 8l-4-4zM14 6l4 4",
  dock: "M3 4h18v16H3zM14 4v16",
  dockLeft: "M3 4h18v16H3zM10 4v16",
  float: "M3 4h14v12H3zM8 9h13v12H8z",
  full: "M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5",
  grip: "M8 5h.01M16 5h.01M8 12h.01M16 12h.01M8 19h.01M16 19h.01",
  more: "M6 12H6.01M12 12H12.01M18 12H18.01",
  undo: "M9 5 3 11l6 6M3 11h11a6 6 0 0 1 6 6",
  resize: "M9 5H5V9M15 19H19V15M5 5L19 19",
  sidechain: "M11.8 1V5M8.8 5H14.8V11H8.8ZM11.8 11V15",
  sidechainI:
    "M12.2 0.5V2.2M9.4 2.2H15V7.6H9.4ZM12.2 7.6V15.5M1.6 9.5H6M3.8 9.5V14.9M1.6 14.9H6",
  sidechainE:
    "M12.2 0.5V8.4M9.4 8.4H15V13.8H9.4ZM12.2 13.8V15.5M6 1H1.8V7H6M1.8 4H5.3",
  tapI: "M3.2 2.5H8.8M6 2.5V9.5M3.2 9.5H8.8",
  tapE: "M8.6 2.5H3.8V9.5H8.6M3.8 6H7.8",
  outputSend:
    "M10.5 6V18C10.5 18.73805 9.86902 19.36902 9.5 19L7.5 17C6.85971 16.35971 6.14029 16 5.5 16H4.5C3.39543 16 2.5 15.10457 2.5 14V10C2.5 8.89543 3.39543 8 4.5 8H5.5C6.14029 8 6.85971 7.64029 7.5 7L9.5 5C9.86902 4.63098 10.5 5.26195 10.5 6Z",
  outputSendI:
    "M10.5 6V18C10.5 18.73805 9.86902 19.36902 9.5 19L7.5 17C6.85971 16.35971 6.14029 16 5.5 16H4.5C3.39543 16 2.5 15.10457 2.5 14V10C2.5 8.89543 3.39543 8 4.5 8H5.5C6.14029 8 6.85971 7.64029 7.5 7L9.5 5C9.86902 4.63098 10.5 5.26195 10.5 6Z",
  outputSendE:
    "M10.5 6V18C10.5 18.73805 9.86902 19.36902 9.5 19L7.5 17C6.85971 16.35971 6.14029 16 5.5 16H4.5C3.39543 16 2.5 15.10457 2.5 14V10C2.5 8.89543 3.39543 8 4.5 8H5.5C6.14029 8 6.85971 7.64029 7.5 7L9.5 5C9.86902 4.63098 10.5 5.26195 10.5 6Z",
};
const outputSpeakerOff =
  "M4.5 8C3.39543 8 2.5 8.89543 2.5 10V14C2.5 15.10457 3.39543 16 4.5 16H5.5C6.14029 16 6.85971 16.35971 7.5 17L9.5 19C9.86902 19.36902 10.5 18.73805 10.5 18V14M10.5 8V6C10.5 5.26195 9.86902 4.63098 9.5 5L8.5 6";
const outputSendOverlays = {
  outputSend: {
    on: "M14.5 8C16.1148 10.42221 16.1148 13.57779 14.5 16M17.8 5C21.00234 9.11729 21.00234 14.88271 17.8 19",
    off: `${outputSpeakerOff}M1.5 5L14.5 18`,
  },
  outputSendI: {
    on: "M13.8 8.2H17.2M15.5 8.2V15.8M13.8 15.8H17.2M19.5 5.2C22.4 9.2 22.4 14.8 19.5 18.8",
    off: `${outputSpeakerOff}M1.3 4.8L12.1 15.6M13.8 8.2H17.2M15.5 8.2V15.8M13.8 15.8H17.2`,
  },
  outputSendE: {
    on: "M17.2 8.2H13.8V15.8H17.2M13.8 12H16.7M19.5 5.2C22.4 9.2 22.4 14.8 19.5 18.8",
    off: `${outputSpeakerOff}M1.3 4.8L12.1 15.6M17.2 8.2H13.8V15.8H17.2M13.8 12H16.7`,
  },
};
const sidechainArrows = {
  sidechain: [
    "M1 8H7.9M5.4 5.5L8.1 8L5.4 10.5",
    "M0.8 8H5.1M3.1 5.7L5.3 8L3.1 10.3",
  ],
  sidechainI: [
    "M1 4.9H8.4M6 2.9L8.6 4.9L6 6.9",
    "M1 4.9H5.6M3.6 2.9L5.8 4.9L3.6 6.9",
  ],
  sidechainE: [
    "M1 11.1H8.4M6 9.1L8.6 11.1L6 13.1",
    "M1 11.1H5.6M3.6 9.1L5.8 11.1L3.6 13.1",
  ],
};
const svgNamespace = "http://www.w3.org/2000/svg";
const assetIcons = new Map();
const inlineIcons = new Set([
  "close",
  "recLabel",
  "sidechain",
  "sidechainI",
  "sidechainE",
  "tapI",
  "tapE",
  "outputSend",
  "outputSendI",
  "outputSendE",
]);
// Close, sidechain, and tap glyphs stay inline; the colorful Audcore menu mark is always inline.
const assetNames = Object.keys(paths).filter((name) => !inlineIcons.has(name));
const pathAttributes = new Set([
  "d",
  "fill",
  "fill-rule",
  "clip-rule",
  "stroke",
  "stroke-width",
  "stroke-linecap",
  "stroke-linejoin",
]);
let iconLoad;

export function loadIcons() {
  return (iconLoad ??= Promise.all(
    assetNames.map(async (name) => {
      try {
        const url = new URL(`../../assets/${name}.svg`, import.meta.url);
        const response = await fetch(url);
        if (!response.ok) return;
        const { documentElement: svg } = new DOMParser().parseFromString(
          await response.text(),
          "image/svg+xml",
        );
        if (svg.localName !== "svg" || svg.namespaceURI !== svgNamespace)
          return;

        // Only copy the static path geometry and paint used by these assets.
        if (![...svg.children].every((node) => node.localName === "path"))
          return;
        const paint = (value) =>
          /^(?:none|currentColor|#[0-9a-f]{3,8})$/i.test(value);
        const shapes = [...svg.children].map((node) =>
          [...node.attributes].filter(
            ({ name, value }) =>
              pathAttributes.has(name) &&
              (!["fill", "stroke"].includes(name) || paint(value)),
          ),
        );
        if (!shapes.length) return;
        const template = document.createElementNS(svgNamespace, "svg");
        template.setAttribute(
          "viewBox",
          svg.getAttribute("viewBox") || "0 0 24 24",
        );
        template.setAttribute(
          "fill",
          paint(svg.getAttribute("fill"))
            ? svg.getAttribute("fill")
            : "currentColor",
        );
        if (paint(svg.getAttribute("stroke")))
          template.setAttribute("stroke", svg.getAttribute("stroke"));
        for (const attrs of shapes) {
          const node = document.createElementNS(svgNamespace, "path");
          for (const { name, value } of attrs) node.setAttribute(name, value);
          template.append(node);
        }
        assetIcons.set(name, template);
      } catch {
        // A missing or unreadable asset must not block the skin's first frame.
      }
    }),
  ));
}
export function icon(name) {
  const asset = assetIcons.get(name === "recLabel" ? "record" : name);
  if (asset) {
    const svg = asset.cloneNode(true);
    svg.setAttribute("width", "20");
    svg.setAttribute("height", "20");
    svg.setAttribute("aria-hidden", "true");
    if (name === "recLabel") svg.setAttribute("viewBox", "0 4 24 16");
    return svg;
  }
  const svg = document.createElementNS(svgNamespace, "svg");
  const viewBox =
    name === "recLabel"
      ? "0 0 40 20"
      : name.startsWith("sidechain")
        ? "0 0 16 16"
        : name.startsWith("tap")
          ? "0 0 12 12"
          : "0 0 24 24";
  for (const [k, v] of Object.entries({
    viewBox,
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
  if (name === "mixer") {
    for (const [x, y, color] of [
      [4, 11, "#38b9ec"],
      [12, 17, "#f3ad50"],
      [20, 7, "#ef655e"],
    ]) {
      const line = document.createElementNS(svg.namespaceURI, "path");
      line.setAttribute("d", `M${x} 2v20`);
      line.setAttribute("stroke", color);
      svg.append(line);
      const knob = document.createElementNS(svg.namespaceURI, "circle");
      knob.setAttribute("cx", x);
      knob.setAttribute("cy", y);
      knob.setAttribute("r", 2.3);
      knob.setAttribute("fill", color);
      knob.setAttribute("stroke", color);
      svg.append(knob);
    }
    return svg;
  }
  if (name === "pause" || name === "play") {
    path.setAttribute(
      "d",
      name === "pause" ? "M6 4h4v16H6zM14 4h4v16h-4z" : paths.play,
    );
    path.setAttribute("fill", "currentColor");
    path.setAttribute("stroke", "none");
    svg.append(path);
    return svg;
  }
  if (outputSendOverlays[name]) {
    svg.setAttribute("stroke-width", "1.9");
    const speaker = document.createElementNS(svg.namespaceURI, "path");
    speaker.setAttribute("class", "out-send-on");
    speaker.setAttribute("d", paths[name]);
    speaker.setAttribute("fill", "currentColor");
    speaker.setAttribute("stroke", "currentColor");
    speaker.setAttribute("stroke-width", "1.4");
    const onDetail = document.createElementNS(svg.namespaceURI, "path");
    onDetail.setAttribute("class", "out-send-on");
    onDetail.setAttribute("d", outputSendOverlays[name].on);
    const offAll = document.createElementNS(svg.namespaceURI, "path");
    offAll.setAttribute("class", "out-send-off");
    offAll.setAttribute("d", outputSendOverlays[name].off);
    svg.append(speaker, onDetail, offAll);
    return svg;
  }
  path.setAttribute("d", paths[name] || paths.settings);
  if (name === "sidechain") {
    svg.setAttribute("stroke-width", "1.5");
  } else if (name === "sidechainI" || name === "sidechainE") {
    svg.setAttribute("stroke-width", "1.35");
  } else if (name === "tapI" || name === "tapE") {
    svg.setAttribute("stroke-width", "1.5");
  }
  svg.append(path);
  if (sidechainArrows[name]) {
    const [onD, offD] = sidechainArrows[name];
    for (const [cls, d] of [
      ["sc-arrow-on", onD],
      ["sc-arrow-off", offD],
    ]) {
      const arrow = document.createElementNS(svg.namespaceURI, "path");
      arrow.setAttribute("class", cls);
      arrow.setAttribute("d", d);
      svg.append(arrow);
    }
  }
  if (name === "mute") {
    const center = document.createElementNS(svg.namespaceURI, "circle");
    for (const [key, value] of Object.entries({
      class: "mute-center",
      cx: 12,
      cy: 12,
      r: 4,
      fill: "currentColor",
      stroke: "none",
    }))
      center.setAttribute(key, value);
    svg.append(center);
  }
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
