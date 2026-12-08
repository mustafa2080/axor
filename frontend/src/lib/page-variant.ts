import { MARKETING_PATHS } from './site-routes.ts'
import type { PageVariant } from '../three/page-field.ts'

// أي صفحة عامة ليها مجسّم 3D مميّز في الخلفية (`PageField`)؟ بنقرر من عنوان الصفحة الحالية (`currentSiteAddress`).
// الرئيسية ليها خلفيتها الخاصة (`AiField`)، وصفحات الدخول والأسئلة والاتصال والشروط من غير 3D (محتواها قراية ونماذج).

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
}

export function pageVariantOf(address: string): PageVariant | null {
  return VARIANT_OF_ADDRESS[address] ?? null
}
