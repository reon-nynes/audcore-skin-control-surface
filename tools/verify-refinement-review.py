"""Regression reproductions from the single native-refinement review."""
import json,re
from pathlib import Path
from playwright.sync_api import sync_playwright
failures=[]
with sync_playwright() as p:
 b=p.chromium.launch(channel='msedge',headless=True)
 def run(name,check):
  page=b.new_page(viewport={'width':1100,'height':750});page.goto('http://127.0.0.1:54700/',wait_until='networkidle')
  frame=lambda:page.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
  try:check(page,frame);print('PASS '+name)
  except Exception as e:failures.append(name+': '+str(e));print('FAIL '+name+': '+str(e))
  finally:page.close()
 def gaps(page,frame):
  with page.expect_download() as dl:page.get_by_role('button',name='Export',exact=True).click()
  file=Path('.runtime/review-gaps.audctl');dl.value.save_as(file);project=json.loads(file.read_text());cid=page.evaluate('previewHost.getState().channels[0].chain_uuid');send=project['channels'][cid]['sendSlots'][0];project['channels'][cid]['sendSlots']=[send,None,None];file.write_text(json.dumps(project));page.locator('#toolbar input[type=file]').set_input_files(str(file.resolve()));frame()
  strip=page.locator(f'.channel-strip[data-channel="{cid}"]');assert strip.locator('.send-row ~ .send-empty').count()==2,'two saved empty slots after the send must remain drop targets'
  assert strip.locator('.send-list').evaluate('e=>[...e.children].find(e=>e.classList.contains("send-add-slot"))?.nextElementSibling?.classList.contains("send-row")'),'send+ must remain adjacent'
 def focus(page,frame):
  page.get_by_role('button',name='Add button',exact=True).click();page.get_by_role('button',name='Done',exact=True).click();frame();field=page.locator('.panel-columns');field.focus();page.evaluate('audcore.i18n.setLanguage("ja")');frame();field.evaluate('e=>e.blur()');frame();assert page.locator('.panel-columns').get_attribute('aria-label')=='1行の列数','panel must refresh after unchanged column field blur';assert page.locator('.key-state').inner_text()=='オフ'
 def clip(page,frame):
  page.evaluate('audcore.appearance.setScale(1.5)');frame();strip=page.locator('.channel-strip').nth(1);fx=strip.locator('.fx-list');fx.evaluate('e=>{e.style.maxHeight="80px";e.scrollTop=20}');a=strip.locator('.effect-name').first.bounding_box();target=strip.locator('.fx-empty').first;z=target.bounding_box();bounds=fx.bounding_box();page.mouse.move(a['x']+15,max(a['y']+8,bounds['y']+4));page.mouse.down();page.mouse.move(z['x']+15,max(z['y']+3,bounds['y']+3),steps=8);cue=page.locator('.mixer-drop-cue:visible');assert cue.count()==1,'partly visible empty slot should have a cue';box=cue.bounding_box();assert box['y']>=bounds['y']-.2 and box['y']+box['height']<=bounds['y']+bounds['height']+.2,'cue must stay within scrolled FX viewport';page.mouse.up()
 def overflow(page,frame):
  with page.expect_download() as dl:page.get_by_role('button',name='Export',exact=True).click()
  file=Path('.runtime/review-many-gaps.audctl');dl.value.save_as(file);project=json.loads(file.read_text());cid=page.evaluate('previewHost.getState().channels[0].chain_uuid');send=project['channels'][cid]['sendSlots'][0];project['channels'][cid]['sendSlots']=[send]+[None]*20;file.write_text(json.dumps(project));page.locator('#toolbar input[type=file]').set_input_files(str(file.resolve()));frame();strip=page.locator(f'.channel-strip[data-channel="{cid}"]');box=strip.locator('.send-list').bounding_box();row=strip.locator('.send-row').first.bounding_box();assert row['y']>=box['y']-.2,'overflowing saved slots must start at a scrollable origin'
 run('preserve saved trailing send gaps',gaps);run('refresh panel after column field blur',focus);run('clip fixed cue to scaled nested scrollport',clip);run('keep overflowed saved slots reachable',overflow);b.close()
assert not failures,'\n'.join(failures)
