import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// ورقة الأنماط للمراجعة (ADR-0046): build منفصل في dist-styleguide/، عمره ما يدخل dist/ بتاع الإنتاج.
// التشغيل: `pnpm styleguide <outDir>` (بيبني وياخد اللقطات بـ scripts/styleguide-shots.mjs).
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist-styleguide',
    emptyOutDir: true,
    rollupOptions: { input: 'styleguide.html' },
  },
})
