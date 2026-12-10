'use client'

import { use, useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { signInWithAccessCode } from '@/lib/auth'

/** Enlace de acceso personal: abre la app con la sesión iniciada, sin contraseña. */
export default function EntrarPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params)
  const router = useRouter()
  const [error, setError] = useState('')
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    signInWithAccessCode(decodeURIComponent(code)).then(({ user, error }) => {
      if (user) router.replace('/')
      else setError(error?.message || 'No se pudo entrar con este enlace.')
    })
  }, [code, router])

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-6 text-center" style={{ background: 'var(--bg-base)' }}>
      {!error ? (
        <>
          <div className="w-7 h-7 rounded-full border-2 animate-spin mb-4" style={{ borderColor: 'var(--border)', borderTopColor: 'var(--accent)' }} />
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Entrando a Compás…</p>
        </>
      ) : (
        <div className="max-w-sm fade-in">
          <h1 className="text-lg font-bold mb-2" style={{ color: 'var(--text-primary)' }}>Este enlace ya no sirve</h1>
          <p className="text-sm mb-6 leading-relaxed" style={{ color: 'var(--text-muted)' }}>{error}</p>
          <Link href="/login" className="inline-block px-5 py-3 rounded-xl text-sm font-bold" style={{ background: 'var(--accent)', color: '#000' }}>
            Entrar de otra forma
          </Link>
        </div>
      )}
    </div>
  )
}
