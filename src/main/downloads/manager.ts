import { statSync } from 'node:fs'
import { mkdir, rename, rm } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { Download } from '../../shared/types.ts'
import { UserError } from '../errors.ts'
import { availablePath } from '../files.ts'
import type { Library } from '../library.ts'
import { extractZip } from '../zip.ts'
import { responseFileName } from './link.ts'
import { type DownloadRecord, type DownloadRequest, DownloadStore } from './store.ts'
import { sha256Of, sizeOf, transfer } from './transfer.ts'

const NOTIFY_INTERVAL_MS = 250

interface Job {
  controller: AbortController
  receivedBytes: number
  finished: Promise<void>
}

const partPath = ({ folder, id }: DownloadRecord) => join(folder, `.rlauncher-${id}.part`)
const stagingPath = ({ folder, id }: DownloadRecord) => join(folder, `.rlauncher-${id}`)

export class DownloadManager {
  private readonly store: DownloadStore
  private readonly jobs = new Map<number, Job>()
  private notifiedAt = 0

  constructor(
    db: DatabaseSync,
    private readonly library: Library,
    private readonly defaultFolder: string,
    private readonly notify: () => void,
  ) {
    this.store = new DownloadStore(db)
  }

  folder(userId: number): string {
    return this.store.folder(userId) ?? this.defaultFolder
  }

  setFolder(userId: number, path: string): void {
    this.store.setFolder(userId, path)
  }

  list(userId: number): Download[] {
    return this.store.list(userId).map((record) => ({
      id: record.id,
      title: record.title,
      catalogId: record.catalogId,
      state: record.state,
      receivedBytes: this.receivedBytes(record),
      totalBytes: record.totalBytes,
      error: record.error,
      gameId: record.gameId,
    }))
  }

  async start(userId: number, request: DownloadRequest): Promise<void> {
    if (this.store.list(userId).some(({ url, state }) => url === request.url && state !== 'done')) {
      throw new UserError('Esa descarga ya está en la lista.')
    }
    const folder = this.folder(userId)
    await mkdir(folder, { recursive: true })
    this.run(this.store.add(userId, folder, request))
  }

  pause(userId: number, id: number): void {
    const record = this.store.get(userId, id)
    if (record.state === 'downloading') this.jobs.get(id)?.controller.abort()
  }

  resume(userId: number, id: number): void {
    const record = this.store.get(userId, id)
    if (!this.jobs.has(id) && record.state !== 'done') this.run(record)
  }

  async discard(userId: number, id: number): Promise<void> {
    const record = this.store.get(userId, id)
    const job = this.jobs.get(id)
    job?.controller.abort()
    await job?.finished
    await rm(partPath(record), { force: true })
    await rm(stagingPath(record), { recursive: true, force: true })
    this.store.remove(id)
    this.notify()
  }

  async settled(): Promise<void> {
    await Promise.all(Array.from(this.jobs.values(), ({ finished }) => finished))
  }

  private receivedBytes(record: DownloadRecord): number {
    const job = this.jobs.get(record.id)
    if (job) return job.receivedBytes
    if (record.state === 'done') return record.totalBytes ?? 0
    return statSync(partPath(record), { throwIfNoEntry: false })?.size ?? 0
  }

  private run(record: DownloadRecord): void {
    const job: Job = { controller: new AbortController(), receivedBytes: 0, finished: Promise.resolve() }
    this.jobs.set(record.id, job)
    this.update(record, { state: 'downloading', error: null })
    job.finished = this.perform(record, job)
      .catch((error: unknown) => this.settle(record, job, error))
      .finally(() => {
        this.jobs.delete(record.id)
        this.notify()
      })
  }

  private settle(record: DownloadRecord, job: Job, error: unknown): void {
    if (job.controller.signal.aborted) return this.update(record, { state: 'paused' })
    if (!(error instanceof UserError)) console.error(error)
    this.update(record, { state: 'failed', error: error instanceof Error ? error.message : String(error) })
  }

  private async perform(record: DownloadRecord, job: Job): Promise<void> {
    const { signal } = job.controller
    const part = partPath(record)
    job.receivedBytes = await sizeOf(part)
    const complete = record.totalBytes !== null && record.totalBytes > 0 && job.receivedBytes === record.totalBytes
    if (!complete) await this.fetchPart(record, job)

    this.update(record, { state: 'processing' })
    if (record.sha256 && (await sha256Of(part)) !== record.sha256) {
      await rm(part)
      throw new UserError('El archivo no coincide con la firma del catálogo, así que se ha borrado. Vuelve a intentarlo.')
    }
    const result = await this.place(record, part, signal)
    const { found } = await this.library.scan(record.userId, [result])
    if (found === 0) throw new UserError(`Descargado en ${result}, pero no es un juego de PS3 ni de PS4 que se pueda abrir.`)
    const gameId = this.library.findInside(record.userId, result)?.id ?? null
    this.update(record, { state: 'done', gameId })
  }

  private fetchPart(record: DownloadRecord, job: Job): Promise<void> {
    return transfer({
      url: record.url,
      partPath: partPath(record),
      validator: record.validator,
      signal: job.controller.signal,
      onStart: ({ response, validator, totalBytes }) => {
        const fileName = record.fileName ?? responseFileName(response, record.url)
        this.update(record, { fileName, validator, totalBytes })
      },
      onProgress: (receivedBytes) => {
        job.receivedBytes = receivedBytes
        this.notifySoon()
      },
    })
  }

  private async place(record: DownloadRecord, part: string, signal: AbortSignal): Promise<string> {
    const name = record.fileName ?? `${record.title}.iso`
    if (extname(name) !== '.zip') {
      const target = availablePath(record.folder, name)
      await rename(part, target)
      return target
    }
    const staging = stagingPath(record)
    await rm(staging, { recursive: true, force: true })
    await mkdir(staging)
    try {
      await extractZip(part, staging, { signal })
    } catch (error) {
      await rm(staging, { recursive: true, force: true })
      if (error instanceof UserError) await rm(part)
      throw error
    }
    const target = availablePath(record.folder, basename(name, '.zip'))
    await rename(staging, target)
    await rm(part)
    return target
  }

  private update(record: DownloadRecord, changes: Parameters<DownloadStore['update']>[1]): void {
    this.store.update(record, changes)
    this.notify()
  }

  private notifySoon(): void {
    if (Date.now() - this.notifiedAt < NOTIFY_INTERVAL_MS) return
    this.notifiedAt = Date.now()
    this.notify()
  }
}
