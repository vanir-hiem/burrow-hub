// The settings window's bridge: four actions (home, homeSetup, hubGov, updates) and pushed Hub data.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  invoke: (name, arg) => ipcRenderer.invoke('settings:invoke', name, arg),
  onData: (fn) => ipcRenderer.on('settings:data', (_e, topic, v) => fn(topic, v)),
});
