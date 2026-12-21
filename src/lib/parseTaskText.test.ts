import { describe, expect, it } from 'vitest'
import type { Category } from '../types/database'
import {
  NOTES_MAX_LENGTH,
  TITLE_MAX_LENGTH,
  detectPriority,
  findDueDate,
  matchCategory,
  parseTaskText,
} from './parseTaskText'

// Tuesday, 10 March 2026.
const TODAY = new Date(2026, 2, 10)

function category(id: string, name: string, position: number): Category {
  return { id, user_id: 'user-1', name, color: '#4A2C52', position }
}

const CATEGORIES: Category[] = [
  category('cat-finance', 'כספים', 0),
  category('cat-ops', 'תפעול', 1),
  category('cat-mgmt', 'הנהלה', 2),
  category('cat-personal', 'אישי', 3),
]

describe('findDueDate', () => {
  describe('numeric dates', () => {
    it('reads day/month', () => {
      expect(findDueDate('לשלם עד 15/3', TODAY)).toBe('2026-03-15')
    })

    it('reads day.month.yy', () => {
      expect(findDueDate('מועד אחרון 15.3.26', TODAY)).toBe('2026-03-15')
    })

    it('reads day.month.yyyy', () => {
      expect(findDueDate('תאריך: 2.4.2027', TODAY)).toBe('2027-04-02')
    })

    it('reads day-month with a dash', () => {
      expect(findDueDate('עד 20-3', TODAY)).toBe('2026-03-20')
    })

    it('reads a date after a Hebrew hyphen', () => {
      expect(findDueDate('עד ה-15/3', TODAY)).toBe('2026-03-15')
    })

    it('keeps today as today', () => {
      expect(findDueDate('10/3', TODAY)).toBe('2026-03-10')
    })

    it('rejects a day that does not exist', () => {
      expect(findDueDate('31/2', TODAY)).toBeNull()
      expect(findDueDate('12/13', TODAY)).toBeNull()
    })

    it('does not read amounts or phone numbers as dates', () => {
      expect(findDueDate('סכום 1,250.50 ש"ח', TODAY)).toBeNull()
      expect(findDueDate('טלפון 050-1234567', TODAY)).toBeNull()
    })
  })

  describe('Hebrew month names', () => {
    it('reads "15 במרץ"', () => {
      expect(findDueDate('הגשה עד 15 במרץ', TODAY)).toBe('2026-03-15')
    })

    it('reads a month name without ב', () => {
      expect(findDueDate('1 אפריל', TODAY)).toBe('2026-04-01')
    })

    it('reads the alternative spelling מרס', () => {
      expect(findDueDate('20 במרס', TODAY)).toBe('2026-03-20')
    })

    it('reads an explicit year', () => {
      expect(findDueDate('5 בינואר 2028', TODAY)).toBe('2028-01-05')
    })
  })

  describe('relative dates', () => {
    it('reads מחר', () => {
      expect(findDueDate('להתקשר מחר', TODAY)).toBe('2026-03-11')
    })

    it('reads מחר with a prefix letter', () => {
      expect(findDueDate('להכין למחר', TODAY)).toBe('2026-03-11')
    })

    it('reads מחרתיים', () => {
      expect(findDueDate('מחרתיים בבוקר', TODAY)).toBe('2026-03-12')
    })

    it('does not read מחר inside another word', () => {
      expect(findDueDate('מחריף', TODAY)).toBeNull()
    })

    it('reads "יום ראשון הקרוב"', () => {
      expect(findDueDate('עד יום ראשון הקרוב', TODAY)).toBe('2026-03-15')
    })

    it('reads "ביום חמישי"', () => {
      expect(findDueDate('פגישה ביום חמישי', TODAY)).toBe('2026-03-12')
    })

    it('takes the same weekday as today to mean next week', () => {
      expect(findDueDate('יום שלישי', TODAY)).toBe('2026-03-17')
    })

    it('reads "בעוד שבוע"', () => {
      expect(findDueDate('לחזור אליהם בעוד שבוע', TODAY)).toBe('2026-03-17')
    })

    it('reads "בעוד שבועיים" and "בעוד 3 ימים"', () => {
      expect(findDueDate('בעוד שבועיים', TODAY)).toBe('2026-03-24')
      expect(findDueDate('בעוד 3 ימים', TODAY)).toBe('2026-03-13')
    })

    it('reads "בעוד חודש"', () => {
      expect(findDueDate('בעוד חודש', TODAY)).toBe('2026-04-10')
    })
  })

  describe('past dates without a year', () => {
    it('moves a numeric date that has passed to next year', () => {
      expect(findDueDate('עד 1/2', TODAY)).toBe('2027-02-01')
    })

    it('moves a named-month date that has passed to next year', () => {
      expect(findDueDate('9 במרץ', TODAY)).toBe('2027-03-09')
    })

    it('keeps an explicit past year as written', () => {
      expect(findDueDate('1.2.26', TODAY)).toBe('2026-02-01')
    })

    it('finds the next 29 February', () => {
      expect(findDueDate('29/2', TODAY)).toBe('2028-02-29')
    })

    it('rolls a December date into January correctly', () => {
      expect(findDueDate('5/1', new Date(2026, 11, 21))).toBe('2027-01-05')
    })
  })

  it('takes the first date in the text', () => {
    expect(findDueDate('מחר, ולא יאוחר מ-20/3', TODAY)).toBe('2026-03-11')
    expect(findDueDate('עד 20/3, תזכורת מחר', TODAY)).toBe('2026-03-20')
  })

  it('returns null for text without a date', () => {
    expect(findDueDate('לבדוק את ההצעה מהספק', TODAY)).toBeNull()
  })
})

describe('matchCategory', () => {
  it('matches a finance keyword with a prefix letter', () => {
    expect(matchCategory('חשבונית לתשלום', CATEGORIES)).toBe('cat-finance')
  })

  it('matches management keywords', () => {
    expect(matchCategory('פרוטוקול ישיבת הנהלה', CATEGORIES)).toBe('cat-mgmt')
  })

  it('prefers the category with more matches', () => {
    expect(matchCategory('הזמנה מספק, משלוח ביום שני, תשלום', CATEGORIES)).toBe('cat-ops')
  })

  it('matches a custom category by its name', () => {
    const custom = [...CATEGORIES, category('cat-garden', 'גינה', 4)]
    expect(matchCategory('להשקות את הגינה', custom)).toBe('cat-garden')
  })

  it('returns null without any match', () => {
    expect(matchCategory('להתקשר לאבי', CATEGORIES)).toBeNull()
  })

  it('does not match a short keyword inside a longer word', () => {
    // "מס" (tax) must not match "מספר".
    expect(matchCategory('מספר תיק', CATEGORIES)).toBeNull()
  })

  it('returns null when the matched category does not exist', () => {
    expect(matchCategory('חשבונית לתשלום', [category('x', 'אחר', 0)])).toBeNull()
  })
})

describe('detectPriority', () => {
  it('raises priority for דחוף and בהקדם', () => {
    expect(detectPriority('דחוף! לחתום')).toBe(1)
    expect(detectPriority('נא להשיב בהקדם')).toBe(1)
    expect(detectPriority('בקשה דחופה')).toBe(1)
  })

  it('keeps normal priority otherwise', () => {
    expect(detectPriority('לחתום על הטופס')).toBe(2)
  })
})

describe('parseTaskText', () => {
  it('builds a full suggestion from a pasted document', () => {
    const text = [
      '',
      '  חשבונית מס 4471  ',
      'ספק: דפוס השרון',
      'סכום לתשלום: 1,250 ₪',
      'לתשלום עד 15/3',
      'דחוף',
    ].join('\n')

    expect(parseTaskText(text, CATEGORIES, TODAY)).toEqual({
      title: 'חשבונית מס 4471',
      notes: 'ספק: דפוס השרון\nסכום לתשלום: 1,250 ₪\nלתשלום עד 15/3\nדחוף',
      categoryId: 'cat-finance',
      priority: 1,
      dueDate: '2026-03-15',
    })
  })

  it('accepts text that yields only a title', () => {
    expect(parseTaskText('להתקשר לאבי', CATEGORIES, TODAY)).toEqual({
      title: 'להתקשר לאבי',
      notes: '',
      categoryId: null,
      priority: 2,
      dueDate: null,
    })
  })

  it('leaves the due date empty for text without a date', () => {
    const result = parseTaskText('לבדוק הצעת מחיר\nמהספק החדש', CATEGORIES, TODAY)
    expect(result?.dueDate).toBeNull()
    expect(result?.title).toBe('לבדוק הצעת מחיר')
  })

  it('skips lines without letters when choosing the title', () => {
    const result = parseTaskText('12\n---\n• אישור תקציב', CATEGORIES, TODAY)
    expect(result?.title).toBe('אישור תקציב')
  })

  it('cuts a long title to 80 characters and keeps the full line in the notes', () => {
    const line = 'בקשה '.repeat(30).trim()
    const result = parseTaskText(`${line}\nשורה שנייה`, CATEGORIES, TODAY)

    expect(result!.title.length).toBeLessThanOrEqual(TITLE_MAX_LENGTH)
    expect(result!.title.endsWith('…')).toBe(true)
    expect(result!.notes).toBe(`${line}\nשורה שנייה`)
  })

  it('cuts long notes', () => {
    const result = parseTaskText(`כותרת\n${'מילה '.repeat(400)}`, CATEGORIES, TODAY)
    expect(result!.notes.length).toBeLessThanOrEqual(NOTES_MAX_LENGTH)
  })

  it('handles Windows line endings', () => {
    const result = parseTaskText('כותרת\r\nהערה', CATEGORIES, TODAY)
    expect(result?.title).toBe('כותרת')
    expect(result?.notes).toBe('הערה')
  })

  it('returns null for empty text', () => {
    expect(parseTaskText('', CATEGORIES, TODAY)).toBeNull()
  })

  it('returns null for whitespace and symbols only', () => {
    expect(parseTaskText('   \n\n  -- 12 --\n', CATEGORIES, TODAY)).toBeNull()
  })
})
