import type { Game, HardwareProfile } from '../../shared/types.ts'
import { primaryGpu, ps3Scale, resolvePreset } from '../system/tuning.ts'

type Section = Record<string, string | number | boolean | Record<string, string | number | boolean>>

const PS3_LANGUAGES: Record<string, string> = {
  ja: 'Japanese',
  en: 'English (US)',
  fr: 'French',
  es: 'Spanish',
  de: 'German',
  it: 'Italian',
  nl: 'Dutch',
  pt: 'Portuguese (Portugal)',
  'pt-BR': 'Portuguese (Brazil)',
  ru: 'Russian',
  pl: 'Polish',
  tr: 'Turkish',
}

const PS4_LANGUAGES: Record<string, number> = {
  ja: 0,
  en: 1,
  fr: 2,
  es: 3,
  'es-419': 20,
  de: 4,
  it: 5,
  nl: 6,
  pt: 7,
  'pt-BR': 17,
  ru: 8,
  pl: 16,
  tr: 19,
}

const SPAIN = /^es(-ES)?$/

function pickLanguage<T>(table: Record<string, T>, locale: string, fallback: T): T {
  const { language } = new Intl.Locale(locale)
  const latinSpanish = language === 'es' && !SPAIN.test(locale) ? table['es-419'] : undefined
  return latinSpanish ?? table[locale] ?? table[language] ?? fallback
}

function toYaml(section: Section, indent = ''): string {
  return Object.entries(section)
    .map(([key, value]) =>
      typeof value === 'object'
        ? `${indent}${key}:\n${toYaml(value, `${indent}  `)}`
        : `${indent}${key}: ${typeof value === 'string' ? JSON.stringify(value) : value}\n`,
    )
    .join('')
}

export function rpcs3Config(game: Game, hardware: HardwareProfile, locale: string): string {
  const preset = resolvePreset(game.preset, hardware)
  const sections: Record<string, Section> = {
    Core: { 'PPU Decoder': 'Recompiler (LLVM)', 'SPU Decoder': 'Recompiler (LLVM)' },
    Video: {
      Renderer: 'Vulkan',
      'Shader Mode': 'Async Recompiler with Shader Interpreter',
      'Resolution Scale': ps3Scale(preset, hardware.display.height),
      'Anisotropic Filter Override': preset === 'quality' ? 16 : 0,
      Vulkan: { Adapter: primaryGpu(hardware)?.name ?? '' },
    },
    System: { Language: pickLanguage(PS3_LANGUAGES, locale, 'English (US)') },
    Miscellaneous: {
      'Exit RPCS3 when process finishes': true,
      'Start games in fullscreen mode': true,
    },
  }
  return Object.entries(sections)
    .map(([name, section]) => `${name}:\n${toYaml(section, '  ')}`)
    .join('')
}

export function shadps4Config(game: Game, hardware: HardwareProfile, locale: string) {
  const preset = resolvePreset(game.preset, hardware)
  return {
    General: {
      neo_mode: game.preset === 'quality',
      console_language: pickLanguage(PS4_LANGUAGES, locale, 1),
    },
    GPU: {
      full_screen: true,
      full_screen_mode: 'Fullscreen (Borderless)',
      window_width: hardware.display.width,
      window_height: hardware.display.height,
      fsr_enabled: preset !== 'performance' && hardware.display.height > 1080,
    },
  }
}
