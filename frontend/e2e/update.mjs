import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'

const server = await preview({ preview: { host: '127.0.0.1', port: 4319, strictPort: true } })
let browser
try {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' })
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } })
  const click = name => page.getByRole('button', { name, exact: true }).click()
  await page.goto('http://127.0.0.1:4319/')
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await page.reload()
  await click('Skip for now')
  const notice = page.getByRole('region', { name: 'App update' })
  await expect(notice).toHaveCount(0)
  await click('New note')
  await page.getByLabel('Note text').fill('Keep this draft')
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.register('/sw.js?release=2')
    if (!registration.waiting) await new Promise(resolve => {
      const worker = registration.installing
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed') resolve()
      })
    })
  })
  await expect(notice).toHaveCount(0)
  await click('Save note')
  await expect(notice).toBeInViewport()
  await click('Later')
  await expect(notice).toHaveCount(0)
  await click('Toggle sidebar')
  await click('Update available')
  await Promise.all([page.waitForEvent('load'), click('Update now')])
  await expect(page.locator('.card').getByText('Keep this draft')).toBeVisible()
  console.log('Update waited for save, supported Later and preserved the note after restart')
} finally {
  await browser?.close()
  await server.close()
}
