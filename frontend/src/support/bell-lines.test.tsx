import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { CompanyNotification, StaffNotification } from '../api/support.ts'
import { companyLine, staffLine } from './bell-lines.tsx'

const words = (node: unknown) => renderToStaticMarkup(<>{node as never}</>).replace(/<[^>]+>/g, '')
const at = '2026-12-27T08:00:00.000Z'
const company = (over: Partial<CompanyNotification>): CompanyNotification => ({ kind: 'announcement', id: 'n1', level: 'info', title: 'صيانة', body: 'نص', daysRemaining: null, at, unread: true, ...over })
const staff = (over: Partial<StaffNotification>): StaffNotification => ({ kind: 'ticket', id: 't1', tenantId: 'c1', tenantName: 'النيل', title: 'سؤال', daysRemaining: null, at, unread: true, ...over })

describe('bell lines', () => {
  it('says what happened to a company and opens the page that deals with it', () => {
    const notice = companyLine(company({}))
    expect([words(notice.text), notice.body, notice.href]).toEqual(['صيانة', 'نص', undefined])
    const reply = companyLine(company({ kind: 'ticket_reply', id: 't9', title: 'سؤال', body: null }))
    expect([words(reply.text), reply.href]).toEqual(['رد جديد على «سؤال»', '#/tickets?id=t9'])
    const renewal = companyLine(company({ kind: 'renewal', title: 'STARK', body: null, daysRemaining: 3 }))
    expect([words(renewal.text), renewal.href]).toEqual(['اشتراك STARK ينتهي بعد 3 أيام', '#/'])
  })

  it('names the company to staff, and opens the request or the company file', () => {
    const ticket = staffLine(staff({}))
    expect([words(ticket.text), ticket.href]).toEqual(['طلب من «النيل»: سؤال', '#/tickets?id=t1'])
    const renewal = staffLine(staff({ kind: 'renewal', title: 'STARK', daysRemaining: 1 }))
    expect([words(renewal.text), renewal.href]).toEqual(['اشتراك «النيل» في STARK ينتهي بكرة', '#/company?id=c1'])
  })
})
