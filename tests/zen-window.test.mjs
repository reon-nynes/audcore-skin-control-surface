import test from "node:test";
import assert from "node:assert/strict";
import {
  MIN_ZEN_WINDOW_HEIGHT,
  computeEnterZenBounds,
  computeExitZenBounds,
} from "../control-surface/ui/zen-window.mjs";

const fullControls = {
  input: true,
  effects: true,
  sends: true,
};

const display1080 = [
  {
    bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    workArea: { x: 0, y: 0, width: 1920, height: 1040 },
    dpi: 96,
  },
];

test("Zen mode enter and exit preserve fader screen position and height across DPI scales", () => {
  // 100% Audcore scale => uiScale = 0.75, 150% Windows DPI => dpiScale = 1.5
  const scale = 0.75;
  const bounds = { x: 200, y: 120, width: 960, height: 640, dpi: 144 };
  const displays = [
    {
      bounds: { x: 0, y: 0, width: 2560, height: 1440 },
      workArea: { x: 0, y: 0, width: 2560, height: 1380 },
      dpi: 144,
    },
  ];
  // 640 / 0.75 = 853.333 app px; toolbar=52, footer=24 => mixer=777.333
  // input=34, lower=290, trackFooter=34, divider=5 => routing=414.333 => lowerTop=453.333
  const enter = computeEnterZenBounds({
    bounds,
    displays,
    scale,
    controls: fullControls,
    measured: {
      toolbarHeightApp: 52,
      footerHeightApp: 24,
      mixerHeightApp: 777.3333,
      lowerTopInMixerApp: 453.3333,
    },
  });

  // Top removed = 453.3333 * 0.75 = 340 logical px => 510 physical px at 144 DPI
  // Bottom removed = 24 * 0.75 = 18 logical px
  // Target height = 640 - 340 - 18 = 282 logical px
  assert.equal(enter.nextBounds.height, 282);
  assert.equal(enter.nextBounds.width, 960);
  assert.equal(enter.nextBounds.x, 200);
  assert.equal(enter.nextBounds.y, 120 + 510);

  // Verify fader top physical Y matches before & after:
  const faderTopBefore = 120 + (52 + 453.3333) * scale * 1.5;
  const faderTopAfter = enter.nextBounds.y + 52 * scale * 1.5;
  assert.ok(Math.abs(faderTopBefore - faderTopAfter) <= 1);

  // Exit from the Zen position returns to exact original bounds
  const exit = computeExitZenBounds({
    bounds: { ...enter.nextBounds, dpi: 144 },
    displays,
    scale,
    controls: fullControls,
    restore: enter.restore,
  });
  assert.deepEqual(exit.nextBounds, { x: 200, y: 120, width: 960, height: 640 });
});

test("Exiting Zen mode keeps moved window anchored to faders and clamps to display workArea", () => {
  const scale = 0.75;
  const enter = computeEnterZenBounds({
    bounds: { x: 100, y: 100, width: 960, height: 640, dpi: 96 },
    displays: display1080,
    scale,
    controls: fullControls,
    measured: {
      toolbarHeightApp: 52,
      footerHeightApp: 24,
      mixerHeightApp: 777,
      lowerTopInMixerApp: 453,
    },
  });

  // User drags Zen window right & down to (420, 500)
  const movedExit = computeExitZenBounds({
    bounds: { x: 420, y: 500, width: 960, height: enter.nextBounds.height, dpi: 96 },
    displays: display1080,
    scale,
    controls: fullControls,
    restore: enter.restore,
  });
  assert.equal(movedExit.nextBounds.x, 420);
  assert.equal(movedExit.nextBounds.height, 640);
  assert.equal(movedExit.nextBounds.y, 500 - Math.round(453 * scale));

  // User drags Zen window very close to top of screen (y = 20) -> exit clamps y to workArea.y (0)
  const topEdgeExit = computeExitZenBounds({
    bounds: { x: 420, y: 20, width: 960, height: enter.nextBounds.height, dpi: 96 },
    displays: display1080,
    scale,
    controls: fullControls,
    restore: enter.restore,
  });
  assert.equal(topEdgeExit.nextBounds.y, 0);
  assert.equal(topEdgeExit.nextBounds.height, 640);
});

test("Zen mode respects min window height and already-hidden Audcore controls", () => {
  const scale = 0.75;
  // Already hidden input + routing: only bottom status bar (24 * 0.75 = 18px) is removed
  const noTop = computeEnterZenBounds({
    bounds: { x: 100, y: 200, width: 800, height: 320, dpi: 96 },
    displays: display1080,
    scale,
    controls: { input: false, effects: false, sends: false },
    measured: {
      toolbarHeightApp: 52,
      footerHeightApp: 24,
      mixerHeightApp: 350,
      lowerTopInMixerApp: 0,
    },
  });
  assert.equal(noTop.nextBounds.y, 200);
  assert.equal(noTop.nextBounds.height, 320 - 18);

  // Small window clamps at MIN_ZEN_WINDOW_HEIGHT and round-trips cleanly
  const tinyEnter = computeEnterZenBounds({
    bounds: { x: 100, y: 200, width: 800, height: 220, dpi: 96 },
    displays: display1080,
    scale,
    controls: fullControls,
    measured: {
      toolbarHeightApp: 52,
      footerHeightApp: 24,
      mixerHeightApp: 217,
      lowerTopInMixerApp: 110,
    },
  });
  assert.equal(tinyEnter.nextBounds.height, MIN_ZEN_WINDOW_HEIGHT);
  const tinyExit = computeExitZenBounds({
    bounds: { ...tinyEnter.nextBounds, dpi: 96 },
    displays: display1080,
    scale,
    controls: fullControls,
    restore: tinyEnter.restore,
  });
  assert.equal(tinyExit.nextBounds.height, 220);
  assert.equal(tinyExit.nextBounds.y, 200);
});

test("Exiting Zen mode adapts if Audcore channelControls changed while in Zen mode", () => {
  const scale = 0.75;
  const enter = computeEnterZenBounds({
    bounds: { x: 100, y: 100, width: 960, height: 640, dpi: 96 },
    displays: display1080,
    scale,
    controls: fullControls,
    measured: {
      toolbarHeightApp: 52,
      footerHeightApp: 24,
      mixerHeightApp: 777,
      lowerTopInMixerApp: 453,
    },
  });

  // User turns off effects, sends, and input in Audcore settings while in Zen mode
  const exitWithoutRouting = computeExitZenBounds({
    bounds: { ...enter.nextBounds, dpi: 96 },
    displays: display1080,
    scale,
    controls: { input: false, effects: false, sends: false },
    restore: enter.restore,
  });
  // Only expands by the bottom footer (18px), no unnecessary empty routing height
  assert.equal(exitWithoutRouting.nextBounds.height, enter.nextBounds.height + 18);
  assert.equal(exitWithoutRouting.nextBounds.y, enter.nextBounds.y);
});
