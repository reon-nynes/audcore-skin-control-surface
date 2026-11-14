"""Browser regressions against the explicit local simulation. Uses installed Edge headlessly."""
import argparse
from playwright.sync_api import sync_playwright, expect

parser=argparse.ArgumentParser()
parser.add_argument('--url',default='http://127.0.0.1:54700/')
parser.add_argument('--case',choices=['icon','overflow','drag','scale','language','all'],default='all')
args=parser.parse_args()
with sync_playwright() as p:
    browser=p.chromium.launch(channel='msedge',headless=True)
    try:
        page=browser.new_page(viewport={'width':960,'height':640},accept_downloads=True)
        page.goto(args.url,wait_until='networkidle')
        page.get_by_role('button',name='Add button',exact=True).click()
        page.get_by_label('Button display',exact=True).select_option('icon')
        page.get_by_role('button',name='Done',exact=True).click()
        page.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
        if args.case in ['scale','all']:
            width=page.locator('.channel-strip').first.evaluate('e=>e.getBoundingClientRect().width')
            page.evaluate('audcore.appearance.setScale(2)')
            page.wait_for_function('(w)=>Math.abs(document.querySelector(".channel-strip").getBoundingClientRect().width-w*2)<1',arg=width,timeout=1500)
            bounds=page.locator('#app').bounding_box()
            assert abs(bounds['width']-960)<1 and abs(bounds['height']-640)<1
            page.get_by_role('button',name='Float panel',exact=True).click()
            page.locator('#panel.floating').wait_for(state='visible')
            before=page.locator('#panel').bounding_box();header=page.locator('.panel-header').bounding_box()
            page.mouse.move(header['x']+80,header['y']+20);page.mouse.down();page.mouse.move(header['x']+180,header['y']+60,steps=8);page.mouse.up()
            after=page.locator('#panel').bounding_box();assert abs(after['x']-before['x']-100)<2,(before,after)
            page.evaluate('audcore.appearance.setScale(1)')
            page.wait_for_function('(w)=>Math.abs(document.querySelector(".channel-strip").getBoundingClientRect().width-w)<1',arg=width)
            page.get_by_role('button',name='Dock right',exact=True).click()
            print('PASS: global skin scale stays independent of DPI and preserves pointer geometry')
        if args.case in ['icon','all']:
            expect(page.locator('.surface-key .key-text')).to_be_visible(timeout=1500)
            assert page.locator('.key-icon').count()==0
            print('PASS: icon-only without an icon displays its configured text')
        if args.case in ['drag','all']:
            page.set_viewport_size({'width':960,'height':240})
            page.locator('.surface-key').first.click()
            page.get_by_label('Button text',exact=True).fill('A long scenario label ' * 100)
            page.get_by_role('button',name='Done',exact=True).click()
            page.get_by_role('button',name='Fill window',exact=True).click()
            page.locator('#panel.fullscreen').wait_for(state='visible')
            page.wait_for_function('document.querySelector(".panel-body").scrollHeight>document.querySelector(".panel-body").clientHeight',timeout=2000)
            before=page.evaluate('previewHost.calls.filter(c=>c.method==="window.startDrag").length')
            page.locator('.panel-body').evaluate('''e=>{const r=e.getBoundingClientRect();e.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,clientX:r.right-1,clientY:r.top+20}));}''')
            assert page.evaluate('previewHost.calls.filter(c=>c.method==="window.startDrag").length')==before, 'Scrollbar must not drag the host'
            page.mouse.click(800,200)
            assert page.evaluate('previewHost.calls.filter(c=>c.method==="window.startDrag").length')==before+1, 'Empty fullscreen background must drag the host'
            print('PASS: fullscreen drag excludes scrollbar gutters and controls')
        if args.case in ['overflow','all']:
            page.set_viewport_size({'width':160,'height':240})
            page.locator('#toolbar').hover()
            page.mouse.wheel(500,0)
            page.wait_for_function('document.querySelector("#toolbar").scrollLeft>0',timeout=1500)
            with page.expect_download(timeout=3000):
                page.get_by_role('button',name='Export',exact=True).click()
            page.get_by_role('button',name='Float panel',exact=True).click()
            page.set_viewport_size({'width':60,'height':240})
            page.locator('.panel-header').hover()
            page.mouse.wheel(500,0)
            page.wait_for_function('document.querySelector(".panel-header").scrollLeft>0',timeout=1500)
            page.get_by_role('button',name='Add button',exact=True).click()
            expect(page.locator('.surface-key')).to_have_count(2)
            print('PASS: toolbar export and panel controls remain reachable through horizontal scrolling')
        if args.case in ['language','all']:
            page.set_viewport_size({'width':960,'height':640})
            page.goto(args.url,wait_until='networkidle')
            page.get_by_role('button',name='Add button',exact=True).click()
            page.get_by_label('Button text',exact=True).fill('On')
            page.evaluate('audcore.i18n.setLanguage("zh")')
            expect(page.get_by_role('button',name='导出',exact=True)).to_be_visible()
            expect(page.get_by_label('按钮文字',exact=True)).to_have_value('On')
            expect(page.get_by_role('button',name='录制变化',exact=True)).to_be_visible()
            expect(page.locator('.operation-picker select').first.locator('option').first).to_have_text('播放状态')
            page.get_by_role('button',name='完成',exact=True).click()
            expect(page.locator('.surface-key').last.locator('.key-text')).to_have_text('On')
            page.evaluate('audcore.i18n.setLanguage("ja")')
            expect(page.get_by_role('button',name='エクスポート',exact=True)).to_be_visible()
            page.evaluate('audcore.i18n.setLanguage("en")')
            expect(page.get_by_role('button',name='Export',exact=True)).to_be_visible()
            assert page.evaluate('document.documentElement.lang')=='en'
            print('PASS: host language updates toolbar, focused editor, operation labels and accessibility without translating user text')
    finally:
        browser.close()

