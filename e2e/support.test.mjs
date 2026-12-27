// Invitations, support requests and notices (ADR-0066) in a real browser, on a server of their own.
// The tests run in order and build on each other.
import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { bareCompany, go, launchBrowser, newPassword, newVisitor, origin, seriousA11yViolations, signIn, skipReason, staff, startServer, waitForHash } from './helpers.mjs'

const company = { name: 'النيل للشحن', owner: 'owner@nile-e2e.example', member: 'member@nile-e2e.example', password: newPassword(), memberPassword: newPassword() }
const request = { subject: 'سؤال عن التجديد', message: 'عايز أعرف خطوات التجديد.', reply: 'كلّمنا قبل النهاية بأسبوع.' }
const notice = { title: 'صيانة قصيرة', body: 'المنصة هتقف 10 دقايق يوم الجمعة.' }

describe('invitations, requests and notices in a real browser', { skip: skipReason }, () => {
  let stop
  let browser
  let ownerLink

  before(async () => {
    stop = await startServer()
    browser = await launchBrowser()
  })
  after(async () => {
    await browser?.close()
    await stop?.()
  })

  async function finish(visitor) {
    assert.deepEqual(await visitor.cspViolations(), [], 'Content Security Policy violations')
    await visitor.context.close()
  }

  async function signedIn(email, password, size) {
    const visitor = await newVisitor(browser)
    await signIn(visitor.page, email, password)
    // After signing in: on a phone the log-out button signIn waits for is inside the closed menu.
    if (size !== undefined) await visitor.page.setViewportSize(size)
    return visitor
  }

  /** The link in the open dialog. It is shown once, and it opens on the address the browser uses. */
  async function linkShown(page) {
    await page.waitForSelector('dialog .copy-link-row input')
    const link = new URL(await page.inputValue('dialog .copy-link-row input'))
    assert.match(link.hash, /^#\/invitation\?token=/)
    return `${origin}${link.pathname}${link.hash}`
  }

  async function join(link, password) {
    const visitor = await newVisitor(browser)
    const { page } = visitor
    await page.goto(link)
    await page.waitForSelector('h1:has-text("انضم لشركتك")')
    assert.deepEqual(await seriousA11yViolations(page), [])
    for (const field of await page.locator('input[type="password"]').all()) await field.fill(password)
    await page.click('form button[type="submit"]')
    await page.waitForSelector('.shell-main h1')
    return visitor
  }

  it('staff make a company, and its owner joins with the link, once', async () => {
    const desk = await signedIn(staff.email, staff.password)
    await go(desk.page, '#/tenants')
    await desk.page.click('button:has-text("شركة جديدة")')
    await desk.page.fill('dialog input[type="text"]', company.name)
    await desk.page.fill('dialog input[type="email"]', company.owner)
    await desk.page.click('dialog button[type="submit"]')
    ownerLink = await linkShown(desk.page)
    await finish(desk)

    await finish(await join(ownerLink, company.password))
    const again = await newVisitor(browser)
    await again.page.goto(ownerLink)
    await again.page.waitForSelector('h1:has-text("الدعوة مش شغالة")')
    assert.match(await again.page.innerText('main'), /اطلب رابط جديد من اللي دعاك/)
    await again.context.close()
  })

  it('the owner invites a member, who joins the same company', async () => {
    const owner = await signedIn(company.owner, company.password)
    await go(owner.page, '#/members')
    await owner.page.click('button:has-text("دعوة عضو")')
    await owner.page.fill('dialog input[type="email"]', company.member)
    await owner.page.click('dialog button[type="submit"]')
    const link = await linkShown(owner.page)
    await finish(owner)

    const member = await join(link, company.memberPassword)
    await go(member.page, '#/members')
    await member.page.waitForSelector(`main:has-text("${company.owner}")`)
    assert.equal(await member.page.locator('button:has-text("دعوة عضو")').count(), 0, 'a member cannot invite')
    await finish(member)
  })

  it('a request goes to staff and the answer comes back to the bell, on a phone', async () => {
    const phone = { width: 390, height: 844 }
    const owner = await signedIn(company.owner, company.password, phone)
    await go(owner.page, '#/tickets')
    await owner.page.click('button:has-text("طلب جديد")')
    await owner.page.fill('#new-ticket-subject', request.subject)
    await owner.page.fill('#new-ticket-message', request.message)
    await owner.page.click('dialog button[type="submit"]')
    await owner.page.waitForSelector('.thread-item')
    await owner.page.fill('.thread-form textarea', 'لسه بكتب')

    const desk = await signedIn(staff.email, staff.password, phone)
    await desk.page.waitForSelector('.bell .count-dot')
    await desk.page.click('.bell .icon-btn')
    const staffBell = await desk.page.innerText('.bell-panel')
    assert.ok(staffBell.includes(company.name) && staffBell.includes(request.subject), staffBell)
    assert.deepEqual(await seriousA11yViolations(desk.page), [])
    await desk.page.waitForSelector('.bell .count-dot', { state: 'detached' })
    await desk.page.keyboard.press('Escape')
    await go(desk.page, '#/tickets')
    await desk.page.waitForSelector(`.row-body:has-text("${request.subject}")`)
    assert.equal(await desk.page.locator('a a').count(), 0, 'no link inside a link')
    // The middle of the row, where the company's name is: the whole row opens the request.
    await desk.page.click(`.row-body:has-text("${request.subject}")`)
    await waitForHash(desk.page, '#/tickets')
    await desk.page.fill('.thread-form textarea', request.reply)
    await desk.page.click('.thread-form button[type="submit"]')
    await desk.page.waitForSelector(`.thread-item:has-text("${request.reply}")`)
    assert.deepEqual(await seriousA11yViolations(desk.page), [])
    await finish(desk)

    // The owner still has the request open: coming back to the tab brings the answer in, and keeps the draft.
    await owner.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await owner.page.waitForSelector(`.thread-item:has-text("${request.reply}")`)
    assert.equal(await owner.page.inputValue('.thread-form textarea'), 'لسه بكتب')
    await finish(owner)
  })

  it('a notice for everyone reaches every company, and a request stays inside its own', async () => {
    const desk = await signedIn(staff.email, staff.password)
    await go(desk.page, '#/announcements')
    await desk.page.click('button:has-text("إعلان جديد")')
    await desk.page.fill('dialog input[type="text"]', notice.title)
    await desk.page.fill('dialog textarea', notice.body)
    await desk.page.click('dialog button[type="submit"]')
    await desk.page.waitForSelector(`tbody tr:has-text("${notice.title}")`)
    await finish(desk)

    const owner = await signedIn(company.owner, company.password)
    await owner.page.click('.bell .icon-btn')
    const bell = await owner.page.innerText('.bell-panel')
    assert.ok(bell.includes(notice.title) && bell.includes(request.subject), bell)
    assert.deepEqual(await seriousA11yViolations(owner.page), [])
    await owner.page.keyboard.press('Escape')
    await owner.page.waitForSelector('.bell-panel', { state: 'hidden' })
    await finish(owner)

    const other = await signedIn(bareCompany.owner, bareCompany.password)
    await other.page.click('.bell .icon-btn')
    const otherBell = await other.page.innerText('.bell-panel')
    assert.ok(otherBell.includes(notice.title) && !otherBell.includes(request.subject), otherBell)
    await go(other.page, '#/tickets')
    await other.page.waitForSelector('main:has-text("مفيش طلبات لسه.")')
    await finish(other)
  })

  it('a search stays in the address, survives a reload, and is cleared in one press', async () => {
    const desk = await signedIn(staff.email, staff.password)
    const { page } = desk
    const row = `main table tbody tr:has-text("${request.subject}")`
    await go(page, '#/tickets')
    // By the company's name: the request was answered, and a search looks in every state.
    await page.fill('#tickets-search', 'النيل')
    await page.waitForSelector(row)
    await page.reload()
    await page.waitForSelector(row)
    assert.equal(await page.inputValue('#tickets-search'), 'النيل')
    await page.fill('#tickets-search', 'كلمة مش موجودة')
    await page.waitForSelector('main .empty button:has-text("امسح الفلاتر")')
    assert.deepEqual(await seriousA11yViolations(page), [])
    await page.click('main .empty button:has-text("امسح الفلاتر")')
    await page.waitForFunction(() => document.querySelector('#tickets-search')?.value === '')
    await finish(desk)

    const owner = await signedIn(company.owner, company.password)
    await go(owner.page, '#/members')
    await owner.page.selectOption('#members-role', 'member')
    await owner.page.waitForFunction((email) => !document.querySelector('main table')?.textContent?.includes(email), company.owner)
    assert.ok((await owner.page.innerText('main table')).includes(company.member))

    // A change is answered after the filter moved on: the list on the screen reloads, not the old one.
    let release = () => undefined
    const held = new Promise((resolve) => { release = resolve })
    await owner.page.route('**/api/v1/members/*/role', async (route) => {
      await held
      await route.continue()
    })
    await owner.page.selectOption('main table select', 'read_only')
    await owner.page.selectOption('#members-role', 'owner')
    await owner.page.waitForSelector(`main table:has-text("${company.owner}")`)
    const reread = owner.page.waitForResponse((res) => res.request().method() === 'GET' && res.url().includes('role=owner'))
    release()
    await reread
    await owner.page.waitForTimeout(500)
    assert.ok((await owner.page.innerText('main')).includes(company.owner), 'the list went back to loading')
    await finish(owner)
  })

  it('staff correct a notice and then delete it, and it leaves the company', async () => {
    const corrected = 'صيانة يوم السبت'
    const desk = await signedIn(staff.email, staff.password)
    const { page } = desk
    await go(page, '#/announcements')
    await page.click(`tbody tr:has-text("${notice.title}") button:has-text("تعديل")`)
    await page.fill('#notice-title', corrected)
    await page.click('dialog button[type="submit"]')
    await page.click(`tbody tr:has-text("${corrected}") button:has-text("مسح")`)
    await page.click('dialog button:has-text("مسح نهائي")')
    await page.waitForSelector(`main:not(:has-text("${corrected}"))`)
    await finish(desk)

    const owner = await signedIn(company.owner, company.password)
    await owner.page.click('.bell .icon-btn')
    const bell = await owner.page.innerText('.bell-panel')
    assert.ok(!bell.includes(corrected) && !bell.includes(notice.title), bell)
    await finish(owner)
  })
})
