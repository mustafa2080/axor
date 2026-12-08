import type { Member, MembersUsage, TenantRole } from '@axor/contracts'
import { api } from './client.ts'

// الأشكال دي متعرّفة مرة واحدة في packages/contracts ومشتركة مع الخادم (ADR-0045).
export type { Member, MembersUsage, MemberStatus, TenantRole } from '@axor/contracts'

export const MEMBERS_PAGE_SIZE = 50

export function listMembers(offset: number) {
  const query = new URLSearchParams({ limit: String(MEMBERS_PAGE_SIZE), offset: String(offset) })
  return api<Member[]>('GET', `/members?${query.toString()}`)
}

export function changeMemberRole(id: string, role: TenantRole) {
  return api<Member>('PATCH', `/members/${id}/role`, { role })
}

export function disableMember(id: string) {
  return api<Member>('POST', `/members/${id}/disable`)
}

export function enableMember(id: string) {
  return api<Member>('POST', `/members/${id}/enable`)
}

// GET /members/usage: المقاعد المستخدمة وحدّها. limit = null يعني من غير حد. الخادم بيرد 403 لدور القراءة فقط.

export function getMembersUsage() {
  return api<MembersUsage>('GET', '/members/usage')
}
