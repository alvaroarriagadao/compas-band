// Quién puede hacer qué en el cancionero:
// - leer: cualquiera (la página es pública);
// - agregar, editar, buscar e importar: quien tenga sesión en Compás o la contraseña compartida.
import { createHash, timingSafeEqual } from 'node:crypto'
import { getServerUser } from './auth-server'

export type Access = { kind: 'user'; id: string } | { kind: 'editor' } | { kind: 'reader' }
/** "Dueño" de las canciones creadas con la contraseña compartida, y nombre de la sesión sin cuenta. */
export const PUBLIC_OWNER = 'publico'
export const KEY_HEADER = 'x-cancionero-key'

const digest = (s: string) => createHash('sha256').update(s).digest()

export async function cancioneroAccess(request: Request): Promise<Access> {
  const user = await getServerUser()
  if (user) return { kind: 'user', id: user.id }
  const expected = process.env.CANCIONERO_PASSWORD
  const given = request.headers.get(KEY_HEADER)
  if (expected && given && timingSafeEqual(digest(given.trim().toLowerCase()), digest(expected.trim().toLowerCase()))) return { kind: 'editor' }
  return { kind: 'reader' }
}
