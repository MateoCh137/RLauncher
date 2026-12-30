import type { EngineId, Platform } from '../../shared/types.ts'

export interface EngineDefinition {
  id: EngineId
  name: string
  platform: Platform
  technique: string
  repository: Record<'linux' | 'windows', string>
  asset: Record<'linux' | 'windows', RegExp>
  binary: Record<'linux' | 'windows', RegExp>
}

const RPCS3: EngineDefinition = {
  id: 'rpcs3',
  name: 'RPCS3',
  platform: 'ps3',
  technique: 'Emulación: el código del procesador Cell se recompila para tu CPU',
  repository: { linux: 'RPCS3/rpcs3-binaries-linux', windows: 'RPCS3/rpcs3-binaries-win' },
  asset: { linux: /_linux64\.AppImage$/, windows: /_win64_msvc\.7z$/ },
  binary: { linux: /\.AppImage$/, windows: /^rpcs3\.exe$/i },
}

const SHADPS4: EngineDefinition = {
  id: 'shadps4',
  name: 'shadPS4',
  platform: 'ps4',
  technique: 'Traducción: el código corre directo en tu CPU y se traducen el sistema y los gráficos',
  repository: { linux: 'shadps4-emu/shadPS4', windows: 'shadps4-emu/shadPS4' },
  asset: { linux: /^shadps4-linux-sdl-.*\.zip$/, windows: /^shadps4-win64-sdl-.*\.zip$/ },
  binary: { linux: /\.AppImage$/, windows: /^shadps4\.exe$/i },
}

export const ENGINES: Record<EngineId, EngineDefinition> = { rpcs3: RPCS3, shadps4: SHADPS4 }

export function engineFor(platform: Platform): EngineDefinition {
  return platform === 'ps3' ? RPCS3 : SHADPS4
}
