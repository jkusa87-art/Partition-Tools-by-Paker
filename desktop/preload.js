'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const inv = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);
contextBridge.exposeInMainWorld('paker', {
  listDisks: inv('disks:list'), queueAdd: inv('queue:add'), queueUndo: inv('queue:undo'), queueClear: inv('queue:clear'), queueRun: inv('queue:run'),
  onProgress: (cb) => ipcRenderer.on('queue:progress', (_e, p) => cb(p)), supportedSize: inv('part:size'), checkTable: inv('table:check'), checkHealth: inv('disk:health'), scanDisk: inv('disk:scan'), cancelScan: inv('scan:cancel'), browseVolume: inv('volume:browse'), onScanProgress: (cb) => ipcRenderer.on('scan:progress', (_e, p) => cb(p)), checkConvert: inv('convert:check'), restoreTable: inv('table:restore'), saveReport: inv('report:save'),
  openSite: inv('site:open'), feedbackShot: inv('feedback:shot'), feedbackSend: inv('feedback:send')
});

