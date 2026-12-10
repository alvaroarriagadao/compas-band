import webpush from 'web-push'
import { q } from './pg'

export interface PushPayload { title: string; body: string; url: string; tag?: string }

let ready: boolean | null = null
function configure() {
  if (ready !== null) return ready
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  const priv = process.env.VAPID_PRIVATE_KEY
  ready = !!pub && !!priv
  if (ready) webpush.setVapidDetails('https://utils-band.vercel.app', pub!, priv!)
  return ready
}

/** Envía un aviso a los dispositivos de los usuarios indicados. Las suscripciones caducadas se borran. */
export async function pushToUsers(userIds: string[], payload: PushPayload) {
  if (!userIds.length || !configure()) return { sent: 0, removed: 0 }
  const subs = await q('select endpoint, p256dh, auth from push_subscriptions where user_id = any($1)', [userIds])
  let sent = 0
  const dead: string[] = []
  await Promise.all(subs.map(async s => {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint as string, keys: { p256dh: s.p256dh as string, auth: s.auth as string } },
        JSON.stringify(payload), { TTL: 60 * 60 * 24, urgency: 'normal' })
      sent++
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode
      if (status === 404 || status === 410) dead.push(s.endpoint as string)
      else console.error('[push]', status, (e as Error).message)
    }
  }))
  if (dead.length) await q('delete from push_subscriptions where endpoint = any($1)', [dead])
  return { sent, removed: dead.length }
}

/** Avisa a toda la banda (dueño e integrantes del proyecto) menos a quien hizo el cambio. */
export async function pushToProject(projectId: string, exceptUserId: string | null, build: (projectName: string) => PushPayload) {
  if (!configure()) return { sent: 0, removed: 0 }
  const rows = await q(
    `select pr.name, array(
       select distinct x.user_id from (
         select user_id from project_members where project_id = pr.id
         union select owner_id from projects where id = pr.id and owner_id is not null) x
       where x.user_id is not null and x.user_id <> coalesce($2, '')) as users
     from projects pr where pr.id = $1`, [projectId, exceptUserId])
  if (!rows[0]) return { sent: 0, removed: 0 }
  return pushToUsers(rows[0].users as string[], build(rows[0].name as string))
}
