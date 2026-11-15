"""Read embedded surface state through the normal native Save command."""
import json,re
from playwright.sync_api import expect
def save_surface(page,path):
    page.get_by_role('button',name=re.compile(r'^(Save project|保存工程|プロジェクトを保存)$')).click()
    page.wait_for_function('document.querySelector("#toolbar").getAttribute("aria-busy")!=="true"')
    value=page.evaluate('''async()=>{const {createEmbeddedStore}=await import('./project/embedded.mjs');return createEmbeddedStore(audcore.document.storage).load()}''')
    assert value is not None,'Surface was not embedded in native project'
    path.write_text(json.dumps(value,ensure_ascii=False),encoding='utf-8')
    return value
