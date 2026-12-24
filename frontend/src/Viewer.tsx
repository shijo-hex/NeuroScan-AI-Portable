import { useState, useRef, useEffect } from 'react'
import {
  ZoomIn,
  ZoomOut,
  Maximize,
  Minimize,
  RotateCcw,
  Download,
} from 'lucide-react'
import { png, type Entry } from './api'
import { labels, names, pct } from './config'

const modes = {
  all: 'Side by side',
  original: 'Original only',
  r: 'ResNet-50',
  e: 'EfficientNet-B7',
  or: 'Original + ResNet-50',
  oe: 'Original + EfficientNet-B7',
}
const ids = {
  all: [0, 1, 2],
  original: [0],
  r: [1],
  e: [2],
  or: [0, 1],
  oe: [0, 2],
}
export default function Viewer({
  entry,
  image,
}: {
  entry: Entry
  image: string
}) {
  const [mode, select] = useState<keyof typeof modes>('all')
  const [zoom, setZoom] = useState(1),
    [blend, setBlend] = useState(100)
  const [pan, move] = useState({ x: 0, y: 0 }),
    drag = useRef({ x: 0, y: 0 })
  const panel = useRef<HTMLElement>(null)
  const [full, setFull] = useState(false)
  useEffect(() => {
    const change = () => setFull(document.fullscreenElement === panel.current)
    document.addEventListener('fullscreenchange', change)
    return () => document.removeEventListener('fullscreenchange', change)
  }, [])
  const a = entry.result,
    e = a.explanations
  if (!e.available)
    return (
      <section className="card">
        <h2>Grad-CAM unavailable</h2>
        <p>
          {e.status === 'not_requested'
            ? 'Grad-CAM was disabled for this scan.'
            : 'No valid overlays were returned. The classification result is still available.'}
        </p>
      </section>
    )
  const slides = [
    {
      title: entry.scan.dicom ? 'Converted slice' : 'Original MRI',
      src: image,
      pred: null,
    },
    ...(['resnet50', 'efficientnet_b7'] as const).map((m) => ({
      title: names[m],
      src: png(
        e[m === 'resnet50' ? 'resnet50_overlay' : 'efficientnet_b7_overlay']!,
      ),
      pred: a.individual_models[m],
    })),
  ]
  function scale(v: number) {
    setZoom(v)
    move({ x: 0, y: 0 })
  }
  function bounded(v: number) {
    return Math.min((zoom - 1) * 50, Math.max((1 - zoom) * 50, v))
  }
  return (
    <section className="card viewer" ref={panel}>
      <div className="between wrap">
        <h2>Grad-CAM comparison</h2>
        <span>Target · {labels[e.target_class]}</span>
      </div>
      <div className="between wrap toolbar">
        <select
          aria-label="Comparison mode"
          value={mode}
          onChange={(ev) => select(ev.target.value as keyof typeof modes)}
        >
          {Object.entries(modes).map(([k, m]) => (
            <option key={k} value={k}>
              {entry.scan.dicom ? m.replace('Original', 'Converted') : m}
            </option>
          ))}
        </select>
        <div className="actions">
          <button
            aria-label="Zoom out"
            disabled={zoom <= 1}
            onClick={() => scale(zoom - 0.5)}
          >
            <ZoomOut />
          </button>
          <span>{zoom}×</span>
          <button
            aria-label="Zoom in"
            disabled={zoom >= 5}
            onClick={() => scale(zoom + 0.5)}
          >
            <ZoomIn />
          </button>
          <button aria-label="Reset view" onClick={() => scale(1)}>
            <RotateCcw />
          </button>
          <button
            aria-label="Fullscreen"
            onClick={() =>
              full
                ? document.exitFullscreen()
                : panel.current?.requestFullscreen()
            }
          >
            {full ? <Minimize /> : <Maximize />}
          </button>
        </div>
      </div>
      <div className={'slides n' + ids[mode].length}>
        {ids[mode].map((i) => {
          const s = slides[i]
          return (
            <div key={i}>
              <div className="between">
                <strong>{s.title}</strong>
                {i > 0 && (
                  <a
                    aria-label={'Download ' + s.title}
                    download={s.title + '-GradCAM.png'}
                    href={s.src}
                  >
                    <Download />
                  </a>
                )}
              </div>
              <div
                className="viewport"
                tabIndex={0}
                role="group"
                aria-label={s.title + ' · zoom then use arrow keys to pan'}
                style={{
                  touchAction: zoom > 1 ? 'none' : 'pan-y',
                  cursor: zoom > 1 ? 'grab' : 'default',
                }}
                onKeyDown={(ev) => {
                  if (ev.key.startsWith('Arrow') && zoom > 1) {
                    ev.preventDefault()
                    move({
                      x: bounded(
                        pan.x +
                          (ev.key === 'ArrowLeft'
                            ? 5
                            : ev.key === 'ArrowRight'
                              ? -5
                              : 0),
                      ),
                      y: bounded(
                        pan.y +
                          (ev.key === 'ArrowUp'
                            ? 5
                            : ev.key === 'ArrowDown'
                              ? -5
                              : 0),
                      ),
                    })
                  }
                }}
                onPointerDown={(ev) => {
                  const el = ev.currentTarget
                  el.setPointerCapture(ev.pointerId)
                  drag.current = {
                    x: ev.clientX - (pan.x * el.clientWidth) / 100,
                    y: ev.clientY - (pan.y * el.clientHeight) / 100,
                  }
                }}
                onPointerMove={(ev) => {
                  const el = ev.currentTarget
                  if (el.hasPointerCapture(ev.pointerId) && zoom > 1)
                    move({
                      x: bounded(
                        (100 * (ev.clientX - drag.current.x)) / el.clientWidth,
                      ),
                      y: bounded(
                        (100 * (ev.clientY - drag.current.y)) / el.clientHeight,
                      ),
                    })
                }}
              >
                <div
                  style={{
                    transform:
                      'translate(' +
                      pan.x +
                      '%,' +
                      pan.y +
                      '%) scale(' +
                      zoom +
                      ')',
                  }}
                >
                  <img
                    draggable={false}
                    src={image || undefined}
                    alt={entry.scan.dicom ? 'Converted slice' : 'Original MRI'}
                  />
                  {i > 0 && (
                    <img
                      draggable={false}
                      src={s.src}
                      alt={s.title + ' Grad-CAM'}
                      style={{ opacity: blend / 100 }}
                    />
                  )}
                </div>
              </div>
              <small>
                {s.pred
                  ? labels[s.pred.class_name] + ' · ' + pct(s.pred.confidence)
                  : entry.scan.width + ' × ' + entry.scan.height + ' px'}
              </small>
            </div>
          )
        })}
      </div>
      {mode !== 'original' && (
        <div className="between wrap">
          <label>
            Overlay blend{' '}
            <input
              aria-label="Overlay blend"
              type="range"
              min="0"
              max="100"
              value={blend}
              onChange={(ev) => setBlend(+ev.target.value)}
            />{' '}
            {blend}%
          </label>
          <span>
            Lower <i className="legend" /> Higher influence
          </span>
        </div>
      )}
      <p>
        Drag or use arrow keys after zooming. Blend fades between the original
        and the supplied overlay. Colors are relative to each map. Highlights
        influence the class score and cannot confirm tumor location or
        boundaries.
      </p>
    </section>
  )
}
