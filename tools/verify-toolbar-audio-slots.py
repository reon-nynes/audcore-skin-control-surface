"""Toolbar appearance controls, audio footer, and mixer slot boundaries."""
import json
import traceback
from playwright.sync_api import expect, sync_playwright


failures = []


def run(browser, name, check):
    page = browser.new_page(viewport={"width": 1100, "height": 750})
    page.set_default_timeout(3000)
    page.goto("http://127.0.0.1:54700/", wait_until="networkidle")
    frame(page)
    try:
        check(page)
        print(f"PASS {name}")
    except Exception as error:
        detail = traceback.format_exc()
        failures.append(f"{name}: {error}\n{detail}")
        print(f"FAIL {name}: {error}\n{detail}")
    finally:
        page.close()


def frame(page):
    page.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")


def project_fixture(page):
    return page.evaluate(
        """async () => {
          const { normalizeState } = await import('./host/adapter.mjs');
          const { createProject, createButton } = await import('./project/model.mjs');
          const { reconcileMixer } = await import('./mixer/model.mjs');
          const state = normalizeState(previewHost.getState(), 1, 1);
          const project = reconcileMixer(createProject(state), state);
          project.panel.columns = 2;
          project.panel.dockWidth = 480;
          project.buttons = Array.from({ length: 3 }, (_, i) => ({ ...createButton(), text: `Key ${i}` }));
          return project;
        }"""
    )


def channels(page):
    return page.evaluate(
        """async () => {
          const { normalizeState } = await import('./host/adapter.mjs');
          return [...normalizeState(previewHost.getState(), 1, 1).channels.values()].map(c => ({
            id: c.id,
            sends: c.sends.map(s => s.discriminator),
            fxBypass: c.fxBypass,
            effects: c.effects.map(e => ({ instance: e.identity.instance, bypass: e.bypass, offline: e.offline })),
          }));
        }"""
    )


def load_project(page, project, name):
    page.locator("#toolbar input[type=file]").set_input_files(
        {
            "name": name,
            "mimeType": "application/json",
            "buffer": json.dumps(project).encode(),
        }
    )
    frame(page)


def appearance_controls(page):
    project = project_fixture(page)
    load_project(page, project, "appearance.audctl")
    page.evaluate(
        """() => previewHost.patch({
          audio: { ...previewHost.getState().audio, sampleRate: 48000, latencyMs: 12.5, bufferFrames: 128, running: true }
        })"""
    )
    frame(page)
    page.screenshot(path=".runtime/toolbar-controls-normal.png")
    right = page.locator(".toolbar-right")
    names = right.locator("button").evaluate_all(
        "buttons => buttons.map(button => button.getAttribute('aria-label'))"
    )
    assert names == [
        "Switch to light mode",
        "Zoom in",
        "Zoom out",
        "Audcore settings",
        "Hide audcore",
    ], names

    current = page.evaluate("previewHost.getState().appearance.theme")
    target = "dark" if current == "light" else "light"
    assert page.evaluate("typeof audcore.appearance.setTheme") == "function", (
        "the simulated host should expose the native theme setter"
    )
    page.evaluate(
        """() => {
          window.__originalSetTheme = audcore.appearance.setTheme;
          window.__themeRequests = [];
          audcore.appearance.setTheme = async theme => window.__themeRequests.push(theme);
        }"""
    )
    page.get_by_role("button", name=f"Switch to {target} mode", exact=True).click()
    page.wait_for_function("window.__themeRequests.length === 1")
    assert page.evaluate("window.__themeRequests") == [target]
    assert page.locator(".toolbar-right button").first.get_attribute("aria-label") == (
        f"Switch to {target} mode"
    ), "theme icon must wait for host confirmation"
    page.evaluate(
        "(theme) => previewHost.patch({ appearance: { ...previewHost.getState().appearance, theme } })",
        target,
    )
    frame(page)
    confirmed = "dark" if target == "light" else "light"
    theme = page.get_by_role("button", name=f"Switch to {confirmed} mode", exact=True)
    assert theme.locator("svg path").first.get_attribute("stroke-width") == "2"
    page.evaluate("(theme) => window.__originalSetTheme(theme)", target)
    frame(page)
    assert page.evaluate("previewHost.getState().appearance.theme") == target, (
        "the preview bridge setter should confirm its requested theme"
    )

    page.evaluate(
        """() => {
          window.__scaleRequests = [];
          const original = audcore.appearance.setScale.bind(audcore.appearance);
          audcore.appearance.setScale = async scale => {
            window.__scaleRequests.push(scale);
            return original(scale);
          };
        }"""
    )
    page.evaluate("async () => { await audcore.appearance.setScale(1); window.__scaleRequests = []; }")
    frame(page)
    page.get_by_role("button", name="Zoom in", exact=True).click()
    page.wait_for_function("window.__scaleRequests.length === 1")
    assert page.evaluate("window.__scaleRequests") == [1.25]
    page.get_by_role("button", name="Zoom out", exact=True).click()
    page.wait_for_function("window.__scaleRequests.length === 2")
    assert page.evaluate("window.__scaleRequests") == [1.25, 1]
    page.evaluate("async () => { await audcore.appearance.setScale(.5); window.__scaleRequests = []; }")
    frame(page)
    page.get_by_role("button", name="Zoom out", exact=True).click()
    page.wait_for_function("window.__scaleRequests.length === 1")
    assert page.evaluate("window.__scaleRequests") == [0.75], "minimum scale must clamp and call host"
    page.evaluate("async () => { await audcore.appearance.setScale(2.5); window.__scaleRequests = []; }")
    frame(page)
    page.get_by_role("button", name="Zoom in", exact=True).click()
    page.wait_for_function("window.__scaleRequests.length === 1")
    assert page.evaluate("window.__scaleRequests") == [2], "maximum scale must clamp and call host"

    page.set_viewport_size({"width": 320, "height": 240})
    frame(page)
    for label in ("Switch to dark mode", "Zoom in", "Zoom out", "Audcore settings", "Hide audcore"):
        button = page.get_by_role("button", name=label, exact=True)
        bounds = button.bounding_box()
        assert bounds and 0 <= bounds["x"] and bounds["x"] + bounds["width"] <= 320, label
    page.screenshot(path=".runtime/toolbar-controls-narrow.png")


def audio_readout(page):
    project = project_fixture(page)
    load_project(page, project, "audio-readout.audctl")
    page.evaluate(
        """() => previewHost.patch({
          audio: { ...previewHost.getState().audio, sampleRate: 48000, latencyMs: 12.5, bufferFrames: 128, running: true }
        })"""
    )
    frame(page)
    readout = page.locator("#shortcut-help .sample-rate")
    expect(readout).to_have_count(1)
    assert page.locator("#toolbar .sample-rate").count() == 0
    assert readout.evaluate("e => [...e.children].map(child => child.className)") == [
        "audio-rate",
        "audio-latency",
        "audio-buffer",
    ]
    assert readout.evaluate("e => [...e.children].map(child => child.textContent)") == [
        "48kHz",
        "12.5ms",
        "128f",
    ]
    footer = page.locator("#shortcut-help").bounding_box()
    bounds = readout.bounding_box()
    assert bounds["x"] + bounds["width"] > footer["x"] + footer["width"] - 12
    page.locator(".channel-strip .effect-name").first.hover()
    frame(page)
    expect(page.locator("#shortcut-help .sample-rate")).to_have_count(1)


def zero_send_channel(page):
    channel = next(channel for channel in channels(page) if channel["sends"])
    page.evaluate(
        """chain => {
          const state = previewHost.getState();
          const raw = state.channels.find(channel => channel.chain_uuid === chain);
          raw.sends = [];
          previewHost.patch({ channels: state.channels });
        }""",
        channel["id"],
    )
    frame(page)
    project = project_fixture(page)
    project["channels"][channel["id"]]["sendSlots"] = []
    load_project(page, project, "zero-sends.audctl")
    strip = page.locator(f'.channel-strip[data-channel="{channel["id"]}"]')
    assert strip.locator(".send-row").count() == 0
    assert strip.locator(".send-virtual > .send-empty").count() >= 1
    assert strip.locator(".send-content > .send-empty").count() == 0


def populated_send_channel(page):
    project = project_fixture(page)
    channel = next(channel for channel in channels(page) if len(channel["sends"]) == 1)
    project["channels"][channel["id"]]["sendSlots"] = [channel["sends"][0]]
    load_project(page, project, "populated-sends.audctl")
    strip = page.locator(f'.channel-strip[data-channel="{channel["id"]}"]')
    assert strip.locator(".send-row").count() == 1
    assert strip.locator(".send-content > .send-empty").count() == 0
    send_list = strip.locator(".send-list")
    send_row = strip.locator(".send-row").last.bounding_box()
    list_bounds = send_list.bounding_box()
    assert send_row and list_bounds
    assert abs(send_row["y"] + send_row["height"] - list_bounds["y"] - list_bounds["height"]) < 2, (
        "the send stack should be anchored to the bottom of its pane"
    )
    insert = strip.locator(".send-row .slot-insert.below")
    assert insert.count() == 1, "the last send needs a bottom-edge insertion control"
    assert insert.evaluate("e => getComputedStyle(e).height") == "8px"


def send_scrollbar_threshold(page):
    channel = next(channel for channel in channels(page) if len(channel["sends"]) == 1)
    send_list = page.locator(f'.channel-strip[data-channel="{channel["id"]}"] .send-list')
    for height, overflow in [(96, 0), (48, 0), (47, 1)]:
        send_list.evaluate("(e, h) => e.style.height = `${h}px`", height)
        assert send_list.evaluate("e => e.scrollHeight - e.clientHeight") == overflow, height


def fx_scrollbar_threshold(page):
    channel = next(
        channel for channel in channels(page)
        if not channel["fxBypass"] and len(channel["effects"]) == 1
        and not channel["effects"][0]["bypass"] and not channel["effects"][0]["offline"]
    )
    project = project_fixture(page)
    layout = project["channels"][channel["id"]]
    layout["fxSlots"] = [None, *layout["fxSlots"], None, None, None, None]
    load_project(page, project, "sparse-fx.audctl")
    page.evaluate(
        """instance => {
          const state = previewHost.getState();
          previewHost.patch({
            audio: { ...state.audio, sampleRate: 48000, running: true },
            effectInfo: { ...state.effectInfo, [instance]: { latencySamples: 240 } }
          });
        }""",
        channel["effects"][0]["instance"],
    )
    fx_list = page.locator(f'.channel-strip[data-channel="{channel["id"]}"] .fx-list')
    expect(fx_list.locator(".fx-delay")).to_be_visible()
    # Interior gaps occupy room. Only one compact trailing row affects scrolling.
    for height, overflow in [(118, 0), (88, 0), (87, 1)]:
        fx_list.evaluate("(e, h) => e.style.height = `${h}px`", height)
        assert fx_list.evaluate("e => e.scrollHeight - e.clientHeight") == overflow, height
    assert fx_list.locator(".fx-content .fx-empty").evaluate_all(
        "nodes => nodes.map(node => Number(node.dataset.slot))"
    ) == [0, 2]
    fx_list.evaluate("e => e.style.height = '118px'")
    slot = fx_list.locator('.fx-empty[data-slot="2"]')
    slot.hover()
    expect(fx_list.locator(".fx-delay")).to_be_hidden()
    expect(slot.locator(".add-effect svg")).to_have_css("opacity", "1")
    assert fx_list.evaluate("e => e.scrollHeight - e.clientHeight") == 0
    page.mouse.move(5, 5)
    expect(slot.locator(".fx-delay")).to_be_visible()
    add = slot.get_by_role("button", name="Add effect")
    add.focus()
    expect(slot.locator(".fx-delay")).to_be_hidden()
    expect(add.locator("svg")).to_have_css("opacity", "1")
    add.press("Enter")
    page.wait_for_function('previewHost.calls.some(c => c.method === "effect.openBrowser")')


def centered_first_fx_insert(page):
    insert = page.locator(".effect-row .slot-insert.above.edge").first
    insert.hover()
    svg = insert.locator("svg").bounding_box()
    row = insert.locator("..").bounding_box()
    hit = insert.bounding_box()
    assert abs(svg["x"] + svg["width"] / 2 - row["x"] - row["width"] / 2) < 1
    assert abs(svg["y"] + svg["height"] / 2 - hit["y"] - hit["height"] / 2) < 0.5
    assert svg["y"] >= row["y"] - 0.5, "the FX plus should fit on the first row's top edge"
    insert.click()
    page.wait_for_function('previewHost.calls.some(c => c.method === "effect.openBrowser")')


def close_control_surface_panel(page):
    project = project_fixture(page)
    project["panel"]["mode"] = "fullscreen"
    load_project(page, project, "close-panel.audctl")
    panel = page.locator("#panel")
    settings = panel.get_by_role("button", name="Layout settings", exact=True)
    close = panel.get_by_role("button", name="Close control surface panel", exact=True)
    assert close.count() == 1, "the panel header needs a close button"
    assert close.bounding_box()["x"] > settings.bounding_box()["x"]
    close.click()
    expect(panel).to_be_hidden()
    expect(page.locator("#mixer")).to_be_visible()
    assert not page.evaluate('previewHost.calls.some(c => c.method === "window.close")')
    page.get_by_role("button", name="Control surface", exact=True).click()
    expect(panel.get_by_role("button", name="Fill window")).to_have_attribute("aria-pressed", "true")
    expect(panel.get_by_role("button", name="Key 0")).to_be_visible()


def leading_send_slot_survives_overflow(page):
    project = project_fixture(page)
    channel = next(channel for channel in channels(page) if len(channel["sends"]) == 1)
    project["channels"][channel["id"]]["sendSlots"] = [channel["sends"][0]]
    load_project(page, project, "overflowing-sends.audctl")
    strip = page.locator(f'.channel-strip[data-channel="{channel["id"]}"]')
    send_list = strip.locator(".send-list")
    send_list.evaluate("e => { e.style.maxHeight = '24px'; e.style.flex = 'none'; }")
    send_list.locator(".send-content").evaluate("e => { e.style.height = '120px'; }")
    frame(page)
    slots = send_list.locator(".send-virtual > .send-empty")
    assert slots.count() >= 1
    slot = slots.last
    bounds = slot.bounding_box()
    list_bounds = send_list.bounding_box()
    assert bounds and bounds["height"] > 0
    assert list_bounds
    assert bounds["y"] >= list_bounds["y"] - 1
    assert bounds["y"] + bounds["height"] <= list_bounds["y"] + list_bounds["height"] + 1
    assert send_list.evaluate("e => e.scrollHeight > e.clientHeight")


def saved_send_gaps(page):
    project = project_fixture(page)
    channel = next(channel for channel in channels(page) if len(channel["sends"]) >= 2)
    project["channels"][channel["id"]]["sendSlots"] = [
        channel["sends"][0],
        None,
        channel["sends"][1],
        None,
    ]
    load_project(page, project, "saved-send-gaps.audctl")
    strip = page.locator(f'.channel-strip[data-channel="{channel["id"]}"]')
    empties = strip.locator(".send-content > .send-empty")
    assert empties.count() == 2, "interior and trailing saved send gaps must remain"


def delay_hover(page):
    project = project_fixture(page)
    channel = next(
        channel
        for channel in channels(page)
        if not channel["fxBypass"]
        and any(not effect["bypass"] and not effect["offline"] for effect in channel["effects"])
    )
    effect = next(effect for effect in channel["effects"] if not effect["bypass"] and not effect["offline"])
    slots = [slot for slot in project["channels"][channel["id"]]["fxSlots"] if slot is not None]
    project["channels"][channel["id"]]["fxSlots"] = slots + [None, None]
    load_project(page, project, "delay-hover.audctl")
    page.evaluate(
        """({channel, instance}) => {
          const state = previewHost.getState();
          state.channels.find(c => c.chain_uuid === channel).ignore_latency = true;
          previewHost.patch({
            channels: state.channels,
            audio: { ...state.audio, sampleRate: 48000, running: true },
            effectInfo: {
              ...state.effectInfo,
              [instance]: { ...(state.effectInfo?.[instance] || {}), latencySamples: 240 }
            }
          });
        }""",
        {"channel": channel["id"], "instance": effect["instance"]},
    )
    frame(page)
    strip = page.locator(f'.channel-strip[data-channel="{channel["id"]}"]')
    delay = strip.locator(".fx-delay")
    expect(delay).to_have_count(1)
    bolt = delay.locator("svg")
    expect(bolt).to_have_css("width", "14px")
    assert bolt.locator("path").evaluate("e => getComputedStyle(e).fill === getComputedStyle(e).color")
    assert delay.evaluate("e => e.firstChild === e.querySelector('svg')")
    original = delay.evaluate('node => Number(node.closest(".fx-empty").dataset.slot)')
    assert original == len(slots)
    page.wait_for_function("async () => Boolean(await audcore.document.storage.get('surface.v1'))")
    saved_slots = page.evaluate(
        "async channel => (await audcore.document.storage.get('surface.v1')).project.channels[channel].fxSlots",
        channel["id"],
    )
    source = strip.locator(f'.fx-empty[data-slot="{original}"]')
    before = strip.locator(".effect-row, .fx-empty").evaluate_all(
        "nodes => nodes.map(node => node.dataset.slot)"
    )
    source.hover()
    expect(delay).to_be_hidden()
    expect(source.locator(".fx-delay")).to_have_count(1)
    page.mouse.move(5, 5)
    frame(page)
    expect(source.locator(".fx-delay")).to_be_visible()
    page.evaluate("previewHost.snapshot()")
    frame(page)
    assert delay.evaluate('node => Number(node.closest(".fx-empty").dataset.slot)') == original
    assert strip.locator(".effect-row, .fx-empty").evaluate_all(
        "nodes => nodes.map(node => node.dataset.slot)"
    ) == before, "delay hover must not mutate saved FX slots"
    assert page.evaluate(
        "async channel => (await audcore.document.storage.get('surface.v1')).project.channels[channel].fxSlots",
        channel["id"],
    ) == saved_slots


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel="msedge", headless=True)
    run(browser, "host-confirmed theme and bounded zoom controls", appearance_controls)
    run(browser, "bottom-right audio readout order and persistence", audio_readout)
    run(browser, "zero-send insertion slot without a trailing placeholder", zero_send_channel)
    run(browser, "populated-send leading slot without a trailing placeholder", populated_send_channel)
    run(browser, "send scrollbars only below the send stack plus one empty slot", send_scrollbar_threshold)
    run(browser, "FX scrollbars only below the FX stack plus one empty slot", fx_scrollbar_threshold)
    run(browser, "centered plus at the top edge of the first FX", centered_first_fx_insert)
    run(browser, "panel close beside Layout settings and reopen from toolbar", close_control_surface_panel)
    run(browser, "one leading send slot remains visible under overflow", leading_send_slot_survives_overflow)
    run(browser, "explicit interior and trailing send gaps", saved_send_gaps)
    run(browser, "FX delay shares the insert row and preserves saved gaps", delay_hover)
    browser.close()

assert not failures, "\n".join(failures)
print("PASS: toolbar audio and mixer slot behavior")
