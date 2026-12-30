import { readdir, realpath, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { hasErrorCode } from '../errors.ts'
import { explainArchive } from './archive.ts'
import { type Detection, detectFile, detectFolder, isGameContainer } from './detect.ts'

const MAX_DEPTH = 5
const PS4_OVERLAY_FOLDER = /-(update|patch|mods)$/i
const UNREADABLE_CODES = ['EACCES', 'EPERM', 'ENOENT', 'ELOOP', 'EIO']

export interface ScanResult {
  detections: Detection[]
  unreadable: string[]
  notes: string[]
}

class Scanner {
  readonly detections: Detection[] = []
  readonly unreadable: string[] = []
  readonly notes: string[] = []
  private readonly visited = new Set<string>()

  async visit(path: string, depth: number): Promise<void> {
    try {
      await this.inspect(path, depth)
    } catch (error) {
      if (!hasErrorCode(error, ...UNREADABLE_CODES)) throw error
      this.unreadable.push(path)
    }
  }

  private async inspect(path: string, depth: number): Promise<void> {
    const info = await stat(path)
    if (info.isDirectory()) return this.inspectFolder(path, depth)
    if (!info.isFile()) return
    const detection = depth === 0 || isGameContainer(path) ? await this.detect(path) : null
    if (detection) {
      this.detections.push(detection)
      return
    }
    const note = explainArchive(path)
    if (note) this.notes.push(note)
  }

  private async detect(path: string): Promise<Detection | null> {
    try {
      return await detectFile(path)
    } catch (error) {
      const isDamagedZip = /\.zip$/i.test(path) && !(error instanceof Error && 'syscall' in error)
      if (!isDamagedZip) throw error
      console.warn(`ZIP ilegible: ${path}`, error)
      return null
    }
  }

  private async inspectFolder(path: string, depth: number): Promise<void> {
    const real = await realpath(path)
    if (this.visited.has(real)) return
    this.visited.add(real)

    const detection = await detectFolder(path)
    if (detection) {
      this.detections.push(detection)
      return
    }
    if (depth >= MAX_DEPTH) return
    for (const name of await readdir(path)) {
      if (name.startsWith('.') || PS4_OVERLAY_FOLDER.test(name)) continue
      await this.visit(join(path, name), depth + 1)
    }
  }
}

export async function scanPaths(paths: string[]): Promise<ScanResult> {
  const scanner = new Scanner()
  for (const path of paths) await scanner.visit(path, 0)
  return { detections: scanner.detections, unreadable: scanner.unreadable, notes: scanner.notes }
}
