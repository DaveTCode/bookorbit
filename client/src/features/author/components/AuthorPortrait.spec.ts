import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import type { AuthorSummary } from '@bookorbit/types'
import AuthorPortrait from './AuthorPortrait.vue'

const author: AuthorSummary = {
  id: 4,
  name: 'Terry Pratchett',
  sortName: null,
  description: null,
  bookCount: 3,
  lastAddedAt: null,
  coverBookId: 10,
  coverVersion: 'ebook:v2:-',
}

function mountPortrait(overrides: Partial<AuthorSummary> = {}) {
  return mount(AuthorPortrait, { props: { author: { ...author, ...overrides } } })
}

describe('AuthorPortrait', () => {
  it('ignores legacy representative cover ids and shows a monogram', () => {
    const wrapper = mountPortrait()

    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.text()).toContain('TP')
  })

  it('does not request unversioned covers', () => {
    const wrapper = mountPortrait({ coverVersion: undefined })

    expect(wrapper.find('img').exists()).toBe(false)
  })

  it('preserves author portraits and falls back to a monogram on failure', async () => {
    const wrapper = mountPortrait({ imageUrl: '/api/v1/authors/4/image' })
    expect(wrapper.get('img').attributes('src')).toBe('/api/v1/authors/4/image')
    await wrapper.get('img').trigger('error')
    expect(wrapper.find('img').exists()).toBe(false)
  })

  it('draws a monogram when none of their books has a cover', () => {
    const wrapper = mountPortrait({ coverBookId: null, coverVersion: null })

    expect(wrapper.find('img').exists()).toBe(false)
  })
})
