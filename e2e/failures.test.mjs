// What the user sees when something around the site fails: the server is away, a new version was
// published while the page was open, an answer is not ours, a form is pressed twice (ADR-0043).
import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { bareCompany, go, launchBrowser, newVisitor, origin, signIn, skipReason, staff, startServer, urlOf } from './helpers.mjs'

const API = `${origin}/api/v1/**`
const SIGN_OUT = 'button[title="خروج"]'
const AWAY = 'h1:has-text("مش قادرين نوصل للخادم")'
const badGateway = (route) => route.fulfill({ status: 502, contentType: 'text/html', body: '<html>Bad gateway</html>' })

describe('failures around the site, in a real browser', { skip: skipReason }, () => {
  let stop
  let browser

  before(async () => {
    stop = await startServer()
    browser = await launchBrowser()
  })
  after(async () => {
    await browser?.close()
    await stop?.()
  })

  async function owner() {
    const visitor = await newVisitor(browser)
    await signIn(visitor.page, bareCompany.owner, bareCompany.password)
    return visitor
  }

  it('the server is away while the page opens: says so, never "sign in", and comes back in place', async () => {
    const { context, page } = await owner()
    await go(page, '#/members')
    await page.waitForSelector('h1:has-text("الأعضاء")')
    for (const fail of [badGateway, (route) => route.abort('connectionreset')]) {
      await page.route(API, fail)
      await page.reload()
      await page.waitForSelector(AWAY)
      assert.equal(await page.locator('#login-email').count(), 0)
      await page.unroute(API)
      await page.click('button:has-text("إعادة المحاولة")')
      await page.waitForSelector('h1:has-text("الأعضاء")')
    }
    await context.close()
  })

  it('signing out while the server is away says the account is still open, and trying again closes it', async () => {
    const { context, page } = await owner()
    // Not from the first screen: signing out there leaves for the public home page.
    await go(page, '#/members')
    await page.waitForSelector('h1:has-text("الأعضاء")')
    await page.route(API, badGateway)
    await page.click(SIGN_OUT)
    await page.waitForSelector('[role="alert"]:has-text("ما خرجتش من حسابك")')
    assert.equal(await page.locator(SIGN_OUT).count(), 1)
    await page.unroute(API)
    await page.click('button:has-text("جرّب الخروج تاني")')
    await page.waitForSelector('#login-email')
    await page.reload()
    await page.waitForSelector('#login-email')
    assert.equal(await page.locator(SIGN_OUT).count(), 0)
    await context.close()
  })

  it('a new version took an old file away: the page loads itself once, then says it cannot', async () => {
    const { context, page } = await newVisitor(browser)
    let asked = 0
    let missing = 1
    await context.route(/\/assets\/CompanyApp[^/]*\.js/, (route) => {
      asked += 1
      return asked <= missing ? route.fulfill({ status: 404, contentType: 'text/html', body: 'gone' }) : route.continue()
    })
    await signIn(page, bareCompany.owner, bareCompany.password)
    assert.equal(asked, 2)

    // Still missing after the reload, and the last reload was a moment ago: no endless loop.
    missing = Number.POSITIVE_INFINITY
    await page.reload()
    await page.waitForSelector('.crash button:has-text("تحميل الصفحة من جديد")')
    const before = asked
    await page.waitForTimeout(1500)
    assert.equal(asked, before)
    assert.equal(await page.locator('.crash button:has-text("إعادة المحاولة")').count(), 0)
    await context.close()
  })

  it('an answer that is not ours is an error with a retry, not a broken screen', async () => {
    const { context, page } = await owner()
    const answers = [
      { contentType: 'text/html', body: '<html>Sign in to the hotel network</html>' },
      { contentType: 'application/json', body: '{}' },
      { contentType: 'application/json', body: '{"data":null}' },
    ]
    for (const answer of answers) {
      await page.route(`${origin}/api/v1/company/profile`, (route) => route.fulfill({ status: 200, ...answer }))
      await page.goto('about:blank')
      await page.goto(urlOf('#/profile'))
      await page.waitForSelector('main [role="alert"]')
      assert.equal(await page.locator('.crash').count(), 0)
      await page.unroute(`${origin}/api/v1/company/profile`)
      await page.click('main button:has-text("إعادة المحاولة")')
      await page.waitForSelector('main dl')
    }
    await context.close()
  })

  it('a request page that cannot load says so, even when the bell refreshes it halfway', async () => {
    // Runs in the page: its own session, then one write.
    const post = async ({ path, body, login }) => {
      const send = async (url, value, headers = {}) =>
        (await fetch(`/api/v1${url}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: value && JSON.stringify(value) })).json()
      const { data: session } = login ? await send('/auth/login', login) : await (await fetch('/api/v1/auth/refresh', { method: 'POST' })).json()
      return (await send(path, body, { authorization: `Bearer ${session.accessToken}`, 'idempotency-key': crypto.randomUUID() })).data
    }
    const { context, page } = await owner()
    const ticket = await page.evaluate(post, { path: '/company/tickets', body: { kind: 'question', subject: 'سؤال عن الفروع', message: 'إزاي أضيف فرع؟' } })
    // An answer from the platform: when the bell brings it, the open page reads itself again.
    const platform = await newVisitor(browser)
    await platform.page.goto(urlOf('#/login'))
    assert.ok(await platform.page.evaluate(post, { path: `/admin/tickets/${ticket.id}/messages`, body: { message: 'من صفحة الفروع' }, login: staff }))
    await platform.context.close()

    const one = `${origin}/api/v1/company/tickets/${ticket.id}`
    await page.route(one, (route) => route.abort('connectionreset'))
    await page.goto('about:blank')
    await page.goto(urlOf(`#/tickets?id=${ticket.id}`))
    await page.waitForSelector('main [role="alert"]')
    await page.unroute(one)
    await page.click('main button:has-text("إعادة المحاولة")')
    await page.waitForSelector('text=من صفحة الفروع')
    await context.close()
  })

  it('renewals that did not load are an error on the staff overview, never "0 subscriptions"', async () => {
    const { context, page } = await newVisitor(browser)
    await signIn(page, staff.email, staff.password)
    // The test data has no subscription, and then the page rightly asks for no list: say there is one.
    await page.route(`${origin}/api/v1/admin/dashboard`, async (route) => {
      const response = await route.fetch()
      const answer = await response.json()
      Object.assign(answer.data.renewals, { within7: 1, within14: 1, within30: 1 })
      await route.fulfill({ response, json: answer })
    })
    const renewals = /\/api\/v1\/admin\/renewals\?/
    await page.route(renewals, badGateway)
    await page.goto('about:blank')
    await page.goto(urlOf('#/overview'))
    const retry = page.locator('main .load-error button:has-text("إعادة المحاولة")')
    await retry.first().waitFor()
    await page.unroute(renewals)
    while ((await retry.count()) > 0) await retry.first().click()
    await page.waitForFunction(() => document.querySelector('main [role="alert"], main .loading') === null)
    await context.close()
  })

  it('a world page whose catalogue failed can be tried again in place', async () => {
    const { context, page } = await newVisitor(browser)
    const catalog = `${origin}/api/v1/catalog/**`
    await page.route(catalog, badGateway)
    for (const [path, ready] of [['/world/business/logistics', '#world-arrival dl'], ['/world/business/owner', '#world-room:not(:has([role="alert"]))']]) {
      await page.goto(urlOf(path))
      await page.waitForSelector('.web-failed [role="alert"]')
      await page.unroute(catalog)
      await page.click('.web-failed button:has-text("إعادة المحاولة")')
      await page.waitForSelector(ready)
      await page.route(catalog, badGateway)
    }
    await context.close()
  })

  it('the longest name without a space never makes a phone page wider than the screen', async () => {
    const { context, page } = await owner()
    await page.setViewportSize({ width: 360, height: 800 })
    await page.route(/\/api\/v1\/(catalog|company)\//, async (route) => {
      const response = await route.fetch()
      const body = (await response.text()).replace(/"name":"[^"]*"/g, `"name":"${'طويل'.repeat(50)}"`)
      await route.fulfill({ response, body })
    })
    const wide = []
    for (const target of ['#/profile', '#/start', '/', '/plans', '/systems', '/systems/stark']) {
      await page.goto('about:blank')
      await page.goto(urlOf(target))
      await page.waitForFunction(() => document.body.innerText.includes('طويلطويل'))
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      if (extra > 0) wide.push(`${target} by ${extra}px`)
    }
    assert.deepEqual(wide, [])
    await context.close()
  })

  it('a form pressed three times at once is sent once, and strange text comes back as it was typed', async () => {
    const { context, page } = await owner()
    const subject = '\u202Eمقلوب <b>x</b> 😀 {{y}} ${z}'
    let sent = 0
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith('/company/tickets')) sent += 1
    })
    await go(page, '#/tickets')
    await page.click('button:has-text("طلب جديد")')
    await page.fill('dialog input:not([type="radio"])', subject)
    await page.fill('dialog textarea', 'سطر أول\nسطر تاني')
    await page.locator('dialog button[type="submit"]').evaluate((button) => {
      button.click()
      button.click()
      button.form.requestSubmit()
    })
    await page.waitForFunction((text) => document.querySelector('dialog[open]') === null && document.body.textContent.includes(text), subject)
    assert.equal(sent, 1)
    await context.close()
  })
})
