"""Browser checks for mixer edge slots, bypass painting and surface undo/redo."""
import re
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel="msedge", headless=True)
    page = browser.new_page(viewport={"width": 1280, "height": 1000})
    page.set_default_timeout(3500)
    page.goto("http://127.0.0.1:54700/", wait_until="networkidle")
    strip = (
        page.locator(".channel-strip")
        .filter(has=page.locator(".effect-row"))
        .filter(has=page.locator(".send-row"))
        .first
    )
    expect(strip.locator('.effect-row').first.get_by_role('button', name='Insert effect here')).to_have_count(1, timeout=1500)
    expect(strip.locator(".send-row .slot-insert.below.edge").last).to_have_count(1)
    level = strip.locator(".send-level").first
    level.click()
    strip.locator(".send-level-input").fill("-11")
    page.locator("#toolbar").click(position={"x": 2, "y": 2})
    expect(level).to_have_text("-11.0 dB")
    level.click()
    strip.locator(".send-level-input").fill("-12")
    # The next level control prevents the pointer's default focus change.
    other_level = page.locator(".channel-strip .send-level").nth(1)
    other_level.click()
    expect(level).to_have_text("-12.0 dB")
    expect(page.locator(".send-level-input")).to_be_focused()
    page.evaluate("""async () => {
        const channelLabels = {...previewHost.getState().channelLabels, 0:"Updated while editing"};
        previewHost.patch({channelLabels});
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    }""")
    page.locator(".send-level-input").press("Escape")
    expect(page.locator(".channel-footer").first).to_contain_text("Updated while editing")
    writes = page.evaluate("previewHost.calls.filter(c => c.method === 'channel.setSendLevel').length")
    assert writes == 2, writes
    page.reload(wait_until="networkidle")
    channel = strip.locator(".effect-row").first.get_attribute("data-channel")
    page.evaluate("""channel => {
        const raw = previewHost.getState();
        const c = raw.channels.find(c => c.chain_uuid === channel);
        const fx = c.rack.find(e => !e.offline);
        c.fxBypass = c.fx_bypass = false;
        fx.bypass = false;
        c.sends[0].enabled = true;
        raw.audio.sampleRate = 48000;
        raw.effectInfo[fx.instance] = { ...raw.effectInfo[fx.instance], latencySamples: 480 };
        previewHost.patch({ channels: raw.channels, audio: raw.audio, effectInfo: raw.effectInfo });
    }""", channel)
    delay = strip.locator(".fx-delay")
    expect(delay).to_be_visible()
    expect(delay.locator("svg")).to_have_count(0)
    page.evaluate("""channel => {
        const raw = previewHost.getState();
        raw.channels.find(c => c.chain_uuid === channel).ignore_latency = true;
        previewHost.openDocument([], raw.document?.name, raw.channels);
    }""", channel)
    expect(delay.locator("svg")).to_be_visible()
    expect(delay).to_have_accessible_name("FX delay: 10ms (compensation ignored)")

    first = strip.locator(".effect-dot:not(.send-enable):not([disabled])").first
    send = strip.locator(".send-enable").first

    def center(locator):
        box = locator.bounding_box()
        return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2

    start, end = center(first), center(send)
    expect(first).to_have_attribute("aria-pressed", "false")
    expect(send).to_have_attribute("aria-pressed", "true")
    page.mouse.move(*start)
    page.mouse.down()
    page.mouse.move(*end, steps=20)
    page.mouse.move(*start, steps=20)
    page.mouse.up()
    expect(first).to_have_attribute("aria-pressed", "true")
    expect(send).to_have_attribute("aria-pressed", "false")
    page.wait_for_function('previewHost.calls.some(c => c.method === "history.endEdit")')
    assert page.evaluate('previewHost.calls.filter(c => c.method === "history.beginEdit").length') == 1
    assert page.evaluate('previewHost.calls.filter(c => c.method === "channel.setSendEnabled").length') == 1
    # Alt on the bypass dot toggles offline. Alt on the main slot deletes it.
    first_row = strip.locator(".effect-row").first
    expect(first_row).not_to_have_class(re.compile(r"\boffline\b"))
    first.click(modifiers=["Alt"])
    expect(first_row).to_have_class(re.compile(r"\boffline\b"))
    expect(first).to_have_attribute("aria-pressed", "true")
    # Plain click on an offline FX dot must not toggle bypass.
    first.click()
    expect(first).to_have_attribute("aria-pressed", "true")
    expect(first_row).to_have_class(re.compile(r"\boffline\b"))
    first_row.locator(".effect-stop").click(modifiers=["Alt"])
    expect(first_row).not_to_have_class(re.compile(r"\boffline\b"))
    expect(first).to_have_attribute("aria-pressed", "true")
    # Undo both offline toggles, then verify original bypass paint undo/redo.
    page.keyboard.press("Control+z")
    expect(first_row).to_have_class(re.compile(r"\boffline\b"))
    page.keyboard.press("Control+z")
    expect(first_row).not_to_have_class(re.compile(r"\boffline\b"))
    page.keyboard.press("Control+z")
    expect(first).to_have_attribute("aria-pressed", "false")
    expect(send).to_have_attribute("aria-pressed", "true")
    page.get_by_role("button", name="Redo", exact=True).click()
    expect(first).to_have_attribute("aria-pressed", "true")
    expect(send).to_have_attribute("aria-pressed", "false")
    page.keyboard.press("Control+z")
    expect(first).to_have_attribute("aria-pressed", "false")
    start, end = center(first), center(send)
    first.evaluate("e => e.addEventListener('pointerdown', ev => { e.dataset.testPointer = ev.pointerId; }, {once: true})")
    page.mouse.move(*start)
    page.mouse.down()
    page.mouse.move(*end, steps=10)
    first.evaluate("e => e.releasePointerCapture(Number(e.dataset.testPointer))")
    page.mouse.up()
    expect(first).to_have_attribute("aria-pressed", "false")
    expect(send).to_have_attribute("aria-pressed", "true")
    first.press("Space")
    expect(first).to_have_attribute("aria-pressed", "true")
    expect(send).to_have_attribute("aria-pressed", "true")
    # Ctrl restricts a bypass gesture to its starting FX.
    start, end = center(first), center(send)
    page.keyboard.down("Control")
    try:
        page.mouse.move(*start)
        page.mouse.down()
        page.mouse.move(*end, steps=12)
        page.mouse.up()
    finally:
        page.keyboard.up("Control")
    expect(first).to_have_attribute("aria-pressed", "false")
    expect(send).to_have_attribute("aria-pressed", "true")

    page.evaluate("""() => {
        audcore.effect.openBrowser = async (id) => {
            const raw = previewHost.getState(), c = raw.channels.find(c => c.id === id);
            const added = { ...c.rack[0], effect_uuid: crypto.randomUUID(), instance: 888, alias: 'Inserted at front' };
            c.rack.push(added);
            previewHost.patch({ channels: raw.channels });
        };
        audcore.menu.openAddSend = async (id) => {
            const raw = previewHost.getState(), c = raw.channels.find(c => c.id === id);
            c.sends.unshift({ id: 'edge-added-send', dest: { kind: 'chain', id: 8 }, enabled: true, level_db: 0, tap: 2 });
            previewHost.patch({ channels: raw.channels });
        };
    }""")
    picker = strip.locator(".effect-row").first.get_by_role("button", name="Insert effect here")
    picker.click()
    expect(strip.locator(".effect-name").first).to_have_text("Inserted at front")
    fx_first = f'previewHost.getState().channels.find(c => c.chain_uuid === "{channel}").rack[0].instance === 888'
    assert page.evaluate(fx_first)
    page.keyboard.press("Control+z")
    expect(strip.get_by_text("Inserted at front", exact=True)).to_have_count(0)
    page.keyboard.press("Control+y")
    expect(strip.locator(".effect-name").first).to_have_text("Inserted at front")
    strip.locator(".send-row .slot-insert.below.edge").last.click()
    send_last = f'previewHost.getState().channels.find(c => c.chain_uuid === "{channel}").sends.at(-1).id === "edge-added-send"'
    page.wait_for_function(send_last)
    expect(strip.locator(".send-name").last).to_have_text(
        page.evaluate("previewHost.getState().channelLabels[8]"))
    page.keyboard.press("Control+z")
    page.wait_for_function(f'!({send_last})')
    page.keyboard.press("Control+y")
    page.wait_for_function(send_last)

    # Wait for the surface to repaint after the native redo is observed.
    page.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")
    last = strip.locator(".effect-row:has(.effect-name)").last
    old_slot = int(last.get_attribute("data-slot"))
    placeholder = strip.locator(f'.fx-empty[data-slot="{old_slot + 1}"]')
    expect(placeholder).to_be_visible()
    n_moves = page.evaluate('previewHost.calls.filter(c => c.method === "effect.move").length')
    # A host history notification can rebuild the strip while querying boxes.
    # Measure both points from the same rendered strip in a single frame.
    start, end = page.evaluate("""([channel, slot]) => {
        const node = document.querySelector(`.channel-strip[data-channel="${channel}"]`);
        return [
            node.querySelector(`.effect-row[data-slot="${slot - 1}"] .effect-name`),
            node.querySelector(`.fx-empty[data-slot="${slot}"]`),
        ].map(element => {
            const {x, y, width, height} = element.getBoundingClientRect();
            return [x + width / 2, y + height / 2];
        });
    }""", [channel, old_slot + 1])
    page.mouse.move(*start)
    page.mouse.down()
    page.mouse.move(*end, steps=10)
    page.mouse.up()
    expect(last).to_have_attribute("data-slot", str(old_slot + 1))
    page.keyboard.press("Control+z")
    expect(last).to_have_attribute("data-slot", str(old_slot))
    page.keyboard.press("Control+Shift+z")
    expect(last).to_have_attribute("data-slot", str(old_slot + 1))
    assert n_moves == page.evaluate('previewHost.calls.filter(c => c.method === "effect.move").length')

    page.get_by_role("button", name="Add button", exact=True).click()
    page.get_by_label("Button text", exact=True).fill("Renamed scenario")
    page.get_by_role("button", name="Done", exact=True).click()
    expect(page.get_by_text("Renamed scenario", exact=True)).to_be_visible()
    page.get_by_role("button", name="Undo", exact=True).click()
    expect(page.get_by_text("Renamed scenario", exact=True)).to_have_count(0)
    page.keyboard.press("Control+Shift+z")
    expect(page.get_by_text("Renamed scenario", exact=True)).to_be_visible()
    expect(page.locator("#status")).to_be_hidden()
    instance = first_row.get_attribute("data-effect-uuid")
    original = page.locator(f'.effect-row[data-effect-uuid="{instance}"]')
    original.locator(".effect-name").click(modifiers=["Alt"])
    expect(original).to_have_count(0)
    print("PASS: edge insertion, ignored-delay marker, grouped bypass, gap and button undo/redo")
    browser.close()
