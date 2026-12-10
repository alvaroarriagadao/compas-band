import { createHash, randomBytes } from 'node:crypto'
import { cookies, headers } from 'next/headers'
import { q } from './pg'

/**
 * Dispositivo recordado. La sesión de Neon Auth caduca a los 7 días sin uso; esta cookie mantiene
 * a la persona dentro durante un año en el teléfono o computador donde ya entró una vez.
 * En la base solo se guarda el hash del token.
 */
export const DEVICE_COOKIE = 'compas_device'
const MAX_AGE = 60 * 60 * 24 * 365
const RENEW_AFTER_MS = 24 * 60 * 60 * 1000

export interface DeviceUser { id: string; email: string; name: string | null }

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

async function setCookie(token: string) {
  (await cookies()).set(DEVICE_COOKIE, token, {
    httpOnly: true, sameSite: 'lax', path: '/', maxAge: MAX_AGE,
    secure: process.env.NODE_ENV === 'production',
  })
}

/** Usuario del dispositivo recordado, o null. Con `renew` alarga la cookie (solo en route handlers). */
export async function getDeviceUser(renew = false): Promise<DeviceUser | null> {
  const token = (await cookies()).get(DEVICE_COOKIE)?.value
  if (!token || token.length < 32) return null
  const rows = await q(
    `select u.id::text as id, u.email, u.name, d.last_seen_at
     from device_sessions d join neon_auth."user" u on u.id::text = d.user_id
     left join profiles p on p.id = d.user_id
     where d.token_hash = $1 and coalesce(p.is_active, true)`, [hashToken(token)])
  const r = rows[0]
  if (!r) return null
  if (renew && Date.now() - new Date(r.last_seen_at as string).getTime() > RENEW_AFTER_MS) {
    await q('update device_sessions set last_seen_at = now() where token_hash = $1', [hashToken(token)])
    await setCookie(token)
  }
  return { id: r.id as string, email: r.email as string, name: (r.name as string) ?? null }
}

/** Recuerda este dispositivo para el usuario indicado. */
export async function rememberDevice(userId: string) {
  const token = randomBytes(32).toString('base64url')
  const ua = (await headers()).get('user-agent')?.slice(0, 300) ?? null
  await q('insert into device_sessions (token_hash, user_id, user_agent) values ($1,$2,$3)', [hashToken(token), userId, ua])
  await setCookie(token)
}

/** Olvida este dispositivo (cerrar sesión). */
export async function forgetDevice() {
  const jar = await cookies()
  const token = jar.get(DEVICE_COOKIE)?.value
  if (token) await q('delete from device_sessions where token_hash = $1', [hashToken(token)])
  jar.delete(DEVICE_COOKIE)
}
