<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Users } from '@lucide/vue'
import { formatNumber } from '@/i18n/formatters'

const props = defineProps<{ rating?: number | null }>()
const { t } = useI18n()
const label = computed(() => t('book.card.communityScore', { score: props.rating == null ? '' : formatNumber(props.rating) }))
</script>

<template>
  <span v-if="rating != null" class="inline-flex items-center gap-1 tabular-nums" :title="label">
    <Users class="size-3 shrink-0" aria-hidden="true" />
    <span class="sr-only">{{ t('book.filter.fields.communityRating') }}:</span>
    {{ formatNumber(rating) }}
  </span>
</template>
