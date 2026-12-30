import { type ChildProcess, execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { EngineId, Game, HardwareProfile, SessionState } from '../../shared/types.ts'
import { UserError } from '../errors.ts'
import { findInPath } from '../system/hardware.ts'
import { rpcs3Config, shadps4Config } from './config.ts'
import type { EngineStore } from './store.ts'

const LOG_LIMIT = 6000
const SETUP_TIMEOUT_MS = 5 * 60 * 1000
const LAUNCHER_ONLY_VARIABLES = ['APPIMAGE', 'APPDIR', 'ARGV0', 'OWD', 'ELECTRON_RUN_AS_NODE', 'ELECTRON_RENDERER_URL']

interface Command {
  file: string
  args: string[]
  cwd: string
}

function engineEnvironment(): NodeJS.ProcessEnv {
  const env = { ...process.env }
  for (const name of LAUNCHER_ONLY_VARIABLES) delete env[name]
  if (process.platform === 'linux' && !(existsSync('/dev/fuse') && findInPath('fusermount3'))) {
    env.APPIMAGE_EXTRACT_AND_RUN = '1'
  }
  return env
}

function terminate(child: ChildProcess): void {
  if (child.pid === undefined) return
  if (process.platform === 'win32') {
    execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'])
  } else {
    process.kill(-child.pid, 'SIGTERM')
  }
}

export class GameSession {
  private child: ChildProcess | null = null
  private stopping = false
  private current: SessionState = { phase: 'idle' }

  constructor(
    private readonly store: EngineStore,
    private readonly events: {
      onChange(state: SessionState): void
      onPlayed(gameId: number, startedAt: number, seconds: number): void
    },
  ) {}

  get state(): SessionState {
    return this.current
  }

  async start(game: Game, hardware: HardwareProfile, locale: string): Promise<void> {
    if (this.child) throw new UserError('Ya hay un juego abierto. Ciérralo antes de abrir otro.')
    const command = await this.prepare(game, hardware, locale)
    const useGamemode = hardware.gamemode
    const child = spawn(
      useGamemode ? 'gamemoderun' : command.file,
      useGamemode ? [command.file, ...command.args] : command.args,
      {
        cwd: command.cwd,
        env: engineEnvironment(),
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    )
    this.child = child
    this.stopping = false
    this.watch(child, game)
  }

  stop(): void {
    if (!this.child) return
    this.stopping = true
    terminate(this.child)
  }

  recordUnfinished(): void {
    if (this.current.phase !== 'running') return
    const { gameId, startedAt } = this.current
    this.events.onPlayed(gameId, startedAt, Math.round((Date.now() - startedAt) / 1000))
  }

  async runSetup(id: EngineId, args: string[]): Promise<void> {
    const { file, cwd } = this.baseCommand(id)
    await new Promise<void>((resolve, reject) => {
      execFile(file, args, { cwd, env: engineEnvironment(), timeout: SETUP_TIMEOUT_MS }, (error) =>
        error ? reject(new UserError(`${id} no pudo completar la instalación: ${error.message}`)) : resolve(),
      )
    })
  }

  private baseCommand(id: EngineId): Pick<Command, 'file' | 'cwd'> {
    const manifest = this.store.manifest(id)
    if (!manifest) throw new UserError('Instala primero el motor de esta consola.')
    const cwd = id === 'shadps4' ? join(this.store.directory(id), 'data') : this.store.binDirectory(id)
    return { file: this.store.binaryPath(id, manifest), cwd }
  }

  private async prepare(game: Game, hardware: HardwareProfile, locale: string): Promise<Command> {
    if (game.platform === 'ps3') {
      const directory = join(this.store.directory('rpcs3'), 'profiles')
      const config = join(directory, `${game.id}.yml`)
      await mkdir(directory, { recursive: true })
      await writeFile(config, rpcs3Config(game, hardware, locale))
      return { ...this.baseCommand('rpcs3'), args: ['--no-gui', '--fullscreen', '--config', config, game.path] }
    }
    if (game.titleId && /^[A-Z0-9]+$/.test(game.titleId)) {
      const directory = join(this.store.dataDirectory('shadps4'), 'custom_configs')
      await mkdir(directory, { recursive: true })
      const config = JSON.stringify(shadps4Config(game, hardware, locale), null, 2)
      await writeFile(join(directory, `${game.titleId}.json`), config)
    }
    const target = game.format === 'folder' ? join(game.path, 'eboot.bin') : game.path
    return { ...this.baseCommand('shadps4'), args: ['--fullscreen', 'true', '--game', target] }
  }

  private watch(child: ChildProcess, game: Game): void {
    const startedAt = Date.now()
    let log = ''
    let settled = false
    const collect = (chunk: Buffer) => {
      log = (log + chunk.toString('utf8')).slice(-LOG_LIMIT)
    }
    child.stdout?.on('data', collect)
    child.stderr?.on('data', collect)

    const finish = (failure: string | null) => {
      if (settled) return
      settled = true
      this.child = null
      this.events.onPlayed(game.id, startedAt, Math.round((Date.now() - startedAt) / 1000))
      this.update(
        failure && !this.stopping
          ? { phase: 'failed', gameId: game.id, title: game.title, reason: failure, log: log.trim() }
          : { phase: 'idle' },
      )
    }
    child.on('spawn', () => this.update({ phase: 'running', gameId: game.id, title: game.title, startedAt }))
    child.on('error', (error) => finish(`No se pudo abrir el motor: ${error.message}`))
    child.on('exit', (code, signal) => {
      if (code === 0) return finish(null)
      finish(signal ? `El motor se cerró de golpe (${signal}).` : `El motor terminó con el error ${code}.`)
    })
  }

  private update(state: SessionState): void {
    this.current = state
    this.events.onChange(state)
  }
}
