import type { LauncherApi, Result } from '../../shared/types.ts'

declare global {
  interface Window {
    launcher: LauncherApi
  }
}

export const launcher = window.launcher

export async function unwrap<T>(pending: Promise<Result<T>>): Promise<T> {
  const result = await pending
  if (!result.ok) throw new Error(result.message)
  return result.data
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
