'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Minus, Plus, Pencil, ExternalLink, LoaderCircle } from 'lucide-react'
import { buildSheet } from '@/lib/chords'
import {
  type CancioneroSong, type ReadingPrefs, type SongVersion,
  readPrefs, writePrefs, listVersions, replaceWithVersion,
} from '@/lib/cancionero-store'

const MIN_AUTO = 11, MAX_AUTO = 18, MIN_SIZE = 9, MAX_SIZE = 30

/** Vista de lectura: fondo negro, letra blanca, acordes ámbar. Pensada para leer en el teléfono mientras se toca. */
export function SongReader({ song, online, onBack, onEdit }: { song: CancioneroSong; online: boolean; onBack: () => void; onEdit: () => void }) {
  const [prefs, setPrefs] = useState<ReadingPrefs>(() => readPrefs(song.id))
  const [autoSize, setAutoSize] = useState<number | null>(null)
  const sheetRef = useRef<HTMLDivElement>(null)
  const probeRef = useRef<HTMLSpanElement>(null)

  const transpose = prefs.transpose ?? 0
  const sheet = useMemo(() => buildSheet(song.body, transpose), [song.body, transpose])
  // El ajuste se calcula sobre el texto original (+1 por si un acorde crece al transportar), así no salta al cambiar de tono.
  const fitLength = useMemo(() => { const n = buildSheet(song.body, 0).fitLength; return n ? n + 1 : 0 }, [song.body])

  function update(patch: ReadingPrefs) {
    setPrefs(p => ({ ...p, ...patch }))
    writePrefs(song.id, patch)
  }

  // Tamaño automático: la línea más larga alineada con acordes debe caber en el ancho de la hoja.
  useEffect(() => {
    const el = sheetRef.current, probe = probeRef.current
    if (!el || !probe) return
    const measure = () => {
      const charWidth = probe.getBoundingClientRect().width / 1000   // 10 caracteres a 100px
      const cs = getComputedStyle(el)
      const room = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
      if (!charWidth || room <= 0) return
      const fit = fitLength ? Math.floor((room / (fitLength * charWidth)) * 10) / 10 : 16
      setAutoSize(Math.max(MIN_AUTO, Math.min(MAX_AUTO, fit)))
    }
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    document.fonts?.ready.then(measure).catch(() => {})
    return () => ro.disconnect()
  }, [fitLength])

  // Mantiene la pantalla encendida mientras se lee (si el navegador lo permite).
  useEffect(() => {
    let lock: WakeLockSentinel | null = null
    let alive = true
    const request = async () => {
      try { if (alive && document.visibilityState === 'visible') lock = (await navigator.wakeLock?.request('screen')) ?? null } catch { /* sin permiso o sin soporte */ }
    }
    void request()
    document.addEventListener('visibilitychange', request)
    return () => { alive = false; document.removeEventListener('visibilitychange', request); void lock?.release().catch(() => {}) }
  }, [])

  // La hoja ocupa toda la pantalla: la página de atrás no debe moverse.
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])

  const size = prefs.fontSize ?? autoSize
  const shown = size ?? 14
  const step = (delta: number) => update({ fontSize: Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.round(shown) + delta)) })
  const shift = (delta: number) => { const n = transpose + delta; update({ transpose: n > 11 || n < -11 ? 0 : n }) }

  return (
    <div className="cancionero-reader" role="dialog" aria-label={`${song.title}, ${song.artist}`}>
      <header className="cancionero-bar">
        <button className="bar-btn" onClick={onBack} aria-label="Volver al cancionero"><ArrowLeft size={20} /></button>
        <div className="bar-group" role="group" aria-label="Tono">
          <button onClick={() => shift(-1)} aria-label="Bajar un semitono"><Minus size={16} /></button>
          <button className="bar-value" onClick={() => update({ transpose: 0 })} aria-label={transpose ? 'Volver al tono original' : 'Tono original'} disabled={!transpose}>
            <small>Tono</small>
            <b style={{ color: transpose ? '#ffb224' : '#fff' }}>{transpose > 0 ? `+${transpose}` : transpose < 0 ? `−${-transpose}` : '0'}</b>
          </button>
          <button onClick={() => shift(1)} aria-label="Subir un semitono"><Plus size={16} /></button>
        </div>
        <div className="bar-group" role="group" aria-label="Tamaño de letra">
          <button onClick={() => step(-1)} aria-label="Letra más chica" disabled={shown <= MIN_SIZE}><Minus size={16} /></button>
          <button className="bar-value" onClick={() => update({ fontSize: 0 })} aria-label="Ajustar la letra al ancho de la pantalla" disabled={!prefs.fontSize}>
            <small>Letra</small>
            <b>{prefs.fontSize ? prefs.fontSize : 'Auto'}</b>
          </button>
          <button onClick={() => step(1)} aria-label="Letra más grande" disabled={shown >= MAX_SIZE}><Plus size={16} /></button>
        </div>
        <button className="bar-btn" onClick={onEdit} aria-label="Editar canción"><Pencil size={18} /></button>
      </header>

      <main className="cancionero-page">
        <div className="cancionero-title">
          <h1>{song.title}</h1>
          {song.artist && <p>{song.artist}</p>}
        </div>
        <div ref={sheetRef} className="cancionero-sheet" style={{ fontSize: shown, visibility: size === null ? 'hidden' : 'visible' }}>
          <span ref={probeRef} className="probe" aria-hidden>0000000000</span>
          {sheet.lines.map((line, i) => {
            if (line.kind === 'empty') return <div key={i} className="gap" />
            if (line.kind === 'chords') {
              return (
                <div key={i} className={line.aligned ? 'chords' : 'chords loose'}>
                  {line.segs!.map((seg, j) => seg.t === 'chord' ? <b key={j}>{seg.s}</b> : seg.t === 'space' ? seg.s : <span key={j} className={seg.t}>{seg.s}</span>)}
                </div>
              )
            }
            if (line.kind === 'label') return <div key={i} className="section">{line.text}</div>
            return <div key={i} className={line.kind === 'tab' || line.aligned ? 'lyric' : 'lyric loose'}>{line.text}</div>
          })}
        </div>
        <SourceFooter song={song} online={online} />
      </main>
    </div>
  )
}

/** Origen de la canción y cambio rápido a otra versión de LaCuerda. */
function SourceFooter({ song, online }: { song: CancioneroSong; online: boolean }) {
  const [versions, setVersions] = useState<SongVersion[] | null>(null)
  const [busy, setBusy] = useState<'list' | number | null>(null)
  const [error, setError] = useState('')
  const url = song.source_url
  if (!url || !/lacuerda\.net\//i.test(url)) return <div className="cancionero-source" />
  const current = Number(/-(\d)\.shtml$/i.exec(url)?.[1] ?? 1)

  async function load() {
    setBusy('list'); setError('')
    try { setVersions(await listVersions(url!)) }
    catch (e) { setError(e instanceof Error ? e.message : 'No se pudieron consultar las versiones') }
    setBusy(null)
  }
  async function change(v: SongVersion) {
    if (v.version === current || busy) return
    if (!window.confirm(`¿Cambiar a la versión ${v.version}? Se reemplaza el texto actual de esta canción.`)) return
    setBusy(v.version); setError('')
    try { await replaceWithVersion(song.id, v.url) }
    catch (e) { setError(e instanceof Error ? e.message : 'No se pudo cambiar de versión') }
    setBusy(null)
  }

  return (
    <div className="cancionero-source">
      <p>
        Importada de LaCuerda (versión {current}).{' '}
        <a href={url} target="_blank" rel="noopener noreferrer">Ver original <ExternalLink size={11} style={{ display: 'inline', verticalAlign: '-1px' }} /></a>
      </p>
      {versions === null ? (
        <button className="link" onClick={load} disabled={!online || busy !== null}>
          {busy === 'list' ? <><LoaderCircle size={13} className="animate-spin" /> Buscando versiones…</> : online ? '¿No calzan los acordes? Probar otra versión' : 'Sin conexión: no se pueden consultar otras versiones'}
        </button>
      ) : versions.length <= 1 ? (
        <p>LaCuerda no tiene otra versión con acordes de esta canción.</p>
      ) : (
        <div className="versions" role="group" aria-label="Versiones con acordes en LaCuerda">
          <span>Versiones:</span>
          {versions.map(v => (
            <button key={v.version} onClick={() => change(v)} aria-pressed={v.version === current} disabled={busy !== null || !online}>
              {busy === v.version ? <LoaderCircle size={13} className="animate-spin" /> : v.version}
            </button>
          ))}
        </div>
      )}
      {error && <p style={{ color: '#ff8f8f' }}>{error}</p>}
    </div>
  )
}
