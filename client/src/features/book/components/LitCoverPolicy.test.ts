import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import BookCoverArtwork from './BookCoverArtwork.vue'
import BookCoverImage from './BookCoverImage.vue'
import BookCoverPlaceholder from './BookCoverPlaceholder.vue'
import BookCoverSurface from './BookCoverSurface.vue'
import CoverFill from './CoverFill.vue'
import RequestCover from '@/features/book-requests/components/RequestCover.vue'
import ReleaseCoverThumb from '@/features/book-requests/components/ReleaseCoverThumb.vue'
import { useCoverShapes } from '../composables/useCoverShapes'
import type { MetadataCandidate } from '@bookorbit/types'

describe('Lit cover-free rendering', () => {
  it('keeps slotted controls without decorative jacket surfaces', async () => {
    const wrapper = mount(BookCoverSurface, { slots: { default: '<button type="button">Open story</button>' } })
    expect(wrapper.get('button').text()).toBe('Open story')
    expect(wrapper.classes()).not.toContain('book-cover-surface')
    wrapper.unmount()
  })

  it('omits placeholder jackets, blurred fills and external release thumbnails', () => {
    const placeholder = mount(BookCoverPlaceholder, { props: { title: 'Story', seed: '42' } })
    expect(placeholder.text()).toBe('')
    placeholder.unmount()
    const fill = mount(CoverFill, { props: { src: 'https://example.com/image.jpg' } })
    expect(fill.find('img').exists()).toBe(false)
    fill.unmount()
    const request = mount(RequestCover, { props: { src: 'https://example.com/image.jpg', mediaKind: 'ebook' } })
    expect(request.find('img').exists()).toBe(false)
    request.unmount()
    const release = mount(ReleaseCoverThumb, { props: { src: 'https://example.com/image.jpg', title: 'Story' } })
    expect(release.find('img').exists()).toBe(false)
    expect(release.find('button').exists()).toBe(false)
    release.unmount()
  })

  it('does not render a legacy image or a generated jacket', () => {
    const wrapper = mount(BookCoverArtwork, {
      props: { src: '/api/v1/books/42/thumbnail', hasCover: true, title: 'A story', seed: '42' },
    })
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.findComponent({ name: 'BookCoverPlaceholder' }).exists()).toBe(false)
    wrapper.unmount()
    const image = mount(BookCoverImage, { props: { bookId: 42 } })
    expect(image.find('img').exists()).toBe(false)
    image.unmount()
  })

  it('never preloads provider covers to measure their shape', async () => {
    const image = vi.spyOn(globalThis, 'Image')
    const candidate = { coverUrl: 'https://example.com/cover.jpg' } as MetadataCandidate
    const wrapper = mount({
      setup() {
        useCoverShapes([candidate])
        return () => null
      },
    })
    await nextTick()
    expect(image).not.toHaveBeenCalled()
    image.mockRestore()
    wrapper.unmount()
  })
})
