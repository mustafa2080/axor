import { useEffect } from 'react'
import { IconBot, IconForward, IconX } from '../../components/icons.tsx'
import { systemPath } from '../../lib/site-routes.ts'
import { stepOfLabel } from '../../lib/world-content.ts'
import type { WorldContent, WorldKey } from '../../lib/world-content.ts'
import { prefersReducedMotion } from '../../three/env.ts'
import { POSE_CLIP } from '../../three/model-contract.ts'
import RobotStage from '../../three/RobotStage.tsx'
import { Latin } from '../parts.tsx'
import type { CatalogState } from '../usePublicCatalog.ts'
import { isFirstStep, isLastStep } from './guide-state.ts'
import type { GuideControl } from './useGuide.ts'
import { showsSystemLink, systemName, systemOf, worldPath } from './world-helpers.ts'

// المرشد: روبوت مجسّم + فقاعة كلام واحدة طالعة منه، بخطوات مكتوبة لكل عالم. مش نافذة (مفيش حبس للتركيز)،
// ومش محادثة: مفيش خانة كتابة. بيظهر بعد التحميل في المتصفح بس، فالـ HTML الجاهز من غيره كامل ومقروء.
//
// مكانين (`placement`) والاتنين ما بيغطّوش محتوى الصفحة:
//   dock  المدخل: الفقاعة في مكان الترحيب جنب الروبوت اللي في المشهد (على الموبايل لوح تحت، والصفحة بتحجز مكانه).
//   band  باقي العوالم: شريط في آخر الصفحة (sticky) بعرض عمود المحتوى: المرشد من وسطه لفوق طالع فوق حافة الشريط
//         وبيشاور على القسم اللي بيتكلم عنه، والفقاعة جنبه؛ الشريط جزء من الصفحة فمكانه محجوز.

export function Guide({ content, world, control, catalog, placement }: { content: WorldContent; world: WorldKey; control: GuideControl; catalog: CatalogState; placement: 'dock' | 'band' }) {
  const { state, dispatch, acted } = control
  const steps = content[world].guide
  const open = state !== null && state.open
  const step = state === null ? undefined : steps[state.step]
  const target = open ? step?.target : undefined

  // Escape بيخفي المرشد (إلا لو قايمة الموبايل مفتوحة: Escape ساعتها ليها).
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.documentElement.classList.contains('menu-open')) dispatch({ type: 'dismiss' })
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, dispatch])

  // القسم اللي المرشد بيشاور عليه: علامة، ونزول له لو الزائر هو اللي غيّر الخطوة. في المدخل (dock) الفقاعة
  // جزء من الصفحة جنب الروبوت، فمفيش نزول: الصفحة ما بتسيبش الفقاعة وزراير الجولة وراها.
  useEffect(() => {
    if (target === undefined) return
    const element = document.getElementById(target)
    if (element === null) return
    element.setAttribute('data-guide-target', 'true')
    if (acted && placement === 'band') element.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
    return () => element.removeAttribute('data-guide-target')
  }, [target, acted, placement])

  if (state === null) return null
  if (!open || step === undefined) {
    // في المدخل قبل «يلا نستكشف» مفيش مرشد ولا زرار استدعاء: الترحيب نفسه في الصفحة.
    if (!state.started && world === 'hub') return null
    return (
      <section className="world-guide world-guide-closed" aria-label={content.guide.regionLabel} data-open="false">
        <button type="button" className="btn btn-small world-guide-recall" onClick={() => dispatch({ type: 'recall' })}>
          <IconBot />
          {content.guide.recall}
        </button>
      </section>
    )
  }

  const last = isLastStep(state, steps.length)
  const { next, system } = content[world].onward
  return (
    <section className={`world-guide world-guide-${placement}`} aria-label={content.guide.regionLabel} data-open="true" data-step={state.step}>
      {/* في الشريط المرشد من الوسط لفوق (أكبر)، ولما الخطوة ليها قسم في الصفحة بيرفع دراعه ويشاور لفوق ناحيته. */}
      {placement === 'band' ? <RobotStage className="world-guide-robot" clip={step.target === undefined ? POSE_CLIP[step.pose] : 'raise'} pose={step.target === undefined ? step.pose : 'pointing'} framing="bust" alt={content.guide.alt} modelUrl={content.guide.modelUrl} /> : null}
      <div className="world-guide-bubble world-bubble">
        <div className="world-guide-head">
          <p className="world-guide-name">{content.guide.name}</p>
          <p className="world-guide-count">{stepOfLabel(content, state.step, steps.length)}</p>
          <button type="button" className="icon-btn world-guide-close" aria-label={content.guide.dismiss} onClick={() => dispatch({ type: 'dismiss' })}>
            <IconX />
          </button>
        </div>
        <p className="world-guide-text" aria-live="polite">
          {step.text}
        </p>
        {last ? (
          <div className="world-guide-onward">
            <a className="btn btn-small btn-primary" href={worldPath(next)}>
              {content[next].nav}
              <IconForward />
            </a>
            {showsSystemLink(system, catalog) ? (
              <a className="btn btn-small" href={systemPath(system)}>
                {content.guide.onwardSystem} <Latin>{systemName(systemOf(catalog, system), system)}</Latin>
              </a>
            ) : null}
          </div>
        ) : null}
        <div className="world-guide-controls">
          <button type="button" className="btn btn-small" disabled={isFirstStep(state)} onClick={() => dispatch({ type: 'previous' })}>
            {content.guide.previous}
          </button>
          <button type="button" className="btn btn-small btn-primary" disabled={last} onClick={() => dispatch({ type: 'next' })}>
            {content.guide.next}
          </button>
          <button type="button" className="btn-link world-guide-skip" disabled={last} onClick={() => dispatch({ type: 'skip' })}>
            {content.guide.skip}
          </button>
        </div>
      </div>
    </section>
  )
}
