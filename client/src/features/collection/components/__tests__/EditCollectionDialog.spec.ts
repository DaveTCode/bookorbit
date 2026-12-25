import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Collection, CoverAspectRatio } from '@bookorbit/types'
import EditCollectionDialog from '../EditCollectionDialog.vue'

const mockState = vi.hoisted(() => ({
  updateCollection: vi.fn<(...args: unknown[]) => Promise<void>>(),
  deleteCollection: vi.fn<(id: number) => Promise<void>>(),
}))

vi.mock('../../composables/useCollections', () => ({
  useCollections: () => ({ updateCollection: mockState.updateCollection, deleteCollection: mockState.deleteCollection }),
}))

vi.mock('vue-router', () => ({
  useRouter: () => ({ replace: vi.fn<() => void>() }),
}))

function makeCollection(overrides: Partial<Collection> = {}): Collection {
  return {
    id: 4,
    userId: 7,
    name: 'Commute',
    icon: 'Headphones',
    description: null,
    isPublic: false,
    coverAspectRatio: '2/3',
    isOwner: true,
    syncToKobo: false,
    displayOrder: 0,
    bookCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

async function openDialog(coverAspectRatio: CoverAspectRatio) {
  const wrapper = mount(EditCollectionDialog, {
    props: { open: false, collection: makeCollection({ coverAspectRatio }) },
    global: { stubs: { Teleport: true, IconPicker: true } },
  })
  await wrapper.setProps({ open: true })
  return wrapper
}

describe('EditCollectionDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockState.updateCollection.mockResolvedValue(undefined)
  })

  it('preserves legacy shape metadata without offering a grid option', async () => {
    const wrapper = await openDialog('1/1')
    expect(wrapper.find('input[name="collection-grid-shape"]').exists()).toBe(false)

    await wrapper.find('input[type="text"]').setValue('Listening')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(mockState.updateCollection).toHaveBeenCalledWith(4, 'Listening', 'Headphones', false, false, '1/1')
    expect(wrapper.emitted('close')).toHaveLength(1)
  })
})
