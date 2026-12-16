import { config, mount, RouterLinkStub } from '@vue/test-utils'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { BookCard, BookIssue } from '@bookorbit/types'
import CollapsedSeriesCard from '../CollapsedSeriesCard.vue'
import { useDisplaySettings } from '@/composables/useDisplaySettings'

config.global.stubs = { ...config.global.stubs, RouterLink: RouterLinkStub }

const mockRouterPush = vi.fn<(...args: unknown[]) => unknown>()
const mockRouterResolve = vi.fn<(...args: unknown[]) => { href: string }>(() => ({ href: '/resolved' }))
const { mockFetchAuthors } = vi.hoisted(() => ({
  mockFetchAuthors: vi.fn<(...args: unknown[]) => unknown>(),
}))

vi.mock('vue-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-router')>()
  return {
    ...actual,
    useRouter: () => ({ push: mockRouterPush, resolve: mockRouterResolve }),
    useRoute: () => ({ fullPath: '/test-path' }),
  }
})

vi.mock('../BookCoverPlaceholder.vue', () => ({
  default: { template: '<div class="book-cover-placeholder" />' },
}))

vi.mock('@/features/author/api/author', () => ({
  fetchAuthors: mockFetchAuthors,
}))

function makeBook(overrides?: Partial<BookCard>): BookCard {
  const defaultCollapsed: NonNullable<BookCard['collapsedSeries']> = {
    bookCount: 5,
    readCount: 2,
    coverBookIds: [1, 2, 3, 4],
    seriesLatestAddedAt: '2024-06-01T00:00:00.000Z',
  }
  const collapsedSeries: NonNullable<BookCard['collapsedSeries']> =
    overrides?.collapsedSeries === undefined
      ? defaultCollapsed
      : {
          ...defaultCollapsed,
          ...overrides.collapsedSeries,
        }
  const coverUpdatedAtByBookId =
    collapsedSeries.coverUpdatedAtByBookId ??
    Object.fromEntries(
      [...collapsedSeries.coverBookIds, collapsedSeries.firstVolumeBookId, collapsedSeries.latestVolumeBookId, collapsedSeries.firstUnreadBookId]
        .filter((bookId): bookId is number => bookId != null)
        .map((bookId) => [bookId, '2024-01-01T00:00:00.000Z']),
    )

  return {
    id: 1,
    status: 'present',
    coverAspectRatio: '2/3',
    title: 'Book One',
    authors: ['Author A'],
    seriesId: 42,
    seriesName: 'The Arc',
    seriesIndex: '1',
    files: [],
    publishedDate: null,
    publishedYear: null,
    language: null,
    genres: [],
    tags: [],
    rating: null,
    readingProgress: null,
    readStatus: null,
    addedAt: '2024-01-01T00:00:00.000Z',
    updatedAt: null,
    coverVersion: 'legacy:2024-01-01T00:00:00.000Z',
    metadataScore: null,
    hasCover: false,
    hasMetadataLocks: false,
    lockedFields: [],
    subtitle: null,
    publisher: null,
    pageCount: null,
    isbn13: null,
    narrators: [],
    customMetadata: [],
    ...overrides,
    collapsedSeries: {
      ...collapsedSeries,
      coverUpdatedAtByBookId,
    },
  }
}

const { bookSpineOverlay, bookCoverDisplayMode, seriesCardCoverMode, gridCardPrimaryLabel, gridCardSecondaryLabel, cardInfoMode, cardOverlays } =
  useDisplaySettings()

describe('CollapsedSeriesCard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    seriesCardCoverMode.value = 'mosaic'
    mockFetchAuthors.mockResolvedValue({ items: [] })
  })

  afterEach(() => {
    bookSpineOverlay.value = 'off'
    bookCoverDisplayMode.value = 'blurred-fit'
    seriesCardCoverMode.value = 'stack'
    gridCardPrimaryLabel.value = 'hidden'
    gridCardSecondaryLabel.value = 'hidden'
    cardInfoMode.value = 'hover-overlay'
    cardOverlays.value = ['progress-bar', 'format', 'rating', 'read-status', 'series-position']
  })

  it('shows count badge with bookCount', () => {
    const wrapper = mount(CollapsedSeriesCard, { props: { book: makeBook() } })

    const badge = wrapper.find('[data-testid="series-count-badge"]')
    expect(badge.exists()).toBe(true)
    expect(badge.text()).toBe('5')
  })

  it('shows the series name only once after removing the footer title', () => {
    const wrapper = mount(CollapsedSeriesCard, { props: { book: makeBook() } })

    const seriesNameInstances = wrapper
      .findAll('[data-testid="grid-card-label-primary"]')
      .map((node) => node.text())
      .filter((text) => text === 'The Arc')

    expect(seriesNameInstances).toHaveLength(1)
  })

  it('shows author name', () => {
    const wrapper = mount(CollapsedSeriesCard, { props: { book: makeBook() } })

    expect(wrapper.text()).toContain('Author A')
  })

  it('navigates to series detail by id on click', async () => {
    const wrapper = mount(CollapsedSeriesCard, { props: { book: makeBook() } })

    await wrapper.trigger('click')

    expect(mockRouterPush).toHaveBeenCalledWith({
      name: 'series-detail',
      params: { seriesId: 42 },
      query: { from: '/test-path' },
    })
  })

  it('opens the series page in a new tab on Ctrl+click without leaving the page', async () => {
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null)
    const wrapper = mount(CollapsedSeriesCard, { props: { book: makeBook() } })

    await wrapper.trigger('click', { ctrlKey: true })

    expect(mockRouterResolve).toHaveBeenCalledWith({ name: 'series-detail', params: { seriesId: 42 }, query: { from: '/test-path' } })
    expect(openSpy).toHaveBeenCalledWith('/resolved', '_blank', 'noopener,noreferrer')
    expect(mockRouterPush).not.toHaveBeenCalled()
    openSpy.mockRestore()
  })

  it('opens the series page in a new tab on a middle click', async () => {
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null)
    const wrapper = mount(CollapsedSeriesCard, { props: { book: makeBook() } })

    await wrapper.trigger('auxclick', { button: 1 })

    expect(openSpy).toHaveBeenCalledTimes(1)
    openSpy.mockRestore()
  })

  it('does not navigate while selection mode is replacing collapsed rows', async () => {
    gridCardPrimaryLabel.value = 'series-title'
    gridCardSecondaryLabel.value = 'author'
    cardInfoMode.value = 'below-cover'
    const wrapper = mount(CollapsedSeriesCard, {
      props: { book: makeBook(), selectionMode: true, showLabel: true },
    })

    await wrapper.trigger('click')
    await wrapper.find('[data-testid="series-hover-action"]').trigger('click')
    await wrapper.find('[data-testid="grid-card-label-primary"]').trigger('click')
    await wrapper.find('[data-testid="grid-card-label-secondary"]').trigger('click')

    expect(wrapper.attributes('inert')).toBeDefined()
    expect(mockRouterPush).not.toHaveBeenCalled()
    expect(mockFetchAuthors).not.toHaveBeenCalled()
  })

  it('uses series id even when series name has special characters', async () => {
    const wrapper = mount(CollapsedSeriesCard, {
      props: { book: makeBook({ seriesId: 43, seriesName: 'The Wheel & Time' }) },
    })

    await wrapper.trigger('click')

    expect(mockRouterPush).toHaveBeenCalledWith({
      name: 'series-detail',
      params: { seriesId: 43 },
      query: { from: '/test-path' },
    })
  })

  describe('hover action button', () => {
    beforeEach(() => {
      seriesCardCoverMode.value = 'mosaic'
    })

    it('renders Library action button in hover overlay', () => {
      const wrapper = mount(CollapsedSeriesCard, { props: { book: makeBook() } })

      expect(wrapper.find('[data-testid="series-hover-action"]').exists()).toBe(true)
    })

    it('clicking Library button navigates to series-detail', async () => {
      const wrapper = mount(CollapsedSeriesCard, { props: { book: makeBook() } })

      await wrapper.find('[data-testid="series-hover-action"]').trigger('click')

      expect(mockRouterPush).toHaveBeenCalledWith({
        name: 'series-detail',
        params: { seriesId: 42 },
        query: { from: '/test-path' },
      })
    })

    it('clicking Library button stops propagation so card handleClick does not also fire', async () => {
      const wrapper = mount(CollapsedSeriesCard, { props: { book: makeBook() } })

      await wrapper.find('[data-testid="series-hover-action"]').trigger('click')

      expect(mockRouterPush).toHaveBeenCalledTimes(1)
    })

    it('does not navigate when series id is missing', async () => {
      const wrapper = mount(CollapsedSeriesCard, { props: { book: makeBook({ seriesId: null }) } })

      await wrapper.find('[data-testid="series-hover-action"]').trigger('click')

      expect(mockRouterPush).not.toHaveBeenCalled()
    })
  })

  describe('read progress bar', () => {
    beforeEach(() => {
      seriesCardCoverMode.value = 'mosaic'
    })

    it('renders progress bar when progress-bar overlay is enabled', () => {
      cardOverlays.value = ['progress-bar']
      const wrapper = mount(CollapsedSeriesCard, { props: { book: makeBook() } })

      expect(wrapper.find('[data-testid="series-progress-bar"]').exists()).toBe(true)
    })

    it('does not render progress bar when progress-bar overlay is disabled', () => {
      cardOverlays.value = ['format', 'rating']
      const wrapper = mount(CollapsedSeriesCard, { props: { book: makeBook() } })

      expect(wrapper.find('[data-testid="series-progress-bar"]').exists()).toBe(false)
    })

    it('fill width is 0% when readCount is 0', () => {
      cardOverlays.value = ['progress-bar']
      const wrapper = mount(CollapsedSeriesCard, {
        props: { book: makeBook({ collapsedSeries: { bookCount: 5, readCount: 0, coverBookIds: [], seriesLatestAddedAt: null } }) },
      })

      const fill = wrapper.find('[data-testid="series-progress-fill"]')
      expect(fill.attributes('style')).toBe('width: 0%;')
    })

    it('fill width is 100% when all books are read', () => {
      cardOverlays.value = ['progress-bar']
      const wrapper = mount(CollapsedSeriesCard, {
        props: { book: makeBook({ collapsedSeries: { bookCount: 5, readCount: 5, coverBookIds: [], seriesLatestAddedAt: null } }) },
      })

      const fill = wrapper.find('[data-testid="series-progress-fill"]')
      expect(fill.attributes('style')).toBe('width: 100%;')
    })

    it('fill width is 40% when readCount is 2 out of 5', () => {
      cardOverlays.value = ['progress-bar']
      const wrapper = mount(CollapsedSeriesCard, {
        props: { book: makeBook({ collapsedSeries: { bookCount: 5, readCount: 2, coverBookIds: [], seriesLatestAddedAt: null } }) },
      })

      const fill = wrapper.find('[data-testid="series-progress-fill"]')
      expect(fill.attributes('style')).toBe('width: 40%;')
    })

    it('handles bookCount of 0 without crash and shows 0% width', () => {
      cardOverlays.value = ['progress-bar']
      const wrapper = mount(CollapsedSeriesCard, {
        props: { book: makeBook({ collapsedSeries: { bookCount: 0, readCount: 0, coverBookIds: [], seriesLatestAddedAt: null } }) },
      })

      const fill = wrapper.find('[data-testid="series-progress-fill"]')
      expect(fill.attributes('style')).toBe('width: 0%;')
    })

    it('clamps to 100% even if readCount exceeds bookCount', () => {
      cardOverlays.value = ['progress-bar']
      const wrapper = mount(CollapsedSeriesCard, {
        props: { book: makeBook({ collapsedSeries: { bookCount: 3, readCount: 10, coverBookIds: [], seriesLatestAddedAt: null } }) },
      })

      const fill = wrapper.find('[data-testid="series-progress-fill"]')
      expect(fill.attributes('style')).toBe('width: 100%;')
    })
  })

  describe('below-cover label buttons', () => {
    function mountWithBelowCoverLabel(overrides?: Partial<BookCard>) {
      cardInfoMode.value = 'below-cover'
      return mount(CollapsedSeriesCard, { props: { book: makeBook(overrides), showLabel: true } })
    }

    it('renders a series label as a link and an author label as a button in below-cover mode', () => {
      gridCardPrimaryLabel.value = 'series-title'
      gridCardSecondaryLabel.value = 'author'
      const wrapper = mountWithBelowCoverLabel()

      expect(wrapper.find('[data-testid="grid-card-label-primary"]').element.tagName).toBe('A')
      expect(wrapper.find('[data-testid="grid-card-label-secondary"]').element.tagName).toBe('BUTTON')
    })

    it('keeps the series title visible when the optional footer label is disabled', () => {
      gridCardPrimaryLabel.value = 'series-title'
      cardInfoMode.value = 'below-cover'
      const wrapper = mount(CollapsedSeriesCard, { props: { book: makeBook(), showLabel: false } })

      expect(wrapper.get('[data-testid="grid-card-label-primary"]').text()).toBe('The Arc')
    })

    it('clicking series name label navigates to series-detail', async () => {
      gridCardPrimaryLabel.value = 'series-title'
      const wrapper = mountWithBelowCoverLabel()

      await wrapper.find('[data-testid="grid-card-label-primary"]').trigger('click')

      expect(mockRouterPush).toHaveBeenCalledWith({
        name: 'series-detail',
        params: { seriesId: 42 },
        query: { from: '/test-path' },
      })
    })

    it('clicking series name label stops propagation so card does not also navigate', async () => {
      gridCardPrimaryLabel.value = 'series-title'
      const wrapper = mountWithBelowCoverLabel()

      await wrapper.find('[data-testid="grid-card-label-primary"]').trigger('click')

      expect(mockRouterPush).toHaveBeenCalledTimes(1)
    })

    it('clicking author label calls fetchAuthors to resolve author', async () => {
      gridCardSecondaryLabel.value = 'author'
      const wrapper = mountWithBelowCoverLabel()

      await wrapper.find('[data-testid="grid-card-label-secondary"]').trigger('click')
      await wrapper.vm.$nextTick()

      expect(mockFetchAuthors).toHaveBeenCalledWith({
        q: 'Author A',
        page: 0,
        size: 5,
        sort: 'name',
        order: 'asc',
      })
    })

    it('clicking author label navigates to author-detail when author is found by API', async () => {
      gridCardSecondaryLabel.value = 'author'
      mockFetchAuthors.mockResolvedValue({ items: [{ id: 42, name: 'Author A' }] })
      const wrapper = mountWithBelowCoverLabel()

      await wrapper.find('[data-testid="grid-card-label-secondary"]').trigger('click')
      await wrapper.vm.$nextTick()
      await wrapper.vm.$nextTick()

      expect(mockRouterPush).toHaveBeenCalledWith({
        name: 'author-detail',
        params: { id: 42 },
        query: { from: '/test-path' },
      })
    })

    it('clicking author label navigates to authors list when author is not found by API', async () => {
      gridCardSecondaryLabel.value = 'author'
      mockFetchAuthors.mockResolvedValue({ items: [] })
      const wrapper = mountWithBelowCoverLabel()

      await wrapper.find('[data-testid="grid-card-label-secondary"]').trigger('click')
      await wrapper.vm.$nextTick()
      await wrapper.vm.$nextTick()

      expect(mockRouterPush).toHaveBeenCalledWith({
        name: 'authors',
        query: { q: 'Author A' },
      })
    })

    it('clicking author label falls back to authors list when fetchAuthors throws', async () => {
      gridCardSecondaryLabel.value = 'author'
      mockFetchAuthors.mockRejectedValue(new Error('network error'))
      const wrapper = mountWithBelowCoverLabel()

      await wrapper.find('[data-testid="grid-card-label-secondary"]').trigger('click')
      await wrapper.vm.$nextTick()
      await wrapper.vm.$nextTick()

      expect(mockRouterPush).toHaveBeenCalledWith({
        name: 'authors',
        query: { q: 'Author A' },
      })
    })

    it('does not navigate when clicking author label with no authors', async () => {
      gridCardSecondaryLabel.value = 'author'
      const wrapper = mountWithBelowCoverLabel({ authors: [] })

      const secondary = wrapper.find('[data-testid="grid-card-label-secondary"]')
      expect(secondary.exists()).toBe(false)
    })
  })
})

describe('CollapsedSeriesCard for a magazine', () => {
  const december: BookIssue = {
    date: '1930-12-01',
    precision: 'month',
    endDate: null,
    number: '57',
    numberEnd: null,
    volume: null,
    label: null,
    special: false,
  }
  const undated: BookIssue = { ...december, date: null, precision: null }

  function makeMagazine(overrides: Partial<BookCard> = {}): BookCard {
    return makeBook({
      id: 152,
      title: 'Amazing Stories 1930-12 No 57',
      seriesName: 'Amazing Stories',
      hasCover: true,
      issue: december,
      collapsedSeries: {
        bookCount: 61,
        readCount: 37,
        coverBookIds: [152, 151, 150, 149],
        seriesLatestAddedAt: null,
        kind: 'periodical',
        firstVolumeBookId: 152,
        latestVolumeBookId: 152,
        firstUnreadBookId: 120,
        firstYear: 1926,
        lastYear: 1930,
      },
      ...overrides,
    })
  }

  function mountMagazine(overrides: Partial<BookCard> = {}, props: { showLabel?: boolean } = {}) {
    return mount(CollapsedSeriesCard, { props: { book: makeMagazine(overrides), ...props } })
  }

  const chip = (wrapper: ReturnType<typeof mountMagazine>) => wrapper.find('[data-testid="latest-issue-text"]')

  beforeEach(() => {
    vi.clearAllMocks()
    seriesCardCoverMode.value = 'stack'
  })

  afterEach(() => {
    seriesCardCoverMode.value = 'stack'
    gridCardPrimaryLabel.value = 'hidden'
    gridCardSecondaryLabel.value = 'hidden'
    cardInfoMode.value = 'hover-overlay'
  })

  it('shows the newest issue and count as text without requesting legacy art', () => {
    const wrapper = mountMagazine()
    expect(chip(wrapper).text()).toBe('December 1930')
    expect(wrapper.get('[data-testid="series-count-badge"]').text()).toBe('61')
    expect(wrapper.find('img').exists()).toBe(false)
  })

  it('shows the number of an undated issue, and no empty chip for one without either', () => {
    expect(chip(mountMagazine({ issue: undated })).text()).toBe('No. 57')
    expect(chip(mountMagazine({ issue: { ...undated, number: null } })).exists()).toBe(false)
    expect(chip(mountMagazine({ issue: undefined })).exists()).toBe(false)
  })

  it('keeps the newest issue date when only older issues have legacy artwork', () => {
    const wrapper = mountMagazine({
      hasCover: false,
      collapsedSeries: { bookCount: 61, readCount: 0, coverBookIds: [151, 150, 149], seriesLatestAddedAt: null, kind: 'periodical' },
    })
    expect(chip(wrapper).text()).toBe('December 1930')
    expect(wrapper.find('img').exists()).toBe(false)
  })

  it('moves the date under the cover when names are shown there', () => {
    cardInfoMode.value = 'below-cover'
    gridCardPrimaryLabel.value = 'series-title'
    gridCardSecondaryLabel.value = 'author'
    const wrapper = mountMagazine({}, { showLabel: true })

    expect(chip(wrapper).exists()).toBe(false)
    expect(wrapper.get('.magazine-label').text()).toMatch(/^Amazing Stories\s*December 1930$/)
  })

  it('keeps a visible issue date when only one footer line is configured', () => {
    cardInfoMode.value = 'below-cover'
    gridCardPrimaryLabel.value = 'series-title'
    const wrapper = mountMagazine({}, { showLabel: true })

    expect(wrapper.get('.magazine-label').text()).toBe('Amazing Stories')
    expect(chip(wrapper).text()).toBe('December 1930')
  })

  it('does not let legacy cover selection change the newest issue text', () => {
    seriesCardCoverMode.value = 'first-unread'
    expect(chip(mountMagazine()).text()).toBe('December 1930')

    seriesCardCoverMode.value = 'latest-volume'
    expect(chip(mountMagazine()).text()).toBe('December 1930')
  })

  it('opens the magazine page', async () => {
    await mountMagazine().trigger('click')

    expect(mockRouterPush).toHaveBeenCalledWith({ name: 'magazine-detail', params: { seriesId: 42 }, query: { from: '/test-path' } })
  })

  it('leaves book series without a date', () => {
    const wrapper = mount(CollapsedSeriesCard, { props: { book: makeBook() } })

    expect(chip(wrapper).exists()).toBe(false)
    expect(wrapper.find('.magazine-label').exists()).toBe(false)
  })
})
