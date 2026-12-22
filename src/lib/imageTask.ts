import type { Category } from '../types/database'
import { downscaleImage } from './imageResize'
import { recognizeText, type OcrResult, type RecognizeOptions } from './ocr'
import { parseTaskText, type ParsedTask } from './parseTaskText'

export class NotAnImageError extends Error {
  constructor() {
    super('The chosen file is not an image')
    this.name = 'NotAnImageError'
  }
}

export type ImageTaskResult =
  { status: 'ok'; suggestion: ParsedTask } | { status: 'empty' }

/** Below this Tesseract is reading noise (a blurred or dark photo, or no text
 * at all), and the "title" it would offer is gibberish. */
export const MIN_CONFIDENCE = 30

const IMAGE_EXTENSION = /\.(jpe?g|png|gif|webp|heic|heif|bmp|tiff?)$/i

/** Some pickers leave the type empty; the file name is the fallback. */
export function isImageFile(file: File): boolean {
  if (file.type) {
    return file.type.startsWith('image/')
  }
  return IMAGE_EXTENSION.test(file.name)
}

export interface ImageTaskDeps {
  downscale: (file: Blob) => Promise<Blob>
  recognize: (image: Blob, options: RecognizeOptions) => Promise<OcrResult>
}

const defaultDeps: ImageTaskDeps = {
  downscale: downscaleImage,
  recognize: recognizeText,
}

/**
 * Photo -> task suggestion. The text goes through the same parseTaskText as a
 * paste. The image exists only in memory for the length of this call.
 */
export async function taskFromImage(
  file: File,
  categories: Category[],
  options: RecognizeOptions = {},
  deps: ImageTaskDeps = defaultDeps,
): Promise<ImageTaskResult> {
  if (!isImageFile(file)) {
    throw new NotAnImageError()
  }

  const image = await deps.downscale(file)
  const { text, confidence } = await deps.recognize(image, options)
  if (confidence < MIN_CONFIDENCE) {
    return { status: 'empty' }
  }

  const suggestion = parseTaskText(text, categories)
  return suggestion ? { status: 'ok', suggestion } : { status: 'empty' }
}
