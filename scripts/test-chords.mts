// Pruebas del detector de acordes y del transporte del cancionero.
// Ejecutar: npx tsx scripts/test-chords.mts
import assert from 'node:assert/strict'
import { isChord, isChordLine, isSectionLabel, classifyLine, parseChordLine, transposeToken, transposeLine, buildSheet, normalizeBody, groupSheet, columnsThatFit } from '../src/lib/chords'

// ---- acordes sueltos ----
for (const ok of ['LAm', 'SOL7', 'SIb', 'FA#m7', 'DO/SOL', '(RE7)', 'C', 'F#m', 'Bb', 'Am7/G',
  'DO', 'RE', 'MI', 'FA', 'SOL', 'LA', 'SI', 'A', 'G', 'Dsus4', 'Cadd9', 'Bbmaj7', 'E7sus4', 'G#dim', 'Caug', 'C+', 'A-',
  'Cmaj7', 'SOLm', 'MIb7', 'LA7M', 'D/F#', 'LA/DO#', 'SIbm', 'F°', 'Am7(b5)', 'E7#9', 'C(add9)', 'REm7', 'Gm6', 'B7', 'DO#m']) {
  assert.ok(isChord(ok), `"${ok}" debe ser acorde`)
}
for (const no of ['Dios', 'La', 'la', 'Sol', 'Mi', 'Do', 'Re', 'Fa', 'Si', 'pido', 'Coro:', 'H', 'Hm', 'Amor', 'DE', 'CAFE', 'Dame', 'Em.',
  'lam', 'am', 'c', 'x2', '|', 'Add9', 'Dim', 'SOLO', 'Y', 'DO/', '/SOL', 'A/H', 'Es']) {
  assert.ok(!isChord(no), `"${no}" NO debe ser acorde`)
}

// ---- líneas de acordes ----
for (const ok of [
  'LAm FA DO SOL',
  'Am                 Dm ',
  '                   E ',
  'C                       G',
  'Intro: LAm FA DO SOL',
  'Intro:LAm FA',
  'Coro 2: DO SOL LAm FA',
  '[Coro] DO SOL',
  'Intro LAm FA DO SOL',
  'LAm | FA | DO | SOL |',
  '|: LAm FA :| x2',
  'DO - SOL - LAm - FA',
  'LAm-FA-DO-SOL',
  '|DO|SOL|LAm|FA|',
  'LAm FA (x2)',
  'SOL % DO %',
  'N.C. MIm',
  'DO SOL bis',
  '(RE7) SOL',
  'DO/SOL  SOL7  FA#m7  SIb',
  'A',
  'LAm / SOL / FA',
  '         Am                F        (Am F)x 4',
  '4x(Am F)',
  '4x (Am F)',
  '(Am F) x 4',
  '(Am F)x4',
  '  Am           F           (Am F)x 2',
  '(solamente percusión)                             (Am F)x 4',
  'C#m       F# A       C#m  (4 veces) ULTIMA- C#m, F#, A, G#',
  'C#m       F# A       C#m  (4 veces) PAUSA',
  'C#m       F# A       C#m  (4 veces)',
  'Am F (solo de guitarra)',
  '[Intro] F  Am  F  Am',
  '( Am  G  F  G )',
  '  C   Am                             F',
  'D7(4/9)  C6/9  A7M  F#m7(5-)  Bº',
]) {
  assert.ok(isChordLine(ok), `"${ok}" debe ser línea de acordes`)
}
for (const no of [
  'A Dios le pido',
  'La la la la',
  'Coro:',
  '',
  '   ',
  'Que mis ojos se despierten',
  'yo a Dios le pido',
  'Intro',
  'Intro:',
  'x2',
  '| | |',
  '- - -',
  'La introduccion empieza con dos circulos de Am y E cada una',
  'Letra y música JUANES',
  'A mi me gusta',
  'Y si me muero sea de amor',
  'e|-----0-----3-----|',
  'DO RE MI canta conmigo',
  'Estribillo',
  '[Verso]',
  'A 4 x',
  'Ex A',
  'A las 4',
  'x 4',
  '(inicia solo teclado)',
  'A (mi me gusta)',
  'DO RE MI FA canta conmigo',
  'A E quien le importa',
  'Am (solo)',
  'toca Am F C G despacio y luego',
  'E|------------------------------------------| ',
  'G|------------------------------------------|',
  'B|--------10-----8\\6--6-----6--5--3--1------| ',
  'Parte 1 de 2',
]) {
  assert.ok(!isChordLine(no), `"${no}" NO debe ser línea de acordes`)
}

// ---- etiquetas de sección ----
for (const ok of ['Coro:', 'Intro', 'Estribillo', 'Puente', '[Verso]', 'CORO', 'Verso 1:', 'Estrofa II', 'Coro x2', 'Coro (bis)', '-- Coro --',
  'Pre-coro', 'Precoro:', 'Solo', 'Final:', 'Interludio', '[Puente instrumental]', 'Parte A:', 'INTRO:']) {
  assert.ok(isSectionLabel(ok), `"${ok}" debe ser etiqueta`)
  assert.equal(classifyLine(ok), 'label', `"${ok}" se clasifica como etiqueta`)
}
for (const no of ['A Dios le pido', 'La la la la', 'Coro de ángeles cantando en el cielo', 'Solo le pido a Dios', 'Que mis ojos se despierten', 'Final feliz para los dos']) {
  assert.ok(!isSectionLabel(no), `"${no}" NO debe ser etiqueta`)
}
assert.equal(classifyLine('A Dios le pido'), 'lyrics')
assert.equal(classifyLine('La la la la'), 'lyrics')
assert.equal(classifyLine('LAm FA'), 'chords')
assert.equal(classifyLine(''), 'empty')
assert.equal(classifyLine('e|-----0-----3-----|'), 'tab')

// la etiqueta inicial se separa de los acordes
const intro = parseChordLine('Intro: LAm FA')!
assert.deepEqual(intro.map(s => s.t), ['label', 'space', 'chord', 'space', 'chord'])
assert.equal(intro[0].s, 'Intro:')

// ---- transporte de acordes ----
const t = transposeToken
assert.equal(t('LAm', 2), 'SIm')
assert.equal(t('LAm', -2), 'SOLm')
assert.equal(t('SOL7', 2), 'LA7')
assert.equal(t('DO', 1), 'DO#')            // sin bemol en el original: sostenidos
assert.equal(t('SIb', 2), 'DO')
assert.equal(t('SIb', 1), 'SI')
assert.equal(t('SIb', 3), 'REb')           // el original tenía bemol: bemoles
assert.equal(t('FA#m7', 1), 'SOLm7')
assert.equal(t('FA#m7', 3), 'LAm7')
assert.equal(t('FA#m7', 2), 'SOL#m7')
assert.equal(t('DO/SOL', 2), 'RE/LA')      // el bajo también se transporta
assert.equal(t('DO/SOL', 1), 'DO#/SOL#')
assert.equal(t('(RE7)', 2), '(MI7)')
assert.equal(t('C', 1), 'C#')              // notación inglesa se mantiene
assert.equal(t('F#m', 2), 'G#m')
assert.equal(t('Bb', 1), 'B')
assert.equal(t('Bb', -2), 'Ab')
assert.equal(t('Am7/G', 2), 'Bm7/A')
assert.equal(t('Am7/G', -1), 'G#m7/F#')
assert.equal(t('Eb/Bb', 1), 'E/B')
assert.equal(t('D/F#', 1), 'D#/G')
assert.equal(t('Gm/Bb', 2), 'Am/C')
assert.equal(t('Gm/Bb', 4), 'Bm/D')
assert.equal(t('Gm/Bb', 3), 'Bbm/Db')      // bemol en el bajo: todo el acorde usa bemoles
assert.equal(t('SI', 1), 'DO')
assert.equal(t('MI', 1), 'FA')
assert.equal(t('B', 1), 'C')
assert.equal(t('C', -1), 'B')
assert.equal(t('DO', -1), 'SI')
assert.equal(t('Am7(b5)', 2), 'Bm7(b5)')   // la calidad no se toca
assert.equal(t('Cmaj7', 12), 'Cmaj7')
assert.equal(t('LAm', 0), 'LAm')
assert.equal(t('LAm', 14), 'SIm')
assert.equal(t('LAm', -10), 'SIm')
assert.equal(t('Dios', 2), 'Dios')         // lo que no es acorde queda igual
// una octava completa devuelve el mismo acorde (el transporte siempre se aplica sobre el texto original)
for (const c of ['LAm', 'SOL7', 'FA#m7', 'DO/SOL', 'C', 'F#m', 'Am7/G', 'SIb', 'Bb', 'Eb/Bb']) {
  for (const n of [12, -12, 24]) assert.equal(t(c, n), c, `${n} semitonos devuelven ${c}`)
}

// ---- transporte de líneas: las columnas no se corren ----
//                              0         1         2
//                              0123456789012345678901234
assert.equal(transposeLine('DO        SOL       LAm', 2), 'RE        LA        SIm')
assert.equal(transposeLine('Am                 Dm ', 2), 'Bm                 Em ')
// un acorde que crece se come un espacio; el siguiente queda en su columna
assert.equal(transposeLine('DO   FA   SOL', 1), 'DO#  FA#  SOL#')
assert.equal(transposeLine('C    F    G', 1), 'C#   F#   G#')
// un acorde que se acorta devuelve el espacio
assert.equal(transposeLine('DO#  FA#  SOL#', -1), 'DO   FA   SOL')
assert.equal(transposeLine('SOL  DO', -2), 'FA   LA#')
// con un solo espacio no se puede compensar: se mantiene la separación y se recupera en el siguiente hueco
assert.equal(transposeLine('DO FA     SOL', 1), 'DO# FA#   SOL#')
// la etiqueta y los rellenos se conservan
assert.equal(transposeLine('Intro: LAm  FA  | DO  SOL | x2', 2), 'Intro: SIm  SOL | RE  LA  | x2')
assert.equal(transposeLine('LAm-FA-DO-SOL', 2), 'SIm-SOL-RE-LA')
// las líneas que no son de acordes no se transportan
assert.equal(transposeLine('A Dios le pido', 2), 'A Dios le pido')
assert.equal(transposeLine('La la la la', 5), 'La la la la')
// cada acorde transportado empieza en la misma columna que el original cuando hay espacio
{
  const line = 'LAm       FA        DO/SOL    SOL7      SIb       FA#m7'
  for (let n = -11; n <= 11; n++) {
    const moved = transposeLine(line, n)
    const cols = (s: string) => [...s.matchAll(/\S+/g)].map(m => m.index)
    assert.deepEqual(cols(moved), cols(line), `columnas iguales con ${n} semitonos: "${moved}"`)
  }
}

// ---- hoja ----
const sheet = buildSheet([
  'Letra y música JUANES',
  'La introduccion empieza con dos circulos de Am y E cada una',
  '',
  'Coro:',
  'Am                 Dm',
  'que mi madre no se muera',
  'yo a Dios le pido',
].join('\n'), 2)
assert.deepEqual(sheet.lines.map(l => l.kind), ['lyrics', 'lyrics', 'empty', 'label', 'chords', 'lyrics', 'lyrics'])
assert.equal(sheet.lines[4].text, 'Bm                 Em')
assert.deepEqual(sheet.lines.map(l => l.aligned), [false, false, false, false, true, true, false])
assert.equal(sheet.fitLength, 'que mi madre no se muera'.length, 'el ajuste usa solo las líneas alineadas con acordes')

assert.equal(normalizeBody('\r\n\r\nDO\tSOL  \r\nhola   \n\n\n'), 'DO      SOL\nhola')

assert.equal(transposeLine('  Am           F           (Am F)x 2', 2), '  Bm           G           (Bm G)x 2')
assert.equal(transposeLine('4x(Am F)', -2), '4x(Gm D#)')

assert.equal(transposeLine('C#m       F# A       C#m  (4 veces) PAUSA', 1), 'Dm        G  A#      Dm   (4 veces) PAUSA')
{
  const sheet = buildSheet('Am   F\nhttps://www.facebook.com/pages/Old-Killers/491550620889158\nAm   F\nletra corta', 0)
  assert.equal(sheet.lines[1].aligned, false)
  assert.equal(sheet.fitLength, 11)
}

// ---- largo de ajuste: un verso muy largo no achica toda la hoja, las líneas de acordes siempre cuentan ----
{
  const verse = (n: number) => 'Am   F\n' + 'x'.repeat(n)
  const body = [...Array.from({ length: 19 }, () => verse(30)), verse(44)].join('\n')
  assert.equal(buildSheet(body, 0).fitLength, 30)
  assert.equal(buildSheet(body + '\n' + 'C' + ' '.repeat(40) + 'G\nfin', 0).fitLength, 42)
  assert.equal(buildSheet(verse(44), 0).fitLength, 44)
  assert.equal(buildSheet('solo letra\nsin acordes', 0).fitLength, 0)
}

// ---- formato de Cifra Club ----
assert.equal(classifyLine('E|------------------------------------------| '), 'tab')
assert.equal(classifyLine('[Tab - Intro]'), 'label')
assert.equal(classifyLine('[Pré-Refrão 1]'), 'label')
assert.equal(transposeLine('D7(4/9)  C6/9  D/F#', 2), 'E7(4/9)  D6/9  E/G#')
assert.equal(normalizeBody('\u200b[Intro] F  Am\n\u200bG      Am\n  Oh, life'), '[Intro] F  Am\nG      Am\n  Oh, life')

// ---- bloques y columnas ----
{
  const { lines } = buildSheet('\n\nCoro:\nAm   F\nletra uno\n\n\n\nC   G\nletra dos\nsuelta\nAm (solo)  F  G\nIntro\n', 0)
  const blocks = groupSheet(lines)
  assert.deepEqual(blocks.map(b => b.lines.map(l => l.kind).join('+')), ['label+chords+lyrics', 'chords+lyrics', 'lyrics', 'chords', 'label'])
  assert.deepEqual(blocks.map(b => b.spaced), [false, true, false, false, false])
  assert.equal(blocks.flatMap(b => b.lines).length, lines.filter(l => l.kind !== 'empty').length)
}
assert.equal(columnsThatFit(359, 22, 200), 1)
assert.equal(columnsThatFit(563, 22, 250), 2)
assert.equal(columnsThatFit(1000, 20, 200), 4)
assert.equal(columnsThatFit(5000, 20, 100), 6)
assert.equal(columnsThatFit(100, 20, 300), 1)
assert.equal(columnsThatFit(300, 20, 0), 1)

console.log('chords.ts: todas las pruebas OK')
