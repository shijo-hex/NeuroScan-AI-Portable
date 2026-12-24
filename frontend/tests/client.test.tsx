import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import App from '../src/App'
import { api, schema, checkMaps } from '../src/api'
import { pct } from '../src/config'
import { validate } from '../src/file'

const file = new File(['scan'], 'private.jpg', { type: 'image/jpeg' })
const limits = { max_bytes: 100, max_side: 64, max_pixels: 4000 }
const p = {
  class_name: 'glioma',
  class_id: 0,
  confidence: 0.7,
  probabilities: {
    glioma: 0.7,
    meningioma: 0.1,
    no_tumor: 0.1,
    pituitary: 0.1,
  },
}
const result = {
  request_id: crypto.randomUUID(),
  status: 'success',
  prediction: p,
  individual_models: { resnet50: p, efficientnet_b7: p },
  ensemble: {
    models_agree: true,
    resnet50_weight: 0.5,
    efficientnet_b7_weight: 0.5,
  },
  explanations: {
    available: false,
    target_class: 'glioma',
    status: 'not_requested',
    metadata: {},
    limitations: '',
    resnet50_overlay: null,
    efficientnet_b7_overlay: null,
  },
  prediction_ms: 0,
  processing_time_ms: 5,
  gradcam_ms: 0,
  input_warning: '',
  disclaimer: '',
}
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
it('renders settings and switches theme offline', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError()))
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))
  vi.stubGlobal('scrollTo', vi.fn())
  render(
    <MemoryRouter initialEntries={['/settings']}>
      <App />
    </MemoryRouter>,
  )
  expect(await screen.findByText(/Backend unavailable/)).toBeTruthy()
  fireEvent.click(screen.getByLabelText('Toggle theme'))
  expect(document.documentElement.dataset.theme).toBe('light')
  fireEvent.click(screen.getByRole('link', { name: 'MRI Analysis' }))
  expect(screen.getByText('Analyze MRI').closest('button')?.disabled).toBe(true)
})
it('preserves probability precision', () => {
  expect(pct(0.99999999)).toBe('>99.99%')
  expect(pct(0.000001)).toBe('<0.01%')
  expect(pct(0.5)).toBe('50.00%')
})
it('rejects bad class, totals, attribution target and fusion', () => {
  expect(schema.safeParse(result).success).toBe(true)
  for (const patch of [
    { prediction: { ...p, class_id: 1 } },
    {
      prediction: {
        ...p,
        probabilities: { ...p.probabilities, no_tumor: 0.3 },
      },
    },
    { explanations: { ...result.explanations, target_class: 'pituitary' } },
    { ensemble: { ...result.ensemble, resnet50_weight: 0.2 } },
  ])
    expect(schema.safeParse({ ...result, ...patch }).success).toBe(false)
})
it('keeps prediction when supplied overlay data are invalid', async () => {
  const r = schema.parse(result)
  r.explanations.available = true
  expect((await checkMaps(r, { file, width: 1, height: 1 })).status).toBe(
    'partial',
  )
  expect(r.prediction).toEqual(p)
})
it('sends original bytes without filenames or fixed boundaries', async () => {
  const fn = vi.fn().mockResolvedValue(Response.json(result))
  vi.stubGlobal('fetch', fn)
  await api.analyze(file, false)
  const [url, opts] = fn.mock.calls[0]
  expect(url).toMatch(/analyze\?include_gradcam=false$/)
  expect(opts.headers).toBeUndefined()
  expect(await opts.body.get('file').text()).toBe('scan')
  expect(opts.body.get('file').name).toBe('scan')
})
it.each([400, 413, 415, 422, 429, 500, 503])(
  'safe HTTP %i handling',
  async (code) => {
    const fn = vi
      .fn()
      .mockResolvedValue(new Response('sensitive', { status: code }))
    vi.stubGlobal('fetch', fn)
    await expect(api.predict(file)).rejects.toThrow(
      code === 429 ? /busy/ : /^(?!.*sensitive)/,
    )
    expect(fn).toHaveBeenCalledTimes(1)
  },
)
it('respects cancellation', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError()))
  await expect(api.explain(file, AbortSignal.abort())).rejects.toThrow(
    /cancelled/,
  )
})
it.each([
  [new File([], 'a'), 'empty'],
  [new File(['1'.repeat(101)], 'a'), 'exceeds'],
  [new File(['x'], 'a.pdf'), 'JPEG'],
  [file, 'unreadable'],
] as const)('rejects invalid file %s', async (f, msg) => {
  await expect(validate(f, limits)).rejects.toThrow(msg)
})
