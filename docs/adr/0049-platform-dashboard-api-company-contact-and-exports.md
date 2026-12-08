# ADR-0049: API لوحة التحكم، بيانات تواصل الشركة، البحث، الإعدادات، والتصدير

- **الحالة:** متنفّذ (2026-12-01). الكود: migration `0014_tenant_contact_renewals.sql`،
  `backend/src/database/repositories/dashboard-admin.repository.ts`، `company-profile.repository.ts`،
  `backend/src/modules/admin/dashboard-admin.routes.ts`، `backend/src/modules/company/`،
  `backend/src/common/csv.ts`، `backend/src/common/cursor.ts`، `packages/contracts/src/index.ts`.
  المرجع: [`docs/api/dashboard.md`](../api/dashboard.md). القياسات:
  [`docs/performance/dashboard-queries.md`](../performance/dashboard-queries.md).
- **السياق:** المالك طلب لوحة تحكم كاملة للمنصة، ملف لكل شركة، ومدة التجديد. الشركة كان ليها اسم وحالة بس.

## القرارات

1. **حقول تواصل على `tenants`، كلها nullable** (توسعة بس، آمنة للترقية المتدرجة): `contact_email`،
   `contact_phone`، `city`، `address`، `commercial_registration_no`، و`staff_note`. الفاضي = `NULL` (قاعدة
   ADR-0038) ومتسجلين في اختبار الـ nullability. التحقق من الشكل في `modules/company/contact-schema.ts`
   لمسار الشركة ومسار الموظفين مع بعض.
2. **ملاحظة الموظفين عمرها ما بتوصل للشركة:** `company-profile.repository.ts` ما بيختارش العمود أصلاً،
   ومسار الشركة بيرفض الحقل في الـ body. متثبت بحارس ساكن واختبارين.
3. **مسار الشركة من غير معرّف شركة:** `GET/PATCH /company/profile` بياخد الشركة من الجلسة. «ملف شركة
   تانية» مش موجود كطلب. الكتابة بتعيد قراية المستخدم جوه الـ transaction (اللي اتنزّل دوره من لحظة ما
   يكتبش) وبتقفل صف الشركة قفل حصري (القفل المشترك كان هيعمل deadlock بين تعديلين).
4. **مسار جديد `GET /admin/dashboard` بدل تغيير `/admin/overview`.** القديم فاضل زي ما هو عشان العقد ما
   يتكسرش.
5. **قراءة اللوحة محتاجة `platform:tenants:read` + `platform:subscriptions:read` مع بعض** (مالك، مدير،
   دعم). صلاحيتين جداد: `platform:settings:read` و`platform:export` (مالك ومدير). الدعم بيقرا وما بيصدّرش.
6. **قوايم بالمؤشر (keyset) مش offset:** التجديدات على `(current_period_end, id)`، الأعضاء والأحداث على
   `(created_at, id)`. المؤشر نص base64url فيه اللحظة والمعرّف، بيتراجع وبيترفض `400` لو بايظ.
7. **فهارس جديدة (0014):** `subscriptions_period_end_idx (current_period_end, id, status, product_id)`
   (صفحة المعرّفات من الفهرس لوحده)، `subscription_events_tenant_created_idx (tenant_id, created_at, id)`،
   `refresh_sessions_user_created_idx (user_id, created_at)` (آخر ظهور ببحث واحد لكل مستخدم).
8. **عدد استعلامات ثابت** لكل مسار، متثبت في `query-plans.integration.test.ts` مع `EXPLAIN`.
9. **«آخر دخول» مشتق من `refresh_sessions.created_at`** (دخول أو تجديد جلسة). الصفوف بتتمسح بعد أسبوع من
   انتهائها، فـ `null` معناها «مفيش جلسة متسجلة» مش «مجهول». ما اتضافش عمود `last_login_at` عشان كتابة
   زيادة على كل دخول مش مبررة دلوقتي.
10. **التوقع من أسعار حقيقية بس:** مجموع `price_minor` لإصدار الباقة الساري، كل عملة لوحدها، من غير
    تحويل. اشتراك باقته ملهاش إصدار سليم بيتعد في `unpriced`.
11. **الإعدادات قراءة بس وغير سرية:** الكائن بيتبني من قايمة حقول مكتوبة بالإيد (`platformSettingsOf`)،
    مش من `env` كله، فسر جديد ما يتسربش بالغلط. فيه اختبار إن الرد مفيهوش السر ولا رابط القاعدة.
12. **البحث السريع:** الشركات بنفس بحث الأسماء الموجود، والمستخدمين ببداية البريد (range على الفهرس، 3
    حروف على الأقل، علامات LIKE بتتهرّب). 8 نتايج من كل نوع، 60 طلب في الدقيقة. الموظفين مش في النتايج.
13. **التصدير CSV:** UTF-8 مع BOM، CRLF، اقتباس RFC 4180. أي خانة نصية بتبدأ بـ `=` `+` `-` `@` أو tab أو
    CR بيتحط قبلها `'`. بيتقرا بدفعات 1000 والرد بيتكتب وهو بيقرا. الحد 50,000 صف (الرد بيقول لو اتقص). سطر
    التدقيق (`export.companies` / `export.renewals`) بيتكتب **قبل** أول صف. 10 طلبات في الدقيقة.
14. **أنواع الردود في `packages/contracts`** ومثبتة على ناحية الخادم في `contracts.test.ts`.
    `CompanySubscription` زاد عليه حقل إجباري `renewal`.

## النتائج

- عدّ الشركات والاشتراكات بالحالة والتوقع خطيين في حجم المنصة (حوالي 50-60 و110 ms على 20 ألف شركة هنا). العلاج لو
  احتاج كاش ثواني. مش متنفذ.
- التصدير محدود بـ 50,000 صف. أكتر من كده محتاج مهمة خلفية وملف. مش متنفذ.
- الدعم ما يقدرش يشوف سجل التدقيق لشركة (المسار القديم للمالك والمدير). ده مقصود ومتوثق للواجهة.
- **محتاج تأكيد المالك:** تشغيل migration 0014؛ إن المدير بياخد التصدير والإعدادات والدعم لأ؛ حد الـ 50,000.
