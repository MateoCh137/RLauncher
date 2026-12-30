import { useEffect, useState } from 'react'
import type { User } from '../../shared/types.ts'
import { launcher, messageOf, unwrap } from './api.ts'
import { Shell } from './Shell.tsx'
import { Auth } from './views/Auth.tsx'

type Boot = { phase: 'loading' } | { phase: 'ready'; user: User | null } | { phase: 'failed'; message: string }

export function App() {
  const [boot, setBoot] = useState<Boot>({ phase: 'loading' })

  useEffect(() => {
    unwrap(launcher.currentUser()).then(
      (user) => setBoot({ phase: 'ready', user }),
      (error: unknown) => setBoot({ phase: 'failed', message: messageOf(error) }),
    )
  }, [])

  if (boot.phase === 'loading') return null
  if (boot.phase === 'failed') return <p className="fatal">{boot.message}</p>
  const setUser = (user: User | null) => setBoot({ phase: 'ready', user })
  return boot.user ? (
    <Shell key={boot.user.id} user={boot.user} onLogOut={() => setUser(null)} />
  ) : (
    <Auth onEnter={setUser} />
  )
}
