import json, pathlib, os, subprocess
from playwright.sync_api import expect
root = pathlib.Path(__file__).resolve().parents[1]
os.chdir(root)
from playwright.sync_api import sync_playwright
state=json.loads(subprocess.check_output(['node','-e',"const {present}=require('./desktop/lib/queue'); console.log(JSON.stringify({...present(require('./desktop/lib/disks').enrich(require('./desktop/lib/demo'))),ops:[],demo:true}))"], text=True))
with sync_playwright() as p:
  browser=p.chromium.launch(args=['--no-sandbox'])
  page=browser.new_page(viewport={'width':1000,'height':650},locale='pl-PL')
  page.add_init_script('window.initial='+json.dumps(state)+'; window.calls=[]; window.paker={listDisks:async()=>window.initial,queueAdd:async op=>{calls.push(op);return {...window.initial,ops:[{text:"Test",destructive:false}]}},supportedSize:async x=>{calls.push(x);return {min:200*1048576,max:1000*1048576}},checkConvert:async()=>true,checkTable:async x=>{calls.push(x);return {message:"Test bez zapisu"}},onProgress:()=>{},saveReport:async()=>null,queueUndo:async()=>window.initial,queueClear:async()=>window.initial};')
  errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
  page.goto(pathlib.Path('desktop/renderer/index.html').resolve().as_uri())
  page.locator('.seg').first.wait_for()
  page.locator('.seg[data-d="0"][data-s="4"]').click(button='right')
  menu=page.locator('#contextMenu'); assert menu.is_visible()
  assert menu.locator('[data-act="label"]').is_enabled()
  assert menu.locator('[data-act="resize"]').is_enabled()
  menu.locator('[data-act="label"]').click(); assert page.locator('#opd').is_visible()
  page.locator('#fLabel').fill('Test');page.locator('#opOk').click();page.locator('#opd').wait_for(state='hidden')
  assert page.evaluate('calls[0].type')=='label' and page.evaluate('calls[0].disk')==0 and page.evaluate('calls[0].offset')==state['disks'][0]['segments'][4]['offset']
  page.locator('#qClear').click();page.locator('#queue').wait_for(state='hidden')
  page.locator('#table tr[data-s="0"]').click(button='right'); assert menu.locator('[data-act="delete"]').is_disabled(); assert menu.locator('[data-act="format"]').is_disabled()
  page.keyboard.press('Escape');assert not menu.is_visible()
  page.locator('.seg[data-d="0"][data-s="5"]').click(button='right');assert menu.locator('[data-act="create"]').is_enabled();menu.locator('[data-act="create"]').click();assert page.locator('#opd').is_visible(); page.locator('#opCancel').click()
  page.locator('.info[data-d="1"]').click(button='right');assert menu.locator('[data-act="convert"]').is_enabled();menu.locator('[data-act="tablecheck"]').click();assert page.locator('#checkDialog').is_visible();expect(page.locator('#checkOut')).to_have_text('Test bez zapisu');page.locator('#checkClose').click()
  page.locator('.seg[data-d="1"][data-s="0"]').focus();page.keyboard.press('Shift+F10');assert menu.is_visible();page.keyboard.press('ArrowDown');page.keyboard.press('Escape');assert not menu.is_visible()
  page.evaluate("document.documentElement.dataset.theme='dark'");page.locator('.seg[data-d="1"][data-s="0"]').click(button='right');assert menu.is_visible(); assert page.evaluate("document.querySelector('#contextMenu').getBoundingClientRect().right <= innerWidth");
  assert not errors, errors
  print('PASS: right-click map/table/free/disk, queue label target, protected disabled, check table, keyboard, dark mode, no JS errors')
  browser.close()
