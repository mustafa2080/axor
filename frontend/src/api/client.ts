// عميل الـ API. الـ access token في الذاكرة بس (مش localStorage)، والـ refresh token في كوكي
// HttpOnly بيتبعت لوحده. الطلبات بتروح على /api/v1 (نفس الأصل، Vite بيعمل proxy في التطوير).

import type { MfaChallenge, SessionUser } from '@axor/contracts'

const BASE = '/api/v1'

// شكل المستخدم متعرّف في packages/contracts ومشترك مع الخادم (ADR-0045).
export type { MfaChallenge, SessionUser }

export interface Session {
  accessToken: string
  accessTokenExpiresAt: string
  user: SessionUser
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details: unknown
  /** من هيدر Retry-After لو الخادم بعته (بالثواني)، وإلا null. */
  readonly retryAfterSeconds: number | null

  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown,
    retryAfterSeconds: number | null = null,
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
    this.retryAfterSeconds = retryAfterSeconds
  }
}

/** خيارات طلب اختيارية. idempotencyKey بيتبعت كهيدر `Idempotency-Key` (ADR-0026). */
export interface RequestOptions {
  idempotencyKey?: string | undefined
}

/** ثواني من هيدر Retry-After. الصيغة الرقمية بس (الخادم بيبعتها كده)، وأي حاجة تانية = null. */
export function parseRetryAfter(value: string | null): number | null {
  if (value === null || !/^\d{1,4}$/.test(value.trim())) return null
  return Number(value.trim())
}

let accessToken: string | null = null
let refreshing: Promise<Session | null> | null = null
/** صاحب الـ access token الحالي. */
let sessionUserId: string | null = null
let onSessionChange: ((user: SessionUser | null) => void) | null = null

/**
 * بيتنده لما الطلب يكتشف إن الجلسة ما بقتش بتاعة صاحب الشاشة: null = انتهت خالص (شاشة الدخول)، أو
 * المستخدم التاني اللي دخل من تبويب تاني بنفس الكوكي.
 */
export function setSessionChangeHandler(handler: ((user: SessionUser | null) => void) | null): void {
  onSessionChange = handler
}

function keep(session: Session): Session {
  accessToken = session.accessToken
  sessionUserId = session.user.id
  return session
}

interface ErrorBody {
  error?: { code?: string; message?: string; details?: unknown }
}

async function rawRequest(
  method: string,
  path: string,
  body?: unknown,
  options: RequestOptions = {},
): Promise<unknown> {
  const headers: Record<string, string> = {}
  // ملف (رفع صورة، ADR-0060) بيتبعت زي ما هو بنوعه؛ أي حاجة تانية JSON.
  const isFile = body instanceof Blob
  if (body !== undefined) headers['content-type'] = isFile ? body.type : 'application/json'
  if (accessToken !== null) headers.authorization = `Bearer ${accessToken}`
  if (options.idempotencyKey !== undefined) headers['idempotency-key'] = options.idempotencyKey

  let response: Response
  try {
    response = await fetch(BASE + path, {
      method,
      headers,
      body: body === undefined ? undefined : isFile ? body : JSON.stringify(body),
      credentials: 'same-origin',
    })
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'تعذّر الاتصال')
  }
  if (response.status === 204) return undefined

  const payload: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const error = (payload as ErrorBody | null)?.error
    throw new ApiError(
      response.status,
      error?.code ?? 'UNKNOWN',
      error?.message ?? `HTTP ${response.status}`,
      error?.details,
      parseRetryAfter(response.headers.get('retry-after')),
    )
  }
  // 202 بس اللي ممكن ييجي من غير محتوى. غيره من غير JSON مش من الخادم بتاعنا (صفحة شبكة فندق)، والعملية ما اتنفذتش.
  if (payload === null && response.status !== 202) throw badResponse()
  return payload
}

const badResponse = () => new ApiError(200, 'BAD_RESPONSE', 'رد غير مفهوم')

/**
 * الرد 200 من غير `data` مش من الخادم بتاعنا (صفحة شبكة فندق، بروكسي) أو من إصدار تاني: خطأ ليه رسالة وإعادة
 * محاولة زي غيره. من غير الفحص ده الشاشة كانت بترسم بيانات مش موجودة وتقع كلها.
 */
function unwrap<T>(payload: unknown): T {
  const data = (payload as { data?: T } | null | undefined)?.data
  if (data === undefined || data === null) throw badResponse()
  return data
}

/** كلمة السر صح: يا جلسة جاهزة، يا تذكرة لخطوة الكود لموظف المنصة اللي مفعّل التحقق بخطوتين (ADR-0064). */
export async function login(email: string, password: string): Promise<Session | MfaChallenge> {
  const answer = unwrap<Session | MfaChallenge>(await rawRequest('POST', '/auth/login', { email, password }))
  return 'mfaRequired' in answer ? answer : keep(answer)
}

/** الخطوة التانية من الدخول: التذكرة ومعاها كود التطبيق أو كود استرجاع. */
export async function verifyMfa(mfaToken: string, code: string): Promise<Session> {
  return keep(unwrap<Session>(await rawRequest('POST', '/auth/mfa/verify', { mfaToken, code })))
}

/** تسجيل شركة جديدة + مالكها. الخادم بيفتح جلسة جاهزة (نفس شكل الدخول). */
export async function registerCompany(input: {
  companyName: string
  email: string
  password: string
}): Promise<Session> {
  return keep(unwrap<Session>(await rawRequest('POST', '/auth/register', input)))
}

/** الانضمام لشركة برابط دعوة: الخادم بيفتح جلسة جاهزة (ADR-0066). */
export async function acceptInvitation(input: { token: string; password: string; fullName: string | null }): Promise<Session> {
  return keep(unwrap<Session>(await rawRequest('POST', '/auth/invitation/accept', input)))
}

/** اسم القفل المشترك بين كل تبويبات الموقع (Web Locks API) لتجديد الجلسة. */
export const REFRESH_LOCK_NAME = 'axor-auth-refresh'

/**
 * بيشغّل `task` وهو ماسك قفل مشترك بين تبويبات نفس الموقع (ADR-0045). من غيره، تبويبين الـ access
 * token بتاعهم خلص في نفس اللحظة (أو متصفح رجّع تبويبين بعد إعادة فتحه) بيبعتوا نفس كوكي الـ
 * refresh مع بعض، والخادم بيعتبر التاني إعادة استخدام لتوكن مسروق ويقفل الجلسة كلها: الاتنين
 * يخرجوا. بالقفل، التاني بيستنى الأول يخلص وبعدين يبعت الكوكي الجديد اللي المتصفح حفظه.
 * متصفح قديم من غير Web Locks بيكمل زي الأول (طلب واحد لكل تبويب).
 */
function withRefreshLock<T>(task: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  if (locks === undefined || typeof locks.request !== 'function') return task()
  return locks.request(REFRESH_LOCK_NAME, task) as Promise<T>
}

/**
 * طلب التجديد نفسه. بيتعاد مرتين بالكتير في حالة واحدة بس: 503 ومعاه Retry-After قصير، ودي الخادم
 * بيبعتها لما يرفض الطلب قبل ما يعمل أي حاجة (مشغول، أو قاعدة البيانات واقعة والطلب ما وصلهاش)،
 * فالكوكي لسه زي ما هو والإعادة آمنة. انقطاع الشبكة أو 504 لأ: ممكن الخادم يكون بدّل التوكن والرد
 * ضاع، وإعادة الكوكي القديم ساعتها تقفل الجلسة. من غير الإعادة دي، ضغط لحظة فتح الصفحة كان
 * بيظهّر المستخدم كأنه خرج وهو لسه جلسته سليمة.
 */
async function requestRefresh(): Promise<unknown> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await rawRequest('POST', '/auth/refresh')
    } catch (error) {
      const safeToRepeat =
        error instanceof ApiError &&
        error.status === 503 &&
        error.retryAfterSeconds !== null &&
        error.retryAfterSeconds <= MAX_AUTO_RETRY_WAIT_SECONDS
      if (!safeToRepeat || attempt >= MAX_AUTO_RETRIES) throw error
      await new Promise((resolve) =>
        setTimeout(resolve, retryDelayMs(error.retryAfterSeconds! * 1000, attempt)),
      )
    }
  }
}

/**
 * بيجدد الجلسة من كوكي الـ refresh. طلب واحد بس في نفس الوقت: جوه التبويب (React StrictMode بينده
 * مرتين) بوعد واحد مشترك، وبين التبويبات بقفل مشترك، لأن الـ refresh token بيتغير مع كل استخدام
 * وطلبين متوازيين بنفس التوكن = كشف إعادة استخدام وقفل الجلسة.
 * بيرجع null لو مفيش جلسة صالحة.
 */
export function refreshSession(): Promise<Session | null> {
  refreshing ??= (async () => {
    try {
      return keep(unwrap<Session>(await withRefreshLock(requestRefresh)))
    } catch (error) {
      accessToken = null
      if (error instanceof ApiError && error.status === 401) return null
      throw error
    }
  })().finally(() => {
    refreshing = null
  })
  return refreshing
}

/** لو الطلب فشل، كوكي الجلسة لسه شغّال على الجهاز ده: الخطأ بيطلع عشان المستخدم ما يفتكرش إنه خرج. */
export async function logout(): Promise<void> {
  await rawRequest('POST', '/auth/logout')
  accessToken = null
}

/** تعديل اسم الشخص لنفسه (PATCH /auth/me). null بيمسح الاسم. بيرجع بيانات المستخدم المحدّثة. */
export function updateProfile(fullName: string | null): Promise<SessionUser> {
  return api<SessionUser>('PATCH', '/auth/me', { fullName })
}

/** أقصى انتظار بنقبله قبل إعادة محاولة GET تلقائياً. أكتر من كده بنسيب القرار للمستخدم. */
export const MAX_AUTO_RETRY_WAIT_SECONDS = 10
/** أقصى عدد إعادات تلقائية لطلب قراءة واحد (يعني 3 محاولات بالكتير). */
export const MAX_AUTO_RETRIES = 2
/** أول انتظار لما الشبكة نفسها تفشل (مفيش رد ومفيش Retry-After)، وبيتضاعف في المحاولة التانية. */
export const NETWORK_RETRY_BASE_MS = 1000

/**
 * الانتظار قبل الإعادة رقم `attempt` (0 = الأولى): الأساس بيتضاعف كل مرة (backoff) لحد السقف،
 * وفوقه لحد 25% عشوائي (jitter) عشان المتصفحات ما ترجعش كلها في نفس اللحظة بعد عطل. الانتظار
 * عمره ما بيقل عن اللي الخادم طلبه في Retry-After.
 */
export function retryDelayMs(baseMs: number, attempt: number, random: () => number = Math.random): number {
  const grown = Math.min(baseMs * 2 ** attempt, MAX_AUTO_RETRY_WAIT_SECONDS * 1000)
  return Math.round(grown * (1 + 0.25 * random()))
}

/**
 * إعادة محاولة لطلبات القراءة (GET) بس، مرتين بالكتير، في حالتين (ADR-0019، ADR-0020، ADR-0043):
 * - الخادم قال 503 أو 504 ومعاه Retry-After قصير (الخادم بيبعت الهيدر ده لما الإعادة آمنة)؛
 * - الشبكة فشلت من غير رد خالص (الخادم بيعيد التشغيل، أو النت قطع لحظة).
 * الكتابة ما بتتعادش هنا أبداً: الـ 504 أو انقطاع الشبكة على كتابة معناه إن نتيجتها مجهولة،
 * والإعادة الآمنة لها بتتم بمفتاح Idempotency-Key من الشاشة.
 */
async function send(
  method: string,
  path: string,
  body: unknown,
  options: RequestOptions,
): Promise<unknown> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await rawRequest(method, path, body, options)
    } catch (error) {
      if (method !== 'GET' || !(error instanceof ApiError) || attempt >= MAX_AUTO_RETRIES) throw error
      let baseMs: number
      if (error.code === 'NETWORK_ERROR') {
        baseMs = NETWORK_RETRY_BASE_MS
      } else if (
        (error.status === 503 || error.status === 504) &&
        error.retryAfterSeconds !== null &&
        error.retryAfterSeconds <= MAX_AUTO_RETRY_WAIT_SECONDS
      ) {
        baseMs = error.retryAfterSeconds * 1000
      } else {
        throw error
      }
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs(baseMs, attempt)))
    }
  }
}

/**
 * طلب موثّق. لو رجع 401 بيجدد الجلسة مرة واحدة ويعيد الطلب، ولو مفيش جلسة بيرجّع لشاشة الدخول.
 * كوكي الـ refresh مشترك بين التبويبات: لو مستخدم تاني دخل من تبويب تاني، التجديد بيرجّع جلسته هو.
 * ساعتها الطلب ما بيتعادش، لأنه اتكتب باسم الأول وهيتنفذ ويتسجّل باسم التاني.
 */
async function withRenewal<T>(request: () => Promise<T>): Promise<T> {
  const sentBy = sessionUserId
  try {
    return await request()
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error
    const session = await refreshSession()
    if (session === null || (sentBy !== null && session.user.id !== sentBy)) {
      onSessionChange?.(session?.user ?? null)
      throw error
    }
    return request()
  }
}

// نفس المفتاح في إعادة المحاولة بعد تجديد الجلسة: لو الطلب الأول وصل فعلاً الخادم هيرجّع رده.
const authed = (method: string, path: string, body: unknown, options: RequestOptions): Promise<unknown> =>
  withRenewal(() => send(method, path, body, options))

/** طلب موثّق بيرجّع `data` من الرد. */
export async function api<T>(
  method: string,
  path: string,
  body?: unknown,
  options: RequestOptions = {},
): Promise<T> {
  return unwrap<T>(await authed(method, path, body, options))
}

/** طلب قراءة موثّق بيرجّع `data` و`meta` مع بعض (القوائم اللي بتتقلّب بمؤشر `nextCursor`). */
export async function apiPage<T, M>(path: string): Promise<{ data: T; meta: M }> {
  const payload = await authed('GET', path, undefined, {})
  const data = unwrap<T>(payload)
  return { data, meta: (payload as { meta: M }).meta }
}

export interface DownloadedFile {
  blob: Blob
  /** عدد الصفوف الكلي من هيدر `x-export-total`، أو null لو الخادم ما بعتوش. */
  total: number | null
  /** الملف اتقطع عند حد التصدير (`x-export-truncated: true`). */
  truncated: boolean
}

async function rawDownload(path: string): Promise<DownloadedFile> {
  const headers: Record<string, string> = {}
  if (accessToken !== null) headers.authorization = `Bearer ${accessToken}`
  let response: Response
  try {
    response = await fetch(BASE + path, { method: 'GET', headers, credentials: 'same-origin' })
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'تعذّر الاتصال')
  }
  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null)
    const error = (payload as ErrorBody | null)?.error
    throw new ApiError(
      response.status,
      error?.code ?? 'UNKNOWN',
      error?.message ?? `HTTP ${response.status}`,
      error?.details,
      parseRetryAfter(response.headers.get('retry-after')),
    )
  }
  // صفحة شبكة فندق بترد 200 برضه: من غير الفحص ده كانت بتنزل للمستخدم على إنها ملف التقرير.
  if (response.headers.get('content-type')?.startsWith('text/csv') !== true) throw badResponse()
  const blob = await response.blob().catch(() => {
    throw new ApiError(0, 'NETWORK_ERROR', 'تعذّر الاتصال')
  })
  const total = Number(response.headers.get('x-export-total') ?? '')
  return {
    blob,
    total: response.headers.get('x-export-total') !== null && Number.isInteger(total) && total >= 0 ? total : null,
    truncated: response.headers.get('x-export-truncated') === 'true',
  }
}

/**
 * تنزيل ملف موثّق (تصدير CSV). من غير إعادة تلقائية: كل تصدير بيتسجّل في سجل التدقيق. الـ 401 بس بيجدد
 * الجلسة مرة ويعيد، زي باقي الطلبات.
 */
export const apiDownload = (path: string): Promise<DownloadedFile> => withRenewal(() => rawDownload(path))

/** طلب موثّق ردّه من غير محتوى (204 أو 202)، فمفيش `data` نقراها. */
export async function apiVoid(method: string, path: string, body?: unknown): Promise<void> {
  await authed(method, path, body, {})
}

/**
 * تغيير كلمة السر. الخادم بيقفل كل الجلسات التانية وبيرجّع جلسة جديدة للجهاز ده (ADR-0004 §14)،
 * فالـ access token بيتبدّل هنا زي الدخول.
 */
export async function changePassword(currentPassword: string, newPassword: string): Promise<Session> {
  const session = unwrap<Session>(await authed('POST', '/auth/change-password', { currentPassword, newPassword }, {}))
  accessToken = session.accessToken
  return session
}

/**
 * طلب من غير جلسة (زائر): نسيت كلمة السر، وتأكيد روابط البريد. مفيش تجديد جلسة ولا رجوع لشاشة الدخول،
 * والرد من غير محتوى.
 */
export async function publicVoid(method: string, path: string, body?: unknown): Promise<void> {
  await rawRequest(method, path, body)
}

/** زي `publicVoid` بس بيرجّع `data` من الرد. */
export async function publicData<T>(method: string, path: string, body?: unknown): Promise<T> {
  return unwrap<T>(await rawRequest(method, path, body))
}
