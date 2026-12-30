import type { Platform } from '../../shared/types.ts'
import type { ByteSource } from './binary.ts'

export interface HeaderMatch {
  platform: Platform
  reason: string
}

const PS3_SELF_MAGIC = 0x53434500
const PS4_SELF_MAGIC = 0x4f153d1d
const ELF_MAGIC = 0x7f454c46
const MACHINE_POWERPC64 = 0x15
const MACHINE_X86_64 = 0x3e
const OSABI_FREEBSD = 9
const PS3_SELF_VERSION = 2

export function identifyExecutable(header: Buffer): HeaderMatch | null {
  if (header.length < 20) return null
  const magic = header.readUInt32BE(0)
  if (magic === PS3_SELF_MAGIC && header.readUInt32BE(4) === PS3_SELF_VERSION) {
    return { platform: 'ps3', reason: 'Ejecutable SELF de PS3' }
  }
  if (magic === PS4_SELF_MAGIC) {
    return { platform: 'ps4', reason: 'Ejecutable SELF de PS4' }
  }
  return magic === ELF_MAGIC ? identifyElf(header) : null
}

function identifyElf(header: Buffer): HeaderMatch | null {
  const bigEndian = header.readUInt8(5) === 2
  const machine = bigEndian ? header.readUInt16BE(18) : header.readUInt16LE(18)
  if (bigEndian && machine === MACHINE_POWERPC64) {
    return { platform: 'ps3', reason: 'Código PowerPC de 64 bits (procesador Cell)' }
  }
  if (!bigEndian && machine === MACHINE_X86_64 && header.readUInt8(7) === OSABI_FREEBSD) {
    return { platform: 'ps4', reason: 'Código x86-64 para el sistema de PS4' }
  }
  return null
}

const SERIAL_PREFIXES: Record<Platform, RegExp> = {
  ps3: /^(BC|BL|NP)[A-Z]{2}\d{5}$/,
  ps4: /^(CUSA|PLAS|PCAS|PCJS|PLJM|PLJS)\d{5}$/,
}

export function platformFromTitleId(titleId: string): Platform | null {
  if (SERIAL_PREFIXES.ps4.test(titleId)) return 'ps4'
  return SERIAL_PREFIXES.ps3.test(titleId) ? 'ps3' : null
}

export interface PackageInfo extends HeaderMatch {
  contentId: string
  sfo: Buffer | null
  icon: Buffer | null
  backdrop: Buffer | null
}

const PS3_PKG_MAGIC = 0x7f504b47
const PS4_PKG_MAGIC = 0x7f434e54
const PS3_PKG_TYPE = 1
const CONTENT_ID_LENGTH = 36
const PS4_ENTRY_SIZE = 32
const PS4_ENTRY = { sfo: 0x1000, backdrop: 0x1006, icon: 0x1200 }
const MAX_ENTRY_BYTES = 16 * 1024 * 1024

export async function readPackage(source: ByteSource): Promise<PackageInfo | null> {
  const header = await source.read(0, 0x80)
  if (header.length < 0x80) return null
  const magic = header.readUInt32BE(0)
  if (magic === PS3_PKG_MAGIC && header.readUInt16BE(6) === PS3_PKG_TYPE) {
    return {
      platform: 'ps3',
      reason: 'Paquete PKG de PS3',
      contentId: contentIdAt(header, 0x30),
      sfo: null,
      icon: null,
      backdrop: null,
    }
  }
  return magic === PS4_PKG_MAGIC ? readPs4Package(source, header) : null
}

function contentIdAt(header: Buffer, offset: number): string {
  return header.toString('latin1', offset, offset + CONTENT_ID_LENGTH).replace(/\0.*$/s, '')
}

async function readPs4Package(source: ByteSource, header: Buffer): Promise<PackageInfo> {
  const count = Math.min(header.readUInt32BE(0x10), 1024)
  const table = await source.read(header.readUInt32BE(0x18), count * PS4_ENTRY_SIZE)

  const entry = async (id: number): Promise<Buffer | null> => {
    for (let at = 0; at + PS4_ENTRY_SIZE <= table.length; at += PS4_ENTRY_SIZE) {
      if (table.readUInt32BE(at) !== id) continue
      const size = Math.min(table.readUInt32BE(at + 20), MAX_ENTRY_BYTES)
      return source.read(table.readUInt32BE(at + 16), size)
    }
    return null
  }

  return {
    platform: 'ps4',
    reason: 'Paquete PKG de PS4',
    contentId: contentIdAt(header, 0x40),
    sfo: await entry(PS4_ENTRY.sfo),
    icon: await entry(PS4_ENTRY.icon),
    backdrop: await entry(PS4_ENTRY.backdrop),
  }
}
