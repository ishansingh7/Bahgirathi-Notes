import { DatabaseSync } from 'node:sqlite'
import { expect } from '@playwright/test'
import { preview } from 'vite'

// Run the actual mobile build and Capacitor JS proxies. Only the Android
// bridge is simulated. Sessions and SQLite files survive WebView reloads.
export async function checkAndroid(browser, apiPort, credentials, web) {
  const host = 'http://127.0.0.1:4322'
  const mobile = await preview({
    build: { outDir: 'dist-mobile' },
    preview: {
      host: '127.0.0.1', port: 4322, strictPort: true,
      proxy: { '/api': 'http://127.0.0.1:' + apiPort },
    },
  })
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } })
  const stores = new Map()
  const handles = new Set()
  const secure = new Map()
  const files = new Map()
  const errors = []
  page.on('pageerror', error => errors.push(error))
  const click = name => page.getByRole('button', { name, exact: true }).click()
  let sqliteUnavailable = true
  page.setDefaultTimeout(15000)
  try {
    await page.exposeFunction('bridgeCall', (plugin, method, opts = {}) => {
      if (plugin === 'StorageRecovery' && method === 'retry') {
        sqliteUnavailable = false
        return {}
      }
      if (plugin === 'DeviceReminders') return { enabled: true, exact: true }
      if (plugin === 'CapacitorUpdater') {
        if (method === 'getBuiltinVersion') return { version: '1.4.1' }
        if (method === 'notifyAppReady') return {}
        if (method === 'current') return { bundle: { id: 'builtin' } }
        if (method === 'download') return { ...opts, id: 'ready' }
      }
      if (plugin === 'SecureStorage') {
        const key = opts.prefixedKey
        if (method === 'internalSetItem') { secure.set(key, opts.data); return }
        if (method === 'internalGetItem') return { data: secure.get(key) ?? null }
        if (method === 'internalRemoveItem') return { success: secure.delete(key) }
      }
      if (plugin === 'Filesystem') {
        if (method === 'writeFile') { files.set(opts.path, opts.data); return {} }
        if (method === 'readFile' && files.has(opts.path)) return { data: files.get(opts.path) }
      }
      if (plugin === 'CapacitorSQLite') {
        if (sqliteUnavailable) throw Error('CapacitorSQLitePlugin: null')
        const name = opts.database
        const db = stores.get(name)
        switch (method) {
          case 'checkConnectionsConsistency':
            handles.clear()
            return { result: false }
          case 'createConnection':
            if (handles.has(name)) throw Error('Duplicate connection')
            handles.add(name)
            if (!db) stores.set(name, new DatabaseSync(':memory:'))
            return
          case 'open': return
          case 'execute': return db.exec(opts.statements)
          case 'query': return { values: db.prepare(opts.statement).all(...opts.values) }
          case 'run': return db.prepare(opts.statement).run(...opts.values)
          case 'beginTransaction': return db.exec('BEGIN')
          case 'commitTransaction': return db.exec('COMMIT')
          case 'rollbackTransaction': return db.exec('ROLLBACK')
        }
      }
      throw Error('Unavailable test bridge operation ' + plugin + '.' + method)
    })
    await page.addInitScript(() => {
      window.androidBridge = {}
      const plugins = {
        StorageRecovery: 'retry',
        DeviceReminders: 'sync requestAlerts settings addListener removeListener',
        SecureStorage: 'internalSetItem internalGetItem internalRemoveItem',
        CapacitorUpdater: 'getBuiltinVersion notifyAppReady current download',
        CapacitorSQLite: 'checkConnectionsConsistency createConnection open execute query run beginTransaction commitTransaction rollbackTransaction',
        Filesystem: 'readFile writeFile',
      }
      window.Capacitor = {
        PluginHeaders: Object.entries(plugins).map(([name, methods]) => ({
          name, methods: methods.split(' ').map(name => ({ name, rtype: name === 'addListener' ? 'callback' : 'promise' })),
        })),
        nativeCallback: () => 'listener',
        nativePromise: async (...args) => {
          const result = await window.bridgeCall(...args)
          if (args[0] === 'StorageRecovery') location.reload()
          return result
        },
      }
      const fetch = window.fetch.bind(window)
      window.fetch = (url, options) => {
        const target = new URL(url, location.href)
        if (target.pathname.startsWith('/api/')) return fetch(target.pathname + target.search, options)
        if (target.pathname.endsWith('/latest.json')) return Promise.resolve(
          window.testRelease ? Response.json(window.testRelease) : new Response(null, { status: 404 }),
        )
        if (target.origin === location.origin || target.protocol === 'data:') return fetch(url, options)
        throw Error('Unexpected external request')
      }
    })
    await page.goto(host)
    await expect(page.getByRole('heading', { name: 'Couldn’t open local notes' })).toBeVisible()
    await expect(page.getByText('All notes')).toHaveCount(0)
    expect(stores.size).toBe(0)
    await click('Retry opening storage')
    await click('Skip for now')
    await expect(page.getByText('Create a note')).toBeVisible()
    expect(stores.size).toBe(1)
    expect(errors).toEqual([])
    console.log('PASS Android SQLite plugin startup failure and safe retry')
    if (!credentials) {
      await page.route('**/api/health', route => route.fulfill({ json: { ok: true } }))
      await click('Toggle sidebar')
      const sidebar = page.locator('aside')
      await expect(sidebar.getByText('Sign in or create account')).toHaveCount(0)
      await expect(sidebar.locator('a[href*=".apk"]')).toHaveCount(0)
      await click('Check for updates')
      await expect(sidebar.getByText(/try again later/)).toBeVisible()
      await page.evaluate(async () => {
        const checksum = await (await fetch('/builtin-checksum.txt')).text()
        window.testRelease = { nativeVersion: '1.4.1', checksum }
      })
      await click('Check for updates')
      await expect(sidebar.getByText('Bhagirathi is up to date.')).toBeVisible()
      await page.evaluate(() => { window.testRelease.checksum = 'b'.repeat(64) })
      await click('Check for updates')
      await expect(page.getByText('Update ready')).toBeVisible()
      await click('Later')
      await click('Toggle sidebar')
      await click('Update available')
      await expect(page.getByRole('button', { name: 'Update now' })).toBeVisible()
      await click('Later')
      await page.evaluate(() => {
        localStorage.removeItem('update:staged:1.4.1')
      })
      await click('Profile')
      await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible()
      await click('Back to notes')
      console.log('PASS Android sidebar, Profile, failed/current/available updates and Later')
      await click('Create a note')
      await page.getByLabel('Note title').fill('After recovery')
      await click('Save note')
      await click('Pin')
      const pin = page.getByRole('button', { name: 'Pin', exact: true })
      await expect(pin).toHaveAttribute('aria-pressed', 'true')
      await page.reload()
      await expect(page.getByText('After recovery')).toBeVisible()
      await expect(pin).toHaveAttribute('aria-pressed', 'true')
      expect(errors).toEqual([])
      console.log('PASS Android SQLite create, pin and reopen after retry')
      return
    }
    expect(await page.evaluate(async () =>
      navigator.serviceWorker ? (await navigator.serviceWorker.getRegistrations()).length : 0,
    )).toBe(0)
    await click('Profile')
    await credentials(page)
    await click('Sign in')
    await expect(page.getByRole('dialog')).toContainText('Sample User', { timeout: 10000 })
    await click('Skip for now')
    await page.getByText('Offline edit').waitFor()
    // Keep both clients open. Neither may need reload or manual refresh.
    const edit = async (client, text) => {
      await client.getByText('Offline draft').click()
      await client.getByLabel('Note text').fill(text)
      await client.getByRole('button', {name: 'Save note', exact: true}).click()
    }
    await page.waitForTimeout(1100)
    await edit(web, 'Live from browser')
    await expect(page.locator('.card')).toContainText('Live from browser', {timeout: 8000})
    await edit(page, 'Live from Android')
    await expect(web.locator('.card')).toContainText('Live from Android', {timeout: 8000})
    await edit(web, 'Offline edit')
    await expect(page.locator('.card')).toContainText('Offline edit', {timeout: 8000})
    console.log('PASS live browser to Android and Android to browser without refresh')
    expect(secure.size).toBe(1)
    const [first] = secure.values()
    expect(await page.evaluate(() => localStorage.getItem('refresh'))).toBeNull()
    await page.reload()
    await page.getByText('Offline edit').waitFor()
    await click('Profile')
    await page.getByText('Browse', { exact: true }).waitFor()
    expect([...secure.values()][0] !== first).toBe(true)
    await Promise.all([page.waitForEvent('load'), click('Sign out')])
    await page.getByText('Create a note').waitFor()
    expect(secure.size).toBe(0)
    await click('Profile')
    await click('Create account')
    await page.getByPlaceholder('Full name').fill('Android Test')
    await credentials(page, 'android_test')
    await page.getByPlaceholder('Recovery answer').fill('Test answer')
    await click('Create account')
    await expect(page.getByRole('dialog')).toContainText('Android Test', { timeout: 10000 })
    await click('Skip for now')
    await expect(page.locator('.card')).toHaveCount(0)
    await click('Create a note')
    await page.getByLabel('Note title').fill('Phone backup')
    await page.getByLabel('Note text').fill('Saved on the phone')
    await click('Save note')
    await page.locator('.card').getByText('synced').waitFor()
    await click('New note')
    await page.getByLabel('Note title').fill('Second phone note')
    await click('Style')
    await page.getByLabel('Title color').selectOption('teal')
    await page.getByLabel('Title size').selectOption('24')
    await click('Done')
    await click('Save note')
    const cards = page.locator('.card')
    await expect(cards).toHaveCount(2)
    const positions = () => cards.evaluateAll(items => items.map(el => el.getBoundingClientRect().top))
    await click('Grid view')
    await expect(page.locator('.cards')).toBeVisible()
    const [a, b] = await positions()
    expect(a).toBe(b)
    await expect(page.locator('.search-bar')).toHaveCSS('height', '36px')
    await page.getByLabel('Search notes').fill('Second phone')
    await expect(cards).toHaveCount(1)
    await click('Clear search')
    await click('List view')
    await expect(page.locator('.list')).toBeVisible()
    const [c, d] = await positions()
    expect(d).toBeGreaterThan(c)
    await page.reload()
    await expect(page.locator('.list .card')).toHaveCount(2)
    await expect(page.getByText('Second phone note')).toHaveCSS('font-size', '24px')
    await click('Grid view')
    await expect(page.locator('.cards .card')).toHaveCount(2)
    await expect(page.locator('body')).toHaveJSProperty('scrollWidth', 360)
    console.log('PASS Android compact search, custom title and persistent grid/list layout')
    await click('Profile')
    await click('Create snapshot')
    await page.getByText('Browse', { exact: true }).waitFor()
    expect(errors).toEqual([])
    console.log('PASS Android bridge registration, sign-in, web notes, SQLite reopen, session refresh, snapshots and sign-out')
  } finally {
    await page.close()
    for (const db of stores.values()) db.close()
    await mobile.close()
  }
}
