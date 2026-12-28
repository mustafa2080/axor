// تحميل جزء من الموقع وقت الحاجة (لوحة الإدارة، لوحة الشركة، عالم AXOR).
// لما نسخة جديدة تتنشر والصفحة مفتوحة، ملف الجزء القديم ما بيبقاش موجود، والحل الوحيد تحميل الصفحة من جديد.

const RELOADED_AT = 'axor-part-reload'
/** إعادة تحميل تلقائية واحدة بالكتير في المدة دي، عشان ملف ناقص فعلاً ما يعملش دوران من غير نهاية. */
const RELOAD_EVERY_MS = 60_000

export class MissingPartError extends Error {
  override name = 'MissingPartError'
}

/** أول فشل قريب؟ لو المتصفح مانع التخزين مفيش طريقة نعرف، فالإجابة لأ والمستخدم بيقرر. */
function firstFailure(): boolean {
  try {
    const now = Date.now()
    if (now - Number(sessionStorage.getItem(RELOADED_AT) ?? 0) < RELOAD_EVERY_MS) return false
    sessionStorage.setItem(RELOADED_AT, String(now))
    return true
  } catch {
    return false
  }
}

/** الموقع نفسه واصل؟ من غيره إعادة التحميل بتبدّل صفحتنا بصفحة خطأ المتصفح. */
const siteAnswers = () =>
  fetch(window.location.pathname, { method: 'HEAD', cache: 'no-store' }).then(
    (response) => response.ok,
    () => false,
  )

export async function loadPart<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load()
  } catch (cause) {
    if ((await siteAnswers()) && firstFailure()) {
      window.location.reload()
      return new Promise<T>(() => undefined)
    }
    throw new MissingPartError('a part of the page did not load', { cause })
  }
}
