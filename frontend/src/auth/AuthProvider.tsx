import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { acceptInvitation, login, logout, refreshSession, registerCompany, setSessionChangeHandler, verifyMfa } from '../api/client.ts'
import type { SessionUser } from '../api/client.ts'
import { AuthContext } from './auth-context.ts'
import type { AuthContextValue, AuthState } from './auth-context.ts'
import { errorMessage } from '../lib/labels.ts'

const stateOf = (user: SessionUser | null): AuthState =>
  user === null ? { status: 'anonymous' } : { status: 'authenticated', user }

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  // الدخول أو الخروج في تبويب بيبلّغ الباقي (رسالة فاضية، من غير أي بيانات)، وكل تبويب بيسأل الخادم
  // بنفسه مين صاحب الجلسة. من غيره شاشة اللي خرج بتفضل معروضة في التبويبات التانية.
  const tabs = useRef<BroadcastChannel | null>(null)
  const tellOtherTabs = useCallback(() => tabs.current?.postMessage(null), [])

  useEffect(() => {
    let active = true
    const show = (user: SessionUser | null) => {
      if (active) setState(stateOf(user))
    }
    setSessionChangeHandler(show)
    refreshSession().then(
      (session) => show(session?.user ?? null),
      () => {
        if (active) setState({ status: 'unreachable' })
      },
    )
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel('axor-auth')
      // فشل السؤال (نت أو خادم مشغول) ما بيخرّجش حد: أول طلب بعده هيعرف الحقيقة.
      channel.onmessage = () => {
        refreshSession().then((session) => show(session?.user ?? null), () => undefined)
      }
      tabs.current = channel
    }
    return () => {
      active = false
      setSessionChangeHandler(null)
      tabs.current?.close()
      tabs.current = null
    }
  }, [attempt])

  const reconnect = useCallback(() => {
    setState({ status: 'loading' })
    setAttempt((count) => count + 1)
  }, [])

  // النت رجع: نسأل تاني لوحدنا بدل ما المستخدم يستنى قدام رسالة الخطأ.
  const unreachable = state.status === 'unreachable'
  useEffect(() => {
    if (!unreachable) return
    window.addEventListener('online', reconnect)
    return () => window.removeEventListener('online', reconnect)
  }, [unreachable, reconnect])

  const signIn = useCallback(async (email: string, password: string) => {
    const answer = await login(email, password)
    if ('mfaRequired' in answer) return answer
    setState(stateOf(answer.user))
    tellOtherTabs()
    return null
  }, [tellOtherTabs])

  const completeMfa = useCallback(async (mfaToken: string, code: string) => {
    const session = await verifyMfa(mfaToken, code)
    setState(stateOf(session.user))
    tellOtherTabs()
  }, [tellOtherTabs])

  const signUp = useCallback(
    async (
      input: { companyName: string; email: string; password: string },
      afterRegister?: () => Promise<void>,
    ) => {
      const session = await registerCompany(input)
      try {
        await afterRegister?.()
      } catch {
        // التسجيل نجح والجلسة مفتوحة؛ فشل الخطوة الإضافية مبيمنعش الدخول (اللي بيستدعي بيعالج أخطاءه).
      }
      setState(stateOf(session.user))
      tellOtherTabs()
    },
    [tellOtherTabs],
  )

  const join = useCallback(
    async (input: { token: string; password: string; fullName: string | null }) => {
      setState(stateOf((await acceptInvitation(input)).user))
      tellOtherTabs()
    },
    [tellOtherTabs],
  )

  const signOut = useCallback(async () => {
    const problem = (signOutError?: string) => setState((current) => (current.status === 'authenticated' ? { ...current, signOutError } : current))
    problem()
    try {
      await logout()
      setState({ status: 'anonymous' })
      tellOtherTabs()
    } catch (error) {
      problem(errorMessage(error))
    }
  }, [tellOtherTabs])

  const replaceUser = useCallback((user: SessionUser) => {
    // لو الجلسة انتهت أثناء الحفظ (anonymous) أو اتبدّل المستخدم، الرد القديم ما يرجّعش حد مسجّل دخول.
    setState((current) =>
      current.status === 'authenticated' && current.user.id === user.id
        ? { ...current, user }
        : current,
    )
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({ state, reconnect, signIn, completeMfa, signUp, join, signOut, replaceUser }),
    [state, reconnect, signIn, completeMfa, signUp, join, signOut, replaceUser],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
