import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref, shallowRef } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import type { BookCard, GroupRule } from '@bookorbit/types'
import { i18n } from '@/i18n'
import { SHARED_VIEW_SCOPE } from '@/lib/view-scope'
import { useBookListPage, type BookListPage, type BookListPageOptions } from './useBookListPage'

const mocks = vi.hoisted(() => ({
  api: vi.fn<typeof import('@/lib/api').api>(),
  linkSync: null as null | { refresh: () => void },
  handleBookAction: vi.fn<(book: BookCard, action: string) => void>(),
  setPreference: vi.fn<(ctx: unknown, value: boolean | null) => Promise<void>>(),
  getEffectivePreference: vi.fn<(ctx: unknown) => boolean>(),
}))

vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn<(...args: unknown[]) => void>() }), useRoute: () => ({ params: {}, query: {} }) }))

vi.mock('@/features/book/composables/useCawpileSetting', () => ({
  useCawpileSetting: () => ({ enabled: { value: false } }),
}))

vi.mock('@/lib/api', () => ({ api: mocks.api }))
vi.mock('./useActiveCustomFields', () => ({ useActiveCustomFields: () => ({ fields: { value: [] } }) }))
vi.mock('./useRefreshOnBookChanges', () => ({ useRefreshOnBookChanges: vi.fn<typeof import('./useRefreshOnBookChanges').useRefreshOnBookChanges>() }))
vi.mock('./useBookTableShell', async () => {
  const { computed, ref } = await import('vue')
  return {
    useBookTableShell: ({ selectionMode }: { selectionMode: { value: boolean } }) => {
      const selectedIds = ref(new Set<number>())
      return {
        tableRef: ref(null),
        selectedIds,
        selectedCount: computed(() => selectedIds.value.size),
        selectionMode,
        selectAll: vi.fn<(...args: unknown[]) => void>(),
        deselectAll: vi.fn<(...args: unknown[]) => void>(),
        exitSelectionMode: vi.fn<(...args: unknown[]) => void>(),
        handleImportPresetBackup: vi.fn<(...args: unknown[]) => void>(),
        bulkEditOpen: ref(false),
        quickViewBookId: ref<number | null>(null),
        quickViewOpen: ref(false),
        addToCollectionOpen: ref(false),
        sendBookOpen: ref(false),
        handleBookAction: mocks.handleBookAction,
      }
    },
  }
})

vi.mock('./useSeriesCollapsePreference', async () => {
  const { ref } = await import('vue')
  return {
    useSeriesCollapsePreference: () => ({
      getEffectivePreference: mocks.getEffectivePreference,
      setPreference: mocks.setPreference,
      prefs: ref({}),
    }),
  }
})

vi.mock('./useBookViewContext', () => ({ useBookViewContext: vi.fn<(...args: unknown[]) => void>() }))
vi.mock('./useScrollRestoreOnActivate', () => ({ useScrollRestoreOnActivate: vi.fn<(...args: unknown[]) => void>() }))
vi.mock('./useBookProgressRefresh', () => ({ useBookProgressRefresh: vi.fn<(...args: unknown[]) => void>() }))
vi.mock('./useBookLinkSync', () => ({
  useBookLinkSync: (options: { refresh: () => void }) => {
    mocks.linkSync = options
    return { scheduleRefresh: vi.fn<(...args: unknown[]) => void>() }
  },
}))
vi.mock('./useBookMergeSync', () => ({ useBookMergeSync: () => ({ applyMerged: vi.fn<(...args: unknown[]) => void>() }) }))
vi.mock('./useBulkEditMetadata', async () => {
  const { ref } = await import('vue')
  return { useBulkEditMetadata: () => ({ submit: vi.fn<(...args: unknown[]) => void>(), submitting: ref(false), selectedCount: ref(0) }) }
})
vi.mock('@/features/auth/composables/usePermissions', async () => {
  const { ref } = await import('vue')
  return { usePermissions: () => ({ hasPermission: () => true, isDemoRestrictedAccount: ref(false) }) }
})
vi.mock('@/composables/useInfiniteScrollSentinel', async () => {
  const { ref } = await import('vue')
  return { useInfiniteScrollSentinel: () => ({ sentinel: ref(null) }) }
})

function mountSharedPage() {
  let page!: BookListPage
  const Host = defineComponent({
    setup() {
      page = useBookListPage({
        viewType: 'statistics',
        scopeId: shallowRef<typeof SHARED_VIEW_SCOPE>(SHARED_VIEW_SCOPE),
        listEndpoint: () => '/api/v1/statistics/books/query?lens=missing%3Apages',
        listing: () => ({ kind: 'statistics', lens: 'missing:pages' }),
        collapseScope: () => ({ statisticsPages: true }),
        backupFilePrefix: 'statistics',
      })
      return () => h('div')
    },
  })
  mount(Host, { global: { plugins: [i18n] } })
  return page
}

function mountPage(overrides: Partial<BookListPageOptions> = {}) {
  let page!: BookListPage
  const Host = defineComponent({
    setup() {
      page = useBookListPage({
        viewType: 'genre',
        scopeId: shallowRef(31),
        listEndpoint: (id) => `/api/v1/genres/${id}/books/query`,
        listing: (id) => ({ kind: 'genre', id }),
        collapseScope: () => ({ taxonomyPages: true }),
        backupFilePrefix: 'genre',
        ...overrides,
      })
      return () => h('div')
    },
  })
  mount(Host, { global: { plugins: [i18n] } })
  return page
}

describe('useBookListPage', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.clearAllMocks()
    mocks.api.mockImplementation(async () => Response.json({ items: [], total: 3, workTotal: 3, bookTotal: 5 }))
    mocks.getEffectivePreference.mockReturnValue(false)
    i18n.global.locale.value = 'en'
  })

  it('gates the scope until its sort loads and never sends library cursors to it', async () => {
    const enabled = ref(false)
    mountPage({ viewType: 'smartScope', enabled, listEndpoint: (id) => `/api/v1/smart-scopes/${id}/books/query` })
    expect(mocks.api).not.toHaveBeenCalled()
    enabled.value = true
    await flushPromises()
    const [url, init] = mocks.api.mock.calls[0]!
    expect(url).toBe('/api/v1/smart-scopes/31/books/query')
    expect(JSON.parse(String(init?.body))).toEqual({
      sort: [{ field: 'title', dir: 'asc' }],
      collapseLinked: true,
      pagination: { page: 0, size: 100 },
    })
  })

  it('scopes library export and select-all to the current library and filter', async () => {
    const page = mountPage({ viewType: 'library', listing: undefined, listEndpoint: (id) => `/api/v1/libraries/${id}/books` })
    page.setFilter({ type: 'group', join: 'AND', rules: [{ type: 'rule', field: 'title', operator: 'contains', value: 'summer' }] })
    await flushPromises()
    page.activateQuerySelection()
    expect(page.metadataExportQuery).toMatchObject({ libraryId: 31, filter: page.filter })
    expect(page.querySelection).toMatchObject({ libraryId: 31, filter: page.filter, total: 3 })
    expect(JSON.parse(String(mocks.api.mock.calls.at(-1)![1]?.body)).pagination).toEqual({ page: 0, size: 100, after: null })
  })

  it('reads and writes series collapse through the host scope', async () => {
    mocks.getEffectivePreference.mockReturnValue(true)
    const page = mountPage()

    expect(mocks.getEffectivePreference).toHaveBeenCalledWith({ taxonomyPages: true })
    expect(page.effectiveCollapseEnabled).toBe(true)

    await page.handleCollapseSeriesUpdate(false)

    expect(mocks.setPreference).toHaveBeenCalledWith({ taxonomyPages: true }, false)
    expect(page.effectiveCollapseEnabled).toBe(false)
  })

  it('counts the entity with linked editions as one until a search narrows it', async () => {
    const page = mountPage()
    await flushPromises()
    const texts = (entity: Parameters<typeof page.countFacts>[0]) => page.countFacts(entity).map((fact) => fact.text)

    expect(texts({ bookCount: 12, workCount: 9 })).toEqual(['9 books', '12 editions'])
    expect(texts({ bookCount: 12, workCount: 12 })).toEqual(['12 books'])
    expect(texts(undefined)).toEqual([])
    expect(page.filterMatchCount).toBe(3)

    page.setFilter({ type: 'group', join: 'AND', rules: [{ type: 'rule', field: 'title', operator: 'contains', value: 'x' }] } as GroupRule)

    expect(texts({ bookCount: 12, workCount: 9 })).toEqual(['3 of 9 books'])
  })

  it('re-reads the totals with the listing when editions are linked or unlinked', () => {
    const refreshTotals = vi.fn<() => void>()
    mountPage({ refreshTotals })

    mocks.api.mockClear()
    mocks.linkSync!.refresh()

    expect(mocks.api).toHaveBeenCalledOnce()
    expect(refreshTotals).toHaveBeenCalledOnce()
  })

  it('remembers a sort chosen through the setter under the view type', () => {
    const page = mountPage()

    page.setSortModel([{ field: 'addedAt', dir: 'desc' }])

    expect(page.tableSort).toEqual([{ field: 'addedAt', dir: 'desc' }])
    expect(JSON.parse(localStorage.getItem('bookorbit:sort:genre:31')!)).toEqual([{ field: 'addedAt', dir: 'desc' }])
  })

  it('remembers a page with no entity id once for every visit, not under a made-up id', async () => {
    mocks.getEffectivePreference.mockReturnValue(true)
    const page = mountSharedPage()

    expect(page.scopeId).toBe('shared')
    expect(mocks.api.mock.calls[0]![0]).toBe('/api/v1/statistics/books/query?lens=missing%3Apages')
    expect(mocks.getEffectivePreference).toHaveBeenCalledWith({ statisticsPages: true })

    page.setSortModel([{ field: 'addedAt', dir: 'desc' }])
    expect(JSON.parse(localStorage.getItem('bookorbit:sort:statistics:shared')!)).toEqual([{ field: 'addedAt', dir: 'desc' }])

    await page.handleCollapseSeriesUpdate(false)
    expect(mocks.setPreference).toHaveBeenCalledWith({ statisticsPages: true }, false)
  })

  it('clears search and filters for a different entity', () => {
    const page = mountPage()
    page.setSearchQuery('dune')
    page.setFilter({ type: 'group', join: 'AND', rules: [] } as GroupRule)

    page.resetNarrowing()

    expect(page.searchQuery).toBe('')
    expect(page.filter).toBeUndefined()
  })

  it('routes a quick view action to the book it shows', () => {
    const page = mountPage()

    page.handleQuickViewAction('delete')
    expect(mocks.handleBookAction).not.toHaveBeenCalled()

    page.quickViewBookId = 8
    page.handleQuickViewAction('delete')
    expect(mocks.handleBookAction).toHaveBeenCalledWith({ id: 8 }, 'delete')
  })

  it('reloads only the page without fetching jump buckets', () => {
    const page = mountPage()

    mocks.api.mockClear()
    page.reload()

    expect(mocks.api).toHaveBeenCalledOnce()
  })

  it('exports its own books, narrowed and ordered as shown', () => {
    const scopeId = shallowRef(31)
    const page = mountPage({ scopeId })
    const filter = { type: 'group', join: 'AND', rules: [{ type: 'rule', field: 'title', operator: 'contains', value: 'x' }] } as GroupRule

    expect(page.listing).toEqual({ kind: 'genre', id: 31 })
    expect(page.metadataExportQuery).toEqual({ filter: undefined, q: undefined, sort: [{ field: 'title', dir: 'asc' }] })

    page.setFilter(filter)
    page.setSortModel([{ field: 'addedAt', dir: 'desc' }])
    scopeId.value = 32

    expect(page.listing).toEqual({ kind: 'genre', id: 32 })
    expect(page.metadataExportQuery).toEqual({ filter, q: undefined, sort: [{ field: 'addedAt', dir: 'desc' }] })
  })

  it('offers no export of everything while the page has no books to name', () => {
    const page = mountPage({ listing: () => null })

    expect(page.listing).toBeUndefined()
    expect(page.metadataExportQuery).toBeUndefined()
  })

  it('opens and closes its sheets through setters', () => {
    const page = mountPage()

    page.openSendBook()
    page.openAddToCollection()
    page.setMetadataExportOpen(true)
    expect([page.sendBookOpen, page.addToCollectionOpen, page.metadataExportOpen]).toEqual([true, true, true])

    page.setSendBookOpen(false)
    page.setAddToCollectionOpen(false)
    page.setMetadataExportOpen(false)
    expect([page.sendBookOpen, page.addToCollectionOpen, page.metadataExportOpen]).toEqual([false, false, false])
  })
})
