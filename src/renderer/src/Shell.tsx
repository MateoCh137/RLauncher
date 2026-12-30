import { type DragEvent, useState } from 'react'
import type { User } from '../../shared/types.ts'
import { launcher, messageOf, unwrap } from './api.ts'
import { NowPlaying } from './components/NowPlaying.tsx'
import { useLauncher } from './useLauncher.ts'
import { useLight } from './useLight.ts'
import { Downloads } from './views/Downloads.tsx'
import { Engines } from './views/Engines.tsx'
import { Folders } from './views/Folders.tsx'
import { Library } from './views/Library.tsx'

const VIEWS = { library: 'Biblioteca', downloads: 'Descargar', engines: 'Motores', folders: 'Carpetas' } as const
type View = keyof typeof VIEWS

function droppedPaths(event: DragEvent): string[] {
  return Array.from(event.dataTransfer.files, (file) => launcher.pathForFile(file)).filter(Boolean)
}

export function Shell({ user, onLogOut }: { user: User; onLogOut: () => void }) {
  const state = useLauncher()
  const [view, setView] = useState<View>('library')
  const [focusedGame, setFocusedGame] = useState<number | null>(null)
  const [light, toggleLight] = useLight()
  const [dragging, setDragging] = useState(false)
  const [logOutError, setLogOutError] = useState<string | null>(null)
  const playing = state.session.phase === 'running' ? state.session : null
  const notice = logOutError ? ({ tone: 'error', text: logOutError } as const) : state.notice

  const logOut = () => unwrap(launcher.logOut()).then(onLogOut, (error: unknown) => setLogOutError(messageOf(error)))

  const drop = (event: DragEvent) => {
    event.preventDefault()
    setDragging(false)
    const paths = droppedPaths(event)
    if (paths.length === 0) return
    setView('library')
    void state.scanWith(() => unwrap(launcher.addPaths(paths)))
  }

  return (
    <div
      className="shell"
      onDragOver={(event) => {
        event.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(event) => {
        if (event.currentTarget === event.target || !event.relatedTarget) setDragging(false)
      }}
      onDrop={drop}
    >
      <header className="topbar" inert={playing !== null}>
        <strong className="wordmark">RLauncher</strong>
        <nav aria-label="Secciones">
          {(Object.keys(VIEWS) as View[]).map((key) => (
            <button
              key={key}
              type="button"
              className="tab"
              aria-current={view === key ? 'page' : undefined}
              onClick={() => setView(key)}
            >
              {VIEWS[key]}
            </button>
          ))}
        </nav>
        <div className="account">
          <button type="button" className="quiet" onClick={toggleLight}>
            {light ? 'Apagar la luz' : 'Encender la luz'}
          </button>
          <span className="account-name">{user.name}</span>
          <button type="button" className="quiet" onClick={logOut}>
            Salir
          </button>
        </div>
      </header>

      <main className="stage" inert={playing !== null}>
        {view === 'library' && (
          <Library state={state} initialGame={focusedGame} onOpenDownloads={() => setView('downloads')} />
        )}
        {view === 'downloads' && (
          <Downloads
            state={state}
            onShowGame={(id) => {
              setFocusedGame(id)
              setView('library')
            }}
          />
        )}
        {view === 'engines' && <Engines state={state} />}
        {view === 'folders' && <Folders state={state} />}
      </main>

      <output className="notice-area">
        {notice && (
          <p className={`notice notice-${notice.tone}`}>
            <span>{notice.text}</span>
            <button
              type="button"
              className="quiet"
              onClick={() => {
                setLogOutError(null)
                state.dismissNotice()
              }}
            >
              Cerrar
            </button>
          </p>
        )}
      </output>
      {dragging && <div className="dropzone">Suelta para añadirlo a tu estantería</div>}
      {playing && <NowPlaying session={playing} />}
    </div>
  )
}
