import { NextResponse } from 'next/server'
import { q } from '@/lib/pg'
import { getServerUser } from '@/lib/auth-server'
import { pushToUsers } from '@/lib/push'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const json = (body: unknown, status = 200) => NextResponse.json(body, { status })
const isPushUrl = (v: unknown): v is string => typeof v === 'string' && v.length < 1000 && /^https:\/\//.test(v)

/** Guarda (o quita) la suscripción de este dispositivo a los avisos. */
export async function POST(request: Request) {
  const user = await getServerUser()
  if (!user) return json({ error: 'Debes iniciar sesión' }, 401)
  let body: { action?: string; subscription?: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } }; endpoint?: unknown }
  try { body = await request.json() } catch { return json({ error: 'JSON inválido' }, 400) }
  try {
    if (body.action === 'unsubscribe') {
      if (isPushUrl(body.endpoint)) await q('delete from push_subscriptions where endpoint = $1 and user_id = $2', [body.endpoint, user.id])
      return json({ ok: true })
    }
    if (body.action === 'test') {
      const r = await pushToUsers([user.id], { title: 'Compás', body: 'Los avisos están activos en este dispositivo.', url: '/', tag: 'prueba' })
      return json(r)
    }
    const s = body.subscription
    const p256dh = s?.keys?.p256dh, auth = s?.keys?.auth
    if (!isPushUrl(s?.endpoint) || typeof p256dh !== 'string' || typeof auth !== 'string' || p256dh.length > 200 || auth.length > 100) {
      return json({ error: 'Suscripción inválida' }, 400)
    }
    // Un dispositivo pertenece a quien lo está usando ahora: si cambió de cuenta, cambia de dueño.
    await q(`insert into push_subscriptions (endpoint, user_id, p256dh, auth, user_agent) values ($1,$2,$3,$4,$5)
             on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent`,
      [s!.endpoint, user.id, p256dh, auth, request.headers.get('user-agent')?.slice(0, 300) ?? null])
    return json({ ok: true })
  } catch (e) {
    console.error('[api/push]', e)
    return json({ error: 'No se pudo guardar' }, 500)
  }
}
