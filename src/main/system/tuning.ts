import type { HardwareProfile, Preset } from '../../shared/types.ts'

export type ResolvedPreset = Exclude<Preset, 'auto'>

const PS3_NATIVE_HEIGHT = 720
const HIGH_VRAM_MB = 6000
const MAX_SCALE_PERCENT = 300

export function primaryGpu(hardware: HardwareProfile) {
  return hardware.gpus.find((gpu) => gpu.discrete) ?? hardware.gpus[0] ?? null
}

export function resolvePreset(preset: Preset, hardware: HardwareProfile): ResolvedPreset {
  if (preset !== 'auto') return preset
  const gpu = primaryGpu(hardware)
  if (!gpu?.discrete || hardware.threads < 8) return 'performance'
  return (gpu.vramMb ?? 0) >= HIGH_VRAM_MB && hardware.threads >= 12 ? 'quality' : 'balanced'
}

export function ps3Scale(preset: ResolvedPreset, displayHeight: number): number {
  const matchDisplay = Math.round((displayHeight / PS3_NATIVE_HEIGHT) * 100)
  const ceiling = { performance: 100, balanced: 150, quality: MAX_SCALE_PERCENT }[preset]
  return Math.max(100, Math.min(matchDisplay, ceiling))
}
