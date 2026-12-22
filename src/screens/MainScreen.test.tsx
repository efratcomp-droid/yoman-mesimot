import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { Category, Task } from '../types/database'
import type { SyncStatus } from '../store/tasks'
import MainScreen from './MainScreen'
import { toDateOnly } from '../lib/formatDate'

interface MockTasksState {
  tasks: Task[]
  syncStatus: SyncStatus
  error: string | null
  clearError: Mock<() => void>
  load: Mock<() => void>
  addTask: Mock<() => void>
  updateTask: Mock<(id: string, changes: Partial<Task>) => void>
  markDone: Mock<(id: string, done: boolean) => void>
  softDeleteTask: Mock<(id: string) => void>
  subscribeRealtime: Mock<() => () => void>
}

interface MockCategoriesState {
  categories: Category[]
  status: 'idle' | 'loading' | 'ready'
  load: Mock<() => void>
}

const { tasksState, categoriesState, unsubscribeMock } = vi.hoisted(() => ({
  tasksState: {
    tasks: [] as Task[],
    syncStatus: 'synced' as SyncStatus,
    error: null as string | null,
    clearError: vi.fn<() => void>(),
    load: vi.fn<() => void>(),
    addTask: vi.fn<() => void>(),
    updateTask: vi.fn<(id: string, changes: Partial<Task>) => void>(),
    markDone: vi.fn<(id: string, done: boolean) => void>(),
    softDeleteTask: vi.fn<(id: string) => void>(),
    subscribeRealtime: vi.fn<() => () => void>(),
  } satisfies MockTasksState,
  categoriesState: {
    categories: [] as Category[],
    status: 'ready' as 'idle' | 'loading' | 'ready',
    load: vi.fn<() => void>(),
  } satisfies MockCategoriesState,
  unsubscribeMock: vi.fn(),
}))

const { taskFromImage } = vi.hoisted(() => ({ taskFromImage: vi.fn() }))

vi.mock('../lib/imageTask', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/imageTask')>()),
  taskFromImage,
}))

vi.mock('../store/tasks', () => ({
  useTasksStore: <T,>(selector: (state: MockTasksState) => T): T => selector(tasksState),
}))

vi.mock('../store/categories', () => ({
  useCategoriesStore: <T,>(selector: (state: MockCategoriesState) => T): T =>
    selector(categoriesState),
}))

function makeCategory(overrides: Partial<Category>): Category {
  return {
    id: overrides.id ?? 'cat',
    user_id: 'user-1',
    name: overrides.name ?? 'קטגוריה',
    color: '#4A2C52',
    position: 0,
    ...overrides,
  }
}

function makeTask(overrides: Partial<Task>): Task {
  return {
    id: overrides.id ?? 'id',
    user_id: 'user-1',
    title: overrides.title ?? 'task',
    notes: '',
    category_id: null,
    priority: 2,
    due_date: null,
    done: false,
    done_at: null,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    deleted_at: null,
    ...overrides,
  }
}

const onOpenSettings = vi.fn()

describe('MainScreen', () => {
  beforeEach(() => {
    tasksState.tasks = []
    tasksState.syncStatus = 'synced'
    tasksState.error = null
    tasksState.clearError.mockClear()
    tasksState.load.mockClear()
    tasksState.markDone.mockClear()
    tasksState.addTask.mockClear()
    tasksState.softDeleteTask.mockClear()
    categoriesState.categories = []
    categoriesState.status = 'ready'
    localStorage.clear()
    onOpenSettings.mockClear()
    unsubscribeMock.mockClear()
    tasksState.subscribeRealtime.mockClear()
    tasksState.subscribeRealtime.mockReturnValue(unsubscribeMock)
  })

  it('calls load and subscribeRealtime on mount, and unsubscribes on unmount', async () => {
    const { unmount } = render(<MainScreen onOpenSettings={onOpenSettings} />)
    expect(tasksState.load).toHaveBeenCalled()
    expect(tasksState.subscribeRealtime).toHaveBeenCalled()
    expect(unsubscribeMock).not.toHaveBeenCalled()
    await screen.findByText('אין משימות לתאריך של היום.')

    unmount()
    expect(unsubscribeMock).toHaveBeenCalled()
  })

  it('shows the sync status from the store', async () => {
    tasksState.syncStatus = 'offline'
    render(<MainScreen onOpenSettings={onOpenSettings} />)
    expect(await screen.findByText('אין חיבור')).toBeInTheDocument()
  })

  // A failed write used to leave no trace on screen at all: the store held an
  // error, nothing rendered it, and the indicator still read "מסונכרן".
  it('shows a failed write to the user instead of swallowing it', async () => {
    tasksState.error = 'לשרת אין הרשאה לקבל את השינוי.'
    tasksState.syncStatus = 'error'
    render(<MainScreen onOpenSettings={onOpenSettings} />)

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('לשרת אין הרשאה לקבל את השינוי.')
    expect(screen.getByText('השמירה נכשלה')).toBeInTheDocument()
    expect(screen.queryByText('מסונכרן')).not.toBeInTheDocument()
  })

  it('dismisses the failure message when the user closes it', async () => {
    tasksState.error = 'השמירה בשרת נכשלה. נסי שוב.'
    render(<MainScreen onOpenSettings={onOpenSettings} />)
    await screen.findByRole('alert')

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'סגירת ההודעה' }))

    expect(tasksState.clearError).toHaveBeenCalled()
  })

  it('shows no alert while everything is synced', async () => {
    render(<MainScreen onOpenSettings={onOpenSettings} />)
    await screen.findByText('אין משימות לתאריך של היום.')

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows the CLAUDE.md empty-state message for the default "today" tab', async () => {
    render(<MainScreen onOpenSettings={onOpenSettings} />)
    expect(await screen.findByText('אין משימות לתאריך של היום.')).toBeInTheDocument()
  })

  it('opens settings when the gear button is clicked', async () => {
    render(<MainScreen onOpenSettings={onOpenSettings} />)
    await screen.findByText('אין משימות לתאריך של היום.')

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'הגדרות' }))

    expect(onOpenSettings).toHaveBeenCalled()
  })

  it('renders open tasks and switches tabs via the filter chips', async () => {
    const today = new Date().toISOString().slice(0, 10)
    tasksState.tasks = [
      makeTask({ id: 'open-today', title: 'משימה פתוחה', due_date: today }),
      makeTask({ id: 'done-task', title: 'משימה גמורה', done: true, done_at: today }),
    ]
    render(<MainScreen onOpenSettings={onOpenSettings} />)

    expect(await screen.findByText('משימה פתוחה')).toBeInTheDocument()
    expect(screen.queryByText('משימה גמורה')).not.toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'בוצע' }))

    expect(screen.getByText('משימה גמורה')).toBeInTheDocument()
    expect(screen.queryByText('משימה פתוחה')).not.toBeInTheDocument()
  })

  it('marks a task done when its checkbox is clicked', async () => {
    const today = new Date().toISOString().slice(0, 10)
    tasksState.tasks = [makeTask({ id: 'task-1', title: 'לסמן', due_date: today })]
    render(<MainScreen onOpenSettings={onOpenSettings} />)
    await screen.findByText('לסמן')

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'סימון כבוצע' }))

    expect(tasksState.markDone).toHaveBeenCalledWith('task-1', true)
  })

  it('opens the edit panel when a task title is clicked, and closes it on Escape', async () => {
    const today = new Date().toISOString().slice(0, 10)
    tasksState.tasks = [makeTask({ id: 'task-1', title: 'לערוך', due_date: today })]
    render(<MainScreen onOpenSettings={onOpenSettings} />)
    await screen.findByText('לערוך')

    const user = userEvent.setup()
    await user.click(screen.getByText('לערוך'))
    expect(screen.getByRole('dialog', { name: 'עריכת משימה' })).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'עריכת משימה' })).not.toBeInTheDocument()
  })
  describe('creating a task from pasted text', () => {
    const pasted = 'חשבונית מס 4471\nספק: דפוס השרון\nדחוף, לתשלום מחר'

    async function pasteAndParse(text: string) {
      const user = userEvent.setup()
      await user.click(screen.getByRole('button', { name: 'הדבקת טקסט' }))
      const area = screen.getByRole('textbox', { name: 'טקסט להדבקה' })
      if (text) {
        await user.click(area)
        await user.paste(text)
      }
      await user.click(screen.getByRole('button', { name: 'נתח' }))
      return user
    }

    it('opens the parsed text as a suggestion and saves nothing until confirmed', async () => {
      categoriesState.categories = [
        makeCategory({ id: 'cat-finance', name: 'כספים' }),
        makeCategory({ id: 'cat-ops', name: 'תפעול', position: 1 }),
      ]
      render(<MainScreen onOpenSettings={onOpenSettings} />)

      const user = await pasteAndParse(pasted)

      const dialog = screen.getByRole('dialog', { name: 'משימה מהטקסט' })
      expect(within(dialog).getByLabelText('כותרת')).toHaveValue('חשבונית מס 4471')
      expect(within(dialog).getByLabelText('הערות')).toHaveValue(
        'ספק: דפוס השרון\nדחוף, לתשלום מחר',
      )
      expect(within(dialog).getByLabelText('קטגוריה')).toHaveValue('cat-finance')
      expect(within(dialog).getByLabelText('עדיפות')).toHaveValue('1')
      const tomorrow = new Date()
      tomorrow.setDate(tomorrow.getDate() + 1)
      expect(within(dialog).getByLabelText('תאריך יעד')).toHaveValue(toDateOnly(tomorrow))
      expect(tasksState.addTask).not.toHaveBeenCalled()

      await user.clear(within(dialog).getByLabelText('כותרת'))
      await user.type(within(dialog).getByLabelText('כותרת'), 'לשלם לדפוס השרון')
      await user.click(within(dialog).getByRole('button', { name: 'הוספת המשימה' }))

      expect(tasksState.addTask).toHaveBeenCalledWith({
        title: 'לשלם לדפוס השרון',
        notes: 'ספק: דפוס השרון\nדחוף, לתשלום מחר',
        categoryId: 'cat-finance',
        priority: 1,
        dueDate: toDateOnly(tomorrow),
      })
      expect(
        screen.queryByRole('dialog', { name: 'משימה מהטקסט' }),
      ).not.toBeInTheDocument()
    })

    it('opens with only a title when nothing else is found', async () => {
      render(<MainScreen onOpenSettings={onOpenSettings} />)
      await pasteAndParse('להתקשר לאבי')

      const dialog = screen.getByRole('dialog', { name: 'משימה מהטקסט' })
      expect(within(dialog).getByLabelText('כותרת')).toHaveValue('להתקשר לאבי')
      expect(within(dialog).getByLabelText('קטגוריה')).toHaveValue('')
      expect(within(dialog).getByLabelText('עדיפות')).toHaveValue('2')
      expect(within(dialog).getByLabelText('תאריך יעד')).toHaveValue('')
    })

    it('drops the suggestion when it is cancelled', async () => {
      render(<MainScreen onOpenSettings={onOpenSettings} />)
      const user = await pasteAndParse(pasted)

      const dialog = screen.getByRole('dialog', { name: 'משימה מהטקסט' })
      await user.click(within(dialog).getByRole('button', { name: 'ביטול' }))

      expect(
        screen.queryByRole('dialog', { name: 'משימה מהטקסט' }),
      ).not.toBeInTheDocument()
      expect(tasksState.addTask).not.toHaveBeenCalled()
    })

    it('asks for text instead of opening an empty suggestion', async () => {
      render(<MainScreen onOpenSettings={onOpenSettings} />)
      await pasteAndParse('')

      expect(screen.getByRole('status')).toHaveTextContent('לא נמצא כאן טקסט למשימה')
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
  })

  it('moves the paste and photo buttons aside while a title is typed', async () => {
    render(<MainScreen onOpenSettings={onOpenSettings} />)
    const user = userEvent.setup()
    const input = screen.getByPlaceholderText('הוספת משימה חדשה…')

    await user.type(input, 'משימה')
    expect(screen.queryByRole('button', { name: 'הדבקת טקסט' })).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'יצירת משימה מתמונה' }),
    ).not.toBeInTheDocument()

    await user.clear(input)
    expect(screen.getByRole('button', { name: 'הדבקת טקסט' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'יצירת משימה מתמונה' })).toBeInTheDocument()
  })

  it('creates a suggestion from a photo and saves nothing until confirmed', async () => {
    taskFromImage.mockResolvedValueOnce({
      status: 'ok',
      suggestion: {
        title: 'פגישה עם הספק',
        notes: 'להביא הצעת מחיר',
        categoryId: null,
        priority: 2,
        dueDate: null,
      },
    })
    render(<MainScreen onOpenSettings={onOpenSettings} />)
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: 'יצירת משימה מתמונה' }))
    await user.upload(
      screen.getByLabelText('צילום מסמך'),
      new File([new Uint8Array([1])], 'IMG_1.jpg', { type: 'image/jpeg' }),
    )

    const dialog = await screen.findByRole('dialog', { name: 'משימה מהטקסט' })
    expect(within(dialog).getByLabelText('כותרת')).toHaveValue('פגישה עם הספק')
    expect(within(dialog).getByLabelText('הערות')).toHaveValue('להביא הצעת מחיר')
    expect(tasksState.addTask).not.toHaveBeenCalled()
    // The photo options close once the suggestion is up.
    expect(screen.queryByLabelText('צילום מסמך')).not.toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'הוספת המשימה' }))
    expect(tasksState.addTask).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'פגישה עם הספק' }),
    )
  })

  it('switches from a photo with no text to pasting', async () => {
    taskFromImage.mockResolvedValueOnce({ status: 'empty' })
    render(<MainScreen onOpenSettings={onOpenSettings} />)
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: 'יצירת משימה מתמונה' }))
    await user.upload(
      screen.getByLabelText('בחירה מהגלריה'),
      new File([new Uint8Array([1])], 'IMG_1.jpg', { type: 'image/jpeg' }),
    )
    await screen.findByRole('status')
    // The bar has its own "הדבקת טקסט"; this is the one offered with the message.
    const offered = screen
      .getAllByRole('button', { name: 'הדבקת טקסט' })
      .find((button) => !button.hasAttribute('aria-expanded'))!
    await user.click(offered)

    expect(screen.getByRole('textbox', { name: 'טקסט להדבקה' })).toBeInTheDocument()
  })

  it('hides the category bar with fewer than two categories, and shows it with two', async () => {
    render(<MainScreen onOpenSettings={onOpenSettings} />)
    await screen.findByText('אין משימות לתאריך של היום.')
    expect(
      screen.queryByRole('group', { name: 'סינון לפי קטגוריה' }),
    ).not.toBeInTheDocument()

    categoriesState.categories = [makeCategory({ id: 'cat-1', name: 'כספים' })]
    const single = render(<MainScreen onOpenSettings={onOpenSettings} />)
    expect(
      screen.queryByRole('group', { name: 'סינון לפי קטגוריה' }),
    ).not.toBeInTheDocument()
    single.unmount()

    categoriesState.categories = [
      makeCategory({ id: 'cat-1', name: 'כספים', position: 1 }),
      makeCategory({ id: 'cat-2', name: 'תפעול', position: 0 }),
    ]
    render(<MainScreen onOpenSettings={onOpenSettings} />)
    const bar = await screen.findByRole('group', { name: 'סינון לפי קטגוריה' })
    expect(
      within(bar)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['כל הקטגוריות', 'תפעול', 'כספים'])
  })

  it('combines the date filter with the category filter, and leaves the counters alone', async () => {
    const today = new Date().toISOString().slice(0, 10)
    const nextMonth = '2099-01-01'
    categoriesState.categories = [
      makeCategory({ id: 'cat-1', name: 'כספים', position: 0 }),
      makeCategory({ id: 'cat-2', name: 'תפעול', position: 1 }),
    ]
    tasksState.tasks = [
      makeTask({ id: 'a', title: 'כספים היום', due_date: today, category_id: 'cat-1' }),
      makeTask({ id: 'b', title: 'תפעול היום', due_date: today, category_id: 'cat-2' }),
      makeTask({
        id: 'c',
        title: 'כספים מאוחר',
        due_date: nextMonth,
        category_id: 'cat-1',
      }),
    ]
    render(<MainScreen onOpenSettings={onOpenSettings} />)
    await screen.findByText('כספים היום')

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'כספים' }))

    expect(screen.getByText('כספים היום')).toBeInTheDocument()
    expect(screen.queryByText('תפעול היום')).not.toBeInTheDocument()
    expect(screen.queryByText('כספים מאוחר')).not.toBeInTheDocument()

    // The counters keep counting everything: two tasks due today, three open.
    expect(screen.getByText('להיום').previousElementSibling).toHaveTextContent('2')
    expect(screen.getByText('פתוחות').previousElementSibling).toHaveTextContent('3')

    await user.click(screen.getByRole('button', { name: 'הכול' }))
    expect(screen.getByText('כספים מאוחר')).toBeInTheDocument()
    expect(screen.queryByText('תפעול היום')).not.toBeInTheDocument()
  })

  it('shows the category empty state when the selected category has no tasks', async () => {
    const today = new Date().toISOString().slice(0, 10)
    categoriesState.categories = [
      makeCategory({ id: 'cat-1', name: 'כספים', position: 0 }),
      makeCategory({ id: 'cat-2', name: 'תפעול', position: 1 }),
    ]
    tasksState.tasks = [
      makeTask({ id: 'a', title: 'כספים היום', due_date: today, category_id: 'cat-1' }),
    ]
    render(<MainScreen onOpenSettings={onOpenSettings} />)
    await screen.findByText('כספים היום')

    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'תפעול' }))

    expect(screen.getByText('אין משימות בקטגוריה הזו.')).toBeInTheDocument()
  })

  it('remembers the selected category across openings', async () => {
    categoriesState.categories = [
      makeCategory({ id: 'cat-1', name: 'כספים', position: 0 }),
      makeCategory({ id: 'cat-2', name: 'תפעול', position: 1 }),
    ]
    const first = render(<MainScreen onOpenSettings={onOpenSettings} />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'תפעול' }))
    expect(screen.getByRole('button', { name: 'תפעול' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    first.unmount()

    render(<MainScreen onOpenSettings={onOpenSettings} />)
    expect(await screen.findByRole('button', { name: 'תפעול' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByRole('button', { name: 'כל הקטגוריות' })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
  })

  it('falls back to all categories when the remembered one was deleted', async () => {
    const today = new Date().toISOString().slice(0, 10)
    categoriesState.categories = [
      makeCategory({ id: 'cat-1', name: 'כספים', position: 0 }),
      makeCategory({ id: 'cat-2', name: 'תפעול', position: 1 }),
    ]
    const first = render(<MainScreen onOpenSettings={onOpenSettings} />)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'תפעול' }))
    first.unmount()

    // "תפעול" is gone by the next opening.
    categoriesState.categories = [
      makeCategory({ id: 'cat-1', name: 'כספים', position: 0 }),
      makeCategory({ id: 'cat-3', name: 'אישי', position: 1 }),
    ]
    tasksState.tasks = [
      makeTask({ id: 'a', title: 'כספים היום', due_date: today, category_id: 'cat-1' }),
    ]
    render(<MainScreen onOpenSettings={onOpenSettings} />)

    expect(await screen.findByText('כספים היום')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'כל הקטגוריות' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(localStorage.getItem('yoman-mesimot:category-filter')).toBeNull()
  })
})
