import type { AdminTicket } from '../api/support.ts'
import { companyHref } from '../lib/dashboard.ts'

export type CompanyRef = Pick<AdminTicket, 'tenantId' | 'tenantName'>

export function CompanyLink({ company }: { company: CompanyRef }) {
  return (
    <a className="btn-link" href={companyHref(company.tenantId)}>
      <bdi>{company.tenantName}</bdi>
    </a>
  )
}
