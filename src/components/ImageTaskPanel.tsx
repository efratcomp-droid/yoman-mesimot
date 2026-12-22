import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { ImageDecodeError } from '../lib/imageResize'
import { NotAnImageError, taskFromImage } from '../lib/imageTask'
import { OcrCancelledError, OcrLoadError, type OcrPhase } from '../lib/ocr'
import type { ParsedTask } from '../lib/parseTaskText'
import type { Category } from '../types/database'
import { FOCUS_RING } from './taskFields'

const PHASE_LABEL: Record<OcrPhase, string> = {
  engine: 'טוען את מנוע הזיהוי…',
  model: 'טוען את מודל העברית…',
  recognize: 'מזהה טקסט בתמונה…',
}

const MESSAGES = {
  empty:
    'לא זוהה טקסט בתמונה. אפשר לצלם שוב בתאורה טובה יותר, קרוב ובמקביל לדף, או להדביק את הטקסט ידנית.',
  notImage: 'הקובץ שנבחר אינו תמונה. בחרי צילום של מסמך.',
  load: 'לא הצלחנו לטעון את מנוע הזיהוי. בפעם הראשונה צריך חיבור לרשת — בדקי את החיבור ונסי שוב.',
  failed: 'הזיהוי נכשל. נסי שוב, או הדביקי את הטקסט ידנית.',
}

type PanelState =
  | { kind: 'choose' }
  | { kind: 'working'; phase: OcrPhase; percent: number }
  | { kind: 'error'; message: string; offerPaste: boolean }

interface ImageTaskPanelProps {
  categories: Category[]
  onParsed: (suggestion: ParsedTask) => void
  onPasteInstead: () => void
  onClose: () => void
}

const OPTION_CLASS = `flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-[11px] border border-line bg-card px-3 text-center font-medium text-plum focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-plum`

function ImageTaskPanel({
  categories,
  onParsed,
  onPasteInstead,
  onClose,
}: ImageTaskPanelProps) {
  const [state, setState] = useState<PanelState>({ kind: 'choose' })
  const controllerRef = useRef<AbortController | null>(null)

  // Closing the bar mid-recognition must stop the worker, not leave it
  // running unseen.
  useEffect(() => () => controllerRef.current?.abort(), [])

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target
    const file = input.files?.[0]
    // Cleared at once so the same photo can be picked again, and so the
    // input holds no reference to the image after this.
    input.value = ''
    if (!file) {
      return
    }

    const controller = new AbortController()
    controllerRef.current = controller
    setState({ kind: 'working', phase: 'engine', percent: 0 })

    try {
      const result = await taskFromImage(file, categories, {
        signal: controller.signal,
        onProgress: ({ phase, percent }) => {
          if (!controller.signal.aborted) {
            setState({ kind: 'working', phase, percent })
          }
        },
      })
      if (controller.signal.aborted) {
        return
      }
      if (result.status === 'empty') {
        setState({ kind: 'error', message: MESSAGES.empty, offerPaste: true })
        return
      }
      setState({ kind: 'choose' })
      onParsed(result.suggestion)
    } catch (error) {
      if (error instanceof OcrCancelledError || controller.signal.aborted) {
        return
      }
      if (error instanceof NotAnImageError || error instanceof ImageDecodeError) {
        setState({ kind: 'error', message: MESSAGES.notImage, offerPaste: false })
        return
      }
      setState({
        kind: 'error',
        message: error instanceof OcrLoadError ? MESSAGES.load : MESSAGES.failed,
        offerPaste: true,
      })
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null
      }
    }
  }

  const cancel = () => {
    controllerRef.current?.abort()
    controllerRef.current = null
    setState({ kind: 'choose' })
  }

  if (state.kind === 'working') {
    return (
      <div className="flex flex-col gap-2 pt-2">
        <div className="flex items-center justify-between text-[13px] text-plum">
          <span>{PHASE_LABEL[state.phase]}</span>
          <span dir="ltr" className="font-medium tabular-nums">
            {new Intl.NumberFormat('he-IL', { style: 'percent' }).format(
              state.percent / 100,
            )}
          </span>
        </div>
        <div
          role="progressbar"
          aria-label="התקדמות הזיהוי"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={state.percent}
          className="h-2 overflow-hidden rounded-full bg-lilac"
        >
          <div
            className="h-full rounded-full bg-plum transition-[width] duration-300 motion-safe:animate-pulse"
            style={{ width: `${Math.max(state.percent, 3)}%` }}
          />
        </div>
        {state.phase !== 'recognize' && (
          <p className="m-0 text-[12.5px] text-muted">
            בפעם הראשונה המנוע והמודל יורדים למכשיר, וזה עשוי לקחת עד דקה.
          </p>
        )}
        <button
          type="button"
          onClick={cancel}
          className={`min-h-11 rounded-[11px] border border-line bg-card text-plum ${FOCUS_RING}`}
        >
          ביטול
        </button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2 pt-2">
      {state.kind === 'error' && (
        <p role="status" className="m-0 text-[13px] text-rose">
          {state.message}
        </p>
      )}
      <div className="flex gap-2">
        <label className={OPTION_CLASS}>
          צילום מסמך
          <input
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFile}
            className="sr-only"
          />
        </label>
        <label className={OPTION_CLASS}>
          בחירה מהגלריה
          <input type="file" accept="image/*" onChange={handleFile} className="sr-only" />
        </label>
      </div>
      <div className="flex gap-2">
        {state.kind === 'error' && state.offerPaste && (
          <button
            type="button"
            onClick={onPasteInstead}
            className={`min-h-11 flex-1 rounded-[11px] border border-line bg-lilac font-medium text-plum ${FOCUS_RING}`}
          >
            הדבקת טקסט
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          className={`min-h-11 flex-1 rounded-[11px] border border-line bg-card text-plum ${FOCUS_RING}`}
        >
          ביטול
        </button>
      </div>
      <p className="m-0 text-center text-[12px] text-muted">
        הזיהוי נעשה במכשיר. התמונה לא נשלחת ולא נשמרת.
      </p>
    </div>
  )
}

export default ImageTaskPanel
