import { type CSSProperties, useDeferredValue, useRef, useState } from 'react'
import type { Game } from '../../../shared/types.ts'
import { launcher, unwrap } from '../api.ts'
import { GameDetail } from '../components/GameDetail.tsx'
import { Segmented } from '../components/Segmented.tsx'
import { Shelf } from '../components/Shelf.tsx'
import { type PadAction, useGamepad } from '../useGamepad.ts'
import type { Launcher } from '../useLauncher.ts'

const FILTERS = { all: 'Todos', ps3: 'PS3', ps4: 'PS4', favorite: 'Favoritos' } as const
type Filter = keyof typeof FILTERS

function normalize(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

function matches(game: Game, filter: Filter, query: string): boolean {
  const inFilter = filter === 'all' || (filter === 'favorite' ? game.favorite : game.platform === filter)
  return inFilter && normalize(`${game.title} ${game.titleId ?? ''}`).includes(normalize(query.trim()))
}

interface EmptyProps {
  busy: boolean
  onAdd(): void
  onAddFiles(): void
  onDownload(): void
}

function EmptyShelf({ busy, onAdd, onAddFiles, onDownload }: EmptyProps) {
  return (
    <div className="shelf shelf-empty">
      <div className="empty-text">
        <h1>Tu estantería está vacía</h1>
        <p>
          Elige la carpeta donde guardas tus juegos, o arrastra uno a la ventana. RLauncher mira dentro de cada archivo
          para saber si es de PS3 o de PS4.
        </p>
        <div className="actions">
          <button type="button" className="button button-primary" disabled={busy} onClick={onAdd}>
            {busy ? 'Buscando juegos…' : 'Elegir carpeta'}
          </button>
          <button type="button" className="button" disabled={busy} onClick={onAddFiles}>
            Elegir archivo
          </button>
          <button type="button" className="button" onClick={onDownload}>
            Descargar un juego
          </button>
        </div>
      </div>
      <div className="board" />
    </div>
  )
}

interface Props {
  state: Launcher
  initialGame: number | null
  onOpenDownloads(): void
}

export function Library({ state, initialGame, onOpenDownloads }: Props) {
  const { games, folders, busy, scanWith, session } = state
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState(initialGame)
  const deferredQuery = useDeferredValue(query)
  const playSelected = useRef<() => void>(() => undefined)

  const visible = (games ?? []).filter((game) => matches(game, filter, deferredQuery))
  const selected = visible.find((game) => game.id === selectedId) ?? visible[0] ?? null
  const addFolder = () => void scanWith(() => unwrap(launcher.addFolder()))
  const addFiles = () => void scanWith(() => unwrap(launcher.addFiles()))
  const confirm = () => playSelected.current()

  const onPad = (action: PadAction) => {
    if (action === 'confirm') return confirm()
    const index = visible.findIndex((game) => game.id === selected?.id)
    const next = visible[index + (action === 'right' ? 1 : -1)]
    if (next) setSelectedId(next.id)
  }
  useGamepad(session.phase !== 'running', onPad)

  if (!games) return null
  if (games.length === 0) return <EmptyShelf busy={busy} onAdd={addFolder} onAddFiles={addFiles} onDownload={onOpenDownloads} />

  return (
    <div className="library" style={selected?.accent ? ({ '--accent': selected.accent } as CSSProperties) : {}}>
      <div className="toolbar">
        <Segmented<Filter> label="Mostrar" value={filter} options={FILTERS} onChange={setFilter} />
        <input
          type="search"
          className="field search"
          placeholder="Buscar por título o código"
          aria-label="Buscar juegos"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <button
          type="button"
          className="quiet"
          disabled={busy || folders.length === 0}
          onClick={() => void scanWith(() => unwrap(launcher.rescan()))}
        >
          {busy ? 'Trabajando…' : 'Volver a buscar'}
        </button>
        <button type="button" className="button" disabled={busy} onClick={addFiles}>
          Añadir archivo
        </button>
        <button type="button" className="button" disabled={busy} onClick={addFolder}>
          Añadir carpeta
        </button>
      </div>
      <Shelf games={visible} selectedId={selected?.id ?? null} onSelect={setSelectedId} onConfirm={confirm} />
      {selected ? (
        <GameDetail
          key={selected.id}
          game={selected}
          state={state}
          registerPlay={(play) => {
            playSelected.current = play
          }}
        />
      ) : (
        <p className="no-match">Ningún juego coincide. Cambia el filtro o la búsqueda.</p>
      )}
    </div>
  )
}
