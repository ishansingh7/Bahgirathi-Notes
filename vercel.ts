// Run Vercel from the repository root so Vite can package the signed APK.
const origin = process.env.RENDER_API_ORIGIN?.trim().replace(/\/$/, '')
if (
  !origin ||
  !URL.canParse(origin) ||
  new URL(origin).origin !== origin ||
  !origin.startsWith('https://')
) {
  throw new Error('Set RENDER_API_ORIGIN to the HTTPS Render URL without /api.')
}

// Keep the whole rule dynamic so import-time parsing cannot pick up only source.
function apiRewrites(apiOrigin: string) {
  return [{ source: '/api/:path*', destination: apiOrigin + '/api/:path*' }]
}

export const config = {
  framework: null,
  installCommand: 'npm ci --prefix frontend --include=dev',
  buildCommand: 'npm run build:web',
  outputDirectory: 'frontend/dist',
  rewrites: apiRewrites(origin),
  headers: [
    {
      source: '/mobile-updates/:path*',
      headers: [
        { key: 'Access-Control-Allow-Origin', value: 'https://localhost' },
        { key: 'Cache-Control', value: 'no-store' },
      ],
    },
    {
      source: '/downloads/Bhagirathi.apk',
      headers: [
        {
          key: 'Content-Type',
          value: 'application/vnd.android.package-archive',
        },
        {
          key: 'Content-Disposition',
          value: 'attachment; filename="Bhagirathi.apk"',
        },
        { key: 'Cache-Control', value: 'no-cache' },
      ],
    },
    {
      source: '/sw.js',
      headers: [{ key: 'Cache-Control', value: 'no-cache' }],
    },
  ],
}
