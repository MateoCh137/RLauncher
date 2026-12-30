import { useEffect, useEffectEvent } from 'react'

export type PadAction = 'left' | 'right' | 'confirm'

const STICK_THRESHOLD = 0.6
const REPEAT_MS = 190
const BUTTON = { confirm: 0, left: 14, right: 15 }

function readAction(pad: Gamepad): PadAction | null {
  if (pad.buttons[BUTTON.confirm]?.pressed) return 'confirm'
  const horizontal = pad.axes[0] ?? 0
  if (pad.buttons[BUTTON.left]?.pressed || horizontal < -STICK_THRESHOLD) return 'left'
  if (pad.buttons[BUTTON.right]?.pressed || horizontal > STICK_THRESHOLD) return 'right'
  return null
}

export function useGamepad(enabled: boolean, onAction: (action: PadAction) => void): void {
  const emit = useEffectEvent(onAction)
  useEffect(() => {
    if (!enabled) return
    let frame = 0
    let held: PadAction | null = 'confirm'
    let heldSince = performance.now()
    const poll = (now: number) => {
      const pads = navigator.getGamepads().filter((pad) => pad !== null)
      const action = document.hasFocus() ? (pads.map(readAction).find((found) => found !== null) ?? null) : null
      const repeats = action !== 'confirm' && now - heldSince > REPEAT_MS
      if (action !== held || repeats) {
        held = action
        heldSince = now
        if (action) emit(action)
      }
      frame = requestAnimationFrame(poll)
    }
    frame = requestAnimationFrame(poll)
    return () => cancelAnimationFrame(frame)
  }, [enabled])
}
