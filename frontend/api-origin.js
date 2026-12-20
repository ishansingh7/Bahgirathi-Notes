// Public endpoint shared by Vercel's rewrite and the Android bundle.
export function apiOrigin(value, name = 'RENDER_API_ORIGIN') {
  const input = value?.trim() || 'https://bhagirathi-api.onrender.com'
  const origin = input.replace(/(?:\/api)?\/?$/, '')
  if (
    !origin.startsWith('https://') ||
    !URL.canParse(origin) ||
    new URL(origin).origin !== origin
  ) {
    throw new Error(`Set ${name} to an HTTPS origin without credentials, paths or query parameters.`)
  }
  return origin
}
