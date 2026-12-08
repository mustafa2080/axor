import { describe, expect, it } from 'vitest'
import { MARKETING_PATHS, WORLD_ROUTES } from './site-routes.ts'
import { DEFAULT_WORLD, GUIDE_POSES, WORLD_KEYS, WORLD_ROUTE_OF, allStrings, draftBlocks, stepOfLabel, worldKeyOfRoute, worldPage } from './world-content.ts'

describe('world content', () => {
  it('has one world per route, in tour order, each with its own path', () => {
    expect(WORLD_KEYS.map((key) => WORLD_ROUTE_OF[key])).toEqual([...WORLD_ROUTES])
    expect(new Set(WORLD_KEYS.map((key) => MARKETING_PATHS[WORLD_ROUTE_OF[key]])).size).toBe(8)
    for (const key of WORLD_KEYS) expect(worldKeyOfRoute(WORLD_ROUTE_OF[key])).toBe(key)
    expect(worldKeyOfRoute('plans')).toBeNull()
  })

  it('marks every top-level block as a draft for the owner to confirm', () => {
    expect(draftBlocks(DEFAULT_WORLD).toSorted()).toEqual(['ai', 'business', 'chrome', 'future', 'guide', 'hub', 'innovation', 'logistics', 'owner', 'vision'])
  })

  it('has no empty text and never shows a missing value', () => {
    const texts = allStrings(DEFAULT_WORLD)
    expect(texts.length).toBeGreaterThan(150)
    expect(texts.filter((text) => text.trim() === '' || /null|undefined|NaN/.test(text))).toEqual([])
  })

  it('gives every world a guide script of 3 to 5 short steps with known poses', () => {
    for (const key of WORLD_KEYS) {
      const { guide } = worldPage(DEFAULT_WORLD, key)
      expect(guide.length, key).toBeGreaterThanOrEqual(3)
      expect(guide.length, key).toBeLessThanOrEqual(5)
      for (const step of guide) {
        expect(GUIDE_POSES).toContain(step.pose)
        expect(step.text.length, step.text).toBeLessThanOrEqual(140)
        if (step.target !== undefined) expect(step.target).toMatch(/^world-[a-z-]+$/)
      }
    }
  })

  it('walks the tour through every world once and back to the hub, each ending at one of the two systems', () => {
    const seen: string[] = []
    let key = WORLD_KEYS[0]!
    for (let hop = 0; hop < WORLD_KEYS.length; hop += 1) {
      seen.push(key)
      expect(['stark', 'caprina']).toContain(DEFAULT_WORLD[key].onward.system)
      key = DEFAULT_WORLD[key].onward.next
    }
    expect(seen).toEqual([...WORLD_KEYS])
    expect(key).toBe('hub')
    expect(DEFAULT_WORLD.owner.onward.system).toBe('caprina')
    expect(DEFAULT_WORLD.logistics.onward.system).toBe('stark')
  })

  it('uses the owner welcome line and keeps the guide a scripted guide, not an assistant', () => {
    expect(DEFAULT_WORLD.hub.welcome).toBe('أهلًا بك في عالم AXOR. دعني أريك كيف يمكن للمستقبل أن يغير عالمك.')
    const texts = allStrings(DEFAULT_WORLD).join('\n')
    // No chatbot or assistant claims, no service categories as an offer, no "powered by" line, no trust claims.
    expect(texts).not.toMatch(/مساعد ذكي|شات ?بوت|اسألني|Powered|مدعوم بالذكاء|السحاب|الأمن السيبراني|التحول الرقمي|عملاء حول العالم|موثوق/)
    // English appears only as the three names (lower-case words are ids, poses and section anchors, never shown).
    expect((texts.match(/[A-Za-z]{2,}/g) ?? []).filter((word) => /[A-Z]/.test(word) && !['AXOR', 'STARK', 'CAPRINA'].includes(word))).toEqual([])
    // Outlook, not statistics: no digits anywhere in the copy (the step label takes its numbers at render time).
    expect(texts.replace('{n}', '').replace('{total}', '')).not.toMatch(/[0-9٠-٩]/)
  })

  it('invents nothing about CAPRINA: the owner world says only that it is coming', () => {
    const owner = allStrings(DEFAULT_WORLD.owner).join(' ')
    expect(owner).toContain('قريباً')
    expect(owner).not.toMatch(/محاسب|مخزون|فواتير|مبيعات|مزايا|بيقدّم|هيقدّم/)
  })

  it('keeps the vision video slot switched off', () => {
    expect(DEFAULT_WORLD.chrome.video).toMatchObject({ enabled: false, url: null })
  })

  it('places six globe points on valid coordinates with unique ids', () => {
    const { points } = DEFAULT_WORLD.future
    expect(points).toHaveLength(6)
    expect(new Set(points.map((point) => point.id)).size).toBe(6)
    for (const point of points) {
      expect(Math.abs(point.lat)).toBeLessThanOrEqual(60)
      expect(Math.abs(point.lon)).toBeLessThanOrEqual(180)
    }
  })

  it('writes the step label with Latin digits', () => {
    expect(stepOfLabel(DEFAULT_WORLD, 1, 4)).toBe('خطوة 2 من 4')
  })
})
