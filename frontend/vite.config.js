import react from '@vitejs/plugin-react'
import { existsSync, copyFileSync, mkdirSync, createReadStream } from 'node:fs'
import { defineConfig, loadEnv } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
export default defineConfig(({ mode }) => {
  const mobile = mode === 'mobile'
  const apk = new URL('../mobile/release/Bhagirathi.apk', import.meta.url)
  const download = !mobile && existsSync(apk)
  if (process.env.VERCEL === '1' && !mobile && !download) {
    throw Error(
      'Include mobile/release/Bhagirathi.apk and use the repository root on Vercel.',
    )
  }
  const origin = mobile
    ? (process.env.VERCEL !== '1' && loadEnv(mode, process.cwd()).VITE_API_ORIGIN?.trim()) ||
      'https://bhagirathi-api.onrender.com'
    : ''
  if (
    origin &&
    (!origin.startsWith('https://') || new URL(origin).origin !== origin)
  ) {
    throw Error('Use an HTTPS API origin without a path or trailing slash')
  }
  return {
    build: { outDir: mobile ? 'dist-mobile' : 'dist' },
    define: {
      'import.meta.env.HAS_APK': JSON.stringify(download),
      'import.meta.env.VITE_API_ORIGIN': JSON.stringify(origin),
    },
    plugins: [
      react(),
      download && {
        name: 'android-download',
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            if (
              req.url?.split('?')[0] !== '/downloads/Bhagirathi.apk' ||
              !['GET', 'HEAD'].includes(req.method)
            )
              return next()
            res.setHeader(
              'Content-Type',
              'application/vnd.android.package-archive',
            )
            res.setHeader(
              'Content-Disposition',
              'attachment; filename="Bhagirathi.apk"',
            )
            res.setHeader('Cache-Control', 'no-cache')
            createReadStream(apk).on('error', next).pipe(res)
          })
        },
        writeBundle({ dir }) {
          mkdirSync(dir + '/downloads', { recursive: true })
          copyFileSync(apk, dir + '/downloads/Bhagirathi.apk')
        },
      },
      !mobile &&
        VitePWA({
          manifest: {
            name: 'Bhagirathi Notes',
            short_name: 'Bhagirathi',
            start_url: '/',
            scope: '/',
            display: 'standalone',
            background_color: '#ffffff',
            theme_color: '#782c41',
            icons: [192, 1254].map((size) => ({
              src: '/icon-' + size + '.png',
              sizes: size + 'x' + size,
              type: 'image/png',
            })),
          },
          workbox: {
            globPatterns: ['**/*.{html,css,js,png,woff2}'],
            navigateFallbackDenylist: [/^\/api/, /^\/downloads\//, /^\/mobile-updates\//],
          },
        }),
    ],
    server: { proxy: { '/api': 'http://127.0.0.1:4000' } },
    preview: { proxy: { '/api': 'http://127.0.0.1:4000' } },
  }
})
