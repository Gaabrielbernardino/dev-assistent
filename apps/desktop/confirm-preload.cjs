'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('confirmPopup', {
  getPayload: () => ipcRenderer.invoke('confirm-popup:get-payload'),
  resolve: (result) => ipcRenderer.send('confirm-popup:resolve', result),
});
