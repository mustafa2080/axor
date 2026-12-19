import { describe, expect, it } from 'vitest'
import { fileProblem } from '../lib/media.ts'

describe('fileProblem', () => {
  it('lets JPG, PNG and WebP up to 8 MB through', () => {
    for (const type of ['image/jpeg', 'image/png', 'image/webp']) expect(fileProblem({ type, size: 8 * 1024 * 1024 })).toBeNull()
  })
  it('stops other types and bigger files before they are sent', () => {
    expect(fileProblem({ type: 'image/svg+xml', size: 10 })).toContain('JPG')
    expect(fileProblem({ type: 'image/gif', size: 10 })).toContain('JPG')
    expect(fileProblem({ type: 'image/png', size: 8 * 1024 * 1024 + 1 })).toContain('8 ميجا')
  })
})
