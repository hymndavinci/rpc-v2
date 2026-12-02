import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const apiTarget =
  process.env.VITE_API_TARGET || `http://127.0.0.1:${process.env.PORT || 2105}`

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          const normalized = id.replace(/\\/g, '/')
          if (!normalized.includes('/node_modules/')) return
          if (
            normalized.includes('/node_modules/react/') ||
            normalized.includes('/node_modules/react-dom/') ||
            normalized.includes('/node_modules/react-router-dom/') ||
            normalized.includes('/node_modules/react-router/') ||
            normalized.includes('/node_modules/scheduler/')
          ) {
            return 'vendor-react'
          }
          if (normalized.includes('/node_modules/@tanstack/react-query/')) {
            return 'vendor-query'
          }
          if (normalized.includes('/node_modules/@heroui/')) {
            return 'vendor-heroui'
          }
          if (normalized.includes('/node_modules/recharts/')) {
            return 'vendor-recharts'
          }
        },
      },
    },
  },
  server: {
    proxy: {
      '/api': apiTarget,
      '/uploads': apiTarget,
      '/worker-api': apiTarget,
    },
  },
})
