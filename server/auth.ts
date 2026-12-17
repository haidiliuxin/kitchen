import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import type { DatabaseSync } from 'node:sqlite'

export type AuthUser = {
  id: string
  identifier: string
  displayName: string
}

type UserRow = {
  id: string
  identifier: string
  display_name: string
  password_hash: string
}

type SessionRow = {
  user_id: string
  identifier: string
  display_name: string
}

const derive = promisify(scrypt)

async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex')
  const key = (await derive(password, salt, 64)) as Buffer
  return ['scrypt', salt, key.toString('hex')].join('$')
}

async function matches(password: string, hash: string) {
  if (!hash.startsWith('scrypt$')) return createHash('sha256').update(password).digest('hex') === hash
  const [, salt, expected] = hash.split('$')
  const key = (await derive(password, salt, 64)) as Buffer
  return timingSafeEqual(key, Buffer.from(expected, 'hex'))
}

export async function changePassword(db: DatabaseSync, id: string, old: string, next: string) {
  const hash = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(id)?.password_hash
  if (typeof hash !== 'string' || !(await matches(old, hash))) return false
  const replacement = await hashPassword(next)
  db.exec('BEGIN')
  try {
    const updated = db
      .prepare('UPDATE users SET password_hash = ? WHERE id = ? AND password_hash = ?')
      .run(replacement, id, hash)
    if (updated.changes) db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(id)
    db.exec('COMMIT')
    return Boolean(updated.changes)
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

function createToken(): string {
  return randomBytes(32).toString('base64url')
}

function toAuthUser(row: {
  user_id?: string
  id?: string
  identifier: string
  display_name: string
}): AuthUser {
  return {
    id: row.id ?? row.user_id ?? '',
    identifier: row.identifier,
    displayName: row.display_name,
  }
}

export async function registerOrLoginUser(
  db: DatabaseSync,
  identifier: string,
  password: string,
  mode: 'login' | 'register' | 'legacy' = 'legacy',
) {
  const normalizedIdentifier = identifier.trim().toLowerCase()
  const displayName =
    mode === 'register' ? '厨友' + randomBytes(3).toString('hex') : identifier.trim().split('@')[0]
  if (normalizedIdentifier.length > 128 || password.length > 256) throw new Error('账号或密码过长。')
  const existing = db
    .prepare('SELECT id, identifier, display_name, password_hash FROM users WHERE identifier = ?')
    .get(normalizedIdentifier) as UserRow | undefined

  let user: AuthUser
  let isNewUser = false

  if (existing) {
    if (mode === 'register') throw new Error('该账号已注册，请直接登录。')
    if (!(await matches(password, existing.password_hash))) throw new Error('账号或密码不正确。')
    const hash = existing.password_hash.startsWith('scrypt$')
      ? existing.password_hash
      : await hashPassword(password)
    const current = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(existing.id)
    if (current?.password_hash !== existing.password_hash) throw new Error('账号已更新，请重新登录。')
    if (hash !== existing.password_hash)
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, existing.id)
    user = toAuthUser(existing)
  } else {
    if (mode === 'login') throw new Error('账号或密码不正确。')
    if (mode === 'register' && password.length < 8) throw new Error('新密码至少需要 8 位。')
    const passwordHash = await hashPassword(password)
    const userId = randomUUID()
    const inserted = db
      .prepare(
        `
      INSERT OR IGNORE INTO users (id, identifier, display_name, password_hash, created_at)
      VALUES (?, ?, ?, ?, ?)
    `,
      )
      .run(userId, normalizedIdentifier, displayName, passwordHash, new Date().toISOString())
    if (!inserted.changes) throw new Error('该账号已注册，请直接登录。')
    user = {
      id: userId,
      identifier: normalizedIdentifier,
      displayName,
    }
    isNewUser = true
  }

  const token = createToken()
  const now = new Date()
  const expiresAt = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 60)

  db.prepare(
    `
    INSERT INTO auth_sessions (token, user_id, created_at, expires_at)
    VALUES (?, ?, ?, ?)
  `,
  ).run(token, user.id, now.toISOString(), expiresAt.toISOString())

  return { user, token, isNewUser }
}

export function getUserByToken(db: DatabaseSync, token: string): AuthUser | null {
  const row = db
    .prepare(
      `
      SELECT
        s.user_id,
        u.identifier,
        u.display_name
      FROM auth_sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token = ?
        AND s.expires_at > ?
    `,
    )
    .get(token, new Date().toISOString()) as SessionRow | undefined

  return row ? toAuthUser(row) : null
}

export function revokeAuthToken(db: DatabaseSync, token: string): void {
  db.prepare('DELETE FROM auth_sessions WHERE token = ?').run(token)
}
