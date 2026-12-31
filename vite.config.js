import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

const PRODUCTION_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://cyberjapandata.gsi.go.jp",
  "connect-src 'self' https: http://localhost:* http://127.0.0.1:* blob: data:",
  "font-src 'self' data:",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ') + ';';

const productionCspPlugin = () => ({
  name: 'production-csp-meta',
  transformIndexHtml(html, ctx) {
    if (ctx.server) return html;
    return [
      {
        tag: 'meta',
        attrs: {
          'http-equiv': 'Content-Security-Policy',
          content: PRODUCTION_CSP,
        },
        injectTo: 'head-prepend',
      },
    ];
  },
});

export default defineConfig({
  base: '/hoanrin-hanrei-sakuzu/',
  plugins: [
    productionCspPlugin(),
    tailwindcss(),
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      devOptions: {
        enabled: true
      },
      manifest: {
        name: '保安林凡例作図ツール',
        short_name: '凡例作図',
        description: '法務省地図XMLやKMLから保安林の凡例を作図するツール',
        theme_color: '#4f46e5',
        icons: [
          {
            src: 'favicon.svg',
            sizes: '192x192 512x512',
            type: 'image/svg+xml',
            purpose: 'any maskable'
          }
        ]
      }
    })
  ],
})
