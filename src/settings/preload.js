// The settings window's bridge: three actions (home, homeSetup, hubGov) and pushed Hub data.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  invoke: (name, arg) => ipcRenderer.invoke('settings:invoke', name, arg),
  onData: (fn) => ipcRenderer.on('settings:data', (_e, topic, v) => fn(topic, v)),
});
