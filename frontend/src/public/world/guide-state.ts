// حالة المرشد (عالم AXOR): دوال نقية من غير DOM. المرشد «مكتوب» (خطوات ثابتة لكل عالم)، مش محادثة.
// التقدّم محفوظ لكل عالم، والإخفاء محفوظ للجلسة كلها (sessionStorage، ولو مش متاح بيشتغل من غير حفظ).

import { WORLD_KEYS } from '../../lib/world-content.ts'
import type { WorldKey } from '../../lib/world-content.ts'

export interface GuideState {
  /** الخطوة الحالية (من 0). */
  step: number
  /** المرشد ظاهر؟ false = مخفي وزرار «المرشد» ظاهر. */
  open: boolean
  /** الجولة بدأت؟ في المدخل بتبدأ بزرار «يلا نستكشف»؛ في باقي العوالم بادئة من الأول. */
  started: boolean
}

export type GuideAction = { type: 'start' } | { type: 'next' } | { type: 'previous' } | { type: 'skip' } | { type: 'goto'; step: number } | { type: 'dismiss' } | { type: 'recall' }

const lastStep = (count: number) => Math.max(0, Math.trunc(count) - 1)
const clampStep = (step: number, count: number) => (Number.isFinite(step) ? Math.min(lastStep(count), Math.max(0, Math.trunc(step))) : 0)

/** `count` عدد خطوات العالم الحالي. */
export function guideReducer(state: GuideState, action: GuideAction, count: number): GuideState {
  switch (action.type) {
    case 'start':
      return { step: 0, open: true, started: true }
    case 'next':
      return { ...state, step: clampStep(state.step + 1, count) }
    case 'previous':
      return { ...state, step: clampStep(state.step - 1, count) }
    case 'skip':
      return { ...state, step: lastStep(count) }
    case 'goto':
      return { ...state, step: clampStep(action.step, count) }
    case 'dismiss':
      return { ...state, open: false }
    case 'recall':
      return { ...state, open: true, started: true }
  }
}

export const isLastStep = (state: GuideState, count: number) => state.step >= lastStep(count)
export const isFirstStep = (state: GuideState) => state.step <= 0

/** اللي بيتحفظ في الجلسة. */
export interface GuideMemory {
  dismissed: boolean
  /** آخر خطوة وصل لها الزائر في كل عالم. */
  steps: Partial<Record<WorldKey, number>>
  /** الزائر بدأ الجولة من المدخل قبل كده. */
  started: boolean
}

export const EMPTY_MEMORY: GuideMemory = { dismissed: false, steps: {}, started: false }
export const GUIDE_STORAGE_KEY = 'axor-world-guide'

/** بيقرا المحفوظ. أي شكل غريب (نص مش JSON، أنواع غلط، مفاتيح مش معروفة) بيتجاهل. */
export function parseMemory(text: string | null | undefined): GuideMemory {
  if (typeof text !== 'string' || text === '') return EMPTY_MEMORY
  try {
    const value: unknown = JSON.parse(text)
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return EMPTY_MEMORY
    const raw = value as Record<string, unknown>
    const steps: Partial<Record<WorldKey, number>> = {}
    if (typeof raw.steps === 'object' && raw.steps !== null && !Array.isArray(raw.steps)) {
      for (const key of WORLD_KEYS) {
        const step = (raw.steps as Record<string, unknown>)[key]
        if (typeof step === 'number' && Number.isInteger(step) && step >= 0 && step < 50) steps[key] = step
      }
    }
    return { dismissed: raw.dismissed === true, steps, started: raw.started === true }
  } catch {
    return EMPTY_MEMORY
  }
}

export function serializeMemory(memory: GuideMemory): string {
  return JSON.stringify(memory)
}

/** حالة المرشد لما صفحة عالم تفتح، من المحفوظ. */
export function initialGuide(world: WorldKey, memory: GuideMemory, count: number): GuideState {
  const started = world === 'hub' ? memory.started : true
  return { step: clampStep(memory.steps[world] ?? 0, count), open: started && !memory.dismissed, started }
}

/** المحفوظ بعد ما الحالة اتغيّرت في عالم معيّن. */
export function remember(memory: GuideMemory, world: WorldKey, state: GuideState): GuideMemory {
  return {
    dismissed: state.started ? !state.open : memory.dismissed,
    steps: { ...memory.steps, [world]: state.step },
    started: memory.started || (world === 'hub' && state.started),
  }
}
