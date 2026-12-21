import { useEffect, useRef, useState } from 'react'
import { buildGoogleCalendarUrl } from '../lib/calendarLink'
import BottomSheet from './BottomSheet'
import CalendarIcon from './CalendarIcon'
import { FIELD_CLASS, FOCUS_RING, PRIORITY_LABEL } from './taskFields'
import type { Category, Priority, Task } from '../types/database'

type TaskChanges = Partial<
  Pick<Task, 'title' | 'notes' | 'category_id' | 'priority' | 'due_date'>
>

interface TaskEditPanelProps {
  task: Task
  categories: Category[]
  onUpdate: (id: string, changes: TaskChanges) => void
  onDelete: (id: string) => void
  onClose: () => void
}

function TaskEditPanel({
  task,
  categories,
  onUpdate,
  onDelete,
  onClose,
}: TaskEditPanelProps) {
  const [title, setTitle] = useState(task.title)
  const [notes, setNotes] = useState(task.notes)
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const titleRef = useRef(title)
  const notesRef = useRef(notes)

  useEffect(() => {
    titleRef.current = title
  }, [title])
  useEffect(() => {
    notesRef.current = notes
  }, [notes])

  useEffect(() => {
    if (title === task.title) {
      return
    }
    const timeout = setTimeout(() => {
      const trimmed = title.trim()
      if (trimmed) {
        onUpdate(task.id, { title: trimmed })
      }
    }, 500)
    return () => clearTimeout(timeout)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title])

  useEffect(() => {
    if (notes === task.notes) {
      return
    }
    const timeout = setTimeout(() => {
      onUpdate(task.id, { notes })
    }, 500)
    return () => clearTimeout(timeout)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notes])

  // Flushes any edit still pending in the 500ms debounce when the panel closes.
  useEffect(() => {
    return () => {
      if (titleRef.current !== task.title) {
        const trimmed = titleRef.current.trim()
        if (trimmed) {
          onUpdate(task.id, { title: trimmed })
        }
      }
      if (notesRef.current !== task.notes) {
        onUpdate(task.id, { notes: notesRef.current })
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const categoryName =
    categories.find((category) => category.id === task.category_id)?.name ?? null

  const calendarUrl = task.due_date
    ? buildGoogleCalendarUrl({
        title: title.trim() || task.title,
        dueDate: task.due_date,
        notes,
        categoryName,
        priority: task.priority,
      })
    : null

  return (
    <BottomSheet title="עריכת משימה" onClose={onClose}>
      <div className="flex flex-col gap-4 px-4 pb-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-plum">כותרת</span>
          <input
            type="text"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            className={FIELD_CLASS}
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-plum">הערות</span>
          <textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            rows={3}
            className={FIELD_CLASS}
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-plum">קטגוריה</span>
          <select
            value={task.category_id ?? ''}
            onChange={(event) =>
              onUpdate(task.id, { category_id: event.target.value || null })
            }
            className={FIELD_CLASS}
          >
            <option value="">ללא קטגוריה</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-plum">עדיפות</span>
          <select
            value={task.priority}
            onChange={(event) =>
              onUpdate(task.id, { priority: Number(event.target.value) as Priority })
            }
            className={FIELD_CLASS}
          >
            {([1, 2, 3] as const).map((value) => (
              <option key={value} value={value}>
                {PRIORITY_LABEL[value]}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-plum">תאריך יעד</span>
          <input
            type="date"
            value={task.due_date ?? ''}
            onChange={(event) =>
              onUpdate(task.id, { due_date: event.target.value || null })
            }
            className={FIELD_CLASS}
          />
        </label>

        <div className="border-t border-line pt-4">
          {calendarUrl ? (
            <a
              href={calendarUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`flex min-h-11 w-full items-center justify-center gap-2 rounded-[11px] border border-line bg-lilac font-medium text-plum ${FOCUS_RING}`}
            >
              <CalendarIcon />
              הוספה ליומן
            </a>
          ) : (
            <>
              <button
                type="button"
                disabled
                aria-describedby="calendar-hint"
                className="flex min-h-11 w-full cursor-not-allowed items-center justify-center gap-2 rounded-[11px] border border-line bg-lilac font-medium text-muted opacity-60"
              >
                <CalendarIcon />
                הוספה ליומן
              </button>
              <p id="calendar-hint" className="mt-2 text-center text-sm text-muted">
                כדי להוסיף ליומן צריך קודם לקבוע תאריך יעד.
              </p>
            </>
          )}
        </div>

        <div className="border-t border-line pt-4">
          {!confirmingDelete ? (
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              className={`flex min-h-11 w-full items-center justify-center rounded-[11px] text-rose ${FOCUS_RING}`}
            >
              מחיקת משימה
            </button>
          ) : (
            <div className="flex flex-col gap-2">
              <p className="text-center text-sm text-muted">
                למחוק את המשימה? הפעולה בלתי הפיכה.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onDelete(task.id)
                    onClose()
                  }}
                  className={`min-h-11 flex-1 rounded-[11px] bg-rose font-medium text-white ${FOCUS_RING}`}
                >
                  מחיקה
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingDelete(false)}
                  className={`min-h-11 flex-1 rounded-[11px] border border-line text-plum ${FOCUS_RING}`}
                >
                  ביטול
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </BottomSheet>
  )
}

export default TaskEditPanel
