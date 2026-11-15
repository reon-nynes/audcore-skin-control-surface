"""Native polish regressions against the explicit local fixture bridge."""
import json,re
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
with sync_playwright() as p:
 b=p.chromium.launch(channel='msedge',headless=True)
 try:
  page=b.new_page(viewport={'width':1100,'height':750});page.goto('http://127.0.0.1:54700/',wait_until='networkidle');frame=lambda:page.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');frame()
  bar=page.locator('#toolbar').bounding_box();work=page.locator('#workspace').bounding_box();assert bar['height']>700 and bar['width']<65 and work['x']>0 and work['y']==0,(bar,work)
  assert page.locator('.sample-rate').count()==1
  assert page.locator('#toolbar [aria-label="Edit surface"]').count()==0
  page.get_by_role('button',name='Add button',exact=True).click();page.get_by_role('button',name='Done',exact=True).click();frame();assert page.locator('.fx-list select').count()==0
  expect(page.locator('.key-state')).to_have_text('Off')
  col=page.get_by_label('Columns per row',exact=True);col.fill('4');col.press('Enter');frame();assert page.locator('.button-grid').evaluate('e=>getComputedStyle(e).gridTemplateColumns.split(" ").length')==4
  print('PASS vertical sidebar, audio info, tile-only edit, columns and toggle lamp')
  # A hover cue is a single fixed object and does not move or duplicate FX rows.
  strip=page.locator('.channel-strip').nth(1);source=strip.locator('.effect-name').first;target=strip.locator('.effect-row').nth(1)
  before=strip.locator('.effect-row').evaluate_all('es=>es.map(e=>e.getBoundingClientRect().y)');a=source.bounding_box();z=target.bounding_box();page.mouse.move(a['x']+20,a['y']+8);page.mouse.down();page.mouse.move(z['x']+20,z['y']+z['height']-2,steps=8)
  assert page.locator('.mixer-drop-cue:visible').count()==1 and page.locator('.mixer-drag-ghost').count()==0
  assert strip.locator('.effect-row').evaluate_all('es=>es.map(e=>e.getBoundingClientRect().y)')==before
  page.mouse.up();frame();assert strip.locator('.effect-row').count()==3
  sends=strip.locator('.send-list');assert sends.evaluate('e=>{const rows=[...e.children];const plus=rows.findIndex(e=>e.classList.contains("add-send"));return rows[plus+1]?.classList.contains("send-row")}')
  print('PASS one non-layout drag cue, stable occupied insertion and adjacent send +')
  # Native track settings and true host visibility.
  page.locator('.channel-footer').first.click();assert page.evaluate('previewHost.calls.at(-1).method')=='menu.openChannelSettings'
  page.get_by_role('button',name='Tracks',exact=True).click();check=page.locator('.shell-popover input[type=checkbox]').first;check.uncheck();frame();assert page.evaluate('previewHost.calls.some(c=>c.method==="channel.setHidden"&&c.value===true)');assert page.locator('.channel-strip').count()==8;page.locator('.shell-popover input[type=checkbox]').first.check();frame()
  page.get_by_role('button',name='Layout settings',exact=True).click();page.get_by_role('button',name='Add spacer',exact=True).click();page.get_by_label('Spacer width',exact=True).select_option('0.25');frame();assert abs(page.locator('.mixer-spacer').bounding_box()['width']-110*.25*.75)<.2
  print('PASS direct settings, synced visibility and configurable spacer fraction')
  page.get_by_role('button',name='Close settings',exact=True).click();page.evaluate('''()=>{const raw=previewHost.getState();raw.channels[1].mute_group='A1';raw.channels[1].recording_group='A2';raw.channels[0].sends[0].level_db=3.299999952;previewHost.patch({channels:raw.channels});}''');frame()
  assert 'A1' in page.locator('.channel-link').nth(1).inner_text() and 'A2' in page.locator('.channel-link').nth(1).inner_text()
  assert page.locator('.record-button svg').count()==9
  page.locator('.record-button').first.click(button='right');assert page.evaluate('previewHost.calls.at(-1).method')=='menu.openRecording'
  level=page.locator('.send-level').first;level.click();edit=page.locator('.send-level-input');expect(edit).to_have_value('3.3');edit.fill('3.46');edit.press('Enter');frame();assert page.evaluate('previewHost.calls.filter(c=>c.method==="channel.setSendLevel").at(-1).value')==3.5
  dot=page.locator('.effect-dot').first;normal=dot.evaluate('e=>getComputedStyle(e).backgroundColor');dot.hover();hover=dot.evaluate('e=>getComputedStyle(e).backgroundColor');assert normal!=hover and hover!='rgb(54, 54, 54)'
  print('PASS native groups, REC glyph/context, decimal entry and color-preserving hover')
  page.evaluate('previewHost.notify({type:"recording_saved",name:"Test recording.wav",token:"qa-recording"})')
  notice=page.locator('#notices');expect(notice).to_contain_text('Test recording.wav');page.get_by_role('button',name='Show folder',exact=True).click();assert page.evaluate('previewHost.calls.at(-1).method')=='recording.revealSaved';expect(notice).to_be_hidden(timeout=8000)
  print('PASS saved recording notice, native reveal and timed dismissal')
  page.set_viewport_size({'width':320,'height':240});frame();assert page.locator('#toolbar').evaluate('e=>e.scrollHeight>e.clientHeight');page.locator('#toolbar').evaluate('e=>e.scrollTop=e.scrollHeight');expect(page.get_by_role('button',name='Close audcore window',exact=True)).to_be_visible()
  assert page.locator('#status').inner_text()==''
  page.set_viewport_size({'width':1100,'height':750});frame();page.screenshot(path='.runtime/native-refinement.png')
  print('PASS compact sidebar controls remain reachable')
 finally:b.close()
