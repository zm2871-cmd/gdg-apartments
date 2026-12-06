import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const target = loadEnv(mode, process.cwd(), 'HEARTHSTONE_').HEARTHSTONE_DEV_API_TARGET
  const embedded = process.env.HEARTHSTONE_EMBEDDED_BUILD === '1'
  return {
    plugins: [react()],
    define: {
      'import.meta.env.VITE_EMBEDDED_COOKIE_AUTH': JSON.stringify(embedded ? '1' : '0'),
    },
    base: embedded ? '/hearthstone/' : '/',
    build: embedded ? { outDir: '../public/hearthstone', emptyOutDir: true } : undefined,
    server: target ? {
      proxy: {
        '/api': { target, changeOrigin: false },
        '^/auth/callback(?!.*[?&]flow=browser(?:&|$))': { target, changeOrigin: false },
      },
    } : undefined,
  }
})
