import { useEffect, useRef, useState } from 'react'
import { z } from 'zod'
import { config } from './config'
import { png, type Entry, type Scan } from './api'
import './segmentation.css'

const encoded = z.string().startsWith('iVBOR')
const schema = z.object({
  model_version: z.string().startsWith('UNet-T1CE-v1-'),
  mask_png: encoded,
  overlay_png: encoded,
  width: z.int().positive(),
  height: z.int().positive(),
  foreground_pixels: z.int().nonnegative(),
  area_mm2: z.number().nonnegative().nullable(),
  source_sha256: z.string(),
  slice_number: z.int().nullable(),
})
export type SegResult = z.infer<typeof schema>

export async function segment(scan: Scan, body: FormData, signal: AbortSignal) {
  const d = scan.dicom
  const url = new URL(
    config.api +
      '/api/v1/' +
      (d ? 'dicom/segment?slice_number=' + d.ordinal + '&' : 'segment?') +
      'confirm_t1ce=true',
    location.href,
  )
  if (
    ![location.hostname, url.hostname].every((v) =>
      ['localhost', '127.0.0.1', '[::1]'].includes(v),
    )
  )
    throw Error('Local API required')
  const response = await fetch(url, {
    method: 'POST',
    body,
    redirect: 'error',
    cache: 'no-store',
    credentials: 'omit',
    signal: AbortSignal.any([signal, AbortSignal.timeout(config.timeout)]),
  })
  if (!response.ok)
    throw Error(response.status === 429 ? 'Busy' : 'Segmentation unavailable')
  const s = schema.parse(await response.json())
  const hash = Array.from(
    new Uint8Array(
      await crypto.subtle.digest('SHA-256', await scan.file.arrayBuffer()),
    ),
    (n) => n.toString(16).padStart(2, '0'),
  ).join('')
  if (
    s.width !== scan.width ||
    s.height !== scan.height ||
    s.source_sha256 !== hash ||
    s.slice_number !== (d?.ordinal ?? null) ||
    s.foreground_pixels > s.width * s.height ||
    (!d && s.area_mm2 !== null)
  )
    throw Error('Mismatch')
  for (const src of [s.mask_png, s.overlay_png]) {
    const im = new Image()
    im.src = png(src)
    await im.decode()
    if (im.naturalWidth !== s.width || im.naturalHeight !== s.height)
      throw Error('Invalid output')
  }
  return s
}

export function Segmentation({
  entry,
  save,
}: {
  entry: Entry
  save: (e: Entry) => void
}) {
  const [confirmed, confirm] = useState(false)
  const [opacity, change] = useState(55)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [src, setSrc] = useState('')
  const controller = useRef<AbortController | null>(null)
  const { scan, segmentation: s } = entry
  useEffect(() => {
    const url = URL.createObjectURL(scan.file)
    setSrc(url)
    return () => {
      URL.revokeObjectURL(url)
      controller.current?.abort()
    }
  }, [scan.file])
  async function run() {
    const c = (controller.current = new AbortController())
    setBusy(true)
    setError('')
    const body = new FormData()
    body.append('file', scan.file, 'scan')
    try {
      const segmentation = await segment(scan, body, c.signal)
      if (!c.signal.aborted) save({ ...entry, segmentation })
    } catch (e) {
      if (!c.signal.aborted)
        setError(
          e instanceof Error && e.message === 'Busy'
            ? 'Service busy. Retry shortly.'
            : 'Segmentation failed. Check model availability and input size, then retry.',
        )
    } finally {
      if (!c.signal.aborted) setBusy(false)
    }
  }
  return (
    <section className="card seg">
      <div className="eyebrow">RESEARCH · SINGLE SLICE</div>
      <h2>U-Net tumor segmentation</h2>
      <p>
        For contrast-enhanced T1 brain MRI only. Trained on tumor-positive
        glioma, meningioma and pituitary slices. The mask can miss lesions or
        mark healthy tissue. Grad-CAM shows separate classification evidence.
      </p>
      {s ? (
        <>
          <div className="seg-grid">
            <figure>
              <figcaption>
                {scan.dicom ? 'Converted slice' : 'Original MRI'}
              </figcaption>
              <img src={src || undefined} alt="Segmentation input" />
            </figure>
            <figure>
              <figcaption>Predicted mask overlay</figcaption>
              <div className="seg-layer">
                <img src={src || undefined} alt="Slice beneath mask" />
                <span
                  data-testid="seg-mask"
                  style={{
                    maskImage: 'url(' + png(s.mask_png) + ')',
                    opacity: opacity / 100,
                  }}
                />
              </div>
            </figure>
          </div>
          <div className="seg-tools">
            <strong>
              <i />
              Orange · predicted foreground
            </strong>
            <label>
              Mask opacity{' '}
              <input
                type="range"
                min="0"
                max="100"
                value={opacity}
                onChange={(e) => change(+e.target.value)}
              />
              {opacity}%
            </label>
          </div>
          <div className="seg-tools">
            <b>{s.foreground_pixels.toLocaleString()} pixels</b>
            <span>
              {s.area_mm2 === null
                ? 'Physical area unavailable without pixel spacing'
                : 'Estimated area ' + s.area_mm2.toFixed(2) + ' mm²'}
            </span>
            <small>{s.model_version}</small>
          </div>
          {!s.foreground_pixels && (
            <p>No pixels selected. This cannot rule out a tumor.</p>
          )}
          <p>
            One slice only. Volume and growth unavailable. PDF includes a fixed
            55% overlay.
          </p>
        </>
      ) : scan.dicom ? (
        <p>
          {entry.segError ||
            'Enable segmentation in the DICOM inspector before analysis to preserve spacing.'}
        </p>
      ) : (
        <>
          <label>
            <input
              type="checkbox"
              checked={confirmed}
              disabled={busy}
              onChange={(e) => confirm(e.target.checked)}
            />{' '}
            I confirm this is a de-identified contrast-enhanced T1 brain slice.
          </label>
          <button
            className="primary"
            disabled={!confirmed || busy}
            onClick={run}
          >
            {busy ? 'Segmenting…' : 'Run segmentation'}
          </button>
          {error && <p role="alert">{error}</p>}
        </>
      )}
    </section>
  )
}
