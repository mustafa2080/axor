import { useAuth } from '../auth/auth-context.ts'
import type { SessionUser } from '../api/client.ts'
import { NotFoundPage } from '../components/ErrorPage.tsx'
import { AppShell } from '../components/AppShell.tsx'
import type { NavItem } from '../components/AppShell.tsx'
import { IconBuilding, IconHistory, IconReceipt, IconRocket, IconUsers } from '../components/icons.tsx'
import { tenantRoleLabel } from '../lib/labels.ts'
import { isKnownCompanyHash } from '../lib/routes.ts'
import { useCompanyRoute, useHash } from '../lib/useRoute.ts'
import { ActivityPage } from './ActivityPage.tsx'
import { MembersPage } from './MembersPage.tsx'
import { MySubscriptions } from './MySubscriptions.tsx'
import { ProfilePage } from './ProfilePage.tsx'
import '../app-screens.css'
import { StartTrial } from './StartTrial.tsx'

/**
 * لوحة الشركة: اشتراكاتي (عدّاد التجديد)، بدء تجربة، الأعضاء، وملف الشركة. الواجهة بتخفي الأزرار حسب الدور للراحة بس؛ الحماية الفعلية
 * في الخادم (بدء التجربة والإلغاء لمالك الشركة بس، والقراءة لكل أدوار الشركة).
 */
export function CompanyApp({ user }: { user: SessionUser }) {
  const { signOut } = useAuth()
  const route = useCompanyRoute()
  const known = isKnownCompanyHash(useHash())
  const canManage = user.kind === 'tenant' && user.role === 'owner'
  // قراءة الأعضاء لمالك الشركة والمدير والعضو (users:read). الخادم هو اللي بيحسم.
  const canSeeMembers = user.kind === 'tenant' && user.role !== 'read_only'
  // سجل الشركة لمالكها ومديرها (audit:read). الخادم هو اللي بيحسم.
  const canSeeActivity = user.kind === 'tenant' && (user.role === 'owner' || user.role === 'admin')

  const items: NavItem[] = [
    { href: '#/', label: 'اشتراكاتي', icon: <IconReceipt size={20} />, current: known && route === 'subscriptions' },
    { href: '#/start', label: 'ابدأ تجربة', icon: <IconRocket size={20} />, current: known && route === 'start' },
    ...(canSeeMembers
      ? [{ href: '#/members', label: 'الأعضاء', icon: <IconUsers size={20} />, current: known && route === 'members' }]
      : []),
    // ملف الشركة لكل أدوار الشركة (tenant:read). التعديل جوه الصفحة لمالك الشركة ومديرها بس.
    { href: '#/profile', label: 'ملف الشركة', icon: <IconBuilding size={20} />, current: known && route === 'profile' },
    ...(canSeeActivity
      ? [{ href: '#/activity', label: 'سجل الشركة', icon: <IconHistory size={20} />, current: known && route === 'activity' }]
      : []),
  ]

  return (
    <AppShell
      items={items}
      user={user}
      roleLabel={tenantRoleLabel[user.role] ?? user.role}
      onSignOut={() => void signOut()}
    >
        {!known ? (
          <NotFoundPage />
        ) : route === 'start' ? (
          <StartTrial canManage={canManage} />
        ) : route === 'members' ? (
          <MembersPage user={user} />
        ) : route === 'profile' ? (
          <ProfilePage user={user} />
        ) : route === 'activity' ? (
          canSeeActivity ? <ActivityPage /> : <NotFoundPage />
        ) : (
          <MySubscriptions canManage={canManage} canSeeMembers={canSeeMembers} />
        )}
    </AppShell>
  )
}
