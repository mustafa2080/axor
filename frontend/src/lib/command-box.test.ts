import { describe, expect, it } from 'vitest'
import { CLOSED, commandReducer, groupedItems, isCommandShortcut, matchPages, remoteQuery } from './command-box.ts'
import type { CommandState } from './command-box.ts'
import { adminNavFor } from './dashboard.ts'

const pages = adminNavFor('owner')
const ID = '0b7e2d1c-3a4f-4c5d-8e9f-a1b2c3d4e5f6'
const result = {
  companies: [{ id: ID, name: 'شركة عيّنة 1', status: 'active' }],
  users: [
    { id: 'u1', email: 'sample@example.test', fullName: 'عضو عيّنة', tenantId: ID, tenantName: 'شركة عيّنة 1' },
    { id: 'u2', email: 'noname@example.test', fullName: null, tenantId: ID, tenantName: 'شركة عيّنة 1' },
  ],
} as never

const opened = (query = ''): CommandState => commandReducer(commandReducer(CLOSED, { type: 'open' }), { type: 'input', query, pages })

describe('command box reducer', () => {
  it('opens with every allowed page and the first one active', () => {
    const state = opened()
    expect(state.open).toBe(true)
    expect(state.items).toHaveLength(pages.length)
    expect(state.active).toBe(0)
    expect(state.remote).toBe('idle')
  })

  it('offers only the pages the role may open', () => {
    const support = commandReducer(commandReducer(CLOSED, { type: 'open' }), { type: 'input', query: '', pages: adminNavFor('support') })
    expect(support.items.map((item) => item.href)).not.toContain('#/settings')
    expect(support.items.map((item) => item.href)).toContain('#/renewals')
  })

  it('filters pages as the user types and starts a remote search from two characters', () => {
    expect(opened('ت').remote).toBe('idle')
    const state = opened('تجد')
    expect(state.remote).toBe('loading')
    expect(state.items.map((item) => item.href)).toEqual(['#/renewals', '#/calendar'])
  })

  it('appends companies and users, linking both to the company profile', () => {
    const state = commandReducer(opened('عيّنة'), { type: 'results', query: 'عيّنة', pages, result })
    expect(state.remote).toBe('ready')
    expect(state.items.map((item) => item.group)).toEqual(['companies', 'users', 'users'])
    expect(state.items.every((item) => item.href === `#/company?id=${ID}`)).toBe(true)
    expect(state.items[1]).toMatchObject({ label: 'عضو عيّنة', detail: 'sample@example.test · شركة عيّنة 1' })
    // null name: the email is the label and nothing prints as "null".
    expect(state.items[2]).toMatchObject({ label: 'noname@example.test', detail: 'شركة عيّنة 1' })
    expect(JSON.stringify(state.items)).not.toMatch(/null\b.*null\b.*undefined|undefined/)
    expect(new Set(state.items.map((item) => item.id)).size).toBe(state.items.length)
  })

  it('ignores a stale answer for text the user has already changed', () => {
    const state = opened('شركة')
    expect(commandReducer(state, { type: 'results', query: 'شر', pages, result })).toBe(state)
    expect(commandReducer(state, { type: 'failed', query: 'شر' })).toBe(state)
  })

  it('keeps the active item when results arrive, if it is still listed', () => {
    let state = opened('ال')
    state = commandReducer(state, { type: 'move', by: 1 })
    const active = state.items[state.active]?.id
    state = commandReducer(state, { type: 'results', query: 'ال', pages, result })
    expect(state.items[state.active]?.id).toBe(active)
  })

  it('survives an empty, partial or missing result', () => {
    for (const broken of [{ companies: [], users: [] }, { companies: [] }, {}, null]) {
      const state = commandReducer(opened('zzzz'), { type: 'results', query: 'zzzz', pages, result: broken as never })
      expect(state.items).toEqual([])
      expect(state.active).toBe(-1)
      expect(state.remote).toBe('ready')
    }
  })

  it('marks a failed search without losing the page matches', () => {
    const state = commandReducer(opened('تجد'), { type: 'failed', query: 'تجد' })
    expect(state.remote).toBe('error')
    expect(state.items).toHaveLength(2)
  })

  it('moves with wrap-around and jumps to the edges', () => {
    let state = opened()
    state = commandReducer(state, { type: 'move', by: -1 })
    expect(state.active).toBe(pages.length - 1)
    state = commandReducer(state, { type: 'move', by: 1 })
    expect(state.active).toBe(0)
    state = commandReducer(state, { type: 'edge', to: 'last' })
    expect(state.active).toBe(pages.length - 1)
    state = commandReducer(state, { type: 'edge', to: 'first' })
    expect(state.active).toBe(0)
    state = commandReducer(state, { type: 'hover', index: 3 })
    expect(state.active).toBe(3)
    expect(commandReducer(state, { type: 'hover', index: 99 })).toBe(state)
    expect(commandReducer(state, { type: 'hover', index: -1 })).toBe(state)
  })

  it('does nothing with no items, and nothing while closed', () => {
    const empty = opened('zzzzzz')
    expect(empty.items).toEqual([])
    expect(commandReducer(empty, { type: 'move', by: 1 })).toBe(empty)
    expect(commandReducer(empty, { type: 'edge', to: 'last' })).toBe(empty)
    expect(commandReducer(CLOSED, { type: 'input', query: 'x', pages })).toBe(CLOSED)
    expect(commandReducer(CLOSED, { type: 'move', by: 1 })).toBe(CLOSED)
    expect(commandReducer(CLOSED, { type: 'results', query: 'xx', pages, result })).toBe(CLOSED)
  })

  it('closing clears the query and the results', () => {
    expect(commandReducer(commandReducer(opened('عيّنة'), { type: 'results', query: 'عيّنة', pages, result }), { type: 'close' })).toEqual(CLOSED)
  })
})

describe('command box helpers', () => {
  it('sends the server at least two characters, trimmed and capped', () => {
    expect(remoteQuery(' a ')).toBeNull()
    expect(remoteQuery('')).toBeNull()
    expect(remoteQuery('  نور ')).toBe('نور')
    expect(remoteQuery('x'.repeat(300))).toHaveLength(100)
  })

  it('matches page labels case-insensitively and lists all for an empty query', () => {
    expect(matchPages('', pages)).toHaveLength(pages.length)
    expect(matchPages('الإعدادات', pages).map((item) => item.href)).toEqual(['#/settings'])
    expect(matchPages('no such page', pages)).toEqual([])
  })

  it('groups items in a fixed order with their flat index and drops empty groups', () => {
    const state = commandReducer(opened('عيّنة'), { type: 'results', query: 'عيّنة', pages, result })
    const groups = groupedItems(state.items)
    expect(groups.map((group) => group.group)).toEqual(['companies', 'users'])
    expect(groups.flatMap((group) => group.items.map((entry) => entry.index))).toEqual([0, 1, 2])
    expect(groupedItems([])).toEqual([])
  })

  it('recognises Ctrl+K and Cmd+K only', () => {
    const key = (over: Partial<{ key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }>) => ({ key: 'k', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...over })
    expect(isCommandShortcut(key({ ctrlKey: true }))).toBe(true)
    expect(isCommandShortcut(key({ metaKey: true, key: 'K' }))).toBe(true)
    expect(isCommandShortcut(key({}))).toBe(false)
    expect(isCommandShortcut(key({ ctrlKey: true, shiftKey: true }))).toBe(false)
    expect(isCommandShortcut(key({ ctrlKey: true, altKey: true }))).toBe(false)
    expect(isCommandShortcut(key({ ctrlKey: true, key: 'j' }))).toBe(false)
  })
})
