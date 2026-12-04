'use client'

import { createContext, useContext, type ReactNode } from 'react'
import { authClient } from '@/lib/auth-client'
import type { AuthUser } from '@/lib/auth'

interface AuthContextType {
  user: AuthUser | null
  loading: boolean
  /** No se pudo consultar la sesión (sin señal o servidor caído): no significa que no haya sesión. */
  unreachable: boolean
}

const AuthContext = createContext<AuthContextType>({ user: null, loading: true, unreachable: false })

export function AuthProvider({ children }: { children: ReactNode }) {
  const { data, isPending, error } = authClient.useSession()
  const u = data?.user
  const user: AuthUser | null = u ? { id: u.id, email: u.email, name: u.name } : null
  return (
    <AuthContext.Provider value={{ user, loading: isPending, unreachable: !user && !!error }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
