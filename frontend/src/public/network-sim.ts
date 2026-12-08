// محاكاة شبكة الهيرو (ADR-0057، المرجع قسم 5): نقط بتتحرك ببطء ومتوصلة بخطوط بتبهت مع المسافة. نقية من غير
// DOM ولا canvas عشان تتختبر؛ الرسم في `network-canvas.ts`. الإحداثيات نسبية (0..1) فالمقاس ما يأثرش عليها.

export interface NetNode {
  x: number
  y: number
  /** السرعة بنسبة من عرض/ارتفاع المساحة في الثانية. */
  vx: number
  vy: number
}

export interface NetLink {
  a: number
  b: number
  /** 1 للنقطتين المتلاصقتين، وبيقرّب للصفر عند أقصى مسافة. */
  strength: number
}

/** أقصى عدد نقط (الشاشات الكبيرة) وأقله (الموبايل): الرسم O(n²) فالعدد لازم يفضل صغير. */
export const NODE_LIMITS = { min: 14, max: 56 } as const
/** أقصى معدل رسم: 30 إطار في الثانية كفاية لحركة بطيئة، ونص شغل 60. */
export const FRAME_MS = 1000 / 30
/** أطول خطوة زمنية للمحاكاة: بعد وقفة طويلة (تبويب مخفي) النقط ما تنطّش. */
export const MAX_STEP_SECONDS = 0.1
/** أقصى مسافة للوصل بين نقطتين (بالبكسل) وأقصى إزاحة مع حركة المؤشر. */
export const LINK_DISTANCE = 150
export const PARALLAX_PX = 14

/** عدد النقط حسب مساحة المكان: نقطة لكل ~22 ألف بكسل مربع، بين الحدين. */
export function nodeCountFor(width: number, height: number): number {
  const area = Math.max(0, width) * Math.max(0, height)
  if (!Number.isFinite(area)) return NODE_LIMITS.min
  return Math.min(NODE_LIMITS.max, Math.max(NODE_LIMITS.min, Math.round(area / 22_000)))
}

/** نقط بمواضع وسرعات من `random` (بيرجّع 0..1)؛ الاختبار بيبعت مولّد ثابت. */
export function createNodes(count: number, random: () => number): NetNode[] {
  return Array.from({ length: Math.max(0, Math.floor(count)) }, () => ({
    x: random(),
    y: random(),
    vx: (random() - 0.5) * 0.024,
    vy: (random() - 0.5) * 0.024,
  }))
}

/**
 * خطوة واحدة: كل نقطة بتتحرك بسرعتها، ولما توصل حافة بترتد. بترجّع مصفوفة جديدة (المدخل ما بيتغيرش)،
 * والنتيجة دايماً جوه 0..1 مهما كانت الخطوة.
 */
export function stepNodes(nodes: readonly NetNode[], seconds: number): NetNode[] {
  const dt = Number.isFinite(seconds) ? Math.min(Math.max(seconds, 0), MAX_STEP_SECONDS) : 0
  return nodes.map((node) => {
    let { x, y, vx, vy } = node
    x += vx * dt
    y += vy * dt
    if (x < 0 || x > 1) {
      vx = -vx
      x = Math.min(1, Math.max(0, x))
    }
    if (y < 0 || y > 1) {
      vy = -vy
      y = Math.min(1, Math.max(0, y))
    }
    return { x, y, vx, vy }
  })
}

/** الخطوط بين كل نقطتين أقرب من `maxDistance` بكسل في مساحة `width`×`height`. */
export function linksOf(nodes: readonly NetNode[], width: number, height: number, maxDistance: number = LINK_DISTANCE): NetLink[] {
  const out: NetLink[] = []
  if (!(maxDistance > 0)) return out
  for (let a = 0; a < nodes.length; a += 1) {
    for (let b = a + 1; b < nodes.length; b += 1) {
      const first = nodes[a]
      const second = nodes[b]
      if (first === undefined || second === undefined) continue
      const distance = Math.hypot((first.x - second.x) * width, (first.y - second.y) * height)
      if (distance < maxDistance) out.push({ a, b, strength: 1 - distance / maxDistance })
    }
  }
  return out
}

/** هل وقت إطار جديد جه؟ (تحديد معدل الرسم). */
export function frameDue(now: number, last: number, frameMs: number = FRAME_MS): boolean {
  return now - last >= frameMs
}

/** إزاحة المؤشر: موضعه النسبي (0..1) بيتحوّل لإزاحة بين −max و+max، والقيم الغريبة = صفر. */
export function parallaxOffset(pointer: number, max: number = PARALLAX_PX): number {
  if (!Number.isFinite(pointer)) return 0
  return (Math.min(1, Math.max(0, pointer)) - 0.5) * 2 * max
}

/** مقاس مساحة الرسم بالبكسل الفعلي: نسبة البكسل بحد أقصى 2. */
export function backingSize(cssWidth: number, cssHeight: number, devicePixelRatio: number): { width: number; height: number; ratio: number } {
  const ratio = Math.min(2, Math.max(1, Number.isFinite(devicePixelRatio) ? devicePixelRatio : 1))
  return { width: Math.max(1, Math.round(cssWidth * ratio)), height: Math.max(1, Math.round(cssHeight * ratio)), ratio }
}
