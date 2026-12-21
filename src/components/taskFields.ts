import type { Priority } from '../types/database'

export const FOCUS_RING =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plum'

export const FIELD_CLASS = `min-h-11 w-full rounded-[11px] border border-line bg-cream px-[13px] py-[11px] text-plum outline-none ${FOCUS_RING}`

export const PRIORITY_LABEL: Record<Priority, string> = {
  1: 'דחוף',
  2: 'רגיל',
  3: 'נמוך',
}
