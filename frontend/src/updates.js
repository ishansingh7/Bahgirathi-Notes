import { nativeVersion } from './update-version.js'

const source = 'https://bahgirathi-notes-4fc9-chi.vercel.app/mobile-updates/'
const staged = 'update:staged:' + nativeVersion
const attempted = 'update:attempted:' + nativeVersion

export async function activate(updater, storage) {
  const pending = storage.getItem(staged)
  if (!pending) return
  storage.removeItem(staged)
  const { id, version } = JSON.parse(pending)
  const current = await updater.current()
  if (current.bundle.id === id) return
  // Don't retry a broken release after the native plugin rolls it back.
  storage.setItem(attempted, version)
  await updater.set({ id })
}

export async function stage(updater, storage, request) {
  if (storage.getItem(staged)) return
  const response = await request(source + 'latest.json', {
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) return
  const release = await response.json()
  const { checksum } = release
  if (release.nativeVersion !== nativeVersion || typeof checksum !== 'string' ||
      !/^[a-f0-9]{64}$/.test(checksum)) return
  const version = nativeVersion + '-web.' + checksum
  const { bundle } = await updater.current()
  if (bundle.version === version || storage.getItem(attempted) === version) return
  const result = await updater.download({ url: source + checksum + '.zip', version, checksum })
  if (result.checksum !== checksum || result.version !== version) return
  storage.setItem(staged, JSON.stringify({ id: result.id, version }))
}

let plugin
export async function beforeLaunch() {
  const { CapacitorUpdater } = await import('@capgo/capacitor-updater')
  plugin = CapacitorUpdater
  if ((await plugin.getBuiltinVersion()).version === nativeVersion)
    await activate(plugin, localStorage)
}

export function checkForUpdates() {
  let checking = false
  async function check() {
    if (document.hidden || !navigator.onLine || checking) return
    checking = true
    try {
      if (plugin) {
        if ((await plugin.getBuiltinVersion()).version === nativeVersion)
          await stage(plugin, localStorage, fetch)
      } else if (navigator.serviceWorker) {
        await (await navigator.serviceWorker.getRegistration())?.update()
      }
    } catch {
      // Stay on the working version offline or during an interrupted deployment.
    } finally {
      checking = false
    }
  }
  if (plugin) plugin.notifyAppReady().then(check).catch(console.warn)
  else check()
  const timer = setInterval(check, 30 * 60 * 1000)
  window.addEventListener('online', check)
  document.addEventListener('visibilitychange', check)
  return () => {
    clearInterval(timer)
    window.removeEventListener('online', check)
    document.removeEventListener('visibilitychange', check)
  }
}
