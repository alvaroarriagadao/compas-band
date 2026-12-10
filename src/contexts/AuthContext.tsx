'use client'

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { authClient } from '@/lib/auth-client'
import { AUTH_CHANGED, rememberEmail, type AuthUser } from '@/lib/auth'

interface AuthContextType {
  user: AuthUser | null
  loading: boolean
  /** No se pudo consultar la sesión (sin señal o servidor caído): no significa que no haya sesión. */
  unreachable: boolean
}

const AuthContext = createContext<AuthContextType>({ user: null, loading: true, unreachable: false })

type Device = { state: 'checking' | 'ok' | 'failed'; user: AuthUser | null }

export function AuthProvider({ children }: { children: ReactNode }) {
  const { data, isPending, error } = authClient.useSession()
  const u = data?.user
  const sessionUser: AuthUser | null = u ? { id: u.id, email: u.email, name: u.name } : null
  const sessionId = sessionUser?.id ?? null

  // Dispositivo recordado: mantiene a la persona dentro aunque la sesión de 7 días haya caducado.
  const [device, setDevice] = useState<Device>({ state: 'checking', user: null })
  useEffect(() => {
    if (isPending) return
    let alive = true
    const check = () => {
      fetch('/api/me', { method: 'POST' })
        .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then(b => { if (alive) setDevice({ state: 'ok', user: b.user ?? null }) })
        .catch(() => { if (alive) setDevice(d => ({ state: 'failed', user: d.user })) })
    }
    check()
    window.addEventListener(AUTH_CHANGED, check)
    return () => { alive = false; window.removeEventListener(AUTH_CHANGED, check) }
  }, [isPending, sessionId])

  const user = sessionUser ?? device.user
  const email = user?.email
  useEffect(() => { if (email) rememberEmail(email) }, [email])

  const loading = isPending || (!sessionUser && device.state === 'checking')
  const unreachable = !user && (!!error || device.state === 'failed')
  return (
    <AuthContext.Provider value={{ user, loading, unreachable }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
