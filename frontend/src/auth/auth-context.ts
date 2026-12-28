import { createContext, useContext } from 'react'
import type { MfaChallenge, SessionUser } from '../api/client.ts'

export type AuthState =
  | { status: 'loading' }
  | { status: 'anonymous' }
  /** ما قدرناش نسأل الخادم مين صاحب الجلسة (نت أو خادم واقع). مش معناها إنه خرج. */
  | { status: 'unreachable' }
  /** `signOutError`: آخر محاولة خروج فشلت، فالجلسة لسه مفتوحة. */
  | { status: 'authenticated'; user: SessionUser; signOutError?: string | undefined }

export interface AuthContextValue {
  state: AuthState
  /** بيسأل الخادم تاني عن الجلسة بعد `unreachable`. */
  reconnect: () => void
  /** بيرجّع null لو الجلسة اتفتحت، أو تذكرة لو لسه ناقص كود التحقق بخطوتين (`completeMfa`). */
  signIn: (email: string, password: string) => Promise<MfaChallenge | null>
  completeMfa: (mfaToken: string, code: string) => Promise<void>
  /**
   * `afterRegister` بيتنفذ بعد ما الجلسة تتفتح (التوكن جاهز) وقبل ما الواجهة تتحول للوحة الشركة،
   * فاللوحة تتفتح على الحالة النهائية (مثلاً بعد بدء التجربة). لو رمى خطأ بيتجاهل: التسجيل نجح.
   */
  signUp: (
    input: { companyName: string; email: string; password: string },
    afterRegister?: () => Promise<void>,
  ) => Promise<void>
  /** الانضمام لشركة برابط دعوة (ADR-0066): الخادم بيفتح الجلسة على طول. */
  join: (input: { token: string; password: string; fullName: string | null }) => Promise<void>
  signOut: () => Promise<void>
  /** بعد تعديل الملف الشخصي: بيحدّث بيانات المستخدم المعروضة من غير إعادة دخول. */
  replaceUser: (user: SessionUser) => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (value === null) throw new Error('useAuth must be used inside <AuthProvider>')
  return value
}
