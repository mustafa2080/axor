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
  CursorMeta,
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
import { api, apiDownload, apiPage } from './client.ts'
import type { DownloadedFile } from './client.ts'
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

export interface Page<Row> {
  items: Row[]
  nextCursor: string | null
}

async function page<Row>(path: string): Promise<Page<Row>> {
  const result = await apiPage<Row[], Partial<CursorMeta> | undefined>(path)
  return { items: result.data, nextCursor: result.meta?.nextCursor ?? null }
}

export const getDashboard = () => api<PlatformDashboard>('GET', '/admin/dashboard')

export const RENEWALS_PAGE_SIZE = 50

export function listRenewals(filters: RenewalFilters, cursor: string | null): Promise<Page<RenewalItem>> {
  const query = renewalsQuery(filters)
  query.set('limit', String(RENEWALS_PAGE_SIZE))
  if (cursor !== null) query.set('cursor', cursor)
  return page<RenewalItem>(`/admin/renewals?${query.toString()}`)
}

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

export function listCompanyMembers(id: string, cursor: string | null) {
  const query = new URLSearchParams({ limit: String(COMPANY_LIST_SIZE) })
  if (cursor !== null) query.set('cursor', cursor)
  return page<AdminCompanyMember>(`/admin/tenants/${encodeURIComponent(id)}/members?${query.toString()}`)
}

export function listCompanyEvents(id: string, cursor: string | null) {
  const query = new URLSearchParams({ limit: String(COMPANY_LIST_SIZE) })
  if (cursor !== null) query.set('cursor', cursor)
  return page<AdminCompanyEvent>(`/admin/tenants/${encodeURIComponent(id)}/events?${query.toString()}`)
}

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
export async function listCompanyAudit(tenantId: string, limit = 10): Promise<AuditEntry[]> {
  const result = await apiPage<AuditEntry[], unknown>(`/admin/audit-logs?tenantId=${encodeURIComponent(tenantId)}&limit=${limit}`)
  return result.data
}
