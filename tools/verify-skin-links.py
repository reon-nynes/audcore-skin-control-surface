"""Exercise link setup, drift, undo and native-link detection through the preview UI."""
import json
import os
from playwright.sync_api import sync_playwright, expect

url = "http://127.0.0.1:" + os.getenv("AUDCORE_PREVIEW_PORT", "54700")

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel="msedge", headless=True)
    page = browser.new_page(viewport={"width": 1440, "height": 900})
    page.set_default_timeout(5000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url + "/?nativeLinks")
    warning = page.locator("#native-link-warning")
    expect(warning).to_be_visible()
    page.evaluate("""() => {
      const s=previewHost.getState();
      for(const c of s.channels){c.mute_group=null;c.link_group=null;c.recording_group='R';}
      previewHost.patch({channels:s.channels,graph:{...s.graph,link_groups:{A2:{mute:true,gain:true,fx:true,slots:true,solo:true}}}});
    }""")
    expect(warning).to_be_hidden()
    page.goto(url)
    page.wait_for_selector(".channel-link")
    ids = page.locator(".channel-strip").evaluate_all("rows=>rows.map(el=>el.dataset.channel)")
    a,b,c,d = ids[:4]
    editor=page.locator("#editor")
    picker=editor.locator(".manual-picker")
    def strip(channel):
        return page.locator('.channel-strip[data-channel="'+channel+'"]')
    def open_link(channel, right=False):
        strip(channel).locator(".channel-link").click(button="right" if right else "left")
        expect(editor).to_be_visible()
    def add_row(channel, kind="channel.mute", value=True, effect=None):
        count=editor.locator('.operation-row').count()
        if not picker.evaluate("el=>el.open"):
            picker.locator("summary").click()
        picker.get_by_label("Operation",exact=True).select_option(kind)
        picker.get_by_label("Channel",exact=True).select_option(channel)
        if effect is not None:
            picker.get_by_label("Effect",exact=True).select_option(index=effect)
        picker.get_by_label("New value").select_option(str(value).lower())
        picker.get_by_role("button",name="Add operation").click()
        expect(editor.locator(".operation-row")).to_have_count(count+1)
    def done():
        editor.get_by_role("button",name="Done",exact=True).click()
    def group(channels):
        open_link(channels[0])
        editor.get_by_role("button",name="Create link group").click()
        for channel in channels: add_row(channel)
        done()
    def mute(channel):
        strip(channel).locator(".mute-button").click()
    def muted(channel, value):
        expect(strip(channel).locator(".mute-button")).to_have_attribute("aria-pressed", str(value).lower())

    group([a,b]); open_link(b,True)
    expect(editor.locator(".operation-row")).to_have_count(2)
    assert editor.get_by_label("Operation",exact=True).locator('option[value="channel.recording"]').count()==0
    done()
    page.get_by_role("button",name="Save project",exact=True).click()
    page.wait_for_function("""async()=> (await audcore.document.storage.get(\'surface.v1\'))?.project.linkGroups?.[0]?.on.length===2""")
    fixture=page.evaluate("""async ([b,c])=>{
      const {createButton}=await import('/project/model.mjs');
      const {createEmbeddedStore}=await import('/project/embedded.mjs');
      const p=await createEmbeddedStore(audcore.document.storage).load();
      const key=createButton('toggle',p.pages[0].id);key.text='B+C';key.on=[b,c].map(channel=>({kind:'channel.mute',channel,value:true,id:crypto.randomUUID()}));
      key.off=key.on.map(row=>({...row,id:crypto.randomUUID(),value:false}));p.buttons=[key];return p;
    }""",[b,c])
    page.locator('#toolbar input[type=file]').set_input_files({"name":"links.audctl","mimeType":"application/json","buffer":json.dumps(fixture).encode()})
    key=page.get_by_role("button",name="B+C",exact=True)
    page.evaluate("""ids=>{for(const id of ids){const ch=previewHost.getState().channels.find(c=>c.chain_uuid===id);previewHost.change(ch.id,'muted',false)}}""",[a,b,c])
    key.click();muted(a,False);muted(b,True);muted(c,True)
    mute(a);muted(a,True);muted(b,True)
    mute(a);muted(a,False);muted(b,False);muted(c,True)
    key.click();muted(b,False);muted(c,False)
    group([c,d]);open_link(a)
    editor.get_by_label("Channel",exact=True).first.select_option(c)
    editor.get_by_role("button",name="Add member").click()
    editor.get_by_label("Align sides").select_option("swap")
    editor.get_by_role("button",name="Merge groups").click()
    expect(editor.locator(".link-members li")).to_have_count(4)
    done();page.keyboard.press("Control+z");open_link(d)
    expect(editor.locator(".link-members li")).to_have_count(2)
    done();page.keyboard.press("Control+y");open_link(d)
    expect(editor.locator(".link-members li")).to_have_count(4)
    done()
    # Capture a third control via the actual mixer, then confirm an external host write is ignored.
    open_link(a)
    editor.get_by_role("button",name="Record changes").click()
    count=editor.locator(".operation-row").count()
    page.evaluate("""([id])=>{const ch=previewHost.getState().channels.find(c=>c.chain_uuid===id);
      previewHost.change(ch.id,'gainDb',-10)}""",[a])
    expect(editor.locator(".operation-row")).to_have_count(count)
    button=strip(a).locator(".solo-button")
    if button.count()==0:
        page.evaluate("previewHost.setChannelControls({solo:true})")
    button.evaluate("e=>e.click()")
    expect(editor.locator(".operation-row")).to_have_count(count+1)
    editor.get_by_role("button",name="Stop recording").click()
    done()
    # Hold a paint stroke while native mixer links appear. The release must not write a bypass.
    dot=strip(a).locator(".effect-dot:not(.send-enable)").first
    page.wait_for_timeout(200)
    dot.evaluate('el=>el.scrollIntoView({block:"center",inline:"nearest"})')
    hit=dot.bounding_box()
    page.mouse.move(hit["x"]+hit["width"]/2,hit["y"]+hit["height"]/2)
    calls_before=page.evaluate("previewHost.calls.filter(c=>c.method==='effect.setBypass').length")
    page.mouse.down()
    # An incompatible hidden assignment blocks shortcuts until the next clean host snapshot.
    page.evaluate("""id=>{const channels=previewHost.getState().channels;const c=channels.find(x=>x.chain_uuid===id);
      c.hidden=true;c.mute_group='G';previewHost.patch({channels})}""",d)
    expect(warning).to_be_visible()
    page.mouse.up()
    page.wait_for_timeout(150)
    assert page.evaluate("previewHost.calls.filter(c=>c.method==='effect.setBypass').length")==calls_before, "paint wrote after native link lock"
    page.evaluate("""id=>{const channels=previewHost.getState().channels;const c=channels.find(x=>x.chain_uuid===id);
      c.mute_group=null;c.recording_group='R';previewHost.patch({channels})}""",d)
    expect(warning).to_be_hidden()
    assert not errors, errors
    browser.close()
    print("PASS native gate, REC exception, shared setup, surface drift, inverse merge and Undo/Redo")
