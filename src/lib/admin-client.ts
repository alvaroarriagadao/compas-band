'use client'

import { useEffect, useSyncExternalStore } from 'react'
import { isAdminEmail } from './admin'

const FLAG = 'compas-cancionero-en-app'

/** Sin sesión a la vista (sin señal): ¿este dispositivo es de quien administra? */
export const cancioneroRemembered = () => { try { return localStorage.getItem(FLAG) === '1' } catch { return false } }

/**
 * ¿Se ofrece el cancionero dentro de la app en este dispositivo? Solo a la cuenta que administra.
 * Se recuerda en el dispositivo para que siga a mano sin señal, cuando no se puede consultar la sesión.
 */
const never = () => () => {}

export function useCancioneroInApp(user: { email: string } | null): boolean {
  const remembered = useSyncExternalStore(never, cancioneroRemembered, () => false)
  const email = user?.email
  useEffect(() => {
    if (!email) return
    try {
      if (isAdminEmail(email)) localStorage.setItem(FLAG, '1')
      else localStorage.removeItem(FLAG)
    } catch { /* modo privado */ }
  }, [email])
  return email ? isAdminEmail(email) : remembered
}
