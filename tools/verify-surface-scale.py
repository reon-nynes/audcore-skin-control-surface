"""Internal button scaling remains separate from Audcore panel geometry."""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
 b=p.chromium.launch(channel='msedge',headless=True)
 page=b.new_page(viewport={'width':1200,'height':820})
 page.set_default_timeout(3000)
 page.goto('http://127.0.0.1:54700/',wait_until='networkidle')
 frame=lambda:page.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
 project=page.evaluate('''async()=>{const {createProject,createButton}=await import('./project/model.mjs'),{normalizeState}=await import('./host/adapter.mjs');const p=createProject(normalizeState(previewHost.getState(),1,1));p.panel.mode='floating';p.panel.floating={x:40,y:40,width:360,height:375};p.panel.columns=3;p.assets['scale-icon']={mime:'image/png',encoding:'base64',data:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/5ZcAAAAASUVORK5CYII='};p.buttons=Array.from({length:6},(_,i)=>({...createButton(),text:'Scale '+i,icon:'scale-icon',display:'icon-and-text'}));return p}''')
 file=Path('.runtime/scale-matrix.audctl')
 def load(scale):
  project['panel']['scale']=scale
  file.write_text(json.dumps(project),encoding='utf-8')
  page.locator('#toolbar input[type=file]').set_input_files(str(file.resolve()))
  frame()
 def bounds(selector):return page.locator(selector).first.bounding_box()
 def style(selector,prop):return page.locator(selector).first.evaluate('(e,p)=>getComputedStyle(e).getPropertyValue(p)',prop)
 page.evaluate('audcore.appearance.setScale(1)');frame()
 samples={}
 for scale in [.5,1,2]:
  load(scale)
  samples[scale]={'panel':bounds('#panel'),'header':bounds('.panel-header .icon-button'),'key':bounds('.surface-key'),'text':style('.key-text','font-size'),'icon':style('.key-icon','width')}
 base=samples[1]
 for scale in [.5,2]:
  sample=samples[scale]
  assert abs(sample['panel']['width']-base['panel']['width'])<.2 and abs(sample['panel']['height']-base['panel']['height'])<.2,(scale,sample,base)
  assert abs(sample['header']['width']-base['header']['width'])<.2,(scale,sample,base)
  assert abs(sample['key']['width']-base['key']['width'])<.2 and abs(sample['key']['height']-base['key']['height'])<.2,(scale,sample,base)
  assert abs(float(sample['text'].replace('px',''))/float(base['text'].replace('px',''))-scale)<.05,(scale,sample,base)
  assert abs(float(sample['icon'].replace('px',''))/float(base['icon'].replace('px',''))-scale)<.05,(scale,sample,base)
 load(2)
 body=page.locator('.panel-body')
 assert body.evaluate('e=>e.scrollWidth===e.clientWidth&&e.scrollHeight===e.clientHeight'),'fitting content should not scroll at 2x internal scale'
 project['panel']['columns']=1;project['panel']['floating']['height']=160;load(2)
 assert body.evaluate('e=>e.scrollHeight>e.clientHeight'),'content taller than the panel minimum should scroll vertically'
 toggle_button=page.evaluate("async()=>{const {createButton}=await import('./project/model.mjs');return {...createButton('toggle'),id:'scale-toggle',text:'Toggle',display:'text'}}");project['buttons']=[toggle_button];project['panel']['columns']=1;project['panel']['scale']=.5;project['panel']['floating']['height']=102;load(.5)
 assert body.evaluate('e=>e.scrollHeight>e.clientHeight'),'toggle label minimum should scroll rather than clip'
 label=page.locator('.key-text').first;assert label.evaluate('e=>e.clientHeight+1>=parseFloat(getComputedStyle(e).fontSize)*1.4'),'scrolled toggle label must retain its full line height'
 project['panel']['floating']['height']=110;load(.5)
 assert body.evaluate('e=>e.scrollHeight===e.clientHeight'),'toggle minimum that fits should not scroll'
 assert label.evaluate('e=>e.clientHeight+1>=parseFloat(getComputedStyle(e).fontSize)*1.4'),'fitting toggle label must retain its full line height'
 project['panel']['columns']=3;project['panel']['floating']['height']=375;load(1)
 page.evaluate('audcore.appearance.setScale(2)');frame()
 global_panel=bounds('#panel');global_header=bounds('.panel-header .icon-button')
 assert abs(global_panel['width']/base['panel']['width']-2)<.05,(global_panel,base['panel'])
 assert abs(global_header['width']/base['header']['width']-2)<.05,(global_header,base['header'])
 load(2)
 page.get_by_role('button',name='Edit surface',exact=True).click();frame()
 handle=page.locator('.key-resize').first;box=handle.bounding_box();row=page.locator('.key-wrap').first.bounding_box();host_scale=float(page.locator('#panel').evaluate("e=>parseFloat(getComputedStyle(e).getPropertyValue('--ui-scale'))||1"));step=row['height']+6*host_scale;page.mouse.move(box['x']+box['width']/2,box['y']+box['height']/2);page.mouse.down();page.mouse.move(box['x']+box['width']/2,box['y']+box['height']/2+step,steps=6);page.mouse.up();frame()
 assert page.locator('.key-wrap').first.evaluate("e=>e.style.gridRow.endsWith('span 2')")
 assert page.locator('#status').inner_text()==''
 page.screenshot(path='.runtime/surface-scale-preview.png')
 print('PASS internal 50/100/200%, fixed cell geometry, text/icon scale, minimum-height scrolling and combined-scale resize')
 b.close()
