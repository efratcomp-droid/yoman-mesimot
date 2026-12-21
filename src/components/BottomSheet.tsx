import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'

const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum'

const CLOSE_DRAG_THRESHOLD = 80

interface BottomSheetProps {
  title: string
  onClose: () => void
  children: ReactNode
}

/** The bottom panel shared by task editing and the pasted-text suggestion:
 * closes on the backdrop, on Escape, and when dragged down by its handle. */
function BottomSheet({ title, onClose, children }: BottomSheetProps) {
  const [dragY, setDragY] = useState(0)
  const dragStartY = useRef<number | null>(null)
  const dragYRef = useRef(0)

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    dragStartY.current = event.clientY
    // Without capture the pointer leaves the small handle mid-drag and the
    // move events stop arriving, stranding the sheet part-way down.
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragStartY.current === null) {
      return
    }
    const delta = event.clientY - dragStartY.current
    if (delta > 0) {
      dragYRef.current = delta
      setDragY(delta)
    }
  }

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragStartY.current === null) {
      return
    }
    dragStartY.current = null
    event.currentTarget.releasePointerCapture?.(event.pointerId)
    const delta = dragYRef.current
    dragYRef.current = 0
    if (delta > CLOSE_DRAG_THRESHOLD) {
      onClose()
      return
    }
    setDragY(0)
  }

  return (
    <div className="fixed inset-0 z-40">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />

      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="absolute inset-x-0 bottom-0 z-50 mx-auto max-h-[85vh] w-full max-w-[560px] overflow-y-auto rounded-t-2xl bg-card pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-lg"
        style={{
          transform: `translateY(${dragY}px)`,
          transition: dragY === 0 ? 'transform 150ms ease' : 'none',
        }}
      >
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="flex cursor-grab touch-none flex-col items-center pt-2 pb-1"
        >
          <span className="h-1 w-9 rounded-full bg-line" />
        </div>

        <div className="flex items-center justify-between px-4 pb-3">
          <h2 className="m-0 font-heading text-lg font-bold text-plum">{title}</h2>
          <button
            type="button"
            aria-label="סגירה"
            onClick={onClose}
            className={`flex min-h-11 min-w-11 items-center justify-center text-lg text-muted ${FOCUS_RING}`}
          >
            ✕
          </button>
        </div>

        {children}
      </div>
    </div>
  )
}

export default BottomSheet
