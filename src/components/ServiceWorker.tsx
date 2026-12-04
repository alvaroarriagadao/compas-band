'use client'

import { useEffect } from 'react'

export function ServiceWorker() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .catch(() => {/* silently fail in dev */})
    // Con conexión, refresca la copia del cancionero que se usa cuando no hay señal.
    if (navigator.onLine) {
      navigator.serviceWorker.ready
        .then(reg => reg.active?.postMessage({ type: 'warm' }))
        .catch(() => {})
    }
  }, [])

  return null
}
