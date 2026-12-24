import { useState, useEffect, useRef } from 'react'
import { z } from 'zod'
import { Layers3, ChevronLeft, ChevronRight, Upload } from 'lucide-react'
import { config } from './config'
import { type Entry, type Scan, png, schema, checkMaps } from './api'
import { Switch } from './ui/Switch'
import './dicom.css'
import { segment } from './Segmentation'

const integer = z.int().positive()
const inspection = z
  .object({
    rows: integer,
    columns: integer,
    width: integer,
    height: integer,
    count: integer.max(64),
    plane: z.string(),
    pixel_format: z.string(),
    acquisition: z.string(),
    contrast: z.string(),
    step_mm: z.number().nullable(),
    spacing_mm: z.tuple([z.number(), z.number()]),
    warning: z.string(),
    slices: z.array(
      z.object({
        ordinal: integer,
        offset_mm: z.number(),
        eligible: z.boolean(),
        reason: z.string(),
        scaling: z.string(),
        preview_png: z.string().startsWith('iVBOR'),
      }),
    ),
  })
  .refine(
    (s) =>
      s.slices.length === s.count &&
      s.slices.every((v, i) => v.ordinal === i + 1),
  )
const selection = z.object({
  slice_number: integer,
  count: integer,
  png_sha256: z.string(),
  result: schema,
})

export function SliceNote({ scan }: { scan?: Scan }) {
  const d = scan?.dicom
  return d ? (
    <div className="slice-note">
      <strong>
        Converted DICOM slice {d.ordinal} of {d.count}
      </strong>{' '}
      · Single-slice probabilities only. Training compatibility and clinical
      performance are unverified.
    </div>
  ) : null
}

export function Dicom({
  cam,
  setCam,
  ready,
  save,
}: {
  cam: boolean
  setCam: (v: boolean) => void
  ready: boolean
  save: (entry: Entry) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const active = useRef<AbortController | null>(null)
  const [allowed, allow] = useState(false)
  const [t1ce, confirmT1] = useState(false)
  const [series, setSeries] = useState<z.infer<typeof inspection>>()
  const [files, setFiles] = useState<File[]>([])
  const [index, select] = useState(0)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const slice = series?.slices[index]
  useEffect(() => () => active.current?.abort(), [])
  function clear() {
    active.current?.abort()
    active.current = null
    setSeries(undefined)
    setFiles([])
    select(0)
    setBusy('')
    setError('')
    allow(false)
    confirmT1(false)
  }
  async function submit(items: File[], analyze = false) {
    if (active.current || !allowed || !items.length) return
    setError('')
    if (
      items.length > 64 ||
      items.some((f) => !f.size || f.size > 8388608) ||
      items.reduce((n, f) => n + f.size, 0) >= 50331648
    ) {
      setError(
        'Choose 1–64 nonempty files up to 8 MiB each and under 48 MiB combined.',
      )
      return
    }
    const url = new URL(
      config.api +
        '/api/v1/dicom/' +
        (analyze
          ? 'analyze?slice_number=' + (index + 1) + '&include_gradcam=' + cam
          : 'inspect'),
      location.href,
    )
    if (
      ![location.hostname, url.hostname].every((h) =>
        ['localhost', '127.0.0.1', '[::1]'].includes(h),
      )
    ) {
      setError('DICOM import requires a local workspace and local API.')
      return
    }
    const controller = new AbortController()
    active.current = controller
    setBusy(analyze ? 'Analyzing slice…' : 'Inspecting series…')
    const body = new FormData()
    items.forEach((f) => body.append('files', f, 'slice.dcm'))
    try {
      const response = await fetch(url, {
        method: 'POST',
        body,
        redirect: 'error',
        cache: 'no-store',
        credentials: 'omit',
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(config.timeout),
        ]),
      })
      const data = await response.json()
      if (controller.signal.aborted) return
      if (!response.ok) {
        setError(
          typeof data?.message === 'string' && data.request_id
            ? data.message
            : 'Import failed. Check the series and try again.',
        )
        return
      }
      if (!analyze) {
        setSeries(inspection.parse(data))
        setFiles(items)
        select(0)
        return
      }
      if (!series || !slice?.eligible) return
      const a = selection.parse(data)
      const bytes = Uint8Array.from(atob(slice.preview_png), (s) =>
        s.charCodeAt(0),
      )
      const hash = Array.from(
        new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
        (n) => n.toString(16).padStart(2, '0'),
      ).join('')
      if (
        hash !== a.png_sha256 ||
        a.slice_number !== slice.ordinal ||
        a.count !== series.count
      ) {
        setError(
          'The analyzed slice differs from the preview. Clear and inspect again.',
        )
        return
      }
      const scan = {
        file: new File([bytes], 'converted-slice.png', { type: 'image/png' }),
        width: series.width,
        height: series.height,
        dicom: { ordinal: slice.ordinal, count: series.count },
      }
      const result = await checkMaps(a.result, scan)
      const entry: Entry = { scan, result, date: new Date() }
      if (t1ce && !controller.signal.aborted) {
        setBusy('Segmenting…')
        try {
          entry.segmentation = await segment(scan, body, controller.signal)
        } catch {
          entry.segError =
            'Segmentation unavailable. Re-inspect the series to retry. Classification succeeded.'
        }
      }
      if (!controller.signal.aborted) save(entry)
    } catch {
      if (!controller.signal.aborted)
        setError(
          'Could not verify the response. Check the local service or try fewer files.',
        )
    } finally {
      if (active.current === controller) {
        active.current = null
        setBusy('')
      }
    }
  }
  return (
    <section className="card dc">
      <div className="between">
        <h2>
          <Layers3 /> MR series inspector
        </h2>
        {(busy || series) && (
          <button onClick={clear}>{busy ? 'Cancel' : 'Clear series'}</button>
        )}
      </div>
      {series && slice ? (
        <div className="dc-layout">
          <div>
            <div className="dc-image">
              <img
                src={png(slice.preview_png)}
                alt={'Converted slice ' + slice.ordinal}
              />
              <span>
                {series.plane} · {slice.ordinal} / {series.count}
              </span>
            </div>
            <div className="dc-step">
              <button
                aria-label="Previous slice"
                disabled={!!busy || !index}
                onClick={() => select(index - 1)}
              >
                <ChevronLeft />
              </button>
              <input
                aria-label="Slice number"
                type="range"
                min={1}
                max={series.count}
                value={index + 1}
                disabled={!!busy || series.count === 1}
                onChange={(e) => select(Number(e.target.value) - 1)}
              />
              <button
                aria-label="Next slice"
                disabled={!!busy || index + 1 === series.count}
                onClick={() => select(index + 1)}
              >
                <ChevronRight />
              </button>
            </div>
          </div>
          <div className="dc-details">
            <div className="eyebrow">
              MR · {series.plane} · {series.acquisition}
            </div>
            <h2>
              Slice {slice.ordinal} of {series.count}
            </h2>
            <dl>
              {[
                [
                  'Source → preview',
                  series.columns +
                    ' × ' +
                    series.rows +
                    ' → ' +
                    series.width +
                    ' × ' +
                    series.height,
                ],
                ['Row × column spacing', series.spacing_mm.join(' × ') + ' mm'],
                ['Offset from first', slice.offset_mm + ' mm'],
                [
                  'Slice step',
                  series.step_mm === null
                    ? 'Single image'
                    : Number(series.step_mm.toFixed(4)) + ' mm',
                ],
                ['Stored pixels', series.pixel_format],
                ['Intensity', slice.scaling],
                ['Contrast', series.contrast],
              ].map(([key, v]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            <p className="dc-warning">{series.warning}</p>
            {slice.eligible ? (
              <>
                <label className="between">
                  Grad-CAM <Switch checked={cam} onCheckedChange={setCam} />
                </label>
                <label>
                  <input
                    type="checkbox"
                    disabled={!!busy}
                    checked={t1ce}
                    onChange={(e) => confirmT1(e.target.checked)}
                  />{' '}
                  Include U-Net segmentation. I confirm this is a
                  contrast-enhanced T1 brain slice.
                </label>
                <p>
                  Trained only on tumor-positive glioma, meningioma and
                  pituitary images. Sequence cannot be verified automatically.
                </p>
                <button
                  className="primary"
                  disabled={!ready || !!busy}
                  onClick={() => submit(files, true)}
                >
                  {busy || 'Analyze slice ' + slice.ordinal}
                </button>
              </>
            ) : (
              <strong role="status">{slice.reason}</strong>
            )}
          </div>
        </div>
      ) : (
        <div className="dc-intro">
          <div className="eyebrow">LOCAL IMPORT · RESEARCH ONLY</div>
          <h2>Inspect a brain MRI</h2>
          <p>
            Choose one image or a single series. Slices are ordered by position.
            Only standard axial slices can proceed to analysis.
          </p>
          <p>
            Classic MR · Uncompressed little endian · 64 files max · 8 MiB each
            · 48 MiB request
          </p>
          <label>
            <input
              type="checkbox"
              checked={allowed}
              disabled={!!busy}
              onChange={(e) => allow(e.target.checked)}
            />
            I have permission to use these de-identified images and checked the
            pixels for identifying text and features.
          </label>
          <input
            hidden
            ref={input}
            aria-label="DICOM instances"
            type="file"
            multiple
            onChange={(e) => {
              const items = Array.from(e.target.files || [])
              e.target.value = ''
              void submit(items)
            }}
          />
          <button
            className="primary"
            disabled={!allowed || !!busy}
            onClick={() => input.current?.click()}
          >
            <Upload />
            {busy || 'Choose DICOM files'}
          </button>
          <p>
            Files stay local. Only the selected conversion and its results enter
            session history. Exported reports include pixels.
          </p>
        </div>
      )}
      {error && (
        <p className="dc-warning" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}
