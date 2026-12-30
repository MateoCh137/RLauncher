import { useEffect, useState } from 'react'
import type { SessionState } from '../../../shared/types.ts'
import { launcher, messageOf, unwrap } from '../api.ts'
import { clock } from '../format.ts'

type Running = Extract<SessionState, { phase: 'running' }>

export function NowPlaying({ session }: { session: Running }) {
  const [now, setNow] = useState(Date.now)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  const stop = () => unwrap(launcher.stop()).catch((failure: unknown) => setError(messageOf(failure)))

  return (
    <section className="playing" aria-label="Jugando ahora">
      <img
        className="playing-art"
        src={`art://backdrop/${session.gameId}`}
        alt=""
        onError={(event) => {
          event.currentTarget.hidden = true
        }}
      />
      <div className="playing-text">
        <h1>{session.title}</h1>
        <p className="playing-clock">{clock(now - session.startedAt)}</p>
        <p>Guarda la partida antes de cerrarlo desde aquí.</p>
        <button type="button" className="button" onClick={stop}>
          Cerrar juego
        </button>
        {error && <p role="alert">{error}</p>}
      </div>
    </section>
  )
}
