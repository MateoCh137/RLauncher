import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { detectFile, detectFolder } from '../src/main/detect/detect.ts'
import { scanPaths } from '../src/main/detect/scan.ts'
import { elf, makeIso, makePs3Pkg, makePs4Pkg, makeSfo, ps3Self, ps4Self, writeTree } from './fixtures.ts'

let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'rlauncher-'))
})
afterEach(() => rm(root, { recursive: true, force: true }))

const ps3Sfo = makeSfo({ TITLE: 'Faro\nNorte™', TITLE_ID: 'BLES90001', CATEGORY: 'DG', VERSION: '01.00' })
const ps4Sfo = makeSfo({ TITLE: 'Marea', TITLE_ID: 'CUSA90001', CATEGORY: 'gd', APP_VER: '01.02' })
const ps3Disc = { PS3_GAME: { 'PARAM.SFO': ps3Sfo, USRDIR: { 'EBOOT.BIN': ps3Self() } } }
const ps4Game = { 'eboot.bin': ps4Self(), sce_sys: { 'param.sfo': ps4Sfo } }

async function file(name: string, content: Buffer): Promise<string> {
  const path = join(root, name)
  await writeFile(path, content)
  return path
}

describe('folders', () => {
  it('recognises a PS3 disc copy and cleans its title', async () => {
    await writeTree(root, ps3Disc)
    expect(await detectFolder(root)).toMatchObject({
      platform: 'ps3',
      title: 'Faro Norte',
      titleId: 'BLES90001',
      version: '01.00',
    })
  })

  it('recognises an installed PS3 game', async () => {
    await writeTree(root, ps3Disc.PS3_GAME)
    expect(await detectFolder(root)).toMatchObject({ platform: 'ps3', format: 'folder' })
  })

  it('recognises a PS4 game', async () => {
    await writeTree(root, ps4Game)
    expect(await detectFolder(root)).toMatchObject({ platform: 'ps4', titleId: 'CUSA90001', version: '01.02' })
  })

  it('ignores PS4 patches, PS3 game data and unrelated folders', async () => {
    const patch = makeSfo({ TITLE: 'Marea', CATEGORY: 'gp' })
    const gameData = makeSfo({ TITLE: 'Datos', CATEGORY: 'GD' })
    await writeTree(root, {
      patch: { 'eboot.bin': ps4Self(), sce_sys: { 'param.sfo': patch } },
      data: { 'PARAM.SFO': gameData, USRDIR: { 'EBOOT.BIN': ps3Self() } },
      photos: { 'a.txt': Buffer.from('x') },
    })
    expect((await scanPaths([root])).detections).toEqual([])
  })
})

describe('disc images', () => {
  it('reads a decrypted PS3 image', async () => {
    const path = await file('disc.iso', makeIso(ps3Disc))
    expect(await detectFile(path)).toMatchObject({ platform: 'ps3', titleId: 'BLES90001', discKey: 'not-needed' })
  })

  it('asks for the key of an encrypted image and finds it beside the file', async () => {
    const encrypted = { PS3_GAME: { 'PARAM.SFO': ps3Sfo, USRDIR: { 'EBOOT.BIN': Buffer.alloc(128, 0xa7) } } }
    const path = await file('disc.iso', makeIso(encrypted))
    expect(await detectFile(path)).toMatchObject({ discKey: 'missing' })
    await file('disc.dkey', Buffer.from('00'))
    expect(await detectFile(path)).toMatchObject({ discKey: 'found' })
  })

  it('rejects images that are not from PS3', async () => {
    expect(await detectFile(await file('linux.iso', makeIso({ boot: { 'x.cfg': Buffer.from('x') } })))).toBeNull()
    expect(await detectFile(await file('empty.iso', Buffer.alloc(0)))).toBeNull()
  })
})

describe('packages', () => {
  it('tells PS3 and PS4 packages apart by header', async () => {
    const ps3 = await file('a.pkg', makePs3Pkg('EP0000-NPEB90001_00-FARONORTE0000000'))
    const ps4 = await file('b.pkg', makePs4Pkg('EP0000-CUSA90001_00-MAREA00000000000', ps4Sfo))
    expect(await detectFile(ps3)).toMatchObject({ platform: 'ps3', titleId: 'NPEB90001' })
    expect(await detectFile(ps4)).toMatchObject({ platform: 'ps4', title: 'Marea', titleId: 'CUSA90001' })
  })

  it('rejects PSP and macOS packages', async () => {
    expect(await detectFile(await file('psp.pkg', makePs3Pkg('X', 2)))).toBeNull()
    expect(await detectFile(await file('mac.pkg', Buffer.from('xar!'.padEnd(200))))).toBeNull()
  })
})

describe('executables', () => {
  it.each([
    ['PowerPC big endian', elf({ bigEndian: true, machine: 0x15, osAbi: 0x66 }), 'ps3'],
    ['x86-64 FreeBSD', elf({ bigEndian: false, machine: 0x3e, osAbi: 9 }), 'ps4'],
    ['PS3 SELF', ps3Self(), 'ps3'],
    ['PS4 SELF', ps4Self(), 'ps4'],
  ])('identifies %s', async (_name, content, platform) => {
    expect(await detectFile(await file('homebrew.elf', content))).toMatchObject({ platform })
  })

  it('does not mistake a Linux program for a PS4 game', async () => {
    const linux = elf({ bigEndian: false, machine: 0x3e, osAbi: 0 })
    expect(await detectFile(await file('program', linux))).toBeNull()
  })

  it('resolves EBOOT.BIN to the game that owns it', async () => {
    await writeTree(root, ps3Disc)
    const detection = await detectFile(join(root, 'PS3_GAME', 'USRDIR', 'EBOOT.BIN'))
    expect(detection).toMatchObject({ format: 'folder', path: root })
  })
})

describe('scanning', () => {
  it('finds nested games once, even through looping links', async () => {
    await writeTree(root, { shelf: { one: ps3Disc, two: ps4Game, 'CUSA90001-UPDATE': ps4Game } })
    await symlink(root, join(root, 'shelf', 'loop'))
    const { detections } = await scanPaths([root])
    expect(detections.map(({ platform }) => platform).sort()).toEqual(['ps3', 'ps4'])
  })

  it('reports missing paths and keeps going', async () => {
    await mkdir(join(root, 'game'))
    await writeTree(join(root, 'game'), ps4Game)
    const missing = join(root, 'gone')
    const result = await scanPaths([missing, root])
    expect(result.unreadable).toEqual([missing])
    expect(result.detections).toHaveLength(1)
  })
})
