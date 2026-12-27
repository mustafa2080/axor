import { MARKETING_PATHS } from './site-routes.ts'
import type { PageVariant } from '../three/page-field.ts'

// مجسّم الـ 3D بتاع كل صفحة عامة (`PageField`)، من عنوانها الحالي (`currentSiteAddress`). كل الصفحات ليها مجسّم
// (ADR-0067)؛ الرئيسية ليها مشهدها الخاص (`AiField`).

const VARIANT_OF_ADDRESS: Readonly<Record<string, PageVariant>> = {
  [MARKETING_PATHS.world]: 'world',
  [MARKETING_PATHS.worldFuture]: 'future',
  [MARKETING_PATHS.worldAi]: 'ai',
  [MARKETING_PATHS.worldBusiness]: 'business',
  [MARKETING_PATHS.worldInnovation]: 'innovation',
  [MARKETING_PATHS.worldVision]: 'vision',
  [MARKETING_PATHS.worldLogistics]: 'logistics',
  [MARKETING_PATHS.worldOwner]: 'owner',
  [MARKETING_PATHS.systems]: 'systems',
  [MARKETING_PATHS.plans]: 'plans',
  [MARKETING_PATHS.trial]: 'trial',
  [MARKETING_PATHS.faq]: 'faq',
  [MARKETING_PATHS.contact]: 'contact',
  [MARKETING_PATHS.terms]: 'legal',
  [MARKETING_PATHS.privacy]: 'legal',
}

/** عنوان مش معروف = صفحة 404، والرئيسية = null. صفحات الحساب وصفحة النظام بتتحدد من اللي بيعرضها (`scene` في `PublicLayout`). */
export function pageVariantOf(address: string): PageVariant | null {
  if (address === MARKETING_PATHS.home) return null
  return VARIANT_OF_ADDRESS[address] ?? 'lost'
}
