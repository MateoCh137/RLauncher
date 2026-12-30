import type { InstallProgress } from '../../../shared/types.ts'

const STAGES: Record<InstallProgress['stage'], string> = {
  downloading: 'Descargando',
  verifying: 'Comprobando la firma',
  extracting: 'Instalando',
  unzipping: 'Descomprimiendo',
  done: 'Listo',
}
const BYTES_PER_MB = 1_000_000

export function ProgressBar({ progress }: { progress: InstallProgress }) {
  const { stage, receivedBytes, totalBytes } = progress
  const megabytes = (bytes: number) => Math.round(bytes / BYTES_PER_MB)
  return (
    <div className="progress">
      <progress max={totalBytes} value={receivedBytes} aria-label={STAGES[stage]} />
      <span>
        {STAGES[stage]}
        {(stage === 'downloading' || stage === 'unzipping') && `, ${megabytes(receivedBytes)} de ${megabytes(totalBytes)} MB`}
      </span>
    </div>
  )
}
