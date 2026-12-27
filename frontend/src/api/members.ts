import type { Member, MemberInvitation, MemberStatus, MembersUsage, TenantRole } from '@axor/contracts'
import { api, apiVoid } from './client.ts'
import { listPage } from './list.ts'

// الأشكال دي متعرّفة مرة واحدة في packages/contracts ومشتركة مع الخادم (ADR-0045).
export type { Member, MembersUsage, MemberStatus, TenantRole } from '@axor/contracts'

export const MEMBERS_PAGE_SIZE = 50

export const listMembers = (filters: { q: string | null; role: TenantRole | null; status: MemberStatus | null }, cursor: string | null) =>
  listPage<Member>('/members', { limit: MEMBERS_PAGE_SIZE, ...filters, cursor })

export function changeMemberRole(id: string, role: TenantRole) {
  return api<Member>('PATCH', `/members/${id}/role`, { role })
}

export function disableMember(id: string) {
  return api<Member>('POST', `/members/${id}/disable`)
}

export function enableMember(id: string) {
  return api<Member>('POST', `/members/${id}/enable`)
}

// الدعوات (ADR-0066). الرابط في الرد ده بس: الخادم بيخزّن بصمته، فلو ضاع بيتعمل واحد جديد.
export const inviteMember = (email: string, role: TenantRole) => api<MemberInvitation>('POST', '/members/invitations', { email, role })
export const renewInvitation = (id: string) => api<MemberInvitation>('POST', `/members/${id}/invitation`)
export const cancelInvitation = (id: string) => apiVoid('DELETE', `/members/${id}/invitation`)

// GET /members/usage: المقاعد المستخدمة وحدّها. limit = null يعني من غير حد. الخادم بيرد 403 لدور القراءة فقط.

export function getMembersUsage() {
  return api<MembersUsage>('GET', '/members/usage')
}
