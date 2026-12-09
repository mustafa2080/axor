import type { ReactNode } from 'react'
import type { NavIconKind } from '../lib/nav-icon-kind.ts'
import { IconBrainCircuit, IconHome, IconKey, IconNetwork, IconReceipt, IconSparkles } from './icons.tsx'
import type { IconProps } from './icons.tsx'

// أيقونات شريط التنقل العام (ADR-0057): من نفس مجموعة Lucide الواحدة في `icons.tsx`، وكل واحدة ليها حركة
// صغيرة بتخصّها في `public.css` (عقد العقل بتومض، مربعات الشبكة بتتبادل، شرارات الدعوة). الحركة بترتكز على
// `data-ico` بس: مفيش JS ولا keyframes جديدة، وتقليل الحركة بيوقفها كلها من `index.css`.

const GLYPHS: Record<NavIconKind, (props: IconProps) => ReactNode> = {
  home: IconHome,
  world: IconBrainCircuit,
  systems: IconNetwork,
  plans: IconReceipt,
  login: IconKey,
  cta: IconSparkles,
}

/** أيقونة زينة جوه رابط: الاسم بييجي من نص الرابط، فهي `aria-hidden`. */
export function NavIcon({ kind, size = 16 }: { kind: NavIconKind; size?: 16 | 20 }) {
  const Glyph = GLYPHS[kind]
  return (
    <span className="nav-ico" data-ico={kind} aria-hidden="true">
      <Glyph size={size} />
    </span>
  )
}
