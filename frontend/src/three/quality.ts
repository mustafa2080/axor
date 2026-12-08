// مستوى جودة المشهد والحارس بتاع معدل الإطارات: دوال نقية (من غير three ولا DOM).

/** still = من غير 3D خالص (الصورة الثابتة)، low = مشهد أخف، high = المشهد الكامل. */
export type Tier = 'still' | 'low' | 'high'

export interface DeviceEnv {
  webgl: boolean
  saveData: boolean
  /** `navigator.hardwareConcurrency` لو متاح. */
  cores: number | undefined
  /** `navigator.deviceMemory` (جيجا) لو متاح. */
  memory: number | undefined
  /** عرض الشاشة بالـ CSS px. */
  width: number
  /** الزائر قافل الـ 3D بنفسه (`?3d=off`). */
  off: boolean
}

export function pickTier(env: DeviceEnv): Tier {
  if (!env.webgl || env.off || env.saveData) return 'still'
  if (env.cores !== undefined && env.cores <= 1) return 'still'
  if (env.memory !== undefined && env.memory <= 1) return 'still'
  if ((env.cores !== undefined && env.cores <= 4) || (env.memory !== undefined && env.memory <= 4) || env.width < 700) return 'low'
  return 'high'
}

export interface TierSettings {
  maxPixelRatio: number
  antialias: boolean
  stars: number
  landStep: number
}

export const TIER_SETTINGS: Readonly<Record<Exclude<Tier, 'still'>, TierSettings>> = {
  // antialias شغال في المستويين: حواف المجسّم من غيره بتبان سلالم؛ تكلفته على كروت الموبايل قليلة.
  low: { maxPixelRatio: 1, antialias: true, stars: 90, landStep: 3.75 },
  high: { maxPixelRatio: 2, antialias: true, stars: 260, landStep: 2.5 },
}

/** الرسم برمجي (على المعالج، من غير كارت شاشة)؟ بنعرفه من اسم الـ renderer. اسم فاضي أو مش معروف = لأ. */
export function isSoftwareRenderer(name: string): boolean {
  return /swiftshader|llvmpipe|softpipe|software|microsoft basic render/i.test(name)
}

export type GuardVerdict = 'ok' | 'down' | 'stop'

/**
 * حارس معدل الإطارات: بياخد زمن كل إطار، وكل `window` إطار (أو `maxWindowMs` لو الجهاز بطيء) بيحسب المتوسط. لو أقل من `minFps` بيرجّع
 * `down` (المشهد يخفّف: إضاءة أبسط، وبعدها دقة أقل)، ولو اتكررت `stopAfter` مرة بيرجّع `stop` (المشهد يقف على إطار ثابت).
 */
export class FpsGuard {
  private frames = 0
  private elapsed = 0
  private strikes = 0
  private last = 0
  readonly window: number
  readonly minFps: number
  /** أقصى زمن للنافذة: جهاز بطيء جداً بيتحكم عليه بعد الزمن ده من غير ما يستنى `window` إطار كاملين. */
  readonly maxWindowMs: number

  /** عدد النوافذ البطيئة قبل الوقوف: الأولى والتانية تخفيف (إضاءة ثم دقة)، والتالتة وقوف. */
  readonly stopAfter: number

  constructor(window = 45, minFps = 20, maxWindowMs = 2000, stopAfter = 3) {
    this.window = window
    this.minFps = minFps
    this.maxWindowMs = maxWindowMs
    this.stopAfter = stopAfter
  }

  /** آخر متوسط محسوب (0 قبل أول نافذة). */
  get fps(): number {
    return this.last
  }

  push(dtMs: number): GuardVerdict {
    if (!Number.isFinite(dtMs) || dtMs <= 0) return 'ok'
    this.frames += 1
    this.elapsed += dtMs
    if (this.frames < this.window && !(this.elapsed >= this.maxWindowMs && this.frames >= 4)) return 'ok'
    this.last = (this.frames * 1000) / this.elapsed
    this.frames = 0
    this.elapsed = 0
    if (this.last >= this.minFps) {
      return 'ok'
    }
    this.strikes += 1
    return this.strikes >= this.stopAfter ? 'stop' : 'down'
  }
}
