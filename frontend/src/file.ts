import type { Info, Scan } from './api'
export async function validate(
  file: File,
  limits: Pick<Info, 'max_bytes' | 'max_side' | 'max_pixels'>,
): Promise<Scan> {
  if (!file.size) throw Error('The selected file is empty.')
  if (file.size > limits.max_bytes)
    throw Error('File exceeds ' + limits.max_bytes / 1048576 + ' MiB.')
  if (!['image/png', 'image/jpeg'].includes(file.type))
    throw Error('Select a JPEG or PNG image.')
  const d = new DataView(await file.arrayBuffer())
  let w = 0,
    h = 0
  const mode =
    'Only single-frame RGB or 8-bit grayscale JPEG and PNG images are supported.'
  const corrupt = 'Image is unreadable or does not match its file type.'
  if (file.type === 'image/png') {
    if (
      d.byteLength < 33 ||
      d.getUint32(0) !== 0x89504e47 ||
      d.getUint32(4) !== 0x0d0a1a0a
    )
      throw Error(corrupt)
    w = d.getUint32(16)
    h = d.getUint32(20)
    if (![0, 2].includes(d.getUint8(25)) || d.getUint8(24) !== 8)
      throw Error(mode)
    for (let i = 8; i + 12 <= d.byteLength; i += 12 + d.getUint32(i)) {
      if (d.getUint32(i + 4) === 0x6163544c) throw Error(mode)
    }
  } else {
    if (d.byteLength < 12 || d.getUint16(0) !== 0xffd8) throw Error(corrupt)
    for (let i = 2; i + 10 < d.byteLength;) {
      if (d.getUint8(i++) !== 255) break
      while (i < d.byteLength && d.getUint8(i) === 255) i++
      if (i + 9 >= d.byteLength) break
      const tag = d.getUint8(i++),
        length = d.getUint16(i)
      if (tag === 226 && d.getUint32(i + 2) === 0x4d504600) throw Error(mode)
      if ([192, 193, 194].includes(tag)) {
        h = d.getUint16(i + 3)
        w = d.getUint16(i + 5)
        if (![1, 3].includes(d.getUint8(i + 7))) throw Error(mode)
        break
      }
      if (length < 2) break
      i += length
    }
  }
  if (!w || !h) throw Error(corrupt)
  if (
    Math.max(w, h) > limits.max_side ||
    w * h > limits.max_pixels ||
    Math.max(w, h) > 224 * Math.min(w, h)
  )
    throw Error('Image exceeds dimension, pixel or aspect ratio limits.')
  const url = URL.createObjectURL(file)
  try {
    const im = new Image()
    im.src = url
    await im.decode()
    return { file, width: im.naturalWidth, height: im.naturalHeight }
  } catch {
    throw Error(corrupt)
  } finally {
    URL.revokeObjectURL(url)
  }
}
