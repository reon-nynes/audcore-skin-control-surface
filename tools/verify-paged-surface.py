"""Exercise both page layouts and the inline editor through the preview UI."""
import json
import os
import re
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel="msedge", headless=True)
    page = browser.new_page(viewport={"width": 1050, "height": 700})
    page.set_default_timeout(4000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(f"http://127.0.0.1:{os.getenv('AUDCORE_PREVIEW_PORT', '54700')}/", wait_until="networkidle")
    fixture = page.evaluate("""async () => {
      const {createProject,createButton} = await import('/project/model.mjs');
      const {normalizeState} = await import('/host/adapter.mjs');
      const state = normalizeState(previewHost.getState(),1,1);
      const p = createProject(state);
      p.panel.rows=4;
      p.pages.push({id:'fx',name:'FX'});
      const channel=[...state.channels.keys()][0];
      const b={...createButton(),text:'Music',row:3,column:1,columnSpan:2};
      b.actions=[{id:'a',kind:'channel.gain',channel,value:-6,durationMs:200,delayMs:0,curve:'linear'},
        {id:'b',kind:'channel.mute',channel,value:true}];
      p.buttons=[b,{...createButton('normal','fx'),text:'Effects'}];
      return p;
    }""")
    page.locator("#toolbar input[type=file]").set_input_files({
        "name": "pages.audctl", "mimeType": "application/json",
        "buffer": json.dumps(fixture).encode()})
    music = page.get_by_role("button", name="Music", exact=True)
    expect(music).to_be_visible()
    for mode in ["Float panel", "Fill window", "Dock right"]:
        page.get_by_role("button", name=mode, exact=True).click()
        expect(page.locator("#panel")).to_have_class(re.compile({"Float panel":"floating","Fill window":"fullscreen","Dock right":"docked"}[mode]))
        expect(music).to_be_visible()
        assert page.locator(".button-grid").evaluate("""g=>{
          const b=g.closest('.panel-body');
          return getComputedStyle(g).gridTemplateRows.split(' ').length===4 &&
            Math.abs(g.getBoundingClientRect().height-b.getBoundingClientRect().height)<2 &&
            b.scrollHeight<=b.clientHeight+1;
        }""")
    page.get_by_role("button", name="Next page").click()
    expect(page.get_by_role("button", name="Effects", exact=True)).to_be_visible()
    expect(music).to_have_count(0)
    page.get_by_role("button", name="Previous page").click()
    music.click(button="right")
    editor=page.locator("#editor")
    expect(editor.get_by_label("Button emoji")).to_be_visible()
    editor.get_by_label("Button emoji").select_option("microphone")
    expect(music.locator(".key-emoji")).to_have_text("🎙️")
    editor.get_by_label("Button emoji").select_option("")
    expect(music.locator(".key-emoji")).to_have_count(0)
    rows=editor.locator(".operation-row")
    expect(rows).to_have_count(2)
    expect(rows.first.get_by_label("Change time (s)")).to_have_value("0.2")
    rows.first.get_by_label("Change time (s)").fill("0")
    rows.first.get_by_label("Change time (s)").press("Tab")
    handle=rows.first.get_by_role("button",name="Reorder action")
    handle.focus()
    handle.press("Alt+ArrowDown")
    expect(rows.last.get_by_label("Change time (s)")).to_have_value("0")
    rows.last.get_by_role("button",name="Reorder action").drag_to(rows.first)
    expect(rows.first.get_by_label("Change time (s)")).to_have_value("0")
    assert rows.first.evaluate("""r=>r.getBoundingClientRect().height < 40 && r.scrollWidth <= r.clientWidth+1""")
    for count, kind in [(3, "channel.hidden"), (4, "channel.phase")]:
        picker = editor.locator(".manual-picker")
        if not picker.evaluate("e=>e.open"):
            picker.locator("summary").click()
        picker.get_by_label("Operation", exact=True).select_option(kind)
        picker.get_by_role("button", name="Add operation", exact=True).click()
        expect(rows).to_have_count(count)
    editor.get_by_role("button", name="Record changes").click()
    fader = page.locator(".channel-fader").nth(1)
    fader.evaluate("""f=>{f.value='-9';f.dispatchEvent(new Event('input',{bubbles:true}));}""")
    expect(rows).to_have_count(5)
    editor.get_by_role("button", name="Stop recording").click()
    expect(rows.last.get_by_label("Change time (s)")).to_have_value("0.2")
    expect(rows.last.get_by_label("Delay (s)")).to_have_value("0")
    color=editor.get_by_label("Button color")
    color.fill("#eedd44")
    expect(music).to_have_css("background-color", "rgb(238, 221, 68)")
    editor.get_by_text("Button options",exact=True).click()
    editor.get_by_label("Move to page").select_option("fx")
    expect(editor).to_be_hidden()
    expect(music).to_be_visible()
    page.get_by_role("button",name="Edit surface",exact=True).click()
    bounds = music.bounding_box()
    x, y = bounds["x"] + bounds["width"]/2, bounds["y"] + bounds["height"]/2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x, y + 55)
    page.get_by_role("button",name="Previous page").evaluate("e=>e.click()")
    expect(music).to_have_count(0)
    page.get_by_role("button",name="Next page").evaluate("e=>e.click()")
    page.mouse.up()
    expect(music).to_be_visible()
    page.get_by_role("button",name="Layout settings",exact=True).click()
    layout=page.locator(".shell-popover")
    layout.get_by_role("button",name="Add page",exact=True).click()
    layout.get_by_label("Page name").fill("Cues")
    layout.get_by_label("Page name").press("Tab")
    expect(page.locator(".page-nav")).to_contain_text("Cues")
    layout.get_by_role("button",name="Remove page",exact=True).click()
    page.get_by_role("button",name="Close settings",exact=True).click()
    page.get_by_role("button",name="Next page").click()
    expect(music).to_be_visible()
    page.get_by_role("button",name="Save project",exact=True).click()
    saved=page.evaluate("async()=>(await audcore.document.storage.get('surface.v1')).project")
    found=next(b for b in saved["buttons"] if b["text"]=="Music")
    assert found["pageId"]=="fx" and found["color"]=="#eedd44"
    assert found["actions"][0]["durationMs"]==0 and len(saved["pages"])==2
    assert len({row["id"] for row in found["actions"]}) == 5
    assert found["actions"][-1]["durationMs"]==200 and found["actions"][-1]["value"]==-9
    assert not errors, errors
    print("PASS: three grid modes, page editing and drag cancellation, multiple manual actions, timing, reorder, optional emoji and saved color")
    browser.close()
