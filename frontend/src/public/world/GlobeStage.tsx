import { useEffect, useRef, useState } from 'react'
import type { GlobePoint } from '../../lib/world-content.ts'
import { detectTier, prefersReducedMotion, whenPageIdle } from '../../three/env.ts'
import type { SceneStatus } from '../../three/env.ts'
import type { GlobeHandle } from '../../three/scenes.ts'
import { landDots } from './land-mask.ts'
import '../../three/three.css'

/**
 * مكان الكرة الأرضية. قبل ما المشهد يتحمّل (ومن غير JavaScript أو WebGL) بيظهر رسم ثابت: دايرة وخطوط طول
 * وعرض. المشهد نفسه (three.js) بيتحمّل بـ import مؤجّل بعد أول رسم، برّه المسار الحرج، وبياخد نفس المربع
 * بالظبط فمفيش إزاحة للتخطيط. الاختيار من القايمة اللي جنب الكرة شغال في كل الأحوال: الـ canvas للشكل
 * (aria-hidden) ومفيش حاجة معتمدة عليه.
 */
export function GlobeStage({
  points,
  selected = null,
  onSelect,
  label,
  id,
}: {
  points: readonly GlobePoint[]
  selected?: string | null
  onSelect?: (id: string) => void
  label: string
  id?: string
}) {
  const container = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const handle = useRef<GlobeHandle | null>(null)
  const latest = useRef({ selected, onSelect })
  useEffect(() => {
    latest.current = { selected, onSelect }
  })
  const [status, setStatus] = useState<SceneStatus>('off')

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
        return import('../../three/scenes.ts')
      })
      .then((scenes) => {
        // اتشال قبل ما الكود يوصل (StrictMode في التطوير، أو تنقّل سريع): ما نفتحش سياق WebGL على نفس الكانفاس
        // عشان قفله بعدين بيقفل سياق التركيبة الجديدة معاه وبيرجّع الكرة صورة ثابتة.
        if (!active) return null
        return scenes.mountGlobe(host, target, {
          tier,
          reducedMotion: prefersReducedMotion(),
          points,
          selected: latest.current.selected,
          onSelect: (point) => latest.current.onSelect?.(point),
          onStatus: (next) => {
            if (active) setStatus(next)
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
        },
        () => {
          // المشهد ما اتحمّلش (شبكة أو WebGL): الرسم الثابت بيفضل، والقايمة شغالة.
          if (active) setStatus('failed')
        },
      )
    return () => {
      active = false
      handle.current?.dispose()
      handle.current = null
    }
  }, [points])

  useEffect(() => {
    handle.current?.setSelected(selected)
  }, [selected])

  return (
    <div ref={container} className="scene-3d world-globe" id={id} data-3d={status}>
      <GlobeStill label={label} />
      <canvas ref={canvas} className="scene-3d-canvas" aria-hidden="true" />
    </div>
  )
}

/**
 * نقط اليابسة اللي باينة من الكرة لما تكون لافّة على (lon, lat) زي ما المشهد 3D بيبدأ: path واحد، كل نقطة
 * `M x y h0` بطرف مدوّر. كده الخريطة باينة من أول رسم، مش بس بعد ما الـ 3D يتحمّل.
 */
function landPath(lon: number, lat: number): string {
  const rad = Math.PI / 180
  const dots = landDots(4)
  const cosLat = Math.cos(lat * rad)
  const sinLat = Math.sin(lat * rad)
  let d = ''
  for (let i = 0; i < dots.length; i += 2) {
    const pLat = (dots[i] ?? 0) * rad
    const pLon = ((dots[i + 1] ?? 0) - lon) * rad
    const x = Math.cos(pLat) * Math.sin(pLon)
    const y0 = Math.sin(pLat)
    const z0 = Math.cos(pLat) * Math.cos(pLon)
    // نفس لفّة المشهد: حوالين Y بخط الطول، وبعدين حوالين X بخط العرض.
    const y = y0 * cosLat - z0 * sinLat
    const z = y0 * sinLat + z0 * cosLat
    if (z > 0.08) d += `M${(100 + 84 * x).toFixed(1)} ${(100 - 84 * y).toFixed(1)}h0`
  }
  return d
}

const LAND_PATHS = new Map<string, string>()
function cachedLandPath(lon: number, lat: number): string {
  const key = `${lon},${lat}`
  let d = LAND_PATHS.get(key)
  if (d === undefined) {
    d = landPath(lon, lat)
    LAND_PATHS.set(key, d)
  }
  return d
}

/** الرسم الثابت: خصائص هندسية بس، والألوان من world.css. `lon`/`lat` = نفس بداية لفّة المشهد 3D. */
export function GlobeStill({ label, lon = 20, lat = 18 }: { label: string; lon?: number; lat?: number }) {
  return (
    <svg className="scene-3d-still world-globe-still" viewBox="0 0 200 200" role="img" aria-label={label} focusable="false">
      <circle className="world-globe-still-body" cx="100" cy="100" r="84" />
      <path className="world-globe-still-land" d={cachedLandPath(lon, lat)} />
      {[28, 56, 84].map((rx) => (
        <ellipse key={`m${rx}`} className="world-globe-still-line" cx="100" cy="100" rx={rx} ry="84" />
      ))}
      {[-56, -28, 0, 28, 56].map((dy) => {
        const half = Math.round(Math.sqrt(84 * 84 - dy * dy))
        return <line key={`p${dy}`} className="world-globe-still-line" x1={100 - half} y1={100 + dy} x2={100 + half} y2={100 + dy} />
      })}
      <circle className="world-globe-still-rim" cx="100" cy="100" r="84" />
    </svg>
  )
}
