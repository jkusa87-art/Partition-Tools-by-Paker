'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, clipboard } = require('electron');
const fs = require('fs');
const path = require('path');
const disks = require('./lib/disks');
const { textReport } = require('./lib/layout');
const { createQueue } = require('./lib/queue');

const queue = createQueue({ read: disks.listDisks, execute: disks.execute });

const SITE = 'https://jkusa87-art.github.io/';
const MAIL = 'j.kusa87@gmail.com';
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
    if (url.startsWith('https://jkusa87-art.github.io/')) shell.openExternal(url); // baner
    return { action: 'deny' };
  });
  win.on('close', (e) => {
    if (!queue.busy) return;
    e.preventDefault();
    dialog.showMessageBox(win, { type: 'warning', message: 'Trwa zmiana na dysku. Zamknięcie programu lub wyłączenie komputera może uszkodzić dane.' });
  });
  win.on('closed', () => { win = null; });
}

const keep = (s) => { last = s; return s; };
ipcMain.handle('disks:list', async () => keep(await queue.load()));
ipcMain.handle('queue:add', (_e, op) => keep(queue.add(op)));
ipcMain.handle('queue:undo', () => keep(queue.undo()));
ipcMain.handle('queue:clear', () => keep(queue.clear()));
ipcMain.handle('queue:run', async (_e, confirm) => keep(await queue.run(confirm, (p) => { if (win) win.webContents.send('queue:progress', p); })));
ipcMain.handle('part:size', (_e, { disk, partition }) => disks.supportedSize(disk, partition));
ipcMain.handle('report:save', async () => {
  if (!last) return null;
  const name = `Partycje-${new Date().toISOString().slice(0, 10)}.txt`;
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), name), filters: [{ name: 'Tekst', extensions: ['txt'] }] });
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

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(createWindow);
  app.on('window-all-closed', () => app.quit());
}
