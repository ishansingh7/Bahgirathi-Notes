import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import { checkAndroid } from './android.mjs'
const require = createRequire(
  new URL('../../Backend/package.json', import.meta.url),
)
process.env.MONGOMS_DOWNLOAD_DIR ??= require('path').resolve(
  '../Backend/node_modules/.cache/mongodb-memory-server',
)
const url = 'http://127.0.0.1:4298'
Object.assign(process.env, {
  APP_ORIGIN: url + ',http://127.0.0.1:4322',
  NODE_ENV: 'test',
  JWT_SECRET: randomUUID(),
})
const { MongoMemoryReplSet } = require('mongodb-memory-server')
const db = await MongoMemoryReplSet.create({ replSet: { count: 1 } })
let server, web, browser
try {
  process.env.MONGODB_URI = db.getUri()
  const app = require('./src/app')
  await require('./src/config/database')()
  server = app.listen(0, '127.0.0.1')
  await new Promise((resolve, reject) =>
    server.once('listening', resolve).once('error', reject),
  )
  web = await preview({
    preview: {
      host: '127.0.0.1',
      port: 4298,
      strictPort: true,
      proxy: { '/api': 'http://127.0.0.1:' + server.address().port },
    },
  })
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || 'msedge',
    headless: true,
  })
  const page = await browser.newPage()
  const errors = []
  const monitor = (p) => {
    p.setDefaultTimeout(16000)
    p.on('pageerror', (e) => {
      errors.push(e)
      console.error(e)
    })
  }
  monitor(page)
  const click = (p, name) =>
    p.getByRole('button', { name, exact: true }).first().click()
  await page.goto(url)
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await page.reload()
  await expect(page.locator('aside')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.header .wordmark')).toHaveText('Bhagirathi')
  await expect(page.locator('.header img, .header input')).toHaveCount(0)
  await expect(page.locator('.menu-toggle svg')).toBeVisible()
  await click(page, 'Menu')
  await expect(page.locator('aside')).toBeHidden()
  await click(page, 'Menu')
  await expect(page.locator('aside')).toBeVisible()
  async function checkEditor(client) {
    const size = client.viewportSize()
    await expect(client.locator('.editor')).toBeVisible()
    expect(await client.locator('.editor').boundingBox()).toEqual({
      x: 0,
      y: 0,
      ...size,
    })
    await expect(client.locator('.editor')).toHaveJSProperty(
      'scrollWidth',
      size.width,
    )
    await expect(client.locator('.writing .title')).toHaveCSS(
      'border-top-width',
      '0px',
    )
    await expect(client.locator('.options-toggle')).toHaveCSS(
      'display',
      size.width <= 900 ? 'flex' : 'none',
    )
    await expect(client.locator('.editor-footer')).toBeInViewport()
    if (process.env.CAPTURE_EDITOR)
      await client.screenshot({ path: 'dist/check-' + size.width + '.png' })
  }
  await click(page, 'Create a note')
  await checkEditor(page)
  await page.getByPlaceholder('Title').fill('Offline draft')
  await page.getByLabel('Title color').selectOption('berry')
  await page.getByLabel('Title size').selectOption('28')
  await expect(page.locator('.writing .title')).toHaveCSS('font-size', '28px')
  await page.getByLabel('Font size').selectOption('24')
  await page.getByLabel('Text color').selectOption('ocean')
  await expect(page.locator('.ink-swatches button')).toHaveCount(21)
  await click(page, 'Text Cobalt')
  await expect(page.locator('.writing .title')).toHaveCSS('color', 'rgb(146, 38, 74)')
  await click(page, 'Background mint')
  await page.getByPlaceholder('Start writing…').fill('First version')
  const picker = page.waitForEvent('filechooser')
  await click(page, 'Choose photo')
  const pixel = {
    name: 'pixel.png',
    mimeType: 'image/png',
    buffer: await require('sharp')({
      create: { width: 10, height: 10, channels: 3, background: 'red' },
    })
      .png()
      .toBuffer(),
  }
  await (await picker).setFiles(pixel)
  await page.locator('.sheet .note-backdrop').waitFor()
  await page.locator('.photo-options input').fill('35')
  await page.getByLabel('Background photo').selectOption('')
  await expect(page.locator('.sheet .note-backdrop')).toHaveCount(0)
  await page.getByLabel('Background photo').selectOption({ label: 'pixel.png' })
  await click(page, 'Save note')
  await page.locator('.card').getByText('Offline draft').waitFor()
  const times = await page.evaluate(async () => {
    const db = await new Promise((r) => {
      const req = indexedDB.open('Bhagirathi-guest')
      req.onsuccess = () => r(req.result)
    })
    const samples = []
    for (let i = 0; i < 30; i++) {
      const start = performance.now()
      await new Promise((r) => {
        db.transaction('entities').objectStore('entities').getAll().onsuccess =
          r
      })
      samples.push(performance.now() - start)
    }
    db.close()
    samples.sort((a, b) => a - b)
    return [samples[15], samples[28]]
  })
  console.log('Edge IndexedDB one note median/p95 ms', times)
  await page.context().setOffline(true)
  await page.reload()
  await page.getByText('Offline draft').click()
  await expect(page.locator('.sheet .note-backdrop')).toHaveCSS('opacity', '0.35')
  await page.getByPlaceholder('Start writing…').fill('Offline edit')
  await click(page, 'Save note')
  await page.locator('.card').getByText('Offline edit').waitFor()
  await page.context().setOffline(false)
  await click(page, 'Profile')
  const credentials = async (
    p,
    username = 'sample_user',
    password = 'test12',
  ) => {
    await p.getByPlaceholder('Username').fill(username)
    await p.getByPlaceholder('Password', { exact: true }).fill(password)
  }
  const submit = async (p) => {
    await Promise.all([
      p.waitForEvent('load'),
      p.locator('form .primary').click(),
    ])
  }
  page.on('dialog', (d) => d.accept())
  // Simulate an attachment disappearing between the availability check and push.
  let missingImageResponses = 0
  let recoveredUploads = 0
  await page.route('**/api/attachments/*', (route) => {
    if (route.request().method() === 'HEAD' && !missingImageResponses)
      return route.fulfill({ status: 200 })
    return route.continue()
  })
  page.on('response', response => {
    if (response.url().endsWith('/api/sync/push') && response.status() === 422)
      missingImageResponses++
    if (response.url().endsWith('/api/attachments/upload') && response.status() === 204)
      recoveredUploads++
  })
  await click(page, 'Create account')
  await page.getByPlaceholder('Full name').fill('Sample User')
  await credentials(page)
  await page.getByPlaceholder('Recovery answer').fill('My favourite artist')
  await submit(page)
  await page.getByText('Offline edit').waitFor()
  await click(page, 'Profile')
  await expect(page.locator('.profile-username')).toHaveText('@sample_user')
  await expect(page.locator('.profile-name')).toHaveText('Sample User')
  await page.getByText('Disable sync', { exact: true }).waitFor()
  await click(page, 'Create snapshot')
  await page.getByText('Browse', { exact: true }).waitFor()
  expect(missingImageResponses).toBe(1)
  expect(recoveredUploads).toBe(1)
  await click(page, 'Back to notes')
  await checkAndroid(browser, server.address().port, credentials, page)
  await click(page, 'Profile')
  const second = await browser.newPage({
    viewport: { width: 390, height: 844 },
  })
  monitor(second)
  await second.goto(url)
  await click(second, 'Menu')
  await click(second, 'Profile')
  await credentials(second)
  await submit(second)
  await click(second, 'Menu')
  await click(second, 'Profile')
  await expect(second.locator('.profile-username')).toHaveText('@sample_user')
  await expect(second.getByText('Enable cloud backup')).toHaveCount(0)
  await second.getByText('Disable sync', { exact: true }).waitFor()
  await expect(second.locator('body')).toHaveJSProperty('scrollWidth', 390)
  await click(second, 'Back to notes')
  await second.getByText('Offline edit').waitFor()
  await expect(second.locator('.card .open strong')).toHaveCSS('color', 'rgb(146, 38, 74)')
  await expect(second.locator('.card .open strong')).toHaveCSS('font-size', '28px')
  await expect(second.locator('.card .note-backdrop')).toHaveCSS('opacity', '0.35', { timeout: 15000 })
  await expect(second.locator('.card.mint .open span')).toHaveCSS(
    'font-size',
    '24px',
  )
  await expect(second.locator('.card.mint .open span')).toHaveCSS(
    'color',
    'rgb(36, 77, 178)',
  )
  // Two independent clients modify the same server version.
  await click(page, 'Back to notes')
  await page.context().setOffline(true)
  await second.context().setOffline(true)
  for (const [client, text] of [
    [page, 'Laptop version'],
    [second, 'Phone version'],
  ]) {
    await client.getByText('Offline draft').click()
    await client.getByPlaceholder('Start writing…').fill(text)
    await click(client, 'Save note')
    await client.locator('.card').getByText(text).waitFor()
  }
  await page.context().setOffline(false)
  await click(page, 'Refresh notes')
  await page.locator('.card').getByText('synced').waitFor()
  await second.context().setOffline(false)
  await click(second, 'Menu')
  await click(second, 'Refresh notes')
  await click(second, 'Menu')
  await click(second, 'Profile')
  await click(second, 'Keep both')
  await second
    .getByText('Review conflicting edits')
    .waitFor({ state: 'hidden' })
  await click(second, 'Back to notes')
  await second.getByText('Laptop version').waitFor()
  await second.getByText('Phone version').waitFor()
  await expect(second.locator('.card').getByText('synced')).toHaveCount(2)
  await click(second, 'Menu')
  await click(second, 'Profile')
  await second.getByRole('switch').click()
  await second.getByText('Automatic backup off', { exact: true }).waitFor()
  await click(second, 'Back to notes')
  await click(second, 'New note')
  await checkEditor(second)
  await click(second, 'Style')
  await click(second, 'Background lilac')
  await click(second, 'Done')
  await expect(second.locator('.editor.lilac')).toBeVisible()
  await second.getByLabel('Note title').fill('Automatic backup')
  await second.getByLabel('Note text').fill('New account note')
  const inlinePicker = second.waitForEvent('filechooser')
  await click(second, 'Image')
  await (await inlinePicker).setFiles(pixel)
  await second.getByLabel('Text above image 1').fill('Photo introduction')
  await click(second, 'Save note')
  await second.locator('.card').getByText('pending').waitFor()
  await second.reload()
  await second.locator('.card').getByText('pending').waitFor()
  await click(second, 'Menu')
  await click(second, 'Profile')
  await second.getByText('Automatic backup off', { exact: true }).waitFor()
  await second.waitForTimeout(1500)
  expect(
    await require('./src/models').entities.note.countDocuments({
      title: 'Automatic backup',
    }),
  ).toBe(0)
  await second.getByRole('switch').click()
  await second.getByText('Automatic backup on', { exact: true }).waitFor()
  await click(second, 'Back to notes')
  await expect(second.locator('.card').getByText('synced')).toHaveCount(3, {
    timeout: 12000,
  })
  const saved = await require('./src/models').entities.note.findOne({
    title: 'Automatic backup',
  })
  expect(saved.data.content).toBe('Photo introduction\nNew account note')
  expect(saved.data.files[0].afterLine).toBe(0)
  await page.getByText('Automatic backup', { exact: true }).click()
  await expect(page.locator('.inline-image img')).toBeVisible()
  await expect(page.getByLabel('Text above image 1')).toHaveValue('Photo introduction')
  await expect(page.getByLabel('Note text')).toHaveValue('New account note')
  await click(page, 'Save note')
  console.log('PASS inline image position synced from phone to desktop')
  await second.context().setOffline(true)
  await second.reload()
  await second.getByText('New account note').waitFor()
  await click(page, 'Profile')
  await Promise.all([page.waitForEvent('load'), click(page, 'Sign out')])
  await page.getByText('Create a note').waitFor()
  await click(page, 'Profile')
  await click(page, 'Forgot password?')
  await page.getByPlaceholder('Username').fill('sample_user')
  await page.getByPlaceholder('Recovery answer').fill('wrong answer')
  await page
    .getByPlaceholder('New password', { exact: true })
    .fill('different password')
  await page.getByPlaceholder('Confirm new password').fill('different password')
  await click(page, 'Reset password')
  await page.getByText('Incorrect username or recovery answer.').waitFor()
  await page.getByPlaceholder('Recovery answer').fill('my favourite artist')
  await click(page, 'Reset password')
  await page.getByText('Password changed.', { exact: false }).waitFor()
  await click(page, 'Create account')
  await page.getByPlaceholder('Full name').fill('Different User')
  await credentials(page, 'different_user')
  await page.getByPlaceholder('Recovery answer').fill('Another answer')
  await submit(page)
  await page.getByText('Create a note').waitFor()
  await expect(page.locator('.card')).toHaveCount(0)
  await click(page, 'Profile')
  await click(page, 'Reset password')
  await expect(page.getByPlaceholder('Username')).toHaveValue('different_user')
  await expect(page.getByPlaceholder('Username')).not.toBeEditable()
  await click(page, 'Cancel')
  await click(page, 'Reset password')
  await page.getByPlaceholder('Recovery answer').fill('Another answer')
  await page
    .getByPlaceholder('New password', { exact: true })
    .fill('new test password')
  await page.getByPlaceholder('Confirm new password').fill('new test password')
  await submit(page)
  await expect(
    page.getByText('Password changed.', { exact: false }),
  ).toBeVisible()
  await credentials(page, 'different_user', 'new test password')
  await submit(page)
  await click(page, 'Profile')
  await expect(page.locator('.profile-username')).toHaveText('@different_user')
  if (errors.length) throw errors[0]
  console.log(
    'PASS offline edit, image, account import, snapshot, mobile restore and two-device conflict resolution',
  )
} catch (e) {
  for (const context of browser?.contexts() || [])
    for (const p of context.pages())
      console.error(await p.locator('body').innerText())
  throw e
} finally {
  await browser?.close()
  web?.httpServer.close()
  server?.close()
  await require('mongoose').disconnect()
  await db.stop()
}
