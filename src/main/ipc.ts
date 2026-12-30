import { cp, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { type BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { z } from 'zod'
import type { EngineId, HardwareProfile, InstallProgress, Result, ScanSummary } from '../shared/types.ts'
import type { Accounts } from './auth.ts'
import { CATALOG } from './downloads/catalog.ts'
import { parseLink } from './downloads/link.ts'
import type { DownloadManager } from './downloads/manager.ts'
import { engineFor } from './engines/catalog.ts'
import type { EngineInstaller } from './engines/install.ts'
import { buildPlan } from './engines/plan.ts'
import type { GameSession } from './engines/session.ts'
import type { EngineStore } from './engines/store.ts'
import { UserError } from './errors.ts'
import type { Library } from './library.ts'
import { unzipBeside } from './zip.ts'

export interface Services {
  window: BrowserWindow
  accounts: Accounts
  library: Library
  downloads: DownloadManager
  store: EngineStore
  installer: EngineInstaller
  session: GameSession
  hardware(): Promise<HardwareProfile>
  locale: string
  reportProgress(progress: InstallProgress): void
}

const PROGRESS_INTERVAL_MS = 120

const credentials = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'El nombre necesita al menos 2 caracteres.')
    .max(24, 'El nombre admite hasta 24 caracteres.'),
  password: z
    .string()
    .min(8, 'La contraseña necesita al menos 8 caracteres.')
    .max(200, 'La contraseña admite hasta 200 caracteres.'),
  remember: z.boolean(),
})
const id = z.number().int().positive()
const path = z.string().min(1).max(4096)
const engineId = z.enum(['rpcs3', 'shadps4'])
const preset = z.enum(['auto', 'performance', 'balanced', 'quality'])

function describeError(error: unknown): string {
  if (error instanceof UserError) return error.message
  if (error instanceof z.ZodError) return error.issues[0]?.message ?? 'Datos no válidos.'
  console.error(error)
  return `Algo falló por dentro: ${error instanceof Error ? error.message : String(error)}`
}

function createHandler(window: BrowserWindow) {
  return <Args extends unknown[], T>(
    channel: string,
    schema: z.ZodType<Args>,
    action: (...args: Args) => T | Promise<T>,
  ): void => {
    ipcMain.handle(channel, async (event, ...args): Promise<Result<T>> => {
      if (event.senderFrame !== window.webContents.mainFrame) return { ok: false, message: 'Origen no permitido.' }
      try {
        return { ok: true, data: await action(...schema.parse(args)) }
      } catch (error) {
        return { ok: false, message: describeError(error) }
      }
    })
  }
}

type Handle = ReturnType<typeof createHandler>

function registerAccounts(handle: Handle, { accounts, session }: Services): void {
  handle('accounts', z.tuple([]), () => accounts.list())
  handle('currentUser', z.tuple([]), () => accounts.current)
  handle('signUp', z.tuple([credentials]), (input) => accounts.signUp(input))
  handle('logIn', z.tuple([credentials]), (input) => accounts.logIn(input))
  handle('logOut', z.tuple([]), () => {
    if (session.state.phase === 'running') throw new UserError('Cierra el juego antes de salir de tu cuenta.')
    accounts.logOut()
    return null
  })
}

async function pickPath(window: BrowserWindow, options: Electron.OpenDialogOptions): Promise<string | null> {
  const { filePaths } = await dialog.showOpenDialog(window, options)
  return filePaths[0] ?? null
}

function registerLibrary(handle: Handle, { accounts, library, window }: Services): void {
  const userId = () => accounts.requireUser().id
  handle('games', z.tuple([]), () => library.games(userId()))
  handle('folders', z.tuple([]), () => library.folders(userId()))
  handle('addFolder', z.tuple([]), async (): Promise<ScanSummary | null> => {
    const user = userId()
    const folder = await pickPath(window, { title: 'Elige la carpeta de tus juegos', properties: ['openDirectory'] })
    if (!folder) return null
    library.addFolder(user, folder)
    return library.scan(user, [folder])
  })
  handle('addFiles', z.tuple([]), async (): Promise<ScanSummary | null> => {
    const user = userId()
    const { filePaths } = await dialog.showOpenDialog(window, {
      title: 'Elige tus juegos',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Juegos', extensions: ['iso', 'pkg', 'zar', 'zip', 'ISO', 'PKG', 'ZAR', 'ZIP'] },
        { name: 'Todos los archivos', extensions: ['*'] },
      ],
    })
    return filePaths.length > 0 ? library.scan(user, filePaths) : null
  })
  handle('removeFolder', z.tuple([path]), (folder) => {
    library.removeFolder(userId(), folder)
    return null
  })
  handle('rescan', z.tuple([]), () => library.scan(userId(), library.folders(userId())))
  handle('addPaths', z.tuple([z.array(path).min(1).max(100)]), (paths) => library.scan(userId(), paths))
  handle('removeGame', z.tuple([id]), (game) => {
    library.removeGame(userId(), game)
    return null
  })
  handle('setFavorite', z.tuple([id, z.boolean()]), (game, favorite) => {
    library.setFavorite(userId(), game, favorite)
    return null
  })
  handle('setPreset', z.tuple([id, preset]), (game, value) => {
    library.setPreset(userId(), game, value)
    return null
  })
}

function registerPlay(handle: Handle, services: Services): void {
  const { accounts, library, session, store, hardware, locale } = services
  const prepare = async (gameId: number) => {
    const game = library.game(accounts.requireUser().id, gameId)
    const profile = await hardware()
    return { game, profile, plan: buildPlan(game, profile, store.status(engineFor(game.platform).id)) }
  }
  handle('plan', z.tuple([id]), async (gameId) => (await prepare(gameId)).plan)
  handle('launch', z.tuple([id]), async (gameId) => {
    const { game, profile, plan } = await prepare(gameId)
    const blocker = plan.blockers[0]
    if (blocker) throw new UserError(blocker.message)
    await session.start(game, profile, locale)
    return null
  })
  handle('stop', z.tuple([]), () => {
    session.stop()
    return null
  })
  handle('session', z.tuple([]), () => session.state)
}

function registerUnzip(handle: Handle, { accounts, library, reportProgress }: Services): void {
  const active = new Set<number>()
  handle('unzipGame', z.tuple([id]), async (gameId) => {
    const user = accounts.requireUser().id
    const game = library.game(user, gameId)
    if (game.format !== 'zip') throw new UserError('Ese juego no está en un ZIP.')
    if (active.has(gameId)) throw new UserError('Ese ZIP ya se está descomprimiendo.')
    active.add(gameId)
    try {
      let reportedAt = 0
      const target = await unzipBeside(game.path, (receivedBytes, totalBytes) => {
        if (Date.now() - reportedAt < PROGRESS_INTERVAL_MS) return
        reportedAt = Date.now()
        reportProgress({ engine: engineFor(game.platform).id, stage: 'unzipping', receivedBytes, totalBytes })
      })
      const { found } = await library.scan(user, [target])
      if (found === 0) throw new UserError(`Descomprimido en ${target}, pero no se pudo reconocer el juego.`)
      library.markInstalled(user, gameId)
      return null
    } finally {
      active.delete(gameId)
    }
  })
}

function registerDownloads(handle: Handle, { accounts, downloads, window }: Services): void {
  const userId = () => accounts.requireUser().id
  handle('catalog', z.tuple([]), () => CATALOG.map(({ url: _url, fileName: _fileName, sha256: _sha256, ...game }) => game))
  handle('downloads', z.tuple([]), () => downloads.list(userId()))
  handle('downloadFolder', z.tuple([]), () => downloads.folder(userId()))
  handle('chooseDownloadFolder', z.tuple([]), async () => {
    const user = userId()
    const folder = await pickPath(window, {
      title: 'Elige dónde guardar las descargas',
      properties: ['openDirectory', 'createDirectory'],
    })
    if (folder) downloads.setFolder(user, folder)
    return downloads.folder(user)
  })
  handle('downloadFromCatalog', z.tuple([z.string()]), async (catalogId) => {
    const entry = CATALOG.find((game) => game.id === catalogId)
    if (!entry) throw new UserError('Ese juego ya no está en el catálogo.')
    await downloads.start(userId(), { ...entry, catalogId })
    return null
  })
  handle('downloadFromLink', z.tuple([z.string().max(4096)]), async (link) => {
    const { url, title } = parseLink(link)
    await downloads.start(userId(), { url, title, catalogId: null, fileName: null, sha256: null })
    return null
  })
  handle('pauseDownload', z.tuple([id]), (download) => {
    downloads.pause(userId(), download)
    return null
  })
  handle('resumeDownload', z.tuple([id]), (download) => {
    downloads.resume(userId(), download)
    return null
  })
  handle('discardDownload', z.tuple([id]), async (download) => {
    await downloads.discard(userId(), download)
    return null
  })
}

async function installPs3Firmware({ window, session, store }: Services): Promise<boolean> {
  const file = await pickPath(window, {
    title: 'Elige PS3UPDAT.PUP',
    properties: ['openFile'],
    filters: [{ name: 'Firmware de PS3', extensions: ['pup', 'PUP'] }],
  })
  if (!file) return false
  await session.runSetup('rpcs3', ['--headless', '--installfw', file])
  if (!store.status('rpcs3').firmware.ready) {
    throw new UserError('RPCS3 no aceptó ese archivo. Descarga de nuevo PS3UPDAT.PUP e inténtalo otra vez.')
  }
  return true
}

async function copyPs4Modules({ window, store }: Services): Promise<boolean> {
  const source = await pickPath(window, { title: 'Elige la carpeta con los módulos .sprx', properties: ['openDirectory'] })
  if (!source) return false
  const modules = (await readdir(source)).filter((name) => /\.s?prx$/i.test(name))
  if (modules.length === 0) throw new UserError('Esa carpeta no contiene módulos .sprx.')
  const target = join(store.dataDirectory('shadps4'), 'sys_modules')
  for (const name of modules) await cp(join(source, name), join(target, name))
  return true
}

function registerEngines(handle: Handle, services: Services): void {
  const { accounts, library, store, installer, session, hardware } = services
  const engines: EngineId[] = ['rpcs3', 'shadps4']
  handle('hardware', z.tuple([]), () => hardware())
  handle('engines', z.tuple([]), () => engines.map((engine) => store.status(engine)))
  handle('installEngine', z.tuple([engineId]), async (engine) => {
    accounts.requireUser()
    if (session.state.phase === 'running') throw new UserError('Cierra el juego antes de cambiar los motores.')
    await installer.install(engine)
    return null
  })
  handle('installFirmware', z.tuple([engineId]), (engine) => {
    accounts.requireUser()
    return engine === 'rpcs3' ? installPs3Firmware(services) : copyPs4Modules(services)
  })
  handle('installPackage', z.tuple([id]), async (gameId) => {
    const user = accounts.requireUser().id
    const game = library.game(user, gameId)
    if (game.platform !== 'ps3' || game.format !== 'pkg') throw new UserError('Ese juego no es un paquete de PS3.')
    await session.runSetup('rpcs3', ['--headless', '--installpkg', game.path])
    const summary = await library.scan(user, [join(store.dataDirectory('rpcs3'), 'dev_hdd0', 'game')])
    if (summary.found === 0) throw new UserError('RPCS3 no instaló el paquete. Puede estar incompleto o faltar su licencia.')
    library.markInstalled(user, gameId)
    return summary
  })
  handle('openEngineData', z.tuple([engineId]), async (engine) => {
    const failure = await shell.openPath(store.dataDirectory(engine))
    if (failure) throw new UserError('La carpeta se crea al instalar el motor.')
    return null
  })
}

export function registerIpc(services: Services): void {
  const handle = createHandler(services.window)
  registerAccounts(handle, services)
  registerLibrary(handle, services)
  registerPlay(handle, services)
  registerDownloads(handle, services)
  registerUnzip(handle, services)
  registerEngines(handle, services)
}
