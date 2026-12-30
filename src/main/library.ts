import { existsSync } from 'node:fs'
import { basename, sep } from 'node:path'
import type { DatabaseSync, SQLOutputValue } from 'node:sqlite'
import type { DiscKeyState, Game, GameFormat, Platform, Preset, ScanSummary } from '../shared/types.ts'
import type { ArtStore } from './art.ts'
import type { Detection } from './detect/detect.ts'
import { scanPaths } from './detect/scan.ts'
import { UserError } from './errors.ts'

const titleOrder = new Intl.Collator('es', { sensitivity: 'base', numeric: true })

type Row = Record<string, SQLOutputValue>

function optionalText(value: SQLOutputValue | undefined): string | null {
  return typeof value === 'string' ? value : null
}

function toGame(row: Row): Game {
  const path = String(row.path)
  return {
    id: Number(row.id),
    platform: row.platform as Platform,
    format: row.format as GameFormat,
    titleId: optionalText(row.title_id),
    title: String(row.title),
    version: optionalText(row.version),
    path,
    discKey: row.disc_key as DiscKeyState,
    evidence: JSON.parse(String(row.evidence)),
    accent: optionalText(row.accent),
    hasCover: row.cover !== null,
    hasBackdrop: row.backdrop !== null,
    preset: row.preset as Preset,
    favorite: row.favorite === 1,
    playSeconds: Number(row.play_seconds),
    lastPlayedAt: row.last_played_at === null ? null : Number(row.last_played_at),
    available: existsSync(path),
  }
}

function hasUnzippedCopy(row: Row, rows: Row[]): boolean {
  if (row.format !== 'zip') return false
  const stem = String(row.path).slice(0, -'.zip'.length)
  return rows.some(({ path, format }) => format !== 'zip' && String(path).startsWith(stem))
}

export class Library {
  constructor(
    private readonly db: DatabaseSync,
    private readonly art: ArtStore,
  ) {}

  games(userId: number): Game[] {
    const rows = this.db.prepare('SELECT * FROM games WHERE user_id = ?').all(userId)
    const folders = new Set(rows.filter((row) => row.format === 'folder').map((row) => basename(String(row.path))))
    return rows
      .filter((row) => !(row.installed === 1 && (folders.has(String(row.title_id)) || hasUnzippedCopy(row, rows))))
      .map(toGame)
      .sort((a, b) => titleOrder.compare(a.title, b.title))
  }

  game(userId: number, id: number): Game {
    const row = this.db.prepare('SELECT * FROM games WHERE user_id = ? AND id = ?').get(userId, id)
    if (!row) throw new UserError('Ese juego ya no está en tu biblioteca.')
    return toGame(row)
  }

  findInside(userId: number, root: string): Game | null {
    return this.games(userId).find(({ path }) => path === root || path.startsWith(root + sep)) ?? null
  }

  markInstalled(userId: number, id: number): void {
    this.db.prepare('UPDATE games SET installed = 1 WHERE user_id = ? AND id = ?').run(userId, id)
  }

  artName(userId: number, id: number, kind: 'cover' | 'backdrop'): string | null {
    const row = this.db.prepare('SELECT cover, backdrop FROM games WHERE user_id = ? AND id = ?').get(userId, id)
    return optionalText(row?.[kind])
  }

  folders(userId: number): string[] {
    const rows = this.db.prepare('SELECT path FROM folders WHERE user_id = ? ORDER BY path').all(userId)
    return rows.map((row) => String(row.path))
  }

  addFolder(userId: number, path: string): void {
    this.db.prepare('INSERT INTO folders (user_id, path) VALUES (?, ?) ON CONFLICT DO NOTHING').run(userId, path)
  }

  removeFolder(userId: number, path: string): void {
    this.db.prepare('DELETE FROM folders WHERE user_id = ? AND path = ?').run(userId, path)
  }

  async scan(userId: number, paths: string[]): Promise<ScanSummary> {
    const { detections, unreadable, notes } = await scanPaths(paths)
    const known = new Set(this.games(userId).map((game) => game.path))
    for (const detection of detections) await this.save(userId, detection)
    return {
      found: detections.length,
      added: detections.filter((detection) => !known.has(detection.path)).length,
      unreadable,
      notes,
    }
  }

  removeGame(userId: number, id: number): void {
    this.db.prepare('DELETE FROM games WHERE user_id = ? AND id = ?').run(userId, id)
  }

  setFavorite(userId: number, id: number, favorite: boolean): void {
    this.db.prepare('UPDATE games SET favorite = ? WHERE user_id = ? AND id = ?').run(Number(favorite), userId, id)
  }

  setPreset(userId: number, id: number, preset: Preset): void {
    this.db.prepare('UPDATE games SET preset = ? WHERE user_id = ? AND id = ?').run(preset, userId, id)
  }

  recordPlay(id: number, startedAt: number, seconds: number): void {
    this.db
      .prepare('UPDATE games SET play_seconds = play_seconds + ?, last_played_at = ? WHERE id = ?')
      .run(seconds, startedAt, id)
  }

  private async save(userId: number, detection: Detection): Promise<void> {
    const cover = await this.art.store(detection.icon)
    const backdrop = await this.art.store(detection.backdrop)
    this.db
      .prepare(
        `INSERT INTO games
           (user_id, path, platform, format, title_id, title, version, disc_key, evidence, accent, cover, backdrop)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, path) DO UPDATE SET
           platform = excluded.platform, format = excluded.format, title_id = excluded.title_id,
           title = excluded.title, version = excluded.version, disc_key = excluded.disc_key,
           evidence = excluded.evidence, accent = excluded.accent,
           cover = excluded.cover, backdrop = excluded.backdrop`,
      )
      .run(
        userId,
        detection.path,
        detection.platform,
        detection.format,
        detection.titleId,
        detection.title,
        detection.version,
        detection.discKey,
        JSON.stringify(detection.evidence),
        cover?.accent ?? null,
        cover?.name ?? null,
        backdrop?.name ?? null,
      )
  }
}
