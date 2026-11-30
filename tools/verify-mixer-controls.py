"""End-to-end Playwright QA for full track controls, resizable fader area, host channelControls/gainLimit, FX delay badge, native send fill, and 3-layer loudness meters."""
import re
from playwright.sync_api import expect, sync_playwright


def wait_frames(page):
    page.evaluate(
        "new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))"
    )


def box_center(box):
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2


def parse_rgb(color_str):
    nums = [float(x) for x in re.findall(r"[\d.]+", color_str)]
    return [v * 255 for v in nums[:3]] if color_str.startswith("color(srgb") else nums[:3]


def luminance(rgb):
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel="msedge", headless=True)
    page = browser.new_page(viewport={"width": 1280, "height": 900})
    page.set_default_timeout(5000)

    errors = []
    page.on("pageerror", lambda err: errors.append(f"pageerror: {err}"))
    page.on(
        "console",
        lambda msg: errors.append(f"console.error: {msg.text}")
        if msg.type == "error"
        else None,
    )

    # Start with the native A2 gain link already present in the first snapshot.
    def linked_snapshot(route):
        snapshot = route.fetch().json()
        state = snapshot["state"]
        state["graph"]["link_groups"] = {"A2": dict.fromkeys(("gain", "mute", "fx", "slots", "solo"), True)}
        state["channelControls"].update(fx=True, solo=True, recording=True)
        for channel in state["channels"]:
            if channel["mute_group"] == "A2":
                channel["recording_group"] = "B"
        route.fulfill(json=snapshot)

    page.route("**/fixtures/resync.json", linked_snapshot)
    page.goto("http://127.0.0.1:54700/", wait_until="networkidle")
    linked = page.locator(".channel-strip").filter(has=page.get_by_text("A2", exact=True))
    faders = linked.locator(".channel-fader")
    expect(faders).to_have_count(2)
    initial = faders.evaluate_all("nodes => nodes.map(n => n.value)")
    warning = page.locator(".history-warning")
    expect(warning).to_be_hidden()
    for selector, method in [
        (".effect-dot:not(.send-enable)", "effect.setBypass"),
        (".fx-bypass-button", "channel.setFxBypass"),
        (".record-button", "channel.setRecording"),
        (".solo-button", "channel.setSolo"),
        (".mute-button", "channel.setMute"),
    ]:
        linked.first.locator(selector).first.click(modifiers=["Control"])
        expect(page.locator("#status")).to_contain_text("whole link group")
        assert page.evaluate("m => !previewHost.calls.some(c => c.method === m)", method)
    target = faders.last
    target.scroll_into_view_if_needed()
    box = target.bounding_box()
    x = box["x"] + box["width"] / 2
    y = box["y"] + box["height"] / 2
    page.mouse.move(x, y)
    # 4405 has no individual-write bridge. A Ctrl gesture on a linked
    # fader must leave the whole group alone, including the clicked strip.
    page.keyboard.down("Control")
    try:
        page.mouse.down()
        page.mouse.move(x, y + 12, steps=4)
        page.mouse.up()
    finally:
        page.keyboard.up("Control")
    expect(page.locator("#status")).to_contain_text("whole link group")
    assert faders.evaluate_all("nodes => nodes.map(n => n.value)") == initial
    assert page.evaluate("previewHost.calls.filter(c => c.method === 'channel.setGain').length") == 0
    page.mouse.move(x, y)
    page.mouse.down()
    try:
        for offset in (12, 27):
            page.mouse.move(x, y + offset, steps=4)
            value = target.input_value()
            assert value != initial[1]
            expect(faders.first).to_have_value(value)
            expect(linked.first.locator(".gain-value")).to_have_text(f"{float(value):.1f}")
            expect(warning).to_be_hidden()
    finally:
        page.mouse.up()
    page.keyboard.press("Control+z")
    for index, before in enumerate(initial):
        expect(faders.nth(index)).to_have_value(before)
    page.keyboard.press("Control+y")
    for index in range(2):
        expect(faders.nth(index)).to_have_value(value)
    expect(warning).to_be_hidden()
    print("PASS: cold-loaded linked faders follow during drag and replay in one step")

    page.unroute("**/fixtures/resync.json", linked_snapshot)
    page.reload(wait_until="networkidle")
    wait_frames(page)

    strips = page.locator(".channel-strip")
    music = strips.nth(0)
    mic = strips.nth(1)

    # 1. Track controls & recording_group badge
    page.evaluate(
        """() => {
            const r = previewHost.getState();
            r.channels[0].mute_group = "A2";
            r.channels[0].recording_group = "B";
            r.channels[0].recording_tap = 0;
            r.channels[0].sends[0].tap = 1;
            r.channels[0].mute_shortcut = "Ctrl+B";
            previewHost.openDocument([], "session-copy", r.channels);
            previewHost.setChannelControls({
                input: true,
                effects: true,
                sends: true,
                fx: true,
                solo: true,
                phase: true,
                recording: true,
                gainLimit: false,
            });
        }"""
    )
    wait_frames(page)

    expect(music.locator(".fx-bypass-button svg")).to_have_count(1)
    expect(music.locator(".solo-button svg")).to_have_count(1)
    expect(music.locator(".phase-button svg")).to_have_count(1)
    expect(music.locator(".channel-link .link-group")).to_have_text("A2")
    expect(music.locator(".channel-shortcut .shortcut-mods")).to_have_text("Ctrl")
    expect(music.locator(".channel-shortcut .shortcut-key")).to_have_text("B")
    expect(music.locator(".record-button > svg")).to_have_count(1)
    expect(music.locator(".record-button .rec-group")).to_have_text("B")
    rec_mark = music.locator(".record-button .tap-marker")
    expect(rec_mark).to_have_attribute("data-tap", "I")
    expect(rec_mark.locator("svg")).to_have_count(1)
    assert rec_mark.bounding_box()["x"] < music.locator(".rec-group").bounding_box()["x"]
    expect(music.locator(".send-row .send-name .tap-marker")).to_have_count(0)
    send_switch = music.locator(".send-row .send-enable").first
    expect(send_switch).to_have_attribute("data-tap", "E")
    expect(send_switch.locator("svg")).to_have_count(1)
    # Disabled normal tap switch uses muted gray for both its outline and I/E glyph in dark and light themes
    send_switch.click()
    wait_frames(page)
    for theme in ("dark", "light"):
        page.evaluate(f"audcore.appearance.setTheme('{theme}')")
        wait_frames(page)
        colors = send_switch.evaluate(
            "e => ({ color: getComputedStyle(e).color, border: getComputedStyle(e).borderTopColor })"
        )
        assert colors["color"] == colors["border"], f"{theme}: {colors}"
    page.evaluate("audcore.appearance.setTheme('dark')")
    page.get_by_role("button", name="Undo", exact=True).click()
    wait_frames(page)
    expect(music.locator(".mute-button svg")).to_have_count(1)
    for sel in (
        ".fx-bypass-button",
        ".solo-button",
        ".phase-button",
        ".channel-link",
        ".channel-shortcut",
        ".record-button",
        ".mute-button",
    ):
        expect(music.locator(sel)).to_be_visible()
    print("PASS 1: all 7 track controls, SVG icons, and split mute/recording group badges")

    # 2. FX bypass scrim, Solo, Phase, and Undo/Redo safety
    undo_btn = page.get_by_role("button", name="Undo", exact=True)
    fx_btn = music.locator(".fx-bypass-button")
    expect(fx_btn).to_have_attribute("aria-pressed", "true")
    expect(music.locator(".fx-list.fx-bypassed")).to_have_count(0)
    assert fx_btn.evaluate("e => getComputedStyle(e, '::after').content") in ("none", "normal")
    fx_btn.click()
    wait_frames(page)
    expect(fx_btn).to_have_attribute("aria-pressed", "false")
    expect(music.locator(".fx-list.fx-bypassed")).to_have_count(1)
    assert fx_btn.evaluate("e => getComputedStyle(e, '::after').content") == '""'

    phase_btn = music.locator(".phase-button")
    expect(phase_btn).to_have_attribute("aria-pressed", "false")
    phase_btn.click()
    wait_frames(page)
    expect(phase_btn).to_have_attribute("aria-pressed", "true")

    solo_btn = music.locator(".solo-button")
    expect(solo_btn).to_have_attribute("aria-pressed", "false")
    solo_btn.click()
    wait_frames(page)
    expect(solo_btn).to_have_attribute("aria-pressed", "true")
    solo_btn.click(button="right")
    wait_frames(page)
    assert page.evaluate("previewHost.calls.at(-1).method") == "menu.openSolo"

    # Undo solo -> phase -> fxBypass without suspending history
    expect(undo_btn).to_be_enabled()
    undo_btn.click()
    wait_frames(page)
    expect(solo_btn).to_have_attribute("aria-pressed", "false")
    expect(undo_btn).to_be_enabled()
    undo_btn.click()
    wait_frames(page)
    expect(phase_btn).to_have_attribute("aria-pressed", "false")
    undo_btn.click()
    wait_frames(page)
    expect(fx_btn).to_have_attribute("aria-pressed", "true")
    expect(music.locator(".fx-list.fx-bypassed")).to_have_count(0)
    print("PASS 2: FX bypass scrim, Solo + Solo menu, Phase invert, and Undo/Redo integrity")

    # 3. Per-FX high-delay orange '!' icon without mouse interference
    page.evaluate(
        """() => {
            const r = previewHost.getState();
            r.audio = { ...(r.audio || {}), sampleRate: 48000 };
            r.effectInfo = {
                ...(r.effectInfo || {}),
                1: { ...(r.effectInfo?.[1] || {}), latencySamples: 600 }, // 12.5 ms on music FX 1 (also has sidechain!)
                2: { ...(r.effectInfo?.[2] || {}), latencySamples: 600 }, // 12.5 ms on mic FX 2
                3: { ...(r.effectInfo?.[3] || {}), latencySamples: 240 }, // 5.0 ms on mic FX 3
            };
            previewHost.patch({ audio: r.audio, effectInfo: r.effectInfo });
        }"""
    )
    wait_frames(page)

    yi_row = music.locator('.effect-row[data-effect-instance="1"]')
    mic_fx2 = mic.locator('.effect-row[data-effect-instance="2"]')
    mic_fx3 = mic.locator('.effect-row[data-effect-instance="3"]')

    # Probe mic starts with fxBypass: true in resync.json.
    # Under Audcore's default keepBypassLatency: true, bypassed FX still keep their latency!
    expect(mic.locator(".fx-list.fx-bypassed")).to_have_count(1)
    expect(mic_fx2.locator(".effect-delay-warn")).to_have_count(1)

    # With latencyPolicy.keepBypassLatency = false, bypassed FX chain hides its delay warning
    page.evaluate(
        "() => previewHost.patch({ latencyPolicy: { keepBypassLatency: false } })"
    )
    wait_frames(page)
    expect(mic_fx2.locator(".effect-delay-warn")).to_have_count(0)
    mic.locator(".fx-bypass-button").click()
    wait_frames(page)

    expect(yi_row.locator(".effect-delay-warn svg")).to_have_count(1)
    expect(yi_row.locator(".effect-sidechain svg")).to_have_count(1)
    assert yi_row.get_attribute("data-badge-count") == "2"
    expect(mic_fx2.locator(".effect-delay-warn svg")).to_have_count(1)
    expect(mic_fx3.locator(".effect-delay-warn")).to_have_count(0)
    assert (
        mic_fx2.locator(".effect-badges").evaluate("e => getComputedStyle(e).pointerEvents")
        == "none"
    )

    # Double-clicking directly over the orange warning icon opens FX editor
    warn_box = mic_fx2.locator(".effect-delay-warn").bounding_box()
    before_editor = page.evaluate(
        "previewHost.calls.filter(c => c.method === 'effect.openEditor').length"
    )
    page.mouse.dblclick(*box_center(warn_box))
    wait_frames(page)
    assert (
        page.evaluate(
            "previewHost.calls.filter(c => c.method === 'effect.openEditor').length"
        )
        == before_editor + 1
    ), "double-clicking over .effect-delay-warn must invoke effect.openEditor"

    # Bypassing channel FX chain hides the active delay warning badge when keepBypassLatency is false
    fx_btn.click()
    wait_frames(page)
    expect(yi_row.locator(".effect-delay-warn")).to_have_count(0)
    # Re-enabling keepBypassLatency restores the warning badge even while bypassed
    page.evaluate(
        "() => previewHost.patch({ latencyPolicy: { keepBypassLatency: true } })"
    )
    wait_frames(page)
    expect(yi_row.locator(".effect-delay-warn")).to_have_count(1)
    fx_btn.click()
    wait_frames(page)
    expect(yi_row.locator(".effect-delay-warn")).to_have_count(1)
    # Clear history stack from FX toggles (mic un-bypass + music bypass + music un-bypass) so divider non-history check starts clean
    for _ in range(3):
        undo_btn.click()
        wait_frames(page)
    expect(undo_btn).to_be_disabled()
    print("PASS 3: per-FX >= 10 ms orange warning badge without blocking mouse interaction")

    # 4. .lower-divider resize, proportional FX/send growth, FX-first hiding, dynamic fader marks, no undo step
    fx_h_before = music.locator(".fx-list").bounding_box()["height"]
    send_h_before = music.locator(".send-list").bounding_box()["height"]
    ratio_before = fx_h_before / send_h_before
    ticks_before = music.locator(".fader-marks .fader-tick").all_inner_texts()
    assert ticks_before[0] == "+12" and ticks_before[-1] == "-∞"

    div_box = music.locator(".lower-divider").bounding_box()
    # Drag down by 80px -> drops FX & Solo while keeping Phase/Link/Shortcut/REC
    page.mouse.move(*box_center(div_box))
    page.mouse.down()
    page.mouse.move(div_box["x"] + div_box["width"] / 2, div_box["y"] + 80, steps=8)
    page.mouse.up()
    wait_frames(page)

    expect(music.locator(".fx-bypass-button")).to_be_hidden()
    expect(music.locator(".solo-button")).to_be_hidden()
    expect(music.locator(".record-button")).to_be_visible()
    expect(music.locator(".mute-button")).to_be_visible()

    fx_h_mid = music.locator(".fx-list").bounding_box()["height"]
    send_h_mid = music.locator(".send-list").bounding_box()["height"]
    assert fx_h_mid > fx_h_before and send_h_mid > send_h_before
    assert abs((fx_h_mid / send_h_mid) - ratio_before) < 0.25, (
        f"FX/send lists must scale proportionally: {fx_h_mid / send_h_mid} vs {ratio_before}"
    )

    # Drag all the way down to MIN_LOWER_HEIGHT (132px)
    div_box2 = music.locator(".lower-divider").bounding_box()
    page.mouse.move(*box_center(div_box2))
    page.mouse.down()
    page.mouse.move(div_box2["x"] + div_box2["width"] / 2, div_box2["y"] + 300, steps=10)
    page.mouse.up()
    wait_frames(page)

    lower_box_min = music.locator(".channel-lower").bounding_box()
    scale = page.evaluate(
        "parseFloat(getComputedStyle(document.querySelector('#app')).getPropertyValue('--ui-scale')) || 1"
    )
    assert abs(lower_box_min["height"] / scale - 132) < 1.5, (
        f"expected MIN_LOWER_HEIGHT 132px, got {lower_box_min['height'] / scale}"
    )
    for sel in (
        ".fx-bypass-button",
        ".solo-button",
        ".phase-button",
        ".channel-link",
        ".channel-shortcut",
        ".record-button",
    ):
        expect(music.locator(sel)).to_be_hidden()
    expect(music.locator(".mute-button")).to_be_visible()
    # Mute stays pinned at the bottom of .channel-lower
    mute_box = music.locator(".mute-button").bounding_box()
    assert (lower_box_min["y"] + lower_box_min["height"]) - (
        mute_box["y"] + mute_box["height"]
    ) < 10 * scale

    # Fader marks adapted to sparser step without overlapping
    tick_boxes = music.locator(".fader-marks .fader-tick").evaluate_all(
        "es => es.map(e => ({ text: e.textContent, top: e.getBoundingClientRect().top, bottom: e.getBoundingClientRect().bottom }))"
    )
    assert len(tick_boxes) < len(ticks_before), "fader ticks must coarsen at min height"
    for a, b in zip(tick_boxes, tick_boxes[1:]):
        assert b["top"] >= a["bottom"] - 1, f"fader ticks overlapped: {a} vs {b}"

    # Divider drag must NOT create an Undo step
    expect(undo_btn).to_be_disabled()

    # Restore lowerHeight back to 290px via drag up
    div_box3 = music.locator(".lower-divider").bounding_box()
    page.mouse.move(*box_center(div_box3))
    page.mouse.down()
    page.mouse.move(
        div_box3["x"] + div_box3["width"] / 2,
        div_box3["y"] - (290 - 132) * scale,
        steps=8,
    )
    page.mouse.up()
    wait_frames(page)
    expect(music.locator(".fx-bypass-button")).to_be_visible()
    print("PASS 4: .lower-divider resize, proportional FX/send scaling, FX-first hiding, adaptive ticks, no Undo entry")

    # 5. Host channelControls visibility & gainLimit: true
    page.evaluate("previewHost.setChannelControls({ effects: false })")
    wait_frames(page)
    expect(music.locator(".fx-list")).to_have_count(0)
    expect(music.locator(".routing-divider")).to_have_count(0)
    expect(music.locator(".send-list")).to_have_count(1)
    expect(music.locator(".lower-divider")).to_have_count(1)

    page.evaluate("previewHost.setChannelControls({ sends: false })")
    wait_frames(page)
    expect(music.locator(".channel-routing")).to_have_count(0)
    expect(music.locator(".lower-divider")).to_have_count(0)
    assert music.locator(".channel-lower").bounding_box()["height"] / scale > 400
    assert "null" not in music.inner_text(), f"unexpected 'null' text in strip: {music.inner_text()!r}"
    assert not music.evaluate("e => [...e.childNodes].some(n => n.nodeType === 3)"), (
        "strip must not contain stray text nodes when routing is hidden"
    )

    # Re-enable effects & sends, hide input -> no 'null' text node & chain-send routing arrow falls back to strip top
    page.evaluate(
        "previewHost.setChannelControls({ effects: true, sends: true, input: false })"
    )
    wait_frames(page)
    expect(music.locator(".channel-input")).to_have_count(0)
    assert "null" not in music.inner_text(), f"unexpected 'null' text when input hidden: {music.inner_text()!r}"
    assert not music.evaluate("e => [...e.childNodes].some(n => n.nodeType === 3)"), (
        "strip must not contain stray text nodes when input is hidden"
    )
    music.locator(".send-row").first.hover()
    wait_frames(page)
    overlay = page.locator("svg.mixer-routing-overlay")
    expect(overlay).to_be_visible()
    expect(overlay.locator(".mixer-routing-stem")).to_have_count(1)
    page.locator("#toolbar").hover()
    wait_frames(page)

    # Scrolled .fx-list.fx-bypassed keeps full visible FX viewport dimmed
    page.evaluate("previewHost.setChannelControls({ input: true })")
    wait_frames(page)
    # Maximize lowerHeight via keyboard End so mic's 3-effect .fx-list overflows vertically, then scroll to bottom
    mic.locator(".lower-divider").focus()
    page.keyboard.press("End")
    wait_frames(page)
    scrim_check = mic.evaluate(
        """strip => {
            const fx = strip.querySelector('.fx-list');
            fx.scrollTop = 999;
            const routing = strip.querySelector('.channel-routing');
            const before = getComputedStyle(routing, '::before');
            return {
                scrollTop: fx.scrollTop,
                fxBypassed: fx.classList.contains('fx-bypassed'),
                scrimBg: before.backgroundColor,
                scrimHeight: parseFloat(before.height),
                fxClientHeight: fx.clientHeight,
            };
        }"""
    )
    assert scrim_check["fxBypassed"] and scrim_check["scrollTop"] > 0, scrim_check
    assert abs(scrim_check["scrimHeight"] - scrim_check["fxClientHeight"]) < 1.5, (
        f"bypassed FX scrim must cover full visible fx-list viewport even when scrolled: {scrim_check}"
    )
    # Restore lowerHeight via Home + drag up to ~290px
    mic.locator(".lower-divider").focus()
    page.keyboard.press("Home")
    wait_frames(page)
    mic_div2 = mic.locator(".lower-divider").bounding_box()
    page.mouse.move(*box_center(mic_div2))
    page.mouse.down()
    page.mouse.move(
        mic_div2["x"] + mic_div2["width"] / 2,
        mic_div2["y"] - (290 - 132) * scale,
        steps=8,
    )
    page.mouse.up()
    wait_frames(page)

    # Low-height viewports (Audcore lowest ~320px WebView height, 252px ultra-short, and 320px at 1.25x scale)
    # must keep every track name (.channel-footer) fully visible above #shortcut-help with zero overlap or vertical scroll.
    for test_height, test_scale in ((320, 1.0), (252, 1.0), (320, 1.25)):
        page.evaluate("s => audcore.appearance.setScale(s)", test_scale)
        page.set_viewport_size({"width": 1280, "height": test_height})
        wait_frames(page)
        low_check = page.evaluate(
            """() => {
                const mixer = document.querySelector('#mixer');
                const statusBar = document.querySelector('#shortcut-help').getBoundingClientRect();
                const strip = document.querySelector('.channel-strip');
                const footer = strip.querySelector('.channel-footer').getBoundingClientRect();
                const gainUnit = strip.querySelector('.gain-unit').getBoundingClientRect();
                const mute = strip.querySelector('.mute-button').getBoundingClientRect();
                return {
                    compact: mixer.classList.contains('compact-height'),
                    scrollHeight: mixer.scrollHeight,
                    clientHeight: mixer.clientHeight,
                    footerTop: footer.top,
                    footerBottom: footer.bottom,
                    footerHeight: footer.height,
                    statusTop: statusBar.top,
                    gainUnitBottom: gainUnit.bottom,
                    muteTop: mute.top,
                    hitAtFooterCenter: Boolean(
                        document.elementFromPoint(
                            footer.left + footer.width / 2,
                            footer.top + footer.height / 2,
                        )?.closest('.channel-footer'),
                    ),
                };
            }"""
        )
        assert not low_check["compact"], (
            f"height={test_height} scale={test_scale} should fit without compact-height fallback: {low_check}"
        )
        assert low_check["scrollHeight"] <= low_check["clientHeight"] + 1, (
            f"height={test_height} scale={test_scale} must not overflow mixer vertically: {low_check}"
        )
        assert low_check["footerBottom"] <= low_check["statusTop"] + 0.5, (
            f"status bar must not cover track name at height={test_height} scale={test_scale}: {low_check}"
        )
        assert low_check["hitAtFooterCenter"], (
            f"track name footer must be directly clickable/uncovered at height={test_height} scale={test_scale}: {low_check}"
        )
        assert low_check["gainUnitBottom"] <= low_check["muteTop"] + 0.5, (
            f"dB readout must not overlap mute icon at height={test_height} scale={test_scale}: {low_check}"
        )
    page.evaluate("audcore.appearance.setScale(1)")
    page.set_viewport_size({"width": 1280, "height": 900})
    wait_frames(page)

    # Dynamic gainLimit: true while channel is at +6 dB caps to 0 dB without breaking prior Undo
    mic.locator(".mute-button").click()
    wait_frames(page)
    expect(mic.locator(".mute-button")).to_have_attribute("aria-pressed", "true")
    page.evaluate(
        """() => {
            previewHost.change(0, 'gainDb', 6);
        }"""
    )
    wait_frames(page)
    page.evaluate("previewHost.setChannelControls({ input: true, gainLimit: true })")
    wait_frames(page)
    expect(music.locator(".channel-fader")).to_have_attribute("max", "0")
    expect(music.locator(".gain-value")).to_have_text("0.0")
    # Undo twice (the pre-cap gain edit + mic mute) without suspending Undo/Redo
    undo_btn.click()
    wait_frames(page)
    undo_btn.click()
    wait_frames(page)
    expect(mic.locator(".mute-button")).to_have_attribute("aria-pressed", "false")
    assert "no longer be undone" not in page.locator("body").inner_text().lower()

    limited_ticks = music.locator(".fader-marks .fader-tick").all_inner_texts()
    assert limited_ticks[0] == "0", f"expected top tick '0' with gainLimit, got {limited_ticks}"

    music_send = music.locator(".send-row").first
    music_level = music_send.locator(".send-level")
    music_level.click()
    level_input = music_send.locator(".send-level-input")
    expect(level_input).to_have_attribute("max", "0")
    level_input.fill("2")
    level_input.press("Enter")
    wait_frames(page)
    # Invalid +2.0 under gainLimit keeps input open with validity failure; Escape cancels
    expect(music_send.locator(".send-level-input")).to_have_count(1)
    level_input.press("Escape")
    wait_frames(page)

    # Blurring send-level-input with boundary float "0.05" under gainLimit removes input cleanly (never orphaned)
    music_send.locator(".send-level").click()
    blur_input = music_send.locator(".send-level-input")
    blur_input.fill("0.05")
    page.locator("#toolbar").click(position={"x": 5, "y": 5})
    wait_frames(page)
    expect(music_send.locator(".send-level-input")).to_have_count(0)

    # Dragging send level right clamps at 0.0 dB
    box = music_send.locator(".send-level").bounding_box()
    page.mouse.move(*box_center(box))
    page.mouse.down()
    page.mouse.move(box["x"] + box["width"] / 2 + 120, box["y"] + box["height"] / 2, steps=5)
    page.mouse.up()
    wait_frames(page)
    expect(music_send.locator(".send-level")).to_have_text("0.0 dB")

    page.evaluate("previewHost.setChannelControls({ gainLimit: false })")
    wait_frames(page)
    print("PASS 5: channelControls visibility (FX/sends/divider/input fallback) and gainLimit 0 dB cap")

    # 6. Full-row left-to-right send fill & right-half-only dB hover
    music_send = music.locator(".send-row").first
    music_send.locator(".send-level").click()
    inp = music_send.locator(".send-level-input")
    inp.fill("-30")
    inp.press("Enter")
    wait_frames(page)

    page.locator("#toolbar").hover()
    wait_frames(page)
    row_styles = music_send.evaluate(
        """e => {
            const cs = getComputedStyle(e);
            const before = getComputedStyle(e, '::before');
            const lvl = getComputedStyle(e.querySelector('.send-level'));
            return {
                rowBg: cs.backgroundColor,
                beforeLeft: parseFloat(before.left),
                beforeWidth: parseFloat(before.width),
                rowWidth: parseFloat(cs.width),
                levelOpacity: parseFloat(lvl.opacity),
            };
        }"""
    )
    assert row_styles["rowBg"] in ("rgba(0, 0, 0, 0)", "transparent"), row_styles
    assert abs(row_styles["beforeLeft"]) < 0.5, row_styles
    assert abs(row_styles["beforeWidth"] / row_styles["rowWidth"] - 30 / 66) < 0.03, row_styles
    assert row_styles["levelOpacity"] == 0, row_styles

    sbox = music_send.bounding_box()
    # Left-half hover keeps send-level hidden
    page.mouse.move(sbox["x"] + sbox["width"] * 0.25, sbox["y"] + sbox["height"] / 2)
    wait_frames(page)
    assert float(music_send.locator(".send-level").evaluate("e => getComputedStyle(e).opacity")) == 0
    # Right-half hover reveals send-level and constrains send-name to actual text width
    page.mouse.move(sbox["x"] + sbox["width"] * 0.75, sbox["y"] + sbox["height"] / 2)
    wait_frames(page)
    assert float(music_send.locator(".send-level").evaluate("e => getComputedStyle(e).opacity")) == 1
    name_box_neg = music_send.locator(".send-name").bounding_box()
    text_box_neg = music_send.locator(".send-level-text").bounding_box()
    assert name_box_neg["x"] + name_box_neg["width"] < text_box_neg["x"], (name_box_neg, text_box_neg)
    # Shorter "0.0 dB" text yields a wider .send-name than "-30.0 dB"
    music_send.locator(".send-level").click()
    inp = music_send.locator(".send-level-input")
    inp.fill("0")
    inp.press("Enter")
    wait_frames(page)
    sbox = music_send.bounding_box()
    page.mouse.move(sbox["x"] + sbox["width"] * 0.75, sbox["y"] + sbox["height"] / 2)
    wait_frames(page)
    name_box_zero = music_send.locator(".send-name").bounding_box()
    text_box_zero = music_send.locator(".send-level-text").bounding_box()
    assert name_box_zero["x"] + name_box_zero["width"] < text_box_zero["x"], (name_box_zero, text_box_zero)
    assert name_box_zero["width"] > name_box_neg["width"], (name_box_zero, name_box_neg)
    fx_box = music.locator(".effect-row").first.bounding_box()
    assert abs(fx_box["x"] - sbox["x"]) < 1 and abs(fx_box["width"] - sbox["width"]) < 1
    expect(music_send.locator(".send-level")).to_have_css("background-color", "rgba(0, 0, 0, 0)")
    print("PASS 6: edge-to-edge send fill and transparent right-half level control")

    # 7. 3-layer loudness meters in dark & light themes + clipping tint
    page.evaluate("previewHost.patch({meterOptions:{loudness:true}})")
    wait_frames(page)
    meter_opts = page.evaluate("previewHost.meterOptions")
    assert meter_opts == {"loudness": True}, f"expected loudness: True, got {meter_opts}"

    for theme in ("dark", "light"):
        page.evaluate(f"audcore.appearance.setTheme('{theme}')")
        wait_frames(page)
        page.evaluate(
            """() => {
                previewHost.meters([
                    {
                        id: 0,
                        peak: 0.8,
                        peak_l: 0.8,
                        peak_r: 0.6,
                        rms: 0.25,
                        loudness: -20,
                        stereo_loudness: [-18, -24],
                    }
                ]);
            }"""
        )
        wait_frames(page)
        lanes = music.locator(".meter-lane")
        expect(lanes).to_have_count(2)
        layer_info = lanes.nth(0).evaluate(
            """lane => {
                const cap = lane.querySelector('.meter-peak-cap');
                const rms = lane.querySelector('.meter-rms-fill');
                const loud = lane.querySelector('.meter-loudness-fill');
                return {
                    zCap: Number(getComputedStyle(cap).zIndex),
                    zRms: Number(getComputedStyle(rms).zIndex),
                    zLoud: Number(getComputedStyle(loud).zIndex),
                    loudH: parseFloat(loud.style.height),
                    rmsColor: getComputedStyle(rms).backgroundColor,
                    loudColor: getComputedStyle(loud).backgroundColor,
                    capHidden: cap.hidden,
                };
            }"""
        )
        assert (layer_info["zCap"], layer_info["zRms"], layer_info["zLoud"]) == (1, 2, 3), layer_info
        assert not layer_info["capHidden"], layer_info
        assert layer_info["loudH"] > 50, layer_info
        assert luminance(parse_rgb(layer_info["loudColor"])) < luminance(
            parse_rgb(layer_info["rmsColor"])
        ), f"loudness fill must be darker than RMS fill in {theme}: {layer_info}"

        # Verify stereo loudness L (-18) > R (-24)
        loud_l = float(lanes.nth(0).locator(".meter-loudness-fill").evaluate("e => parseFloat(e.style.height)"))
        loud_r = float(lanes.nth(1).locator(".meter-loudness-fill").evaluate("e => parseFloat(e.style.height)"))
        assert loud_l > loud_r, f"expected L loudness > R loudness, got {loud_l} vs {loud_r}"

    # Clipping turns loudness fill darker danger red instead of painting track color over clip
    page.evaluate("audcore.appearance.setTheme('dark')")
    wait_frames(page)
    page.evaluate(
        """() => {
            previewHost.meters([
                {
                    id: 0,
                    peak: 1.2,
                    peak_l: 1.2,
                    peak_r: 1.2,
                    rms: 1.05,
                    loudness: -6,
                    stereo_loudness: [-6, -6],
                }
            ]);
        }"""
    )
    wait_frames(page)
    clip_loud_rgb = parse_rgb(
        music.locator(".meter-lane").first.locator(".meter-loudness-fill").evaluate(
            "e => getComputedStyle(e).backgroundColor"
        )
    )
    assert clip_loud_rgb[0] > clip_loud_rgb[1] and clip_loud_rgb[0] > clip_loud_rgb[2], (
        f"clipping loudness fill must turn dark red, got {clip_loud_rgb}"
    )
    print("PASS 7: 3-layer peak/RMS/loudness meters across dark/light themes and clipping state")

    page.evaluate("""() => {
        previewHost.patch({meterOptions:{loudness:false}});
        previewHost.patch({meterOptions:{loudness:true}});
    }""")
    expect(music.locator(".meter-lane").first).to_have_attribute("data-loudness", "")
    page.evaluate("previewHost.patch({meterOptions:{loudness:false}})")
    expect(music.locator(".meter-loudness-fill").first).to_be_hidden()
    assert page.evaluate("previewHost.meterOptions.loudness") is False
    page.evaluate("previewHost.meters([{id:0,peak:0.6,peak_l:0.6,peak_r:0.5,rms:0.2}])")
    expect(music.locator(".meter-rms-fill").first).to_have_css("background-color", layer_info["loudColor"])
    assert music.locator(".channel-fader").evaluate(
        "e => +getComputedStyle(e).zIndex > +getComputedStyle(e.parentNode.querySelector('.meter-rail')).zIndex"
    )
    # Selection follows primary interaction even when the strip control handles the event.
    music.locator(".send-level").first.click()
    expect(page.locator(".selected-track")).to_have_count(1)
    expect(music).to_have_class(re.compile(r"selected-track"))
    assert music.evaluate("e => getComputedStyle(e,'::after').content") in ("none", "normal")
    expect(music.locator(".channel-footer")).to_have_css("outline-style", "solid")
    music.locator(".send-level-input").press("Escape")
    mic.locator(".channel-shortcut").focus()
    mic.locator(".channel-shortcut").click()
    expect(mic).to_have_class(re.compile(r"selected-track"))
    page.locator("[data-add-spacer]").click()
    page.get_by_role("button", name="Spacer width 1/4").click()
    expect(page.locator(".selected-track + .mixer-spacer")).to_have_count(1)
    page.keyboard.press("Control+z")
    expect(page.locator(".mixer-spacer")).to_have_count(0)
    page.locator("#panel button:visible").first.focus()
    expect(page.locator(".selected-track")).to_have_count(0)
    # Deselecting places a spacer at the end of the left group.
    page.locator("[data-add-spacer]").click()
    page.get_by_role("button", name="Spacer width 1/4").click()
    expect(page.locator('.mixer-spacer:not(.align-right) + .align-right')).to_have_count(1)
    page.keyboard.press("Control+z")
    expect(page.locator(".mixer-spacer")).to_have_count(0)
    right_track = page.locator(".channel-strip.align-right").first
    right_track.locator(".gain-value").dispatch_event("pointerdown", {"button":0})
    expect(right_track).to_have_class(re.compile(r"selected-track"))
    page.locator("[data-add-spacer]").click()
    page.get_by_role("button", name="Spacer width 1/4").click()
    expect(page.locator(".mixer-spacer.align-right + .selected-track")).to_have_count(1)
    page.locator("#mixer").dispatch_event("pointerdown", {"button":0})
    expect(page.locator(".selected-track")).to_have_count(0)
    assert not errors, f"Unexpected browser errors: {errors}"
    print("ALL VERIFY-MIXER-CONTROLS CHECKS PASSED")
    browser.close()
