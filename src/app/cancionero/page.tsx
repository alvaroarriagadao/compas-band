'use client'

import { Suspense } from 'react'
import { Inconsolata } from 'next/font/google'
import { Cancionero } from '@/components/cancionero/Cancionero'

// Monoespaciada angosta: caben más caracteres por línea, así la letra se ve más grande en el teléfono.
const sheetFont = Inconsolata({ subsets: ['latin', 'latin-ext'], display: 'swap', variable: '--font-sheet' })

// Una sola ruta para la lista y la lectura (?c=<id>): así toda la sección carga sin conexión desde la misma página.
export default function CancioneroPage() {
  return (
    <div className={sheetFont.variable}>
      <Suspense fallback={<div className="min-h-screen flex items-center justify-center"><div className="w-7 h-7 rounded-full border-2 animate-spin" style={{ borderColor: 'var(--border)', borderTopColor: 'var(--accent)' }} /></div>}>
        <Cancionero />
      </Suspense>
    </div>
  )
}
