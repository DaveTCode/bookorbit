import { computed } from 'vue'
import { breakpointsTailwind, useBreakpoints } from '@vueuse/core'
import { useDisplaySettings, type BookViewMode } from '@/composables/useDisplaySettings'

export function useEffectiveViewMode() {
  const { viewMode } = useDisplaySettings()
  const { md } = useBreakpoints(breakpointsTailwind)

  const effectiveViewMode = computed<BookViewMode>(() => {
    return md.value && viewMode.value === 'table' ? 'table' : 'list'
  })

  return { viewMode, effectiveViewMode }
}
