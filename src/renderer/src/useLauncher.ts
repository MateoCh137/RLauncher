import { useCallback, useEffect, useState } from 'react'
import type { Download, EngineStatus, Game, InstallProgress, ScanSummary, SessionState } from '../../shared/types.ts'
import { launcher, messageOf, unwrap } from './api.ts'
import { scanMessage } from './format.ts'

const NOTICE_MS = 6000

export interface Notice {
  tone: 'info' | 'error'
  text: string
}

function useNotice() {
  const [notice, setNotice] = useState<Notice | null>(null)
  useEffect(() => {
    if (notice?.tone !== 'info') return
    const timer = setTimeout(() => setNotice(null), NOTICE_MS)
    return () => clearTimeout(timer)
  }, [notice])
  return [notice, setNotice] as const
}

function useDownloads(refresh: () => Promise<void>) {
  const [downloads, setDownloads] = useState<Download[]>([])
  const finished = downloads.filter(({ state }) => state === 'done').length
  useEffect(() => launcher.onDownloads(setDownloads), [])
  useEffect(() => {
    if (finished > 0) void refresh()
  }, [finished, refresh])
  return [downloads, setDownloads] as const
}

export function useLauncher() {
  const [games, setGames] = useState<Game[] | null>(null)
  const [folders, setFolders] = useState<string[]>([])
  const [engines, setEngines] = useState<EngineStatus[]>([])
  const [session, setSession] = useState<SessionState>({ phase: 'idle' })
  const [progress, setProgress] = useState<InstallProgress | null>(null)
  const [notice, setNotice] = useNotice()
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async () => {
    const [nextGames, nextFolders, nextEngines] = await Promise.all([
      unwrap(launcher.games()),
      unwrap(launcher.folders()),
      unwrap(launcher.engines()),
    ])
    setGames(nextGames)
    setFolders(nextFolders)
    setEngines(nextEngines)
  }, [])

  const [downloads, setDownloads] = useDownloads(refresh)

  const perform = useCallback(
    async (action: () => Promise<string | null>): Promise<boolean> => {
      setBusy(true)
      setNotice(null)
      try {
        const text = await action()
        await refresh()
        if (text) setNotice({ tone: 'info', text })
        return true
      } catch (error) {
        setNotice({ tone: 'error', text: messageOf(error) })
        return false
      } finally {
        setBusy(false)
        setProgress(null)
      }
    },
    [refresh, setNotice],
  )

  const scanWith = useCallback(
    (scan: () => Promise<ScanSummary | null>) =>
      perform(async () => {
        const summary = await scan()
        return summary && scanMessage(summary)
      }),
    [perform],
  )

  useEffect(() => {
    Promise.all([unwrap(launcher.session()), unwrap(launcher.downloads()), refresh()]).then(
      ([current, list]) => {
        setSession(current)
        setDownloads(list)
      },
      (error: unknown) => setNotice({ tone: 'error', text: messageOf(error) }),
    )
    const stopSession = launcher.onSession((state) => {
      setSession(state)
      if (state.phase !== 'running') void refresh()
    })
    const stopProgress = launcher.onInstallProgress(setProgress)
    return () => {
      stopSession()
      stopProgress()
    }
  }, [refresh, setDownloads, setNotice])

  return {
    games,
    folders,
    engines,
    downloads,
    session,
    progress,
    notice,
    busy,
    perform,
    scanWith,
    dismissNotice: () => setNotice(null),
    dismissFailure: () => setSession({ phase: 'idle' }),
  }
}

export type Launcher = ReturnType<typeof useLauncher>
