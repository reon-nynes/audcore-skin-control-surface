"""Verify the top notice stack and timed error dismissal in the preview."""
from playwright.sync_api import expect, sync_playwright


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel="msedge", headless=True)
    page = browser.new_page(viewport={"width": 320, "height": 600})
    page.clock.install()
    page.goto("http://127.0.0.1:54700/", wait_until="networkidle")
    error = page.locator("#status")
    recording = page.locator("#notices")
    page.evaluate("""() => {
      previewHost.notify({type: 'error', message: 'Test error'});
      previewHost.notify({level: 'recording_saved', name: 'C:/Recordings/test.wav', token: 42});
    }""")
    expect(error).to_have_text("Test error")
    expect(recording).to_contain_text("test.wav")
    error_box, recording_box = error.bounding_box(), recording.bounding_box()
    assert error_box["y"] < 20
    assert error_box["y"] + error_box["height"] <= recording_box["y"]
    assert abs(error_box["x"] + error_box["width"] / 2 - 160) < 1
    page.clock.fast_forward(5000)
    page.evaluate("previewHost.notify({type: 'error', message: 'New error'})")
    page.clock.fast_forward(1200)
    expect(recording).to_be_hidden()
    expect(error).to_have_text("New error")
    page.clock.fast_forward(5000)
    expect(error).to_be_hidden()
    expect(error).to_be_empty()
    page.evaluate("message => previewHost.notify({type: 'error', message})", "long" * 300)
    expect(error).to_be_visible()
    box = error.bounding_box()
    stack = page.locator(".notice-stack").bounding_box()
    assert box["x"] >= stack["x"] - 0.5, box
    assert box["x"] + box["width"] <= stack["x"] + stack["width"] + 0.5, box
    page.evaluate("previewHost.notify({type: 'error', message: 'Dismiss this'})")
    error.get_by_role("button", name="Dismiss message").click()
    expect(error).to_be_hidden()
    browser.close()
    print("PASS top notice stack, independent expiry, and error dismissal")
