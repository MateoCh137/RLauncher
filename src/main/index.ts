import { mkdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, BrowserWindow, nativeImage, protocol, screen, shell } from 'electron'
import type { HardwareProfile, InstallProgress } from '../shared/types.ts'
import { ArtStore, dominantColor } from './art.ts'
import { Accounts } from './auth.ts'
import { openDatabase } from './database.ts'
import { DownloadManager } from './downloads/manager.ts'
import { EngineInstaller } from './engines/install.ts'
import { GameSession } from './engines/session.ts'
import { EngineStore } from './engines/store.ts'
import { registerIpc } from './ipc.ts'
import { Library } from './library.ts'
import { readHardware } from './system/hardware.ts'

const ACCENT_SAMPLE = { width: 48, height: 48 }
const EXTERNAL_HOSTS = new Set(['www.playstation.com', 'rpcs3.net', 'shadps4.net', 'github.com'])

protocol.registerSchemesAsPrivileged([{ scheme: 'art', privileges: { standard: true, secure: true } }])

function readAccent(png: Buffer): string | null {
  return dominantColor(nativeImage.createFromBuffer(png).resize(ACCENT_SAMPLE).toBitmap())
}

function serveArt(accounts: Accounts, library: Library, art: ArtStore): void {
  protocol.handle('art', async (request) => {
    const { hostname, pathname } = new URL(request.url)
    const kind = hostname === 'cover' || hostname === 'backdrop' ? hostname : null
    const user = accounts.current
    const name = kind && user && library.artName(user.id, Number(pathname.slice(1)), kind)
    if (!name) return new Response(null, { status: 404 })
    return new Response(new Uint8Array(await readFile(art.pathOf(name))), { headers: { 'Content-Type': 'image/png' } })
  })
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 940,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#cfd9da',
    webPreferences: { preload: join(import.meta.dirname, '../preload/index.cjs'), sandbox: true },
  })
  window.once('ready-to-show', () => window.show())
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.webContents.setWindowOpenHandler(({ url }) => {
    const { protocol: scheme, hostname } = new URL(url)
    if (scheme === 'https:' && EXTERNAL_HOSTS.has(hostname)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  return window
}

function cachedHardware(): () => Promise<HardwareProfile> {
  let profile: Promise<HardwareProfile> | null = null
  return () => {
    const { size, scaleFactor } = screen.getPrimaryDisplay()
    profile ??= readHardware({
      width: Math.round(size.width * scaleFactor),
      height: Math.round(size.height * scaleFactor),
    })
    return profile
  }
}

async function start(): Promise<void> {
  const data = app.getPath('userData')
  mkdirSync(data, { recursive: true })
  const db = openDatabase(join(data, 'library.db'))
  const accounts = new Accounts(db)
  const art = new ArtStore(join(data, 'art'), readAccent)
  const library = new Library(db, art)
  const store = new EngineStore(join(data, 'engines'))
  const window = createWindow()
  const send = (channel: string, payload: unknown) => {
    if (!window.isDestroyed()) window.webContents.send(channel, payload)
  }
  const reportProgress = (progress: InstallProgress) => send('install-progress', progress)
  const installer = new EngineInstaller(store, reportProgress)
  const session = new GameSession(store, {
    onChange: (state) => send('session-changed', state),
    onPlayed: (gameId, startedAt, seconds) => library.recordPlay(gameId, startedAt, seconds),
  })

  const downloads = new DownloadManager(db, library, join(app.getPath('downloads'), 'RLauncher'), () => {
    if (accounts.current) send('downloads-changed', downloads.list(accounts.current.id))
  })

  serveArt(accounts, library, art)
  registerIpc({
    window,
    accounts,
    library,
    downloads,
    store,
    installer,
    session,
    reportProgress,
    hardware: cachedHardware(),
    locale: app.getPreferredSystemLanguages()[0] ?? app.getLocale(),
  })
  app.on('second-instance', () => window.focus())
  app.on('will-quit', () => session.recordUnfinished())

  if (process.env.ELECTRON_RENDERER_URL) await window.loadURL(process.env.ELECTRON_RENDERER_URL)
  else await window.loadFile(join(import.meta.dirname, '../renderer/index.html'))
}

if (app.requestSingleInstanceLock()) {
  app.on('window-all-closed', () => app.quit())
  void app.whenReady().then(start)
} else {
  app.quit()
}
