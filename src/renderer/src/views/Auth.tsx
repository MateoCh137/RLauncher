import { type FormEvent, useEffect, useRef, useState } from 'react'
import type { User } from '../../../shared/types.ts'
import { launcher, messageOf, unwrap } from '../api.ts'
import { useLight } from '../useLight.ts'

type Mode = 'logIn' | 'signUp'

const COPY: Record<Mode, { title: string; submit: string; question: string; swap: string }> = {
  logIn: { title: 'Entrar', submit: 'Entrar', question: '¿Primera vez aquí?', swap: 'Crear cuenta' },
  signUp: { title: 'Crear cuenta', submit: 'Crear cuenta', question: '¿Ya tienes cuenta?', swap: 'Entrar' },
}

interface FormProps {
  mode: Mode
  name: string
  onName(name: string): void
  onEnter(user: User): void
}

function CredentialsForm({ mode, name, onName, onEnter }: FormProps) {
  const [password, setPassword] = useState('')
  const [visible, setVisible] = useState(false)
  const [remember, setRemember] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const nameField = useRef<HTMLInputElement>(null)
  const passwordField = useRef<HTMLInputElement>(null)
  const startsNamed = useRef(name !== '')
  const copy = COPY[mode]

  useEffect(() => {
    const field = startsNamed.current ? passwordField : nameField
    field.current?.focus()
  }, [])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setPending(true)
    setError(null)
    try {
      onEnter(await unwrap(launcher[mode]({ name, password, remember })))
    } catch (failure) {
      setError(messageOf(failure))
      setPending(false)
      passwordField.current?.select()
    }
  }

  return (
    <form className="auth-form" onSubmit={submit}>
      <h1>{copy.title}</h1>
      <label className="labelled">
        Nombre
        <input
          className="field"
          autoComplete="username"
          ref={nameField}
          required
          minLength={2}
          maxLength={24}
          value={name}
          onChange={(event) => onName(event.target.value)}
        />
      </label>
      <div className="labelled">
        <label htmlFor="password">Contraseña</label>
        <span className="password">
          <input
            id="password"
            ref={passwordField}
            className="field"
            type={visible ? 'text' : 'password'}
            autoComplete={mode === 'logIn' ? 'current-password' : 'new-password'}
            required
            minLength={mode === 'signUp' ? 8 : undefined}
            aria-describedby="password-hint"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          <button type="button" className="quiet" onClick={() => setVisible(!visible)}>
            {visible ? 'Ocultar' : 'Mostrar'}
          </button>
        </span>
        <span id="password-hint" className="hint">
          {mode === 'signUp' && 'Mínimo 8 caracteres. No se puede recuperar, así que apúntala.'}
        </span>
      </div>
      <label className="check">
        <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
        Seguir conectado en este equipo
      </label>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="button button-primary" disabled={pending}>
        {pending ? 'Un momento…' : copy.submit}
      </button>
    </form>
  )
}

export function Auth({ onEnter }: { onEnter: (user: User) => void }) {
  const [accounts, setAccounts] = useState<User[] | null>(null)
  const [mode, setMode] = useState<Mode>('logIn')
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  useLight()

  useEffect(() => {
    unwrap(launcher.accounts()).then(
      (list) => {
        setAccounts(list)
        setMode(list.length > 0 ? 'logIn' : 'signUp')
        setName(list.length === 1 ? (list[0]?.name ?? '') : '')
      },
      (failure: unknown) => setError(messageOf(failure)),
    )
  }, [])

  if (error) return <p className="fatal">{error}</p>
  if (!accounts) return null
  const copy = COPY[mode]
  const swap = () => {
    setMode(mode === 'logIn' ? 'signUp' : 'logIn')
    setName('')
  }

  return (
    <main className="auth">
      <div className="auth-wall">
        <div className="auth-shelf">
          {accounts.map((account) => (
            <button
              key={account.id}
              type="button"
              className="account-spine"
              aria-label={`Entrar como ${account.name}`}
              aria-pressed={mode === 'logIn' && name === account.name}
              onClick={() => {
                setMode('logIn')
                setName(account.name)
              }}
            >
              <span>{account.name}</span>
            </button>
          ))}
          <div className="auth-case" key={`${mode}-${accounts.some((account) => account.name === name) ? name : ''}`}>
            <CredentialsForm mode={mode} name={name} onName={setName} onEnter={onEnter} />
            <p className="auth-swap">
              {copy.question}{' '}
              <button type="button" className="link" onClick={swap}>
                {copy.swap}
              </button>
            </p>
          </div>
        </div>
        <div className="auth-intro">
          <strong className="auth-wordmark">RLauncher</strong>
          <p>Tus juegos de PS3 y PS4 en una sola estantería. Tú eliges el juego y RLauncher prepara el equipo.</p>
          <p className="hint">Tu cuenta y tu biblioteca se guardan solo en este equipo.</p>
        </div>
      </div>
      <div className="board" />
    </main>
  )
}
