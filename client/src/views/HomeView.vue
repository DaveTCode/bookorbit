<script setup lang="ts">
import { computed, defineAsyncComponent, onUnmounted, provide, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { formatNumber } from '@/i18n/formatters'
import { Bookmark, BookmarkCheck, BookOpen, FileSpreadsheet, Pencil, RefreshCw, Telescope, Upload, X } from '@lucide/vue'
import BookListRow from '@/features/book/components/BookListRow.vue'
import BookQuickView from '@/features/book/components/BookQuickView.vue'
import FilterPanel from '@/features/book/components/sort-filter/FilterPanel.vue'
import SortPanel from '@/features/book/components/sort-filter/SortPanel.vue'
import BookShuffleButton from '@/features/book/components/BookShuffleButton.vue'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import BrowseHeader from '@/components/browse-header/BrowseHeader.vue'
import BrowseHeaderFacts from '@/components/browse-header/BrowseHeaderFacts.vue'
import BrowseSearchField from '@/components/browse-header/BrowseSearchField.vue'
import BrowseSortControl from '@/components/browse-header/BrowseSortControl.vue'
import BrowseFilterControl from '@/components/browse-header/BrowseFilterControl.vue'
import BrowsePageMenu from '@/components/browse-header/BrowsePageMenu.vue'
import BrowseScanButton from '@/components/browse-header/BrowseScanButton.vue'
import { barDivider, outlineButton, type BrowseHeaderFact } from '@/components/browse-header/browse-header'
import { cn } from '@/lib/utils'
import BookUploadModal from '@/features/library/components/BookUploadModal.vue'
import { useBookGenerationSelection } from '@/features/book-generation/composables/useBookGeneration'
import SelectionActionBar from '@/components/SelectionActionBar.vue'
import AddToCollectionSheet from '@/features/collection/components/AddToCollectionSheet.vue'
import MoveToLibrarySheet from '@/features/book/components/MoveToLibrarySheet.vue'
import { useMoveToLibraryTarget } from '@/features/book/composables/useMoveToLibraryTarget'
import BulkEditMetadataDialog from '@/features/book/components/BulkEditMetadataDialog.vue'
import { useBulkEditMetadata } from '@/features/book/composables/useBulkEditMetadata'
import type { BulkEditFields } from '@/features/book/composables/useBulkEditMetadata'
import MetadataExportDialog from '@/features/book/components/MetadataExportDialog.vue'
import SendBookDialog from '@/features/email/components/SendBookDialog.vue'
import SaveAsSmartScopeDialog from '@/features/smart-scope/components/SaveAsSmartScopeDialog.vue'
import DeleteBookDialog from '@/features/book/components/DeleteBookDialog.vue'
import type { BookCard } from '@bookorbit/types'
import { useBookPage } from '@/features/book/composables/useBookPage'
import { useViewSearch } from '@/features/book/composables/useViewSearch'

import { useBookEvents } from '@/features/book/composables/useBookEvents'
import { useBookMergeSync } from '@/features/book/composables/useBookMergeSync'
import { useBookLinkSync } from '@/features/book/composables/useBookLinkSync'
import { useBookNavigation } from '@/features/book/composables/useBookNavigation'
import { useLibraryScan } from '@/features/scanner/composables/useLibraryScan'
import { useFilterPanel } from '@/features/book/composables/useFilterPanel'
import { useFilterTokens } from '@/features/book/composables/useFilterTokens'
import { useSortBarLabels } from '@/features/book/composables/useSortFields'
import { useLibraryHeaderFacts } from '@/features/library/composables/useLibraryHeaderFacts'
import { useLibraryContentRefresh } from '@/features/library/composables/useLibraryContentRefresh'
import { sortFieldLabel } from '@/features/book/lib/filter-labels'
import { formatBytes } from '@/lib/formatting'
import { formatRelativeTimeFromNow } from '@/i18n/formatters'
import { useLibraries } from '@/features/library/composables/useLibraries'
import { useLibraryPermissions } from '@/features/library/composables/useLibraryPermissions'
import { useLibraryUploadEvents } from '@/features/library/composables/useLibraryUploadEvents'
import { useScrollRestoreOnActivate } from '@/features/book/composables/useScrollRestoreOnActivate'
import { getSocket, useScanProgress } from '@/features/scanner/composables/useScanProgress'
import { useViewSort } from '@/features/book/composables/useViewSort'
import { usePageTitle } from '@/composables/usePageTitle'
import { COVER_ASPECT_RATIO_KEY, DEFAULT_COVER_ASPECT_RATIO } from '@/features/book/lib/cover-aspect-ratio'
import { usePermissions } from '@/features/auth/composables/usePermissions'
import { useBookViewContext } from '@/features/book/composables/useBookViewContext'
import { useBookTableShell } from '@/features/book/composables/useBookTableShell'
import type { BookLinksChangedEvent, BookMergedEvent, GroupRule, SortSpec, ScanBooksAddedEvent } from '@bookorbit/types'
import EntityNotFound from '@/components/EntityNotFound.vue'
import { type QuerySelectionState } from '@/features/book/composables/useBookBulkActions'

const MergeBooksSheet = defineAsyncComponent(() => import('@/features/book/components/merge/MergeBooksSheet.vue'))
const BookGenerationDialog = defineAsyncComponent(() => import('@/features/book-generation/components/BookGenerationDialog.vue'))
const LinkBooksSheet = defineAsyncComponent(() => import('@/features/book/components/link/LinkBooksSheet.vue'))

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const { libraries, loaded: librariesLoaded } = useLibraries()
const { hasPermission, isDemoRestrictedAccount } = usePermissions()
const { hasLibraryPermission } = useLibraryPermissions()

const libraryId = shallowRef<number | null>(route.params.id ? Number(route.params.id) : null)
const currentLibrary = computed(() => libraries.value.find((l) => l.id === libraryId.value))
const currentCoverAspectRatio = computed(() => currentLibrary.value?.coverAspectRatio ?? DEFAULT_COVER_ASPECT_RATIO)

const libraryNotFound = computed(() => librariesLoaded.value && libraryId.value !== null && !currentLibrary.value)
const title = computed(() => currentLibrary.value?.name ?? t('views.library.title'))
const libraryIcon = computed(() => currentLibrary.value?.icon ?? 'BookOpen')
const pageTitle = computed(() => {
  if (currentLibrary.value?.name) return t('views.library.pageTitle', { name: currentLibrary.value.name })
  return libraryId.value === null ? t('views.library.title') : t('views.library.pageTitleWithId', { id: libraryId.value })
})
usePageTitle(pageTitle)

provide(COVER_ASPECT_RATIO_KEY, currentCoverAspectRatio)

const selectionMode = ref(false)

const { searchQuery, debouncedQuery, clearSearch } = useViewSearch()
const mainRef = ref<HTMLElement | null>(null)

const {
  booksProxy: books,
  total,
  page,
  loading,
  initialized: booksInitialized,
  error,
  filter,
  sort,
  randomSortActive,
  reshuffle,
  reset: resetBooks,
  retry,
  updateBooks,
  hasNext,
  hasPrevious,
  next,
  previous,
} = useBookPage({
  endpoint: computed(() => (libraryId.value !== null ? `/api/v1/libraries/${libraryId.value}/books` : null)),
  q: debouncedQuery,
})
const { onLibraryUploadCompleted } = useLibraryUploadEvents()
useScrollRestoreOnActivate(mainRef)
const { setBookContext } = useBookNavigation()
useBookViewContext(
  books,
  computed(() => books.value.length),
  () => undefined,
)
watch(page, () => mainRef.value?.scrollTo({ top: 0 }))

const FILTER_STORAGE_PREFIX = 'bookorbit:filter:library:'
function getFilterKey(id: number) {
  return `${FILTER_STORAGE_PREFIX}${id}`
}

const savedFilter = ref<GroupRule | undefined>(undefined)
const hasSavedFilter = computed(() => savedFilter.value !== undefined)
const isFilterSaved = computed(() => filter.value !== undefined && JSON.stringify(filter.value) === JSON.stringify(savedFilter.value))

const { sortModel, isDefaultSort } = useViewSort(sort, 'library', libraryId)

function handleSelectAllLoaded() {
  const checked = !books.value.every((book) => isSelected(book.id))
  const ids = books.value.filter((book) => !book.collapsedSeries).map((book) => book.id)
  if (checked) {
    selectAll(ids)
    if (total.value > books.value.length) {
      showQuerySelectionBanner.value = true
    }
  } else {
    deselectAll(ids)
    querySelection.value = null
    showQuerySelectionBanner.value = false
  }
}

function activateQuerySelection() {
  querySelection.value = {
    libraryId: libraryId.value ?? undefined,
    filter: filter.value,
    q: debouncedQuery.value || undefined,
    sort: sort.value,
    total: total.value,
  }
  showQuerySelectionBanner.value = false
}

function dismissQuerySelectionBanner() {
  showQuerySelectionBanner.value = false
}

watch(
  libraryId,
  (id) => {
    if (id !== null) {
      try {
        const raw = localStorage.getItem(getFilterKey(id))
        const saved: GroupRule | undefined = raw ? JSON.parse(raw) : undefined
        savedFilter.value = saved
        filter.value = saved
      } catch {
        savedFilter.value = undefined
        filter.value = undefined
      }
    } else {
      savedFilter.value = undefined
      filter.value = undefined
    }
  },
  { immediate: true },
)

function saveFilter() {
  if (libraryId.value === null || !filter.value) return
  const snapshot: GroupRule = JSON.parse(JSON.stringify(filter.value))
  savedFilter.value = snapshot
  localStorage.setItem(getFilterKey(libraryId.value), JSON.stringify(snapshot))
}

function forgetSavedFilter() {
  if (libraryId.value === null) return
  savedFilter.value = undefined
  localStorage.removeItem(getFilterKey(libraryId.value))
}

const { subscribeLibrary, getProgress, isScanning } = useScanProgress()
/** New books a scan or upload has streamed into this page; each batch makes the header recount. */
const liveAddedCount = ref(0)
function handleScanBooksAdded(event: ScanBooksAddedEvent) {
  if (event.libraryId === libraryId.value) liveAddedCount.value += event.books.length
}
const scanSocket = getSocket()
scanSocket.on('scan:books:added', handleScanBooksAdded)
onUnmounted(() => scanSocket.off('scan:books:added', handleScanBooksAdded))

watch(
  libraryId,
  (id) => {
    if (id !== null) {
      subscribeLibrary(id)
    }
  },
  { immediate: true },
)

const filterPanel = useFilterPanel()
const { open: filterOpen, view: filterView, anchor: filterAnchor } = filterPanel

const localSortModel = computed({
  get: () => sortModel.value,
  set: (v: SortSpec[]) => {
    sortModel.value = v
  },
})

const {
  tokens: filterTokens,
  ruleCount: filterRuleCount,
  join: filterJoin,
  setJoin: setFilterJoin,
  removeToken: removeFilterToken,
} = useFilterTokens(filter)
const isNarrowed = computed(() => filterRuleCount.value > 0 || debouncedQuery.value.trim().length > 0)

const canManageLibraries = computed(() => hasPermission('manage_libraries'))
const canUpload = computed(
  () => !!currentLibrary.value && !currentLibrary.value.readOnly && hasLibraryPermission('library_upload', libraryId.value, 'editor'),
)
const canExport = computed(() => hasPermission('library_download') && !isDemoRestrictedAccount.value)
const hasPageMenu = computed(() => canExport.value || ((canManageLibraries.value || canUpload.value) && currentLibrary.value !== undefined))

const { sizeBytes, lastScanAt, refresh: refreshHeaderFacts } = useLibraryHeaderFacts(libraryId, canManageLibraries)
const libraryScanning = computed(() => libraryId.value !== null && isScanning(libraryId.value))

function reloadAfterLibraryChange() {
  void refreshHeaderFacts()
}

function recountLibrary() {
  void resetBooks()
}

useLibraryContentRefresh({
  libraryId,
  bookCount: computed(() => currentLibrary.value?.bookCount),
  liveAdded: liveAddedCount,
  recount: recountLibrary,
  reload: reloadAfterLibraryChange,
})

const headerFacts = computed<BrowseHeaderFact[]>(() => {
  const facts: BrowseHeaderFact[] = []
  if (sizeBytes.value !== null && sizeBytes.value > 0) facts.push({ key: 'size', text: formatBytes(sizeBytes.value) })
  const progress = libraryId.value !== null ? getProgress(libraryId.value) : undefined
  if (libraryScanning.value && progress && !canManageLibraries.value) {
    facts.push({
      key: 'scan',
      text: t('components.browseHeader.facts.scanningProgress', { processed: formatNumber(progress.processed), total: formatNumber(progress.total) }),
    })
  } else if (lastScanAt.value && canManageLibraries.value && !libraryScanning.value) {
    facts.push({ key: 'scan', text: t('components.browseHeader.facts.scanned', { time: formatRelativeTimeFromNow(lastScanAt.value) }) })
  }
  return facts
})

const foldedCount = computed(() => {
  return booksInitialized.value ? formatNumber(total.value) : undefined
})

const sortLabel = computed(() => (sort.value[0] ? sortFieldLabel(sort.value[0].field) : ''))
const sortDirection = computed<'asc' | 'desc'>(() => sort.value[0]?.dir ?? 'asc')
const {
  extraLevels: sortExtraLevels,
  currentDirection: sortDirectionLabel,
  nextDirection: sortNextDirectionLabel,
  isRandom: sortIsRandom,
} = useSortBarLabels(sort)

function toggleSortDirection() {
  const [first, ...rest] = sort.value
  if (!first) return
  localSortModel.value = [{ ...first, dir: first.dir === 'asc' ? 'desc' : 'asc' }, ...rest]
}

function clearFilters() {
  filter.value = undefined
  forgetSavedFilter()
}

function handleClearAll() {
  clearFilters()
  clearSearch()
}

function openFilterPanel(element: HTMLElement | null = null) {
  filterPanel.openFields(element)
}

function editFilterToken(index: number, element: HTMLElement) {
  filterPanel.openRule(index, element)
}

function setFilterOpen(value: boolean) {
  filterPanel.setOpen(value)
}

function closeFilterPanel() {
  filterPanel.close()
}

function openSaveAsSmartScope() {
  filterPanel.close()
  saveAsSmartScopeOpen.value = true
}

const uploadOpen = ref(false)

function openUpload() {
  uploadOpen.value = true
}

function closeUpload() {
  uploadOpen.value = false
}

const { scanLibrary } = useLibraryScan()

function handleMenuScan() {
  if (currentLibrary.value) void scanLibrary(currentLibrary.value)
}

function openLibrarySettings() {
  if (libraryId.value === null) return
  void router.push({ name: 'settings-libraries', query: { edit: String(libraryId.value) } })
}

function openAllMatchingExport() {
  openMetadataExport('all-matching')
}

const stopUploadCompletedListener = onLibraryUploadCompleted((event) => {
  if (event.uploadedCount === 0) return
  if (libraryId.value === event.libraryId) {
    resetBooks()
  }
})

onUnmounted(() => stopUploadCompletedListener())

watch(libraryId, () => {
  clearSearch()
})

const saveAsSmartScopeOpen = ref(false)
const querySelection = ref<QuerySelectionState | null>(null)
const showQuerySelectionBanner = ref(false)

const {
  selectedIds,
  selectedCount,
  readOnlySelection,
  canEditSelectionMetadata,
  canDeleteSelection,
  mergeSelection,
  mergeOpen,
  mergeBookIds,
  openMergeForSelection,
  setMergeOpen,
  linkSelection,
  linkOpen,
  linkBookIds,
  linkBooks,
  linkSeedBooks,
  openLinkForSelection,
  setLinkOpen,
  switchMergeToLink,
  selectionHasLinked,
  pendingDeleteLinked,
  exitSelectionMode,
  selectAll,
  deselectAll,
  isSelected,
  handleSelect,
  toggleSelectionMode,
  deleteBookId,
  deletingBook,
  deleteEditions,
  cancelDelete,
  confirmDelete,
  inFlight,
  cancelInFlight,
  hideInFlight,
  handleBulkRefreshMetadata,
  handleBulkReExtractCover,
  handleBulkResetSortTitles,
  handleBulkEmbedAudioCover,
  handleDownloadFiles,
  handleBulkSetStatus,
  handleBulkSetRating,
  handleBulkSetField,
  handleBulkSetMetadataLock,
  handleDeleteSelected,
  selectionOtherEditions,
  getSelectionPayload,
  addToCollectionOpen,
  bulkEditOpen,
  sendBookOpen,
  quickViewBookId,
  quickViewOpen,
  handleBookAction,
  handleTableBookUpdate,
  handleEditIndividually,
} = useBookTableShell({
  books,
  selectionMode,
  querySelection,
  onMoveToLibrary: (bookId) => openMoveForBook(bookId),
})
const generation = useBookGenerationSelection(() => selectedIds.value)
watch([page, libraryId, filter, sort, debouncedQuery], () => exitSelectionMode(), { deep: true })

const {
  open: moveToLibraryOpen,
  payload: movePayload,
  count: moveCount,
  openForSelection: openMoveForSelection,
  openForBook: openMoveForBook,
  setOpen: setMoveOpen,
} = useMoveToLibraryTarget({
  getSelectionPayload: () => getSelectionPayload(),
  selectedCount: computed(() => (querySelection.value ? querySelection.value.total : selectedCount.value)),
})

const { onBookMissing, onBookRestored, onBookMoved, onBookTransferred } = useBookEvents()
const TRANSFER_REFRESH_DEBOUNCE_MS = 300
let transferRefreshTimer: ReturnType<typeof setTimeout> | null = null

function scheduleTransferRefresh(targetLibraryId: number) {
  if (transferRefreshTimer) clearTimeout(transferRefreshTimer)
  transferRefreshTimer = setTimeout(() => {
    transferRefreshTimer = null
    if (libraryId.value !== targetLibraryId) return
    resetBooks()
  }, TRANSFER_REFRESH_DEBOUNCE_MS)
}

onUnmounted(() => {
  if (transferRefreshTimer) clearTimeout(transferRefreshTimer)
})

function applyStatusToLoadedBooks(bookIds: number[], status: BookCard['status']) {
  const targets = new Set(bookIds)
  updateBooks(books.value.filter((book) => targets.has(book.id) && book.status !== status).map((book) => ({ ...book, status })))
}

onBookMissing((bookIds) => {
  applyStatusToLoadedBooks(bookIds, 'missing')
})
onBookRestored((bookIds) => {
  applyStatusToLoadedBooks(bookIds, 'present')
})
onBookMoved((bookIds) => {
  applyStatusToLoadedBooks(bookIds, 'present')
})
onBookTransferred((event) => {
  if (libraryId.value === event.fromLibraryId) {
    const transferred = new Set(event.bookIds)
    books.value = books.value.filter((book) => !transferred.has(book.id))
    deselectAll(event.bookIds)
    if (querySelection.value) querySelection.value = null
    scheduleTransferRefresh(event.fromLibraryId)
  } else if (libraryId.value === event.toLibraryId) {
    scheduleTransferRefresh(event.toLibraryId)
  }
})

function refreshAfterMerge() {
  resetBooks()
}

/** A merge across libraries reaches every library it touched: the one the kept book lands in reloads too. */
function mergeAffectsLibrary(event: BookMergedEvent): boolean {
  const id = libraryId.value
  return id !== null && (event.libraryId === id || (event.sourceLibraryIds ?? []).includes(id))
}

const { applyMerged } = useBookMergeSync({ books, deselect: deselectAll, refresh: refreshAfterMerge, affectsScope: mergeAffectsLibrary })

function handleBooksMerged(event: BookMergedEvent) {
  applyMerged(event)
  exitSelectionMode()
}

function refreshAfterLinkChange() {
  resetBooks()
}

function linkChangeAffectsLibrary(event: BookLinksChangedEvent): boolean {
  return event.libraryId === libraryId.value
}

const { scheduleRefresh: scheduleLinkRefresh } = useBookLinkSync({
  books,
  refresh: refreshAfterLinkChange,
  affectsScope: linkChangeAffectsLibrary,
})

function handleBooksLinked() {
  exitSelectionMode()
  scheduleLinkRefresh()
}

const metadataExportOpen = ref(false)
const metadataExportDefaultScope = ref<'selected' | 'all-matching'>('all-matching')

const metadataExportQuery = computed(() => {
  if (libraryId.value === null) return undefined
  return {
    libraryId: libraryId.value,
    filter: filter.value,
    q: debouncedQuery.value || undefined,
    sort: sort.value,
  }
})

function openMetadataExport(scope: 'selected' | 'all-matching') {
  metadataExportDefaultScope.value = scope
  metadataExportOpen.value = true
}

watch(selectionMode, (active) => {
  if (!active) {
    querySelection.value = null
    showQuerySelectionBanner.value = false
  }
})

const {
  submit: submitBulkEdit,
  submitting: bulkEditSubmitting,
  selectedCount: bulkEditCount,
} = useBulkEditMetadata(selectedIds, books, querySelection)

// Moved books leave this view through the book:transferred socket event, so the
// sheet only has to drop the now-stale selection.
function handleBooksMoved() {
  exitSelectionMode()
}

function handleEditSelected() {
  const count = querySelection.value ? querySelection.value.total : selectedIds.value.size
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
    if (querySelection.value || hasAddOrRemoveFields(fields)) {
      resetBooks()
    }
  }
}

function hasAddOrRemoveFields(fields: BulkEditFields): boolean {
  return [fields.authors, fields.genres, fields.tags, fields.narrators].some((f) => f && f.mode !== 'replace')
}

defineOptions({ name: 'HomeView' })
</script>

<template>
  <div class="flex h-full flex-col">
    <section class="flex flex-1 flex-col min-h-0">
      <BrowseHeader
        :eyebrow="t('components.browseHeader.eyebrow.library')"
        :title="title"
        :icon="libraryIcon"
        fallback-icon="BookOpen"
        :folded-count="foldedCount"
        :switcher="libraryId !== null ? { kind: 'library', id: libraryId } : null"
        :scroll-container="mainRef"
      >
        <template #facts>
          <BrowseHeaderFacts :facts="headerFacts" />
        </template>

        <template #actions>
          <BrowseScanButton v-if="canManageLibraries && currentLibrary" class="hidden md:inline-flex" :library="currentLibrary" />
          <button v-if="canUpload && currentLibrary" type="button" :class="cn(outlineButton, 'hidden md:inline-flex')" @click="openUpload">
            <Upload :size="14" class="text-muted-foreground" aria-hidden="true" />
            {{ t('book.detail.addFile.upload') }}
          </button>
          <BrowsePageMenu v-if="hasPageMenu" :name="title">
            <DropdownMenuItem v-if="canManageLibraries && currentLibrary" class="md:hidden" @click="handleMenuScan">
              <RefreshCw :size="14" class="mr-2" />
              {{ t('settings.admin.libraries.scan') }}
            </DropdownMenuItem>
            <DropdownMenuItem v-if="canUpload && currentLibrary" class="md:hidden" @click="openUpload">
              <Upload :size="14" class="mr-2" />
              {{ t('components.browseHeader.menu.upload') }}
            </DropdownMenuItem>
            <DropdownMenuItem v-if="canExport" @click="openAllMatchingExport">
              <FileSpreadsheet :size="14" class="mr-2" />
              {{ t('views.bookView.exportMetadata') }}
            </DropdownMenuItem>
            <DropdownMenuItem v-if="canManageLibraries && currentLibrary" @click="openLibrarySettings">
              <Pencil :size="14" class="mr-2" />
              {{ t('settings.admin.libraries.editLibrary') }}
            </DropdownMenuItem>
          </BrowsePageMenu>
        </template>

        <template #bar>
          <BrowseSearchField
            v-model="searchQuery"
            :placeholder="t('views.bookView.searchPlaceholder')"
            :tokens="filterTokens"
            :join="filterJoin"
            :active="isNarrowed"
            can-save-as-smart-scope
            can-save-filter
            :filter-saved="isFilterSaved"
            @remove-token="removeFilterToken"
            @edit-token="editFilterToken"
            @set-join="setFilterJoin"
            @clear="handleClearAll"
            @save-as-smart-scope="openSaveAsSmartScope"
            @save-filter="saveFilter"
            @open-filters="openFilterPanel"
          />
          <span :class="barDivider" aria-hidden="true" />
          <BrowseSortControl
            :label="sortLabel"
            :direction="sortDirection"
            :changed="!isDefaultSort"
            popover-class=""
            phone-sheet
            :extra-levels="sortExtraLevels"
            :direction-label="sortDirectionLabel"
            :next-direction-label="sortNextDirectionLabel"
            :hide-direction="sortIsRandom"
            @toggle-direction="toggleSortDirection"
          >
            <SortPanel v-model="localSortModel" @shuffle="reshuffle" />
          </BrowseSortControl>
          <BookShuffleButton v-if="randomSortActive" desktop-only compact @shuffle="reshuffle" />
          <BrowseFilterControl :open="filterOpen" :count="filterRuleCount" :anchor="filterAnchor" @update:open="setFilterOpen">
            <FilterPanel v-model="filter" :view="filterView" :match-count="booksInitialized ? total : null" @close="closeFilterPanel">
              <template v-if="filterRuleCount > 0 || hasSavedFilter" #builder-footer>
                <button
                  v-if="filterRuleCount > 0"
                  type="button"
                  class="inline-flex h-8 items-center gap-1.5 rounded-md border border-input px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                  @click="openSaveAsSmartScope"
                >
                  <Telescope :size="13" class="text-muted-foreground" aria-hidden="true" />
                  {{ t('views.library.saveAsSmartScope') }}
                </button>
                <button
                  v-if="filterRuleCount > 0"
                  type="button"
                  class="inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors"
                  :class="isFilterSaved ? 'border-primary/40 bg-primary/8 text-primary' : 'border-input text-foreground hover:bg-muted'"
                  @click="saveFilter"
                >
                  <BookmarkCheck v-if="isFilterSaved" :size="13" aria-hidden="true" />
                  <Bookmark v-else :size="13" class="text-muted-foreground" aria-hidden="true" />
                  {{ isFilterSaved ? t('views.library.saved') : t('views.library.saveFilter') }}
                </button>
                <button
                  v-if="hasSavedFilter"
                  type="button"
                  class="inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:text-destructive"
                  @click="forgetSavedFilter"
                >
                  <X :size="12" aria-hidden="true" />
                  {{ t('views.library.removeSavedFilter') }}
                </button>
              </template>
            </FilterPanel>
          </BrowseFilterControl>
          <span :class="barDivider" aria-hidden="true" />
          <button type="button" :class="outlineButton" :aria-pressed="selectionMode" @click="toggleSelectionMode">
            {{ t('components.viewHeader.select') }}
          </button>
          <button v-if="selectionMode" type="button" :class="outlineButton" @click="handleSelectAllLoaded">
            {{ t('book.table.header.selectAllBooks') }}
          </button>
        </template>
      </BrowseHeader>

      <main ref="mainRef" class="flex-1 min-h-0 overflow-y-auto" :aria-busy="loading">
        <EntityNotFound v-if="libraryNotFound" :entity="t('views.entity.library')" />

        <template v-else>
          <div v-if="error" class="flex items-center gap-2 text-sm text-destructive p-4" role="alert">
            {{ error }}
            <button type="button" class="underline" @click="retry">{{ t('common.retry') }}</button>
          </div>

          <!-- Empty state: no matches with filters -->
          <div
            v-if="booksInitialized && !loading && total === 0 && isNarrowed"
            class="flex flex-col items-center justify-center py-24 gap-3 text-center"
          >
            <p class="text-sm font-medium text-foreground">{{ t('views.library.empty.noFilterMatch') }}</p>
            <p class="text-xs text-muted-foreground">{{ t('views.library.empty.noFilterMatchHint') }}</p>
            <button @click="clearFilters" class="text-xs text-primary hover:underline">{{ t('views.library.empty.clearFilters') }}</button>
          </div>

          <!-- Empty state: no books in library -->
          <div v-else-if="booksInitialized && !loading && total === 0" class="flex flex-col items-center justify-center py-24 gap-4 text-center">
            <div class="h-16 w-16 rounded-full bg-muted flex items-center justify-center">
              <BookOpen :size="28" class="text-muted-foreground" />
            </div>
            <div v-if="libraryId !== null && isScanning(libraryId)" class="flex flex-col gap-1">
              <p class="text-sm font-medium text-foreground">{{ t('views.library.empty.scanning') }}</p>
              <p class="text-xs text-muted-foreground max-w-xs">{{ t('views.library.empty.scanningHint') }}</p>
            </div>
            <div v-else class="flex flex-col gap-1">
              <p class="text-sm font-medium text-foreground">{{ t('views.library.empty.emptyLibrary') }}</p>
              <p class="text-xs text-muted-foreground max-w-xs">{{ t('views.library.empty.emptyLibraryHint') }}</p>
            </div>
          </div>

          <div v-if="books.length > 0" class="flex flex-col divide-y divide-border px-2 sm:px-4">
            <BookListRow
              v-for="book in books"
              :key="book.id"
              :book="book"
              text-only
              :selection-mode="selectionMode"
              :selected="isSelected(book.id)"
              :allow-move-to-library="true"
              @action="handleBookAction(book, $event)"
              @select="handleSelect(book.id, $event)"
              @update:book="handleTableBookUpdate"
            />
          </div>

          <nav class="flex items-center justify-center gap-4 p-4" :aria-label="t('common.pagination.label')">
            <button type="button" :class="cn(outlineButton, 'disabled:opacity-50')" :disabled="!hasPrevious || loading" @click="previous">
              {{ t('common.previous') }}
            </button>
            <span class="text-xs text-muted-foreground" aria-live="polite">{{ loading ? t('common.loading') : formatNumber(page + 1) }}</span>
            <button type="button" :class="cn(outlineButton, 'disabled:opacity-50')" :disabled="!hasNext || loading" @click="next">
              {{ t('common.next') }}
            </button>
          </nav>
        </template>
      </main>
    </section>

    <BookQuickView
      :book-id="quickViewBookId"
      :open="quickViewOpen"
      @update:open="quickViewOpen = $event"
      @action="quickViewBookId !== null && handleBookAction({ id: quickViewBookId } as BookCard, $event)"
    />

    <Transition
      enter-active-class="transition-all duration-200 ease-out"
      leave-active-class="transition-all duration-150 ease-in"
      enter-from-class="opacity-0 -translate-y-2"
      leave-to-class="opacity-0 -translate-y-2"
    >
      <div
        v-if="showQuerySelectionBanner && !querySelection"
        class="fixed bottom-16 left-1/2 z-40 -translate-x-1/2 flex items-center gap-3 rounded-lg border border-primary/30 bg-background px-4 py-2.5 text-sm shadow-lg"
      >
        <span class="text-muted-foreground">
          {{ t('views.library.querySelection.loadedSelected', { selected: formatNumber(selectedCount), total: formatNumber(total) }) }}
        </span>
        <button class="font-medium text-primary underline-offset-2 hover:underline" @click="activateQuerySelection">
          {{ t('views.library.querySelection.selectAllMatching', { total: formatNumber(total) }) }}
        </button>
        <button class="text-muted-foreground hover:text-foreground" @click="dismissQuerySelectionBanner">
          <X :size="14" />
        </button>
      </div>
    </Transition>

    <SelectionActionBar
      allow-sort-title-reset
      allow-generation
      @open-generation="generation.open"
      :read-only-selection="readOnlySelection"
      :metadata-editable="canEditSelectionMetadata"
      :can-delete="canDeleteSelection"
      :visible="selectionMode"
      :count="querySelection ? querySelection.total : selectedCount"
      :in-flight="inFlight"
      :query-scoped="querySelection !== null"
      :sort-title-reset-count="querySelection?.editionTotal"
      @send="sendBookOpen = true"
      @download="handleDownloadFiles"
      @export-metadata="openMetadataExport(querySelection ? 'all-matching' : 'selected')"
      @add-to-collection="addToCollectionOpen = true"
      :merge="mergeSelection"
      :link="linkSelection"
      :linked-selected="selectionHasLinked"
      :other-editions="selectionOtherEditions"
      @move-to-library="openMoveForSelection"
      @merge="openMergeForSelection"
      @link="openLinkForSelection"
      @edit="handleEditSelected"
      @edit-individually="handleEditIndividually"
      @refresh-metadata="handleBulkRefreshMetadata"
      @re-extract-cover="handleBulkReExtractCover"
      @reset-sort-titles="handleBulkResetSortTitles"
      @embed-audio-cover="handleBulkEmbedAudioCover"
      @set-status="handleBulkSetStatus"
      @set-rating="handleBulkSetRating"
      @set-field="handleBulkSetField"
      @lock-metadata="handleBulkSetMetadataLock"
      @delete="handleDeleteSelected"
      @exit="exitSelectionMode"
      @cancel-in-flight="cancelInFlight"
      @hide-in-flight="hideInFlight"
    />

    <BookGenerationDialog v-if="generation.selection.value" :selection="generation.selection.value" @close="generation.close" />

    <MetadataExportDialog
      :open="metadataExportOpen"
      view-type="library"
      :selected-book-ids="[...selectedIds]"
      :selected-count="selectedCount"
      :total-count="total"
      :all-matching-query="metadataExportQuery"
      :sort="sort"
      :default-scope="metadataExportDefaultScope"
      @update:open="metadataExportOpen = $event"
    />

    <AddToCollectionSheet
      :open="addToCollectionOpen"
      :selection-payload="getSelectionPayload()"
      :selected-count="querySelection ? querySelection.total : selectedCount"
      @update:open="addToCollectionOpen = $event"
      @done="exitSelectionMode"
    />

    <MoveToLibrarySheet
      :open="moveToLibraryOpen"
      :selection-payload="movePayload"
      :selected-count="moveCount"
      :current-library-id="libraryId"
      @update:open="setMoveOpen"
      @moved="handleBooksMoved"
    />

    <BulkEditMetadataDialog
      :open="bulkEditOpen"
      :book-count="bulkEditCount"
      :submitting="bulkEditSubmitting"
      @update:open="bulkEditOpen = $event"
      @confirm="handleBulkEditConfirm"
    />

    <SendBookDialog
      :open="sendBookOpen"
      :selection-payload="getSelectionPayload()"
      :selected-count="querySelection ? querySelection.total : selectedCount"
      @update:open="sendBookOpen = $event"
      @sent="exitSelectionMode"
    />

    <SaveAsSmartScopeDialog
      :open="saveAsSmartScopeOpen"
      :filter="filter"
      :sort="sort"
      :cover-aspect-ratio="currentCoverAspectRatio"
      @close="saveAsSmartScopeOpen = false"
    />

    <BookUploadModal v-if="uploadOpen && libraryId !== null" :library-id="libraryId" @close="closeUpload" @uploaded="closeUpload" />

    <DeleteBookDialog
      :open="deleteBookId !== null"
      :deleting="deletingBook"
      :linked="pendingDeleteLinked"
      :editions="deleteEditions"
      @confirm="confirmDelete"
      @cancel="cancelDelete"
    />

    <LinkBooksSheet
      v-if="linkBookIds.length > 0"
      :open="linkOpen"
      :book-ids="linkBookIds"
      :books="linkBooks"
      :seed-books="linkSeedBooks"
      @update:open="setLinkOpen"
      @linked="handleBooksLinked"
    />

    <MergeBooksSheet
      v-if="mergeBookIds.length > 0"
      :open="mergeOpen"
      :book-ids="mergeBookIds"
      @update:open="setMergeOpen"
      @link-instead="switchMergeToLink"
      @merged="handleBooksMerged"
    />
  </div>
</template>
