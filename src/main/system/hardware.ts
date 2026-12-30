import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { arch, cpus, totalmem } from 'node:os'
import { delimiter, join } from 'node:path'
import { promisify } from 'node:util'
import type { GpuInfo, HardwareProfile } from '../../shared/types.ts'
import { hasErrorCode } from '../errors.ts'

const run = promisify(execFile)
const PROBE_TIMEOUT_MS = 8000
const BYTES_PER_MB = 1024 * 1024
const INTEGRATED_GPU = /\b(UHD|Iris|HD Graphics|Radeon\(TM\) Graphics|Radeon Graphics|Vega \d+ Graphics)\b/i
const VIRTUAL_GPU = /llvmpipe|Basic (Render|Display)|SwiftShader/i

export function findInPath(command: string): string | null {
  const directories = (process.env.PATH ?? '').split(delimiter)
  return directories.map((directory) => join(directory, command)).find((path) => existsSync(path)) ?? null
}

async function probe(command: string, args: string[]): Promise<string> {
  try {
    const { stdout } = await run(command, args, { timeout: PROBE_TIMEOUT_MS, windowsHide: true })
    return stdout
  } catch (error) {
    console.warn(`No se pudo consultar ${command}:`, error)
    return ''
  }
}

export function parseVulkanSummary(output: string, vramByName: Map<string, number>): GpuInfo[] {
  return output
    .split(/^GPU\d+:/m)
    .slice(1)
    .flatMap((block) => {
      const name = /deviceName\s*=\s*(.+)/.exec(block)?.[1]?.trim()
      const type = /deviceType\s*=\s*(\S+)/.exec(block)?.[1]
      if (!name || type === 'PHYSICAL_DEVICE_TYPE_CPU') return []
      const discrete = type === 'PHYSICAL_DEVICE_TYPE_DISCRETE_GPU'
      return [{ name, discrete, vramMb: vramByName.get(name) ?? null }]
    })
}

async function nvidiaMemory(): Promise<Map<string, number>> {
  if (!findInPath('nvidia-smi')) return new Map()
  const output = await probe('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'])
  const rows = output.trim().split('\n').filter(Boolean)
  return new Map(
    rows.map((row) => {
      const [name = '', memory = '0'] = row.split(',').map((cell) => cell.trim())
      return [name, Number(memory)]
    }),
  )
}

async function linuxGpus(): Promise<GpuInfo[]> {
  if (!findInPath('vulkaninfo')) return []
  const [summary, vram] = await Promise.all([probe('vulkaninfo', ['--summary']), nvidiaMemory()])
  return parseVulkanSummary(summary, vram)
}

async function linuxHasAvx2(): Promise<boolean | null> {
  try {
    return /\bavx2\b/.test(await readFile('/proc/cpuinfo', 'utf8'))
  } catch (error) {
    if (hasErrorCode(error, 'ENOENT', 'EACCES')) return null
    throw error
  }
}

const WINDOWS_PROBE = `
$ErrorActionPreference = 'SilentlyContinue'
$k = Add-Type -PassThru -Name Cpu -Namespace RLauncher -MemberDefinition '[DllImport("kernel32.dll")] public static extern bool IsProcessorFeaturePresent(uint feature);'
$class = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}'
$gpus = @(Get-ChildItem $class | Get-ItemProperty | Where-Object { $_.DriverDesc } | ForEach-Object {
  @{ name = $_.DriverDesc; bytes = [string]$_.'HardwareInformation.qwMemorySize' }
})
@{ avx2 = $k::IsProcessorFeaturePresent(40); gpus = $gpus } | ConvertTo-Json -Depth 4 -Compress
`

export function parseWindowsProbe(output: string): { avx2: boolean | null; gpus: GpuInfo[] } {
  if (!output.trim()) return { avx2: null, gpus: [] }
  const parsed: { avx2?: boolean; gpus?: { name: string; bytes: string }[] } = JSON.parse(output)
  const gpus = (parsed.gpus ?? [])
    .filter(({ name }) => !VIRTUAL_GPU.test(name))
    .map(({ name, bytes }) => ({
      name,
      discrete: !INTEGRATED_GPU.test(name),
      vramMb: Number(bytes) > 0 ? Math.round(Number(bytes) / BYTES_PER_MB) : null,
    }))
  return { avx2: parsed.avx2 ?? null, gpus }
}

async function platformDetails(): Promise<Pick<HardwareProfile, 'os' | 'avx2' | 'gpus' | 'gamemode'>> {
  if (process.platform === 'win32') {
    const output = await probe('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_PROBE])
    return { os: 'windows', gamemode: false, ...parseWindowsProbe(output) }
  }
  if (process.platform === 'linux') {
    const [avx2, gpus] = await Promise.all([linuxHasAvx2(), linuxGpus()])
    return { os: 'linux', avx2, gpus, gamemode: findInPath('gamemoderun') !== null }
  }
  return { os: 'other', avx2: null, gpus: [], gamemode: false }
}

export async function readHardware(display: HardwareProfile['display']): Promise<HardwareProfile> {
  const processors = cpus()
  return {
    ...(await platformDetails()),
    arch: arch(),
    cpu: processors[0]?.model.trim() ?? 'Procesador desconocido',
    threads: processors.length,
    ramMb: Math.round(totalmem() / BYTES_PER_MB),
    display,
  }
}
