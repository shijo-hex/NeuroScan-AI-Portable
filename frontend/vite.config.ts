import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
export default defineConfig({
  plugins: [react(), tailwind()],
  server: {
    host: 'localhost',
    port: 5173,
    strictPort: true,
    fs: {
      strict: true,
      allow: [process.cwd()],
      deny: ['.env*', '**/.git/**', '**/.tools/**'],
    },
  },
  build: {
    rollupOptions: { output: { manualChunks: { motion: ['motion/react'] } } },
  },
  test: { environment: 'jsdom', include: ['tests/*.test.tsx'] },
})
