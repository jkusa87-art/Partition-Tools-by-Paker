'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const inv = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);
contextBridge.exposeInMainWorld('paker', {
  listDisks: inv('disks:list'), supportedSize: inv('part:size'), saveReport: inv('report:save'),
  openSite: inv('site:open'), feedbackShot: inv('feedback:shot'), feedbackSend: inv('feedback:send')
});
