'use client'

import { useState, useEffect, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Mail, KeyRound, Ticket } from 'lucide-react'
import { signIn, signUp, sendLoginCode, signInWithEmailCode, signInWithAccessCode, lastEmail } from '@/lib/auth'
import { useAuth } from '@/contexts/AuthContext'
import { db } from '@/lib/db'

const field = 'w-full px-4 py-3 rounded-xl text-base outline-none transition-all'
const fieldStyle = { background: 'var(--bg-elevated)', border: '1px solid var(--border)', color: 'var(--text-primary)' }
const focus = {
  onFocus: (e: React.FocusEvent<HTMLInputElement>) => { e.currentTarget.style.borderColor = 'var(--accent)' },
  onBlur: (e: React.FocusEvent<HTMLInputElement>) => { e.currentTarget.style.borderColor = 'var(--border)' },
}
const primary = 'w-full py-3 rounded-xl text-sm font-bold transition-all'
const primaryStyle = (busy: boolean) => ({ background: 'var(--accent)', color: '#000', opacity: busy ? 0.7 : 1, boxShadow: '0 0 20px rgba(245,158,11,0.25)' })
const quiet = 'flex items-center justify-center gap-2 w-full py-3 rounded-xl text-sm font-semibold transition-all'
const quietStyle = { background: 'var(--bg-elevated)', border: '1px solid var(--border)', color: 'var(--text-secondary)' }

function ErrorBox({ children }: { children: React.ReactNode }) {
  return (
    <div role="alert" className="px-3 py-2.5 rounded-xl text-xs leading-relaxed" style={{ background: 'rgba(239,68,68,0.1)', color: 'var(--red)', border: '1px solid rgba(239,68,68,0.2)' }}>
      {children}
    </div>
  )
}

type Step = 'main' | 'mailcode' | 'access'

function LoginForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const joinCode = searchParams.get('join')
  const { user, loading } = useAuth()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [step, setStep] = useState<Step>(searchParams.get('codigo') !== null ? 'access' : 'main')
  // El correo con el que se entró la última vez en este dispositivo ya viene escrito.
  const [email, setEmail] = useState(() => (typeof window === 'undefined' ? '' : lastEmail()))
  const [password, setPassword] = useState('')
  const [otp, setOtp] = useState('')
  const [access, setAccess] = useState(searchParams.get('codigo') || '')
  const [error, setError] = useState('')
  const [wrongPassword, setWrongPassword] = useState(false)
  const [notice, setNotice] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [emailSent, setEmailSent] = useState(false)

  useEffect(() => {
    if (!loading && user) {
      if (joinCode) handleJoinAfterAuth(user.id, joinCode)
      else router.replace('/')
    }
  }, [user, loading]) // eslint-disable-line

  async function handleJoinAfterAuth(userId: string, code: string) {
    const { data: project } = await db
      .from('projects')
      .select('id')
      .eq('access_code', code.toUpperCase())
      .single()

    if (project) {
      await db.from('project_members').upsert({
        project_id: project.id,
        user_id: userId,
        role: 'member',
      })
      router.replace(`/projects/${project.id}`)
    } else {
      router.replace('/')
    }
  }

  const reset = () => { setError(''); setNotice(''); setWrongPassword(false) }
  const go = (next: Step) => { reset(); setStep(next) }

  async function entered(userId: string) {
    if (joinCode) await handleJoinAfterAuth(userId, joinCode)
    else router.replace('/')
  }

  async function handleSendCode() {
    reset()
    const address = email.trim()
    if (!/^\S+@\S+\.\S+$/.test(address)) { setError('Escribe tu correo arriba y te enviamos un código para entrar.'); return }
    setSubmitting(true)
    const { error } = await sendLoginCode(address)
    setSubmitting(false)
    if (error) { setError(error.status === 429 ? 'Ya pediste varios códigos. Espera un minuto y vuelve a probar.' : error.message); return }
    setOtp(''); setStep('mailcode')
  }

  async function handleMailCode(code: string) {
    reset(); setSubmitting(true)
    const { user: signedIn, error } = await signInWithEmailCode(email.trim(), code)
    if (error) {
      const msg = error.message.toLowerCase()
      setError(msg.includes('expired') ? 'El código venció. Pide uno nuevo.'
        : msg.includes('too many') ? 'Demasiados intentos. Pide un código nuevo.'
        : msg.includes('invalid') ? 'Ese código no es correcto. Revisa el correo más reciente.'
        : error.message)
      setOtp('')
    } else if (signedIn) await entered(signedIn.id)
    setSubmitting(false)
  }

  async function handleAccess(e: React.FormEvent) {
    e.preventDefault()
    reset(); setSubmitting(true)
    const { user: signedIn, error } = await signInWithAccessCode(access)
    if (error) setError(error.message)
    else if (signedIn) await entered(signedIn.id)
    setSubmitting(false)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    reset(); setSubmitting(true)

    if (mode === 'login') {
      const { user: signedIn, error } = await signIn(email.trim(), password)
      if (error) {
        const msg = error.message.toLowerCase()
        if (error.code === 'INVALID_EMAIL_OR_PASSWORD' || msg.includes('invalid email or password') || msg.includes('invalid password')) {
          setWrongPassword(true)
          setError('El correo o la contraseña no coinciden.')
        } else setError(
          error.code === 'EMAIL_NOT_VERIFIED' || msg.includes('not verified')
            ? 'Debes confirmar tu email primero. Revisa tu bandeja de entrada.'
            : error.message
        )
      } else if (signedIn) await entered(signedIn.id)
    } else {
      const { user: created, pendingVerification, error } = await signUp(email.trim(), password)
      if (error) {
        if (error.code === 'USER_ALREADY_EXISTS' || error.message.toLowerCase().includes('already exists')) {
          setWrongPassword(true)
          setError('Ya existe una cuenta con ese correo.')
        } else setError(error.message)
      } else if (created && !pendingVerification) {
        await entered(created.id)
      } else {
        setEmailSent(true)
      }
    }
    setSubmitting(false)
  }

  if (loading || user) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-7 h-7 rounded-full border-2 animate-spin" style={{ borderColor: 'var(--border)', borderTopColor: 'var(--accent)' }} />
      </div>
    )
  }

  // Email sent confirmation screen
  if (emailSent) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-4 py-16" style={{ background: 'var(--bg-base)' }}>
        <div className="w-full max-w-sm text-center fade-in">
          <div className="text-6xl mb-4">📬</div>
          <h2 className="text-xl font-bold mb-2" style={{ color: 'var(--text-primary)' }}>Revisa tu email</h2>
          <p className="text-sm mb-6" style={{ color: 'var(--text-muted)' }}>
            Enviamos un enlace de confirmación a <strong style={{ color: 'var(--text-secondary)' }}>{email}</strong>.
            Haz clic en el enlace y volverás directamente a Compás.
          </p>
          <button
            onClick={() => { setEmailSent(false); setMode('login') }}
            className="w-full py-3 rounded-xl text-sm font-bold"
            style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--text-secondary)' }}
          >
            Ya confirmé, iniciar sesión
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4 py-16" style={{ background: 'var(--bg-base)' }}>
      {/* Logo */}
      <div className="mb-8 text-center fade-in">
        <div className="inline-flex items-center gap-3 mb-3">
          <div className="w-12 h-12 rounded-2xl flex items-center justify-center" style={{ background: 'linear-gradient(135deg, #f59e0b, #d97706)', boxShadow: '0 0 30px rgba(245,158,11,0.35)' }}>
            <svg width="26" height="26" viewBox="0 0 24 24" fill="#000">
              <path d="M9 3v11.55A4 4 0 1 0 11 18V7h6V3H9z"/>
            </svg>
          </div>
          <span className="text-3xl font-black tracking-tight" style={{ color: 'var(--text-primary)' }}>Compás</span>
        </div>
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>El ritmo de tu banda</p>
      </div>

      {/* Card */}
      <div className="w-full max-w-sm rounded-3xl p-7 fade-in" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
        {step === 'mailcode' ? (
          <>
            <button onClick={() => go('main')} className="text-xs mb-4 flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>← Volver</button>
            <h2 className="text-base font-bold mb-1" style={{ color: 'var(--text-primary)' }}>Escribe el código</h2>
            <p className="text-xs mb-5 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              Enviamos 6 números a <strong style={{ color: 'var(--text-secondary)' }}>{email.trim()}</strong>. Si no lo ves, mira en spam o promociones.
            </p>
            <form onSubmit={e => { e.preventDefault(); if (otp.length === 6) handleMailCode(otp) }} className="space-y-3">
              <input
                aria-label="Código de 6 números" autoFocus required
                inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
                value={otp}
                onChange={e => { const v = e.target.value.replace(/\D/g, '').slice(0, 6); setOtp(v); if (v.length === 6 && !submitting) handleMailCode(v) }}
                placeholder="000000"
                className={field + ' text-center font-black'}
                style={{ ...fieldStyle, fontSize: 28, letterSpacing: '0.35em', fontVariantNumeric: 'tabular-nums' }}
                {...focus}
              />
              {error && <ErrorBox>{error}</ErrorBox>}
              {notice && <p className="text-xs" style={{ color: 'var(--green)' }}>{notice}</p>}
              <button type="submit" disabled={submitting || otp.length !== 6} className={primary} style={primaryStyle(submitting || otp.length !== 6)}>
                {submitting ? 'Entrando…' : 'Entrar'}
              </button>
              <button type="button" disabled={submitting} className="w-full text-xs py-2" style={{ color: 'var(--accent)' }}
                onClick={async () => { await handleSendCode(); setNotice('Enviamos un código nuevo.') }}>
                Enviar otro código
              </button>
            </form>
          </>
        ) : step === 'access' ? (
          <>
            <button onClick={() => go('main')} className="text-xs mb-4 flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>← Volver</button>
            <h2 className="text-base font-bold mb-1" style={{ color: 'var(--text-primary)' }}>Código de acceso</h2>
            <p className="text-xs mb-5 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              Es el código de 10 letras y números que te enviaron junto con tu enlace. Con él entras sin contraseña y este dispositivo queda recordado.
            </p>
            <form onSubmit={handleAccess} className="space-y-3">
              <input
                aria-label="Código de acceso" autoFocus required
                autoCapitalize="characters" autoCorrect="off" spellCheck={false} autoComplete="off" maxLength={14}
                value={access} onChange={e => setAccess(e.target.value.toUpperCase())}
                placeholder="ABCDE-FGH23"
                className={field + ' text-center font-black'}
                style={{ ...fieldStyle, fontSize: 22, letterSpacing: '0.12em' }}
                {...focus}
              />
              {error && <ErrorBox>{error}</ErrorBox>}
              <button type="submit" disabled={submitting} className={primary} style={primaryStyle(submitting)}>
                {submitting ? 'Entrando…' : 'Entrar'}
              </button>
            </form>
          </>
        ) : (
          <>
            {/* Mode tabs */}
            <div className="flex gap-1 p-1 rounded-2xl mb-6" style={{ background: 'var(--bg-elevated)' }}>
              {(['login', 'register'] as const).map(m => (
                <button key={m} onClick={() => { setMode(m); reset() }}
                  className="flex-1 py-2 rounded-xl text-sm font-bold transition-all"
                  style={{
                    background: mode === m ? 'var(--bg-card)' : 'transparent',
                    color: mode === m ? 'var(--text-primary)' : 'var(--text-muted)',
                    boxShadow: mode === m ? '0 1px 4px rgba(0,0,0,0.3)' : 'none',
                  }}
                >{m === 'login' ? 'Iniciar sesión' : 'Crear cuenta'}</button>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <label htmlFor="login-email" className="text-xs font-semibold block mb-1.5" style={{ color: 'var(--text-muted)' }}>Correo</label>
                <input
                  id="login-email" type="email" name="email" required autoComplete="username"
                  value={email} onChange={e => setEmail(e.target.value)}
                  placeholder="tu@email.com"
                  className={field} style={fieldStyle} {...focus}
                />
              </div>
              <div>
                <label htmlFor="login-password" className="text-xs font-semibold block mb-1.5" style={{ color: 'var(--text-muted)' }}>Contraseña</label>
                <input
                  id="login-password" type="password" name="password" required minLength={mode === 'register' ? 8 : undefined}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  value={password} onChange={e => setPassword(e.target.value)}
                  placeholder={mode === 'register' ? 'Mínimo 8 caracteres' : '••••••••'}
                  className={field} style={fieldStyle} {...focus}
                />
              </div>

              {error && (
                <ErrorBox>
                  {error}
                  {wrongPassword && <> No hace falta recordarla: pide un código a tu correo y entra igual.</>}
                </ErrorBox>
              )}

              <button type="submit" disabled={submitting} className={primary} style={primaryStyle(submitting)}>
                {submitting ? '…' : mode === 'login' ? 'Entrar' : 'Crear cuenta'}
              </button>
            </form>

            {mode === 'login' && (
              <>
                <div className="flex items-center gap-3 my-4" aria-hidden>
                  <span className="flex-1 h-px" style={{ background: 'var(--border)' }} />
                  <span className="text-xs" style={{ color: 'var(--text-muted)' }}>o sin contraseña</span>
                  <span className="flex-1 h-px" style={{ background: 'var(--border)' }} />
                </div>
                <div className="space-y-2">
                  <button type="button" disabled={submitting} onClick={handleSendCode} className={quiet}
                    style={wrongPassword ? { ...quietStyle, borderColor: 'var(--accent)', color: 'var(--text-primary)' } : quietStyle}>
                    <Mail size={15} /> Enviarme un código al correo
                  </button>
                  <button type="button" onClick={() => go('access')} className={quiet} style={quietStyle}>
                    <KeyRound size={15} /> Tengo un código de acceso
                  </button>
                </div>
              </>
            )}
          </>
        )}

        {/* Join with code */}
        {step === 'main' && <div className="mt-5 pt-4" style={{ borderTop: '1px solid var(--border)' }}>
          <a href="/join" className="flex items-center justify-center gap-2 w-full py-2 text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
            <Ticket size={14} /> ¿Primera vez? Únete con un código
          </a>
        </div>}
      </div>

      <p className="mt-5 text-xs text-center max-w-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
        Entras una vez y este dispositivo queda recordado: no te volverá a pedir la contraseña.
      </p>

      <p className="mt-4 text-xs text-center" style={{ color: 'var(--text-muted)', opacity: 0.6 }}>
        © {new Date().getFullYear()} Álvaro Arriagada Ortega. Todos los derechos reservados.
      </p>
    </div>
  )
}

export default function LoginPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center" style={{ background: 'var(--bg-base)' }}>
        <div className="w-7 h-7 rounded-full border-2 animate-spin" style={{ borderColor: 'var(--border)', borderTopColor: 'var(--accent)' }} />
      </div>
    }>
      <LoginForm />
    </Suspense>
  )
}
