import { describe, expect, it } from 'vitest'
/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { AUDIT_ACTIONS, auditActionLabel, auditDetails, auditTargetLabel, formatAuditDetails, isWarningAction } from './audit-labels.ts'

describe('auditActionLabel', () => {
  it('المتصفح المعروف باسمه، والنص الكامل موجود، والأداة المجهولة بنصها', () => {
    const chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36'
    expect(auditDetails({ userAgent: chrome })).toEqual([{ label: 'المتصفح', raw: false, value: 'Chrome على Windows', full: chrome }])
    expect(auditDetails({ userAgent: 'sqlmap/1.8' })).toEqual([{ label: 'المتصفح', raw: false, value: 'sqlmap/1.8' }])
  })

  it('translates known actions', () => {
    expect(auditActionLabel('auth.login')).toBe('تسجيل دخول')
    expect(auditActionLabel('subscription.canceled')).toBe('إلغاء اشتراك')
  })

  it('translates the member and company-suspension events', () => {
    for (const action of ['tenant.suspended', 'tenant.reactivated', 'member.role_changed', 'member.disabled', 'member.enabled']) {
      expect(auditActionLabel(action), action).not.toBe(action)
    }
  })

  it('translates the account-security events', () => {
    for (const action of [
      'auth.password_reset_requested',
      'auth.password_reset_completed',
      'auth.email_verification_requested',
      'auth.email_verified',
      'auth.sessions_revoked',
      'auth.step_up_failed',
    ]) {
      expect(auditActionLabel(action), action).not.toBe(action)
    }
  })

  it('translates the home-page content events', () => {
    for (const action of ['site.home_updated', 'site.home_reset', 'site.page_updated', 'site.page_reset']) {
      expect(auditActionLabel(action), action).not.toBe(action)
    }
  })

  it('shows an unknown action by its code, so no event is hidden', () => {
    expect(auditActionLabel('billing.refunded')).toBe('billing.refunded')
  })

  it('lists only dotted action codes', () => {
    expect(AUDIT_ACTIONS.length).toBeGreaterThan(10)
    for (const action of AUDIT_ACTIONS) expect(action).toMatch(/^[a-z_]+\.[a-z_]+$/)
  })
})

describe('isWarningAction', () => {
  it('marks failures and suspected session theft', () => {
    expect(isWarningAction('auth.login_failed')).toBe(true)
    expect(isWarningAction('auth.refresh_reuse_detected')).toBe(true)
    expect(isWarningAction('auth.step_up_failed')).toBe(true)
    expect(isWarningAction('auth.sessions_revoked')).toBe(false)
    expect(isWarningAction('auth.login')).toBe(false)
  })
})

describe('auditTargetLabel and auditDetails', () => {
  it('names known targets in Arabic and keeps an unknown code as secondary text', () => {
    expect(auditTargetLabel('tenant')).toEqual({ text: 'شركة', code: null })
    expect(auditTargetLabel('webhook')).toEqual({ text: 'هدف آخر', code: 'webhook' })
    expect(auditTargetLabel(null)).toBeNull()
    expect(auditTargetLabel('')).toBeNull()
  })

  it('labels known keys and values, and marks unknown keys as raw', () => {
    expect(auditDetails({ reason: 'طلب العميل', odd_key: 3 })).toEqual([
      { label: 'السبب', raw: false, value: 'طلب العميل' },
      { label: 'odd_key', raw: true, value: '3' },
    ])
    expect(auditDetails(null)).toEqual([])
  })
})

describe('formatAuditDetails', () => {
  it('returns null when there is nothing to show', () => {
    expect(formatAuditDetails(null)).toBeNull()
    expect(formatAuditDetails({})).toBeNull()
  })

  it('prints metadata on one line', () => {
    expect(formatAuditDetails({ from: 'trialing', to: 'canceled' })).toBe('من: تجربة، إلى: ملغي')
    expect(formatAuditDetails({ reason: null, list: [1, 2] })).toBe('السبب: غير محدد، list: 1، 2')
  })

  it('truncates long metadata', () => {
    const text = formatAuditDetails({ note: 'x'.repeat(500) })
    expect(text).not.toBeNull()
    expect(text?.length).toBe(160)
    expect(text?.endsWith('…')).toBe(true)
  })
})

describe('every audit action the backend can write has an Arabic label', () => {
  // The source of truth is the backend code: every quoted `area.event` literal in non-test files.
  const backend = path.resolve(import.meta.dirname, '../../../backend/src')
  const AREAS = 'auth|tenant|member|subscription|catalog|site|export|platform_user'
  // `for` values of auth.step_up_failed: the operation that was about to run, not an audit action.
  const STEP_UP_FOR = ['tenant.suspend', 'platform_user.create', 'platform_user.change_role', 'platform_user.disable', 'platform_user.enable', 'platform_user.reset_mfa']

  function emitted(): string[] {
    const found = new Set<string>()
    for (const file of readdirSync(backend, { recursive: true, encoding: 'utf8' })) {
      const name = file.split(path.sep).join('/')
      if (!name.endsWith('.ts') || name.endsWith('.test.ts') || name.startsWith('test/')) continue
      const source = readFileSync(path.join(backend, file), 'utf8')
      for (const match of source.matchAll(new RegExp(`'((?:${AREAS})\\.[a-z_]+)'`, 'g'))) found.add(match[1] ?? '')
    }
    return [...found].filter((action) => !STEP_UP_FOR.includes(action)).toSorted()
  }

  it('finds the backend actions and labels each one', () => {
    const actions = emitted()
    expect(actions.length).toBeGreaterThan(30)
    expect(actions.filter((action) => auditActionLabel(action) === action)).toEqual([])
  })

  it('labels the step-up operations, the export target and the detail keys the backend writes', () => {
    for (const operation of STEP_UP_FOR) expect(auditDetails({ for: operation })[0]).toMatchObject({ label: 'للعملية', raw: false })
    expect(auditDetails({ for: 'tenant.suspend' })[0]?.value).toBe('تعليق شركة')
    expect(auditTargetLabel('export')).toEqual({ text: 'تصدير', code: null })
    const keys = ['fields', 'within', 'includeOverdue', 'status', 'rows', 'truncated', 'periodEnd', 'email', 'mode', 'previousPeriodEnd', 'fromPlanCode', 'toPlanCode', 'trialEndsAt']
    for (const key of keys) expect(auditDetails({ [key]: 1 })[0]?.raw, key).toBe(false)
  })

  it('reads dates, lists and missing values as text, never raw JSON or ISO strings', () => {
    expect(auditDetails({ periodEnd: '2026-12-31T21:59:59.000Z' })[0]?.value).toMatch(/^2026\/12\/31$|^2027\/01\/01$/)
    expect(auditDetails({ fields: ['phone', 'city'] })[0]?.value).toBe('التليفون، المدينة')
    expect(auditDetails({ days: null })[0]?.value).toBe('غير محدد')
    expect(auditDetails({ mode: 'until' })[0]?.value).toBe('لتاريخ محدد')
  })
})
