import { existsSync } from 'node:fs'
import { statfs } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'

export function availablePath(folder: string, name: string): string {
  const extension = extname(name)
  const stem = basename(name, extension)
  let candidate = join(folder, name)
  for (let copy = 2; existsSync(candidate); copy++) candidate = join(folder, `${stem} (${copy})${extension}`)
  return candidate
}

export async function hasSpace(folder: string, neededBytes: number): Promise<boolean> {
  const { bavail, bsize } = await statfs(folder)
  return bavail * bsize >= neededBytes
}
