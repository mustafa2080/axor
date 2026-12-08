// خلفية الرئيسية 3D (AiField) ونواة النافبار (AiOrb). نفس نمط RobotStage: الكود التقيل بيتحمّل بعد أول رسم،
// ومن غير WebGL أو مع `?3d=off` أو توفير البيانات مفيش كانفاس خالص (الصفحة بخلفيتها العادية). الحالة على
// العنصر: `data-3d`، والـ CSS بيخلّي الأقسام شفافة فوق المشهد بس لما يبقى `live` أو `static`.

import { useEffect, useRef, useState } from 'react'
import { detectTier, prefersReducedMotion, whenPageIdle } from './env.ts'
import type { SceneStatus } from './env.ts'
import type { SceneHandle, SceneOptions } from './scenes.ts'
import type { PageVariant } from './page-field.ts'
import './three.css'

/** كل مشهد بيحمّل كوده بنفسه (import ديناميكي)، وبعدها بيتركّب: ملف المشهد التقيل مش في الحزمة الأساسية. */
type Mount = (host: HTMLElement, canvas: HTMLCanvasElement, options: SceneOptions) => Promise<SceneHandle>
type Load = () => Promise<Mount>

function useScene(load: Load) {
  const host = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [status, setStatus] = useState<SceneStatus>('off')
  useEffect(() => {
    const container = host.current
    const target = canvas.current
    if (container === null || target === null) return
    const tier = detectTier()
    if (tier === 'still') return
    let active = true
    let handle: SceneHandle | null = null
    whenPageIdle()
      .then(() => {
        if (active) setStatus('loading')
        return load()
      })
      .then((mount) => {
        // اتشال قبل ما الكود يوصل (StrictMode): ما نفتحش سياق على نفس الكانفاس.
        if (!active) return null
        return mount(container, target, {
          tier,
          reducedMotion: prefersReducedMotion(),
          onStatus: (next) => {
            if (active) setStatus(next)
          },
        })
      })
      .then(
        (mounted) => {
          if (mounted === null) return
          if (!active) mounted.dispose()
          else handle = mounted
        },
        () => {
          if (active) setStatus('failed')
        },
      )
    return () => {
      active = false
      handle?.dispose()
    }
  }, [load])
  return { host, canvas, status }
}

const loadField: Load = async () => {
  const scenes = await import('./ai-field.ts')
  return (host, canvas, options) => scenes.mountAiField(host, canvas, { ...options, root: document.body })
}
const loadOrb: Load = async () => {
  const scenes = await import('./ai-field.ts')
  return (host, canvas, options) => scenes.mountAiOrb(host, canvas, options)
}
/** لكل صفحة دالة تحميل ثابتة (من غير إعادة إنشاء)، عشان المشهد ما يتركّبش من جديد مع كل render. */
const loadPageFields = new Map<PageVariant, Load>()
function loaderOfPage(variant: PageVariant): Load {
  let load = loadPageFields.get(variant)
  if (load === undefined) {
    load = async () => {
      const scenes = await import('./page-field.ts')
      return (host, canvas, options) => scenes.mountPageField(host, canvas, { ...options, root: document.body, variant })
    }
    loadPageFields.set(variant, load)
  }
  return load
}

/** كانفاس ثابت ورا الصفحة كلها (زينة: aria-hidden). */
export function AiField() {
  const { host, canvas, status } = useScene(loadField)
  return (
    <div ref={host} className="scene-3d ai-field" data-3d={status} aria-hidden="true">
      <canvas ref={canvas} className="scene-3d-canvas" />
    </div>
  )
}

/** نفس الفكرة لباقي الصفحات: مجسّمات مميّزة لكل صفحة (`variant`) على شبكة عصبية بطول الصفحة. */
export function PageField({ variant }: { variant: PageVariant }) {
  const { host, canvas, status } = useScene(loaderOfPage(variant))
  return (
    <div ref={host} className="scene-3d ai-field page-field" data-3d={status} data-variant={variant} aria-hidden="true">
      <canvas ref={canvas} className="scene-3d-canvas" />
    </div>
  )
}

/** نواة AI صغيرة بتلف في شريط التنقل (زينة: aria-hidden). */
export function AiOrb({ className }: { className?: string }) {
  const { host, canvas, status } = useScene(loadOrb)
  return (
    <div ref={host} className={className === undefined ? 'scene-3d ai-orb' : `scene-3d ai-orb ${className}`} data-3d={status} aria-hidden="true">
      <canvas ref={canvas} className="scene-3d-canvas" />
    </div>
  )
}
