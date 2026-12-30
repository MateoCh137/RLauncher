import { basename, extname } from 'node:path'
import type { Platform } from '../../shared/types.ts'
import { inspectZip, type ZipContents } from '../zip.ts'
import { type ByteSource, pngOrNull } from './binary.ts'
import { readPackage } from './headers.ts'
import { IsoImage } from './iso9660.ts'
import { parseSfo, type SfoValues } from './sfo.ts'

export interface ArchivedGame {
  platform: Platform
  reason: string
  values: SfoValues
  icon: Buffer | null
  backdrop: Buffer | null
}

const MAX_ART_BYTES = 16 * 1024 * 1024
const MAX_SFO_BYTES = 1024 * 1024
const IMAGE_START_BYTES = 8 * 1024 * 1024
const PACKAGE_START_BYTES = 1024 * 1024

const LAYOUTS = [
  { platform: 'ps4', sfo: 'sce_sys/param.sfo', boot: 'eboot.bin', icon: 'sce_sys/icon0.png', art: 'sce_sys/pic1.png' },
  {
    platform: 'ps3',
    sfo: 'PS3_GAME/PARAM.SFO',
    boot: 'PS3_GAME/USRDIR/EBOOT.BIN',
    icon: 'PS3_GAME/ICON0.PNG',
    art: 'PS3_GAME/PIC1.PNG',
  },
  { platform: 'ps3', sfo: 'PARAM.SFO', boot: 'USRDIR/EBOOT.BIN', icon: 'ICON0.PNG', art: 'PIC1.PNG' },
] as const

function memorySource(data: Buffer): ByteSource {
  return { size: data.length, read: async (offset, length) => data.subarray(offset, offset + length) }
}

async function findFolder({ names, read }: ZipContents): Promise<ArchivedGame | null> {
  const byLowerName = new Map(names.map((name) => [name.toLowerCase(), name]))
  const readAt = async (path: string, maxBytes: number) => {
    const name = byLowerName.get(path.toLowerCase())
    return name ? read(name, maxBytes) : null
  }
  for (const { platform, sfo, boot, icon, art } of LAYOUTS) {
    for (const name of names) {
      const root = name.slice(0, -sfo.length)
      const atFolder = root === '' || root.endsWith('/')
      if (!atFolder || name.toLowerCase() !== `${root}${sfo}`.toLowerCase()) continue
      if (!byLowerName.has(`${root}${boot}`.toLowerCase())) continue
      const data = await readAt(`${root}${sfo}`, MAX_SFO_BYTES)
      return {
        platform,
        reason: `ZIP con una carpeta de juego de ${platform.toUpperCase()}`,
        values: (data && parseSfo(data)) ?? {},
        icon: pngOrNull(await readAt(`${root}${icon}`, MAX_ART_BYTES)),
        backdrop: pngOrNull(await readAt(`${root}${art}`, MAX_ART_BYTES)),
      }
    }
  }
  return null
}

async function identifyImage(start: Buffer): Promise<ArchivedGame | null> {
  const iso = await IsoImage.open(memorySource(start))
  const sfo = await iso?.read('PS3_GAME/PARAM.SFO', MAX_SFO_BYTES)
  if (!sfo) return null
  return { platform: 'ps3', reason: 'ZIP con un ISO de PS3', values: parseSfo(sfo) ?? {}, icon: null, backdrop: null }
}

async function identifyPackage(start: Buffer): Promise<ArchivedGame | null> {
  const pkg = await readPackage(memorySource(start))
  if (!pkg) return null
  const values = (pkg.sfo && parseSfo(pkg.sfo)) ?? {}
  return { platform: pkg.platform, reason: `ZIP con un ${pkg.reason}`, values, icon: null, backdrop: null }
}

async function findContainer({ names, read }: ZipContents): Promise<ArchivedGame | null> {
  for (const name of names) {
    const extension = extname(name).toLowerCase()
    if (extension === '.zar') {
      return { platform: 'ps4', reason: 'ZIP con un ZAR de PS4', values: {}, icon: null, backdrop: null }
    }
    const isImage = extension === '.iso'
    if (!isImage && extension !== '.pkg') continue
    const start = await read(name, isImage ? IMAGE_START_BYTES : PACKAGE_START_BYTES)
    const game = start && (await (isImage ? identifyImage(start) : identifyPackage(start)))
    if (game) return game
  }
  return null
}

export function findArchivedGame(path: string): Promise<ArchivedGame | null> {
  return inspectZip(path, async (contents) => (await findFolder(contents)) ?? findContainer(contents))
}

export function explainArchive(path: string): string | null {
  const extension = extname(path).toLowerCase()
  if (extension === '.zip') {
    return `«${basename(path)}» no contiene un juego de PS3 o PS4 que se reconozca, o está dañado o con contraseña.`
  }
  if (/^\.(rar|7z)$/.test(extension)) return `Descomprime «${basename(path)}» y añade la carpeta: solo se abren ZIP.`
  return null
}
