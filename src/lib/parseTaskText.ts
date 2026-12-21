import type { Category, Priority } from '../types/database'
import { toDateOnly } from './formatDate'

/**
 * Turns text pasted from a photographed document (iOS Live Text) into a task
 * suggestion. Everything here is a guess for the user to confirm in the edit
 * panel, so it prefers missing a field over inventing one.
 */

export const TITLE_MAX_LENGTH = 80
export const NOTES_MAX_LENGTH = 1000

export interface ParsedTask {
  title: string
  notes: string
  categoryId: string | null
  priority: Priority
  dueDate: string | null
}

// JavaScript's \b does not see Hebrew letters as word characters, so word
// edges are spelled out: no letter or digit of either script on that side.
const WORD = '\\u0590-\\u05FFA-Za-z0-9'
const START = `(?<![${WORD}])`
const END = `(?![${WORD}])`
// One-letter Hebrew prefixes that attach to the next word: "ומחר", "למחר", "ביום".
const PREFIX = '[ובלמה]?'

const HEBREW_MONTHS: Record<string, number> = {
  ינואר: 1,
  פברואר: 2,
  מרץ: 3,
  מרס: 3,
  אפריל: 4,
  מאי: 5,
  יוני: 6,
  יולי: 7,
  אוגוסט: 8,
  ספטמבר: 9,
  אוקטובר: 10,
  נובמבר: 11,
  דצמבר: 12,
}

const WEEKDAYS: Record<string, number> = {
  ראשון: 0,
  שני: 1,
  שלישי: 2,
  רביעי: 3,
  חמישי: 4,
  שישי: 5,
  שבת: 6,
}

/** Keywords for the categories created at sign-up. Custom categories still
 * match on their own name. */
const CATEGORY_KEYWORDS: Record<string, string[]> = {
  כספים: [
    'כספים',
    'כסף',
    'תשלום',
    'תשלומים',
    'לתשלום',
    'חשבונית',
    'חשבוניות',
    'קבלה',
    'קבלות',
    'חשבון',
    'בנק',
    'העברה',
    'העברת',
    'שק',
    'צ׳ק',
    "צ'ק",
    'תקציב',
    'הוצאה',
    'הוצאות',
    'הכנסה',
    'הכנסות',
    'משכורת',
    'שכר',
    'מע״מ',
    'מע"מ',
    'מס',
    'סכום',
    'חוב',
    'יתרה',
    'ש״ח',
    'ש"ח',
    '₪',
  ],
  תפעול: [
    'תפעול',
    'ספק',
    'ספקים',
    'הזמנה',
    'הזמנת',
    'משלוח',
    'אספקה',
    'מלאי',
    'תחזוקה',
    'תיקון',
    'טכנאי',
    'ציוד',
    'רכש',
    'הובלה',
    'מחסן',
  ],
  הנהלה: [
    'הנהלה',
    'ישיבה',
    'ישיבת',
    'פגישה',
    'פגישת',
    'דוח',
    'דו״ח',
    'דו"ח',
    'פרוטוקול',
    'החלטה',
    'החלטות',
    'דירקטוריון',
    'ועד',
    'מנכ״ל',
    'מנכ"ל',
    'נוהל',
    'מדיניות',
    'אישור',
  ],
  אישי: ['אישי', 'רופא', 'מרפאה', 'משפחה', 'יום הולדת', 'חתונה', 'בית ספר', 'גן'],
}

const URGENT_PATTERN = new RegExp(
  `${START}${PREFIX}(?:דחוף|דחופה|דחופים|דחופות|בדחיפות|בהקדם)${END}`,
)

function fromParts(year: number, month: number, day: number): Date | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null
  }
  const date = new Date(year, month - 1, day)
  // new Date silently rolls 31/2 over to March; a rollover means no such day.
  if (date.getMonth() !== month - 1 || date.getDate() !== day) {
    return null
  }
  return date
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
}

function normalizeYear(raw: string): number {
  const year = Number(raw)
  return raw.length === 2 ? 2000 + year : year
}

/** A day and month without a year means the next time that date comes round:
 * a deadline is never in the past, so a date already gone is next year's. */
function resolveYearless(today: Date, month: number, day: number): Date | null {
  const thisYear = fromParts(today.getFullYear(), month, day)
  if (thisYear && thisYear >= today) {
    return thisYear
  }
  // 29/2 may exist only in a later year; look ahead until it does.
  for (let offset = 1; offset <= 4; offset += 1) {
    const later = fromParts(today.getFullYear() + offset, month, day)
    if (later) {
      return later
    }
  }
  return null
}

interface DateMatch {
  index: number
  date: Date
}

type DateRule = {
  pattern: RegExp
  resolve: (match: RegExpExecArray, today: Date) => Date | null
}

const MONTH_NAMES = Object.keys(HEBREW_MONTHS).join('|')
const WEEKDAY_NAMES = Object.keys(WEEKDAYS).join('|')

const DATE_RULES: DateRule[] = [
  // 15/3, 15.3, 15-3, 15/3/26, 15.3.2026. Day first, as written in Israel.
  // Digits or separators on either side mean a longer number (an amount, a
  // phone number), which is not a date. A hyphen after a letter is Hebrew
  // writing ("עד ה-15/3") and is allowed.
  {
    pattern:
      /(?<![\d.,/]|\d-)(\d{1,2})([./-])(\d{1,2})(?:\2(\d{4}|\d{2}))?(?![\d]|[.,/-]\d)/g,
    resolve: (match, today) => {
      const day = Number(match[1])
      const month = Number(match[3])
      if (match[4]) {
        return fromParts(normalizeYear(match[4]), month, day)
      }
      return resolveYearless(today, month, day)
    },
  },
  // 15 במרץ, 15 מרץ 2026, 1 בינואר
  {
    pattern: new RegExp(
      `(?<!\\d)(\\d{1,2})\\s+ב?(${MONTH_NAMES})${END}(?:\\s*,?\\s*(\\d{4}))?`,
      'g',
    ),
    resolve: (match, today) => {
      const day = Number(match[1])
      const month = HEBREW_MONTHS[match[2]]
      if (match[3]) {
        return fromParts(Number(match[3]), month, day)
      }
      return resolveYearless(today, month, day)
    },
  },
  {
    pattern: new RegExp(`${START}${PREFIX}מחרתיים${END}`, 'g'),
    resolve: (_match, today) => addDays(today, 2),
  },
  {
    pattern: new RegExp(`${START}${PREFIX}מחר${END}`, 'g'),
    resolve: (_match, today) => addDays(today, 1),
  },
  // "יום ראשון הקרוב", "ביום שלישי", "עד יום חמישי הבא": always the next one
  // after today, so on a Sunday "יום ראשון" means a week from now.
  {
    pattern: new RegExp(`${START}${PREFIX}יום\\s+(${WEEKDAY_NAMES})${END}`, 'g'),
    resolve: (match, today) => {
      const target = WEEKDAYS[match[1]]
      const ahead = (target - today.getDay() + 7) % 7 || 7
      return addDays(today, ahead)
    },
  },
  // "בעוד שבוע", "בעוד שבועיים", "בעוד 3 שבועות", "בעוד יומיים", "בעוד 10 ימים", "בעוד חודש"
  {
    pattern: new RegExp(
      `${START}${PREFIX}עוד\\s+(?:(\\d{1,3})\\s+)?(יום|יומיים|ימים|שבוע|שבועיים|שבועות|חודש|חודשיים|חודשים)${END}`,
      'g',
    ),
    resolve: (match, today) => {
      const count = match[1] ? Number(match[1]) : 1
      switch (match[2]) {
        case 'יום':
        case 'ימים':
          return addDays(today, count)
        case 'יומיים':
          return addDays(today, 2)
        case 'שבוע':
        case 'שבועות':
          return addDays(today, 7 * count)
        case 'שבועיים':
          return addDays(today, 14)
        case 'חודש':
        case 'חודשים':
          return new Date(today.getFullYear(), today.getMonth() + count, today.getDate())
        case 'חודשיים':
          return new Date(today.getFullYear(), today.getMonth() + 2, today.getDate())
        default:
          return null
      }
    },
  },
]

/** The first date expression in the text, in reading order. */
export function findDueDate(text: string, today: Date): string | null {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  let best: DateMatch | null = null

  for (const rule of DATE_RULES) {
    rule.pattern.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = rule.pattern.exec(text)) !== null) {
      if (best && match.index >= best.index) {
        break
      }
      const date = rule.resolve(match, start)
      if (date) {
        best = { index: match.index, date }
        break
      }
    }
  }

  return best ? toDateOnly(best.date) : null
}

/** Strips the bullets and numbering Live Text keeps from lists. */
function cleanLine(line: string): string {
  return line
    .replace(/^[\s•·●▪◦*\-–—>]+/, '')
    .replace(/^\d{1,2}[.)]\s+/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** A line with at least two letters; a lone page number or dash is not a title. */
function isMeaningful(line: string): boolean {
  const letters = line.match(/[\u05D0-\u05EAA-Za-z]/g)
  return (letters?.length ?? 0) >= 2
}

function truncate(text: string, max: number): string {
  if (text.length <= max) {
    return text
  }
  const cut = text.slice(0, max - 1)
  const lastSpace = cut.lastIndexOf(' ')
  // Break on a word when one ends reasonably close to the limit.
  const base = lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut
  return `${base.trimEnd()}…`
}

function tokenize(text: string): string[] {
  return text.split(/[^\u0590-\u05FFA-Za-z0-9״"'׳₪]+/).filter(Boolean)
}

function tokenMatches(token: string, keyword: string): boolean {
  if (token === keyword) {
    return true
  }
  // "לתשלום", "והחשבונית", "בישיבה": one or two prefix letters before the word.
  for (let strip = 1; strip <= 2 && strip < token.length; strip += 1) {
    if (!/[ובלמהשכ]/.test(token[strip - 1])) {
      break
    }
    if (token.slice(strip) === keyword) {
      return true
    }
  }
  return false
}

function countMatches(text: string, tokens: string[], keyword: string): number {
  if (keyword === '₪') {
    return text.includes('₪') ? 1 : 0
  }
  if (keyword.includes(' ')) {
    return text.includes(keyword) ? 1 : 0
  }
  return tokens.filter((token) => tokenMatches(token, keyword)).length
}

/** The category whose keywords appear most often; ties go to the one listed
 * first. No keyword at all means no guess. */
export function matchCategory(text: string, categories: Category[]): string | null {
  const tokens = tokenize(text)
  let bestId: string | null = null
  let bestScore = 0

  const ordered = [...categories].sort((a, b) => a.position - b.position)
  for (const category of ordered) {
    const name = category.name.trim()
    if (!name) {
      continue
    }
    const keywords = new Set([name, ...(CATEGORY_KEYWORDS[name] ?? [])])
    let score = 0
    for (const keyword of keywords) {
      score += countMatches(text, tokens, keyword)
    }
    if (score > bestScore) {
      bestScore = score
      bestId = category.id
    }
  }

  return bestId
}

export function detectPriority(text: string): Priority {
  return URGENT_PATTERN.test(text) ? 1 : 2
}

/**
 * Returns null when the text holds nothing that could be a title, so the
 * caller can ask for different text instead of opening an empty suggestion.
 */
export function parseTaskText(
  text: string,
  categories: Category[],
  today: Date = new Date(),
): ParsedTask | null {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const titleIndex = lines.findIndex((line) => isMeaningful(cleanLine(line)))
  if (titleIndex === -1) {
    return null
  }

  const fullTitle = cleanLine(lines[titleIndex])
  const title = truncate(fullTitle, TITLE_MAX_LENGTH)

  const rest = lines
    .slice(titleIndex + 1)
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  // A cut title would lose its tail, so the whole line leads the notes.
  const notesSource =
    title === fullTitle ? rest : [fullTitle, rest].filter(Boolean).join('\n')

  return {
    title,
    notes: truncate(notesSource, NOTES_MAX_LENGTH),
    categoryId: matchCategory(text, categories),
    priority: detectPriority(text),
    dueDate: findDueDate(text, today),
  }
}
