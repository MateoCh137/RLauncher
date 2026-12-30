export type SfoValues = Record<string, string | number>

const SFO_MAGIC = Buffer.from('\0PSF', 'latin1')
const HEADER_SIZE = 20
const ENTRY_SIZE = 16
const FORMAT_INTEGER = 0x0404

export function isSfo(data: Buffer): boolean {
  return data.length >= HEADER_SIZE && data.subarray(0, 4).equals(SFO_MAGIC)
}

export function parseSfo(data: Buffer): SfoValues | null {
  if (!isSfo(data)) return null
  const keyTable = data.readUInt32LE(8)
  const dataTable = data.readUInt32LE(12)
  const count = data.readUInt32LE(16)
  const values: SfoValues = {}

  for (let index = 0; index < count; index++) {
    const entry = HEADER_SIZE + index * ENTRY_SIZE
    if (entry + ENTRY_SIZE > data.length) return null
    const keyStart = keyTable + data.readUInt16LE(entry)
    const format = data.readUInt16LE(entry + 2)
    const length = data.readUInt32LE(entry + 4)
    const valueStart = dataTable + data.readUInt32LE(entry + 12)
    const keyEnd = data.indexOf(0, keyStart)
    if (keyEnd < 0 || valueStart + length > data.length) return null

    const key = data.toString('utf8', keyStart, keyEnd)
    values[key] =
      format === FORMAT_INTEGER && length >= 4
        ? data.readUInt32LE(valueStart)
        : data.toString('utf8', valueStart, valueStart + length).replace(/\0.*$/s, '')
  }
  return values
}

export function sfoText(values: SfoValues, key: string): string | null {
  const value = values[key]
  if (typeof value !== 'string') return null
  return value.replace(/[™®©]/g, '').replace(/\s+/g, ' ').trim() || null
}
