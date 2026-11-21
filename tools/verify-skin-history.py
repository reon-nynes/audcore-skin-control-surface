"""Browser checks for suspended history and the persistent status warning."""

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
    browser.close()
    print("PASS history suspension, confirmed reopen, footer layout, and clipped latency slot")
