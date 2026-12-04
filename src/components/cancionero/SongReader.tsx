'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Minus, Plus, Pencil, ExternalLink, LoaderCircle, Play, Pause, Star } from 'lucide-react'
import { buildSheet, groupSheet, columnsThatFit, type SheetLine } from '@/lib/chords'
import {
  type CancioneroSong, type ReadingPrefs, type SongVersion,
  readPrefs, writePrefs, listVersions, replaceWithVersion,
} from '@/lib/cancionero-store'

const MIN_SIZE = 9, MAX_SIZE = 30          // lo que permite el ajuste manual
const MIN_FIT = 12, MAX_FIT = 22           // letra automática cuando la canción se reparte en columnas o cabe entera en pantalla
const MIN_SCROLL = 11, MAX_SCROLL = 18     // letra automática cuando hay que desplazarse
const DEFAULT_DURATION = 210, MIN_DURATION = 60, MAX_DURATION = 600, DURATION_STEP = 15
const FLOATING_AUTO = '(max-width: 559px)' // en pantallas angostas el control de desplazamiento flota abajo

/**
 * Cómo quedó repartida la hoja:
 * - fit: la canción cabe entera en pantalla (en una o varias columnas); no hay nada que desplazar.
 * - scroll: una columna que se desplaza hacia abajo.
 * - pages: varias columnas del alto de la pantalla; las que no caben siguen hacia la derecha.
 */
type Mode = 'fit' | 'scroll' | 'pages'
interface Layout { mode: Mode; size: number; cols: number; step: number }

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

/** Vista de lectura: fondo negro, letra blanca, acordes ámbar. Aprovecha toda la pantalla para que entre la canción. */
export function SongReader({ song, online, onBack, onEdit, onFavorite }: { song: CancioneroSong; online: boolean; onBack: () => void; onEdit?: () => void; onFavorite: () => void }) {
  const [prefs, setPrefs] = useState<ReadingPrefs>(() => readPrefs(song.id))
  const [layout, setLayout] = useState<Layout | null>(null)
  const [playing, setPlaying] = useState(false)
  const [autoOpen, setAutoOpen] = useState(false)
  const [columns, setColumns] = useState({ first: 1, total: 1 })
  const pageRef = useRef<HTMLElement>(null)
  const sheetRef = useRef<HTMLDivElement>(null)
  const probeRef = useRef<HTMLSpanElement>(null)

  const transpose = prefs.transpose ?? 0
  const manualSize = prefs.fontSize || 0
  const duration = prefs.duration || DEFAULT_DURATION
  const sheet = useMemo(() => buildSheet(song.body, transpose), [song.body, transpose])
  const blocks = useMemo(() => groupSheet(sheet.lines), [sheet])
  // El ajuste se calcula sobre el texto original (+1 por si un acorde crece al transportar), así no salta al cambiar de tono.
  const { fitLength, chordLength } = useMemo(() => {
    const original = buildSheet(song.body, 0)
    return { fitLength: original.fitLength ? original.fitLength + 1 : 0, chordLength: original.chordLength ? original.chordLength + 1 : 0 }
  }, [song.body])

  function update(patch: ReadingPrefs) {
    setPrefs(p => ({ ...p, ...patch }))
    writePrefs(song.id, patch)
  }

  // Reparto de la hoja: busca la letra más grande con la que la canción entra completa en pantalla,
  // usando tantas columnas como quepan a lo ancho. Si no hay forma, deja columnas que siguen hacia el lado
  // (pantallas anchas) o una sola columna que se desplaza (teléfono en vertical).
  useEffect(() => {
    const page = pageRef.current, el = sheetRef.current, probe = probeRef.current
    if (!page || !el || !probe) return
    const measure = () => {
      const charWidth = probe.getBoundingClientRect().width / 1000   // 10 caracteres a 100px
      const cs = getComputedStyle(el)
      const padLeft = parseFloat(cs.paddingLeft) || 0
      const width = el.clientWidth - padLeft - (parseFloat(cs.paddingRight) || 0)
      if (!charWidth || width <= 0) return
      const floating = window.matchMedia(FLOATING_AUTO).matches
      const top = el.getBoundingClientRect().top - page.getBoundingClientRect().top + page.scrollTop
      const room = Math.floor(page.clientHeight - top - (parseFloat(getComputedStyle(page).paddingBottom) || 0))
      const lineWidth = (fitLength || 24) * charWidth                // ancho de la línea de ajuste con letra de 1px
      const chordWidth = chordLength * charWidth                     // ancho de la línea de acordes más larga
      const gapFor = (size: number) => Math.round(size * 1.6)
      const colsFor = (size: number) => columnsThatFit(width, gapFor(size), lineWidth * size)

      const set = (size: number, cols: number, fill: 'auto' | 'balance' | null, height = room, scrollable = false) => {
        const st = el.style
        st.fontSize = `${size}px`
        // Mientras quepan las líneas de acordes, la letra más larga puede doblarse al final sin desalinear nada.
        const columnWidth = fill ? (width - (cols - 1) * gapFor(size)) / cols : width
        el.toggleAttribute('data-wrap', chordWidth * size <= columnWidth + 0.5)
        if (fill) {
          st.height = `${height}px`; st.columnCount = String(cols); st.columnGap = `${gapFor(size)}px`; st.columnFill = fill
          st.overflowX = scrollable ? 'auto' : 'hidden'; st.overflowY = 'hidden'
        } else {
          st.height = st.columnCount = st.columnGap = st.columnFill = st.overflowX = st.overflowY = ''
        }
      }
      const overflows = () => el.scrollWidth > el.clientWidth + 1
      /** ¿Entra toda la canción en pantalla con esta letra? */
      const fits = (size: number) => {
        if (lineWidth * size > width) return false
        set(size, colsFor(size), 'auto')
        return !overflows()
      }

      let best = 0
      if (room >= 140) {
        if (manualSize) { if (fits(manualSize)) best = manualSize }
        else {
          let hi = Math.floor(Math.min(MAX_FIT, width / lineWidth) * 2)   // en medios píxeles
          let lo = MIN_FIT * 2
          if (hi >= lo) {
            if (fits(hi / 2)) best = hi / 2
            else if (fits(lo / 2)) {
              while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (fits(mid / 2)) lo = mid; else hi = mid }
              best = lo / 2
            }
          }
        }
      }

      let next: Layout
      if (best) {
        const cols = colsFor(best), gap = gapFor(best)
        set(best, cols, 'auto')
        const last = el.querySelector(':scope > .block:last-of-type')
        const colWidth = (width - (cols - 1) * gap) / cols
        const used = !last || cols === 1 ? 1
          : Math.max(1, Math.min(cols, Math.floor((last.getBoundingClientRect().left - el.getBoundingClientRect().left - padLeft) / (colWidth + gap) + 0.05) + 1))
        if (used === 1) set(best, 1, null)
        else {
          set(best, used, 'balance')
          if (overflows()) set(best, used, 'auto')
          if (overflows()) set(best, cols, 'auto')
        }
        next = { mode: 'fit', size: best, cols: used, step: 0 }
      } else {
        // No cabe entera: tantas columnas como entren a lo ancho con letra legible; el resto sigue hacia la derecha.
        const cols = room >= 140 ? colsFor(manualSize || MIN_FIT) : 1
        if (cols >= 2) {
          // letra más grande con la que siguen entrando esas columnas a lo ancho
          let size = manualSize || Math.min(MAX_SCROLL, Math.floor((width / (cols * lineWidth + (cols - 1) * 1.6)) * 10) / 10)
          while (!manualSize && size > MIN_FIT && colsFor(size) < cols) size = Math.round(size * 10 - 1) / 10
          const gap = gapFor(size)
          const height = floating ? room - 52 : room                  // deja libre la franja del control flotante
          set(size, cols, 'auto', height, true)
          next = { mode: 'pages', size, cols, step: (width - (cols - 1) * gap) / cols + gap }
        } else {
          let size = manualSize || Math.max(MIN_SCROLL, Math.min(width >= 700 ? MAX_FIT : MAX_SCROLL, Math.floor((width / lineWidth) * 10) / 10))
          // Acordes muy largos: bajar hasta un punto más evita tener que mover la hoja hacia el lado.
          if (!manualSize && chordWidth * size > width) { const tight = Math.floor((width / chordWidth) * 10) / 10; if (tight >= MIN_SCROLL - 1) size = tight }
          set(size, 1, null)
          next = { mode: 'scroll', size, cols: 1, step: 0 }
        }
      }
      setLayout(prev => prev && prev.mode === next.mode && prev.size === next.size && prev.cols === next.cols && prev.step === next.step ? prev : next)
    }
    const ro = new ResizeObserver(measure)
    ro.observe(page)
    document.fonts?.ready.then(measure).catch(() => {})
    return () => ro.disconnect()
  }, [fitLength, chordLength, manualSize, blocks.length])

  const mode = layout?.mode ?? 'scroll'
  const active = playing && mode !== 'fit'

  // Desplazamiento automático: recorre la canción en el tiempo elegido (la duración del tema).
  useEffect(() => {
    if (!active || !layout) return
    const page = pageRef.current, el = sheetRef.current
    if (!page || !el) return

    if (layout.mode === 'pages') {
      // Avanza una columna cada vez: la que se termina de leer sale por la izquierda.
      const total = Math.max(1, Math.round(el.scrollWidth / layout.step))
      const timer = setInterval(() => {
        const max = el.scrollWidth - el.clientWidth
        if (el.scrollLeft >= max - 2) { setPlaying(false); return }
        el.scrollTo({ left: Math.min(max, (Math.round(el.scrollLeft / layout.step) + 1) * layout.step), behavior: 'smooth' })
      }, (duration / total) * 1000)
      return () => clearInterval(timer)
    }

    const end = () => Math.min(page.scrollHeight - page.clientHeight, el.offsetTop + el.offsetHeight - page.clientHeight + 24)
    const speed = Math.max(4, end() / duration)                       // px por segundo
    let pos = page.scrollTop, last = performance.now(), held = false, raf = 0
    const tick = (now: number) => {
      const dt = Math.min(120, now - last); last = now
      if (held || Math.abs(page.scrollTop - pos) > 3) pos = page.scrollTop   // el dedo manda: se sigue desde donde lo dejó
      else { pos += (speed * dt) / 1000; page.scrollTop = pos }
      if (!held && pos >= end() - 0.5) { setPlaying(false); return }
      raf = requestAnimationFrame(tick)
    }
    const hold = () => { held = true }
    const release = () => { held = false; pos = page.scrollTop; last = performance.now() }
    page.addEventListener('touchstart', hold, { passive: true })
    page.addEventListener('touchend', release)
    page.addEventListener('touchcancel', release)
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      page.removeEventListener('touchstart', hold); page.removeEventListener('touchend', release); page.removeEventListener('touchcancel', release)
    }
  }, [active, layout, duration])

  // Columnas que siguen hacia el lado: se detienen siempre al borde de una columna y se pueden pasar con el teclado o un pedal.
  useEffect(() => {
    if (!layout || layout.mode !== 'pages') return
    const el = sheetRef.current
    if (!el) return
    const { step, cols } = layout
    let timer = 0
    const settle = () => {
      const max = el.scrollWidth - el.clientWidth
      const target = Math.min(max, Math.round(el.scrollLeft / step) * step)
      if (el.scrollLeft < max - 1 && Math.abs(target - el.scrollLeft) > 1) el.scrollTo({ left: target, behavior: 'smooth' })
      const first = Math.round(el.scrollLeft / step) + 1, total = Math.max(cols, Math.round(el.scrollWidth / step))
      setColumns(c => c.first === first && c.total === total ? c : { first, total })
    }
    const onScroll = () => { window.clearTimeout(timer); timer = window.setTimeout(settle, 150) }
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return
      const dir = e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && t?.tagName !== 'BUTTON') ? 1
        : e.key === 'ArrowLeft' || e.key === 'PageUp' ? -1 : 0
      if (!dir) return
      e.preventDefault()
      el.scrollTo({ left: (Math.round(el.scrollLeft / step) + dir * cols) * step, behavior: 'smooth' })
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('keydown', onKey)
    timer = window.setTimeout(settle, 0)
    return () => { window.clearTimeout(timer); el.removeEventListener('scroll', onScroll); window.removeEventListener('keydown', onKey) }
  }, [layout])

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

  const shown = manualSize || layout?.size || 14
  const step = (delta: number) => update({ fontSize: Math.max(MIN_SIZE, Math.min(MAX_SIZE, Math.round(shown) + delta)) })
  const shift = (delta: number) => { const n = transpose + delta; update({ transpose: n > 11 || n < -11 ? 0 : n }) }
  const pace = (delta: number) => update({ duration: Math.max(MIN_DURATION, Math.min(MAX_DURATION, duration + delta)) })
  const toggle = () => {
    setAutoOpen(true)
    if (!active && mode === 'scroll') {
      // Si ya estaba al final, vuelve a partir desde arriba.
      const page = pageRef.current, el = sheetRef.current
      if (page && el && page.scrollTop >= el.offsetTop + el.offsetHeight - page.clientHeight + 20) page.scrollTop = 0
    }
    if (!active && mode === 'pages') {
      const el = sheetRef.current
      if (el && el.scrollLeft >= el.scrollWidth - el.clientWidth - 2) el.scrollLeft = 0
    }
    setPlaying(!active)
  }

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
          <button className="bar-value" onClick={() => update({ fontSize: 0 })} aria-label="Ajustar la letra para aprovechar la pantalla" disabled={!manualSize}>
            <small>Letra</small>
            <b>{manualSize ? manualSize : 'Auto'}</b>
          </button>
          <button onClick={() => step(1)} aria-label="Letra más grande" disabled={shown >= MAX_SIZE}><Plus size={16} /></button>
        </div>
        {layout && mode !== 'fit' && (
          <div className={`cancionero-auto${autoOpen ? ' open' : ''}`} role="group" aria-label="Desplazamiento automático">
            {mode === 'pages' && columns.total > layout.cols && (
              <span className="where" aria-label={`Columnas ${columns.first} a ${Math.min(columns.total, columns.first + layout.cols - 1)} de ${columns.total}`}>
                {columns.first}–{Math.min(columns.total, columns.first + layout.cols - 1)}<i>/{columns.total}</i>
              </span>
            )}
            {autoOpen && (
              <>
                <button onClick={() => pace(-DURATION_STEP)} disabled={duration <= MIN_DURATION} aria-label="Más rápido: la canción dura 15 segundos menos"><Minus size={16} /></button>
                <span className="time" aria-label={`Recorre la canción en ${clock(duration)}`}><small>Dura</small><b>{clock(duration)}</b></span>
                <button onClick={() => pace(DURATION_STEP)} disabled={duration >= MAX_DURATION} aria-label="Más lento: la canción dura 15 segundos más"><Plus size={16} /></button>
              </>
            )}
            <button className="play" onClick={toggle} aria-pressed={active} aria-label={active ? 'Pausar el desplazamiento' : 'Desplazar la canción automáticamente'}>
              {active ? <Pause size={18} /> : <Play size={18} />}
            </button>
          </div>
        )}
        {onEdit && <button className="bar-btn" onClick={onEdit} aria-label="Editar canción"><Pencil size={18} /></button>}
      </header>

      <main ref={pageRef} className="cancionero-page" data-mode={mode}>
        <div className="cancionero-title">
          <h1>{song.title}</h1>
          {song.artist && <p>{song.artist}</p>}
          <button className="star" onClick={onFavorite} aria-pressed={!!song.favorite} aria-label={song.favorite ? 'Quitar de favoritas' : 'Marcar como favorita'}>
            <Star size={18} fill={song.favorite ? 'currentColor' : 'none'} />
          </button>
        </div>
        <span ref={probeRef} className="cancionero-probe" aria-hidden>0000000000</span>
        <div ref={sheetRef} className="cancionero-sheet" data-ready={layout ? '' : undefined}
          tabIndex={mode === 'pages' ? 0 : undefined}>
          {blocks.map((block, i) => (
            <div key={i} className={block.spaced ? 'block spaced' : 'block'}>
              {block.lines.map((line, j) => <Line key={j} line={line} />)}
            </div>
          ))}
        </div>
        <SourceFooter song={song} online={online} />
      </main>
    </div>
  )
}

function Line({ line }: { line: SheetLine }) {
  if (line.kind === 'chords') {
    return (
      <div className={line.aligned ? 'chords' : 'chords loose'}>
        {line.segs!.map((seg, j) => seg.t === 'chord' ? <b key={j}>{seg.s}</b> : seg.t === 'space' ? seg.s : <span key={j} className={seg.t}>{seg.s}</span>)}
      </div>
    )
  }
  if (line.kind === 'label') return <div className="section">{line.text}</div>
  return <div className={line.kind === 'tab' ? 'lyric tab' : line.aligned ? 'lyric' : 'lyric loose'}>{line.text}</div>
}

/** Origen de la canción y cambio rápido a otra versión de LaCuerda. */
function SourceFooter({ song, online }: { song: CancioneroSong; online: boolean }) {
  const [versions, setVersions] = useState<SongVersion[] | null>(null)
  const [busy, setBusy] = useState<'list' | number | null>(null)
  const [error, setError] = useState('')
  const url = song.source_url
  if (!url || !/^https?:\/\//i.test(url)) return <div className="cancionero-source" />
  if (!/lacuerda\.net\//i.test(url)) {
    let host = url
    try { host = new URL(url).hostname.replace(/^www\./, '') } catch { /* se muestra tal cual */ }
    return (
      <div className="cancionero-source">
        <p>Copiada de {host}. <a href={url} target="_blank" rel="noopener noreferrer">Ver original <ExternalLink size={11} style={{ display: 'inline', verticalAlign: '-1px' }} /></a></p>
      </div>
    )
  }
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
