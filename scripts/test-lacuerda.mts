// Pruebas del importador de LaCuerda.
// Ejecutar: npx tsx scripts/test-lacuerda.mts          (sin red)
//           npx tsx scripts/test-lacuerda.mts --live   (además descarga una página real)
import assert from 'node:assert/strict'
import { validateLaCuerdaUrl, decodeHtml, decodeEntities, parseLaCuerda, importFromLaCuerda, ImportError, parseSearchPage, parseArtistPage, rankResults, searchLaCuerda, listChordVersions } from '../src/lib/lacuerda'
import { isChordLine } from '../src/lib/chords'

// ---- solo lacuerda.net y subdominios ----
for (const ok of [
  'https://acordes.lacuerda.net/juanes/a_dios_le_pido.shtml',
  'http://acordes.lacuerda.net/juanes/a_dios_le_pido.shtml',
  'acordes.lacuerda.net/juanes/a_dios_le_pido.shtml',
  'https://lacuerda.net/tabs/j/juanes/a_dios_le_pido.shtml',
  '  https://ACORDES.LaCuerda.net/juanes/a_dios_le_pido.shtml  ',
]) {
  const u = validateLaCuerdaUrl(ok)
  assert.equal(u.protocol, 'https:')
  assert.ok(u.hostname.endsWith('lacuerda.net'))
}
for (const bad of [
  '', 'hola', 'https://example.com/juanes/a_dios_le_pido.shtml', 'https://lacuerda.net.evil.com/x', 'https://evil-lacuerda.net/x',
  'https://notlacuerda.net/x', 'ftp://acordes.lacuerda.net/x', 'file:///etc/passwd', 'https://user:pass@acordes.lacuerda.net/x',
  'https://acordes.lacuerda.net:8080/x', 'https://127.0.0.1/x', 'https://acordes.lacuerda.net@evil.com/x', 'javascript:alert(1)',
  'https://evil.com/?u=acordes.lacuerda.net', 'https://evil.com#acordes.lacuerda.net',
]) {
  assert.throws(() => validateLaCuerdaUrl(bad), ImportError, `debe rechazar "${bad}"`)
}

// ---- codificación ----
const latin1 = Uint8Array.from(Buffer.from('<pre>coraz\xf3n ni\xf1o a\xfan</pre>', 'latin1'))
assert.equal(decodeHtml(latin1, 'text/html; charset=iso-8859-1'), '<pre>corazón niño aún</pre>')
assert.equal(decodeHtml(latin1, 'text/html'), '<pre>corazón niño aún</pre>', 'sin charset declarado también se lee como Latin-1')
assert.equal(decodeHtml(latin1, 'text/html; charset=UTF-8'), '<pre>corazón niño aún</pre>', 'charset mal declarado')
const utf8 = new TextEncoder().encode('<pre>corazón niño aún</pre>')
assert.equal(decodeHtml(utf8, 'text/html; charset=UTF-8'), '<pre>corazón niño aún</pre>')
assert.equal(decodeHtml(utf8, 'text/html; charset=iso-8859-1'), '<pre>corazón niño aún</pre>', 'UTF-8 válido gana aunque declare Latin-1')
assert.equal(decodeEntities('m&aacute;s &amp; ni&ntilde;o &#243; &#xF1; &lt;3 &desconocida;'), 'más & niño ó ñ <3 &desconocida;')

// ---- extracción (misma estructura que la página real) ----
const page = `<HTML><HEAD><META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>CANCION DE PRUEBA, Los Ejemplos: Acordes</TITLE></HEAD><BODY>
<div id=tH1><h1><a class=r href='cancion_de_prueba'>Canción de prueba</a> <span id='tH1span'></span></h1><h2><a href=./>Los Ejemplos</a></h2></div>
<div id=tH4><pre id='tCode'></pre><div id='tColab'></div></div>
<div id=t_body><PRE>Letra y m&uacute;sica LOS EJEMPLOS

<div></div><A>Am</A>                 <A>Dm</A>
que mi madre no se muera
<div></div>               <A>E</A>
y que mi padre me recuerde

Coro:
<div></div><A>C</A>                       <A>G</A>
Que si me muero sea de amor


</PRE></div>
<div id=abajo><pre>otro bloque</pre></div></BODY></HTML>`
const song = parseLaCuerda(page)
assert.equal(song.title, 'Canción de prueba')
assert.equal(song.artist, 'Los Ejemplos')
assert.equal(song.text, [
  'Letra y música LOS EJEMPLOS',
  '',
  'Am                 Dm',
  'que mi madre no se muera',
  '               E',
  'y que mi padre me recuerde',
  '',
  'Coro:',
  'C                       G',
  'Que si me muero sea de amor',
].join('\n'))
assert.ok(!song.text.includes('<'), 'sin etiquetas')

// título y artista desde <title> cuando no hay encabezados
const noHeads = parseLaCuerda('<title>A DIOS LE PIDO, Juanes: Acordes</title><pre>LAm\nhola</pre>')
assert.equal(noHeads.title, 'A Dios Le Pido')
assert.equal(noHeads.artist, 'Juanes')
// se elige el <pre> con contenido
assert.equal(parseLaCuerda('<h1>X</h1><h2>Y</h2><pre></pre><pre>DO SOL\nla la</pre>').text, 'DO SOL\nla la')
// página sin <pre>
assert.throws(() => parseLaCuerda('<html><h1>Error 404</h1></html>'), ImportError)
assert.throws(() => parseLaCuerda('<pre>   </pre>'), ImportError)

// ---- descarga: redirecciones y errores ----
const html = (body: string, init: ResponseInit = {}) => new Response(body, { status: 200, headers: { 'content-type': 'text/html; charset=UTF-8' }, ...init })
const calls: string[] = []
const fake = (routes: Record<string, () => Response>) => (async (input: RequestInfo | URL) => {
  const u = String(input); calls.push(u)
  const r = routes[u]
  if (!r) throw new Error('sin ruta ' + u)
  return r()
}) as typeof fetch

// redirección dentro de lacuerda.net: se sigue
const ok = await importFromLaCuerda('http://lacuerda.net/tabs/x/y.shtml', fake({
  'https://lacuerda.net/tabs/x/y.shtml': () => new Response(null, { status: 301, headers: { location: 'https://acordes.lacuerda.net/x/y.shtml' } }),
  'https://acordes.lacuerda.net/x/y.shtml': () => html(page),
}))
assert.equal(ok.source_url, 'https://acordes.lacuerda.net/x/y.shtml')
assert.equal(ok.title, 'Canción de prueba')
// la portada de la canción (sin .shtml) se resuelve a su mejor versión con letra y acordes
const cover = `<ul>
<li id='liElm1' onclick='tOpen(1)'><div class='rtHead'><div class='tipoIcon tiT'></div><div class='rtLabel'><a href='y-2.shtml'>Tablatura</a></div></div></li>
<li id='liElm2' onclick='tOpen(2)'><div class='rtHead'><div class='tipoIcon tiR'></div><div class='rtLabel'><a href='y-3.shtml'>Letra y Acordes</a></div></div></li>
<li id='liElm3' onclick='tOpen(3)'><div class='rtHead'><div class='tipoIcon tiR'></div><div class='rtLabel'><a href='y.shtml'>Letra y Acordes</a></div></div></li></ul>`
calls.length = 0
const best = await importFromLaCuerda('https://acordes.lacuerda.net/x/y', fake({
  'https://acordes.lacuerda.net/x/y': () => html(cover),
  'https://acordes.lacuerda.net/x/y-3.shtml': () => html(page),
}))
assert.deepEqual(calls, ['https://acordes.lacuerda.net/x/y', 'https://acordes.lacuerda.net/x/y-3.shtml'])
assert.equal(best.source_url, 'https://acordes.lacuerda.net/x/y-3.shtml')
// si la portada no responde, se intenta con la versión principal
calls.length = 0
await importFromLaCuerda('https://acordes.lacuerda.net/x/y', fake({ 'https://acordes.lacuerda.net/x/y.shtml': () => html(page) }))
assert.deepEqual(calls, ['https://acordes.lacuerda.net/x/y', 'https://acordes.lacuerda.net/x/y.shtml'])
// redirección hacia otro sitio: se rechaza sin descargarlo
calls.length = 0
await assert.rejects(importFromLaCuerda('https://acordes.lacuerda.net/x/y.shtml', fake({
  'https://acordes.lacuerda.net/x/y.shtml': () => new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data/' } }),
})), ImportError)
assert.deepEqual(calls, ['https://acordes.lacuerda.net/x/y.shtml'])
await assert.rejects(importFromLaCuerda('https://acordes.lacuerda.net/x/y.shtml', fake({
  'https://acordes.lacuerda.net/x/y.shtml': () => html('no existe', { status: 404 }),
})), (e: ImportError) => e.status === 404)
await assert.rejects(importFromLaCuerda('https://acordes.lacuerda.net/x/y.shtml', fake({})), (e: ImportError) => e.status === 502)
await assert.rejects(importFromLaCuerda('https://example.com/x.shtml', fake({})), (e: ImportError) => e.status === 400)
// Latin-1 de punta a punta
const l1 = await importFromLaCuerda('https://acordes.lacuerda.net/x/y.shtml', fake({
  'https://acordes.lacuerda.net/x/y.shtml': () => new Response(Buffer.from('<h1>Coraz\xf3n</h1><h2>Ni\xf1o</h2><pre>LAm\ncoraz\xf3n</pre>', 'latin1'),
    { status: 200, headers: { 'content-type': 'text/html; charset=iso-8859-1' } }),
}))
assert.deepEqual([l1.title, l1.artist, l1.text], ['Corazón', 'Niño', 'LAm\ncorazón'])


// ---- buscador: los enlaces se arman con hds/fns y el índice que indique lOpen ----
const searchPage = (hdsExpr: string, fnsExpr: string, hds: string[], fns: string[]) => `
<table id=s_main onclick='chOpen(event)'><col width=25%><col width=75%>
<tr><td>
<a href="/tren_loco/">Tren Loco</A></TD><td><ul class=b_main id=b_main0>
<li id='r000' lcd='R-1'><a href="javascript:">Cho cho tren</a></li>
</ul></td></tr>
<tr><td>
<a href="/prisioneros/">Los Prisioneros</A></TD><td><ul class=b_main id=b_main1>
<li id='r001' lcd='RBKTR-12345'><a href="javascript:">Tren al Sur</a></li>
<li id='r002' lcd='TB-12'><a href="javascript:">Estrechez de Coraz&oacute;n</a></li>
</ul></td></tr></table>
<script>
bMfill(2)
var hds=[${hds.map(h => `'${h}'`).join(',')}];
var fns=[${fns.map(h => `'${h}'`).join(',')}];
var NMAX=2;
function lOpen(n,v) { fn=''+hds[${hdsExpr}]+'/'+fns[${fnsExpr}]; if (v==0) aOpen('/'+fn); else sOpen(fn,v); }</script>`
const inOrder = ['cho_cho_tren', 'tren_al_sur', 'estrechez_de_corazon']
const artists = ['tren_loco', 'prisioneros', 'prisioneros']
for (const [he, fe, h, f] of [
  ['n', 'n', artists, inOrder],
  ['NMAX-n', 'NMAX-n', [...artists].reverse(), [...inOrder].reverse()],
  ['NMAX-n', 'n', [...artists].reverse(), inOrder],
  ['n', 'NMAX-n', artists, [...inOrder].reverse()],
  ['n', 'OTRA_COSA', artists, [...inOrder].reverse()],   // lOpen ilegible: se deduce por parecido con los títulos
  ['n', 'OTRA_COSA', artists, inOrder],
] as const) {
  const found = parseSearchPage(searchPage(he, fe, [...h], [...f]))
  assert.deepEqual(found.map(r => r.url), [
    'https://acordes.lacuerda.net/tren_loco/cho_cho_tren',
    'https://acordes.lacuerda.net/prisioneros/tren_al_sur',
    'https://acordes.lacuerda.net/prisioneros/estrechez_de_corazon',
  ], `orden ${he}/${fe}`)
  assert.deepEqual(found[1].chordVersions, [1, 5])
  assert.deepEqual(found[2].chordVersions, [], 'solo tablaturas')
  assert.equal(found[2].title, 'Estrechez de Corazón')
  assert.equal(found[1].artist, 'Los Prisioneros')
}
// la mejor versión con acordes no siempre es la 1
const tabFirst = parseSearchPage(searchPage('n', 'n', artists, inOrder).replace("lcd='RBKTR-12345'", "lcd='TTRTR-31245'"))
assert.deepEqual(tabFirst[1].chordVersions, [3, 5])
assert.deepEqual(parseSearchPage('<html>sin resultados</html>'), [])

// relevancia: el título exacto primero aunque LaCuerda lo mande al final
const ranked = rankResults('tren al sur', parseSearchPage(searchPage('n', 'n', artists, inOrder)))
assert.equal(ranked[0].title, 'Tren al Sur')
assert.ok(!ranked.some(r => r.title === 'Estrechez de Corazón'), 'lo que no calza con lo buscado se descarta')
assert.equal(rankResults('prisioneros tren al sur', parseSearchPage(searchPage('n', 'n', artists, inOrder)))[0].title, 'Tren al Sur')
assert.equal(rankResults('estrechez corazon', parseSearchPage(searchPage('n', 'n', artists, inOrder)))[0].title, 'Estrechez de Corazón', 'sin tildes también')

// página de artista
const artistPage = `<div class='bTit'><h1>Juanes</h1><h2>Letras</h2></div>
<ul id=b_main class=b_main onclick="bOpen(event)">
<li id='r000' lcd='RTRTTTTB-13425678'><a href="a_dios_le_pido">A Dios le pido <em>acordes</em></A></li>
<li id='r001' lcd='RR-21'><a href="actitud">Actitud <em>acordes</em></A></li>
</ul><script>var popOrder=[1,0];</script>`
const juanes = parseArtistPage(artistPage, 'juanes')
assert.deepEqual(juanes.map(r => [r.title, r.artist, r.url]), [
  ['Actitud', 'Juanes', 'https://acordes.lacuerda.net/juanes/actitud'],
  ['A Dios le pido', 'Juanes', 'https://acordes.lacuerda.net/juanes/a_dios_le_pido'],
])

// búsqueda completa: dos consultas, tolera que una falle y entiende la redirección a un artista
const searched = await searchLaCuerda('tren al sur', (async (input: RequestInfo | URL) => {
  const u = new URL(String(input))
  assert.equal(u.hostname, 'acordes.lacuerda.net')
  if (u.searchParams.get('canc') === '1') return new Response(null, { status: 500 })
  return html(searchPage('NMAX-n', 'n', [...artists].reverse(), inOrder))
}) as typeof fetch)
assert.equal(searched[0].title, 'Tren al Sur')
const byArtist = await searchLaCuerda('juanes', (async (input: RequestInfo | URL) => {
  const u = new URL(String(input))
  if (u.pathname === '/juanes/') return html(artistPage)
  if (u.searchParams.get('canc') === '0') return new Response(null, { status: 302, headers: { location: '/juanes/' } })
  return html('<html></html>')
}) as typeof fetch)
assert.deepEqual(byArtist.map(r => r.title).sort(), ['A Dios le pido', 'Actitud'])
await assert.rejects(searchLaCuerda('a'), ImportError)
await assert.rejects(searchLaCuerda('tren', (async () => { throw new Error('sin red') }) as typeof fetch), (e: ImportError) => e.status === 502)

// versiones de una canción
const versionsPage = `<div id='rThumbs'><ul>
<li id='liElm1' onclick='tOpen(1)'><div class='rtHead'><div class='tipoIcon tiR'></div><div class='rtLabel'><a href='tren_al_sur.shtml'>Letra y Acordes</a></div></div><div class='rtBody'><pre>x</pre></div></li>
<li id='liElm2' onclick='tOpen(2)'><div class='rtHead'><div class='tipoIcon tiR'></div><div class='rtLabel'><a href='tren_al_sur-5.shtml'>Letra y Acordes</a></div></div><div class='rtBody'><pre>x</pre></div></li>
<li id='liElm3' onclick='tOpen(3)'><div class='rtHead'><div class='tipoIcon tiB'></div><div class='rtLabel'><a href='tren_al_sur-2.shtml'>Tab para Bajo</a></div></div><div class='rtBody'><pre>x</pre></div></li>
</ul></div>`
const versions = await listChordVersions('https://acordes.lacuerda.net/prisioneros/tren_al_sur-5.shtml', (async (input: RequestInfo | URL) => {
  assert.equal(String(input), 'https://acordes.lacuerda.net/prisioneros/tren_al_sur')
  return html(versionsPage)
}) as typeof fetch)
assert.deepEqual(versions, [
  { version: 1, url: 'https://acordes.lacuerda.net/prisioneros/tren_al_sur.shtml', current: false },
  { version: 5, url: 'https://acordes.lacuerda.net/prisioneros/tren_al_sur-5.shtml', current: true },
])
await assert.rejects(listChordVersions('https://acordes.lacuerda.net/busca.php'), ImportError)

if (process.argv.includes('--live')) {
  for (const [q, title, artist] of [['tren al sur', 'Tren al Sur', 'Los Prisioneros'], ['a dios le pido', 'A Dios le pido', 'Juanes'], ['la flaca jarabe', 'La Flaca', 'Jarabe de Palo'], ['de musica ligera', 'De Música Ligera', 'Soda Stereo']] as const) {
    const res = await searchLaCuerda(q)
    console.log(`buscar "${q}": ${res.length} resultados; primero: ${res[0]?.title} — ${res[0]?.artist} (${res[0]?.url})`)
    assert.equal(res[0].title, title); assert.equal(res[0].artist, artist)
    await new Promise(r => setTimeout(r, 400))
  }
  const top = (await searchLaCuerda('tren al sur'))[0]
  const imported = await importFromLaCuerda(top.url)
  assert.equal(imported.title, 'Tren al Sur', 'el enlace del resultado lleva a la canción correcta')
  console.log('importar desde el resultado trae:', imported.source_url)
  const vs = await listChordVersions('https://acordes.lacuerda.net/prisioneros/tren_al_sur-5.shtml')
  console.log('versiones con acordes de Tren al Sur:', vs.map(v => v.version + (v.current ? '*' : '')).join(', '))
  assert.ok(vs.some(v => v.version === 5 && v.current) && vs.some(v => v.version === 1))

  const live = await importFromLaCuerda('https://acordes.lacuerda.net/juanes/a_dios_le_pido.shtml')
  assert.equal(live.title, 'A Dios le pido')
  assert.equal(live.artist, 'Juanes')
  const lines = live.text.split('\n')
  assert.ok(lines.length > 40, 'trae la canción completa')
  assert.ok(lines.filter(isChordLine).length > 15, 'detecta las líneas de acordes')
  assert.ok(live.text.includes('corazón') && live.text.includes('días'), 'tildes bien decodificadas')
  assert.ok(!/[<>]|�|Ã/.test(live.text), 'sin etiquetas ni caracteres rotos')
  console.log(`en vivo: "${live.title}" de ${live.artist}, ${lines.length} líneas, ${lines.filter(isChordLine).length} de acordes`)
  console.log(lines.slice(0, 12).map(l => '  | ' + l).join('\n'))
}

console.log('lacuerda.ts: todas las pruebas OK')
