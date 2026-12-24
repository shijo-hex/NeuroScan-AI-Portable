import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import type { Analysis } from '../src/api'
const sizes = [
  [1920, 1080],
  [1366, 768],
  [1280, 720],
  [768, 1024],
  [390, 844],
  [360, 800],
]
const errors: string[] = []
const fmt = (v: number) =>
  v >= 0.99995
    ? '>99.99%'
    : v > 0 && v < 0.00005
      ? '<0.01%'
      : (v * 100).toFixed(2) + '%'
const names = {
  glioma: 'Glioma',
  no_tumor: 'No tumor',
  pituitary: 'Pituitary tumor',
  meningioma: 'Meningioma',
}
const paths: string[] = JSON.parse(process.env.VALIDATION_FILES || '[]')
async function width(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBeLessThanOrEqual(1)
}
test.beforeEach(({ page }) => {
  errors.length = 0
  page.on('pageerror', (e) => errors.push(e.name))
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('Failed to load resource'))
      errors.push(m.text().slice(0, 160))
  })
  page.on('request', (req) => {
    if (!/^(blob:|data:|https?:\/\/(localhost|127\.0\.0\.1):)/.test(req.url()))
      errors.push('external')
  })
})
test.afterEach(() => expect(errors).toEqual([]))
test('navigation, appearance and responsive pages', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Connected')).toBeVisible()
  for (const [w, h] of sizes) {
    await page.setViewportSize({ width: w, height: h })
    for (const name of [
      'Dashboard',
      'MRI Analysis',
      'Model Performance',
      'Explainable AI',
      'Session History',
      'About Project',
      'Settings',
    ]) {
      if (w <= 900) await page.getByLabel('Open navigation').click()
      await page.getByRole('link', { name, exact: true }).click()
      await expect(page.locator('header strong')).toHaveText(name)
      if (name === 'Model Performance')
        await expect(page.locator('.recharts-surface').first()).toBeVisible()
      if (name === 'Dashboard' && process.env.SCREEN_DIR)
        await page.screenshot({
          path: process.env.SCREEN_DIR + '/dashboard-' + w + '.png',
          fullPage: true,
          animations: 'disabled',
        })
      await width(page)
    }
  }
  await page.getByLabel('Appearance').selectOption('Light')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.getByLabel('Appearance').selectOption('System')
  await page.getByLabel('Grad-CAM for future analyses').click()
  await page.getByLabel('Compact spacing').click()
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.getByLabel('Toggle sidebar').click()
  await expect(page.locator('.mini')).toBeVisible()
})
test('live validation uploads, overlays, PDF and session', async ({
  page,
  request,
}) => {
  expect(paths.length).toBe(4)
  await page.goto('/analysis')
  await expect(page.getByText('Connected')).toBeVisible()
  const input = page.locator('input[type=file]')
  await input.setInputFiles({
    name: 'bad.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from('bad'),
  })
  await expect(page.getByRole('alert')).toBeVisible()
  await input.setInputFiles(paths[0])
  await page.getByText('Replace').click()
  await input.setInputFiles(paths[1])
  await expect(page.locator('.filename strong')).toHaveText(paths[1].split(/[\\/]/).pop()!)
  await page.getByText('Remove').click()
  for (const [i, path] of paths.entries()) {
    if (i) await page.getByText('Reset analysis').click()
    const buffer = readFileSync(path)
    if (!i) {
      const dt = await page.evaluateHandle(
        (bytes) => {
          const t = new DataTransfer()
          t.items.add(
            new File([new Uint8Array(bytes)], 'drop.jpg', {
              type: 'image/jpeg',
            }),
          )
          return t
        },
        [...buffer],
      )
      await page.locator('.drop').dispatchEvent('drop', { dataTransfer: dt })
    } else await input.setInputFiles(path)
    await expect(page.locator('.preview img')).toBeVisible()
    const response = page.waitForResponse(
      (r) => r.url().includes('/analyze?') && r.request().method() === 'POST',
    )
    await page.getByText('Analyze MRI').click()
    const http = await response
    expect(http.ok()).toBe(true)
    const a: Analysis = await http.json()
    const direct = await request.post(
      new URL('/api/v1/predict', http.url()).href,
      { multipart: { file: { name: 'scan', mimeType: 'image/jpeg', buffer } } },
    )
    expect(direct.ok()).toBe(true)
    const d: Analysis = await direct.json()
    if (
      JSON.stringify(d.prediction) !== JSON.stringify(a.prediction) ||
      JSON.stringify(d.individual_models) !==
        JSON.stringify(a.individual_models)
    )
      throw Error('Live predictions differ')
    await expect(page.locator('.result')).toContainText(
      names[a.prediction.class_name],
    )
    await expect(page.locator('.prob b')).toHaveText(
      Object.values(a.prediction.probabilities).map(fmt),
    )
    await expect(page.locator('tbody tr td:last-child')).toHaveText(
      [...Object.values(a.individual_models), a.prediction].map((p) =>
        fmt(p.confidence),
      ),
    )
    await expect(
      page.getByText(
        a.ensemble.models_agree ? 'Models agree' : 'Models disagree',
      ),
    ).toBeVisible()
    const overlays = page.locator('.viewport img[alt$="Grad-CAM"]')
    await expect(overlays).toHaveCount(2)
    for (const [j, b64] of [
      a.explanations.resnet50_overlay,
      a.explanations.efficientnet_b7_overlay,
    ].entries()) {
      expect(
        await overlays.nth(j).evaluate(async (el, b) => {
          const im = el as HTMLImageElement
          await im.decode()
          return im.naturalWidth > 0 && im.src === 'data:image/png;base64,' + b
        }, b64),
      ).toBe(true)
    }
    if (!i) {
      for (const [w, h] of sizes) {
        await page.setViewportSize({ width: w, height: h })
        await width(page)
      }
      await page.setViewportSize({ width: 1366, height: 768 })
      await page.getByLabel('Zoom in').click()
      await page.locator('.viewport').first().press('ArrowRight')
      const transforms = await page
        .locator('.viewport>div')
        .evaluateAll((els) =>
          els.map((el) => (el as HTMLElement).style.transform),
        )
      expect(new Set(transforms).size).toBe(1)
      expect(transforms[0]).toContain('-5%')
      await page.getByLabel('Zoom out').click()
      await page.getByLabel('Reset view').click()
      await page.getByLabel('Comparison mode').selectOption('or')
      await expect(page.locator('.viewport')).toHaveCount(2)
      await page.getByLabel('Comparison mode').selectOption('e')
      await expect(page.locator('.viewport')).toHaveCount(1)
      await page.getByLabel('Overlay blend').fill('50')
      await expect(overlays.first()).toHaveCSS('opacity', '0.5')
      await page.getByLabel('Fullscreen').click()
      await expect
        .poll(() => page.evaluate(() => !!document.fullscreenElement))
        .toBe(true)
      await page.getByLabel('Fullscreen').click()
      const overlay = page.waitForEvent('download')
      await page.getByLabel('Download EfficientNet-B7').click()
      expect((await overlay).suggestedFilename()).toMatch(/png$/)
      const download = page.waitForEvent('download')
      await page.getByText('Download PDF').click()
      const pdf = await (await download).path()
      expect(readFileSync(pdf).subarray(0, 5).toString()).toBe('%PDF-')
      if (process.env.PDF_CHECK) {
        const details = execFileSync('pdfinfo', [pdf]).toString()
        expect(details).toMatch(/Pages:\s+1/)
        expect(details).toContain('A4')
        const preview = execFileSync(
          'pdftoppm',
          ['-q', '-singlefile', '-scale-to', '830', '-png', pdf],
          { maxBuffer: 4000000 },
        )
        expect(preview.length).toBeGreaterThan(10000)
      }
    }
  }
  await page.getByRole('link', { name: 'Session History' }).click()
  await expect(page.locator('.historyrow')).toHaveCount(4)
  await page.locator('.rowlink').first().click()
  await expect(page.locator('.result')).toBeVisible()
  await page.getByRole('link', { name: 'Session History' }).click()
  await page.getByLabel('Remove analysis').first().click()
  await expect(page.locator('.historyrow')).toHaveCount(3)
  await page.getByText('Clear history').click()
  await expect(page.locator('.historyrow')).toHaveCount(0)
  expect(
    await page.evaluate(() => [
      Object.keys(localStorage),
      Object.keys(sessionStorage),
    ]),
  ).toEqual([['theme'], []])
})
test('mocked offline, busy and cancellation states', async ({ page }) => {
  await page.route('**/api/v1/ready', (r) => r.abort())
  await page.goto('/analysis')
  await expect(page.getByText('Retry connection')).toBeVisible()
  await page.locator('input[type=file]').setInputFiles(paths[0])
  await expect(page.getByText('Analyze MRI')).toBeDisabled()
  await page.unroute('**/api/v1/ready')
  await page.getByText('Retry connection').click()
  await page.route('**/api/v1/analyze**', (r) =>
    r.fulfill({
      status: 429,
      headers: { 'Access-Control-Allow-Origin': process.env.UI_URL || 'http://localhost:5173' },
    }),
  )
  await page.getByText('Analyze MRI').click()
  await expect(page.getByRole('alert')).toContainText('busy')
  await page.unroute('**/api/v1/analyze**')
  await page.route('**/api/v1/analyze**', async (r) => {
    await new Promise((done) => setTimeout(done, 800))
    await r.abort()
  })
  await page.getByText('Analyze MRI').click()
  await page.getByText('Cancel').click()
  await expect(page.getByText('Analyze MRI')).toBeEnabled()
  await expect(page.locator('.result')).toHaveCount(0)
})

