'use client'

import { ChevronRight } from 'lucide-react'
import { useCancionero } from '@/lib/cancionero-store'

/** Acceso al cancionero desde el inicio. Solo se muestra a quien administra la app. */
export function CancioneroHomeCard() {
  const cancionero = useCancionero()
  return (
    // <a> y no <Link>: una carga completa abre aunque no haya señal
    <a href="/cancionero" className="flex items-center gap-3.5 rounded-2xl p-3 mb-4 fade-in transition-colors"
      style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
      <span aria-hidden className="flex-none rounded-xl px-2.5 py-2" style={{ background: '#000', border: '1px solid var(--border)', fontFamily: 'ui-monospace, Menlo, Consolas, monospace', fontSize: 10, lineHeight: 1.35, whiteSpace: 'pre' }}>
        <b style={{ display: 'block', color: '#ffb224' }}>LAm    FA</b>
        <span style={{ display: 'block', color: '#fff' }}>que mis ojos</span>
        <b style={{ display: 'block', color: '#ffb224' }}>    DO   SOL</b>
        <span style={{ display: 'block', color: '#fff' }}>se despierten</span>
      </span>
      <span className="flex-1 min-w-0">
        <span className="block font-bold" style={{ color: 'var(--text-primary)' }}>Cancionero</span>
        <span className="block text-xs mt-0.5 leading-snug" style={{ color: 'var(--text-muted)' }}>
          {cancionero.ready && cancionero.songs.length > 0
            ? `${cancionero.songs.length} ${cancionero.songs.length === 1 ? 'canción' : 'canciones'} con letra y acordes, también sin señal`
            : 'Letras con acordes para tocar, también sin señal'}
        </span>
      </span>
      <ChevronRight size={18} style={{ color: 'var(--text-muted)', flex: 'none' }} />
    </a>
  )
}
