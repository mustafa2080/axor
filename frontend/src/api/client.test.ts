
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  api,
  apiDownload,
  ApiError,
  apiPage,
  logout,
  MAX_AUTO_RETRIES,
  MAX_AUTO_RETRY_WAIT_SECONDS,
  parseRetryAfter,
  REFRESH_LOCK_NAME,
  refreshSession,
  retryDelayMs,
  setSessionChangeHandler,
} from './client.ts'

// عميل الـ API مع ADR-0019 وADR-0020 وADR-0026: هيدر Idempotency-Key، وقراءة Retry-After،
// وإعادة محاولة القراءة بس (مرتين بالكتير، بانتظار متزايد) عند 503/504 أو انقطاع الشبكة (ADR-0043).

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })

const ok = (data: unknown) => json(200, { data })
const failure = (status: number, code: string, headers: Record<string, string> = {}) =>
  json(status, { error: { code, message: code } }, headers)

const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
  // من غير عشوائية: الانتظار = الأساس بالظبط، فالاختبارات تقدر تحسب الوقت.
  vi.spyOn(Math, 'random').mockReturnValue(0)
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  vi.useFakeTimers()
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const headersOf = (call: number) =>
  (fetchMock.mock.calls[call]?.[1]?.headers ?? {}) as Record<string, string>

describe('رد 200 مش مفهوم', () => {
  it.each([
    ['صفحة HTML (شبكة فندق)', () => new Response('<html>Sign in</html>', { status: 200, headers: { 'content-type': 'text/html' } })],
    ['كائن فاضي', () => json(200, {})],
    ['data = null', () => json(200, { data: null })],
  ])('%s = خطأ واضح، مش بيانات ناقصة توقّع الشاشة', async (_name, answer) => {
    fetchMock.mockImplementation(async () => answer())
    await expect(api('GET', '/x')).rejects.toMatchObject({ name: 'ApiError', code: 'BAD_RESPONSE' })
    await expect(apiPage('/x')).rejects.toMatchObject({ name: 'ApiError', code: 'BAD_RESPONSE' })
  })
})

describe('تنزيل ملف', () => {
  const file = (type: string) => new Response('a,b', { status: 200, headers: { 'content-type': type } })

  it('بيقبل ملف CSV بس: أي صفحة أو JSON مكانه خطأ، مش ملف تقرير مغلوط على جهاز المستخدم', async () => {
    fetchMock.mockResolvedValueOnce(file('text/csv; charset=utf-8'))
    await expect(apiDownload('/x.csv')).resolves.toMatchObject({ total: null, truncated: false })
    for (const type of ['text/html', 'application/json']) {
      fetchMock.mockResolvedValueOnce(file(type))
      await expect(apiDownload('/x.csv')).rejects.toMatchObject({ code: 'BAD_RESPONSE' })
    }
  })

  it('النت قطع في نص الملف = رسالة اتصال', async () => {
    const half = file('text/csv')
    vi.spyOn(half, 'blob').mockRejectedValue(new TypeError('network error'))
    fetchMock.mockResolvedValueOnce(half)
    await expect(apiDownload('/x.csv')).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
  })
})

describe('الخروج', () => {
  it('لو الخادم ما ردّش بيرمي خطأ، عشان الشاشة ما تقولش «خرجت» والجلسة لسه مفتوحة', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))
    await expect(logout()).resolves.toBeUndefined()
    fetchMock.mockResolvedValueOnce(json(502, null))
    await expect(logout()).rejects.toMatchObject({ status: 502 })
    fetchMock.mockResolvedValueOnce(new Response('<html>Sign in</html>', { status: 200 }))
    await expect(logout()).rejects.toMatchObject({ code: 'BAD_RESPONSE' })
  })
})

describe('parseRetryAfter', () => {
  it('بيقرا الثواني الرقمية بس', () => {
    expect(parseRetryAfter('5')).toBe(5)
    expect(parseRetryAfter(' 12 ')).toBe(12)
    expect(parseRetryAfter('0')).toBe(0)
  })

  it('أي صيغة تانية أو غايب = null', () => {
    expect(parseRetryAfter(null)).toBeNull()
    expect(parseRetryAfter('')).toBeNull()
    expect(parseRetryAfter('-3')).toBeNull()
    expect(parseRetryAfter('1.5')).toBeNull()
    expect(parseRetryAfter('Wed, 21 Oct 2026 07:28:00 GMT')).toBeNull()
    expect(parseRetryAfter('99999')).toBeNull()
  })
})

describe('Idempotency-Key', () => {
  it('بيتبعت كهيدر لما المفتاح موجود، ومش بيتبعت من غيره', async () => {
    fetchMock.mockResolvedValueOnce(ok({ id: 1 })).mockResolvedValueOnce(ok({ id: 2 }))
    await api('POST', '/x', { a: 1 }, { idempotencyKey: 'k'.repeat(32) })
    await api('POST', '/x', { a: 1 })
    expect(headersOf(0)['idempotency-key']).toBe('k'.repeat(32))
    expect(headersOf(1)['idempotency-key']).toBeUndefined()
  })

  it('نفس المفتاح بيتعاد لما الجلسة تتجدد بعد 401', async () => {
    fetchMock
      .mockResolvedValueOnce(failure(401, 'UNAUTHORIZED'))
      // /auth/refresh
      .mockResolvedValueOnce(
        ok({ accessToken: 't', accessTokenExpiresAt: 'x', user: { id: 'u' } }),
      )
      .mockResolvedValueOnce(ok({ id: 1 }))
    await api('POST', '/x', { a: 1 }, { idempotencyKey: 'a'.repeat(32) })
    expect(fetchMock.mock.calls[1]?.[0]).toContain('/auth/refresh')
    expect(headersOf(0)['idempotency-key']).toBe('a'.repeat(32))
    expect(headersOf(2)['idempotency-key']).toBe('a'.repeat(32))
  })
})

describe('ApiError.retryAfterSeconds', () => {
  it('بيتاخد من هيدر Retry-After', async () => {
    fetchMock.mockResolvedValueOnce(failure(409, 'IDEMPOTENCY_IN_PROGRESS', { 'retry-after': '2' }))
    const error = await api('POST', '/x', {}).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).retryAfterSeconds).toBe(2)
  })

  it('null لو الهيدر مش موجود', async () => {
    fetchMock.mockResolvedValueOnce(failure(500, 'INTERNAL_ERROR'))
    const error = await api('POST', '/x', {}).catch((caught: unknown) => caught)
    expect((error as ApiError).retryAfterSeconds).toBeNull()
  })
})

describe('إعادة محاولة القراءة (GET)', () => {
  it('GET بيتعاد مرة واحدة بعد Retry-After لما الرد 503', async () => {
    fetchMock
      .mockResolvedValueOnce(failure(503, 'SERVICE_BUSY', { 'retry-after': '5' }))
      .mockResolvedValueOnce(ok([1, 2]))
    const pending = api<number[]>('GET', '/admin/catalog')
    await vi.advanceTimersByTimeAsync(4_999)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    await expect(pending).resolves.toEqual([1, 2])
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('GET بيتعاد على 504 كمان', async () => {
    fetchMock
      .mockResolvedValueOnce(failure(504, 'REQUEST_TIMEOUT', { 'retry-after': '5' }))
      .mockResolvedValueOnce(ok('fine'))
    const pending = api<string>('GET', '/x')
    await vi.advanceTimersByTimeAsync(5_000)
    await expect(pending).resolves.toBe('fine')
  })

  it('إعادتين بالكتير بانتظار متضاعف، وبعدها الخطأ بيوصل زي ما هو', async () => {
    fetchMock.mockImplementation(async () => failure(503, 'SERVICE_BUSY', { 'retry-after': '2' }))
    const pending = api('GET', '/x').catch((caught: unknown) => caught)
    await vi.advanceTimersByTimeAsync(1_999)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1) // بعد 2 ثانية: الإعادة الأولى
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(3_999)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1) // بعد 4 ثواني كمان: الإعادة التانية والأخيرة
    const error = await pending
    expect((error as ApiError).code).toBe('SERVICE_BUSY')
    expect(fetchMock).toHaveBeenCalledTimes(1 + MAX_AUTO_RETRIES)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(fetchMock).toHaveBeenCalledTimes(1 + MAX_AUTO_RETRIES)
  })

  it('انقطاع الشبكة على قراءة بيتعاد (ثانية وبعدين ثانيتين) ويرجع لما الخادم يرجع', async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(ok('back'))
    const pending = api<string>('GET', '/x')
    await vi.advanceTimersByTimeAsync(1_000)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(2_000)
    await expect(pending).resolves.toBe('back')
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('انقطاع الشبكة على كتابة ما بيتعادش: النتيجة مجهولة', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const pending = api('POST', '/x', {}).catch((caught: unknown) => caught)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(((await pending) as ApiError).code).toBe('NETWORK_ERROR')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('503 بتاع قاعدة البيانات (SERVICE_UNAVAILABLE) بيتعاد زي المشغول', async () => {
    fetchMock
      .mockResolvedValueOnce(failure(503, 'SERVICE_UNAVAILABLE', { 'retry-after': '5' }))
      .mockResolvedValueOnce(ok('fine'))
    const pending = api<string>('GET', '/x')
    await vi.advanceTimersByTimeAsync(5_000)
    await expect(pending).resolves.toBe('fine')
  })

  it('retryDelayMs: بيتضاعف لحد السقف، والعشوائية بتزوّد بس (لحد 25%)', () => {
    expect(retryDelayMs(1000, 0, () => 0)).toBe(1000)
    expect(retryDelayMs(1000, 1, () => 0)).toBe(2000)
    expect(retryDelayMs(8000, 1, () => 0)).toBe(MAX_AUTO_RETRY_WAIT_SECONDS * 1000)
    expect(retryDelayMs(1000, 0, () => 1)).toBe(1250)
    expect(retryDelayMs(0, 0, () => 1)).toBe(0)
  })

  it('apiPage بيرجّع data و meta مع بعض', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { data: [1], meta: { nextCursor: 'c' } }))
    await expect(apiPage<number[], { nextCursor: string }>('/x')).resolves.toEqual({
      data: [1],
      meta: { nextCursor: 'c' },
    })
  })

  it('مفيش إعادة لو الانتظار المطلوب أطول من الحد', async () => {
    const wait = String(MAX_AUTO_RETRY_WAIT_SECONDS + 1)
    fetchMock.mockResolvedValueOnce(failure(503, 'SERVICE_BUSY', { 'retry-after': wait }))
    const error = await api('GET', '/x').catch((caught: unknown) => caught)
    expect((error as ApiError).status).toBe(503)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('مفيش إعادة لو مفيش Retry-After', async () => {
    fetchMock.mockResolvedValueOnce(failure(503, 'SERVICE_BUSY'))
    await expect(api('GET', '/x')).rejects.toBeInstanceOf(ApiError)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('مفيش إعادة لحالات تانية (500 و404)', async () => {
    fetchMock.mockResolvedValueOnce(failure(500, 'INTERNAL_ERROR', { 'retry-after': '1' }))
    await expect(api('GET', '/x')).rejects.toBeInstanceOf(ApiError)
    fetchMock.mockResolvedValueOnce(failure(404, 'NOT_FOUND', { 'retry-after': '1' }))
    await expect(api('GET', '/x')).rejects.toBeInstanceOf(ApiError)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it.each(['POST', 'PATCH', 'DELETE'])(
    'الكتابة (%s) ما بتتعادش تلقائياً أبداً: الـ 504 معناه نتيجة مجهولة',
    async (method) => {
      fetchMock.mockResolvedValueOnce(failure(504, 'REQUEST_TIMEOUT', { 'retry-after': '5' }))
      const pending = api(method, '/x', {}).catch((caught: unknown) => caught)
      await vi.advanceTimersByTimeAsync(60_000)
      expect(((await pending) as ApiError).status).toBe(504)
      expect(fetchMock).toHaveBeenCalledTimes(1)
    },
  )
})

describe('تبويب تاني بدّل الحساب أو خرج', () => {
  const as = (id: string) => ok({ accessToken: `token-${id}`, user: { id } })
  const changed = vi.fn()
  beforeEach(async () => {
    vi.stubGlobal('navigator', {})
    changed.mockReset()
    setSessionChangeHandler(changed)
    fetchMock.mockResolvedValueOnce(as('a'))
    await refreshSession()
    fetchMock.mockClear()
  })
  afterEach(() => setSessionChangeHandler(null))

  it('الكوكي بقى لمستخدم تاني: الطلب ما بيتعادش باسمه، والواجهة بتتبلّغ بالمستخدم الجديد', async () => {
    fetchMock.mockResolvedValueOnce(failure(401, 'UNAUTHORIZED')).mockResolvedValueOnce(as('b'))
    await expect(api('POST', '/admin/tenants/1/suspend', {})).rejects.toMatchObject({ status: 401 })
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      expect.stringContaining('/admin/tenants/1/suspend'),
      expect.stringContaining('/auth/refresh'),
    ])
    expect(changed).toHaveBeenCalledExactlyOnceWith({ id: 'b' })
  })

  it('طلبين طاروا مع بعض باسم القديم: ولا واحد بيتعاد، حتى اللي الـ 401 بتاعه وصل بعد التجديد', async () => {
    let late: (response: Response) => void = () => {}
    fetchMock
      .mockResolvedValueOnce(failure(401, 'UNAUTHORIZED'))
      .mockImplementationOnce(() => new Promise((resolve) => (late = resolve)))
      .mockImplementation(async () => as('b'))
    const first = api('DELETE', '/x').catch((error: unknown) => error)
    const second = api('DELETE', '/y').catch((error: unknown) => error)
    await first
    late(failure(401, 'UNAUTHORIZED'))
    await second
    expect(fetchMock.mock.calls.filter(([url]) => !String(url).includes('/auth/refresh'))).toHaveLength(2)
  })

  it('نفس المستخدم: الطلب بيتعاد عادي بالتوكن الجديد، ومفيش تبليغ', async () => {
    fetchMock.mockResolvedValueOnce(failure(401, 'UNAUTHORIZED')).mockResolvedValueOnce(as('a')).mockResolvedValueOnce(ok(1))
    await expect(api('POST', '/x', {})).resolves.toBe(1)
    expect(headersOf(2).authorization).toBe('Bearer token-a')
    expect(changed).not.toHaveBeenCalled()
  })

  it('مفيش جلسة خالص: الواجهة بتتبلّغ بـ null', async () => {
    fetchMock.mockResolvedValueOnce(failure(401, 'UNAUTHORIZED')).mockResolvedValueOnce(failure(401, 'UNAUTHORIZED'))
    await expect(api('GET', '/x')).rejects.toMatchObject({ status: 401 })
    expect(changed).toHaveBeenCalledExactlyOnceWith(null)
  })
})

describe('تجديد الجلسة: تبويب واحد في المرة، وإعادة آمنة بس', () => {
  const session = { accessToken: 'token-1', user: { id: 'u1' } }

  it('بيطلب القفل المشترك بين التبويبات قبل ما يبعت، والطلب بيتبعت جوه القفل', async () => {
    const order: string[] = []
    const request = vi.fn(async (_name: string, task: () => Promise<unknown>) => {
      order.push('lock-taken')
      const result = await task()
      order.push('lock-released')
      return result
    })
    vi.stubGlobal('navigator', { locks: { request } })
    fetchMock.mockImplementation(async () => {
      order.push('fetch')
      return ok(session)
    })
    await expect(refreshSession()).resolves.toEqual(session)
    expect(request).toHaveBeenCalledTimes(1)
    expect(request.mock.calls[0]?.[0]).toBe(REFRESH_LOCK_NAME)
    expect(order).toEqual(['lock-taken', 'fetch', 'lock-released'])
  })

  it('تبويب تاني ماسك القفل: الطلب ما بيتبعتش لحد ما القفل يتساب', async () => {
    let release: () => void = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    const request = vi.fn(async (_name: string, task: () => Promise<unknown>) => {
      await held
      return task()
    })
    vi.stubGlobal('navigator', { locks: { request } })
    fetchMock.mockResolvedValue(ok(session))
    const pending = refreshSession()
    await vi.advanceTimersByTimeAsync(5000)
    expect(fetchMock).not.toHaveBeenCalled()
    release()
    await expect(pending).resolves.toEqual(session)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('ندائين في نفس التبويب = طلب واحد وقفل واحد', async () => {
    const request = vi.fn((_name: string, task: () => Promise<unknown>) => task())
    vi.stubGlobal('navigator', { locks: { request } })
    fetchMock.mockResolvedValue(ok(session))
    const [first, second] = await Promise.all([refreshSession(), refreshSession()])
    expect(first).toEqual(session)
    expect(second).toEqual(session)
    expect(request).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('متصفح من غير Web Locks: بيكمل عادي', async () => {
    vi.stubGlobal('navigator', {})
    fetchMock.mockResolvedValue(ok(session))
    await expect(refreshSession()).resolves.toEqual(session)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('503 ومعاه Retry-After قصير: بيعيد لحد مرتين، والجلسة ترجع من غير ما المستخدم يبان خارج', async () => {
    vi.stubGlobal('navigator', {})
    fetchMock
      .mockResolvedValueOnce(failure(503, 'SERVICE_BUSY', { 'retry-after': '1' }))
      .mockResolvedValueOnce(failure(503, 'SERVICE_UNAVAILABLE', { 'retry-after': '1' }))
      .mockResolvedValueOnce(ok(session))
    const pending = refreshSession()
    await vi.advanceTimersByTimeAsync(1000)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(2000)
    await expect(pending).resolves.toEqual(session)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('503 من غير Retry-After، و504، وانقطاع الشبكة: مفيش إعادة (النتيجة مجهولة والتوكن ممكن يكون اتبدّل)', async () => {
    vi.stubGlobal('navigator', {})
    fetchMock.mockResolvedValueOnce(failure(503, 'SERVICE_UNAVAILABLE'))
    await expect(refreshSession()).rejects.toMatchObject({ status: 503 })
    fetchMock.mockResolvedValueOnce(failure(504, 'REQUEST_TIMEOUT', { 'retry-after': '1' }))
    await expect(refreshSession()).rejects.toMatchObject({ status: 504 })
    fetchMock.mockRejectedValueOnce(new TypeError('network'))
    await expect(refreshSession()).rejects.toMatchObject({ code: 'NETWORK_ERROR' })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('401: مفيش جلسة، بيرجع null من غير إعادة', async () => {
    vi.stubGlobal('navigator', {})
    fetchMock.mockResolvedValueOnce(failure(401, 'UNAUTHORIZED'))
    await expect(refreshSession()).resolves.toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
