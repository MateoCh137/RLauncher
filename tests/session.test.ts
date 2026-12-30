import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GameSession } from '../src/main/engines/session.ts'
import { EngineStore } from '../src/main/engines/store.ts'
import type { EngineId, Game, HardwareProfile, SessionState } from '../src/shared/types.ts'

const hardware: HardwareProfile = {
  os: 'linux',
  arch: 'x64',
  cpu: 'CPU',
  threads: 8,
  ramMb: 16000,
  avx2: true,
  gpus: [],
  display: { width: 1920, height: 1080 },
  gamemode: false,
}
const base: Game = {
  id: 7,
  platform: 'ps4',
  format: 'folder',
  titleId: 'CUSA90001',
  title: 'Marea',
  version: null,
  path: '/juegos/con espacios/CUSA90001',
  discKey: 'not-needed',
  evidence: [],
  accent: null,
  hasCover: false,
  hasBackdrop: false,
  preset: 'auto',
  favorite: false,
  playSeconds: 0,
  lastPlayedAt: null,
  available: true,
}

describe.skipIf(process.platform === 'win32')('game session', () => {
  let root: string
  let store: EngineStore
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'rlauncher-'))
    store = new EngineStore(root)
  })
  afterEach(() => rm(root, { recursive: true, force: true }))

  async function fakeEngine(id: EngineId, script: string): Promise<void> {
    await mkdir(store.binDirectory(id), { recursive: true })
    await mkdir(store.dataDirectory(id), { recursive: true })
    await writeFile(store.manifestPath(id), JSON.stringify({ version: '1', binary: 'engine' }))
    const binary = join(store.binDirectory(id), 'engine')
    await writeFile(binary, `#!/bin/sh\n${script}\n`)
    await chmod(binary, 0o755)
  }

  function createSession() {
    const states: SessionState[] = []
    const onPlayed = vi.fn()
    const session = new GameSession(store, { onChange: (state) => states.push(state), onPlayed })
    const settled = () => vi.waitFor(() => expect(states.length).toBeGreaterThan(1), { timeout: 4000 })
    return { session, states, onPlayed, settled }
  }

  it('opens a PS4 game with its own settings file', async () => {
    await fakeEngine('shadps4', `printf '%s\\n' "$PWD" "$@" > "${root}/args"`)
    const { session, states, onPlayed, settled } = createSession()
    await session.start(base, hardware, 'es-ES')
    await settled()
    expect(states.map(({ phase }) => phase)).toEqual(['running', 'idle'])
    expect(onPlayed).toHaveBeenCalledWith(7, expect.any(Number), expect.any(Number))
    expect((await readFile(join(root, 'args'), 'utf8')).trim().split('\n')).toEqual([
      join(root, 'shadps4', 'data'),
      '--fullscreen',
      'true',
      '--game',
      `${base.path}/eboot.bin`,
    ])
    const config = join(store.dataDirectory('shadps4'), 'custom_configs', 'CUSA90001.json')
    expect(JSON.parse(await readFile(config, 'utf8'))).toMatchObject({ GPU: { window_width: 1920 } })
  })

  it('opens a PS3 game with its own settings file', async () => {
    await fakeEngine('rpcs3', `printf '%s\\n' "$@" > "${root}/args"`)
    const { session, settled } = createSession()
    await session.start({ ...base, platform: 'ps3' }, hardware, 'es-ES')
    await settled()
    const config = join(root, 'rpcs3', 'profiles', '7.yml')
    const args = (await readFile(join(root, 'args'), 'utf8')).trim().split('\n')
    expect(args).toEqual(['--no-gui', '--fullscreen', '--config', config, base.path])
    expect(await readFile(config, 'utf8')).toContain('Resolution Scale: 100')
  })

  it('explains a failed start with the engine log', async () => {
    await fakeEngine('shadps4', 'echo "no Vulkan" >&2; exit 3')
    const { session, states, settled } = createSession()
    await session.start(base, hardware, 'es')
    await settled()
    expect(states.at(-1)).toMatchObject({ phase: 'failed', reason: expect.stringContaining('3'), log: 'no Vulkan' })
  })

  it('closes the whole process tree without reporting a failure', async () => {
    await fakeEngine('shadps4', `sleep 30 & echo $! > "${root}/child"; wait`)
    const { session, states, settled } = createSession()
    await session.start(base, hardware, 'es')
    await expect(session.start(base, hardware, 'es')).rejects.toThrow('Ya hay un juego abierto')
    const child = await vi.waitFor(async () => {
      const pid = Number(await readFile(join(root, 'child'), 'utf8'))
      expect(pid).toBeGreaterThan(0)
      return pid
    })
    session.stop()
    await settled()
    expect(states.at(-1)).toEqual({ phase: 'idle' })
    await vi.waitFor(() => expect(() => process.kill(child, 0)).toThrow())
  })
})
