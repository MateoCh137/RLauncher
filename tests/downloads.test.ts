import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { zipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ArtStore } from '../src/main/art.ts'
import { Accounts } from '../src/main/auth.ts'
import { openDatabase } from '../src/main/database.ts'
import { parseLink, safeFileName } from '../src/main/downloads/link.ts'
import { DownloadManager } from '../src/main/downloads/manager.ts'
import type { DownloadRequest } from '../src/main/downloads/store.ts'
import { Library } from '../src/main/library.ts'
import { makeIso, makePs3Pkg, makeSfo, ps3Self, ps4Self, writeTree } from './fixtures.ts'

const sfo = makeSfo({ TITLE: 'Faro', TITLE_ID: 'BLES90001', CATEGORY: 'DG' })
const iso = makeIso({
  PS3_GAME: { 'PARAM.SFO': sfo, USRDIR: { 'EBOOT.BIN': ps3Self(), 'DATA.BIN': Buffer.alloc(3_000_000, 7) } },
})

type Handler = (request: IncomingMessage, response: ServerResponse) => void

let root: string
let folder: string
let db: DatabaseSync
let library: Library
let manager: DownloadManager
let server: Server
let base: string
let userId: number
let handler: Handler

function serve(body: Buffer, headers: Record<string, string> = {}): Handler {
  return (_request, response) => response.writeHead(200, { 'content-length': body.length, ...headers }).end(body)
}

function createManager(): DownloadManager {
  return new DownloadManager(db, library, folder, () => undefined)
}

const link = (path: string, changes: Partial<DownloadRequest> = {}): DownloadRequest => ({
  url: `${base}${path}`,
  title: 'Faro',
  catalogId: null,
  fileName: null,
  sha256: null,
  ...changes,
})

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'rlauncher-'))
  folder = join(root, 'downloads')
  db = openDatabase(':memory:')
  userId = (await new Accounts(db).signUp({ name: 'Ana', password: '12345678', remember: false })).id
  library = new Library(db, new ArtStore(join(root, 'art'), () => null))
  manager = createManager()
  server = createServer((request, response) => handler(request, response))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterEach(async () => {
  server.closeAllConnections()
  server.close()
  await rm(root, { recursive: true, force: true })
})

async function runToEnd(request: DownloadRequest) {
  await manager.start(userId, request)
  await manager.settled()
  return manager.list(userId)[0]
}

describe('downloads', () => {
  it('puts a downloaded image on the shelf', async () => {
    handler = serve(iso)
    const download = await runToEnd(link('/faro%20norte.iso'))
    expect(download).toMatchObject({ state: 'done', error: null })
    expect(library.game(userId, download?.gameId ?? 0)).toMatchObject({ title: 'Faro', platform: 'ps3' })
    expect(await readdir(folder)).toEqual(['faro norte.iso'])
  })

  it('unpacks a ZIP that contains a PS4 game folder', async () => {
    const ps4 = makeSfo({ TITLE: 'Marea', TITLE_ID: 'CUSA90001', CATEGORY: 'gd' })
    handler = serve(Buffer.from(zipSync({ 'juego/eboot.bin': ps4Self(), 'juego/sce_sys/param.sfo': ps4 })))
    const download = await runToEnd(link('/marea.zip'))
    expect(library.game(userId, download?.gameId ?? 0)).toMatchObject({ title: 'Marea', platform: 'ps4' })
    expect(await readdir(folder)).toEqual(['marea'])
  })

  it('continues from the same byte after a pause and a restart', async () => {
    const half = Math.floor(iso.length / 2)
    const ranges: (string | undefined)[] = []
    handler = (request, response) => {
      ranges.push(request.headers.range)
      const start = Number(/bytes=(\d+)-/.exec(request.headers.range ?? '')?.[1] ?? 0)
      const headers = { etag: '"v1"', 'content-length': iso.length - start }
      if (start === 0) {
        response.writeHead(200, headers).write(iso.subarray(0, half))
        return
      }
      const range = `bytes ${start}-${iso.length - 1}/${iso.length}`
      response.writeHead(206, { ...headers, 'content-range': range }).end(iso.subarray(start))
    }
    await manager.start(userId, link('/faro.iso'))
    await vi.waitFor(() => expect(manager.list(userId)[0]?.receivedBytes).toBe(half))
    const id = manager.list(userId)[0]?.id ?? 0
    manager.pause(userId, id)
    await manager.settled()
    expect(manager.list(userId)[0]).toMatchObject({ state: 'paused' })

    manager = createManager()
    manager.resume(userId, id)
    await manager.settled()
    expect(manager.list(userId)[0]).toMatchObject({ state: 'done' })
    expect(ranges[1]).toMatch(/^bytes=[1-9]\d*-$/)
    expect((await readFile(join(folder, 'faro.iso'))).equals(iso)).toBe(true)
  })

  it('starts again when the file changed on the server', async () => {
    let requests = 0
    handler = (_request, response) => {
      requests += 1
      response.writeHead(200, { etag: `"v${requests}"`, 'content-length': iso.length })
      if (requests === 1) response.write(iso.subarray(0, 1000), () => response.destroy())
      else response.end(iso)
    }
    expect(await runToEnd(link('/faro.iso'))).toMatchObject({ state: 'failed' })
    manager.resume(userId, manager.list(userId)[0]?.id ?? 0)
    await manager.settled()
    expect(manager.list(userId)[0]).toMatchObject({ state: 'done' })
    expect((await readFile(join(folder, 'faro.iso'))).equals(iso)).toBe(true)
  })

  it('deletes a file that does not match the catalog hash', async () => {
    handler = serve(iso)
    const download = await runToEnd(link('/faro.iso', { sha256: 'a'.repeat(64) }))
    expect(download).toMatchObject({ state: 'failed', error: expect.stringContaining('firma') })
    expect(await readdir(folder)).toEqual([])
  })

  it.each([
    ['a web page', '/juego', serve(Buffer.from('<html>'), { 'content-type': 'text/html' }), 'página web'],
    ['another format', '/juego.rar', serve(Buffer.from('Rar!')), 'no es ISO'],
    ['a file without games', '/linux.iso', serve(makeIso({ 'A.TXT': Buffer.from('x') })), 'no es un juego'],
    ['a damaged ZIP', '/juego.zip', serve(Buffer.from('nope')), 'dañado'],
    ['a server error', '/x.iso', ((_, response) => response.writeHead(404).end()) as Handler, '404'],
  ])('explains %s', async (_name, path, response, message) => {
    handler = response
    expect(await runToEnd(link(path))).toMatchObject({ state: 'failed', error: expect.stringContaining(message) })
  })

  it('removes the partial file when cancelled', async () => {
    handler = (_request, response) => {
      response.writeHead(200, { 'content-length': iso.length }).write(iso.subarray(0, 5000))
    }
    await manager.start(userId, link('/faro.iso'))
    await vi.waitFor(() => expect(manager.list(userId)[0]?.receivedBytes).toBe(5000))
    await expect(manager.start(userId, link('/faro.iso'))).rejects.toThrow('ya está en la lista')
    await manager.discard(userId, manager.list(userId)[0]?.id ?? 0)
    expect(manager.list(userId)).toEqual([])
    expect(await readdir(folder)).toEqual([])
  })
})

describe('links', () => {
  it('accepts only plain web links', () => {
    expect(parseLink(' https://nas.local/Mis%20juegos/Faro.iso?x=1 ').title).toBe('Faro')
    for (const bad of ['faro.iso', 'file:///etc/passwd', 'https://ana:clave@nas.local/a.iso']) {
      expect(() => parseLink(bad)).toThrow()
    }
  })

  it('never lets a server choose a path', () => {
    expect(safeFileName('../../.bashrc.iso')).toBe('bashrc.iso')
    expect(safeFileName('..\\..\\CON.ISO')).toBe('_CON.iso')
    expect(safeFileName('.zip')).not.toContain('/')
  })
})

describe('installed packages', () => {
  it('hides a package once its game is installed', async () => {
    const games = join(root, 'games')
    await writeTree(games, {
      'faro.pkg': makePs3Pkg('EP0000-FARO00001_00-0000000000000000'),
      FARO00001: { 'PARAM.SFO': sfo, USRDIR: { 'EBOOT.BIN': ps3Self() } },
    })
    await library.scan(userId, [join(games, 'faro.pkg')])
    const pkg = library.games(userId)[0]
    library.markInstalled(userId, pkg?.id ?? 0)
    expect(library.games(userId)).toHaveLength(1)
    await library.scan(userId, [games])
    expect(library.games(userId).map(({ format }) => format)).toEqual(['folder'])
  })

  it('upgrades a library created by the first version', () => {
    const path = join(root, 'old.db')
    const old = openDatabase(path)
    old.exec('ALTER TABLE games DROP COLUMN installed; PRAGMA user_version = 0; DROP TABLE downloads')
    old.close()
    openDatabase(path).close()
    const columns = new DatabaseSync(path).prepare('PRAGMA table_info(games)').all()
    expect(columns.map(({ name }) => name)).toContain('installed')
    expect(() => openDatabase(path)).not.toThrow()
  })
})
