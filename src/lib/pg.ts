import { neon } from '@neondatabase/serverless'

export type Row = Record<string, unknown>

let client: ReturnType<typeof neon> | null = null
export function sql() {
  if (!client) {
    const url = process.env.DATABASE_URL
    if (!url) throw new Error('DATABASE_URL no configurado')
    client = neon(url)
  }
  return client
}
export const q = (text: string, params: unknown[] = []) => sql().query(text, params) as Promise<Row[]>
