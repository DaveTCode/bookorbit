import { effectScope, nextTick, ref } from 'vue'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BookCard, BookQuery, BooksPage } from '@bookorbit/types'
import { BOOK_PAGE_SIZE, useBookPage } from '../useBookPage'
import { useTitleOrderPreference } from '@/composables/useTitleOrderPreference'

const api = vi.hoisted(() => vi.fn<typeof import('@/lib/api').api>())
vi.mock('@/lib/api', () => ({ api }))
vi.mock('../useBookProgressRefresh', () => ({ useBookProgressRefresh: vi.fn<typeof import('../useBookProgressRefresh').useBookProgressRefresh>() }))

const scopes: ReturnType<typeof effectScope>[] = []
function setup() {
  const scope = effectScope()
  scopes.push(scope)
  const endpoint = ref<string | null>('/api/v1/libraries/7/books')
  const q = ref('')
  const state = scope.run(() => useBookPage({ endpoint, q }))!
  return { state, endpoint, q }
}

function respond(ids: number[], nextCursor: BooksPage['nextCursor'] = null, total = 100000) {
  api.mockResolvedValueOnce(Response.json({ items: ids.map((id) => ({ id, title: `Title ${id}` })), total, nextCursor }))
}

function request(index: number): BookQuery {
  return JSON.parse(String(api.mock.calls[index]![1]?.body))
}

beforeEach(() => api.mockReset())
afterEach(() => scopes.splice(0).forEach((scope) => scope.stop()))

describe('useBookPage', () => {
  it('uses title cursors without folding and retains only one page even for a large catalog', async () => {
    const first = Array.from({ length: BOOK_PAGE_SIZE }, (_, index) => index + 1)
    const cursor = { title: 'Title 100', id: 100 }
    respond(first, cursor)
    const { state } = setup()
    await flushPromises()
    expect(request(0)).toEqual({ sort: [{ field: 'title', dir: 'asc' }], pagination: { page: 0, size: 100, after: null } })
    expect(state.booksProxy.value).toHaveLength(100)
    expect(state.hasPrevious.value).toBe(false)
    expect(state.hasNext.value).toBe(true)

    respond([101], null)
    await state.next()
    expect(request(1).pagination.after).toEqual(cursor)
    expect(state.booksProxy.value.map((book) => book.id)).toEqual([101])
    expect(state.page.value).toBe(1)
    expect(state.hasNext.value).toBe(false)

    respond(first, cursor)
    await state.previous()
    expect(request(2).pagination.after).toBeNull()
    expect(state.booksProxy.value).toHaveLength(100)
  })

  it('discards the previous cursor after changing the reader title order', async () => {
    respond([1], { title: 'First', id: 1 })
    const { state } = setup()
    await flushPromises()
    respond([2])
    await state.next()
    api.mockResolvedValueOnce(new Response(null, { status: 204 }))
    respond([2], { title: 'Another', id: 2 })
    await useTitleOrderPreference().setMode('original')
    await flushPromises()
    expect(request(3).pagination.after).toBeNull()
    expect(state.page.value).toBe(0)
    expect(state.hasPrevious.value).toBe(false)
  })

  it('keeps bounded legacy offset paging for a non-title sort', async () => {
    respond([])
    const { state } = setup()
    await flushPromises()
    respond([1], undefined, 201)
    state.sort.value = [{ field: 'communityRating', dir: 'desc' }]
    await nextTick()
    await flushPromises()
    respond([2], undefined, 201)
    await state.next()
    expect(request(2).pagination).toEqual({ page: 1, size: 100 })
    expect(request(2).sort).toEqual([{ field: 'communityRating', dir: 'desc' }])
    expect(state.booksProxy.value.map((book) => book.id)).toEqual([2])
  })

  it('restarts search at the first cursor and ignores stale responses', async () => {
    let finish!: (value: Response) => void
    api.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve
      }),
    )
    const { state, q } = setup()
    respond([2])
    q.value = 'new search'
    await nextTick()
    await flushPromises()
    finish(Response.json({ items: [{ id: 1 }], total: 1, nextCursor: null }))
    await flushPromises()
    expect(request(1).q).toBe('new search')
    expect(request(1).pagination.after).toBeNull()
    expect(state.booksProxy.value.map((book) => book.id)).toEqual([2])
  })

  it('falls back to offset pages when a legacy server omits cursor metadata', async () => {
    api.mockResolvedValueOnce(Response.json({ items: [{ id: 1 }], total: 250 }))
    const { state } = setup()
    await flushPromises()
    respond([2])
    await state.next()
    expect(request(1).pagination).toEqual({ page: 1, size: 100 })
    expect(state.booksProxy.value.map((book) => book.id)).toEqual([2])
  })

  it('surfaces paging failures and retries the failed page without losing the previous one', async () => {
    const cursor = { title: 'A', id: 1 }
    respond([1], cursor)
    const { state } = setup()
    await flushPromises()
    api.mockResolvedValueOnce(new Response(null, { status: 503 }))
    await state.next()
    expect(state.error.value).toBe('HTTP 503')
    expect(state.page.value).toBe(0)
    expect(state.booksProxy.value.map((book) => book.id)).toEqual([1])
    respond([2])
    await state.retry()
    expect(request(2).pagination.after).toEqual(cursor)
    expect(state.page.value).toBe(1)
    expect(state.error.value).toBeNull()
  })

  it('caps event-driven updates to the page size', async () => {
    respond([1])
    const { state } = setup()
    await flushPromises()
    state.booksProxy.value = Array.from({ length: 1000 }, (_, id) => ({ id }) as BookCard)
    expect(state.booksProxy.value).toHaveLength(BOOK_PAGE_SIZE)
  })
})
