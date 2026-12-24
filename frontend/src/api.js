import { clearDeviceReminders } from './deviceReminders.js'
import { apiBase as base, native } from './platform.js'
let access, refreshing
export const owner = localStorage.getItem('account') || 'guest'
export const deviceId = localStorage.getItem('device') || crypto.randomUUID()
localStorage.setItem('device', deviceId)
window.addEventListener('storage', (e) => {
  if (e.key === 'account' || !e.key) location.reload()
})
// Resolve the module, never the Capacitor proxy. The proxy synthesizes a
// "then" method, so returning it from an async function stalls the caller.
const secureModule = () => import('@aparajita/capacitor-secure-storage')
async function credentials() {
  if (!native) return {}
  const { SecureStorage } = await secureModule()
  return { refresh: await SecureStorage.get('refresh') }
}
async function accept(result, signal) {
  if (native) {
    const { SecureStorage } = await secureModule()
    if (signal?.aborted) throw signal.reason
    await SecureStorage.set('refresh', result.refresh)
    if (signal?.aborted) throw signal.reason
  }
  access = result.access
}
let warming
export function prepareLogin() {
  if (!navigator.onLine || warming) return
  if (native) secureModule().catch(() => {})
  warming = fetch(base + 'health', {
    credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(12000),
  }).catch(() => {}).finally(() => { warming = undefined })
}

export async function login(username, password, onLogin, { signal, onVerified } = {}) {
  const result = await api('auth/login', {
    username,
    password,
    deviceId,
    native,
    name: navigator.platform || 'Browser',
  }, 'POST', false, undefined, signal)
  if (signal?.aborted) throw signal.reason
  onVerified?.()
  if (native) {
    let timer
    const session = new AbortController()
    try {
      await Promise.race([
        accept(result, session.signal),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(Error('Session storage timed out.')), 12000)
        }),
      ])
    } catch {
      session.abort()
      // Revoke the new session if the device could not persist it.
      void api('auth/logout', { refresh: result.refresh }).catch(() => {})
      throw Error('Could not save your session securely. Reopen Bhagirathi and try again.')
    } finally {
      clearTimeout(timer)
    }
  } else await accept(result)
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
  if (native) await clearDeviceReminders()
  localStorage.setItem('account', result.userId)
  location.reload()
}
export async function logout(deleted = false) {
  if (!deleted) await api('auth/logout', await credentials())
  if (native) {
    const { SecureStorage } = await secureModule()
    await clearDeviceReminders()
    await SecureStorage.remove('refresh')
  }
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
  signal,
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
    signal: signal ?? AbortSignal.timeout(60000),
    cache: 'no-store',
  })
  if (response.status === 401 && retry && personal) {
    await refresh()
    return api(path, body, method, false, key, signal)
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
      { status: response.status, missingImage: error.missingImage },
    )
  }
  if (response.status === 204 || method === 'HEAD') return
  return response.headers.get('Content-Type')?.startsWith('image/')
    ? response.blob()
    : response.json()
}
