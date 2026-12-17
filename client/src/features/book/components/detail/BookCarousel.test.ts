import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, RouterLinkStub } from '@vue/test-utils'
import { defineComponent, h, nextTick } from 'vue'

import BookCarousel, { type CarouselBook } from './BookCarousel.vue'
import { clearCoverLoadCache } from '@/features/book/lib/cover-load-cache'
import { useDisplaySettings } from '@/composables/useDisplaySettings'

vi.mock('@/features/book/composables/useCoverVersions', () => ({
  useCoverVersions: () => ({
    coverUrl: (id: number, size: string) => `/api/covers/${id}/${size}`,
  }),
}))

vi.mock('@/features/book/components/BookCoverPlaceholder.vue', () => ({
  default: defineComponent({
    name: 'BookCoverPlaceholder',
    props: ['title', 'authorLine', 'isAudio', 'seed'],
    setup(props) {
      return () =>
        h(
          'div',
          {
            'data-testid': 'placeholder',
            'data-title': props.title,
            'data-author': props.authorLine,
            'data-is-audio': props.isAudio === true ? 'true' : 'false',
          },
          [],
        )
    },
  }),
}))

vi.mock('@/features/book/lib/book-cover', () => ({
  bookCoverStyle: (seed: string) => ({ background: `linear-gradient(${seed})`, color: 'oklch(90% 0.05 200)' }),
}))

function makeBook(overrides: Partial<CarouselBook> = {}): CarouselBook {
  return {
    id: 1,
    title: 'Dune',
    coverAspectRatio: '2/3',
    hasCover: true,
    authors: ['Frank Herbert'],
    seriesIndex: null,
    isAudiobook: false,
    ...overrides,
  }
}

function mountCarousel(
  books: CarouselBook[],
  options: { loading?: boolean; showSeriesIndex?: boolean; currentBookId?: number | null; showHeader?: boolean } = {},
) {
  return mount(BookCarousel, {
    props: {
      books,
      loading: options.loading ?? false,
      showSeriesIndex: options.showSeriesIndex ?? false,
      currentBookId: options.currentBookId ?? null,
      showHeader: options.showHeader ?? true,
    },
    global: {
      stubs: { ChevronLeft: true, ChevronRight: true, RouterLink: RouterLinkStub },
    },
  })
}

const { bookSpineOverlay } = useDisplaySettings()

describe('BookCarousel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    clearCoverLoadCache()
    bookSpineOverlay.value = 'off'
  })

  afterEach(() => {
    bookSpineOverlay.value = 'off'
  })

  it('renders nothing when not loading and books array is empty', () => {
    const wrapper = mountCarousel([])
    expect(wrapper.find('[data-book-id]').exists()).toBe(false)
  })

  it('renders loading skeletons when loading is true', () => {
    const wrapper = mountCarousel([], { loading: true })
    const skeletons = wrapper.findAll('.animate-shimmer')
    expect(skeletons.length).toBe(10)
  })

  it('uses text-shaped loading skeletons instead of jacket geometry', () => {
    const wrapper = mountCarousel([], { loading: true })
    const skeleton = wrapper.find('.animate-shimmer')
    expect(skeleton.attributes('style')).toBeUndefined()
    expect(skeleton.classes()).toContain('h-4')
  })

  it('does not let legacy cover shape change the text card width', () => {
    const wrapper = mountCarousel([
      makeBook({ id: 1, isAudiobook: true, coverAspectRatio: '2/3' }),
      makeBook({ id: 2, isAudiobook: false, coverAspectRatio: '1/1' }),
    ])
    const portraitCard = wrapper.find('[data-book-id="1"]')
    const squareCard = wrapper.find('[data-book-id="2"]')
    expect(portraitCard.classes()).toContain('w-56')
    expect(squareCard.classes()).toContain('w-56')
  })

  it('shows series index badge when showSeriesIndex is true and seriesIndex is set', () => {
    const book = makeBook({ seriesIndex: '3' })
    const wrapper = mountCarousel([book], { showSeriesIndex: true })
    expect(wrapper.text()).toContain('#3')
  })

  it('does not show series index badge when showSeriesIndex is false', () => {
    const book = makeBook({ seriesIndex: '3' })
    const wrapper = mountCarousel([book], { showSeriesIndex: false })
    expect(wrapper.text()).not.toContain('#3')
  })

  it('does not show series index badge when seriesIndex is null', () => {
    const book = makeBook({ seriesIndex: null })
    const wrapper = mountCarousel([book], { showSeriesIndex: true })
    expect(wrapper.text()).not.toContain('#')
  })

  it('renders multiple books', () => {
    const books = [makeBook({ id: 1, hasCover: true }), makeBook({ id: 2, hasCover: false }), makeBook({ id: 3, hasCover: true })]
    const wrapper = mountCarousel(books)
    expect(wrapper.findAll('[data-book-id]').length).toBe(3)
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.find('[data-testid="placeholder"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('Dune')
    expect(wrapper.text()).toContain('Frank Herbert')
  })

  it('applies data-book-id attribute for scroll-into-view behaviour', () => {
    const book = makeBook({ id: 77 })
    const wrapper = mountCarousel([book])
    expect(wrapper.find('[data-book-id="77"]').exists()).toBe(true)
  })

  it('links each card to its book detail page', () => {
    const wrapper = mountCarousel([makeBook({ id: 77 })])
    expect(wrapper.findComponent(RouterLinkStub).props('to')).toEqual({ name: 'book-detail', params: { bookId: 77 } })
  })

  it('scrolls carousel left and right from header controls', async () => {
    const wrapper = mountCarousel([makeBook({ id: 1 }), makeBook({ id: 2 })])
    const scrollContainer = wrapper.find('.flex.gap-6.overflow-x-auto.pb-2')
    const scrollBy = vi.fn<(options: ScrollToOptions) => void>()
    Object.defineProperty(scrollContainer.element, 'scrollBy', { value: scrollBy, configurable: true })

    const buttons = wrapper.findAll('button')
    await buttons[0]?.trigger('click')
    await buttons[1]?.trigger('click')

    expect(scrollBy).toHaveBeenNthCalledWith(1, { left: -240, behavior: 'smooth' })
    expect(scrollBy).toHaveBeenNthCalledWith(2, { left: 240, behavior: 'smooth' })
  })

  it('centres the open book in the shelf without moving the page', async () => {
    const scrollIntoView = vi.fn<(options?: ScrollIntoViewOptions) => void>()
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { value: scrollIntoView, configurable: true })
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return (this.dataset.bookId ? { left: 900, width: 100 } : { left: 100, width: 600 }) as DOMRect
    })

    const wrapper = mountCarousel([makeBook({ id: 9 }), makeBook({ id: 10 })], { currentBookId: 10 })
    await nextTick()

    expect(wrapper.get('.overflow-x-auto').element.scrollLeft).toBe(550)
    expect(wrapper.get('[data-book-id="10"]').attributes('aria-current')).toBe('page')
    expect(scrollIntoView).not.toHaveBeenCalled()
    vi.restoreAllMocks()
  })
})
