import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Credentials, User } from '../shared/types.ts'
import { UserError } from './errors.ts'

const HASH_BYTES = 64
const SCRYPT_OPTIONS = { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 1024 * 1024 }
const SESSION_MS = 30 * 24 * 60 * 60 * 1000
const FREE_ATTEMPTS = 5
const LOCK_MS = 30_000

function hashPassword(password: string, salt: Uint8Array): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize('NFKC'), salt, HASH_BYTES, SCRYPT_OPTIONS, (error, key) =>
      error ? reject(error) : resolve(key),
    )
  })
}

export class Accounts {
  private active: User | null
  private readonly failures = new Map<string, { count: number; lockedUntil: number }>()

  constructor(private readonly db: DatabaseSync) {
    this.active = this.restoreSession()
  }

  get current(): User | null {
    return this.active
  }

  requireUser(): User {
    if (!this.active) throw new UserError('Inicia sesión para continuar.')
    return this.active
  }

  list(): User[] {
    const rows = this.db.prepare('SELECT id, name FROM users ORDER BY name').all()
    return rows.map((row) => ({ id: Number(row.id), name: String(row.name) }))
  }

  async signUp({ name, password, remember }: Credentials): Promise<User> {
    const salt = randomBytes(16)
    const hash = await hashPassword(password, salt)
    const inserted = this.db
      .prepare('INSERT INTO users (name, salt, hash, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING')
      .run(name, salt, hash, Date.now())
    if (inserted.changes === 0) {
      throw new UserError('Ya hay una cuenta con ese nombre en este equipo. Elige otro o entra con ella.')
    }
    return this.start({ id: Number(inserted.lastInsertRowid), name }, remember)
  }

  async logIn({ name, password, remember }: Credentials): Promise<User> {
    const key = name.toLowerCase()
    this.assertNotLocked(key)
    const row = this.db.prepare('SELECT id, name, salt, hash FROM users WHERE name = ?').get(name)
    const salt = row?.salt instanceof Uint8Array ? row.salt : randomBytes(16)
    const expected = row?.hash instanceof Uint8Array ? row.hash : randomBytes(HASH_BYTES)
    const matches = timingSafeEqual(await hashPassword(password, salt), expected)
    if (!row || !matches) {
      this.recordFailure(key)
      throw new UserError('El nombre o la contraseña no coinciden.')
    }
    this.failures.delete(key)
    return this.start({ id: Number(row.id), name: String(row.name) }, remember)
  }

  logOut(): void {
    this.active = null
    this.db.exec('DELETE FROM remembered_session')
  }

  private assertNotLocked(key: string): void {
    const remaining = (this.failures.get(key)?.lockedUntil ?? 0) - Date.now()
    if (remaining > 0) {
      throw new UserError(`Demasiados intentos. Prueba otra vez en ${Math.ceil(remaining / 1000)} s.`)
    }
  }

  private recordFailure(key: string): void {
    const count = (this.failures.get(key)?.count ?? 0) + 1
    this.failures.set(key, { count, lockedUntil: count >= FREE_ATTEMPTS ? Date.now() + LOCK_MS : 0 })
  }

  private start(user: User, remember: boolean): User {
    this.active = user
    this.db.exec('DELETE FROM remembered_session')
    if (remember) {
      this.db
        .prepare('INSERT INTO remembered_session (slot, user_id, expires_at) VALUES (1, ?, ?)')
        .run(user.id, Date.now() + SESSION_MS)
    }
    return user
  }

  private restoreSession(): User | null {
    const row = this.db
      .prepare(
        `SELECT users.id, users.name FROM remembered_session
         JOIN users ON users.id = user_id WHERE expires_at > ?`,
      )
      .get(Date.now())
    return row ? { id: Number(row.id), name: String(row.name) } : null
  }
}
