import { useEffect, useState } from 'react'
import type { Blocker, Game, LaunchPlan, Preset } from '../../../shared/types.ts'
import { launcher, messageOf, unwrap } from '../api.ts'
import { FORMAT_NAMES, lastPlayed, PLATFORM_NAMES, playTime } from '../format.ts'
import type { Launcher } from '../useLauncher.ts'
import { ProgressBar } from './ProgressBar.tsx'
import { Segmented } from './Segmented.tsx'

const PRESETS: Record<Preset, string> = {
  auto: 'Automático',
  performance: 'Rendimiento',
  balanced: 'Equilibrado',
  quality: 'Calidad',
}
const FIRMWARE_PAGE = 'https://www.playstation.com/es-es/support/hardware/ps3/system-software/'

function facts(game: Game): string {
  return [
    PLATFORM_NAMES[game.platform],
    FORMAT_NAMES[game.format],
    game.titleId,
    game.version && `versión ${game.version}`,
    game.lastPlayedAt ? playTime(game.playSeconds) : 'sin estrenar',
    game.lastPlayedAt && `jugado ${lastPlayed(game.lastPlayedAt)}`,
  ]
    .filter(Boolean)
    .join(', ')
}

function actionLabel(plan: LaunchPlan, blocker: Blocker | undefined): string {
  if (blocker?.action === 'install-engine') {
    return plan.engine === 'shadps4' ? `Instalar ${plan.engineName} y jugar` : `Instalar ${plan.engineName}`
  }
  if (blocker?.action === 'install-firmware') return 'Elegir PS3UPDAT.PUP'
  if (blocker?.action === 'install-package') return 'Instalar paquete'
  if (blocker?.action === 'unzip') return 'Descomprimir'
  return 'Jugar'
}

async function advance(game: Game, plan: LaunchPlan): Promise<string | null> {
  const action = plan.blockers[0]?.action
  if (action === 'install-firmware') {
    return (await unwrap(launcher.installFirmware(plan.engine))) ? 'Firmware instalado.' : null
  }
  if (action === 'unzip') {
    await unwrap(launcher.unzipGame(game.id))
    return 'Descomprimido. El juego ya está en tu estantería. El ZIP sigue en su carpeta y puedes borrarlo.'
  }
  if (action === 'install-package') {
    await unwrap(launcher.installPackage(game.id))
    return 'Paquete instalado. El juego ya está en tu estantería, listo para jugar.'
  }
  if (action === 'install-engine') {
    await unwrap(launcher.installEngine(plan.engine))
    const next = await unwrap(launcher.plan(game.id))
    if (next.blockers.length > 0) return `${plan.engineName} instalado.`
  }
  await unwrap(launcher.launch(game.id))
  return null
}

function usePlan(game: Game, state: Launcher) {
  const [plan, setPlan] = useState<LaunchPlan | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { engines } = state
  useEffect(() => {
    let current = true
    unwrap(launcher.plan(game.id)).then(
      (next) => current && setPlan(next),
      (failure: unknown) => current && setError(messageOf(failure)),
    )
    return () => {
      current = false
    }
  }, [game, engines])
  return { plan, error }
}

function Readiness({ plan }: { plan: LaunchPlan }) {
  const blocker = plan.blockers[0]
  const led = !blocker ? 'ready' : blocker.action === 'none' ? 'stopped' : 'waiting'
  return (
    <p className="readiness">
      <span className={`led led-${led}`} />
      <span>
        {blocker?.message ?? 'Listo para jugar.'}
        {blocker?.action === 'install-firmware' && (
          <>
            {' '}
            <a href={FIRMWARE_PAGE} target="_blank" rel="noreferrer">
              Abrir la página de Sony
            </a>
          </>
        )}
      </span>
    </p>
  )
}

interface Props {
  game: Game
  state: Launcher
  registerPlay(play: () => void): void
}

export function GameDetail({ game, state, registerPlay }: Props) {
  const { plan, error } = usePlan(game, state)
  const { busy, perform, progress, session } = state
  const blocker = plan?.blockers[0]
  const canAct = plan !== null && !busy && blocker?.action !== 'none'
  const play = () => {
    if (canAct) void perform(() => advance(game, plan))
  }
  useEffect(() => registerPlay(play))

  const update = (change: () => Promise<null>) => void perform(change)
  const failure = session.phase === 'failed' && session.gameId === game.id ? session : null

  return (
    <section className="detail" aria-label={game.title}>
      <div className="detail-main">
        <h1>{game.title}</h1>
        <p className="facts">{facts(game)}</p>
        {plan && <Readiness plan={plan} />}
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          <button type="button" className="button button-primary" disabled={!canAct} onClick={play}>
            {plan ? actionLabel(plan, blocker) : 'Jugar'}
          </button>
          <button
            type="button"
            className="button"
            disabled={busy}
            aria-pressed={game.favorite}
            onClick={() => update(() => unwrap(launcher.setFavorite(game.id, !game.favorite)))}
          >
            {game.favorite ? 'Quitar de favoritos' : 'Añadir a favoritos'}
          </button>
          <button
            type="button"
            className="quiet"
            disabled={busy}
            title="Tus archivos no se borran"
            onClick={() => update(() => unwrap(launcher.removeGame(game.id)))}
          >
            Quitar de la estantería
          </button>
        </div>
        {progress && <ProgressBar progress={progress} />}
        {failure && (
          <div className="failure" role="alert">
            <p>{failure.reason}</p>
            {failure.log && (
              <details>
                <summary>Ver el registro del motor</summary>
                <pre>{failure.log}</pre>
              </details>
            )}
            <button type="button" className="quiet" onClick={state.dismissFailure}>
              Cerrar aviso
            </button>
          </div>
        )}
      </div>

      <div className="detail-plan">
        <h2>Así se va a abrir</h2>
        {plan && (
          <dl>
            {plan.steps.map((step) => (
              <div key={step.label}>
                <dt>{step.label}</dt>
                <dd>{step.detail}</dd>
              </div>
            ))}
          </dl>
        )}
        <Segmented
          label="Perfil gráfico"
          value={game.preset}
          options={PRESETS}
          disabled={busy}
          onChange={(preset) => update(() => unwrap(launcher.setPreset(game.id, preset)))}
        />
        {plan?.warnings.map((warning) => (
          <p key={warning} className="warning">
            {warning}
          </p>
        ))}
      </div>
    </section>
  )
}
