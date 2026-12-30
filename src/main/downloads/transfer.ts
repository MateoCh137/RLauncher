import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { dirname } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { hasErrorCode, UserError } from '../errors.ts'
import { hasSpace } from '../files.ts'

export interface TransferStart {
  response: Response
  validator: string | null
  totalBytes: number | null
}

interface TransferOptions {
  url: string
  partPath: string
  validator: string | null
  signal: AbortSignal
  onStart(start: TransferStart): void
  onProgress(receivedBytes: number): void
}

export async function sizeOf(path: string): Promise<number> {
  try {
    return (await stat(path)).size
  } catch (error) {
    if (hasErrorCode(error, 'ENOENT')) return 0
    throw error
  }
}

async function request(url: string, headers: Record<string, string>, signal: AbortSignal): Promise<Response> {
  try {
    return await fetch(url, { headers: { 'User-Agent': 'launcher', 'Accept-Encoding': 'identity', ...headers }, signal })
  } catch (error) {
    if (signal.aborted) throw error
    throw new UserError('No se pudo conectar con el servidor. Revisa el enlace y tu red.')
  }
}

function resumeValidator(response: Response): string | null {
  const etag = response.headers.get('etag')
  return etag && !etag.startsWith('W/') ? etag : response.headers.get('last-modified')
}

function totalSize(response: Response, offset: number): number | null {
  const length = response.headers.get('content-length')
  return length === null ? null : Number(length) + offset
}

async function assertSpace(folder: string, neededBytes: number): Promise<void> {
  if (!(await hasSpace(folder, neededBytes))) {
    throw new UserError('No hay espacio suficiente en la carpeta de descargas. Libera sitio o elige otra carpeta.')
  }
}

async function save(response: Response, offset: number, options: TransferOptions): Promise<number> {
  if (!response.body) throw new UserError('El servidor envió un archivo vacío.')
  let received = offset
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      received += chunk.length
      options.onProgress(received)
      done(null, chunk)
    },
  })
  const file = createWriteStream(options.partPath, { flags: offset > 0 ? 'a' : 'w' })
  try {
    await pipeline(Readable.from(response.body), meter, file, { signal: options.signal })
  } catch (error) {
    if (options.signal.aborted) throw error
    if (hasErrorCode(error, 'ENOSPC')) throw new UserError('El disco se llenó. Libera sitio y reanuda la descarga.')
    if (error instanceof Error && 'syscall' in error && 'path' in error) throw error
    throw new UserError('Se cortó la conexión. Reanuda la descarga para seguir.')
  }
  return received
}

export async function transfer(options: TransferOptions): Promise<void> {
  const { url, partPath, validator, signal } = options
  const saved = validator ? await sizeOf(partPath) : 0
  const resume: Record<string, string> =
    validator && saved > 0 ? { Range: `bytes=${saved}-`, 'If-Range': validator } : {}
  const response = await request(url, resume, signal)
  if (!response.ok) throw new UserError(`El servidor respondió con el error ${response.status}.`)

  const continues = response.status === 206 && response.headers.get('content-range')?.startsWith(`bytes ${saved}-`)
  const offset = continues ? saved : 0
  const totalBytes = totalSize(response, offset)
  options.onStart({ response, validator: resumeValidator(response), totalBytes })
  await assertSpace(dirname(partPath), (totalBytes ?? 0) - offset)
  const received = await save(response, offset, options)
  if (totalBytes !== null && received !== totalBytes) {
    throw new UserError('La descarga llegó incompleta. Reanúdala para seguir.')
  }
}

export async function sha256Of(path: string): Promise<string> {
  const hash = createHash('sha256')
  await pipeline(createReadStream(path), hash)
  return hash.digest('hex')
}
