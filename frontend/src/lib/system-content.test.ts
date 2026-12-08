import { describe, expect, it } from 'vitest'
import { SYSTEM_CONTENT, readSystemContent, systemContent } from './system-content.ts'

describe('system page content slot', () => {
  it('ships empty, so no description or screenshot is invented', () => {
    expect(Object.keys(SYSTEM_CONTENT)).toEqual([])
    expect(systemContent('stark')).toBeNull()
    expect(systemContent('constructor')).toBeNull()
  })

  it('shows nothing for a missing or blank entry', () => {
    expect(readSystemContent(undefined)).toBeNull()
    expect(readSystemContent({ description: ['  ', ''], screenshots: [] })).toBeNull()
  })

  it('keeps real paragraphs and only same-site screenshots with a size and a description', () => {
    const shot = { src: '/images/systems/stark/shipments.webp', alt: 'قائمة الشحنات', width: 1440, height: 900 }
    const read = readSystemContent({
      description: [' فقرة ', ''],
      screenshots: [shot, { ...shot, src: 'https://example.com/a.png' }, { ...shot, src: '/images/systems/../x.png' }, { ...shot, alt: ' ' }, { ...shot, width: 0 }, { ...shot, height: Number.NaN }],
    })
    expect(read).toEqual({ description: ['فقرة'], screenshots: [shot] })
  })
})
