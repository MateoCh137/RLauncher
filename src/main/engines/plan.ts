import type { Blocker, EngineStatus, Game, HardwareProfile, LaunchPlan, PlanStep } from '../../shared/types.ts'
import { primaryGpu, ps3Scale, type ResolvedPreset, resolvePreset } from '../system/tuning.ts'
import { engineFor } from './catalog.ts'

const MIN_RAM_MB = 7500
const PS3_NATIVE = { width: 1280, height: 720 }

const PRESET_NAMES: Record<ResolvedPreset, string> = {
  performance: 'Rendimiento',
  balanced: 'Equilibrado',
  quality: 'Calidad',
}

function fileBlockers(game: Game): Blocker[] {
  if (!game.available) {
    return [{ message: 'El juego ya no está en su carpeta. Conecta el disco o vuelve a buscarlo.', action: 'none' }]
  }
  if (game.format === 'zip') {
    return [{ message: 'Está en un ZIP. Se descomprime una vez, en la misma carpeta.', action: 'unzip' }]
  }
  if (game.format === 'pkg') {
    return game.platform === 'ps3'
      ? [{ message: 'Este paquete se instala una vez antes de jugar.', action: 'install-package' }]
      : [
          {
            message: 'shadPS4 no abre archivos PKG. Añade la carpeta del juego ya instalado, con eboot.bin y sce_sys.',
            action: 'none',
          },
        ]
  }
  if (game.discKey === 'missing') {
    return [
      {
        message: 'La imagen está cifrada. Copia su clave (.dkey) junto al ISO, con el mismo nombre, y vuelve a buscar.',
        action: 'none',
      },
    ]
  }
  return []
}

function findBlockers(game: Game, hardware: HardwareProfile, status: EngineStatus): Blocker[] {
  if (hardware.arch !== 'x64' || hardware.os === 'other') {
    return [{ message: 'Hace falta un PC x86 de 64 bits con Windows o Linux.', action: 'none' }]
  }
  if (game.platform === 'ps4' && hardware.avx2 === false) {
    return [{ message: 'Tu procesador no tiene AVX2 y los juegos de PS4 lo necesitan.', action: 'none' }]
  }
  const blockers = fileBlockers(game)
  if (blockers.some(({ action }) => action === 'none' || action === 'unzip')) return blockers
  if (!status.installed) {
    return [{ message: `Falta ${status.name}. Se descarga de su página oficial de GitHub.`, action: 'install-engine' }]
  }
  if (game.platform === 'ps3' && !status.firmware.ready) {
    return [{ message: 'Falta el firmware de PS3 (PS3UPDAT.PUP), que Sony publica en su web.', action: 'install-firmware' }]
  }
  return blockers
}

function findWarnings(game: Game, hardware: HardwareProfile, status: EngineStatus): string[] {
  const warnings: string[] = []
  if (hardware.gpus.length === 0) {
    warnings.push('No se pudo leer tu tarjeta gráfica. Comprueba que tiene controladores Vulkan.')
  }
  if (hardware.ramMb < MIN_RAM_MB) warnings.push('Tienes menos de 8 GB de memoria. Puede ir a tirones.')
  if (game.platform === 'ps4' && status.installed && !status.firmware.ready) {
    warnings.push('Sin los módulos de sistema de tu PS4, algunos juegos no arrancan. Puedes añadirlos en Motores.')
  }
  return warnings
}

function resolutionStep(game: Game, hardware: HardwareProfile, preset: ResolvedPreset): PlanStep {
  if (game.platform === 'ps4') {
    const { width, height } = hardware.display
    return { label: 'Imagen', detail: `Resolución propia del juego, en pantalla completa a ${width} × ${height}` }
  }
  const scale = ps3Scale(preset, hardware.display.height) / 100
  const width = Math.round(PS3_NATIVE.width * scale)
  const height = Math.round(PS3_NATIVE.height * scale)
  return { label: 'Imagen', detail: `${width} × ${height}, desde los 720p de la consola` }
}

export function buildPlan(game: Game, hardware: HardwareProfile, status: EngineStatus): LaunchPlan {
  const engine = engineFor(game.platform)
  const preset = resolvePreset(game.preset, hardware)
  const automatic = game.preset === 'auto' ? ', elegido según tu equipo' : ''
  const proMode = game.platform === 'ps4' && game.preset === 'quality' ? ', con el modo PS4 Pro' : ''
  return {
    engine: engine.id,
    engineName: engine.name,
    technique: engine.technique,
    blockers: findBlockers(game, hardware, status),
    warnings: findWarnings(game, hardware, status),
    steps: [
      { label: 'Detectado', detail: game.evidence.join('. ') },
      { label: 'Motor', detail: `${engine.name}. ${engine.technique}` },
      { label: 'Gráfica', detail: primaryGpu(hardware)?.name ?? 'La elige el motor' },
      resolutionStep(game, hardware, preset),
      { label: 'Perfil', detail: `${PRESET_NAMES[preset]}${automatic}${proMode}` },
    ],
  }
}
