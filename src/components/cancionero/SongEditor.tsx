'use client'

import { useEffect, useState } from 'react'
import { X, Trash2, ClipboardPaste, ExternalLink } from 'lucide-react'
import type { SongDraft } from '@/lib/cancionero-store'

const field: React.CSSProperties = { background: 'var(--bg-elevated)', border: '1px solid var(--border)', color: 'var(--text-primary)', fontSize: 16 }

/** Editar o crear una canción: título, artista y el texto con los acordes sobre la letra. */
export function SongEditor({ initial, isNew, onSave, onCancel, onDelete }: {
  initial: SongDraft; isNew: boolean
  onSave: (draft: SongDraft) => Promise<void> | void; onCancel: () => void; onDelete?: () => void
}) {
  const [title, setTitle] = useState(initial.title)
  const [artist, setArtist] = useState(initial.artist)
  const [body, setBody] = useState(initial.body)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const changed = title !== initial.title || artist !== initial.artist || body !== initial.body

  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])

  async function submit() {
    if (!title.trim()) return setError('Ponle un título a la canción')
    if (!body.trim()) return setError('Pega o escribe la letra con sus acordes')
    setSaving(true)
    await onSave({ ...initial, title, artist, body })
    setSaving(false)
  }
  async function paste() {
    try {
      const text = await navigator.clipboard.readText()
      if (text.trim()) { setBody(text); setError('') }
      else setError('El portapapeles está vacío: copia primero la letra con sus acordes.')
    } catch { setError('El navegador no dejó leer el portapapeles. Mantén presionado el cuadro de texto y elige Pegar.') }
  }
  let sourceHost = ''
  try { if (initial.source_url) sourceHost = new URL(initial.source_url).hostname.replace(/^www\./, '') } catch { /* enlace inválido */ }

  function cancel() {
    if (changed && !window.confirm('¿Descartar los cambios?')) return
    onCancel()
  }

  return (
    <div className="cancionero-editor" role="dialog" aria-label={isNew ? 'Nueva canción' : `Editar ${initial.title}`}>
      <div className="max-w-xl mx-auto px-4 pb-28" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 16px)' }}>
        <div className="flex items-center justify-between mb-4">
          <h1 className="text-lg font-black" style={{ color: 'var(--text-primary)' }}>{isNew ? 'Nueva canción' : 'Editar canción'}</h1>
          <button onClick={cancel} aria-label="Cerrar sin guardar" className="w-11 h-11 -mr-2 flex items-center justify-center rounded-xl" style={{ color: 'var(--text-secondary)' }}><X size={20} /></button>
        </div>

        <label className="block mb-3">
          <span className="text-xs font-semibold block mb-1" style={{ color: 'var(--text-muted)' }}>Título</span>
          <input value={title} onChange={e => setTitle(e.target.value)} placeholder="A Dios le pido" autoFocus={isNew}
            className="w-full px-3.5 py-2.5 rounded-xl outline-none" style={field} />
        </label>
        <label className="block mb-3">
          <span className="text-xs font-semibold block mb-1" style={{ color: 'var(--text-muted)' }}>Artista</span>
          <input value={artist} onChange={e => setArtist(e.target.value)} placeholder="Juanes"
            className="w-full px-3.5 py-2.5 rounded-xl outline-none" style={field} />
        </label>
        {isNew && !body.trim() && (
          <div className="flex flex-wrap gap-2 mb-3">
            {sourceHost && (
              <a href={initial.source_url!} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-sm font-semibold"
                style={{ background: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border)' }}>
                <ExternalLink size={15} /> Abrir {sourceHost}
              </a>
            )}
            <button type="button" onClick={paste} className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-sm font-bold" style={{ background: 'var(--accent)', color: '#000' }}>
              <ClipboardPaste size={15} /> Pegar lo copiado
            </button>
          </div>
        )}
        <label className="block">
          <span className="text-xs font-semibold block mb-1" style={{ color: 'var(--text-muted)' }}>Letra y acordes</span>
          <textarea value={body} onChange={e => setBody(e.target.value)} wrap="off" spellCheck={false} autoCapitalize="off" autoCorrect="off"
            placeholder={'LAm              REm\nQue mis ojos se despierten\n               MI\ncon la luz de tu mirada'}
            className="cancionero-textarea w-full px-3 py-3 rounded-xl outline-none" style={{ ...field, fontSize: 14 }} rows={16} />
        </label>
        <p className="text-[11px] mt-2 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
          Escribe los acordes en una línea aparte, justo encima de la letra, y usa espacios para ubicarlos sobre la sílaba.
          Sirven en español (LAm, SOL7) o en inglés (Am, G7).
        </p>
        {error && <p className="text-xs mt-3" role="alert" style={{ color: 'var(--red)' }}>{error}</p>}

        {onDelete && (
          <button onClick={onDelete} className="mt-8 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold"
            style={{ background: 'rgba(239,68,68,0.12)', color: 'var(--red)', border: '1px solid rgba(239,68,68,0.25)' }}>
            <Trash2 size={15} /> Eliminar canción
          </button>
        )}
      </div>

      <div className="cancionero-editor-actions">
        <div className="max-w-xl mx-auto flex gap-2 px-4">
          <button onClick={submit} disabled={saving} className="flex-1 py-3 rounded-xl text-sm font-bold" style={{ background: 'var(--accent)', color: '#000', opacity: saving ? 0.5 : 1 }}>
            {saving ? 'Guardando…' : isNew ? 'Guardar canción' : 'Guardar cambios'}
          </button>
          <button onClick={cancel} className="px-5 py-3 rounded-xl text-sm font-bold" style={{ background: 'var(--bg-elevated)', color: 'var(--text-secondary)', border: '1px solid var(--border)' }}>Cancelar</button>
        </div>
      </div>
    </div>
  )
}
