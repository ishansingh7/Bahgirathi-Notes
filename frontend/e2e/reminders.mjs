import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
const server = await preview({
  preview: { port: 4395, host: '127.0.0.1', strictPort: true },
})
let browser
try {
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || 'msedge',
  })
  const page = await browser.newPage({
    viewport: { width: 360, height: 780 },
    serviceWorkers: 'block',
  })
  page.setDefaultTimeout(5000)
  page.on('pageerror', console.error)
  await page.addInitScript(() => sessionStorage.setItem('welcomed:guest', '1'))
  await page.addInitScript(() => {
    window.received = []
    window.Notification = class {
      static permission = 'granted'
      constructor(title) {
        window.received.push(title)
      }
    }
  })
  await page.clock.install({ time: new Date(2028, 0, 1, 10, 0, 0) })
  await page.goto('http://127.0.0.1:4395/')
  const click = (name) => page.getByRole('button', { name }).first().click()
  async function menu() {
    await click('Toggle sidebar')
    await click(/^Reminders/)
    await click('Add reminders')
  }
  await menu()
  await page
    .getByLabel('Questions or tasks')
    .fill(Array.from({ length: 65 }, (_, i) => 'Question ' + i).join('\n'))
  await page.getByLabel('Time', { exact: true }).fill('10:01')
  await click('Add 65 reminders')
  const rows = page.locator('.reminder-row')
  await expect(rows).toHaveCount(65)
  await click('Enable browser alerts')
  await expect(page.getByText('Disable browser alerts')).toBeVisible()
  await page.clock.fastForward(65000)
  await expect
    .poll(() => page.evaluate(() => window.received))
    .toEqual(['65 reminders due'])
  await expect(page.getByText('65 due', { exact: false })).toBeVisible()
  await click('Snooze 10 min')
  await click(/^Due \(64/)
  await click(/^Done$/)
  await expect(rows).toHaveCount(63)
  await page.reload()
  await menu()
  await page.getByLabel('Questions or tasks').fill('Read chapter')
  await page.getByLabel('Repeat').selectOption('weekly')
  await click('Add 1 reminder')
  await expect(rows).toHaveCount(65)
  await page.getByLabel('Search reminders').fill('chapter')
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('Weekly')
  await click('Edit reminder')
  await page.getByLabel('Reminder text').fill('Read chapter 2')
  await click('Save changes')
  await expect(rows).toContainText('chapter 2')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    360,
  )
  page.on('dialog', (d) => d.accept())
  await click('Delete reminder')
  await expect(rows).toHaveCount(0)
  console.log('Reminder browser checks passed')
} finally {
  await browser?.close()
  await server.close()
}
