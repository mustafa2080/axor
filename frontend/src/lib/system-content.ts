// وصف وصور كل نظام في صفحته العامة (`/systems/<كود>`). ده المكان الوحيد اللي بيتكتب فيه كلام عن النظام نفسه.
//
// فاضي عن قصد: الكتالوج العام فيه اسم النظام وأنشطته وباقاته بس، ومفيش وصف ولا لقطات شاشة اتسلّمت من المالك،
// فالصفحة ما بتخترعش حاجة. طول ما النظام مالوش مدخل هنا (أو مدخله فاضي) قسم «عن النظام» ما بيترسمش خالص.
//
// لما المالك يبعت الوصف واللقطات:
//   1. حط اللقطات تحت `frontend/public/images/systems/<كود>/` (WebP أو JPG أو PNG، من نفس الموقع بس).
//   2. ضيف مدخل بكود النظام بحروف صغيرة، زي المثال اللي تحت، واكتب المقاس الحقيقي لكل لقطة.
//
//   stark: {
//     description: ['فقرة أولى من كلام المالك.', 'فقرة تانية.'],
//     screenshots: [{ src: '/images/systems/stark/shipments.webp', alt: 'وصف اللي في اللقطة', width: 1440, height: 900 }],
//   },

export interface SystemScreenshot {
  /** مسار من نفس الموقع تحت `/images/systems/`. أي مسار تاني بيتجاهل (الـ CSP بتمنع صور من برّه). */
  src: string
  /** وصف عربي للي ظاهر في اللقطة. */
  alt: string
  width: number
  height: number
}

export interface SystemContent {
  /** فقرات الوصف، من كلام المالك. */
  description: readonly string[]
  screenshots: readonly SystemScreenshot[]
}

/** المحتوى لكل نظام بكوده. فاضي لحد ما المالك يسلّم الوصف واللقطات. */
export const SYSTEM_CONTENT: Readonly<Record<string, SystemContent>> = {}

const SCREENSHOT_SRC = /^\/images\/systems\/[a-z0-9][a-z0-9/_-]*\.(webp|jpg|png)$/

/** المحتوى الصالح بس: فقرات فيها كلام، ولقطات من المسار المسموح بمقاس ووصف. null = مفيش حاجة تتعرض. */
export function readSystemContent(entry: SystemContent | undefined): SystemContent | null {
  if (entry === undefined) return null
  const description = entry.description.map((paragraph) => paragraph.trim()).filter((paragraph) => paragraph !== '')
  const screenshots = entry.screenshots.filter(
    (shot) => SCREENSHOT_SRC.test(shot.src) && shot.alt.trim() !== '' && Number.isSafeInteger(shot.width) && shot.width > 0 && Number.isSafeInteger(shot.height) && shot.height > 0,
  )
  return description.length === 0 && screenshots.length === 0 ? null : { description, screenshots }
}

export function systemContent(code: string): SystemContent | null {
  return readSystemContent(Object.hasOwn(SYSTEM_CONTENT, code) ? SYSTEM_CONTENT[code] : undefined)
}
