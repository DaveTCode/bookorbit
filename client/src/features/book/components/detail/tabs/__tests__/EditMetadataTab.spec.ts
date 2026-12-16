import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, ref } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthUser, BookDetail, CoverMedium } from '@bookorbit/types'
import { api } from '@/lib/api'
import EditMetadataTab from '../EditMetadataTab.vue'

vi.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (key: string) => key, locale: ref('en') }),
}))

vi.mock('vue-sonner', () => ({
  toast: { success: vi.fn<() => void>(), info: vi.fn<() => void>(), warning: vi.fn<() => void>(), error: vi.fn<() => void>() },
}))

vi.mock('@/lib/api', () => ({
  api: vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(),
  setOnAuthFailure: vi.fn<(callback: () => void) => void>(),
}))

vi.mock('@/features/auth/composables/usePermissions', () => ({
  usePermissions: () => ({ hasPermission: () => true }),
}))

const reminderUser = ref<AuthUser>({ id: 7, settings: {} } as AuthUser)
vi.mock('@/features/auth/composables/useAuth', () => ({ useAuth: () => ({ user: reminderUser }) }))

const panel = {
  hasPending: ref(false),
  pendingMedia: ref<(CoverMedium | null)[]>([]),
  busy: ref(false),
  confirm: vi.fn<(media?: (CoverMedium | null)[]) => Promise<boolean>>(),
  setUrl: vi.fn<(url: string) => void>(),
  reset: vi.fn<() => void>(),
}

const CoverEditorPanelStub = defineComponent({
  name: 'CoverEditorPanel',
  props: ['book', 'lockedFields', 'disabled'],
  emits: ['coverChanged', 'toggleLock'],
  setup(_props, { expose }) {
    expose(panel)
    return {}
  },
  template: '<div data-test="cover-panel" />',
})

const MetadataSearchDrawerStub = defineComponent({
  name: 'MetadataSearchDrawer',
  props: ['book', 'lockedFields'],
  emits: ['close', 'apply'],
  template: '<div data-test="search-drawer" />',
})

function makeBook(overrides: Partial<BookDetail> = {}): BookDetail {
  return {
    id: 7,
    libraryId: 1,
    libraryName: 'Library',
    addedAt: '2024-01-01T00:00:00.000Z',
    updatedAt: null,
    status: 'present',
    title: 'Dune',
    subtitle: null,
    description: null,
    isbn10: null,
    isbn13: null,
    publisher: null,
    publishedDate: null,
    publishedYear: null,
    language: null,
    pageCount: null,
    seriesName: null,
    seriesIndex: null,
    seriesMemberships: [],
    rating: null,
    personalNote: null,
    personalNoteUpdatedAt: null,
    communityRatings: [],
    coverSource: 'extracted',
    coverMedia: ['ebook', 'audio'],
    covers: { ebook: null, audio: null },
    coverVersion: 'v',
    hardcoverEditionId: null,
    providerIds: {},
    authors: [],
    narrators: [],
    genres: [],
    tags: [],
    files: [],
    folderPath: '/books/Dune',
    lastWrittenAt: null,
    metadataScore: null,
    readStatus: null,
    audioMetadata: null,
    formatPriority: [],
    comicMetadata: null,
    customMetadata: [],
    lockedFields: [],
    collections: [],
    ...overrides,
  } as unknown as BookDetail
}

const IsbnCandidatesPopoverStub = defineComponent({
  name: 'IsbnCandidatesPopover',
  props: { bookId: Number, isbn13: String, isbn10: String, disabled: Boolean },
  emits: ['select'],
  template: '<div />',
})

function json(body: unknown, ok = true): Response {
  return { ok, status: ok ? 200 : 500, json: async () => body } as Response
}

function patchCalls() {
  return vi.mocked(api).mock.calls.filter(([, init]) => init?.method === 'PATCH')
}

function mountTab(book: BookDetail) {
  return mount(EditMetadataTab, {
    props: { book },
    global: {
      stubs: {
        CoverEditorPanel: CoverEditorPanelStub,
        MetadataSearchDrawer: MetadataSearchDrawerStub,
        MetadataSourceCard: true,
        MetadataFieldLabel: { props: ['field'], template: '<div :data-field="field"><slot name="action" /><slot /></div>' },
        IsbnCandidatesPopover: IsbnCandidatesPopoverStub,
        RichDescriptionEditor: true,
        SeriesMembershipEditor: true,
        ChipInput: true,
        InputWithSuggestions: true,
        WriteAndRenameResultPanel: true,
        Tooltip: { template: '<div><slot /></div>' },
        TooltipTrigger: { template: '<div><slot /></div>' },
        TooltipContent: { template: '<div><slot /></div>' },
      },
    },
  })
}

function saveButton(wrapper: ReturnType<typeof mountTab>) {
  return wrapper.findAll('button').find((button) => button.text().includes('common.save'))!
}

describe('EditMetadataTab audiobook fields', () => {
  const AUDIO_FIELDS = ['narrators', 'durationSeconds', 'abridged']

  function makeFile(id: number, format: string, role: string) {
    return {
      id,
      format,
      role,
      sizeBytes: 1,
      absolutePath: `/books/Dune/Dune.${format}`,
      createdAt: '2024-01-01T00:00:00.000Z',
      filename: `Dune.${format}`,
      durationSeconds: null,
    }
  }

  function renderedAudioFields(wrapper: ReturnType<typeof mountTab>) {
    return AUDIO_FIELDS.filter((field) => wrapper.find(`[data-field="${field}"]`).exists())
  }

  beforeEach(() => {
    vi.mocked(api).mockReset()
    vi.mocked(api).mockImplementation(async (url, init) => {
      if (init?.method === 'PATCH') return json({ book: makeBook(), write: null, libraryAutoWriteEnabled: false })
      if (String(url).includes('/metadata-fetch/providers')) return json([])
      return json({})
    })
  })

  // Issue #2073: a folder holding both an ebook and an audiobook hid the narrator field.
  it('shows the audiobook fields when the audiobook is not the primary file', async () => {
    const wrapper = mountTab(
      makeBook({
        files: [makeFile(1, 'epub', 'primary'), makeFile(2, 'm4b', 'content')],
        audioMetadata: { narrators: [{ id: 3, name: 'Scott Brick' }], durationSeconds: 3600, abridged: false, chapters: null },
      } as Partial<BookDetail>),
    )
    await flushPromises()

    expect(renderedAudioFields(wrapper)).toEqual(AUDIO_FIELDS)
  })

  it('saves narrators edited on a book whose primary file is an ebook', async () => {
    const wrapper = mountTab(makeBook({ files: [makeFile(1, 'epub', 'primary'), makeFile(2, 'm4b', 'content')] } as Partial<BookDetail>))
    await flushPromises()

    wrapper.get('[data-field="narrators"]').getComponent({ name: 'ChipInput' }).vm.$emit('update:modelValue', ['Simon Vance'])
    await flushPromises()
    await saveButton(wrapper).trigger('click')
    await flushPromises()

    const body = JSON.parse(patchCalls()[0]![1]!.body as string)
    expect(body.metadata.audioMetadata).toEqual({ narrators: ['Simon Vance'] })
  })

  it('shows the audiobook fields for an audiobook-only book', async () => {
    const wrapper = mountTab(makeBook({ files: [makeFile(1, 'm4b', 'primary')] } as Partial<BookDetail>))
    await flushPromises()

    expect(renderedAudioFields(wrapper)).toEqual(AUDIO_FIELDS)
  })

  it('hides the audiobook fields for an ebook-only book', async () => {
    const wrapper = mountTab(makeBook({ files: [makeFile(1, 'epub', 'primary')] } as Partial<BookDetail>))
    await flushPromises()

    expect(renderedAudioFields(wrapper)).toEqual([])
  })
})

describe('EditMetadataTab edition fields', () => {
  beforeEach(() => {
    vi.mocked(api).mockReset()
    vi.mocked(api).mockImplementation(async (url, init) => {
      if (init?.method === 'PATCH') return json({ book: makeBook(), write: null, libraryAutoWriteEnabled: false })
      if (String(url).includes('/metadata-fetch/providers')) return json([])
      return json({})
    })
  })

  function fieldOrder(wrapper: ReturnType<typeof mountTab>): string[] {
    return wrapper.findAll('[data-field]').map((node) => node.attributes('data-field')!)
  }

  it('puts Edition name under Publisher and First published on its own row after Year and Page Count', async () => {
    const wrapper = mountTab(makeBook())
    await flushPromises()

    const order = fieldOrder(wrapper)
    expect(order[order.indexOf('publisher') + 1]).toBe('editionName')
    expect(order.slice(order.indexOf('pageCount') - 1, order.indexOf('pageCount') + 2)).toEqual([
      'publishedYear',
      'pageCount',
      'originalPublishedYear',
    ])
    expect(wrapper.get('[data-field="originalPublishedYear"]').classes()).toContain('col-span-2')
    expect(wrapper.get('[data-field="editionName"] input').attributes('placeholder')).toBe('book.detail.editMetadata.editionNamePlaceholder')
  })

  it('saves a first published year without clearing the published date', async () => {
    const wrapper = mountTab(makeBook({ publishedDate: '2019-05-01', publishedYear: 2019, editionName: null, originalPublishedYear: null }))
    await flushPromises()

    await wrapper.get('[data-field="originalPublishedYear"] input').setValue('1965')
    await wrapper.get('[data-field="editionName"] input').setValue('Full Cast')
    await saveButton(wrapper).trigger('click')
    await flushPromises()

    const body = JSON.parse(patchCalls()[0]![1]!.body as string)
    expect(body.metadata).toEqual({ editionName: 'Full Cast', originalPublishedYear: 1965 })
  })

  it('shows one issue date for a magazine issue in place of a day and a year, and saves only that', async () => {
    const issue = {
      date: '1930-12-01',
      precision: 'month',
      endDate: null,
      number: '57',
      numberEnd: null,
      volume: null,
      label: null,
      special: false,
    } as const
    const wrapper = mountTab(makeBook({ publishedDate: '1930-12-01', publishedYear: 1930, issue }))
    await flushPromises()

    // Under the year's lock, which is what keeps a scan from changing an issue's date.
    let input = wrapper.get<HTMLInputElement>('[data-field="publishedYear"] input')
    expect(wrapper.findAll('[data-field="publishedYear"] input')).toHaveLength(1)
    expect(fieldOrder(wrapper)).not.toContain('publishedDate')
    expect(input.element.value).toBe('December 1930')

    await input.setValue('not a date')
    expect(saveButton(wrapper).attributes('disabled')).toBeDefined()
    await wrapper.get('[aria-label="common.cancel"]').trigger('click')
    input = wrapper.get<HTMLInputElement>('[data-field="publishedYear"] input')
    expect(input.element.value).toBe('December 1930')

    await input.setValue('Mar 12, 1927')
    await saveButton(wrapper).trigger('click')
    await flushPromises()

    const body = JSON.parse(patchCalls()[0]![1]!.body as string)
    expect(body.metadata).toEqual({ issueDate: { date: '1927-03-12', precision: 'day', endDate: null } })
  })

  it('clears the first published year when the box is emptied', async () => {
    const wrapper = mountTab(makeBook({ originalPublishedYear: 1965 }))
    await flushPromises()

    await wrapper.get('[data-field="originalPublishedYear"] input').setValue('')
    await saveButton(wrapper).trigger('click')
    await flushPromises()

    expect(JSON.parse(patchCalls()[0]![1]!.body as string).metadata).toEqual({ originalPublishedYear: null })
  })
})
