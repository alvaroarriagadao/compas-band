import { NextResponse } from 'next/server'
import { neon } from '@neondatabase/serverless'
import { cancioneroAccess, PUBLIC_OWNER } from '@/lib/cancionero-access'
import { listAllSongs, upsertSong, upsertSongShared, deleteSong, deleteSongShared, setFavorite, type Row } from '@/lib/cancionero-sql'
import { normalizeBody } from '@/lib/chords'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

let client: ReturnType<typeof neon> | null = null
function sql() {
  if (!client) {
    const url = process.env.DATABASE_URL
    if (!url) throw new Error('DATABASE_URL no configurado')
    client = neon(url)
  }
  return client
}
const q = (text: string, params: unknown[] = []) => sql().query(text, params) as Promise<Row[]>

const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
const fail = (status: number, error: string) => NextResponse.json({ error }, { status, headers: { 'cache-control': 'no-store' } })

/** El cancionero es público para leer: todas las canciones, y si quien pregunta puede editar. */
export async function GET(request: Request) {
  try {
    const who = await cancioneroAccess(request)
    const me = who.kind === 'user' ? who.id : PUBLIC_OWNER
    return NextResponse.json({ me, canEdit: who.kind !== 'reader', songs: await listAllSongs(q, who.kind === 'user' ? who.id : null) }, { headers: { 'cache-control': 'no-store' } })
  } catch (e) {
    console.error('[api/cancionero]', (e as Error).message)
    return fail(500, 'No se pudo cargar el cancionero')
  }
}

/** { action: 'upsert', song }, { action: 'delete', id } o { action: 'favorite', id, on } */
export async function POST(request: Request) {
  const who = await cancioneroAccess(request)
  if (who.kind === 'reader') return fail(401, 'Escribe la contraseña del cancionero para hacer cambios')
  const user = who.kind === 'user' ? who : null
  let body: Row
  try { body = await request.json() } catch { return fail(400, 'JSON inválido') }

  try {
    if (body.action === 'delete') {
      if (!isUuid(body.id)) return fail(400, 'Canción inválida')
      // Con sesión borra lo de su banda; lo demás (canciones agregadas con la contraseña) se trata como compartido.
      if (!user || !(await deleteSong(q, user.id, body.id))) await deleteSongShared(q, body.id)
      return NextResponse.json({ ok: true })
    }
    if (body.action === 'favorite') {
      if (!isUuid(body.id)) return fail(400, 'Canción inválida')
      if (user) await setFavorite(q, user.id, body.id, body.on === true)   // sin cuenta, la estrella vive solo en el teléfono
      return NextResponse.json({ ok: true })
    }
    if (body.action === 'upsert') {
      const s = (body.song ?? {}) as Row
      if (!isUuid(s.id)) return fail(400, 'Canción inválida')
      const title = String(s.title ?? '').trim().slice(0, 200)
      if (!title) return fail(400, 'La canción necesita un título')
      const text = normalizeBody(String(s.body ?? ''))
      if (text.length > 100_000) return fail(400, 'La canción es demasiado larga')
      const when = new Date(String(s.updated_at ?? ''))
      const input = {
        id: s.id, title, artist: String(s.artist ?? '').trim().slice(0, 200), body: text,
        source_url: s.source_url ? String(s.source_url).slice(0, 500) : null,
        updated_at: (Number.isNaN(when.getTime()) ? new Date() : when).toISOString(),
      }
      const applied = (user && await upsertSong(q, user.id, input)) || await upsertSongShared(q, user?.id ?? PUBLIC_OWNER, input)
      return NextResponse.json({ ok: true, applied })
    }
    return fail(400, 'Acción desconocida')
  } catch (e) {
    console.error('[api/cancionero]', (e as Error).message)
    return fail(500, 'No se pudo guardar')
  }
}
