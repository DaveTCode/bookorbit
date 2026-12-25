import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue'
import {
  createRandomSortSeed,
  hasRandomSort,
  type BookCard,
  type BookQuery,
  type BooksPage,
  type BookTitleCursor,
  type GroupRule,
  type SortSpec,
} from '@bookorbit/types'
import { api } from '@/lib/api'
import { titleOrderEpoch } from '@/composables/useTitleOrderPreference'
import { useBookProgressRefresh } from './useBookProgressRefresh'
import { DEFAULT_SORT, copySort } from '../lib/sort-defaults'

export const BOOK_PAGE_SIZE = 100

/** Keeps only the current page. Cursor history stores boundaries, never catalog-sized slots. */
export function useBookPage(options: {
  endpoint: Ref<string | null>
  q: Ref<string>
  titleCursors?: boolean
  collapseLinked?: boolean
  collapseSeries?: Ref<boolean>
  sort?: Ref<SortSpec[]>
  initialFilter?: GroupRule
}) {
  const books = shallowRef<BookCard[]>([])
  const total = ref(0)
  const bookTotal = ref(0)
  const workTotal = ref(0)
  const page = ref(0)
  const filter = ref<GroupRule | undefined>(options.initialFilter)
  const sort = options.sort ?? ref<SortSpec[]>(copySort(DEFAULT_SORT))
  const randomSeed = ref(createRandomSortSeed())
  const randomSortActive = computed(() => hasRandomSort(sort.value))
  const loading = ref(false)
  const initialized = ref(false)
  const error = ref<string | null>(null)
  const nextCursor = shallowRef<BookTitleCursor | null | undefined>()
  const cursorSupported = ref(true)
  const cursors: (BookTitleCursor | null)[] = [null]
  let controller: AbortController | null = null
  let generation = 0
  let requestedPage = 0

  const cursorSort = computed(
    () =>
      options.titleCursors !== false &&
      !options.collapseLinked &&
      !options.collapseSeries?.value &&
      (sort.value.length === 0 || (sort.value.length === 1 && sort.value[0]?.field === 'title' && sort.value[0]?.dir === 'asc')),
  )
  const query = computed(() => ({
    sort: sort.value,
    ...(filter.value ? { filter: filter.value } : {}),
    ...(options.collapseSeries?.value ? { collapseSeries: true } : {}),
    ...(options.collapseLinked ? { collapseLinked: true } : {}),
    ...(options.q.value.trim() ? { q: options.q.value.trim() } : {}),
    ...(randomSortActive.value ? { randomSeed: randomSeed.value } : {}),
  }))

  async function load(targetPage: number) {
    controller?.abort()
    const request = new AbortController()
    controller = request
    const gen = ++generation
    requestedPage = targetPage
    const endpoint = options.endpoint.value
    error.value = null
    if (!endpoint) {
      loading.value = false
      return
    }
    loading.value = true
    try {
      const body: BookQuery = {
        ...query.value,
        pagination: {
          page: cursorSort.value && cursorSupported.value ? 0 : targetPage,
          size: BOOK_PAGE_SIZE,
          ...(cursorSort.value && cursorSupported.value ? { after: cursors[targetPage] ?? null } : {}),
        },
      }
      const response = await api(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: request.signal,
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const result: BooksPage = await response.json()
      if (gen !== generation) return
      books.value = result.items.slice(0, BOOK_PAGE_SIZE)
      total.value = result.total
      bookTotal.value = result.bookTotal ?? result.total
      workTotal.value = result.workTotal ?? bookTotal.value
      page.value = targetPage
      nextCursor.value = result.nextCursor
      if (result.nextCursor === undefined) cursorSupported.value = false
      if (result.nextCursor) cursors[targetPage + 1] = result.nextCursor
      initialized.value = true
    } catch (cause) {
      if (gen !== generation || request.signal.aborted) return
      error.value = cause instanceof Error ? cause.message : 'Failed to load books'
    } finally {
      if (gen === generation) loading.value = false
    }
  }

  function reset() {
    cursors.splice(0, cursors.length, null)
    nextCursor.value = undefined
    cursorSupported.value = true
    page.value = 0
    books.value = []
    total.value = 0
    bookTotal.value = 0
    workTotal.value = 0
    initialized.value = false
    return load(0)
  }

  const hasNext = computed(
    () =>
      initialized.value && (cursorSort.value && cursorSupported.value ? nextCursor.value != null : (page.value + 1) * BOOK_PAGE_SIZE < total.value),
  )
  const hasPrevious = computed(() => page.value > 0)
  const next = () => (hasNext.value && !loading.value ? load(page.value + 1) : Promise.resolve())
  const previous = () => (hasPrevious.value && !loading.value ? load(page.value - 1) : Promise.resolve())
  const retry = () => load(requestedPage)
  function reshuffle() {
    randomSeed.value = createRandomSortSeed()
  }
  function updateBooks(updated: BookCard[]) {
    const byId = new Map(updated.map((book) => [book.id, book]))
    books.value = books.value.map((book) => byId.get(book.id) ?? book)
  }
  const booksProxy = computed({
    get: () => books.value,
    set: (value: BookCard[]) => {
      const ids = new Set(value.map((book) => book.id))
      const removed = books.value.filter((book) => !ids.has(book.id)).length
      total.value = Math.max(0, total.value - removed)
      bookTotal.value = Math.max(0, bookTotal.value - removed)
      workTotal.value = Math.max(0, workTotal.value - removed)
      books.value = value.slice(0, BOOK_PAGE_SIZE)
    },
  })

  watch([options.endpoint, () => JSON.stringify(query.value), titleOrderEpoch], reset, { immediate: true })
  useBookProgressRefresh(reset)
  onScopeDispose(() => {
    generation++
    controller?.abort()
  })

  return {
    booksProxy,
    total,
    workTotal,
    bookTotal,
    page,
    loading,
    initialized,
    error,
    filter,
    sort,
    randomSortActive,
    reshuffle,
    reset,
    retry,
    updateBooks,
    hasNext,
    hasPrevious,
    next,
    previous,
  }
}
