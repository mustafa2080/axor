// الظهور مع التمرير (ADR-0057، المرجع docs/design/ai-navy-direction.md «Motion»).
// القاعدة: المحتوى عمره ما يستخبى مستني JavaScript. الـ HTML المتولّد مقدماً ظاهر كله؛ السكربت ده بيسلّح الظهور
// بعد ما يشتغل بس (`html.reveal-on`)، وللعناصر اللي تحت أول شاشة بس، ومع «تقليل الحركة» ما بيعملش حاجة.
//
// الاستخدام: حط `data-reveal` على القسم، ونادي `initReveal()` من useEffect في الصفحة (بعد الـ hydration)،
// ورجّع دالة التنضيف. الحالة بتتكتب في `data-reveal-state` (pending ثم shown) والشكل في motifs.css.

export const REVEAL_ATTRIBUTE = 'data-reveal'
export const REVEAL_STATE_ATTRIBUTE = 'data-reveal-state'
export const REVEAL_ROOT_CLASS = 'reveal-on'

export type RevealState = 'pending' | 'shown'

/** الظهور بيتسلّح بس لو المتصفح بيدعم المراقبة والمستخدم ما طلبش تقليل الحركة. */
export function shouldArmReveal(env: { reducedMotion: boolean; hasObserver: boolean }): boolean {
  return env.hasObserver && !env.reducedMotion
}

/**
 * العنصر «تحت أول شاشة» لو حافته العليا عند آخر الشاشة أو بعدها. أي عنصر ظاهر منه حتى جزء في أول شاشة بيفضل
 * ظاهر (مفيش وميض في اللي الزائر شايفه). قيم غير صالحة (NaN، ارتفاع صفر) = مش تحت الشاشة، فيفضل ظاهر.
 */
export function isBelowFirstViewport(top: number, viewportHeight: number): boolean {
  if (!Number.isFinite(top) || !Number.isFinite(viewportHeight) || viewportHeight <= 0) return false
  return top >= viewportHeight
}

/** بيقسم العناصر: اللي هتستخبى لحد ما تدخل الشاشة (`pending`) واللي هتفضل ظاهرة زي ما هي (`visible`). */
export function partitionForReveal<T>(items: ReadonlyArray<{ item: T; top: number }>, viewportHeight: number): { pending: T[]; visible: T[] } {
  const pending: T[] = []
  const visible: T[] = []
  for (const { item, top } of items) (isBelowFirstViewport(top, viewportHeight) ? pending : visible).push(item)
  return { pending, visible }
}

/**
 * بيسلّح الظهور للعناصر اللي عليها `data-reveal` جوه `root`. بيرجّع دالة تنضيف بترجّع كل حاجة ظاهرة.
 * آمن يتنادى في أي بيئة: من غير window أو من غير IntersectionObserver أو مع تقليل الحركة ما بيعملش حاجة.
 */
export function initReveal(root?: ParentNode): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {}
  const armed = shouldArmReveal({
    reducedMotion: typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    hasObserver: typeof IntersectionObserver === 'function',
  })
  if (!armed) return () => {}
  const scope = root ?? document
  const elements = [...scope.querySelectorAll<HTMLElement>(`[${REVEAL_ATTRIBUTE}]`)]
  const { pending } = partitionForReveal(
    elements.map((item) => ({ item, top: item.getBoundingClientRect().top })),
    window.innerHeight,
  )
  if (pending.length === 0) return () => {}
  const setState = (element: HTMLElement, state: RevealState) => element.setAttribute(REVEAL_STATE_ATTRIBUTE, state)
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        setState(entry.target as HTMLElement, 'shown')
        observer.unobserve(entry.target)
      }
    },
    { rootMargin: '0px 0px -10% 0px' },
  )
  for (const element of pending) {
    setState(element, 'pending')
    observer.observe(element)
  }
  document.documentElement.classList.add(REVEAL_ROOT_CLASS)
  return () => {
    observer.disconnect()
    for (const element of pending) element.removeAttribute(REVEAL_STATE_ATTRIBUTE)
  }
}
