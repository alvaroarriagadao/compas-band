import { NextResponse } from 'next/server'
import { cancioneroAccess } from '@/lib/cancionero-access'
import { searchLaCuerda, ImportError, type SearchResult } from '@/lib/lacuerda'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

// Las mismas búsquedas se repiten mucho mientras alguien escribe: se guardan unos minutos.
const recent = new Map<string, { at: number; results: SearchResult[] }>()
const TTL = 10 * 60_000

/** GET /api/cancionero/search?q=tren al sur → { results: [{ title, artist, url, chordVersions }] } */
export async function GET(request: Request) {
  if ((await cancioneroAccess(request)).kind === 'reader') return NextResponse.json({ error: 'Escribe la contraseña del cancionero para buscar canciones' }, { status: 401 })
  const q = (new URL(request.url).searchParams.get('q') || '').replace(/\s+/g, ' ').trim().slice(0, 80)
  const key = q.toLowerCase()
  try {
    let hit = recent.get(key)
    if (!hit || Date.now() - hit.at > TTL) {
      hit = { at: Date.now(), results: await searchLaCuerda(q) }
      if (recent.size > 200) recent.clear()
      recent.set(key, hit)
    }
    return NextResponse.json({ results: hit.results }, { headers: { 'cache-control': 'private, max-age=300' } })
  } catch (e) {
    if (e instanceof ImportError) return NextResponse.json({ error: e.message }, { status: e.status })
    console.error('[api/cancionero/search]', (e as Error).message)
    return NextResponse.json({ error: 'No se pudo buscar en LaCuerda' }, { status: 500 })
  }
}
