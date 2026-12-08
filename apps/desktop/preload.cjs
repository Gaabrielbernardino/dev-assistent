'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('deskAssistant', {
  isNative: true,
  pickDirectory: () => ipcRenderer.invoke('desk:pick-directory'),
});
