# أداء استعلامات لوحة التحكم (الجولة الخامسة)

- **التاريخ:** 2026-12-01. القرار: [ADR-0049](../adr/0049-platform-dashboard-api-company-contact-and-exports.md).
  الفهارس في migration `0014_tenant_contact_renewals.sql`.
- **تنبيه على الأرقام:** نفس تنبيه [`database-review.md`](database-review.md): VM صغيرة مشتركة (1.5 CPU،
  MariaDB 10.11، التطبيق والقاعدة على نفس الجهاز، وأجنتات تانية شغالة على نفس الجهاز وقت القياس) وبيانات
  اصطناعية. **دي مش أرقام إنتاج.** اللي يتاخد منها: شكل الخطة، عدد الاستعلامات، وإن الزمن ما بيكبرش مع
  عمق الصفحة.

## الطريقة

- القاعدة `axor_perf` المزروعة بـ `pnpm --filter backend perf:seed`: 20,000 شركة، 62,102 مستخدم (أكبر
  شركة 2,001)، 26,107 اشتراك، 81,832 حدث اشتراك، 94,241 جلسة.
- السكربت `backend/src/test/perf/dashboard-bench.ts` بيشغّل دوال الـ repositories **الحقيقية** (زمن
  الدالة كله: الاستعلامات + تحويل الصفوف، من غير HTTP)، 30 مرة لكل استعلام بعد مرة تسخين (التصدير 3
  مرات)، وبيطبع الوسيط و p95 والأقصى وعدد الاستعلامات وخطة `EXPLAIN` للجدول القائد.
- الساعة متثبتة في نص تواريخ النهاية المزروعة (2026-12-19) عشان كل نافذة (متأخر، 7، 14، 30) يبقى فيها صفوف.
  البيانات المزروعة كل نهاياتها في حوالي 60 يوم، يعني نافذة الـ 30 يوم فيها تقريباً نص الاشتراكات: ده
  **أسوأ** من الواقع للاستعلامات اللي بتجمع على النافذة.
- التكرار:

  ```sh
  pnpm --filter backend exec tsx --env-file-if-exists=../.env src/test/perf/dashboard-bench.ts
  ```

## النتائج

| الاستعلام | استعلامات | وسيط ms | p95 ms | أقصى ms | الخطة (الجدول القائد: النوع، الفهرس) |
|---|---|---|---|---|---|
| GET /admin/dashboard | 4 | 61.6 | 79.6 | 91.4 | tenants: index, tenants_status_created_idx; subscriptions: index, subscriptions_status_period_idx; subscriptions: range, subscriptions_period_end_idx; users: range, users_tenant_role_status_idx |
| GET /admin/renewals (within 30, page 1 of 50) | 2 | 3.7 | 5.2 | 48.4 | subscriptions: range, subscriptions_period_end_idx; subscriptions: range, PRIMARY |
| GET /admin/renewals (all + overdue, page 1 of 50) | 2 | 3.2 | 4.2 | 12.7 | subscriptions: range, subscriptions_period_end_idx; subscriptions: range, PRIMARY |
| GET /admin/renewals (all + overdue, page 100 of 50) | 2 | 3.6 | 5.5 | 6.4 | subscriptions: range, subscriptions_period_end_idx; subscriptions: range, PRIMARY |
| GET /admin/renewals (status=active, product filter) | 3 | 3.9 | 8.8 | 11.3 | products: const, products_code_uq; subscriptions: ref, subscriptions_status_period_idx; subscriptions: range, PRIMARY |
| GET /admin/renewals/calendar (one month) | 3 | 70.5 | 84.7 | 88.6 | subscriptions: range, subscriptions_period_end_idx; <derived2>: ALL, no index; subscriptions: range, PRIMARY |
| GET /admin/renewals/forecast (30 days) | 1 | 113.1 | 154.0 | 212.9 | plans: ALL, no index |
| GET /admin/tenants/:id (largest company) | 5 | 14.5 | 17.9 | 18.3 | tenants: const, PRIMARY; subscriptions: ref, subscriptions_tenant_product_uq; plan_versions: const, PRIMARY; users: ref, users_tenant_role_status_idx |
| GET /admin/tenants/:id/members (page 1 of 100) | 2 | 2.5 | 7.9 | 9.1 | tenants: const, PRIMARY; users: ref, users_tenant_created_idx |
| GET /admin/tenants/:id/members (page 2 of 100) | 2 | 2.7 | 3.6 | 15.3 | tenants: const, PRIMARY; users: range, users_tenant_created_idx |
| GET /admin/tenants/:id/events (page of 50) | 2 | 0.8 | 1.3 | 1.3 | tenants: const, PRIMARY; subscription_events: ref, subscription_events_tenant_created_idx |
| GET /admin/search (company word) | 1 | 0.2 | 0.4 | 0.9 | tenants: range, tenants_name_idx |
| GET /admin/search (email prefix) | 2 | 0.4 | 0.8 | 0.9 | tenants: fulltext, tenants_name_ft; users: range, users_email_uq |
| GET /company/profile (largest company) | 4 | 4.1 | 4.5 | 5.0 | tenants: const, PRIMARY; subscriptions: ref, subscriptions_tenant_product_uq; plan_versions: const, PRIMARY; users: ref, users_tenant_role_status_idx |
| reminder job: one batch of 200 candidates + owners | 3 | 14.0 | 18.4 | 20.2 | subscriptions: range, subscriptions_period_end_idx; subscriptions: range, PRIMARY; users: range, users_tenant_role_status_idx |
| GET /admin/exports/companies.csv (all rows read) | 45 | 484.8 | 495.5 | 495.5 | tenants: index, tenants_created_idx; tenants: index, PRIMARY; <subquery2>: ALL, no index; tenants: range, PRIMARY |
| GET /admin/exports/renewals.csv (all + overdue, all rows read) | 50 | 947.3 | 1013.4 | 1013.4 | subscriptions: range, subscriptions_period_end_idx; subscriptions: range, subscriptions_period_end_idx; <subquery2>: ALL, no index; subscriptions: range, subscriptions_period_end_idx |

السطور دي مخرجات السكربت زي ما هي (تشغيلة 2026-12-01). تشغيلة قبلها في نفس اليوم ادّت وسيط 49.3 للمؤشرات
و109.1 للتوقع و67.3 للتقويم: الفرق ده ضوضاء الجهاز المشترك، مش تغيير في الكود.

## القراءة

- **القوايم بالمؤشر:** الصفحة 100 بتكلف زي الصفحة 1 (3.6 مقابل 3.2 ms). صفحة المعرّفات بتتقري من
  `subscriptions_period_end_idx (current_period_end, id, status, product_id)` لوحده (`Using index`) ومن غير
  ترتيب في الذاكرة، وبعدها استعلام واحد بالمعرّفات للتفاصيل. مفيش N+1: عدد الاستعلامات ثابت لصفحة من صف
  واحد أو 100 (متثبت في `query-plans.integration.test.ts`).
- **آخر ظهور لكل عضو:** بحث واحد على `refresh_sessions_user_created_idx (user_id, created_at)` لكل عضو في
  الصفحة، مش مشي على كل الجلسات المتدوّرة.
- **المؤشرات (62 ms):** 4 استعلامات تجميع متوازية. عدّ الشركات والاشتراكات بالحالة بيقرا فهرس كامل
  بطبيعته (20 ألف و26 ألف مدخل)؛ التكلفة بتكبر خطياً مع حجم المنصة. عند مئات الآلاف من الشركات الحل هو
  كاش ثواني على الخادم (زي كاش الكتالوج العام) مش فهرس تاني. **اتنفذ بعد القياس ده (ADR-0053، القسم اللي تحت).**
- **التوقع (113 ms):** استعلام واحد بيجمع أسعار كل الاشتراكات اللي بتنتهي في 30 يوم، فتكلفته على قد
  عددهم. في البيانات المزروعة النافذة فيها حوالي نص الجدول، فالمحرك بيختار يقرا الجدول
  وده الصح هنا. على قاعدة الاختبار الصغيرة الخطة متثبتة في `query-plans.integration.test.ts`. مع باقات شهرية أغلب الاشتراكات المدفوعة هتقع جوه الـ 30 يوم دايماً، فالاستعلام ده هيفضل خطي في
  عدد الاشتراكات الشغالة؛ نفس علاج الكاش لو احتاج.
  **2026-12-21 (migration 0018):** فهرس مغطّي `subscriptions_forecast_idx` على (status, current_period_end,
  plan_id, pinned_plan_version_id). قبله، حتى النافذة الفاضية تقريباً كانت بتتقري بـ full scan لأن التجميع
  محتاج أعمدة الباقة من الصف. بعده القراءة من الفهرس لوحده، والتكلفة على قد الاشتراكات اللي جوه النافذة بس.
- **التقويم (70 ms):** العدّ لكل يوم من الفهرس لوحده، وأول 5 لكل يوم بدالة نافذة على نفس القراءة.
- **التصدير:** حوالي نص ثانية لـ 20 ألف شركة وحوالي ثانية لملف التجديدات كله، بدفعات 1000 والرد بيتكتب وهو بيقرا، فالذاكرة
  ما بتكبرش مع عدد الصفوف. الحد 50,000 صف و10 طلبات في الدقيقة.

## كاش المؤشرات والتقويم والتوقع (ADR-0053)

بعد القياس اللي فوق اتضاف كاش قصير في ذاكرة كل خادم للتلات قراءات اللي بتكبر مع حجم المنصة
(`DASHBOARD_CACHE_TTL_MS`، الافتراضي 5 ثواني، لكل مستوى صلاحية، وبيتمسح فوراً مع أي تعديل على نفس
الخادم). القياس على الخادم **المبني** عن طريق HTTP على نفس قاعدة `axor_perf` (20,000 شركة، 26,107
اشتراك)، مرة والكاش مقفول ومرة بالافتراضي، بنفس الطلبات:

```sh
pnpm --filter backend build
pnpm --filter backend exec tsx --env-file-if-exists=../.env src/test/perf/dashboard-cache-bench.ts
```

| القراءة | الطريقة | من غير كاش: وسيط / p95 ms | بالكاش: وسيط / p95 ms |
|---|---|---|---|
| GET /admin/dashboard | موظف واحد، طلب كل 250 ms (60 طلب) | 142.9 / 403.5 | 4.4 / 34.1 |
| GET /admin/renewals/calendar | نفس الطريقة | 103.8 / 129.3 | 6.1 / 16.9 |
| GET /admin/renewals/forecast | نفس الطريقة | 138.1 / 178.1 | 4.0 / 8.4 |
| GET /admin/dashboard | 10 موظفين في نفس اللحظة، 12 جولة بينهم ثانية | 499.0 / 791.6 | 15.8 / 100.9 |
| GET /admin/renewals/calendar | نفس الطريقة | 717.9 / 1207.7 | 27.2 / 140.5 |
| GET /admin/renewals/forecast | نفس الطريقة | 965.6 / 1205.1 | 15.3 / 261.1 |

- تشغيلة واحدة (2026-12-01)، والجهاز كان مشغول بشغل تاني (أرقام «من غير كاش» هنا أعلى من جدول الدوال
  اللي فوق لأنها عن طريق HTTP وعلى جهاز مزحوم وبعد restart والقاعدة لسه مش دافية). اللي يتاخد منها النسبة.
- الطلب اللي بييجي والكاش فاضي لسه بيدفع التكلفة الكاملة (مرة كل 5 ثواني على الأكثر لكل مستوى صلاحية
  ولكل خادم)، والعشرة اللي بيوصلوا مع بعض بيستنوا قراءة واحدة بدل عشرة.
- نفس المقارنة تحت حمل موظفين مستمر على بيانات 500 شركة × 300 مستخدم في
  [`load-500x300.md`](load-500x300.md): وسيط المؤشرات من 230 ms لـ 7–11 ms وحمل قاعدة البيانات نزل للنص.

## قايمة الشركات مع أقرب تجديد (ADR-0054)

`GET /admin/tenants` بقت بترجّع لكل شركة باقاتها وأقرب تجديد. اتقاست بنفس السكربت على القاعدتين
(تشغيلة 2026-12-01، 30 مرة بعد تسخين، زمن دالة الـ repository من غير HTTP):

```sh
cd backend
BENCH_DATABASE=axor_perf BENCH_ONLY=tenants pnpm exec tsx --env-file-if-exists=../.env src/test/perf/dashboard-bench.ts
BENCH_DATABASE=axor_load BENCH_ONLY=tenants pnpm exec tsx --env-file-if-exists=../.env src/test/perf/dashboard-bench.ts
```

**`axor_perf`: 20,000 شركة، 26,107 اشتراك** (الساعة 2026-12-19):

| الاستعلام | استعلامات | وسيط ms | p95 ms | أقصى ms |
|---|---|---|---|---|
| الأحدث أولاً، صفحة 1 من 20 | 5 | 6.5 | 8.1 | 14.6 |
| الأحدث أولاً، صفحة 1 من 100 | 5 | 11.1 | 18.4 | 40.3 |
| الأحدث أولاً، 20 بعد 6000 صف بالمؤشر | 5 | 7.0 | 14.3 | 22.7 |
| `sort=renewal`، صفحة 1 من 20 | 6 | 39.8 | 85.8 | 97.3 |
| `sort=renewal`، صفحة 1 من 100 | 6 | 48.8 | 101.1 | 111.4 |
| `sort=renewal`، 20 بعد 6000 صف بالمؤشر | 6 | 59.9 | 121.6 | 201.6 |
| `sort=renewal` + `status=active`، صفحة 1 من 20 | 6 | 43.0 | 92.1 | 96.8 |
| `sort=renewal` + بحث مالوش نتيجة («co») | 3 | 1.8 | 2.8 | 5.1 |

**`axor_load`: 500 شركة، 153,139 مستخدم (أكبر شركة 2000)، 655 اشتراك** (الساعة 2026-12-21):

| الاستعلام | استعلامات | وسيط ms | p95 ms | أقصى ms |
|---|---|---|---|---|
| الأحدث أولاً، صفحة 1 من 20 | 5 | 10.5 | 12.3 | 12.4 |
| الأحدث أولاً، صفحة 1 من 100 | 5 | 44.7 | 50.5 | 59.5 |
| الأحدث أولاً، 20 بعد 300 صف بالمؤشر | 5 | 12.5 | 53.1 | 70.6 |
| `sort=renewal`، صفحة 1 من 20 | 6 | 19.2 | 39.3 | 40.1 |
| `sort=renewal`، صفحة 1 من 100 | 6 | 57.3 | 147.9 | 170.4 |
| `sort=renewal`، 20 بعد 300 صف بالمؤشر | 6 | 15.3 | 40.3 | 42.5 |
| `sort=renewal` + `status=active`، صفحة 1 من 20 | 6 | 19.3 | 34.8 | 34.8 |
| `sort=renewal` + بحث مالوش نتيجة («co») | 3 | 1.6 | 2.2 | 12.0 |

القراءة:

- **عدد الاستعلامات ثابت** لصفحة من 1 أو 100: 5 (صفحة المعرّفات، العدد الكلي، صفوف الشركات، عدد الأعضاء،
  اشتراكات شركات الصفحة)، و6 مع `sort=renewal` (صفحة المعرّفات قرايتين: اللي ليهم تجديد، وبعدين اللي
  ملهمش). صفحة فاضية: 2 (3 مع `sort=renewal`). متثبت في `query-plans.integration.test.ts`.
- **على بيانات 500×300 الزمن معظمه عدّ الأعضاء:** صفحة 100 شركة فيها حوالي 30 ألف عضو بيتعدّوا من
  `users_tenant_role_status_idx`، فالـ 45 ms دي بتكبر مع حجم الشركات في الصفحة مش مع عدد الشركات. الصفحة
  الافتراضية (20) 10.5 ms.
- **`sort=renewal`:** أول نسخة كانت بترتّب كل الشركات على أقرب نهاية في جدول مؤقت قبل `LIMIT`: 198 ms
  وسيط على 20 ألف شركة (412 ms لصفحة 100). النسخة الحالية بتمشي على فهرس تاريخ النهاية بترتيبه وبتقف
  لما الصفحة تتملي: 40 ms. الباقي من الزمن ده هو العدد الكلي وقراية «الشركات اللي ملهاش تجديد» (بتمشي على
  الشركات بترتيب المعرّف وبتسأل عن كل واحدة؛ في البيانات دي حوالي شركة من كل عشرة).
- **`meta.total` خطي** في عدد الشركات المطابقة (عدّ من الفهرس). لو المنصة وصلت مئات الآلاف من الشركات
  يتشال من الصفحات اللي بعد الأولى أو يتخزن ثواني.
- السطور دي أرقام نفس الـ VM الصغيرة المشتركة: شكل ومقارنة، مش أرقام إنتاج. تشغيلة قبلها في نفس الجلسة
  ادّت 7.1 و10.8 للصفحة الافتراضية على القاعدتين.

## البحث والفلاتر (ADR-0068)

`BENCH_ONLY=filters` على `axor_perf`: 20,000 شركة، 26,107 اشتراك، 62,102 مستخدم، 315,126 صف تدقيق، 30 تشغيلة. زمن الدالة
لمستخدم واحد من غير HTTP.

| الفلتر | الوسيط ms | p95 ms | الفهرس اللي بيبدأ منه |
|---|---|---|---|
| الاشتراكات: كلمة في حوالي 17% من الأسماء | 8.6 | 10.3 | `tenants_name_ft` |
| الاشتراكات: 8 كلمات عربي بكل صيغها، من غير نتيجة | 5.5 | 8.0 | `tenants_name_ft` |
| الاشتراكات: نظام واحد | 2.4 | 2.9 | `subscriptions_product_created_idx` |
| الاشتراكات: نظام وحالة | 2.4 | 3.5 | `subscriptions_status_created_idx` |
| التجديدات: نفس الكلمة | 10.1 | 12.9 | `tenants_name_ft` |
| الأعضاء: جزء من بريد، شركة فيها 2,001 عضو | 8.9 | 10.8 | `users_tenant_created_idx` |
| الأعضاء: دور واحد، نفس الشركة | 0.5 | 0.7 | `users_tenant_role_status_idx` |
| التدقيق: حدث واحد | 3.5 | 5.3 | `audit_logs_action_created_idx` |
| التدقيق: يوم واحد | 3.3 | 3.8 | `audit_logs_created_idx` |
| سجل الشركة: حدث ما حصلش، أكبر سجل (361 صف) | 0.8 | 1.4 | `audit_logs_action_created_idx` |
| سجل الشركة: يوم واحد | 1.1 | 1.3 | `audit_logs_tenant_created_idx` |

بحث الطلبات مش في الجدول: `axor_perf` مفيهاش طلبات. خطته متثبتة على 20,000 طلب في `support-plans.integration.test.ts`.

## اللي ما اتقاسش

- من غير HTTP ولا تزامن: ده زمن الدالة لمستخدم واحد. مفيش اختبار حمل على مسارات اللوحة.
- حجم واحد (20 ألف شركة). مفيش قياس على 200 ألف.
- قاعدة الاختبار دافية (كل البيانات في الذاكرة). على قرص بارد الأرقام هتبقى أعلى.
