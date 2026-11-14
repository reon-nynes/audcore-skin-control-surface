import test from "node:test";
import assert from "node:assert/strict";
import { setLanguage, t, getLanguage } from "../control-surface/ui/i18n.mjs";

test("surface language follows host locales with safe fallback and named values", () => {
  setLanguage("zh-CN");
  assert.equal(getLanguage(), "zh");
  assert.equal(t("Tracks"), "轨道");
  assert.equal(t("{name} mute", { name: "My On track" }), "My On track 静音");
  setLanguage("ja");
  assert.equal(t("Tracks"), "トラック");
  setLanguage("en-US");
  assert.equal(t("Tracks"), "Tracks");
  setLanguage("unknown");
  assert.equal(t("Export"), "Export");
  assert.equal(t("Unknown diagnostic"), "Unknown diagnostic");
});
