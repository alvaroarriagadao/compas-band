import { NextResponse } from 'next/server'
import { randomInt } from 'node:crypto'
import { q } from '@/lib/pg'
import { getServerUser } from '@/lib/auth-server'
import { isAdminEmail } from '@/lib/admin'
import { hashToken, rememberDevice, forgetDevice } from '@/lib/device-session'
import { normalizeAccessCode, formatAccessCode, ACCESS_ALPHABET, ACCESS_LENGTH } from '@/lib/access-code'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const VALID_DAYS = 7
const MAX_FAILS = 8          // por IP cada 15 minutos
const json = (body: unknown, status = 200) => NextResponse.json(body, { status })

/** Entrar con un código de acceso: recuerda el dispositivo sin pedir contraseña. */
export async function POST(request: Request) {
  let body: { code?: unknown; user_id?: unknown; action?: unknown }
  try { body = await request.json() } catch { return json({ error: 'JSON inválido' }, 400) }

  try {
    // --- el administrador genera un código para un integrante ---
    if (body.action === 'create') {
      const admin = await getServerUser()
      if (!admin || !isAdminEmail(admin.email)) return json({ error: 'No autorizado' }, 403)
      const [target] = await q('select id::text as id, email from neon_auth."user" where id::text = $1', [String(body.user_id ?? '')])
      if (!target) return json({ error: 'Usuario no encontrado' }, 404)
      if (isAdminEmail(target.email as string)) return json({ error: 'La cuenta de administración no usa enlaces de acceso' }, 400)
      const code = Array.from({ length: ACCESS_LENGTH }, () => ACCESS_ALPHABET[randomInt(ACCESS_ALPHABET.length)]).join('')
      await q('delete from access_codes where user_id = $1 or expires_at < now()', [target.id])
      const [row] = await q(`insert into access_codes (code_hash, user_id, expires_at) values ($1,$2, now() + interval '${VALID_DAYS} days') returning expires_at`, [hashToken(code), target.id])
      return json({ code: formatAccessCode(code), expires_at: row.expires_at })
    }

    // --- un integrante entra con su código ---
    const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'desconocida'
    const [{ n }] = await q(`select count(*)::int as n from access_attempts where ip = $1 and at > now() - interval '15 minutes'`, [ip])
    if ((n as number) >= MAX_FAILS) return json({ error: 'Demasiados intentos. Espera unos minutos y vuelve a probar.' }, 429)

    const code = normalizeAccessCode(body.code)
    const rows = code ? await q(
      `update access_codes c set uses = uses + 1 from neon_auth."user" u
       where c.code_hash = $1 and c.expires_at > now() and u.id::text = c.user_id
       returning u.id::text as id, u.email, u.name`, [hashToken(code)]) : []
    const user = rows[0]
    if (!user) {
      await q('insert into access_attempts (ip) values ($1)', [ip])
      await q(`delete from access_attempts where at < now() - interval '1 day'`)
      return json({ error: 'Ese código no existe o ya venció. Pídele uno nuevo a quien administra la banda.' }, 401)
    }
    await forgetDevice()
    await rememberDevice(user.id as string)
    return json({ user: { id: user.id, email: user.email, name: user.name ?? null } })
  } catch (e) {
    console.error('[api/access]', e)
    return json({ error: 'No se pudo validar el código' }, 500)
  }
}
