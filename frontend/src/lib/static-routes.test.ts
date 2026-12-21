import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveStatic } from './static-routes.ts'

const FILES = new Set(['index.html', 'app.html', '404.html', '_system.html', 'plans.html', 'systems.html', 'systems/stark.html', 'robots.txt', 'assets/index-abc.js', 'images/brand/axor-share-1200x630.png', 'theme-init.js'])
const resolve = (pathname: string) => resolveStatic(pathname, (file) => FILES.has(file))

describe('which file answers which address (ADR-0055)', () => {
  it('serves a page file for each public path and for the application', () => {
    expect(resolve('/')).toEqual({ kind: 'file', file: 'index.html', status: 200 })
    expect(resolve('/plans')).toEqual({ kind: 'file', file: 'plans.html', status: 200 })
    expect(resolve('/systems')).toEqual({ kind: 'file', file: 'systems.html', status: 200 })
    expect(resolve('/systems/stark')).toEqual({ kind: 'file', file: 'systems/stark.html', status: 200 })
    expect(resolve('/app')).toEqual({ kind: 'file', file: 'app.html', status: 200 })
  })

  it('serves real files as they are', () => {
    expect(resolve('/robots.txt')).toEqual({ kind: 'file', file: 'robots.txt', status: 200 })
    expect(resolve('/assets/index-abc.js')).toEqual({ kind: 'file', file: 'assets/index-abc.js', status: 200 })
  })

  it('gives a system without its own HTML the generic shell', () => {
    expect(resolve('/systems/newone')).toEqual({ kind: 'file', file: '_system.html', status: 200 })
  })

  it('answers a real 404 with the designed page for anything unknown: never index.html', () => {
    for (const pathname of ['/no-such-page', '/login', '/overview', '/systems/a/b', '/systems/UPPER', '/assets/missing.js', '/sitemap.xml', '/plans.html', '/index.html', '/404.html', '/404', '/index', '/_system', '/../etc/passwd', '/a//b', '/a\\b', 'plans']) {
      expect(resolve(pathname), pathname).toEqual({ kind: 'file', file: '404.html', status: 404 })
    }
  })

  it('redirects a trailing slash to the one address of the page', () => {
    expect(resolve('/plans/')).toEqual({ kind: 'redirect', location: '/plans' })
    expect(resolve('/systems/stark/')).toEqual({ kind: 'redirect', location: '/systems/stark' })
  })
})

describe('the example reverse proxy states the same rules', () => {
  const nginx = readFileSync(path.resolve(import.meta.dirname, '../../../infra/deployment/nginx.conf.example'), 'utf8')
    .split('\n')
    .filter((line) => !line.trim().startsWith('#'))
    .join('\n')

  it('has no fallback to index.html and sends the designed 404 page with a 404 status', () => {
    expect(nginx).not.toMatch(/try_files[^;]*\s\/index\.html;/)
    expect(nginx).toContain('error_page 404 /404.html;')
    expect(nginx).toMatch(/location \/ \{\s*try_files \$uri \$uri\.html =404;\s*\}/)
    expect(nginx).toMatch(/location = \/ \{\s*try_files \/index\.html =404;\s*\}/)
  })

  it('serves the generic shell for a system page without HTML, redirects trailing slashes and hides page files', () => {
    expect(nginx).toMatch(/location ~ \^\/systems\/\[a-z0-9\]\[a-z0-9_-\]\*\$ \{\s*try_files \$uri\.html \/_system\.html;\s*\}/)
    expect(nginx).toMatch(/location ~ \^\/\(\?!api\/\)\(\.\+\)\/\$ \{\s*return 301 \/\$1\$is_args\$args;\s*\}/)
    expect(nginx).toMatch(/location ~ \^\/\(\?!api\/\)\.\*\\\.html\$ \{\s*internal;\s*\}/)
    expect(nginx).toMatch(/location ~ \^\/\(index\|404\|_system\)\$ \{\s*return 404;\s*\}/)
  })

  it('marks the application, the 404 page, the shell and the API noindex in a header, and caches hashed assets for a year', () => {
    expect(nginx).toMatch(/~\^\/\(app\|404\|_system\)\\\.html\$\s+"noindex";/)
    expect(nginx).toMatch(/~\^\/api\/\s+"noindex";/)
    expect(nginx).toContain('add_header X-Robots-Tag $axor_robots always;')
    expect(nginx).toMatch(/~\^\/assets\/\s+"public, max-age=31536000, immutable";/)
    expect(nginx).toContain('gzip on;')
    // API answers are not compressed (BREACH): JSON stays out of gzip_types.
    expect(/gzip_types ([^;]+);/.exec(nginx)?.[1]).not.toContain('json')
  })

  it('compresses and caches the guide robot model, and gives it its own type (ADR-0058)', () => {
    // nginx does not know .glb by default: the type is set for /models/ only, and gzip_types matches it.
    expect(nginx).toMatch(/location \/models\/ \{\s*types \{ model\/gltf-binary glb; \}\s*try_files \$uri =404;\s*\}/)
    expect(/gzip_types ([^;]+);/.exec(nginx)?.[1]).toContain('model/gltf-binary')
    expect(nginx).toMatch(/~\^\/models\/\s+"public, max-age=86400";/)
  })
})
