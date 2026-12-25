<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, toRefs, watch } from 'vue'
import { storage } from '@/services/storage'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { formatNumber } from '@/i18n/formatters'
import { Bookmark, BookmarkCheck, BookOpen, FileSpreadsheet, Pencil, RefreshCw, Telescope, Upload, X } from '@lucide/vue'
import BookListContent from '@/features/book/components/list-page/BookListContent.vue'
import BookListToolbar from '@/features/book/components/list-page/BookListToolbar.vue'
import BookListDialogs from '@/features/book/components/list-page/BookListDialogs.vue'
import { useBookListPage } from '@/features/book/composables/useBookListPage'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import BrowseHeader from '@/components/browse-header/BrowseHeader.vue'
import BrowseHeaderFacts from '@/components/browse-header/BrowseHeaderFacts.vue'
import BrowsePageMenu from '@/components/browse-header/BrowsePageMenu.vue'
import BrowseScanButton from '@/components/browse-header/BrowseScanButton.vue'
import { outlineButton, type BrowseHeaderFact } from '@/components/browse-header/browse-header'
import { cn } from '@/lib/utils'
import BookUploadModal from '@/features/library/components/BookUploadModal.vue'
import SaveAsSmartScopeDialog from '@/features/smart-scope/components/SaveAsSmartScopeDialog.vue'
import type { BookCard, GroupRule, ScanBooksAddedEvent } from '@bookorbit/types'
import EntityNotFound from '@/components/EntityNotFound.vue'
import { useBookEvents } from '@/features/book/composables/useBookEvents'
import { useLibraryScan } from '@/features/scanner/composables/useLibraryScan'
import { useLibraryHeaderFacts } from '@/features/library/composables/useLibraryHeaderFacts'
import { useLibraryContentRefresh } from '@/features/library/composables/useLibraryContentRefresh'
import { formatBytes } from '@/lib/formatting'
import { formatRelativeTimeFromNow } from '@/i18n/formatters'
import { useLibraries } from '@/features/library/composables/useLibraries'
import { useLibraryPermissions } from '@/features/library/composables/useLibraryPermissions'
import { useLibraryUploadEvents } from '@/features/library/composables/useLibraryUploadEvents'
import { getSocket, useScanProgress } from '@/features/scanner/composables/useScanProgress'
import { usePageTitle } from '@/composables/usePageTitle'
import { usePermissions } from '@/features/auth/composables/usePermissions'
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const { libraries, loaded: librariesLoaded } = useLibraries()
const { hasPermission } = usePermissions()
const { hasLibraryPermission } = useLibraryPermissions()

const libraryId = shallowRef<number | null>(route.params.id ? Number(route.params.id) : null)
const currentLibrary = computed(() => libraries.value.find((l) => l.id === libraryId.value))
const libraryNotFound = computed(() => librariesLoaded.value && libraryId.value !== null && !currentLibrary.value)
const title = computed(() => currentLibrary.value?.name ?? t('views.library.title'))
const libraryIcon = computed(() => currentLibrary.value?.icon ?? 'BookOpen')
const pageTitle = computed(() => {
  if (currentLibrary.value?.name) return t('views.library.pageTitle', { name: currentLibrary.value.name })
  return libraryId.value === null ? t('views.library.title') : t('views.library.pageTitleWithId', { id: libraryId.value })
})
usePageTitle(pageTitle)

const { onLibraryUploadCompleted } = useLibraryUploadEvents()
const FILTER_STORAGE_PREFIX = 'bookorbit:filter:library:'
function getFilterKey(id: number) {
  return `${FILTER_STORAGE_PREFIX}${id}`
}

const savedFilter = ref(libraryId.value === null ? undefined : storage.get<GroupRule | undefined>(getFilterKey(libraryId.value), undefined))
const page = useBookListPage({
  viewType: 'library',
  scopeId: computed(() => libraryId.value ?? 0),
  listEndpoint: (id) => `/api/v1/libraries/${id}/books`,
  collapseScope: (id) => ({ libraryId: id }),
  initialFilter: savedFilter.value,
  backupFilePrefix: 'library',
})
const { books, total, booksInitialized, loading, filter, filterRuleCount, isNarrowed, selectedCount, showQuerySelectionBanner, querySelection } =
  toRefs(page)
const { resetBooks, deselectAll, activateQuerySelection, dismissQuerySelection, clearSearch } = page
const { updateBooks, retry } = page.pager
const hasSavedFilter = computed(() => savedFilter.value !== undefined)
const isFilterSaved = computed(() => filter.value !== undefined && JSON.stringify(filter.value) === JSON.stringify(savedFilter.value))

function saveFilter() {
  if (libraryId.value === null || !filter.value) return
  const snapshot: GroupRule = JSON.parse(JSON.stringify(filter.value))
  savedFilter.value = snapshot
  storage.set(getFilterKey(libraryId.value), snapshot)
}

function forgetSavedFilter() {
  if (libraryId.value === null) return
  savedFilter.value = undefined
  storage.remove(getFilterKey(libraryId.value))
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

const canManageLibraries = computed(() => hasPermission('manage_libraries'))
const canUpload = computed(
  () => !!currentLibrary.value && !currentLibrary.value.readOnly && hasLibraryPermission('library_upload', libraryId.value, 'editor'),
)
const hasPageMenu = computed(() => page.canExport || ((canManageLibraries.value || canUpload.value) && currentLibrary.value !== undefined))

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
  const facts: BrowseHeaderFact[] = page.countFacts(currentLibrary.value)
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

function handleClearAll() {
  page.clearAll()
  forgetSavedFilter()
}

function openSaveAsSmartScope() {
  page.closeFilterPanel()
  saveAsSmartScopeOpen.value = true
}

function closeSaveAsSmartScope() {
  saveAsSmartScopeOpen.value = false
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

const stopUploadCompletedListener = onLibraryUploadCompleted((event) => {
  if (event.uploadedCount === 0) return
  if (libraryId.value === event.libraryId) {
    resetBooks()
  }
})

onUnmounted(() => stopUploadCompletedListener())

watch(libraryId, (id) => {
  clearSearch()
  savedFilter.value = id === null ? undefined : storage.get<GroupRule | undefined>(getFilterKey(id), undefined)
  page.setFilter(savedFilter.value)
})

const saveAsSmartScopeOpen = ref(false)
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
        :scroll-container="page.mainEl"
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
            <DropdownMenuItem v-if="page.canExport" @click="page.openMetadataExport">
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
          <BookListToolbar
            :page="page"
            :filter-saved="isFilterSaved"
            @save-as-smart-scope="openSaveAsSmartScope"
            @save-filter="saveFilter"
            @clear-saved-filter="forgetSavedFilter"
          >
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
          </BookListToolbar>
        </template>
      </BrowseHeader>

      <main
        :ref="page.bindMain"
        :class="page.effectiveViewMode === 'table' ? 'flex-1 min-h-0 flex flex-col overflow-hidden' : 'flex-1 min-h-0 overflow-y-auto'"
        :aria-busy="loading"
      >
        <EntityNotFound v-if="libraryNotFound" :entity="t('views.entity.library')" />

        <template v-else>
          <div v-if="page.booksError" class="flex items-center gap-2 text-sm text-destructive p-4" role="alert">
            {{ page.booksError }}
            <button type="button" class="underline" @click="retry">{{ t('common.retry') }}</button>
          </div>

          <!-- Empty state: no matches with filters -->
          <div
            v-if="booksInitialized && !loading && total === 0 && isNarrowed"
            class="flex flex-col items-center justify-center py-24 gap-3 text-center"
          >
            <p class="text-sm font-medium text-foreground">{{ t('views.library.empty.noFilterMatch') }}</p>
            <p class="text-xs text-muted-foreground">{{ t('views.library.empty.noFilterMatchHint') }}</p>
            <button @click="handleClearAll" class="text-xs text-primary hover:underline">{{ t('views.library.empty.clearFilters') }}</button>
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

          <BookListContent :page="page" />
        </template>
      </main>
    </section>

    <BookListDialogs :page="page" />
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
        <button class="text-muted-foreground hover:text-foreground" @click="dismissQuerySelection">
          <X :size="14" />
        </button>
      </div>
    </Transition>

    <SaveAsSmartScopeDialog :open="saveAsSmartScopeOpen" :filter="filter" :sort="page.tableSort" @close="closeSaveAsSmartScope" />

    <BookUploadModal v-if="uploadOpen && libraryId !== null" :library-id="libraryId" @close="closeUpload" @uploaded="closeUpload" />
  </div>
</template>
