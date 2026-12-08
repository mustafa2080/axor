import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The Node bundle the prerender script runs after the client build (ADR-0055):
//   vite build -c vite.prerender.config.ts   ->  dist-ssr/prerender.js
// It renders the public pages to HTML at build time (scripts/prerender.mjs). It is never deployed:
// dist-ssr/ is outside dist/ and ignored by git. The same VITE_SITE_* settings as the client build
// are baked in, so the HTML and the browser agree on the origin and the indexing switch.
export default defineConfig({
  plugins: [react()],
  build: {
    ssr: 'src/prerender.ts',
    outDir: 'dist-ssr',
    emptyOutDir: true,
    copyPublicDir: false,
  },
  // React is bundled in, so the script needs nothing from node_modules at run time.
  ssr: { noExternal: true },
})
