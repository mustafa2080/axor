// نصوص «عالم AXOR» كلها في مكان واحد (الجولة 7، ADR-0057). أي كلمة الزائر بيشوفها في صفحات العوالم، أو
// المرشد بيقولها، أو مكتوبة على الكرة الأرضية، موجودة هنا وبس: ده الملف اللي يتعدّل عشان النص يتغيّر.
//
// قواعد المحتوى (docs/design/ai-navy-direction.md، قسم 8):
// - AXOR بتقدّم نظامين بس: STARK وCAPRINA. مفيش «خدمات»، ومفيش أي ميزة ذكاء اصطناعي في المنتج.
// - عوالم المستقبل والذكاء الاصطناعي والابتكار والرؤية «نظرة ورسالة»، مش منتجات ولا مزايا عندنا.
// - مفيش أرقام ولا أسماء شركات ولا إحصائيات. حقايق الأنظمة (الاسم، الحالة، السعر، التجربة) بتيجي من الكتالوج
//   العام وقت العرض، مش من هنا. CAPRINA ما نعرفش عنه غير اسمه وحالته، فمفيش ولا كلمة عن مزاياه.
// - كل بلوك عليه `draft: true`: النص مقترح ومستني تأكيد صاحب المشروع. طول ما البلوك مسودة صفحته `noindex`
//   وبرّه الـ sitemap (lib/seo.ts).

import { WORLD_KEYS, WORLD_META } from './world-meta.ts'
import type { WorldKey } from './world-meta.ts'
import type { WorldRoute } from './site-routes.ts'

export { WORLD_KEYS }
export type { WorldKey }

export const WORLD_ROUTE_OF: Readonly<Record<WorldKey, WorldRoute>> = {
  hub: 'world',
  future: 'worldFuture',
  ai: 'worldAi',
  business: 'worldBusiness',
  logistics: 'worldLogistics',
  owner: 'worldOwner',
  innovation: 'worldInnovation',
  vision: 'worldVision',
}

export function worldKeyOfRoute(route: string): WorldKey | null {
  return WORLD_KEYS.find((key) => WORLD_ROUTE_OF[key] === route) ?? null
}

/** وضعيات المرشد الأربعة (الصور في `public/images/world/mascot-<pose>-*.webp`). */
export type GuidePose = 'welcome' | 'pointing' | 'explaining' | 'thinking'
export const GUIDE_POSES: readonly GuidePose[] = ['welcome', 'pointing', 'explaining', 'thinking']

/** كود النظام في الكتالوج العام اللي العالم بيوصّل له. */
export type WorldSystem = 'stark' | 'caprina'

export interface GuideStep {
  pose: GuidePose
  text: string
  /** id قسم في الصفحة المرشد بيشاور عليه (بينزل له ويعلّمه). من غيره الخطوة كلام بس. */
  target?: string
}

export interface WorldOnward {
  /** العالم اللي بعده في الجولة. */
  next: WorldKey
  /** النظام اللي الإرشاد بيخلص عنده. */
  system: WorldSystem
}

export interface WorldPageContent {
  draft: boolean
  /** الاسم القصير في شريط العوالم وكروت المدخل. */
  nav: string
  title: string
  /** سطر تاني للعنوان بلون الإبراز (اختياري). */
  accent: string | null
  lead: string
  /** سطر واحد على كارت العالم في المدخل. */
  card: string
  description: string
  guide: readonly GuideStep[]
  onward: WorldOnward
}

export interface TextItem {
  title: string
  text: string
}

export interface GlobePoint extends TextItem {
  id: string
  /** خط العرض والطول بالدرجات (شمال وشرق موجب). المكان للشكل بس، مش معلومة عن المنطقة. */
  lat: number
  lon: number
}

export interface AiStage {
  id: 'ask' | 'understand' | 'decide'
  label: string
  title: string
  /** نص لكل جمهور: شركة شحن، أو صاحب بيزنس. */
  shipping: string
  owner: string
}

export interface WorldContent {
  guide: {
    draft: boolean
    /** اسم المرشد المقترح. صاحب المشروع يقدر يغيّره من هنا. */
    name: string
    alt: string
    regionLabel: string
    next: string
    previous: string
    skip: string
    dismiss: string
    recall: string
    /** «خطوة 2 من 4». */
    stepOf: string
    start: string
    onwardNext: string
    onwardSystem: string
    /** ملف مجسّم المرشد (GLB) تحت `/models/`. تبديل الروبوت = ملف تاني هنا (docs/brand/README.md). */
    modelUrl: string
  }
  chrome: {
    draft: boolean
    navLabel: string
    exit: string
    /** فتحة فيديو الرؤية: مقفولة، وما بترسمش حاجة لحد ما يبقى فيه فيديو حقيقي. */
    video: { enabled: boolean; url: string | null; label: string }
  }
  hub: WorldPageContent & {
    welcome: string
    cardsLabel: string
    systemsLabel: string
    systemsTitle: string
    systemsText: string
    systemsLink: string
    plansLink: string
    comingSoon: string
    available: string
    priceFrom: string
    /** سطر واحد تحت اسم STARK في آخر المدخل: هو لمين (المعروف عنه بس). */
    starkLine: string
    /** السطر الهادي عن النظام اللي لسه جاي (من غير أي وصف له). */
    soonLine: string
    /** رابط هادي لأول عالم في الجولة. */
    tourLink: string
  }
  future: WorldPageContent & {
    globeLabel: string
    globeHelp: string
    pointsLabel: string
    pointsNote: string
    points: readonly GlobePoint[]
    shiftsTitle: string
    shifts: readonly TextItem[]
  }
  ai: WorldPageContent & {
    imageAlt: string
    stripTitle: string
    stripLead: string
    audienceLabel: string
    audiences: { shipping: string; owner: string }
    stages: readonly AiStage[]
    honestTitle: string
    honestText: string
    helpsTitle: string
    helps: readonly TextItem[]
  }
  business: WorldPageContent & {
    doorsLabel: string
    doors: { logistics: TextItem & { action: string; imageAlt: string }; owner: TextItem & { action: string; imageAlt: string } }
    sameTitle: string
    same: readonly TextItem[]
  }
  logistics: WorldPageContent & {
    imageAlt: string
    journeyTitle: string
    journeyLead: string
    journey: readonly TextItem[]
    arrivalTitle: string
    arrivalLead: string
    activitiesLabel: string
    priceLabel: string
    trialLabel: string
    details: string
    plans: string
    trial: string
    missing: string
  }
  owner: WorldPageContent & {
    roomTitle: string
    roomText: string
    notYet: string
    systems: string
    logistics: string
    missing: string
  }
  innovation: WorldPageContent & {
    imageAlt: string
    layersTitle: string
    layersLead: string
    layers: readonly TextItem[]
    closingTitle: string
    closingText: string
  }
  vision: WorldPageContent & {
    imageAlt: string
    statement: string
    principlesTitle: string
    principles: readonly TextItem[]
    closing: string
  }
}

export const DEFAULT_WORLD: WorldContent = {
  guide: {
    draft: true,
    name: 'أكسو',
    alt: 'روبوت أبيض ودود بعيون سماوية مدوّرة، مرشد الزائر في عالم AXOR',
    regionLabel: 'مرشد عالم AXOR',
    next: 'التالي',
    previous: 'السابق',
    skip: 'تخطّي',
    dismiss: 'إخفاء المرشد',
    recall: 'المرشد',
    stepOf: 'خطوة {n} من {total}',
    start: 'يلا نستكشف',
    onwardNext: 'العالم اللي بعده',
    onwardSystem: 'شوف النظام',
    modelUrl: '/models/guide-robot.glb',
  },
  chrome: {
    draft: true,
    navLabel: 'عوالم AXOR',
    exit: 'الأنظمة والباقات',
    video: { enabled: false, url: null, label: 'شوف رؤيتنا' },
  },
  hub: {
    ...WORLD_META.hub,
    accent: 'ادخل وشوف بكرة شكله إيه',
    lead: 'خمس عوالم، وكلها بتوصّلك لنظامين: STARK وCAPRINA.',
    card: 'المدخل',
    welcome: 'أهلًا بك في عالم AXOR. دعني أريك كيف يمكن للمستقبل أن يغير عالمك.',
    cardsLabel: 'العوالم',
    systemsLabel: 'الأنظمة',
    systemsTitle: 'كل العوالم بتوصّل هنا',
    systemsText: 'AXOR بتقدّم نظامين. واحد متاح النهارده، والتاني جاي.',
    systemsLink: 'كل الأنظمة',
    plansLink: 'الباقات والأسعار',
    comingSoon: 'قريباً',
    available: 'متاح',
    priceFrom: 'الباقات من',
    starkLine: 'نظام شركات الشحن واللوجستيات، وشغال دلوقتي.',
    soonLine: 'النظام التاني على AXOR. لسه جاي.',
    tourLink: 'أو ابدأ الجولة من عالم المستقبل',
    guide: [
      { pose: 'pointing', text: 'دي الكرة الأرضية بتاعتنا. كل نقطة عليها اتجاه بيغيّر شكل الشغل.', target: 'world-globe' },
      { pose: 'explaining', text: 'حواليها خمس عوالم. كل واحد تجربة لوحده: المستقبل، الذكاء الاصطناعي، حلول الأعمال، الابتكار، ورؤيتنا.', target: 'world-cards' },
      { pose: 'welcome', text: 'وفي الآخر كله بيوصّل لنظامين حقيقيين: STARK وCAPRINA. تحب نبدأ بعالم المستقبل؟', target: 'world-systems' },
    ],
    onward: { next: 'future', system: 'stark' },
  },
  future: {
    ...WORLD_META.future,
    accent: 'العالم بيتغيّر، وشغلك معاه',
    lead: 'لفّ الكرة واختار نقطة. كل نقطة اتجاه عام بيغيّر طريقة الشغل حوالينا.',
    card: 'كرة أرضية تفاعلية، وعليها الاتجاهات اللي بتغيّر الشغل.',
    globeLabel: 'كرة أرضية رقمية بتلف، وعليها ست نقط مضيّة',
    globeHelp: 'اسحب الكرة عشان تلفّها، أو اختار اتجاه من القايمة.',
    pointsLabel: 'الاتجاهات',
    pointsNote: 'أماكن النقط على الكرة للشكل بس. دي اتجاهات عامة، مش إحصائيات عن منطقة بعينها.',
    points: [
      { id: 'commerce', lat: 48, lon: 10, title: 'البيع من غير حدود', text: 'البيع والشرا بقوا بيحصلوا أونلاين أكتر، والعميل بقى متوقّع يطلب من أي مكان وفي أي وقت.' },
      { id: 'logistics', lat: 27, lon: 31, title: 'شحنة متشافة طول الطريق', text: 'العميل بقى عايز يعرف شحنته فين في كل لحظة. التتبع بقى جزء من الخدمة نفسها، مش إضافة عليها.' },
      { id: 'payments', lat: 20, lon: 78, title: 'دفع رقمي جنب الكاش', text: 'الدفع الرقمي بيكبر جنب الدفع عند الاستلام، والتحصيل بقى محتاج متابعة أدق من الأول.' },
      { id: 'mobile', lat: 2, lon: 22, title: 'الموبايل هو المكتب', text: 'الموبايل بقى باب الشغل الأول: الطلب والمتابعة والتواصل من نفس الشاشة اللي في الجيب.' },
      { id: 'data', lat: 40, lon: -98, title: 'القرار بالأرقام', text: 'اللي بيسجّل شغله بانتظام بيشوف صورته أوضح، وبياخد قراره على أرقام مش على إحساس.' },
      { id: 'anywhere', lat: -14, lon: -52, title: 'فريق في أكتر من مكان', text: 'الفرق بقت تشتغل من أماكن مختلفة، والنظام اللي على الإنترنت بيخلّيهم كلهم على نفس المعلومة.' },
    ],
    shiftsTitle: 'إيه اللي بيتغيّر فعلاً؟',
    shifts: [
      { title: 'السرعة بقت متوقّعة', text: 'العميل ما بقاش يستنى رد بكرة. اللي بيعرف يرد ويتابع بسرعة بيكسب ثقته.' },
      { title: 'الورق بيقل', text: 'الدفاتر والملفات المتفرقة بتتحول لسجل واحد الكل بيشوفه.' },
      { title: 'الوضوح بقى ميزة', text: 'شركة عارفة أرقامها ومواعيدها بتتحرك أهدى وأثبت من شركة بتخمّن.' },
    ],
    guide: [
      { pose: 'welcome', text: 'ده عالم المستقبل. الكرة دي بتلف معاك: اسحبها بإيدك وشوفها من أي ناحية.', target: 'world-globe' },
      { pose: 'pointing', text: 'جنبها ست اتجاهات. اختار واحد والكرة هتلف له وتقولك حكايته في سطرين.', target: 'world-points' },
      { pose: 'thinking', text: 'السؤال مش «المستقبل جاي ولا لأ». السؤال: شغلك جاهز له قد إيه؟', target: 'world-shifts' },
      { pose: 'explaining', text: 'تعال نشوف الذكاء الاصطناعي بيدخل في الصورة دي إزاي. ولو مستعجل، نظام STARK على بعد ضغطة.' },
    ],
    onward: { next: 'ai', system: 'stark' },
  },
  ai: {
    ...WORLD_META.ai,
    accent: 'يساعدك تفكّر، والقرار ليك',
    lead: 'إزاي الذكاء الاصطناعي ممكن يساعد الناس والشركات يفهموا شغلهم أحسن؟ جرّب الخطوات التلاتة.',
    card: 'تسأل، يفهم، وإنت اللي تقرر.',
    imageAlt: 'رسم توضيحي لشبكة عصبية مضيئة بخطوط ونقط سماوية على خلفية كحلي',
    stripTitle: 'من السؤال للقرار',
    stripLead: 'اختار إنت مين، وامشي في التلات خطوات.',
    audienceLabel: 'إنت مين؟',
    audiences: { shipping: 'شركة شحن', owner: 'صاحب بيزنس' },
    stages: [
      {
        id: 'ask',
        label: 'تسأل',
        title: 'كل حاجة بتبدأ بسؤال',
        shipping: 'زي: «إيه الشحنات اللي اتأخرت الأسبوع ده، وفين؟» سؤال بسيط بلغتك، من غير ما تدوّر في عشر جداول.',
        owner: 'زي: «إيه اللي بيتباع أكتر الشهر ده، وإيه اللي واقف؟» سؤال بسيط بلغتك، من غير ما تفتح عشر ملفات.',
      },
      {
        id: 'understand',
        label: 'يفهم',
        title: 'بيقرا كتير في وقت قليل',
        shipping: 'الذكاء الاصطناعي شاطر في إنه يلاقي النمط وسط بيانات كتير: تأخير بيتكرر في منطقة معينة، أو يوم في الأسبوع الضغط فيه أعلى.',
        owner: 'الذكاء الاصطناعي شاطر في إنه يلاقي النمط وسط بيانات كتير: صنف بيخلص بدري كل شهر، أو مصروف بيزيد بهدوء.',
      },
      {
        id: 'decide',
        label: 'تقرر',
        title: 'الصورة قدامك، والقرار ليك',
        shipping: 'هو بيرتّب الصورة ويقترح. إنت اللي عارف مناديبك وعملاءك، وإنت اللي بتختار تعمل إيه.',
        owner: 'هو بيرتّب الصورة ويقترح. إنت اللي عارف سوقك وعملاءك، وإنت اللي بتختار تعمل إيه.',
      },
    ],
    honestTitle: 'كلمة صريحة',
    honestText: 'الصفحة دي بتتكلم عن اتجاه الذكاء الاصطناعي عموماً، مش عن ميزة في أنظمتنا. اللي أنظمتنا بتعمله فعلاً مكتوب في صفحاتها، بالحرف.',
    helpsTitle: 'بيساعد في إيه بالظبط؟',
    helps: [
      { title: 'يختصر الوقت', text: 'اللي كان بياخد ساعات مراجعة ممكن يتلخّص في دقايق.' },
      { title: 'يلفت النظر', text: 'بينبّه لحاجة خارجة عن المعتاد قبل ما تكبر.' },
      { title: 'يسيب الحكم للإنسان', text: 'أحسن استخدام ليه لما يبقى مساعد جنبك، مش بديل عنك.' },
    ],
    guide: [
      { pose: 'welcome', text: 'ده عالم الذكاء الاصطناعي. مش هنتكلم خيال علمي، هنتكلم عن اللي بيفيد الشغل.' },
      { pose: 'pointing', text: 'قولي الأول إنت مين: شركة شحن ولا صاحب بيزنس؟ الأمثلة هتتغيّر معاك.', target: 'world-ai-strip' },
      { pose: 'explaining', text: 'تلات خطوات: تسأل، هو يفهم، وإنت تقرر. اضغط على كل خطوة وشوف.', target: 'world-ai-strip' },
      { pose: 'thinking', text: 'وخد بالك: ده كلام عن الاتجاه العام. أنظمتنا مكتوب عنها اللي بتعمله فعلاً وبس.', target: 'world-ai-honest' },
      { pose: 'welcome', text: 'جاهز تشوف حلول الأعمال؟ جوّاها عالمين: شركات الشحن، وأصحاب الأعمال.' },
    ],
    onward: { next: 'business', system: 'stark' },
  },
  business: {
    ...WORLD_META.business,
    accent: 'بابين، وكل باب عالم',
    lead: 'شغلك شحن ولوجستيات؟ ولا إنت صاحب بيزنس؟ اختار الباب اللي يشبهك.',
    card: 'بابين: شركات الشحن، وأصحاب الأعمال.',
    doorsLabel: 'العالمين',
    doors: {
      logistics: {
        title: 'عالم شركات الشحن واللوجستيات',
        text: 'رحلة الشحنة من أول الطلب لحد التسليم، وفي آخرها نظام STARK.',
        action: 'ادخل عالم الشحن',
        imageAlt: 'رسم توضيحي لساحة تحميل بالليل فيها عربيات نقل وطرود على سير، وفوقها خطوط سماوية مضيئة بتوصّل بين النقط',
      },
      owner: {
        title: 'عالم أصحاب الأعمال',
        text: 'العالم ده بيوصّل لنظام CAPRINA، وهو لسه جاي قريب.',
        action: 'ادخل عالم أصحاب الأعمال',
        imageAlt: 'رسم توضيحي لشاشات هولوجرام سماوية عليها رسوم بيانية في أوضة هادية بالليل',
      },
    },
    sameTitle: 'عالمين، وحساب واحد',
    same: [
      { title: 'حساب شركة واحد', text: 'أي نظام تشترك فيه على AXOR بيبقى تحت نفس حساب شركتك.' },
      { title: 'تجربة قبل الاشتراك', text: 'شروط التجربة المجانية مكتوبة في صفحة التجربة، من غير بيانات دفع.' },
      { title: 'السعر قدامك', text: 'الباقات والأسعار في صفحة واحدة قبل ما تسجّل.' },
    ],
    guide: [
      { pose: 'welcome', text: 'هنا حلول الأعمال. قدامك بابين، وكل باب بيفتح على عالم مختلف.', target: 'world-doors' },
      { pose: 'pointing', text: 'الباب الأول لشركات الشحن واللوجستيات، وفي آخره نظام STARK اللي شغال دلوقتي.', target: 'world-door-logistics' },
      { pose: 'explaining', text: 'الباب التاني لأصحاب الأعمال، وفي آخره CAPRINA. لسه قريباً، فمش هقولك عنه حاجة مش متأكد منها.', target: 'world-door-owner' },
      { pose: 'thinking', text: 'تحب تبدأ بأنهي باب؟ أنا رايح على عالم الشحن.' },
    ],
    onward: { next: 'logistics', system: 'stark' },
  },
  logistics: {
    ...WORLD_META.logistics,
    accent: 'رحلة شحنة، من الطلب للتسليم',
    lead: 'كل شحنة ليها طريق. امشي معانا المحطات، وفي آخر الطريق هتلاقي STARK.',
    card: 'رحلة الشحنة محطة محطة، وفي آخرها STARK.',
    imageAlt: 'رسم توضيحي لساحة تحميل بالليل فيها عربيات نقل وطرود على سير، وفوقها خطوط سماوية مضيئة بتوصّل بين النقط',
    journeyTitle: 'طريق الشحنة',
    journeyLead: 'دي المحطات اللي أي شركة شحن بتعدّي عليها كل يوم.',
    journey: [
      { title: 'الطلب بيتسجّل', text: 'عميل طلب شحنة. أول خطوة إن بياناتها تتكتب مرة واحدة وصح.' },
      { title: 'الشحنة بتتجهّز', text: 'بتتراجع وتتحدد وجهتها، وتتوزّع على اللي هيوصّلها.' },
      { title: 'في الطريق', text: 'الشحنة مع المندوب، والشركة والعميل عايزين يعرفوا هي فين.' },
      { title: 'التسليم', text: 'وصلت، أو اتأجلت، أو رجعت. كل حالة لازم تتسجّل بوضوح.' },
      { title: 'الحساب بيتقفل', text: 'التحصيل والمستحقات بيتراجعوا، والصورة المالية بتبان.' },
    ],
    arrivalTitle: 'آخر الطريق:',
    arrivalLead: 'ده النظام اللي AXOR بتقدّمه لشركات الشحن. اللي تحت ده من الكتالوج نفسه.',
    activitiesLabel: 'الأنشطة',
    priceLabel: 'الباقات من',
    trialLabel: 'التجربة المجانية',
    details: 'تفاصيل النظام',
    plans: 'الباقات والأسعار',
    trial: 'شروط التجربة المجانية',
    missing: 'النظام ده مش معروض دلوقتي. شوف الأنظمة المتاحة.',
    guide: [
      { pose: 'welcome', text: 'أهلاً في عالم الشحن. هنمشي مع شحنة واحدة من أول الطلب لحد ما تتسلّم.' },
      { pose: 'pointing', text: 'خمس محطات على الخط ده. دي حكاية كل شحنة، في أي شركة شحن.', target: 'world-journey' },
      { pose: 'explaining', text: 'وآخر الخط نظام STARK. الاسم والأنشطة والسعر ومدة التجربة هنا من الكتالوج، زي ما هي.', target: 'world-arrival' },
      { pose: 'welcome', text: 'من هنا تقدر تشوف تفاصيل STARK وباقاته، أو تكمل معايا لعالم أصحاب الأعمال.' },
    ],
    onward: { next: 'owner', system: 'stark' },
  },
  owner: {
    ...WORLD_META.owner,
    accent: null,
    lead: 'العالم ده بيوصّل لنظام تاني من AXOR، ولسه في الطريق.',
    card: 'باب نظام CAPRINA. قريباً.',
    roomTitle: 'الأوضة دي لسه بتتجهّز',
    roomText: 'تفاصيل النظام هتتعلن أول ما يتفتح. مش هنكتب هنا حاجة قبل ما تبقى حقيقية.',
    notYet: 'الاشتراك لسه مش متاح.',
    systems: 'كل الأنظمة',
    logistics: 'شوف عالم الشحن',
    missing: 'النظام ده مش معروض دلوقتي.',
    guide: [
      { pose: 'welcome', text: 'ده عالم أصحاب الأعمال. هادي شوية دلوقتي، وده مقصود.' },
      { pose: 'thinking', text: 'النظام اللي هنا اسمه CAPRINA، وحالته «قريباً». مش هوصف لك حاجة لسه ما اتعلنتش.', target: 'world-room' },
      { pose: 'explaining', text: 'لحد ما يتفتح، تقدر تشوف الأنظمة المتاحة، أو تكمل معايا لعالم الابتكار.' },
    ],
    onward: { next: 'innovation', system: 'caprina' },
  },
  innovation: {
    ...WORLD_META.innovation,
    accent: 'المستقبل بيتبني طبقة فوق طبقة',
    lead: 'مفيش تقنية بتغيّر الشغل لوحدها. اللي بيغيّره إن الطبقات تتركّب صح. افتح كل طبقة.',
    card: 'التقنيات والأفكار اللي بتبني اللي جاي.',
    imageAlt: 'رسم توضيحي لمجسمات هندسية شبكية سماوية طايرة فوق ترابيزة شغل في ورشة بالليل',
    layersTitle: 'أربع طبقات',
    layersLead: 'من تحت لفوق: كل طبقة واقفة على اللي قبلها.',
    layers: [
      { title: 'الأساس: بيانات مترتبة', text: 'كل حاجة بتبدأ بإن المعلومة تتكتب مرة واحدة، في مكان واحد، وبشكل الكل فاهمه.' },
      { title: 'الاتصال: الكل على نفس الصفحة', text: 'لما كل الأطراف تشوف نفس المعلومة في نفس اللحظة، سوء الفهم بيقل.' },
      { title: 'الأتمتة: المتكرر يمشي لوحده', text: 'الشغل اللي بيتعاد كل يوم بنفس الشكل ما يستاهلش وقت بني آدم.' },
      { title: 'القرار: صورة واضحة', text: 'فوق كل ده تقارير بتقول الحقيقة ببساطة، عشان القرار يتاخد وإنت شايف.' },
    ],
    closingTitle: 'الابتكار مش استعراض',
    closingText: 'بنقيسه بسؤال واحد: هل خلّى يوم الشغل أسهل؟ لو آه، يبقى ابتكار. لو لأ، يبقى زينة.',
    guide: [
      { pose: 'welcome', text: 'ده عالم الابتكار. مش هوريك اختراعات، هوريك الترتيب اللي بيخلّي أي تقنية تنفع.' },
      { pose: 'pointing', text: 'أربع طبقات فوق بعض. اضغط على أي واحدة عشان تتفتح.', target: 'world-layers' },
      { pose: 'thinking', text: 'واسأل نفسك عند كل طبقة: شغلي واقف فين فيها؟', target: 'world-layers' },
      { pose: 'explaining', text: 'فاضل عالم واحد: رؤية AXOR. وبعده الأنظمة مستنياك.' },
    ],
    onward: { next: 'vision', system: 'stark' },
  },
  vision: {
    ...WORLD_META.vision,
    accent: null,
    lead: 'رسالتنا عن مستقبل الإنسان والتكنولوجيا، في كلام قليل.',
    card: 'رسالتنا عن الإنسان والتكنولوجيا.',
    imageAlt: 'رسم توضيحي لإيد إنسان وإيد روبوت بيقرّبوا من بعض وبينهم نقطة ضوء سماوية',
    statement: 'التكنولوجيا مكانها جنب الإنسان، مش بداله.',
    principlesTitle: 'تلات حاجات مصدّقين فيها',
    principles: [
      { title: 'الوضوح قبل الإبهار', text: 'النظام الكويس هو اللي تفهمه من أول مرة، مش اللي يبهرك وبعدين يتوّهك.' },
      { title: 'الإنسان هو اللي بيقرر', text: 'الأدوات بتجهّز الصورة. الحكم والمسؤولية عند صاحب الشغل.' },
      { title: 'نقول اللي عندنا بس', text: 'اللي النظام بيعمله بنكتبه، واللي لسه ما اتعملش بنقول عليه «قريباً».' },
    ],
    closing: 'وده اللي بنحاول نعمله في كل نظام بنقدّمه.',
    guide: [
      { pose: 'welcome', text: 'وصلنا لآخر عالم: رؤية AXOR. هنا الكلام قليل ومقصود.' },
      { pose: 'thinking', text: 'جملة واحدة بتلخّصنا: التكنولوجيا جنب الإنسان، مش بداله.', target: 'world-statement' },
      { pose: 'explaining', text: 'وتلات حاجات بنمشي عليها. اقراهم على مهلك.', target: 'world-principles' },
      { pose: 'welcome', text: 'خلصت الجولة، ومبسوط إنك كملتها معايا. الأنظمة والباقات من هنا.' },
    ],
    onward: { next: 'hub', system: 'stark' },
  },
}

/** محتوى صفحة عالم (الجزء المشترك) بمفتاحه. */
export function worldPage(content: WorldContent, key: WorldKey): WorldPageContent {
  return content[key]
}

/** البلوكات اللي لسه مسودة (للتقرير ولقاعدة الفهرسة). */
export function draftBlocks(content: WorldContent): string[] {
  return (Object.keys(content) as Array<keyof WorldContent>).filter((key) => content[key].draft)
}

/** «خطوة 2 من 4». */
export function stepOfLabel(content: WorldContent, index: number, total: number): string {
  return content.guide.stepOf.replace('{n}', String(index + 1)).replace('{total}', String(total))
}

/** كل النصوص اللي جوه قيمة (للاختبارات: مفيش نص فاضي، ومفيش كلمة ممنوعة). */
export function allStrings(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(allStrings)
  if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(allStrings)
  return []
}
