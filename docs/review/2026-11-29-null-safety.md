# مراجعة الـ null في الـ backend وقاعدة البيانات (2026-11-29)

المالك طلب عناية خاصة بموضوع الـ null. الملف ده نتيجة مراجعة `backend/` وقاعدة البيانات. جزء الواجهة ليه قسم لوحده في الآخر بيكتبه اللي راجع `frontend/`.

القرارات اللي طلعت من المراجعة مكتوبة في [ADR-0038](../adr/0038-nullability-rules.md).

## الخلاصة

- **مفيش مشكلة حرجة ولا عالية.** مفيش مكان لقيناه بيقع بـ 500 بسبب null، ومفيش قاعدة uniqueness بتتخطى بسبب NULL.
- **6 ملاحظات** اتصلحوا (واحدة منخفضة إلى متوسطة، والباقي منخفض)، كل واحدة ليها اختبار.
- **Migration واحدة جديدة:** `0012_subscription_events_to_status_not_null`.
- **TypeScript كان على أقصى صرامة من الأول**؛ مفيش flag اتفتح لأن مفيش flag كان مقفول.
- بعد آخر تعديل: `pnpm typecheck` نضيف، `pnpm lint` من غير تحذيرات ولا أخطاء، والاختبارات في قسم «التحقق» تحت.

## الطريقة

1. قراءة كل ملفات الـ schema (16 ملف) وكل الـ repositories والـ services والـ routes و`app.ts` وكل الـ migrations، ومقارنة كل عمود nullable بكل مكان بيكتبه أو بيقراه.
2. فحص دلالات NULL في MariaDB اللي بتعض: فهارس UNIQUE، الفهارس المركبة (ومنها بتاعة `0010`/`0011`)، `<>`/`NOT IN`، الـ aggregates، `ORDER BY`، الـ LEFT JOIN، FULLTEXT، الـ foreign keys.
3. تجربة حية على التطبيق الحقيقي وقاعدة `axor_test`: body قيمته `null` حرفياً، query فاضي، هيدر فاضي، نص من حروف مخفية بس، محتوى `null`.
4. كل إصلاح اتكتب له اختبار، وإصلاح مهمة الانتهاء اتأكدنا إن اختباره بيفشل لما الإصلاح يتشال (رجّعنا الشرط القديم: `expected 0 to be 2`، وبعدين رجّعنا الإصلاح).

## إعدادات الصرامة في `backend/tsconfig.json`

| الإعداد | الحالة |
|---|---|
| `strict` (ومعاه `strictNullChecks`) | شغال من الأول |
| `noUncheckedIndexedAccess` | شغال من الأول |
| `exactOptionalPropertyTypes` | شغال من الأول |
| `noImplicitOverride`, `noFallthroughCasesInSwitch`, `noUnusedLocals`, `noUnusedParameters` | شغالين من الأول |

مفيش non-null assertion (`!`) في كود غير الاختبارات. الـ `as` الوحيدة اللي كانت بتخبي null هي 7 في `catalog-admin.repository.ts` (ملاحظة N-5).

## الملاحظات والإصلاحات

### N-1 (منخفضة إلى متوسطة): مهمة انتهاء الاشتراكات بتتخطى الاشتراك اللي مالوش تاريخ نهاية

- **الملف:** `backend/src/database/repositories/subscriptions.repository.ts` (`expireDue`).
- **المشكلة:** الشرط `current_period_end <= ?` عمره ما يبقى true مع `NULL`. اشتراك `trialing` أو `active` من غير تاريخ نهاية كان بيفضل بالحالة دي للأبد. الوصول نفسه مكانش متأثر (`isEntitled` بيرفضه)، لكن حالة الاشتراك وقايمة الإدارة وأعداد النظرة العامة كانوا بيقولوا «نشط» لشركة معندهاش وصول.
- **الإصلاح:** الشرط بقى `current_period_end <= ? OR current_period_end IS NULL`، وسجل التدقيق بيكتب `reason: 'missing_end_date'` للحالة دي بس.
- **الاختبار:** `subscriptions.integration.test.ts` › `expiry` › «expires a trialing or active subscription that has no end date, and says why». واختبار الانتهاء العادي بقى بيتأكد إن `reason` مش موجود.
- اختبار خطط الاستعلام (`query-plans.integration.test.ts`) لسه ناجح بعد إضافة الـ `OR`.

### N-2 (منخفضة): قيمة query فاضية بتتقري صفر

- **الملفات:** `common/validation.ts` + `audit-admin.routes.ts`, `catalog-admin.routes.ts`, `subscriptions-admin.routes.ts`, `tenants-admin.routes.ts`, `members.routes.ts`.
- **المشكلة:** `z.coerce.number()` بيحوّل `''` لـ 0 (`Number('') === 0`). `?offset=` و`?offset=%20` كانوا بيرجعوا 200، و`?limit=` بترجع 400؛ و`limit=1e1` و`offset=0x10` كانوا مقبولين.
- **الإصلاح:** `intParam({min,max,default})`: أرقام عشرية بس (لحد 9 خانات). أي حاجة تانية 400، والغياب الكامل بياخد الافتراضي.
- **الاختبار:** `common/null-safety.test.ts` › «intParam…»، و`null-safety.integration.test.ts` › «paging numbers (N-2)» على الخمس قوايم. والحارس `request-schemas.test.ts` اتعدّل يقرا الحد من `intParam` ويرفض `z.coerce` في الترقيم (واتجرّب إنه لسه بيفشل لو الحد اترفع لـ 500).

### N-3 (منخفضة): هيدر `User-Agent` فاضي بيتخزن `''`

- **الملفات:** `common/request.ts` (جديد)، `auth.routes.ts`، `tenants-admin.routes.ts`.
- **المشكلة:** قايمة الجلسات كانت بترجع `userAgent: ""` بدل `null` اللي العقد بيقول عليها لـ «مش معروف».
- **الإصلاح:** `userAgentOf(headers)`: فاضي أو مسافات أو مكرر = `null`.
- **الاختبار:** `common/null-safety.test.ts` › «userAgentOf…»، و`null-safety.integration.test.ts` › «an empty User-Agent is no user agent (N-3)».

### N-4 (منخفضة): نص من حروف مخفية بس بيتقبل كقيمة

- **الملفات:** `common/validation.ts`, `auth.routes.ts`, `catalog-admin.routes.ts`, `tenants-admin.routes.ts`.
- **المشكلة:** `fullName: "\u200b\u200f"` كان بيتخزن كاسم (`trim()` مبيشيلش الحروف دي)، فالواجهة تعرض خانة فاضية مكان اسم أو مكان البديل بتاع null. نفس الكلام لاسم الشركة عند التسجيل، واسم المنتج/الباقة/النشاط، وسبب الإيقاف/إعادة التفعيل.
- **الإصلاح:** `isBlank` / `nullIfBlank`. `PATCH /auth/me` بيخزن `NULL`؛ الحقول الإجبارية بترجع 400.
- **الاختبار:** `common/null-safety.test.ts` › «isBlank / nullIfBlank…»، و`null-safety.integration.test.ts` › «text that shows nothing is not a value (N-4)» (الاسم، اسم الشركة، اسم المنتج، سبب الإيقاف). **مش متغطي باختبار HTTP:** اسم الباقة والنشاط وسبب إعادة التفعيل؛ بيستخدموا نفس الـ schema.

### N-5 (منخفضة): `as` بتخبي صف ممكن ميكونش موجود

- **الملف:** `backend/src/database/repositories/catalog-admin.repository.ts`.
- **المشكلة:** 7 أماكن بتقرا الصف بعد الكتابة وتقول `as AdminProduct` / `as AdminPlan`. لو الصف اختفى الدالة ترجّع `undefined` على إنه كائن، والخطأ يظهر بعيد عن سببه. مفيش حالة فعلية اتلاقت بتوصل لكده.
- **الإصلاح:** `mustExist(value, what)` بترمي `NOT_FOUND`.
- **الاختبار:** `common/null-safety.test.ts` › «mustExist…».

### N-6 (منخفضة، schema): `subscription_events.to_status` كان nullable من غير سبب

- **الملفات:** `database/schema/subscription-events.ts`، migration `0012_subscription_events_to_status_not_null.sql`.
- **المشكلة:** كل حدث بينتهي بحالة والتطبيق دايماً بيكتبها، لكن العمود كان بيسمح بـ `NULL`، فالقراء مضطرين يتعاملوا مع حالة مستحيلة.
- **الإصلاح:** `NOT NULL`. الـ migration بتملى أي `NULL` بالحالة الحالية للاشتراك الأول، وبعدين تغيّر العمود (معلّمة `destructive-approved` لأن `MODIFY` بيتصنف خطر).
- **الاختبار:** `database/nullability.integration.test.ts` › «subscription_events.to_status refuses NULL (N-6)» و«migration 0012 fills a NULL to_status…» (بيرجّع العمود للشكل القديم، يحط صف `NULL`، يشغّل جمل الـ migration نفسها، ويتأكد من النتيجة).

## جدول الـ nullability

كل الأعمدة اللي مش في الجدول ده `NOT NULL`. القايمة دي نفسها موجودة في `nullability.integration.test.ts` وبتتقارن بـ `information_schema`، فأي تغيير فيها لازم يبقى مقصود.

| العمود | nullable؟ | السبب |
|---|---|---|
| `audit_logs.actor_user_id` | أيوه | النظام نفسه بيعمل أحداث (مهمة الانتهاء) |
| `audit_logs.tenant_id` | أيوه | أحداث على مستوى المنصة مالهاش شركة |
| `audit_logs.target_type`, `target_id` | أيوه | حدث ممكن ميكونش له هدف |
| `audit_logs.metadata` | أيوه | حدث ممكن ميكونش له تفاصيل |
| `audit_logs.request_id` | أيوه | المهام الخلفية مالهاش طلب |
| `auth_tokens.used_at` | أيوه | لسه ما اتستخدمش |
| `idempotency_keys.response_status`, `response_body` | أيوه | الطلب الأول لسه شغال |
| `plans.activity_id` | أيوه | الباقة لكل الأنشطة |
| `plans.current_version_id` | أيوه | مفيش foreign key (دايرة مع `plan_versions`)؛ القراء بيتحققوا |
| `refresh_sessions.revoked_at` | أيوه | الجلسة لسه حية |
| `refresh_sessions.replaced_by_id` | أيوه | لسه ما اتدورتش |
| `refresh_sessions.user_agent` | أيوه | العميل مبعتش |
| `site_settings.content` | أيوه | استخدم الافتراضي / مش منشور |
| `site_settings.updated_by` | أيوه | صف من غير كاتب |
| `subscription_events.from_status` | أيوه | أول حدث مفيش قبله حالة |
| `subscription_events.actor_user_id` | أيوه | النظام بيعمل أحداث |
| `subscription_events.to_status` | **لأ (من 0012)** | كل حدث بينتهي بحالة |
| `subscriptions.pinned_plan_version_id` | أيوه | ماشي ورا النسخة الحالية للباقة |
| `subscriptions.trial_ends_at` | أيوه | مكانش تجربة |
| `subscriptions.current_period_end` | أيوه | مفيش فترة لسه؛ مبيديش وصول والمهمة بتنهيه (N-1) |
| `subscriptions.canceled_at` | أيوه | ما اتلغاش |
| `tenants.closed_at` | أيوه | ما اتقفلتش |
| `users.password_hash` | أيوه | مدعو ولسه معملش كلمة سر |
| `users.full_name` | أيوه | مختارش اسم |
| `users.tenant_id`, `tenant_role` | أيوه | موظف منصة (`users_scope_chk`) |
| `users.platform_role` | أيوه | مستخدم شركة (`users_scope_chk`) |
| `users.email_verified_at` | أيوه | لسه ما اتأكدش |
| `users.password_changed_at` | أيوه | عمره ما غيّرها |

## عقد الـ API لـ «مفيش قيمة»

- **في الرد:** المفتاح موجود دايماً وقيمته `null`. القايمة الفاضية `[]`. `meta` مع القوايم بس، و`error.details` لما يكون فيه تفاصيل بس.
- **في الطلب:** الحقل اللي بيتمسح بيقبل `null` (`fullName`، `content`، `activityCode`، إيميل التواصل). الحقل الاختياري التاني بيتساب، و`null` فيه 400. النص الفاضي أو المخفي = مفيش قيمة.
- الاختبار: `null-safety.integration.test.ts` › «the response contract for "no value"».

### تغييرات على العقد (الواجهة لازم تعرفها)

شكل الردود الناجحة **ما اتغيّرش**. اللي اتغيّر:

1. `limit`/`offset` في القوايم الخمسة (`/members`, `/admin/tenants`, `/admin/subscriptions`, `/admin/catalog`, `/admin/audit-logs`): قيمة فاضية أو مش أرقام عشرية بقت 400 بدل ما تتقري صفر. الأرقام العادية وغياب الباراميتر زي ما هم.
2. `GET /auth/sessions`: `userAgent` بقت `null` بدل `""` لما الهيدر يكون فاضي.
3. `PATCH /auth/me`: اسم من مسافات/حروف مخفية بس بيرجع `fullName: null`.
4. `POST /auth/register` (`companyName`)، أسماء كتالوج الإدارة، سبب الإيقاف/إعادة التفعيل: نص من حروف مخفية بس بقى 400.
5. سجل التدقيق: `subscription.expired` ممكن يبقى فيه `metadata.reason = "missing_end_date"`.

## اللي اتفحص وطلع سليم

- مفيش فهرس UNIQUE فيه عمود nullable (وبقى عليه اختبار).
- مفيش `ON DELETE SET NULL`؛ كل الـ foreign keys `no action`.
- `<>`/`ne()` بتتقارن بأعمدة `NOT NULL` بس. مفيش `NOT IN` على عمود nullable.
- مفيش `SUM`/`AVG`؛ `count()` بس. `min(created_at)` في «جلساتي» متعامل معاها لو `NULL`.
- نتايج الـ LEFT JOIN متعرّفة nullable ومتعامل معاها.
- FULLTEXT على `tenants.name` وهو `NOT NULL`.
- الفهارس المركبة اللي فيها أعمدة nullable (ومنها بتاعة `0010`) مستخدمة بـ `IS NULL` أو مساواة أو مدى، صح. الاستثناء كان N-1.
- الصف المش موجود بيرجع 404/401 نضيف في كل الـ routes؛ `rows[0]` دايماً بيتفحص.
- body قيمته `null` حرفياً بيرجع 400 مش 500.
- محتوى الصفحة الرئيسية: `content: null` بيتخزن SQL `NULL`، وغياب المفتاح 400.
- `verifyPassword(null)` آمنة (مستخدم مدعو من غير كلمة سر).

## توصيات ما اتنفذتش

1. **`plans.current_version_id NOT NULL`:** مفيش backfill صادق لباقة من غير نسخة. ينفع بعد ما `createPlan` يكتب id النسخة من الأول.
2. **CHECK على `subscriptions`** إن `trialing`/`active` ليهم تاريخ نهاية: الحالة الافتراضية `trialing` هتخلي أي insert ناقص يترفض. محتاج تغيير الـ default الأول.
3. **حد المقاعد fail-open:** لما نسخة الباقة متتلاقيش، `limit: null` معناها «من غير حد» و«مش عارفين» مع بعض. قرار مالك (ADR-0012).
4. **CHECK إن `tenants.closed_at` موجود لو وبس لو `status = 'closed'`** لما يتعمل مسار القفل.
5. **`idempotency_keys`:** CHECK إن الصف المكتمل ليه `response_status`. الكود بيتعامل مع الحالة فعلاً.
6. **فلتر سجل التدقيق** مفيهوش طريقة يطلب أحداث المنصة بس (`tenant_id IS NULL`). ميزة ناقصة مش خطأ.

## التحقق

آخر تشغيل كامل بعد آخر تعديل في الكود (2026-11-29 حوالي 19:30 بتوقيت القاهرة)، من `backend/`:

| الأمر | النتيجة |
|---|---|
| `pnpm typecheck` | نضيف |
| `pnpm lint` | 0 تحذيرات، 0 أخطاء |
| `pnpm test` | 61 ملف، 1090 اختبار، كلهم ناجحين |

قبل المراجعة كان العدد 1040 اختبار. الزيادة 50: 29 في `common/null-safety.test.ts`، 16 في `null-safety.integration.test.ts`، 4 في `database/nullability.integration.test.ts`، و1 في `subscriptions.integration.test.ts`.

## اللي ما اتحققش

- الـ migration `0012` اتجربت على MariaDB 10.11 محلي وبيانات اختبار بس، مش على بيانات إنتاج ولا على MySQL.
- مفيش نشر حقيقي؛ كل التجارب على `app.inject` وقاعدة `axor_test`.
- الواجهة ما اتشغلتش هنا، فتأثير تغييرات العقد عليها متروك للقسم اللي تحت.

## الواجهة (frontend)

**القاعدة:** مفيش مكان في الواجهة يعرض النص `null` أو `undefined` أو `NaN` أو `Invalid Date`، ومفيش قيمة غايبة توقّع الصفحة. القيمة الغايبة أو غير السليمة بتتعرض «—» (أو جملة مقصودة زي «من غير حد أقصى» و«جهاز غير معروف»).

قبل المراجعة ما كانش فيه نص `null` ظاهر على الشاشة مع البيانات السليمة. اللي اتلقى هو أماكن بتعتمد على إن الخادم دايماً يبعت قيمة سليمة، ولو ما بعتش النتيجة كانت صفحة واقعة أو تاريخ غلط:

| # | المكان | المشكلة | الإصلاح | الاختبار |
|---|---|---|---|---|
| F-1 | جداول الشركات، الأعضاء، سجل التدقيق، نسخ الباقات، الاشتراكات (5 شاشات) | `dateFormat.format(new Date(x))`: تاريخ غير سليم بيرمي `RangeError` والصفحة كلها تقع، و`null` بيتعرض «1970/01/01» | دوال موحّدة في `frontend/src/lib/format.ts` (`formatDate`, `formatDateTime`, `formatNumber`, `textOrEmpty`) بترجع «—» | `lib/format.test.ts` |
| F-2 | `lib/money.ts` `formatPrice` | مبلغ `null`/`NaN` كان بيطلع «NaN ج.م.» | «—» لو المبلغ مش عدد صحيح سليم، ورقم من غير عملة لو العملة غايبة | `lib/money.test.ts` |
| F-3 | آخر استخدام للجلسة (`sessionTime`) | `null` بيتعرض 1970، والتاريخ الغلط بيسيب «آخر استخدام:» من غير قيمة | «—» | `lib/account-security.test.ts` |
| F-4 | حدود ومميزات الباقة في كل الشاشات | كانت بتتعرض بأكواد (`shipments_per_month`, `api_access`)؛ حد `null` معناه «من غير حد» | أسماء عربية في `lib/plan-labels.ts`؛ `null` = «من غير حد أقصى»، رقم غير سليم = «غير محدد»، كود مش معروف بيتعرض مقروء مش خام | `lib/plan-labels.test.ts` |
| F-5 | اشتراك من غير نسخة باقة أو من غير تواريخ (`version: null`) | الكارت كان بيفترض وجودهم | الكارت بيعرض «—» في التاريخ والمدة والسعر، وبيخفي قايمة الشروط | فحص المتصفح (تحت) |
| F-6 | أرقام النظرة العامة (`StatTile`) | رقم غايب كان هيتعرض فاضي | «—» مع نص لقارئ الشاشة «غير متاح» | فحص المتصفح |
| F-7 | مستخدم من غير اسم (`fullName: null`) | — | أول حرف من البريد في الدايرة، و«؟» لو مفيش ولا حاجة (`lib/initials.ts`) | `lib/initials.test.ts` |
| F-8 | جدول اشتراكات الإدارة، عمود «تنتهي في» | بيعرض `currentPeriodEnd` بس | بيرجع لـ `trialEndsAt` لو الأول `null` (احتياطي: الخادم بيكتب الاتنين في التجربة) | فحص المتصفح |

**اختبار المتصفح (المطلوب):** `frontend/scripts/visual-check.mjs check` بقى فيه حالة بيانات `nulls`: كل حقل العقد بيسمح إنه يبقى `null` بييجي `null`، كل قايمة اختيارية فاضية، الباقات من غير حدود ولا مميزات، مستخدم من غير اسم، جلسات من غير اسم جهاز، وسجل تدقيق كل حقوله الاختيارية `null`، وصف لكل حالة اشتراك وكل حالة شركة. الفحص بيفتح **كل** مسار (عام، شركة، إدارة) على 390 و1440، وبيفتح لوحة الحساب وكل زرار إجراء في أول صف، وبيفشل لو:

- النص الظاهر، أو عنوان الصفحة، أو `title`/`aria-label`/`placeholder`/`alt`/`href`/قيمة أي حقل فيها `null` أو `undefined` أو `NaN` أو `Invalid Date`؛
- أو أي خطأ اتسجل في الـ console أو أي `pageerror`.

نفس فحص الكلمات شغّال كمان على كل حالات المصفوفة العادية (البيانات السليمة، الفاضية، الخطأ، التحميل)، مش على حالة `nulls` بس. واتأكدت إن الكاشف نفسه شغّال: لما خليت اسم شركة في البيانات التجريبية `undefined` الفحص فشل وحدد المكان.

**اللي ما اتحققش في الواجهة:** الفحص بيشتغل على رد تجريبي (stub) مش على الخادم الحقيقي، وعلى Chromium بس. الحقول اللي العقد بيقول إنها مش nullable (زي `createdAt`) محمية بالدوال الموحّدة لكن حالة `nulls` ما بتبعتهاش `null`.
