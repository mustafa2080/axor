import { describe, expect, it } from 'vitest'
import { EMPTY_MEMORY, guideReducer, initialGuide, isFirstStep, isLastStep, parseMemory, remember, serializeMemory } from './guide-state.ts'
import type { GuideState } from './guide-state.ts'

const open: GuideState = { step: 0, open: true, started: true }

describe('guide reducer', () => {
  it('walks forward and back and stops at both ends', () => {
    let state = open
    state = guideReducer(state, { type: 'previous' }, 4)
    expect(state.step).toBe(0)
    expect(isFirstStep(state)).toBe(true)
    for (let press = 0; press < 9; press += 1) state = guideReducer(state, { type: 'next' }, 4)
    expect(state.step).toBe(3)
    expect(isLastStep(state, 4)).toBe(true)
    expect(guideReducer(state, { type: 'previous' }, 4).step).toBe(2)
  })

  it('skips to the last step, where the way onward is offered', () => {
    expect(guideReducer(open, { type: 'skip' }, 5)).toEqual({ step: 4, open: true, started: true })
  })

  it('jumps to a step by its dot and clamps a bad index', () => {
    expect(guideReducer(open, { type: 'goto', step: 2 }, 4).step).toBe(2)
    expect(guideReducer(open, { type: 'goto', step: 99 }, 4).step).toBe(3)
    expect(guideReducer(open, { type: 'goto', step: -3 }, 4).step).toBe(0)
    expect(guideReducer(open, { type: 'goto', step: Number.NaN }, 4).step).toBe(0)
  })

  it('dismisses and recalls without losing the place', () => {
    const at = guideReducer(open, { type: 'goto', step: 2 }, 4)
    const hidden = guideReducer(at, { type: 'dismiss' }, 4)
    expect(hidden).toEqual({ step: 2, open: false, started: true })
    expect(guideReducer(hidden, { type: 'recall' }, 4)).toEqual({ step: 2, open: true, started: true })
  })

  it('starts the hub tour from its first step', () => {
    expect(guideReducer({ step: 2, open: false, started: false }, { type: 'start' }, 3)).toEqual({ step: 0, open: true, started: true })
  })

  it('survives a script with no steps', () => {
    expect(guideReducer(open, { type: 'next' }, 0).step).toBe(0)
    expect(guideReducer(open, { type: 'skip' }, 0).step).toBe(0)
  })
})

describe('guide memory', () => {
  it('opens on the first step in a world, and waits for the start button in the hub', () => {
    expect(initialGuide('ai', EMPTY_MEMORY, 5)).toEqual({ step: 0, open: true, started: true })
    expect(initialGuide('hub', EMPTY_MEMORY, 3)).toEqual({ step: 0, open: false, started: false })
  })

  it('remembers progress per world and the dismissal for the whole session', () => {
    let memory = EMPTY_MEMORY
    memory = remember(memory, 'hub', guideReducer(initialGuide('hub', memory, 3), { type: 'start' }, 3))
    expect(initialGuide('hub', memory, 3).open).toBe(true)
    memory = remember(memory, 'ai', { step: 3, open: true, started: true })
    expect(initialGuide('ai', memory, 5).step).toBe(3)
    expect(initialGuide('future', memory, 4).step).toBe(0)
    memory = remember(memory, 'ai', { step: 3, open: false, started: true })
    expect(initialGuide('vision', memory, 4).open).toBe(false)
    expect(initialGuide('ai', memory, 5)).toEqual({ step: 3, open: false, started: true })
    memory = remember(memory, 'vision', { step: 0, open: true, started: true })
    expect(initialGuide('ai', memory, 5).open).toBe(true)
  })

  it('does not count the hub before the tour starts as a dismissal', () => {
    const memory = remember(EMPTY_MEMORY, 'hub', { step: 0, open: false, started: false })
    expect(memory.dismissed).toBe(false)
    expect(initialGuide('future', memory, 4).open).toBe(true)
  })

  it('clamps a remembered step to a script that got shorter', () => {
    expect(initialGuide('ai', { ...EMPTY_MEMORY, steps: { ai: 9 } }, 3).step).toBe(2)
  })

  it('round-trips through storage and ignores anything malformed', () => {
    const memory = { dismissed: true, steps: { ai: 2, hub: 1 }, started: true }
    expect(parseMemory(serializeMemory(memory))).toEqual(memory)
    for (const bad of [null, undefined, '', 'not json', '[]', 'null', '{"steps":[1]}', '{"dismissed":"yes","steps":{"ai":-1,"nope":2,"hub":1.5}}']) {
      expect(parseMemory(bad), String(bad)).toEqual(EMPTY_MEMORY)
    }
    expect(parseMemory('{"__proto__":{"dismissed":true}}')).toEqual(EMPTY_MEMORY)
  })
})
