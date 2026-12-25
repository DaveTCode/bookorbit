<script setup lang="ts">
import type { BookCard, BookFileRef } from '@bookorbit/types'
import { getPrimaryBookFile, isContentBookFile, READER_OPENABLE_FORMATS } from '@bookorbit/types'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter, type RouteLocationRaw } from 'vue-router'
import { toast } from 'vue-sonner'
import {
  BookOpen,
  BookText,
  Check,
  ChevronRight,
  ExternalLink,
  FolderCog,
  FolderPlus,
  LibraryBig,
  Newspaper,
  Loader2,
  FolderInput,
  MoreHorizontal,
  PanelRight,
  Pencil,
  RefreshCw,
  Send,
  Trash2,
  TriangleAlert,
} from '@lucide/vue'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useRefreshMetadata } from '../composables/useRefreshMetadata'
import { usePermissions } from '@/features/auth/composables/usePermissions'
import { useLibraryPermissions } from '@/features/library/composables/useLibraryPermissions'
import SendBookDialog from '@/features/email/components/SendBookDialog.vue'
import PersonalRatingStars from './PersonalRatingStars.vue'
import CommunityRatingBadge from './CommunityRatingBadge.vue'
import { savePersonalRating } from '@/features/book/lib/personal-rating'
import { displayPublishedDate } from '../lib/published-date'
import { descriptionPlainText } from '@/features/book/lib/metadata-diff-fields'
import { peekableFiles } from '@/features/book/lib/peek-files'
import BookPeekMenuItem from './BookPeekMenuItem.vue'
import UpNextMenuItem from '@/features/audio-player/components/UpNextMenuItem.vue'
import BookCreateMenuItems from './BookCreateMenuItems.vue'
import ActivateLink from '@/components/ActivateLink.vue'
import { useOpenInNewTab } from '@/composables/useOpenInNewTab'
import { issueCountText, issueOrNumberText } from '@/features/series/lib/magazine-summary'
import { bookSeriesKind, seriesLocation as seriesPageLocation } from '@/features/series/lib/series-location'
import { seriesNameWithPosition } from '@/features/series/lib/series-unit-label'

const { t } = useI18n()
const router = useRouter()
const { openInNewTab, openInNewTabIfRequested } = useOpenInNewTab()

const props = defineProps<{
  book: BookCard
  selectionMode?: boolean
  selected?: boolean
  /** Opt-in: only views that host the destination sheet should offer this. */
  allowMoveToLibrary?: boolean
}>()

type BookActionType = 'quick-view' | 'add-to-collection' | 'move-to-library' | 'delete'
const emit = defineEmits<{
  action: [type: BookActionType]
  select: [event: MouseEvent]
  'update:book': [book: BookCard]
}>()

const { hasPermission } = usePermissions()
const { hasLibraryPermission, isReadOnlyLibrary } = useLibraryPermissions()
const canEditMetadata = computed(() => hasLibraryPermission('library_edit_metadata', props.book?.libraryId, 'editor'))
const canDeleteBook = computed(() => hasLibraryPermission('library_delete_books', props.book?.libraryId, 'editor'))

function handleDeleteBook() {
  emit('action', 'delete')
}

const showSendDialog = ref(false)

const collapsedSeries = computed(() => props.book.collapsedSeries ?? null)
const isCollapsedSeries = computed(() => collapsedSeries.value !== null)
const seriesKind = computed(() => bookSeriesKind(props.book))
/** The book is an issue of the series the row names, or the row is that magazine. */
const inMagazine = computed(() => seriesKind.value === 'periodical')
const canOpenSeries = computed(() => isCollapsedSeries.value && props.book.seriesId != null)
const collapsedSeriesName = computed(() => props.book.seriesName?.trim() || props.book.title?.trim() || t('book.collapsedSeries.label'))
const collapsedBookCount = computed(() => collapsedSeries.value?.bookCount ?? 0)
const collapsedReadCount = computed(() => collapsedSeries.value?.readCount ?? 0)
const collapsedKindLabel = computed(() => (inMagazine.value ? t('magazines.card.label') : t('book.collapsedSeries.label')))
const collapsedCountLabel = computed(() =>
  inMagazine.value
    ? issueCountText(t, collapsedBookCount.value, collapsedSeries.value?.firstYear, collapsedSeries.value?.lastYear)
    : t('book.collapsedSeries.bookCount', { count: collapsedBookCount.value }),
)
const collapsedProgressPercent = computed(() => {
  if (collapsedBookCount.value <= 0) return 0
  return Math.min(100, Math.max(0, (collapsedReadCount.value / collapsedBookCount.value) * 100))
})
const authorLine = computed(() => props.book.authors.join(', ') || null)
const authorQuery = computed(() => props.book.authors[0] ?? null)
const issueName = computed(() => (inMagazine.value && props.book.seriesName ? issueOrNumberText(t, props.book.issue) : null))
const seriesLine = computed(() => {
  if (!props.book.seriesName) return null
  if (inMagazine.value) return props.book.seriesName
  return seriesNameWithPosition(t, props.book.seriesName, props.book.seriesIndex, props.book.seriesUnit, props.book.seriesVolumeIndex)
})

const isMissing = computed(() => props.book.status === 'missing')
const readableFiles = computed(() =>
  props.book.files.filter((file) => isContentBookFile(file) && file.format && READER_OPENABLE_FORMATS.has(file.format.toLowerCase())),
)
const peekFiles = computed(() => peekableFiles(readableFiles.value))
const offersMove = computed(() => props.allowMoveToLibrary === true && canEditMetadata.value)
const metaLine = computed(() =>
  inMagazine.value && props.book.issue?.date ? null : displayPublishedDate(props.book.publishedDate, props.book.publishedYear),
)
const description = computed(() => descriptionPlainText(props.book.description))

const localRating = ref<number | null>(props.book.ratingExact ?? props.book.rating)
const isRatingLocked = computed(() => props.book.lockedFields.includes('rating'))
const isSavingRating = ref(false)

watch(
  () => props.book.ratingExact ?? props.book.rating,
  (rating) => {
    localRating.value = rating ?? null
  },
)

async function setRating(rating: number | null) {
  if (isRatingLocked.value || isSavingRating.value) return
  const bookId = props.book.id
  isSavingRating.value = true
  try {
    const updated = await savePersonalRating(bookId, rating)
    if (props.book.id !== bookId) return
    localRating.value = updated.ratingExact ?? updated.rating
    emit('update:book', { ...props.book, rating: updated.rating, ratingExact: updated.ratingExact })
  } catch {
    toast.error(t('book.bulkActions.ratingFailed'))
  } finally {
    isSavingRating.value = false
  }
}

const { refreshing, refreshWithFeedback } = useRefreshMetadata()
function readBook() {
  const file = getPrimaryBookFile(readableFiles.value) ?? readableFiles.value[0]
  if (file && !isMissing.value) openFile(file)
}

function openFile(file: BookFileRef) {
  router.push({
    name: 'reader',
    params: { bookId: props.book.id, fileId: file.id },
    query: { format: file.format ?? 'epub' },
  })
}

function openQuickView() {
  emit('action', 'quick-view')
}

function openEditMetadata() {
  void router.push({ name: 'book-detail', params: { bookId: props.book.id }, query: { tab: 'edit' } })
}

function handleRefreshMetadata() {
  void refreshWithFeedback(props.book.id)
}

function handleAddToCollection() {
  emit('action', 'add-to-collection')
}

function handleMoveToLibrary() {
  emit('action', 'move-to-library')
}

function openSendDialog() {
  showSendDialog.value = true
}

function openAuthorBrowse() {
  if (!authorQuery.value) return
  void router.push({ name: 'authors', query: { q: authorQuery.value } })
}

const detailsLocation = computed<RouteLocationRaw>(() => ({ name: 'book-detail', params: { bookId: props.book.id } }))
const seriesLocation = computed<RouteLocationRaw | null>(() =>
  props.book.seriesId == null ? null : seriesPageLocation(props.book.seriesId, seriesKind.value),
)
const rowLocation = computed<RouteLocationRaw | null>(() => {
  if (props.selectionMode) return null
  return isCollapsedSeries.value ? seriesLocation.value : detailsLocation.value
})

function openBookDetails() {
  void router.push(detailsLocation.value)
}

function openBookDetailsInNewTab() {
  openInNewTab(detailsLocation.value)
}

function openSeriesDetails() {
  if (seriesLocation.value == null) return
  void router.push(seriesLocation.value)
}

function handleRowClick(event: MouseEvent) {
  if (props.selectionMode) {
    if (isCollapsedSeries.value) return
    emit('select', event)
    return
  }
  if (openInNewTabIfRequested(event, rowLocation.value)) return

  if (isCollapsedSeries.value) {
    openSeriesDetails()
    return
  }

  openBookDetails()
}

function handleRowAuxClick(event: MouseEvent) {
  const target = event.target
  if (target instanceof Element && target.closest('button, a')) return
  openInNewTabIfRequested(event, rowLocation.value)
}
</script>

<template>
  <div
    v-if="isCollapsedSeries"
    data-testid="collapsed-series-list-row"
    class="flex items-center gap-3 py-3 px-2 rounded-md transition-colors"
    :class="[
      selectionMode ? 'cursor-default select-none' : canOpenSeries ? 'cursor-pointer hover:bg-muted/50' : 'cursor-default',
      selected ? 'bg-primary/8 ring-1 ring-primary/30' : '',
    ]"
    @click="handleRowClick"
    @auxclick="handleRowAuxClick"
  >
    <div class="flex min-w-0 flex-1 flex-col gap-1">
      <div class="flex min-w-0 items-center gap-2">
        <ActivateLink
          v-if="rowLocation"
          :to="rowLocation"
          class="truncate text-sm font-semibold leading-snug text-foreground hover:underline"
          @activate="handleRowClick"
        >
          {{ collapsedSeriesName }}
        </ActivateLink>
        <span v-else class="truncate text-sm font-semibold leading-snug text-foreground">{{ collapsedSeriesName }}</span>
        <span class="hidden shrink-0 rounded-sm bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary sm:inline-flex">
          {{ collapsedKindLabel }}
        </span>
      </div>
      <button v-if="authorLine" class="w-fit max-w-full truncate text-xs text-muted-foreground hover:underline" @click.stop="openAuthorBrowse">
        {{ authorLine }}
      </button>
      <div class="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
        <component :is="inMagazine ? Newspaper : LibraryBig" class="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span class="truncate">{{ collapsedCountLabel }}</span>
        <span v-if="collapsedReadCount > 0" class="shrink-0" :class="inMagazine ? '-ms-0.5' : undefined">
          &middot; {{ t('book.collapsedSeries.readCount', { count: collapsedReadCount }, collapsedReadCount) }}
        </span>
      </div>
      <div
        v-if="collapsedReadCount > 0 && collapsedBookCount > 0"
        data-testid="collapsed-series-progress"
        class="mt-1 h-1 w-32 max-w-full overflow-hidden rounded-full bg-muted"
      >
        <div class="h-full rounded-full bg-primary/60 transition-all" :style="{ width: `${collapsedProgressPercent}%` }" />
      </div>
    </div>

    <div v-if="!selectionMode" class="flex shrink-0 items-center gap-2">
      <ChevronRight class="size-4 text-muted-foreground transition-colors" />
    </div>
  </div>
  <div
    v-else
    class="flex items-center gap-2 py-3 px-2 transition-colors cursor-pointer sm:gap-4"
    :class="[
      selectionMode ? 'cursor-pointer select-none' : 'max-sm:flex-col',
      selected ? 'bg-primary/8 ring-1 ring-primary/30' : '',
      isMissing ? 'grayscale opacity-60' : 'hover:bg-muted/50',
    ]"
    @click="handleRowClick"
    @auxclick="handleRowAuxClick"
  >
    <!-- Selection checkbox -->
    <div
      v-if="selectionMode"
      data-testid="book-selection-checkbox"
      class="h-5 w-5 rounded-xs shrink-0 flex items-center justify-center transition-colors"
      :class="selected ? 'bg-primary' : 'border border-border bg-background'"
    >
      <Check v-if="selected" class="text-primary-foreground" :size="12" />
    </div>

    <!-- Main info -->
    <div class="flex w-full flex-col min-w-0 flex-1 gap-0.5">
      <ActivateLink
        v-if="rowLocation"
        :to="rowLocation"
        class="w-fit max-w-full text-base font-semibold text-foreground line-clamp-2 leading-snug hover:underline [overflow-wrap:anywhere]"
        :class="isMissing ? 'opacity-60' : ''"
        @activate="handleRowClick"
      >
        {{ book.title ?? '-' }}
      </ActivateLink>
      <span v-else class="text-sm font-medium text-foreground truncate leading-snug" :class="isMissing ? 'opacity-60' : ''">{{
        book.title ?? '-'
      }}</span>
      <div v-if="authorLine || metaLine" class="flex items-center gap-2 text-xs text-muted-foreground">
        <button v-if="authorLine" class="min-w-0 truncate hover:underline" @click.stop="openAuthorBrowse">{{ authorLine }}</button>
        <span v-if="metaLine" class="shrink-0" :class="authorLine && 'border-s border-border ps-2'">{{ metaLine }}</span>
      </div>
      <!-- A narrow row shortens the magazine's name, never the date that tells its issues apart. -->
      <span v-if="issueName" class="flex min-w-0 text-xs text-muted-foreground italic" data-testid="issue-line">
        <span class="truncate">{{ book.seriesName }}</span>
        <span class="max-w-3/4 shrink-0 overflow-hidden text-ellipsis whitespace-pre">{{ ` · ${issueName}` }}</span>
      </span>
      <ActivateLink
        v-else-if="seriesLine && seriesLocation && !selectionMode"
        :to="seriesLocation"
        class="w-fit max-w-full text-xs text-muted-foreground truncate italic hover:underline"
        @activate="openSeriesDetails"
        >{{ seriesLine }}</ActivateLink
      >
      <span v-else-if="seriesLine" class="text-xs text-muted-foreground truncate italic">{{ seriesLine }}</span>
      <p v-if="description" class="mt-1 line-clamp-3 max-w-[86ch] text-sm leading-5 text-foreground/85 [overflow-wrap:anywhere] sm:line-clamp-2">
        {{ description }}
      </p>
      <div v-if="book.genres.length || book.tags.length" class="mt-1.5 flex flex-wrap items-center gap-1.5">
        <span
          v-for="genre in book.genres"
          :key="genre"
          class="max-w-full truncate rounded-md bg-primary/10 px-2 text-xs font-medium leading-5 text-primary"
          >{{ genre }}</span
        >
        <span
          v-for="tag in book.tags"
          :key="'tag:' + tag"
          class="max-w-full truncate rounded-md bg-muted px-2 text-xs leading-5 text-muted-foreground"
          >{{ tag }}</span
        >
      </div>
      <!-- Reading progress -->
      <div v-if="book.readingProgress != null && book.readingProgress > 0" class="mt-1">
        <div class="h-1 w-24 rounded-full bg-muted overflow-hidden">
          <div class="h-full rounded-full bg-primary/60 transition-all" :style="{ width: `${book.readingProgress}%` }" />
        </div>
      </div>
    </div>

    <!-- Right badges + actions -->
    <div v-if="!selectionMode" class="flex items-center gap-2 shrink-0 justify-end max-sm:w-full" @click.stop @auxclick.stop>
      <!-- Star rating -->
      <CommunityRatingBadge :rating="book.communityRating" class="text-xs text-muted-foreground max-sm:me-auto" />
      <div class="hidden sm:flex items-center">
        <PersonalRatingStars :rating="localRating" :interactive="!isRatingLocked" :disabled="isSavingRating" :size="12" @rate="setRating" />
      </div>

      <div class="flex items-center gap-1">
        <span
          v-if="isMissing"
          class="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded-xs bg-amber-500/15 text-amber-600 dark:text-amber-400"
        >
          <TriangleAlert class="size-3 shrink-0" />
          <span class="hidden sm:inline">{{ t('book.card.missing') }}</span>
        </span>
        <button
          v-if="!isMissing && readableFiles.length"
          type="button"
          class="inline-flex h-8 items-center gap-1.5 rounded-md border border-input px-2 text-xs font-medium text-foreground hover:bg-background"
          :aria-label="t('book.actions.read')"
          @click="readBook"
        >
          <BookOpen :size="15" aria-hidden="true" />
          <span>{{ t('book.actions.read') }}</span>
        </button>
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger as-child>
          <button
            :aria-label="t('book.detail.details.moreActions')"
            class="p-1 rounded-xs hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
          >
            <MoreHorizontal class="size-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem :disabled="isMissing || !readableFiles.length" data-testid="book-menu-read" @click="readBook">
            <BookOpen class="size-4 mr-2" />
            {{ t('book.actions.read') }}
          </DropdownMenuItem>
          <BookPeekMenuItem v-if="!isMissing" :book-id="book.id" :files="peekFiles" />
          <UpNextMenuItem v-if="!isMissing" :book-id="book.id" :files="readableFiles" />
          <DropdownMenuItem @click="openQuickView">
            <PanelRight class="size-4 mr-2" />
            {{ t('book.actions.quickView') }}
          </DropdownMenuItem>
          <DropdownMenuItem @click="openBookDetails">
            <BookText class="size-4 mr-2" />
            {{ t('book.actions.bookDetails') }}
          </DropdownMenuItem>
          <DropdownMenuItem @click="openBookDetailsInNewTab">
            <ExternalLink class="size-4 mr-2" />
            {{ t('common.openInNewTab') }}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuSub v-if="offersMove">
            <DropdownMenuSubTrigger data-testid="book-menu-organize">
              <FolderCog class="size-4 mr-2" />
              {{ t('book.actions.organize') }}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem @click="handleAddToCollection">
                <FolderPlus class="size-4 mr-2" />
                {{ t('book.actions.addToCollection') }}
              </DropdownMenuItem>
              <DropdownMenuItem
                :disabled="isReadOnlyLibrary(book?.libraryId)"
                :title="isReadOnlyLibrary(book?.libraryId) ? t('library.readOnly.reason') : undefined"
                @click="handleMoveToLibrary"
              >
                <FolderInput class="size-4 mr-2" />
                {{ t('book.move.action') }}
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuItem v-else @click="handleAddToCollection">
            <FolderPlus class="size-4 mr-2" />
            {{ t('book.actions.addToCollection') }}
          </DropdownMenuItem>
          <DropdownMenuSub v-if="canEditMetadata">
            <DropdownMenuSubTrigger data-testid="book-menu-metadata">
              <Pencil class="size-4 mr-2" />
              {{ t('book.actions.metadata') }}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem @click="openEditMetadata">
                <Pencil class="size-4 mr-2" />
                {{ t('book.actions.editMetadata') }}
              </DropdownMenuItem>
              <DropdownMenuItem :disabled="refreshing" @click="handleRefreshMetadata">
                <Loader2 v-if="refreshing" class="size-4 mr-2 animate-spin" />
                <RefreshCw v-else class="size-4 mr-2" />
                {{ t('book.actions.refreshMetadata') }}
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <BookCreateMenuItems :book="book" />
          <DropdownMenuItem v-if="hasPermission('email_send')" @click="openSendDialog">
            <Send class="size-4 mr-2" />
            {{ t('book.actions.sendViaEmail') }}
          </DropdownMenuItem>
          <DropdownMenuSeparator v-if="canDeleteBook" />
          <DropdownMenuItem v-if="canDeleteBook" class="text-destructive focus:text-destructive" @click="handleDeleteBook">
            <Trash2 class="size-4 mr-2" />
            {{ t('common.delete') }}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  </div>

  <SendBookDialog
    v-if="showSendDialog"
    :open="showSendDialog"
    :selection-payload="{ bookIds: [book.id] }"
    :selected-count="1"
    :book-files="book.files"
    :book-title="book.title ?? undefined"
    :book-authors="authorLine ?? undefined"
    @update:open="showSendDialog = $event"
  />
</template>
