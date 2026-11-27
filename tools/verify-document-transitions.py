"""Document-boundary regressions reproduced during final storage review."""
import json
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
 def envelope(page):
  save_surface(page,Path('.runtime/transition-before.audctl'));return page.evaluate('audcore.document.storage.get("surface.v1")')
 def copied(page):
  value=envelope(page);page.evaluate('v=>{[...document.querySelectorAll("button")].find(b=>b.title==="Add button").click();previewHost.openDocument([["surface.v1",v]],"Copied project")}',value);expect(page.locator('.surface-key')).to_have_count(0);page.wait_for_timeout(180);assert page.evaluate('(async()=>(await audcore.document.storage.get("surface.v1")).project.buttons.length)()')==0
  page.get_by_role('button',name='Layout settings',exact=True).click();recovery=page.locator('[data-recovery]');expect(recovery).to_have_count(1);recovery.click();expect(page.locator('.surface-key')).to_have_count(1)
 def resync(page):
  envelope(page);page.evaluate('()=>{[...document.querySelectorAll("button")].find(b=>b.title==="Add button").click();previewHost.snapshot()}');page.wait_for_function('!document.querySelector("#workspace").classList.contains("waiting")');expect(page.locator('#editor')).to_be_visible();page.get_by_role('button',name='Done',exact=True).click();expect(page.locator('.surface-key')).to_have_count(1);page.get_by_role('button',name='Layout settings',exact=True).click();expect(page.locator('[data-recovery]')).to_have_count(0)
 def pending(page):
  value=envelope(page);value['id']='other-document';value['project']['name']='Destination B';page.get_by_role('button',name='Layout settings',exact=True).click()
  locked=page.evaluate('''v=>{window.oldNameField=document.querySelector('.shell-popover [aria-label="Columns per row"]');const get=audcore.document.storage.get;let hold=true;audcore.document.storage.get=k=>{if(k==='surface.v1'&&hold){hold=false;return new Promise(resolve=>window.releaseDocument=()=>get(k).then(resolve))}return get(k)};previewHost.openDocument([['surface.v1',v]],'B');return document.querySelector('#panel').inert}''',value);assert locked,'snapshot must synchronously lock old controls'
  page.evaluate('()=>{oldNameField.value="7";oldNameField.dispatchEvent(new Event("change",{bubbles:true}))}');page.wait_for_timeout(180);assert page.evaluate('(async()=>(await audcore.document.storage.get("surface.v1")).project.name)()')=='Destination B';page.evaluate('releaseDocument()');page.wait_for_function('!document.querySelector("#workspace").classList.contains("waiting")');assert page.evaluate('(async()=>(await audcore.document.storage.get("surface.v1")).project.name)()')=='Destination B'
 def late(page):
  value=envelope(page)['project'];value['name']='Late import from A';page.evaluate('''()=>{const text=File.prototype.text;File.prototype.text=function(){if(this.name==='late.audctl')return new Promise(resolve=>window.releaseImport=()=>text.call(this).then(resolve));return text.call(this)}}''');page.locator('#toolbar input[type=file]').set_input_files({'name':'late.audctl','mimeType':'application/json','buffer':json.dumps(value).encode()});page.wait_for_function('typeof releaseImport==="function"');page.get_by_role('button',name='New project',exact=True).click();page.wait_for_function('(async()=>(await audcore.document.storage.get("surface.v1"))?.project.name==="Untitled")()');page.evaluate('releaseImport()');page.wait_for_timeout(180);page.wait_for_function('(async()=>(await audcore.document.storage.get("surface.v1"))?.project.name==="Untitled")()');assert page.evaluate('(async()=>(await audcore.document.storage.get("surface.v1")).project.name)()')=='Untitled'
 def corrupt(page):
  envelope(page);errors=[];page.on('pageerror',lambda error:errors.append(str(error)));page.evaluate('''()=>{audcore.document.open=async()=>{const channels=previewHost.getState().channels;channels[0].chain_uuid=crypto.randomUUID();previewHost.openDocument([['surface.v1',{version:2,id:'broken',project:{}}]],'Broken B',channels)}}''');page.get_by_role('button',name='Open project',exact=True).click();page.wait_for_function('document.querySelector("#toolbar").getAttribute("aria-busy")!=="true"');expect(page.locator('#status')).to_be_visible();assert not errors,errors;expect(page.locator('.channel-strip')).to_have_count(9);assert page.locator('#panel').evaluate('e=>e.inert');assert page.evaluate('(async()=>(await audcore.document.storage.get("surface.v1")).id)()')=='broken'
 def identity_repair(page):
  envelope(page);page.evaluate('''()=>{audcore.state.resync=async()=>{};const channels=previewHost.getState().channels;channels.push({...channels[0],id:99,chain_uuid:null,rack:[],sends:[]});previewHost.patch({channels})}''');expect(page.locator('#workspace')).to_have_class('workspace waiting');page.evaluate('''()=>{const channels=previewHost.getState().channels;channels.at(-1).chain_uuid=crypto.randomUUID();previewHost.patch({channels})}''');expect(page.locator('#workspace')).not_to_have_class('workspace waiting');expect(page.locator('.channel-strip')).to_have_count(10)
 run('copied revision loads destination and retains interrupted draft explicitly',copied);run('same-document continuity snapshot retains the active edit',resync);run('pending namespace read synchronously blocks all old surface edits',pending);run('late legacy import cannot replace a later native document',late);run('corrupt destination renders current native channels safely',corrupt);run('identity completion patch resumes binding without a new snapshot',identity_repair);b.close()
assert not failures,'\n'.join(failures)
