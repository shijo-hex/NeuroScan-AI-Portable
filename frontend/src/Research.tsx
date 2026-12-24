import { useState } from 'react'
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  LabelList,
} from 'recharts'
import metrics from './metrics.json'
import { pct, labels, categories, config } from './config'
const models = ['ResNet-50', 'EfficientNet-B7', 'Ensemble']
const scores = [
  'accuracy',
  'macro_precision',
  'macro_recall',
  'macro_f1',
] as const
const titles = ['Accuracy', 'Macro precision', 'Macro recall', 'Macro-F1']
const aboutText = [
  [
    'Project objective',
    'Explore explainable four-class classification of brain MRI images. The Crystal Clean dataset contains 21,672 images labeled glioma, meningioma, no tumor or pituitary tumor.',
  ],
  [
    'Transfer learning',
    'ResNet-50 uses residual connections to learn image features. EfficientNet-B7 balances network depth, width and image resolution. Both start from ImageNet weights and were fine-tuned for four MRI classes.',
  ],
  [
    'Weighted prediction',
    'FastAPI receives an original image. Python, Pillow and NumPy support preprocessing. PyTorch runs each classifier at its own resolution. The ensemble averages the two probability vectors and selects the largest value.',
  ],
  [
    'Explaining a result',
    'Grad-CAM weights convolutional features by their class-score gradients. Both networks explain the same ensemble-selected class. The maps are exploratory and cannot establish tumor boundaries.',
  ],
  [
    'Evaluation and interface',
    'Scikit-learn supports validation metrics. React, TypeScript, HTML and CSS present the results. The held-out partition is reserved. Patient-level independence remains unverified.',
  ],
  [
    'Future scope',
    'Authentication, PostgreSQL storage, Docker and cloud access are planned. U-Net segmentation, physical area, volume and longitudinal growth studies are optional extensions requiring separate data and validation.',
  ],
]
function Chart({
  title,
  items,
  unit = '',
  max,
}: {
  title: string
  items: [string, number][]
  unit?: string
  max?: number
}) {
  return (
    <section className="card">
      <h2>{title}</h2>
      <div className="chart">
        <ResponsiveContainer width="100%" height={196} minWidth={1}>
          <BarChart
            layout="vertical"
            margin={{ right: 64, left: 0 }}
            data={items.map(([name, value]) => ({
              name,
              value,
              label: value + unit,
            }))}
          >
            <CartesianGrid horizontal={false} stroke="var(--line)" />
            <XAxis type="number" hide domain={[0, max ?? 'dataMax']} />
            <YAxis
              type="category"
              dataKey="name"
              width={106}
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 11, fill: 'var(--fg)' }}
            />
            <Bar
              dataKey="value"
              barSize={14}
              radius={[0, 5, 5, 0]}
              fill="var(--accent)"
              isAnimationActive={false}
            >
              <LabelList
                dataKey="label"
                position="right"
                fill="var(--fg)"
                fontSize={11}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  )
}
export default function Research({ about }: { about: boolean }) {
  const [idx, set] = useState(2)
  if (about)
    return (
      <>
        <h1>{config.name}</h1>
        <div className="dashgrid">
          {aboutText.map(([t, p]) => (
            <section className="card prose" key={t}>
              <h2>{t}</h2>
              <p>{p}</p>
            </section>
          ))}
        </div>
      </>
    )
  return (
    <>
      <section className="card prose">
        <h2>Validation results · 3,129 images</h2>
        <p>
          Each network contributes 50% of each class probability. The highest
          validation macro-F1 occurred at equal weights. Paired bootstrap
          intervals included zero, so statistical superiority has not been
          established. No held-out results are shown.
        </p>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Metric</th>
                {models.map((m) => (
                  <th key={m}>{m}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {scores.map((k, i) => (
                <tr key={k}>
                  <td>{titles[i]}</td>
                  {metrics.models.map((m, j) => (
                    <td key={j}>{pct(m[k])}</td>
                  ))}
                </tr>
              ))}
              <tr>
                <td>Errors</td>
                {metrics.models.map((m, j) => (
                  <td key={j}>{m.incorrect}</td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      <div className="dashgrid">
        <Chart
          title="Validation macro-F1"
          items={models.map((m, i) => [
            m,
            +(metrics.models[i].macro_f1 * 100).toFixed(2),
          ])}
          unit="%"
          max={100}
        />
        <Chart
          title="Ensemble F1 by class"
          items={categories.map((k) => [
            labels[k],
            +(metrics.classF1[k] * 100).toFixed(2),
          ])}
          unit="%"
          max={100}
        />
        <Chart
          title="Validation errors"
          items={models.map((m, i) => [m, metrics.models[i].incorrect])}
        />
        <Chart
          title="Training time · minutes"
          items={metrics.minutes.map((v, i) => [
            models[i],
            +v.toFixed(i ? 3 : 2),
          ])}
        />
        <Chart
          title="Dataset split · 21,672 images"
          items={[
            ['Training', 14602],
            ['Validation', 3129],
            ['Reserved', 3941],
          ]}
        />
        <section className="card prose">
          <h2>Validation confusion matrix</h2>
          <select
            aria-label="Confusion matrix model"
            value={idx}
            onChange={(e) => set(+e.target.value)}
          >
            {models.map((m, i) => (
              <option key={m} value={i}>
                {m}
              </option>
            ))}
          </select>
          <p>Rows are reference labels. Columns are predictions.</p>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Class</th>
                  {categories.map((k) => (
                    <th key={k}>{labels[k]}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {metrics.models[idx].confusion_matrix.map((row, i) => (
                  <tr key={i}>
                    <td>{labels[categories[i]]}</td>
                    {row.map((v, j) => (
                      <td key={j} className={i === j ? 'best' : ''}>
                        {v}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </>
  )
}
