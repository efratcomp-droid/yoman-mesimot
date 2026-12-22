/** Wider than this adds recognition time on a phone without helping a
 * photographed page: its text is already well over Tesseract's ideal size. */
export const MAX_OCR_WIDTH = 1600

export class ImageDecodeError extends Error {
  constructor() {
    super('The file could not be read as an image')
    this.name = 'ImageDecodeError'
  }
}

function loadImage(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file)
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new ImageDecodeError())
    image.src = url
  }).finally(() => URL.revokeObjectURL(url))
}

/**
 * Scales a photo down to at most MAX_OCR_WIDTH wide, in memory only.
 * An <img> rather than createImageBitmap, because drawing an <img> applies the
 * EXIF rotation an iPhone photo carries, so a portrait page is not read on
 * its side.
 */
export async function downscaleImage(
  file: Blob,
  maxWidth = MAX_OCR_WIDTH,
): Promise<Blob> {
  const image = await loadImage(file)
  const width = image.naturalWidth
  const height = image.naturalHeight
  if (!width || !height) {
    throw new ImageDecodeError()
  }

  const scale = Math.min(1, maxWidth / width)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const context = canvas.getContext('2d')
  if (!context) {
    throw new ImageDecodeError()
  }
  context.drawImage(image, 0, 0, canvas.width, canvas.height)

  try {
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new ImageDecodeError())),
        'image/jpeg',
        0.92,
      )
    })
  } finally {
    // iOS keeps a canvas's pixels until it is shrunk, and caps total canvas
    // memory per page; release it now rather than at garbage collection.
    canvas.width = 0
    canvas.height = 0
  }
}
