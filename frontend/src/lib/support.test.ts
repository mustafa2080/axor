import { describe, expect, it } from 'vitest'
import { ApiError } from '../api/client.ts'
import { endsInWords, invitableRoles, invitationError, isLive, messageProblem, subjectProblem, ticketError, ticketStatus } from './support.ts'

const conflict = (message: string) => new ApiError(409, 'CONFLICT', message)

describe('request status', () => {
  it('says whose turn it is, from the side of the reader', () => {
    expect(ticketStatus('open', 'platform').kind).toBe('attention')
    expect(ticketStatus('open', 'company').kind).toBe('pending')
    expect(ticketStatus('answered', 'company').kind).toBe('attention')
    expect(ticketStatus('closed', 'company')).toEqual(ticketStatus('closed', 'platform'))
  })
})

describe('days left in words', () => {
  it('has a form for today, tomorrow, two days and more', () => {
    expect([0, 1, 2, 3, 14].map(endsInWords)).toEqual(['ينتهي اليوم', 'ينتهي بكرة', 'ينتهي بعد يومين', 'ينتهي بعد 3 أيام', 'ينتهي بعد 14 يوم'])
    expect(endsInWords(null)).not.toMatch(/null|NaN/)
  })
})

describe('checks before sending', () => {
  it('counts the text without the spaces around it', () => {
    expect(subjectProblem('  ab ')).not.toBeNull()
    expect(subjectProblem(' abc ')).toBeNull()
    expect(subjectProblem('x'.repeat(151))).not.toBeNull()
    expect(messageProblem(' \n ')).not.toBeNull()
    expect(messageProblem('x'.repeat(4000))).toBeNull()
    expect(messageProblem('x'.repeat(4001))).not.toBeNull()
  })

  it('treats a notice as live until its end, and with no end for ever', () => {
    const now = Date.parse('2026-12-26T12:00:00.000Z')
    expect(isLive(null, now)).toBe(true)
    expect(isLive('2026-12-26T12:00:01.000Z', now)).toBe(true)
    expect(isLive('2026-12-26T12:00:00.000Z', now)).toBe(false)
  })
})

describe('invitations', () => {
  it('offers the roles the server lets each inviter give', () => {
    expect(invitableRoles('owner')).toContain('owner')
    expect(invitableRoles('admin')).toEqual(['member', 'read_only'])
    expect(invitableRoles('member')).toEqual([])
    expect(invitableRoles('read_only')).toEqual([])
  })

  it('never says that the address belongs to another company', () => {
    expect(invitationError(conflict('This email cannot be invited'))).toBe('البريد ده ما ينفعش يتدعى. اكتب بريد تاني.')
  })

  it('explains the known refusals in Arabic', () => {
    expect(invitationError(new ApiError(409, 'PLAN_LIMIT_REACHED', 'x'))).toContain('باقتك')
    expect(invitationError(conflict('This company has no owner waiting to join'))).toContain('مالك دخل خلاص')
    expect(ticketError(conflict('Too many open requests'))).toContain('20')
    expect(ticketError(new ApiError(500, 'INTERNAL', 'boom'))).not.toContain('boom')
  })
})
