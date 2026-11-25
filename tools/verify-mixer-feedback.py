"""Follow-up regressions for native-style insertion and send editing."""
import json
from playwright.sync_api import sync_playwright,expect
with sync_playwright() as p:
 b=p.chromium.launch(channel='msedge',headless=True)
 try:
  page=b.new_page(viewport={'width':1100,'height':750});page.goto('http://127.0.0.1:54700/',wait_until='networkidle')
  frame=lambda:page.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
  frame();fx=page.locator('.effect-name').first;fx.click();assert page.evaluate('previewHost.calls.filter(c=>c.method==="effect.openEditor").length')==0;fx.dblclick();assert page.evaluate('previewHost.calls.filter(c=>c.method==="effect.openEditor").length')==1
  print('PASS FX opens only on double click')
  strip=page.locator('.channel-strip').nth(1);source=strip.locator('.effect-name').first;target=strip.locator('.effect-row').nth(1);a=source.bounding_box();z=target.bounding_box();page.mouse.move(a['x']+20,a['y']+8);page.mouse.down();page.mouse.move(z['x']+20,z['y']+z['height']-2,steps=8);assert page.locator(".mixer-drop-cue:visible").get_attribute("data-kind")=="insert";page.mouse.up();frame();assert page.evaluate('previewHost.calls.some(c=>c.method==="effect.move")')
  print('PASS occupied FX rows show insertion lines and reorder the chain')
  a=page.locator('.channel-footer').nth(1).bounding_box();z=page.locator('.channel-strip').first.bounding_box();page.mouse.move(a['x']+20,a['y']+8);page.mouse.down();page.mouse.move(z['x']+2,z['y']+30,steps=8);assert page.locator('.mixer-drop-cue:visible').get_attribute('data-kind')=='track';assert page.locator('.channel-strip.drop-target').count()==0;page.mouse.up();frame()
  print('PASS track edges show a line instead of a box')
  multi = page.evaluate('previewHost.getState().channels.find(c => c.sends.length > 1).chain_uuid')
  strip = page.locator(f'.channel-strip[data-channel="{multi}"]')
  a = strip.locator('.send-name').first.bounding_box()
  z = strip.locator('.send-row').last.bounding_box()
  page.mouse.move(a['x'] + 20, a['y'] + 8)
  page.mouse.down()
  page.mouse.move(z['x'] + 20, z['y'] + z['height'] - 2, steps=8)
  page.mouse.up()
  frame()
  assert page.evaluate('previewHost.calls.some(c => c.method === "channel.moveSend")')
  print('PASS sends drop at the bottom edge of the last row')
  single=page.evaluate('previewHost.getState().channels.find(c=>c.id===0).chain_uuid');singleStrip=page.locator(f'.channel-strip[data-channel="{single}"]');level=singleStrip.locator('.send-level').first;level.hover();a=level.bounding_box();page.mouse.move(a['x']+10,a['y']+8);page.mouse.down();page.mouse.move(a['x']+500,a['y']+8,steps=8);page.mouse.up();frame();assert page.evaluate('previewHost.calls.filter(c=>c.method==="channel.setSendLevel").at(-1).value')==6
  level=singleStrip.locator('.send-level').first;level.click();edit=page.locator('.send-level-input');expect(edit).to_be_focused();before=page.evaluate('previewHost.calls.filter(c=>c.method==="channel.setSendLevel").length');edit.fill('-18');assert page.evaluate('previewHost.calls.filter(c=>c.method==="channel.setSendLevel").length')==before;edit.press('Enter');frame();assert page.evaluate('previewHost.calls.filter(c=>c.method==="channel.setSendLevel").at(-1).value')==-18
  print('PASS send drag clamps to native bounds; click waits for typed input')
  page.locator('.channel-link').first.click();assert page.evaluate('previewHost.calls.at(-1).method')=='menu.openLinkSettings'
  page.evaluate("""()=>{audcore.menu.openAddSend=async(id)=>{previewHost.calls.push({method:'menu.openAddSend'});const raw=previewHost.getState(),c=raw.channels.find(c=>c.id===id);c.sends.push({id:'replacement-send',dest:{kind:'chain',id:2},level_db:0,enabled:true,tap:2});previewHost.patch({channels:raw.channels});};}""")
  singleStrip.locator('.send-name').first.click(position={'x':5,'y':5});frame();sends=page.evaluate('previewHost.getState().channels.find(c=>c.id===0).sends');assert len(sends)==1 and sends[0]['id']=='replacement-send' and sends[0]['dest']['id']==2 and sends[0]['level_db']==-18,sends
  assert page.locator('#status').inner_text()==''
  print('PASS link opens native selector; send selector replaces the route and preserves level')
 finally:b.close()
