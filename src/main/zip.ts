import { createWriteStream } from 'node:fs'
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises'
import { basename, dirname, extname, join, resolve, sep } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { type Entry, openPromise, type ZipFile } from 'yauzl'
import { hasErrorCode, UserError } from './errors.ts'
import { availablePath, hasSpace } from './files.ts'

interface ExtractOptions {
  signal?: AbortSignal
  onBytes?(count: number): void
}

async function withZip<T>(archive: string, inspect: (zip: ZipFile) => Promise<T>): Promise<T> {
  const zip = await openPromise(archive, { autoClose: false })
  try {
    return await inspect(zip)
  } finally {
    zip.close()
  }
}

async function extractEntries(zip: ZipFile, root: string, { signal, onBytes }: ExtractOptions): Promise<void> {
  for await (const entry of zip.eachEntry()) {
    const destination = resolve(root, entry.fileName)
    if (!destination.startsWith(root + sep)) throw new Error(`invalid relative path: ${entry.fileName}`)
    if (entry.fileName.endsWith('/')) continue
    if (entry.isEncrypted()) {
      throw new UserError('El ZIP tiene contraseña. Descomprímelo con otro programa y añade la carpeta.')
    }
    await mkdir(dirname(destination), { recursive: true })
    const meter = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        onBytes?.(chunk.length)
        done(null, chunk)
      },
    })
    await pipeline(await zip.openReadStreamPromise(entry), meter, createWriteStream(destination), { signal })
  }
}

export async function extractZip(archive: string, target: string, options: ExtractOptions = {}): Promise<void> {
  try {
    await withZip(archive, (zip) => extractEntries(zip, resolve(target), options))
  } catch (error) {
    const isSystemError = error instanceof Error && 'syscall' in error
    if (error instanceof UserError || options.signal?.aborted || isSystemError) throw error
    throw new UserError('El ZIP está dañado o contiene rutas no válidas.')
  }
}

export interface ZipContents {
  names: string[]
  read(name: string, maxBytes: number): Promise<Buffer | null>
}

async function readStart(zip: ZipFile, entry: Entry, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = []
  let length = 0
  for await (const chunk of await zip.openReadStreamPromise(entry)) {
    chunks.push(chunk)
    length += chunk.length
    if (length >= maxBytes) break
  }
  return Buffer.concat(chunks).subarray(0, maxBytes)
}

export function inspectZip<T>(archive: string, inspect: (contents: ZipContents) => Promise<T>): Promise<T> {
  return withZip(archive, async (zip) => {
    const entries = new Map<string, Entry>()
    for await (const entry of zip.eachEntry()) entries.set(entry.fileName, entry)
    return inspect({
      names: Array.from(entries.keys()),
      async read(name, maxBytes) {
        const entry = entries.get(name)
        return entry && !entry.isEncrypted() ? readStart(zip, entry, maxBytes) : null
      },
    })
  })
}

async function unpackedSize(archive: string): Promise<number> {
  return withZip(archive, async (zip) => {
    let total = 0
    for await (const entry of zip.eachEntry()) total += entry.uncompressedSize
    return total
  })
}

export async function unzipBeside(
  archive: string,
  onProgress: (receivedBytes: number, totalBytes: number) => void,
): Promise<string> {
  const folder = dirname(archive)
  const totalBytes = await unpackedSize(archive)
  if (!(await hasSpace(folder, totalBytes))) {
    throw new UserError(`Descomprimirlo ocupa ${Math.ceil(totalBytes / 1e9)} GB y no hay espacio en ese disco.`)
  }
  try {
    const staging = await mkdtemp(join(folder, '.rlauncher-'))
    try {
      let receivedBytes = 0
      await extractZip(archive, staging, {
        onBytes(count) {
          receivedBytes += count
          onProgress(receivedBytes, totalBytes)
        },
      })
      const target = availablePath(folder, basename(archive, extname(archive)))
      await rename(staging, target)
      return target
    } finally {
      await rm(staging, { recursive: true, force: true })
    }
  } catch (error) {
    if (hasErrorCode(error, 'EACCES', 'EPERM', 'EROFS')) {
      throw new UserError('No se puede escribir en la carpeta del ZIP. Muévelo a otra e inténtalo de nuevo.')
    }
    throw error
  }
}
