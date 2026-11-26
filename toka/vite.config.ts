/// <reference types="vitest" />
// vitest/config re-exports vite's defineConfig but extends UserConfig with
// a `test` field — using this entry point is the supported way to keep
// type-checking happy when the same file configures Vite + Vitest.
import { defineConfig } from 'vitest/config'
import path from 'path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { ViteImageOptimizer } from 'vite-plugin-image-optimizer'
import { VitePWA } from 'vite-plugin-pwa'

const buildMinifier = process.env.BUILD_MINIFY === 'terser' ? 'terser' : 'esbuild'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    ViteImageOptimizer({
      png: { quality: 80 },
      jpg: { quality: 80 },
      jpeg: { quality: 80 },
      webp: { lossless: false, quality: 80 },
      logStats: true,
    }),
    // PWA — Service Worker para o Portal do Cliente (/portal)
    // Estratégia: NetworkFirst para navegação, CacheFirst para assets estáticos.
    // Apenas ativo em builds de produção (não interfere no dev server).
    VitePWA({
      registerType: 'autoUpdate',
      // Arquivo gerado automaticamente pelo plugin (workbox-powered)
      filename: 'sw.js',
      // Inclui apenas assets estáticos do build no precache
      includeAssets: ['favicon.ico', 'icon-192x192.png', 'icon-512x512.png', 'apple-touch-icon.png'],
      manifest: {
        name: 'Suitee — Portal do Cliente',
        short_name: 'Suitee Portal',
        description: 'Portal de acesso do inquilino: boletos, documentos e comunicados',
        start_url: '/portal',
        scope: '/portal',
        display: 'standalone',
        background_color: '#f8fafc',
        theme_color: '#4f46e5',
        icons: [
          { src: '/icon-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: {
        // Exclui do precache workers pesados (superdoc, docx, PDF.js) que ultrapassam
        // qualquer limite razoável (16 MB, 8.6 MB) — esses assets são servidos via
        // CacheFirst em runtimeCaching quando o usuário realmente os acessa.
        // O padrão default inclui todos os assets do build; aqui restringimos ao
        // subconjunto leve da SPA (HTML, CSS, ícones, chunks de código da app).
        globPatterns: [
          // HTML e CSS da app
          '**/*.{html,css}',
          // Chunks JS leves (< 2 MiB) — workers pesados do editor são excluídos
          // via globIgnores abaixo
          '**/*.{js,mjs}',
          // Assets estáticos pequenos
          '**/*.{png,jpg,jpeg,webp,svg,ico,woff,woff2}',
        ],
        globIgnores: [
          // Workers pesados do superdoc/docx/PDF.js — são grandes demais para
          // precache (8–16 MB cada). O CacheFirst em runtimeCaching os cobre.
          '**/*worker*',
          '**/*-worker-*',
          '**/*.worker.*',
          '**/docx-engine*',
          '**/superdoc*',
          '**/pdf*',
          '**/pdf.worker*',
        ],
        // NetworkFirst para rotas de navegação (HTML) — garante dados frescos quando online
        navigateFallback: '/portal',
        navigateFallbackDenylist: [
          /^\/api\//,       // Nunca intercepta chamadas à API
          /^\/uploads\//,   // Assets de mídia servidos pelo backend
          /^\/__/,          // Rotas internas do Vite/HMR
        ],
        runtimeCaching: [
          {
            // API do portal — NetworkFirst com fallback em cache por 5min
            urlPattern: /^https?:\/\/[^/]+\/api\/v1\/portal\//,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'suitee-portal-api',
              networkTimeoutSeconds: 5,
              expiration: { maxEntries: 50, maxAgeSeconds: 300 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Assets estáticos (JS, CSS, fontes) — CacheFirst com longa TTL
            urlPattern: /\.(?:js|css|woff2?|ttf|otf)$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'suitee-static-assets',
              expiration: { maxEntries: 100, maxAgeSeconds: 60 * 60 * 24 * 30 }, // 30 dias
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Imagens — CacheFirst com 7 dias
            urlPattern: /\.(?:png|jpg|jpeg|webp|svg|gif|ico)$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'suitee-images',
              expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 7 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
      devOptions: {
        // Habilitar no dev só para inspeção manual no DevTools (desligado por padrão)
        enabled: false,
      },
    }),
  ],
  server: {
    proxy: {
      '/api/v1/ai': {
        target: 'http://localhost:8092',
        changeOrigin: true,
        secure: false,
      },
      '/api/v1': {
        target: 'http://localhost:8080',
        changeOrigin: true,
        secure: false,
      },
      // Keep legacy uploads on the same local path used by nginx.conf:
      // Vite -> gateway -> toca-comm (/uploads).
      '/uploads': {
        target: 'http://localhost:8080',
        changeOrigin: true,
        secure: false,
      },
    },
  },
  resolve: {
    alias: {
      // Alias @ to the src directory
      '@': path.resolve(__dirname, './src'),
    },
    // dedupe: ['yjs', 'konva'],
  },
  build: {
    // Ensure clean builds
    manifest: true,
    // Let the bundler isolate dependencies of lazy routes. Grouping all editor
    // and PDF modules manually also pulled their shared helpers into the entry.
    // Sometimes build cache is corrupted
    minify: buildMinifier,
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/setupTests.ts',
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    exclude: ['e2e/**', 'node_modules/**'],
    // Timeout global elevado para evitar flakiness com motion/react em jsdom
    testTimeout: 15000,
    hookTimeout: 10000,
  },
  assetsInclude: ['**/*.svg', '**/*.csv'],
})
