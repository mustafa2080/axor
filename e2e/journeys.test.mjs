// Browser journeys against the real API and the built frontend (see helpers.mjs and README.md).
// One server and one browser for the file; the tests run in order and build on each other.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, before, describe, it } from 'node:test'
import {
  bareCompany,
  countMail,
  go,
  lastLinkHash,
  launchBrowser,
  newPassword,
  newVisitor,
  origin,
  prerender,
  serverOrigin,
  seriousA11yViolations,
  signIn,
  skipReason,
  staff,
  startServer,
  waitForHash,
  waitForPath,
} from './helpers.mjs'

const company = { name: 'النيل للشحن السريع', email: 'owner@nile-e2e.example', password: newPassword() }
const changedPassword = newPassword()

describe('AXOR journeys in a real browser', { skip: skipReason }, () => {
  let stop
  let browser

  before(async () => {
    stop = await startServer()
    // The public pages are served the way production serves them: real HTML per page, written
    // from the data this server holds (ADR-0055). `after` puts the data-free pages back.
    await prerender(true)
    browser = await launchBrowser()
  })
  after(async () => {
    await browser?.close()
    await prerender(false).catch(() => {})
    await stop?.()
  })

  /** Ends a journey: nothing may have broken the policy or thrown along the way. */
  async function finish(visitor) {
    assert.deepEqual(await visitor.cspViolations(), [], 'Content Security Policy violations')
    assert.deepEqual(visitor.problems, [], 'page or console errors')
    await visitor.context.close()
  }

  it('customer: home, plans, choose a plan, register, lands in the panel with the trial running', async () => {
    const visitor = await newVisitor(browser)
    const { page } = visitor
    await go(page, '/')
    await page.waitForSelector('h1#home-title')
    assert.equal(await page.getAttribute('html', 'dir'), 'rtl')

    // The gallery is off by default (ADR-0046): no photo is drawn until the owner adds images in the
    // site editor. The hero says the trial rule from the public catalog; the starting price is shown once,
    // in the STARK offer under it (round 7, second pass).
    assert.equal(await page.locator('#home-gallery, img.web-gallery-photo, .photo-missing').count(), 0, 'no gallery by default')
    await page.waitForSelector('.web-hero-note')
    assert.match(await page.innerText('.web-hero-note'), /14/)
    await page.waitForSelector('#home-systems .web-offer')
    assert.match(await page.innerText('#home-systems .web-offer'), /499/)
    assert.equal(await page.locator('#home-systems a[href="/systems/caprina"]').count(), 0, 'the coming-soon system is a strip with no link')
    // The brand mark is the A glyph, not the old crossing X.
    assert.equal(await page.locator('.site-brand svg.brand-mark circle').count(), 1)

    // The comparison table is the default view of the plans page; the columns view is one link away.
    await go(page, '/plans')
    await page.waitForSelector('.web-compare table')
    await go(page, '/plans?view=cards')
    await page.waitForSelector('.web-plan')
    // Prices come from the database seeded by the server: 499.00 and 999.00 EGP.
    const cards = await page.locator('.web-plan').allInnerTexts()
    assert.equal(cards.length, 2)
    assert.ok(cards.some((text) => text.includes('الأساسية')) && cards.some((text) => text.includes('الاحترافية')), 'plans are shown by their Arabic names')
    assert.ok(!cards.some((text) => /shipments_per_month|api_access/.test(text)), 'no raw limit or feature codes on plan columns')

    // The system that is not ready is shown, with no way to subscribe to it.
    assert.ok((await page.innerText('main')).includes('CAPRINA'))
    assert.equal(await page.locator('a[href*="product=caprina"]').count(), 0)

    await page.locator('.web-plan', { hasText: 'الاحترافية' }).locator('.web-plan-action a.btn').click()
    await waitForHash(page, '#/register')
    assert.match(await page.evaluate(() => window.location.hash), /product=stark/)
    assert.match(await page.evaluate(() => window.location.hash), /plan=pro/)

    // Client validation first: an empty form names the problems and sends nothing.
    await page.click('form button[type="submit"]')
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'register-company')

    await page.fill('#register-company', company.name)
    await page.fill('#register-email', company.email)
    await page.fill('#register-password', company.password)
    await page.click('form button[type="submit"]')

    // Registration opens the session and starts the chosen trial; the panel shows it.
    await page.waitForSelector('h1:has-text("اشتراكاتي")', { timeout: 20_000 })
    await page.waitForSelector('h2:has-text("STARK")')
    const panel = await page.innerText('main')
    assert.ok(panel.includes('تجربة'), 'subscription is shown as a trial')
    assert.ok(panel.includes('الاحترافية'), 'the chosen plan (pro) is the one subscribed, shown by its Arabic name')

    // Seat usage against the plan limit (pro: 10 users, 1 used).
    await go(page, '#/members')
    await page.waitForSelector('h1:has-text("الأعضاء")')
    // The page header carries it as the one key figure: «1 من 10».
    await page.waitForSelector('.page-header .figure')
    assert.match((await page.innerText('.page-header .figure')).replace(/\s+/g, ' '), /1 من 10/)
    assert.ok((await page.innerText('main')).includes(company.email))

    // A company user asking for a staff page gets the company panel, never the admin one.
    await go(page, '#/tenants')
    await page.waitForTimeout(800)
    assert.equal(await page.locator('h1:has-text("الشركات")').count(), 0)

    // The trial cannot be started twice for the same system.
    await go(page, '#/start')
    await page.waitForSelector('h1:has-text("ابدأ تجربة مجانية")')
    await page.waitForTimeout(800)
    assert.equal(await page.locator('main button:has-text("ابدأ تجربة")').count(), 0)

    await finish(visitor)
  })

  it('customer: wrong password is refused with one message, the right one signs in, sign out ends the session', async () => {
    const visitor = await newVisitor(browser)
    const { page } = visitor
    await signIn(page, company.email, 'not-the-password-1A!')
    await page.waitForSelector('[role="alert"]')
    const wrong = await page.innerText('[role="alert"]')
    await signIn(page, 'nobody@nile-e2e.example', 'not-the-password-1A!')
    await page.waitForSelector('[role="alert"]')
    assert.equal(await page.innerText('[role="alert"]'), wrong, 'unknown email and wrong password read the same')

    await signIn(page, company.email, company.password)
    await page.waitForSelector('h1:has-text("اشتراكاتي")')

    // A reload keeps the session (refresh cookie), without the access token in storage.
    await page.reload({ waitUntil: 'load' })
    await page.waitForSelector('h1:has-text("اشتراكاتي")')
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))
    assert.ok(!/eyJ[A-Za-z0-9_-]{10,}\./.test(stored), 'no token in web storage')

    await page.click('button[title="خروج"]')
    await page.waitForSelector('#login-email, h1#home-title')
    // A panel address without a session asks to sign in, in place, and then opens that same screen.
    await go(page, '#/members')
    await page.waitForSelector('#login-email')
    assert.equal(await page.locator('h1:has-text("الأعضاء")').count(), 0, 'signed-out visitor does not see the panel')
    await page.fill('#login-email', company.email)
    await page.fill('#login-password', company.password)
    await page.click('form button[type="submit"]')
    await page.waitForSelector('h1:has-text("الأعضاء")')
    await finish(visitor)
  })

  it('customer: two tabs share one session: they renew it together, and sign-out or another account in one reaches the other', async () => {
    const visitor = await newVisitor(browser)
    const { page } = visitor
    await signIn(page, company.email, company.password)
    await page.waitForSelector('h1:has-text("اشتراكاتي")')
    const other = await visitor.context.newPage()
    await other.goto(`${origin}/app`, { waitUntil: 'load' })
    await other.waitForSelector('h1:has-text("اشتراكاتي")')

    // Both renew at the same moment. Without the lock the server sees a reused token and ends the session.
    for (let round = 0; round < 3; round += 1) {
      await Promise.all([page.reload({ waitUntil: 'load' }), other.reload({ waitUntil: 'load' })])
      await Promise.all([page, other].map((tab) => tab.waitForSelector('h1:has-text("اشتراكاتي")')))
    }

    await other.click('button[title="خروج"]')
    await page.waitForSelector('#login-email, h1#home-title')
    assert.equal(await page.locator('h1:has-text("اشتراكاتي")').count(), 0, 'the first tab left the panel by itself')

    // The first tab waits on the sign-in screen while another account signs in from the second: it follows.
    await go(page, '#/login')
    await page.waitForSelector('#login-email')
    await signIn(other, bareCompany.owner, bareCompany.password)
    await page.waitForSelector('h1:has-text("اشتراكاتي")')
    await page.click('a[href="#/profile"]')
    await page.waitForSelector(`main :text("${bareCompany.name}")`)
    await finish(visitor)
  })

  it('customer: email verification link and password reset link work once', async () => {
    const visitor = await newVisitor(browser)
    const { page } = visitor

    // Ask for a verification link from the security panel.
    await signIn(page, company.email, company.password)
    await page.waitForSelector('h1:has-text("اشتراكاتي")')
    await page.click('button[title="حسابي"]')
    await page.waitForSelector('#security-title')
    const sentBefore = await countMail(company.email, 'email_verify')
    await page.locator('.modal button', { hasText: 'أكّد بريدي' }).click()
    const verifyHash = await lastLinkHash(company.email, 'email_verify', sentBefore)
    assert.match(verifyHash, /^#\/verify-email\?token=/)
    // The link opens its own page even while signed in, and confirms on a button press.
    await go(page, verifyHash)
    await page.locator('button.btn-primary', { hasText: 'أكّد' }).click()
    await page.waitForSelector('.notice-good, .error-note')
    assert.equal(await page.locator('.notice-good').count(), 1, await page.innerText('body'))
    // The same link a second time is refused.
    await go(page, '#/')
    await go(page, verifyHash)
    await page.locator('button.btn-primary', { hasText: 'أكّد' }).click()
    await page.waitForSelector('.error-note')
    await visitor.context.close()

    // Forgot password, as a signed-out visitor.
    const second = await newVisitor(browser)
    await go(second.page, '#/forgot-password')
    await second.page.fill('main input[type="email"]', company.email)
    const resetsBefore = await countMail(company.email, 'password_reset')
    await second.page.click('main form button[type="submit"]')
    await second.page.waitForSelector('main [role="status"], main .notice')
    const known = await second.page.innerText('main')
    const resetHash = await lastLinkHash(company.email, 'password_reset', resetsBefore)
    assert.match(resetHash, /^#\/reset-password\?token=/)

    // An address with no account gets the same screen (no account enumeration).
    await go(second.page, '/')
    await go(second.page, '#/forgot-password')
    await second.page.fill('main input[type="email"]', 'nobody@nile-e2e.example')
    await second.page.click('main form button[type="submit"]')
    await second.page.waitForSelector('main [role="status"], main .notice')
    assert.equal((await second.page.innerText('main')).replace('nobody@nile-e2e.example', company.email), known)

    await go(second.page, resetHash)
    const fields = second.page.locator('main input[type="password"]')
    assert.equal(await fields.count(), 2)
    await fields.nth(0).fill(changedPassword)
    await fields.nth(1).fill(changedPassword)
    await second.page.click('main form button[type="submit"]')
    await second.page.waitForSelector('main a.btn-primary[href="#/login"]')

    // Old password out, new password in. No automatic sign-in happened.
    await signIn(second.page, company.email, company.password)
    await second.page.waitForSelector('[role="alert"]')
    await signIn(second.page, company.email, changedPassword)
    await second.page.waitForSelector('h1:has-text("اشتراكاتي")')
    company.password = changedPassword

    // The used reset link is dead.
    const third = await newVisitor(browser)
    await go(third.page, resetHash)
    const again = third.page.locator('main input[type="password"]')
    await again.nth(0).fill(newPassword())
    await again.nth(1).fill(await again.nth(0).inputValue())
    await third.page.click('main form button[type="submit"]')
    await third.page.waitForSelector('main [role="alert"]')
    await third.context.close()
    await finish(second)
  })

  it('staff: overview, catalog, find the company, suspend needs the staff password, and the company is locked out', async () => {
    const visitor = await newVisitor(browser)
    const { page } = visitor
    await signIn(page, staff.email, staff.password)
    await page.waitForSelector('button[title="خروج"]', { timeout: 20_000 })
    await go(page, '#/overview')
    await page.waitForSelector('h1:has-text("نظرة عامة")')

    await go(page, '#/plans')
    await page.waitForSelector('h1:has-text("الباقات")')
    await page.selectOption('#plans-product', { label: 'STARK' })
    await page.waitForSelector('main :text("basic")')
    assert.ok((await page.innerText('main')).includes('pro'))

    await go(page, '#/subscriptions')
    await page.waitForSelector(`main :text("${company.name}")`)

    await go(page, '#/tenants')
    await page.waitForSelector('h1:has-text("الشركات")')
    // Search by name: a name that matches nothing empties the list, the real one brings it back.
    await page.fill('main input[type="search"]', 'شركة مش موجودة')
    await page.waitForFunction((name) => !document.querySelector('main')?.textContent?.includes(name), company.name)
    await page.fill('main input[type="search"]', 'النيل')
    await page.waitForSelector(`main :text("${company.name}")`)

    // Suspending is done from the company file, not from the list row.
    assert.equal(await page.locator('main table button', { hasText: 'تعليق' }).count(), 0)
    await page.locator('main table a.row-link', { hasText: company.name }).first().click()
    await page.waitForSelector(`h1:has-text("${company.name}")`)
    await page.locator('main button', { hasText: 'تعليق الشركة' }).first().click()
    await page.fill('.modal input[type="text"]', 'اختبار رحلة الإدارة')
    await page.fill('#suspend-password', 'not-the-staff-password-1A!')
    await page.click('.modal button[type="submit"]')
    await page.waitForSelector('.modal :text("كلمة السر غير صحيحة")')
    await page.fill('#suspend-password', staff.password)
    await page.click('.modal button[type="submit"]')
    await page.waitForSelector('.modal', { state: 'detached' })
    await page.waitForSelector('main .page-header :text("معلّقة")')
    await go(page, '#/tenants')
    await page.waitForSelector('main table :text("معلّقة")')

    // The audit log names both the refused attempt and the suspension.
    await go(page, '#/audit')
    await page.waitForSelector('h1:has-text("سجل التدقيق")')
    await page.waitForSelector('main table tbody tr')
    const rows = await page.locator('main table tbody tr').count()
    assert.ok(rows >= 2)
    assert.ok(!(await page.innerText('main')).includes(staff.password), 'no password in the audit log')

    // The suspended company cannot sign in any more.
    const customer = await newVisitor(browser)
    await signIn(customer.page, company.email, company.password)
    await customer.page.waitForSelector('[role="alert"]')
    assert.equal(await customer.page.locator('h1:has-text("اشتراكاتي")').count(), 0)
    await customer.context.close()

    // Reactivate, and the company is back.
    await go(page, '#/tenants')
    await page.waitForSelector(`main :text("${company.name}")`)
    await page.locator('main button', { hasText: 'إعادة تفعيل' }).first().click()
    await page.click('.modal button[type="submit"]')
    await page.waitForSelector('.modal', { state: 'detached' })
    // This user prefers the light theme: the sign-in screen stays dark, and the dashboard after it is light.
    const back = await newVisitor(browser)
    await back.page.addInitScript(() => localStorage.setItem('axor-theme', 'light'))
    await signIn(back.page, company.email, company.password)
    await back.page.waitForSelector('h1:has-text("اشتراكاتي")')
    assert.equal(await back.page.getAttribute('html', 'data-theme'), 'light', 'the stored light choice applies inside the dashboard')
    assert.equal(await back.page.locator('.theme-toggle').count() > 0, true, 'the dashboard keeps its theme switch')
    await back.context.close()
    await finish(visitor)
  })

  it('accessibility: no serious or critical axe violations on the main screens, light and dark', async () => {
    const failures = []
    for (const theme of ['light', 'dark']) {
      const scan = async (visitor, label, hash, ready) => {
        await go(visitor.page, hash)
        await visitor.page.waitForSelector(ready)
        await visitor.page.waitForTimeout(900) // entrance animations finished, colours settled
        for (const line of await seriousA11yViolations(visitor.page)) failures.push(`${theme} ${label}: ${line}`)
      }
      const open = async () => {
        const visitor = await newVisitor(browser)
        await visitor.page.addInitScript((value) => localStorage.setItem('axor-theme', value), theme)
        await visitor.page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme })
        return visitor
      }

      const anon = await open()
      await scan(anon, 'home', '/', 'h1#home-title')
      await scan(anon, 'plans', '/plans?view=cards', '.web-plan')
      await scan(anon, 'compare', '/plans', '.web-compare table')
      await scan(anon, 'systems', '/systems', 'main h1')
      await scan(anon, 'system page', '/systems/stark', '#system-plans')
      await scan(anon, 'login', '#/login', '#login-email')
      await scan(anon, 'register', '#/register', '#register-email')
      await scan(anon, 'forgot password', '#/forgot-password', 'main input[type="email"]')
      await scan(anon, 'not found', '/no-such-page', 'main h1')
      await scan(anon, 'not found in the app', '#/no-such-page', 'main h1')
      await anon.context.close()

      const customer = await open()
      await signIn(customer.page, company.email, company.password)
      await customer.page.waitForSelector('h1:has-text("اشتراكاتي")').catch(async (error) => {
        throw new Error(`${error.message}\n${(await customer.page.innerText('body')).slice(0, 600)}`)
      })
      await scan(customer, 'my subscriptions', '#/', 'h1:has-text("اشتراكاتي")')
      await scan(customer, 'members', '#/members', 'main table')
      await scan(customer, 'company profile', '#/profile', 'main input[name="phone"]')
      await customer.page.click('button[title="حسابي"]')
      await customer.page.waitForSelector('#security-title')
      await customer.page.waitForTimeout(600)
      for (const line of await seriousA11yViolations(customer.page)) failures.push(`${theme} account dialog: ${line}`)
      await customer.context.close()

      const admin = await open()
      await signIn(admin.page, staff.email, staff.password)
      await admin.page.waitForSelector('main h1')
      await scan(admin, 'admin overview', '#/overview', 'main h1')
      await scan(admin, 'admin plans', '#/plans', 'h1:has-text("الباقات")')
      await scan(admin, 'admin companies', '#/tenants', 'main table')
      await scan(admin, 'admin audit', '#/audit', 'main table')
      await scan(admin, 'admin site', '#/site', 'main h1')
      await admin.context.close()
    }
    assert.deepEqual(failures, [])
  })

  // ---- Company profile and renewal countdown (round 5). The seeded company «دلتا للتوريدات» has no
  // contact details, no subscription and members without a name (e2e/server.mts). ----
  const BAD_TEXT = /\bnull\b|\bundefined\b|\bNaN\b|Invalid Date/

  it('company with every optional field empty: home, profile and members render without null, undefined or NaN', async () => {
    const visitor = await newVisitor(browser)
    const { page } = visitor
    await signIn(page, bareCompany.owner, bareCompany.password)
    await page.waitForSelector('h1:has-text("اشتراكاتي")')
    await page.waitForSelector('main .empty')
    assert.doesNotMatch(await page.innerText('body'), BAD_TEXT)

    await go(page, '#/profile')
    await page.waitForSelector('h1:has-text("ملف الشركة")')
    await page.waitForSelector('main input[name="email"]')
    const profile = await page.innerText('main')
    assert.ok(profile.includes(bareCompany.name), 'the company name is shown')
    assert.doesNotMatch(profile, BAD_TEXT)
    for (const name of ['email', 'phone', 'city', 'address', 'commercialRegistrationNo']) {
      assert.equal(await page.inputValue(`main [name="${name}"]`), '', `${name} starts empty, not "null"`)
    }
    // Nothing changed yet: saving is not offered.
    assert.equal(await page.isDisabled('main form button[type="submit"]'), true)

    await go(page, '#/members')
    await page.waitForSelector('main table tbody tr')
    const members = await page.innerText('main')
    assert.ok(members.includes(bareCompany.owner) && members.includes(bareCompany.viewer))
    assert.doesNotMatch(members, BAD_TEXT)
    await finish(visitor)
  })

  it('company profile: a read-only member sees the details and has nothing to edit', async () => {
    const visitor = await newVisitor(browser)
    const { page } = visitor
    await signIn(page, bareCompany.viewer, bareCompany.password)
    await go(page, '#/profile')
    await page.waitForSelector('h1:has-text("ملف الشركة")')
    await page.waitForSelector('main dl.facts')
    const text = await page.innerText('main')
    assert.ok(text.includes(bareCompany.name))
    assert.ok(text.includes('غير محدد'), 'empty contact fields are named as not set')
    assert.doesNotMatch(text, BAD_TEXT)
    assert.equal(await page.locator('main form, main input, main textarea, main button[type="submit"]').count(), 0, 'no form for a read-only member')
    // The server refuses the write as well, whatever the screen shows.
    const status = await page.evaluate(async () => {
      const refreshed = await fetch('/api/v1/auth/refresh', { method: 'POST', credentials: 'same-origin', headers: { 'x-requested-with': 'axor-web' } })
      const token = (await refreshed.json())?.data?.accessToken
      const answer = await fetch('/api/v1/company/profile', {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, 'x-requested-with': 'axor-web' },
        body: JSON.stringify({ city: 'طنطا' }),
      })
      return answer.status
    })
    assert.equal(status, 403)
    await visitor.context.close()
  })

  it('company profile: the owner edits a contact field, it is saved, normalised by the server and still there after a reload', async () => {
    const visitor = await newVisitor(browser)
    const { page } = visitor
    await signIn(page, bareCompany.owner, bareCompany.password)
    await go(page, '#/profile')
    await page.waitForSelector('main input[name="phone"]')

    // A wrong value is caught before anything is sent.
    await page.fill('main input[name="phone"]', '12')
    await page.click('main form button[type="submit"]')
    await page.waitForSelector('main .field-error')
    assert.match(await page.innerText('main .field-error'), /^خطأ:/)

    await page.fill('main input[name="phone"]', '0100 123-4567')
    await page.fill('main input[name="city"]', 'المنصورة')
    await page.click('main form button[type="submit"]')
    // The status line is always in the page (its space is reserved), so wait for its text, not for the element.
    await page.waitForSelector('main .form-status:has-text("تم حفظ بيانات التواصل")')
    // The server strips spaces and dashes from the phone; the form shows what was stored.
    assert.equal(await page.inputValue('main input[name="phone"]'), '01001234567')

    await page.reload()
    await page.waitForSelector('main input[name="city"]')
    assert.equal(await page.inputValue('main input[name="city"]'), 'المنصورة')
    assert.equal(await page.inputValue('main input[name="phone"]'), '01001234567')
    assert.equal(await page.inputValue('main input[name="email"]'), '')
    await finish(visitor)
  })

  it('renewal countdown: a company that starts a 14-day trial sees 14 days left, the end date and who to contact', async () => {
    const visitor = await newVisitor(browser)
    const { page } = visitor
    await signIn(page, bareCompany.owner, bareCompany.password)
    await go(page, '#/start')
    await page.waitForSelector('h1:has-text("ابدأ تجربة مجانية")')
    await page.locator('main .offer', { hasText: 'الاحترافية' }).locator('button').click()
    await page.waitForSelector('.modal')
    await page.click('.modal .btn-primary')

    await page.waitForSelector('h1:has-text("اشتراكاتي")', { timeout: 20_000 })
    await page.waitForSelector('main .renewal[data-renewal-state="trial"]')
    // The number is the server's `daysRemaining`: a trial of 14 days started now has 14 calendar days left.
    assert.equal((await page.innerText('main .renewal .figure-value')).trim(), '14')
    const home = await page.innerText('main')
    assert.ok(home.includes('STARK') && home.includes('الاحترافية') && home.includes('تجربة'))
    assert.ok(home.includes('إدارة المنصة'), 'the renewal sentence says who to contact')
    assert.match(home, /20\d\d/, 'the end date is shown')
    assert.doesNotMatch(home, BAD_TEXT)
    // Seats against the plan limit in the header: two members, pro allows 10.
    assert.match((await page.innerText('.page-header .figure')).replace(/\s+/g, ' '), /2 من 10/)

    // The profile lists the same subscription with the same number.
    await go(page, '#/profile')
    await page.waitForSelector('main table tbody tr')
    assert.match((await page.innerText('.page-header .figure')).replace(/\s+/g, ' '), /14 يوم/)
    assert.ok((await page.innerText('main table')).includes('14'))
    await finish(visitor)
  })

  // ---------------------------------------------------------------------------------------------
  // Platform control dashboard (round 5). State when these start: two active companies, «النيل للشحن
  // السريع» (one member) and «دلتا للتوريدات» (two members), each on a 14-day STARK pro trial.
  // ---------------------------------------------------------------------------------------------
  const supportStaff = { email: 'support.one@axor-e2e.example', password: newPassword() }
  /** The staff bearer token the page itself uses, taken from one of its own API calls. */
  async function bearerOf(page, hash) {
    await go(page, hash)
    const seen = page.waitForRequest((request) => /\/api\/v1\/admin\//.test(request.url()) && request.headers().authorization !== undefined, { timeout: 20_000 })
    // A reload, so the page asks again even when it was already on this route.
    await page.reload()
    return (await seen).headers().authorization
  }
  const figure = async (page, selector) => (await page.innerText(`${selector} .figure-value`)).trim()
  /** Calendar date in the platform time zone (Africa/Cairo), `days` from today. Test-side arithmetic only. */
  function cairoDate(days) {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date())
    return new Date(Date.parse(`${today}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
  }

  it('dashboard: the overview numbers match the seeded data, and the quick search opens by keyboard and leads to the company profile', async () => {
    const visitor = await newVisitor(browser)
    const { page } = visitor
    await signIn(page, staff.email, staff.password)
    await go(page, '#/overview')
    await page.waitForSelector('main [data-kpis]')
    assert.equal(await figure(page, '[data-kpi="companies"]'), '2')
    assert.equal(await figure(page, '[data-kpi="new-companies"]'), '2')
    assert.equal(await figure(page, '[data-kpi="subscriptions"]'), '2')
    assert.equal(await figure(page, '[data-kpi="seats"]'), '3')
    assert.equal(await figure(page, '[data-kpi="overdue"]'), '0')
    assert.equal(await figure(page, '[data-kpi="within7"]'), '0')
    assert.ok((await page.innerText('main')).includes('مفيش اشتراك متأخر ولا ينتهي خلال 7 أيام.'))
    // Both trials end in 14 days: two squares on the 30-day strip.
    await page.waitForFunction(() => document.querySelectorAll('main .daystrip .daystrip-mark').length === 2)
    assert.doesNotMatch(await page.innerText('main'), BAD_TEXT)

    // Ctrl+K opens the box with the focus in the field; Escape closes it and gives the focus back.
    await page.focus('main a[href], main button')
    const focusedBefore = await page.evaluate(() => document.activeElement?.outerHTML)
    assert.ok(typeof focusedBefore === 'string' && focusedBefore.length > 0)
    await page.keyboard.press('Control+k')
    await page.waitForSelector('dialog.command[open]')
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'command-input')
    assert.equal(await page.getAttribute('#command-input', 'role'), 'combobox')
    assert.ok((await page.locator('#command-list [role="option"]').count()) >= 10, 'every page is offered')
    await page.keyboard.press('Escape')
    await page.waitForSelector('dialog.command[open]', { state: 'detached' })
    assert.equal(await page.evaluate(() => document.activeElement?.outerHTML), focusedBefore, 'focus returns to where it was')

    // A page by keyboard only.
    await page.keyboard.press('Control+k')
    await page.keyboard.type('الإعدادات')
    await page.waitForFunction(() => document.querySelectorAll('#command-list [role="option"]').length === 1)
    await page.keyboard.press('Enter')
    await waitForHash(page, '#/settings')
    await page.waitForSelector('h1:has-text("الإعدادات")')
    await page.waitForSelector('main [data-setting="timeZone"]')
    assert.ok((await page.innerText('main [data-setting="timeZone"]')).includes('Africa/Cairo'))
    assert.doesNotMatch(await page.innerText('main'), BAD_TEXT)

    // A company by keyboard only: the result opens its profile.
    await page.keyboard.press('Control+k')
    await page.keyboard.type('دلتا')
    await page.waitForSelector(`#command-list [role="option"]:has-text("${bareCompany.name}")`)
    const active = await page.getAttribute('#command-input', 'aria-activedescendant')
    assert.ok((await page.innerText(`#${active}`)).includes(bareCompany.name), 'the company is the active option')
    await page.keyboard.press('Enter')
    await waitForHash(page, '#/company')
    await page.waitForSelector(`h1:has-text("${bareCompany.name}")`)
    assert.deepEqual(await seriousA11yViolations(page), [])
    await finish(visitor)
  })

  it('dashboard: search a company, open its profile, edit a contact field that persists, renew and see the days change and the audit row', async () => {
    const visitor = await newVisitor(browser)
    const { page } = visitor
    await signIn(page, staff.email, staff.password)
    await go(page, '#/tenants')
    await page.waitForSelector('h1:has-text("الشركات")')
    await page.fill('#tenant-search', 'دلتا')
    await page.waitForFunction((name) => !document.querySelector('main table')?.textContent?.includes(name), company.name)
    await page.click(`main table a:has-text("${bareCompany.name}")`)
    await waitForHash(page, '#/company')
    await page.waitForSelector(`h1:has-text("${bareCompany.name}")`)
    await page.waitForSelector('main [data-subscription]')
    // The key figure is the server's days to the nearest renewal: the 14-day trial.
    assert.equal(await figure(page, '.page-header'), '14')
    assert.doesNotMatch(await page.innerText('main'), BAD_TEXT)

    // Contact: a bad value is refused in Arabic, a good one is saved and survives a reload.
    await page.click('main button:has-text("تعديل بيانات التواصل")')
    await page.fill('#contact-email', 'not-an-email')
    await page.click('main button:has-text("حفظ بيانات التواصل")')
    await page.waitForSelector('main .field-error')
    await page.fill('#contact-email', 'accounts@delta-e2e.example')
    await page.fill('#contact-address', 'شارع الجيش، طنطا')
    await page.click('main button:has-text("حفظ بيانات التواصل")')
    await page.waitForSelector('main [data-field="address"]:has-text("شارع الجيش، طنطا")')
    await page.reload()
    await page.waitForSelector('main [data-field="address"]:has-text("شارع الجيش، طنطا")')
    assert.equal((await page.innerText('main [data-field="email"]')).trim(), 'accounts@delta-e2e.example')
    // What the company owner saved earlier is still there.
    assert.equal((await page.innerText('main [data-field="city"]')).trim(), 'المنصورة')

    // Renew by 30 days: added to the running trial's end, so 14 becomes 44, and the trial becomes paid.
    await page.click('main [data-subscription] button:has-text("تجديد")')
    await page.waitForSelector('.modal #renew-days')
    await page.fill('#renew-days', '0')
    await page.click('.modal button[type="submit"]')
    await page.waitForSelector('.modal [role="alert"]')
    await page.fill('#renew-days', '30')
    await page.click('.modal button[type="submit"]')
    await page.waitForSelector('.modal', { state: 'detached' })
    await page.waitForFunction(() => document.querySelector('.page-header .figure-value')?.textContent?.trim() === '44')
    assert.ok((await page.innerText('main [data-subscription]')).includes('مدفوع'))
    // The subscription timeline and the audit trail both name the renewal.
    await page.waitForSelector('main [data-audit] [data-action="subscription.renewed"]')
    await page.waitForSelector('main [data-audit] [data-action="tenant.profile_updated"]')
    assert.ok((await page.locator('main [data-timeline] li').count()) >= 2)
    assert.doesNotMatch(await page.innerText('main'), BAD_TEXT)
    assert.deepEqual(await seriousA11yViolations(page), [])
    await finish(visitor)
  })

  it('dashboard: renewals list, calendar and forecast show the company due in 14 days with the right number, band and day', async () => {
    const visitor = await newVisitor(browser)
    const { page } = visitor
    await signIn(page, staff.email, staff.password)
    await go(page, '#/renewals')
    await page.waitForSelector('h1:has-text("التجديدات")')
    const row = page.locator('main table tbody tr', { hasText: company.name })
    await row.waitFor()
    assert.equal(await row.getAttribute('data-days'), '14')
    assert.equal(await row.getAttribute('data-band'), 'within_14')
    const text = await row.innerText()
    assert.ok(text.includes('باقي 14 يوم') && text.includes('تجربة') && text.includes('STARK'))
    assert.match(text, /999/)
    // The renewed company is now 44 days away: not in the 30-day list, present under «الكل» with its band.
    assert.equal(await page.locator('main table tbody tr', { hasText: bareCompany.name }).count(), 0)
    await page.click('main [aria-labelledby="renewals-window-label"] button:has-text("الكل")')
    const later = page.locator('main table tbody tr', { hasText: bareCompany.name })
    await later.waitFor()
    assert.equal(await later.getAttribute('data-days'), '44')
    assert.equal(await later.getAttribute('data-band'), 'later')
    // Seven days: nothing is due, and the page says so in one sentence.
    await page.click('main [aria-labelledby="renewals-window-label"] button:has-text("7 أيام")')
    await page.waitForSelector('main .empty')
    assert.ok((await page.innerText('main .empty')).includes('مفيش نتايج بالفلاتر دي'))

    // Calendar: one subscription on the day 14 days from today (platform time zone).
    const due = cairoDate(14)
    await go(page, `#/calendar?month=${due.slice(0, 7)}`)
    await page.waitForSelector(`main [data-date="${due}"]`)
    assert.equal((await page.innerText(`main [data-date="${due}"] .cal-count .numeral`)).trim(), '1')
    await page.click(`main [data-date="${due}"] button`)
    await page.waitForSelector(`main [data-selected-day="${due}"]`)
    assert.ok((await page.innerText(`main [data-selected-day="${due}"]`)).includes(company.name))
    const today = cairoDate(0)
    if (today.slice(0, 7) === due.slice(0, 7)) assert.equal(await page.getAttribute(`main [data-date="${today}"]`, 'data-today'), 'true')
    // Week starts on Saturday.
    assert.equal((await page.innerText('main table.cal thead th >> nth=0')).trim(), 'السبت')

    // Forecast: one trial ends in the next 30 days (week 3 = days 14 to 20), priced at the plan's 999 EGP.
    await go(page, '#/forecast')
    await page.waitForSelector('main [data-forecast-totals]')
    assert.equal(await figure(page, '[data-forecast-totals] [data-kind="trial"]'), '1')
    assert.equal(await figure(page, '[data-forecast-totals] [data-kind="paid"]'), '0')
    assert.match(await page.innerText('[data-forecast-totals] [data-kind="trial"]'), /999/)
    assert.match((await page.innerText('main [data-forecast-weeks] tr[data-week="3"]')).replace(/\s+/g, ' '), /999/)
    assert.doesNotMatch(await page.innerText('main'), BAD_TEXT)
    await finish(visitor)
  })

  it('dashboard: on a tablet and a small laptop no table hides its last column, where the row buttons are', async () => {
    for (const [user, hashes] of [
      [staff, ['#/subscriptions', '#/tenants', '#/renewals', '#/audit', '#/staff', '#/tickets']],
      [company, ['#/activity', '#/members']],
    ]) {
      const visitor = await newVisitor(browser)
      const { page } = visitor
      await signIn(page, user.email, user.password)
      for (const hash of hashes) {
        await go(page, hash)
        await page.waitForSelector('main .table-wrap, main .empty')
        for (const width of [768, 1024]) {
          await page.setViewportSize({ width, height: 900 })
          const hidden = await page.evaluate(() => [...document.querySelectorAll('.table-wrap')].map((wrap) => wrap.scrollWidth - wrap.clientWidth))
          assert.deepEqual(hidden.filter((pixels) => pixels > 1), [], `${hash} at ${width}`)
        }
      }
      await finish(visitor)
    }
  })

  it('dashboard: the owner creates a staff user, changes the role and exports CSV; a support user is read-only and the API refuses when forced; disabling signs the user out', async () => {
    const visitor = await newVisitor(browser)
    const { page } = visitor
    await signIn(page, staff.email, staff.password)
    await go(page, '#/staff')
    await page.waitForSelector('h1:has-text("مستخدمو المنصة")')
    await page.waitForSelector('main [data-permission-matrix] tbody tr')
    assert.equal(await page.getAttribute('main [data-permission="platform:users:manage"] [data-role="admin"]', 'data-allowed'), 'false')
    assert.equal(await page.getAttribute('main [data-permission="platform:users:manage"] [data-role="owner"]', 'data-allowed'), 'true')
    assert.equal(await page.getAttribute('main [data-permission="platform:tenants:read"] [data-role="support"]', 'data-allowed'), 'true')

    // Create: the step-up password is checked first.
    await page.click('main button:has-text("مستخدم جديد")')
    await page.fill('#staff-email', supportStaff.email)
    await page.fill('#staff-name', 'موظف دعم')
    await page.selectOption('#staff-role', 'admin')
    await page.fill('#staff-password', supportStaff.password)
    await page.fill('#staff-current-password', 'not-the-staff-password-1A!')
    await page.click('.modal button[type="submit"]')
    await page.waitForSelector('.modal :text("كلمة السر غير صحيحة")')
    await page.fill('#staff-current-password', staff.password)
    await page.click('.modal button[type="submit"]')
    await page.waitForSelector('.modal', { state: 'detached' })
    const staffRow = page.locator('main table tbody tr', { hasText: supportStaff.email })
    await staffRow.waitFor()
    assert.ok((await staffRow.innerText()).includes('مدير'))

    // Change the role to support.
    await staffRow.locator('button:has-text("تغيير الدور")').click()
    await page.selectOption('#staff-role', 'support')
    await page.fill('#staff-current-password', staff.password)
    await page.click('.modal button[type="submit"]')
    await page.waitForSelector('.modal', { state: 'detached' })
    await page.waitForFunction((email) => [...document.querySelectorAll('main table tbody tr')].some((tr) => tr.textContent?.includes(email) && tr.textContent?.includes('دعم')), supportStaff.email)
    // The owner's own row offers no action (the server refuses it too).
    assert.equal(await page.locator('main table tbody tr', { hasText: staff.email }).locator('button').count(), 0)

    // CSV export: a real download, UTF-8 with BOM, one row per company.
    await go(page, '#/tenants')
    await page.waitForSelector('main table tbody tr')
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('main button:has-text("تصدير CSV")')])
    assert.equal(download.suggestedFilename(), 'companies.csv')
    const csv = readFileSync(await download.path(), 'utf8')
    assert.equal(csv.charCodeAt(0), 0xfeff, 'byte order mark, so Excel reads the Arabic')
    const lines = csv.slice(1).trim().split(/\r?\n/)
    assert.equal(lines.length, 3, 'header and two companies')
    assert.ok(csv.includes(company.name) && csv.includes(bareCompany.name))
    // The header row is Arabic (COMPANIES_CSV_HEADER in dashboard-admin.routes.ts).
    assert.match(lines[0], /^معرّف الشركة,اسم الشركة,حالة الشركة,/)
    await page.waitForSelector('main .export-note')

    // The support user: a reduced menu, nothing to change, and a clear refusal page when forcing a route.
    const support = await newVisitor(browser)
    await signIn(support.page, supportStaff.email, supportStaff.password)
    // First sign-in: the password was chosen by the owner, so nothing opens until the user replaces it (ADR-0048).
    await support.page.waitForSelector('h1:has-text("اختار كلمة سر خاصة بيك")')
    assert.equal(await support.page.locator('#app-sidebar').count(), 0)
    const initialPassword = supportStaff.password
    supportStaff.password = newPassword()
    await support.page.fill('#first-current', initialPassword)
    await support.page.fill('#first-new', initialPassword)
    await support.page.fill('#first-confirm', initialPassword)
    await support.page.click('main button[type="submit"]')
    await support.page.waitForSelector('main .field-error')
    await support.page.fill('#first-new', supportStaff.password)
    await support.page.fill('#first-confirm', supportStaff.password)
    await support.page.click('main button[type="submit"]')
    await support.page.waitForSelector('#app-sidebar')
    const token = await bearerOf(support.page, '#/overview')
    await support.page.waitForSelector('main [data-kpis]')
    const nav = await support.page.innerText('#app-sidebar nav')
    for (const label of ['نظرة عامة', 'الشركات', 'التجديدات', 'مستخدمو المنصة']) assert.ok(nav.includes(label), label)
    for (const label of ['الإعدادات', 'سجل التدقيق', 'الباقات', 'محتوى الموقع']) assert.ok(!nav.includes(label), `${label} is hidden from support`)
    await go(support.page, '#/tenants')
    await support.page.waitForSelector('main table tbody tr')
    assert.equal(await support.page.locator('main button:has-text("تعليق"), main button:has-text("تصدير CSV")').count(), 0)
    await support.page.click(`main table a:has-text("${bareCompany.name}")`)
    await support.page.waitForSelector('main [data-subscription]')
    assert.equal(await support.page.locator('main button:has-text("تجديد"), main button:has-text("تعديل بيانات التواصل"), main button:has-text("تعليق الشركة"), main #staff-note').count(), 0)
    assert.equal(await support.page.locator('main [data-audit]').count(), 0, 'the audit trail is not for support')
    const companyId = new URL(support.page.url().replace('#/', '')).searchParams.get('id')
    await go(support.page, '#/renewals')
    await support.page.waitForSelector('main table tbody tr')
    assert.equal(await support.page.locator('main table button').count(), 0)
    await go(support.page, '#/settings')
    await support.page.waitForSelector('main :text("مش ضمن صلاحيات")')
    await go(support.page, '#/staff')
    await support.page.waitForSelector('main [data-permission-matrix] tbody tr')
    assert.equal(await support.page.locator('main button:has-text("مستخدم جديد")').count(), 0)
    // Forcing the API with the support user's own token: every write and every owner/admin read is refused.
    const force = (method, route, body) =>
      fetch(`${serverOrigin}/api/v1${route}`, { method, headers: { authorization: token, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) })
    assert.equal((await force('GET', '/admin/dashboard')).status, 200)
    assert.equal((await force('PATCH', `/admin/tenants/${companyId}`, { city: 'x' })).status, 403)
    assert.equal((await force('GET', '/admin/settings')).status, 403)
    assert.equal((await force('GET', '/admin/exports/companies.csv')).status, 403)
    assert.equal((await force('GET', '/admin/platform-users')).status, 403)
    assert.equal((await force('GET', `/admin/audit-logs?tenantId=${companyId}`)).status, 403)
    assert.equal((await force('POST', '/admin/platform-users', { email: 'x@axor-e2e.example', role: 'owner', password: newPassword(), currentPassword: supportStaff.password })).status, 403)
    assert.deepEqual(await support.cspViolations(), [])

    // Disable (owner + step-up): the row says so and the support user's session is over.
    await go(page, '#/staff')
    const row = page.locator('main table tbody tr', { hasText: supportStaff.email })
    await row.locator('button:has-text("تعطيل")').click()
    await page.fill('#staff-current-password', staff.password)
    await page.click('.modal button[type="submit"]')
    await page.waitForSelector('.modal', { state: 'detached' })
    await page.waitForFunction((email) => [...document.querySelectorAll('main table tbody tr')].some((tr) => tr.textContent?.includes(email) && tr.textContent?.includes('معطّل')), supportStaff.email)
    assert.equal((await force('GET', '/admin/dashboard')).status, 401, 'the disabled user is signed out at once')
    await support.context.close()
    const again = await newVisitor(browser)
    await signIn(again.page, supportStaff.email, supportStaff.password)
    await again.page.waitForSelector('[role="alert"]')
    assert.equal(await again.page.locator('button[title="خروج"]').count(), 0)
    await again.context.close()

    // The staff changes are in the audit log.
    await go(page, '#/audit')
    await page.waitForSelector('main table tbody tr')
    assert.deepEqual(await seriousA11yViolations(page), [])
    await finish(visitor)
  })

  it('dashboard: a company user cannot open any admin route, in the app or through the API', async () => {
    const visitor = await newVisitor(browser)
    const { page } = visitor
    await signIn(page, company.email, company.password)
    await page.waitForSelector('h1:has-text("اشتراكاتي")')
    const seen = page.waitForRequest((request) => /\/api\/v1\//.test(request.url()) && request.headers().authorization !== undefined)
    await page.reload()
    const token = (await seen).headers().authorization
    for (const hash of ['#/overview', '#/tenants', '#/company?id=0192aaaa-0000-7000-8000-000000000001', '#/renewals', '#/calendar', '#/forecast', '#/staff', '#/settings']) {
      await go(page, hash)
      await page.waitForSelector('main h1')
      assert.ok((await page.innerText('main')).includes('الصفحة مش موجودة'), `${hash} is not a company page`)
      assert.equal(await page.locator('#command-input, [data-kpis], [data-permission-matrix]').count(), 0)
    }
    // Ctrl+K does nothing on the company side.
    await page.keyboard.press('Control+k')
    assert.equal(await page.locator('dialog.command').count(), 0)
    for (const route of ['/admin/dashboard', '/admin/renewals', '/admin/renewals/calendar', '/admin/renewals/forecast', '/admin/search?q=nile', '/admin/permissions', '/admin/settings', '/admin/platform-users', '/admin/exports/companies.csv', '/admin/tenants']) {
      const answer = await fetch(`${serverOrigin}/api/v1${route}`, { headers: { authorization: token } })
      assert.equal(answer.status, 403, route)
    }
    await finish(visitor)
  })

  it('search engines: every public page is real HTML with its own head, readable with JavaScript switched off', async () => {
    // What a crawler that runs no script receives (ADR-0055): the page text is in the HTML itself.
    const pages = [
      { path: '/', title: /^AXOR: /, text: ['STARK', '499'] },
      { path: '/systems', title: /^أنظمة إدارة الشركات \| AXOR$/, text: ['STARK', 'CAPRINA'] },
      { path: '/systems/stark', title: /^STARK: .+ \| AXOR$/, text: ['STARK', '499', 'الاحترافية'] },
      { path: '/systems/caprina', title: /^CAPRINA: قريباً \| AXOR$/, text: ['CAPRINA'] },
      { path: '/plans', title: /^الباقات والأسعار \| AXOR$/, text: ['الأساسية', 'الاحترافية', '499', '999'] },
      { path: '/trial', title: /^التجربة المجانية \| AXOR$/, text: [] },
      { path: '/faq', title: /^الأسئلة الشائعة \| AXOR$/, text: [] },
      { path: '/contact', title: /^تواصل معنا \| AXOR$/, text: [] },
      { path: '/terms', title: /^الشروط والأحكام \| AXOR$/, text: [] },
      { path: '/privacy', title: /^سياسة الخصوصية \| AXOR$/, text: [] },
    ]
    const visitor = await newVisitor(browser, { javaScript: false })
    const { page } = visitor
    const titles = new Set()
    const descriptions = new Set()
    for (const expected of pages) {
      const response = await page.goto(`${origin}${expected.path}`, { waitUntil: 'load' })
      assert.equal(response?.status(), 200, expected.path)
      const title = await page.title()
      assert.match(title, expected.title, expected.path)
      titles.add(title)
      assert.equal(await page.locator('h1').count(), 1, `${expected.path}: exactly one h1`)
      assert.ok((await page.locator('h1').innerText()).trim().length > 0, `${expected.path}: the h1 has text`)
      assert.equal(await page.locator('main').count(), 1, `${expected.path}: one main landmark`)
      assert.equal(await page.locator('.loading').count(), 0, `${expected.path}: no loading placeholder in the HTML`)
      const body = await page.innerText('body')
      for (const text of expected.text) assert.ok(body.includes(text), `${expected.path}: the HTML contains "${text}"`)
      assert.ok(!/\b(null|undefined|NaN)\b/.test(body), `${expected.path}: no null, undefined or NaN`)
      assert.equal(await page.getAttribute('html', 'lang'), 'ar')
      assert.equal(await page.getAttribute('html', 'dir'), 'rtl')
      const description = await page.getAttribute('meta[name="description"]', 'content')
      assert.ok(description !== null && description.length >= 25 && description.length <= 160, `${expected.path}: description length`)
      descriptions.add(description)
      for (const selector of ['meta[name="robots"]', 'meta[property="og:title"]', 'meta[property="og:description"]', 'meta[property="og:type"]', 'meta[name="twitter:card"]']) {
        assert.equal(await page.locator(selector).count(), 1, `${expected.path}: one ${selector}`)
      }
      // This build has no site origin and indexing is off (the default): nothing may be indexed by accident.
      assert.equal(await page.getAttribute('meta[name="robots"]', 'content'), 'noindex', expected.path)
      assert.equal(await page.locator('link[rel="canonical"]').count(), 0, `${expected.path}: no canonical without a site origin`)
      // Links a crawler can follow: real paths, no hash routes.
      const hrefs = await page.locator('a[href]').evaluateAll((links) => links.map((link) => link.getAttribute('href')))
      for (const path of ['/', '/systems', '/plans', '/faq', '/contact', '/terms', '/privacy', '/trial']) assert.ok(hrefs.includes(path), `${expected.path} links to ${path}`)
      assert.deepEqual(hrefs.filter((href) => href.startsWith('#/')), [], `${expected.path}: no hash-route links`)
    }
    assert.equal(titles.size, pages.length, 'every page has its own title')
    assert.equal(descriptions.size, pages.length, 'every page has its own description')
    await page.goto(`${origin}/systems`, { waitUntil: 'load' })
    await page.click('main a[href="/systems/stark"]')
    await waitForPath(page, '/systems/stark')
    assert.equal((await page.locator('h1').innerText()).trim(), 'STARK')
    await visitor.context.close()

    // The application shell is never indexable and carries no page content.
    const app = await (await fetch(`${serverOrigin}/app`)).text()
    assert.match(app, /<meta name="robots" content="noindex" \/>/)
    assert.ok(!app.includes('rel="canonical"') && !app.includes('<h1'))
  })

  it('search engines: an unknown address answers 404 with the designed page, and a trailing slash redirects', async () => {
    for (const path of ['/no-such-page', '/login', '/overview', '/systems/a/b', '/plans.html', '/index.html', '/sitemap.xml']) {
      const answer = await fetch(`${serverOrigin}${path}`, { redirect: 'manual' })
      assert.equal(answer.status, 404, path)
      if (path === '/sitemap.xml') continue
      const html = await answer.text()
      assert.match(html, /<meta name="robots" content="noindex" \/>/, path)
      assert.match(html, /<h1[^>]*>الصفحة مش موجودة<\/h1>/, path)
    }
    const slash = await fetch(`${serverOrigin}/plans/`, { redirect: 'manual' })
    assert.equal(slash.status, 301)
    assert.equal(slash.headers.get('location'), '/plans')
    // A system added after the build has no HTML of its own: the generic page answers and the browser fills it.
    const unknownSystem = await fetch(`${serverOrigin}/systems/not-built-yet`)
    assert.equal(unknownSystem.status, 200)
    assert.match(await unknownSystem.text(), /<meta name="robots" content="noindex" \/>/)

    const visitor = await newVisitor(browser)
    const { page } = visitor
    const response = await page.goto(`${origin}/no-such-page`, { waitUntil: 'load' })
    assert.equal(response?.status(), 404)
    await page.waitForSelector('h1:has-text("الصفحة مش موجودة")')
    assert.equal(await page.getAttribute('meta[name="robots"]', 'content'), 'noindex')
    await page.click('main a[href="/"]')
    await waitForPath(page, '/')
    await page.waitForSelector('h1#home-title')
    assert.match(await page.title(), /^AXOR: /)
    await go(page, '/systems/not-built-yet')
    await page.waitForSelector('main h1')
    assert.ok(!(await page.innerText('main')).includes('STARK'))
    assert.equal(await page.getAttribute('meta[name="robots"]', 'content'), 'noindex')
    // The console reports the 404 document itself; nothing else may have gone wrong.
    visitor.problems.splice(0, visitor.problems.length, ...visitor.problems.filter((problem) => !/Failed to load resource.*404/.test(problem)))
    await finish(visitor)
  })

  it('old links: every #/ address from before the path URLs still lands on its page', async () => {
    const visitor = await newVisitor(browser)
    const { page } = visitor
    // Public pages: the old hash becomes the real path, filters kept.
    for (const [old, pathname, search] of [
      ['/#/faq', '/faq', ''],
      ['/#/systems', '/systems', ''],
      ['/#/system?code=stark', '/systems/stark', ''],
      ['/#/trial', '/trial', ''],
      ['/#/contact', '/contact', ''],
      ['/#/terms', '/terms', ''],
      ['/#/privacy', '/privacy', ''],
      ['/#/plans?product=stark&view=cards', '/plans', '?product=stark&view=cards'],
      ['/app#/plans?view=cards', '/plans', '?view=cards'],
      ['/app#/', '/', ''],
    ]) {
      await page.goto(`${origin}${old}`, { waitUntil: 'load' })
      await waitForPath(page, pathname)
      await page.waitForSelector('main h1')
      assert.deepEqual(await page.evaluate(() => [window.location.search, window.location.hash]), [search, ''], old)
      // The filter in the old link still applies: the columns view, not the default table.
      if (search.includes('view=cards')) await page.waitForSelector('.web-plan')
    }

    // Application screens, and the links already sent by email: into /app with the hash (and its token) untouched.
    for (const [old, hash] of [
      ['/#/login', '#/login'],
      ['/#/register?product=stark&plan=pro', '#/register?product=stark&plan=pro'],
      ['/#/forgot-password', '#/forgot-password'],
      // The reset page takes the token out of the address bar as soon as it has read it.
      ['/#/reset-password?token=not-a-real-token', '#/reset-password'],
      ['/app', '#/login'],
    ]) {
      await page.goto(`${origin}${old}`, { waitUntil: 'load' })
      await page.waitForFunction((wanted) => window.location.pathname === '/app' && window.location.hash === wanted, hash)
      await page.waitForSelector('main h1')
      if (hash === '#/reset-password') await page.waitForSelector('#reset-password, input[type="password"]')
      assert.equal(await page.getAttribute('meta[name="robots"]', 'content'), 'noindex', old)
    }

    // Moving between public pages does not reload: the title, the description and the address follow, and Back works.
    await go(page, '/')
    await page.waitForSelector('h1#home-title')
    await page.evaluate(() => (window.__sameDocument = true))
    await page.click('.site-links a[href="/plans"]')
    await waitForPath(page, '/plans')
    await page.waitForSelector('.web-compare table')
    assert.equal(await page.title(), 'الباقات والأسعار | AXOR')
    assert.match(await page.getAttribute('meta[name="description"]', 'content'), /باقات/)
    assert.equal(await page.locator('.site-links a[aria-current="page"]').getAttribute('href'), '/plans')
    assert.equal(await page.evaluate(() => window.scrollY), 0)
    await page.click('.site-footer-links a[href="/faq"]')
    await waitForPath(page, '/faq')
    assert.equal(await page.title(), 'الأسئلة الشائعة | AXOR')
    await page.goBack()
    await waitForPath(page, '/plans')
    await page.waitForSelector('.web-compare table')
    assert.equal(await page.title(), 'الباقات والأسعار | AXOR')
    assert.equal(await page.evaluate(() => window.__sameDocument), true, 'no page load between public pages')
    // Into the application is a real page load.
    await page.click('.site-links a[href="/app#/login"]')
    await page.waitForSelector('#login-email')
    assert.equal(await page.evaluate(() => window.__sameDocument), undefined)
    await finish(visitor)
  })

  // ---- «عالم AXOR» (ADR-0058). Assertions are on HTML and state, never on pixels, so they hold
  // whether or not the test browser has WebGL.
  /** Waits for a 3D stage to finish starting (live, still frame or failed); returns its state ('off' when 3D never starts). */
  async function sceneSettled(page, selector) {
    await page
      .waitForFunction((sel) => ['live', 'static', 'failed'].includes(document.querySelector(sel)?.dataset['3d'] ?? ''), selector, { timeout: 20_000 })
      .catch(() => {})
    return page.getAttribute(selector, 'data-3d')
  }

  it('world: enter the hub, start the tour, walk the guide to the end and follow it to STARK; switch worlds; products stay one click away', async () => {
    const visitor = await newVisitor(browser)
    const { page } = visitor
    await go(page, '/')
    await page.waitForSelector('main h1')
    const cta = page.locator('main a[href="/world"]').first()
    if ((await cta.count()) > 0) await cta.click()
    else await go(page, '/world')
    await waitForPath(page, '/world')
    await page.waitForSelector('h1#world-title')
    assert.match(await page.innerText('.world-welcome-text'), /أهلًا بك في عالم AXOR/)
    // Before the tour starts there is no guide dock: the welcome is part of the page.
    await page.waitForSelector('.world-welcome-start')
    assert.equal(await page.locator('.world-guide').count(), 0)
    assert.equal(await page.locator('.world-cards a').count(), 5)
    assert.equal(await page.locator('main input, main textarea').count(), 0, 'the guide is scripted: no chat input')
    await page.click('.world-welcome-start')
    await page.waitForSelector('.world-guide[data-open="true"]')
    const seen = new Set()
    for (let i = 0; i < 8; i += 1) {
      seen.add(await page.innerText('.world-guide-text'))
      const next = page.locator('.world-guide-controls button', { hasText: 'التالي' })
      if (await next.isDisabled()) break
      await next.click()
    }
    assert.ok(seen.size >= 3, `the hub script has at least three steps (saw ${seen.size})`)
    await page.click('.world-guide-controls button:has-text("السابق")')
    await page.click('.world-guide-skip')
    await page.click('.world-guide-onward a[href="/systems/stark"]')
    await waitForPath(page, '/systems/stark')
    await page.waitForSelector('main h1:has-text("STARK")')

    await go(page, '/world')
    // The hub cards float gently, so Playwright never sees them "stable": click without that wait.
    await page.click('.world-cards a[href="/world/ai"]', { force: true })
    await waitForPath(page, '/world/ai')
    await page.waitForSelector('h1#world-title')
    assert.equal(await page.locator('main').count(), 1)
    await page.click('.world-ai-steps li:nth-child(2) button')
    assert.equal(await page.getAttribute('.world-ai-steps li:nth-child(2) button', 'aria-pressed'), 'true')
    for (const path of ['/world/future', '/world/business', '/world/business/logistics', '/world/business/owner', '/world/innovation', '/world/vision']) {
      await page.click(`.world-chrome a[href="${path}"]`)
      // Read from the test process, not from inside the page: starting a WebGL scene on software rendering
      // can keep the page's main thread busy for seconds, which starves an in-page wait.
      await page.waitForURL((url) => url.pathname === path, { timeout: 30_000, waitUntil: 'commit' })
      await page.waitForSelector('h1#world-title', { timeout: 60_000 })
      assert.ok(!/null|undefined|NaN/.test(await page.innerText('main')), path)
      assert.ok((await page.locator('a[href="/plans"], a[href^="/plans?"]').count()) > 0, `${path}: plans one click away`)
    }
    await go(page, '/world/business/logistics')
    await page.waitForSelector('main a[href="/systems/stark"]')
    await page.waitForSelector('main a[href="/trial"]')
    await go(page, '/world/business/owner')
    assert.match(await page.innerText('main'), /قريباً/)
    await finish(visitor)
  })

  it('world: the guide can be dismissed, stays dismissed across pages in the session, comes back on recall, and Escape closes it', async () => {
    const visitor = await newVisitor(browser)
    const { page } = visitor
    await go(page, '/world/ai')
    await page.waitForSelector('.world-guide[data-open="true"]')
    assert.equal(await page.getAttribute('.world-guide', 'aria-label'), 'مرشد عالم AXOR')
    assert.equal(await page.getAttribute('.world-guide-text', 'aria-live'), 'polite')
    // Not a modal: focus was not taken on load and the page behind stays usable.
    assert.ok(!(await page.evaluate(() => document.activeElement?.closest('.world-guide'))))
    await page.click('.world-ai-steps li:nth-child(3) button')
    await page.click('.world-guide-close')
    await page.waitForSelector('.world-guide[data-open="false"]')
    await page.reload({ waitUntil: 'load' })
    await page.waitForSelector('.world-guide[data-open="false"]')
    await page.click('.world-guide-recall')
    await page.waitForSelector('.world-guide[data-open="true"]')
    await page.keyboard.press('Escape')
    await page.waitForSelector('.world-guide[data-open="false"]')
    await finish(visitor)
  })

  it('world: keyboard only: pick a globe point from the list, operate the guide, Escape', async () => {
    const visitor = await newVisitor(browser)
    const { page } = visitor
    await go(page, '/world/future')
    await page.waitForSelector('.world-points-list button')
    assert.equal(await page.locator('canvas[tabindex]').count(), 0, 'the canvas is not a tab stop')
    assert.equal(await page.locator('canvas:not([aria-hidden="true"], [aria-hidden="true"] *)').count(), 0, 'every canvas is hidden from screen readers, by itself or by its wrapper')
    await page.focus('.world-points-list li:nth-child(1) button')
    await page.keyboard.press('Tab')
    assert.ok(await page.evaluate(() => document.activeElement === document.querySelector('.world-points-list li:nth-child(2) button')), 'Tab moves along the points list')
    const before = await page.innerText('.world-point-card')
    await page.keyboard.press('Enter')
    assert.equal(await page.getAttribute('.world-points-list li:nth-child(2) button', 'aria-pressed'), 'true')
    assert.notEqual(await page.innerText('.world-point-card'), before)
    await page.focus('.world-guide-controls button.btn-primary')
    const first = await page.innerText('.world-guide-text')
    await page.keyboard.press('Enter')
    assert.notEqual(await page.innerText('.world-guide-text'), first)
    await page.keyboard.press('Escape')
    await page.waitForSelector('.world-guide[data-open="false"]')
    await finish(visitor)
  })

  it('world: reduced motion: nothing loops, the scene is a still frame at most, and the content is all there', async () => {
    const visitor = await newVisitor(browser)
    const { page } = visitor
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await go(page, '/world')
    await page.waitForSelector('h1#world-title')
    assert.ok(['static', 'off'].includes(await sceneSettled(page, '.world-stage-scene')), 'no running scene under reduced motion')
    const running = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && (a.effect?.getTiming().iterations ?? 1) === Infinity).length)
    assert.equal(running, 0, 'looping animations under reduced motion')
    assert.equal(await page.locator('.world-cards a').count(), 5)
    assert.ok(await page.isVisible('.world-systems'))
    await go(page, '/world/future')
    await page.click('.world-points-list li:nth-child(3) button')
    assert.equal(await page.getAttribute('.world-points-list li:nth-child(3) button', 'aria-pressed'), 'true')
    await finish(visitor)
  })

  it('world: with WebGL switched off the still fallback shows and everything still works', async () => {
    const visitor = await newVisitor(browser)
    const { page } = visitor
    await page.goto(`${origin}/world?3d=off`, { waitUntil: 'load' })
    await page.waitForSelector('h1#world-title')
    await page.waitForTimeout(1500)
    assert.equal(await page.getAttribute('.world-stage-scene', 'data-3d'), 'off')
    assert.equal(await page.evaluate(() => performance.getEntriesByType('resource').filter((entry) => /scenes-|\.glb/.test(entry.name)).length), 0, 'no 3D code or model is downloaded')
    assert.ok(await page.isVisible('.world-stage-scene .scene-3d-still'))
    await page.click('.world-welcome-start')
    await page.waitForSelector('.world-guide[data-open="true"]')
    await page.click('.world-cards a[href="/world/future"]', { force: true })
    await waitForPath(page, '/world/future')
    await finish(visitor)
  })

  it('world: swapping the guide model for another GLB loads it and degrades gracefully when clips are missing', async () => {
    const visitor = await newVisitor(browser)
    const { page } = visitor
    const fixture = readFileSync(new URL('./fixtures/test-robot.glb', import.meta.url))
    await page.route('**/models/guide-robot.glb', (route) => route.fulfill({ status: 200, contentType: 'model/gltf-binary', body: fixture }))
    await go(page, '/world/ai')
    await page.waitForSelector('.world-guide[data-open="true"]')
    const state = await sceneSettled(page, '.world-guide-robot')
    // Without WebGL in this browser the still image stands in; with it, the swapped model must be the one on stage.
    if (state === 'live' || state === 'static') assert.equal(await page.getAttribute('.world-guide-robot', 'data-clips'), 'idle')
    else assert.ok(await page.isVisible('.world-guide-robot .scene-3d-still'), `state ${state}`)
    await page.click('.world-guide-controls button.btn-primary')
    await page.click('.world-guide-controls button.btn-primary')
    assert.ok((await page.innerText('.world-guide-text')).length > 0)
    await finish(visitor)
  })

  it('home hero: the 3D robot stands beside a headline that is readable without it; reduced motion gives a still frame; ?3d=off downloads no 3D code', async () => {
    // Live: the scene starts after the page has loaded, and the page is complete before it does.
    const visitor = await newVisitor(browser)
    const { page } = visitor
    await go(page, '/')
    await page.waitForSelector('h1#home-title')
    assert.equal(await page.locator('.web-hero .robot-stage').count(), 1, 'one robot stage in the hero')
    assert.equal(await page.locator('.web-hero .robot-stage canvas:not([aria-hidden="true"])').count(), 0, 'the canvas is decoration for assistive tech')
    assert.equal(await page.locator('.web-hero canvas[tabindex]').count(), 0)
    assert.ok((await page.getAttribute('.web-hero .robot-stage img.scene-3d-still', 'alt')).length > 10, 'the still image carries the description')
    assert.ok(!/hero-robot/.test(await page.getAttribute('.web-hero-img', 'src')), 'the backdrop is not a second robot')
    const state = await sceneSettled(page, '.web-hero .robot-stage')
    if (state === 'live' || state === 'static') {
      // The model on stage is the guide robot with its five clips; the greeting is one of them.
      const clips = (await page.getAttribute('.web-hero .robot-stage', 'data-clips')).split(' ')
      for (const clip of ['idle', 'wave', 'point', 'talk', 'react']) assert.ok(clips.includes(clip), `clip ${clip}`)
      const box = await page.locator('.web-hero .robot-stage canvas').boundingBox()
      assert.ok(box !== null && box.width >= 200 && box.height >= 200, 'the scene has a real size')
    } else {
      assert.ok(await page.isVisible('.web-hero .robot-stage .scene-3d-still'), `state ${state}: the still stands in`)
    }
    // The actions under the headline still work with the scene running.
    await page.click('.web-hero-actions a[href="/plans"]')
    await waitForPath(page, '/plans')
    await finish(visitor)

    const calm = await newVisitor(browser)
    await calm.page.emulateMedia({ reducedMotion: 'reduce' })
    await go(calm.page, '/')
    await calm.page.waitForSelector('h1#home-title')
    assert.ok(['static', 'off'].includes(await sceneSettled(calm.page, '.web-hero .robot-stage')), 'no running scene under reduced motion')
    const looping = await calm.page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && (a.effect?.getTiming().iterations ?? 1) === Infinity).length)
    assert.equal(looping, 0, 'looping animations under reduced motion')
    await finish(calm)

    const plain = await newVisitor(browser)
    await plain.page.goto(`${origin}/?3d=off`, { waitUntil: 'load' })
    await plain.page.waitForSelector('h1#home-title')
    await plain.page.waitForTimeout(2500)
    assert.equal(await plain.page.getAttribute('.web-hero .robot-stage', 'data-3d'), 'off')
    assert.ok(await plain.page.isVisible('.web-hero .robot-stage .scene-3d-still'))
    assert.equal(await plain.page.evaluate(() => performance.getEntriesByType('resource').filter((entry) => /scenes-|\.glb/.test(entry.name)).length), 0, 'no 3D code or model is downloaded')
    await finish(plain)
  })

  it('every page has one light scene of its own (ADR-0067), and never downloads the worlds or the robot model', async () => {
    const visitor = await newVisitor(browser)
    const { page } = visitor
    for (const path of ['/plans', '/systems', '/systems/stark', '/faq', '/contact', '/trial', '/app#/login', '/app#/register']) {
      await page.goto(`${origin}${path}`, { waitUntil: 'load' })
      await page.waitForSelector('h1')
      await page.waitForTimeout(2200)
      const loaded = await page.evaluate(() => performance.getEntriesByType('resource').map((entry) => entry.name))
      assert.deepEqual(loaded.filter((name) => /scenes-|\.glb/.test(name)), [], path)
      assert.equal(await page.locator('canvas').count(), 1, `${path}: one canvas`)
      assert.equal(await page.locator('canvas:not([aria-hidden="true"], [aria-hidden="true"] *)').count(), 0, `${path}: the scene is hidden from screen readers`)
    }
    await finish(visitor)
  })

  it('world: each of the eight worlds opens on its own address with its own title, and its guide walks to the last step', async () => {
    const visitor = await newVisitor(browser)
    const { page } = visitor
    // The ready-made HTML must stay on screen while the scripts start (it used to blink out and back).
    await page.addInitScript(() => {
      let shown = false
      window.__headingLost = false
      new MutationObserver(() => {
        const now = document.querySelector('h1') !== null
        if (shown && !now) window.__headingLost = true
        shown = now
      }).observe(document, { childList: true, subtree: true })
    })
    const titles = new Set()
    const headings = new Set()
    for (const path of ['/world', '/world/future', '/world/ai', '/world/business', '/world/business/logistics', '/world/business/owner', '/world/innovation', '/world/vision']) {
      await page.goto(`${origin}${path}`, { waitUntil: 'commit' })
      await page.waitForSelector('h1#world-title', { timeout: 60_000 })
      assert.equal(await page.locator('main').count(), 1, `${path}: one main`)
      assert.equal(await page.locator('h1').count(), 1, `${path}: one h1`)
      await page.waitForLoadState('networkidle')
      assert.equal(await page.evaluate(() => window.__headingLost), false, `${path}: the ready heading never disappears`)
      titles.add(await page.title())
      headings.add(await page.innerText('h1#world-title'))
      assert.equal(await page.getAttribute('.world-chrome a[aria-current="page"]', 'href'), path, `${path}: marked in the worlds bar`)
      assert.ok((await page.locator('a[href="/plans"], a[href^="/plans?"]').count()) > 0, `${path}: plans one click away`)
      // The hub shows the welcome first; the other worlds open with the guide.
      if (path === '/world') await page.click('.world-welcome-start')
      await page.waitForSelector('.world-guide[data-open="true"]')
      const texts = []
      for (let i = 0; i < 12; i += 1) {
        texts.push(await page.innerText('.world-guide-text'))
        assert.match(await page.innerText('.world-guide-count'), new RegExp(`${i + 1}`), `${path}: step counter`)
        const next = page.locator('.world-guide-controls button', { hasText: 'التالي' })
        if ((await next.count()) === 0 || (await next.isDisabled())) break
        await next.click()
      }
      assert.ok(texts.length >= 2 && new Set(texts).size === texts.length, `${path}: ${texts.length} different guide steps`)
      assert.ok((await page.locator('.world-guide-onward a').count()) > 0, `${path}: the last step leads on`)
      assert.ok(!/null|undefined|NaN/.test(await page.innerText('body')), `${path}: no raw empty values`)
    }
    assert.equal(titles.size, 8, 'eight different page titles')
    assert.equal(headings.size, 8, 'eight different headings')
    await finish(visitor)
  })

  it('world (round-7 critic pass): one voice at a time, the hub robot has its pointing clip, the owner world invites no one to see CAPRINA, and the public site stays dark', async () => {
    const visitor = await newVisitor(browser)
    const { page } = visitor
    // A stored light theme must not repaint the public site or the worlds (ADR-0057/0058 addenda): light is for /app only.
    await page.addInitScript(() => localStorage.setItem('axor-theme', 'light'))
    await go(page, '/world')
    await page.waitForSelector('h1#world-title')
    assert.notEqual(await page.getAttribute('html', 'data-theme'), 'light', 'hub: not light')
    assert.equal(await page.locator('.site-nav .theme-toggle').count(), 0, 'no theme switch on the public header')
    // One bubble: the welcome, then the guide in its place; never both.
    assert.equal(await page.locator('.world-welcome-text').count(), 1)
    assert.equal(await page.locator('.world-guide').count(), 0)
    const state = await sceneSettled(page, '.world-stage-scene')
    if (state === 'live' || state === 'static') assert.ok((await page.getAttribute('.world-stage-scene', 'data-clips')).split(' ').includes('point'), 'the hub robot can point at the globe')
    await page.click('.world-welcome-start')
    await page.waitForSelector('.world-guide[data-open="true"]')
    assert.equal(await page.locator('.world-welcome-text').count(), 0, 'the welcome gave way to the guide')
    assert.equal(await page.locator('.world-guide').count(), 1)
    assert.equal(await page.locator('.world-bubble').count(), 1, 'a single bubble')
    // The bar groups the two business worlds: five worlds and the hub, the sub-row only inside business.
    assert.equal(await page.locator('.world-chrome-sub').count(), 0)

    await go(page, '/world/business/owner')
    await page.waitForSelector('h1#world-title')
    assert.notEqual(await page.getAttribute('html', 'data-theme'), 'light', 'owner world: not light')
    assert.equal(await page.locator('.world-chrome-sub a').count(), 2)
    assert.equal(await page.locator('a[href="/systems/caprina"]').count(), 0, 'no link to a system that is not there yet')
    assert.ok(!/شوف النظام\s*CAPRINA/.test(await page.innerText('body')), 'no call to see CAPRINA')
    assert.match(await page.innerText('main'), /قريباً/)
    assert.ok((await page.locator('main a[href="/systems"]').count()) > 0 && (await page.locator('main a[href="/world/business/logistics"]').count()) > 0, 'ways back to the systems and to the logistics world')

    for (const path of ['/', '/plans']) {
      await go(page, path)
      await page.waitForSelector('main h1')
      assert.notEqual(await page.getAttribute('html', 'data-theme'), 'light', `${path}: not light`)
    }
    // The account screens follow the public treatment (round 7, second pass): dark, with no theme switch.
    // The stored choice is untouched, and applies again inside the dashboards (checked in the customer journey).
    await page.goto(`${origin}/app#/login`, { waitUntil: 'load' })
    await page.waitForSelector('#login-email')
    assert.equal(await page.getAttribute('html', 'data-theme'), 'dark', 'the sign-in screen is dark')
    assert.equal(await page.locator('.theme-toggle').count(), 0, 'no theme switch on the sign-in screen')
    assert.equal(await page.evaluate(() => localStorage.getItem('axor-theme')), 'light', 'the stored choice is kept')
    await finish(visitor)
  })

  it('world to trial: from the logistics world to the STARK page, its plans, and the registration form with the plan chosen', async () => {
    const visitor = await newVisitor(browser)
    const { page } = visitor
    await go(page, '/world/business/logistics')
    await page.waitForSelector('h1#world-title')
    await page.click('.world-guide-close')
    await page.locator('main a[href="/systems/stark"]').first().click()
    await waitForPath(page, '/systems/stark')
    await page.waitForSelector('main h1:has-text("STARK")')
    await page.waitForSelector('#system-plans')
    const choose = page.locator('#system-plans a[href*="register"]').first()
    await choose.click()
    await waitForHash(page, '#/register')
    assert.match(await page.evaluate(() => window.location.hash), /product=stark/)
    assert.match(await page.evaluate(() => window.location.hash), /plan=/)
    await page.waitForSelector('#register-company')
    // A real click: Playwright refuses it when the scene lies over the field.
    await page.click('#register-company')
    await page.keyboard.type('شركة الرحلة')
    assert.equal(await page.inputValue('#register-company'), 'شركة الرحلة', 'the scene never covers the form')
    await finish(visitor)
  })

  it('served files: robots, security.txt and the policy in every page', async () => {
    const robots = await (await fetch(`${serverOrigin}/robots.txt`)).text()
    assert.match(robots, /^User-agent: \*$/m)
    assert.match(robots, /^Allow: \/$/m)
    assert.match(robots, /^Disallow: \/api\/$/m)
    // No site origin in this build: no sitemap, and robots.txt does not name one.
    assert.ok(!robots.includes('Sitemap:'))
    for (const path of ['/', '/plans', '/systems/stark', '/app', '/no-such-page']) {
      const html = (await (await fetch(`${serverOrigin}${path}`)).text()).replaceAll('&#39;', "'")
      assert.match(html, /http-equiv="Content-Security-Policy"/, path)
      assert.match(html, /default-src 'none'/, path)
      assert.ok(!/'unsafe-inline'|'unsafe-eval'/.test(html), path)
      assert.match(html, /name="robots"/, path)
      assert.match(html, /rel="icon"/, path)
      // The only inline blocks are data (JSON), never code.
      for (const [tag] of html.matchAll(/<script\b[^>]*>(?=[^<])/g)) assert.match(tag, /type="application\/(ld\+)?json"/, `${path}: ${tag}`)
      assert.ok(!/<style\b|\sstyle=/.test(html), path)
    }
  })
})
