import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { chmod, cp, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import { z } from 'zod'
import type { EngineId, InstallProgress } from '../../shared/types.ts'
import { UserError } from '../errors.ts'
import { extractZip } from '../zip.ts'
import { ENGINES, type EngineDefinition } from './catalog.ts'
import type { EngineStore } from './store.ts'

const run = promisify(execFile)
const PROGRESS_INTERVAL_MS = 120

const releaseSchema = z.object({
  tag_name: z.string(),
  name: z.string().nullable(),
  assets: z.array(
    z.object({
      name: z.string(),
      size: z.number(),
      digest: z.string().nullable(),
      browser_download_url: z.url(),
    }),
  ),
})

type HostOs = 'linux' | 'windows'
type Report = (progress: InstallProgress) => void

interface Release {
  version: string
  fileName: string
  size: number
  sha256: string
  url: string
}

function hostOs(): HostOs {
  if (process.arch !== 'x64') throw new UserError('Los motores necesitan un procesador x86 de 64 bits.')
  if (process.platform === 'linux') return 'linux'
  if (process.platform === 'win32') return 'windows'
  throw new UserError('Solo se admiten Windows y Linux.')
}

export function pickRelease(payload: unknown, engine: EngineDefinition, os: HostOs): Release {
  const release = releaseSchema.parse(payload)
  const asset = release.assets.find(({ name }) => engine.asset[os].test(name))
  if (!asset) throw new UserError(`La última versión de ${engine.name} no incluye descarga para tu sistema.`)
  const sha256 = /^sha256:([0-9a-f]{64})$/.exec(asset.digest ?? '')?.[1]
  if (!sha256) throw new UserError(`${engine.name} no publica la firma de esta descarga, así que no se instala.`)
  return {
    version: release.name?.match(/\d+\.\d+\.\d+/)?.[0] ?? release.tag_name.replace(/^v\.?/, ''),
    fileName: basename(asset.name),
    size: asset.size,
    sha256,
    url: asset.browser_download_url,
  }
}

async function request(url: string, engine: EngineDefinition): Promise<Response> {
  try {
    const response = await fetch(url, { headers: { 'User-Agent': 'launcher' } })
    if (response.ok) return response
    throw new UserError(`GitHub respondió ${response.status} al buscar ${engine.name}. Inténtalo en unos minutos.`)
  } catch (error) {
    if (error instanceof UserError) throw error
    throw new UserError(`No hay conexión con GitHub para descargar ${engine.name}. Revisa tu red.`)
  }
}

async function download(engine: EngineDefinition, release: Release, target: string, report: Report): Promise<void> {
  const response = await request(release.url, engine)
  if (!response.body) throw new UserError(`La descarga de ${engine.name} llegó vacía.`)
  const hash = createHash('sha256')
  let receivedBytes = 0
  let reportedAt = 0
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      hash.update(chunk)
      receivedBytes += chunk.length
      if (Date.now() - reportedAt > PROGRESS_INTERVAL_MS) {
        reportedAt = Date.now()
        report({ engine: engine.id, stage: 'downloading', receivedBytes, totalBytes: release.size })
      }
      done(null, chunk)
    },
  })
  await pipeline(Readable.from(response.body), meter, createWriteStream(target))
  report({ engine: engine.id, stage: 'verifying', receivedBytes, totalBytes: release.size })
  if (hash.digest('hex') !== release.sha256) {
    throw new UserError(`La descarga de ${engine.name} no coincide con la firma publicada. Vuelve a intentarlo.`)
  }
}

async function unpack(archive: string, target: string): Promise<void> {
  await mkdir(target, { recursive: true })
  if (archive.endsWith('.zip')) return extractZip(archive, target)
  if (archive.endsWith('.7z')) {
    const tar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
    await run(tar, ['-xf', archive, '-C', target], { windowsHide: true })
    return
  }
  await cp(archive, join(target, 'engine.AppImage'))
}

async function findBinary(directory: string, pattern: RegExp, engine: EngineDefinition): Promise<string> {
  const files = await readdir(directory, { recursive: true })
  const binary = files.find((file) => pattern.test(basename(file)))
  if (!binary) throw new UserError(`La descarga de ${engine.name} no contiene el ejecutable esperado.`)
  return binary
}

export class EngineInstaller {
  private readonly pending = new Map<EngineId, Promise<void>>()

  constructor(
    private readonly store: EngineStore,
    private readonly report: Report,
  ) {}

  install(id: EngineId): Promise<void> {
    const running = this.pending.get(id)
    if (running) return running
    const job = this.perform(ENGINES[id]).finally(() => this.pending.delete(id))
    this.pending.set(id, job)
    return job
  }

  private async perform(engine: EngineDefinition): Promise<void> {
    const os = hostOs()
    const response = await request(`https://api.github.com/repos/${engine.repository[os]}/releases/latest`, engine)
    const release = pickRelease(await response.json(), engine, os)
    await mkdir(this.store.directory(engine.id), { recursive: true })
    const staging = await mkdtemp(join(this.store.directory(engine.id), 'staging-'))
    try {
      const archive = join(staging, release.fileName)
      await download(engine, release, archive, this.report)
      this.report({ engine: engine.id, stage: 'extracting', receivedBytes: release.size, totalBytes: release.size })
      const unpacked = join(staging, 'unpacked')
      await unpack(archive, unpacked)
      const binary = await findBinary(unpacked, engine.binary[os], engine)
      await chmod(join(unpacked, binary), 0o755)
      await cp(unpacked, this.store.binDirectory(engine.id), { recursive: true, force: true })
      await mkdir(this.store.dataDirectory(engine.id), { recursive: true })
      const manifest = JSON.stringify({ version: release.version, binary }, null, 2)
      await writeFile(this.store.manifestPath(engine.id), manifest)
    } finally {
      await rm(staging, { recursive: true, force: true })
    }
    this.report({ engine: engine.id, stage: 'done', receivedBytes: release.size, totalBytes: release.size })
  }
}
