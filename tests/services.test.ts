import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ArtStore, dominantColor } from '../src/main/art.ts'
import { Accounts } from '../src/main/auth.ts'
import { openDatabase } from '../src/main/database.ts'
import { ENGINES } from '../src/main/engines/catalog.ts'
import { rpcs3Config, shadps4Config } from '../src/main/engines/config.ts'
import { pickRelease } from '../src/main/engines/install.ts'
import { buildPlan } from '../src/main/engines/plan.ts'
import { Library } from '../src/main/library.ts'
import { parseVulkanSummary, parseWindowsProbe } from '../src/main/system/hardware.ts'
import { extractZip } from '../src/main/zip.ts'
import type { EngineStatus, Game, HardwareProfile } from '../src/shared/types.ts'
import { makeSfo, ps4Self, writeTree } from './fixtures.ts'

let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'rlauncher-'))
})
afterEach(() => rm(root, { recursive: true, force: true }))

const hardware: HardwareProfile = {
  os: 'linux',
  arch: 'x64',
  cpu: 'CPU',
  threads: 16,
  ramMb: 32000,
  avx2: true,
  gpus: [{ name: 'GPU "X"', discrete: true, vramMb: 8000 }],
  display: { width: 2560, height: 1440 },
  gamemode: false,
}

function game(changes: Partial<Game> = {}): Game {
  return {
    id: 1,
    platform: 'ps3',
    format: 'folder',
    titleId: 'BLES90001',
    title: 'Faro',
    version: null,
    path: '/x',
    discKey: 'not-needed',
    evidence: ['x'],
    accent: null,
    hasCover: false,
    hasBackdrop: false,
    preset: 'auto',
    favorite: false,
    playSeconds: 0,
    lastPlayedAt: null,
    available: true,
    ...changes,
  }
}

function status(changes: Partial<EngineStatus> = {}): EngineStatus {
  return {
    id: 'rpcs3',
    name: 'RPCS3',
    platform: 'ps3',
    installed: true,
    version: '1',
    firmware: { ready: true, label: '' },
    dataDir: '',
    ...changes,
  }
}

describe('accounts', () => {
  const ana = { name: 'Ana', password: 'faro-norte-9', remember: true }

  it('remembers a session only when asked', async () => {
    const db = openDatabase(join(root, 'a.db'))
    await new Accounts(db).signUp(ana)
    expect(new Accounts(db).current?.name).toBe('Ana')
    await new Accounts(db).logIn({ ...ana, name: 'ana', remember: false })
    expect(new Accounts(db).current).toBeNull()
  })

  it('rejects duplicates and never stores the password', async () => {
    const path = join(root, 'a.db')
    const db = openDatabase(path)
    const accounts = new Accounts(db)
    await accounts.signUp(ana)
    await expect(accounts.signUp({ ...ana, name: 'ANA' })).rejects.toThrow('Ya hay una cuenta')
    db.close()
    expect((await readFile(path)).includes(ana.password)).toBe(false)
  })

  it('locks after repeated failures, then recovers', async () => {
    const accounts = new Accounts(openDatabase(':memory:'))
    await accounts.signUp(ana)
    accounts.logOut()
    const wrong = { ...ana, password: 'incorrecta' }
    for (let attempt = 0; attempt < 5; attempt++) {
      await expect(accounts.logIn(wrong)).rejects.toThrow('no coinciden')
    }
    await expect(accounts.logIn(ana)).rejects.toThrow('Demasiados intentos')
    vi.useFakeTimers({ now: Date.now() + 31_000, toFake: ['Date'] })
    await expect(accounts.logIn(ana)).resolves.toMatchObject({ name: 'Ana' })
    vi.useRealTimers()
  })
})

describe('library', () => {
  it('keeps each account separate and preserves play data on rescan', async () => {
    const db = openDatabase(':memory:')
    const accounts = new Accounts(db)
    const one = await accounts.signUp({ name: 'Uno', password: '12345678', remember: false })
    const two = await accounts.signUp({ name: 'Dos', password: '12345678', remember: false })
    const library = new Library(db, new ArtStore(join(root, 'art'), () => null))
    const games = join(root, 'games')
    const sfo = makeSfo({ TITLE: 'Marea', TITLE_ID: 'CUSA90001', CATEGORY: 'gd' })
    await writeTree(games, { marea: { 'eboot.bin': ps4Self(), sce_sys: { 'param.sfo': sfo } } })

    expect(await library.scan(one.id, [games])).toMatchObject({ found: 1, added: 1 })
    const [saved] = library.games(one.id)
    library.recordPlay(saved?.id ?? 0, 1000, 90)
    library.setFavorite(one.id, saved?.id ?? 0, true)
    expect(await library.scan(one.id, [games])).toMatchObject({ found: 1, added: 0 })
    expect(library.games(one.id)).toMatchObject([{ playSeconds: 90, favorite: true }])
    expect(library.games(two.id)).toEqual([])
    expect(() => library.game(two.id, saved?.id ?? 0)).toThrow('ya no está')
  })
})

describe('launch plan', () => {
  const firstAction = (g: Game, h = hardware, s = status()) => buildPlan(g, h, s).blockers[0]?.action

  it('is clear when everything is ready', () => {
    expect(buildPlan(game(), hardware, status()).blockers).toEqual([])
    expect(buildPlan(game({ platform: 'ps4' }), hardware, status()).engine).toBe('shadps4')
  })

  it('asks for the engine, then the firmware, then the package', () => {
    const noFirmware = { ready: false, label: '' }
    const pkg = game({ format: 'pkg' })
    expect(firstAction(pkg, hardware, status({ installed: false, firmware: noFirmware }))).toBe('install-engine')
    expect(firstAction(pkg, hardware, status({ firmware: noFirmware }))).toBe('install-firmware')
    expect(firstAction(pkg)).toBe('install-package')
  })

  it('stops when the game cannot run at all', () => {
    expect(firstAction(game({ platform: 'ps4' }), { ...hardware, avx2: false })).toBe('none')
    expect(firstAction(game({ platform: 'ps4', format: 'pkg' }))).toBe('none')
    expect(firstAction(game({ discKey: 'missing' }))).toBe('none')
    expect(firstAction(game({ available: false }))).toBe('none')
  })
})

describe('engine configuration', () => {
  it('scales PS3 games to the display and escapes the GPU name', () => {
    const config = rpcs3Config(game(), hardware, 'es-CO')
    expect(config).toContain('  Resolution Scale: 200\n')
    expect(config).toContain('    Adapter: "GPU \\"X\\""\n')
    expect(config).toContain('  Language: "Spanish"\n')
  })

  it('stays at native resolution on integrated graphics', () => {
    const integrated = { ...hardware, gpus: [{ name: 'iGPU', discrete: false, vramMb: null }] }
    expect(rpcs3Config(game(), integrated, 'fr')).toContain('  Resolution Scale: 100\n')
  })

  it('uses PS4 language codes', () => {
    const language = (locale: string) => shadps4Config(game(), hardware, locale).General.console_language
    expect([language('es-ES'), language('es-CO'), language('en-US'), language('xx')]).toEqual([3, 20, 1, 1])
  })
})

describe('engine downloads', () => {
  const asset = {
    name: 'shadps4-linux-sdl-0.22.5.zip',
    size: 10,
    digest: `sha256:${'a'.repeat(64)}`,
    browser_download_url: 'https://github.com/x',
  }

  it('refuses downloads without a published hash', () => {
    const release = (digest: string | null) => ({ tag_name: 'v.0.22.5', name: null, assets: [{ ...asset, digest }] })
    expect(pickRelease(release(asset.digest), ENGINES.shadps4, 'linux').version).toBe('0.22.5')
    expect(() => pickRelease(release(null), ENGINES.shadps4, 'linux')).toThrow('no publica la firma')
  })

  it('refuses archives that write outside their folder', async () => {
    const archive = join(root, 'evil.zip')
    await writeFile(archive, zipSync({ '../evil.txt': new Uint8Array([1]) }))
    await expect(extractZip(archive, join(root, 'out'))).rejects.toThrow('rutas no válidas')
  })
})

describe('hardware', () => {
  it('reads vulkaninfo and skips software renderers', () => {
    const block = (index: number, type: string, name: string) =>
      `GPU${index}:\n\tdeviceType = PHYSICAL_DEVICE_TYPE_${type}\n\tdeviceName = ${name}\n`
    const output = block(0, 'INTEGRATED_GPU', 'Intel') + block(1, 'DISCRETE_GPU', 'RTX') + block(2, 'CPU', 'llvmpipe')
    expect(parseVulkanSummary(output, new Map([['RTX', 8151]]))).toEqual([
      { name: 'Intel', discrete: false, vramMb: null },
      { name: 'RTX', discrete: true, vramMb: 8151 },
    ])
  })

  it('reads the Windows probe', () => {
    const output = JSON.stringify({ avx2: true, gpus: [{ name: 'NVIDIA RTX', bytes: String(8 * 1024 ** 3) }] })
    expect(parseWindowsProbe(output)).toEqual({
      avx2: true,
      gpus: [{ name: 'NVIDIA RTX', discrete: true, vramMb: 8192 }],
    })
  })

  it('finds the main colour of a cover', () => {
    const blue = Buffer.from(Array.from({ length: 64 }, () => [200, 40, 20, 255]).flat())
    expect(dominantColor(blue)).toMatch(/^hsl\(23\d /)
    expect(dominantColor(Buffer.alloc(256, 128))).toBeNull()
  })
})
