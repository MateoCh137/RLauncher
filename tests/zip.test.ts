import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ArtStore } from '../src/main/art.ts'
import { Accounts } from '../src/main/auth.ts'
import { openDatabase } from '../src/main/database.ts'
import { scanPaths } from '../src/main/detect/scan.ts'
import { Library } from '../src/main/library.ts'
import { unzipBeside } from '../src/main/zip.ts'
import { makeIso, makePs3Pkg, makePs4Pkg, makeSfo, ps3Self, ps4Self } from './fixtures.ts'

const ps3Sfo = makeSfo({ TITLE: 'Faro', TITLE_ID: 'BLES90001', CATEGORY: 'DG' })
const ps4Sfo = makeSfo({ TITLE: 'Marea', TITLE_ID: 'CUSA90001', CATEGORY: 'gd' })
const iso = makeIso({ PS3_GAME: { 'PARAM.SFO': ps3Sfo, USRDIR: { 'EBOOT.BIN': ps3Self() } } })

let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'rlauncher-'))
})
afterEach(() => rm(root, { recursive: true, force: true }))

async function zip(name: string, files: Record<string, Uint8Array>): Promise<string> {
  const path = join(root, name)
  await writeFile(path, zipSync(files))
  return path
}

describe('games inside a ZIP', () => {
  it.each([
    ['PS4 folder', { 'a/eboot.bin': ps4Self(), 'a/sce_sys/param.sfo': ps4Sfo }, 'ps4', 'Marea'],
    ['PS3 disc', { 'a/PS3_GAME/PARAM.SFO': ps3Sfo, 'a/PS3_GAME/USRDIR/EBOOT.BIN': ps3Self() }, 'ps3', 'Faro'],
    ['PS3 image', { 'a/b.iso': iso }, 'ps3', 'Faro'],
    ['PS3 package', { 'b.pkg': makePs3Pkg('EP0000-NPEB90001_00-X') }, 'ps3', 'juego'],
    ['PS4 package', { 'b.pkg': makePs4Pkg('EP0000-CUSA90001_00-X', ps4Sfo) }, 'ps4', 'Marea'],
  ])('recognises a %s', async (_name, files, platform, title) => {
    const { detections } = await scanPaths([await zip('juego.zip', files)])
    expect(detections).toMatchObject([{ platform, title, format: 'zip' }])
  })

  it('explains archives it cannot use, also inside folders', async () => {
    await zip('fotos.zip', { 'a.txt': new Uint8Array([1]) })
    await writeFile(join(root, 'roto.zip'), 'nope')
    await writeFile(join(root, 'juego.rar'), 'Rar!')
    const { detections, notes } = await scanPaths([root])
    expect(detections).toEqual([])
    expect(notes.join('\n')).toMatch(/fotos\.zip[\s\S]*Descomprime «juego\.rar»[\s\S]*roto\.zip/)
  })

  it('replaces the ZIP on the shelf once it is unpacked', async () => {
    const db = openDatabase(':memory:')
    const { id } = await new Accounts(db).signUp({ name: 'Ana', password: '12345678', remember: false })
    const library = new Library(db, new ArtStore(join(root, '.art'), () => null))
    await mkdir(join(root, 'faro'))
    const path = await zip('faro.zip', { 'faro.iso': iso })
    await library.scan(id, [root])
    const zipped = library.games(id)[0]
    let progress = 0
    const target = await unzipBeside(path, (received) => {
      progress = received
    })
    expect(target).toBe(join(root, 'faro (2)'))
    expect(progress).toBe(iso.length)
    await library.scan(id, [target])
    library.markInstalled(id, zipped?.id ?? 0)
    await library.scan(id, [root])
    expect(library.games(id)).toMatchObject([{ format: 'iso', title: 'Faro' }])
    expect((await readdir(root)).sort()).toEqual(['.art', 'faro', 'faro (2)', 'faro.zip'])
  })
})
