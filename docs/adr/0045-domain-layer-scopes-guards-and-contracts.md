# ADR-0045: طبقة domain، نطاقين مختومين، حراس ساكنة، وعقد مشترك للـ API

- **الحالة:** متنفّذ (2026-12-01). الكود: `backend/src/domain/`،
  `backend/src/database/repositories/subscriptions.repository.ts`،
  `backend/src/database/repositories/members.repository.ts`، `backend/src/modules/admin/*.routes.ts`،
  `packages/contracts/`، `frontend/src/api/client.ts`. الاختبارات: `backend/src/architecture.test.ts`،
  `backend/src/contracts.test.ts`، `backend/src/database/tenant-isolation.integration.test.ts`،
  `backend/src/modules/members/members.integration.test.ts`،
  `backend/src/modules/auth/auth.integration.test.ts`، `frontend/src/api/client.test.ts`.
- **السياق:** مراجعة المعمارية في الجولة الرابعة ما لقتش ثغرة شغالة، لكن لقت إن أهم خاصية في النظام
  (عزل بيانات الشركات) واقفة على اتفاق مش على حاجة بتتفرض:
  - فلتر `tenant_id` مكتوب بالإيد في كل جملة جوه الدوال، وجملة جديدة من غيره كانت بتعدّي كل الاختبارات
    الساكنة.
  - دوال الموظفين (`admin*`) على نفس الكائن اللي مسارات الشركة بتستلمه، و `AdminContext` كان كائن عادي
    أي حد يبنيه.
  - ملف اختبار العزل كان بيغطي أصناف مفيش مسار إنتاج بيستخدمها.
  - `database/` بيستورد من `modules/` في 9 مواضع، فالمجلدين معتمدين على بعض.
  - الواجهة بتعيد تعريف كل أشكال الردود بالإيد، ومفيش حاجة تمسك لو ناحية اتغيرت والتانية لأ.
  - تبويبين في المتصفح التوكن بتاعهم خلص مع بعض بيبعتوا نفس كوكي الـ refresh، والخادم بيعتبر التاني
    سرقة وبيقفل الجلسة كلها (ADR-0004). ده اتأكد باختبار على الخادم.

## القرارات

1. **طبقة `backend/src/domain/` للقواعد النقية.** فيها `tenant-scope.ts` و `principal.ts` و
   `permissions.ts` و `subscription-state.ts` و `entitlements.ts` و `member-policy.ts` و `throttle.ts` و
   `platform-scope.ts`. بتستورد من نفسها ومن `common/` ومن أنواع `database/schema/` بس، ومن غير
   `drizzle-orm` أو `mysql2` أو `fastify`. المسارات القديمة تحت `modules/` بقت ملفات بتعيد التصدير
   وبس، عشان الـ imports الموجودة ما تتكسرش. و `database/` ما بقاش يستورد من `modules/`.
2. **`PlatformScope` مختوم، توأم `TenantScope`.** `requirePlatformScope(principal, permission,
   requestId?)` هي الطريقة الوحيدة لبناءه: 401 من غير متصل، 403 لمستخدم شركة أو لدور من غير الصلاحية.
   `AdminContext` بقى اسم تاني لنفس النوع. ملفات `modules/admin/*.routes.ts` الستة كلها بتستخدمه.
3. **منافذ بالنوع للاشتراكات.** `TenantSubscriptionsPort` و `AdminSubscriptionsPort` في
   `subscriptions.repository.ts`. مسارات الشركة متعرّفة بالنص الأول بس، فدوال الموظفين و `expireDue`
   مش باينة ليها. الكائن نفسه ما اتقسمش.
4. **حراس ساكنة في `backend/src/architecture.test.ts`.** بيقروا الكود كنص زي `sql-safety.test.ts`،
   فبيشتغلوا من غير قاعدة بيانات:
   - اتجاه الـ import بين `common` و `domain` و `database` و `modules` و `config`.
   - ملفات المسارات ما بتلمسش القاعدة مباشرة.
   - **حارس فلتر الشركة بيقفل على الفشل:** كل جملة على `users` و `subscriptions` و
     `subscriptionEvents` و `trialClaims` و `auditLogs` لازم يبقى فيها `scope.tenantId`، أو الملف يبقى
     في القايمة المراجَعة `UNSCOPED_REVIEWED` بعدد محدد وسبب مكتوب. أي جملة زيادة بتفشّل الاختبار.
   - مفيش مسار بياخد رقم شركة من الطلب (استثناء واحد مراجَع: فلتر سجل التدقيق للموظفين).
   - مسارات الشركة ما تقدرش تسمّي دالة `admin*` ولا نطاق منصة.
   - الـ cast بتاع كل ختم موجود في ملف واحد بس.
   - صفوف التدقيق بتتكتب من ملفات معروفة بالاسم بس، وكل واحد فيهم بينده `assertSafeMetadata`.
5. **المنفّذ بيتقفل ويتفحص جوه المعاملة.** `lockTarget` في `members.repository.ts` بيقفل المستخدم اللي
   بينفّذ مع الهدف (مترتبين بالمعرّف) وبيعيد قراءته: متعطل أو مش موجود 401، ودوره اتغير 403. قبل
   كده الدور كان من أول الطلب بس.
6. **اختبار العزل بيغطي اللي المسارات بتستخدمه.** `tenant-isolation.integration.test.ts` اتضاف له
   `createMembersRepository` و `createSubscriptionsRepository` بشركتين في نفس القاعدة.
7. **حزمة `@axor/contracts` أنواع بس.** `packages/contracts/src/index.ts` فيه أشكال الردود المشتركة
   (التاريخ نص، زي ما بيطلع في JSON). الواجهة بتعيد التصدير منه في `frontend/src/api/` الملفات
   `tenants.ts` و `members.ts` و `overview.ts` و `audit.ts` و `subscriptions.ts` و `company.ts`.
   و `backend/src/contracts.test.ts` بيثبت وقت فحص الأنواع إن كل شكل متغطي هو بالظبط شكل الـ
   repository بعد التحويل لـ JSON. الحزمة devDependency في الناحيتين ومفيهاش كود بيشتغل.
8. **تجديد الجلسة تبويب واحد في المرة، من ناحية العميل.** الخادم ما اتغيرش: تقديم نفس التوكن مرتين لسه
   بيقفل عيلة الجلسة. `frontend/src/api/client.ts` بيمسك قفل Web Locks باسم `axor-auth-refresh` قبل
   التجديد، فالتبويب التاني بيستنى وبعدين يبعت الكوكي الجديد. من غير Web Locks بيرجع للسلوك القديم.
   والتجديد بيتعاد مرتين بالكتير، وبس عند 503 ومعاه `Retry-After` قصير؛ انقطاع الشبكة و 504 لأ،
   لأن التوكن ممكن يكون اتبدل والرد ضاع.

## التمن

- أي جملة جديدة على جدول شركة من غير `scope.tenantId` بتوقف الاختبارات لحد ما حد يراجعها ويعدّل العدد
  في `UNSCOPED_REVIEWED` بإيده. ده مقصود، لكنه احتكاك في كل تعديل على الـ repositories.
- الحراس نصّية: إعادة تسمية متغير `scope` أو استيراد جدول باسم تاني يا تفشّل الحارس من غير سبب حقيقي،
  يا تعدّي من تحته. لازم اللي يعدّل الحارس يفهم هو بيدوّر على إيه.
- مسارين للاستيراد لنفس القواعد (`domain/` والملفات القديمة تحت `modules/`) لحد ما القديمة تتشال.
- حزمة العقد لازم تتعدّل بالإيد مع كل تغيير في شكل رد متغطي، وإلا فحص الأنواع بيفشل. ده الغرض منها.
- التبويب التاني بيستنى التبويب الأول يخلّص تجديده قبل ما يبعت.

## بدائل اتشافت واترفضت

- **Row-Level Security في القاعدة.** MariaDB مفيهاش (ADR-0003)، وتغيير القاعدة بره نطاق الجولة دي.
- **query builder مقيّد بالشركة** (كل وصول يعدّي على كائن بيضيف الفلتر لوحده، زي
  `TenantUsersRepository`). أقوى من حارس نصي، لكنه إعادة كتابة للـ repositories الاتنين الأساسيين
  ومعاملاتهم وأقفالهم. الحارس الساكن أرخص وما بيغيّرش سلوك. فاضل اقتراح لو الحارس طلع مش كفاية.
- **تقسيم `createSubscriptionsRepository` لكائنين.** الدوال بتشارك دوال مساعدة داخلية، فالفصل بالنوع
  كفاية دلوقتي ومتحرس بالنص.
- **توليد الأنواع من OpenAPI بدل حزمة مكتوبة بالإيد.** مفيش مخططات للردود في الخادم أصلاً، فلازم
  تتكتب لكل المسارات الأول، ومعاها قرار التحقق من الردود وقت التشغيل ولا لأ. حزمة الأنواع خطوة أولى
  من غير أدوات ومن غير تمن وقت التشغيل. OpenAPI فاضل اقتراح.
- **مشاركة مخططات Zod مع الواجهة.** بتدخّل zod في حزمة المتصفح، والواجهة النهارده من غيره.
- **`BroadcastChannel` بين التبويبات.** بيبلّغ ومابيقفلش: لازم بروتوكول «مين اللي هيجدد» يتكتب بالإيد
  وفيه سباقات. Web Locks قفل جاهز من المتصفح.
- **فترة سماح على الخادم** (يقبل التوكن القديم كام ثانية ويرجّع نفس الخليفة). بتضعف كشف إعادة
  الاستخدام، ومحتاجة التوكن الخليفة يتعاد استخراجه، فده تغيير تصميم في ADR-0004. اترفض دلوقتي.

## اللي ما اتعملش

- **قفل التبويبات ما اتجربش بتبويبين حقيقيين.** متجرب باختبارات وحدة بتحاكي `navigator.locks`، ومفيش
  رحلة في `e2e/` ليه.
- **العقد جزئي.** أشكال كتالوج الأدمن، الكتالوج العام، محتوى الموقع، والجلسة والحساب لسه متعرّفة
  بالإيد في الواجهة. و `MembersUsage` و `ApiErrorBody` في الحزمة من غير إثبات في `contracts.test.ts`.
  أشكال الطلبات مش في الحزمة خالص.
- **الحارس مش إثبات.** بيتأكد إن `scope.tenantId` موجودة في الجملة مش إنها في المكان الصح، وما بيشوفش
  الاستعلامات المكتوبة بـ `tx.execute`، ولا جدول جديد فيه `tenant_id` لحد ما يتضاف للقايمة، ولا
  `refresh_sessions` و `auth_tokens` (مفيهمش `tenant_id`). ومفيش حاجة بتجبر كتابة جديدة للشركة تنده
  `assertTenantActive`. التفاصيل في `docs/architecture/README.md` القسم 7.6.
- **الأصناف القديمة** `TenantUsersRepository` و `TenantSubscriptionsRepository` لسه موجودة ومفيش مسار
  بيستخدمها. حذفها قرار مفتوح.
- **كاتب تدقيق واحد مشترك** ما اتعملش؛ الحارس بيثبّت قايمة الكاتبين بس.
- **`auth.service.ts`** لسه بتكتب استعلاماتها بنفسها، وتدقيق أحداث المصادقة لسه بره المعاملة.
  الاتنين اقتراحات في جدول المخاطر (B3 و B4).
- **منفذ الاستحقاق لـ STARK و CAPRINA** اقتراح بس، ومعاه قرارين مفتوحين (القسم 8 في وثيقة المعمارية).
- التوافر في ADR-0043 والتحمل في ADR-0044، ومش متغطيين هنا.

## التحقق

| القرار | الاختبار |
|---|---|
| 1، 3، 4 | `backend/src/architecture.test.ts` |
| 2 | `backend/src/architecture.test.ts`، و `backend/src/modules/route-guard.integration.test.ts` لمين يقدر ينده كل مسار |
| 5 | `backend/src/modules/members/members.integration.test.ts` (مجموعة R4-15) |
| 6 | `backend/src/database/tenant-isolation.integration.test.ts` |
| 7 | `backend/src/contracts.test.ts` (بيتفحص وقت فحص الأنواع) |
| 8 | الخادم: `backend/src/modules/auth/auth.integration.test.ts` و `backend/src/test/concurrency.integration.test.ts`. العميل: `frontend/src/api/client.test.ts` |

عدد الاختبارات ونتيجة التشغيل مش مكتوبين هنا؛ شوف الملفات نفسها وتقرير الجولة الرابعة.
