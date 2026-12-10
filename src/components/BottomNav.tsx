'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Music2, CalendarDays, BookOpenText } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useCancioneroInApp } from '@/lib/admin-client'

export function BottomNav() {
  const path = usePathname()
  const { user } = useAuth()
  // El cancionero es público por enlace, pero dentro de la app solo se le ofrece a quien la administra.
  const showCancionero = useCancioneroInApp(user)
  const isLogin = path === '/login' || path === '/join' || path.startsWith('/entrar')
  if (isLogin) return null

  const tabs: { href: string; icon: typeof Music2; label: string; active: boolean; offline?: boolean }[] = [
    { href: '/', icon: Music2, label: 'Proyectos', active: path === '/' },
    ...(showCancionero ? [{ href: '/cancionero', icon: BookOpenText, label: 'Cancionero', active: path.startsWith('/cancionero'), offline: true }] : []),
    { href: '/calendar', icon: CalendarDays, label: 'Calendario', active: path.startsWith('/calendar') },
  ]

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-30 flex"
      style={{
        background: 'rgba(10,10,18,0.97)',
        borderTop: '1px solid var(--border)',
        backdropFilter: 'blur(16px)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      {tabs.map(tab => {
        const Icon = tab.icon
        const style = { color: tab.active ? 'var(--accent)' : 'var(--text-muted)' }
        const className = 'relative flex-1 flex flex-col items-center justify-center py-3 gap-1 transition-all'
        const content = (
          <>
            <Icon size={20} strokeWidth={tab.active ? 2.5 : 1.8} />
            <span style={{ fontSize: 10, fontWeight: tab.active ? 700 : 500 }}>{tab.label}</span>
            {tab.active && (
              <div className="absolute top-0" style={{ width: 32, height: 2, background: 'var(--accent)', borderRadius: '0 0 2px 2px' }} />
            )}
          </>
        )
        // El cancionero se abre con una carga completa: así el service worker lo entrega aunque no haya señal.
        if (tab.offline) {
          return <a key={tab.href} href={tab.href} className={className} style={style}>{content}</a>
        }
        return <Link key={tab.href} href={tab.href} className={className} style={style}>{content}</Link>
      })}
    </nav>
  )
}
