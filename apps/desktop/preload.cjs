'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('deskAssistant', {
  isNative: true,
  pickDirectory: () => ipcRenderer.invoke('desk:pick-directory'),
  getVersion: () => ipcRenderer.invoke('desk:get-version'),
  isPackaged: () => ipcRenderer.invoke('desk:is-packaged'),
  getPlatform: () => ipcRenderer.invoke('desk:get-platform'),
  checkForUpdates: () => ipcRenderer.invoke('desk:check-for-updates'),
  installUpdate: (offer) => ipcRenderer.invoke('desk:install-update', offer),
  openExternal: (url) => ipcRenderer.invoke('desk:open-external', url),
  windowMinimize: () => ipcRenderer.invoke('desk:window-minimize'),
  windowMaximizeToggle: () => ipcRenderer.invoke('desk:window-maximize-toggle'),
  windowClose: () => ipcRenderer.invoke('desk:window-close'),
  windowIsMaximized: () => ipcRenderer.invoke('desk:window-is-maximized'),
  onWindowState: (callback) => {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on('desk:window-state', handler);
    return () => ipcRenderer.removeListener('desk:window-state', handler);
  },
  onUpdateProgress: (callback) => {
    const handler = (_event, progress) => callback(progress);
    ipcRenderer.on('desk:update-progress', handler);
    return () => ipcRenderer.removeListener('desk:update-progress', handler);
  },
  showDecisionPrompt: (payload) =>
    ipcRenderer.invoke('desk:show-decision-prompt', payload),
  closeDecisionPrompt: () => ipcRenderer.invoke('desk:close-decision-prompt'),
  termStart: (cwd) => ipcRenderer.invoke('desk:term-start', cwd),
  termExec: (id, command) => ipcRenderer.invoke('desk:term-exec', id, command),
  termWrite: (id, data) => ipcRenderer.invoke('desk:term-write', id, data),
  termInterrupt: (id) => ipcRenderer.invoke('desk:term-interrupt', id),
  termDispose: (id) => ipcRenderer.invoke('desk:term-dispose', id),
  termPorts: () => ipcRenderer.invoke('desk:term-ports'),
  onTermData: (callback) => {
    const handler = (_event, id, data) => callback(id, data);
    ipcRenderer.on('desk:term-data', handler);
    return () => ipcRenderer.removeListener('desk:term-data', handler);
  },
  notifyAttention: (payload) =>
    ipcRenderer.invoke('desk:notify-attention', payload),
});
