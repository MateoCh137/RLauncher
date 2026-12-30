import { launcher, unwrap } from '../api.ts'
import type { Launcher } from '../useLauncher.ts'

export function Folders({ state }: { state: Launcher }) {
  const { folders, busy, perform, scanWith } = state
  return (
    <div className="page">
      <h1>Carpetas</h1>
      <p className="lead">RLauncher busca juegos aquí dentro. Quitar una carpeta no borra archivos ni juegos de la estantería.</p>
      {folders.length > 0 && (
        <ul className="folders">
          {folders.map((folder) => (
            <li key={folder}>
              <span>{folder}</span>
              <button
                type="button"
                className="quiet"
                disabled={busy}
                onClick={() => void perform(() => unwrap(launcher.removeFolder(folder)))}
              >
                Quitar
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="actions">
        <button
          type="button"
          className="button button-primary"
          disabled={busy}
          onClick={() => void scanWith(() => unwrap(launcher.addFolder()))}
        >
          Añadir carpeta
        </button>
        <button
          type="button"
          className="button"
          disabled={busy || folders.length === 0}
          onClick={() => void scanWith(() => unwrap(launcher.rescan()))}
        >
          Volver a buscar
        </button>
      </div>
    </div>
  )
}
