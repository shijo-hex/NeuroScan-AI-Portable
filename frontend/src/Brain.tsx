import { useEffect, useRef } from 'react'

// Procedural cover illustration. This never receives scan or model data.
export function Brain() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = ref.current!.getContext('2d')!
    const { sin, cos, pow, abs, PI } = Math
    ctx.clearRect(0, 0, 960, 640)
    ctx.save()
    ctx.translate(480, 320)
    for (let i = 0; i < 180; i++) {
      ctx.rotate(PI / 90)
      ctx.strokeStyle = i % 15 ? '#438b9955' : '#86fffabb'
      ctx.beginPath()
      ctx.moveTo(0, 282)
      ctx.lineTo(0, i % 15 ? 288 : 297)
      ctx.stroke()
    }
    for (const r of [256, 301, 364]) {
      ctx.strokeStyle = '#6dcfcf35'
      ctx.beginPath()
      ctx.arc(0, 0, r, 0, 2 * PI)
      ctx.stroke()
    }
    ctx.strokeStyle = '#55d1cb55'
    ctx.setLineDash([5, 10])
    ctx.beginPath()
    ctx.moveTo(-420, 0)
    ctx.lineTo(420, 0)
    ctx.moveTo(0, -320)
    ctx.lineTo(0, 320)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.rotate(0.22)
    for (const sign of [-1, 1]) {
      for (let i = 0; i <= 168; i++) {
        const a = PI * (i / 168 - 0.5)
        const y = sin(a),
          r = pow(cos(a), 0.82)
        let last = [0, 0]
        for (let j = 0; j <= 118; j++) {
          const b = (PI * j) / 118
          const x = (1 + cos(b)) / 2
          const u = x * r,
            v = y
          const fold =
            sin(u * 14 + sin(v * 9 + sign) * 2.4 + v * 4) +
            sin(v * 19 + sin(u * 9 + v * 4) * 2 + sign * 0.6) +
            0.35 * cos(u * 27 - v * 12)
          const trench = Math.exp(-fold * fold * 3)
          const scale =
            1 -
            0.092 * trench +
            0.035 * sin(v * 9 + u * 12) +
            0.025 * sin(26 * v + sign)
          const z = sin(b) * r * scale
          const px =
            sign * (5 + (x * r * 191 * (1 + 0.11 * y) + 24 * (1 - r)) * scale) +
            z * 26
          const py = 233 * y * scale - 36 * z + 8 * sin(10 * u + sign) * r
          const t = (1 - 0.84 * trench) * (0.55 + 0.45 * abs(cos(b * 1.9)))
          ctx.strokeStyle = 'rgba(43,230,222,' + (0.13 + 0.5 * t) + ')'
          if (j) {
            ctx.beginPath()
            ctx.moveTo(last[0], last[1])
            ctx.lineTo(px, py)
            ctx.stroke()
          }
          last = [px, py]
          ctx.fillStyle =
            'rgba(' + (40 + 137 * t) + ',255,244,' + (0.16 + 0.84 * t) + ')'
          const size = 1.1 + 1.7 * t
          ctx.fillRect(px, py, size, size)
        }
      }
    }
    ctx.restore()
  }, [])
  return (
    <canvas
      className="art"
      aria-hidden="true"
      width={960}
      height={640}
      ref={ref}
    />
  )
}
