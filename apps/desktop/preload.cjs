'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('deskAssistant', {
  isNative: true,
  pickDirectory: () => ipcRenderer.invoke('desk:pick-directory'),
  windowMinimize: () => ipcRenderer.invoke('desk:window-minimize'),
  windowMaximizeToggle: () => ipcRenderer.invoke('desk:window-maximize-toggle'),
  windowClose: () => ipcRenderer.invoke('desk:window-close'),
  windowIsMaximized: () => ipcRenderer.invoke('desk:window-is-maximized'),
  onWindowState: (callback) => {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on('desk:window-state', handler);
    return () => ipcRenderer.removeListener('desk:window-state', handler);
  },
});
