import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'
import { buildCsp, linkedSystemOrigins } from './src/lib/csp.ts'

// Adds the Content Security Policy to the built HTML pages only (index.html = the public site,
// app.html = the application, ADR-0055). The dev server needs inline
// scripts for hot reload, so it is left alone (ADR-0014).
function contentSecurityPolicy(formOrigins: readonly string[]): Plugin {
  return {
    name: 'axor-content-security-policy',
    apply: 'build',
    transformIndexHtml() {
      return [
        {
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: buildCsp(formOrigins) },
          injectTo: 'head-prepend',
        },
      ]
    },
  }
}

// The dev server answers the same addresses as production (ADR-0055): /app is the application page;
// every other path without a file extension falls back to index.html (Vite's own behaviour), where
// the public site shows the page or its 404. Only the status code differs: dev never answers 404.
function applicationPage(): Plugin {
  return {
    name: 'axor-application-page',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url !== undefined && /^\/app(\?.*)?$/.test(req.url)) req.url = `/app.html${req.url.slice(4)}`
        next()
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    contentSecurityPolicy(
      linkedSystemOrigins(loadEnv(mode, process.cwd(), 'VITE_').VITE_LINKED_SYSTEM_ORIGINS, mode === 'production'),
    ),
    applicationPage(),
  ],
  // Two pages (ADR-0055): index.html is the public marketing site, prerendered per route after the
  // build by scripts/prerender.mjs; app.html is the application (sign-in, company and platform
  // dashboards), served at /app, always noindex.
  build: { rollupOptions: { input: { index: 'index.html', app: 'app.html' } } },
  server: {
    // WEB_ORIGIN في الباك الافتراضي http://localhost:5173، فالبورت ثابت.
    port: 5173,
    strictPort: true,
    // نفس الأصل (same-origin): كوكي الـ refresh بيشتغل (SameSite=Strict) ومفيش CORS في التطوير.
    proxy: {
      '/api': { target: 'http://127.0.0.1:4000', changeOrigin: false },
    },
  },
  test: { environment: 'node', include: ['src/**/*.test.ts', 'src/**/*.test.tsx'] },
}))
