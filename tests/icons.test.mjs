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
  for (const name of ["plus", "recLabel", "volume", "mute", "grip"])
    assert.equal(icons.icon(name).children[0].attrs.d, "M1 1H2", name);
  assert.equal(requested.filter((name) => name === "record.svg").length, 1);
  assert.ok(
    !requested.includes("mixer.svg") &&
      !requested.includes("close.svg") &&
      !requested.includes("sidechain.svg"),
  );
  assert.equal(icons.icon("close").children[0].attrs.d, "m6 6 12 12M6 18 18 6");
  assert.ok(
    icons.icon("sidechain").children[0].attrs.d &&
      icons.icon("sidechain").children[0].attrs.d !==
        icons.icon("__unknown_icon__").children[0].attrs.d,
  );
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
