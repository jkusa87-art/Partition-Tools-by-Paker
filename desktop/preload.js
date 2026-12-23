'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const inv = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);
contextBridge.exposeInMainWorld('paker', {
  listDisks: inv('disks:list'), queueAdd: inv('queue:add'), queueUndo: inv('queue:undo'), queueClear: inv('queue:clear'), queueRun: inv('queue:run'),
  onProgress: (cb) => ipcRenderer.on('queue:progress', (_e, p) => cb(p)), supportedSize: inv('part:size'), checkTable: inv('table:check'), checkHealth: inv('disk:health'), scanDisk: inv('disk:scan'), cancelScan: inv('scan:cancel'), browseVolume: inv('volume:browse'), copyStart: inv('copy:start'), copyResume: inv('copy:resume'), copyShow: inv('copy:show'), onCopyProgress: (cb) => ipcRenderer.on('copy:progress', (_e,p)=>cb(p)), cancelImage: inv('image:cancel'), inspectImage: inv('image:inspect'), cancelInspect: inv('image:inspect-cancel'), imageHex: inv('image:hex'), closeInspect: inv('image:inspect-close'), convertVhd: inv('image:vhd'), cancelVhd: inv('vhd:cancel'), restorePick: inv('restore:pick'), restoreStart: inv('restore:start'), onRestoreProgress: cb=>ipcRenderer.on('restore:progress',(_e,p)=>cb(p)), onVhdProgress: cb=>ipcRenderer.on('vhd:progress',(_e,p)=>cb(p)), onVerifyProgress: cb=>ipcRenderer.on('image:verify-progress',(_e,p)=>cb(p)), onScanProgress: (cb) => ipcRenderer.on('scan:progress', (_e, p) => cb(p)), checkConvert: inv('convert:check'), restoreTable: inv('table:restore'), saveReport: inv('report:save'),
  openSite: inv('site:open'), feedbackShot: inv('feedback:shot'), feedbackSend: inv('feedback:send')
});
contextBridge.exposeInMainWorld('pakerFolder', (a) => ipcRenderer.invoke('paker-folder', a));
