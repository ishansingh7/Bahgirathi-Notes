import { chromium, expect } from '@playwright/test'
import { preview } from 'vite'
import { createRequire } from 'node:module'

const require = createRequire(new URL('../../Backend/package.json', import.meta.url))
const buffer = await require('sharp')({
  create: { width: 960, height: 640, channels: 3, background: 'teal' },
}).png().toBuffer()
const server = await preview({
  preview: { host: '127.0.0.1', port: 4397, strictPort: true },
})
let browser
try {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' })
  for (const width of [360, 1280]) {
    const page = await browser.newPage({
      viewport: { width, height: 800 },
      serviceWorkers: 'block',
    })
    page.setDefaultTimeout(6000)
    const click = name => page.getByRole('button', { name, exact: true }).click()
    const fields = page.locator('.writing textarea')
    const images = page.locator('.inline-image img')
    async function upload(name) {
      const picker = page.waitForEvent('filechooser')
      await click('Image')
      await (await picker).setFiles({ name, mimeType: 'image/png', buffer })
    }
    await page.goto('http://127.0.0.1:4397')
    await click('Create a note')
    await page.getByLabel('Note title').fill('Image journal')
    await fields.first().fill('MiddleLast')
    await upload('first.png')
    await expect(images).toHaveCount(1)
    await expect(fields.last()).toBeFocused()
    await expect(fields.last()).toHaveValue('MiddleLast')
    await fields.first().fill('Intro\nAbove')
    await fields.last().focus()
    await fields.last().evaluate(el => el.setSelectionRange(6, 6))
    await upload('second.png')
    await expect(images).toHaveCount(2)
    await expect(fields.nth(1)).toHaveValue('Middle')
    await expect(fields.last()).toHaveValue('Last')
    await click('Save note')
    await page.getByText('Image journal').waitFor()
    await page.reload()
    await page.getByText('Image journal').click()
    await expect(images).toHaveCount(2)
    await expect(images.first()).toHaveAttribute('alt', 'first.png')
    await expect(fields.first()).toHaveValue('Intro\nAbove')
    await expect(fields.nth(1)).toHaveValue('Middle')
    await expect(fields.last()).toHaveValue('Last')
    const picture = await images.first().boundingBox()
    expect(picture.width).toBeGreaterThan(240)
    expect(picture.x + picture.width).toBeLessThanOrEqual(width)
    expect((await fields.first().boundingBox()).y).toBeLessThan(picture.y)
    expect((await fields.nth(1).boundingBox()).y).toBeGreaterThan(picture.y)
    await click('Remove image 1')
    await expect(images).toHaveCount(1)
    await expect(fields.first()).toHaveValue('Intro\nAbove\nMiddle')
    await click('Save note')
    await page.getByText('Image journal').waitFor()
    await page.close()
    console.log('PASS inline image editing and persistence at width', width)
  }
} finally {
  await browser?.close()
  await server.close()
}
