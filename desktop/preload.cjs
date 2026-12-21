/** 最小权限桥：渲染层没有 Node，只能调用这里列出的桌面动作。 */
const { contextBridge, ipcRenderer } = require('electron')

const on = (channel) => (callback) => {
  const listener = (_event, payload) => { try { callback(payload) } catch { /* ignore renderer callback error */ } }
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

contextBridge.exposeInMainWorld('forge', {
  getState: () => ipcRenderer.invoke('forge:get-state'),
  setDraft: (text) => ipcRenderer.invoke('forge:set-draft', text),
  setLevel: (level) => ipcRenderer.invoke('forge:set-level', level),
  pasteClipboard: () => ipcRenderer.invoke('forge:paste-clipboard'),
  generate: (level) => ipcRenderer.invoke('forge:generate', level),
  cancel: () => ipcRenderer.invoke('forge:cancel'),
  undo: () => ipcRenderer.invoke('forge:undo'),
  redo: () => ipcRenderer.invoke('forge:redo'),
  copyCurrent: () => ipcRenderer.invoke('forge:copy-current'),
  getRuntime: () => ipcRenderer.invoke('forge:runtime'),
  hide: () => ipcRenderer.invoke('forge:hide'),
  expandFromOrb: () => ipcRenderer.invoke('orb:expand'),
  getOrbPosition: () => ipcRenderer.invoke('orb:position'),
  moveOrb: (position) => ipcRenderer.send('orb:move', position),
  showOrbMenu: () => ipcRenderer.invoke('orb:menu'),
  quit: () => ipcRenderer.invoke('app:quit'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (payload) => ipcRenderer.invoke('settings:save', payload),
  onState: on('forge:state'),
  onShown: on('forge:shown'),
  onPrepareUnfold: on('forge:prepare-unfold'),
  onFold: on('forge:fold'),
  onOpenSettings: on('forge:open-settings'),
})
