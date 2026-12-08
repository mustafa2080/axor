// RobotStage: المرشد كمجسّم 3D حيّ جوه حاوية بنسبة ثابتة. مكتفي بنفسه، وينفع يتحط في أي صفحة.
//
//   import RobotStage from '../three/RobotStage.tsx'   (أو lazy(() => import(...)))
//   <RobotStage clip="wave" pose="welcome" alt="..." className="..." />
//
// Props:
//   clip       الحركة: 'idle' | 'wave' | 'point' | 'raise' | 'talk' | 'react' (الناقصة في المجسّم بترجع لـ idle).
//              `point` إشارة على جنبه (دراعه اليمين = شمال الشاشة، على ارتفاع كتفه) و`raise` إشارة لفوق؛ الاتنين بيقفوا
//              على آخر وضع، والنفَس ومتابعة الراس للمؤشر والرمش شغالين فوقهم.
//   settle     حركة تانية المشهد يتحوّل لها بعد `settleAfter` مللي ثانية (الافتراضي 3200) من ظهوره: مثلاً
//              `clip="wave" settle="point"` = يحيّي أول ما يظهر وبعدين يشاور ويفضل. مع «تقليل الحركة» بيقف على `clip`.
//   framing    'full' الروبوت كله (الافتراضي) | 'bust' من الوسط لفوق (أكبر في نفس المساحة)
//   pose       الصورة الثابتة اللي بتظهر لحد ما المشهد يجهز، ومن غير WebGL: welcome | pointing | explaining | thinking
//   alt        النص البديل للصورة الثابتة (مطلوب؛ الـ canvas نفسه aria-hidden)
//   className  للمقاس من CSS (الحاوية نسبتها 4/5 افتراضياً؛ غيّر `aspect-ratio`/المقاس من الكلاس بتاعك)
//   modelUrl   مسار GLB تحت `/models/` (الافتراضي `/models/guide-robot.glb`)؛ أي مسار تاني بيتجاهل
//   floor      ضي وحلقة وظل تلامس على الأرض تحت رجلين الروبوت (للهيرو)
//   yaw        لفّة الجسم بالراديان (موجب = ناحية يمين الشاشة)؛ من غيرها الروبوت باصص قدّام
//   eager      الصورة الثابتة تتحمّل فوراً (لو هي فوق الطيّة)
//   model      'android' = المساعد الذكي المبني بالكود (android.ts) بمنصته وهالته، وصورته الثابتة
//              `/images/ai/android-*.webp`؛ من غيرها مجسّم GLB (`modelUrl`) وصور المرشد حسب `pose`
//
// الكود التقيل (three + المشهد) بيتحمّل بـ import مؤجّل بعد أول رسم، فالملف ده نفسه صغير. البدائل كلها هنا:
// من غير WebGL أو مع `?3d=off` أو توفير البيانات أو جهاز ضعيف جداً ← الصورة بس؛ «تقليل الحركة» ← إطار 3D
// ثابت من غير حلقة؛ معدل إطارات واطي ← الجودة تنزل ثم إطار ثابت؛ المشهد برّه الشاشة أو التبويب مخفي ← واقف؛
// فشل تحميل المجسّم أو ضياع سياق WebGL ← الصورة. الحالة مكتوبة على العنصر: `data-3d="off|loading|live|static|failed"`.

import { useEffect, useRef, useState } from 'react'
import { detectTier, prefersReducedMotion, whenPageIdle } from './env.ts'
import type { SceneStatus } from './env.ts'
import { safeModelUrl } from './model-contract.ts'
import type { RobotFraming, RobotHandle } from './scenes.ts'
import './three.css'

export type RobotPose = 'welcome' | 'pointing' | 'explaining' | 'thinking'

export interface RobotStageProps {
  clip?: string
  pose?: RobotPose
  alt: string
  className?: string
  modelUrl?: string
  settle?: string
  settleAfter?: number
  framing?: RobotFraming
  floor?: boolean
  yaw?: number
  eager?: boolean
  model?: 'glb' | 'android'
}

/** عرض الصورة لكل وضعية (الارتفاع 480 و960؛ الكانفاس 3:2). */
const STILL = { width: 720, height: 480 }

export default function RobotStage({ clip = 'idle', pose = 'welcome', alt, className, modelUrl, settle, settleAfter = 3200, framing = 'full', floor = false, yaw, eager = false, model = 'glb' }: RobotStageProps) {
  const container = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const handle = useRef<RobotHandle | null>(null)
  const latestClip = useRef(clip)
  const [status, setStatus] = useState<SceneStatus>('off')
  const [clips, setClips] = useState<string | null>(null)
  const url = safeModelUrl(modelUrl)
  const still = model === 'android' ? '/images/ai/android' : `/images/world/mascot-${pose}`

  useEffect(() => {
    const host = container.current
    const target = canvas.current
    if (host === null || target === null) return
    const tier = detectTier()
    if (tier === 'still') return
    let active = true
    whenPageIdle()
      .then(() => {
        if (active) setStatus('loading')
        return import('./scenes.ts')
      })
      .then((scenes) => {
        // اتشال قبل ما الكود يوصل (StrictMode في التطوير، أو تنقّل سريع): ما نفتحش سياق WebGL على نفس الكانفاس
        // عشان قفله بعدين بيقفل سياق التركيبة الجديدة معاه.
        if (!active) return null
        return scenes.mountRobot(host, target, {
          tier,
          reducedMotion: prefersReducedMotion(),
          modelUrl: url,
          clip: latestClip.current,
          floor,
          yaw,
          framing,
          model,
          onStatus: (next) => {
            if (active) setStatus(next)
          },
          onClips: (names) => {
            if (active) setClips(names.join(' '))
          },
        })
      })
      .then(
        (mounted) => {
          if (mounted === null) return
          if (!active) {
            mounted.dispose()
            return
          }
          handle.current = mounted
          mounted.setClip(latestClip.current)
        },
        () => {
          if (active) setStatus('failed')
        },
      )
    return () => {
      active = false
      handle.current?.dispose()
      handle.current = null
    }
  }, [url, floor, yaw, framing, model])

  useEffect(() => {
    latestClip.current = clip
    handle.current?.setClip(clip)
  }, [clip])

  // `settle`: بعد ما المشهد يشتغل بمدة، يتحوّل للحركة التانية ويفضل عليها (التحية ثم الإشارة في الهيرو).
  const running = status === 'live'
  useEffect(() => {
    if (!running || settle === undefined) return
    const timer = window.setTimeout(() => {
      latestClip.current = settle
      handle.current?.setClip(settle)
    }, settleAfter)
    return () => window.clearTimeout(timer)
  }, [running, settle, settleAfter, clip])

  return (
    <div ref={container} className={`scene-3d robot-stage${className === undefined ? '' : ` ${className}`}`} data-3d={status} data-framing={framing} data-clips={clips ?? undefined}>
      <img
        className="scene-3d-still"
        src={`${still}-480.webp`}
        srcSet={`${still}-480.webp 720w, ${still}-960.webp 1440w`}
        sizes="(min-width: 48rem) 20rem, 10rem"
        width={STILL.width}
        height={STILL.height}
        alt={alt}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
      />
      <canvas ref={canvas} className="scene-3d-canvas" aria-hidden="true" />
    </div>
  )
}
