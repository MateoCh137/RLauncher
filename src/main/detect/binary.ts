import { open } from 'node:fs/promises'

export interface ByteSource {
  size: number
  read(offset: number, length: number): Promise<Buffer>
}

export async function withFile<T>(
  path: string,
  inspect: (source: ByteSource) => Promise<T>,
): Promise<T> {
  const handle = await open(path, 'r')
  try {
    const { size } = await handle.stat()
    return await inspect({
      size,
      async read(offset, length) {
        const wanted = Math.max(0, Math.min(length, size - offset))
        const { buffer, bytesRead } = await handle.read(Buffer.alloc(wanted), 0, wanted, offset)
        return buffer.subarray(0, bytesRead)
      },
    })
  } finally {
    await handle.close()
  }
}

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47])

export function pngOrNull(data: Buffer | null): Buffer | null {
  return data?.subarray(0, 4).equals(PNG_MAGIC) ? data : null
}
