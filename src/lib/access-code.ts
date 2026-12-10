/** Códigos de acceso: 10 caracteres sin letras ni números que se confundan (sin 0/O, 1/I/L). */
export const ACCESS_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const ACCESS_LENGTH = 10

export function normalizeAccessCode(input: unknown): string | null {
  const s = String(input ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (s.length !== ACCESS_LENGTH) return null
  for (const ch of s) if (!ACCESS_ALPHABET.includes(ch)) return null
  return s
}
export const formatAccessCode = (code: string) => `${code.slice(0, 5)}-${code.slice(5)}`
