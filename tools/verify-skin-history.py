"""Browser checks for native and skin history, including suspension."""

import re

from playwright.sync_api import expect, sync_playwright


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel="msedge", headless=True)
    page = browser.new_page(viewport={"width": 1100, "height": 750})
    page.goto("http://127.0.0.1:54700/", wait_until="networkidle")
    undo = page.get_by_role("button", name="Undo", exact=True)
    redo = page.get_by_role("button", name="Redo", exact=True)
    warning = page.locator(".history-warning")
    rate = page.locator(".sample-rate")
    expect(undo).to_be_disabled()
    page.get_by_role("button", name="Add button", exact=True).click()
    expect(undo).to_be_enabled()
    page.evaluate("""() => {
      const {channels} = previewHost.getState();
      channels[0].gainDb -= 1;
      previewHost.patch({channels});
    }""")
    expect(warning).to_have_text("Skin edits can no longer be undone. Restart the skin.")
    expect(undo).to_be_disabled()
    expect(redo).to_be_disabled()
    page.keyboard.press("Control+z")
    page.keyboard.press("Control+y")
    page.keyboard.press("Control+Shift+z")
    assert page.evaluate("""() => !document.body.dispatchEvent(new KeyboardEvent(
      'keydown', {key:'z', ctrlKey:true, repeat:true, bubbles:true, cancelable:true}))""")
    assert not page.evaluate("previewHost.calls.some(({method})=>/^history\\.(undo|redo)$/.test(method))")
    field = page.get_by_label("Button text", exact=True)
    assert field.evaluate("""node => node.dispatchEvent(new KeyboardEvent('keydown',
      {key:'z', ctrlKey:true, bubbles:true, cancelable:true}))""")
    field.fill("Still editable")
    field.press("Tab")
    page.get_by_role("button", name="Save project", exact=True).click()
    page.wait_for_function("previewHost.calls.some(({method})=>method==='document.save')")
    page.get_by_role("button", name="Open project", exact=True).click()
    expect(warning).to_be_visible()
    page.evaluate("previewHost.snapshot()")
    expect(warning).to_be_visible()
    saved_warning = warning.element_handle()
    for language in ["en", "zh-CN", "ja"]:
        page.evaluate("language=>audcore.i18n.setLanguage(language)", language)
        for width in [1100, 320]:
            page.set_viewport_size({"width": width, "height": 600})
            for name in ["rate", "latency", "buffer"]:
                expect(rate.locator(f".audio-{name}")).to_be_visible()
            assert saved_warning.evaluate("node=>node===document.querySelector('.history-warning')")
            assert warning.evaluate("node=>node.nextElementSibling.matches('.sample-rate')")
            warning_box, rate_box = warning.bounding_box(), rate.bounding_box()
            assert warning_box["x"] + warning_box["width"] <= rate_box["x"]
            assert rate_box["x"] + rate_box["width"] <= width
    page.evaluate("previewHost.openDocument([], previewHost.getState().document?.name)")
    expect(warning).to_be_hidden()

    page.set_viewport_size({"width": 1100, "height": 750})
    latency_channel = page.evaluate("""() => {
      const raw = previewHost.getState();
      const channel = raw.channels.find(c => !c.fxBypass && c.rack.length === 1);
      previewHost.patch({
        audio: {...raw.audio, sampleRate: 48000, running: true},
        effectInfo: {...raw.effectInfo, [channel.rack[0].instance]: {latencySamples: 240}},
      });
      return channel.chain_uuid;
    }""")
    rack = page.locator(f'.channel-strip[data-channel="{latency_channel}"] .fx-list')
    expect(rack.locator(".fx-delay")).to_be_visible()
    rack.evaluate("e => e.style.height = '64px'")
    add = rack.locator('.fx-empty[data-slot="1"] .add-effect')
    add.click()
    page.wait_for_function('previewHost.calls.filter(c=>c.method==="effect.openBrowser").length===1')
    rack.evaluate("e => e.style.height = '96px'")
    page.evaluate("""() => {
      audcore.effect.openBrowser = async id => {
        const channel = previewHost.getState().channels.find(c => c.id === id);
        await audcore.effect.copyTo(id, channel.rack[0].instance, id, channel.rack.length);
      };
    }""")

    def fx_ids():
        return page.evaluate(
            "id => previewHost.getState().channels.find(c => c.chain_uuid === id).rack.map(e => e.effect_uuid)",
            latency_channel,
        )

    initial_order = fx_ids()
    rack.locator('.slot-insert.above.edge').click()
    expect(rack.locator('.effect-row')).to_have_count(2)
    page.wait_for_function('previewHost.calls.some(c => c.method === "effect.move")')
    inserted_order = fx_ids()
    assert inserted_order[1:] == initial_order
    page.keyboard.press('Control+z')
    expect(rack.locator('.effect-row')).to_have_count(1)
    assert fx_ids() == initial_order
    page.keyboard.press('Control+y')
    expect(rack.locator('.effect-row')).to_have_count(2)
    assert fx_ids() == inserted_order
    assert page.evaluate(r"previewHost.calls.filter(c => /^history\.(undo|redo)$/.test(c.method)).map(c => c.method)") == [
        'history.undo', 'history.undo', 'history.redo', 'history.redo'
    ]
    expect(warning).to_be_hidden()

    page.evaluate("async () => { await audcore.i18n.setLanguage('en'); previewHost.openDocument([]); }")
    expect(undo).to_be_disabled()
    effect = page.locator(".fx-list .effect-row:not(.offline)").first
    channel, slot = effect.evaluate("e => [e.dataset.channel, e.dataset.slot]")
    effect = page.locator(f'.effect-row[data-channel="{channel}"][data-slot="{slot}"]')
    dot = effect.locator(".effect-dot")
    initial_bypass = dot.get_attribute("aria-pressed")

    def select_effect_menu(action):
        page.evaluate("action => previewHost.chooseEffectMenu(action)", action)
        effect.click(button="right")

    select_effect_menu("offline")
    expect(effect).to_have_class(re.compile(r"\boffline\b"))
    expect(undo).to_be_enabled()
    expect(warning).to_be_hidden()
    select_effect_menu("online")
    expect(effect).not_to_have_class(re.compile(r"\boffline\b"))
    select_effect_menu("bypass")
    expect(dot).not_to_have_attribute("aria-pressed", initial_bypass)
    select_effect_menu(None)
    page.keyboard.press("Control+z")
    expect(dot).to_have_attribute("aria-pressed", initial_bypass)
    page.keyboard.press("Control+z")
    expect(effect).to_have_class(re.compile(r"\boffline\b"))
    page.keyboard.press("Control+z")
    expect(effect).not_to_have_class(re.compile(r"\boffline\b"))
    expect(undo).to_be_disabled()
    page.keyboard.press("Control+y")
    expect(effect).to_have_class(re.compile(r"\boffline\b"))
    page.keyboard.press("Control+y")
    expect(effect).not_to_have_class(re.compile(r"\boffline\b"))
    page.keyboard.press("Control+y")
    expect(dot).not_to_have_attribute("aria-pressed", initial_bypass)
    expect(redo).to_be_disabled()
    expect(warning).to_be_hidden()

    # An offline change on a different FX is not owned by the open menu.
    page.evaluate("""() => {
      audcore.menu.openEffect = async (id, instance) => {
        const {channels} = previewHost.getState();
        const other = channels.flatMap(c => c.rack).find(e => e.instance !== instance);
        other.offline = !other.offline;
        previewHost.patch({channels});
        return null;
      };
    }""")
    select_effect_menu(None)
    expect(warning).to_be_visible()
    expect(undo).to_be_disabled()
    browser.close()
    print("PASS history suspension, footer layout, compound FX insertion, and FX menu undo/redo")
