"""Original sidebar, canonical mixer boundaries, empty-area gestures and independent surface scale."""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
errors=[]
with sync_playwright() as p:
 b=p.chromium.launch(channel='msedge',headless=True)
 def run(name,test):
  page=b.new_page(viewport={'width':1100,'height':750});page.goto('http://127.0.0.1:54700/',wait_until='networkidle');frame=lambda:page.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
  try:test(page,frame);print('PASS '+name)
  except Exception as e:errors.append(name+': '+str(e));print('FAIL '+name+': '+str(e))
  finally:page.close()
 def export(page):
  with page.expect_download() as dl:page.get_by_role('button',name='Export',exact=True).click()
  file=Path('.runtime/sidebar-export.audctl');dl.value.save_as(file);return json.loads(file.read_text())
 def drag(page,source,x,y):
  a=source.bounding_box();page.mouse.move(a['x']+a['width']/2,a['y']+a['height']/2);page.mouse.down();page.mouse.move(x,y,steps=8)
 def sidebar(page,frame):
  assert page.locator('#toolbar [aria-label="Audcore menu"] circle').count()==3
  assert page.locator('#toolbar [aria-label="Add channel"] svg').count()==1
  assert page.locator('.audio-buffer').inner_text().endswith('f');assert page.locator('.audio-latency').inner_text().endswith('ms')
  for label in ['Tracks','Import','Export']:assert page.get_by_role('button',name=label,exact=True).locator('svg').count()==1
  assert page.locator('.sample-rate').inner_text().splitlines()[0].endswith('kHz')
  a=page.get_by_role('button',name='Audcore settings',exact=True).locator('svg').bounding_box();z=page.locator('.panel-header .icon-button svg').first.bounding_box();assert abs(a['width']-z['width'])<.2
 def latency(page,frame):
  page.evaluate('''()=>{const s=previewHost.getState();s.audio.sampleRate=48000;s.channels[0].fxBypass=false;s.channels[0].rack[0].bypass=false;s.effectInfo={...s.effectInfo,1:{latencySamples:480}};previewHost.patch({audio:s.audio,channels:s.channels,effectInfo:s.effectInfo});}''');frame();label=page.locator('.channel-strip').first.locator('.fx-delay');assert label.inner_text()=='10ms';assert 'high' in label.get_attribute('class')
  page.evaluate('''()=>{const s=previewHost.getState();s.effectInfo[1].latencySamples=24;previewHost.patch({effectInfo:s.effectInfo});}''');frame();assert label.inner_text()=='0.5ms'
 def blank(page,frame):
  page.locator('.fx-empty:not(:has(button))').first.click(position={'x':3,'y':4});frame();n=page.evaluate('previewHost.calls.filter(c=>c.method==="window.startDrag").length');assert n==1,'empty FX cell should drag window'
  page.locator('.panel-body').click(position={'x':10,'y':100});frame();assert page.evaluate('previewHost.calls.filter(c=>c.method==="window.startDrag").length')==n+1,'docked panel background should drag window'
  page.locator('.send-empty').first.click(position={'x':2,'y':4});frame();assert page.evaluate('previewHost.calls.filter(c=>c.method==="window.startDrag").length')==n+2
  edge=page.locator('.channel-strip').first.bounding_box();page.mouse.click(edge['x']+edge['width']-.4,edge['y']+200);frame();assert page.evaluate('previewHost.calls.filter(c=>c.method==="window.startDrag").length')==n+3,'track border/gap should move window'
 def boundary(page,frame):
  page.locator('#mixer').evaluate('e=>e.style.columnGap="320px"');frame();source=page.locator('.channel-footer').nth(2);first=page.locator('.channel-strip').nth(0).bounding_box();second=page.locator('.channel-strip').nth(1).bounding_box();drag(page,source,first['x']+first['width']-3,first['y']+100);a=page.locator('.mixer-drop-cue:visible').bounding_box();source.dispatch_event('pointercancel');page.mouse.up();frame();source=page.locator('.channel-footer').nth(2);drag(page,source,second['x']+3,second['y']+100);z=page.locator('.mixer-drop-cue:visible').bounding_box();assert abs(a['x']-z['x'])<.2,'right of first and left of second must resolve to identical boundary';page.mouse.up();frame()
 def spacer(page,frame):
  page.get_by_role('button',name='Layout settings',exact=True).click();page.get_by_role('button',name='Add spacer',exact=True).click();page.get_by_role('button',name='Close settings',exact=True).click();frame();s=page.locator('.mixer-spacer');s.click(position={'x':2,'y':20});frame();assert page.evaluate('previewHost.calls.some(c=>c.method==="window.startDrag")'),'main spacer area should move application';z=page.locator('.channel-strip').nth(1).bounding_box();drag(page,s.locator('.spacer-handle'),z['x']+2,z['y']+100);page.mouse.up();frame();project=export(page);target=page.evaluate('previewHost.getState().channels[1].chain_uuid');assert project['mixer']['spacers'][0]['beforeChannel']==target;assert not page.evaluate('previewHost.calls.some(c=>c.method==="channel.setOrder")'),'spacer drop must not change audio order'
 def scale(page,frame):
  initial=page.locator('.panel-header .icon-button svg').first.bounding_box()['width'];page.evaluate('audcore.appearance.setScale(2)');frame();assert abs(page.locator('.panel-header .icon-button svg').first.bounding_box()['width']-initial)<.2,'panel icon size must be independent of global scale'
  page.get_by_role('button',name='Layout settings',exact=True).click();field=page.get_by_label('Surface scale (%)',exact=True);field.fill('125');field.press('Tab');frame();page.get_by_role('button',name='Close settings',exact=True).click();frame();assert abs(page.locator('.panel-header .icon-button svg').first.bounding_box()['width']-initial*1.25)<.2
  assert export(page)['panel']['scale']==1.25
  work=page.locator('#workspace').bounding_box();expect(page.locator('.dock-divider')).to_have_attribute('aria-valuemax',str(page.evaluate('document.querySelector("#workspace").clientWidth*1.5/(.75*1.25)')))
  handle=page.locator('.dock-divider');a=handle.bounding_box();before=page.locator('#panel').bounding_box()['width'];drag(page,handle,a['x']+a['width']/2-30,a['y']+40);page.mouse.up();frame();assert abs(page.locator('#panel').bounding_box()['width']-before-30)<2,'dock resize must use panel scale'
 run('original sidebar glyphs, audio readouts and shared icon size',sidebar);run('FX delay and inclusive ten millisecond warning',latency);run('empty mixer/send/panel areas move native window',blank);run('canonical shared track insertion boundary',boundary);run('spacer body/window and bottom/reorder gestures',spacer);run('independent portable panel scale and physical resize',scale)
 b.close()
assert not errors,'\n'.join(errors)
