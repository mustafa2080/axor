/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildCsp, buildCspHeader, linkedSystemOrigins } from './csp.ts'
import { IMAGE_HOSTS } from './home-content.ts'

// Two things keep the strict policy in csp.ts honest (ADR-0014): the policy itself must stay strict,
// and the source must never need anything it forbids (inline style, inline script, raw HTML).

const srcDir = path.resolve(import.meta.dirname, '..')
const appDir = path.resolve(srcDir, '..')

function sourceFiles(extensions: string[]): string[] {
  return readdirSync(srcDir, { recursive: true, encoding: 'utf8' })
    .map((file) => file.split(path.sep).join('/'))
    .filter((file) => extensions.some((ext) => file.endsWith(ext)) && !file.includes('.test.'))
}

// Comments are removed so that prose like "never use innerHTML" cannot trip a rule.
function code(file: string): string {
  return readFileSync(path.join(srcDir, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1')
}

describe('linked system origins in form-action (ADR-0063)', () => {
  it('adds only the configured origins to form-action, nowhere else', () => {
    const policy = buildCsp(['https://caprina.example.com'])
    expect(policy).toContain("form-action 'self' https://caprina.example.com;")
    expect(policy.split('https://caprina.example.com')).toHaveLength(2)
    expect(buildCsp()).toContain("form-action 'self';")
  })

  it('accepts exact https origins, and http://localhost outside production only', () => {
    expect(linkedSystemOrigins(undefined, true)).toEqual([])
    expect(linkedSystemOrigins(' https://a.example.com , https://b.example.com:8443 ', true)).toEqual([
      'https://a.example.com',
      'https://b.example.com:8443',
    ])
    expect(linkedSystemOrigins('http://localhost:8000', false)).toEqual(['http://localhost:8000'])
    for (const bad of ['http://localhost:8000', 'http://a.example.com', 'https://a.example.com/path', 'https://*.example.com', "'unsafe-inline'"]) {
      expect(() => linkedSystemOrigins(bad, true), bad).toThrow(/VITE_LINKED_SYSTEM_ORIGINS/)
    }
  })
})

describe('Content Security Policy', () => {
  const directives = new Map(
    buildCsp()
      .split('; ')
      .map((part) => {
        const [name = '', ...sources] = part.split(' ')
        return [name, sources] as const
      }),
  )

  it('denies everything by default and allows scripts only from the same origin', () => {
    expect(directives.get('default-src')).toEqual(["'none'"])
    expect(directives.get('script-src')).toEqual(["'self'"])
    expect(directives.get('object-src')).toEqual(["'none'"])
    expect(directives.get('base-uri')).toEqual(["'none'"])
  })

  it('never allows unsafe-inline, unsafe-eval, wildcards or remote origins outside img-src', () => {
    for (const [name, sources] of directives) {
      if (name === 'img-src') continue
      expect(sources.join(' '), name).not.toMatch(/unsafe-|\*|https?:|\/\//)
    }
    expect(buildCspHeader()).not.toMatch(/unsafe-|\*/)
  })

  it('lets img-src load only https images from the fixed host list, and nothing else remote', () => {
    const remote = (directives.get('img-src') ?? []).filter((source) => source !== "'self'" && source !== 'data:')
    expect(remote).toEqual(IMAGE_HOSTS.map((host) => `https://${host}`))
    for (const source of remote) expect(source).toMatch(/^https:\/\/[a-z0-9.-]+$/)
  })

  it('uses the same image hosts as the API, which checks them when content is saved', () => {
    const backend = readFileSync(
      path.resolve(appDir, '../backend/src/modules/site/home-content.ts'),
      'utf8',
    )
    const list = backend.match(/IMAGE_HOSTS\s*=\s*\[([^\]]*)\]/)?.[1] ?? ''
    const hosts = [...list.matchAll(/'([^']+)'/g)].map((match) => match[1])
    expect(hosts.length).toBeGreaterThan(0)
    expect(hosts).toEqual([...IMAGE_HOSTS])
  })

  it('keeps frame-ancestors only in the header form, where it works', () => {
    expect(buildCsp()).not.toContain('frame-ancestors')
    expect(buildCspHeader()).toContain("frame-ancestors 'none'")
  })
})

describe('source stays compatible with the policy and free of raw HTML', () => {
  it('finds the source files, so the checks below are not vacuous', () => {
    expect(sourceFiles(['.tsx']).length).toBeGreaterThanOrEqual(10)
    expect(sourceFiles(['.ts', '.tsx']).length).toBeGreaterThanOrEqual(30)
  })

  it('never writes raw HTML or runs strings as code', () => {
    const forbidden =
      /dangerouslySetInnerHTML|\.innerHTML|\.outerHTML|insertAdjacentHTML|document\.write|\beval\s*\(|new\s+Function\b|javascript:/
    for (const file of sourceFiles(['.ts', '.tsx'])) {
      expect(code(file), `${file} uses raw HTML or runs a string as code`).not.toMatch(forbidden)
    }
  })

  it('never uses inline styles or a style element (style-src is self only)', () => {
    for (const file of sourceFiles(['.tsx'])) {
      expect(code(file), `${file} uses an inline style`).not.toMatch(/\sstyle\s*=|<style\b/)
    }
  })

  it('has no inline script, style or event handler in index.html', () => {
    const html = readFileSync(path.join(appDir, 'index.html'), 'utf8')
    for (const script of html.matchAll(/<script\b([^>]*)>/gi)) {
      expect(script[1], 'inline <script> in index.html').toMatch(/\bsrc=/)
    }
    expect(html).not.toMatch(/<style\b|\sstyle\s*=|\son[a-z]+\s*=/i)
  })

  it('tells the browser never to send a Referer from the page', () => {
    const html = readFileSync(path.join(appDir, 'index.html'), 'utf8')
    expect(html).toMatch(/<meta\s+name="referrer"\s+content="no-referrer"\s*\/?>/i)
  })
})

describe('the example reverse proxy (infra/deployment)', () => {
  const deployDir = path.resolve(appDir, '..', 'infra', 'deployment')
  const nginx = readFileSync(path.join(deployDir, 'nginx.conf.example'), 'utf8')
  const proxy = readFileSync(path.join(deployDir, 'axor-proxy.conf.example'), 'utf8')
  // Comment lines out, so prose cannot satisfy a rule.
  const active = (text: string) =>
    text
      .split('\n')
      .filter((line) => !line.trim().startsWith('#'))
      .join('\n')

  it('sends exactly the policy the build uses, as a real header with frame-ancestors', () => {
    expect(active(nginx)).toContain(`default     "${buildCspHeader()}";`)
    expect(active(nginx)).toContain('add_header Content-Security-Policy $axor_csp always;')
  })

  it('sets the other security headers once, at server level, and hides the nginx version', () => {
    const text = active(nginx)
    expect(text).toContain('server_tokens off;')
    expect(text).toMatch(/add_header Strict-Transport-Security "max-age=\d+" always;/)
    expect(text).toContain('add_header X-Content-Type-Options "nosniff" always;')
    expect(text).toContain('add_header Referrer-Policy "strict-origin-when-cross-origin" always;')
    // add_header inside a location would silently drop every header set at server level.
    for (const block of text.matchAll(/location [^{]+\{([^}]*)\}/g)) {
      expect(block[1]).not.toContain('add_header')
    }
  })

  it('overwrites every forwarded header and never repeats a request that may have run', () => {
    const text = active(proxy)
    expect(text).toContain('proxy_set_header X-Forwarded-For $remote_addr;')
    expect(text).toContain('proxy_set_header X-Forwarded-Host $host;')
    expect(text).toContain('proxy_set_header X-Forwarded-Proto $scheme;')
    expect(text).not.toContain('$proxy_add_x_forwarded_for')
    const retry = /proxy_next_upstream ([^;]+);/.exec(text)?.[1] ?? ''
    expect(retry.split(/\s+/).sort()).toEqual(['error', 'http_503'])
    expect(text).not.toContain('non_idempotent')
  })

  it('keeps readiness off the internet and gives the auth routes their own lower limit', () => {
    const text = active(nginx)
    expect(text).toMatch(/location = \/api\/v1\/health\/ready \{[^}]*deny all;/)
    expect(text).toMatch(/limit_req_zone \$binary_remote_addr zone=axor_auth_rl:\d+m rate=2r\/s;/)
    expect(text).toMatch(/location \/api\/v1\/auth\/ \{[^}]*limit_req zone=axor_auth_rl /)
  })
})
