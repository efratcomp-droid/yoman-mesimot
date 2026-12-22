import { describe, expect, it, vi } from 'vitest'
import type { Category } from '../types/database'
import { MIN_CONFIDENCE, NotAnImageError, isImageFile, taskFromImage } from './imageTask'
import { ImageDecodeError } from './imageResize'
import { OcrCancelledError, type OcrResult } from './ocr'
import { toDateOnly } from './formatDate'

const CATEGORIES: Category[] = [
  { id: 'cat-finance', user_id: 'user-1', name: 'כספים', color: '#4A2C52', position: 0 },
]

function photo(name = 'IMG_0001.jpg', type = 'image/jpeg'): File {
  return new File([new Uint8Array([0xff, 0xd8, 0xff])], name, { type })
}

function depsReturning(result: OcrResult | Promise<OcrResult>) {
  const downscaled = new Blob(['small'], { type: 'image/jpeg' })
  return {
    downscaled,
    downscale: vi.fn(async () => downscaled),
    recognize: vi.fn(async () => result),
  }
}

describe('isImageFile', () => {
  it('accepts image types', () => {
    expect(isImageFile(photo())).toBe(true)
    expect(isImageFile(photo('a.heic', 'image/heic'))).toBe(true)
  })

  it('rejects other types', () => {
    expect(isImageFile(photo('doc.pdf', 'application/pdf'))).toBe(false)
    expect(isImageFile(photo('notes.txt', 'text/plain'))).toBe(false)
  })

  it('falls back to the extension when the type is missing', () => {
    expect(isImageFile(photo('scan.JPG', ''))).toBe(true)
    expect(isImageFile(photo('scan.docx', ''))).toBe(false)
  })
})

describe('taskFromImage', () => {
  it('feeds the recognized text to parseTaskText', async () => {
    const deps = depsReturning({
      text: 'חשבונית מס 4471\nספק: דפוס השרון\nדחוף, לתשלום מחר\n',
      confidence: 88,
    })
    const file = photo()

    const result = await taskFromImage(file, CATEGORIES, {}, deps)

    const tomorrow = new Date()
    tomorrow.setDate(tomorrow.getDate() + 1)
    expect(result).toEqual({
      status: 'ok',
      suggestion: {
        title: 'חשבונית מס 4471',
        notes: 'ספק: דפוס השרון\nדחוף, לתשלום מחר',
        categoryId: 'cat-finance',
        priority: 1,
        dueDate: toDateOnly(tomorrow),
      },
    })
    expect(deps.downscale).toHaveBeenCalledWith(file)
    // Recognition runs on the downscaled copy, not the full-size photo.
    expect(deps.recognize).toHaveBeenCalledWith(deps.downscaled, {})
  })

  it('passes the signal and progress callback to recognition', async () => {
    const deps = depsReturning({ text: 'משימה', confidence: 90 })
    const options = { signal: new AbortController().signal, onProgress: vi.fn() }

    await taskFromImage(photo(), CATEGORIES, options, deps)

    expect(deps.recognize).toHaveBeenCalledWith(deps.downscaled, options)
  })

  it('reports empty when no text was recognized', async () => {
    const deps = depsReturning({ text: '', confidence: 0 })
    expect(await taskFromImage(photo(), CATEGORIES, {}, deps)).toEqual({
      status: 'empty',
    })
  })

  it('reports empty when only symbols were recognized', async () => {
    const deps = depsReturning({ text: '| — .\n\n', confidence: 75 })
    expect(await taskFromImage(photo(), CATEGORIES, {}, deps)).toEqual({
      status: 'empty',
    })
  })

  it('reports empty for low-confidence noise rather than offering gibberish', async () => {
    const deps = depsReturning({ text: 'ןםץ ששש', confidence: MIN_CONFIDENCE - 1 })
    expect(await taskFromImage(photo(), CATEGORIES, {}, deps)).toEqual({
      status: 'empty',
    })
  })

  it('rejects a file that is not an image without decoding it', async () => {
    const deps = depsReturning({ text: 'x', confidence: 90 })

    await expect(
      taskFromImage(photo('doc.pdf', 'application/pdf'), CATEGORIES, {}, deps),
    ).rejects.toBeInstanceOf(NotAnImageError)
    expect(deps.downscale).not.toHaveBeenCalled()
    expect(deps.recognize).not.toHaveBeenCalled()
  })

  it('passes on a file that claims to be an image but cannot be decoded', async () => {
    const deps = depsReturning({ text: 'x', confidence: 90 })
    deps.downscale.mockRejectedValueOnce(new ImageDecodeError())

    await expect(taskFromImage(photo(), CATEGORIES, {}, deps)).rejects.toBeInstanceOf(
      ImageDecodeError,
    )
    expect(deps.recognize).not.toHaveBeenCalled()
  })

  it('passes on a cancellation', async () => {
    const deps = depsReturning(Promise.reject(new OcrCancelledError()))

    await expect(taskFromImage(photo(), CATEGORIES, {}, deps)).rejects.toBeInstanceOf(
      OcrCancelledError,
    )
  })
})
