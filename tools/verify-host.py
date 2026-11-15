"""Exercise an already-running disposable audcore WebView, without owning its process.

Requires Python Playwright; no browser install is needed. Captures only the skin.
Usage: python tools/verify-host.py --help
"""
import argparse
import re
import json
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

parser = argparse.ArgumentParser()
parser.add_argument('--endpoint', default='http://127.0.0.1:9337')
parser.add_argument('--output', default='.runtime/native-qa')
parser.add_argument('--import-project')
args = parser.parse_args()
output = Path(args.output).resolve()
output.mkdir(parents=True, exist_ok=True)
report = {}
with sync_playwright() as p:
    browser = p.chromium.connect_over_cdp(args.endpoint)
    context = browser.contexts[0]
    page = next(page for page in context.pages if page.url.startswith('https://skin.audcore.invalid/'))
    page.set_default_timeout(8000)
    page.wait_for_load_state('networkidle')
    expect(page.locator('#panel .panel-header')).to_be_visible()
    errors = []
    original_source_name=page.evaluate('JSON.parse(localStorage.getItem("audctl.active.v1")||"null")?.sourceName||""')
    page.on('pageerror', lambda error: errors.append(str(error)))
    report['tracks'] = page.locator('.channel-strip').count()
    report['initial_status'] = page.locator('#status').inner_text()
    # This verifier supplies a file handle; the separate native acceptance check
    # exercises the actual OS dialog. No Chromium download path exists in the skin.
    def export_to(path):
        page.evaluate('''()=>{window.__qaOriginalPicker=window.showSaveFilePicker;window.__qaSavedText=null;window.showSaveFilePicker=async options=>({name:options.suggestedName,createWritable:async()=>({write:async text=>window.__qaSavedText=text,close:async()=>{}})})}''')
        try:
            page.get_by_role('button',name=re.compile(r'^(Export|导出|エクスポート)$')).click()
            page.wait_for_function('typeof window.__qaSavedText==="string"')
            path.write_text(page.evaluate('__qaSavedText'),encoding='utf-8')
        finally:
            page.evaluate('()=>{window.showSaveFilePicker=window.__qaOriginalPicker;delete window.__qaOriginalPicker}')
    exported = output / 'native-export.audctl'
    export_to(exported)
    project = json.loads(exported.read_text(encoding='utf-8'))
    report['exported_buttons'] = [{'text': b['text'], 'on': b.get('on'), 'off': b.get('off')} for b in project['buttons']]
    if args.import_project:
        monitor='''() => {
          window.__qaCalls=[];
          const webview=chrome.webview,original=webview.postMessage;
          webview.postMessage=function(message){if(message?.method)__qaCalls.push(message.method);return original.call(webview,message);};
        }'''
        page.evaluate(monitor)
        page.evaluate('audcore.state.resync()')
        assert page.evaluate('__qaCalls.includes("state.resync")'), 'Bridge monitor must observe a real request'
        page.evaluate('__qaCalls.length=0')
        expected = json.loads(Path(args.import_project).read_text(encoding='utf-8'))
        expected = page.evaluate("""async project=>{
          const [{normalizeState},{reconcileMixer}]=await Promise.all([import('./host/adapter.mjs'),import('./mixer/model.mjs')]);
          const event=await new Promise((resolve,reject)=>{const f=e=>{if(e.data.type==='state'&&e.data.event?.type==='snapshot'){chrome.webview.removeEventListener('message',f);resolve(e.data.event);}};chrome.webview.addEventListener('message',f);audcore.state.resync().catch(reject);});
          return reconcileMixer(project,normalizeState(event.state,event.revision,0));
        }""", expected)
        page.locator('#toolbar input[type=file]').set_input_files(str(Path(args.import_project).resolve()))
        expect(page.locator('.surface-key')).to_have_count(len(expected['buttons']))
        audio_calls='__qaCalls.filter(m=>/^(channel|effect|transport)\\.set/.test(m)).length'
        report['import_audio_calls'] = page.evaluate(audio_calls)
        report['import_icons'] = page.locator('.key-icon').count()
        roundtrip = output / 'native-roundtrip.audctl'
        export_to(roundtrip)
        restored = json.loads(roundtrip.read_text(encoding='utf-8'))
        assert restored == expected, 'Native file round trip changed surface state or embedded assets'
        assert report['import_audio_calls'] == 0
        page.add_init_script('('+monitor+')()')
        page.reload()
        expect(page.locator('.surface-key')).to_have_count(len(expected['buttons']))
        report['recovered_icons'] = page.locator('.key-icon').count()
        report['recovery_audio_calls']=page.evaluate(audio_calls)
        assert report['recovery_audio_calls']==0
        page.locator('#toolbar input[type=file]').set_input_files({'name':original_source_name or exported.name,'mimeType':'application/json','buffer':exported.read_bytes()})
        expect(page.locator('.surface-key')).to_have_count(len(project['buttons']))
        report['restored_original_buttons']=len(project['buttons'])
    report['status'] = page.locator('#status').inner_text()
    report['page_errors'] = errors
    page.screenshot(path=str(output/'native-surface.png'))
    # Exiting sync_playwright disconnects; do not close the external audcore browser/context.
(output/'report.json').write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding='utf-8')
print(json.dumps({key: value for key, value in report.items() if key != 'exported_buttons'}, ensure_ascii=False))
assert not report['page_errors'], report['page_errors']
