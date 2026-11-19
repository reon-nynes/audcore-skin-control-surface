from qa_surface import save_surface
"""Mixer regressions against explicit development bridge, never packaged."""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
with sync_playwright() as p:
 b=p.chromium.launch(channel='msedge',headless=True)
 try:
  page=b.new_page(viewport={'width':1100,'height':750})
  page.goto('http://127.0.0.1:54700/',wait_until='networkidle')
  strips=page.locator('.channel-strip')
  widths=strips.evaluate_all('es=>es.map(e=>e.getBoundingClientRect().width)')
  assert max(widths)-min(widths)<.1 and abs(widths[0]-82.5)<.1,widths
  assert page.locator('.channel-link').count()==strips.count()
  assert page.locator('.channel-strip:has(.fx-content .fx-empty .add-effect)').count()==strips.count()
  assert page.locator('.channel-strip:has(.send-list .add-send)').count()==strips.count()
  print('PASS equal widths, calibrated baseline, default link/add controls')
  page.evaluate('document.addEventListener("contextmenu",e=>window.__prevented=e.defaultPrevented)')
  strips.first.locator('.gain-value').click(button='right')
  assert page.evaluate('previewHost.calls.at(-1).method')=='menu.openChannel'
  page.locator('#mixer').dispatch_event('contextmenu',{'clientX':5,'clientY':5,'button':2})
  assert page.evaluate('previewHost.calls.at(-1).method')=='menu.openAddChannel'
  page.locator('#toolbar').dispatch_event('contextmenu',{'button':2})
  assert page.evaluate('window.__prevented')
  print('PASS native context routes and browser context suppression')
  page.evaluate('''()=>{const r=previewHost.getState();r.channels[0].muted=true;r.channels[0].rack[0].offline=true;previewHost.patch({channels:r.channels});}''')
  expect(strips.first).to_have_class(__import__('re').compile('muted'))
  expect(strips.first.locator('.effect-row').first).to_have_class(__import__('re').compile('offline'))
  assert strips.first.locator('.effect-stop').count()==1
  page.evaluate('previewHost.meters([{id:0,peak:.5,peak_l:.5,peak_r:.4,rms:.1}])')
  page.wait_for_function('Number(document.querySelector(".meter-rms").dataset.rms)===.1')
  assert page.locator('.meter-rms-fill').first.evaluate('e=>parseFloat(e.style.height)')>0
  print('PASS muted/offline presentation and distinct RMS/peak data')
  source=strips.nth(1).locator('.effect-name').first
  # Move first FX across another effect into empty slot; pointer drag has no HTML ghost/text selection.
  target=strips.nth(1).locator('[data-drop-kind=effect][data-slot="5"]')
  before=page.evaluate('previewHost.calls.filter(c=>c.method==="effect.move").length')
  a=source.bounding_box();z=target.bounding_box()
  page.mouse.move(a['x']+20,a['y']+8);page.mouse.down();page.mouse.move(z['x']+20,z['y']+8,steps=10);page.mouse.up()
  page.wait_for_function('(before)=>previewHost.calls.filter(c=>c.method==="effect.move").length>before',arg=before)
  assert page.evaluate('getSelection().toString()')==''
  page.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
  # A move through an empty cell does not change chain order.
  source=strips.nth(1).locator('.effect-name').first;target=strips.nth(1).locator('[data-drop-kind=effect][data-slot="0"]')
  moves=page.evaluate('previewHost.calls.filter(c=>c.method==="effect.move").length')
  a=source.bounding_box();z=target.bounding_box();page.mouse.move(a['x']+20,a['y']+8);page.mouse.down();page.mouse.move(z['x']+20,z['y']+8,steps=8);page.mouse.up();page.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
  assert page.evaluate('previewHost.calls.filter(c=>c.method==="effect.move").length')==moves
  # Copy current first FX into another track.
  source=strips.nth(1).locator('.effect-name').first;target=strips.nth(2).locator('[data-drop-kind=effect]').first
  a=source.bounding_box();z=target.bounding_box();assert a and z,(source.count(),target.count(),page.locator('#status').inner_text(),page.locator('.fx-list').evaluate_all('es=>es.map(e=>({h:e.clientHeight,html:e.innerHTML.slice(0,100)}))'));page.mouse.move(a['x']+20,a['y']+8);page.mouse.down();page.mouse.move(z['x']+20,z['y']+8,steps=10);page.mouse.up()
  page.wait_for_function('previewHost.calls.some(c=>c.method==="effect.copyTo")')
  print('PASS FX chain reorder and cross-track instance copy via pointer drag')
  # Send right half displays level on hover; drag writes an absolute value.
  level=page.locator('.send-level').first;level.hover();expect(level).to_be_visible()
  a=level.bounding_box();page.mouse.move(a['x']+10,a['y']+8);page.mouse.down();page.mouse.move(a['x']+30,a['y']+8,steps=5);page.mouse.up()
  page.wait_for_function('previewHost.calls.some(c=>c.method==="channel.setSendLevel")')
  page.locator('.send-enable').first.click();page.wait_for_function('previewHost.calls.some(c=>c.method==="channel.setSendEnabled")')
  # Wait for queued reconciliation, then measure both controls in one DOM frame.
  page.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
  dot,fx=page.evaluate("""() => ['.send-enable','.effect-dot:not(.send-enable)'].map(sel => document.querySelector(sel).getBoundingClientRect().toJSON())""")
  assert abs(dot['width']-fx['width'])<.1 and abs(dot['height']-fx['height'])<.1
  print('PASS hover/drag send level and matching enable dot')
  # Divider persisted through export; resize all channel boundaries together.
  page.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
  a=page.locator('.routing-divider').first.bounding_box();page.mouse.move(a['x']+20,a['y']+2);page.mouse.down();page.mouse.move(a['x']+20,a['y']-30,steps=5);page.mouse.up()
  out=Path('.runtime/mixer-preview.audctl');saved=save_surface(page,out)
  assert saved['mixer']['fxRatio']!=.72
  # Track footer drag changes host order, including hidden channel order guards.
  a=strips.nth(1).locator('.channel-footer').bounding_box();z=strips.first.locator('.channel-footer').bounding_box()
  page.mouse.move(a['x']+20,a['y']+8);page.mouse.down();page.mouse.move(z['x']+20,z['y']+8,steps=10);page.mouse.up()
  page.wait_for_function('previewHost.calls.some(c=>c.method==="channel.setOrder")')
  assert page.evaluate('getSelection().toString()')==''
  print('PASS shared divider persistence and track pointer reorder')
  # Keyboard alternatives invoke the same guarded native operations.
  page.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
  before=page.evaluate('previewHost.calls.filter(c=>c.method==="channel.setOrder").length')
  page.locator('.channel-footer').first.press('Alt+ArrowRight')
  page.wait_for_function('(before)=>previewHost.calls.filter(c=>c.method==="channel.setOrder").length>before',arg=before)
  print('PASS keyboard alternative for track ordering')
  page.screenshot(path='.runtime/mixer-preview.png')
 except Exception:
  page.screenshot(path='.runtime/mixer-failure.png')
  print(page.locator('#status').inner_text())
  raise
 finally:b.close()
