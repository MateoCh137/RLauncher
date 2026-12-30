import type { Game, Platform, ScanSummary } from '../../shared/types.ts'

export const PLATFORM_NAMES: Record<Platform, string> = { ps3: 'PS3', ps4: 'PS4' }

export const FORMAT_NAMES: Record<Game['format'], string> = {
  folder: 'Carpeta',
  iso: 'Imagen ISO',
  pkg: 'Paquete PKG',
  zar: 'Archivo ZAR',
  zip: 'Archivo ZIP',
  executable: 'Ejecutable',
}

const relative = new Intl.RelativeTimeFormat('es', { numeric: 'auto' })
const DAY_MS = 86_400_000

export function playTime(seconds: number): string {
  if (seconds < 60) return 'menos de un minuto de juego'
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  return hours > 0 ? `${hours} h ${minutes} min de juego` : `${minutes} min de juego`
}

export function lastPlayed(timestamp: number): string {
  const days = Math.round((new Date(timestamp).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / DAY_MS)
  return relative.format(days, 'day')
}

export function clock(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000))
  const parts = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
  return parts.map((part) => String(part).padStart(2, '0')).join(':')
}

export function scanMessage({ found, added, unreadable, notes }: ScanSummary): string {
  const problems = unreadable.length > 0 ? [...notes, `No se pudo leer: ${unreadable.join(', ')}.`] : notes
  const skipped = problems.map((problem) => ` ${problem}`).join('')
  if (found === 0 && notes.length > 0) return problems.join(' ')
  if (found === 0) return `No hay juegos de PS3 ni de PS4 ahí.${skipped}`
  if (added === 0) return `Todo al día: ${found} ${found === 1 ? 'juego' : 'juegos'}.${skipped}`
  return `${added} ${added === 1 ? 'juego nuevo' : 'juegos nuevos'} en tu estantería.${skipped}`
}
