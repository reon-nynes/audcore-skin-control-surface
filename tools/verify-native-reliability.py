"""Concrete regressions from native1.6 user reports; fixture UI only."""
from playwright.sync_api import sync_playwright,expect
errors=[]
with sync_playwright() as p:
 b=p.chromium.launch(channel='msedge',headless=True)
 def run(name,check):
  page=b.new_page(viewport={'width':1100,'height':750});page.set_default_timeout(2500);page.goto('http://127.0.0.1:54700/',wait_until='networkidle');frame=lambda:page.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
  try:check(page,frame);print('PASS '+name)
  except Exception as e:errors.append(name+': '+str(e));print('FAIL '+name+': '+str(e))
  finally:page.close()
 def blanks(page,frame):
  plus=page.locator('.add-effect').first;row=plus.locator('..').bounding_box();page.mouse.click(row['x']+3,row['y']+12);frame();assert page.evaluate('previewHost.calls.filter(c=>c.method==="window.startDrag").length')==1,'beside FX + must move window'
  plus=page.locator('.add-send').first;box=plus.bounding_box();parent=plus.locator('..').bounding_box();page.mouse.click(parent['x']+2,box['y']+8);frame();assert page.evaluate('previewHost.calls.filter(c=>c.method==="window.startDrag").length')==2,'beside send + must move window'
  page.locator('#mixer').evaluate('e=>e.scrollLeft=0');gap=page.locator('#mixer').evaluate('e=>{const a=[...e.querySelectorAll(".channel-strip:not(.align-right)")].at(-1).getBoundingClientRect(),b=e.querySelector(".channel-strip.align-right").getBoundingClientRect();return {x:(a.right+b.left)/2,y:a.top+180,width:b.left-a.right}}');assert gap['width']>2;page.mouse.click(gap['x'],gap['y']);frame();assert page.evaluate('previewHost.calls.filter(c=>c.method==="window.startDrag").length')==3,'alignment gap must move window'
 def mute(page,frame):
  button=page.locator('.mute-button').first;assert button.locator('.mute-center').count()==1;assert button.locator('.mute-center').evaluate('e=>getComputedStyle(e).display')!='none';button.click();frame();assert button.locator('.mute-center').evaluate('e=>getComputedStyle(e).display')=='none'
 def notice(page,frame):
  page.evaluate('previewHost.notify({level:"recording_saved",name:"C:/Recordings/silent.wav",token:42})');expect(page.locator('#notices')).to_contain_text('silent.wav');page.evaluate('previewHost.notify({level:"recording_expired"})');expect(page.locator('#notices')).to_be_hidden()
 def files(page,frame):
  downloads=[];page.on('download',lambda d:downloads.append(d));page.evaluate('''()=>{window.__saved={};window.showSaveFilePicker=async options=>{__saved.options=options;return {name:'chosen.audctl',createWritable:async()=>({write:async text=>__saved.text=text,close:async()=>__saved.closed=true})}}}''');page.get_by_role('button',name='Export',exact=True).click();page.wait_for_function('__saved.closed===true');assert page.evaluate('JSON.parse(__saved.text).format')=='audctl';assert not downloads
  page.evaluate('()=>{window.showSaveFilePicker=async()=>{throw new DOMException("cancel","AbortError")}}');page.get_by_role('button',name='Export',exact=True).click();frame();assert page.locator('#status').inner_text()==''
 def shell(page,frame):
  assert page.get_by_role('button',name='Layout settings',exact=True).evaluate('e=>e.nextElementSibling.getAttribute("aria-label")')=='Tracks';page.get_by_role('button',name='Hide audcore',exact=True).click();assert page.evaluate('previewHost.calls.at(-1).method')=='window.close'
  page.evaluate('''()=>{const s=previewHost.getState();s.channels.push({...s.channels[0],id:99,chain_uuid:null,rack:[],sends:[],name:'New channel'});previewHost.patch({channels:s.channels})}''');frame();expect(page.locator('#workspace')).not_to_have_class('workspace waiting');assert page.locator('#status').inner_text()==''
  before=page.evaluate('previewHost.getState().transport.playing');page.get_by_role('button',name='Pause' if before else 'Play',exact=True).click();frame();assert page.evaluate('previewHost.getState().transport.playing')!=before
 def send(page,frame):
  page.evaluate('''()=>{audcore.menu.openAddSend=async id=>{const s=previewHost.getState(),c=s.channels.find(c=>c.id===id);c.sends.push({dest:{kind:'chain',id:2},enabled:true,level_db:0,tap:2});previewHost.patch({channels:s.channels})}}''');page.locator('.send-name').first.click();frame();sends=page.evaluate('previewHost.getState().channels[0].sends');assert len(sends)==1 and sends[0]['dest']['id']==2,sends;assert page.locator('#status').inner_text()==''
 run('empty areas beside FX/send plus and alignment gap',blanks);run('enabled solid and disabled hollow mute center',mute);run('native level notice and tokenless expiry',notice);run('save picker without Chromium download and silent cancellation',files);run('track list location, hide action and transport after channel creation',shell);run('unkeyed destination replaces old send without invalid slots',send);b.close()
assert not errors,'\n'.join(errors)
