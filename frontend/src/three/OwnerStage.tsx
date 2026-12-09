// مكان مجسّم «غرفة تحكم المالك» في صفحة نظرة عامة (`owner-stage.ts`). لوحة بنسبة ثابتة بتحجز مكانها من أول رسمة فمفيش
// قفزة في الصفحة (CLS)، والمشهد بيتحمّل بعد ما الصفحة تهدا، وكود three ما بيتحمّلش خالص من غير WebGL أو مع `?3d=off` أو
// توفير البيانات. المشهد زينة (aria-hidden): الأرقام نفسها في قايمة التوزيع اللي تحته. لما الأرقام تتحدّث الأعمدة بتتحرك
// لارتفاعها الجديد من غير ما المشهد يتبني من الأول.

import { useEffect, useRef, useState } from 'react'
import { detectTier, prefersReducedMotion, whenPageIdle } from './env.ts'
import type { SceneStatus } from './env.ts'
import type { OwnerStageHandle, StageData, TowerData } from './owner-stage.ts'
import './three.css'

export interface OwnerStageProps {
  companies: readonly TowerData[]
  subscriptions: readonly TowerData[]
}

/** بصمة الأرقام: بتتغيّر لما قيمة أو حالة تتغيّر بس، فالتحديث ما بيحصلش مع كل رسم للصفحة. */
function signatureOf(data: StageData): string {
  return [...data.companies, ...data.subscriptions].map((row) => `${row.key}:${row.kind}:${row.value}`).join('|')
}

export default function OwnerStage({ companies, subscriptions }: OwnerStageProps) {
  const host = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const handle = useRef<OwnerStageHandle | null>(null)
  const latest = useRef<StageData>({ companies, subscriptions })
  const shown = useRef('')
  const [status, setStatus] = useState<SceneStatus>('off')
  // الشريحة بتتحدد مرة واحدة مع أول رسمة: من غير WebGL مفيش لوحة فاضية.
  const [enabled] = useState(() => typeof window !== 'undefined' && detectTier() !== 'still')

  useEffect(() => {
    latest.current = { companies, subscriptions }
    const next = signatureOf(latest.current)
    if (handle.current !== null && shown.current !== next) {
      shown.current = next
      handle.current.update(latest.current)
    }
  })

  useEffect(() => {
    const container = host.current
    const target = canvas.current
    if (!enabled || container === null || target === null) return
    const tier = detectTier()
    if (tier === 'still') return
    let active = true
    let mounted: OwnerStageHandle | null = null
    whenPageIdle()
      .then(() => {
        if (!active) return null
        setStatus('loading')
        return import('./owner-stage.ts')
      })
      .then((scene) => {
        // اتشال قبل ما الكود يوصل (StrictMode): ما نفتحش سياق على نفس الكانفاس.
        if (!active || scene === null) return null
        const initial = latest.current
        return scene
          .mountOwnerStage(container, target, {
            tier,
            reducedMotion: prefersReducedMotion(),
            onStatus: (next) => {
              if (active) setStatus(next)
            },
            data: initial,
          })
          .then((created) => ({ created, initial }))
      })
      .then(
        (result) => {
          if (result === null) return
          if (!active) {
            result.created.dispose()
            return
          }
          mounted = result.created
          handle.current = result.created
          shown.current = signatureOf(result.initial)
          // الأرقام اتغيّرت وإحنا بنحمّل المشهد: نبعت الجديدة.
          const now = signatureOf(latest.current)
          if (now !== shown.current) {
            shown.current = now
            result.created.update(latest.current)
          }
        },
        () => {
          if (active) setStatus('failed')
        },
      )
    return () => {
      active = false
      handle.current = null
      mounted?.dispose()
    }
  }, [enabled])

  if (!enabled) return null
  return (
    <div ref={host} className="panel panel-flush scene-3d owner-stage" data-3d={status} aria-hidden="true">
      <canvas ref={canvas} className="scene-3d-canvas" />
    </div>
  )
}
