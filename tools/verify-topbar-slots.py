"""Top toolbar, direct panel gestures and contiguous slot edits in the preview bridge."""
import json
from playwright.sync_api import sync_playwright,expect
failures=[]
with sync_playwright() as p:
 b=p.chromium.launch(channel='msedge',headless=True)
 def run(name,test):
  page=b.new_page(viewport={'width':1100,'height':750});page.set_default_timeout(2500);page.goto('http://127.0.0.1:54700/',wait_until='networkidle');frame=lambda:page.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
  try:test(page,frame);print('PASS '+name)
  except Exception as e:failures.append(name+': '+str(e));print('FAIL '+name+': '+str(e))
  finally:page.close()
 def fixture(page,mode='docked'):
  data=page.evaluate('''async(mode)=>{const {normalizeState}=await import('./host/adapter.mjs'),{createProject,createButton}=await import('./project/model.mjs'),{reconcileMixer}=await import('./mixer/model.mjs');const p=reconcileMixer(createProject(normalizeState(previewHost.getState(),1,1)),normalizeState(previewHost.getState(),1,1));p.panel.mode=mode;p.panel.columns=2;p.panel.dockWidth=480;p.panel.floating={x:40,y:40,width:480,height:500};p.buttons=Array.from({length:3},(_,i)=>({...createButton(),text:'Key '+i}));return p}''',mode)
  page.locator('#toolbar input[type=file]').set_input_files({'name':'case.audctl','mimeType':'application/json','buffer':json.dumps(data).encode()});return data
 def toolbar(page,frame):
  bar=page.locator('#toolbar').bounding_box();work=page.locator('#workspace').bounding_box();assert bar['width']>1000 and bar['height']<65 and work['y']>=bar['y']+bar['height']-.5
  labels=['Audcore menu','New project','Open project','Save project','Undo','Redo','Control surface','Tracks'];xs=[page.get_by_role('button',name=s,exact=True).bounding_box()['x'] for s in labels];assert xs==sorted(xs)
  assert page.locator('.sample-rate').bounding_box()['x']>800
  page.get_by_role('button',name='Undo',exact=True).click();page.get_by_role('button',name='Redo',exact=True).click();assert page.evaluate('previewHost.calls.slice(-2).map(c=>c.method)')==['history.undo','history.redo']
  page.get_by_role('button',name='Control surface',exact=True).click();expect(page.locator('#panel')).to_be_hidden();page.keyboard.press('Control+s');page.wait_for_function('document.querySelector("#toolbar").getAttribute("aria-busy")!=="true"');page.reload(wait_until='networkidle');expect(page.locator('#panel')).to_be_hidden();page.get_by_role('button',name='Control surface',exact=True).click();expect(page.locator('#panel')).to_be_visible()
  assert page.locator('#toolbar [title="Layout settings"]').count()==0
  page.locator('#panel').get_by_role('button',name='Layout settings',exact=True).click();expect(page.locator('.shell-popover').get_by_label('Surface scale (%)',exact=True)).to_be_visible();assert page.get_by_label('Surface name',exact=True).count()==0;page.get_by_role('button',name='Close settings',exact=True).click()
  scale=page.locator('#panel').get_by_label('Surface scale (%)',exact=True);assert scale.evaluate('e=>e.tagName')=='SELECT';scale.select_option('1.25');frame();before=page.locator('#panel .icon-button').first.bounding_box()['width'];page.evaluate('audcore.appearance.setScale(2)');frame();assert abs(page.locator('#panel .icon-button').first.bounding_box()['width']-before)<.2
  for size in [{'width':320,'height':240},{'width':640,'height':380}]:
   page.set_viewport_size(size);frame();close=page.get_by_role('button',name='Hide audcore',exact=True);assert close.evaluate('e=>{const r=e.getBoundingClientRect();return r.right<=innerWidth&&r.bottom<=innerHeight&&document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===e}')
 def blank(page,frame):
  fixture(page,'floating');frame();panel=page.locator('#panel');before=panel.bounding_box();area=page.locator('.button-grid').bounding_box();x=area['x']+4;y=area['y']+area['height']-8;page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+70,y+25,steps=5);page.mouse.up();frame();after=panel.bounding_box();assert abs(after['x']-before['x']-70)<2 and abs(after['y']-before['y']-25)<2;assert not page.evaluate('previewHost.calls.some(c=>c.method==="window.startDrag")')
  page.get_by_role('button',name='Dock right',exact=True).click();page.locator('.button-grid').click(position={'x':4,'y':4});assert page.evaluate('previewHost.calls.filter(c=>c.method==="window.startDrag").length')==1
 def resize(page,frame):
  fixture(page);frame();page.get_by_role('button',name='Edit surface',exact=True).click();handles=page.locator('.key-resize');a=handles.first.bounding_box();first=page.locator('.key-wrap').first.bounding_box();second=page.locator('.key-wrap').nth(1).bounding_box();page.mouse.move(a['x']+8,a['y']+8);page.mouse.down();page.mouse.move(a['x']+8+first['width']+8,a['y']+8,steps=5);frame();current=page.locator('.key-wrap').first.bounding_box();neighbor=page.locator('.key-wrap').nth(1).bounding_box();assert current['width']>first['width']*1.8 and neighbor['y']>second['y']+10,'neighbor must move before pointer release';assert neighbor['y']>=current['y']+current['height']-1;page.mouse.up();frame()
  before=page.locator('.key-wrap').first.bounding_box();handle=page.locator('.key-resize').first;h=handle.bounding_box();page.mouse.move(h['x']+8,h['y']+8);page.mouse.down();page.mouse.move(h['x']+8,h['y']+100,steps=3);handle.dispatch_event('pointercancel');page.mouse.up();frame();after=page.locator('.key-wrap').first.bounding_box();assert abs(after['height']-before['height'])<1,'cancel restores original spans'
 def delete(page,frame):
  strip=page.locator('.channel-strip').nth(1);before=strip.locator('.effect-name').count();strip.locator('.effect-name').first.click(modifiers=['Alt']);frame();expect(strip.locator('.effect-name')).to_have_count(before-1);expect(strip.locator('.missing')).to_have_count(0);assert not page.evaluate('previewHost.calls.some(c=>c.method==="effect.openEditor")')
  strip=page.locator('.channel-strip').first;strip.locator('.send-name').first.click(modifiers=['Alt'],position={'x':3,'y':4});frame();expect(strip.locator('.send-row')).to_have_count(0);expect(strip.locator('.missing')).to_have_count(0);assert page.locator('#status').inner_text()==''
 def adjacent(page,frame):
  strip=page.locator('.channel-strip').nth(1)
  def drag_to(source,target,edge):
   a=source.bounding_box();z=target.bounding_box();page.mouse.move(a['x']+8,a['y']+8);page.mouse.down();page.mouse.move(z['x']+20,z['y']+(1 if edge=='top' else z['height']-1),steps=5)
  source=strip.locator('.effect-name').first;own=strip.locator('.effect-row').first;drag_to(source,own,'bottom');assert page.locator('.mixer-drop-cue:visible').count()==0;page.mouse.up();frame()
  source=strip.locator('.effect-name').first;target=strip.locator('.effect-row').nth(1);drag_to(source,target,'top');assert page.locator('.mixer-drop-cue:visible').count()==1;page.mouse.up();frame();assert strip.locator('.effect-row').first.get_attribute('data-slot')=='1';assert not page.evaluate('previewHost.calls.some(c=>c.method==="effect.move")'),'display-only adjacent push must preserve audio order'
  source=strip.locator('.send-name').last;own=strip.locator('.send-row').last;drag_to(source,own,'top');assert page.locator('.mixer-drop-cue:visible').count()==0;page.mouse.up();frame()
  source=strip.locator('.send-name').last;target=strip.locator('.send-row').first;drag_to(source,target,'bottom');assert page.locator('.mixer-drop-cue:visible').count()==1;page.mouse.up();frame();assert strip.locator('.send-content > .send-empty').count()==1;assert not page.evaluate('previewHost.calls.some(c=>c.method==="channel.moveSend")')
 def tiny(page,frame):
  data=fixture(page,'floating');data['panel'].update({'scale':2,'floating':{'x':0,'y':0,'width':120,'height':100}});page.locator('#toolbar input[type=file]').set_input_files({'name':'tiny.audctl','mimeType':'application/json','buffer':json.dumps(data).encode()});page.set_viewport_size({'width':320,'height':240});page.evaluate('audcore.appearance.setScale(2)');frame();panel=page.locator('#panel').bounding_box();header=page.locator('.panel-header').bounding_box();assert header['y']+header['height']<=panel['y']+panel['height']+1,'header must fit the smallest floating panel'
  page.locator('.panel-controls').evaluate('e=>e.scrollLeft=e.scrollWidth');scale=page.locator('.panel-scale');assert scale.evaluate('e=>{const r=e.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===e}')
 def scroll_state(page,frame):
  page.set_viewport_size({'width':320,'height':240});page.evaluate('audcore.appearance.setScale(2)');frame();actions=page.locator('.toolbar-actions');actions.evaluate('e=>e.scrollLeft=e.scrollWidth');before=actions.evaluate('e=>e.scrollLeft');assert before>0;page.evaluate('audcore.transport.setPlaying(!previewHost.getState().transport.playing)');frame();assert abs(actions.evaluate('e=>e.scrollLeft')-before)<1,'native state updates must preserve access to scrolled controls'
 run('horizontal native toolbar, visibility, local Layout and scale',toolbar);run('floating blank drag stays internal; docked blank moves host',blank);run('button span resize repacks neighbors while held',resize);run('Alt deletion removes exact FX/send and no missing placeholders',delete);run('adjacent FX top/send bottom pushes without audio reordering',adjacent);run('tiny high-scale panel keeps Layout and scale reachable',tiny);run('narrow toolbar retains scroll across native state updates',scroll_state);b.close()
assert not failures,'\n'.join(failures)
