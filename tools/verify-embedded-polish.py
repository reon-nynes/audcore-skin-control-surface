"""Embedded project workflow and the seven requested visual corrections."""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
from qa_surface import save_surface
failures=[]
with sync_playwright() as p:
 b=p.chromium.launch(channel='msedge',headless=True)
 def run(name,check):
  page=b.new_page(viewport={'width':1100,'height':750});page.set_default_timeout(4000);page.goto('http://127.0.0.1:54700/',wait_until='networkidle');frame=lambda:page.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
  try:check(page,frame);print('PASS '+name)
  except Exception as e:failures.append(name+': '+str(e));print('FAIL '+name+': '+str(e));page.screenshot(path='.runtime/embedded-polish-failure.png')
  finally:page.close()
 def storage(page,frame):
  page.get_by_role('button',name='Add button',exact=True).click();page.get_by_role('button',name='Done',exact=True).click();frame();page.keyboard.press('Control+s');page.wait_for_function('document.querySelector("#toolbar").getAttribute("aria-busy")!=="true"');project=page.evaluate('''async()=>{const {createEmbeddedStore}=await import('./project/embedded.mjs');return createEmbeddedStore(audcore.document.storage).load()}''');assert len(project['buttons'])==1;assert page.evaluate('previewHost.calls.filter(c=>c.method==="document.save").length')==1
  page.reload(wait_until='networkidle');frame();expect(page.locator('.surface-key')).to_have_count(1);page.keyboard.press('Control+o');frame();assert page.evaluate('previewHost.calls.some(c=>c.method==="document.open")');page.keyboard.press('Control+n');frame();expect(page.locator('.surface-key')).to_have_count(0);assert page.locator('#status').inner_text()==''
 def scroll(page,frame):
  node=page.locator('.routing-divider').first;a=node.bounding_box();page.mouse.move(a['x']+12,a['y']+2);page.mouse.down()
  for delta in [-220,-100,0,130,200]:
   page.mouse.move(a['x']+12,a['y']+delta,steps=3)
   result=page.locator('.channel-strip').evaluate_all('es=>es.flatMap(e=>["fx","send"].map(k=>{const r=e.querySelector(`.${k}-list`),c=e.querySelector(`.${k}-content`),insert=r.querySelector(`.${k}-empty`)?.offsetHeight||0;return {k,available:r.clientHeight,actual:c.offsetHeight+insert,scroll:r.scrollHeight}}))')
   assert all(r['scroll']<=r['available']+1 for r in result if r['actual']<=r['available']),result
  page.mouse.up();frame();footer=page.locator('.channel-footer').first;assert footer.evaluate('e=>{const r=e.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest(".channel-footer")===e}')
 def hover(page,frame):
  row=page.locator('.send-row').first;label=row.locator('.send-name');z=row.bounding_box();page.mouse.move(z['x']+20,z['y']+10);full=label.bounding_box()['width'];assert row.locator('.send-level').evaluate('e=>getComputedStyle(e).opacity')=='0';assert full>z['width']*.65
  page.mouse.move(z['x']+z['width']*.8,z['y']+10);assert row.locator('.send-level').evaluate('e=>getComputedStyle(e).opacity')=='1';assert label.bounding_box()['width']<full*.7
  effect=page.locator('.effect-row').first;page.mouse.move(1000,600);before=effect.evaluate('e=>getComputedStyle(e).backgroundColor');effect.locator('.effect-name').hover();after=effect.evaluate('e=>getComputedStyle(e).backgroundColor');assert before!=after
 def appearance(page,frame):
  page.evaluate('previewHost.patch({appearance:{scale:1,theme:"light"}})');frame();assert page.evaluate('getComputedStyle(document.documentElement).colorScheme')=='light';assert page.evaluate('getComputedStyle(document.documentElement).backgroundColor')=='rgb(231, 233, 236)'
  page.evaluate('previewHost.patch({appearance:{scale:1,theme:"dark"}})');frame();assert page.evaluate('getComputedStyle(document.documentElement).colorScheme')=='dark'
  svg=page.get_by_role('button',name='Audcore settings',exact=True).locator('svg');box=svg.evaluate('e=>{const b=e.querySelector("path").getBBox();return {x:b.x+b.width/2,y:b.y+b.height/2}}');assert abs(box['x']-12)<.02 and abs(box['y']-12)<.02
  assert page.get_by_role('button',name='Open project',exact=True).locator('svg').count()==1;assert page.get_by_role('button',name='Save project',exact=True).locator('svg').count()==1
 def notice(page,frame):
  for size in [{'width':1100,'height':750},{'width':320,'height':240}]:
   page.set_viewport_size(size);page.evaluate('previewHost.notify({level:"recording_saved",name:"Saved recording.wav",token:12})');frame();box=page.locator('#notices').bounding_box();assert abs(box['x']+box['width']/2-size['width']/2)<.6
 def keys(page,frame):
  page.keyboard.press('Control+z');page.keyboard.press('Control+y');page.keyboard.press('Control+Shift+z');page.keyboard.press('Control+p');frame();methods=page.evaluate('previewHost.calls.map(c=>c.method)');assert 'history.undo' not in methods and 'history.redo' not in methods and 'performance.open' in methods
  page.get_by_role('button',name='Add button',exact=True).click();field=page.get_by_label('Button text',exact=True);field.fill('Text edit');before=page.evaluate('previewHost.calls.length');field.press('Control+z');assert page.evaluate('previewHost.calls.length')==before,'text undo must stay in the field'
  page.evaluate('document.dispatchEvent(new KeyboardEvent("keydown",{key:"s",ctrlKey:true,repeat:true,bubbles:true,cancelable:true}))');frame();assert not page.evaluate('previewHost.calls.some(c=>c.method==="document.save")'),'held shortcuts must not repeat native commands'
  field.press('Control+s');page.wait_for_function('document.querySelector("#toolbar").getAttribute("aria-busy")!=="true"');assert page.evaluate('previewHost.calls.filter(c=>c.method==="document.save").length')==1
 run('native Save/Open/New shortcuts and embedded reload',storage);run('no filler scrollbars during splitter movement; footer stays reachable',scroll);run('full send label until right-half hover and row-wide name highlight',hover);run('live light/dark theme, centered cog and native file icons',appearance);run('recording notice centered at normal and minimum size',notice);run('native history and performance shortcuts',keys);b.close()
assert not failures,'\n'.join(failures)
