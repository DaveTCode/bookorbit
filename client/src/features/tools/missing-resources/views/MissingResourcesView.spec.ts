import { flushPromises, mount } from '@vue/test-utils'
import { computed, ref } from 'vue'
import type { MissingBookEntry, MissingResourcesSummary } from '@bookorbit/types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const permissions = ref<string[]>(['library_delete_books', 'library_edit_metadata', 'manage_libraries'])
const demoRestricted = ref(false)
const libraries = ref([{ id: 1, accessLevel: 'editor' }])

vi.mock('@/features/library/composables/useLibraries', () => ({ useLibraries: () => ({ libraries }) }))

vi.mock('@/features/auth/composables/usePermissions', () => ({
  usePermissions: () => ({
    hasPermission: (name: string) => permissions.value.includes(name),
    hasExplicitPermission: (name: string) => permissions.value.includes(name),
    isDemoRestrictedAccount: computed(() => demoRestricted.value),
    isSuperuser: computed(() => false),
    userPermissions: computed(() => permissions.value),
  }),
}))

vi.mock('../../api/missing-resources', () => ({
  cleanBrokenCovers: vi.fn<(...args: unknown[]) => unknown>(),
  cleanMissingBooks: vi.fn<(...args: unknown[]) => unknown>(),
  cleanOrphanedCoverDirs: vi.fn<(...args: unknown[]) => unknown>(),
  getBrokenCovers: vi.fn<(...args: unknown[]) => unknown>(),
  getCoverSweep: vi.fn<(...args: unknown[]) => unknown>(),
  getMissingBooks: vi.fn<(...args: unknown[]) => unknown>(),
  getMissingResourcesSummary: vi.fn<(...args: unknown[]) => unknown>(),
  getOrphanedCoverDirs: vi.fn<(...args: unknown[]) => unknown>(),
  startCoverSweep: vi.fn<(...args: unknown[]) => unknown>(),
}))

vi.mock('vue-sonner', () => ({ toast: { success: vi.fn<(...args: unknown[]) => void>(), error: vi.fn<(...args: unknown[]) => void>() } }))

import * as api from '../../api/missing-resources'
import MissingResourcesView from './MissingResourcesView.vue'

const summary: MissingResourcesSummary = { missingBooks: 2, sweep: null }

function missingBook(id: number): MissingBookEntry {
  return {
    id,
    title: `Book ${id}`,
    authors: ['Someone'],
    libraryId: 1,
    libraryName: 'Main',
    folderPath: `/library/book-${id}`,
    formats: ['epub'],
    updatedAt: null,
  }
}

async function mountView() {
  const wrapper = mount(MissingResourcesView, { attachTo: document.body })
  await flushPromises()
  return wrapper
}

describe('MissingResourcesView', () => {
  beforeEach(() => {
    permissions.value = ['library_delete_books', 'library_edit_metadata', 'manage_libraries']
    demoRestricted.value = false
    libraries.value = [{ id: 1, accessLevel: 'editor' }]
    vi.mocked(api.getMissingResourcesSummary).mockResolvedValue(summary)
    vi.mocked(api.getMissingBooks).mockResolvedValue({ items: [missingBook(1), missingBook(2)], total: 2, page: 1, pageSize: 50 })
    vi.mocked(api.getBrokenCovers).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 50 })
    vi.mocked(api.getOrphanedCoverDirs).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 50 })
  })

  afterEach(() => {
    vi.resetAllMocks()
  })

  it('refuses the tool without the book deletion permission', async () => {
    permissions.value = ['library_edit_metadata']
    const wrapper = await mountView()

    expect(wrapper.get('[role="alert"]').text()).toContain('do not have permission')
    expect(api.getMissingResourcesSummary).not.toHaveBeenCalled()
  })

  it('lists missing books without cover categories even with cleanup permission', async () => {
    const wrapper = await mountView()

    expect(wrapper.findAll('[role="tab"]').map((tab) => tab.text())).toEqual([expect.stringContaining('Missing books')])
    expect(wrapper.text()).toContain('2 books with missing files')
    expect(wrapper.text()).toContain('Book 1')
  })

  it('hides the cover categories a user cannot clean', async () => {
    permissions.value = ['library_delete_books']
    const wrapper = await mountView()

    const tabs = wrapper.findAll('[role="tab"]').map((tab) => tab.text())
    expect(tabs).toHaveLength(1)
    expect(tabs[0]).toContain('Missing books')
  })

  it('shows missing books without offering cleanup to a viewer', async () => {
    libraries.value = [{ id: 1, accessLevel: 'viewer' }]
    const wrapper = await mountView()

    await wrapper.get('li input[type="checkbox"]').setValue(true)
    expect(wrapper.text()).toContain('Book 1')
    expect(wrapper.find('button.bg-destructive').exists()).toBe(false)
  })

  it('confirms before cleaning the selected books', async () => {
    vi.mocked(api.cleanMissingBooks).mockResolvedValue({ category: 'missing_books', requested: 1, cleaned: 1, skipped: 0, remaining: 1 })
    const wrapper = await mountView()

    const rowCheckboxes = wrapper.findAll('li input[type="checkbox"]')
    await rowCheckboxes[0]!.setValue(true)
    await wrapper.get('button.bg-destructive').trigger('click')
    await flushPromises()

    expect(document.body.textContent).toContain('Clean missing resources?')
    expect(api.cleanMissingBooks).not.toHaveBeenCalled()

    const confirmButton = [...document.body.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Clean')
    confirmButton?.click()
    await flushPromises()

    expect(api.cleanMissingBooks).toHaveBeenCalledWith({ bookIds: [1] })
    wrapper.unmount()
  })

  it('hides the clean action for a demo-restricted account', async () => {
    demoRestricted.value = true
    const wrapper = await mountView()

    await wrapper.findAll('li input[type="checkbox"]')[0]!.setValue(true)

    expect(wrapper.text()).toContain('Clear selection')
    expect(wrapper.find('button.bg-destructive').exists()).toBe(false)
    wrapper.unmount()
  })

  it('does not offer or request a cover sweep', async () => {
    const wrapper = await mountView()

    const runButton = wrapper.findAll('button').find((button) => button.text().includes('Run check'))
    expect(runButton).toBeUndefined()
    expect(api.startCoverSweep).not.toHaveBeenCalled()
    expect(api.getCoverSweep).not.toHaveBeenCalled()
    wrapper.unmount()
  })
})
