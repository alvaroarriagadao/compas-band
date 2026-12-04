// Importador de canciones desde LaCuerda. Solo se usa en el servidor (/api/cancionero/import).
import { normalizeBody } from './chords'

export class ImportError extends Error {
  constructor(message: string, public status = 400) { super(message) }
}

export interface ImportedSong { title: string; artist: string; text: string; source_url: string }

const MAX_BYTES = 1_500_000
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'

/** Solo lacuerda.net y sus subdominios, por https y sin puerto ni credenciales: esto no es un proxy abierto. */
export function validateLaCuerdaUrl(input: string): URL {
  const raw = String(input || '').trim()
  if (!raw) throw new ImportError('Pega el enlace de la canción en LaCuerda')
  let url: URL
  try { url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`) }
  catch { throw new ImportError('Ese enlace no es válido') }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new ImportError('Ese enlace no es válido')
  const host = url.hostname.toLowerCase().replace(/\.$/, '')
  if (host !== 'lacuerda.net' && !host.endsWith('.lacuerda.net')) throw new ImportError('Por ahora solo se puede importar desde lacuerda.net')
  if (url.username || url.password || (url.port && url.port !== '443' && url.port !== '80')) throw new ImportError('Ese enlace no es válido')
  url.protocol = 'https:'
  url.port = ''
  url.hash = ''
  return url
}

/** LaCuerda tiene páginas en UTF-8 y en ISO-8859-1. Si los bytes no son UTF-8 válido se leen como Latin-1. */
export function decodeHtml(bytes: Uint8Array, contentType = ''): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    const head = new TextDecoder('latin1').decode(bytes.subarray(0, 2048))
    const declared = (/charset=["']?\s*([\w-]+)/i.exec(contentType) || /charset=["']?\s*([\w-]+)/i.exec(head) || [])[1]?.toLowerCase()
    const label = declared && !/^utf-?8$/.test(declared) ? declared : 'windows-1252'
    try { return new TextDecoder(label).decode(bytes) } catch { return new TextDecoder('windows-1252').decode(bytes) }
  }
}

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', uuml: 'ü',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', Uuml: 'Ü',
  iexcl: '¡', iquest: '¿', ordm: 'º', ordf: 'ª', deg: '°', laquo: '«', raquo: '»',
  agrave: 'à', egrave: 'è', igrave: 'ì', ograve: 'ò', ugrave: 'ù', ccedil: 'ç', Ccedil: 'Ç',
  ndash: '–', mdash: '—', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', sharp: '♯', flat: '♭',
}
export function decodeEntities(s: string) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m
    }
    return ENTITIES[e] ?? ENTITIES[e.toLowerCase()] ?? m
  })
}

/** Quita las etiquetas conservando el texto, los espacios y los saltos de línea tal cual. */
function stripTags(html: string) {
  return decodeEntities(html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/?[a-z][^>]*>/gi, ''))
}
const inline = (html: string) => stripTags(html).replace(/\s+/g, ' ').trim()

function titleCase(s: string) {
  return s.toLowerCase().replace(/(^|[\s(¿¡"'-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())
}

/**
 * Extrae título, artista y texto de una página de canción de LaCuerda.
 * La página trae dos <pre>: uno vacío (#tCode) y el de la canción dentro de #t_body, con
 * <A> alrededor de cada acorde y <div></div> al inicio de las líneas de acordes.
 */
export function parseLaCuerda(html: string): { title: string; artist: string; text: string } {
  const pres = [...html.matchAll(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi)].map(m => m[1])
  const inBody = /<div[^>]*\bid=["']?t_body["']?[^>]*>\s*<pre\b[^>]*>([\s\S]*?)<\/pre>/i.exec(html)?.[1]
  const candidates = (inBody !== undefined ? [inBody] : pres).map(p => normalizeBody(stripTags(p)))
  const text = candidates.sort((a, b) => b.length - a.length)[0] || ''
  if (!text.trim()) throw new ImportError('No encontré la letra en esa página. ¿Es el enlace de una canción?', 422)

  let title = inline(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1] || '')
  let artist = inline(/<h2\b[^>]*>([\s\S]*?)<\/h2>/i.exec(html)?.[1] || '')
  if (!title || !artist) {
    // <TITLE>A DIOS LE PIDO, Juanes: Acordes</TITLE>
    const t = inline(/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] || '').replace(/:\s*[^:]*$/, '')
    const cut = t.lastIndexOf(',')
    const tTitle = cut > 0 ? t.slice(0, cut).trim() : t
    const tArtist = cut > 0 ? t.slice(cut + 1).trim() : ''
    if (!title && tTitle) title = tTitle === tTitle.toUpperCase() ? titleCase(tTitle) : tTitle
    if (!artist) artist = tArtist
  }
  return { title: capital(title) || 'Canción sin título', artist: capital(artist), text }
}

/** Descarga la página (siguiendo solo redirecciones dentro de lacuerda.net) y la convierte en una canción. */
export async function importFromLaCuerda(input: string, fetchImpl: typeof fetch = fetch): Promise<ImportedSong> {
  let url = validateLaCuerdaUrl(input)
  // La portada de una canción (sin .shtml) lista sus versiones: se importa la mejor con letra y acordes.
  const cover = /^\/([a-z0-9_]+)\/([a-z0-9_]+)$/.exec(url.pathname)
  if (cover) {
    const versions = await songVersions(cover[1], cover[2], fetchImpl).catch(() => [])
    const best = versions.find(v => v.type === 'R') ?? versions[0]
    url = new URL(songUrl(cover[1], cover[2], best?.version ?? 1))
  }
  let page: { html: string; url: URL; status: number } | null
  try { page = await getPage(url, fetchImpl) }
  catch (e) {
    if (e instanceof ImportError) throw e
    throw new ImportError('No pude conectarme con LaCuerda. Intenta de nuevo en un momento.', 502)
  }
  if (!page) throw new ImportError('LaCuerda redirige demasiadas veces ese enlace.', 502)
  if (page.status === 404) throw new ImportError('LaCuerda no tiene una canción en ese enlace. Revisa que esté completo.', 404)
  if (page.status !== 200) throw new ImportError(`LaCuerda respondió con un error (${page.status}).`, 502)
  return { ...parseLaCuerda(page.html), source_url: page.url.toString() }
}

/** Descarga una página de LaCuerda. Las redirecciones se siguen a mano para validar cada destino. */
async function getPage(target: URL, fetchImpl: typeof fetch): Promise<{ html: string; url: URL; status: number } | null> {
  let url = target
  for (let hop = 0; hop < 4; hop++) {
    const res = await fetchImpl(url, {
      redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(12_000),
      headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml', 'accept-language': 'es-CL,es;q=0.9' },
    })
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      url = validateLaCuerdaUrl(new URL(res.headers.get('location')!, url).toString())
      continue
    }
    if (!res.ok) return { html: '', url, status: res.status }
    const bytes = new Uint8Array(await res.arrayBuffer())
    if (bytes.byteLength > MAX_BYTES) throw new ImportError('Esa página es demasiado grande para importarla.', 422)
    return { html: decodeHtml(bytes, res.headers.get('content-type') || ''), url, status: 200 }
  }
  return null
}

// ---------- buscador ----------
export interface SearchResult {
  title: string
  artist: string
  /** Portada de la canción en LaCuerda; al importarla se elige su mejor versión con letra y acordes. */
  url: string
  /** Números de versión con letra y acordes. */
  chordVersions: number[]
  versions: number
}

const SLUG = /^[a-z0-9_]+$/
const BASE = 'https://acordes.lacuerda.net'
const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ]+/g, ' ').trim()

export function songUrl(artistSlug: string, songSlug: string, version = 1) {
  return `${BASE}/${artistSlug}/${songSlug}${version > 1 ? `-${version}` : ''}.shtml`
}
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)   // LaCuerda escribe "los Prisioneros", "la Flaca"

/** lcd="RBKTR-12345": tipo de cada versión (R = letra y acordes) y, tras el guion, las versiones de mejor a peor. */
function readVersions(lcd: string) {
  const [types = '', order = ''] = lcd.split('-')
  const ranked = order.split('').map(Number).filter(n => n >= 1 && n <= types.length)
  return { chordVersions: ranked.filter(n => types[n - 1] === 'R'), ranked }
}

interface RawResult extends SearchResult { artistSlug: string; songSlug: string }
function makeResult(title: string, artist: string, artistSlug: string, songSlug: string, lcd: string): RawResult | null {
  if (!SLUG.test(artistSlug) || !SLUG.test(songSlug) || !title) return null
  const { chordVersions, ranked } = readVersions(lcd)
  return { title: capital(title), artist: capital(artist), artistSlug, songSlug, chordVersions, versions: ranked.length || 1, url: `${BASE}/${artistSlug}/${songSlug}` }
}

/**
 * Resultados de busca.php. Cada canción viene sin enlace: la página trae dos arreglos (hds, fns)
 * y una función lOpen que dice con qué índice leerlos (n o NMAX-n, cambia en cada respuesta).
 */
export function parseSearchPage(html: string): RawResult[] {
  const list = (name: string) => [...(new RegExp(`var ${name}\\s*=\\s*\\[([^\\]]*)\\]`).exec(html)?.[1] || '').matchAll(/'([^']*)'/g)].map(m => m[1])
  const fns = list('fns')
  const nmax = Number(/var NMAX\s*=\s*(\d+)/.exec(html)?.[1] ?? fns.length - 1)
  const expr = /function lOpen[^{]*\{[^}]*?fns\[([^\]]+)\]/.exec(html)?.[1]?.replace(/\s/g, '')
  const rows: { n: number; lcd: string; title: string; artist: string; artistSlug: string }[] = []
  for (const row of html.matchAll(/<a href="\/([a-z0-9_]+)\/">([^<]*)<\/a>\s*<\/td>\s*<td>\s*<ul[^>]*>([\s\S]*?)<\/ul>/gi)) {
    for (const li of row[3].matchAll(/<li id='r(\d+)' lcd='([^']*)'>\s*<a[^>]*>([\s\S]*?)<\/a>/gi)) {
      rows.push({ n: Number(li[1]), lcd: li[2], title: inline(li[3]), artist: inline(row[2]), artistSlug: row[1] })
    }
  }
  if (!rows.length || !fns.length) return []
  const pick = (reversed: boolean, n: number) => fns[reversed ? nmax - n : n] || ''
  // Si lOpen no se pudo leer, se elige el orden cuyos nombres de archivo se parecen más a los títulos.
  const likeness = (reversed: boolean) => rows.reduce((acc, r) => {
    const words = plain(r.title).split(' ')
    const slug = pick(reversed, r.n).split('_')
    return acc + words.filter(w => slug.includes(w)).length / Math.max(1, words.length)
  }, 0)
  const reversed = expr === 'NMAX-n' ? true : expr === 'n' ? false : likeness(true) > likeness(false)
  return rows.map(r => makeResult(r.title, r.artist, r.artistSlug, pick(reversed, r.n), r.lcd)).filter((r): r is RawResult => r !== null)
}

/** Página de un artista (busca.php redirige ahí cuando lo buscado es el nombre exacto de un artista). */
export function parseArtistPage(html: string, artistSlug: string): RawResult[] {
  const artist = inline(/class=['"]?bTit['"]?>\s*<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1] || '') || artistSlug.replace(/_/g, ' ')
  const songs: RawResult[] = []
  const byId = new Map<number, RawResult>()
  for (const li of html.matchAll(/<li id='r(\d+)' lcd='([^']*)'>\s*<a href=["']([a-z0-9_]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const r = makeResult(inline(li[4].replace(/<em>[\s\S]*?<\/em>/gi, '')), artist, artistSlug, li[3], li[2])
    if (r) { songs.push(r); byId.set(Number(li[1]), r) }
  }
  // popOrder: las más populares primero
  const pop = [...(/var popOrder\s*=\s*\[([^\]]*)\]/.exec(html)?.[1] || '').matchAll(/\d+/g)].map(m => byId.get(Number(m[0]))).filter((r): r is RawResult => !!r)
  return pop.length ? [...pop, ...songs.filter(s => !pop.includes(s))] : songs
}

/** LaCuerda ordena mal por relevancia: aquí se reordena según cuánto calza lo buscado con título y artista. */
export function rankResults(query: string, results: RawResult[], limit = 25): SearchResult[] {
  const tokens = plain(query).split(' ').filter(Boolean)
  const seen = new Set<string>()
  const scored: { r: RawResult; score: number; i: number }[] = []
  results.forEach((r, i) => {
    const key = `${r.artistSlug}/${r.songSlug}`
    if (seen.has(key)) return
    seen.add(key)
    const title = plain(r.title).split(' ')
    const artist = plain(r.artist + ' ' + r.artistSlug.replace(/_/g, ' ')).split(' ')
    const inTitle = tokens.filter(t => title.includes(t)).length
    const inArtist = tokens.filter(t => !title.includes(t) && artist.includes(t)).length
    const partial = tokens.filter(t => !title.includes(t) && !artist.includes(t) && [...title, ...artist].some(w => w.startsWith(t) || (t.length > 3 && w.includes(t)))).length
    const covered = (inTitle + inArtist + partial * 0.6) / Math.max(1, tokens.length)
    if (covered === 0) return
    const extra = title.filter(w => !tokens.includes(w)).length
    const score = covered * 10 + (inTitle === title.length && extra === 0 ? 4 : 0) - extra * 0.5
      + (r.chordVersions.length ? 2 : 0) + Math.min(r.versions, 9) * 0.3
    scored.push({ r, score, i })
  })
  scored.sort((a, b) => b.score - a.score || a.i - b.i)
  return scored.slice(0, limit).map(({ r }) => ({ title: r.title, artist: r.artist, url: r.url, chordVersions: r.chordVersions, versions: r.versions }))
}

/** Busca canciones en LaCuerda por título, artista o ambos. */
export async function searchLaCuerda(query: string, fetchImpl: typeof fetch = fetch): Promise<SearchResult[]> {
  const q = query.replace(/\s+/g, ' ').trim().slice(0, 80)
  if (plain(q).length < 2) throw new ImportError('Escribe al menos dos letras para buscar')
  const page = (canc: number) => {
    const u = new URL(`${BASE}/busca.php`)
    u.search = new URLSearchParams({ lang: 'ES', exp: q, canc: String(canc), ord: '', ini: '0' }).toString()
    return getPage(u, fetchImpl).catch(() => null)
  }
  // 0 = búsqueda general (calza "artista + canción"), 1 = solo en títulos de canciones
  const pages = (await Promise.all([page(0), page(1)])).map(p => (p && p.status === 200 ? p : null))
  if (pages.every(p => p === null)) throw new ImportError('No pude conectarme con el buscador de LaCuerda. Intenta de nuevo en un momento.', 502)
  const all: RawResult[] = []
  for (const p of pages) {
    if (!p) continue
    const artistSlug = /^\/([a-z0-9_]+)\/$/.exec(p.url.pathname)?.[1]
    all.push(...(artistSlug ? parseArtistPage(p.html, artistSlug).slice(0, 40) : parseSearchPage(p.html)))
  }
  return rankResults(q, all)
}

// ---------- versiones de una canción ----------
export interface SongVersion { version: number; url: string; current: boolean }

/** Versiones de una canción en el orden de su portada: de mejor a peor según LaCuerda. type "R" = letra y acordes. */
async function songVersions(artistSlug: string, songSlug: string, fetchImpl: typeof fetch) {
  const page = await getPage(new URL(`${BASE}/${artistSlug}/${songSlug}`), fetchImpl)
  if (!page || page.status !== 200) throw new ImportError('No pude consultar las versiones en LaCuerda.', 502)
  const out: { version: number; type: string }[] = []
  for (const li of page.html.matchAll(/<li id='liElm\d+'[\s\S]*?tipoIcon ti([A-Z])[\s\S]*?<a href='([a-z0-9_]+?)(?:-(\d))?\.shtml'/gi)) {
    if (li[2] === songSlug) out.push({ version: Number(li[3] || 1), type: li[1] })
  }
  return out
}

/** Versiones con letra y acordes de la misma canción, de mejor a peor. */
export async function listChordVersions(input: string, fetchImpl: typeof fetch = fetch): Promise<SongVersion[]> {
  const url = validateLaCuerdaUrl(input)
  const m = /^\/([a-z0-9_]+)\/([a-z0-9_]+?)(?:-(\d))?(?:\.shtml)?$/.exec(url.pathname)
  if (!m) throw new ImportError('Ese enlace no es de una canción de LaCuerda')
  const [, artistSlug, songSlug, cur] = m
  let all: { version: number; type: string }[]
  try { all = await songVersions(artistSlug, songSlug, fetchImpl) }
  catch (e) { throw e instanceof ImportError ? e : new ImportError('No pude consultar las versiones en LaCuerda.', 502) }
  return all.filter(v => v.type === 'R').map(v => ({ version: v.version, url: songUrl(artistSlug, songSlug, v.version), current: v.version === Number(cur || 1) }))
}
