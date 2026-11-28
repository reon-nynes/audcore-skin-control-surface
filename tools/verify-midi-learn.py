"""Exercise MIDI Learn in the preview using deterministic Web MIDI input events."""
import os
import json
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="msedge", headless=True)
    page = browser.new_page(viewport={"width": 1360, "height": 880})
    page.add_init_script("""
      const port = Object.assign(new EventTarget(), {id:'qa',name:'QA fader',state:'connected',
        async open(){return this},async close(){}});
      const access=Object.assign(new EventTarget(), {inputs:new Map([['qa',port]])});
      Object.defineProperty(navigator,'requestMIDIAccess',{value:async()=>access});
      window.sendMidi=(n,v)=>port.dispatchEvent(Object.assign(new Event('midimessage'),{data:[176,n,v]}));
      window.qaPortConnected=connected=>{port.state=connected?'connected':'disconnected';access.dispatchEvent(new Event('statechange'))};
    """)
    page.goto("http://127.0.0.1:"+os.getenv("AUDCORE_PREVIEW_PORT","54700"))
    page.set_default_timeout(5000)
    midi=page.get_by_role("button",name="MIDI",exact=True)
    page.locator(".channel-strip").first.wait_for()
    project=page.evaluate("""async()=>{
      const {createProject,createButton}=await import('/project/model.mjs');
      const {createLinkGroup}=await import('/project/link-groups.mjs');
      const {normalizeState}=await import('/host/adapter.mjs');
      const state=normalizeState(previewHost.getState(),1,0);
      const p=createProject(state);
      p.pages.push({id:'page-2',name:'Two'});
      const key=createButton('normal','page-2');key.text='QA action';
      const [a,b]=[...state.channels.keys()];
      key.actions=[{id:'k1',kind:'channel.gain',channel:b,value:-19}];
      p.buttons.push(key);
      const g=createLinkGroup(a);g.members.push(b);
      g.on=[a,b].map((channel,i)=>({id:'on'+i,kind:'channel.mute',channel,value:true}));
      g.off=g.on.map(row=>({...row,id:row.id+'off',value:false}));
      p.linkGroups.push(g);return p;
    }""")
    def load_project(project):
        page.locator('#toolbar input[type=file]').set_input_files({'name':'midi.audctl','mimeType':'application/json','buffer':json.dumps(project).encode()})
    load_project(project)
    page.locator(".channel-link.linked").first.wait_for()
    midi.click()
    port=page.get_by_label("QA fader",exact=True)
    port.check()
    expect(page.get_by_text("Listening",exact=True)).to_be_visible()
    learn=page.get_by_role("button",name="MIDI Learn",exact=True)
    stop=page.get_by_role("button",name="Stop Learning")
    mute=page.locator(".mute-button").first
    fader=page.locator(".channel-fader").first
    original=mute.get_attribute("aria-pressed")
    learn.click()
    held={"pointerId":19,"pointerType":"touch","isPrimary":True,"button":0}
    def held_event(kind):
        page.evaluate("""([kind,init])=>document.querySelector('.mute-button').dispatchEvent(
          new PointerEvent(kind,{...init,bubbles:true,cancelable:true}))""",[kind,held])
    held_event("pointerdown")
    stop.press("Enter")
    held_event("pointerup")
    held_event("click")
    expect(mute).to_have_attribute("aria-pressed",original)
    learn.click()
    page.evaluate("previewHost.calls.length=0")
    fader.click()
    page.evaluate("sendMidi(4,10)")
    mute.click()
    page.evaluate("sendMidi(7,90)")
    expect(mute).to_have_attribute("aria-pressed",original)
    assert page.evaluate("previewHost.calls.filter(c=>/^(channel|effect)\\.set/.test(c.method)).length")==0
    expect(page.get_by_text("2 targets",exact=True)).to_be_visible()
    stop.click()
    page.evaluate("sendMidi(7,127)")
    expect(mute).to_have_attribute("aria-pressed","true")
    expect(page.locator(".mute-button").nth(1)).to_have_attribute("aria-pressed","false")
    expect(fader).to_have_value("12")
    learn.click()
    mute.click()
    page.evaluate("sendMidi(8,0)")
    stop.click()
    warning=page.get_by_role("dialog",name="Shared MIDI targets")
    expect(warning).to_be_visible()
    warning.get_by_role("button",name="Back to mapping").click()
    page.get_by_role("button",name="Save mapping").click()
    warning.get_by_role("button",name="Add anyway").click()
    page.evaluate("sendMidi(8,0)")
    expect(mute).to_have_attribute("aria-pressed","false")
    page.evaluate("sendMidi(7,127)")
    expect(mute).to_have_attribute("aria-pressed","true")
    page.get_by_label("Mappings",exact=True).select_option(index=0)
    decision=page.get_by_label("Decision point (%)",exact=True)
    decision.fill("80")
    decision.press("Tab")
    page.evaluate("sendMidi(7,96)")
    expect(mute).to_have_attribute("aria-pressed","false")
    page.evaluate("sendMidi(7,103)")
    expect(mute).to_have_attribute("aria-pressed","true")
    gain_row=page.locator("fieldset.midi-target").first
    page.evaluate("previewHost.setChannelControls({gainLimit:true})")
    expect(gain_row.get_by_label("End",exact=True)).to_have_attribute("max","0")
    gain_row.get_by_label("Start",exact=True).fill("-12.345")
    gain_row.get_by_label("Start",exact=True).press("Tab")
    expect(gain_row.get_by_label("Start",exact=True)).to_have_value("-12.3")
    page.evaluate("previewHost.setChannelControls({gainLimit:false})")
    gain_row.get_by_label("Start",exact=True).fill("0")
    gain_row.get_by_label("Start",exact=True).press("Tab")
    gain_row.get_by_label("End",exact=True).fill("-30")
    gain_row.get_by_label("End",exact=True).press("Tab")
    page.evaluate("sendMidi(7,127)")
    expect(fader).to_have_value("-30")
    learn.click()
    page.evaluate("sendMidi(7,64)")
    send=page.locator('[data-midi-kind="send.level"]').first
    send.click()
    page.get_by_role("button",name="Next page").click()
    key=page.get_by_role("button",name="QA action",exact=True)
    key.click()
    expect(page.get_by_text("2 targets",exact=True)).to_be_visible()
    stop.click()
    page.evaluate("sendMidi(7,0)")
    page.evaluate("sendMidi(7,127)")
    expect(page.locator(".channel-fader").nth(1)).to_have_value("-19")
    expect(send).to_contain_text("6.0")
    page.evaluate("qaPortConnected(false)")
    expect(page.get_by_text("Disconnected",exact=True)).to_be_visible()
    page.evaluate("previewHost.calls.length=0;qaPortConnected(true)")
    expect(page.get_by_text("Listening",exact=True)).to_be_visible()
    assert page.evaluate("previewHost.calls.filter(c=>/^(channel|effect)\\.set/.test(c.method)).length")==0
    page.get_by_role("button",name="Save project",exact=True).click()
    page.wait_for_function("async()=> (await audcore.document.storage.get('surface.v1'))?.project.midiMappings?.[0]?.targets.length===4")
    saved=page.evaluate("async()=> (await audcore.document.storage.get('surface.v1')).project")
    load_project(saved)
    midi.click()
    expect(page.get_by_label("Mappings",exact=True).locator("option")).to_have_count(2)
    page.set_viewport_size({"width":680,"height":600})
    learn.click()
    expect(stop).to_be_in_viewport()
    stop.click()
    page.get_by_role("button",name="Delete mapping").click()
    expect(page.get_by_label("Mappings",exact=True).locator("option")).to_have_count(1)
    page.get_by_role("button",name="Close",exact=True).first.click()
    prev=mute.get_attribute("aria-pressed")
    mute.click()
    expect(mute).to_have_attribute("aria-pressed","false" if prev=="true" else "true")
    print("PASS: grouped warning, interleaved controls, ranges, linked switch, cross-page action, send, reconnect, save/import, narrow strip and removal")
    browser.close()
