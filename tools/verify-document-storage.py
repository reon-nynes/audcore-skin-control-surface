"""Native document storage contract, with the development bridge enforcing its1MiB quota."""
import base64,json
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
from qa_surface import save_surface
failures=[]
with sync_playwright() as p:
 b=p.chromium.launch(channel='msedge',headless=True)
 def run(name,test):
  page=b.new_page(viewport={'width':1100,'height':750});page.set_default_timeout(2500);page.goto('http://127.0.0.1:54700/',wait_until='networkidle')
  try:test(page);print('PASS '+name)
  except Exception as e:failures.append(name+': '+str(e));print('FAIL '+name+': '+str(e))
  finally:page.close()
 def quota(page):
  page.get_by_role('button',name='Add button',exact=True).click();page.get_by_label('Button text',exact=True).fill('Keep me');page.get_by_role('button',name='Done',exact=True).click();original=save_surface(page,Path('.runtime/storage-original.audctl'));large=json.loads(json.dumps(original));large['buttons'][0].update({'text':'Too big','icon':'x'});large['assets']={'x':{'mime':'image/png','encoding':'base64','data':base64.b64encode(b'\x89PNG\r\n\x1a\n'+bytes(4)+b'IHDR'+bytes(1100000)).decode()}}
  page.locator('#toolbar input[type=file]').set_input_files({'name':'large.audctl','mimeType':'application/json','buffer':json.dumps(large).encode()});expect(page.locator('#status')).to_contain_text('1 MiB');expect(page.get_by_role('button',name='Keep me',exact=True)).to_have_count(1);page.keyboard.press('Control+s');page.wait_for_function('document.querySelector("#toolbar").getAttribute("aria-busy")!=="true"');actual=page.evaluate('''async()=>{const {createEmbeddedStore}=await import('./project/embedded.mjs');return createEmbeddedStore(audcore.document.storage).load()}''');assert actual==original
 def corrupt(page):
  page.evaluate('audcore.document.storage.set("surface.v1",{version:2,id:"bad",project:{}})');page.reload(wait_until='networkidle');expect(page.locator('#status')).to_be_visible();page.get_by_role('button',name='Save project',exact=True).click();page.wait_for_function('previewHost.calls.some(c=>c.method==="document.save")');assert page.evaluate('(async()=>(await audcore.document.storage.get("surface.v1")).id)()')=='bad';page.get_by_role('button',name='New project',exact=True).click();page.wait_for_function('previewHost.calls.some(c=>c.method==="document.new")');expect(page.locator('#status')).to_be_hidden();expect(page.locator('#panel')).not_to_have_attribute('inert','')
 def switching(page):
  page.get_by_role('button',name='Add button',exact=True).click();page.get_by_role('button',name='Done',exact=True).click();original=save_surface(page,Path('.runtime/document-A.audctl'))
  other=page.evaluate('''async()=>{const {createButton}=await import('./project/model.mjs');const p=(await import('./project/embedded.mjs')).createEmbeddedStore(audcore.document.storage);const value=await p.load();value.name='Project B';value.buttons=Array.from({length:3},(_,i)=>({...createButton('toggle'),text:'B '+i,state:true,on:[{id:crypto.randomUUID(),kind:'transport.playing',value:false}],off:[]}));return value}''')
  before=page.evaluate('({channels:previewHost.getState().channels,playing:previewHost.getState().transport.playing})');page.evaluate('(p)=>{window.docB=[["surface.v1",{version:2,id:crypto.randomUUID(),project:p}]];audcore.document.open=async()=>{previewHost.calls.push({method:"document.open"});previewHost.openDocument(docB,"Same name")}}',other);page.get_by_role('button',name='Open project',exact=True).click();expect(page.locator('.surface-key')).to_have_count(3);expect(page.locator('.surface-key[aria-pressed=true]')).to_have_count(3);assert page.evaluate('({channels:previewHost.getState().channels,playing:previewHost.getState().transport.playing})')==before,'loading remembered toggles must not apply audio changes'
  page.evaluate('(p)=>previewHost.openDocument([["surface.v1",{version:2,id:crypto.randomUUID(),project:p}]],"Same name")',original);expect(page.locator('.surface-key')).to_have_count(1);page.evaluate('previewHost.openDocument([],"Empty project")');expect(page.locator('.surface-key')).to_have_count(0);assert page.locator('#status').inner_text()==''
 run('over-budget legacy import preserves the current surface and native value',quota);run('corrupt storage remains protected and native New can recover',corrupt);run('native Open and same-name external switches restore without audio replay',switching);b.close()
assert not failures,'\n'.join(failures)
