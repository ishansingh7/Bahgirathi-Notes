import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'

const server = await preview({
  build: { outDir: 'dist-mobile' },
  preview: { host: '127.0.0.1', port: 4321, strictPort: true },
})
let browser
try {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' })
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } })
  const click = name => page.getByRole('button', { name, exact: true }).click()
  let requests = 0
  let health = 0
  await page.route('**/api/health', route => {
    health++
    return route.fulfill({ json: { status: 'ready' } })
  })
  await page.route('**/api/auth/login', route => {
    requests++
    if (requests < 3) return
    return route.fulfill({ status: 401, json: { error: 'Incorrect username or password.' } })
  })
  await page.goto('http://127.0.0.1:4321/')
  await click('Skip for now')
  await click('Profile')
  await page.getByPlaceholder('Username', { exact: true }).fill('test_user')
  await page.getByPlaceholder('Password', { exact: true }).fill('testing-only')
  await expect.poll(() => health).toBe(1)
  await click('Sign in')
  await expect(page.getByText('Signing in…')).toBeVisible()
  await expect(page.getByText(/Still waiting/)).toBeVisible({ timeout: 8000 })
  await click('Cancel sign-in')
  await expect(page.getByText('Sign-in cancelled.')).toBeVisible()
  await click('Sign in')
  await expect(page.getByText(/server took too long/)).toBeVisible({ timeout: 30000 })
  await click('Sign in')
  await expect(page.getByText('Incorrect username or password.')).toBeVisible()
  await page.context().setOffline(true)
  await page.waitForFunction(() => !navigator.onLine)
  await click('Sign in')
  await expect(page.getByText(/You’re offline/)).toBeVisible()
  expect(requests).toBe(3)
  console.log('Mobile sign-in progress, cancellation, timeout, retry and offline checks passed')
} finally {
  await browser?.close()
  await server.close()
}
