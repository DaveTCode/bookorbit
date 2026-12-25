<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { formatNumber } from '@/i18n/formatters'
import type { SortSpec } from '@bookorbit/types'
import BookListRow from '@/features/book/components/BookListRow.vue'
import { outlineButton } from '@/components/browse-header/browse-header'
import VirtualBookTable from '@/features/book/components/VirtualBookTable.vue'
import type { BookListPage } from '@/features/book/composables/useBookListPage'

defineProps<{
  page: BookListPage
  /** The sort the table marks as its default; the library default when absent. */
  defaultSort?: SortSpec[]
}>()

const { t } = useI18n()
</script>

<template>
  <div v-if="page.effectiveViewMode !== 'table' && page.books.length > 0" class="flex flex-col divide-y divide-border px-2 sm:px-4">
    <BookListRow
      v-for="book in page.books"
      :key="book.id"
      :book="book"
      :selection-mode="page.selectionMode"
      :selected="page.isSelected(book.id)"
      :allow-move-to-library="true"
      @select="page.handleSelect(book.id, $event)"
      @action="page.handleBookAction(book, $event)"
      @update:book="page.handleTableBookUpdate"
    />
  </div>

  <VirtualBookTable
    v-if="page.effectiveViewMode === 'table'"
    :ref="page.bindTable"
    :books="page.books"
    :in-flight="page.inFlight"
    :sort="page.tableSort"
    :default-sort="defaultSort"
    :loading="page.loading"
    :total="page.total"
    :library-id="page.libraryId"
    :view-type="page.viewType"
    :selection-mode="page.selectionMode"
    :is-selected="page.isSelected"
    :selected-count="page.selectedCount"
    :initialized="page.booksInitialized"
    @update:sort="page.setSortModel"
    @action="page.handleBookAction"
    @select="page.handleSelect"
    @update:book="page.handleTableBookUpdate"
    @quick-filter="page.handleQuickFilter"
    @select-all="page.handleSelectAllLoaded"
    @enter-selection="page.enterSelectionMode"
  />

  <nav
    v-if="page.loading || page.pager.hasPrevious || page.pager.hasNext"
    class="flex shrink-0 items-center justify-center gap-4 p-3"
    :aria-label="t('common.pagination.label')"
  >
    <button
      type="button"
      :class="[outlineButton, 'disabled:opacity-50']"
      :disabled="!page.pager.hasPrevious || page.loading"
      @click="page.pager.previous"
    >
      {{ t('common.previous') }}
    </button>
    <span class="text-xs text-muted-foreground tabular-nums" aria-live="polite">
      {{ page.loading ? t('common.loading') : formatNumber(page.pager.page + 1) }}
    </span>
    <button type="button" :class="[outlineButton, 'disabled:opacity-50']" :disabled="!page.pager.hasNext || page.loading" @click="page.pager.next">
      {{ t('common.next') }}
    </button>
  </nav>
</template>
