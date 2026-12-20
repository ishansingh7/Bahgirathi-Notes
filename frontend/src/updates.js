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
  const pending = JSON.parse(storage.getItem(staged) || 'null')
  const response = await request(source + 'latest.json', {
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) return
  const release = await response.json()
  const { checksum } = release
  if (release.nativeVersion !== nativeVersion || typeof checksum !== 'string' ||
      !/^[a-f0-9]{64}$/.test(checksum)) return
  const version = nativeVersion + '-web.' + checksum
  if (pending?.version === version) return
  const { bundle } = await updater.current()
  if (bundle.version === version || storage.getItem(attempted) === version) {
    if (pending) storage.removeItem(staged)
    return
  }
  const result = await updater.download({ url: source + checksum + '.zip', version, checksum })
  if (result.checksum !== checksum || result.version !== version) return
  storage.setItem(staged, JSON.stringify({ id: result.id, version }))
  if (pending && pending.id !== result.id && pending.id !== bundle.id)
    await updater.delete({ id: pending.id }).catch(() => {})
  return version
}

let plugin
export async function beforeLaunch() {
  const { CapacitorUpdater } = await import('@capgo/capacitor-updater')
  plugin = CapacitorUpdater
  if ((await plugin.getBuiltinVersion()).version === nativeVersion)
    await activate(plugin, localStorage)
}

export function checkForUpdates(onReady) {
  let checking = false
  let stopped = false
  let registration
  let installing
  let announced
  function announce(update) {
    if (!stopped && update && update !== announced) {
      announced = update
      onReady(update)
    }
  }
  function installed() {
    if (installing?.state === 'installed' && navigator.serviceWorker.controller)
      announce(installing)
  }
  function watchInstall() {
    installing?.removeEventListener('statechange', installed)
    installing = registration.installing
    installing?.addEventListener('statechange', installed)
    installed()
  }
  async function watchWebApp() {
    const current = await navigator.serviceWorker.ready
    if (stopped) return
    registration = current
    registration.addEventListener('updatefound', watchInstall)
    watchInstall()
    announce(registration.waiting)
    await check()
  }
  async function check() {
    if (stopped || document.hidden || !navigator.onLine || checking) return
    checking = true
    try {
      if (plugin) {
        if ((await plugin.getBuiltinVersion()).version === nativeVersion)
          announce(await stage(plugin, localStorage, fetch))
      } else if (registration) {
        await registration.update()
      }
    } catch {
      // Stay on the working version offline or during an interrupted deployment.
    } finally {
      checking = false
    }
  }
  if (plugin) plugin.notifyAppReady().then(check).catch(console.warn)
  else if (navigator.serviceWorker) watchWebApp().catch(console.warn)
  const timer = setInterval(check, 5 * 60 * 1000)
  window.addEventListener('online', check)
  document.addEventListener('visibilitychange', check)
  return () => {
    stopped = true
    registration?.removeEventListener('updatefound', watchInstall)
    installing?.removeEventListener('statechange', installed)
    clearInterval(timer)
    window.removeEventListener('online', check)
    document.removeEventListener('visibilitychange', check)
  }
}

export async function applyUpdate(update) {
  if (typeof update === 'string') {
    // beforeLaunch activates the verified native bundle before rendering.
    if (JSON.parse(localStorage.getItem(staged))?.version !== update)
      throw new Error('Update is no longer available.')
  } else if (update.state !== 'activated') {
    await new Promise((resolve, reject) => {
      function finish() {
        clearTimeout(timeout)
        update.removeEventListener('statechange', changed)
        if (update.state === 'activated') resolve()
        else reject(new Error('Update could not be activated.'))
      }
      function changed() {
        if (['activated', 'redundant'].includes(update.state)) finish()
      }
      const timeout = setTimeout(finish, 15000)
      update.addEventListener('statechange', changed)
      update.postMessage({ type: 'SKIP_WAITING' })
    })
  }
  location.reload()
}
