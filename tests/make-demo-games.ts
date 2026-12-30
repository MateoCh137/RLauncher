import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import { makeIso, makePs3Pkg, makeSfo, ps3Self, ps4Self, writeTree } from './fixtures.ts'

type Rgb = [number, number, number]
type Painter = (x: number, y: number) => Rgb

interface DemoGame {
  title: string
  serial: string
  sky: Rgb
  land: Rgb
  sun: Rgb
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
  const length = Buffer.alloc(4)
  const checksum = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  checksum.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, checksum])
}

function makePng(width: number, height: number, paint: Painter): Buffer {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8)
  const rows = Buffer.alloc(height * (1 + width * 3))
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      rows.set(paint(x / width, y / height), y * (1 + width * 3) + 1 + x * 3)
    }
  }
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  return Buffer.concat([
    signature,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function mix(from: Rgb, to: Rgb, amount: number): Rgb {
  return [0, 1, 2].map((i) => Math.round((from[i] ?? 0) * (1 - amount) + (to[i] ?? 0) * amount)) as Rgb
}

function landscape({ sky, land, sun }: DemoGame, seed: number, aspect: number): Painter {
  return (x, y) => {
    for (let layer = 3; layer >= 0; layer--) {
      const wave = Math.sin(x * (5 + layer * 3) + seed * 1.7 + layer * 2) + 0.5 * Math.sin(x * (13 + seed) + layer)
      const horizon = 0.5 + layer * 0.12 + wave * 0.055
      if (y > horizon) return mix(land, [8, 12, 18], layer * 0.26)
    }
    const distance = Math.hypot((x - 0.3 - (seed % 4) * 0.13) * aspect, y - 0.34)
    return distance < 0.15 ? sun : mix(sky, sun, Math.max(0, y - 0.05) * 0.8)
  }
}

const PS3_GAMES: DemoGame[] = [
  { title: 'Faro Norte', serial: 'BLES90001', sky: [38, 66, 92], land: [40, 98, 118], sun: [244, 208, 140] },
  { title: 'Cobre y Ceniza', serial: 'BLUS90002', sky: [94, 42, 34], land: [150, 74, 40], sun: [250, 190, 96] },
  { title: 'Última Estación', serial: 'BCES90003', sky: [60, 52, 96], land: [82, 66, 130], sun: [238, 170, 190] },
  { title: 'Vértigo 88', serial: 'BLES90004', sky: [120, 26, 74], land: [168, 36, 92], sun: [255, 206, 90] },
  { title: 'El Jardín de Hierro', serial: 'BLES90005', sky: [34, 70, 52], land: [54, 112, 70], sun: [226, 236, 170] },
]
const PS4_GAMES: DemoGame[] = [
  { title: 'Marea Baja', serial: 'CUSA90001', sky: [28, 92, 110], land: [24, 124, 132], sun: [250, 232, 190] },
  { title: 'Polvo Rojo', serial: 'CUSA90002', sky: [140, 48, 28], land: [178, 60, 32], sun: [255, 214, 150] },
  { title: 'Sin Señal', serial: 'CUSA90003', sky: [44, 52, 62], land: [70, 84, 98], sun: [200, 216, 226] },
  { title: 'Las Horas de Sal', serial: 'CUSA90004', sky: [92, 78, 130], land: [112, 88, 152], sun: [252, 214, 206] },
  { title: 'Trueno Lento', serial: 'CUSA90005', sky: [30, 44, 96], land: [40, 62, 148], sun: [240, 224, 130] },
  { title: 'Bosque Adentro', serial: 'CUSA90006', sky: [40, 82, 60], land: [32, 104, 66], sun: [240, 226, 160] },
]

function ps3Tree(game: DemoGame, seed: number, eboot: Buffer) {
  return {
    PS3_GAME: {
      'PARAM.SFO': makeSfo({ TITLE: game.title, TITLE_ID: game.serial, CATEGORY: 'DG', VERSION: '01.00' }),
      'ICON0.PNG': makePng(320, 176, landscape(game, seed, 1.8)),
      'PIC1.PNG': makePng(960, 540, landscape(game, seed + 1, 1.8)),
      USRDIR: { 'EBOOT.BIN': eboot },
    },
  }
}

const root = resolve(process.argv[2] ?? 'demo-games')
await mkdir(root, { recursive: true })
for (const [seed, game] of PS3_GAMES.entries()) {
  if (seed < 3) await writeTree(join(root, 'PS3', game.serial), ps3Tree(game, seed, ps3Self()))
  else await writeFile(join(root, `${game.title}.iso`), makeIso(ps3Tree(game, seed, seed === 3 ? ps3Self() : Buffer.alloc(64, 0xa7))))
}
for (const [seed, game] of PS4_GAMES.entries()) {
  await writeTree(join(root, 'PS4', game.serial), {
    'eboot.bin': ps4Self(),
    sce_sys: {
      'param.sfo': makeSfo({ TITLE: game.title, TITLE_ID: game.serial, CATEGORY: 'gd', APP_VER: '01.04' }),
      'icon0.png': makePng(512, 512, landscape(game, seed + 5, 1)),
      'pic1.png': makePng(960, 540, landscape(game, seed + 6, 1.8)),
    },
  })
}
await writeFile(join(root, 'descarga-tienda.pkg'), makePs3Pkg('EP0000-NPEB90009_00-PAQUETEDEMO00000'))
console.log(`Juegos de demostración en ${root}`)
