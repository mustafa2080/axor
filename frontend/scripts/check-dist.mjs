// Runs after `vite build` and the prerender step (see the "build" script). Fails the build if any
// HTML page in dist/ would not work under the Content Security Policy, or if the policy did not make
// it into the file (ADR-0014). Since ADR-0055 dist/ holds one HTML file per public page plus app.html
// and 404.html; every one of them is checked.
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const dist = fileURLToPath(new URL('../dist', import.meta.url))

/** Every .html file under dist/, as paths relative to it. */
function htmlFiles(dir = dist) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return htmlFiles(full)
    return entry.name.endsWith('.html') ? [path.relative(dist, full)] : []
  })
}

// A data block is not a script: the browser never executes `application/ld+json` or
// `application/json`, and CSP `script-src` does not apply to it (it governs script execution). So
// these two types may be inline. Everything else must be a same-origin file. The content must be
// valid JSON, and must not contain a raw `<` (so it can never close the element or open a comment).
const DATA_BLOCK = /^\s+type="application\/(ld\+json|json)"(\s+id="[a-z-]+")?$/

function check(name) {
const html = readFileSync(path.join(dist, name), 'utf8')
const problems = []

const meta = html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"/i)
if (meta === null) {
  problems.push('no Content-Security-Policy <meta> tag')
} else {
  // Vite writes ' as &#39; inside the attribute; the browser reads it back as '.
  const policy = meta[1].replaceAll('&#39;', "'")
  const required = ["default-src 'none'", "script-src 'self'", "base-uri 'none'", "object-src 'none'"]
  for (const directive of required) {
    if (!policy.includes(directive)) problems.push(`policy is missing ${directive}`)
  }
  // Remote origins are allowed in img-src only (home page photos picked from the dashboard,
  // ADR-0027), and only as exact https hosts. csp.test.ts checks the host list itself.
  if (/unsafe-|\*/.test(policy)) problems.push('policy allows unsafe-* or a wildcard')
  for (const directive of policy.split('; ')) {
    const [name, ...sources] = directive.split(' ')
    for (const source of sources) {
      if (!/^https?:|\/\//.test(source)) continue
      // form-action: the linked systems "افتح النظام" posts to (ADR-0063), exact https origins only.
      if (name === 'form-action') {
        if (!/^https:\/\/[a-z0-9.-]+(:\d{1,5})?$/.test(source)) problems.push(`form-action allows ${source}`)
      } else if (name !== 'img-src') problems.push(`${name} allows a remote origin: ${source}`)
      else if (!/^https:\/\/[a-z0-9.-]+$/.test(source)) problems.push(`img-src allows ${source}`)
    }
  }
}

if (!/<meta\s+name="referrer"\s+content="no-referrer"\s*\/?>/i.test(html)) {
  problems.push('no <meta name="referrer" content="no-referrer"> tag')
}

// Anything inline would be blocked by the policy and the page would load blank.
for (const script of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
  if (DATA_BLOCK.test(script[1])) {
    if (script[2].includes('<')) problems.push(`data block contains a raw "<": <script${script[1]}>`)
    try {
      JSON.parse(script[2])
    } catch {
      problems.push(`data block is not valid JSON: <script${script[1]}>`)
    }
    continue
  }
  if (!/\bsrc="\/[^/"]/.test(script[1]) || script[2].trim() !== '') {
    problems.push(`script without a same-origin src, or with inline code: <script${script[1]}>`)
  }
}
if ((html.match(/<script\b/gi) ?? []).length !== (html.match(/<\/script>/gi) ?? []).length) problems.push('unbalanced <script> tags')
if (/<style\b/i.test(html)) problems.push('inline <style> block')
if (/\sstyle\s*=/i.test(html)) problems.push('inline style attribute')
if (/\son[a-z]+\s*=/i.test(html)) problems.push('inline event handler attribute')
// A canonical link names the page's public address and is never fetched, so the policy does not
// apply to it; it is absolute by definition once VITE_SITE_ORIGIN is set (ADR-0055). It is the only
// link allowed to leave the origin, and only as a plain http(s) address. Every other link loads a
// file (stylesheet, font, icon, module) and must stay same-origin.
for (const link of html.matchAll(/<link\b([^>]*)\bhref="([^"]*)"/gi)) {
  if (/\brel="canonical"/i.test(link[0])) {
    if (!/^https?:\/\/[a-z0-9.-]+(:\d+)?\/[^\s"<>]*$/.test(link[2])) problems.push(`canonical link is not an absolute http(s) address: ${link[2]}`)
    continue
  }
  if (!link[2].startsWith('/') || link[2].startsWith('//')) {
    problems.push(`link to a non-local href: ${link[2]}`)
  }
}
if ((html.match(/<link\b[^>]*\brel="canonical"/gi) ?? []).length > 1) problems.push('more than one canonical link')

// Every page says what a search engine may do with it; the application and the 404 page never
// allow indexing, whatever the indexing switch says (ADR-0055).
const robots = html.match(/<meta\s+name="robots"\s+content="([^"]*)"/i)
if (robots === null) problems.push('no <meta name="robots"> tag')
else if (['app.html', '404.html', '_system.html'].includes(name) && robots[1] !== 'noindex') problems.push(`${name} must be noindex, found "${robots[1]}"`)
if ((html.match(/<title>/gi) ?? []).length !== 1) problems.push('expected exactly one <title>')
if (!/<html\s+lang="ar"\s+dir="rtl"\s+data-theme="dark">/.test(html)) problems.push('<html> lost lang="ar" dir="rtl" data-theme="dark" (dark is the default theme, ADR-0057)')
if (html.includes('<!--seo:')) {
  if (name !== 'app.html') problems.push('page was not prerendered (seo markers still present)')
}
return problems
}

const files = htmlFiles()
for (const required of ['index.html', 'app.html', '404.html']) {
  if (!files.includes(required)) {
    console.error(`dist/${required} is missing`)
    process.exit(1)
  }
}
let failed = false
for (const name of files) {
  const problems = check(name)
  if (problems.length === 0) continue
  failed = true
  console.error(`dist/${name} CSP check failed:\n- ${problems.join('\n- ')}`)
}
if (failed) process.exit(1)
console.log(`dist CSP check passed (${files.length} HTML pages)`)
