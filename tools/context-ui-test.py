import json, pathlib, os, subprocess, re
from playwright.sync_api import expect
root = pathlib.Path(__file__).resolve().parents[1]
os.chdir(root)
from playwright.sync_api import sync_playwright
state=json.loads(subprocess.check_output(['node','-e',"const {present}=require('./desktop/lib/queue'); console.log(JSON.stringify({...present(require('./desktop/lib/disks').enrich(require('./desktop/lib/demo'))),ops:[],demo:false}))"], text=True))
with sync_playwright() as p:
  browser=p.chromium.launch(executable_path=os.environ.get('PAKER_CHROMIUM') or None,args=['--no-sandbox'])
  page=browser.new_page(viewport={'width':1000,'height':650},locale='pl-PL')
  page.add_init_script('window.initial='+json.dumps(state)+'; window.calls=[]; window.paker={listDisks:async()=>window.initial,queueAdd:async op=>{calls.push(op);return {...window.initial,ops:[{text:"Test",destructive:false}]}},supportedSize:async x=>{calls.push(x);const d=initial.disks.find(d=>d.number===x.disk),p=d.segments.find(p=>p.number===x.partition),n=d.segments[d.segments.indexOf(p)+1];return {min:Math.ceil((p.volume.size-p.volume.free)/1048576)*1048576+100*1048576,max:p.size+(n?.free?n.size-20*1048576:0)}},checkConvert:async()=>true,checkTable:async x=>{calls.push(x);return {message:"Test bez zapisu"}},checkHealth:async x=>{calls.push(x);return {available:true,counters:{Temperature:"38",ReadErrorsUncorrected:"0",Wear:"7"}}},scanDisk:async x=>{calls.push(x);return {mode:x.mode,status:"completed",readBytes:33554432,plannedBytes:33554432,elapsedMs:1000}},cancelScan:async()=>null,browseVolume:async x=>{calls.push(x);return true},onRestoreProgress:cb=>{window.restoreTick=cb},cancelImage:async()=>{window.endCopy&&window.endCopy()},onCopyProgress:cb=>{window.copyTick=cb},copyShow:async()=>null,copyResume:async o=>{calls.push(o);return {status:"completed",mode:"rescue",results:[{status:"completed",bad:4096,file:"K.img"}]}},copyStart:async x=>{calls.push(x);if(x.job.mode==="rescue"){copyTick({status:"running",phase:"rest",index:1,total:1,size:104857600,copied:52428800,bad:1048576,left:51380224,map:"1".repeat(300)+"2"+"0".repeat(299)});await new Promise(r=>window.endCopy=r);return {status:"cancelled",mode:"rescue",results:[{status:"cancelled",file:"K.img",bad:1048576}]}}return {status:"completed",mode:"normal",results:[{status:"completed",file:"K.img",sha256:"a"}],warnings:[]}},inspectImage:async x=>{calls.push(x);return {status:"completed",file:"sample.img",size:4194304,sector:512,sectorSource:"report",hashStatus:"match",sha256:"abc123",expectedHash:"abc123",layout:{style:"MBR",parts:[{type:"0x07",offset:32768,size:1048576,lba:64}]},hex:"000000000000  TEST"}},cancelInspect:async()=>null,closeInspect:async()=>null,onVerifyProgress:()=>{},convertVhd:async()=>{calls.push("vhd");return {status:"completed",phase:"verify",size:4194304,copied:4194304,verified:4194304,file:"restored.vhd",payloadSha256:"raw123",sha256:"vhd123",manifest:"restored.vhd.sha256.json",warnings:[]}},cancelVhd:async()=>null,onVhdProgress:()=>{},imageHex:async x=>{calls.push(x);return {hex:"000000008000  TEST"}},onScanProgress:()=>{},onProgress:()=>{},saveReport:async()=>null,queueUndo:async()=>window.initial,queueClear:async()=>window.initial};')
  errors=[];page.on('pageerror',lambda e: errors.append(str(e)))
  page.goto(pathlib.Path('desktop/renderer/index.html').resolve().as_uri())
  page.locator('.seg').first.wait_for()
  go=lambda name: page.locator(f'nav [data-page="{name}"]').click()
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
  # Kopia dysku i partycji: mapa, zaznaczanie, tryb ratunkowy, wynik i błąd odczytu.
  page.locator('.info[data-d="0"]').click(button='right');menu.locator('[data-act="image"]').click();expect(page.locator('#copy')).to_be_visible()
  boxes=page.locator('#copyMap input');assert boxes.count()==5 and page.locator('#copyAll').is_checked()
  expect(page.locator('#copySum')).to_contain_text('476,94 GB');page.locator('#copyStart').click();expect(page.locator('#copyOut')).to_contain_text('Kopia gotowa i sprawdzona.')
  assert page.evaluate('calls.at(-1).job.scope')=='disk' and page.evaluate('calls.at(-1).job.mode')=='normal' and page.evaluate('calls.at(-1).job.shadow') is True
  boxes.nth(4).click();assert not page.locator('#copyAll').is_checked() and [boxes.nth(i).is_checked() for i in range(5)]==[False]*4+[True]
  boxes.nth(0).click();page.locator('#copyStart').click();expect(page.locator('#copyOut')).to_contain_text('Kopia gotowa')
  assert page.evaluate('calls.at(-1).job.selection.map(p=>p.number)')==[1,5]
  boxes.nth(0).click();boxes.nth(4).click();assert page.locator('#copyStart').is_disabled()
  page.locator('#copyAll').check();page.locator('[name="copyMode"][value="rescue"]').check();assert page.locator('#copyRescue').is_visible() and page.locator('#copyNormal').is_hidden()
  page.locator('#rBack').select_option('1');page.locator('#rSkip').select_option('64');page.locator('#copyStart').click()
  expect(page.locator('#copyCells')).to_be_visible();expect(page.locator('#copyStats')).to_contain_text('nieodczytane: 1,00 MB');expect(page.locator('#copyStats')).to_contain_text('Wracam do pominiętych miejsc')
  assert boxes.nth(0).is_disabled() and page.locator('#rBack').is_disabled()
  if os.environ.get('PAKER_SHOTS'): page.screenshot(path=f"{os.environ['PAKER_SHOTS']}/kopia-ratunek.png")
  page.locator('#copyCancel').click();expect(page.locator('#copyOut')).to_contain_text('Wznów przerwaną kopię');assert page.locator('#copyRun').is_hidden()
  assert page.evaluate('calls.at(-1).job.options')=={'back':True,'skip':64,'slow':5,'retries':1,'mark':False,'refine':True}
  page.locator('#copyResume').click();expect(page.locator('#copyOut')).to_contain_text('Nie udało się odczytać: 4 KB.')
  page.locator('[name="copyMode"][value="normal"]').check();page.evaluate("()=>{window.paker.copyStart=async()=>({status:'failed',mode:'normal',error:'EIO',readError:true,results:[{status:'failed',partial:'x.partial'}]})}")
  page.locator('#copyStart').click();page.locator('#copyOut button',has_text='Przejdź do ratowania').click();assert page.locator('#copyRescue').is_visible()
  go('partitions');page.locator('.seg[data-d="1"][data-s="0"]').click(button='right');menu.locator('[data-act="partimage"]').click()
  assert boxes.count()==1 and boxes.nth(0).is_checked() and not page.locator('#copyAll').is_checked()

  go('images')
  page.locator('#btnImageReader').click();assert page.locator('#readerDialog').is_visible();page.locator('#readerStart').click();expect(page.locator('#readerStatus')).to_have_text('SHA-256 zgodna z raportem.');expect(page.locator('#readerTable')).to_contain_text('0x07');assert page.evaluate('calls.at(-1).sectorChoice')=='auto';assert page.evaluate('calls.at(-1).verify') is True
  page.locator('#readerHexDetails summary').click();page.locator('#readerOffset').fill('32768');page.locator('#readerHexRead').click();expect(page.locator('#readerHex')).to_contain_text('000000008000');assert page.evaluate('calls.at(-1)')==32768
  page.locator('#readerOffset').fill('-1');page.locator('#readerHexRead').click();expect(page.locator('#readerHexError')).to_have_text('Offset poza obrazem.');page.locator('#readerClose').click()
  page.evaluate('window.paker.inspectImage=async()=>({status:"completed",file:"bad.img",size:4096,sector:512,sectorSource:"assumed",hashStatus:"mismatch",sha256:"bad",expectedHash:"ok",layout:null,layoutError:"Uszkodzony nagłówek GPT.",hex:"00"})');page.locator('#btnImageReader').click();page.locator('#readerStart').click();expect(page.locator('#readerStatus')).to_contain_text('NIEZGODNA');assert page.locator('#readerTableWrap').is_hidden();expect(page.locator('#readerLayoutError')).to_contain_text('Uszkodzony');page.locator('#readerClose').click()
  page.locator('#btnVhd').click();assert page.locator('#vhdDialog').is_visible();page.locator('#vhdStart').click();expect(page.locator('#vhdResult')).to_contain_text('Dysk VHD utworzony i zweryfikowany.');expect(page.locator('#vhdResult')).to_contain_text('raw123');expect(page.locator('#vhdResult')).to_contain_text('vhd123');assert page.evaluate('calls.at(-1)')=='vhd';page.locator('#vhdClose').click()
  page.evaluate('window.paker.convertVhd=async scope=>{calls.push(scope);return {status:"completed",phase:"verify",size:4194304,copied:4194304,verified:4194304,file:"partition.vhd",payloadSha256:"partition123",sha256:"vhd123",manifest:"partition.vhd.sha256.json",warnings:[]}}')
  page.locator('#btnPimgVhd').click();expect(page.locator('#vhdTitle')).to_contain_text('.pimg');expect(page.locator('#vhdIntro')).to_contain_text('MBR/GPT (NTFS)');expect(page.locator('#vhdHint')).to_contain_text('Bez montowania');page.locator('#vhdStart').click();expect(page.locator('#vhdResult')).to_contain_text('partition123');assert page.evaluate('calls.at(-1)')=='partition';page.locator('#vhdClose').click()
  page.evaluate('window.paker.convertVhd=async()=>({status:"failed",partial:"bad.vhd.partial",error:"Suma SHA-256 obrazu nie zgadza się z raportem."})');page.locator('#btnVhd').click();page.locator('#vhdStart').click();expect(page.locator('#vhdResult')).to_contain_text('Nie ukończono VHD.');expect(page.locator('#vhdResult')).to_contain_text('bad.vhd.partial');page.locator('#vhdClose').click()
  go('partitions')
  page.locator('.info[data-d="0"]').click(button='right');assert menu.locator('[data-act="restoreplan"]').is_disabled();page.keyboard.press('Escape')
  page.evaluate("""() => {const d=initial.disks[1];window.paker.restorePick=async()=>({status:'ready',info:{file:'C:\\\\kopia.img',kind:'disk',size:d.size,sector:512,reported:true,createdAt:'2026-12-23T10:00:00Z',model:'Stary dysk',unread:4096},targets:[{disk:0,model:'System',size:9e9,letters:['C'],used:1,reason:'Na tym dysku działa Windows. Uruchom komputer z innego dysku albo podłącz ten do drugiego komputera.'},{disk:1,serial:d.serial,uniqueId:d.uniqueId,model:d.model,size:d.size,letters:['E'],used:4294967296,reason:null}]});
    window.paker.restoreStart=async x=>{calls.push(x);restoreTick({phase:'write',size:1000,prechecked:1000,written:500,verified:0});await new Promise(r=>window.endRestore=r);return {status:'completed',writeAttempted:true,warnings:['Windows nie pokazuje jeszcze wszystkich partycji. Odłącz i podłącz dysk albo uruchom komputer ponownie.']}}}""")
  page.locator('.info[data-d="1"]').click(button='right');menu.locator('[data-act="restoreplan"]').click();expect(page.locator('#restoreDialog')).to_be_visible();assert page.locator('#rsStart').is_disabled();page.locator('#rsPick').click()
  expect(page.locator('#rsWhat')).to_contain_text('Znikną dyski: E:');assert page.locator('#rsTarget').input_value()=='1' and page.locator('#rsTarget option').nth(1).get_attribute('disabled') is not None;expect(page.locator('#rsNotes')).to_contain_text('4 KB')
  assert page.locator('#rsStart').is_disabled();page.locator('#rsConfirm').fill('NIE');assert page.locator('#rsStart').is_disabled();page.locator('#rsConfirm').fill('tak');assert page.locator('#rsStart').is_enabled()
  if os.environ.get('PAKER_SHOTS'): page.screenshot(path=f"{os.environ['PAKER_SHOTS']}/przywracanie.png")
  page.locator('#rsStart').click();expect(page.locator('#rsStats')).to_contain_text('Zapisuję na dysku');assert page.locator('#rsClose').is_disabled();page.evaluate('endRestore()')
  expect(page.locator('#rsOut')).to_contain_text('Kopia przywrócona i sprawdzona.');expect(page.locator('#rsOut')).to_contain_text('Windows nie pokazuje');assert page.evaluate('calls.at(-1).disk')==1 and page.locator('#rsStart').is_disabled();page.locator('#rsClose').click();page.locator('.info[data-d="1"]').wait_for()
  # Fresh read-only fixture for icon coverage: data, protected EFI, free space,
  # initialized MBR and uninitialized RAW, plus a virtual read-only source.
  page.reload();page.locator('.seg').first.wait_for()
  page.evaluate("""() => {
    const d=initial.disks[1];
    initial.disks.push({...d,number:2,serial:'TEST-RAW',uniqueId:'TEST-RAW',model:'Test RAW',style:'RAW',locks:{init:null},segments:[{free:true,offset:0,size:d.size,locks:{create:'Najpierw zainicjuj dysk.'}}]});
    initial.disks.push({...d,number:3,serial:'TEST-VHD',uniqueId:'TEST-VHD',model:'Test virtual read-only',bus:'File Backed Virtual',readOnly:true});
    window.paker.saveReport=async()=>{calls.push('report');return null};
  }""")
  page.locator('#btnRefresh').click();page.locator('.info[data-d="3"]').wait_for()
  menu=page.locator('#contextMenu')
  data_part='.seg[data-d="0"][data-s="4"]'
  efi_part='.seg[data-d="0"][data-s="0"]'
  free_part='.seg[data-d="0"][data-s="5"]'
  disk_mbr='.info[data-d="1"]';disk_raw='.info[data-d="2"]';disk_vhd='.info[data-d="3"]'
  partition_ops=['resize','label','letter','format','delete']
  disk_ops=['health','surface','convert','tablecheck','image','restoreplan','report','details']
  cases=[
    (data_part,partition_ops+['browse','sizecheck','partimage','details']),
    (efi_part,partition_ops+['partimage','details']),
    (free_part,['create','details']),
    (disk_mbr,disk_ops),
    (disk_raw,['health','surface','init','image','restoreplan','report','details']),
    (disk_vhd,disk_ops)
  ]
  labels={'resize':'Zmień rozmiar','label':'Zmień etykietę','letter':'Litera dysku','format':'Formatuj','delete':'Usuń','browse':'Otwórz w Eksploratorze','sizecheck':'Sprawdź, ile da się zmniejszyć','partimage':'Kopia tej partycji','create':'Utwórz partycję','health':'Diagnostyka SMART / NVMe (Windows)','surface':'Test odczytu powierzchni','convert':'Konwertuj dysk na GPT','tablecheck':'Sprawdź tablicę partycji','image':'Kopia dysku lub partycji','restoreplan':'Przywróć kopię na ten dysk','report':'Zapisz raport','details':'Szczegóły','init':'Zainicjuj dysk'}
  def show_menu(selector):
    target=page.locator(selector);target.scroll_into_view_if_needed()
    target.click(button='right');expect(menu).to_be_visible()
  def button_for(action):
    return menu.locator(f'[data-act="{action}"], [data-menu="{action}"]')
  def icon_coords(button):
    button.scroll_into_view_if_needed()
    icon=button.locator('.context-icon')
    b=icon.bounding_box()
    return b['x']+b['width']/2,b['y']+b['height']/2
  def click_icon(selector,action):
    show_menu(selector)
    button=button_for(action);assert button.is_enabled()
    x,y=icon_coords(button);page.mouse.click(x,y)
    expect(menu).to_be_hidden()
  def contrast(rgb1,rgb2):
    def luminance(rgb):
      values=[int(v)/255 for v in re.findall(r'\d+',rgb)[:3]]
      assert len(values)==3
      linear=[v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4 for v in values]
      return sum(c*k for c,k in zip(linear,[.2126,.7152,.0722]))
    a,b=sorted([luminance(rgb1),luminance(rgb2)])
    return (b+.05)/(a+.05)
  known_icons={}
  for theme in ['light','dark']:
    page.evaluate('(theme)=>document.documentElement.dataset.theme=theme',theme)
    page.set_viewport_size({'width':900,'height':620})
    for selector,actions in cases:
      show_menu(selector)
      actual=menu.locator('button').evaluate_all("(bs)=>bs.map(b=>b.dataset.act||b.dataset.menu)")
      assert actual==actions,(selector,actual)
      mr=menu.bounding_box()
      assert mr['x']>=0 and mr['y']>=0 and mr['x']+mr['width']<=900 and mr['y']+mr['height']<=620
      for action in actions:
        button=button_for(action)
        assert button.count()==1 and button.get_attribute('role')=='menuitem' and button.get_attribute('tabindex')=='-1'
        expect(button.locator('.context-label')).to_have_text(labels[action])
        # Screen-reader name still starts with the complete original label; the
        # decorative SVG never contributes a name or keyboard/pointer target.
        expect(button).to_have_accessible_name(re.compile('^'+re.escape(labels[action])+r'(?:$|\s)'))
        icon=button.locator('svg.context-icon');assert icon.count()==1
        assert icon.get_attribute('aria-hidden')=='true' and icon.get_attribute('focusable')=='false'
        assert icon.get_attribute('viewBox')=='0 0 24 24' and icon.get_attribute('stroke')=='currentColor'
        content=icon.inner_html()
        assert content and 'undefined' not in content
        if action in known_icons: assert known_icons[action]==content
        else: known_icons[action]=content
        icon_coords(button)
        geometry=button.evaluate("""b=>{const i=b.querySelector('svg'),t=b.querySelector('.context-label'),m=document.querySelector('#contextMenu'),r=i.getBoundingClientRect(),l=t.getBoundingClientRect(),br=b.getBoundingClientRect(),is=getComputedStyle(i),bs=getComputedStyle(b),s=b.querySelector('small'),bbox=i.getBBox();return {size:[r.width,r.height],shape:[bbox.width,bbox.height],left:r.left,right:r.right,labelLeft:l.left,labelRight:l.right,buttonLeft:br.left,buttonRight:br.right,labelFits:t.scrollWidth<=t.clientWidth+1,hit:document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.closest('button')===b,pointer:is.pointerEvents,stroke:is.stroke,color:bs.color,bg:bs.backgroundColor==='rgba(0, 0, 0, 0)'?getComputedStyle(m).backgroundColor:bs.backgroundColor,reason:s?getComputedStyle(s).color:null,danger:b.classList.contains('danger')};}""")
        assert geometry['size']==[18,18] and min(geometry['shape'])>0 and geometry['hit'],(theme,action,geometry)
        assert geometry['buttonLeft']<=geometry['left']<geometry['right']<geometry['labelLeft']<=geometry['labelRight']<=geometry['buttonRight']+1
        assert geometry['labelFits'] and geometry['pointer']=='none' and geometry['stroke']==geometry['color']
        assert contrast(geometry['color'],geometry['bg'])>=4.5,(theme,action,geometry)
        assert geometry['danger']==(action in ['format','delete'])
        if geometry['danger']:
          red,green,blue=[int(v) for v in re.findall(r'\d+',geometry['color'])[:3]]
          assert red>green and red>blue
        if button.is_disabled():
          assert button.get_attribute('aria-disabled')=='true' and button.get_attribute('title')
          assert button.locator('small').inner_text() and contrast(geometry['reason'],geometry['bg'])>=4.5
        else: assert button.get_attribute('aria-disabled') is None
      page.keyboard.press('Escape');expect(menu).to_be_hidden()
    # Real pointer clicks at glyph coordinates, not only synthetic dispatch or
    # a DOM check. Dismiss every operation without confirming or adding to queue.
    queue_calls_before=page.evaluate('calls.filter(x=>x&&x.type).length')
    for action,selector,dialog,close in [
      ('resize',data_part,'#opd','#opCancel'),('label',data_part,'#opd','#opCancel'),
      ('letter',data_part,'#opd','#opCancel'),('format',data_part,'#opd','#opCancel'),
      ('delete',data_part,'#opd','#opCancel'),('create',free_part,'#opd','#opCancel'),
      ('convert',disk_mbr,'#opd','#opCancel'),('init',disk_raw,'#opd','#opCancel'),
      ('tablecheck',disk_mbr,'#checkDialog','#checkClose'),('health',disk_mbr,'#healthDialog','#healthClose'),
      ('surface',disk_mbr,'#scanDialog','#scanClose'),
      ('restoreplan',disk_mbr,'#restoreDialog','#rsClose')]:
      click_icon(selector,action);expect(page.locator(dialog)).to_be_visible()
      page.locator(close).click();expect(page.locator(dialog)).to_be_hidden()
    for action,selector in [('image',disk_vhd),('partimage',data_part)]:
      click_icon(selector,action);expect(page.locator('#copy')).to_be_visible();go('partitions')
    click_icon(data_part,'browse');assert page.evaluate('calls.at(-1).letter')=='D'
    click_icon(data_part,'sizecheck');expect(page.locator('#sizeOut')).to_contain_text('Najmniejszy rozmiar:')
    click_icon(disk_mbr,'report');assert page.evaluate('calls.at(-1)')=='report'
    click_icon(data_part,'details')
    assert page.evaluate('calls.filter(x=>x&&x.type).length')==queue_calls_before and page.locator('#queue').is_hidden()
    # Protected actions stay disabled even when clicked directly on the glyph.
    for action in ['format','delete']:
      show_menu(efi_part);button=button_for(action);assert button.is_disabled()
      before=page.evaluate('calls.length');x,y=icon_coords(button);page.mouse.click(x,y)
      expect(menu).to_be_visible();assert page.locator('#opd').is_hidden() and page.evaluate('calls.length')==before
      # Real keyboard focus traverses enabled menu items only, never the SVG.
      enabled=menu.locator('button:not(:disabled)').evaluate_all("(bs)=>bs.map(b=>b.dataset.act||b.dataset.menu)")
      page.keyboard.press('Home');assert page.evaluate('document.activeElement.dataset.act||document.activeElement.dataset.menu')==enabled[0]
      for item in enabled[1:]:
        page.keyboard.press('ArrowDown');assert page.evaluate('document.activeElement.dataset.act||document.activeElement.dataset.menu')==item
      page.keyboard.press('End');assert page.evaluate('document.activeElement.dataset.act||document.activeElement.dataset.menu')==enabled[-1]
      page.keyboard.press('Escape');expect(menu).to_be_hidden()
  assert set(known_icons)==set(labels) and len(set(known_icons.values()))==len(labels)
  print('PASS: all 18 context glyphs, full labels and accessible names, both themes, geometry/hit-testing, contrast, real icon clicks, danger, protected actions and keyboard')
  # Działy: karty robią to samo co menu, wybór dysku działa, a układ mieści się w oknie w każdym języku.
  page.evaluate("document.documentElement.dataset.theme='light'")
  page.locator(disk_mbr).click();go('diag');page.locator('.card[data-act="health"]').click();expect(page.locator('#healthDialog')).to_be_visible();page.locator('#healthClose').click()
  page.locator('[data-page-body="diag"] [data-disk]').select_option('2');go('convert')
  assert page.locator('.card[data-act="init"]').is_enabled() and page.locator('.card[data-act="convert"]').is_disabled()
  assert page.locator('.card[data-act="convert"] em').inner_text()=='Dysk jest pusty. Najpierw go zainicjuj.'
  page.locator('.card[data-act="init"]').click();expect(page.locator('#opd')).to_be_visible();page.locator('#opCancel').click()
  go('partitions');page.locator(data_part).click()
  assert page.locator('#side').is_visible() and page.locator('#actions > [data-act]').evaluate_all("b=>b.map(x=>x.dataset.act)")==['resize','label','letter','format','delete','browse','partimage']
  page.locator('#actions > [data-act="format"]').click();expect(page.locator('#opTitle')).to_contain_text('Formatuj');page.locator('#opCancel').click()
  page.locator('#actions summary').click();page.locator('#actions [data-act="sizecheck"]').click();expect(page.locator('#sizeOut')).to_contain_text('Najmniejszy rozmiar:')
  for size in [(820,560),(1000,650),(1500,900)]:
    page.set_viewport_size({'width':size[0],'height':size[1]})
    for name in ['partitions','images','convert','diag','repair']:
      go(name);assert page.evaluate("document.documentElement.scrollWidth<=innerWidth && document.documentElement.scrollHeight<=innerHeight && document.querySelector('main').scrollWidth<=document.querySelector('main').clientWidth"),(size,name,page.evaluate("[document.documentElement.scrollWidth,document.documentElement.scrollHeight,document.querySelector(\"main\").scrollWidth,document.querySelector(\"main\").clientWidth]"))
      if os.environ.get('PAKER_SHOTS'): page.screenshot(path=f"{os.environ['PAKER_SHOTS']}/{size[0]}-{name}.png")
  print('PASS: sections, cards, drive picker, side panel, layout')
  assert not errors, errors
  print('PASS: right-click map/table/free/disk, queue label target, protected disabled, check table, health, scan, browse, image, RAW reader, HEX, mismatch, VHD conversion, read-only restore plan, visual resize, bounds, stale response, keyboard, dark mode, no JS errors')
  browser.close()
