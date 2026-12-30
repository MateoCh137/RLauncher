import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

const SECTOR = 2048

export function makeSfo(values: Record<string, string>): Buffer {
  const keys = Object.keys(values).sort()
  const keyTable = Buffer.from(keys.map((key) => `${key}\0`).join(''), 'utf8')
  const data = keys.map((key) => Buffer.from(`${values[key]}\0`, 'utf8'))
  const header = Buffer.alloc(20 + keys.length * 16)
  header.write('\0PSF', 0, 'latin1')
  header.writeUInt32LE(0x101, 4)
  header.writeUInt32LE(header.length, 8)
  header.writeUInt32LE(header.length + keyTable.length, 12)
  header.writeUInt32LE(keys.length, 16)
  let keyOffset = 0
  let dataOffset = 0
  keys.forEach((key, index) => {
    const at = 20 + index * 16
    const length = data[index]?.length ?? 0
    header.writeUInt16LE(keyOffset, at)
    header.writeUInt16LE(0x0204, at + 2)
    header.writeUInt32LE(length, at + 4)
    header.writeUInt32LE(length, at + 8)
    header.writeUInt32LE(dataOffset, at + 12)
    keyOffset += Buffer.byteLength(key) + 1
    dataOffset += length
  })
  return Buffer.concat([header, keyTable, ...data])
}

export function ps3Self(): Buffer {
  const self = Buffer.alloc(128)
  self.write('SCE\0', 0, 'latin1')
  self.writeUInt32BE(2, 4)
  return self
}

export function ps4Self(): Buffer {
  const self = Buffer.alloc(128)
  self.writeUInt32BE(0x4f153d1d, 0)
  return self
}

export function elf(options: { bigEndian: boolean; machine: number; osAbi: number }): Buffer {
  const header = Buffer.alloc(64)
  header.writeUInt32BE(0x7f454c46, 0)
  header.writeUInt8(2, 4)
  header.writeUInt8(options.bigEndian ? 2 : 1, 5)
  header.writeUInt8(options.osAbi, 7)
  if (options.bigEndian) header.writeUInt16BE(options.machine, 18)
  else header.writeUInt16LE(options.machine, 18)
  return header
}

export type FileTree = { [name: string]: Buffer | FileTree }

export async function writeTree(root: string, tree: FileTree): Promise<void> {
  for (const [name, node] of Object.entries(tree)) {
    const path = join(root, name)
    if (Buffer.isBuffer(node)) {
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, node)
    } else {
      await mkdir(path, { recursive: true })
      await writeTree(path, node)
    }
  }
}

function directoryRecord(name: Buffer, sector: number, size: number, isDirectory: boolean): Buffer {
  const length = 33 + name.length + ((33 + name.length) % 2)
  const record = Buffer.alloc(length)
  record.writeUInt8(length, 0)
  record.writeUInt32LE(sector, 2)
  record.writeUInt32LE(size, 10)
  record.writeUInt8(isDirectory ? 2 : 0, 25)
  record.writeUInt8(name.length, 32)
  name.copy(record, 33)
  return record
}

export function makeIso(tree: FileTree): Buffer {
  const sectors: Buffer[] = Array.from({ length: 18 }, () => Buffer.alloc(SECTOR))

  const place = (content: Buffer): number => {
    const first = sectors.length
    for (let at = 0; at < Math.max(1, content.length); at += SECTOR) {
      const sector = Buffer.alloc(SECTOR)
      content.copy(sector, 0, at, at + SECTOR)
      sectors.push(sector)
    }
    return first
  }

  const placeDirectory = (node: FileTree): number => {
    const records = Object.entries(node).map(([name, child]) => {
      const isFile = Buffer.isBuffer(child)
      const sector = isFile ? place(child) : placeDirectory(child)
      const label = Buffer.from(isFile ? `${name};1` : name, 'latin1')
      return directoryRecord(label, sector, isFile ? child.length : SECTOR, !isFile)
    })
    const self = directoryRecord(Buffer.from([0]), 0, SECTOR, true)
    const parent = directoryRecord(Buffer.from([1]), 0, SECTOR, true)
    return place(Buffer.concat([self, parent, ...records]))
  }

  const root = placeDirectory(tree)
  const descriptor = sectors[16]
  if (!descriptor) throw new Error('missing volume descriptor')
  descriptor.writeUInt8(1, 0)
  descriptor.write('CD001', 1, 'latin1')
  directoryRecord(Buffer.from([0]), root, SECTOR, true).copy(descriptor, 156)
  return Buffer.concat(sectors)
}

export function makePs3Pkg(contentId: string, type = 1): Buffer {
  const pkg = Buffer.alloc(256)
  pkg.writeUInt32BE(0x7f504b47, 0)
  pkg.writeUInt16BE(type, 6)
  pkg.write(contentId, 0x30, 'latin1')
  return pkg
}

export function makePs4Pkg(contentId: string, sfo: Buffer): Buffer {
  const pkg = Buffer.alloc(0x200)
  pkg.writeUInt32BE(0x7f434e54, 0)
  pkg.writeUInt32BE(1, 0x10)
  pkg.writeUInt32BE(0x100, 0x18)
  pkg.write(contentId, 0x40, 'latin1')
  pkg.writeUInt32BE(0x1000, 0x100)
  pkg.writeUInt32BE(0x200, 0x110)
  pkg.writeUInt32BE(sfo.length, 0x114)
  return Buffer.concat([pkg, sfo])
}
