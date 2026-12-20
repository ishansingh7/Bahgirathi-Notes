import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

async function digest(file) {
  return createHash('sha256').update(await readFile(file)).digest('hex')
}

const expected = await digest('../mobile/release/Bhagirathi.apk')
const server = await preview({ preview: { host: '127.0.0.1', port: 4299, strictPort: true } })
let browser
try {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await page.goto('http://127.0.0.1:4299/')
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await page.reload()
  await page.getByRole('button', { name: 'Skip for now' }).click()
  await page.getByRole('button', { name: 'Toggle sidebar' }).click()
  const menu = page.getByRole('navigation', { name: 'Mobile app' })
  const instructions = menu.getByText('Install the web app')
  await instructions.click()
  await expect(menu.getByText(/Add to Home screen/)).toBeVisible()
  await instructions.click()
  const link = menu.getByRole('link', { name: 'Download Android APK' })
  await expect(link).toBeInViewport()
  const [download] = await Promise.all([page.waitForEvent('download'), link.click()])
  expect(download.suggestedFilename()).toBe('Bhagirathi.apk')
  expect(await digest(await download.path())).toBe(expected)
  console.log('Android download verified', expected)
} finally {
  await browser?.close()
  await server.close()
}
