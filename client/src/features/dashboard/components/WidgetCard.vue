<script setup lang="ts">
import { computed, useId } from 'vue'
import { useI18n } from 'vue-i18n'
import { RefreshCw } from '@lucide/vue'

import { WIDGET_ICONS } from '../lib/widget-icons'
import type { DashboardCardType } from '../lib/board-order'

const props = withDefaults(
  defineProps<{
    type: DashboardCardType
    title: string
    /** Stands in for the title where a narrow card has no room for it beside what the header says. */
    shortTitle?: string
    loading?: boolean
    error?: boolean
    /** Shown in place of the body when there is nothing to draw. */
    empty?: string | null
    skeleton?: 'book' | 'rows' | 'covers'
  }>(),
  { shortTitle: undefined, loading: false, error: false, empty: null, skeleton: 'book' },
)
const emit = defineEmits<{ retry: [] }>()

defineSlots<{ default?: () => unknown; side?: () => unknown }>()

const { t } = useI18n()
const titleId = useId()
const icon = computed(() => WIDGET_ICONS[props.type])

const state = computed(() => {
  if (props.loading) return 'loading'
  if (props.error) return 'error'
  return props.empty ? 'empty' : 'ready'
})

function handleRetry() {
  emit('retry')
}
</script>

<template>
  <section
    :aria-labelledby="titleId"
    :aria-busy="state === 'loading'"
    class="group/card @container relative isolate flex h-55 min-w-0 flex-col overflow-hidden rounded-2xl border border-primary/40 bg-card/30 px-4 pt-3.5 pb-4 shadow-sm backdrop-blur-[1px]"
  >
    <header class="mb-3.5 flex h-5 shrink-0 items-center gap-2">
      <component :is="icon" :size="16" class="shrink-0 text-primary" aria-hidden="true" />
      <h2 :id="titleId" class="text-[15px] font-semibold whitespace-nowrap text-foreground">
        <template v-if="shortTitle">
          <span class="@[380px]:hidden">{{ shortTitle }}</span>
          <span class="hidden @[380px]:inline">{{ title }}</span>
        </template>
        <template v-else>{{ title }}</template>
      </h2>
      <div
        v-if="state === 'ready'"
        data-card-side
        class="ms-auto min-w-0 truncate text-[12.5px] has-[button]:overflow-visible tabular-nums text-muted-foreground"
      >
        <slot name="side" />
      </div>
    </header>

    <template v-if="state === 'loading'">
      <span role="status" class="sr-only">{{ t('common.loading') }}</span>
      <div v-if="skeleton === 'book'" class="flex flex-1 gap-5" aria-hidden="true">
        <div class="h-39 w-26 shrink-0 animate-pulse rounded-md bg-muted" />
        <div class="flex flex-1 flex-col gap-3 pt-1">
          <div class="h-5 w-3/4 animate-pulse rounded-sm bg-muted" />
          <div class="h-3.5 w-1/2 animate-pulse rounded-sm bg-muted" />
          <div class="mt-auto h-2 w-full animate-pulse rounded-full bg-muted" />
          <div class="h-8.5 w-24 animate-pulse rounded-[9px] bg-muted" />
        </div>
      </div>
      <div v-else-if="skeleton === 'rows'" class="grid flex-1 content-between" aria-hidden="true">
        <div v-for="row in 3" :key="row" class="flex h-11.5 items-center gap-3">
          <div class="h-11.5 w-7.75 shrink-0 animate-pulse rounded-[3px] bg-muted" />
          <div class="flex-1 space-y-2">
            <div class="h-3 w-2/3 animate-pulse rounded-sm bg-muted" />
            <div class="h-1.5 w-full animate-pulse rounded-full bg-muted" />
          </div>
        </div>
      </div>
      <div v-else class="flex flex-1 gap-2.5" aria-hidden="true">
        <div v-for="cover in 3" :key="cover" class="h-39 flex-1 animate-pulse rounded-md bg-muted" />
      </div>
    </template>

    <div v-else-if="state === 'error'" role="alert" class="flex flex-1 flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
      <span>{{ t('dashboard.common.failedToLoad') }}</span>
      <button
        type="button"
        class="inline-flex items-center gap-1.5 rounded-sm text-[13px] font-medium text-foreground hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        @click="handleRetry"
      >
        <RefreshCw :size="13" aria-hidden="true" />
        {{ t('dashboard.common.retry') }}
      </button>
    </div>

    <div v-else-if="state === 'empty'" class="flex flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
      <span class="grid size-11 place-items-center rounded-full bg-muted" aria-hidden="true">
        <component :is="icon" :size="18" class="text-muted-foreground" />
      </span>
      <p class="max-w-64 text-[13px] leading-snug text-balance text-muted-foreground">{{ empty }}</p>
    </div>

    <slot v-else />
  </section>
</template>
