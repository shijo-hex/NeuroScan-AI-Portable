import { z } from 'zod'
import { config, categories } from './config'
const category = z.enum(categories)
const prob = z.number().min(0).max(1)
const prediction = z
  .object({
    class_id: z.int(),
    class_name: category,
    confidence: prob,
    probabilities: z.record(category, prob),
  })
  .refine((p) => {
    const values = categories.map((k) => p.probabilities[k])
    return (
      Math.abs(values.reduce((a, b) => a + b, 0) - 1) < 1e-6 &&
      categories[p.class_id] === p.class_name &&
      Math.max(...values) === p.confidence &&
      p.probabilities[p.class_name] === p.confidence
    )
  })
const timing = z.number().nonnegative()
export const schema = z
  .object({
    request_id: z.uuid(),
    status: z.enum(['success', 'partial']),
    prediction,
    individual_models: z.object({
      resnet50: prediction,
      efficientnet_b7: prediction,
    }),
    ensemble: z.object({
      models_agree: z.boolean(),
      resnet50_weight: z.literal(0.5),
      efficientnet_b7_weight: z.literal(0.5),
    }),
    explanations: z.object({
      available: z.boolean(),
      target_class: category,
      status: z.enum([
        'valid',
        'not_requested',
        'failed',
        'capacity',
        'invalid_map',
      ]),
      resnet50_overlay: z.string().nullable(),
      efficientnet_b7_overlay: z.string().nullable(),
      metadata: z.record(z.string(), z.unknown()),
      limitations: z.string(),
    }),
    prediction_ms: timing,
    processing_time_ms: timing,
    gradcam_ms: timing,
    disclaimer: z.string(),
    input_warning: z.string(),
  })
  .refine((a) => {
    const { resnet50: r, efficientnet_b7: e } = a.individual_models
    return (
      a.explanations.target_class === a.prediction.class_name &&
      a.ensemble.models_agree === (r.class_name === e.class_name) &&
      categories.every(
        (k) =>
          Math.abs(
            a.prediction.probabilities[k] -
              (r.probabilities[k] + e.probabilities[k]) / 2,
          ) < 1e-6,
      )
    )
  })
export type Analysis = z.infer<typeof schema>
export type Scan = {
  file: File
  width: number
  height: number
  dicom?: { ordinal: number; count: number }
}
export type Entry = {
  scan: Scan
  result: Analysis
  date: Date
  segmentation?: import('./Segmentation').SegResult
  segError?: string
}
const info = z.object({
  max_bytes: z.int().positive(),
  max_side: z.int().positive(),
  max_pixels: z.int().positive(),
  formats: z.array(z.string()),
  classes: z.object({
    glioma: z.literal(0),
    meningioma: z.literal(1),
    no_tumor: z.literal(2),
    pituitary: z.literal(3),
  }),
  models: z.object({
    resnet50: z.object({ resolution: z.literal(224), weight: z.literal(0.5) }),
    efficientnet_b7: z.object({
      resolution: z.literal(600),
      weight: z.literal(0.5),
    }),
  }),
})
export type Info = z.infer<typeof info>
const errors: Record<number, string> = {
  400: 'Invalid or unreadable image.',
  413: 'Image exceeds the upload limits.',
  415: 'Unsupported image format or mode.',
  422: 'Invalid request. Check the selected file.',
  429: 'Backend busy. Wait for the current analysis to finish, then retry.',
  500: 'Processing failed. Please retry.',
  503: 'Inference unavailable. Check the backend connection.',
}
async function request<T>(
  path: string,
  validator: z.ZodType<T>,
  signal?: AbortSignal,
  file?: File,
) {
  const timeout = AbortSignal.timeout(config.timeout)
  try {
    const body = file ? new FormData() : undefined
    if (file) body?.append('file', file, 'scan')
    const res = await fetch(config.api + '/api/v1/' + path, {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      method: file ? 'POST' : 'GET',
      body,
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
    })
    if (!res.ok) throw Error(errors[res.status] || 'Request rejected.')
    const parsed = validator.safeParse(await res.json())
    if (!parsed.success)
      throw Error('Unexpected API response. Check the service version.')
    return parsed.data
  } catch (e) {
    if (signal?.aborted) throw Error('Request cancelled.')
    if (timeout.aborted)
      throw Error('Request timed out. Check connectivity and retry.')
    if (e instanceof TypeError)
      throw Error('Backend offline. Check the connection and retry.')
    throw e instanceof SyntaxError ? Error('Invalid response.') : e
  }
}
export const api = {
  health: (s?: AbortSignal) =>
    request('health', z.object({ status: z.literal('alive') }), s),
  ready: (s?: AbortSignal) =>
    request(
      'ready',
      z.object({
        status: z.literal('ready'),
        models_loaded: z.literal(true),
        gradcam: z.literal(true),
        ensemble: z.literal(true),
        device: z.string(),
      }),
      s,
    ),
  models: (s?: AbortSignal) => request('models', info, s),
  predict: (f: File, s?: AbortSignal) => request('predict', schema, s, f),
  explain: (f: File, s?: AbortSignal) => request('explain', schema, s, f),
  analyze: (f: File, cam: boolean, s?: AbortSignal) =>
    request('analyze?include_gradcam=' + cam, schema, s, f),
}
export const png = (data: string) => 'data:image/png;base64,' + data
export async function checkMaps(a: Analysis, scan: Scan) {
  const e = a.explanations
  if (e.available) {
    try {
      await Promise.all(
        [e.resnet50_overlay, e.efficientnet_b7_overlay].map(async (b) => {
          if (!b?.startsWith('iVBORw0KGgo') || e.status !== 'valid')
            throw Error()
          const im = new Image()
          im.src = png(b)
          await im.decode()
          if (
            im.naturalWidth !== scan.width ||
            im.naturalHeight !== scan.height
          )
            throw Error()
        }),
      )
    } catch {
      a.status = 'partial'
      Object.assign(e, {
        available: false,
        status: 'failed',
        resnet50_overlay: null,
        efficientnet_b7_overlay: null,
      })
    }
  }
  return a
}
