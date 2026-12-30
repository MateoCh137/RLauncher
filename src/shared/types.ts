export type Platform = 'ps3' | 'ps4'
export type EngineId = 'rpcs3' | 'shadps4'
export type GameFormat = 'folder' | 'iso' | 'pkg' | 'zar' | 'zip' | 'executable'
export type DiscKeyState = 'not-needed' | 'found' | 'missing'
export type Preset = 'auto' | 'performance' | 'balanced' | 'quality'

export interface User {
  id: number
  name: string
}

export interface Game {
  id: number
  platform: Platform
  format: GameFormat
  titleId: string | null
  title: string
  version: string | null
  path: string
  discKey: DiscKeyState
  evidence: string[]
  accent: string | null
  hasCover: boolean
  hasBackdrop: boolean
  preset: Preset
  favorite: boolean
  playSeconds: number
  lastPlayedAt: number | null
  available: boolean
}

export interface GpuInfo {
  name: string
  discrete: boolean
  vramMb: number | null
}

export interface HardwareProfile {
  os: 'linux' | 'windows' | 'other'
  arch: string
  cpu: string
  threads: number
  ramMb: number
  avx2: boolean | null
  gpus: GpuInfo[]
  display: { width: number; height: number }
  gamemode: boolean
}

export interface EngineStatus {
  id: EngineId
  name: string
  platform: Platform
  installed: boolean
  version: string | null
  firmware: { ready: boolean; label: string }
  dataDir: string
}

export type BlockerAction =
  | 'install-engine'
  | 'install-firmware'
  | 'install-package'
  | 'unzip'
  | 'none'

export interface Blocker {
  message: string
  action: BlockerAction
}

export interface PlanStep {
  label: string
  detail: string
}

export interface LaunchPlan {
  engine: EngineId
  engineName: string
  technique: string
  blockers: Blocker[]
  warnings: string[]
  steps: PlanStep[]
}

export interface ScanSummary {
  found: number
  added: number
  unreadable: string[]
  notes: string[]
}

export type SessionState =
  | { phase: 'idle' }
  | { phase: 'running'; gameId: number; title: string; startedAt: number }
  | { phase: 'failed'; gameId: number; title: string; reason: string; log: string }

export interface InstallProgress {
  engine: EngineId
  stage: 'downloading' | 'verifying' | 'extracting' | 'unzipping' | 'done'
  receivedBytes: number
  totalBytes: number
}

export interface CatalogGame {
  id: string
  title: string
  author: string
  license: string
  platform: Platform
  description: string
  page: string
  size: number
}

export type DownloadState = 'downloading' | 'paused' | 'processing' | 'done' | 'failed'

export interface Download {
  id: number
  title: string
  catalogId: string | null
  state: DownloadState
  receivedBytes: number
  totalBytes: number | null
  error: string | null
  gameId: number | null
}

export interface Credentials {
  name: string
  password: string
  remember: boolean
}

export type Result<T> = { ok: true; data: T } | { ok: false; message: string }

export interface LauncherApi {
  accounts(): Promise<Result<User[]>>
  currentUser(): Promise<Result<User | null>>
  signUp(input: Credentials): Promise<Result<User>>
  logIn(input: Credentials): Promise<Result<User>>
  logOut(): Promise<Result<null>>

  games(): Promise<Result<Game[]>>
  folders(): Promise<Result<string[]>>
  addFolder(): Promise<Result<ScanSummary | null>>
  addFiles(): Promise<Result<ScanSummary | null>>
  removeFolder(path: string): Promise<Result<null>>
  rescan(): Promise<Result<ScanSummary>>
  addPaths(paths: string[]): Promise<Result<ScanSummary>>
  removeGame(id: number): Promise<Result<null>>
  setFavorite(id: number, favorite: boolean): Promise<Result<null>>
  setPreset(id: number, preset: Preset): Promise<Result<null>>

  plan(id: number): Promise<Result<LaunchPlan>>
  launch(id: number): Promise<Result<null>>
  stop(): Promise<Result<null>>
  session(): Promise<Result<SessionState>>

  catalog(): Promise<Result<CatalogGame[]>>
  downloads(): Promise<Result<Download[]>>
  downloadFolder(): Promise<Result<string>>
  chooseDownloadFolder(): Promise<Result<string>>
  downloadFromCatalog(id: string): Promise<Result<null>>
  downloadFromLink(url: string): Promise<Result<null>>
  pauseDownload(id: number): Promise<Result<null>>
  resumeDownload(id: number): Promise<Result<null>>
  discardDownload(id: number): Promise<Result<null>>

  hardware(): Promise<Result<HardwareProfile>>
  engines(): Promise<Result<EngineStatus[]>>
  installEngine(id: EngineId): Promise<Result<null>>
  installFirmware(id: EngineId): Promise<Result<boolean>>
  installPackage(id: number): Promise<Result<ScanSummary>>
  unzipGame(id: number): Promise<Result<null>>
  openEngineData(id: EngineId): Promise<Result<null>>

  pathForFile(file: File): string
  onSession(listener: (state: SessionState) => void): () => void
  onDownloads(listener: (downloads: Download[]) => void): () => void
  onInstallProgress(listener: (progress: InstallProgress) => void): () => void
}
