import { describe, expect, it } from 'vitest'
import { applyTexts, changedTexts, readTexts, textLeaves } from './site-texts.ts'
import { TEXT_GROUPS, groupLeaves, pathLabel } from './text-groups.ts'
import { DEFAULT_WORLD } from './world-content.ts'

const SAMPLE = { title: 'العنوان', id: 'hero', steps: [{ title: 'خطوة', text: 'نص' }], url: '/x', draft: true }
const LOGO = `/api/v1/media/${'a'.repeat(32)}-960x540-960.webp`

describe('site texts (ADR-0061)', () => {
  it('lists only readable Arabic text, with its path', () => {
    expect(textLeaves(SAMPLE, 'p')).toEqual([
      { path: 'p.title', text: 'العنوان' },
      { path: 'p.steps.0.title', text: 'خطوة' },
      { path: 'p.steps.0.text', text: 'نص' },
    ])
  })

  it('applies changes over the defaults and leaves ids, links and untouched parts alone', () => {
    const out = applyTexts(SAMPLE, 'p', { 'p.steps.0.text': 'نص جديد', 'p.id': 'hacked', 'p.url': 'https://evil', 'q.title': 'غيره' })
    expect(out).toEqual({ ...SAMPLE, steps: [{ title: 'خطوة', text: 'نص جديد' }] })
    expect(applyTexts(SAMPLE, 'p', { 'q.title': 'x' })).toBe(SAMPLE)
  })

  it('keeps only real changes when saving', () => {
    const leaves = textLeaves(SAMPLE, 'p')
    expect(changedTexts(leaves, { 'p.title': 'العنوان', 'p.steps.0.title': '  ', 'p.steps.0.text': ' نص  تاني ' })).toEqual({ 'p.steps.0.text': 'نص تاني' })
  })

  it('reads the server copy defensively', () => {
    expect(readTexts(null)).toEqual({ values: {}, logo: null })
    expect(readTexts({ values: { a: 'ب', b: 3, c: ' ' }, logo: 'https://evil/logo.png' })).toEqual({ values: { a: 'ب' }, logo: null })
    expect(readTexts({ values: {}, logo: LOGO }).logo).toBe(LOGO)
  })

  it('makes every world text editable without touching its keys, and labels paths in Arabic', () => {
    const leaves = groupLeaves(TEXT_GROUPS.find((group) => group.id === 'world')!)
    expect(leaves.length).toBeGreaterThan(100)
    const first = leaves[0]!
    const changed = applyTexts(DEFAULT_WORLD, 'world', { [first.path]: 'نص متغيّر' })
    expect(textLeaves(changed, 'world')[0]!.text).toBe('نص متغيّر')
    expect(changed.hub.onward).toEqual(DEFAULT_WORLD.hub.onward)
    expect(pathLabel('trial.steps.0.title')).toBe('الخطوات › 1 › العنوان')
  })

  it('keeps every group path within what the server accepts', () => {
    const PATH = /^[a-zA-Z][a-zA-Z0-9]{0,39}(\.[a-zA-Z0-9]{1,40}){1,7}$/
    for (const group of TEXT_GROUPS) for (const { path } of groupLeaves(group)) expect(path, path).toMatch(PATH)
  })
  it('names every field in Arabic, never by its code', () => {
    for (const group of TEXT_GROUPS) {
      for (const { path } of groupLeaves(group)) expect(pathLabel(path).replace(/AXOR|STARK|footer|\{n\}|\{total\}/g, ''), path).not.toMatch(/[a-z]/i)
    }
  })
})
