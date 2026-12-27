import { lazy, Suspense, useEffect } from 'react'
import { ForgotPasswordPage, ResetPasswordPage, VerifyEmailPage } from './auth/AccountLinkPages.tsx'
import { AuthProvider } from './auth/AuthProvider.tsx'
import { InvitationPage } from './auth/InvitationPage.tsx'
import { LoginPage } from './auth/LoginPage.tsx'
import { RegisterPage } from './auth/RegisterPage.tsx'
import { useAuth } from './auth/auth-context.ts'
import { ErrorBoundary } from './components/ErrorBoundary.tsx'
import { NotFoundPage } from './components/ErrorPage.tsx'
import { OfflineBanner } from './components/OfflineBanner.tsx'
import { PublicLayout } from './components/PublicLayout.tsx'
import { Spinner } from './components/ui.tsx'
import { pageTitle } from './lib/page-title.ts'
import { currentSiteAddress } from './lib/public-nav.ts'
import type { Area } from './lib/page-title.ts'
import { accountRouteOf, anonymousRedirect, isEmailLinkHash, needsSignIn, signedInRedirect } from './lib/routes.ts'
import type { AccountRoute } from './lib/routes.ts'
import { APP_PATH, MARKETING_PATHS } from './lib/site-routes.ts'
import { useHash } from './lib/useRoute.ts'

// لوحتا الإدارة والشركة بتتحمّلوا لما المستخدم يدخل بس، فالزائر ما بينزّلهمش (تقسيم الكود).
// لو تحميل الـ chunk فشل (انقطاع نت أو نشر جديد) الـ ErrorBoundary بيعرض صفحة الخطأ.
const AdminApp = lazy(() => import('./catalog/AdminApp.tsx').then((m) => ({ default: m.AdminApp })))
const CompanyApp = lazy(() => import('./company/CompanyApp.tsx').then((m) => ({ default: m.CompanyApp })))

function BootScreen() {
  return (
    <main className="boot" role="status">
      <Spinner />
      <span>جاري التحميل…</span>
    </main>
  )
}

/**
 * صفحة الحساب لكل مسار (دخول، تسجيل، روابط البريد). الصفحات التسويقية مش هنا: ليها مسارات حقيقية ومدخل
 * لوحدها (ADR-0055)، والزائر اللي يفتح رابطها القديم جوه التطبيق بيتحوّل لها. `switch` شامل.
 */
function AccountPage({ route }: { route: AccountRoute }) {
  switch (route) {
    case 'register':
      return <RegisterPage />
    case 'login':
      return <LoginPage />
    case 'forgot-password':
      return <ForgotPasswordPage />
    case 'reset-password':
      return <ResetPasswordPage />
    case 'verify-email':
      return <VerifyEmailPage />
    case 'invitation':
      return <InvitationPage />
  }
}

function Gate() {
  const { state } = useAuth()
  const hash = useHash()
  const accountRoute = accountRouteOf(hash)
  const area: Area =
    state.status === 'loading' ? 'loading' : state.status === 'anonymous' ? 'public' : state.user.kind === 'platform' ? 'platform' : 'company'
  const title = pageTitle(area, hash)
  // عنوان التبويب بيتغير مع كل صفحة. الـ hook قبل أي return عشان ترتيب الـ hooks يفضل ثابت.
  useEffect(() => {
    document.title = title
  }, [title])
  // بعد الدخول من #/login (أو التسجيل) العنوان بيتبدّل لعنوان اللوحة، من غير ما صفحة الدخول تفضل في
  // سجل التصفح (زر الرجوع ما يرجّعش لها). `replaceState` ما بيطلّعش hashchange، فبنبعته بإيدينا.
  const redirect = state.status === 'authenticated' ? signedInRedirect(hash, state.user.kind) : null
  useEffect(() => {
    if (redirect === null) return
    window.history.replaceState(null, '', window.location.pathname + window.location.search + redirect)
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  }, [redirect])
  // الزائر (من غير دخول) اللي فتح جوه التطبيق رابط صفحة تسويقية (`/app#/plans`، أو `/app#/` بعد الخروج) بيتحوّل
  // لمسارها الحقيقي، و`/app` من غير hash بيفتح صفحة الدخول (ADR-0055).
  const leave = state.status === 'anonymous' ? anonymousRedirect(hash) : null
  useEffect(() => {
    if (leave === null) return
    if (leave.startsWith('#')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search + leave)
      window.dispatchEvent(new HashChangeEvent('hashchange'))
    } else {
      window.location.replace(leave)
    }
  }, [leave])
  if (state.status === 'loading' || leave !== null) {
    return <BootScreen />
  }
  const address = currentSiteAddress(APP_PATH, hash)
  if (state.status === 'anonymous') {
    const route = needsSignIn(hash) ? 'login' : accountRoute
    // كل صفحة للزائر (حتى الـ 404) جوه نفس الـ navbar والـ footer (ADR-0023).
    if (route === null) {
      return (
        <PublicLayout address={address}>
          <main className="web-missing band-dark has-backdrop">
            <NotFoundPage homeHref={MARKETING_PATHS.home}>
              <a className="btn" href={MARKETING_PATHS.plans}>
                شوف الباقات
              </a>
            </NotFoundPage>
          </main>
        </PublicLayout>
      )
    }
    return (
      <PublicLayout address={address} scene="account">
        <AccountPage route={route} />
      </PublicLayout>
    )
  }
  // روابط البريد (كلمة سر جديدة، تأكيد البريد) بتفتح صفحتها حتى للمسجّل، بدل ما تتحول للوحة والرابط يضيع (ADR-0031).
  if (isEmailLinkHash(hash) && accountRoute !== null) {
    return (
      <PublicLayout address={address} scene="account">
        <AccountPage route={accountRoute} />
      </PublicLayout>
    )
  }
  // مستخدم المنصة = لوحة الإدارة، ومستخدم الشركة = لوحة الشركة. الخادم بيفرض الصلاحيات في الحالتين.
  return (
    <Suspense fallback={<BootScreen />}>
      {/* المفتاح: لو الحساب اتبدّل من تبويب تاني، اللوحة بتبدأ من الأول من غير أي بيانات من القديم. */}
      {state.user.kind === 'platform' ? <AdminApp key={state.user.id} user={state.user} /> : <CompanyApp key={state.user.id} user={state.user} />}
    </Suspense>
  )
}

export default function App() {
  return (
    <ErrorBoundary>
      <OfflineBanner />
      <AuthProvider>
        <Gate />
      </AuthProvider>
    </ErrorBoundary>
  )
}
