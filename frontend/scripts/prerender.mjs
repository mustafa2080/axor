// Runs after the client and prerender builds (see the "build" script, ADR-0055). Writes real HTML
// for every public page into dist/, so a crawler (or a visitor without JavaScript) gets the title,
// meta tags, headings and text of that page, and the browser then hydrates it.
//
//   dist/index.html            /                (rewritten in place)
//   dist/plans.html            /plans           and the other fixed pages
//   dist/world.html, dist/world/<...>.html      the AXOR world pages (/world, /world/ai, /world/business/logistics, ...)
//   dist/systems/<code>.html   /systems/<code>  one per product in the public catalog
//   dist/_system.html          any other /systems/<code> (noindex shell; the browser loads the data)
//   dist/404.html              served with a real 404 status by the web server
//   dist/robots.txt, dist/sitemap.xml (the sitemap only when indexing is switched on)
//
// Where the text comes from. Catalog (products, plans, prices) and site content (home, FAQ, contact,
// terms, privacy) live in the database. With PRERENDER_API_ORIGIN set (for example
// http://127.0.0.1:4000, the API this build will be deployed with) the script reads the same public
// endpoints the browser reads and renders the pages with that data. Without it (CI, `pnpm check`,
// a build with no server) the pages are rendered in their loading state: static headings, navigation
// and per-page head tags are still real HTML, and the browser fills in the rest as before. Pages
// whose content is unknown at build time stay noindex and out of the sitemap.
//
// The HTML is a snapshot: after prices or site content change, run `pnpm --filter frontend prerender`
// again (it needs only dist/ and dist-ssr/, not a full build). Visitors always get current data,
// because the browser refetches after hydration; only the HTML a crawler reads can be stale.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const dist = path.join(root, 'dist')
const bundle = path.join(root, 'dist-ssr', 'prerender.js')

function fail(message) {
  console.error(`prerender: ${message}`)
  process.exit(1)
}

if (!existsSync(path.join(dist, 'index.html'))) fail('dist/index.html is missing: run `vite build` first')
if (!existsSync(bundle)) fail('dist-ssr/prerender.js is missing: run `vite build -c vite.prerender.config.ts` first')

const site = await import(pathToFileURL(bundle).href)
const { SITE_CONFIG, PAGE_KEYS } = site

const TIMEOUT_MS = 10_000

/** GET <origin>/api/v1<path> -> the `data` field. Throws on any failure: a half-read catalog must not be published. */
async function get(origin, apiPath) {
  const response = await fetch(`${origin}/api/v1${apiPath}`, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: 'application/json' } })
  if (!response.ok) throw new Error(`GET ${apiPath} answered ${response.status}`)
  const payload = await response.json()
  if (payload === null || typeof payload !== 'object' || !('data' in payload)) throw new Error(`GET ${apiPath} has no data field`)
  return payload.data
}

/** The same reads the browser makes (src/api/company.ts loadPublicCatalog, src/api/site.ts). */
async function loadData(origin) {
  const products = await get(origin, '/catalog/products')
  if (!Array.isArray(products)) throw new Error('GET /catalog/products did not return a list')
  const plansByProduct = {}
  for (const product of products.filter((item) => item.status === 'available')) {
    plansByProduct[product.code] = await get(origin, `/catalog/products/${encodeURIComponent(product.code)}/plans`)
  }
  const home = await get(origin, '/site/home')
  const pages = {}
  for (const key of PAGE_KEYS) pages[key] = { content: (await get(origin, `/site/pages/${key}`)).content }
  const texts = await get(origin, '/site/pages/texts')
  return { catalog: { products, plansByProduct }, home: { content: home.content }, pages, texts: { content: texts.content } }
}

const apiOrigin = (process.env.PRERENDER_API_ORIGIN ?? '').trim().replace(/\/+$/, '')
let data = {}
// Indexing is only ever switched on for pages rendered with their content, so it needs the API.
if (SITE_CONFIG.indexing && apiOrigin === '') {
  fail('VITE_SITE_INDEXING=on needs PRERENDER_API_ORIGIN: without the public API the pages are loading shells and none of them would be indexable')
}
if (apiOrigin !== '') {
  if (!/^https?:\/\/[^/]+$/.test(apiOrigin)) fail('PRERENDER_API_ORIGIN must look like http://127.0.0.1:4000 or https://axor.example')
  try {
    data = await loadData(apiOrigin)
  } catch (error) {
    // Asked for data and could not get it: stop, rather than silently publish pages without it.
    fail(`could not read the public API at ${apiOrigin}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

// The template is what `vite build` wrote: CSP meta tag, hashed asset tags, an empty #root and the
// default head block between the two markers. Kept beside dist so the script can be run again.
const templateFile = path.join(root, 'dist-ssr', 'template.html')
const built = readFileSync(path.join(dist, 'index.html'), 'utf8')
if (built.includes('<!--seo:start-->')) writeFileSync(templateFile, built)
else if (!existsSync(templateFile)) fail('dist/index.html was already prerendered and dist-ssr/template.html is missing: rebuild')
const template = readFileSync(templateFile, 'utf8')

const HEAD_BLOCK = /<!--seo:start-->[\s\S]*<!--seo:end-->/
const ROOT = '<div id="root"></div>'
const LEGACY_SCRIPT = /[ \t]*<script src="\/legacy-links\.js"><\/script>\n/
if (!HEAD_BLOCK.test(template) || !template.includes(ROOT) || !LEGACY_SCRIPT.test(template)) fail('index.html lost its seo markers, its empty #root or the legacy-links script')

// The two font files every public page draws its first screen with (Arabic text, regular and
// semibold). Preloading them starts the download with the HTML instead of after the CSS is parsed.
const assets = readdirSync(path.join(dist, 'assets'))
const preloads = ['ibm-plex-sans-arabic-arabic-400-normal', 'ibm-plex-sans-arabic-arabic-600-normal'].map((name) => {
  const file = assets.find((asset) => asset.startsWith(`${name}-`) && asset.endsWith('.woff2'))
  if (file === undefined) fail(`font file ${name} is not in dist/assets`)
  return `<link rel="preload" href="/assets/${file}" as="font" type="font/woff2" crossorigin />`
})

// The world pages live in a lazy chunk (src/public/world/WorldRoute.tsx). Their stylesheet and module
// are linked from the prerendered HTML so the page is styled from the first paint and the chunk starts
// downloading with the HTML; other pages do not carry them. The 3D code (three.js) is NOT linked here:
// it loads after the first paint, only when the device can run it.
const worldCss = assets.filter((asset) => /^(WorldPage|RobotStage|three)-.*\.css$/.test(asset)).sort()
const worldJs = assets.filter((asset) => /^WorldPage-.*\.js$/.test(asset))
if (!worldCss.some((asset) => asset.startsWith('WorldPage-')) || worldJs.length !== 1) fail('the world page chunk (WorldPage-*.css / WorldPage-*.js) is not in dist/assets')
const worldLinks = [...worldCss.map((file) => `<link rel="stylesheet" href="/assets/${file}" />`), `<link rel="modulepreload" href="/assets/${worldJs[0]}" />`]
const isWorldFile = (file) => file === 'world.html' || file.startsWith('world/')

function pageHtml(page) {
  let html = template
    .replace(HEAD_BLOCK, () => [...preloads, page.head, ...(isWorldFile(page.file) ? worldLinks : [])].join('\n    '))
    .replace(ROOT, () => `<div id="root">${page.body}</div>${page.preload === '' ? '' : `\n    ${page.preload}`}`)
  // Old `/#/login` links only ever pointed at the home page, so only it carries the redirect script.
  if (page.file !== 'index.html') html = html.replace(LEGACY_SCRIPT, '')
  return html
}

// Stale system pages from an earlier run must not survive a product being removed.
rmSync(path.join(dist, 'systems'), { recursive: true, force: true })
rmSync(path.join(dist, 'world'), { recursive: true, force: true })

const pages = site.renderSite(data)
for (const page of pages) {
  const file = path.join(dist, page.file)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, pageHtml(page))
}

const indexable = pages.filter((page) => page.indexable && page.path !== null).map((page) => page.path)
const sitemap = site.buildSitemapXml(SITE_CONFIG, indexable)
const sitemapFile = path.join(dist, 'sitemap.xml')
if (sitemap === null) rmSync(sitemapFile, { force: true })
else writeFileSync(sitemapFile, sitemap)
writeFileSync(path.join(dist, 'robots.txt'), site.buildRobotsTxt(SITE_CONFIG, sitemap !== null))

console.log(
  [
    `prerender: ${pages.length} pages written (${apiOrigin === '' ? 'no PRERENDER_API_ORIGIN: loading-state shells, the browser loads the data' : `data from ${apiOrigin}`})`,
    `prerender: site origin ${SITE_CONFIG.origin ?? 'not set (no canonical, og:url, share image, JSON-LD or sitemap)'}; indexing ${SITE_CONFIG.indexing ? `ON, ${indexable.length} pages in sitemap.xml` : 'OFF (every page is noindex)'}`,
  ].join('\n'),
)
