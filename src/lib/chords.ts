// Cancionero: detección de líneas de acordes y transporte.
// El texto se guarda plano (acordes en una línea sobre la letra) y se interpreta al mostrarlo.

export interface ParsedChord {
  open: string          // "(" si el acorde venía entre paréntesis
  root: string          // DO..SI o A..G
  acc: string           // '', '#' o 'b'
  quality: string       // m, 7, maj7, sus4…
  bassRoot: string      // bajo después de "/", o ''
  bassAcc: string
  close: string
}

export type Seg =
  | { t: 'chord'; s: string; chord: ParsedChord }
  | { t: 'filler'; s: string }   // |, -, x2, (bis)… dentro de una línea de acordes
  | { t: 'label'; s: string }    // "Intro:" al inicio de una línea de acordes
  | { t: 'note'; s: string }     // anotación dentro de una línea de acordes: "(4 veces)", "PAUSA"
  | { t: 'space'; s: string }

export type LineKind = 'chords' | 'label' | 'tab' | 'lyrics' | 'empty'

const ROOT = '(?:DO|RE|MI|FA|SOL|LA|SI|[A-G])'
const ACC = '[#b♯♭]?'
// Incluye las cifras brasileñas: 7M, 5+, (4/9), 6/9, º
const QUALITY = '(?:maj|min|dim|aug|sus|add|m|M|\\d|\\+|-|°|º|ø|Δ|\\(|\\)|[#b♯♭](?=\\d)|/(?=\\d))*'
const CHORD_RE = new RegExp(`^(\\(?)(${ROOT})(${ACC})(${QUALITY})(?:/(${ROOT})(${ACC}))?(\\)?)$`)

// Rellenos que pueden acompañar a los acordes sin dejar de ser una línea de acordes.
const FILLER_RE = /^(?:\|+:?|:?\|+|:\|+:|-+|–+|—+|\/|%|\(|\)|\*+|\(?x\s?\d+\)?|\(?\d+\s?x\)?|\(?bis\)?|n\.?c\.?|\.{3}|…)$/i

const SECTION_WORDS =
  'intro|introducci[oó]n|verso|estrofa|coro|estribillo|pre[- ]?coro|pre[- ]?estribillo|puente|solo|interludio|intermedio|' +
  'instrumental|final|outro|coda|bridge|chorus|verse|riff|requinto|punteo|inicio|entrada'
const SECTION_RE = new RegExp(
  `^[\\s\\[(*#=–—-]*(?:${SECTION_WORDS})(?![a-záéíóúñ])[\\s\\dIVX.°ºª]*(?:\\(?(?:x\\s?\\d+|\\d+\\s?x|bis)\\)?)?[\\s\\])*=:.–—-]*$`, 'i')
const BRACKET_RE = /^\s*\[[^\]]{1,40}\]\s*$/
const SHORT_COLON_RE = /^\s*[^\s:][^:]{0,28}:\s*$/
const SECTION_START_RE = new RegExp(`^(?:${SECTION_WORDS})$`, 'i')

function normAcc(a: string) { return a === '♯' ? '#' : a === '♭' ? 'b' : a }

export function parseChord(token: string): ParsedChord | null {
  const m = CHORD_RE.exec(token)
  if (!m) return null
  return { open: m[1], root: m[2], acc: normAcc(m[3]), quality: m[4], bassRoot: m[5] || '', bassAcc: normAcc(m[6] || ''), close: m[7] }
}

export function isChord(token: string) { return parseChord(token) !== null }

const SPLIT_RE = /([-–—,|:]+|\)x\d*|[()]|\d+x|x\d+)/i
const SPLIT_PART_RE = /^(?:[-–—,|:]+|\)x\d*|[()]|\d+x|x\d+)$/i
function lastSolid(segs: Seg[]) {
  for (let i = segs.length - 1; i >= 0; i--) if (segs[i].t !== 'space') return segs[i].s
  return ''
}

/** Divide un tramo sin etiqueta en acordes, rellenos y espacios. Devuelve null si algún token no calza. */
function chordTokens(text: string): Seg[] | null {
  const segs: Seg[] = []
  let chords = 0
  for (const m of text.matchAll(/\s+|\S+/g)) {
    const tok = m[0]
    if (/^\s/.test(tok)) { segs.push({ t: 'space', s: tok.replace(/\t/g, '    ') }); continue }
    const chord = parseChord(tok)
    if (chord) { segs.push({ t: 'chord', s: tok, chord }); chords++; continue }
    if (FILLER_RE.test(tok)) { segs.push({ t: 'filler', s: tok }); continue }
    // Repeticiones escritas con espacios: "(LAm FA) x 4", "(LAm FA)x 4"
    const prev = lastSolid(segs)
    if (prev && ((/^x$/i.test(tok) && prev.endsWith(')')) || (/^\d{1,2}$/.test(tok) && /x$/i.test(prev)))) { segs.push({ t: 'filler', s: tok }); continue }
    // Acordes pegados con guiones, comas, barras de compás o repeticiones: LAm-FA-DO, |DO|SOL|, 4x(LAm, FA)x2
    const parts = tok.split(SPLIT_RE).filter(p => p !== '')
    if (parts.length < 2) return null
    for (const p of parts) {
      if (SPLIT_PART_RE.test(p)) { segs.push({ t: 'filler', s: p }); continue }
      const c = parseChord(p)
      if (!c) return null
      segs.push({ t: 'chord', s: p, chord: c }); chords++
    }
  }
  return chords > 0 ? segs : null
}

/**
 * Segunda oportunidad para líneas de acordes con anotaciones: "C#m F# A C#m (4 veces) PAUSA",
 * "(solo percusión)      (Am F)x 4". Las notas entre paréntesis no cuentan; las palabras sueltas
 * se toleran solo si casi todo lo demás son acordes.
 */
function annotatedChordTokens(text: string): Seg[] | null {
  const segs: Seg[] = []
  let chords = 0, words = 0
  for (const piece of text.split(/(\([^()]{1,40}\))/)) {
    if (!piece) continue
    const strict = chordTokens(piece)
    if (strict) { segs.push(...strict); chords += strict.filter(x => x.t === 'chord').length; continue }
    if (piece.startsWith('(') && piece.endsWith(')')) { segs.push({ t: 'note', s: piece }); continue }
    for (const m of piece.matchAll(/\s+|\S+/g)) {
      const tok = m[0]
      if (/^\s/.test(tok)) { segs.push({ t: 'space', s: tok }); continue }
      const one = chordTokens(tok)
      if (one) { segs.push(...one); chords += one.filter(x => x.t === 'chord').length; continue }
      const prev = lastSolid(segs)
      const repeat = FILLER_RE.test(tok) || (/^x$/i.test(tok) && prev.endsWith(')')) || (/^\d{1,2}$/.test(tok) && /x$/i.test(prev))
      if (!repeat) words++
      segs.push({ t: repeat ? 'filler' : 'note', s: tok })
    }
  }
  if (words === 0) return chords >= 2 ? segs : null
  return chords >= 3 && chords / (chords + words) >= 0.75 ? segs : null
}

/**
 * Una línea es de acordes si todos sus tokens son acordes o rellenos.
 * Se permite una etiqueta inicial: "Intro: LAm FA", "[Coro] DO SOL" o "Intro LAm FA".
 */
export function parseChordLine(line: string): Seg[] | null {
  if (!line.trim() || isTabLine(line)) return null   // "E|-----------|" es tablatura, no el acorde MI
  // Primero la lectura estricta (con o sin etiqueta); las anotaciones son el último recurso.
  return chordLineWith(line, chordTokens) ?? chordLineWith(line, annotatedChordTokens)
}

function chordLineWith(line: string, tokens: (text: string) => Seg[] | null): Seg[] | null {
  const plain = tokens(line)
  if (plain) return plain

  const withLabel = (label: string, rest: string): Seg[] | null => {
    const segs = tokens(rest)
    return segs ? [{ t: 'label', s: label }, ...segs] : null
  }
  const colon = line.indexOf(':')
  if (colon > 0 && line.slice(0, colon).trim().length <= 24) {
    const r = withLabel(line.slice(0, colon + 1), line.slice(colon + 1))
    if (r) return r
  }
  const bracket = /^(\s*\[[^\]]{1,24}\])(.*)$/.exec(line)
  if (bracket) {
    const r = withLabel(bracket[1], bracket[2])
    if (r) return r
  }
  const word = /^(\s*)(\S+)(\s.*)$/.exec(line)
  if (word && SECTION_START_RE.test(word[2])) {
    const r = withLabel(word[1] + word[2], word[3])
    if (r) return r
  }
  return null
}

export function isChordLine(line: string) { return parseChordLine(line) !== null }

/** "Coro:", "Intro", "Estribillo", "Puente", "[Verso]"… */
export function isSectionLabel(line: string) {
  const t = line.trim()
  if (!t || t.length > 44) return false
  if (BRACKET_RE.test(t) || SECTION_RE.test(t)) return true
  return SHORT_COLON_RE.test(t) && t.split(/\s+/).length <= 4
}

/** Tablatura (e|---3---|): no se parte ni se usa para ajustar el tamaño. */
function isTabLine(line: string) {
  if (!/[-–]{4,}/.test(line)) return false
  const dashes = (line.match(/[-–|]/g) || []).length
  return dashes / line.trim().length > 0.5
}

export function classifyLine(line: string): LineKind {
  if (!line.trim()) return 'empty'
  if (isChordLine(line)) return 'chords'
  if (isSectionLabel(line)) return 'label'
  if (isTabLine(line)) return 'tab'
  return 'lyrics'
}

// ---------- transporte ----------
const NATURAL: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11, DO: 0, RE: 2, MI: 4, FA: 5, SOL: 7, LA: 9, SI: 11 }
const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const FLATS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']
const SPANISH: Record<string, string> = { C: 'DO', D: 'RE', E: 'MI', F: 'FA', G: 'SOL', A: 'LA', B: 'SI' }

function transposeNote(root: string, acc: string, semitones: number, flats: boolean) {
  const from = NATURAL[root] + (acc === '#' ? 1 : acc === 'b' ? -1 : 0)
  const name = (flats ? FLATS : SHARPS)[(((from + semitones) % 12) + 12) % 12]
  return root.length > 1 ? SPANISH[name[0]] + name.slice(1) : name
}

/**
 * Transporta un acorde manteniendo su notación (española o inglesa).
 * Usa bemoles si el acorde original tenía bemol y sostenidos si no. El bajo también se transporta.
 */
export function transposeChord(c: ParsedChord, semitones: number): string {
  const flats = c.acc === 'b' || c.bassAcc === 'b'
  const bass = c.bassRoot ? '/' + transposeNote(c.bassRoot, c.bassAcc, semitones, flats) : ''
  return c.open + transposeNote(c.root, c.acc, semitones, flats) + c.quality + bass + c.close
}

/** Transporta un token suelto; si no es un acorde lo devuelve igual. */
export function transposeToken(token: string, semitones: number) {
  const c = parseChord(token)
  return c && semitones % 12 !== 0 ? transposeChord(c, semitones) : token
}

/**
 * Transporta una línea de acordes ya segmentada. Si un acorde cambia de largo,
 * ajusta los espacios que le siguen para que los demás no se corran de columna.
 */
export function transposeSegs(segs: Seg[], semitones: number): Seg[] {
  if (semitones % 12 === 0) return segs
  const out: Seg[] = []
  let debt = 0 // caracteres de más (+) o de menos (−) respecto de la línea original
  segs.forEach((seg, i) => {
    if (seg.t === 'chord') {
      const s = transposeChord(seg.chord, semitones)
      debt += s.length - seg.s.length
      out.push({ t: 'chord', s, chord: parseChord(s) ?? seg.chord })
    } else if (seg.t === 'space') {
      let w = seg.s.length
      const last = !segs.slice(i + 1).some(x => x.t !== 'space')
      if (debt > 0) { const take = Math.min(debt, last ? w : w - 1); w -= take; debt -= take }
      else if (debt < 0 && !last) { w -= debt; debt = 0 }
      out.push({ t: 'space', s: ' '.repeat(w) })
    } else out.push(seg)
  })
  return out
}

export function transposeLine(line: string, semitones: number): string {
  const segs = parseChordLine(line)
  return segs ? transposeSegs(segs, semitones).map(s => s.s).join('') : line
}

// ---------- hoja lista para mostrar ----------
export interface SheetLine {
  kind: LineKind
  text: string
  segs?: Seg[]
  /** Va alineada con acordes (línea de acordes o la letra justo debajo): nunca se parte. */
  aligned: boolean
}

/**
 * `fitLength`: largo de línea que la hoja debe poder mostrar sin partir. Son todas las líneas de acordes
 * y casi toda la letra que va debajo; el 10 % más largo de la letra puede doblarse al final (después del
 * último acorde, así que no se desalinea) en vez de achicar toda la canción por un par de versos.
 * `chordLength`: la línea de acordes más larga; mientras esa quepa, doblar la letra no desalinea nada.
 */
export function buildSheet(body: string, semitones = 0): { lines: SheetLine[]; fitLength: number; chordLength: number } {
  const raw = body.replace(/\r\n?/g, '\n').split('\n')
  const lines: SheetLine[] = []
  const lyricLengths: number[] = []
  let chordLength = 0
  let prevChords = false
  for (const original of raw) {
    const segs = parseChordLine(original)
    if (segs) {
      const moved = transposeSegs(segs, semitones)
      const text = moved.map(s => s.s).join('')
      // Con anotaciones ("(4 veces) PAUSA") suele ser una línea instrumental larga: puede partirse y no achica la hoja.
      const aligned = !segs.some(x => x.t === 'note')
      lines.push({ kind: 'chords', text, segs: moved, aligned })
      if (aligned) chordLength = Math.max(chordLength, text.trimEnd().length, original.trimEnd().length)
      prevChords = aligned
      continue
    }
    const kind: LineKind = !original.trim() ? 'empty' : isSectionLabel(original) ? 'label' : isTabLine(original) ? 'tab' : 'lyrics'
    // Un enlace bajo una línea de acordes no es letra: puede partirse y no achica la hoja.
    const aligned = kind === 'lyrics' && prevChords && !/https?:\/\/|www\./i.test(original)
    if (aligned) lyricLengths.push(original.trimEnd().length)
    lines.push({ kind, text: original, aligned })
    prevChords = false
  }
  lyricLengths.sort((a, b) => a - b)
  const typical = lyricLengths.length ? lyricLengths[Math.ceil(lyricLengths.length * 0.9) - 1] : 0
  return { lines, fitLength: Math.max(chordLength, typical), chordLength }
}

export interface SheetBlock {
  lines: SheetLine[]
  /** Venía separado del bloque anterior por uno o más renglones en blanco. */
  spaced: boolean
}

/**
 * Agrupa la hoja en bloques que no deben quedar partidos entre dos columnas
 * (etiqueta + acordes + su letra) y junta los renglones en blanco seguidos en una sola separación.
 */
export function groupSheet(lines: SheetLine[]): SheetBlock[] {
  const blocks: SheetBlock[] = []
  let spaced = false
  let i = 0
  while (i < lines.length) {
    const line = lines[i++]
    if (line.kind === 'empty') { spaced = blocks.length > 0; continue }
    const group = [line]
    if (line.kind === 'label' && lines[i]?.kind === 'chords') group.push(lines[i++])
    if (group[group.length - 1].kind === 'chords' && lines[i]?.kind === 'lyrics' && lines[i].aligned) group.push(lines[i++])
    blocks.push({ lines: group, spaced })
    spaced = false
  }
  return blocks
}

/** Cuántas columnas de `lineWidth` px caben en `width` px dejando `gap` px entre ellas (entre 1 y 6). */
export function columnsThatFit(width: number, gap: number, lineWidth: number) {
  if (!(lineWidth > 0) || !(width > 0)) return 1
  return Math.max(1, Math.min(6, Math.floor((width + gap) / (lineWidth + gap))))
}

/** Limpia un texto pegado o importado: saltos de línea, tabulaciones y espacios finales. */
export function normalizeBody(text: string) {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').replace(/[\u200b\u200c\u200d\ufeff]/g, '').split('\n').map(l => {
    let out = ''
    for (const ch of l) out += ch === '\t' ? ' '.repeat(8 - (out.length % 8)) : ch
    return out.trimEnd()
  })
  while (lines.length && !lines[0].trim()) lines.shift()
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
  return lines.join('\n')
}
