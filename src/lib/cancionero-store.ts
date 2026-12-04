'use client'

// Cancionero en el teléfono: las canciones viven en IndexedDB y se leen siempre de ahí,
// así se abren sin señal. Los cambios quedan marcados y se suben al volver la conexión.
import { useEffect, useSyncExternalStore } from 'react'
import { normalizeBody } from './chords'

export interface CancioneroSong {
  id: string
  title: string
  artist: string
  body: string
  source_url: string | null
  created_at: string
  updated_at: string
  /** Tiene cambios que todavía no llegan al servidor. */
  dirty?: boolean
  /** Eliminada en este teléfono; falta avisarle al servidor. */
  deleted?: boolean
  /** Favorita de quien usa este teléfono. */
  favorite?: boolean
  /** Cambió la estrella y falta avisarle al servidor. */
  favDirty?: boolean
  /** El servidor no la aceptó (p. ej. demasiado larga): se conserva aquí y no se reintenta hasta que se edite. */
  rejected?: boolean
}

export type SyncStatus = 'idle' | 'syncing' | 'offline' | 'auth' | 'error'
export interface CancioneroState {
  ready: boolean
  songs: CancioneroSong[]
  pending: number
  status: SyncStatus
  online: boolean
  /** Sin sesión ni contraseña: se puede leer, no cambiar. Se mantiene mientras se sincroniza. */
  readOnly: boolean
}

export class CancioneroError extends Error {
  constructor(message: string, public code: 'offline' | 'auth' | 'failed') { super(message) }
}

const INITIAL: CancioneroState = { ready: false, songs: [], pending: 0, status: 'idle', online: true, readOnly: false }
const DB_NAME = 'compas-cancionero'
const records = new Map<string, CancioneroSong>()
const listeners = new Set<() => void>()
let state = INITIAL
let owner: string | null = null
let started = false

// ---------- IndexedDB (si no está disponible, todo sigue funcionando en memoria) ----------
let dbPromise: Promise<IDBDatabase | null> | null = null
function openDb(): Promise<IDBDatabase | null> {
  if (!dbPromise) {
    dbPromise = new Promise(resolve => {
      try {
        const req = indexedDB.open(DB_NAME, 1)
        req.onupgradeneeded = () => {
          req.result.createObjectStore('songs', { keyPath: 'id' })
          req.result.createObjectStore('meta')
        }
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => resolve(null)
        req.onblocked = () => resolve(null)
      } catch { resolve(null) }
    })
  }
  return dbPromise
}

async function idb<T>(mode: IDBTransactionMode, run: (songs: IDBObjectStore, meta: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await openDb()
  if (!db) return undefined
  return new Promise(resolve => {
    try {
      const tx = db.transaction(['songs', 'meta'], mode)
      const req = run(tx.objectStore('songs'), tx.objectStore('meta'))
      tx.oncomplete = () => resolve(req ? req.result : undefined)
      tx.onerror = tx.onabort = () => resolve(undefined)
    } catch { resolve(undefined) }
  })
}

const persist = (song: CancioneroSong) => idb('readwrite', songs => { songs.put(song) })
const forget = (id: string) => idb('readwrite', songs => { songs.delete(id) })

// ---------- estado observable ----------
const byTitle = (a: CancioneroSong, b: CancioneroSong) =>
  a.title.localeCompare(b.title, 'es', { sensitivity: 'base', numeric: true }) || a.artist.localeCompare(b.artist, 'es', { sensitivity: 'base' })

function emit(patch: Partial<CancioneroState> = {}) {
  const all = [...records.values()]
  state = {
    ...state, ...patch,
    songs: all.filter(s => !s.deleted).sort(byTitle),
    pending: all.filter(s => s.dirty || s.deleted || s.favDirty).length,
  }
  listeners.forEach(l => l())
}

function start() {
  if (started || typeof window === 'undefined') return
  started = true
  state = { ...state, online: navigator.onLine }
  void (async () => {
    const stored = await idb<CancioneroSong[]>('readonly', songs => songs.getAll())
    owner = (await idb<string>('readonly', (_, meta) => meta.get('owner'))) ?? null
    for (const s of stored || []) if (!records.has(s.id)) records.set(s.id, s)
    emit({ ready: true })
    void sync()
  })()
  window.addEventListener('online', () => { emit({ online: true }); void sync() })
  window.addEventListener('offline', () => emit({ online: false, status: 'offline' }))
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void sync() })
}

// ---------- sincronización ----------
let running: Promise<void> | null = null
let again = false
let lastSync = 0

/** Sube los cambios pendientes y trae lo último del servidor. Seguro de llamar muchas veces. */
export function sync(force = true): Promise<void> {
  if (!force && Date.now() - lastSync < 20_000 && state.pending === 0) return Promise.resolve()
  if (running) { again = true; return running }
  running = run().finally(() => {
    running = null
    if (again) { again = false; void sync() }
  })
  return running
}

// Contraseña compartida del cancionero (para quien no tiene cuenta en Compás). Se guarda en este teléfono.
const KEY_STORE = 'compas-cancionero-key'
function sharedKey() { try { return localStorage.getItem(KEY_STORE) || '' } catch { return '' } }
function withKey(headers: Record<string, string> = {}): Record<string, string> {
  const key = sharedKey()
  return key ? { ...headers, 'x-cancionero-key': key } : headers
}
/** Sesión sin cuenta: la estrella vive solo en este teléfono. */
const GUEST = 'publico'

async function pull(): Promise<{ me: string; canEdit: boolean; songs: CancioneroSong[] } | 'auth'> {
  const res = await fetch('/api/cancionero', { cache: 'no-store', headers: withKey() })
  if (res.status === 401) return 'auth'
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

async function run() {
  if (!navigator.onLine) { emit({ online: false, status: 'offline' }); return }
  emit({ status: 'syncing', online: true })
  try {
    let server = await pull()
    if (server === 'auth') { emit({ status: 'auth' }); return }

    // Otra cuenta en este teléfono: no se mezclan cancioneros.
    if (owner && owner !== server.me) {
      records.clear()
      await idb('readwrite', songs => { songs.clear() })
    }
    if (owner !== server.me) {
      owner = server.me
      await idb('readwrite', (_, meta) => { meta.put(server === 'auth' ? '' : server.me, 'owner') })
    }

    const guest = server.me === GUEST
    // Solo lectura (sin sesión ni contraseña): no hay nada que subir.
    const pending = !server.canEdit ? [] : [...records.values()].filter(s => (s.dirty && !s.rejected) || s.deleted)
    for (const rec of pending) {
      const sent = rec.updated_at
      const res = await fetch('/api/cancionero', {
        method: 'POST', headers: withKey({ 'content-type': 'application/json' }),
        body: JSON.stringify(rec.deleted
          ? { action: 'delete', id: rec.id }
          : { action: 'upsert', song: { id: rec.id, title: rec.title, artist: rec.artist, body: rec.body, source_url: rec.source_url, updated_at: rec.updated_at } }),
      })
      if (res.status === 401) { emit({ status: 'auth' }); return }
      if (!res.ok && res.status !== 400) throw new Error(`HTTP ${res.status}`)
      const cur = records.get(rec.id)
      if (!cur) continue
      if (cur.deleted) { records.delete(cur.id); await forget(cur.id) }
      // Un 400 es una canción que el servidor no acepta: se queda en el teléfono y no se reintenta para siempre.
      else if (!res.ok) { if (cur.updated_at === sent) { const kept = { ...cur, rejected: true }; records.set(cur.id, kept); await persist(kept) } }
      else if (cur.updated_at === sent) { const clean = { ...cur, dirty: false }; records.set(cur.id, clean); await persist(clean) }
    }
    // Estrellas cambiadas aquí (después de subir las canciones nuevas, para que el servidor ya las conozca).
    const stars = guest ? [] : [...records.values()].filter(s => s.favDirty && !s.deleted && !(s.dirty && s.rejected))
    for (const rec of stars) {
      const sent = !!rec.favorite
      const res = await fetch('/api/cancionero', {
        method: 'POST', headers: withKey({ 'content-type': 'application/json' }),
        body: JSON.stringify({ action: 'favorite', id: rec.id, on: sent }),
      })
      if (res.status === 401) { emit({ status: 'auth' }); return }
      if (!res.ok && res.status !== 400) throw new Error(`HTTP ${res.status}`)
      const cur = records.get(rec.id)
      if (cur && !!cur.favorite === sent) { const clean = { ...cur, favDirty: false }; records.set(cur.id, clean); await persist(clean) }
    }
    if (pending.length || stars.length) {
      server = await pull()
      if (server === 'auth') { emit({ status: 'auth' }); return }
    }

    // El servidor manda, salvo en lo que se editó aquí mientras tanto.
    const seen = new Set<string>()
    for (const s of server.songs) {
      seen.add(s.id)
      const cur = records.get(s.id)
      if (cur && (cur.dirty || cur.deleted)) continue
      records.set(s.id, {
        id: s.id, title: s.title, artist: s.artist || '', body: s.body || '', source_url: s.source_url || null,
        created_at: new Date(s.created_at).toISOString(), updated_at: new Date(s.updated_at).toISOString(),
        ...(guest ? { favorite: !!cur?.favorite } : cur?.favDirty ? { favorite: cur.favorite, favDirty: true } : { favorite: !!s.favorite }),
      })
    }
    for (const cur of [...records.values()]) if (!seen.has(cur.id) && !cur.dirty && !cur.deleted) records.delete(cur.id)
    await idb('readwrite', songs => { songs.clear(); for (const s of records.values()) songs.put(s) })
    lastSync = Date.now()
    emit({ status: 'idle', readOnly: !server.canEdit })
  } catch {
    emit({ status: navigator.onLine ? 'error' : 'offline', online: navigator.onLine })
  }
}

// ---------- acciones ----------
function newId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

export interface SongDraft { id?: string; title: string; artist: string; body: string; source_url?: string | null }

/** Crea o edita una canción. Queda guardada en el teléfono al instante y se sube cuando haya conexión. */
export async function saveSong(draft: SongDraft): Promise<CancioneroSong> {
  const prev = draft.id ? records.get(draft.id) : undefined
  const now = new Date().toISOString()
  const song: CancioneroSong = {
    id: prev?.id ?? draft.id ?? newId(),
    title: draft.title.trim() || 'Canción sin título',
    artist: draft.artist.trim(),
    body: normalizeBody(draft.body),
    source_url: draft.source_url !== undefined ? draft.source_url || null : prev?.source_url ?? null,
    favorite: prev?.favorite, favDirty: prev?.favDirty,
    created_at: prev?.created_at ?? now,
    // siempre posterior a la versión anterior, aunque el reloj del teléfono esté atrasado
    updated_at: prev && prev.updated_at >= now ? new Date(new Date(prev.updated_at).getTime() + 1).toISOString() : now,
    dirty: true,
  }
  records.set(song.id, song)
  emit()
  await persist(song)
  void sync()
  return song
}

/** Marca o desmarca la estrella. Queda al instante en el teléfono y se sube cuando haya conexión. */
export async function toggleFavorite(id: string) {
  const cur = records.get(id)
  if (!cur || cur.deleted) return
  const next = { ...cur, favorite: !cur.favorite, favDirty: owner !== GUEST }
  records.set(id, next)
  emit()
  await persist(next)
  void sync()
}

export async function removeSong(id: string) {
  const cur = records.get(id)
  if (!cur) return
  const gone = { ...cur, deleted: true, dirty: true }
  records.set(id, gone)
  emit()
  await persist(gone)
  dropPrefs(id)
  void sync()
}

/** Prueba la contraseña compartida. Devuelve true si con ella se puede editar. */
export async function unlock(password: string): Promise<boolean> {
  try { localStorage.setItem(KEY_STORE, password.trim()) } catch { /* sin almacenamiento: vale solo para esta visita */ }
  await sync()
  const ok = state.status === 'idle' && !state.readOnly
  if (!ok) { try { localStorage.removeItem(KEY_STORE) } catch { /* nada que borrar */ } }
  return ok
}

/** Busca una canción ya guardada que venga del mismo enlace. */
export function findBySource(url: string) {
  const key = sourceKey(url)
  return key ? state.songs.find(s => s.source_url && sourceKey(s.source_url) === key) : undefined
}
function sourceKey(url: string) {
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(url.trim()) ? url.trim() : `https://${url.trim()}`)
    return u.hostname.toLowerCase() + u.pathname.replace(/\.shtml$/i, '').replace(/\/$/, '')
  } catch { return '' }
}
/** ¿Hay alguna versión guardada de la canción cuya portada es esta? (resultados del buscador) */
export function findByCover(coverUrl: string, songs: CancioneroSong[]) {
  const key = sourceKey(coverUrl)
  return key ? songs.find(s => s.source_url && sourceKey(s.source_url).replace(/-\d$/, '') === key) : undefined
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  if (!navigator.onLine) throw new CancioneroError('Sin conexión. Tus canciones guardadas siguen disponibles.', 'offline')
  let res: Response
  try { res = await fetch(path, { ...init, headers: withKey(init?.headers as Record<string, string> | undefined) }) }
  catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    throw new CancioneroError('No hay conexión con el servidor. Revisa tu señal.', 'offline')
  }
  const data = await res.json().catch(() => null) as (T & { error?: string }) | null
  if (res.status === 401) throw new CancioneroError(data?.error || 'Escribe la contraseña del cancionero para continuar.', 'auth')
  if (!res.ok || !data) throw new CancioneroError(data?.error || 'Algo falló. Intenta de nuevo.', 'failed')
  return data
}

interface Imported { title: string; artist: string; text: string; source_url: string }
const fetchSong = (url: string) => api<Imported>('/api/cancionero/import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url }) })

/** Descarga una canción de LaCuerda a través del servidor y la deja guardada. Si ya estaba, devuelve la que hay. */
export async function importSong(url: string): Promise<{ song: CancioneroSong; existed: boolean }> {
  const before = findBySource(url)
  if (before) return { song: before, existed: true }
  const data = await fetchSong(url)
  const same = findBySource(data.source_url)   // la portada de una canción lleva a una versión que quizás ya estaba
  if (same) return { song: same, existed: true }
  return { song: await saveSong({ title: data.title, artist: data.artist, body: data.text, source_url: data.source_url || url }), existed: false }
}

/** Cambia el texto de una canción por otra versión de LaCuerda, conservando título y artista. */
export async function replaceWithVersion(id: string, url: string): Promise<CancioneroSong> {
  const cur = records.get(id)
  if (!cur) throw new CancioneroError('Esa canción ya no existe.', 'failed')
  const data = await fetchSong(url)
  return saveSong({ id, title: cur.title, artist: cur.artist, body: data.text, source_url: data.source_url || url })
}

export interface LaCuerdaResult { title: string; artist: string; url: string; chordVersions: number[]; versions: number }
export async function searchLaCuerda(q: string, signal?: AbortSignal): Promise<LaCuerdaResult[]> {
  return (await api<{ results: LaCuerdaResult[] }>(`/api/cancionero/search?q=${encodeURIComponent(q)}`, { signal })).results
}

export interface SongVersion { version: number; url: string; current: boolean }
export async function listVersions(url: string): Promise<SongVersion[]> {
  return (await api<{ versions: SongVersion[] }>(`/api/cancionero/versions?url=${encodeURIComponent(url)}`)).versions
}

// ---------- preferencias de lectura por canción (solo en este teléfono) ----------
/** `duration`: segundos que tarda el desplazamiento automático en recorrer la canción. */
export interface ReadingPrefs { transpose?: number; fontSize?: number; duration?: number }
const PREFS_KEY = 'compas-cancionero-prefs'
function allPrefs(): Record<string, ReadingPrefs> {
  try { return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') || {} } catch { return {} }
}
export function readPrefs(id: string): ReadingPrefs { return allPrefs()[id] || {} }
export function writePrefs(id: string, prefs: ReadingPrefs) {
  try {
    const all = allPrefs()
    const next = { ...all[id], ...prefs }
    if (!next.transpose) delete next.transpose
    if (!next.fontSize) delete next.fontSize
    if (!next.duration) delete next.duration
    if (Object.keys(next).length) all[id] = next; else delete all[id]
    localStorage.setItem(PREFS_KEY, JSON.stringify(all))
  } catch { /* almacenamiento bloqueado: se pierde la preferencia, nada más */ }
}
function dropPrefs(id: string) {
  try { const all = allPrefs(); delete all[id]; localStorage.setItem(PREFS_KEY, JSON.stringify(all)) } catch { /* idem */ }
}

// ---------- hook ----------
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useCancionero(): CancioneroState {
  const snapshot = useSyncExternalStore(subscribe, () => state, () => INITIAL)
  useEffect(() => { start() }, [])
  return snapshot
}
