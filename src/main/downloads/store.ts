import type { DatabaseSync, SQLOutputValue } from 'node:sqlite'
import type { DownloadState } from '../../shared/types.ts'
import { UserError } from '../errors.ts'

export interface DownloadRequest {
  url: string
  title: string
  catalogId: string | null
  fileName: string | null
  sha256: string | null
}

export interface DownloadRecord extends DownloadRequest {
  id: number
  userId: number
  folder: string
  validator: string | null
  totalBytes: number | null
  state: DownloadState
  error: string | null
  gameId: number | null
}

type Changes = Partial<Pick<DownloadRecord, 'fileName' | 'validator' | 'totalBytes' | 'state' | 'error' | 'gameId'>>

const text = (value: SQLOutputValue | undefined) => (typeof value === 'string' ? value : null)
const integer = (value: SQLOutputValue | undefined) => (typeof value === 'number' ? value : null)

function toRecord(row: Record<string, SQLOutputValue>): DownloadRecord {
  return {
    id: Number(row.id),
    userId: Number(row.user_id),
    url: String(row.url),
    title: String(row.title),
    catalogId: text(row.catalog_id),
    folder: String(row.folder),
    fileName: text(row.file_name),
    sha256: text(row.sha256),
    validator: text(row.validator),
    totalBytes: integer(row.total_bytes),
    state: row.state as DownloadState,
    error: text(row.error),
    gameId: integer(row.game_id),
  }
}

export class DownloadStore {
  constructor(private readonly db: DatabaseSync) {
    db.exec("UPDATE downloads SET state = 'paused' WHERE state IN ('downloading', 'processing')")
  }

  list(userId: number): DownloadRecord[] {
    return this.db.prepare('SELECT * FROM downloads WHERE user_id = ? ORDER BY id DESC').all(userId).map(toRecord)
  }

  get(userId: number, id: number): DownloadRecord {
    const row = this.db.prepare('SELECT * FROM downloads WHERE user_id = ? AND id = ?').get(userId, id)
    if (!row) throw new UserError('Esa descarga ya no existe.')
    return toRecord(row)
  }

  add(userId: number, folder: string, request: DownloadRequest): DownloadRecord {
    const { lastInsertRowid } = this.db
      .prepare(
        `INSERT INTO downloads (user_id, folder, url, title, catalog_id, file_name, sha256, state)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'paused')`,
      )
      .run(userId, folder, request.url, request.title, request.catalogId, request.fileName, request.sha256)
    return this.get(userId, Number(lastInsertRowid))
  }

  update(record: DownloadRecord, changes: Changes): void {
    Object.assign(record, changes)
    this.db
      .prepare(
        `UPDATE downloads SET file_name = ?, validator = ?, total_bytes = ?, state = ?, error = ?, game_id = ?
         WHERE id = ?`,
      )
      .run(
        record.fileName,
        record.validator,
        record.totalBytes,
        record.state,
        record.error,
        record.gameId,
        record.id,
      )
  }

  remove(id: number): void {
    this.db.prepare('DELETE FROM downloads WHERE id = ?').run(id)
  }

  folder(userId: number): string | null {
    return text(this.db.prepare('SELECT path FROM download_folders WHERE user_id = ?').get(userId)?.path)
  }

  setFolder(userId: number, path: string): void {
    this.db
      .prepare(
        `INSERT INTO download_folders (user_id, path) VALUES (?, ?)
         ON CONFLICT (user_id) DO UPDATE SET path = excluded.path`,
      )
      .run(userId, path)
  }
}
