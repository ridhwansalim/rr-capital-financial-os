import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

export default defineConfig({
  server: {
    watch: {
      // APK packaging and saved QA artifacts must not reload the live web previews.
      ignored: ['**/android/**', '**/dist/**', '**/.ota-web-bundle/**', '**/design-backups/**', '**/.qa-checkpoints/**', '**/test-results/**', '**/playwright-report/**'],
    },
  },
  plugins: [
    tailwindcss(),
    react(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
      injectManifest: { globIgnores: ['android/**'] },
      registerType: 'prompt',
      // Registration is explicit through ReloadPrompt and is mounted only for
      // browser/PWA runtimes. Never inject a global SW registrar into APK HTML.
      injectRegister: false,
      devOptions: {
        enabled: true,
        type: 'module'
      },
      includeAssets: [
        'rr-favicon.svg',
        'rr-favicon-192.png',
        'rr-favicon-512.png',
        'android-icons/rr-capital-icon-512.png',
        'rr-pwa-icon-192.png',
        'rr-logo.svg',
        'favicon.ico',
      ],
      manifest: {
        name: 'RR Capital',
        short_name: 'RR Capital',
        description: 'Advanced Wealth Management OS',
        theme_color: '#0A1128',
        background_color: '#0A1128',
        display: 'standalone',
        icons: [
          {
            src: '/rr-pwa-icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/android-icons/rr-capital-icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/android-icons/rr-capital-icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ],
        share_target: {
          action: '/_share-target',
          method: 'POST',
          enctype: 'multipart/form-data',
          params: {
            title: 'title',
            text: 'text',
            url: 'url',
            files: [
              {
                name: 'image',
                accept: ['image/*']
              }
            ]
          }
        }
      } as any
    })
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
})
