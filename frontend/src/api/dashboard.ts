import type {
  AdminCompanyEvent,
  AdminCompanyMember,
  AdminCompanyPatch,
  AdminCompanyProfile,
  AdminSearchResult,
  AdminSubscription,
  AuditEntry,
  ChangePlanRequest,
  CreatePlatformUserRequest,
  PermissionMatrix,
  PlatformDashboard,
  PlatformRole,
  PlatformSettings,
  PlatformUser,
  RenewSubscriptionRequest,
  RenewalCalendar,
  RenewalCalendarDayItems,
  RenewalForecast,
  RenewalItem,
  TenantStatus,
} from '@axor/contracts'
import { api, apiDownload } from './client.ts'
import type { DownloadedFile } from './client.ts'
import { listPage } from './list.ts'
import { renewalsQuery } from '../lib/dashboard.ts'
import type { RenewalFilters } from '../lib/dashboard.ts'

// عميل لوحة تحكم المنصة (docs/api/dashboard.md). كل الأشكال من packages/contracts (ADR-0045): الأيام
// الباقية والنطاقات وصحة الشركة بيحسبها الخادم، والواجهة بتعرضها زي ما هي.
export type {
  AdminCompanyEvent,
  AdminCompanyMember,
  AdminCompanyPatch,
  AdminCompanyProfile,
  AdminCompanySubscription,
  AdminSearchResult,
  CompanyHealth,
  ForecastGroup,
  ForecastWeek,
  HealthLevel,
  HealthReasonCode,
  PermissionMatrix,
  PlatformDashboard,
  PlatformRole,
  PlatformSettings,
  PlatformUser,
  Renewal,
  RenewalBand,
  RenewalCalendar,
  RenewalCalendarDay,
  RenewalForecast,
  RenewalItem,
  RenewalState,
} from '@axor/contracts'

export type { CursorPage as Page } from './list.ts'

export const getDashboard = () => api<PlatformDashboard>('GET', '/admin/dashboard')

export const RENEWALS_PAGE_SIZE = 50

export const listRenewals = (filters: RenewalFilters, cursor: string | null) =>
  listPage<RenewalItem>('/admin/renewals', { ...Object.fromEntries(renewalsQuery(filters)), limit: RENEWALS_PAGE_SIZE, cursor })

/** `month` بصيغة YYYY-MM، أو null للشهر الحالي في توقيت المنصة (الخادم هو اللي بيحدده). */
export function getRenewalCalendar(month: string | null) {
  return api<RenewalCalendar>('GET', month === null ? '/admin/renewals/calendar' : `/admin/renewals/calendar?month=${encodeURIComponent(month)}`)
}

/** كل اشتراكات يوم واحد من التقويم (`date` بصيغة YYYY-MM-DD)، لحد حد الخادم. */
export const getRenewalCalendarDay = (date: string) => api<RenewalCalendarDayItems>('GET', `/admin/renewals/calendar/day?date=${encodeURIComponent(date)}`)

export const getRenewalForecast = () => api<RenewalForecast>('GET', '/admin/renewals/forecast')

export const searchAdmin = (q: string) => api<AdminSearchResult>('GET', `/admin/search?q=${encodeURIComponent(q)}`)

export const getCompany = (id: string) => api<AdminCompanyProfile>('GET', `/admin/tenants/${encodeURIComponent(id)}`)

export const COMPANY_LIST_SIZE = 20

export const listCompanyMembers = (id: string, cursor: string | null) =>
  listPage<AdminCompanyMember>(`/admin/tenants/${encodeURIComponent(id)}/members`, { limit: COMPANY_LIST_SIZE, cursor })

export const listCompanyEvents = (id: string, cursor: string | null) =>
  listPage<AdminCompanyEvent>(`/admin/tenants/${encodeURIComponent(id)}/events`, { limit: COMPANY_LIST_SIZE, cursor })

export const updateCompany = (id: string, patch: AdminCompanyPatch) =>
  api<AdminCompanyProfile>('PATCH', `/admin/tenants/${encodeURIComponent(id)}`, patch)

/** التجديد بيزوّد أيام، فبيتبعت بمفتاح Idempotency-Key عشان إعادة المحاولة ما تجددش مرتين (ADR-0026). */
export const renewSubscription = (id: string, body: RenewSubscriptionRequest, idempotencyKey?: string) =>
  api<AdminSubscription>('POST', `/admin/subscriptions/${encodeURIComponent(id)}/renew`, body, { idempotencyKey })

export const changeSubscriptionPlan = (id: string, body: ChangePlanRequest) =>
  api<AdminSubscription>('POST', `/admin/subscriptions/${encodeURIComponent(id)}/change-plan`, body)

export const getPermissions = () => api<PermissionMatrix>('GET', '/admin/permissions')
export const getSettings = () => api<PlatformSettings>('GET', '/admin/settings')

export const listPlatformUsers = () => api<PlatformUser[]>('GET', '/admin/platform-users')
export const createPlatformUser = (body: CreatePlatformUserRequest) => api<PlatformUser>('POST', '/admin/platform-users', body)
export const changePlatformUserRole = (id: string, role: PlatformRole, currentPassword: string) =>
  api<PlatformUser>('PATCH', `/admin/platform-users/${encodeURIComponent(id)}/role`, { role, currentPassword })
export const setPlatformUserEnabled = (id: string, enabled: boolean, currentPassword: string) =>
  api<PlatformUser>('POST', `/admin/platform-users/${encodeURIComponent(id)}/${enabled ? 'enable' : 'disable'}`, { currentPassword })
export const resetPlatformUserMfa = (id: string, currentPassword: string) =>
  api<PlatformUser>('POST', `/admin/platform-users/${encodeURIComponent(id)}/reset-mfa`, { currentPassword })

export function exportCompaniesCsv(status: TenantStatus | null): Promise<DownloadedFile> {
  return apiDownload(status === null ? '/admin/exports/companies.csv' : `/admin/exports/companies.csv?status=${status}`)
}

export function exportRenewalsCsv(filters: RenewalFilters): Promise<DownloadedFile> {
  return apiDownload(`/admin/exports/renewals.csv?${renewalsQuery(filters).toString()}`)
}

/** آخر أحداث سجل التدقيق لشركة واحدة (GET /admin/audit-logs?tenantId=). للمالك والمدير بس. */
export const listCompanyAudit = async (tenantId: string): Promise<AuditEntry[]> => (await listPage<AuditEntry>('/admin/audit-logs', { tenantId, limit: 10 })).items
