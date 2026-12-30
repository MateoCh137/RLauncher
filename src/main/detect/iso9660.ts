import type { ByteSource } from './binary.ts'

const SECTOR = 2048
const VOLUME_DESCRIPTOR_SECTOR = 16
const MAX_DIRECTORY_BYTES = 4 * 1024 * 1024
const FLAG_DIRECTORY = 0x02

interface IsoEntry {
  name: string
  offset: number
  size: number
  isDirectory: boolean
}

function parseRecord(data: Buffer, at: number): IsoEntry {
  const nameLength = data.readUInt8(at + 32)
  return {
    name: data.toString('latin1', at + 33, at + 33 + nameLength).replace(/;\d+$/, ''),
    offset: data.readUInt32LE(at + 2) * SECTOR,
    size: data.readUInt32LE(at + 10),
    isDirectory: (data.readUInt8(at + 25) & FLAG_DIRECTORY) !== 0,
  }
}

function parseDirectory(data: Buffer): IsoEntry[] {
  const entries: IsoEntry[] = []
  let at = 0
  while (at + 34 <= data.length) {
    const recordLength = data.readUInt8(at)
    if (recordLength === 0) {
      at = (Math.floor(at / SECTOR) + 1) * SECTOR
      continue
    }
    if (recordLength < 34 || at + recordLength > data.length) break
    entries.push(parseRecord(data, at))
    at += recordLength
  }
  return entries
}

export class IsoImage {
  private constructor(
    private readonly source: ByteSource,
    private readonly root: IsoEntry,
  ) {}

  static async open(source: ByteSource): Promise<IsoImage | null> {
    const descriptor = await source.read(VOLUME_DESCRIPTOR_SECTOR * SECTOR, SECTOR)
    if (descriptor.length < SECTOR || descriptor.toString('latin1', 1, 6) !== 'CD001') return null
    return new IsoImage(source, parseRecord(descriptor, 156))
  }

  async read(path: string, maxBytes: number): Promise<Buffer | null> {
    const entry = await this.find(path)
    if (!entry || entry.isDirectory) return null
    return this.source.read(entry.offset, Math.min(entry.size, maxBytes))
  }

  private async find(path: string): Promise<IsoEntry | null> {
    let current = this.root
    for (const part of path.split('/')) {
      if (!current.isDirectory) return null
      const size = Math.min(current.size, MAX_DIRECTORY_BYTES)
      const children = parseDirectory(await this.source.read(current.offset, size))
      const match = children.find((child) => child.name.toUpperCase() === part.toUpperCase())
      if (!match) return null
      current = match
    }
    return current
  }
}
