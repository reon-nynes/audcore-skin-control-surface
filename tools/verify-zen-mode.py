"""Verify topbar reordering, open-panel active tints, and Zen mode end-to-end."""
import os
import subprocess
import sys
import time
import traceback
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
PORT = int(os.environ.get("AUDCORE_PREVIEW_PORT", "54719"))
URL = f"http://127.0.0.1:{PORT}/"
SHOT_DIR = os.environ.get("ZEN_SHOT_DIR", "")

failures = []


def start_server():
    env = {**os.environ, "AUDCORE_PREVIEW_PORT": str(PORT)}
    proc = subprocess.Popen(
        ["node", str(ROOT / "tools" / "serve-preview.mjs")],
        cwd=str(ROOT),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    deadline = time.time() + 5
    while time.time() < deadline:
        line = proc.stdout.readline()
        if "Preview" in line:
            return proc
        if proc.poll() is not None:
            raise RuntimeError(f"Preview server exited: {proc.stderr.read()}")
    raise RuntimeError("Preview server timed out")


def wait_frames(page):
    page.evaluate(
        "new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))"
    )


def bg_alpha(page, selector):
    return page.locator(selector).evaluate(
        """el => {
            const bg = getComputedStyle(el).backgroundColor;
            const color = getComputedStyle(el).color;
            if (bg === 'transparent' || bg === 'rgba(0, 0, 0, 0)') return { bg, alpha: 0, color };
            const slash = bg.match(/\\/\\s*([0-9.]+)\\s*\\)/);
            if (slash) return { bg, alpha: Number(slash[1]), color };
            const m = bg.match(/rgba?\\(([^)]+)\\)/);
            if (m) {
                const parts = m[1].split(/[,\\s]+/).filter(Boolean).map(Number);
                return { bg, alpha: parts.length >= 4 ? parts[3] : 1, color };
            }
            return { bg, alpha: bg.startsWith('color(') ? 1 : 0, color };
        }"""
    )


def run_checks():
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge", headless=True)

        def run(name, fn):
            page = browser.new_page(viewport={"width": 1100, "height": 720})
            page.set_default_timeout(3000)
            page.goto(URL, wait_until="networkidle")
            wait_frames(page)
            try:
                fn(page)
                print("PASS " + name)
            except Exception as exc:
                failures.append(f"{name}: {exc}")
                print(f"FAIL {name}: {exc!r}\n{traceback.format_exc()}")
            finally:
                page.close()

        def test_topbar_order_and_tints(page):
            # 1. Exact button order after redo:
            # play/pause, link, track visibility, (1-button spacer), add track, add spacer, midi, control surface
            children = page.locator(".toolbar-actions").evaluate(
                """el => [...el.children].map(c => ({
                    tag: c.tagName,
                    cls: c.className,
                    action: c.dataset.toolbarAction || (c.hasAttribute('data-track-list') ? 'tracks' : c.hasAttribute('data-add-spacer') ? 'add-spacer' : ''),
                    width: Math.round(c.getBoundingClientRect().width)
                }))"""
            )
            order = [c["action"] or ("spacer-gap" if "toolbar-btn-spacer" in c["cls"] else "?") for c in children]
            assert order == [
                "new",
                "open",
                "save",
                "undo",
                "redo",
                "pause",
                "link-break",
                "tracks",
                "spacer-gap",
                "add-channel",
                "add-spacer",
                "midi",
                "surface",
            ], f"Unexpected toolbar order: {order}"
            # Spacer width matches one button width
            tracks_w = children[7]["width"]
            gap_w = children[8]["width"]
            assert abs(gap_w - tracks_w) <= 1, f"Spacer width {gap_w} != button width {tracks_w}"

            # 2. Control surface is open by default -> has faint tinted background
            surface_btn = page.locator('[data-toolbar-action="surface"]')
            expect(surface_btn).to_have_attribute("aria-pressed", "true")
            surface_open_bg = bg_alpha(page, '[data-toolbar-action="surface"]')
            assert surface_open_bg["alpha"] > 0.05, f"Expected tinted bg for open surface: {surface_open_bg}"

            # Close control surface -> transparent background (move cursor away so :hover doesn't apply)
            surface_btn.click()
            page.mouse.move(0, 0)
            wait_frames(page)
            expect(surface_btn).to_have_attribute("aria-pressed", "false")
            surface_closed_bg = bg_alpha(page, '[data-toolbar-action="surface"]')
            assert surface_closed_bg["alpha"] == 0, f"Expected transparent bg for closed surface: {surface_closed_bg}"

            # Reopen control surface
            surface_btn.click()
            page.mouse.move(0, 0)
            wait_frames(page)

            # 3. MIDI panel open -> has faint tinted background; closed -> transparent
            midi_btn = page.locator('[data-toolbar-action="midi"]')
            expect(midi_btn).to_have_attribute("aria-pressed", "false")
            assert bg_alpha(page, '[data-toolbar-action="midi"]')["alpha"] == 0
            midi_btn.click()
            page.mouse.move(0, 0)
            wait_frames(page)
            expect(midi_btn).to_have_attribute("aria-pressed", "true")
            midi_open_bg = bg_alpha(page, '[data-toolbar-action="midi"]')
            assert midi_open_bg["alpha"] > 0.05, f"Expected tinted bg for open MIDI: {midi_open_bg}"

            if SHOT_DIR:
                Path(SHOT_DIR).mkdir(parents=True, exist_ok=True)
                page.screenshot(path=str(Path(SHOT_DIR) / "normal-midi-open.png"))

            # Close MIDI via its header X button -> toolbar button clears aria-pressed & bg
            page.locator(".midi-setup > header .icon-button").last.click()
            page.mouse.move(0, 0)
            wait_frames(page)
            expect(midi_btn).to_have_attribute("aria-pressed", "false")
            assert bg_alpha(page, '[data-toolbar-action="midi"]')["alpha"] == 0

            # 4. Zen button sits immediately left of theme toggle button
            right_actions = page.locator(".toolbar-right").evaluate(
                """el => [...el.children].map(c => c.dataset.toolbarAction || c.dataset.appearanceControl || c.className)"""
            )
            assert right_actions[:2] == ["zen", "theme"], f"Expected zen left of theme, got {right_actions}"

        def test_zen_mode_enter_and_exit(page):
            # Enable all Audcore channelControls (including fx and solo) to verify Zen hides everything except solo/shortcut/mute
            page.evaluate(
                "previewHost.setChannelControls({ input: true, effects: true, sends: true, fx: true, solo: true, phase: true, recording: true })"
            )
            wait_frames(page)
            # Enter control surface edit mode first to verify Zen exits it and hides edit button
            page.locator(".panel-edit").click()
            wait_frames(page)
            expect(page.locator(".panel-edit")).to_have_attribute("aria-pressed", "true")

            # Verify normal controls exist before Zen
            strip0 = page.locator(".channel-strip").first
            expect(strip0.locator(".channel-input")).to_have_count(1)
            expect(strip0.locator(".fx-list")).to_have_count(1)
            expect(strip0.locator(".send-list")).to_have_count(1)
            expect(strip0.locator(".fx-bypass-button")).to_have_count(1)
            expect(strip0.locator(".solo-button")).to_have_count(1)
            expect(strip0.locator(".phase-button")).to_have_count(1)
            expect(strip0.locator(".channel-link")).to_have_count(1)
            expect(strip0.locator(".channel-shortcut")).to_have_count(1)
            expect(strip0.locator(".record-button")).to_have_count(1)
            expect(strip0.locator(".mute-button")).to_have_count(1)
            expect(page.locator("#shortcut-help")).to_be_visible()
            expect(page.locator("#shortcut-help .sample-rate")).to_have_count(1)
            expect(page.locator(".toolbar-right .sample-rate")).to_have_count(0)

            lower_before = strip0.locator(".channel-lower").bounding_box()
            bounds_before = page.evaluate("audcore.window.getBounds()")

            if SHOT_DIR:
                Path(SHOT_DIR).mkdir(parents=True, exist_ok=True)
                page.screenshot(path=str(Path(SHOT_DIR) / "normal-dark.png"))

            # Activate Zen mode
            zen_btn = page.locator('[data-toolbar-action="zen"]')
            zen_btn.click()
            page.wait_for_function(
                "previewHost.calls.some(c => c.method === 'window.setBounds')"
            )
            wait_frames(page)

            # Check green active state on Zen button
            expect(zen_btn).to_have_attribute("aria-pressed", "true")
            zen_style = bg_alpha(page, '[data-toolbar-action="zen"]')
            assert zen_style["alpha"] > 0.05, f"Expected tinted green bg on zen button: {zen_style}"

            # Check toolbar-actions only shows play/pause, link, tracks, surface
            zen_actions = page.locator(".toolbar-actions").evaluate(
                """el => [...el.children].map(c => c.dataset.toolbarAction || (c.hasAttribute('data-track-list') ? 'tracks' : ''))"""
            )
            assert zen_actions == ["pause", "link-break", "tracks", "surface"], f"Unexpected zen actions: {zen_actions}"

            # Check control surface edit button hidden & edit mode disabled (and no stray "null" text)
            expect(page.locator(".panel-edit")).to_have_count(0)
            assert "null" not in page.locator(".panel-header").inner_text()
            assert page.locator(".button-grid.editing").count() == 0

            # Check bottom status bar hidden & sample rate moved left of Zen button
            expect(page.locator("#shortcut-help")).to_be_hidden()
            expect(page.locator("#shortcut-help .sample-rate")).to_have_count(0)
            right_order = page.locator(".toolbar-right").evaluate(
                """el => [...el.children].map(c => c.classList.contains('sample-rate') ? 'sample-rate' : (c.dataset.toolbarAction || c.dataset.appearanceControl || c.className))"""
            )
            assert right_order[:3] == ["sample-rate", "zen", "theme"], f"Expected sample-rate left of zen: {right_order}"

            # Check track controls: no input, fx, sends, fx-bypass, phase, link, record; ONLY solo, shortcut, mute
            expect(strip0.locator(".channel-input")).to_have_count(0)
            expect(strip0.locator(".channel-routing")).to_have_count(0)
            expect(strip0.locator(".fx-list")).to_have_count(0)
            expect(strip0.locator(".send-list")).to_have_count(0)
            expect(strip0.locator(".fx-bypass-button")).to_have_count(0)
            expect(strip0.locator(".phase-button")).to_have_count(0)
            expect(strip0.locator(".channel-link")).to_have_count(0)
            expect(strip0.locator(".record-button")).to_have_count(0)
            expect(strip0.locator(".solo-button")).to_have_count(1)
            expect(strip0.locator(".channel-shortcut")).to_have_count(1)
            expect(strip0.locator(".mute-button")).to_have_count(1)

            # Check Audcore settings were NOT modified
            cc = page.evaluate("previewHost.getState().channelControls")
            assert cc["input"] is True and cc["effects"] is True and cc["sends"] is True

            # Apply the host's requested setBounds to the Playwright viewport to verify fader height & position!
            enter_call = page.evaluate(
                "previewHost.calls.filter(c => c.method === 'window.setBounds').at(-1).bounds"
            )
            assert enter_call["height"] < bounds_before["height"] - 100, f"Expected window shrink: {enter_call}"
            assert enter_call["y"] > bounds_before["y"] + 100, f"Expected window y shift down: {enter_call}"

            page.set_viewport_size({"width": enter_call["width"], "height": enter_call["height"]})
            wait_frames(page)
            lower_zen = strip0.locator(".channel-lower").bounding_box()

            # Check fader height stayed practically identical AND screen Y (window.y + lower.y) stayed identical!
            assert abs(lower_zen["height"] - lower_before["height"]) <= 3, (
                f"Fader height drifted: before={lower_before['height']}, zen={lower_zen['height']}"
            )
            screen_y_before = bounds_before["y"] + lower_before["y"]
            screen_y_zen = enter_call["y"] + lower_zen["y"]
            assert abs(screen_y_zen - screen_y_before) <= 3, (
                f"Fader screen Y drifted: before={screen_y_before}, zen={screen_y_zen}"
            )

            if SHOT_DIR:
                page.screenshot(path=str(Path(SHOT_DIR) / "zen-dark.png"))
                # Also capture light mode Zen screenshot
                page.locator('[data-appearance-control="theme"]').click()
                wait_frames(page)
                page.screenshot(path=str(Path(SHOT_DIR) / "zen-light.png"))
                page.locator('[data-appearance-control="theme"]').click()
                wait_frames(page)

            # Exit Zen mode
            before_exit_calls = page.evaluate(
                "previewHost.calls.filter(c => c.method === 'window.setBounds').length"
            )
            zen_btn.click()
            page.wait_for_function(
                f"previewHost.calls.filter(c => c.method === 'window.setBounds').length > {before_exit_calls}"
            )
            wait_frames(page)

            exit_call = page.evaluate(
                "previewHost.calls.filter(c => c.method === 'window.setBounds').at(-1).bounds"
            )
            assert abs(exit_call["height"] - bounds_before["height"]) <= 2, f"Expected height restore: {exit_call} vs {bounds_before}"
            assert abs(exit_call["y"] - bounds_before["y"]) <= 2, f"Expected y restore: {exit_call} vs {bounds_before}"

            page.set_viewport_size({"width": exit_call["width"], "height": exit_call["height"]})
            wait_frames(page)

            # Everything restored!
            expect(zen_btn).to_have_attribute("aria-pressed", "false")
            expect(page.locator("#shortcut-help")).to_be_visible()
            expect(page.locator("#shortcut-help .sample-rate")).to_have_count(1)
            expect(page.locator(".toolbar-right .sample-rate")).to_have_count(0)
            expect(page.locator(".panel-edit")).to_have_count(1)
            expect(strip0.locator(".channel-input")).to_have_count(1)
            expect(strip0.locator(".fx-list")).to_have_count(1)
            expect(strip0.locator(".send-list")).to_have_count(1)
            expect(strip0.locator(".fx-bypass-button")).to_have_count(1)
            expect(strip0.locator(".solo-button")).to_have_count(1)
            expect(strip0.locator(".phase-button")).to_have_count(1)
            expect(strip0.locator(".channel-link")).to_have_count(1)
            expect(strip0.locator(".channel-shortcut")).to_have_count(1)
            expect(strip0.locator(".record-button")).to_have_count(1)
            expect(strip0.locator(".mute-button")).to_have_count(1)

        run("topbar order, 1-button spacer, and open-panel active tints", test_topbar_order_and_tints)
        run("zen mode enter, layout hiding, fader position/height preservation, and exit", test_zen_mode_enter_and_exit)
        browser.close()


if __name__ == "__main__":
    srv = start_server()
    try:
        run_checks()
    finally:
        srv.terminate()
        try:
            srv.wait(timeout=3)
        except Exception:
            srv.kill()
    if failures:
        sys.exit("\n".join(failures))
