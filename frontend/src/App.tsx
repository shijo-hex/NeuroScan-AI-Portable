import { useEffect, useRef, useState, useCallback, lazy, Suspense } from 'react'
import {
  Link,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom'
import { motion } from 'motion/react'
import {
  LayoutDashboard,
  ScanLine,
  Layers3,
  History,
  ChartNoAxesCombined,
  Info,
  Settings2,
  BrainCircuit,
  PanelLeft,
  Sun,
  Moon,
  Menu,
  X,
  Plus,
  Upload,
  ArrowUpRight,
  ArrowRight,
  ShieldCheck,
  RefreshCw,
  Trash2,
  Activity,
  Database,
  Boxes,
  Target,
  Workflow,
  FileClock,
} from 'lucide-react'
import {
  api,
  checkMaps,
  type Entry,
  type Scan,
  type Info as ModelInfo,
} from './api'
import { config, disclaimer, labels, pct } from './config'
import { validate } from './file'
import { Switch } from './ui/Switch'
import { Brain } from './Brain'
import { Dicom, SliceNote } from './Dicom'
import { Segmentation } from './Segmentation'
import { Workspace, Explanation } from './Workspace'
import metrics from './metrics.json'
const Research = lazy(() => import('./Research'))
const nav = [
  ['/', 'Dashboard', LayoutDashboard],
  ['/analysis', 'MRI Analysis', ScanLine],
  ['/explain', 'Explainable AI', Layers3],
  ['/history', 'Session History', History],
  ['/performance', 'Model Performance', ChartNoAxesCombined],
  ['/about', 'About Project', Info],
  ['/settings', 'Settings', Settings2],
] as const
const themes = ['Dark', 'Light', 'System']
export default function App() {
  const [dicom, setDicom] = useState(false)
  const [theme, setTheme] = useState(localStorage.getItem('theme') || 'Dark')
  const [dark, setDark] = useState(true)
  const [mini, setMini] = useState(false),
    [open, setOpen] = useState(false)
  const [cam, setCam] = useState(true),
    [compact, setCompact] = useState(false)
  const [device, setDevice] = useState(''),
    [checking, setChecking] = useState(true)
  const [models, setModels] = useState<ModelInfo>()
  const [history, setHistory] = useState<Entry[]>([])
  const [scan, setScan] = useState<Scan>(),
    [entry, setEntry] = useState<Entry>()
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [reading, setReading] = useState(false)
  const input = useRef<HTMLInputElement>(null),
    active = useRef<AbortController | null>(null),
    seq = useRef(0),
    ping = useRef<AbortController | null>(null)
  const loc = useLocation(),
    go = useNavigate()
  const title = nav.find((n) => n[0] === loc.pathname)?.[1] || 'Dashboard'
  const refresh = useCallback(async () => {
    ping.current?.abort()
    const c = (ping.current = new AbortController())
    setChecking(true)
    try {
      const [, r, m] = await Promise.all([
        api.health(c.signal),
        api.ready(c.signal),
        api.models(c.signal),
      ])
      if (!c.signal.aborted) {
        setDevice(r.device)
        setModels(m)
      }
    } catch {
      if (!c.signal.aborted) setDevice('')
    } finally {
      if (!c.signal.aborted) setChecking(false)
    }
  }, [])
  useEffect(() => {
    refresh()
    const t = setInterval(() => {
      if (!document.hidden) refresh()
    }, 60000)
    return () => {
      clearInterval(t)
      ping.current?.abort()
      active.current?.abort()
    }
  }, [refresh])
  useEffect(() => {
    const q = matchMedia('(prefers-color-scheme: dark)')
    const change = () => {
      const d = theme === 'Dark' || (theme === 'System' && q.matches)
      document.documentElement.dataset.theme = d ? 'dark' : 'light'
      setDark(d)
    }
    change()
    q.addEventListener('change', change)
    localStorage.setItem('theme', theme)
    return () => q.removeEventListener('change', change)
  }, [theme])
  useEffect(() => {
    const q = matchMedia('(min-width:901px)')
    const close = () => setOpen(false)
    q.addEventListener('change', close)
    return () => q.removeEventListener('change', close)
  }, [])
  useEffect(() => {
    setOpen(false)
    window.scrollTo(0, 0)
    document.title = title + ' · ' + config.name
  }, [loc, title])
  const cancel = () => {
    seq.current++
    active.current?.abort()
    active.current = null
    setBusy(false)
    setReading(false)
    setError('')
  }
  function reset() {
    setDicom(false)
    cancel()
    setScan(undefined)
    setEntry(undefined)
  }
  function start() {
    reset()
    go('/analysis')
  }
  function view(e: Entry) {
    cancel()
    setScan(e.scan)
    setEntry(e)
    go('/analysis')
  }
  async function upload(file: File) {
    reset()
    go('/analysis')
    setReading(true)
    const version = seq.current
    try {
      const data = await validate(
        file,
        models ?? { max_bytes: 10485760, max_side: 4096, max_pixels: 4194304 },
      )
      if (version === seq.current) setScan(data)
    } catch (e) {
      if (version === seq.current) setError((e as Error).message)
    } finally {
      if (version === seq.current) setReading(false)
    }
  }
  async function analyze() {
    if (!scan || active.current || !device) return
    const c = (active.current = new AbortController())
    setBusy(true)
    setError('')
    try {
      const result = await checkMaps(
        await api.analyze(scan.file, cam, c.signal),
        scan,
      )
      if (c.signal.aborted) return
      const saved = { result, scan, date: new Date() }
      setHistory((h) => [saved, ...h].slice(0, config.limit))
      setEntry(saved)
    } catch (e) {
      if (!c.signal.aborted) {
        setError((e as Error).message)
        refresh()
      }
    } finally {
      if (c === active.current) {
        active.current = null
        setBusy(false)
      }
    }
  }
  const clear = () => {
    if (entry) reset()
    setHistory([])
  }
  const browse = () => input.current?.click()
  const recent = (full = false) => (
    <section className="card recent">
      <div className="between">
        <h2>
          {full ? 'Session analyses' : 'Recent analyses'}{' '}
          <span className="count">{history.length}</span>
        </h2>
        {full ? (
          <button disabled={!history.length} onClick={clear}>
            <Trash2 />
            Clear history
          </button>
        ) : (
          <Link to="/history">
            View history <ArrowRight />
          </Link>
        )}
      </div>
      {!history.length ? (
        <div className="empty">
          <FileClock />
          <div>
            <strong>No analyses yet</strong>
            <p>Completed scans will appear here during this session.</p>
          </div>
        </div>
      ) : (
        (full ? history : history.slice(0, 3)).map((e) => (
          <div key={e.result.request_id} className="historyrow">
            <button className="rowlink" onClick={() => view(e)}>
              <ScanLine />
              <span>
                {labels[e.result.prediction.class_name]} ·{' '}
                {pct(e.result.prediction.confidence)}
                <small>
                  {e.scan.dicom &&
                    'DICOM slice ' + e.scan.dicom.ordinal + ' · '}
                  {e.date.toLocaleString()}
                </small>
              </span>
              <span>
                {e.result.ensemble.models_agree ? 'Agreement' : 'Disagreement'}
                <small>{e.result.processing_time_ms.toFixed(1)} ms</small>
              </span>
              <ArrowRight />
            </button>
            {full && (
              <button
                aria-label="Remove analysis"
                onClick={() => {
                  if (entry === e) reset()
                  setHistory((h) => h.filter((v) => v !== e))
                }}
              >
                <Trash2 />
              </button>
            )}
          </div>
        ))
      )}
    </section>
  )
  const settings = (
    <section className="card settings">
      <h2>Workspace preferences</h2>
      <label>
        Appearance
        <select value={theme} onChange={(e) => setTheme(e.target.value)}>
          {themes.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>
      <label>
        Grad-CAM for future analyses
        <Switch checked={cam} onCheckedChange={setCam} />
      </label>
      <label>
        Compact spacing
        <Switch checked={compact} onCheckedChange={setCompact} />
      </label>
      <div className="between">
        Backend · {device.toUpperCase() || 'Offline'}
        <button onClick={refresh} disabled={checking}>
          <RefreshCw />
          Check connection
        </button>
      </div>
      <div className="between">
        Session history · {history.length} of {config.limit}
        <button onClick={clear} disabled={!history.length}>
          Clear history
        </button>
      </div>
      <p>Only appearance is saved. The model configuration is read-only.</p>
    </section>
  )
  const dashboard = (
    <>
      <section
        className="hero"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          if (e.dataTransfer.files[0]) upload(e.dataTransfer.files[0])
        }}
      >
        <Brain />
        <div className="herotext">
          <div className="eyebrow">
            <Activity /> RESEARCH WORKSPACE
          </div>
          <h1>Brain MRI analysis</h1>
          <p>
            Classify brain MRI scans with two neural networks and explore their
            predictions with Grad-CAM.
          </p>
          <div className="actions">
            <button className="primary" onClick={start}>
              <Plus />
              New MRI Analysis
            </button>
            <button onClick={browse}>
              <Upload />
              Upload MRI
            </button>
          </div>
        </div>
      </section>
      <div className="dashgrid">
        <section className="card">
          <div className="between">
            <h2>Validation performance</h2>
            <Link to="/performance" aria-label="View model performance">
              <ArrowUpRight />
            </Link>
          </div>
          <p>Weighted ensemble · 3,129 validation images</p>
          <div className="scores">
            {[
              ['Accuracy', metrics.models[2].accuracy],
              ['Macro-F1', metrics.models[2].macro_f1],
            ].map(([k, v]) => (
              <div key={k}>
                <b>{pct(Number(v))}</b>
                <p>{k}</p>
                <div className="track">
                  <i style={{ width: Number(v) * 100 + '%' }} />
                </div>
              </div>
            ))}
          </div>
          <div className="meta">
            <Database />
            21,672 dataset images <span>·</span> 4 classes
          </div>
        </section>
        <section className="card">
          <div className="between">
            <h2>Model pipeline</h2>
            <Link to="/explain" aria-label="Explore explainable AI">
              <ArrowUpRight />
            </Link>
          </div>
          <p>Two trained CNNs · Equal probability weights</p>
          <div className="pipeline">
            {(
              [
                ['ResNet-50', '224 × 224', Boxes],
                ['EfficientNet-B7', '600 × 600', Workflow],
              ] as const
            ).map(([name, res, Icon]) => (
              <div key={name}>
                <Icon />
                <strong>{name}</strong>
                <small>{res}</small>
                <b>50%</b>
              </div>
            ))}
          </div>
          <Link to="/explain" className="meta">
            <Target />
            Explore Grad-CAM <ArrowRight />
          </Link>
        </section>
      </div>
      {recent()}
    </>
  )
  return (
    <div
      className={
        'shell ' +
        (mini ? 'mini ' : '') +
        (open ? 'opened ' : '') +
        (compact ? 'compact' : '')
      }
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOpen(false)
      }}
    >
      <input
        hidden
        aria-label="Upload MRI file"
        type="file"
        accept=".jpg,.jpeg,.png,image/jpeg,image/png"
        ref={input}
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) upload(f)
          e.target.value = ''
        }}
      />
      {open && (
        <button
          className="shade"
          tabIndex={-1}
          aria-label="Close menu"
          onClick={() => setOpen(false)}
        />
      )}
      <aside>
        <div className="brand">
          <BrainCircuit />
          <strong>{config.name}</strong>
          <button
            aria-label="Close navigation"
            className="mobile"
            onClick={() => setOpen(false)}
          >
            <X />
          </button>
        </div>
        <nav>
          {nav.map(([path, name, Icon], i) => (
            <div key={path}>
              {[0, 4].includes(i) && (
                <small>{i ? 'PROJECT' : 'WORKSPACE'}</small>
              )}
              <NavLink to={path} title={name} aria-label={name}>
                <Icon />
                <span>{name}</span>
              </NavLink>
            </div>
          ))}
        </nav>
        <div className="privacy">
          <ShieldCheck />
          <div>
            <strong>Session only</strong>
            <small>In-memory history</small>
          </div>
        </div>
      </aside>
      <div className="body" inert={open}>
        <header>
          <button
            className="desktop"
            aria-label="Toggle sidebar"
            onClick={() => setMini(!mini)}
          >
            <PanelLeft />
          </button>
          <button
            className="mobile"
            aria-label="Open navigation"
            onClick={() => {
              setOpen(true)
              requestAnimationFrame(() =>
                document
                  .querySelector<HTMLButtonElement>('aside button')
                  ?.focus(),
              )
            }}
          >
            <Menu />
          </button>
          <strong>{title}</strong>
          <button
            className={'status ' + (device ? 'ok' : '')}
            onClick={refresh}
            title="Check backend connection"
          >
            <i />
            {device ? 'Connected' : checking ? 'Checking' : 'Offline'}
            {device && <small>{device.toUpperCase()}</small>}
          </button>
          <button
            aria-label="Toggle theme"
            onClick={() => setTheme(dark ? 'Light' : 'Dark')}
          >
            {dark ? <Sun /> : <Moon />}
          </button>
        </header>
        <main>
          {!device && !checking && (
            <div className="alert">
              Backend unavailable. Analysis is paused.{' '}
              <button onClick={refresh}>Retry connection</button>
            </div>
          )}
          <motion.div
            key={loc.pathname}
            initial={{ opacity: 0.6 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.16 }}
            className="stack"
          >
            <Routes>
              <Route
                path="/analysis"
                element={
                  <>
                    {!scan && !reading && (
                      <div className="dc-modes">
                        <button aria-pressed={!dicom} onClick={reset}>
                          JPEG / PNG
                        </button>
                        <button
                          aria-pressed={dicom}
                          onClick={() => {
                            cancel()
                            setDicom(true)
                          }}
                        >
                          DICOM series
                        </button>
                      </div>
                    )}
                    <SliceNote scan={scan} />
                    {dicom && !scan ? (
                      <Dicom
                        cam={cam}
                        setCam={setCam}
                        ready={!!device}
                        save={(e) => {
                          setHistory((h) => [e, ...h].slice(0, config.limit))
                          setScan(e.scan)
                          setEntry(e)
                          setDicom(false)
                        }}
                      />
                    ) : (
                      <Workspace
                        {...{
                          entry,
                          scan,
                          error,
                          busy,
                          reading,
                          browse,
                          upload,
                          reset,
                          cancel,
                          analyze,
                          cam,
                          setCam,
                          device,
                          models,
                        }}
                      />
                    )}
                    {entry && (
                      <Segmentation
                        key={entry.result.request_id}
                        entry={entry}
                        save={(updated) => {
                          setEntry(updated)
                          setHistory((previous) =>
                            previous.map((item) =>
                              item === entry ? updated : item,
                            ),
                          )
                        }}
                      />
                    )}
                  </>
                }
              />
              <Route
                path="/explain"
                element={
                  <>
                    <SliceNote scan={(entry || history[0])?.scan} />
                    <Explanation entry={entry || history[0]} start={start} />
                  </>
                }
              />
              <Route
                path="/history"
                element={
                  <>
                    <p>
                      In memory only · Last {config.limit} analyses. Refresh or
                      close this page to end the session.
                    </p>
                    {recent(true)}
                  </>
                }
              />
              {['/performance', '/about'].map((path) => (
                <Route
                  key={path}
                  path={path}
                  element={
                    <Suspense fallback={<p>Loading research…</p>}>
                      <Research about={path === '/about'} />
                    </Suspense>
                  }
                />
              ))}
              <Route path="/settings" element={settings} />
              <Route path="*" element={dashboard} />
            </Routes>
          </motion.div>
          <footer>
            <ShieldCheck />
            {disclaimer}
          </footer>
        </main>
      </div>
    </div>
  )
}
