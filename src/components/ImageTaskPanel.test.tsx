import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ImageTaskResult } from '../lib/imageTask'
import type { OcrProgress, RecognizeOptions } from '../lib/ocr'
import type { ParsedTask } from '../lib/parseTaskText'
import ImageTaskPanel from './ImageTaskPanel'

type TaskFromImage = (typeof import('../lib/imageTask'))['taskFromImage']

const { taskFromImage } = vi.hoisted(() => ({ taskFromImage: vi.fn<TaskFromImage>() }))

vi.mock('../lib/imageTask', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/imageTask')>()),
  taskFromImage,
}))

const onParsed = vi.fn()
const onPasteInstead = vi.fn()
const onClose = vi.fn()

const SUGGESTION: ParsedTask = {
  title: 'חשבונית מס 4471',
  notes: '',
  categoryId: null,
  priority: 2,
  dueDate: null,
}

function photo(name = 'IMG_0001.jpg', type = 'image/jpeg'): File {
  return new File([new Uint8Array([1, 2, 3])], name, { type })
}

function renderPanel() {
  return render(
    <ImageTaskPanel
      categories={[]}
      onParsed={onParsed}
      onPasteInstead={onPasteInstead}
      onClose={onClose}
    />,
  )
}

function cameraInput(): HTMLInputElement {
  return screen.getByLabelText('צילום מסמך')
}

function galleryInput(): HTMLInputElement {
  return screen.getByLabelText('בחירה מהגלריה')
}

/** A recognition the test finishes, reports progress on, or watches being
 * cancelled. */
function pendingRecognition() {
  let resolve!: (result: ImageTaskResult) => void
  let options!: RecognizeOptions
  taskFromImage.mockImplementationOnce((_file, _categories, opts) => {
    options = opts ?? {}
    return new Promise((res) => {
      resolve = res
    })
  })
  return {
    finish: (result: ImageTaskResult) =>
      act(async () => {
        resolve(result)
      }),
    progress: (p: OcrProgress) => act(() => options.onProgress?.(p)),
    signal: () => options.signal!,
  }
}

describe('ImageTaskPanel', () => {
  beforeEach(() => {
    taskFromImage.mockReset()
    onParsed.mockClear()
    onPasteInstead.mockClear()
    onClose.mockClear()
  })

  it('offers the rear camera and, separately, the photo library', () => {
    renderPanel()

    expect(cameraInput()).toHaveAttribute('capture', 'environment')
    expect(cameraInput()).toHaveAttribute('accept', 'image/*')
    // With capture set iOS goes straight to the camera, so the gallery needs
    // its own input without it.
    expect(galleryInput()).not.toHaveAttribute('capture')
    expect(galleryInput()).toHaveAttribute('accept', 'image/*')
  })

  it('opens the recognized task as a suggestion', async () => {
    taskFromImage.mockResolvedValueOnce({ status: 'ok', suggestion: SUGGESTION })
    renderPanel()
    const file = photo()

    await userEvent.upload(cameraInput(), file)

    expect(taskFromImage).toHaveBeenCalledWith(file, [], expect.any(Object))
    expect(onParsed).toHaveBeenCalledWith(SUGGESTION)
  })

  it('clears the file input so no reference to the photo is kept', async () => {
    taskFromImage.mockResolvedValueOnce({ status: 'ok', suggestion: SUGGESTION })
    renderPanel()
    const input = galleryInput()

    await userEvent.upload(input, photo())

    expect(input.value).toBe('')
    expect(input.files).toHaveLength(0)
  })

  it('shows progress with a percentage while working', async () => {
    const recognition = pendingRecognition()
    renderPanel()
    await userEvent.upload(cameraInput(), photo())

    expect(screen.getByText('טוען את מנוע הזיהוי…')).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0')

    recognition.progress({ phase: 'recognize', percent: 65 })

    expect(screen.getByText('מזהה טקסט בתמונה…')).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '65')
    expect(screen.getByText('65%')).toBeInTheDocument()

    await recognition.finish({ status: 'ok', suggestion: SUGGESTION })
    expect(onParsed).toHaveBeenCalled()
  })

  it('cancels mid-recognition and ignores a result that arrives afterwards', async () => {
    const recognition = pendingRecognition()
    renderPanel()
    const user = userEvent.setup()
    await user.upload(cameraInput(), photo())
    recognition.progress({ phase: 'recognize', percent: 40 })

    await user.click(screen.getByRole('button', { name: 'ביטול' }))

    expect(recognition.signal().aborted).toBe(true)
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
    expect(cameraInput()).toBeInTheDocument()

    await recognition.finish({ status: 'ok', suggestion: SUGGESTION })
    expect(onParsed).not.toHaveBeenCalled()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('stops the recognition when the panel is closed under it', async () => {
    const recognition = pendingRecognition()
    const { unmount } = renderPanel()
    await userEvent.upload(cameraInput(), photo())

    unmount()

    expect(recognition.signal().aborted).toBe(true)
  })

  it('suggests a better photo or pasting when no text is found', async () => {
    taskFromImage.mockResolvedValueOnce({ status: 'empty' })
    renderPanel()
    const user = userEvent.setup()

    await user.upload(cameraInput(), photo())

    const message = screen.getByRole('status')
    expect(message).toHaveTextContent('לא זוהה טקסט בתמונה')
    expect(message).toHaveTextContent('בתאורה טובה יותר')
    expect(message).toHaveTextContent('להדביק את הטקסט ידנית')
    expect(onParsed).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'הדבקת טקסט' }))
    expect(onPasteInstead).toHaveBeenCalled()
  })

  it('says so when the chosen file is not an image', async () => {
    const actual =
      await vi.importActual<typeof import('../lib/imageTask')>('../lib/imageTask')
    taskFromImage.mockImplementationOnce(actual.taskFromImage)
    renderPanel()

    // The accept attribute is only a hint: a desktop file dialog can still
    // hand over any file.
    fireEvent.change(galleryInput(), {
      target: { files: [photo('invoice.pdf', 'application/pdf')] },
    })

    expect(await screen.findByRole('status')).toHaveTextContent('הקובץ שנבחר אינו תמונה')
    expect(onParsed).not.toHaveBeenCalled()
  })

  it('explains a failed engine download', async () => {
    const { OcrLoadError } = await import('../lib/ocr')
    taskFromImage.mockRejectedValueOnce(new OcrLoadError(new Error('offline')))
    renderPanel()

    await userEvent.upload(cameraInput(), photo())

    expect(screen.getByRole('status')).toHaveTextContent('לא הצלחנו לטעון את מנוע הזיהוי')
  })
})
