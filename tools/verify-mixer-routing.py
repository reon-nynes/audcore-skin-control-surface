"""End-to-end browser QA for mixer routing arrows, send/sidechain indicators, fill bars, and drag-to-send."""
from playwright.sync_api import expect, sync_playwright


def wait_frames(page):
    page.evaluate(
        "new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))"
    )


def box_center(box):
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel="msedge", headless=True)
    page = browser.new_page(viewport={"width": 1280, "height": 900})
    page.set_default_timeout(4000)
    page.goto("http://127.0.0.1:54700/", wait_until="networkidle")
    wait_frames(page)

    strips = page.locator(".channel-strip")
    music = strips.nth(0)    # id 0, has YI (instance 1, sidechain capable, connected from singing)
    mic = strips.nth(1)      # id 1, non-sidechain FX JING/TAI/CHI
    chat = strips.nth(2)     # id 2, sends -> wet(5)
    singing = strips.nth(3)  # id 3, sends -> reverb(4), wet(5), sidechain:1
    reverb = strips.nth(4)   # id 4, sends -> wet(5)
    wet = strips.nth(5)      # id 5, receives from chat(2), singing(3), reverb(4)
    mix = strips.nth(6)      # id 6, receives from music(0), wet(5)
    monitor = strips.nth(8)  # id 8, sends -> hardware output

    # 1. Send enable dot (light blue vs gray outline) & sidechain icon on send and FX
    accent_rgb = page.evaluate(
        """() => {
            const probe = document.createElement('div');
            probe.style.color = 'var(--accent)';
            document.body.append(probe);
            const c = getComputedStyle(probe).color;
            probe.remove();
            return c;
        }"""
    )
    mic_send_dot = mic.locator(".send-enable").first
    expect(mic_send_dot).to_have_css("background-color", accent_rgb)
    # Mic strip track color is #f3ad50 (amber), send dot must stay light blue (accent), not track color
    mic_fx_dot = mic.locator(".effect-row .effect-dot").first
    assert mic_fx_dot.evaluate("e => getComputedStyle(e).backgroundColor") != accent_rgb

    sc_send_row = singing.locator('.send-row[data-send-kind="sidechain"]')
    expect(sc_send_row).to_have_count(1)
    sc_enable = sc_send_row.locator(".send-enable.sidechain-send")
    expect(sc_enable.locator("svg")).to_have_count(1)
    expect(sc_enable).to_have_css("color", accent_rgb)

    yi_row = music.locator('.effect-row[data-effect-instance="1"]')
    expect(yi_row.locator(".effect-sidechain.connected svg")).to_have_count(1)
    expect(mic.locator(".effect-sidechain")).to_have_count(0)
    # Sidechain badge must not block mouse interaction on .effect-name (dblclick over icon opens editor)
    yi_sc_box = yi_row.locator(".effect-sidechain").bounding_box()
    before_editor_calls = page.evaluate(
        "previewHost.calls.filter(c => c.method === 'effect.openEditor').length"
    )
    page.mouse.dblclick(*box_center(yi_sc_box))
    wait_frames(page)
    assert (
        page.evaluate("previewHost.calls.filter(c => c.method === 'effect.openEditor').length")
        == before_editor_calls + 1
    ), "double-clicking over FX sidechain icon must still open FX editor"

    # Seam insert buttons for FX and sends share unified height and vertically centered '+' icon
    fx_edge_seam = music.locator(".effect-row .slot-insert.above.edge").first
    send_edge_seam = music.locator(".send-row .slot-insert.below.edge").first
    for seam_loc in (fx_edge_seam, send_edge_seam):
        metrics = seam_loc.evaluate(
            """e => {
                const r = e.getBoundingClientRect();
                const s = e.querySelector('svg').getBoundingClientRect();
                return {
                    h: r.height,
                    dy: Math.abs((r.top + r.height / 2) - (s.top + s.height / 2)),
                };
            }"""
        )
        assert metrics["dy"] < 0.75, f"seam '+' svg must be vertically centered: {metrics}"
    assert abs(fx_edge_seam.bounding_box()["height"] - send_edge_seam.bounding_box()["height"]) < 0.5, (
        "FX and send edge seam buttons must have unified height"
    )
    # Non-overflowing send lists must have zero vertical scroll overflow (no spurious scrollbar from seam SVG)
    for idx in (0, 1, 2, 3, 4):
        overflow = strips.nth(idx).locator(".send-list").evaluate("e => e.scrollHeight - e.clientHeight")
        assert overflow == 0, f"strip {idx} send-list must not overflow vertically, got {overflow}px"

    # Toggle sidechain send off -> gray send icon with disconnected arrow, FX sidechain icon loses .connected
    expect(sc_enable.locator(".sc-arrow-on")).to_be_visible()
    expect(sc_enable.locator(".sc-arrow-off")).to_be_hidden()
    sc_enable.click()
    wait_frames(page)
    expect(sc_enable).to_have_class("effect-dot send-enable sidechain-send bypassed")
    expect(sc_enable.locator(".sc-arrow-on")).to_be_hidden()
    expect(sc_enable.locator(".sc-arrow-off")).to_be_visible()
    expect(yi_row.locator(".effect-sidechain.connected")).to_have_count(0)
    expect(yi_row.locator(".effect-sidechain")).to_have_count(1)
    expect(yi_row.locator(".effect-sidechain .sc-arrow-off")).to_be_visible()

    # Hovering YI FX row while sidechain send is disabled -> shows dashed disabled stem
    yi_row.hover()
    wait_frames(page)
    overlay = page.locator("svg.mixer-routing-overlay")
    expect(overlay).to_be_visible()
    expect(overlay.locator(".mixer-routing-disabled .mixer-routing-stem")).to_have_count(1)
    expect(overlay.locator(".mixer-routing-disabled .mixer-routing-cap")).to_have_count(1)

    # Re-enable sidechain send
    sc_enable.click()
    wait_frames(page)
    expect(yi_row.locator(".effect-sidechain.connected")).to_have_count(1)

    # 2. Persistent right-half send-level fill + live drag & inline edit
    music_send = music.locator(".send-row").first
    assert music_send.evaluate("e => e.style.getPropertyValue('--send-fill')") == "90.91%"
    music_level = music_send.locator(".send-level")
    box = music_level.bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    scale = music_level.evaluate("e => parseFloat(getComputedStyle(e).getPropertyValue('--ui-scale')) || 1")
    for dx, expected in [(12, "95.45%"), (25, "100.00%")]:
        page.mouse.move(x + dx * scale, y, steps=3)
        actual = music_send.evaluate("e => e.style.getPropertyValue('--send-fill')")
        assert abs(float(actual[:-1]) - float(expected[:-1])) < 0.2, (actual, expected)
    page.mouse.up()
    wait_frames(page)
    music_level.click()
    level_input = music_send.locator(".send-level-input")
    expect(level_input).to_be_focused()
    level_input.fill("-30")
    level_input.press("Enter")
    wait_frames(page)
    assert music_send.evaluate("e => e.style.getPropertyValue('--send-fill')") == "45.45%"

    # +4 dB leaves room for the remaining 2 dB
    music_send.locator(".send-level").click()
    level_input = music_send.locator(".send-level-input")
    level_input.fill("4")
    level_input.press("Enter")
    wait_frames(page)
    assert music_send.evaluate("e => e.style.getPropertyValue('--send-fill')") == "96.97%"

    # Dragging send level left updates fill live AND keeps .send-name constrained behind .send-level
    box = music_send.locator(".send-level").bounding_box()
    row_width = music_send.bounding_box()["width"]
    page.mouse.move(box["x"] + box["width"] * 0.7, box["y"] + box["height"] / 2)
    page.mouse.down()
    page.mouse.move(box["x"] + box["width"] * 0.7 - 80, box["y"] + box["height"] / 2, steps=5)
    live_fill = float(
        music_send.evaluate("e => e.style.getPropertyValue('--send-fill')").rstrip("%")
    )
    assert live_fill < 90.0, f"expected live fill < 90%, got {live_fill}"
    drag_name_width = music_send.locator(".send-name").bounding_box()["width"]
    assert drag_name_width <= row_width * 0.52, (
        f"send-name should stay constrained while dragging send-level, got {drag_name_width} vs row {row_width}"
    )
    page.mouse.up()
    wait_frames(page)

    # 3. Hover routing arrows: L->R, R->L, multi-send single merged cap, output none, z-order & fullscreen hiding
    # L->R: music(0) send -> mix(6) input left edge
    music_send.hover()
    wait_frames(page)
    expect(overlay).to_be_visible()
    expect(overlay.locator(".mixer-routing-stem")).to_have_count(1)
    expect(overlay.locator(".mixer-routing-cap")).to_have_count(1)
    assert (
        overlay.locator(".mixer-routing-cap").get_attribute("data-arrival-side")
        == "left"
    )
    # Overlay must mount inside #workspace with z-index below .surface-panel (10), #editor (30), .shell-popover (40), .notice-stack (70)
    overlay_meta = overlay.evaluate(
        "e => ({ inWorkspace: e.parentElement?.id === 'workspace', z: Number(getComputedStyle(e).zIndex) })"
    )
    assert overlay_meta["inWorkspace"], "routing overlay must live inside #workspace so panels/popovers/notices stay above it"
    assert overlay_meta["z"] < 10, f"routing overlay z-index must be < 10, got {overlay_meta['z']}"
    # Fullscreen panel hiding mixer must hide the routing overlay too
    page.evaluate("document.querySelector('#workspace').dataset.panelMode = 'fullscreen'; document.querySelector('#mixer').dispatchEvent(new Event('scroll'))")
    wait_frames(page)
    expect(overlay).to_be_hidden()
    page.evaluate("document.querySelector('#workspace').dataset.panelMode = 'docked'")
    wait_frames(page)

    # R->L: singing(3) sidechain send -> music(0) YI right edge
    sc_send_row.hover()
    wait_frames(page)
    expect(overlay.locator(".mixer-routing-stem")).to_have_count(1)
    expect(overlay.locator(".mixer-routing-cap")).to_have_count(1)
    assert (
        overlay.locator(".mixer-routing-cap").get_attribute("data-arrival-side")
        == "right"
    )

    # Multi-send fan-in: wet(5) input receives 3 sends from left (chat[muted], singing, reverb) -> 3 stems (2 active + 1 dashed muted), 1 single cap!
    wet.locator(".channel-input").hover()
    wait_frames(page)
    expect(overlay.locator(".mixer-routing-stem")).to_have_count(3)
    expect(overlay.locator(".mixer-routing-active .mixer-routing-stem")).to_have_count(2)
    expect(overlay.locator(".mixer-routing-disabled .mixer-routing-stem")).to_have_count(1)
    expect(overlay.locator(".mixer-routing-cap")).to_have_count(1)
    assert (
        overlay.locator(".mixer-routing-cap").get_attribute("data-arrival-side")
        == "left"
    )

    # Hardware output send -> no arrow
    monitor.locator(".send-row").first.hover()
    wait_frames(page)
    expect(overlay).to_be_hidden()

    # 4. Drag '+' from send slot & seam to patch + strict fx-list separation + cycle rejection + Undo/Redo
    # Stationary click on .add-send still opens AddSend menu
    before_menu = page.evaluate(
        "previewHost.calls.filter(c => c.method === 'menu.openAddSend').length"
    )
    chat_add = chat.locator(".send-empty .add-send").last
    chat_add.click()
    wait_frames(page)
    after_menu = page.evaluate(
        "previewHost.calls.filter(c => c.method === 'menu.openAddSend').length"
    )
    assert after_menu == before_menu + 1, "stationary click must still open AddSend"

    # Drag chat(2) '+' over reverb(4) outside fx-list -> cyan track highlight, drop creates chain:4 send
    add_box = chat_add.bounding_box()
    sx, sy = box_center(add_box)
    rev_input_box = reverb.locator(".channel-input").bounding_box()
    rx, ry = box_center(rev_input_box)
    page.mouse.move(sx, sy)
    page.mouse.down()
    page.mouse.move(rx, ry, steps=8)
    wait_frames(page)
    expect(page.locator(".mixer-send-highlight.track:not([hidden])")).to_have_count(1)
    expect(overlay).to_be_hidden()

    # While still holding, move over reverb(4) .fx-list (zero accepting sidechain FX, track accepts chain) -> falls back to track highlight!
    rev_fx_box = reverb.locator(".fx-list").bounding_box()
    page.mouse.move(*box_center(rev_fx_box), steps=6)
    wait_frames(page)
    expect(page.locator(".mixer-send-highlight.track:not([hidden])")).to_have_count(1)
    # Status bar shows Right-click Cancel drag during active drag
    expect(page.locator("#shortcut-help")).to_contain_text("Cancel drag")

    # While still holding, move over mic(1) .fx-list (zero accepting sidechain FX AND mic -> chat cycle rejects chain) -> 0 highlights
    mic_fx_box = mic.locator(".fx-list").bounding_box()
    page.mouse.move(*box_center(mic_fx_box), steps=6)
    wait_frames(page)
    expect(page.locator(".mixer-send-highlight:not([hidden])")).to_have_count(0)

    # Move over music(0) .fx-list empty space -> highlights YI (not active)
    music_fx_box = music.locator(".fx-list").bounding_box()
    page.mouse.move(music_fx_box["x"] + 20, music_fx_box["y"] + music_fx_box["height"] - 20, steps=6)
    wait_frames(page)
    expect(page.locator(".mixer-send-highlight.fx:not([hidden])")).to_have_count(1)
    expect(page.locator(".mixer-send-highlight.fx.active:not([hidden])")).to_have_count(0)

    # Move directly onto YI -> active highlight
    yi_box = yi_row.bounding_box()
    page.mouse.move(*box_center(yi_box), steps=4)
    wait_frames(page)
    expect(page.locator(".mixer-send-highlight.fx.active:not([hidden])")).to_have_count(1)

    # Drop on YI -> creates sidechain:1 send on chat(2)
    page.mouse.up()
    wait_frames(page)
    expect(page.locator(".mixer-send-highlight:not([hidden])")).to_have_count(0)
    assert page.evaluate(
        "previewHost.calls.some(c => c.method === 'channel.addSend' && c.id === 2 && c.targetId === 'sidechain:1')"
    )
    expect(chat.locator('.send-row[data-send-kind="sidechain"]')).to_have_count(1)

    # Undo removes it in one step, Redo restores it
    page.keyboard.press("Control+z")
    wait_frames(page)
    expect(chat.locator('.send-row[data-send-kind="sidechain"]')).to_have_count(0)
    page.keyboard.press("Control+y")
    wait_frames(page)
    expect(chat.locator('.send-row[data-send-kind="sidechain"]')).to_have_count(1)

    # Drag from send seam '+' on chat(2) onto reverb(4) footer -> creates chain:4 send
    chat_seam = chat.locator(".send-row .slot-insert.below").first
    seam_box = chat_seam.bounding_box()
    rev_footer_box = reverb.locator(".channel-footer").bounding_box()
    page.mouse.move(*box_center(seam_box))
    page.mouse.down()
    page.mouse.move(*box_center(rev_footer_box), steps=8)
    wait_frames(page)
    expect(page.locator(".mixer-send-highlight.track:not([hidden])")).to_have_count(1)
    page.mouse.up()
    wait_frames(page)
    assert page.evaluate(
        "previewHost.calls.some(c => c.method === 'channel.addSend' && c.id === 2 && c.targetId === 'chain:4')"
    )

    # Cycle rejection: drag music(0) '+' onto singing(3) footer -> 0 visible highlights (blocked by singing -> music.YI)
    music_add_box = music.locator(".send-empty .add-send").last.bounding_box()
    sing_footer_box = singing.locator(".channel-footer").bounding_box()
    page.mouse.move(*box_center(music_add_box))
    page.mouse.down()
    page.mouse.move(*box_center(sing_footer_box), steps=8)
    wait_frames(page)
    expect(page.locator(".mixer-send-highlight:not([hidden])")).to_have_count(0)
    page.mouse.up()
    wait_frames(page)

    # Right-click cancels an active drag without creating a send or opening a context menu
    before_add_calls = page.evaluate(
        "previewHost.calls.filter(c => c.method === 'channel.addSend').length"
    )
    out_footer_box = strips.nth(7).locator(".channel-footer").bounding_box()
    page.mouse.move(*box_center(music_add_box))
    page.mouse.down()
    page.mouse.move(*box_center(out_footer_box), steps=8)
    wait_frames(page)
    expect(page.locator(".mixer-send-highlight.track:not([hidden])")).to_have_count(1)
    # Right-click while still holding left button cancels drag immediately
    page.mouse.down(button="right")
    page.mouse.up(button="right")
    wait_frames(page)
    expect(page.locator(".mixer-send-highlight:not([hidden])")).to_have_count(0)
    page.mouse.up(button="left")
    wait_frames(page)
    after_add_calls = page.evaluate(
        "previewHost.calls.filter(c => c.method === 'channel.addSend').length"
    )
    assert after_add_calls == before_add_calls, "right-click must cancel drag without adding a send"

    # Status bar help text translates in zh and ja
    page.evaluate("audcore.i18n.setLanguage('zh')")
    wait_frames(page)
    music.locator(".send-empty .add-send").last.hover()
    expect(page.locator("#shortcut-help")).to_contain_text("发送到轨道或效果器侧链")
    page.evaluate("audcore.i18n.setLanguage('ja')")
    wait_frames(page)
    music.locator(".send-empty .add-send").last.hover()
    expect(page.locator("#shortcut-help")).to_contain_text("トラックまたはFXサイドチェーンへ送信")
    page.evaluate("audcore.i18n.setLanguage('en')")
    wait_frames(page)

    # 5. Muted strip overlay: dark overlay in dark mode, white overlay in light mode, footer stays untinted above overlay
    muted_chat = strips.nth(2)  # chat is muted in fixture
    dark_overlay = muted_chat.evaluate(
        """e => ({
            filter: getComputedStyle(e).filter,
            overlayBg: getComputedStyle(e, '::after').backgroundColor,
            overlayZ: Number(getComputedStyle(e, '::after').zIndex),
            footerZ: Number(getComputedStyle(e.querySelector('.channel-footer')).zIndex),
        })"""
    )
    assert dark_overlay["filter"] == "none", f"muted strip should use overlay, not filter: {dark_overlay}"
    assert dark_overlay["overlayBg"].startswith("rgba(18, 18, 18,"), f"dark mode muted overlay must be dark: {dark_overlay}"
    assert dark_overlay["footerZ"] > dark_overlay["overlayZ"], f"track title footer must sit above muted overlay: {dark_overlay}"

    page.evaluate("audcore.appearance.setTheme('light')")
    wait_frames(page)
    light_overlay = muted_chat.evaluate(
        """e => ({
            overlayBg: getComputedStyle(e, '::after').backgroundColor,
            overlayZ: Number(getComputedStyle(e, '::after').zIndex),
            footerZ: Number(getComputedStyle(e.querySelector('.channel-footer')).zIndex),
        })"""
    )
    assert light_overlay["overlayBg"].startswith("rgba(236, 240, 243,"), f"light mode muted overlay must be white/light: {light_overlay}"
    assert light_overlay["footerZ"] > light_overlay["overlayZ"], f"track title footer must sit above light muted overlay: {light_overlay}"
    page.evaluate("audcore.appearance.setTheme('dark')")
    wait_frames(page)

    # 6. FX sidechain mark disappears when no sidechain send targets it, and clicking a clip indicator clears the connected signal chain
    # Remove singing's sidechain send to YI (and chat's added sidechain send to YI) -> YI should have 0 .effect-sidechain marks
    page.evaluate(
        """() => {
            const raw = previewHost.getState();
            for (const c of raw.channels) {
                c.sends = c.sends.filter(s => s.dest.kind !== 'sidechain');
            }
            previewHost.patch({ channels: raw.channels });
        }"""
    )
    wait_frames(page)
    expect(yi_row.locator(".effect-sidechain")).to_have_count(0)

    # Trigger clipping across music(0), mix(6), output(7) and verify clicking one clears all connected channels in the signal chain
    page.evaluate(
        """() => {
            previewHost.meters([
                { id: 0, peak: 1.2, peak_l: 1.2, peak_r: 1.2, rms: 0.9 },
                { id: 6, peak: 1.2, peak_l: 1.2, peak_r: 1.2, rms: 0.9 },
                { id: 7, peak: 1.2, peak_l: 1.2, peak_r: 1.2, rms: 0.9 },
            ]);
        }"""
    )
    wait_frames(page)
    expect(music.locator(".meter-clip")).to_be_visible()
    expect(mix.locator(".meter-clip")).to_be_visible()
    expect(strips.nth(7).locator(".meter-clip")).to_be_visible()
    mix.locator(".meter-clip").click()
    wait_frames(page)
    expect(music.locator(".meter-clip")).to_be_hidden()
    expect(mix.locator(".meter-clip")).to_be_hidden()
    expect(strips.nth(7).locator(".meter-clip")).to_be_hidden()

    # 7. Control surface panel: dot-only toggle state, configurable Rows with auto-resize & occupied-cell clamp, and panel geometry excluded from Undo history
    # Resize docked panel width -> Undo must remain disabled (geometry excluded from history)
    page.goto("http://127.0.0.1:54700/", wait_until="networkidle")
    wait_frames(page)
    undo_btn = page.get_by_role("button", name="Undo", exact=True)
    expect(undo_btn).to_be_disabled()
    dock_div = page.locator(".dock-divider")
    div_box = dock_div.bounding_box()
    page.mouse.move(*box_center(div_box))
    page.mouse.down()
    page.mouse.move(div_box["x"] - 60, div_box["y"] + div_box["height"] / 2, steps=5)
    page.mouse.up()
    wait_frames(page)
    expect(undo_btn).to_be_disabled()

    # Add a toggle button -> verify .key-state has ONLY .key-light dot and empty text (no On/Off)
    page.get_by_role("button", name="Add button", exact=True).click()
    wait_frames(page)
    page.get_by_role("button", name="Done", exact=True).click()
    wait_frames(page)
    toggle_state = page.locator(".surface-key .key-state").first
    expect(toggle_state.locator(".key-light")).to_have_count(1)
    assert toggle_state.inner_text().strip() == "", f"toggle state must have dot only, got {toggle_state.inner_text()!r}"

    # Move button to row 2, col 2 (0-indexed -> requires at least 3 rows and 3 columns)
    for key in ("ArrowRight", "ArrowRight", "ArrowDown", "ArrowDown"):
        page.locator(".surface-key").first.focus()
        page.keyboard.press(f"Alt+{key}")
        wait_frames(page)
    assert page.locator(".key-wrap").first.evaluate("e => [e.style.gridRow, e.style.gridColumn]") == [
        "3 / span 1",
        "3 / span 1",
    ]

    # Open Layout settings: setting Rows=1 or Columns=1 auto-overrides to 3 (lowest valid covering occupied cell)
    page.get_by_role("button", name="Layout settings", exact=True).click()
    wait_frames(page)
    rows_select = page.get_by_label("Rows", exact=True)
    cols_select = page.get_by_label("Columns per row", exact=True)
    rows_select.select_option("1")
    wait_frames(page)
    assert rows_select.input_value() == "3", f"rows should auto-override to 3, got {rows_select.input_value()}"
    cols_select.select_option("1")
    wait_frames(page)
    assert cols_select.input_value() == "3", f"columns should auto-override to 3, got {cols_select.input_value()}"

    # Changing Rows from 3 to 6 auto-resizes button cells down to fit 6 rows
    h3 = page.locator(".key-wrap").first.bounding_box()["height"]
    rows_select.select_option("6")
    wait_frames(page)
    h6 = page.locator(".key-wrap").first.bounding_box()["height"]
    assert h6 < h3 * 0.65, f"6 rows should auto-resize cells smaller than 3 rows ({h6} vs {h3})"

    # 8. Link group bold weight and bound channel shortcut replacing keyboard icon
    expect(singing.locator(".link-group").first).to_have_css("font-weight", "700")
    expect(reverb.locator(".channel-shortcut svg")).to_have_count(1)
    page.evaluate(
        """() => {
            const raw = previewHost.getState();
            raw.channels[4].mute_shortcut = 'Ctrl+B';
            previewHost.patch({ channels: raw.channels });
        }"""
    )
    wait_frames(page)
    rev_shortcut = reverb.locator(".channel-shortcut.bound")
    expect(rev_shortcut).to_have_count(1)
    expect(rev_shortcut.locator("svg")).to_have_count(0)
    expect(rev_shortcut.locator(".shortcut-mods")).to_have_text("Ctrl")
    expect(rev_shortcut.locator(".shortcut-key")).to_have_text("B")
    expect(rev_shortcut).to_have_css("font-weight", "700")

    print(
        "PASS: routing arrows, merged single cap, disabled dashed stem, blue/gray send dots & SC icons, persistent live fill bar, drag-to-send with fx-list fallback & right-click cancel, muted dark/light overlay, receiving-only FX SC badge, signal-chain clip clear, dot-only toggle, auto-resized clamped grid rows, geometry-free history, bold link groups, and shortcut badge"
    )
    browser.close()
