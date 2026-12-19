<!--
Sync Impact Report
- Version change: template (unversioned) → 1.0.0
- Modified principles: all placeholders replaced (first ratification)
- Added principles:
  I. عزل الشركات والصلاحيات من الخادم
  II. الأمان الافتراضي ورفض التشغيل غير الآمن
  III. قاعدة البيانات للأمام بس
  IV. أداء محدود ومقاس
  V. عقود بيانات ثابتة وواجهة عربية من غير قيم مكسورة
  VI. الحراس الآلية قبل إعلان الإنجاز
  VII. كل قرار معماري مكتوب في ADR
- Added sections: القيود التقنية، سير العمل وبوابات الجودة، Governance
- Removed sections: none
- Templates: plan-template.md and the other templates read this file at runtime; not edited here.
- Deferred TODOs: none
- Note: this report is review scratch; remove it before committing the file.
-->

# AXOR Constitution

منصة SaaS لإدارة الأنظمة والاشتراكات (STARK أولاً، CAPRINA بعده). كل بند هنا مأخوذ من ADR أو اختبار
أو مستند موجود في المستودع، والمصدر مكتوب جنبه. التفاصيل الكاملة في الـ ADR نفسه.

## Core Principles

### I. عزل الشركات والصلاحيات من الخادم

- `tenant_id` MUST ييجي من سجل المستخدم المصادَق عليه، وأبداً من الطلب (header أو body أو query).
- أي وصول لبيانات شركة MUST يعدّي على Repository بياخد `tenantId` وسيط إلزامي، أو على `TenantScope`.
  مسارات الموظفين MUST تبني `PlatformScope` عن طريق `requirePlatformScope` بس.
- الـ access token MUST يفضل هوية بس (مفيش دور ولا شركة جواه). الـ Principal بيتبني من قاعدة البيانات.
- القواعد النقية MUST تعيش في `backend/src/domain/` من غير `drizzle-orm` أو `mysql2` أو `fastify`،
  و`database/` MUST ما يستوردش من `modules/`. `architecture.test.ts` بيفرض ده.
- مفيش حذف فعلي لشركة في الإصدار الأول: الإغلاق `status = closed`.

السبب: قاعدة مشتركة من غير Row-Level Security في MariaDB، فالعزل كله في طبقة التطبيق
(ADR-0003، ADR-0004، ADR-0045).

### II. الأمان الافتراضي ورفض التشغيل غير الآمن

- المصادقة MUST تتبع ADR-0004: Argon2id، access token قصير في الذاكرة بس، refresh token opaque في
  كوكي `HttpOnly` و`SameSite=Strict` بيتدوّر في نفس الـ family، وفحص `Origin` على مسارات الكوكي، ورسالة
  401 واحدة لكل فشل دخول.
- الواجهة MUST ما تكتبش HTML خام (`dangerouslySetInnerHTML` و`innerHTML` وما شابه)، ولا inline
  `style=` أو `<style>` أو سكربت. الـ CSP صارمة ومفيهاش `unsafe-*`، ومتفحوصة بعد الـ build (ADR-0014).
- الخادم MUST ما يعملش طلب HTTP لعنوان المستخدم بيأثر فيه. أي HTTP client أو multipart parser جديد
  محتاج ADR، لأن الحارس الساكن بيفشل (ADR-0015، ADR-0060).
- حدود الطلب (64KB، JSON بس، طول الـ params، الـ timeouts) MUST تفضل مفروضة (ADR-0015). الاستثناء
  الوحيد رفع صور الموقع بحدوده في ADR-0060، وأي استثناء جديد محتاج ADR.
- الخادم MUST يرفض يشتغل في الإنتاج بإعداد غير آمن (أصل مش `https:`، `debug`، مستخدم قاعدة `root`،
  سر JWT ضعيف)، ويسمّي المتغيّر من غير قيمته. ردود الأخطاء في الإنتاج MUST ما تسرّبش تفاصيل
  (ADR-0016، ADR-0017).
- الأفعال الحساسة للمدير MUST تطلب step-up (ADR-0034)، وأحداث المصادقة والإدارة MUST تتسجل في
  `audit_logs`.
- مفيش أسرار ولا بيانات عملاء حقيقية في المستودع أو الاختبارات. `pnpm secret-scan` بيفحص ده.

### III. قاعدة البيانات للأمام بس

- الـ migrations MUST تكون forward-fix: مفيش down migrations، ومفيش تعديل على migration اتعملها
  commit. الـ checksum في `checksums.json`، و`pnpm db:lock` MUST يشتغل بعد `pnpm db:generate`.
- أي `DROP` أو `TRUNCATE` أو `DELETE FROM` أو `RENAME` أو `MODIFY` أو `CHANGE` MUST يكون معاه سطر
  `-- destructive-approved: <السبب>`.
- التغيير اللي يكسر النسخة القديمة MUST يتقسم expand ثم contract على إصدارين، والـ migration بتشتغل
  مرة واحدة قبل تبديل النسخ.
- كل migration MUST تكون تغيير منطقي واحد صغير. نسخة احتياطية MUST تتاخد قبل أي migration على
  بيانات حقيقية.
- الاختبارات MUST تشتغل على `axor_test` وما تلمسش `axor_dev` أبداً.

السبب: الـ DDL في MariaDB مش transactional، فالنسخة الاحتياطية هي الـ rollback الحقيقي
(ADR-0009، ADR-0043).

### IV. أداء محدود ومقاس

- كل قائمة MUST تكون محدودة (`limit` بحد أقصى 100) مع `offset` أو `cursor`، ومش الاتنين مع بعض.
- عدد جمل SQL لكل مسار MUST يكون ثابت ومسجّل في `route-inventory.ts` و`docs/performance/query-counts.md`.
  أي زيادة MUST تتعمل بقصد، مع تحديث الجدول. مسار جديد من غير عدد مكتوب بيفشّل الاختبار.
- مفيش N+1: العدّ بالقياس في اختبارات التكامل، مش بالقراءة.
- حدود الـ pool وtimeout الاستعلام MUST تيجي من البيئة ومتحقق منها بـ Zod. الازدحام والـ timeout
  وعطل القاعدة بيرجعوا `503` مع `Retry-After`، مش `500`.
- الواجهة MUST تعيد `GET` بس عند `503`، وأبداً الكتابات. الكتابة اللي ما ينفعش تتكرر بتقبل رأس
  `Idempotency-Key` اختياري بالطريقة اللي في ADR-0026.
- أي ادعاء عن سرعة MUST يكون معاه رقم مقاس (قبل وبعد) على حجم بيانات مكتوب.

(ADR-0019، ADR-0026، ADR-0035، ADR-0042، ADR-0043، ADR-0056)

### V. عقود بيانات ثابتة وواجهة عربية من غير قيم مكسورة

- «مفيش قيمة» في الرد MUST يبقى المفتاح موجود بقيمة `null`. النص الفاضي أو المسافات أو الحروف المخفية
  بس بيتعامل كأنه `null`.
- أرقام الـ query MUST تكون أرقام صحيحة أو غايبة. القيمة الفاضية بترجع 400.
- قايمة الأعمدة الـ nullable عقد في `nullability.integration.test.ts`. أي عمود nullable جديد MUST
  يتضاف ليها بسببه.
- صف مش موجود MUST يرجع 404 عن طريق `mustExist(...)`، مش `as`.
- الواجهة MUST تعرض القيمة الغايبة «—» من دوال `lib/format.ts`. مفيش `new Date(x)` ولا `Intl` مباشر
  في الشاشات. الأكواد (الباقات والحدود والمميزات) بتتعرض بأسماء عربية من جدول واحد.
- الواجهة عربية RTL. مفيش `null` أو `undefined` أو `NaN` أو `Invalid Date` يظهر في الصفحة.

(ADR-0037، ADR-0038)

### VI. الحراس الآلية قبل إعلان الإنجاز

- مهمة MUST ما تتعلّمش مكتملة والاختبارات فاشلة أو فيه ثغرة حرجة أو عالية مفتوحة مرتبطة بيها.
- `pnpm check` (secret scan، اختبارات السكربتات، typecheck، lint، test، build) MUST يعدّي قبل أي دمج.
- القواعد المهمة MUST تتحول لحارس آلي (اختبار ساكن يقرا الكود، أو اختبار تكامل على MariaDB، أو رحلة
  متصفح في `e2e/`) بدل ما تفضل كلام في مستند.
- أي تغيير في الواجهة MUST يتفحص في متصفح حقيقي على عرض الموبايل والديسكتوب، بما فيه RTL والقص
  والتداخل وإمكانية الوصول.

(TASKS.md §0، ADR-0008، ADR-0014، ADR-0015، ADR-0045)

### VII. كل قرار معماري مكتوب في ADR

- أي قرار معماري أو أمني أو تغيير في عقد API أو قاعدة بيانات أو اتجاه تصميم MUST يتسجل في ADR جديد
  في `docs/adr/` بالرقم التالي، فيه السياق والقرار والنتائج.
- ADR بيلغي أو يعدّل ADR قديم MUST يقول ده صراحة، والقديم بيتحدّث بملاحظة مؤرخة.
- `TASKS.md` و`docs/api/routes.md` والـ runbooks MUST تتحدث في نفس التغيير اللي بيأثر عليها.

## القيود التقنية

- Monorepo بـ pnpm workspaces: `frontend` و`backend` و`packages/*`. نسخة pnpm مثبتة في `packageManager`،
  وNode.js 22 أو أحدث (ADR-0001).
- الخادم: Fastify + TypeScript + MariaDB + Drizzle (ADR-0002). الواجهة: React + TypeScript + Vite.
- مكتبة جديدة MUST تتبرر، ونسختها تتثبّت، ورخصتها تتسجل لو بتتشحن للمستخدم. تحديثات الاعتماديات من
  Dependabot ومفيش دمج تلقائي (ADR-0008).
- الحالة المشتركة بين النسخ (العدّادات والمهام الدورية) MUST تعيش في قاعدة البيانات لما
  `SHARED_STATE=database`، والمفاتيح SHA-256 بس (ADR-0040، ADR-0044).
- الوقت UTC في الجلسة وفي التخزين، والتحويل لتوقيت المنصة في العرض والقواعد بس (ADR-0032، ADR-0047).
- التصميم MUST يمشي على آخر ADR تصميم ساري (حالياً ADR-0057 وما بعده): الألوان والظلال والحركة من
  الـ tokens بس، ومجموعة أيقونات واحدة.

## سير العمل وبوابات الجودة

- الشغل بيتقسم مراحل صغيرة، وكل مهمة ليها نتيجة قابلة للتحقق، وبتتعلّم `[x]` في `TASKS.md` مع تاريخ
  وطريقة التحقق.
- pre-commit hook بيشغّل `pnpm lint` و`pnpm typecheck`. الـ CI بيفحص كل push وكل PR.
- التغييرات بتتراجع في Pull Request قبل الدمج في الفرع الرئيسي.
- Definition of Done: كود منظم، اختبارات ناجحة، تحقق أمني، توثيق محدث، تصميم متجاوب، ومفيش أخطاء حرجة
  في السجلات.
- مع Spec Kit: `/speckit-plan` MUST يراجع الخطة على المبادئ دي في الـ Constitution Check، وأي مخالفة
  MUST تتبرر في جدول Complexity Tracking أو تتحل قبل `/speckit-implement`.

## Governance

- الـ constitution دي أعلى من أي عادة أو قالب في المشروع. لو تعارضت مع ADR، الـ ADR الأحدث بيكسب
  والـ constitution بتتعدّل في نفس التغيير.
- التعديل: عن طريق `/speckit-constitution` بموافقة صاحب المشروع، مع ADR لو التعديل بيغيّر قرار معماري.
- النسخ (semantic versioning): MAJOR لما مبدأ يتشال أو يتعاد تعريفه بشكل يكسر، MINOR لمبدأ أو قسم جديد
  أو توسيع مهم، PATCH للصياغة والتوضيح.
- المراجعة: كل PR وكل مراجعة كود MUST تتأكد من الالتزام بالمبادئ. أي تعقيد زيادة MUST يتبرر.
- الإرشاد اليومي للتشغيل في `README.md` و`TASKS.md` و`docs/`.

**Version**: 1.0.0 | **Ratified**: 2026-12-14 | **Last Amended**: 2026-12-14
