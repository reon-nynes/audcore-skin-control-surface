import test from "node:test";
import assert from "node:assert/strict";
import { createNoticeState } from "../control-surface/ui/notices.mjs";
test("a recording notice expires after six seconds and an old timer cannot dismiss a newer notice", () => {
  const jobs = [],
    cleared = [];
  const model = createNoticeState({
    onChange: () => {},
    setTimer: (f, ms) => (jobs.push({ f, ms }), jobs.length),
    clearTimer: (id) => cleared.push(id),
  });
  model.show({ name: "first.wav", token: "one" });
  assert.equal(jobs[0].ms, 6000);
  model.show({ name: "second.wav", token: "two" });
  jobs[0].f();
  assert.equal(model.get().name, "second.wav");
  jobs[1].f();
  assert.equal(model.get(), null);
  assert.ok(cleared.includes(1));
  model.dispose();
});
