from playwright.sync_api import expect, sync_playwright

URL = "http://127.0.0.1:54700/"


def wait_frames(page, count=3):
    page.evaluate(
        f"""() => new Promise(resolve => {{
            let n = {count};
            const step = () => (--n <= 0 ? resolve() : requestAnimationFrame(step));
            requestAnimationFrame(step);
        }})"""
    )


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel="msedge", headless=True)
    page = browser.new_page(viewport={"width": 1280, "height": 760})
    page.goto(URL, wait_until="networkidle")
    page.wait_for_selector(".channel-strip")
    wait_frames(page)

    music = page.locator('.channel-strip[data-channel="db171f40-3e7b-5a52-9f7c-7e37c7a92c56"]')
    mic = page.locator('.channel-strip[data-channel="a536e8e5-2a13-54c5-87e9-ac3c70501974"]')
    wet = page.locator('.channel-strip[data-channel="b2dfbfd0-56b5-53de-9439-7f1d79172094"]')
    mix = page.locator('.channel-strip[data-channel="223f7a59-e552-57d7-b328-02bf64883290"]')

    # 1. Sample-rate fallback (audio.sampleRate = 0 -> graph.sample_rate = 48000 -> 48000 fallback)
    #    + keepBypassLatency default (true): mic has fxBypass: true in resync.json, yet retains latency.
    page.evaluate(
        """() => {
            const r = previewHost.getState();
            r.audio = { ...(r.audio || {}), sampleRate: 0, running: false };
            r.graph.sample_rate = 48000;
            r.graph.pdc = true;
            r.effectInfo = {
                1: { name: "YI", latencySamples: 600, hasSidechain: true, hasEditor: true },   // 12.5ms -> 13ms
                2: { name: "JING", latencySamples: 480, hasSidechain: false, hasEditor: true }, // 10ms -> 10ms
                3: { name: "TAI", latencySamples: 24, hasSidechain: false, hasEditor: true },   // 0.5ms
                6: { name: "SAN", latencySamples: 480, hasSidechain: false, hasEditor: true },  // 10ms on Reverb
                7: { name: "XIAN", latencySamples: 24, hasSidechain: false, hasEditor: true },  // 0.5ms on Mix
            };
            previewHost.patch({ audio: r.audio, graph: r.graph, effectInfo: r.effectInfo });
        }"""
    )
    wait_frames(page)

    # Music: 12.5ms rounds to integer "13ms", marked high, per-FX warn badge shown
    expect(music.locator(".fx-delay")).to_have_text("13ms")
    expect(music.locator(".fx-delay.high")).to_have_count(1)
    expect(music.locator('.effect-row[data-effect-instance="1"] .effect-delay-warn')).to_have_count(1)

    # Mic starts with fxBypass: true -> under default keepBypassLatency: true, shows 10.5ms -> "11ms" and warn badge on FX 2
    expect(mic.locator(".fx-list.fx-bypassed")).to_have_count(1)
    expect(mic.locator(".fx-delay")).to_have_text("11ms")
    expect(mic.locator('.effect-row[data-effect-instance="2"] .effect-delay-warn')).to_have_count(1)
    print("PASS 1: default keepBypassLatency=true, sample-rate fallback, and Audcore integer/decimal formatting")

    # 2. Setting latencyPolicy.keepBypassLatency = false drops bypassed channel & effect latency
    page.evaluate(
        "() => previewHost.patch({ latencyPolicy: { keepBypassLatency: false } })"
    )
    wait_frames(page)
    expect(mic.locator(".fx-delay")).to_have_count(0)
    expect(mic.locator('.effect-row[data-effect-instance="2"] .effect-delay-warn')).to_have_count(0)

    # Route bridge alias keeps latency even while bypassed with keepBypassLatency=false
    page.evaluate(
        """() => {
            const r = previewHost.getState();
            r.channels[1].rack[0].alias = "@wdm-play-0";
            r.graph.chains[1].rack[0].alias = "@wdm-play-0";
            previewHost.patch({ channels: r.channels, graph: r.graph });
        }"""
    )
    wait_frames(page)
    expect(mic.locator(".fx-delay")).to_have_text("10ms")
    expect(mic.locator('.effect-row[data-effect-instance="2"] .effect-delay-warn')).to_have_count(1)

    # Offline always drops latency to 0 even for route bridges and keepBypassLatency=true
    page.evaluate(
        """() => {
            const r = previewHost.getState();
            r.channels[1].rack[0].offline = true;
            r.graph.chains[1].rack[0].offline = true;
            previewHost.patch({ channels: r.channels, graph: r.graph, latencyPolicy: { keepBypassLatency: true } });
        }"""
    )
    wait_frames(page)
    expect(mic.locator(".fx-delay")).to_have_text("0.5ms")
    expect(mic.locator('.effect-row[data-effect-instance="2"] .effect-delay-warn')).to_have_count(0)
    print("PASS 2: keepBypassLatency=false, route-bridge exemption, and offline=0")

    # 3. Severe + ignored styling: ignored uses accent blue instead of danger red
    danger_color = music.locator(".fx-delay").evaluate("e => getComputedStyle(e).color")
    page.evaluate(
        """() => {
            const r = previewHost.getState();
            r.channels[0].ignore_latency = true;
            r.graph.chains[0].ignore_latency = true;
            previewHost.patch({ channels: r.channels, graph: r.graph });
        }"""
    )
    wait_frames(page)
    expect(music.locator(".fx-delay.high.ignored")).to_have_count(1)
    ignored_color = music.locator(".fx-delay").evaluate("e => getComputedStyle(e).color")
    bolt_color = music.locator(".fx-delay svg").evaluate("e => getComputedStyle(e).color")
    assert ignored_color == bolt_color, f"expected ignored delay {ignored_color} to match accent bolt {bolt_color}"
    assert ignored_color != danger_color, "ignored severe delay must not stay danger red"
    print("PASS 3: ignored severe delay uses accent blue rather than danger red")

    # 4. Uncompensated route-delay mismatch when graph.pdc = false
    #    Wet (id 5) receives Chat (0ms), Singing (0ms), Reverb (10ms) -> 0ms own delay, ⚠10 mismatch.
    #    Mix (id 6) receives Music (12.5ms) and Wet (10.5ms: Mic 0.5ms + Reverb 10ms) -> 0.5ms own delay, ⚠2.0 mismatch.
    page.evaluate(
        """() => {
            const r = previewHost.getState();
            r.graph.pdc = false;
            previewHost.patch({ graph: r.graph });
        }"""
    )
    wait_frames(page)
    expect(wet.locator(".fx-delay")).to_have_count(1)
    expect(wet.locator(".fx-delay .fx-delay-mismatch")).to_have_text("⚠10")
    expect(wet.locator(".fx-delay")).to_have_accessible_name(
        "Uncompensated route delay mismatch: 10 ms"
    )
    expect(mix.locator(".fx-delay")).to_contain_text("0.5ms")
    expect(mix.locator(".fx-delay .fx-delay-mismatch")).to_have_text("⚠2.0")

    # Turning PDC back on clears mismatch indicators
    page.evaluate(
        """() => {
            const r = previewHost.getState();
            r.graph.pdc = true;
            previewHost.patch({ graph: r.graph });
        }"""
    )
    wait_frames(page)
    expect(wet.locator(".fx-delay")).to_have_count(0)
    expect(mix.locator(".fx-delay .fx-delay-mismatch")).to_have_count(0)
    expect(mix.locator(".fx-delay")).to_have_text("0.5ms")
    print("PASS 4: uncompensated PDC route mismatch rendering and toggling")

    browser.close()
    print("ALL FX LATENCY BROWSER VERIFICATIONS PASSED")
