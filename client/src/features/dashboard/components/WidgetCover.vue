<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { WidgetBook } from '@bookorbit/types'

defineProps<{
  book: Pick<WidgetBook, 'title'>
  mini?: boolean
}>()

const { t } = useI18n()
</script>

<template>
  <span
    class="block min-w-0 overflow-hidden text-start font-medium whitespace-normal wrap-anywhere text-foreground"
    :class="mini ? 'text-[11px] leading-tight' : 'text-sm'"
    :title="book.title ?? undefined"
    aria-hidden="true"
    >{{ book.title ?? t('dashboard.common.untitled') }}</span
  >
</template>
