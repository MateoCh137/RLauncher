import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { EngineId, EngineStatus } from '../../shared/types.ts'
import { ENGINES } from './catalog.ts'

interface Manifest {
  version: string
  binary: string
}

const PS3_FIRMWARE_VERSION = join('dev_flash', 'vsh', 'etc', 'version.txt')

export class EngineStore {
  constructor(private readonly root: string) {}

  directory(id: EngineId): string {
    return join(this.root, id)
  }

  binDirectory(id: EngineId): string {
    return join(this.directory(id), 'bin')
  }

  manifestPath(id: EngineId): string {
    return join(this.directory(id), 'engine.json')
  }

  dataDirectory(id: EngineId): string {
    return id === 'rpcs3' ? join(this.binDirectory(id), 'portable') : join(this.directory(id), 'data', 'user')
  }

  manifest(id: EngineId): Manifest | null {
    const path = this.manifestPath(id)
    if (!existsSync(path)) return null
    const manifest: Manifest = JSON.parse(readFileSync(path, 'utf8'))
    return existsSync(this.binaryPath(id, manifest)) ? manifest : null
  }

  binaryPath(id: EngineId, manifest: Manifest): string {
    return join(this.binDirectory(id), manifest.binary)
  }

  status(id: EngineId): EngineStatus {
    const manifest = this.manifest(id)
    return {
      id,
      name: ENGINES[id].name,
      platform: ENGINES[id].platform,
      installed: manifest !== null,
      version: manifest?.version ?? null,
      firmware: id === 'rpcs3' ? this.ps3Firmware() : this.ps4Modules(),
      dataDir: this.dataDirectory(id),
    }
  }

  private ps3Firmware(): EngineStatus['firmware'] {
    const path = join(this.dataDirectory('rpcs3'), PS3_FIRMWARE_VERSION)
    if (!existsSync(path)) return { ready: false, label: 'Sin instalar' }
    const release = /release:0*(\d+\.\d{2})/.exec(readFileSync(path, 'utf8'))?.[1]
    return { ready: true, label: release ? `Versión ${release}` : 'Instalado' }
  }

  private ps4Modules(): EngineStatus['firmware'] {
    const directory = join(this.dataDirectory('shadps4'), 'sys_modules')
    const count = existsSync(directory)
      ? readdirSync(directory).filter((name) => /\.s?prx$/i.test(name)).length
      : 0
    return { ready: count > 0, label: count > 0 ? `${count} módulos` : 'Sin módulos' }
  }
}
