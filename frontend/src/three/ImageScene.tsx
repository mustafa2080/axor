// مكان صورة بيتحوّل لمشهد 3D (`image-scenes.ts`). الصورة (children) بتفضل جوّه كـ fallback وبتتخفّى بالتدريج لما المشهد
// يشتغل. من غير WebGL أو مع `?3d=off` أو توفير البيانات مفيش كانفاس خالص. المشهد بيتحمّل ويتركّب لما المكان يقرّب من
// الشاشة بس (مش مع أول تحميل للصفحة)، فصفحة فيها كذا صورة ما بتفتحش كذا سياق WebGL مرة واحدة.

import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { detectTier, prefersReducedMotion, whenPageIdle } from './env.ts'
import type { SceneStatus } from './env.ts'
import type { ImageSceneName } from './image-scenes.ts'
import type { SceneHandle } from './scenes.ts'
import './three.css'

export interface ImageSceneProps {
  scene: ImageSceneName
  /** كلاس مكان الصورة (نفس كلاس الـ `<picture>` اللي كان واخد المكان). */
  className?: string
  /** الصورة الأصلية (`<picture className="scene-3d-still">`). */
  children: ReactNode
}

export default function ImageScene({ scene, className, children }: ImageSceneProps) {
  const host = useRef<HTMLSpanElement>(null)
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
    const start = () => {
      whenPageIdle()
        .then(() => {
          if (active) setStatus('loading')
          return import('./image-scenes.ts')
        })
        .then((scenes) => {
          // اتشال قبل ما الكود يوصل (StrictMode): ما نفتحش سياق على نفس الكانفاس.
          if (!active) return null
          return scenes.mountImageScene(container, target, {
            scene,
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
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        observer.disconnect()
        start()
      },
      { rootMargin: '200px' },
    )
    observer.observe(container)
    return () => {
      active = false
      observer.disconnect()
      handle?.dispose()
    }
  }, [scene])

  return (
    <span ref={host} className={className === undefined ? 'image-scene' : `image-scene ${className}`} data-3d={status}>
      {children}
      <canvas ref={canvas} className="scene-3d-canvas" aria-hidden="true" />
    </span>
  )
}
