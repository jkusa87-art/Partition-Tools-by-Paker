import json, pathlib, os, subprocess
from playwright.sync_api import expect
root = pathlib.Path(__file__).resolve().parents[1]
os.chdir(root)
from playwright.sync_api import sync_playwright
state=json.loads(subprocess.check_output(['node','-e',"const {present}=require('./desktop/lib/queue'); console.log(JSON.stringify({...present(require('./desktop/lib/disks').enrich(require('./desktop/lib/demo'))),ops:[],demo:false}))"], text=True))
with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.environ.get('PAKER_CHROMIUM') or None,args=['--no-sandbox'])
  page=browser.new_page(viewport={'width':1000,'height':650},locale='pl-PL')
  page.add_init_script('window.initial='+json.dumps(state)+'; window.calls=[]; window.paker={listDisks:async()=>window.initial,queueAdd:async op=>{calls.push(op);return {...window.initial,ops:[{text:"Test",destructive:false}]}},supportedSize:async x=>{calls.push(x);const d=initial.disks.find(d=>d.number===x.disk),p=d.segments.find(p=>p.number===x.partition),n=d.segments[d.segments.indexOf(p)+1];return {min:Math.ceil((p.volume.size-p.volume.free)/1048576)*1048576+100*1048576,max:p.size+(n?.free?n.size-20*1048576:0)}},checkConvert:async()=>true,checkTable:async x=>{calls.push(x);return {message:"Test bez zapisu"}},checkHealth:async x=>{calls.push(x);return {available:true,counters:{Temperature:"38",ReadErrorsUncorrected:"0",Wear:"7"}}},scanDisk:async x=>{calls.push(x);return {mode:x.mode,status:"completed",readBytes:33554432,plannedBytes:33554432,elapsedMs:1000}},cancelScan:async()=>null,browseVolume:async x=>{calls.push(x);return true},imageDisk:async x=>{calls.push(x);return {status:"completed",phase:"verify",size:x.size,copied:x.size,verified:x.size,file:"test.img",sha256:"abc123",manifest:"test.img.sha256.json",warnings:[]}},cancelImage:async()=>null,onImageProgress:()=>{},inspectImage:async x=>{calls.push(x);return {status:"completed",file:"sample.img",size:4194304,sector:512,sectorSource:"report",hashStatus:"match",sha256:"abc123",expectedHash:"abc123",layout:{style:"MBR",parts:[{type:"0x07",offset:32768,size:1048576,lba:64}]},hex:"000000000000  TEST"}},cancelInspect:async()=>null,closeInspect:async()=>null,onVerifyProgress:()=>{},convertVhd:async()=>{calls.push("vhd");return {status:"completed",phase:"verify",size:4194304,copied:4194304,verified:4194304,file:"restored.vhd",payloadSha256:"raw123",sha256:"vhd123",manifest:"restored.vhd.sha256.json",warnings:[]}},cancelVhd:async()=>null,onVhdProgress:()=>{},inspectRestorePlan:async x=>{calls.push(x);return {status:"blocked",writeEnabled:false,reasons:["ONLINE","NOT_RAW","SIZE"],disk:{number:x.disk,model:"Test dysk",size:x.size,sector:512,style:"MBR"},source:{file:"sample.img",size:4194304,hashStatus:"not-checked"},native:{number:x.disk,size:x.size,sector:512}}},cancelRestorePlan:async()=>null,onRestorePlanProgress:()=>{},imageHex:async x=>{calls.push(x);return {hex:"000000008000  TEST"}},onScanProgress:()=>{},onProgress:()=>{},saveReport:async()=>null,queueUndo:async()=>window.initial,queueClear:async()=>window.initial};')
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
  # Drag the actual edge, verify synchronized size and queued bytes. No writes in UI test.
  page.locator('.seg[data-d="0"][data-s="4"]').click(button='right');menu.locator('[data-act="resize"]').click()
  expect(page.locator('#resizeLimit')).to_contain_text('Dozwolony zakres:')
  field=page.locator('#fSize');edge=page.locator('#resizeHandle');ok=page.locator('#opOk')
  initial_size=int(field.input_value());min_size=int(field.get_attribute('min'));max_size=int(field.get_attribute('max'))
  assert min_size < initial_size < max_size
  assert ok.is_disabled()
  b=edge.bounding_box();x=b['x']+b['width']/2;y=b['y']+b['height']/2
  page.mouse.move(x,y);page.mouse.down();page.mouse.move(x-40,y,steps=10);page.mouse.up()
  shrink=int(field.input_value());assert min_size <= shrink < initial_size
  assert ok.is_enabled();assert int(edge.get_attribute('aria-valuenow'))==shrink
  assert page.locator('#resizeUnallocated').inner_text()!='0 B'
  b=edge.bounding_box();x=b['x']+b['width']/2;y=b['y']+b['height']/2
  page.mouse.move(x,y);page.mouse.down();page.mouse.move(page.locator('#resizeTrack').bounding_box()['x']+page.locator('#resizeTrack').bounding_box()['width']+20,y,steps=10);page.mouse.up()
  assert int(field.input_value())==max_size;assert int(edge.get_attribute('aria-valuenow'))==max_size
  edge.focus();page.keyboard.press('Home');assert int(field.input_value())==min_size
  page.keyboard.press('ArrowRight');assert int(field.input_value())==min_size+1
  field.fill(str(max_size+1));assert ok.is_disabled();field.fill(str(min_size-1));assert ok.is_disabled()
  page.locator('#resizeReset').click();assert ok.is_disabled()
  page.locator('#resizeMax').click();assert ok.is_enabled();expected=int(field.input_value())*1048576
  ok.click();page.locator('#opd').wait_for(state='hidden')
  assert page.evaluate('calls.at(-1).type')=='resize';assert page.evaluate('calls.at(-1).newSize')==expected
  assert page.evaluate('calls.at(-1).offset')==state['disks'][0]['segments'][4]['offset']
  page.locator('#qClear').click();page.locator('#queue').wait_for(state='hidden')
  page.evaluate('() => {window.paker.supportedSize=async()=>{throw Error("Test: brak zakresu")}}')
  page.locator('.seg[data-d="0"][data-s="4"]').click(button='right');menu.locator('[data-act="resize"]').click()
  expect(page.locator('#resizeLimit')).to_contain_text('Zmiana zablokowana.')
  assert field.is_disabled() and ok.is_disabled();assert edge.get_attribute('aria-disabled')=='true'
  page.locator('#opCancel').click();page.locator('#opd').wait_for(state='hidden')
  # A late supported-size response may not enable a different operation.
  page.evaluate('() => {window.paker.supportedSize=()=>new Promise(resolve=>window.finishSize=resolve)}')
  page.locator('.seg[data-d="0"][data-s="4"]').click(button='right');menu.locator('[data-act="resize"]').click();assert ok.is_disabled()
  page.locator('#opCancel').click();page.locator('#opd').wait_for(state='hidden')
  page.locator('.seg[data-d="0"][data-s="4"]').click(button='right');menu.locator('[data-act="label"]').click();assert ok.is_enabled()
  page.evaluate('() => window.finishSize({min:16*1048576,max:200000*1048576})');assert ok.is_enabled()
  page.locator('#opCancel').click();page.locator('#opd').wait_for(state='hidden')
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
  # Virtual read-only source only; picker supports multiple explicit ranges and preselection.
  page.locator('.info[data-d="1"]').click(button='right');assert menu.locator('[data-act="partimage"]').is_disabled();page.keyboard.press('Escape')
  page.evaluate("""() => {const d=initial.disks[1],p=d.segments[0];d.bus='File Backed Virtual';d.segments=[{...p,size:1048576},{...p,number:2,offset:p.offset+1048576,size:2097152,letter:'F'}];window.paker.imagePartitions=async x=>{calls.push(x);return {status:'completed',size:3145728,copied:3145728,verified:3145728,folder:'test-folder',results:[{partition:1,file:'part-1.pimg',sha256:'partition123',manifest:'part-1.pimg.sha256.json'},{partition:2,file:'part-2.pimg',manifest:'part-2.pimg.sha256.json'}],pending:[]}};}""")
  page.locator('#btnRefresh').click();page.locator('.info[data-d="1"]').wait_for();page.locator('.info[data-d="1"]').click(button='right');menu.locator('[data-act="partimage"]').click()
  assert page.locator('#partitionImageDialog').is_visible();start=page.locator('#partitionImageStart');assert start.is_disabled()
  boxes=page.locator('#partitionImageList input');assert boxes.count()==2;boxes.nth(0).check();boxes.nth(1).check();assert start.is_enabled()
  expect(page.locator('#partitionImageSize')).to_contain_text('3,00 MB');start.click()
  expect(page.locator('#partitionImageResult')).to_contain_text('Wszystkie wybrane obrazy zapisane i zweryfikowane.');expect(page.locator('#partitionImageResult')).to_contain_text('partition123')
  assert page.evaluate('calls.at(-1).selection.map(p=>p.number)')==[1,2]
  assert page.evaluate('calls.at(-1).target.sector')==512
  page.locator('#partitionImageClose').click()
  page.locator('.seg[data-d="1"][data-s="1"]').click(button='right');menu.locator('[data-act="partimage"]').click()
  assert boxes.nth(1).is_checked() and not boxes.nth(0).is_checked();page.locator('#partitionImageClose').click()
  assert page.locator('#actions [data-act="partimage"]').is_enabled()
  page.locator('#btnImageReader').click();assert page.locator('#readerDialog').is_visible();page.locator('#readerStart').click();expect(page.locator('#readerStatus')).to_have_text('SHA-256 zgodna z raportem.');expect(page.locator('#readerTable')).to_contain_text('0x07');assert page.evaluate('calls.at(-1).sectorChoice')=='auto';assert page.evaluate('calls.at(-1).verify') is True
  page.locator('#readerHexDetails summary').click();page.locator('#readerOffset').fill('32768');page.locator('#readerHexRead').click();expect(page.locator('#readerHex')).to_contain_text('000000008000');assert page.evaluate('calls.at(-1)')==32768
  page.locator('#readerOffset').fill('-1');page.locator('#readerHexRead').click();expect(page.locator('#readerHexError')).to_have_text('Offset poza obrazem.');page.locator('#readerClose').click()
  page.evaluate('window.paker.inspectImage=async()=>({status:"completed",file:"bad.img",size:4096,sector:512,sectorSource:"assumed",hashStatus:"mismatch",sha256:"bad",expectedHash:"ok",layout:null,layoutError:"Uszkodzony nagłówek GPT.",hex:"00"})');page.locator('#btnImageReader').click();page.locator('#readerStart').click();expect(page.locator('#readerStatus')).to_contain_text('NIEZGODNA');assert page.locator('#readerTableWrap').is_hidden();expect(page.locator('#readerLayoutError')).to_contain_text('Uszkodzony');page.locator('#readerClose').click()
  page.locator('#btnVhd').click();assert page.locator('#vhdDialog').is_visible();page.locator('#vhdStart').click();expect(page.locator('#vhdResult')).to_contain_text('Dysk VHD utworzony i zweryfikowany.');expect(page.locator('#vhdResult')).to_contain_text('raw123');expect(page.locator('#vhdResult')).to_contain_text('vhd123');assert page.evaluate('calls.at(-1)')=='vhd';page.locator('#vhdClose').click()
  page.evaluate('window.paker.convertVhd=async()=>({status:"failed",partial:"bad.vhd.partial",error:"Suma SHA-256 obrazu nie zgadza się z raportem."})');page.locator('#btnVhd').click();page.locator('#vhdStart').click();expect(page.locator('#vhdResult')).to_contain_text('Nie ukończono VHD.');expect(page.locator('#vhdResult')).to_contain_text('bad.vhd.partial');page.locator('#vhdClose').click()
  page.locator('.info[data-d="0"]').click(button='right');assert menu.locator('[data-act="restoreplan"]').is_disabled();page.keyboard.press('Escape')
  page.locator('.info[data-d="1"]').click(button='right');menu.locator('[data-act="restoreplan"]').click();page.locator('#restorePlanStart').click();expect(page.locator('#restorePlanStatus')).to_have_text('Plan zablokowany. Zapis nie jest dostępny.');expect(page.locator('#restorePlanReasons')).to_contain_text('Rozmiar obrazu i dysku jest różny.');assert page.evaluate('calls.at(-1).disk')==1;page.locator('#restorePlanClose').click()
  page.evaluate('() => { window.paker.inspectRestorePlan=async x=>({status:"checked",writeEnabled:false,reasons:[],disk:{number:x.disk,model:"Test dysk",size:x.size,sector:512,style:"RAW"},source:{file:"sample.img",size:x.size,sha256:"abc",hashStatus:"match"},native:{number:x.disk,size:x.size,sector:512,deviceGuid:"guid"}}); }');page.locator('.info[data-d="1"]').click(button='right');menu.locator('[data-act="restoreplan"]').click();page.locator('#restorePlanStart').click();expect(page.locator('#restorePlanStatus')).to_have_text('Kontrole wstępne zaliczone. Zapis nie jest dostępny.');page.locator('#restorePlanClose').click()
  assert not errors, errors
  print('PASS: right-click map/table/free/disk, queue label target, protected disabled, check table, health, scan, browse, image, RAW reader, HEX, mismatch, VHD conversion, read-only restore plan, visual resize, bounds, stale response, keyboard, dark mode, no JS errors')
  browser.close()
