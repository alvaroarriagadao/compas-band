import { NextResponse } from 'next/server'
import { cancioneroAccess } from '@/lib/cancionero-access'
import { listChordVersions, ImportError } from '@/lib/lacuerda'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

/** GET /api/cancionero/versions?url=… → versiones con letra y acordes de esa canción en LaCuerda. */
export async function GET(request: Request) {
  if ((await cancioneroAccess(request)).kind === 'reader') return NextResponse.json({ error: 'Escribe la contraseña del cancionero para ver otras versiones' }, { status: 401 })
  try {
    const versions = await listChordVersions(new URL(request.url).searchParams.get('url') || '')
    return NextResponse.json({ versions }, { headers: { 'cache-control': 'private, max-age=600' } })
  } catch (e) {
    if (e instanceof ImportError) return NextResponse.json({ error: e.message }, { status: e.status })
    console.error('[api/cancionero/versions]', (e as Error).message)
    return NextResponse.json({ error: 'No se pudieron consultar las versiones' }, { status: 500 })
  }
}
