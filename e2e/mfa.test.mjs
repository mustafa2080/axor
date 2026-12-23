// Two-step verification for platform staff (ADR-0064) in a real browser, on its own server with
// PLATFORM_MFA_ENABLED on. The tests run in order and build on each other.
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { after, before, describe, it } from 'node:test'
import { go, launchBrowser, newPassword, newVisitor, seriousA11yViolations, signIn, skipReason, staff, startServer } from './helpers.mjs'

const newcomer = { email: 'mfa.support@axor-e2e.example', first: newPassword(), own: newPassword() }

/** An authenticator app (RFC 6238), written from the RFC so it does not share the server's code. */
function appCode(secret, step) {
  const bits = [...secret.replace(/\s/g, '')].map((char) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(char).toString(2).padStart(5, '0')).join('')
  const key = Buffer.from(bits.match(/.{8}/g).map((byte) => Number.parseInt(byte, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const digest = createHmac('sha1', key).update(counter).digest()
  const value = digest.readUInt32BE(digest[19] & 15) & 0x7fffffff
  return String(value % 1_000_000).padStart(6, '0')
}

/** Every step works once, so each account's codes come from strictly later steps, waiting when needed. */
const lastStep = new Map()
async function nextCode(secret) {
  const step = Math.max(Math.floor(Date.now() / 30_000), (lastStep.get(secret) ?? 0) + 1)
  // The server accepts one step ahead of its clock.
  while (step > Math.floor(Date.now() / 30_000) + 1) await new Promise((resolve) => setTimeout(resolve, 500))
  lastStep.set(secret, step)
  return appCode(secret, step)
}

describe('two-step verification for staff in a real browser', { skip: skipReason }, () => {
  let stop
  let browser
  let ownerSecret
  let ownerRecovery

  before(async () => {
    stop = await startServer({ E2E_MFA: 'true' })
    browser = await launchBrowser()
  })
  after(async () => {
    await browser?.close()
    await stop?.()
  })

  async function finish(visitor) {
    assert.deepEqual(await visitor.cspViolations(), [], 'Content Security Policy violations')
    assert.deepEqual(visitor.problems, [], 'page or console errors')
    await visitor.context.close()
  }

  /** From the set-up screen to the panel. Returns the secret and the recovery codes. */
  async function setUp(page) {
    await page.waitForSelector('h1:has-text("فعّل التحقق بخطوتين")')
    assert.deepEqual(await seriousA11yViolations(page), [])
    await page.click('button:has-text("ابدأ الإعداد")')
    const secret = (await page.innerText('.setup-key')).replace(/\s/g, '')
    assert.match(secret, /^[A-Z2-7]{32}$/)
    assert.deepEqual(await seriousA11yViolations(page), [])
    await page.fill('#mfa-code', '12')
    await page.click('form button[type="submit"]')
    await page.waitForSelector('#mfa-code[aria-invalid="true"]')
    await page.fill('#mfa-code', await nextCode(secret))
    await page.click('form button[type="submit"]')
    await page.waitForSelector('.recovery-codes li')
    const codes = await page.locator('.recovery-codes li').allInnerTexts()
    assert.equal(codes.length, 10)
    assert.deepEqual(await seriousA11yViolations(page), [])
    await page.click('button:has-text("حفظت الأكواد")')
    return { secret, codes }
  }

  /** The password step of an enrolled account, up to the code field. */
  async function passwordStep(page, email, password) {
    await go(page, '#/login')
    await page.fill('#login-email', email)
    await page.fill('#login-password', password)
    await page.click('form button[type="submit"]')
    await page.waitForSelector('#login-code')
  }

  it('the owner has to link an authenticator app before anything else opens', async () => {
    const visitor = await newVisitor(browser)
    const { page } = visitor
    await signIn(page, staff.email, staff.password)
    await go(page, '#/tenants')
    const linked = await setUp(page)
    ownerSecret = linked.secret
    ownerRecovery = linked.codes
    await page.waitForSelector('h1:has-text("الشركات")')
    await finish(visitor)
  })

  it('signing in asks for a code: a wrong one is refused, the right one opens the panel', async () => {
    const visitor = await newVisitor(browser, { width: 390, height: 844 })
    const { page } = visitor
    await passwordStep(page, staff.email, staff.password)
    assert.deepEqual(await seriousA11yViolations(page), [])
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no sideways scroll on a phone')
    await page.fill('#login-code', appCode(ownerSecret, 1))
    await page.click('form button[type="submit"]')
    await page.waitForSelector('#login-code[aria-invalid="true"]')
    await page.fill('#login-code', await nextCode(ownerSecret))
    await page.click('form button[type="submit"]')
    // On a phone the sign-out button is inside the closed menu.
    await page.waitForSelector('button[title="خروج"]', { state: 'attached' })
    await finish(visitor)
  })

  it('a recovery code opens the panel once, and never again', async () => {
    const visitor = await newVisitor(browser)
    const { page } = visitor
    await passwordStep(page, staff.email, staff.password)
    await page.click('button:has-text("عندي كود استرجاع")')
    await page.fill('#login-code', ownerRecovery[0])
    await page.click('form button[type="submit"]')
    await page.waitForSelector('button[title="خروج"]')
    await finish(visitor)

    const again = await newVisitor(browser)
    await passwordStep(again.page, staff.email, staff.password)
    await again.page.click('button:has-text("عندي كود استرجاع")')
    await again.page.fill('#login-code', ownerRecovery[0])
    await again.page.click('form button[type="submit"]')
    await again.page.waitForSelector('#login-code[aria-invalid="true"]')
    await finish(again)
  })

  it('a new staff member finishes both first steps, loses the phone, and the owner lets them start over', async () => {
    const owner = await newVisitor(browser)
    await passwordStep(owner.page, staff.email, staff.password)
    await owner.page.fill('#login-code', await nextCode(ownerSecret))
    await owner.page.click('form button[type="submit"]')
    await owner.page.waitForSelector('button[title="خروج"]')
    await go(owner.page, '#/staff')
    await owner.page.click('main button:has-text("مستخدم جديد")')
    await owner.page.fill('#staff-email', newcomer.email)
    await owner.page.fill('#staff-password', newcomer.first)
    await owner.page.fill('#staff-current-password', staff.password)
    await owner.page.click('.modal button[type="submit"]')
    await owner.page.waitForSelector('.modal', { state: 'detached' })
    const row = owner.page.locator('main table tbody tr', { hasText: newcomer.email })
    await row.waitFor()
    assert.equal(await row.locator('button:has-text("إلغاء التحقق بخطوتين")').count(), 0, 'nothing to clear yet')

    const person = await newVisitor(browser)
    await signIn(person.page, newcomer.email, newcomer.first)
    await person.page.fill('#first-current', newcomer.first)
    await person.page.fill('#first-new', newcomer.own)
    await person.page.fill('#first-confirm', newcomer.own)
    await person.page.click('form button[type="submit"]')
    await setUp(person.page)
    await go(person.page, '#/tenants')
    await person.page.waitForSelector('h1:has-text("الشركات")')

    await owner.page.reload()
    await row.locator('button:has-text("إلغاء التحقق بخطوتين")').click()
    assert.deepEqual(await seriousA11yViolations(owner.page), [])
    await owner.page.fill('#staff-current-password', staff.password)
    await owner.page.click('.modal button[type="submit"]')
    await owner.page.waitForSelector('.modal', { state: 'detached' })
    await row.locator('button:has-text("إلغاء التحقق بخطوتين")').waitFor({ state: 'detached' })
    await finish(owner)

    // Signed out everywhere; the password alone leads back to the set-up, not to the panel.
    await person.page.reload()
    await person.page.waitForSelector('#login-email')
    await signIn(person.page, newcomer.email, newcomer.own)
    await setUp(person.page)
    await person.page.waitForSelector('button[title="خروج"]')
    await finish(person)
  })
})
