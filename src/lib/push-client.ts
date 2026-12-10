'use client'

import { useSyncExternalStore } from 'react'

/**
 * Avisos push en este dispositivo.
 * - unsupported: el navegador no los tiene.
 * - needs-install: iPhone/iPad sin la app en la pantalla de inicio (Apple solo los permite instalada).
 * - blocked: la persona los bloqueó en los ajustes del navegador.
 */
export type PushStatus = 'loading' | 'unsupported' | 'needs-install' | 'off' | 'on' | 'blocked'

const KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || ''
let status: PushStatus = 'loading'
let busy = false
let started = false
const listeners = new Set<() => void>()
const emit = () => listeners.forEach(l => l())
const set = (s: PushStatus) => { status = s; emit() }

function keyBytes(base64url: string) {
  const b64 = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(b64)
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

const post = (body: unknown) =>
  fetch('/api/push', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

async function refresh() {
  if (!KEY || typeof window === 'undefined') return set('unsupported')
  const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return set(ios && !standalone ? 'needs-install' : 'unsupported')
  }
  if (Notification.permission === 'denied') return set('blocked')
  try {
    const reg = await navigator.serviceWorker.ready
    const sub = await reg.pushManager.getSubscription()
    if (sub && Notification.permission === 'granted') {
      set('on')
      // Reafirma la suscripción: si se cambió de cuenta en este dispositivo, los avisos siguen a la cuenta actual.
      post({ subscription: sub.toJSON() }).catch(() => {})
    } else set('off')
  } catch { set('unsupported') }
}

/** Debe llamarse desde un toque de la persona: el navegador solo pregunta el permiso así. */
export async function enablePush(): Promise<string | null> {
  if (busy) return null
  busy = true; emit()
  try {
    const permission = await Notification.requestPermission()
    if (permission !== 'granted') { set(permission === 'denied' ? 'blocked' : 'off'); return null }
    const reg = await navigator.serviceWorker.ready
    const sub = (await reg.pushManager.getSubscription())
      ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(KEY) }))
    const res = await post({ subscription: sub.toJSON() })
    if (!res.ok) throw new Error('No se pudo guardar')
    set('on')
    post({ action: 'test' }).catch(() => {})
    return null
  } catch {
    await refresh()
    return 'No se pudieron activar los avisos. Revisa tu conexión y vuelve a probar.'
  } finally { busy = false; emit() }
}

export async function disablePush() {
  if (busy) return
  busy = true; emit()
  try {
    const reg = await navigator.serviceWorker.ready
    const sub = await reg.pushManager.getSubscription()
    if (sub) {
      await post({ action: 'unsubscribe', endpoint: sub.endpoint }).catch(() => {})
      await sub.unsubscribe()
    }
    set('off')
  } catch { await refresh() } finally { busy = false; emit() }
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  if (!started) { started = true; refresh() }
  return () => { listeners.delete(l) }
}

export function usePush(): { status: PushStatus; busy: boolean } {
  const s = useSyncExternalStore(subscribe, () => status, () => 'loading' as PushStatus)
  const b = useSyncExternalStore(subscribe, () => busy, () => false)
  return { status: s, busy: b }
}
