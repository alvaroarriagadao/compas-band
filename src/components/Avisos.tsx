'use client'

import { useState, useSyncExternalStore } from 'react'
import { Bell, BellRing, X } from 'lucide-react'
import { usePush, enablePush, disablePush } from '@/lib/push-client'

const HIDE = 'compas-avisos-ocultos'
const never = () => () => {}
const wasHidden = () => { try { return localStorage.getItem(HIDE) === '1' } catch { return false } }

/** Campana del encabezado: muestra si los avisos están activos en este dispositivo y permite cambiarlo. */
export function AvisosButton() {
  const { status, busy } = usePush()
  if (status !== 'on' && status !== 'off') return null
  const on = status === 'on'
  return (
    <button
      onClick={() => { if (on) { if (window.confirm('¿Dejar de recibir avisos en este dispositivo?')) disablePush() } else enablePush() }}
      disabled={busy} aria-pressed={on}
      title={on ? 'Avisos activos. Toca para desactivarlos' : 'Activar avisos'}
      aria-label={on ? 'Avisos activos. Desactivar' : 'Activar avisos'}
      className="p-2.5 rounded-xl transition-colors"
      style={{ color: on ? 'var(--accent)' : 'var(--text-muted)', opacity: busy ? 0.5 : 1 }}
    >{on ? <BellRing size={15} /> : <Bell size={15} />}</button>
  )
}

/** Invitación a activar los avisos. Desaparece cuando ya están activos o la persona la cierra. */
export function AvisosCard({ what = 'registre un gasto, un pago o un movimiento de la caja' }: { what?: string }) {
  const { status, busy } = usePush()
  const stored = useSyncExternalStore(never, wasHidden, () => true)
  const [closed, setClosed] = useState(false)
  const hidden = stored || closed
  const [error, setError] = useState('')
  if (hidden || status === 'loading' || status === 'unsupported' || status === 'on') return null

  const close = () => { setClosed(true); try { localStorage.setItem(HIDE, '1') } catch { /* modo privado */ } }
  return (
    <div className="flex items-start gap-3 rounded-2xl p-3.5 mb-4 fade-in" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
      <span className="flex-none w-9 h-9 rounded-xl flex items-center justify-center" style={{ background: 'rgba(245,158,11,0.12)', color: 'var(--accent)' }}>
        <Bell size={17} />
      </span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-bold" style={{ color: 'var(--text-primary)' }}>
          {status === 'blocked' ? 'Los avisos están bloqueados' : status === 'needs-install' ? 'Instala Compás para recibir avisos' : 'Entérate al tiro'}
        </p>
        <p className="text-xs mt-0.5 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          {status === 'blocked'
            ? 'Para recibirlos, permite las notificaciones de Compás en los ajustes de tu teléfono o navegador.'
            : status === 'needs-install'
            ? 'En iPhone los avisos solo llegan con la app instalada: toca Compartir y luego "Agregar a inicio". Después ábrela desde ahí y actívalos.'
            : `Recibe un aviso en este dispositivo cuando alguien de la banda ${what}.`}
        </p>
        {error && <p role="alert" className="text-xs mt-1.5" style={{ color: 'var(--red)' }}>{error}</p>}
        {status === 'off' && (
          <button onClick={async () => setError((await enablePush()) || '')} disabled={busy}
            className="mt-2.5 px-4 py-2 rounded-xl text-xs font-bold" style={{ background: 'var(--accent)', color: '#000', opacity: busy ? 0.6 : 1 }}>
            {busy ? 'Activando…' : 'Activar avisos'}
          </button>
        )}
      </div>
      <button onClick={close} aria-label="Cerrar" className="flex-none p-1.5 -m-1 rounded-lg" style={{ color: 'var(--text-muted)' }}><X size={15} /></button>
    </div>
  )
}
