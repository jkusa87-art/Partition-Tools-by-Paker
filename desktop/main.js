'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, clipboard, powerSaveBlocker } = require('electron');
require('./menu-pol.js'); // Wklej pod prawym przyciskiem
const idle = require('./zajete.js'); // przed pierwszym ipcMain.handle
const fs = require('fs');
const path = require('path');
const saveDir = require('./paker-folder')('Narzędzia partycji', 'Partition Tools'); // Pulpit/Paker/<nazwa>, do zmiany w ustawieniach
const disks = require('./lib/disks');
const { textReport } = require('./lib/layout');
const { createQueue } = require('./lib/queue');
const { createJournal } = require('./lib/journal');
const convert = require('./lib/convert');
const imageReader = require('./lib/image-reader');
const fixedVhd = require('./lib/fixed-vhd');
const partitionVhd = require('./lib/partition-vhd');

const journalPath = () => path.join(app.getPath('userData'), 'operations.jsonl');
const queue = createQueue({ read: disks.listDisks, execute: disks.execute, journal: createJournal(journalPath) });
let restoring = false, inspecting = false, scanController = null, imageController = null, readerController = null, selectedImage = null, vhdController = null;
function noRestore() { if (restoring || inspecting) throw new Error('Trwa przywracanie lub diagnostyka dysku.'); }
function diagnosticGuard() { noRestore(); if (queue.busy || !last || last.stale || last.ops.length) throw new Error('Najpierw odśwież dyski lub wyczyść kolejkę.'); }

// kopie tablic partycji sprzed konwersji
const oldBackups = () => path.join(app.getPath('documents'), 'Partition Tools - kopie'); // do wersji 0.3.28
const backups = () => path.join(saveDir.current(), 'Kopie tablic partycji');
const hasBackup = (d) => { try { return fs.readdirSync(d).some((n) => /\.ptbak$/i.test(n)); } catch { return false; } };
const SITE = 'https://pakersoft.com/';
const MAIL = 'pakersoft@gmail.com';
let win = null, last = null, shot = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1240, height: 860, minWidth: 900, minHeight: 620, backgroundColor: '#455a64',
    title: 'Partition Tools by Paker', icon: path.join(__dirname, 'build', 'icon.png'), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url); // baner (adres z naszej listy banerów)
    return { action: 'deny' };
  });
  win.on('close', (e) => {
    if (!queue.busy && !restoring && !inspecting) return;
    e.preventDefault();
    dialog.showMessageBox(win, { type: 'warning', message: inspecting ? 'Trwa diagnostyka. Poczekaj lub zatrzymaj skanowanie.' : 'Trwa zmiana na dysku. Zamknięcie programu lub wyłączenie komputera może uszkodzić dane.' });
  });
  win.on('closed', () => { win = null; });
}

const keep = (s) => { last = s; return s; };
ipcMain.handle('disks:list', async () => { noRestore(); return keep(await queue.load()); });
ipcMain.handle('queue:add', (_e, op) => { noRestore(); return keep(queue.add(op)); });
ipcMain.handle('queue:undo', () => { noRestore(); return keep(queue.undo()); });
ipcMain.handle('queue:clear', () => { noRestore(); return keep(queue.clear()); });
ipcMain.handle('queue:run', async (_e, confirm) => { noRestore(); return keep({...await queue.run(confirm, (p) => { if (win && !win.isDestroyed()) win.webContents.send('queue:progress', p); }), journalPath: journalPath() }); });
ipcMain.handle('part:size', (_e, { disk, partition }) => { noRestore(); return disks.supportedSize(disk, partition); });
ipcMain.handle('convert:check', (_e, op) => { noRestore(); return queue.check(op, disks.checkConvert); });
ipcMain.handle('table:check', async (_e, target) => {
  diagnosticGuard();
  inspecting = true;
  try { return await disks.checkTable(target); } finally { inspecting = false; }
});
ipcMain.handle('disk:health', async (_e,target) => {
  diagnosticGuard(); inspecting=true;
  try { return await disks.checkHealth(target); } finally { inspecting=false; }
});
ipcMain.handle('disk:scan', async (_e,{target,mode}) => {
  diagnosticGuard(); inspecting=true; scanController=new AbortController();
  try { return await disks.scanDisk(target,mode,scanController.signal,p=>{if(win&&!win.isDestroyed()) win.webContents.send('scan:progress',p);}); }
  finally { scanController=null; inspecting=false; }
});
ipcMain.handle('scan:cancel', () => { scanController?.abort(); });
let copied=null; // ostatnia kopia – do przycisku „Pokaż w folderze”
const copyProgress=p=>{if(win&&!win.isDestroyed()){win.webContents.send('copy:progress',p);const all=p.size*2||1;win.setProgressBar(Math.min(1,Math.max(.01,((p.copied||0)+(p.bad||0)+(p.verified||0))/all)));}};
async function copyRun(fn){
  diagnosticGuard();inspecting=true;imageController=new AbortController();const awake=powerSaveBlocker.start('prevent-app-suspension');
  try{const r=await fn(imageController.signal);if(r.results?.length)copied=r.results[r.results.length-1].file||r.folder||null;return r;}
  finally{powerSaveBlocker.stop(awake);imageController=null;inspecting=false;if(win&&!win.isDestroyed())win.setProgressBar(-1);}
}
ipcMain.handle('copy:start',(_e,{target,job})=>copyRun(async signal=>{
  if(!Number.isSafeInteger(target?.disk)||target.disk<0||!['disk','partitions'].includes(job?.scope)||!['normal','rescue'].includes(job.mode))throw Error('Nieprawidłowy dysk.');
  let output;
  if(job.scope==='disk'){const pick=await dialog.showSaveDialog(win,{title:'Zapisz kopię dysku',defaultPath:path.join(saveDir(),`Dysk-${target.disk}-${new Date().toISOString().slice(0,10)}.img`),filters:[{name:'Obraz sektorowy',extensions:['img']}]});output=pick.canceled?null:pick.filePath;}
  else{const pick=await dialog.showOpenDialog(win,{title:'Gdzie zapisać kopię partycji?',properties:['openDirectory','createDirectory']});output=pick.canceled?null:pick.filePaths[0];}
  if(!output)return {status:'no-file'};
  return disks.copyJob().start(target,job,output,signal,copyProgress);
}));
ipcMain.handle('copy:resume',(_e,options)=>copyRun(async signal=>{
  const pick=await dialog.showOpenDialog(win,{title:'Wskaż mapę przerwanej kopii',properties:['openFile'],filters:[{name:'Mapa kopii',extensions:['map']}]});
  if(pick.canceled||!pick.filePaths[0])return {status:'no-file'};
  return disks.copyJob().resume(pick.filePaths[0],options,signal,copyProgress);
}));
ipcMain.handle('copy:show',()=>{if(copied)shell.showItemInFolder(copied);});
ipcMain.handle('image:cancel',()=>{ imageController?.abort(); });

function readerGuard() { noRestore(); if (queue.busy || last?.ops.length) throw Error('Najpierw zastosuj lub wyczyść pozostałe.'); }
ipcMain.handle('image:inspect', async (_e,options) => {
  readerGuard(); inspecting=true; readerController=new AbortController();selectedImage=null;
  try {
    const pick=await dialog.showOpenDialog(win,{title:'Otwórz obraz RAW',properties:['openFile'],filters:[{name:'Obraz sektorowy',extensions:['img']}]});
    if(pick.canceled||!pick.filePaths[0])return {status:'no-file'};
    const {fingerprint,...result}=await imageReader.inspectImage(pick.filePaths[0],{sectorChoice:options?.sectorChoice,verify:options?.verify,signal:readerController.signal,progress:p=>{if(win&&!win.isDestroyed())win.webContents.send('image:verify-progress',p);}});
    if(result.status==='completed')selectedImage={file:pick.filePaths[0],fingerprint};
    return result;
  }finally{readerController=null;inspecting=false;}
});
ipcMain.handle('image:inspect-cancel',()=>{readerController?.abort();});
ipcMain.handle('image:hex',async (_e,offset)=>{
  readerGuard();if(!selectedImage)throw Error('Najpierw otwórz obraz RAW.');inspecting=true;
  try{return await imageReader.readHex(selectedImage.file,selectedImage.fingerprint,offset);}
  catch(e){selectedImage=null;throw e;}finally{inspecting=false;}
});
ipcMain.handle('image:inspect-close',()=>{noRestore();selectedImage=null;});
ipcMain.handle('image:vhd',async(_e,scope='disk')=>{
  if(!['disk','partition'].includes(scope))throw Error('Nieprawidłowy zakres obrazu.');
  readerGuard();inspecting=true;vhdController=new AbortController();
  try{
    const pick=await dialog.showOpenDialog(win,{title:scope==='partition'?'Wybierz obraz .pimg':'Wybierz obraz RAW z raportem SHA-256',properties:['openFile'],filters:[{name:'Obraz sektorowy',extensions:[scope==='partition'?'pimg':'img']}]});
    if(pick.canceled||!pick.filePaths[0])return {status:'no-file'};
    if(vhdController.signal.aborted)return {status:'cancelled'};
    const source=pick.filePaths[0],expected=await (scope==='partition'?partitionVhd:fixedVhd).prepareSource(source);
    const save=await dialog.showSaveDialog(win,{title:'Zapisz nowy dysk VHD',defaultPath:path.join(saveDir(),path.parse(source).name+'.vhd'),filters:[{name:'Wirtualny dysk twardy',extensions:['vhd']}]});
    if(save.canceled||!save.filePath)return {status:'no-file'};
    return await (scope==='partition'?disks.restorePartitionToVhd:disks.convertToVhd)(source,save.filePath,expected,vhdController.signal,p=>{if(win&&!win.isDestroyed())win.webContents.send('vhd:progress',p);});
  }finally{vhdController=null;inspecting=false;}
});
ipcMain.handle('vhd:cancel',()=>{vhdController?.abort();});
let restoreInfo=null; // sprawdzony plik kopii; okno przekazuje tylko wybrany cel
const restoreJob=disks.restoreJob(createJournal(journalPath));
const restoreProgress=p=>{if(win&&!win.isDestroyed())win.webContents.send('restore:progress',p);};
ipcMain.handle('restore:pick',()=>copyRun(async signal=>{
  restoreInfo=null;const pick=await dialog.showOpenDialog(win,{title:'Wybierz kopię',properties:['openFile'],filters:[{name:'Kopie dysków i partycji',extensions:['img','pimg']}]});
  if(pick.canceled||!pick.filePaths[0])return {status:'no-file'};
  const r=await restoreJob.inspect(pick.filePaths[0],signal,restoreProgress);
  if(r.status!=='ready')return r;restoreInfo=r.info;const {stat,parts,source,...info}=r.info;return {...r,info};
}));
ipcMain.handle('restore:start',(_e,target)=>copyRun(async signal=>{
  if(!restoreInfo)throw Error('Najpierw wybierz plik kopii.');
  if(!Number.isSafeInteger(target?.disk)||target.disk<0)throw Error('Nieprawidłowy dysk.');
  const info=restoreInfo;restoreInfo=null;const r=await restoreJob.start(info,target,signal,restoreProgress);if(!r.writeAttempted)restoreInfo=info;return r;
}));

ipcMain.handle('volume:browse', async (_e,target) => {
  diagnosticGuard(); inspecting=true;
  try { const folder=await disks.browseVolume(target); const error=await shell.openPath(folder); if(error) throw new Error(error); return true; }
  finally { inspecting=false; }
});
ipcMain.handle('table:restore', async () => {
  if (queue.busy || restoring || inspecting || last?.ops.length) throw new Error('Trwa wykonywanie operacji.');
  restoring = true;
  try {
  convert.setBackupDir(backups());
  const pick = await dialog.showOpenDialog(win, { title: 'Kopia tablicy partycji', defaultPath: !hasBackup(backups()) && hasBackup(oldBackups()) ? oldBackups() : backups(), properties: ['openFile'], filters: [{ name: 'Kopia tablicy partycji', extensions: ['ptbak'] }] });
  if (pick.canceled || !pick.filePaths[0]) return null;
  if ((await fs.promises.stat(pick.filePaths[0])).size > 4 * 1024 * 1024) throw new Error('To nie jest kopia tablicy partycji.');
  const text = await fs.promises.readFile(pick.filePaths[0], 'utf8');
  const b = convert.readBackup(text);
  const ask = await dialog.showMessageBox(win, {
    type: 'warning', buttons: ['Anuluj', 'Przywróć'], defaultId: 0, cancelId: 0,
    message: `Przywrócić tablicę ${b.style} na dysku ${b.model || ''}?`,
    detail: 'Rób to tylko, jeśli po konwersji niczego więcej na tym dysku nie zmieniałeś. Partycje utworzone później znikną.'
  });
  if (ask.response !== 1) return null;
  return await disks.restoreBackup(text);
  } finally { restoring = false; }
});
ipcMain.handle('report:save', async () => {
  if (!last) return null;
  const name = `Partycje-${new Date().toISOString().slice(0, 10)}.txt`;
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(saveDir(), name), filters: [{ name: 'Tekst', extensions: ['txt'] }] });
  if (r.canceled || !r.filePath) return null;
  await fs.promises.writeFile(r.filePath, '﻿' + textReport(last), 'utf8');
  return r.filePath;
});
ipcMain.handle('site:open', () => shell.openExternal(SITE));

// Prześlij uwagi: zrzut okna trafia do schowka, wiadomość otwiera się w Gmailu
ipcMain.handle('feedback:shot', async () => { shot = await win.webContents.capturePage(); return shot.toDataURL(); });
ipcMain.handle('feedback:send', async (_e, { kind, text, withShot, withInfo }) => {
  const info = withInfo ? `\n\n---\n- Partition Tools: ${app.getVersion()}\n- System: ${(last && last.os) || process.platform}` : '';
  const paste = withShot && shot ? '\n\n(Tu wklej zrzut okna: Ctrl+V)' : '';
  if (withShot && shot) clipboard.writeImage(shot);
  const body = String(text || '').slice(0, 1500) + info + paste;
  const subject = `[${String(kind).slice(0, 20)}] Partition Tools by Paker`;
  await shell.openExternal(`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(MAIL)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`);
});

if (require('./administrator.js')({ app, dialog, name: 'Partition Tools by Paker', text: { pl: 'Program potrzebuje zgody administratora, aby czytać i zmieniać partycje.', en: 'The program needs administrator permission to read and change partitions.' } })) app.exit(0);
else if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => { process.env.PAKER_NOTES = app.getPath('userData'); convert.setBackupDir(backups()); createWindow();
    // zaplanowanych zmian nie przenosimy: układ dysku mógłby być już inny, więc z kolejką program się nie zamyka
    const work = require('./praca.js')({ app, window: () => win, idle, may: () => !queue.busy && !restoring && !inspecting && !(last && last.ops && last.ops.length) }); work.restore(); // aktualizacja otwartego programu
    require('./wznowienie.js')(app, work.save);
  });
  app.on('window-all-closed', () => app.quit());
}

