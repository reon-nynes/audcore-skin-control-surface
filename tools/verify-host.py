"""Exercise an already-running disposable audcore WebView, without owning its process.

Requires Python Playwright; no browser install is needed. Captures only the skin.
Usage: python tools/verify-host.py --help
"""
import argparse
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
    page.on('pageerror', lambda error: errors.append(str(error)))
    report['tracks'] = page.locator('.channel-strip').count()
    report['initial_status'] = page.locator('#status').inner_text()
    # Playwright's default attached context handles exports; REA cancels them by design.
    with page.expect_download() as download:
        page.get_by_role('button', name='Export', exact=True).click()
    exported = output / 'native-export.audctl'
    download.value.save_as(exported)
    project = json.loads(exported.read_text(encoding='utf-8'))
    report['exported_buttons'] = [{'text': b['text'], 'on': b.get('on'), 'off': b.get('off')} for b in project['buttons']]
    if args.import_project:
        page.evaluate('''() => {
          window.__qaCalls=[];
          for(const scope of ['channel','effect','transport'])for(const name of Object.keys(audcore[scope])){
            if(!name.startsWith('set'))continue;
            const original=audcore[scope][name];
            audcore[scope][name]=(...args)=>{__qaCalls.push({scope,name});return original(...args);};
          }
        }''')
        expected = json.loads(Path(args.import_project).read_text(encoding='utf-8'))
        page.locator('#toolbar input[type=file]').set_input_files(str(Path(args.import_project).resolve()))
        expect(page.locator('.surface-key')).to_have_count(len(expected['buttons']))
        report['import_audio_calls'] = page.evaluate('window.__qaCalls.length')
        report['import_icons'] = page.locator('.key-icon').count()
        with page.expect_download() as download:
            page.get_by_role('button', name='Export', exact=True).click()
        roundtrip = output / 'native-roundtrip.audctl'
        download.value.save_as(roundtrip)
        restored = json.loads(roundtrip.read_text(encoding='utf-8'))
        assert restored == expected, 'Native file round trip changed surface state or embedded assets'
        assert report['import_audio_calls'] == 0
        page.reload()
        expect(page.locator('.surface-key')).to_have_count(len(expected['buttons']))
        report['recovered_icons'] = page.locator('.key-icon').count()
    report['status'] = page.locator('#status').inner_text()
    report['page_errors'] = errors
    page.screenshot(path=str(output/'native-surface.png'))
    # Exiting sync_playwright disconnects; do not close the external audcore browser/context.
(output/'report.json').write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding='utf-8')
print(json.dumps({key: value for key, value in report.items() if key != 'exported_buttons'}, ensure_ascii=False))
assert not report['page_errors'], report['page_errors']
