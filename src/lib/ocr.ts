/**
 * Reads text from an image entirely in the browser, with Tesseract and its
 * Hebrew model. The library, its engine and the model are all served from
 * this site (see vite.config.ts) and loaded only the first time a photo is
 * read, so the app's own start-up does not pay for them.
 */

export type OcrPhase = 'engine' | 'model' | 'recognize'

export interface OcrProgress {
  phase: OcrPhase
  /** 0-100 across the whole run, never moving backwards. */
  percent: number
}

export interface OcrResult {
  text: string
  /** Tesseract's mean word confidence, 0-100. */
  confidence: number
}

export interface RecognizeOptions {
  signal?: AbortSignal
  onProgress?: (progress: OcrProgress) => void
}

export class OcrCancelledError extends Error {
  constructor() {
    super('OCR cancelled')
    this.name = 'OcrCancelledError'
  }
}

export class OcrLoadError extends Error {
  constructor(cause: unknown) {
    super('OCR engine failed to load', { cause })
    this.name = 'OcrLoadError'
  }
}

/**
 * Tesseract reports each stage from 0 to 1 on its own. Each stage is given a
 * slice of one bar so the number only climbs. The engine and model downloads
 * report just a start and an end, so they get small slices; reading the image
 * is the stage that reports steadily and takes the longest.
 */
const STAGES: Record<string, { phase: OcrPhase; from: number; to: number }> = {
  'loading tesseract core': { phase: 'engine', from: 0, to: 15 },
  'initializing tesseract': { phase: 'engine', from: 15, to: 18 },
  'loading language traineddata': { phase: 'model', from: 18, to: 28 },
  'initializing api': { phase: 'model', from: 28, to: 30 },
  'recognizing text': { phase: 'recognize', from: 30, to: 100 },
}

export function toOverallProgress(status: string, progress: number): OcrProgress | null {
  const stage = STAGES[status]
  if (!stage) {
    return null
  }
  const clamped = Math.min(1, Math.max(0, progress))
  return {
    phase: stage.phase,
    percent: Math.round(stage.from + (stage.to - stage.from) * clamped),
  }
}

function assetUrl(path: string): string {
  // The worker fetches from its own location, so every path is made absolute.
  return new URL(`${__OCR_ASSET_PATH__}${path}`, window.location.href).href
}

/** Rejects as soon as the signal fires, whatever the work is waiting on. */
function untilAborted(signal: AbortSignal | undefined): Promise<never> {
  return new Promise((_, reject) => {
    if (!signal) {
      return
    }
    if (signal.aborted) {
      reject(new OcrCancelledError())
      return
    }
    signal.addEventListener('abort', () => reject(new OcrCancelledError()), {
      once: true,
    })
  })
}

export async function recognizeText(
  image: Blob,
  { signal, onProgress }: RecognizeOptions = {},
): Promise<OcrResult> {
  const aborted = untilAborted(signal)
  // Keeps an unawaited rejection from surfacing as unhandled once the race is
  // already settled.
  aborted.catch(() => {})

  let highest = 0
  const report = (status: string, progress: number) => {
    const overall = toOverallProgress(status, progress)
    if (overall && overall.percent >= highest) {
      highest = overall.percent
      onProgress?.(overall)
    }
  }
  report('loading tesseract core', 0)

  let tesseract: typeof import('tesseract.js')
  try {
    const module = await Promise.race([import('tesseract.js'), aborted])
    // tesseract.js is CommonJS; depending on the bundler its API is either
    // the namespace itself or its default export.
    tesseract = (module as { default?: typeof import('tesseract.js') }).default ?? module
  } catch (error) {
    if (error instanceof OcrCancelledError) throw error
    throw new OcrLoadError(error)
  }

  const workerPromise = tesseract.createWorker('heb', tesseract.OEM.LSTM_ONLY, {
    workerPath: assetUrl('worker.min.js'),
    corePath: assetUrl('core'),
    langPath: assetUrl('lang'),
    gzip: true,
    // The service worker already keeps the model. Tesseract's own IndexedDB
    // copy would store the same megabytes a second time.
    cacheMethod: 'none',
    // A blob: worker may not be controlled by the service worker, which
    // would download the engine and model again every time.
    workerBlobURL: false,
    logger: (message) => report(message.status, message.progress),
  })

  let worker: Awaited<typeof workerPromise> | null = null
  try {
    try {
      worker = await Promise.race([workerPromise, aborted])
    } catch (error) {
      if (error instanceof OcrCancelledError) throw error
      throw new OcrLoadError(error)
    }

    const { data } = await Promise.race([worker.recognize(image), aborted])
    return { text: data.text ?? '', confidence: data.confidence ?? 0 }
  } finally {
    // Always released: the engine holds tens of megabytes, too much to keep
    // resident on a phone between photos. On cancel the worker may still be
    // starting, so it is stopped as soon as it exists.
    if (worker) {
      void worker.terminate().catch(() => {})
    } else {
      void workerPromise.then((late) => late.terminate()).catch(() => {})
    }
  }
}
