import { type FormEvent, useEffect, useState } from 'react'
import type { CatalogGame, Download } from '../../../shared/types.ts'
import { launcher, messageOf, unwrap } from '../api.ts'
import { PLATFORM_NAMES } from '../format.ts'
import type { Launcher } from '../useLauncher.ts'

const BYTES_PER_MB = 1_000_000
const megabytes = new Intl.NumberFormat('es', { maximumFractionDigits: 1 })
const gigabytes = new Intl.NumberFormat('es', { maximumFractionDigits: 2 })

function fileSize(bytes: number): string {
  const inMegabytes = bytes / BYTES_PER_MB
  return inMegabytes >= 1000 ? `${gigabytes.format(inMegabytes / 1000)} GB` : `${megabytes.format(inMegabytes)} MB`
}

function progressText({ state, receivedBytes, totalBytes, error }: Download): string {
  if (state === 'failed') return error ?? 'La descarga falló.'
  if (state === 'processing') return 'Comprobando y preparando el juego'
  if (state === 'done') return 'En tu estantería'
  const amount = totalBytes ? `${fileSize(receivedBytes)} de ${fileSize(totalBytes)}` : fileSize(receivedBytes)
  return state === 'paused' ? `En pausa, ${amount}` : amount
}

interface RowProps {
  download: Download
  state: Launcher
  onShowGame(id: number): void
}

function DownloadRow({ download, state, onShowGame }: RowProps) {
  const { id, title, gameId, receivedBytes, totalBytes } = download
  const act = (action: () => Promise<null>) => void state.perform(action)
  const isMoving = download.state === 'downloading' || download.state === 'processing'
  return (
    <li className="download">
      <div className="download-text">
        <strong>{title}</strong>
        <span className={download.state === 'failed' ? 'form-error' : 'hint'}>{progressText(download)}</span>
      </div>
      <div className="actions">
        {download.state === 'downloading' && (
          <button type="button" className="button" onClick={() => act(() => unwrap(launcher.pauseDownload(id)))}>
            Pausar
          </button>
        )}
        {(download.state === 'paused' || download.state === 'failed') && (
          <button type="button" className="button" onClick={() => act(() => unwrap(launcher.resumeDownload(id)))}>
            {download.state === 'paused' ? 'Reanudar' : 'Reintentar'}
          </button>
        )}
        {gameId !== null && (
          <button type="button" className="button" onClick={() => onShowGame(gameId)}>
            Ver en la estantería
          </button>
        )}
        <button type="button" className="quiet" onClick={() => act(() => unwrap(launcher.discardDownload(id)))}>
          {download.state === 'done' ? 'Quitar de la lista' : 'Cancelar'}
        </button>
      </div>
      {isMoving && (
        <progress
          max={totalBytes ?? undefined}
          value={totalBytes ? receivedBytes : undefined}
          aria-label={`Descarga de ${title}`}
        />
      )}
    </li>
  )
}

function CatalogRow({ game, state }: { game: CatalogGame; state: Launcher }) {
  const listed = state.downloads.some(({ catalogId }) => catalogId === game.id)
  return (
    <li className="free-game">
      <span className={`mini-case mini-case-${game.platform}`}>{PLATFORM_NAMES[game.platform]}</span>
      <div className="free-game-text">
        <h3>{game.title}</h3>
        <p>{game.description}</p>
        <p className="hint">
          De {game.author}, licencia {game.license}.{' '}
          <a href={game.page} target="_blank" rel="noreferrer">
            Página del juego
          </a>
        </p>
      </div>
      <button
        type="button"
        className="button"
        disabled={listed}
        onClick={() => void state.perform(() => unwrap(launcher.downloadFromCatalog(game.id)))}
      >
        {listed ? 'En tus descargas' : `Descargar, ${fileSize(game.size)}`}
      </button>
    </li>
  )
}

function LinkForm({ state, folder, onFolder }: { state: Launcher; folder: string; onFolder(path: string): void }) {
  const [link, setLink] = useState('')
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (await state.perform(() => unwrap(launcher.downloadFromLink(link)))) setLink('')
  }
  const changeFolder = () =>
    state.perform(async () => {
      onFolder(await unwrap(launcher.chooseDownloadFolder()))
      return null
    })
  return (
    <form onSubmit={submit}>
      <div className="link-form">
        <input
          type="url"
          className="field"
          required
          placeholder="https://mi-servidor/juego.iso"
          aria-label="Enlace del juego"
          aria-describedby="link-hint"
          value={link}
          onChange={(event) => setLink(event.target.value)}
        />
        <button type="submit" className="button button-primary">
          Descargar
        </button>
      </div>
      <p id="link-hint" className="hint">
        Enlace directo a un ISO, PKG, ZAR o ZIP. Úsalo con copias de tus propios juegos o con juegos de distribución
        libre.
      </p>
      <p className="hint">
        Se guarda en {folder}.{' '}
        <button type="button" className="link" onClick={changeFolder}>
          Cambiar carpeta
        </button>
      </p>
    </form>
  )
}

export function Downloads({ state, onShowGame }: { state: Launcher; onShowGame(id: number): void }) {
  const [catalog, setCatalog] = useState<CatalogGame[]>([])
  const [folder, setFolder] = useState('')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([unwrap(launcher.catalog()), unwrap(launcher.downloadFolder())]).then(
      ([games, path]) => {
        setCatalog(games)
        setFolder(path)
      },
      (failure: unknown) => setError(messageOf(failure)),
    )
  }, [])

  return (
    <div className="page">
      <h1>Descargar</h1>
      <p className="lead">Cada juego va directo a tu estantería al terminar. Puedes seguir usando RLauncher mientras.</p>
      {error && <p role="alert">{error}</p>}
      {state.downloads.length > 0 && (
        <section className="page-section">
          <h2>Tus descargas</h2>
          <ul className="plain-list">
            {state.downloads.map((download) => (
              <DownloadRow key={download.id} download={download} state={state} onShowGame={onShowGame} />
            ))}
          </ul>
        </section>
      )}
      <section className="page-section">
        <h2>Desde un enlace</h2>
        <LinkForm state={state} folder={folder} onFolder={setFolder} />
      </section>
      <section className="page-section">
        <h2>Juegos libres</h2>
        <p className="hint">
          Sus autores los publican gratis. De momento son todos de PS3: los de PS4 solo salen en PKG, que shadPS4 no abre.
        </p>
        <ul className="plain-list">
          {catalog.map((game) => (
            <CatalogRow key={game.id} game={game} state={state} />
          ))}
        </ul>
      </section>
    </div>
  )
}
