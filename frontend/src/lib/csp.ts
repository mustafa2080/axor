// Content Security Policy for the built single-page app (ADR-0014).
//
// The app is plain React: every value is rendered as text, there is no inline script or style, and
// all assets are bundled by Vite and served from the same origin as the API. So the policy can be
// strict and still allow everything the app needs. The one exception is photos on the home page,
// which staff pick from the dashboard (ADR-0027): `img-src` also allows https images from a short
// fixed list of hosts. That list is the same one the API enforces when content is saved, and
// csp.test.ts keeps the two identical. Nothing else (script, style, font, connect) leaves the origin.
//
// It is injected into dist/index.html as a <meta> tag at build time only (vite.config.ts), because
// the dev server needs inline scripts for hot reload. A <meta> CSP cannot carry frame-ancestors,
// report-uri or sandbox: whoever serves dist/ should also send this same policy as a real response
// header, plus `frame-ancestors 'none'`.

import { IMAGE_HOSTS } from './home-content.ts'

/**
 * Linked systems (ADR-0063): "افتح النظام" posts a one-time code to the system in a form, so
 * `form-action` must name each system's origin. They come from VITE_LINKED_SYSTEM_ORIGINS at build
 * time, a comma list of exact origins: https only in production, http://localhost also elsewhere.
 */
export function linkedSystemOrigins(raw: string | undefined, production: boolean): string[] {
  const origins = (raw ?? '').split(',').map((part) => part.trim()).filter((part) => part !== '')
  for (const origin of origins) {
    const https = /^https:\/\/[a-z0-9.-]+(:\d{1,5})?$/.test(origin)
    const local = !production && /^http:\/\/localhost(:\d{1,5})?$/.test(origin)
    if (!https && !local) throw new Error(`VITE_LINKED_SYSTEM_ORIGINS: not an allowed origin: ${origin}`)
  }
  return origins
}

function directives(formOrigins: readonly string[]): ReadonlyArray<readonly [string, readonly string[]]> {
  return [
  ['default-src', ["'none'"]],
  ['script-src', ["'self'"]],
  ['style-src', ["'self'"]],
  ['font-src', ["'self'"]],
  // data: is for the one inline SVG chevron in index.css.
  ['img-src', ["'self'", 'data:', ...IMAGE_HOSTS.map((host) => `https://${host}`)]],
  ['connect-src', ["'self'"]],
  ['base-uri', ["'none'"]],
  ['form-action', ["'self'", ...formOrigins]],
  ['object-src', ["'none'"]],
  ]
}

/** The policy as one header-style string: `default-src 'none'; script-src 'self'; ...`. */
export function buildCsp(formOrigins: readonly string[] = []): string {
  return directives(formOrigins).map(([name, sources]) => `${name} ${sources.join(' ')}`).join('; ')
}

/** The same policy, with the one directive that only works as a header added. */
export function buildCspHeader(formOrigins: readonly string[] = []): string {
  return `${buildCsp(formOrigins)}; frame-ancestors 'none'`
}
