import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadPart, MissingPartError } from './load-part.ts'

const reload = vi.fn()
const answers = vi.fn<typeof fetch>()
const missing = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module'))

beforeEach(() => {
  const kept = new Map<string, string>()
  reload.mockReset()
  answers.mockReset().mockResolvedValue(new Response(null, { status: 200 }))
  vi.useFakeTimers()
  vi.stubGlobal('fetch', answers)
  vi.stubGlobal('window', { location: { pathname: '/app', reload } })
  vi.stubGlobal('sessionStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value) })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('loadPart', () => {
  it('returns the part, and touches nothing when it loads', async () => {
    await expect(loadPart(async () => 'part')).resolves.toBe('part')
    expect(answers).not.toHaveBeenCalled()
  })

  it('a new version of the site took the old file away: loads the page again, once', async () => {
    void loadPart(missing)
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    // The page came back and the file is still missing: the error page, not an endless loop.
    await expect(loadPart(missing)).rejects.toBeInstanceOf(MissingPartError)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['the network is down', () => answers.mockRejectedValue(new TypeError('Failed to fetch'))],
    ['the server is down', () => answers.mockResolvedValue(new Response(null, { status: 502 }))],
    ['the browser blocks storage', () => vi.stubGlobal('sessionStorage', { getItem: () => { throw new Error('blocked') } })],
  ])('does not reload when %s', async (_name, arrange) => {
    arrange()
    await expect(loadPart(missing)).rejects.toBeInstanceOf(MissingPartError)
    expect(reload).not.toHaveBeenCalled()
  })
})
