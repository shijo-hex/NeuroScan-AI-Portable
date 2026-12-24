import { jsPDF } from 'jspdf'
import {
  categories,
  config,
  labels,
  models,
  names,
  pct,
  disclaimer,
} from './config'
import { type Entry, png } from './api'
export async function report(
  { scan, result: a, date, segmentation: s }: Entry,
  original: string,
) {
  const doc = new jsPDF({ format: 'a4', unit: 'mm', compress: true })
  function text(
    s: string,
    x: number,
    y: number,
    size = 10,
    bold = false,
    color = '#193044',
  ) {
    doc
      .setFont('helvetica', bold ? 'bold' : 'normal')
      .setFontSize(size)
      .setTextColor(color)
      .text(s, x, y)
  }
  doc.setFillColor('#102637').rect(0, 0, 210, 32, 'F')
  text(config.name.slice(0, 36), 14, 15, 17, true, '#FFFFFF')
  text('MRI RESEARCH ANALYSIS', 14, 24, 9, true, '#64E4CE')
  text(
    date.toISOString().replace('T', ' ').slice(0, 19) + ' UTC',
    145,
    17,
    9,
    false,
    '#FFFFFF',
  )
  text('Analysis ID    ' + a.request_id, 14, 42, 9)
  text('AI-predicted category', 14, 55, 10, true)
  text(
    labels[a.prediction.class_name] + '   /   ' + pct(a.prediction.confidence),
    14,
    65,
    19,
    true,
    '#087266',
  )
  text('Ensemble class probabilities', 14, 78, 12, true)
  categories.forEach((k, i) => {
    const y = 88 + 8 * i
    text(labels[k], 14, y)
    doc.setFillColor('#e3ebee').rect(57, y - 3, 100, 3, 'F')
    doc
      .setFillColor('#138778')
      .rect(57, y - 3, a.prediction.probabilities[k] * 100, 3, 'F')
    text(pct(a.prediction.probabilities[k]), 166, y)
  })
  text(
    a.ensemble.models_agree ? 'Models agree' : 'Models disagree',
    14,
    126,
    12,
    true,
  )
  models.forEach((m, i) => {
    const p = a.individual_models[m],
      y = 136 + 8 * i
    text(names[m] + '   (50%)', 14, y)
    text(labels[p.class_name], 83, y)
    text(pct(p.confidence), 166, y)
  })
  text(
    'MRI comparison   /   Target: ' + labels[a.prediction.class_name],
    14,
    159,
    12,
    true,
  )
  const e = a.explanations
  const images = e.available
    ? [original, png(e.resnet50_overlay!), png(e.efficientnet_b7_overlay!)]
    : [original]
  for (const [i, src] of images.entries()) {
    const im = new Image()
    im.src = src
    await im.decode()
    const canvas = document.createElement('canvas')
    canvas.width = scan.width
    canvas.height = scan.height
    canvas.getContext('2d')!.drawImage(im, 0, 0)
    const x = 14 + i * 62,
      f = 58 / Math.max(scan.width, scan.height),
      w = f * scan.width,
      h = f * scan.height
    doc.setFillColor('#06090f').rect(x, 165, 58, 58, 'F')
    doc.addImage(
      canvas.toDataURL('image/png'),
      'PNG',
      x + (58 - w) / 2,
      165 + (58 - h) / 2,
      w,
      h,
    )
    text(
      [
        scan.dicom ? 'Converted slice' : 'Original MRI',
        'ResNet-50 Grad-CAM',
        'EfficientNet-B7 Grad-CAM',
      ][i],
      x,
      229,
      9,
      true,
    )
  }
  text(
    e.available
      ? 'Grad-CAM highlights regions influencing the target score. Each overlay is normalized independently.'
      : 'Grad-CAM unavailable for this analysis (' + e.status + ').',
    14,
    240,
    9,
  )
  text(
    'Grad-CAM cannot establish tumor location or boundaries. It is separate from U-Net segmentation.',
    14,
    246,
    9,
  )
  text(
    'Model probabilities are uncalibrated. Patient-level independence remains unverified.',
    14,
    252,
    9,
  )
  if (scan.dicom)
    text(
      'DICOM slice ' +
        scan.dicom.ordinal +
        ' of ' +
        scan.dicom.count +
        ' only. Acquisition compatibility and clinical performance are unverified.',
      14,
      258,
      9,
      true,
    )
  doc.setFontSize(10)
  doc.setTextColor('#193044')
  doc.text(doc.splitTextToSize(disclaimer, 180), 14, 268)
  if (s) {
    doc.addPage()
    text('U-Net segmentation', 14, 22, 18, true)
    text('Single contrast-enhanced T1 slice  /  ' + s.model_version, 14, 32)
    text('Analysis ID    ' + a.request_id, 14, 40, 9)
    text('Binary mask', 14, 57, 11, true)
    text('Predicted overlay', 108, 57, 11, true)
    const scale = 88 / Math.max(s.width, s.height)
    for (const [i, img] of [s.mask_png, s.overlay_png].entries()) {
      doc.addImage(
        png(img),
        'PNG',
        14 + 94 * i,
        63,
        s.width * scale,
        s.height * scale,
      )
    }
    text(
      'White mask pixels and orange overlay indicate predicted foreground (55% opacity).',
      14,
      162,
    )
    text('Foreground pixels    ' + s.foreground_pixels, 14, 176, 11, true)
    text(
      s.area_mm2 === null
        ? 'Physical area unavailable without pixel spacing.'
        : 'Estimated slice area    ' + s.area_mm2.toFixed(2) + ' mm²',
      14,
      186,
      11,
      true,
    )
    text(
      'No volume or growth estimate. Grad-CAM is a separate classification explanation.',
      14,
      201,
    )
    text(
      'Trained on tumor-positive glioma, meningioma and pituitary slices only.',
      14,
      211,
    )
    text(
      'Masks may miss lesions or include healthy tissue. An empty mask cannot exclude disease.',
      14,
      221,
    )
    doc.text(doc.splitTextToSize(disclaimer, 180), 14, 245)
  }
  doc.save('MRI-research-' + a.request_id.slice(0, 8) + '.pdf')
}
