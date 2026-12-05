// The Hub window only gets its own narrow bridge: Hub actions, its data, and a keyboard-focus switch for typing.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('hub', {
  invoke: (a) => ipcRenderer.invoke('hub:invoke', a),
  typing: (on) => ipcRenderer.invoke('hub:typing', !!on),
  brand: () => ipcRenderer.invoke('hub:brand'),
  on: (fn) => ipcRenderer.on('hub:data', (_e, topic, v) => fn(topic, v))
});
