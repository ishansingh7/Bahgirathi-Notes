import { native } from './storage.js'
const base = (native ? import.meta.env.VITE_API_ORIGIN || '' : '') + '/api/'
let access, refreshing
export const owner = localStorage.getItem('account') || 'guest'
export const deviceId = localStorage.getItem('device') || crypto.randomUUID()
localStorage.setItem('device', deviceId)
window.addEventListener('storage', (e) => {
  if (e.key === 'account' || !e.key) location.reload()
})
async function secure() {
  return (await import('@aparajita/capacitor-secure-storage')).SecureStorage
}
async function credentials() {
  return native ? { refresh: await (await secure()).get('refresh') } : {}
}
async function accept(result) {
  if (native) await (await secure()).set('refresh', result.refresh)
  access = result.access
}
export async function login(username, password, onLogin) {
  const result = await api('auth/login', {
    username,
    password,
    deviceId,
    native,
    name: navigator.platform || 'Browser',
  })
  await accept(result)
  if (result.fullName)
    localStorage.setItem('fullName:' + result.userId, result.fullName)
  sessionStorage.removeItem('welcomed:' + result.userId)
  localStorage.setItem(
    'username:' + result.userId,
    username.trim().toLowerCase(),
  )
  try {
    await onLogin?.(result.userId)
  } catch {
    sessionStorage.setItem(
      'importWarning',
      'Some guest notes could not be moved. Retry in Backup & sync.',
    )
  }
  localStorage.setItem('account', result.userId)
  location.reload()
}
export async function logout(deleted = false) {
  if (!deleted) await api('auth/logout', await credentials())
  if (native) await (await secure()).remove('refresh')
  localStorage.removeItem('account')
  localStorage.removeItem('username:' + owner)
  localStorage.removeItem('fullName:' + owner)
  location.reload()
}
export const locked = (name, fn) =>
  navigator.locks ? navigator.locks.request(name, fn) : fn()
async function refresh() {
  if (!refreshing)
    refreshing = locked('account-refresh', async () => {
      const result = await api('auth/refresh', await credentials())
      if (result.userId !== owner)
        throw Error('Account changed. Reopen the app.')
      await accept(result)
    }).finally(() => {
      refreshing = null
    })
  await refreshing
}
export async function api(
  path,
  body,
  method = body ? 'POST' : 'GET',
  retry = true,
  key,
) {
  const personal = !path.startsWith('auth/') || path === 'auth/me'
  if (personal && !access) await refresh()
  const headers = {}
  if (personal) headers.Authorization = 'Bearer ' + access
  if (key) {
    headers['X-Checksum'] = key
    headers['Content-Type'] = 'application/octet-stream'
  } else if (body) headers['Content-Type'] = 'application/json'
  const response = await fetch(base + path, {
    headers,
    method,
    body: key ? body : JSON.stringify(body),
    credentials: native ? 'omit' : 'include',
    signal: AbortSignal.timeout(60000),
  })
  if (response.status === 401 && retry && personal) {
    await refresh()
    return api(path, body, method, false, key)
  }
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    if (response.status === 403 && error.error === 'Invalid origin.') {
      throw Object.assign(
        Error(
          'This address is not approved for sign-in. Open the production site or ask the site owner to check APP_ORIGIN for ' +
            location.origin + '.',
        ),
        { status: 403 },
      )
    }
    throw Object.assign(
      Error(error.error || 'Cloud request failed (' + response.status + ').'),
      { status: response.status },
    )
  }
  if (response.status === 204 || method === 'HEAD') return
  return response.headers.get('Content-Type')?.startsWith('image/')
    ? response.blob()
    : response.json()
}
