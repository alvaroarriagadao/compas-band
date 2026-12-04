import { NextResponse } from 'next/server'
import { getServerUser } from '@/lib/auth-server'
import { importFromLaCuerda, ImportError } from '@/lib/lacuerda'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

/**
 * Descarga una canción de LaCuerda (el navegador no puede por CORS) y devuelve { title, artist, text }.
 * Solo acepta lacuerda.net y subdominios, y requiere sesión: no es un proxy abierto.
 */
export async function POST(request: Request) {
  const user = await getServerUser()
  if (!user) return NextResponse.json({ error: 'Inicia sesión para importar canciones' }, { status: 401 })
  let url = ''
  try { url = String((await request.json())?.url ?? '') } catch { /* cuerpo vacío o inválido */ }
  try {
    const song = await importFromLaCuerda(url)
    return NextResponse.json(song, { headers: { 'cache-control': 'no-store' } })
  } catch (e) {
    if (e instanceof ImportError) return NextResponse.json({ error: e.message }, { status: e.status })
    console.error('[api/cancionero/import]', (e as Error).message)
    return NextResponse.json({ error: 'No se pudo importar la canción' }, { status: 500 })
  }
}
