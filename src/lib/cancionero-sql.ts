// Consultas del cancionero. Cada persona ve sus canciones y las de quienes comparten banda con ella.
export type Row = Record<string, unknown>
export type Exec = (text: string, params?: unknown[]) => Promise<Row[]>

export interface SongInput { id: string; title: string; artist: string; body: string; source_url: string | null; updated_at: string }

// $1 = usuario. "mates" = el usuario más dueños e integrantes de sus bandas.
const VISIBLE = `with mine as (
    select id from projects where owner_id = $1
    union select project_id from project_members where user_id = $1
  ), mates as (
    select $1::text as user_id
    union select owner_id from projects where owner_id is not null and id in (select id from mine)
    union select user_id from project_members where project_id in (select id from mine)
  )`

export function listSongs(q: Exec, userId: string) {
  return q(`${VISIBLE}
    select id, owner_id, title, artist, body, source_url, created_at, updated_at,
      exists (select 1 from cancionero_favorites f where f.user_id = $1 and f.song_id = cancionero_songs.id) as favorite
    from cancionero_songs where owner_id in (select user_id from mates)
    order by lower(title), created_at`, [userId])
}

/**
 * Crea la canción o la actualiza si el usuario la puede ver y su versión es la más nueva.
 * Devuelve false cuando no se aplicó (sin permiso, o el servidor ya tenía una edición posterior).
 */
export async function upsertSong(q: Exec, userId: string, s: SongInput): Promise<boolean> {
  const rows = await q(`${VISIBLE}
    insert into cancionero_songs (id, owner_id, title, artist, body, source_url, updated_at, updated_by)
    values ($2, $1, $3, $4, $5, $6, least($7::timestamptz, now()), $1)
    on conflict (id) do update
      set title = excluded.title, artist = excluded.artist, body = excluded.body, source_url = excluded.source_url,
          updated_at = excluded.updated_at, updated_by = excluded.updated_by
      where cancionero_songs.owner_id in (select user_id from mates) and cancionero_songs.updated_at <= excluded.updated_at
    returning id`, [userId, s.id, s.title, s.artist, s.body, s.source_url, s.updated_at])
  return rows.length > 0
}

export async function deleteSong(q: Exec, userId: string, id: string): Promise<boolean> {
  const rows = await q(`${VISIBLE}
    delete from cancionero_songs where id = $2 and owner_id in (select user_id from mates) returning id`, [userId, id])
  return rows.length > 0
}

/** Marca o desmarca una canción como favorita de este usuario (solo si la puede ver). */
export async function setFavorite(q: Exec, userId: string, id: string, on: boolean): Promise<boolean> {
  if (!on) { await q('delete from cancionero_favorites where user_id = $1 and song_id = $2', [userId, id]); return true }
  const rows = await q(`${VISIBLE}
    insert into cancionero_favorites (user_id, song_id)
    select $1, id from cancionero_songs where id = $2 and owner_id in (select user_id from mates)
    on conflict do nothing returning song_id`, [userId, id])
  return rows.length > 0
}

// ---------- cancionero público ----------

/** Todas las canciones (la página es pública). Con usuario, marca además sus favoritas. */
export function listAllSongs(q: Exec, userId: string | null) {
  return q(`select id, owner_id, title, artist, body, source_url, created_at, updated_at,
      exists (select 1 from cancionero_favorites f where f.user_id = $1 and f.song_id = cancionero_songs.id) as favorite
    from cancionero_songs order by lower(title), created_at`, [userId ?? ''])
}

/** Crear o editar con la contraseña compartida: cualquier canción, gana la edición más nueva. */
export async function upsertSongShared(q: Exec, ownerId: string, s: SongInput): Promise<boolean> {
  const rows = await q(`insert into cancionero_songs (id, owner_id, title, artist, body, source_url, updated_at, updated_by)
    values ($2, $1, $3, $4, $5, $6, least($7::timestamptz, now()), $1)
    on conflict (id) do update
      set title = excluded.title, artist = excluded.artist, body = excluded.body, source_url = excluded.source_url,
          updated_at = excluded.updated_at, updated_by = excluded.updated_by
      where cancionero_songs.updated_at <= excluded.updated_at
    returning id`, [ownerId, s.id, s.title, s.artist, s.body, s.source_url, s.updated_at])
  return rows.length > 0
}

export async function deleteSongShared(q: Exec, id: string): Promise<boolean> {
  return (await q('delete from cancionero_songs where id = $1 returning id', [id])).length > 0
}
