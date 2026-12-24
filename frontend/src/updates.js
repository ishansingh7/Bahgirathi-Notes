import { nativeVersion } from './update-version.js'

const source = 'https://bahgirathi-notes-4fc9-chi.vercel.app/mobile-updates/'
export const installerUrl = new URL('../downloads/Bhagirathi.apk', source).href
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

export async function stage(updater, storage, request, builtinChecksum) {
  const pending = JSON.parse(storage.getItem(staged) || 'null')
  const response = await request(source + 'latest.json', {
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) throw new Error('Update service unavailable')
  const release = await response.json()
  const { checksum } = release
  if (typeof checksum !== 'string' ||
      !/^[a-f0-9]{64}$/.test(checksum)) throw new Error('Invalid release checksum')
  if (release.nativeVersion !== nativeVersion) {
    // A web bundle cannot install Android permissions or Java plugins.
    const target = release.nativeVersion
    if (typeof target !== 'string' || !/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(target))
      throw new Error('Invalid release version')
    const installed = nativeVersion.split('.').map(Number)
    const next = target.split('.').map(Number)
    const index = next.findIndex((value, i) => value !== installed[i])
    if (index >= 0 && next[index] > installed[index]) return { installer: target }
    return
  }
  const version = nativeVersion + '-web.' + checksum
  if (pending?.version === version) return version
  const { bundle } = await updater.current()
  if ((bundle.id === 'builtin' && checksum === builtinChecksum) ||
      bundle.version === version) {
    if (pending) storage.removeItem(staged)
    return
  }
  if (storage.getItem(attempted) === version)
    throw new Error('The previous update did not start')
  const result = await updater.download({ url: source + checksum + '.zip', version, checksum })
  if (result.checksum !== checksum || result.version !== version)
    throw new Error('Update verification failed')
  storage.setItem(staged, JSON.stringify({ id: result.id, version }))
  if (pending && pending.id !== result.id && pending.id !== bundle.id)
    await updater.delete({ id: pending.id }).catch(() => {})
  return version
}

let plugin
let builtinChecksum
let inFlight

// The sidebar and automatic checks share a single download.
export function checkAndroidUpdate() {
  if (!inFlight) {
    inFlight = (async () => {
      if (!plugin || (await plugin.getBuiltinVersion()).version !== nativeVersion)
        throw new Error('Android updater unavailable')
      return stage(plugin, localStorage, fetch, builtinChecksum)
    })().finally(() => { inFlight = undefined })
  }
  return inFlight
}
export async function beforeLaunch() {
  const { CapacitorUpdater } = await import('@capgo/capacitor-updater')
  plugin = CapacitorUpdater
  if ((await plugin.getBuiltinVersion()).version === nativeVersion)
    await activate(plugin, localStorage)
  builtinChecksum = await fetch('/builtin-checksum.txt')
    .then(response => response.ok ? response.text() : '')
    .catch(() => '')
}

export function checkForUpdates(onReady) {
  let checking = false
  let stopped = false
  let registration
  let installing
  let announced
  function announce(update) {
    if (update?.installer && update.installer === announced?.installer) return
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
        announce(await checkAndroidUpdate())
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
