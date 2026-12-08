// Screenshots of the living style sheet (ADR-0046). The style sheet is its own build
// (vite.styleguide.config.ts -> dist-styleguide/); it is never part of the production dist/.
// Served by request interception with the real Content Security Policy header, like visual-check.mjs.
//
// Needs CHROMIUM_PATH and PLAYWRIGHT_CORE (and optionally CHROMIUM_ARGS), as visual-check.mjs does.
// Usage (from frontend/): pnpm styleguide <outDir>
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildCspHeader } from '../src/lib/csp.ts'

const require = createRequire(import.meta.url)
const chromiumPath = process.env.CHROMIUM_PATH
const playwrightPath = process.env.PLAYWRIGHT_CORE
const outDir = process.argv[2]
if (!chromiumPath || !playwrightPath || !outDir) {
  console.error('Set CHROMIUM_PATH and PLAYWRIGHT_CORE, and pass an output directory.')
  process.exit(2)
}
const dist = fileURLToPath(new URL('../dist-styleguide/', import.meta.url))
if (!existsSync(path.join(dist, 'styleguide.html'))) {
  console.error('dist-styleguide/styleguide.html is missing. Run `vite build -c vite.styleguide.config.ts` first.')
  process.exit(2)
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png' }
const csp = buildCspHeader()
const origin = 'https://axor.test'

const { chromium } = require(playwrightPath)
const browser = await chromium.launch({
  executablePath: chromiumPath,
  args: ['--no-sandbox', ...(process.env.CHROMIUM_ARGS ?? '').split(' ').filter((arg) => arg !== '')],
})
mkdirSync(outDir, { recursive: true })
let failed = false
for (const width of [1440, 390]) {
  for (const theme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: theme, reducedMotion: 'reduce', locale: 'ar-EG' })
    const page = await context.newPage()
    const problems = []
    page.on('console', (message) => {
      if (message.type() === 'error') problems.push(message.text())
    })
    page.on('pageerror', (error) => problems.push(String(error)))
    await page.route(`${origin}/**`, async (route) => {
      const url = new URL(route.request().url())
      let file = path.join(dist, path.normalize(decodeURIComponent(url.pathname)))
      if (!file.startsWith(dist) || !existsSync(file) || statSync(file).isDirectory()) file = path.join(dist, 'styleguide.html')
      await route.fulfill({
        status: 200,
        headers: { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'content-security-policy': csp, 'x-content-type-options': 'nosniff' },
        body: readFileSync(file),
      })
    })
    await page.addInitScript((value) => localStorage.setItem('axor-theme', value), theme)
    await page.goto(`${origin}/styleguide.html`)
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(400)
    const fonts = await page.evaluate(() => [...document.fonts].filter((face) => face.status === 'loaded').map((face) => `${face.family} ${face.weight}`))
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    const file = path.join(outDir, `styleguide-${width}-${theme}.png`)
    await page.screenshot({ path: file, fullPage: true })
    console.log(file, `fonts loaded: ${fonts.length}`, overflow > 0 ? `HORIZONTAL OVERFLOW ${overflow}px` : '')
    if (problems.length > 0 || overflow > 0) {
      failed = true
      for (const problem of problems) console.error(`  ${problem}`)
    }
    await context.close()
  }
}
await browser.close()
process.exit(failed ? 1 : 0)
