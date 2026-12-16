import { afterEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import type { BookChaptersState, BookDetail } from '@bookorbit/types'
import { setI18nLocale } from '@/i18n'
import ChaptersHeroBar from '../ChaptersHeroBar.vue'

const STATE = {
  chapters: [{ title: 'One', startMs: 0 }],
  source: 'embedded',
  locked: false,
  updatedAt: null,
  updatedBy: null,
  totalDurationMs: 3_600_000,
} as unknown as BookChaptersState

function book(overrides: Partial<BookDetail>): BookDetail {
  return {
    id: 7,
    title: 'Ghost Story',
    coverSource: 'extracted',
    coverVersion: 'v1',
    coverAspectRatio: '2/3',
    covers: { ebook: { source: 'extracted', updatedAt: '2026-01-01', width: 400, height: 600 }, audio: null },
    ...overrides,
  } as BookDetail
}

let wrapper: VueWrapper | null = null

async function mountHero(detail: BookDetail) {
  await setI18nLocale('en')
  wrapper = mount(ChaptersHeroBar, { props: { book: detail, state: STATE, editing: false, canEdit: true, chapterCount: 1 } })
  await flushPromises()
  return wrapper.find('.hero-cover')
}

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
})

describe('ChaptersHeroBar', () => {
  it('does not request retained audiobook art and keeps the chapter title', async () => {
    const cover = await mountHero(
      book({
        covers: {
          ebook: { source: 'extracted', updatedAt: '2026-01-01', width: 400, height: 600 },
          audio: { source: 'extracted', updatedAt: '2026-01-02', width: 500, height: 500 },
        },
      }),
    )

    expect(cover.exists()).toBe(false)
    expect(wrapper!.text()).toContain('Ghost Story')
  })

  it('does not request a retained ebook cover as a fallback', async () => {
    const cover = await mountHero(book({}))

    expect(cover.exists()).toBe(false)
  })

  it('does not reserve a jacket slot for retained art of unknown size', async () => {
    const cover = await mountHero(book({ covers: { ebook: null, audio: { source: 'custom', updatedAt: '2026-01-02', width: null, height: null } } }))

    expect(cover.exists()).toBe(false)
  })

  it('says a read-along list is view only and offers no protection to switch', async () => {
    await setI18nLocale('en')
    const state = { ...STATE, source: null, readAlong: true } as unknown as BookChaptersState
    wrapper = mount(ChaptersHeroBar, { props: { book: book({}), state, editing: false, canEdit: false, chapterCount: 1 } })
    await flushPromises()

    expect(wrapper.text()).toContain('From the read-along narration in the EPUB, view only')
    expect(wrapper.text()).not.toContain('Not protected')
    expect(wrapper.text()).not.toContain('Protected')
    expect(wrapper.find('button').exists()).toBe(false)
  })
})
