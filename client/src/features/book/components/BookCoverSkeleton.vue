<script setup lang="ts">
import { BOOK_COVERS_ENABLED, type CoverAspectRatio } from '@bookorbit/types'
import BookCoverSurface from './BookCoverSurface.vue'

defineProps<{
  coverAspectRatio: CoverAspectRatio | string
}>()
</script>

<!-- Drawn exactly like a card whose cover is still loading, so the swap to the real card changes nothing but the art. -->
<template>
  <div class="flex flex-col" data-testid="book-cover-skeleton" aria-hidden="true">
    <BookCoverSurface
      v-if="BOOK_COVERS_ENABLED"
      class="book-cover-surface--spine-fitted relative w-full overflow-hidden rounded-sm"
      :style="{ aspectRatio: coverAspectRatio }"
    >
      <span class="absolute inset-0 z-0 animate-pulse bg-foreground/5 [animation-delay:700ms] motion-reduce:animate-none" />
    </BookCoverSurface>
    <div v-else class="space-y-2 rounded-lg border border-border p-3">
      <div class="h-4 w-3/4 animate-pulse rounded bg-muted" />
      <div class="h-3 w-1/2 animate-pulse rounded bg-muted" />
    </div>
    <div class="h-(--book-grid-label-height)" />
  </div>
</template>
