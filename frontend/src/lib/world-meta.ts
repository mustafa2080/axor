// اسم وعنوان ووصف كل عالم (جزء من نصوص «عالم AXOR»، وباقيها في world-content.ts اللي بياخد القيم دي زي ما هي).
// الملف ده صغير عن قصد: `lib/seo.ts` بيقراه في كل الصفحات العامة عشان وسوم الـ head، من غير ما يسحب باقي النصوص.
// `draft: true` = النص مقترح ومستني تأكيد صاحب المشروع؛ طول ما هو مسودة الصفحة `noindex` وبرّه الـ sitemap.

import type { WorldRoute } from './site-routes.ts'

export type WorldKey = 'hub' | 'future' | 'ai' | 'business' | 'logistics' | 'owner' | 'innovation' | 'vision'

/** ترتيب الجولة: المدخل ثم العوالم. */
export const WORLD_KEYS: readonly WorldKey[] = ['hub', 'future', 'ai', 'business', 'logistics', 'owner', 'innovation', 'vision']

export const WORLD_KEY_OF_ROUTE: Readonly<Record<WorldRoute, WorldKey>> = {
  world: 'hub',
  worldFuture: 'future',
  worldAi: 'ai',
  worldBusiness: 'business',
  worldLogistics: 'logistics',
  worldOwner: 'owner',
  worldInnovation: 'innovation',
  worldVision: 'vision',
}

export interface WorldMeta {
  draft: boolean
  /** الاسم القصير في شريط العوالم وكروت المدخل. */
  nav: string
  title: string
  /** وصف الصفحة لمحركات البحث والمشاركة. */
  description: string
}

export const WORLD_META: Readonly<Record<WorldKey, WorldMeta>> = {
  hub: {
    draft: true,
    nav: 'عالم AXOR',
    title: 'عالم AXOR',
    description: 'عالم AXOR: جولة تفاعلية مع مرشد بياخدك من شكل المستقبل لحد النظامين اللي AXOR بتقدّمهم، STARK وCAPRINA.',
  },
  future: {
    draft: true,
    nav: 'المستقبل',
    title: 'عالم المستقبل',
    description: 'عالم المستقبل على AXOR: كرة أرضية تفاعلية عليها ست اتجاهات عامة بتغيّر طريقة البيع والشحن والدفع والشغل.',
  },
  ai: {
    draft: true,
    nav: 'الذكاء الاصطناعي',
    title: 'عالم الذكاء الاصطناعي',
    description: 'عالم الذكاء الاصطناعي على AXOR: نظرة مبسطة على إزاي الذكاء الاصطناعي بيساعد شركات الشحن وأصحاب الأعمال يفكروا ويشتغلوا أحسن.',
  },
  business: {
    draft: true,
    nav: 'حلول الأعمال',
    title: 'حلول الأعمال',
    description: 'حلول الأعمال على AXOR: عالم شركات الشحن واللوجستيات اللي بيوصّل لنظام STARK، وعالم أصحاب الأعمال اللي بيوصّل لنظام CAPRINA.',
  },
  logistics: {
    draft: true,
    nav: 'الشحن واللوجستيات',
    title: 'عالم شركات الشحن واللوجستيات',
    description: 'عالم شركات الشحن واللوجستيات على AXOR: رحلة الشحنة من الطلب للتسليم، وفي آخرها نظام STARK بباقاته وتجربته المجانية.',
  },
  owner: {
    draft: true,
    nav: 'أصحاب الأعمال',
    title: 'عالم أصحاب الأعمال',
    description: 'عالم أصحاب الأعمال على AXOR: العالم اللي بيوصّل لنظام CAPRINA. النظام لسه جاي قريب، وتفاصيله هتتعلن في وقتها.',
  },
  innovation: {
    draft: true,
    nav: 'الابتكار',
    title: 'الابتكار',
    description: 'عالم الابتكار على AXOR: نظرة على الطبقات اللي بتبني مستقبل الشغل، من البيانات المترتبة لحد القرار الواضح.',
  },
  vision: {
    draft: true,
    nav: 'رؤية AXOR',
    title: 'رؤية AXOR',
    description: 'رؤية AXOR: رسالة الشركة عن مستقبل الإنسان والتكنولوجيا. التكنولوجيا مكانها جنب الإنسان، مش بداله.',
  },
}
