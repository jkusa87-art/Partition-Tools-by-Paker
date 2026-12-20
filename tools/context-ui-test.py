import json, pathlib, os, subprocess
from playwright.sync_api import expect
root = pathlib.Path(__file__).resolve().parents[1]
os.chdir(root)
from playwright.sync_api import sync_playwright
state=json.loads(subprocess.check_output(['node','-e',"const {present}=require('./desktop/lib/queue'); console.log(JSON.stringify({...present(require('./desktop/lib/disks').enrich(require('./desktop/lib/demo'))),ops:[],demo:false}))"], text=True))
with sync_playwright() as p:
  browser=p.chromium.launch(args=['--no-sandbox'])
  page=browser.new_page(viewport={'width':1000,'height':650},locale='pl-PL')
  page.add_init_script('window.initial='+json.dumps(state)+'; window.calls=[]; window.paker={listDisks:async()=>window.initial,queueAdd:async op=>{calls.push(op);return {...window.initial,ops:[{text:"Test",destructive:false}]}},supportedSize:async x=>{calls.push(x);return {min:200*1048576,max:1000*1048576}},checkConvert:async()=>true,checkTable:async x=>{calls.push(x);return {message:"Test bez zapisu"}},checkHealth:async x=>{calls.push(x);return {available:true,counters:{Temperature:"38",ReadErrorsUncorrected:"0",Wear:"7"}}},scanDisk:async x=>{calls.push(x);return {mode:x.mode,status:"completed",readBytes:33554432,plannedBytes:33554432,elapsedMs:1000}},cancelScan:async()=>null,browseVolume:async x=>{calls.push(x);return true},imageDisk:async x=>{calls.push(x);return {status:"completed",phase:"verify",size:x.size,copied:x.size,verified:x.size,file:"test.img",sha256:"abc123",manifest:"test.img.sha256.json",warnings:[]}},cancelImage:async()=>null,onImageProgress:()=>{},inspectImage:async x=>{calls.push(x);return {status:"completed",file:"sample.img",size:4194304,sector:512,sectorSource:"report",hashStatus:"match",sha256:"abc123",expectedHash:"abc123",layout:{style:"MBR",parts:[{type:"0x07",offset:32768,size:1048576,lba:64}]},hex:"000000000000  TEST"}},cancelInspect:async()=>null,closeInspect:async()=>null,onVerifyProgress:()=>{},imageHex:async x=>{calls.push(x);return {hex:"000000008000  TEST"}},onScanProgress:()=>{},onProgress:()=>{},saveReport:async()=>null,queueUndo:async()=>window.initial,queueClear:async()=>window.initial};')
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
  page.locator('.info[data-d="1"]').click(button='right');menu.locator('[data-act="health"]').click();expect(page.locator('#healthOut')).to_contain_text('38 °C');expect(page.locator('#healthOut')).to_contain_text('—');page.locator('#healthClose').click()
  page.locator('.info[data-d="1"]').click(button='right');menu.locator('[data-act="surface"]').click();assert page.locator('#scanDialog').is_visible();page.locator('#scanStart').click();expect(page.locator('#scanResult')).to_contain_text('Test zakończony.');expect(page.locator('#scanResult')).to_contain_text('Skan próbkowy');assert page.evaluate('calls.at(-1).mode')=='quick';page.locator('#scanClose').click()
  page.locator('.seg[data-d="1"][data-s="0"]').click(button='right');menu.locator('[data-act="browse"]').click();assert page.evaluate('calls.at(-1).letter')==state['disks'][1]['segments'][0]['letter']
  page.locator('.seg[data-d="1"][data-s="0"]').focus();page.keyboard.press('Shift+F10');assert menu.is_visible();page.keyboard.press('ArrowDown');page.keyboard.press('Escape');assert not menu.is_visible()
  page.evaluate("document.documentElement.dataset.theme='dark'");page.locator('.seg[data-d="1"][data-s="0"]').click(button='right');assert menu.is_visible(); assert page.evaluate("document.querySelector('#contextMenu').getBoundingClientRect().right <= innerWidth");
  page.keyboard.press('Escape');page.locator('.info[data-d="0"]').click(button='right');assert menu.locator('[data-act="image"]').is_disabled();page.keyboard.press('Escape')
  page.locator('.info[data-d="1"]').click(button='right');assert menu.locator('[data-act="image"]').is_disabled();page.keyboard.press('Escape')
  page.evaluate('initial.disks[1].readOnly=true');page.locator('#btnRefresh').click();page.locator('.info[data-d="1"]').wait_for();page.locator('.info[data-d="1"]').click(button='right');menu.locator('[data-act="image"]').click();assert page.locator('#imageDialog').is_visible();page.locator('#imageStart').click();expect(page.locator('#imageResult')).to_contain_text('Obraz zapisany i zweryfikowany.');expect(page.locator('#imageResult')).to_contain_text('abc123');page.locator('#imageClose').click()
  page.locator('#btnImageReader').click();assert page.locator('#readerDialog').is_visible();page.locator('#readerStart').click();expect(page.locator('#readerStatus')).to_have_text('SHA-256 zgodna z raportem.');expect(page.locator('#readerTable')).to_contain_text('0x07');assert page.evaluate('calls.at(-1).sectorChoice')=='auto';assert page.evaluate('calls.at(-1).verify') is True
  page.locator('#readerHexDetails summary').click();page.locator('#readerOffset').fill('32768');page.locator('#readerHexRead').click();expect(page.locator('#readerHex')).to_contain_text('000000008000');assert page.evaluate('calls.at(-1)')==32768
  page.locator('#readerOffset').fill('-1');page.locator('#readerHexRead').click();expect(page.locator('#readerHexError')).to_have_text('Offset poza obrazem.');page.locator('#readerClose').click()
  page.evaluate('window.paker.inspectImage=async()=>({status:"completed",file:"bad.img",size:4096,sector:512,sectorSource:"assumed",hashStatus:"mismatch",sha256:"bad",expectedHash:"ok",layout:null,layoutError:"Uszkodzony nagłówek GPT.",hex:"00"})');page.locator('#btnImageReader').click();page.locator('#readerStart').click();expect(page.locator('#readerStatus')).to_contain_text('NIEZGODNA');assert page.locator('#readerTableWrap').is_hidden();expect(page.locator('#readerLayoutError')).to_contain_text('Uszkodzony');page.locator('#readerClose').click()
  assert not errors, errors
  print('PASS: right-click map/table/free/disk, queue label target, protected disabled, check table, health, scan, browse, image, RAW reader, HEX, mismatch, keyboard, dark mode, no JS errors')
  browser.close()
