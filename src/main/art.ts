import { createHash } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export type AccentReader = (png: Buffer) => string | null

export interface StoredArt {
  name: string
  accent: string | null
}

export class ArtStore {
  constructor(
    private readonly directory: string,
    private readonly readAccent: AccentReader,
  ) {
    mkdirSync(directory, { recursive: true })
  }

  async store(png: Buffer | null): Promise<StoredArt | null> {
    if (!png) return null
    const name = `${createHash('sha256').update(png).digest('hex')}.png`
    const target = this.pathOf(name)
    if (!existsSync(target)) await writeFile(target, png)
    return { name, accent: this.readAccent(png) }
  }

  pathOf(name: string): string {
    return join(this.directory, name)
  }
}

const HUE_BUCKETS = 24
const BYTES_PER_PIXEL = 4
const MIN_COLORFUL_SHARE = 0.04

function toHsl(red: number, green: number, blue: number): [number, number, number] {
  const max = Math.max(red, green, blue) / 255
  const min = Math.min(red, green, blue) / 255
  const lightness = (max + min) / 2
  const delta = max - min
  if (delta === 0) return [0, 0, lightness]
  const saturation = delta / (1 - Math.abs(2 * lightness - 1))
  const [r, g, b] = [red / 255, green / 255, blue / 255]
  const sector = max === r ? ((g - b) / delta + 6) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4
  return [sector * 60, saturation, lightness]
}

export function dominantColor(bgra: Buffer): string | null {
  const weights = new Float64Array(HUE_BUCKETS)
  const saturations = new Float64Array(HUE_BUCKETS)
  for (let at = 0; at + 3 < bgra.length; at += BYTES_PER_PIXEL) {
    const [hue, saturation, lightness] = toHsl(bgra[at + 2] ?? 0, bgra[at + 1] ?? 0, bgra[at] ?? 0)
    if (saturation < 0.2 || lightness < 0.12 || lightness > 0.9) continue
    const bucket = Math.floor((hue / 360) * HUE_BUCKETS) % HUE_BUCKETS
    weights[bucket] = (weights[bucket] ?? 0) + saturation
    saturations[bucket] = Math.max(saturations[bucket] ?? 0, saturation)
  }
  const best = weights.indexOf(Math.max(...weights))
  if ((weights[best] ?? 0) < (bgra.length / BYTES_PER_PIXEL) * MIN_COLORFUL_SHARE) return null
  const hue = Math.round(((best + 0.5) / HUE_BUCKETS) * 360)
  const saturation = Math.round(Math.min(0.62, saturations[best] ?? 0) * 100)
  return `hsl(${hue} ${saturation}% 36%)`
}
