import { NextResponse } from 'next/server'
import { getNeonUser } from '@/lib/auth-server'
import { getDeviceUser, rememberDevice, forgetDevice } from '@/lib/device-session'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Quién está usando este dispositivo. Si acaba de iniciar sesión, el dispositivo queda recordado. */
export async function POST() {
  try {
    const [neonUser, device] = await Promise.all([getNeonUser(), getDeviceUser(true)])
    if (neonUser) {
      if (device?.id !== neonUser.id) {
        if (device) await forgetDevice()
        await rememberDevice(neonUser.id)
      }
      return NextResponse.json({ user: neonUser })
    }
    return NextResponse.json({ user: device })
  } catch (e) {
    console.error('[api/me]', e)
    return NextResponse.json({ error: 'No se pudo consultar la sesión' }, { status: 500 })
  }
}

/** Cerrar sesión en este dispositivo. */
export async function DELETE() {
  try { await forgetDevice() } catch (e) { console.error('[api/me]', e) }
  return NextResponse.json({ ok: true })
}
