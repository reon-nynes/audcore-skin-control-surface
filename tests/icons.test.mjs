import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import * as icons from "../control-surface/ui/dom.mjs";

test("loads the matching skin SVGs once and keeps the colorful Audcore mark local", async (t) => {
  const requested = [];
  const element = (name) => ({
    name,
    attrs: {},
    children: [],
    namespaceURI: "http://www.w3.org/2000/svg",
    setAttribute(key, value) {
      this.attrs[key] = String(value);
    },
    getAttribute(key) {
      return this.attrs[key] ?? null;
    },
    append(...nodes) {
      this.children.push(...nodes);
    },
    cloneNode() {
      const clone = element(name);
      clone.attrs = { ...this.attrs };
      clone.children = this.children.map((child) => child.cloneNode());
      return clone;
    },
  });
  t.mock.method(globalThis, "fetch", async (url) => {
    const name = new URL(url).pathname.split("/").at(-1);
    requested.push(name);
    if (name === "undo.svg") return { ok: false };
    return {
      ok: true,
      text: async () =>
        readFile(new URL(`../assets/${name}`, import.meta.url), "utf8"),
    };
  });
  const originals = Object.getOwnPropertyDescriptors(globalThis);
  Object.assign(globalThis, {
    document: { createElementNS: (_, name) => element(name) },
    DOMParser: class {
      parseFromString() {
        const shape = element("path");
        shape.localName = "path";
        shape.attributes = [{ name: "d", value: "M1 1H2" }];
        return {
          documentElement: {
            localName: "svg",
            namespaceURI: shape.namespaceURI,
            getAttribute: () => null,
            children: [shape],
          },
        };
      }
    },
  });
  t.after(() => {
    for (const key of ["DOMParser", "document"]) {
      if (originals[key])
        Object.defineProperty(globalThis, key, originals[key]);
      else delete globalThis[key];
    }
  });
  assert.equal(typeof icons.loadIcons, "function");
  await icons.loadIcons();
  await icons.loadIcons();
  for (const name of [
    "plus",
    "recLabel",
    "volume",
    "mute",
    "grip",
    "fx",
    "solo",
    "polarity",
    "alert",
    "zen",
    "tracks",
    "controls",
    "chart-treemap",
  ])
    assert.equal(icons.icon(name).children[0].attrs.d, "M1 1H2", name);
  for (const asset of [
    "record.svg",
    "fx.svg",
    "solo.svg",
    "polarity.svg",
    "alert.svg",
    "zen.svg",
    "tracks.svg",
    "controls.svg",
    "chart-treemap.svg",
  ])
    assert.equal(requested.filter((name) => name === asset).length, 1, asset);
  assert.ok(
    !requested.includes("mixer.svg") &&
      !requested.includes("close.svg") &&
      !requested.includes("sidechain.svg") &&
      !requested.includes("sidechainI.svg") &&
      !requested.includes("sidechainE.svg") &&
      !requested.includes("tapI.svg") &&
      !requested.includes("tapE.svg") &&
      !requested.includes("outputSend.svg") &&
      !requested.includes("outputSendI.svg") &&
      !requested.includes("outputSendE.svg"),
  );
  assert.equal(icons.icon("close").children[0].attrs.d, "m6 6 12 12M6 18 18 6");
  const fallbackPath = icons.icon("__unknown_icon__").children[0].attrs.d;
  const inlinePaths = new Set();
  for (const name of ["sidechain", "sidechainI", "sidechainE", "tapI", "tapE"]) {
    const svg = icons.icon(name);
    const d = svg.children[0].attrs.d;
    assert.ok(d && d !== fallbackPath, name);
    inlinePaths.add(d);
    if (name.startsWith("sidechain")) {
      assert.deepEqual(
        svg.children.slice(1).map((c) => c.attrs.class),
        ["sc-arrow-on", "sc-arrow-off"],
        name,
      );
    }
  }
  assert.equal(inlinePaths.size, 5);
  const outputOnPaths = new Set();
  const outputOffPaths = new Set();
  for (const name of ["outputSend", "outputSendI", "outputSendE"]) {
    const svg = icons.icon(name);
    assert.deepEqual(
      svg.children.map((c) => c.attrs.class),
      ["out-send-on", "out-send-on", "out-send-off"],
      name,
    );
    assert.equal(svg.children[0].attrs.fill, "currentColor", name);
    outputOnPaths.add(svg.children[1].attrs.d);
    outputOffPaths.add(svg.children[2].attrs.d);
  }
  assert.equal(outputOnPaths.size, 3);
  assert.equal(outputOffPaths.size, 3);
  assert.equal(
    icons.icon("undo").children[0].attrs.d,
    "M9 5 3 11l6 6M3 11h11a6 6 0 0 1 6 6",
  );
  assert.deepEqual(
    icons
      .icon("mixer")
      .children.filter((n) => n.name === "path")
      .map((n) => n.attrs.stroke),
    ["#38b9ec", "#f3ad50", "#ef655e"],
  );
});

test("track control and alert SVG assets use 24x24 viewBox and path children only", async () => {
  for (const file of [
    "fx.svg",
    "solo.svg",
    "polarity.svg",
    "alert.svg",
    "linkBreak.svg",
    "zen.svg",
    "tracks.svg",
    "controls.svg",
    "chart-treemap.svg",
    "more.svg",
  ]) {
    const raw = await readFile(new URL(`../assets/${file}`, import.meta.url), "utf8");
    assert.match(raw, /<svg\b[^>]*\bviewBox="0 0 24 24"/, file);
    const childTags = [...raw.matchAll(/<([a-zA-Z0-9:-]+)\b/g)]
      .map((m) => m[1])
      .filter((tag) => tag !== "svg");
    assert.ok(
      childTags.length >= 1 && childTags.every((tag) => tag === "path"),
      `${file} must contain only <path> children`,
    );
    assert.match(raw, /<path\b[^>]*\bd="M[^"]+"/, file);
  }
});
