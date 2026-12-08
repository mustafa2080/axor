// عقد مجسّم المرشد (docs/brand/README.md، «3D guide model»): دوال نقية من غير three ولا DOM عشان تتختبر
// وتتحمّل في أي مكان من غير ما تسحب مكتبة الـ 3D.

/** المجسّم الأساسي اللي بنبنيه بالكود (scripts/build-robot.mjs). */
export const DEFAULT_MODEL_URL = '/models/guide-robot.glb'

/** أقصى حجم للملف المرفوع مع المشروع (اختبار بيتأكد). */
export const MAX_MODEL_BYTES = 3 * 1024 * 1024

export const CLIP_NAMES = ['idle', 'wave', 'point', 'raise', 'talk', 'react'] as const
export type ClipName = (typeof CLIP_NAMES)[number]

/** الحركات اللي بتتعاد في حلقة؛ الباقي بيتلعب مرة واحدة. */
export const LOOPING_CLIPS: readonly ClipName[] = ['idle', 'talk']
/** الحركات اللي بتقف على آخر وضع (الإشارة على جنبه، والإشارة لفوق) لحد ما حركة تانية تتطلب. */
export const HOLDING_CLIPS: readonly ClipName[] = ['point', 'raise']

/** العُقد الاختيارية اللي وقت التشغيل بيدوّر عليها بالاسم. */
export const NODE_NAMES = { head: 'Head', eyes: ['EyeL', 'EyeR'], breath: 'Breath' } as const

const MODEL_PATH = /^\/models\/[A-Za-z0-9][A-Za-z0-9_-]*(\.[A-Za-z0-9_-]+)*\.glb$/

/** مسار من نفس الموقع تحت `/models/` وآخره `.glb` بس: مفيش روابط خارجية ولا `..` ولا query. */
export function isValidModelUrl(url: unknown): url is string {
  return typeof url === 'string' && url.length <= 200 && MODEL_PATH.test(url)
}

/** المسار لو سليم، وإلا المجسّم الأساسي. */
export function safeModelUrl(url: unknown): string {
  return isValidModelUrl(url) ? url : DEFAULT_MODEL_URL
}

/**
 * الحركة اللي هتتلعب فعلاً: المطلوبة لو المجسّم فيها، وإلا `idle`، وإلا null (المجسّم من غير حركات:
 * وقت التشغيل بيعمل طفو خفيف بالكود).
 */
export function resolveClip(requested: string, available: readonly string[]): string | null {
  if (available.includes(requested)) return requested
  return available.includes('idle') ? 'idle' : null
}

export type PlayMode = 'loop' | 'hold' | 'once'

export function playModeOf(clip: string): PlayMode {
  if ((LOOPING_CLIPS as readonly string[]).includes(clip)) return 'loop'
  if ((HOLDING_CLIPS as readonly string[]).includes(clip)) return 'hold'
  return 'once'
}

/** وضعية الصورة الثابتة ← الحركة المقابلة في المجسّم. */
export const POSE_CLIP = { welcome: 'wave', pointing: 'point', explaining: 'talk', thinking: 'idle' } as const satisfies Record<string, ClipName>

/** الحجم بعد التطبيع: المجسّم بيتظبط على ارتفاع ثابت أياً كان مقاسه الأصلي. */
export function normalizedScale(height: number, target: number): number {
  return Number.isFinite(height) && height > 0 ? target / height : 1
}
