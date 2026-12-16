import { ref, type Ref } from 'vue'
import type { TaxonomyDetail, TaxonomyKind } from '@bookorbit/types'
import { fetchTaxonomyDetail, TaxonomyRequestError } from '../api/taxonomy'

export function useTaxonomyDetail(kind: TaxonomyKind, id: Ref<number>) {
  const detail = ref<TaxonomyDetail | null>(null)
  const loaded = ref(false)
  const notFound = ref(false)
  const error = ref<string | null>(null)

  let token = 0

  async function load(): Promise<void> {
    const current = ++token
    notFound.value = false
    error.value = null
    if (!Number.isInteger(id.value) || id.value <= 0) {
      detail.value = null
      notFound.value = true
      loaded.value = true
      return
    }
    try {
      const entry = await fetchTaxonomyDetail(kind, id.value)
      if (current !== token) return
      detail.value = entry
    } catch (err) {
      if (current !== token) return
      detail.value = null
      if (err instanceof TaxonomyRequestError && err.status === 404) notFound.value = true
      else error.value = err instanceof Error ? err.message : 'Failed to load'
    } finally {
      if (current === token) loaded.value = true
    }
  }

  return { detail, loaded, notFound, error, load }
}
