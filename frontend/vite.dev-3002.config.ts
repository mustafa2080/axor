// Local-only dev config: web on 3002, proxying /api to the API on 8000. Not committed (see .git/info/exclude).
import { mergeConfig } from 'vite'
import base from './vite.config.ts'

export default mergeConfig(base, {
  server: {
    port: 3002,
    strictPort: true,
    proxy: { '/api': { target: 'http://127.0.0.1:8000', changeOrigin: false } },
  },
})
