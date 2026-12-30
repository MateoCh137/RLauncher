import { contextBridge, type IpcRendererEvent, ipcRenderer, webUtils } from 'electron'
import type { LauncherApi } from '../shared/types.ts'

function subscribe<T>(channel: string, listener: (payload: T) => void): () => void {
  const wrapped = (_event: IpcRendererEvent, payload: T) => listener(payload)
  ipcRenderer.on(channel, wrapped)
  return () => ipcRenderer.off(channel, wrapped)
}

const api: LauncherApi = {
  accounts: () => ipcRenderer.invoke('accounts'),
  currentUser: () => ipcRenderer.invoke('currentUser'),
  signUp: (input) => ipcRenderer.invoke('signUp', input),
  logIn: (input) => ipcRenderer.invoke('logIn', input),
  logOut: () => ipcRenderer.invoke('logOut'),
  games: () => ipcRenderer.invoke('games'),
  folders: () => ipcRenderer.invoke('folders'),
  addFolder: () => ipcRenderer.invoke('addFolder'),
  addFiles: () => ipcRenderer.invoke('addFiles'),
  removeFolder: (path) => ipcRenderer.invoke('removeFolder', path),
  rescan: () => ipcRenderer.invoke('rescan'),
  addPaths: (paths) => ipcRenderer.invoke('addPaths', paths),
  removeGame: (id) => ipcRenderer.invoke('removeGame', id),
  setFavorite: (id, favorite) => ipcRenderer.invoke('setFavorite', id, favorite),
  setPreset: (id, preset) => ipcRenderer.invoke('setPreset', id, preset),
  plan: (id) => ipcRenderer.invoke('plan', id),
  launch: (id) => ipcRenderer.invoke('launch', id),
  stop: () => ipcRenderer.invoke('stop'),
  session: () => ipcRenderer.invoke('session'),
  catalog: () => ipcRenderer.invoke('catalog'),
  downloads: () => ipcRenderer.invoke('downloads'),
  downloadFolder: () => ipcRenderer.invoke('downloadFolder'),
  chooseDownloadFolder: () => ipcRenderer.invoke('chooseDownloadFolder'),
  downloadFromCatalog: (id) => ipcRenderer.invoke('downloadFromCatalog', id),
  downloadFromLink: (url) => ipcRenderer.invoke('downloadFromLink', url),
  pauseDownload: (id) => ipcRenderer.invoke('pauseDownload', id),
  resumeDownload: (id) => ipcRenderer.invoke('resumeDownload', id),
  discardDownload: (id) => ipcRenderer.invoke('discardDownload', id),
  hardware: () => ipcRenderer.invoke('hardware'),
  engines: () => ipcRenderer.invoke('engines'),
  installEngine: (id) => ipcRenderer.invoke('installEngine', id),
  installFirmware: (id) => ipcRenderer.invoke('installFirmware', id),
  installPackage: (id) => ipcRenderer.invoke('installPackage', id),
  unzipGame: (id) => ipcRenderer.invoke('unzipGame', id),
  openEngineData: (id) => ipcRenderer.invoke('openEngineData', id),
  pathForFile: (file) => webUtils.getPathForFile(file),
  onSession: (listener) => subscribe('session-changed', listener),
  onDownloads: (listener) => subscribe('downloads-changed', listener),
  onInstallProgress: (listener) => subscribe('install-progress', listener),
}

contextBridge.exposeInMainWorld('launcher', api)
