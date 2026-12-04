'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { Search, X, Plus, Check, LoaderCircle, WifiOff, Link2, RefreshCw, CloudUpload, CircleCheck, ClipboardPaste, ExternalLink, Star } from 'lucide-react'
import {
  type CancioneroSong, type LaCuerdaResult, type SongDraft, CancioneroError,
  useCancionero, saveSong, removeSong, importSong, searchLaCuerda, findByCover, sync, toggleFavorite, unlock,
} from '@/lib/cancionero-store'
import { SongReader } from './SongReader'
import { SongEditor } from './SongEditor'

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
const looksLikeUrl = (s: string) => /^https?:\/\//i.test(s.trim()) || /^(?:[\w-]+\.)*(?:lacuerda\.net|cifraclub\.com(?:\.br)?)\//i.test(s.trim())
const withScheme = (s: string) => /^https?:\/\//i.test(s.trim()) ? s.trim() : `https://${s.trim()}`

/** Sitio de un enlace que no es LaCuerda (el único que el servidor puede descargar), o null. */
function otherSite(url: string): { name: string; title: string; artist: string } | null {
  try {
    const u = new URL(withScheme(url))
    const host = u.hostname.toLowerCase().replace(/^www\./, '')
    if (host === 'lacuerda.net' || host.endsWith('.lacuerda.net')) return null
    const words = (slug = '') => decodeURIComponent(slug).replace(/\.html?$/i, '').replace(/[-_]+/g, ' ').trim().replace(/(^|\s)(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())
    if (/(^|\.)cifraclub\.com(\.br)?$/.test(host)) {
      // cifraclub.com/<artista>/<canción>/[simplificada.html]
      const [artist, song] = u.pathname.split('/').filter(Boolean)
      return { name: 'Cifra Club', artist: words(artist), title: words(song) }
    }
    return { name: host, title: '', artist: '' }
  } catch { return null }
}

interface Editing { draft: SongDraft; isNew: boolean }
interface Remote { q: string; results: LaCuerdaResult[]; error: string }

export function Cancionero() {
  const { ready, songs, pending, status, online, readOnly } = useCancionero()
  const openId = useSearchParams().get('c')
  const [query, setQuery] = useState('')
  const [remote, setRemote] = useState<Remote>({ q: '', results: [], error: '' })
  const [busy, setBusy] = useState<string | null>(null)        // enlace que se está importando
  const [failure, setFailure] = useState<{ message: string; url: string; site?: string } | null>(null)
  const [notice, setNotice] = useState('')
  const [editing, setEditing] = useState<Editing | null>(null)
  const pushed = useRef(0)
  const inputRef = useRef<HTMLInputElement>(null)

  const current = openId ? songs.find(s => s.id === openId) : undefined
  const q = query.replace(/\s+/g, ' ').trim()
  const isUrl = looksLikeUrl(q)
  const signedOut = readOnly || status === 'auth'
  const searchable = !isUrl && plain(q).length >= 3 && online && !signedOut

  // ---- navegación dentro de la misma página: ?c=<id> abre una canción ----
  function open(id: string) {
    pushed.current++
    window.history.pushState(null, '', `?c=${id}`)
  }
  function close() {
    if (pushed.current > 0) { pushed.current--; window.history.back() }
    else window.history.replaceState(null, '', window.location.pathname)
  }
  useEffect(() => {
    const onPop = () => { pushed.current = Math.max(0, pushed.current - 1) }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  // enlace a una canción que ya no existe: se vuelve a la lista
  useEffect(() => {
    if (ready && openId && !current && !editing) window.history.replaceState(null, '', window.location.pathname)
  }, [ready, openId, current, editing])

  // ---- búsqueda en LaCuerda mientras se escribe ----
  useEffect(() => {
    if (!searchable) return
    const ctrl = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const results = await searchLaCuerda(q, ctrl.signal)
        setRemote({ q, results, error: '' })
      } catch (e) {
        if (ctrl.signal.aborted) return
        setRemote({ q, results: [], error: e instanceof Error ? e.message : 'No se pudo buscar en LaCuerda' })
      }
    }, 550)
    return () => { clearTimeout(timer); ctrl.abort() }
  }, [q, searchable])

  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(''), 3200)
    return () => clearTimeout(t)
  }, [notice])

  const filtered = useMemo(() => {
    const words = !q || isUrl ? [] : plain(q).split(' ')
    const match = songs.filter(s => { const hay = plain(`${s.title} ${s.artist}`); return words.every(w => hay.includes(w)) })
    // Las favoritas van primero; dentro de cada grupo se mantiene el orden por título.
    return [...match.filter(s => s.favorite), ...match.filter(s => !s.favorite)]
  }, [songs, q, isUrl])

  // ---- acciones ----
  async function importUrl(url: string, thenOpen: boolean) {
    if (busy) return
    if (signedOut) { setNotice('Escribe la contraseña del cancionero para agregar canciones'); return }
    const site = otherSite(url)
    if (site) {
      // Solo LaCuerda deja descargar sus canciones desde el servidor; del resto se copia y se pega.
      setFailure({ url: withScheme(url), site: site.name, message: `${site.name} no permite descargar sus canciones desde otra aplicación.` })
      return
    }
    setBusy(url); setFailure(null)
    try {
      const { song, existed } = await importSong(url)
      if (thenOpen) { if (isUrl) setQuery(''); open(song.id) }
      else setNotice(existed ? `Ya tenías “${song.title}”` : `“${song.title}” quedó en tu cancionero`)
    } catch (e) {
      const err = e instanceof CancioneroError ? e : new CancioneroError('No se pudo importar esa canción.', 'failed')
      setFailure({ message: err.message, url })
    }
    setBusy(null)
  }
  function writeByHand(sourceUrl?: string) {
    setFailure(null)
    const site = sourceUrl ? otherSite(sourceUrl) : null
    setEditing({ isNew: true, draft: { title: site?.title ?? '', artist: site?.artist ?? '', body: '', source_url: sourceUrl && looksLikeUrl(sourceUrl) ? withScheme(sourceUrl) : null } })
  }
  async function save(draft: SongDraft) {
    const wasNew = editing?.isNew
    const song = await saveSong(draft)
    setEditing(null)
    if (wasNew) { setQuery(''); open(song.id) }
  }
  async function remove(song: CancioneroSong) {
    if (!window.confirm(`¿Eliminar “${song.title}” del cancionero? No se puede deshacer.`)) return
    setEditing(null)
    close()
    await removeSong(song.id)
    setNotice(`“${song.title}” se eliminó`)
  }

  const searching = searchable && remote.q !== q
  const results = searchable && remote.q === q ? remote.results : []

  return (
    <div className="min-h-screen px-4 pt-8 pb-6 max-w-xl mx-auto">
      <header className="flex items-end justify-between gap-3 mb-5 fade-in">
        <div>
          <h1 className="text-2xl font-black tracking-tight leading-none" style={{ color: 'var(--text-primary)' }}>Cancionero</h1>
          <p className="text-xs mt-1.5" style={{ color: 'var(--text-muted)' }}>
            {!ready ? 'Abriendo…' : songs.length === 0 ? 'Letras con acordes para tocar' : `${songs.length} ${songs.length === 1 ? 'canción' : 'canciones'} con letra y acordes`}
          </p>
        </div>
        <SyncBadge status={status} online={online} pending={pending} hasSongs={songs.length > 0} />
      </header>

      {/* Un solo campo: filtra lo guardado, busca en LaCuerda o recibe un enlace pegado */}
      <form role="search" onSubmit={e => { e.preventDefault(); if (isUrl) void importUrl(q, true); else inputRef.current?.blur() }}
        className="sticky z-20 -mx-4 px-4 py-2" style={{ top: 0, background: 'var(--bg-base)' }}>
        <div className="flex items-center gap-2 rounded-2xl pl-3.5 pr-1.5" style={{ background: 'var(--bg-card)', border: '1px solid var(--border-bright)', height: 52 }}>
          {isUrl ? <Link2 size={18} style={{ color: 'var(--accent)', flex: 'none' }} /> : <Search size={18} style={{ color: 'var(--text-muted)', flex: 'none' }} />}
          <input ref={inputRef} value={query} onChange={e => { setQuery(e.target.value); setFailure(null) }}
            type="text" inputMode="search" enterKeyHint={isUrl ? 'go' : 'search'} autoCapitalize="off" autoCorrect="off" spellCheck={false}
            aria-label="Buscar una canción o pegar un enlace de LaCuerda" placeholder="Busca una canción o pega un enlace"
            className="flex-1 min-w-0 bg-transparent outline-none" style={{ color: 'var(--text-primary)', fontSize: 16 }} />
          {query && (
            <button type="button" onClick={() => { setQuery(''); setFailure(null); inputRef.current?.focus() }} aria-label="Borrar búsqueda"
              className="w-10 h-10 flex items-center justify-center rounded-xl" style={{ color: 'var(--text-muted)', flex: 'none' }}><X size={17} /></button>
          )}
          {isUrl && (
            <button type="submit" disabled={!!busy || !online} className="h-10 px-4 rounded-xl text-sm font-bold inline-flex items-center gap-1.5"
              style={{ background: 'var(--accent)', color: '#000', opacity: busy || !online ? 0.5 : 1, flex: 'none' }}>
              {busy === q ? <><LoaderCircle size={15} className="animate-spin" /> Importando</> : 'Importar'}
            </button>
          )}
        </div>
      </form>

      {!online && (
        <p className="flex items-start gap-2 text-xs rounded-xl px-3 py-2.5 mt-1 mb-3" role="status"
          style={{ background: 'rgba(245,158,11,0.1)', color: 'var(--accent)', border: '1px solid rgba(245,158,11,0.25)' }}>
          <WifiOff size={14} style={{ flex: 'none', marginTop: 1 }} />
          <span>Sin conexión. Puedes leer, transportar y editar tus canciones; buscar e importar vuelven cuando haya señal.</span>
        </p>
      )}
      {signedOut && online && <Unlock />}
      {failure && (
        <div className="rounded-2xl p-4 mt-1 mb-3 fade-in" role="alert"
          style={failure.site ? { background: 'var(--bg-card)', border: '1px solid var(--border-bright)' } : { background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.3)' }}>
          <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{failure.message}</p>
          <p className="text-xs mt-1 mb-3" style={{ color: 'var(--text-secondary)' }}>
            {failure.site ? 'Abre la página, copia la letra con sus acordes y pégala aquí: se guarda igual que las demás.' : 'También puedes copiar la letra con sus acordes y pegarla tú.'}
          </p>
          <div className="flex flex-wrap gap-2">
            {failure.site && (
              <a href={failure.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold"
                style={{ background: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-bright)' }}>
                <ExternalLink size={15} /> Abrir en {failure.site}
              </a>
            )}
            <button onClick={() => writeByHand(failure.url)} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold" style={{ background: 'var(--accent)', color: '#000' }}>
              <ClipboardPaste size={15} /> {failure.site ? 'Pegar la canción' : 'Pegar el texto a mano'}
            </button>
          </div>
        </div>
      )}

      {/* Canciones guardadas */}
      {!ready ? (
        <div className="flex justify-center py-16"><div className="w-7 h-7 rounded-full border-2 animate-spin" style={{ borderColor: 'var(--border)', borderTopColor: 'var(--accent)' }} /></div>
      ) : songs.length === 0 && !q ? (
        <div className="text-center py-12 px-4 fade-in">
          <p className="font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>Tu cancionero está vacío</p>
          <p className="text-sm leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            Escribe arriba el nombre de una canción o un artista y agrégala con un toque. Queda guardada en el teléfono para abrirla sin señal.
          </p>
        </div>
      ) : (
        <>
          {q && !isUrl && (filtered.length > 0 || !searchable) && <SectionTitle>En tu cancionero</SectionTitle>}
          {filtered.length > 0 ? (
            <div className="rounded-2xl overflow-hidden mt-2" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
              {filtered.map(s => (
                <div key={s.id} className="cancionero-row">
                  <button className="open" onClick={() => open(s.id)}>
                    <span className="block text-[15px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>{s.title}</span>
                    <span className="block text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                      {s.artist || 'Sin artista'}{s.dirty && <span style={{ color: 'var(--accent)' }}> · por subir</span>}
                    </span>
                  </button>
                  <button className="add" onClick={() => void toggleFavorite(s.id)} aria-pressed={!!s.favorite}
                    aria-label={s.favorite ? `Quitar ${s.title} de favoritas` : `Marcar ${s.title} como favorita`}
                    style={{ color: s.favorite ? 'var(--accent)' : 'var(--text-muted)' }}>
                    <Star size={19} fill={s.favorite ? 'currentColor' : 'none'} />
                  </button>
                </div>
              ))}
            </div>
          ) : q && !isUrl && !searchable ? (
            <p className="text-sm px-1 py-2" style={{ color: 'var(--text-muted)' }}>No tienes guardada ninguna que calce con “{q}”.</p>
          ) : null}
        </>
      )}

      {/* Resultados de LaCuerda */}
      {searchable && (
        <section aria-live="polite">
          <SectionTitle>Agregar desde LaCuerda</SectionTitle>
          {searching ? (
            <p className="flex items-center gap-2 text-sm px-1 py-3" style={{ color: 'var(--text-muted)' }}><LoaderCircle size={15} className="animate-spin" /> Buscando “{q}”…</p>
          ) : remote.error ? (
            <p className="text-sm px-1 py-2" role="alert" style={{ color: 'var(--red)' }}>{remote.error}</p>
          ) : results.length === 0 ? (
            <p className="text-sm px-1 py-2" style={{ color: 'var(--text-muted)' }}>LaCuerda no tiene resultados para “{q}”. Prueba con menos palabras o agrega el artista.</p>
          ) : (
            <div className="rounded-2xl overflow-hidden mt-2" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
              {results.map(r => {
                const saved = findByCover(r.url, songs)
                const loading = busy === r.url
                const chords = r.chordVersions.length
                return (
                  <div key={r.url} className="cancionero-row">
                    <button className="open" disabled={!!busy} onClick={() => saved ? open(saved.id) : importUrl(r.url, true)}>
                      <span className="block text-[15px] font-semibold truncate" style={{ color: 'var(--text-primary)' }}>{r.title}</span>
                      <span className="block text-xs truncate" style={{ color: 'var(--text-muted)' }}>
                        {r.artist}
                        {saved ? <span style={{ color: 'var(--green)' }}> · guardada</span> : chords === 0 ? ' · solo tablatura' : chords > 1 ? ` · ${chords} versiones` : ''}
                      </span>
                    </button>
                    {saved ? (
                      <span className="add" style={{ color: 'var(--green)' }} aria-label="Ya está en tu cancionero"><Check size={19} /></span>
                    ) : (
                      <button className="add" disabled={!!busy} onClick={() => importUrl(r.url, false)} aria-label={`Agregar ${r.title} de ${r.artist} sin abrirla`}
                        style={{ background: 'rgba(245,158,11,0.13)', color: 'var(--accent)' }}>
                        {loading ? <LoaderCircle size={18} className="animate-spin" /> : <Plus size={20} />}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
          {results.length > 0 && !searching && (
            <p className="text-[11px] px-1 mt-2 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              Toca una canción para agregarla y abrirla, o el <b>+</b> para agregarla y seguir buscando. Se importa la versión con acordes mejor valorada.
            </p>
          )}
        </section>
      )}

      {ready && !signedOut && (
        <button onClick={() => writeByHand()} className="mt-6 w-full flex items-center justify-center gap-2 py-3 rounded-2xl border-2 border-dashed text-sm font-medium"
          style={{ borderColor: 'var(--border-bright)', color: 'var(--text-secondary)' }}>
          <Plus size={15} /> Escribir o pegar una canción a mano
        </button>
      )}

      {notice && (
        <div role="status" className="fixed left-1/2 z-30 px-4 py-2.5 rounded-xl text-sm font-semibold fade-in"
          style={{ bottom: 'calc(env(safe-area-inset-bottom) + 80px)', transform: 'translateX(-50%)', background: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-bright)', maxWidth: 'calc(100vw - 32px)' }}>
          {notice}
        </div>
      )}

      {current && (
        <SongReader key={current.id} song={current} online={online && !signedOut} onBack={close} onFavorite={() => void toggleFavorite(current.id)}
          onEdit={signedOut ? undefined : () => setEditing({ isNew: false, draft: { id: current.id, title: current.title, artist: current.artist, body: current.body } })} />
      )}
      {editing && (
        <SongEditor key={editing.draft.id ?? 'new'} initial={editing.draft} isNew={editing.isNew} onSave={save} onCancel={() => setEditing(null)}
          onDelete={!editing.isNew && current ? () => remove(current) : undefined} />
      )}
    </div>
  )
}

/** Sin sesión ni contraseña el cancionero es de solo lectura; con la contraseña compartida se puede agregar y editar. */
function Unlock() {
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!value.trim() || busy) return
    setBusy(true); setError('')
    const ok = await unlock(value)
    setBusy(false)
    if (!ok) setError('Esa no es la contraseña, o no hay conexión.')
  }
  if (!open) {
    return (
      <p className="text-xs rounded-xl px-3 py-2.5 mt-1 mb-3" style={{ background: 'var(--bg-card)', color: 'var(--text-secondary)', border: '1px solid var(--border)' }}>
        Puedes leer y transportar todas las canciones. Para buscar, agregar o editar,{' '}
        <button onClick={() => setOpen(true)} className="font-bold underline" style={{ color: 'var(--accent)' }}>escribe la contraseña</button>
        {' '}o <a href="/login" className="font-bold underline" style={{ color: 'var(--accent)' }}>inicia sesión</a>.
      </p>
    )
  }
  return (
    <form onSubmit={submit} className="rounded-xl p-3 mt-1 mb-3" style={{ background: 'var(--bg-card)', border: '1px solid var(--border-bright)' }}>
      <label className="text-xs font-semibold block mb-1.5" style={{ color: 'var(--text-secondary)' }} htmlFor="cancionero-key">Contraseña del cancionero</label>
      <div className="flex gap-2">
        <input id="cancionero-key" type="password" value={value} onChange={e => setValue(e.target.value)} autoFocus autoCapitalize="off" autoCorrect="off" autoComplete="off"
          className="flex-1 min-w-0 px-3 rounded-xl outline-none" style={{ height: 44, fontSize: 16, background: 'var(--bg-elevated)', border: '1px solid var(--border)', color: 'var(--text-primary)' }} />
        <button type="submit" disabled={busy || !value.trim()} className="px-4 rounded-xl text-sm font-bold" style={{ height: 44, background: 'var(--accent)', color: '#000', opacity: busy || !value.trim() ? 0.5 : 1 }}>
          {busy ? 'Revisando…' : 'Entrar'}
        </button>
      </div>
      {error && <p className="text-xs mt-2" role="alert" style={{ color: 'var(--red)' }}>{error}</p>}
    </form>
  )
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="text-xs font-bold mt-5 px-1" style={{ color: 'var(--text-secondary)' }}>{children}</h2>
}

/** Estado de la copia local: qué tan al día está con la nube. */
function SyncBadge({ status, online, pending, hasSongs }: { status: string; online: boolean; pending: number; hasSongs: boolean }) {
  const base = 'inline-flex items-center gap-1.5 text-[11px] font-semibold rounded-full px-2.5 py-1.5 flex-none'
  if (!online) {
    return <span className={base} style={{ background: 'rgba(245,158,11,0.12)', color: 'var(--accent)' }}><WifiOff size={12} /> Sin conexión{pending > 0 && ` · ${pending} por subir`}</span>
  }
  if (status === 'syncing') return <span className={base} style={{ background: 'var(--bg-card)', color: 'var(--text-secondary)' }}><LoaderCircle size={12} className="animate-spin" /> Sincronizando</span>
  if (status === 'error') {
    return <button onClick={() => void sync()} className={base} style={{ background: 'rgba(239,68,68,0.12)', color: 'var(--red)' }}><RefreshCw size={12} /> Reintentar</button>
  }
  if (pending > 0) return <span className={base} style={{ background: 'rgba(245,158,11,0.12)', color: 'var(--accent)' }}><CloudUpload size={12} /> {pending} por subir</span>
  if (status === 'auth' || !hasSongs) return null
  return <span className={base} style={{ background: 'rgba(16,185,129,0.12)', color: 'var(--green)' }}><CircleCheck size={12} /> Disponible sin señal</span>
}
