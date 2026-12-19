import { LAYOUT_TEXT, PLANS_TEXT, SYSTEMS_TEXT, TRIAL_TEXT } from './page-texts.ts'
import { SEO_TEXT } from './seo.ts'
import { textLeaves } from './site-texts.ts'
import { DEFAULT_WORLD } from './world-content.ts'
import { WORLD_KEYS, WORLD_META } from './world-meta.ts'

// مجموعات «نصوص الصفحات» في اللوحة (ADR-0061): كل مجموعة = كائن النصوص الأصلي لجزء من الموقع، بالبادئة اللي
// الصفحة بتقرا بيها (`usePageTexts('plans', PLANS_TEXT)`). مجموعة جديدة هنا = نصوصها بقت بتتعدّل من اللوحة.

export interface TextGroup {
  id: string
  label: string
  /** صفحة تتفتح عشان تشوف النص في مكانه. */
  href: string | null
  defaults: unknown
}

export const TEXT_GROUPS: readonly TextGroup[] = [
  { id: 'layout', label: 'الشريط العلوي والـ footer وشريط «جاهز تبدأ؟»', href: '/', defaults: LAYOUT_TEXT },
  { id: 'systems', label: 'صفحة الأنظمة', href: '/systems', defaults: SYSTEMS_TEXT },
  { id: 'plans', label: 'صفحة الباقات', href: '/plans', defaults: PLANS_TEXT },
  { id: 'trial', label: 'صفحة التجربة المجانية', href: '/trial', defaults: TRIAL_TEXT },
  { id: 'world', label: 'عالم AXOR (كل العوالم والمرشد)', href: '/world', defaults: DEFAULT_WORLD },
  { id: 'seo', label: 'عناوين ووصف الصفحات في جوجل والمشاركة', href: null, defaults: SEO_TEXT },
  { id: 'worldSeo', label: 'عناوين ووصف عالم AXOR في جوجل', href: null, defaults: WORLD_META },
]

export function groupLeaves(group: TextGroup): Array<{ path: string; text: string }> {
  return textLeaves(group.defaults, group.id)
}

// أسماء أجزاء المسار بالعربي، عشان عنوان الحقل يبقى «المدخل › العنوان» مش `world.hub.title`.
const WORDS: Readonly<Record<string, string>> = {
  title: 'العنوان',
  lead: 'السطر التعريفي',
  text: 'النص',
  label: 'الاسم',
  description: 'الوصف',
  nav: 'الاسم في الشريط',
  note: 'ملاحظة',
  steps: 'الخطوات',
  rules: 'القواعد',
  guide: 'المرشد',
  chrome: 'إطار العوالم',
  home: 'الرئيسية',
  systems: 'الأنظمة',
  plans: 'الباقات',
  trial: 'التجربة',
  faq: 'الأسئلة الشائعة',
  contact: 'تواصل معنا',
  terms: 'الشروط والأحكام',
  privacy: 'سياسة الخصوصية',
  emptyTitle: 'عنوان «مفيش حاجة»',
  emptyText: 'نص «مفيش حاجة»',
  cta: 'زرار الدعوة',
  login: 'زرار الدخول',
  card: 'الكارت',
  accent: 'السطر الملوّن',
  closing: 'الختام',
  menuTag: 'سطر قائمة الموبايل',
  footerNote: 'سطر الـ footer',
  footerSite: 'عمود «الموقع»',
  footerInfo: 'عمود «معلومات»',
  footerAccount: 'عمود «الحساب»',
  rights: 'سطر الحقوق',
  closingTitle: 'عنوان شريط الختام',
  closingText: 'نص شريط الختام',
  closingPlans: 'زرار الباقات في الختام',
  closingTrial: 'زرار التجربة في الختام',
  trialNote: 'سطر التجربة',
  trialLink: 'رابط شروط التجربة',
  stepsTitle: 'عنوان الخطوات',
  rulesTitle: 'عنوان القواعد',
  durationsTitle: 'عنوان مدد التجربة',
  durationsNote: 'ملاحظة مدد التجربة',
  name: 'الاسم',
  alt: 'وصف الصورة',
  regionLabel: 'اسم المنطقة لقارئ الشاشة',
  next: 'التالي',
  previous: 'السابق',
  skip: 'تخطّي',
  dismiss: 'إخفاء',
  recall: 'إظهار',
  stepOf: '«خطوة كذا من كذا» (سيب {n} و{total})',
  start: 'زرار البداية',
  onwardNext: 'رابط العالم التالي',
  onwardSystem: 'رابط النظام',
  navLabel: 'اسم شريط العوالم',
  exit: 'زرار الخروج',
  video: 'الفيديو',
  welcome: 'الترحيب',
  cardsLabel: 'اسم الكروت',
  systemsLabel: 'اسم قسم الأنظمة',
  systemsTitle: 'عنوان الأنظمة',
  systemsText: 'نص الأنظمة',
  systemsLink: 'رابط الأنظمة',
  plansLink: 'رابط الباقات',
  comingSoon: '«قريباً»',
  available: '«متاح»',
  priceFrom: '«يبدأ من»',
  starkLine: 'سطر STARK',
  soonLine: 'سطر «قريباً»',
  tourLink: 'رابط الجولة',
  globeLabel: 'اسم الكرة',
  globeHelp: 'مساعدة الكرة',
  pointsLabel: 'اسم النقاط',
  pointsNote: 'ملاحظة النقاط',
  points: 'النقاط',
  shiftsTitle: 'عنوان التحولات',
  shifts: 'التحولات',
  imageAlt: 'وصف الصورة',
  stripTitle: 'عنوان الشريط',
  stripLead: 'سطر الشريط',
  audienceLabel: 'اسم الجمهور',
  audiences: 'الجمهور',
  shipping: 'لشركات الشحن',
  owner: 'لأصحاب الأعمال',
  stages: 'المراحل',
  honestTitle: 'عنوان «بصراحة»',
  honestText: 'نص «بصراحة»',
  helpsTitle: 'عنوان «بيساعد في»',
  helps: 'بيساعد في',
  doorsLabel: 'اسم الأبواب',
  doors: 'الأبواب',
  action: 'الزرار',
  sameTitle: 'عنوان «نفس الحاجة»',
  same: 'نفس الحاجة',
  journeyTitle: 'عنوان الرحلة',
  journeyLead: 'سطر الرحلة',
  journey: 'الرحلة',
  arrivalTitle: 'عنوان الوصول',
  arrivalLead: 'سطر الوصول',
  activitiesLabel: 'اسم الأنشطة',
  priceLabel: 'اسم السعر',
  trialLabel: 'اسم التجربة',
  details: 'التفاصيل',
  missing: '«مش متاح»',
  roomTitle: 'عنوان الغرفة',
  roomText: 'نص الغرفة',
  notYet: '«لسه»',
  layersTitle: 'عنوان الطبقات',
  layersLead: 'سطر الطبقات',
  layers: 'الطبقات',
  statement: 'البيان',
  principlesTitle: 'عنوان المبادئ',
  principles: 'المبادئ',
}
const WORLD_NAMES: Readonly<Record<string, string>> = Object.fromEntries(WORLD_KEYS.map((key) => [key, WORLD_META[key].nav]))

/** عنوان مفهوم للحقل من مساره، من غير بادئة المجموعة. */
export function pathLabel(path: string): string {
  const [, ...parts] = path.split('.')
  return parts
    .map((part) => (/^\d+$/.test(part) ? `${Number(part) + 1}` : (WORDS[part] ?? WORLD_NAMES[part] ?? part)))
    .join(' › ')
}
