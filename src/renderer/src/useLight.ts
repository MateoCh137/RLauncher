import { useEffect, useState } from 'react'

const STORAGE_KEY = 'light'

function initialLight(): boolean {
  const saved = localStorage.getItem(STORAGE_KEY)
  return saved ? saved === 'on' : !matchMedia('(prefers-color-scheme: dark)').matches
}

export function useLight(): [boolean, () => void] {
  const [on, setOn] = useState(initialLight)
  useEffect(() => {
    document.documentElement.dataset.light = on ? 'on' : 'off'
  }, [on])
  const toggle = () => {
    localStorage.setItem(STORAGE_KEY, on ? 'off' : 'on')
    setOn(!on)
  }
  return [on, toggle]
}
