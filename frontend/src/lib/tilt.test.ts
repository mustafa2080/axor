import { describe, expect, it } from 'vitest'
import { MAX_TILT, initTilt, tiltOf } from './tilt.ts'

const card = { left: 100, top: 50, width: 300, height: 200 }

describe('tiltOf', () => {
  it('is flat with the pointer in the middle', () => {
    expect(tiltOf(card, 250, 150)).toEqual({ rotateX: 0, rotateY: 0, x: 0.5, y: 0.5 })
  })

  it('leans towards the pointer, and never past the maximum', () => {
    expect(tiltOf(card, 100, 50)).toEqual({ rotateX: MAX_TILT, rotateY: -MAX_TILT, x: 0, y: 0 })
    expect(tiltOf(card, 9999, 9999)).toEqual({ rotateX: -MAX_TILT, rotateY: MAX_TILT, x: 1, y: 1 })
  })

  it('leans a wide card less than a small one', () => {
    expect(tiltOf({ ...card, width: 1280 }, 1380, 150).rotateY).toBeCloseTo(MAX_TILT / 4)
  })

  it('stays flat for a card with no size', () => {
    expect(tiltOf({ left: 0, top: 0, width: 0, height: 0 }, 0, 0)).toEqual({ rotateX: 0, rotateY: 0, x: 0.5, y: 0.5 })
  })

  it('does nothing where there is no browser', () => {
    expect(() => initTilt()()).not.toThrow()
  })
})
