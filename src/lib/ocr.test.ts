import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  OcrCancelledError,
  OcrLoadError,
  recognizeText,
  toOverallProgress,
  type OcrProgress,
} from './ocr'

type Logger = (message: { status: string; progress: number }) => void

const { createWorker, worker } = vi.hoisted(() => {
  const worker = {
    recognize: vi.fn(),
    terminate: vi.fn(async () => ({})),
  }
  return { worker, createWorker: vi.fn() }
})

vi.mock('tesseract.js', () => ({
  default: { createWorker, OEM: { LSTM_ONLY: 1 } },
}))

const IMAGE = new Blob(['jpeg'], { type: 'image/jpeg' })

function loggerOf(): Logger {
  return createWorker.mock.calls[0][2].logger as Logger
}

/** A promise that settles only when the test says so. */
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('toOverallProgress', () => {
  it('maps each Tesseract stage onto one climbing bar', () => {
    expect(toOverallProgress('loading tesseract core', 0)).toEqual({
      phase: 'engine',
      percent: 0,
    })
    expect(toOverallProgress('loading language traineddata', 1)).toEqual({
      phase: 'model',
      percent: 28,
    })
    expect(toOverallProgress('recognizing text', 0.5)).toEqual({
      phase: 'recognize',
      percent: 65,
    })
    expect(toOverallProgress('recognizing text', 1)).toEqual({
      phase: 'recognize',
      percent: 100,
    })
  })

  it('ignores stages it does not know', () => {
    expect(toOverallProgress('something new', 0.5)).toBeNull()
  })
})

describe('recognizeText', () => {
  beforeEach(() => {
    createWorker.mockReset()
    worker.recognize.mockReset()
    worker.terminate.mockClear()
  })

  it('loads everything from this site, keeps no second cache, and frees the worker', async () => {
    createWorker.mockResolvedValue(worker)
    worker.recognize.mockResolvedValue({ data: { text: 'שלום', confidence: 91 } })

    const result = await recognizeText(IMAGE)

    expect(result).toEqual({ text: 'שלום', confidence: 91 })
    expect(worker.recognize).toHaveBeenCalledWith(IMAGE)
    const [lang, oem, options] = createWorker.mock.calls[0]
    expect(lang).toBe('heb')
    expect(oem).toBe(1)
    const origin = window.location.origin
    for (const key of ['workerPath', 'corePath', 'langPath']) {
      expect(options[key]).toMatch(new RegExp(`^${origin}${__OCR_ASSET_PATH__}`))
    }
    expect(options.workerPath).toMatch(/worker\.min\.js$/)
    expect(options.cacheMethod).toBe('none')
    expect(options.workerBlobURL).toBe(false)
    await flush()
    expect(worker.terminate).toHaveBeenCalled()
  })

  it('reports progress as one number that only climbs', async () => {
    const progress: OcrProgress[] = []
    const recognition = deferred<{ data: { text: string; confidence: number } }>()
    createWorker.mockResolvedValue(worker)
    worker.recognize.mockReturnValue(recognition.promise)

    const running = recognizeText(IMAGE, { onProgress: (p) => progress.push(p) })
    await flush()
    const log = loggerOf()
    log({ status: 'loading tesseract core', progress: 1 })
    log({ status: 'loading language traineddata', progress: 0.5 })
    log({ status: 'recognizing text', progress: 0.5 })
    // A stage restarting at 0 must not drag the bar back.
    log({ status: 'loading tesseract core', progress: 0 })
    log({ status: 'recognizing text', progress: 1 })
    recognition.resolve({ data: { text: 'x', confidence: 80 } })
    await running

    expect(progress.map((p) => p.percent)).toEqual([0, 15, 23, 65, 100])
    expect(progress.at(-1)?.phase).toBe('recognize')
  })

  it('stops mid-recognition when cancelled and terminates the worker', async () => {
    const controller = new AbortController()
    createWorker.mockResolvedValue(worker)
    worker.recognize.mockReturnValue(new Promise(() => {}))

    const running = recognizeText(IMAGE, { signal: controller.signal })
    await flush()
    expect(worker.recognize).toHaveBeenCalled()

    controller.abort()

    await expect(running).rejects.toBeInstanceOf(OcrCancelledError)
    expect(worker.terminate).toHaveBeenCalled()
  })

  it('terminates a worker that finishes starting after the cancel', async () => {
    const controller = new AbortController()
    const starting = deferred<typeof worker>()
    createWorker.mockReturnValue(starting.promise)

    const running = recognizeText(IMAGE, { signal: controller.signal })
    await flush()
    controller.abort()
    await expect(running).rejects.toBeInstanceOf(OcrCancelledError)
    expect(worker.terminate).not.toHaveBeenCalled()

    starting.resolve(worker)
    await flush()
    expect(worker.terminate).toHaveBeenCalled()
    expect(worker.recognize).not.toHaveBeenCalled()
  })

  it('does not start at all when already cancelled', async () => {
    const controller = new AbortController()
    controller.abort()

    await expect(
      recognizeText(IMAGE, { signal: controller.signal }),
    ).rejects.toBeInstanceOf(OcrCancelledError)
    expect(createWorker).not.toHaveBeenCalled()
  })

  it('reports a failed engine or model download as a load error', async () => {
    createWorker.mockRejectedValue(
      new Error('Network error while fetching heb.traineddata'),
    )

    await expect(recognizeText(IMAGE)).rejects.toBeInstanceOf(OcrLoadError)
  })
})
