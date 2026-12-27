import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { RouteCaller } from './modules/route-inventory.js';
import { INVENTORY as ALWAYS, MFA_INVENTORY, PUBLIC, RULES, SIGNED } from './modules/route-inventory.js';

// docs/api/routes.md is generated from the access table that route-guard.integration.test.ts
// proves against the running app, plus the one-line notes below. This test fails when the file
// and the table disagree, so the reference cannot go stale. To regenerate:
//   UPDATE_API_DOCS=1 pnpm --filter backend exec vitest run src/api-reference.test.ts
const INVENTORY = { ...ALWAYS, ...MFA_INVENTORY };
const DOC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../docs/api/routes.md');

const NOTES: Record<string, string> = {
  'GET /api/v1/health': 'الخادم شغال. من غير قاعدة بيانات.',
  'GET /api/v1/health/ready': 'الخادم وقاعدة البيانات جاهزين. `503` لو القاعدة مش بترد.',
  'GET /api/v1/catalog/products': 'الأنظمة المنشورة وأنشطتها.',
  'GET /api/v1/catalog/products/:productCode/plans': 'باقات نظام واحد (فلتر اختياري بالنشاط).',
  'POST /api/v1/auth/register': 'شركة جديدة وصاحبها. بيفتح جلسة.',
  'POST /api/v1/auth/login': 'دخول. نفس الرد `401` لأي سبب فشل.',
  'POST /api/v1/auth/refresh': 'تجديد الجلسة من كوكي الـ refresh (بيتدور كل مرة).',
  'POST /api/v1/auth/logout': 'خروج وإلغاء جلسة الجهاز ده.',
  'GET /api/v1/auth/me': 'بيانات المستخدم الحالي وصلاحياته، ومعاها `mustChangePassword`. مسموح لحساب لسه لازم يغير كلمة المرور.',
  'PATCH /api/v1/auth/me': 'تعديل الاسم.',
  'POST /api/v1/auth/change-password': 'تغيير كلمة المرور. بيخرج كل الأجهزة التانية. مسموح لحساب لسه لازم يغير كلمة المرور، وبيشيل العلامة.',
  'GET /api/v1/auth/sessions': 'جلساتي الحية (ADR-0033).',
  'POST /api/v1/auth/sessions/revoke-others': 'خروج من كل الأجهزة التانية.',
  'POST /api/v1/auth/password-reset/request': 'طلب رابط استعادة. دايماً `202`. موجود بس مع `AUTH_EMAIL_ENABLED=true`.',
  'POST /api/v1/auth/password-reset/confirm': 'كلمة مرور جديدة برابط الاستعادة. موجود بس مع `AUTH_EMAIL_ENABLED=true`.',
  'POST /api/v1/auth/email-verification/request': 'إرسال رابط تأكيد البريد. موجود بس مع `AUTH_EMAIL_ENABLED=true`.',
  'POST /api/v1/auth/email-verification/confirm': 'تأكيد البريد بالرابط. موجود بس مع `AUTH_EMAIL_ENABLED=true`.',
  'POST /api/v1/auth/invitation/preview': 'اسم الشركة والبريد والدور قبل ما المدعو ينضم. الرابط نفسه هو الإثبات، وما بيتستهلكش هنا (ADR-0066).',
  'POST /api/v1/auth/invitation/accept': 'المدعو بيختار كلمة مروره وينضم. الرابط مرة واحدة، والشركة والدور من الدعوة مش من الطلب. بيفتح جلسة.',
  'GET /api/v1/site/home': 'محتوى الصفحة الرئيسية المنشور.',
  'GET /api/v1/site/pages/:key': 'محتوى صفحة معلومات: `faq` `contact` `terms` `privacy`.',
  'GET /api/v1/admin/site/home': 'محتوى الرئيسية للمحرر.',
  'PUT /api/v1/admin/site/home': 'حفظ محتوى الرئيسية (بيتحقق من رقم النسخة).',
  'GET /api/v1/admin/site/pages/:key': 'محتوى صفحة معلومات للمحرر.',
  'PUT /api/v1/admin/site/pages/:key': 'حفظ صفحة معلومات.',
  'GET /api/v1/media/:name': 'صورة مرفوعة (WebP). الاسم عشوائي والملف ما بيتغيرش، فبتتخزن عند المتصفح سنة.',
  'GET /api/v1/admin/media': 'مكتبة الصور: الأحدث الأول.',
  'POST /api/v1/admin/media': 'رفع صورة: الـ body هو الصورة نفسها (JPG/PNG/WebP لحد 8 ميجا). بتتصغّر لـ 3 عروض WebP ومن غير بيانات الكاميرا.',
  'DELETE /api/v1/admin/media/:id': 'مسح صورة من المكتبة. بيترفض بـ 409 لو صفحة محفوظة لسه بتستخدمها.',
  'GET /api/v1/subscriptions': 'اشتراكات شركتي.',
  'POST /api/v1/subscriptions/trial': 'بدء تجربة مجانية لباقة.',
  'POST /api/v1/subscriptions/:productCode/cancel': 'إلغاء اشتراك شركتي في نظام.',
  'GET /api/v1/admin/subscriptions':
    'كل الاشتراكات. بحث باسم الشركة `q`، وفلاتر `status` و`productCode` (ترقيم بالـ `cursor` من `meta.nextCursor`، و`offset` لسه شغال).',
  'POST /api/v1/admin/tenants/:id/subscriptions':
    'اشتراك جديد لشركة ما عندهاش النظام ده: `trial` أو `paid` بعدد `days`. `409` لو النظام عندها أصلاً أو الشركة مش شغالة.',
  'POST /api/v1/admin/subscriptions/:id/activate': 'تفعيل اشتراك يدوياً.',
  'POST /api/v1/admin/subscriptions/:id/cancel': 'إلغاء اشتراك.',
  'POST /api/v1/admin/subscriptions/:id/extend-trial': 'تمديد تجربة.',
  'GET /api/v1/admin/catalog': 'الأنظمة والأنشطة والباقات للإدارة (ترقيم).',
  'POST /api/v1/admin/catalog/products': 'نظام جديد.',
  'PATCH /api/v1/admin/catalog/products/:id': 'تعديل نظام أو حالته.',
  'POST /api/v1/admin/catalog/products/:id/activities': 'نشاط جديد لنظام.',
  'PATCH /api/v1/admin/catalog/activities/:id': 'تعديل نشاط.',
  'POST /api/v1/admin/catalog/products/:id/plans': 'باقة جديدة.',
  'POST /api/v1/admin/catalog/plans/:id/versions': 'نسخة جديدة من باقة (سعر، حدود، تجربة).',
  'PATCH /api/v1/admin/catalog/plans/:id': 'تعديل باقة أو حالتها.',
  'GET /api/v1/admin/audit-logs': 'سجل التدقيق. فلاتر `action` و`tenantId` و`actorUserId` والأيام `from` و`to` (بتوقيت المنصة، والاتنين داخلين)، ترقيم بالـ `before`.',
  'GET /api/v1/members': 'أعضاء شركتي. بحث في الاسم والبريد `q`، وفلاتر `role` و`status` (ترقيم بالـ `cursor`، و`offset` لسه شغال).',
  'GET /api/v1/members/usage': 'المقاعد المستخدمة مقابل حد الباقة (`limit: null` = من غير حد).',
  'POST /api/v1/members/invitations': 'دعوة عضو بالبريد والدور. بتاخد مقعد من الباقة. الرابط بيظهر مرة واحدة وصالح 7 أيام (ADR-0066).',
  'POST /api/v1/members/:id/invitation': 'رابط جديد لحد لسه ما انضمش. القديم بيقف.',
  'DELETE /api/v1/members/:id/invitation': 'سحب دعوة لسه ما اتقبلتش. المقعد والبريد بيرجعوا.',
  'PATCH /api/v1/members/:id/role': 'تغيير دور عضو.',
  'POST /api/v1/members/:id/disable': 'تعطيل عضو.',
  'POST /api/v1/members/:id/enable': 'إعادة تفعيل عضو.',
  'GET /api/v1/admin/tenants': 'الشركات مع باقاتها وأقرب تجديد (ترقيم بالـ `cursor`، فلتر بالحالة، بحث بالاسم، ترتيب بأقرب تجديد).',
  'POST /api/v1/admin/tenants': 'شركة جديدة لعميل ودعوة لصاحبها. الرابط بيظهر مرة واحدة (ADR-0066).',
  'POST /api/v1/admin/tenants/:id/owner-invitation': 'رابط جديد لصاحب شركة لسه ما انضمش. `409` لو انضم.',
  'POST /api/v1/admin/tenants/:id/suspend': 'تعليق شركة. محتاج سبب وكلمة مرور الموظف تاني (ADR-0034).',
  'POST /api/v1/admin/tenants/:id/reactivate': 'إعادة تفعيل شركة.',
  'GET /api/v1/admin/overview': 'مؤشرات لوحة الإدارة.',
  'GET /api/v1/company/profile': 'ملف شركتي: الاسم، بيانات التواصل، المقاعد، الاشتراكات مع عدّاد التجديد. من غير ملاحظة الموظفين.',
  'PATCH /api/v1/company/profile': 'تعديل بيانات التواصل بتاعة شركتي. الفاضي بيتخزن `null`. بيتسجل في سجل التدقيق.',
  'GET /api/v1/company/audit-logs': 'سجل أحداث شركتي، الأحدث أولاً. فلاتر `action` والأيام `from` و`to` (ترقيم بالـ `cursor`). من غير تفاصيل ولا بريد موظفي المنصة.',
  'GET /api/v1/company/tickets': 'طلبات شركتي للمنصة، الأحدث نشاطاً أولاً (بحث في العنوان `q`، فلاتر `status` و`kind`، ترقيم بالـ `cursor`) (ADR-0066).',
  'POST /api/v1/company/tickets': 'طلب جديد: `kind` و`subject` و`message`. لحد 20 طلب مستني. بيقبل `Idempotency-Key`.',
  'GET /api/v1/company/tickets/:id': 'طلب واحد برسايله. موظف المنصة بيظهر من غير اسم.',
  'POST /api/v1/company/tickets/:id/messages': 'رد من الشركة. بيرجّع الطلب مفتوح حتى لو كان مقفول. بيقبل `Idempotency-Key`.',
  'POST /api/v1/company/tickets/:id/close': 'قفل الطلب من ناحية الشركة.',
  'GET /api/v1/company/notifications': 'آخر 20 إشعار: إعلانات المنصة، والطلبات اللي اترد عليها، والاشتراكات اللي قرّبت تخلص. و`meta.unread` عدد الجديد.',
  'POST /api/v1/company/notifications/seen': 'المستخدم فتح الإشعارات: كل اللي لحد `until` (وقت أحدث إشعار اتعرض) بقى مقروء.',
  'GET /api/v1/admin/tickets': 'طلبات كل الشركات. بحث في العنوان واسم الشركة `q`، وفلاتر `status` و`kind`. `status=open` الأقدم انتظاراً أولاً، غير كده الأحدث أولاً (ترقيم بالـ `cursor`).',
  'GET /api/v1/admin/tickets/waiting': 'عدد الطلبات المستنية رد، للرقم اللي جنب القايمة.',
  'GET /api/v1/admin/notifications': 'جرس الموظفين: آخر 10 طلبات مستنية رد، وآخر 10 اشتراكات دخلت أسبوعها الأخير. و`meta.unread` عدد الجديد.',
  'POST /api/v1/admin/notifications/seen': 'الموظف فتح الجرس: كل اللي لحد `until` (وقت أحدث إشعار اتعرض) بقى مقروء.',
  'GET /api/v1/admin/tickets/:id': 'طلب واحد بكل رسايله واسم الشركة.',
  'POST /api/v1/admin/tickets/:id/messages': 'رد المنصة. الحالة بتبقى `answered`. `409` على طلب مقفول. بيقبل `Idempotency-Key`.',
  'POST /api/v1/admin/tickets/:id/close': 'قفل الطلب من ناحية المنصة.',
  'GET /api/v1/admin/announcements': 'الإعلانات، الأحدث أولاً. فلتر `state` = `live` أو `ended` (ترقيم بالـ `cursor`).',
  'POST /api/v1/admin/announcements': 'إعلان لشركة واحدة (`tenantId`) أو لكل الشركات، بمدة `days` أو لحد ما يتوقف. بيقبل `Idempotency-Key`.',
  'PATCH /api/v1/admin/announcements/:id': 'تعديل إعلان لسه ظاهر (العنوان والنص والأهمية والمدة). `409` لو وقف.',
  'DELETE /api/v1/admin/announcements/:id': 'مسح إعلان اتنشر بالغلط. عنوانه بيفضل في سجل التدقيق.',
  'POST /api/v1/admin/announcements/:id/end': 'وقف إعلان دلوقتي.',
  'GET /api/v1/admin/dashboard': 'مؤشرات لوحة التحكم: الشركات، الاشتراكات، التجديدات المستحقة والمتأخرة، المقاعد.',
  'GET /api/v1/admin/renewals': 'قائمة التجديدات، الأقرب أولاً (`within`، `includeOverdue`، `productCode`، `status`، بحث باسم الشركة `q`، `cursor`).',
  'GET /api/v1/admin/renewals/calendar': 'تقويم التجديدات لشهر (`month=YYYY-MM` بتوقيت المنصة).',
  'GET /api/v1/admin/renewals/calendar/day': 'كل اشتراكات يوم واحد من التقويم (`date=YYYY-MM-DD`)، لحد 200.',
  'GET /api/v1/admin/renewals/forecast': 'توقع الـ 30 يوم الجاية بالأسبوع وبالعملة، التجريبي لوحده والمدفوع لوحده.',
  'GET /api/v1/admin/search': 'بحث سريع: شركات بالاسم ومستخدمين ببداية البريد (8 من كل نوع).',
  'GET /api/v1/admin/tenants/:id': 'ملف شركة: البيانات، ملاحظة الموظفين، الاشتراكات، المقاعد، مؤشر الصحة.',
  'GET /api/v1/admin/tenants/:id/members': 'أعضاء شركة مع آخر ظهور (ترقيم بالـ `cursor`).',
  'GET /api/v1/admin/tenants/:id/events': 'سجل أحداث اشتراكات شركة، الأحدث أولاً (ترقيم بالـ `cursor`).',
  'PATCH /api/v1/admin/tenants/:id': 'تعديل بيانات التواصل وملاحظة الموظفين لشركة. بيتسجل في سجل التدقيق.',
  'GET /api/v1/admin/permissions': 'جدول الأدوار والصلاحيات الفعلي (قراءة فقط).',
  'GET /api/v1/admin/settings': 'إعدادات المنصة الفعلية غير السرية (قراءة فقط).',
  'GET /api/v1/admin/exports/companies.csv': 'تصدير الشركات CSV (UTF-8 مع BOM). بيتسجل في سجل التدقيق.',
  'GET /api/v1/admin/exports/renewals.csv': 'تصدير التجديدات CSV بنفس فلاتر القائمة. بيتسجل في سجل التدقيق.',
  'POST /api/v1/admin/subscriptions/:id/renew': 'تجديد يدوي: `days` أو `until`. بيقبل `Idempotency-Key` و`expectedPeriodEnd`.',
  'POST /api/v1/admin/subscriptions/:id/change-plan': 'نقل اشتراك شغال لباقة تانية في نفس النظام.',
  'GET /api/v1/admin/platform-users': 'موظفو المنصة بأدوارهم وحالتهم.',
  'POST /api/v1/admin/platform-users': 'موظف جديد بكلمة مرور أولية. محتاج كلمة مرور المالك تاني (ADR-0048).',
  'PATCH /api/v1/admin/platform-users/:id/role': 'تغيير دور موظف. محتاج كلمة مرور المالك تاني. آخر مالك ما ينفعش ينزل.',
  'POST /api/v1/admin/platform-users/:id/disable': 'تعطيل موظف وإخراجه من كل أجهزته. محتاج كلمة مرور المالك تاني.',
  'POST /api/v1/admin/platform-users/:id/enable': 'إعادة تفعيل موظف. محتاج كلمة مرور المالك تاني.',
  'POST /api/v1/admin/platform-users/:id/reset-mfa': 'إلغاء التحقق بخطوتين لموظف تليفونه ضاع، وإخراجه من كل أجهزته. محتاج كلمة مرور المالك تاني (ADR-0064).',
  'POST /api/v1/auth/mfa/verify': 'الخطوة التانية من الدخول: التذكرة من `/auth/login` ومعاها كود التطبيق أو كود استرجاع. موجود بس مع `PLATFORM_MFA_ENABLED=true` (ADR-0064).',
  'GET /api/v1/auth/mfa': 'حالة التحقق بخطوتين لحسابي وعدد أكواد الاسترجاع الباقية. موجود بس مع `PLATFORM_MFA_ENABLED=true`.',
  'POST /api/v1/auth/mfa/setup': 'بدء إعداد تطبيق المصادقة. المفتاح بيظهر مرة واحدة. موجود بس مع `PLATFORM_MFA_ENABLED=true`.',
  'POST /api/v1/auth/mfa/setup/confirm': 'أول كود صح بيفعّل الميزة ويرجّع 10 أكواد استرجاع مرة واحدة. موجود بس مع `PLATFORM_MFA_ENABLED=true`.',
  'POST /api/v1/auth/mfa/recovery-codes': 'أكواد استرجاع جديدة بدل القديمة، بكود من التطبيق. موجود بس مع `PLATFORM_MFA_ENABLED=true`.',
  'GET /api/v1/company/systems': 'الأنظمة المربوطة اللي الشركة مشتركة فيها، ومين يقدر يفتحها (ADR-0063). موجود بس مع `LINKED_SYSTEMS`.',
  'POST /api/v1/company/systems/:code/sign-in': 'كود دخول لمرة واحدة صالح 60 ثانية لفتح النظام. بيتسجل في سجل الشركة. موجود بس مع `LINKED_SYSTEMS`.',
  'POST /api/v1/integrations/:code/sign-in/exchange': 'النظام المربوط بيبدّل الكود بالمستخدم والشركة والاشتراك. طلب موقّع HMAC، أي خطأ في التوقيع `401`. موجود بس مع `LINKED_SYSTEMS`.',
  'GET /api/v1/integrations/:code/tenants/:tenantId': 'النظام المربوط بيقرا اسم الشركة وحالتها واشتراكها فيه و`access`، تقريباً مرة كل دقيقة. `404` لو الشركة مش مشتركة في النظام ده. طلب موقّع HMAC.',
  'GET /api/v1/integrations/:code/tenants/:tenantId/users/:userId': 'النظام المربوط بيسأل المستخدم لسه نشط ومالك أو مدير في الشركة ولا لأ: `{ active, role }`. مش بيرجّع `404` أبداً عشان ميكشفش وجود المستخدم. طلب موقّع HMAC.',
};

const CALLER_NAMES: Record<RouteCaller, string> = {
  tenantOwner: 'مالك الشركة',
  tenantAdmin: 'مدير الشركة',
  tenantMember: 'عضو',
  tenantReadOnly: 'قراءة فقط',
  platformOwner: 'مالك المنصة',
  platformAdmin: 'مدير المنصة',
  platformSupport: 'دعم المنصة',
};

function accessOf(key: string): string {
  const rule = INVENTORY[key];
  if (rule === undefined || rule === PUBLIC) return 'عام (من غير دخول)';
  if (rule === SIGNED) return 'النظام المربوط (طلب موقّع)';
  const callers = RULES[rule] as RouteCaller[];
  if (callers.length === Object.keys(CALLER_NAMES).length) return 'أي مستخدم مسجل دخول';
  return callers.map((caller) => CALLER_NAMES[caller]).join('، ');
}

const GROUPS: Array<[title: string, prefix: string]> = [
  ['الصحة', '/api/v1/health'],
  ['الدخول والحساب', '/api/v1/auth'],
  ['الكتالوج العام', '/api/v1/catalog'],
  ['محتوى الموقع العام', '/api/v1/site'],
  ['صور الموقع المرفوعة', '/api/v1/media'],
  ['اشتراكات الشركة', '/api/v1/subscriptions'],
  ['أعضاء الشركة', '/api/v1/members'],
  ['ملف الشركة', '/api/v1/company'],
  ['لوحة الإدارة (موظفو المنصة)', '/api/v1/admin'],
  ['الأنظمة المربوطة', '/api/v1/integrations'],
];

function render(): string {
  const lines = [
    '# مرجع مسارات الـ API',
    '',
    '> الملف ده **مولَّد**، ما تعدلوش بإيدك. المصدر: جدول الصلاحيات في',
    '> `backend/src/modules/route-inventory.ts` (واختبار `route-guard.integration.test.ts` بيثبت إن كل مسار',
    '> مسجل في الخادم موجود في الجدول وإن كل دور بياخد الرد المكتوب بالظبط) والملاحظات في',
    '> `backend/src/api-reference.test.ts`. للتحديث:',
    '> `UPDATE_API_DOCS=1 pnpm --filter backend exec vitest run src/api-reference.test.ts`',
    '',
    'قواعد عامة: كل المسارات تحت `/api/v1`. الجسم JSON وأي حقل مش معروف بيترفض `400`. الأخطاء بشكل واحد',
    '`{ "error": { "code", "message", "details?" } }`. المسارات المحمية محتاجة `Authorization: Bearer <access token>`.',
    'طلبات الكتابة لازم تيجي من `Origin` الموقع. من غير دخول: `401`. دور مش مسموح: `403`. تخطي الحد: `429`.',
    '',
    `عدد المسارات: ${Object.keys(INVENTORY).length}.`,
    '',
  ];
  const seen = new Set<string>();
  for (const [title, prefix] of GROUPS) {
    const keys = Object.keys(INVENTORY).filter((key) => {
      const url = key.split(' ')[1] ?? '';
      return (url === prefix || url.startsWith(`${prefix}/`)) && !seen.has(key);
    });
    if (keys.length === 0) continue;
    lines.push(`## ${title}`, '', '| الطريقة | المسار | مين مسموح له | ملاحظات |', '|---|---|---|---|');
    for (const key of keys) {
      seen.add(key);
      const [method, url] = key.split(' ');
      lines.push(`| ${method} | \`${url}\` | ${accessOf(key)} | ${NOTES[key] ?? ''} |`);
    }
    lines.push('');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

describe('docs/api/routes.md', () => {
  it('has a note for every route, and no note for a route that does not exist', () => {
    expect(Object.keys(NOTES).sort()).toEqual(Object.keys(INVENTORY).sort());
  });

  it('puts every route in exactly one section', () => {
    const text = render();
    for (const key of Object.keys(INVENTORY)) {
      const [method, url] = key.split(' ');
      expect(text.split(`| ${method} | \`${url}\` |`).length - 1, key).toBe(1);
    }
  });

  it('is up to date with the access table', () => {
    if (process.env.UPDATE_API_DOCS === '1') writeFileSync(DOC, render());
    expect(readFileSync(DOC, 'utf8')).toBe(render());
  });
});
