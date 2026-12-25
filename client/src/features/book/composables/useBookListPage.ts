import { computed, reactive, ref, toValue, watch, type ComponentPublicInstance, type MaybeRefOrGetter, type Ref } from 'vue'
import { useRouter } from 'vue-router'
import type { BookCard, BookListingRef, BookMergedEvent, GroupRule, Rule, SortSpec } from '@bookorbit/types'
import type { BrowseHeaderFact } from '@/components/browse-header/browse-header'
import { useBookCountFacts } from '@/components/browse-header/useBookCountFacts'
import { useDisplaySettings } from '@/composables/useDisplaySettings'
import { useEffectiveViewMode } from '@/composables/useEffectiveViewMode'
import { usePermissions } from '@/features/auth/composables/usePermissions'
import type { CountableEntity } from '@/lib/entity-count'
import type { ViewScopeId } from '@/lib/view-scope'
import { DEFAULT_SORT, browseSort } from '@/features/book/lib/sort-defaults'
import { sortFieldLabel } from '@/features/book/lib/filter-labels'
import { useBookLinkSync } from './useBookLinkSync'
import { useBookMergeSync } from './useBookMergeSync'
import type { MetadataExportQuery } from './useBookMetadataExport'
import { useBookNavigation } from './useBookNavigation'
import { useBookPage } from './useBookPage'
import type { QuerySelectionState } from './useBookBulkActions'
import { useBookTableShell } from './useBookTableShell'
import { useBookViewContext } from './useBookViewContext'
import { useRefreshOnBookChanges } from './useRefreshOnBookChanges'
import { useBulkEditMetadata, type BulkEditFields } from './useBulkEditMetadata'
import { useEffectiveSeriesCollapse } from './useEffectiveSeriesCollapse'
import { useFilterPanel } from './useFilterPanel'
import { useFilterTokens } from './useFilterTokens'
import { useMoveToLibraryTarget } from './useMoveToLibraryTarget'
import { useSavedViews, type SavedView } from './useSavedViews'
import { useSortBarLabels } from './useSortFields'
import { useScrollRestoreOnActivate } from './useScrollRestoreOnActivate'
import { useSeriesCollapsePreference, type CollapseScope } from './useSeriesCollapsePreference'
import { useViewSearch } from './useViewSearch'
import { useViewSort } from './useViewSort'

/**
 * The book listings that share one page shell.
 * `statistics` is the page a clicked Library Stats number opens.
 */
export type BookListViewType = 'library' | 'smartScope' | 'collection' | 'genre' | 'tag' | 'statistics'

export interface BookListPageOptions<Id extends ViewScopeId = number> {
  viewType: BookListViewType
  /**
   * The entity listed. A page that lists no single entity passes `SHARED_VIEW_SCOPE`: its sort,
   * display settings and saved views are then remembered once for every visit, and its endpoints
   * follow whatever host state they read.
   */
  scopeId: Ref<Id>
  listEndpoint: (id: Id) => string
  /** Names the page's books to a request that acts on all of them; null when the page has none to name. */
  listing?: (id: Id) => BookListingRef | null
  /** The sort a fresh visit starts with and "Reset sort" returns to. */
  defaultSort?: MaybeRefOrGetter<SortSpec[]>
  initialFilter?: GroupRule
  collapseScope: (id: Id) => CollapseScope
  /** Holds every request until the host knows enough to ask, such as a smart scope's own default sort. */
  enabled?: Ref<boolean>
  /** Prefix of the downloaded table backup file name. */
  backupFilePrefix: string
  /** Re-reads the entity's totals after editions are linked or unlinked, unless the app already keeps them current. */
  refreshTotals?: () => void
}

type BookAction = Parameters<ReturnType<typeof useBookTableShell>['handleBookAction']>[1]
type ViewMode = ReturnType<typeof useEffectiveViewMode>['viewMode']['value']

/**
 * The common listing controls, saved views, selection and bulk actions.
 * The host page keeps what is its own (the entity it lists, its header, its empty states) and hands
 * this to the shared list components.
 *
 * Returned as one reactive object so it can travel to those components as a single prop.
 */
export function useBookListPage<Id extends ViewScopeId = number>(options: BookListPageOptions<Id>) {
  const { bookCountFacts } = useBookCountFacts()
  const router = useRouter()
  const { viewMode, effectiveViewMode } = useEffectiveViewMode()
  const { hasPermission, isDemoRestrictedAccount } = usePermissions()
  const { tableDensity } = useDisplaySettings()
  const scopeId = options.scopeId
  const defaultSortSpec = computed(() => browseSort(toValue(options.defaultSort) ?? DEFAULT_SORT))
  const tableSort = ref<SortSpec[]>([])
  const { sortModel: tableSortModel, isDefaultSort, resetSort, loadSort } = useViewSort(tableSort, options.viewType, scopeId, defaultSortSpec)

  const savedViews = useSavedViews(options.viewType, scopeId)

  const { getEffectivePreference, setPreference, prefs } = useSeriesCollapsePreference()
  const isLibrary = options.viewType === 'library'
  const libraryId = computed(() => (isLibrary && typeof scopeId.value === 'number' && scopeId.value > 0 ? scopeId.value : undefined))
  const collapseEnabledRef = ref(false)
  const selectionMode = ref(false)
  const effectiveCollapseEnabled = useEffectiveSeriesCollapse(collapseEnabledRef, selectionMode)

  watch(
    [scopeId, prefs],
    () => {
      collapseEnabledRef.value = getEffectivePreference(options.collapseScope(scopeId.value))
    },
    { immediate: true },
  )

  const { searchQuery, debouncedQuery, clearSearch } = useViewSearch()
  const mainRef = ref<HTMLElement | null>(null)
  const pager = useBookPage({
    endpoint: computed(() => {
      const id = scopeId.value
      if (options.enabled?.value === false || (typeof id === 'number' && (!Number.isInteger(id) || id <= 0))) return null
      return options.listEndpoint(id)
    }),
    titleCursors: isLibrary,
    collapseSeries: effectiveCollapseEnabled,
    collapseLinked: !isLibrary,
    sort: tableSort,
    initialFilter: options.initialFilter,
    q: debouncedQuery,
  })
  const { booksProxy: books, total, workTotal, loading, filter } = pager
  if (!isLibrary) useRefreshOnBookChanges(pager.reset, false)

  const { setBookContext } = useBookNavigation()
  useScrollRestoreOnActivate(mainRef)
  useBookViewContext(
    books,
    computed(() => books.value.length),
    () => undefined,
  )

  const sortLabel = computed(() => (tableSort.value[0] ? sortFieldLabel(tableSort.value[0].field) : ''))
  const sortDirection = computed<'asc' | 'desc'>(() => tableSort.value[0]?.dir ?? 'asc')
  const {
    extraLevels: sortExtraLevels,
    currentDirection: sortDirectionLabel,
    nextDirection: sortNextDirectionLabel,
    isRandom: sortIsRandom,
  } = useSortBarLabels(tableSort)

  function toggleSortDirection() {
    const [first, ...rest] = tableSort.value
    if (!first) return
    tableSortModel.value = [{ ...first, dir: first.dir === 'asc' ? 'desc' : 'asc' }, ...rest]
  }

  const filterPanel = useFilterPanel()
  const filterMatchCount = computed(() => (pager.initialized.value ? workTotal.value : null))
  const {
    tokens: filterTokens,
    ruleCount: filterRuleCount,
    join: filterJoin,
    setJoin: setFilterJoin,
    removeToken: removeFilterToken,
  } = useFilterTokens(filter, { formatFacet: false })
  const isNarrowed = computed(() => filterRuleCount.value > 0 || debouncedQuery.value.trim().length > 0)
  const canExport = computed(() => hasPermission('library_download') && !isDemoRestrictedAccount.value)

  function clearFilters() {
    filter.value = undefined
  }

  function clearAll() {
    clearFilters()
    clearSearch()
  }

  function openFilterPanel(element: HTMLElement | null = null) {
    filterPanel.openFields(element)
  }

  function editFilterToken(index: number, element: HTMLElement) {
    filterPanel.openRule(index, element)
  }

  /** A different entity starts from a clean slate rather than the last one's search and filters. */
  function resetNarrowing() {
    clearSearch()
    filter.value = undefined
  }

  const querySelection = ref<QuerySelectionState | null>(null)
  const showQuerySelectionBanner = ref(false)
  const shell = useBookTableShell({
    books,
    selectionMode,
    querySelection,
    onMoveToLibrary: (bookId) => moveTarget.openForBook(bookId),
  })
  const { tableRef, selectedIds, selectedCount, selectAll, deselectAll, exitSelectionMode, bulkEditOpen } = shell
  const selectionCount = computed(() => querySelection.value?.total ?? selectedCount.value)
  watch(
    [pager.page, scopeId, filter, tableSort, debouncedQuery],
    () => {
      if (selectedIds.value.size || querySelection.value) exitSelectionMode()
      mainRef.value?.scrollTo?.({ top: 0 })
      tableRef.value?.scrollToIndex(0)
    },
    { deep: true },
  )
  watch(selectionMode, (active) => {
    if (!active) dismissQuerySelection()
  })

  const moveTarget = useMoveToLibraryTarget({
    getSelectionPayload: shell.getSelectionPayload,
    selectedCount: selectionCount,
  })

  function handleSaveCurrentView(name: string) {
    if (!tableRef.value) return
    savedViews.saveView({ name, layout: tableRef.value.currentLayout, sort: tableSort.value, filter: filter.value })
  }

  function handleApplySavedView(view: SavedView) {
    tableRef.value?.applyPreset(view.layout, view.sort)
    filter.value = view.filter ? JSON.parse(JSON.stringify(view.filter)) : undefined
  }

  function handleExportTableBackup() {
    const backup = {
      version: 1,
      presets: tableRef.value?.allPresets.filter((preset) => !preset.isBuiltIn) ?? [],
      savedViews: savedViews.allSavedViews.value,
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${options.backupFilePrefix}-table-backup-${scopeId.value ?? 'shared'}.json`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  async function handleImportTableBackup(file: File) {
    const parsed = JSON.parse(await file.text()) as { presets?: unknown[]; savedViews?: unknown[] }
    shell.handleImportPresetBackup((parsed.presets ?? []) as never)
    savedViews.importViews((parsed.savedViews ?? []) as SavedView[])
  }

  function handleTableDensityChange(value: 'compact' | 'comfortable' | 'roomy') {
    tableDensity.value = value
  }

  function handleSelectAllLoaded(checked: boolean) {
    const ids = books.value.filter((book) => !book.collapsedSeries).map((book) => book.id)
    dismissQuerySelection()
    if (checked) {
      selectAll(ids)
      showQuerySelectionBanner.value = !!libraryId.value && total.value > books.value.length
    } else deselectAll(ids)
  }

  function toggleAllLoaded() {
    handleSelectAllLoaded(!books.value.every((book) => shell.isSelected(book.id)))
  }

  function activateQuerySelection() {
    if (!libraryId.value) return
    querySelection.value = {
      libraryId: libraryId.value,
      filter: filter.value,
      q: debouncedQuery.value || undefined,
      sort: tableSort.value,
      total: total.value,
    }
    showQuerySelectionBanner.value = false
  }

  function dismissQuerySelection() {
    querySelection.value = null
    showQuerySelectionBanner.value = false
  }

  function handleSelect(id: number, event: MouseEvent) {
    dismissQuerySelection()
    shell.handleSelect(id, event)
  }

  function handleQuickFilter(rule: Rule) {
    const current = filter.value
    const rules = current?.join === 'AND' ? current.rules : current ? [current] : []
    filter.value = { type: 'group', join: 'AND', rules: [...rules, rule] }
  }

  function reload() {
    void pager.reset()
  }

  // A moved book keeps its place in every listing that shares this shell, so only the stale
  // selection needs clearing.
  function handleBooksMoved() {
    exitSelectionMode()
  }

  const { applyMerged } = useBookMergeSync({
    books,
    deselect: deselectAll,
    refresh: reload,
    affectsScope: (event) => !isLibrary || event.libraryId === libraryId.value || (event.sourceLibraryIds ?? []).includes(Number(libraryId.value)),
  })

  function handleBooksMerged(event: BookMergedEvent) {
    applyMerged(event)
    exitSelectionMode()
  }

  function reloadAfterLinkChange() {
    reload()
    options.refreshTotals?.()
  }

  const { scheduleRefresh: scheduleLinkRefresh } = useBookLinkSync({
    books,
    refresh: reloadAfterLinkChange,
    affectsScope: (event) => !isLibrary || event.libraryId === libraryId.value,
  })

  function handleBooksLinked() {
    exitSelectionMode()
    scheduleLinkRefresh()
  }

  const metadataExportOpen = ref(false)
  const metadataExportDefaultScope = ref<'all-matching' | 'selected'>('all-matching')
  const visibleExportColumns = computed(() => tableRef.value?.allColumns.filter((column) => column.visible).map((column) => column.id) ?? [])

  const listing = computed(() => options.listing?.(scopeId.value) ?? undefined)
  // Without the listing this query would match every book the reader can open, so none is offered.
  const metadataExportQuery = computed<MetadataExportQuery | undefined>(() =>
    listing.value || libraryId.value
      ? { libraryId: libraryId.value, filter: filter.value, q: debouncedQuery.value || undefined, sort: tableSort.value }
      : undefined,
  )

  function openMetadataExport() {
    metadataExportDefaultScope.value = 'all-matching'
    metadataExportOpen.value = true
  }

  function exportSelection() {
    metadataExportDefaultScope.value = querySelection.value ? 'all-matching' : 'selected'
    metadataExportOpen.value = true
  }

  const {
    submit: submitBulkEdit,
    submitting: bulkEditSubmitting,
    selectedCount: bulkEditCount,
  } = useBulkEditMetadata(selectedIds, books, querySelection)

  function handleEditSelected() {
    const count = selectionCount.value
    if (count === 0) return
    if (count >= 2 || querySelection.value) {
      bulkEditOpen.value = true
      return
    }
    const ids = [...selectedIds.value]
    setBookContext(ids, ids.length)
    router.push({ name: 'book-detail', params: { bookId: ids[0] }, query: { tab: 'edit' } })
    exitSelectionMode()
  }

  async function handleBulkEditConfirm(fields: BulkEditFields) {
    const result = await submitBulkEdit(fields)
    if (result) {
      bulkEditOpen.value = false
      void pager.reset()
    }
  }

  async function handleCollapseSeriesUpdate(next: boolean) {
    if (selectionMode.value) return
    collapseEnabledRef.value = next
    await setPreference(options.collapseScope(scopeId.value), next)
  }

  /**
   * The count facts a header shows: the entity's totals, or "N of M" once a search or filter narrows
   * it. Collapsed series count cards rather than books, so a narrowed collapsed view keeps the totals.
   */
  function countFacts(entity: CountableEntity | null | undefined): BrowseHeaderFact[] {
    const narrowed = isNarrowed.value && !effectiveCollapseEnabled.value && pager.initialized.value
    if (isLibrary && entity) return bookCountFacts({ bookCount: entity.bookCount }, narrowed ? total.value : null)
    return bookCountFacts(entity, narrowed ? workTotal.value : null)
  }

  // The shared list components receive this object as a prop, so every write they make goes
  // through one of these instead of assigning to the prop.
  function setSearchQuery(value: string) {
    searchQuery.value = value
  }

  function setFilter(value: GroupRule | undefined) {
    filter.value = value
  }

  function setSortModel(value: SortSpec[]) {
    tableSortModel.value = value
  }

  function setViewMode(value: ViewMode) {
    viewMode.value = value
  }

  function setQuickViewOpen(value: boolean) {
    shell.quickViewOpen.value = value
  }

  function handleQuickViewAction(action: BookAction) {
    const id = shell.quickViewBookId.value
    if (id !== null) shell.handleBookAction({ id } as BookCard, action)
  }

  function setAddToCollectionOpen(value: boolean) {
    shell.addToCollectionOpen.value = value
  }

  function openAddToCollection() {
    shell.addToCollectionOpen.value = true
  }

  function setBulkEditOpen(value: boolean) {
    bulkEditOpen.value = value
  }

  function setSendBookOpen(value: boolean) {
    shell.sendBookOpen.value = value
  }

  function openSendBook() {
    shell.sendBookOpen.value = true
  }

  function setMetadataExportOpen(value: boolean) {
    metadataExportOpen.value = value
  }

  function bindMain(el: Element | ComponentPublicInstance | null) {
    mainRef.value = el instanceof HTMLElement ? el : null
  }

  function bindTable(el: Element | ComponentPublicInstance | null) {
    tableRef.value = (el as typeof tableRef.value) ?? null
  }

  return reactive({
    viewType: options.viewType,
    scopeId,
    viewMode,
    effectiveViewMode,
    tableDensity,
    canExport,
    pager,
    libraryId,
    total,
    loading,
    bookTotal: pager.bookTotal,
    workTotal,
    randomSortActive: pager.randomSortActive,
    reshuffle: pager.reshuffle,
    filter,
    books,
    booksInitialized: pager.initialized,
    booksError: pager.error,
    resetBooks: pager.reset,
    tableSort,
    reload,
    searchQuery,
    debouncedQuery,
    clearSearch,
    mainEl: mainRef,
    bindMain,
    bindTable,
    effectiveCollapseEnabled,
    handleCollapseSeriesUpdate,
    tableSortModel,
    isDefaultSort,
    resetSort,
    loadSort,
    sortLabel,
    sortDirection,
    sortDirectionLabel,
    sortNextDirectionLabel,
    sortExtraLevels,
    sortIsRandom,
    defaultSortSpec,
    toggleSortDirection,
    filterOpen: filterPanel.open,
    filterView: filterPanel.view,
    filterAnchor: filterPanel.anchor,
    filterMatchCount,
    closeFilterPanel: filterPanel.close,
    filterTokens,
    filterRuleCount,
    removeFilterToken,
    filterJoin,
    setFilterJoin,
    editFilterToken,
    isNarrowed,
    clearFilters,
    clearAll,
    openFilterPanel,
    resetNarrowing,
    countFacts,
    allSavedViews: savedViews.allSavedViews,
    renameView: savedViews.renameView,
    deleteView: savedViews.deleteView,
    duplicateView: savedViews.duplicateView,
    toggleFavorite: savedViews.toggleFavorite,
    handleSaveCurrentView,
    handleApplySavedView,
    handleExportTableBackup,
    handleImportTableBackup,
    handleTableDensityChange,
    handleSelectAllLoaded,
    toggleAllLoaded,
    handleQuickFilter,
    querySelection,
    selectionCount,
    showQuerySelectionBanner,
    activateQuerySelection,
    dismissQuerySelection,
    ...shell,
    handleSelect,
    moveToLibraryOpen: moveTarget.open,
    movePayload: moveTarget.payload,
    moveCount: moveTarget.count,
    openMoveForSelection: moveTarget.openForSelection,
    setMoveOpen: moveTarget.setOpen,
    handleBooksMoved,
    handleBooksMerged,
    handleBooksLinked,
    listing,
    metadataExportOpen,
    metadataExportDefaultScope,
    exportSelection,
    metadataExportQuery,
    visibleExportColumns,
    openMetadataExport,
    bulkEditSubmitting,
    bulkEditCount,
    handleEditSelected,
    handleBulkEditConfirm,
    setSearchQuery,
    setFilter,
    setFilterOpen: filterPanel.setOpen,
    setSortModel,
    setViewMode,
    setQuickViewOpen,
    handleQuickViewAction,
    setAddToCollectionOpen,
    openAddToCollection,
    setBulkEditOpen,
    setSendBookOpen,
    openSendBook,
    setMetadataExportOpen,
  })
}

export type BookListPage = ReturnType<typeof useBookListPage>
