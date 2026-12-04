// Prueba las consultas del cancionero contra la base real dentro de una transacción que se revierte.
// Ejecutar: npx tsx scripts/test-cancionero-sql.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { Pool } from '@neondatabase/serverless'
import { listSongs, upsertSong, deleteSong, setFavorite, listAllSongs, upsertSongShared, deleteSongShared, type Exec } from '../src/lib/cancionero-sql'

const env = Object.fromEntries(readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split('\n')
  .filter(l => l.includes('=') && !l.startsWith('#')).map(l => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, '')] }))
const pool = new Pool({ connectionString: process.env.DATABASE_URL || env.DATABASE_URL })
const db = await pool.connect()
const q: Exec = async (text, params = []) => (await db.query(text, params)).rows

await db.query('begin')
try {
  const tag = 'test-' + randomUUID().slice(0, 8)
  const [ana, beto, caro, dani] = ['ana', 'beto', 'caro', 'dani'].map(n => `${tag}-${n}`)
  // ana es dueña de una banda donde toca beto; caro toca con beto en otra banda; dani no toca con nadie
  const [{ id: band1 }] = await q('insert into projects (name, owner_id) values ($1, $2) returning id', [tag + '-1', ana])
  const [{ id: band2 }] = await q('insert into projects (name, owner_id) values ($1, $2) returning id', [tag + '-2', caro])
  await q('insert into project_members (project_id, user_id) values ($1, $2), ($3, $2)', [band1, beto, band2])

  const song = { id: randomUUID(), title: 'A Dios le pido', artist: 'Juanes', body: 'Am\nhola', source_url: null, updated_at: '2026-12-01T10:00:00.000Z' }
  assert.equal(await upsertSong(q, ana, song), true, 'crea')
  const titles = async (u: string) => (await listSongs(q, u)).filter(r => String(r.owner_id).startsWith(tag)).map(r => r.title)
  assert.deepEqual(await titles(ana), ['A Dios le pido'])
  assert.deepEqual(await titles(beto), ['A Dios le pido'], 'el compañero de banda la ve')
  assert.deepEqual(await titles(caro), [], 'quien no comparte banda con la dueña no la ve')
  assert.deepEqual(await titles(dani), [])

  // el compañero puede editarla; el dueño sigue siendo quien la creó
  assert.equal(await upsertSong(q, beto, { ...song, title: 'A Dios le pido (La)', updated_at: '2026-12-02T10:00:00.000Z' }), true)
  const [row] = (await listSongs(q, ana)).filter(r => r.id === song.id)
  assert.equal(row.title, 'A Dios le pido (La)'); assert.equal(row.owner_id, ana)
  // una edición más vieja no pisa a la más nueva
  assert.equal(await upsertSong(q, ana, { ...song, title: 'vieja', updated_at: '2026-12-01T12:00:00.000Z' }), false)
  // alguien de fuera no puede editar ni borrar, ni adueñarse del id
  assert.equal(await upsertSong(q, dani, { ...song, title: 'hackeada', updated_at: '2026-12-03T10:00:00.000Z' }), false)
  assert.equal(await deleteSong(q, dani, song.id), false)
  assert.equal((await listSongs(q, ana)).find(r => r.id === song.id)?.title, 'A Dios le pido (La)')
  // una fecha en el futuro se recorta a "ahora"
  assert.equal(await upsertSong(q, ana, { ...song, title: 'futuro', updated_at: '2999-01-01T00:00:00.000Z' }), true)
  const [fut] = (await listSongs(q, ana)).filter(r => r.id === song.id)
  assert.ok(new Date(fut.updated_at as string).getTime() <= Date.now() + 5000)
  // orden por título sin distinguir mayúsculas
  await upsertSong(q, ana, { ...song, id: randomUUID(), title: 'zamba', updated_at: '2026-12-01T10:00:00.000Z' })
  await upsertSong(q, ana, { ...song, id: randomUUID(), title: 'Balada', updated_at: '2026-12-01T10:00:00.000Z' })
  assert.deepEqual(await titles(ana), ['Balada', 'futuro', 'zamba'])
  // favoritas: son de cada persona, y no se puede marcar lo que no se ve
  const fav = async (u: string) => (await listSongs(q, u)).filter(r => r.favorite).map(r => r.title)
  assert.equal(await setFavorite(q, beto, song.id, true), true)
  assert.equal(await setFavorite(q, beto, song.id, true), false, 'marcar dos veces no duplica')
  assert.deepEqual(await fav(beto), ['futuro']); assert.deepEqual(await fav(ana), [])
  assert.equal(await setFavorite(q, dani, song.id, true), false)
  assert.equal(await setFavorite(q, beto, song.id, false), true)
  assert.deepEqual(await fav(beto), [])
  await setFavorite(q, ana, song.id, true)   // se borra junto con la canción
  assert.equal(await deleteSong(q, beto, song.id), true, 'el compañero puede borrar')
  assert.deepEqual(await titles(ana), ['Balada', 'zamba'])
  // cancionero público: se ven todas; con la contraseña compartida se crea, edita y borra cualquiera
  const mine = async (u: string | null) => (await listAllSongs(q, u)).filter(r => String(r.owner_id).startsWith(tag)).map(r => r.title)
  assert.deepEqual(await mine(null), ['Balada', 'zamba']); assert.deepEqual(await mine(dani), ['Balada', 'zamba'])
  const shared = { ...song, id: randomUUID(), title: 'Compartida', updated_at: '2026-12-01T10:00:00.000Z' }
  assert.equal(await upsertSongShared(q, tag + '-publico', shared), true)
  assert.equal(await upsertSongShared(q, tag + '-publico', { ...shared, title: 'vieja', updated_at: '2026-11-01T10:00:00.000Z' }), false)
  const balada = (await listAllSongs(q, null)).find(r => r.title === 'Balada' && String(r.owner_id).startsWith(tag))!
  assert.equal(await upsertSongShared(q, tag + '-publico', { ...song, id: balada.id as string, title: 'Balada 2', updated_at: new Date().toISOString() }), true)
  assert.equal((await listAllSongs(q, null)).find(r => r.id === balada.id)?.owner_id, ana, 'editar no cambia al dueño')
  assert.equal(await deleteSongShared(q, shared.id), true)
  assert.deepEqual(await mine(null), ['Balada 2', 'zamba'])
  console.log('cancionero-sql.ts: todas las pruebas OK')
} finally {
  await db.query('rollback')
  db.release()
  await pool.end()
}
