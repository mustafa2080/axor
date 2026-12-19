import { useEffect, useRef, useState } from 'react'
import type { GlobePoint } from '../../lib/world-content.ts'
import { detectTier, prefersReducedMotion, whenPageIdle } from '../../three/env.ts'
import type { SceneStatus } from '../../three/env.ts'
import { safeModelUrl } from '../../three/model-contract.ts'
import type { HubHandle } from '../../three/scenes.ts'
import '../../three/three.css'
import { GlobeStill } from './GlobeStage.tsx'

/**
 * مشهد المدخل: الكرة على قاعدتها، الروبوت جنبها، حلقات ضي على الأرض ونجوم (three.js، بيتحمّل بعد أول رسم). قبل ما
 * يجهز، ومن غير WebGL، بيظهر الرسم الثابت للكرة وصورة المرشد. الـ canvas للشكل بس (aria-hidden): العوالم
 * والأنظمة كروت HTML عادية حواليه.
 */
export function HubStage({
  points,
  modelUrl,
  focus,
  clip,
  globeLabel,
  mascotAlt,
  onStatus,
}: {
  points: readonly GlobePoint[]
  modelUrl: string
  /** رقم العالم اللي الزائر واقف عليه (hover/focus) أو null. */
  focus: number | null
  clip: string
  globeLabel: string
  mascotAlt: string
  onStatus?: (status: SceneStatus) => void
}) {
  const container = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const handle = useRef<HubHandle | null>(null)
  const latest = useRef({ focus, clip, onStatus })
  useEffect(() => {
    latest.current = { focus, clip, onStatus }
  })
  const [status, setStatus] = useState<SceneStatus>('off')
  const [clips, setClips] = useState<string | null>(null)
  const url = safeModelUrl(modelUrl)

  useEffect(() => {
    const host = container.current
    const target = canvas.current
    if (host === null || target === null) return
    const tier = detectTier()
    if (tier === 'still') return
    let active = true
    const report = (next: SceneStatus) => {
      if (!active) return
      setStatus(next)
      latest.current.onStatus?.(next)
    }
    report('loading')
    whenPageIdle()
      .then(() => import('../../three/scenes.ts'))
      .then((scenes) => {
        // اتشال قبل ما الكود يوصل (StrictMode في التطوير، أو تنقّل سريع): ما نفتحش سياق WebGL على نفس الكانفاس
        // عشان قفله بعدين بيقفل سياق التركيبة الجديدة معاه.
        if (!active) return null
        return scenes.mountHub(host, target, { tier, reducedMotion: prefersReducedMotion(), points, modelUrl: url, onStatus: report, onClips: (names) => active && setClips(names.join(' ')) })
      })
      .then(
        (mounted) => {
          if (mounted === null) return
          if (!active) {
            mounted.dispose()
            return
          }
          handle.current = mounted
          mounted.setFocus(latest.current.focus)
          if (latest.current.focus === null) mounted.setClip(latest.current.clip)
        },
        () => report('failed'),
      )
    return () => {
      active = false
      handle.current?.dispose()
      handle.current = null
    }
  }, [points, url])

  useEffect(() => {
    handle.current?.setFocus(focus)
    if (focus === null) handle.current?.setClip(clip)
  }, [focus, clip])

  return (
    <div ref={container} className="scene-3d world-stage-scene" id="world-globe" data-3d={status} data-clips={clips ?? undefined}>
      <div className="scene-3d-still world-stage-still">
        <GlobeStill label={globeLabel} lon={25} lat={16} />
        <img className="world-stage-mascot" src="/images/world/mascot-welcome-480.webp" srcSet="/images/world/mascot-welcome-480.webp 720w, /images/world/mascot-welcome-960.webp 1440w" sizes="(min-width: 64rem) 24rem, 14rem" width={720} height={480} alt={mascotAlt} decoding="async" />
      </div>
      <canvas ref={canvas} className="scene-3d-canvas" aria-hidden="true" />
    </div>
  )
}
