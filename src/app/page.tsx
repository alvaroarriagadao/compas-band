'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Plus, LogOut, Users, KeyRound, X, Eye, EyeOff, ShieldCheck, ChevronRight } from 'lucide-react'
import { PWAInstallButton } from '@/components/PWAInstall'
import { FirstTimeNameModal } from '@/components/FirstTimeNameModal'
import { BandFolder, type FolderStats } from '@/components/BandFolder'
import { db } from '@/lib/db'
import { signOut, changePassword, generateAccessCode, slugify } from '@/lib/auth'
import { useAuth } from '@/contexts/AuthContext'
import { useCancionero } from '@/lib/cancionero-store'
import type { Project } from '@/lib/database.types'

const ADMIN_EMAIL = 'alvaro.arriagada101@gmail.com'

export default function HomePage() {
  const router = useRouter()
  const { user, loading, unreachable } = useAuth()
  const cancionero = useCancionero()
  const [projects, setProjects] = useState<Project[]>([])
  const [folderStats, setFolderStats] = useState<Record<string, FolderStats>>({})
  const [showChangePassword, setShowChangePassword] = useState(false)
  const [profile, setProfile] = useState<{ display_name: string | null; is_active: boolean } | null>(null)
  const [profileLoaded, setProfileLoaded] = useState(false)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [pwError, setPwError] = useState('')
  const [pwSuccess, setPwSuccess] = useState(false)
  const [pwSaving, setPwSaving] = useState(false)
  const [fetching, setFetching] = useState(true)
  const [showNew, setShowNew] = useState(false)
  const [newName, setNewName] = useState('')
  const [newDesc, setNewDesc] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (loading || user) return
    // Sin señal no se puede iniciar sesión, pero el cancionero guardado en el teléfono sí funciona.
    if (unreachable || !navigator.onLine) window.location.replace('/cancionero')
    else router.replace('/login')
  }, [user, loading, unreachable, router])

  useEffect(() => {
    if (user) { loadProfile(); loadProjects() }
  }, [user]) // eslint-disable-line

  async function loadProfile() {
    const { data } = await db.from('profiles').select('display_name, is_active').eq('id', user!.id).single()
    setProfile(data || { display_name: null, is_active: true })
    setProfileLoaded(true)
  }

  async function loadProjects() {
    if (!user) return

    // Get owned + member projects
    const [owned, memberships] = await Promise.all([
      db.from('projects').select('*').eq('owner_id', user.id).order('created_at', { ascending: false }),
      db.from('project_members').select('project_id').eq('user_id', user.id),
    ])

    const memberIds = (memberships.data || []).map((m: { project_id: string }) => m.project_id)
    let allProjects = owned.data || []

    if (memberIds.length > 0) {
      const { data: memberProjects } = await db
        .from('projects')
        .select('*')
        .in('id', memberIds)
        .neq('owner_id', user.id)
      allProjects = [...allProjects, ...(memberProjects || [])]
    }

    setProjects(allProjects)
    setFetching(false)
    loadFolderStats(allProjects.map((p: Project) => p.id))
  }

  /** Lo que se ve dentro de cada carpeta: canciones (con títulos), setlists y ensayos. */
  async function loadFolderStats(ids: string[]) {
    if (!ids.length) return
    const [songsRes, setlistsRes, rehearsalsRes] = await Promise.all([
      db.from('songs').select('project_id, title').in('project_id', ids).order('song_order'),
      db.from('setlists').select('project_id').in('project_id', ids),
      db.from('rehearsals').select('project_id').in('project_id', ids),
    ])
    const stats: Record<string, FolderStats> = Object.fromEntries(ids.map(id => [id, { songs: 0, setlists: 0, rehearsals: 0, titles: [] as string[] }]))
    for (const s of (songsRes.data || []) as { project_id: string; title: string }[]) { stats[s.project_id].songs++; if (stats[s.project_id].titles.length < 3) stats[s.project_id].titles.push(s.title) }
    for (const s of (setlistsRes.data || []) as { project_id: string }[]) stats[s.project_id].setlists++
    for (const r of (rehearsalsRes.data || []) as { project_id: string }[]) stats[r.project_id].rehearsals++
    setFolderStats(stats)
  }

  async function createProject() {
    if (!newName.trim() || !user) return
    setSaving(true)
    const slug = slugify(newName)
    const code = generateAccessCode()
    const { data } = await db
      .from('projects')
      .insert({
        name: newName.trim(),
        description: newDesc.trim() || null,
        owner_id: user.id,
        slug,
        access_code: code,
      })
      .select().single()
    if (data) setProjects([data, ...projects])
    setNewName(''); setNewDesc(''); setShowNew(false); setSaving(false)
  }

  async function handleSignOut() {
    await signOut()
    router.replace('/login')
  }

  async function handleChangePassword() {
    setPwError('')
    if (!currentPassword) { setPwError('Ingresa tu contraseña actual'); return }
    if (newPassword.length < 8) { setPwError('Mínimo 8 caracteres'); return }
    if (newPassword !== confirmPassword) { setPwError('Las contraseñas no coinciden'); return }
    setPwSaving(true)
    const { error } = await changePassword(currentPassword, newPassword)
    if (error) setPwError(error.code === 'INVALID_PASSWORD' || error.message.toLowerCase().includes('invalid password') ? 'La contraseña actual no es correcta' : error.message)
    else { setPwSuccess(true); setTimeout(() => { setShowChangePassword(false); setPwSuccess(false); setCurrentPassword(''); setNewPassword(''); setConfirmPassword('') }, 1800) }
    setPwSaving(false)
  }

  if (loading || (!user && !loading)) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-7 h-7 rounded-full border-2 animate-spin" style={{ borderColor: 'var(--border)', borderTopColor: 'var(--accent)' }} />
      </div>
    )
  }

  // Blocked user
  if (profileLoaded && profile && !profile.is_active) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-6 text-center gap-5" style={{ background: 'var(--bg-base)' }}>
        <div className="text-5xl">🔒</div>
        <div>
          <h2 className="text-lg font-bold mb-1" style={{ color: 'var(--text-primary)' }}>Cuenta desactivada</h2>
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Tu acceso a Compás ha sido desactivado.<br />Contacta al administrador para más información.
          </p>
        </div>
        <button onClick={handleSignOut} className="px-5 py-2.5 rounded-xl text-sm font-bold"
          style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--text-secondary)' }}>
          Cerrar sesión
        </button>
      </div>
    )
  }

  return (
    <div className="min-h-screen px-4 py-8 max-w-xl mx-auto">
      {/* First-time name modal */}
      {profileLoaded && profile && !profile.display_name && user && (
        <FirstTimeNameModal
          userId={user.id}
          email={user.email || ''}
          onSaved={name => setProfile(p => p ? { ...p, display_name: name } : p)}
        />
      )}

      {/* Header */}
      <div className="flex items-center justify-between mb-10 fade-in">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl flex items-center justify-center flex-shrink-0" style={{ background: 'linear-gradient(135deg, #f59e0b, #d97706)', boxShadow: '0 0 24px rgba(245,158,11,0.3)' }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="#000">
              <path d="M9 3v11.55A4 4 0 1 0 11 18V7h6V3H9z"/>
            </svg>
          </div>
          <div>
            <h1 className="text-2xl font-black tracking-tight leading-none" style={{ color: 'var(--text-primary)' }}>Compás</h1>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              {profile?.display_name || user?.email}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <PWAInstallButton />
          {user?.email === ADMIN_EMAIL && (
            <Link href="/admin"
              className="p-2.5 rounded-xl transition-colors"
              style={{ color: 'var(--accent)' }}
              title="Panel de administración"
            ><ShieldCheck size={15} /></Link>
          )}
          <button onClick={() => setShowChangePassword(true)} className="p-2.5 rounded-xl transition-colors" style={{ color: 'var(--text-muted)' }}
            onMouseEnter={e => (e.currentTarget as HTMLElement).style.color = 'var(--text-primary)'}
            onMouseLeave={e => (e.currentTarget as HTMLElement).style.color = 'var(--text-muted)'}
            title="Cambiar contraseña"
          ><KeyRound size={15} /></button>
          <button onClick={handleSignOut} className="p-2.5 rounded-xl transition-colors" style={{ color: 'var(--text-muted)' }}
            onMouseEnter={e => (e.currentTarget as HTMLElement).style.color = 'var(--text-primary)'}
            onMouseLeave={e => (e.currentTarget as HTMLElement).style.color = 'var(--text-muted)'}
            title="Cerrar sesión"
          ><LogOut size={15} /></button>
        </div>
      </div>

      {/* Cancionero: letras con acordes, disponible sin conexión */}
      {/* <a> y no <Link>: una carga completa abre aunque no haya señal */}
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

      {/* New project */}
      {!showNew ? (
        <div className="flex gap-2 mb-6">
          <button
            onClick={() => setShowNew(true)}
            className="flex-1 flex items-center justify-center gap-2 py-3 rounded-2xl border-2 border-dashed text-sm font-medium transition-all duration-200"
            style={{ borderColor: 'var(--border-bright)', color: 'var(--text-secondary)' }}
            onMouseEnter={e => { (e.currentTarget as HTMLElement).style.borderColor = 'var(--accent)'; (e.currentTarget as HTMLElement).style.color = 'var(--accent)' }}
            onMouseLeave={e => { (e.currentTarget as HTMLElement).style.borderColor = 'var(--border-bright)'; (e.currentTarget as HTMLElement).style.color = 'var(--text-secondary)' }}
          ><Plus size={15} /> Nuevo Proyecto</button>
          <Link href="/join"
            className="flex items-center gap-1.5 px-4 py-3 rounded-2xl text-sm font-medium transition-all"
            style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--text-secondary)' }}
            onMouseEnter={e => (e.currentTarget as HTMLElement).style.borderColor = 'var(--border-bright)'}
            onMouseLeave={e => (e.currentTarget as HTMLElement).style.borderColor = 'var(--border)'}
          >
            <Users size={14} /> Unirse
          </Link>
        </div>
      ) : (
        <div className="rounded-2xl p-5 mb-6 fade-in" style={{ background: 'var(--bg-card)', border: '1px solid var(--border-bright)' }}>
          <p className="text-xs font-bold uppercase tracking-widest mb-3" style={{ color: 'var(--accent)' }}>Nuevo proyecto</p>
          <input autoFocus type="text" placeholder="Nombre del proyecto"
            value={newName} onChange={e => setNewName(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') createProject(); if (e.key === 'Escape') setShowNew(false) }}
            className="w-full px-4 py-3 rounded-xl text-sm mb-3 outline-none"
            style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', color: 'var(--text-primary)' }}
          />
          <input type="text" placeholder="Descripción (opcional)"
            value={newDesc} onChange={e => setNewDesc(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') createProject(); if (e.key === 'Escape') setShowNew(false) }}
            className="w-full px-4 py-3 rounded-xl text-sm mb-4 outline-none"
            style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', color: 'var(--text-primary)' }}
          />
          <div className="flex gap-2">
            <button onClick={createProject} disabled={saving || !newName.trim()}
              className="flex-1 py-2.5 rounded-xl text-sm font-bold"
              style={{ background: 'var(--accent)', color: '#000', opacity: (!newName.trim() || saving) ? 0.5 : 1 }}>
              {saving ? 'Creando...' : 'Crear proyecto'}
            </button>
            <button onClick={() => { setShowNew(false); setNewName(''); setNewDesc('') }}
              className="px-4 py-2.5 rounded-xl text-sm"
              style={{ background: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Projects */}
      {fetching ? (
        <div className="flex justify-center py-16">
          <div className="w-7 h-7 rounded-full border-2 animate-spin" style={{ borderColor: 'var(--border)', borderTopColor: 'var(--accent)' }} />
        </div>
      ) : projects.length === 0 ? (
        <div className="text-center py-20 fade-in">
          <div className="text-6xl mb-4">🎸</div>
          <p className="font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>Aún no tienes proyectos</p>
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Crea uno o únete con un código de banda</p>
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {projects.map((project, i) => (
            <BandFolder key={project.id} project={project} stats={folderStats[project.id]} collaborator={project.owner_id !== user?.id} index={i} />
          ))}
        </div>
      )}

      <p className="mt-10 text-xs text-center pb-4" style={{ color: 'var(--text-muted)' }}>
        © {new Date().getFullYear()} Álvaro Arriagada Ortega. Todos los derechos reservados.
      </p>

      {/* Change password modal */}
      {showChangePassword && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center px-4"
          style={{ background: 'rgba(0,0,0,0.7)', backdropFilter: 'blur(8px)' }}
          onClick={e => { if (e.target === e.currentTarget) { setShowChangePassword(false); setPwError('') } }}
        >
          <div className="w-full max-w-sm rounded-3xl p-6 fade-in" style={{ background: 'var(--bg-card)', border: '1px solid var(--border-bright)' }}>
            <div className="flex items-center justify-between mb-5">
              <h2 className="font-bold" style={{ color: 'var(--text-primary)' }}>Cambiar contraseña</h2>
              <button onClick={() => { setShowChangePassword(false); setPwError('') }} style={{ color: 'var(--text-muted)' }}><X size={18} /></button>
            </div>

            {pwSuccess ? (
              <div className="text-center py-4">
                <div className="text-4xl mb-2">✅</div>
                <p className="font-semibold" style={{ color: 'var(--green)' }}>Contraseña actualizada</p>
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <label className="text-xs font-semibold block mb-1.5" style={{ color: 'var(--text-muted)' }}>Contraseña actual</label>
                  <input
                    type={showPw ? 'text' : 'password'}
                    value={currentPassword}
                    onChange={e => setCurrentPassword(e.target.value)}
                    placeholder="Tu contraseña actual"
                    className="w-full px-4 py-3 rounded-xl text-sm outline-none"
                    style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', color: 'var(--text-primary)' }}
                    onFocus={e => (e.currentTarget as HTMLElement).style.borderColor = 'var(--accent)'}
                    onBlur={e => (e.currentTarget as HTMLElement).style.borderColor = 'var(--border)'}
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1.5" style={{ color: 'var(--text-muted)' }}>Nueva contraseña</label>
                  <div className="relative">
                    <input
                      type={showPw ? 'text' : 'password'}
                      minLength={8}
                      value={newPassword}
                      onChange={e => setNewPassword(e.target.value)}
                      placeholder="Mínimo 8 caracteres"
                      className="w-full px-4 py-3 rounded-xl text-sm outline-none pr-11"
                      style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', color: 'var(--text-primary)' }}
                      onFocus={e => (e.currentTarget as HTMLElement).style.borderColor = 'var(--accent)'}
                      onBlur={e => (e.currentTarget as HTMLElement).style.borderColor = 'var(--border)'}
                    />
                    <button type="button" onClick={() => setShowPw(!showPw)} className="absolute right-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }}>
                      {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="text-xs font-semibold block mb-1.5" style={{ color: 'var(--text-muted)' }}>Confirmar contraseña</label>
                  <input
                    type={showPw ? 'text' : 'password'}
                    minLength={8}
                    value={confirmPassword}
                    onChange={e => setConfirmPassword(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') handleChangePassword() }}
                    placeholder="Repite la contraseña"
                    className="w-full px-4 py-3 rounded-xl text-sm outline-none"
                    style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', color: 'var(--text-primary)' }}
                    onFocus={e => (e.currentTarget as HTMLElement).style.borderColor = 'var(--accent)'}
                    onBlur={e => (e.currentTarget as HTMLElement).style.borderColor = 'var(--border)'}
                  />
                </div>
                {pwError && (
                  <p className="text-xs" style={{ color: 'var(--red)' }}>{pwError}</p>
                )}
                <button
                  onClick={handleChangePassword}
                  disabled={pwSaving || !currentPassword || !newPassword || !confirmPassword}
                  className="w-full py-3 rounded-xl text-sm font-bold mt-1"
                  style={{ background: 'var(--accent)', color: '#000', opacity: (pwSaving || !currentPassword || !newPassword || !confirmPassword) ? 0.5 : 1 }}
                >
                  {pwSaving ? 'Guardando...' : 'Cambiar contraseña'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
