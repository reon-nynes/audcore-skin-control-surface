"""Physical panel bounds and icon sizes across independent/global scale combinations."""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
 b=p.chromium.launch(channel='msedge',headless=True);page=b.new_page(viewport={'width':320,'height':240});page.goto('http://127.0.0.1:54700/',wait_until='networkidle');frame=lambda:page.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
 project=page.evaluate('''async()=>{const {createProject}=await import('./project/model.mjs'),{normalizeState}=await import('./host/adapter.mjs');return createProject(normalizeState(previewHost.getState(),1,1));}''');file=Path('.runtime/scale-matrix.audctl');count=0
 for globalScale in [.75,1,2]:
  page.evaluate('s=>audcore.appearance.setScale(s)',globalScale);frame()
  for scale in [.5,1,2]:
   for mode in ['docked','floating','fullscreen']:
    project['panel']['scale']=scale;project['panel']['mode']=mode;file.write_text(json.dumps(project));page.locator('#toolbar input[type=file]').set_input_files(str(file.resolve()));frame();w=page.locator('#workspace').bounding_box();a=page.locator('#panel').bounding_box();assert a['x']>=w['x']-.8 and a['y']>=w['y']-.8 and a['x']+a['width']<=w['x']+w['width']+.8 and a['y']+a['height']<=w['y']+w['height']+.8,(globalScale,scale,mode,w,a)
    icon=page.locator('.panel-header .icon-button svg').first.bounding_box();assert abs(icon['width']-28*.75*scale)<.2,(globalScale,scale,mode,icon)
    count+=1
 print(f'PASS {count} combinations at320x240: global75/100/200%, panel50/100/200%, all three modes');b.close()
