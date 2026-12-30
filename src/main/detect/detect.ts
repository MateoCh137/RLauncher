import { readdir, readFile, stat } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'
import type { DiscKeyState, GameFormat, Platform } from '../../shared/types.ts'
import { findArchivedGame } from './archive.ts'
import { type ByteSource, pngOrNull, withFile } from './binary.ts'
import { identifyExecutable, platformFromTitleId, readPackage } from './headers.ts'
import { IsoImage } from './iso9660.ts'
import { parseSfo, type SfoValues, sfoText } from './sfo.ts'

export interface Detection {
  platform: Platform
  format: GameFormat
  titleId: string | null
  title: string
  version: string | null
  path: string
  discKey: DiscKeyState
  evidence: string[]
  icon: Buffer | null
  backdrop: Buffer | null
}

const MAX_ART_BYTES = 16 * 1024 * 1024
const MAX_SFO_BYTES = 1024 * 1024
const HEADER_BYTES = 64
const PS3_NOT_BOOTABLE = new Set(['GD', 'SD'])
const PS4_NOT_BOOTABLE = /^(gp|ac)/
const ZARCHIVE_MAGIC = 0x169f52d6
const WATERMARK_3K3Y = Buffer.from('Encrypted 3K BLD', 'latin1')

async function resolveInside(root: string, path: string): Promise<string | null> {
  let current = root
  for (const part of path.split('/')) {
    const names = await readdir(current)
    const match =
      names.find((name) => name === part) ??
      names.find((name) => name.toLowerCase() === part.toLowerCase())
    if (!match) return null
    current = join(current, match)
    if (part !== path.split('/').at(-1) && !(await stat(current)).isDirectory()) return null
  }
  return current
}

async function readInside(root: string, path: string): Promise<Buffer | null> {
  const resolved = await resolveInside(root, path)
  return resolved ? readFile(resolved) : null
}

function describe(values: SfoValues, fallbackTitle: string) {
  return {
    title: sfoText(values, 'TITLE') ?? fallbackTitle,
    titleId: sfoText(values, 'TITLE_ID'),
    version: sfoText(values, 'APP_VER') ?? sfoText(values, 'VERSION'),
  }
}

function serialEvidence(titleId: string | null, platform: Platform): string[] {
  return titleId && platformFromTitleId(titleId) === platform ? [`Código de juego ${titleId}`] : []
}

async function detectPs4Folder(root: string): Promise<Detection | null> {
  const sfo = await readInside(root, 'sce_sys/param.sfo')
  const values = sfo && parseSfo(sfo)
  if (!values || !(await resolveInside(root, 'eboot.bin'))) return null
  if (PS4_NOT_BOOTABLE.test(sfoText(values, 'CATEGORY') ?? '')) return null
  const info = describe(values, basename(root))
  return {
    ...info,
    platform: 'ps4',
    format: 'folder',
    path: root,
    discKey: 'not-needed',
    evidence: ['Estructura de carpeta de PS4 (sce_sys y eboot.bin)', ...serialEvidence(info.titleId, 'ps4')],
    icon: pngOrNull(await readInside(root, 'sce_sys/icon0.png')),
    backdrop: pngOrNull(await readInside(root, 'sce_sys/pic1.png')),
  }
}

async function detectPs3Folder(root: string): Promise<Detection | null> {
  for (const [prefix, reason] of [
    ['PS3_GAME/', 'Copia de disco de PS3 (carpeta PS3_GAME)'],
    ['', 'Juego instalado de PS3 (PARAM.SFO y USRDIR)'],
  ] as const) {
    const sfo = await readInside(root, `${prefix}PARAM.SFO`)
    const values = sfo && parseSfo(sfo)
    if (!values || !(await resolveInside(root, `${prefix}USRDIR/EBOOT.BIN`))) continue
    if (PS3_NOT_BOOTABLE.has(sfoText(values, 'CATEGORY') ?? '')) continue
    const info = describe(values, basename(root))
    return {
      ...info,
      platform: 'ps3',
      format: 'folder',
      path: root,
      discKey: 'not-needed',
      evidence: [reason, ...serialEvidence(info.titleId, 'ps3')],
      icon: pngOrNull(await readInside(root, `${prefix}ICON0.PNG`)),
      backdrop: pngOrNull(await readInside(root, `${prefix}PIC1.PNG`)),
    }
  }
  return null
}

export async function detectFolder(root: string): Promise<Detection | null> {
  return (await detectPs4Folder(root)) ?? (await detectPs3Folder(root))
}

async function findDiscKey(path: string): Promise<boolean> {
  const stem = basename(path, extname(path)).toLowerCase()
  const siblings = await readdir(dirname(path))
  return siblings.some((name) => [`${stem}.dkey`, `${stem}.key`].includes(name.toLowerCase()))
}

async function discKeyState(path: string, source: ByteSource, iso: IsoImage): Promise<DiscKeyState> {
  const eboot = await iso.read('PS3_GAME/USRDIR/EBOOT.BIN', HEADER_BYTES)
  if (eboot && identifyExecutable(eboot)) return 'not-needed'
  const watermark = await source.read(0xf70, WATERMARK_3K3Y.length)
  if (watermark.equals(WATERMARK_3K3Y)) return 'found'
  return (await findDiscKey(path)) ? 'found' : 'missing'
}

function detectIso(path: string): Promise<Detection | null> {
  return withFile(path, async (source) => {
    const iso = await IsoImage.open(source)
    if (!iso) return null
    const sfo = await iso.read('PS3_GAME/PARAM.SFO', MAX_SFO_BYTES)
    if (!sfo) return null
    const info = describe(parseSfo(sfo) ?? {}, basename(path, extname(path)))
    return {
      ...info,
      platform: 'ps3',
      format: 'iso',
      path,
      discKey: await discKeyState(path, source, iso),
      evidence: ['Imagen de disco con estructura de PS3', ...serialEvidence(info.titleId, 'ps3')],
      icon: pngOrNull(await iso.read('PS3_GAME/ICON0.PNG', MAX_ART_BYTES)),
      backdrop: pngOrNull(await iso.read('PS3_GAME/PIC1.PNG', MAX_ART_BYTES)),
    }
  })
}

function detectPackage(path: string): Promise<Detection | null> {
  return withFile(path, async (source) => {
    const pkg = await readPackage(source)
    if (!pkg) return null
    const values = pkg.sfo ? parseSfo(pkg.sfo) : null
    const info = describe(values ?? {}, basename(path, extname(path)))
    const titleId = info.titleId ?? (pkg.contentId.slice(7, 16) || null)
    return {
      ...info,
      titleId,
      platform: pkg.platform,
      format: 'pkg',
      path,
      discKey: 'not-needed',
      evidence: [pkg.reason, ...serialEvidence(titleId, pkg.platform)],
      icon: pngOrNull(pkg.icon),
      backdrop: pngOrNull(pkg.backdrop),
    }
  })
}

function bareDetection(path: string, platform: Platform, format: GameFormat, reason: string): Detection {
  return {
    platform,
    format,
    path,
    titleId: null,
    title: basename(path, extname(path)),
    version: null,
    discKey: 'not-needed',
    evidence: [reason],
    icon: null,
    backdrop: null,
  }
}

function detectZar(path: string): Promise<Detection | null> {
  return withFile(path, async (source) => {
    const footer = await source.read(source.size - 4, 4)
    if (footer.length < 4 || footer.readUInt32BE(0) !== ZARCHIVE_MAGIC) return null
    return bareDetection(path, 'ps4', 'zar', 'Archivo comprimido ZAR de PS4')
  })
}

async function detectZip(path: string): Promise<Detection | null> {
  const game = await findArchivedGame(path)
  if (!game) return null
  const info = describe(game.values, basename(path, extname(path)))
  return {
    ...bareDetection(path, game.platform, 'zip', game.reason),
    ...info,
    evidence: [game.reason, ...serialEvidence(info.titleId, game.platform)],
    icon: game.icon,
    backdrop: game.backdrop,
  }
}

async function detectExecutable(path: string): Promise<Detection | null> {
  const match = await withFile(path, async (source) => identifyExecutable(await source.read(0, HEADER_BYTES)))
  return match && bareDetection(path, match.platform, 'executable', match.reason)
}

async function detectOwningFolder(path: string): Promise<Detection | null> {
  if (basename(path).toLowerCase() !== 'eboot.bin') return null
  const parent = dirname(path)
  const candidates =
    basename(parent).toUpperCase() === 'USRDIR' ? [dirname(dirname(parent)), dirname(parent)] : [parent]
  for (const candidate of candidates) {
    const detection = await detectFolder(candidate)
    if (detection) return detection
  }
  return null
}

const CONTAINER_DETECTORS: Record<string, (path: string) => Promise<Detection | null>> = {
  '.iso': detectIso,
  '.pkg': detectPackage,
  '.zar': detectZar,
  '.zip': detectZip,
}

export function isGameContainer(path: string): boolean {
  return extname(path).toLowerCase() in CONTAINER_DETECTORS
}

export async function detectFile(path: string): Promise<Detection | null> {
  const detector = CONTAINER_DETECTORS[extname(path).toLowerCase()]
  if (detector) return detector(path)
  return (await detectOwningFolder(path)) ?? detectExecutable(path)
}
