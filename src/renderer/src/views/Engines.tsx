import { useEffect, useState } from 'react'
import type { EngineStatus, HardwareProfile } from '../../../shared/types.ts'
import { launcher, messageOf, unwrap } from '../api.ts'
import { ProgressBar } from '../components/ProgressBar.tsx'
import { PLATFORM_NAMES } from '../format.ts'
import type { Launcher } from '../useLauncher.ts'

const FIRMWARE_TEXT = {
  rpcs3: { title: 'Firmware de PS3', action: 'Elegir PS3UPDAT.PUP' },
  shadps4: { title: 'Módulos de sistema de PS4', action: 'Elegir carpeta de módulos' },
}

function EngineRow({ engine, state }: { engine: EngineStatus; state: Launcher }) {
  const { busy, perform, progress } = state
  const firmware = FIRMWARE_TEXT[engine.id]
  const install = () =>
    perform(async () => {
      await unwrap(launcher.installEngine(engine.id))
      return `${engine.name} instalado.`
    })
  const addFirmware = () =>
    perform(async () => ((await unwrap(launcher.installFirmware(engine.id))) ? `${firmware.title}: listo.` : null))
  const openData = () => perform(() => unwrap(launcher.openEngineData(engine.id)))

  return (
    <article className="engine">
      <header>
        <h2>{engine.name}</h2>
        <p>Para juegos de {PLATFORM_NAMES[engine.platform]}</p>
      </header>
      <dl>
        <div>
          <dt>
            <span className={`led led-${engine.installed ? 'ready' : 'waiting'}`} />
            Motor
          </dt>
          <dd>{engine.installed ? `Versión ${engine.version}` : 'Sin instalar'}</dd>
        </div>
        <div>
          <dt>
            <span className={`led led-${engine.firmware.ready ? 'ready' : 'waiting'}`} />
            {firmware.title}
          </dt>
          <dd>{engine.firmware.label}</dd>
        </div>
      </dl>
      <div className="actions">
        <button type="button" className={`button ${engine.installed ? '' : 'button-primary'}`} disabled={busy} onClick={install}>
          {engine.installed ? 'Actualizar' : `Instalar ${engine.name}`}
        </button>
        <button type="button" className="button" disabled={busy || !engine.installed} onClick={addFirmware}>
          {firmware.action}
        </button>
        <button type="button" className="quiet" disabled={!engine.installed} onClick={openData}>
          Abrir partidas y datos
        </button>
      </div>
      {progress?.engine === engine.id && <ProgressBar progress={progress} />}
    </article>
  )
}

function gigabytes(megabytes: number): string {
  return `${Math.round(megabytes / 1024)} GB`
}

function HardwareList({ hardware }: { hardware: HardwareProfile }) {
  const { width, height } = hardware.display
  const rows: [string, string][] = [
    ['Procesador', `${hardware.cpu}, ${hardware.threads} hilos`],
    ['Memoria', gigabytes(hardware.ramMb)],
    ...hardware.gpus.map((gpu): [string, string] => [
      gpu.discrete ? 'Gráfica dedicada' : 'Gráfica integrada',
      gpu.vramMb ? `${gpu.name}, ${gigabytes(gpu.vramMb)}` : gpu.name,
    ]),
    ['Pantalla', `${width} × ${height}`],
  ]
  if (hardware.avx2 === false) rows.push(['AVX2', 'No disponible. Los juegos de PS4 no funcionarán.'])
  if (hardware.gamemode) rows.push(['GameMode', 'Se activa al jugar'])
  return (
    <dl className="hardware">
      {rows.map(([label, value]) => (
        <div key={label + value}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function Engines({ state }: { state: Launcher }) {
  const [hardware, setHardware] = useState<HardwareProfile | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    unwrap(launcher.hardware()).then(setHardware, (failure: unknown) => setError(messageOf(failure)))
  }, [])

  return (
    <div className="page">
      <h1>Motores</h1>
      <p className="lead">
        Se instalan solos al abrir un juego. Van aparte de cualquier RPCS3 o shadPS4 que ya tengas en el equipo.
      </p>
      <div className="engines">
        {state.engines.map((engine) => (
          <EngineRow key={engine.id} engine={engine} state={state} />
        ))}
      </div>
      <h2>Tu equipo</h2>
      {hardware && <HardwareList hardware={hardware} />}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
