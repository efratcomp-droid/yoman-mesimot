import { useState, type FormEvent } from 'react'
import type { ParsedTask } from '../lib/parseTaskText'
import type { AddTaskInput } from '../store/tasks'
import type { Category, Priority } from '../types/database'
import BottomSheet from './BottomSheet'
import { FIELD_CLASS, FOCUS_RING, PRIORITY_LABEL } from './taskFields'

interface TaskSuggestionPanelProps {
  suggestion: ParsedTask
  categories: Category[]
  onSave: (input: AddTaskInput) => void
  onClose: () => void
}

/**
 * The edit panel's fields, filled from pasted text. Nothing reaches the store
 * until "הוספת המשימה" is pressed; closing the panel any other way drops it.
 */
function TaskSuggestionPanel({
  suggestion,
  categories,
  onSave,
  onClose,
}: TaskSuggestionPanelProps) {
  const [title, setTitle] = useState(suggestion.title)
  const [notes, setNotes] = useState(suggestion.notes)
  const [categoryId, setCategoryId] = useState(suggestion.categoryId ?? '')
  const [priority, setPriority] = useState<Priority>(suggestion.priority)
  const [dueDate, setDueDate] = useState(suggestion.dueDate ?? '')

  const trimmedTitle = title.trim()

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!trimmedTitle) {
      return
    }
    onSave({
      title: trimmedTitle,
      notes,
      categoryId: categoryId || null,
      priority,
      dueDate: dueDate || null,
    })
    onClose()
  }

  return (
    <BottomSheet title="משימה מהטקסט" onClose={onClose}>
      <form className="flex flex-col gap-4 px-4 pb-4" onSubmit={handleSubmit}>
        <p className="m-0 text-sm text-muted">
          אלה הפרטים שזוהו בטקסט. אפשר לתקן לפני ההוספה.
        </p>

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
            value={categoryId}
            onChange={(event) => setCategoryId(event.target.value)}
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
            value={priority}
            onChange={(event) => setPriority(Number(event.target.value) as Priority)}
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
            value={dueDate}
            onChange={(event) => setDueDate(event.target.value)}
            className={FIELD_CLASS}
          />
        </label>

        <div className="flex gap-2 border-t border-line pt-4">
          <button
            type="submit"
            disabled={!trimmedTitle}
            className={`min-h-11 flex-1 rounded-[11px] bg-plum font-medium text-white disabled:opacity-50 ${FOCUS_RING}`}
          >
            הוספת המשימה
          </button>
          <button
            type="button"
            onClick={onClose}
            className={`min-h-11 flex-1 rounded-[11px] border border-line text-plum ${FOCUS_RING}`}
          >
            ביטול
          </button>
        </div>
      </form>
    </BottomSheet>
  )
}

export default TaskSuggestionPanel
