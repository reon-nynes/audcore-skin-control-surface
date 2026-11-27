"""Browser regressions for hover help, mixer slots, and toolbar popovers."""
from playwright.sync_api import expect, sync_playwright


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel="msedge", headless=True)
    page = browser.new_page(viewport={"width": 1280, "height": 900})
    page.set_default_timeout(3000)
    page.goto("http://127.0.0.1:54700/", wait_until="networkidle")
    strip = page.locator(".channel-strip").nth(1)
    sends = strip.locator(".send-list")

    def height(size):
        page.set_viewport_size({"width": 1280, "height": size})
        page.evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))")

    height(100)
    expect(page.locator(".mixer.compact-height")).to_have_count(1)
    assert sends.evaluate("e => e.scrollHeight > e.clientHeight"), "short lists must still scroll"
    height(900)
    assert sends.evaluate("e => e.scrollHeight - e.clientHeight <= 2"), "send pane should have no meaningful overflow when expanded"
    assert sends.locator(".send-content > .send-empty").count() == 0, "do not synthesize a trailing send slot"

    help_bar = page.locator("#shortcut-help")
    effect = strip.locator(".effect-name").first
    effect.hover()
    expect(help_bar.locator("kbd").first).to_have_text("Double-click")
    expect(help_bar.locator("kbd").first).to_have_css("color", "rgb(245, 166, 91)")
    expect(help_bar).to_contain_text("Open FX window")
    expect(help_bar).to_contain_text("Alt + Click")
    expect(help_bar).to_contain_text("Delete FX")
    strip.locator(".effect-dot:not(.send-enable)").first.hover()
    expect(help_bar).to_contain_text("Alt + Click")
    expect(help_bar).to_contain_text("Disable FX")
    expect(help_bar).not_to_contain_text("Delete FX")
    effect.dblclick()
    assert page.evaluate('previewHost.calls.some(c => c.method === "effect.openEditor")')
    strip.locator(".channel-fader").hover()
    expect(help_bar).to_contain_text("Reset gain to 0 dB")
    page.locator("#toolbar").hover()
    expect(help_bar.locator(".shortcut-hints")).to_have_text("")
    expect(help_bar.locator(".sample-rate")).to_have_count(1)

    for rows, slot_selector, add_method in [
        (".effect-row", ".fx-empty .add-effect", "effect.openBrowser"),
        (".send-row", ".send-empty .add-send", "menu.openAddSend"),
    ]:
        seam = strip.locator(f"{rows}:has(+ {rows}) .slot-insert.below, {rows} + {rows} .slot-insert.above").first
        seam.hover()
        assert seam.evaluate("""e => {
            const above = e.classList.contains('above');
            const row = e.parentElement;
            const prev = above ? row.previousElementSibling : row;
            const next = above ? row : row.nextElementSibling;
            const boundary = (prev.getBoundingClientRect().bottom + next.getBoundingClientRect().top) / 2;
            const icon = e.querySelector('svg').getBoundingClientRect();
            return Math.abs(boundary - icon.y - icon.height / 2) < 1;
        }"""), "insertion icon should be centered on the boundary"
        add = strip.locator(slot_selector).last if rows == ".send-row" else strip.locator(slot_selector).first
        page.locator("#toolbar").hover()
        assert add.evaluate("e => getComputedStyle(e.querySelector('svg')).opacity") == "0"
        add.hover()
        expect(help_bar).to_contain_text("Add send" if rows == ".send-row" else "Add effect")
        assert add.evaluate("e => getComputedStyle(e.querySelector('svg')).opacity") == "1"
        count = page.evaluate("method => previewHost.calls.filter(c => c.method === method).length", add_method)
        add.click()
        page.wait_for_function("([method,count]) => previewHost.calls.filter(c => c.method === method).length > count", arg=[add_method, count])

    popover = page.locator(".shell-popover")
    for scale in (1, 1.5):
        page.evaluate("scale => audcore.appearance.setScale(scale)", scale)
        for label in ("Tracks", "Add spacer"):
            button = page.get_by_role("button", name=label, exact=True)
            button.click()
            expect(popover).to_be_visible()
            anchor, menu = button.bounding_box(), popover.bounding_box()
            assert abs(anchor["x"] + anchor["width"] / 2 - menu["x"] - menu["width"] / 2) < 2
            assert abs(menu["y"] - anchor["y"] - anchor["height"] - 4 * scale) < 2
            page.locator("#shortcut-help").click(position={"x": 5, "y": 5})
            expect(popover).to_be_hidden()
            button.click()
            button.click()
            expect(popover).to_be_hidden()
            button.click()
            page.keyboard.press("Escape")
            expect(popover).to_be_hidden()
            expect(button).to_be_focused()

    print("PASS: send resize recovery, no generated trailing send slot, hover hints and add targets, centered seams and popovers")
    browser.close()
