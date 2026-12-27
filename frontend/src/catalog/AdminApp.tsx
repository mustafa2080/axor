import '../dashboard/dashboard.css'
import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useAuth } from '../auth/auth-context.ts'
import { countWaitingTickets, staffNotifications } from '../api/support.ts'
import { AuditPage } from '../audit/AuditPage.tsx'
import type { SessionUser } from '../api/client.ts'
import { ErrorPage, NotFoundPage } from '../components/ErrorPage.tsx'
import { IconBarChart, IconBox, IconBuilding, IconCalendar, IconDashboard, IconGlobe, IconHistory, IconLayers, IconLifeBuoy, IconMegaphone, IconReceipt, IconRepeat, IconSettings, IconShieldCheck } from '../components/icons.tsx'
import { ErrorNote, Loading } from '../components/ui.tsx'
import { AppShell } from '../components/AppShell.tsx'
import type { NavItem } from '../components/AppShell.tsx'
import { CalendarPage } from '../dashboard/CalendarPage.tsx'
import { CommandBox, CommandButton } from '../dashboard/CommandBox.tsx'
import { FirstPasswordPage } from '../dashboard/FirstPasswordPage.tsx'
import { MfaSetupPage } from '../dashboard/MfaSetupPage.tsx'
import { ForecastPage } from '../dashboard/ForecastPage.tsx'
import { RenewalsPage } from '../dashboard/RenewalsPage.tsx'
import { SettingsPage } from '../dashboard/SettingsPage.tsx'
import { StaffPage } from '../dashboard/StaffPage.tsx'
import { adminNavFor, can, canOpen, companyIdOf, isPlatformRole, mustChangePassword } from '../lib/dashboard.ts'
import type { AdminRoute } from '../lib/dashboard.ts'
import { platformRoleLabel } from '../lib/labels.ts'
import { mfaSetupRequired } from '../lib/mfa.ts'
import { hashPath, isKnownPlatformHash } from '../lib/routes.ts'
import { useHash, useRoute } from '../lib/useRoute.ts'
import { OverviewPage } from '../overview/OverviewPage.tsx'
import { SitePage } from '../site/SitePage.tsx'
import { SubscriptionsPage } from '../subscriptions/SubscriptionsPage.tsx'
import { AdminTicketsPage } from '../support/AdminTicketsPage.tsx'
import { AnnouncementsPage } from '../support/AnnouncementsPage.tsx'
import { NotificationBell } from '../support/NotificationBell.tsx'
import { staffLine } from '../support/bell-lines.tsx'
import { useNotifications } from '../support/useNotifications.ts'
import { CompanyProfilePage } from '../tenants/CompanyProfilePage.tsx'
import { TenantsPage } from '../tenants/TenantsPage.tsx'
import { ProductsPage } from './ProductsPage.tsx'
import { PlansPage } from './PlansPage.tsx'
import { useCatalog } from './useCatalog.ts'

/** أيقونة كل صفحة في القائمة الجانبية (زخرفة جنب الاسم). */
const NAV_ICONS: Readonly<Record<Exclude<AdminRoute, 'company'>, ReactNode>> = {
  overview: <IconDashboard size={20} />,
  renewals: <IconRepeat size={20} />,
  calendar: <IconCalendar size={20} />,
  forecast: <IconBarChart size={20} />,
  tenants: <IconBuilding size={20} />,
  subscriptions: <IconReceipt size={20} />,
  products: <IconBox size={20} />,
  plans: <IconLayers size={20} />,
  site: <IconGlobe size={20} />,
  audit: <IconHistory size={20} />,
  staff: <IconShieldCheck size={20} />,
  settings: <IconSettings size={20} />,
  tickets: <IconLifeBuoy size={20} />,
  announcements: <IconMegaphone size={20} />,
}

function AccessDenied({ onSignOut }: { onSignOut: () => void }) {
  return (
    <main className="page">
      <div>
        <ErrorPage kind="forbidden" message="اللوحة دي لفريق المنصة بس. الحساب ده ما عندوش الصلاحية.">
          <button type="button" className="btn btn-primary" onClick={onSignOut}>
            خروج
          </button>
        </ErrorPage>
      </div>
    </main>
  )
}

/** صفحتا الكتالوج (الأنظمة والباقات): الكتالوج بيتحمّل هنا بس، فالدور اللي مالوش صلاحية ما بيطلبوش أصلاً. */
function CatalogPages({ route }: { route: 'products' | 'plans' }) {
  const { state, reload } = useCatalog()
  if (state.status === 'loading') return <Loading />
  if (state.status === 'error') {
    return (
      <>
        <ErrorNote message={state.message} />
        <button type="button" className="btn" onClick={() => void reload()}>
          إعادة المحاولة
        </button>
      </>
    )
  }
  return route === 'products' ? <ProductsPage products={state.products} reload={reload} /> : <PlansPage products={state.products} reload={reload} />
}

/** عدد الطلبات المستنية رد: بيتقري عند كل تنقل وبعد كل رد، من غير مؤقّت. null = لسه ما اتعرفش أو الدور ما يشوفوش. */
function useWaitingTickets(role: string, trigger: string): { waiting: number | null; refresh: () => void } {
  const [waiting, setWaiting] = useState<number | null>(null)
  const allowed = can(role, 'support:manage')
  const refresh = useCallback(() => {
    if (allowed) countWaitingTickets().then(setWaiting, () => undefined)
  }, [allowed])
  useEffect(refresh, [refresh, trigger])
  return { waiting, refresh }
}

function Page({ route, hash, user, waiting, onTickets }: { route: AdminRoute; hash: string; user: SessionUser; waiting: number | null; onTickets: () => void }) {
  const role = user.role
  switch (route) {
    case 'overview':
      return <OverviewPage role={role} />
    case 'tenants':
      return <TenantsPage role={role} />
    case 'company': {
      const id = companyIdOf(hash)
      return id === null ? <NotFoundPage /> : <CompanyProfilePage key={id} id={id} role={role} />
    }
    case 'renewals':
      return <RenewalsPage role={role} />
    case 'calendar':
      return <CalendarPage />
    case 'forecast':
      return <ForecastPage />
    case 'subscriptions':
      return <SubscriptionsPage />
    case 'audit':
      return <AuditPage />
    case 'site':
      return <SitePage />
    case 'staff':
      return <StaffPage role={role} selfId={user.id} />
    case 'settings':
      return <SettingsPage />
    case 'tickets':
      return <AdminTicketsPage id={companyIdOf(hash)} waiting={waiting} onChanged={onTickets} />
    case 'announcements':
      return <AnnouncementsPage />
    case 'products':
    case 'plans':
      return <CatalogPages route={route} />
  }
}

function Dashboard({ user, onSignOut }: { user: SessionUser; onSignOut: () => void }) {
  const route = useRoute()
  const hash = useHash()
  const known = isKnownPlatformHash(hash)
  const [commandOpen, setCommandOpen] = useState(false)
  const nav = adminNavFor(user.role)
  const { waiting, refresh } = useWaitingTickets(user.role, hash)
  const notifications = useNotifications(staffNotifications, hash)
  const onTickets = () => {
    refresh()
    notifications.refresh()
  }
  // الرابط الفاضي والروابط العامة بتفتح «الأنظمة والأنشطة» (useRoute). الدور اللي مالوش الصفحة دي (الدعم)
  // بيتفتح له النظرة العامة بدل صفحة رفض ما طلبهاش.
  const shown: AdminRoute = route === 'products' && hashPath(hash) !== '#/products' && !canOpen(user.role, 'products') ? 'overview' : route
  // ملف الشركة بيعلّم «الشركات» في القائمة.
  const marked = shown === 'company' ? 'tenants' : shown

  const items: NavItem[] = nav.map((entry) => ({ href: entry.href, label: entry.label, group: entry.group, ...(entry.route === 'company' ? {} : { icon: NAV_ICONS[entry.route] }), ...(entry.route === 'tickets' && waiting !== null && { badge: waiting }), current: known && marked === entry.route }))

  return (
    <AppShell
      items={items}
      user={user}
      roleLabel={platformRoleLabel[user.role] ?? user.role}
      onSignOut={onSignOut}
      sideTool={<CommandButton variant="side" onOpen={() => setCommandOpen(true)} />}
      barTool={
        <>
          <CommandButton variant="bar" onOpen={() => setCommandOpen(true)} />
          <NotificationBell {...notifications} line={staffLine} />
        </>
      }
    >
      {!known ? (
        <NotFoundPage />
      ) : canOpen(user.role, shown) ? (
        <Page route={shown} hash={hash} user={user} waiting={waiting} onTickets={onTickets} />
      ) : (
        <ErrorPage kind="forbidden" message={`الصفحة دي مش ضمن صلاحيات دور «${platformRoleLabel[user.role] ?? user.role}». لو محتاجها كلّم مالك المنصة.`}>
          <a className="btn btn-primary" href="#/overview">
            النظرة العامة
          </a>
        </ErrorPage>
      )}
      <CommandBox pages={nav} open={commandOpen} onOpenChange={setCommandOpen} />
    </AppShell>
  )
}

/**
 * لوحة تحكم المنصة. مفتوحة لفريق المنصة: المالك والمدير بكل الإدارة، والدعم للقراءة بس (القائمة والأزرار
 * بتتخفى حسب الدور، والخادم بيفرض نفس القاعدة على كل طلب).
 */
export function AdminApp({ user }: { user: SessionUser }) {
  const { signOut } = useAuth()
  const allowed = user.kind === 'platform' && isPlatformRole(user.role)
  const out = () => void signOut()
  if (allowed && mustChangePassword(user)) return <FirstPasswordPage user={user} onSignOut={out} />
  if (allowed && mfaSetupRequired(user)) return <MfaSetupPage user={user} onSignOut={out} />
  return allowed ? <Dashboard user={user} onSignOut={out} /> : <AccessDenied onSignOut={out} />
}
