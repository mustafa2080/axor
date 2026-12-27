# API لوحة التحكم، ملفات الشركات، وعدّاد التجديد (الجولة الخامسة)

المرجع ده مكتوب بالإيد للي هيبني الواجهة. جدول «مين مسموح له» لكل المسارات مولَّد في
[`routes.md`](routes.md) ومثبت باختبار `route-guard.integration.test.ts`. الأنواع بالظبط في
`packages/contracts/src/index.ts` (الأسماء مكتوبة جنب كل مسار) ومثبتة على الناحيتين في
`backend/src/contracts.test.ts`. القرارات: ADR-0047 لحد ADR-0052.

## قواعد عامة

- كل المسارات تحت `/api/v1`، ومحتاجة `Authorization: Bearer <access token>`.
- الرد الناجح: `{ "data": ... }` أو `{ "data": [...], "meta": {...} }`. الخطأ:
  `{ "error": { "code", "message", "details?" } }`.
- أي حقل مش معروف في الـ body أو الـ query بيترفض `400 VALIDATION_ERROR` (مش بيتجاهل).
- **القيم الفاضية:** كل حقل اختياري بييجي دايماً ومعاه `null` لما مفيش قيمة. مفيش حقل بيختفي، ومفيش
  `undefined` ولا `NaN` ولا نص فاضي بدل `null`. التواريخ ISO 8601 بتوقيت UTC (`2026-10-23T10:00:00.000Z`).
  تواريخ «اليوم» (`today`، `date`، `from`، `to`) نص `YYYY-MM-DD` **بتوقيت المنصة** (شوف تحت).
- كل الردود `cache-control: no-store`.
- الترقيم في القوايم الجديدة **بالمؤشر (keyset)**: `meta = { "limit": 50, "nextCursor": "..." | null }`.
  ابعت `nextCursor` زي ما هو في `?cursor=`؛ `null` معناها آخر صفحة. مفيش `offset` ومفيش `total`.
  `limit` من 1 لـ 100 (الافتراضي 50). مؤشر بايظ: `400`.
- أكواد الأخطاء المشتركة: `401 UNAUTHORIZED` (من غير دخول أو الحساب/الشركة اتعطلوا)،
  `403 FORBIDDEN` (الدور مش مسموح له؛ نفس الرد سواء المورد موجود أو لأ)، `404 NOT_FOUND`،
  `400 VALIDATION_ERROR` (شكل الطلب)، `400 BAD_REQUEST` (الطلب شكله سليم بس قيمته مرفوضة، زي تاريخ
  تجديد في الماضي)، `409 CONFLICT`، `429 TOO_MANY_REQUESTS` (`details.retryAfterSeconds`)،
  `503` لما الخادم مشغول (ADR-0041).
- **البحث والفلاتر (ADR-0068)** نفس المعنى في كل القوايم: `q` من 1 لـ 100 حرف على سطر واحد، و`from` و`to`
  أيام `YYYY-MM-DD` بتوقيت المنصة والطرفين داخلين (`from` بعد `to`: `400`). `q` في اسم شركة أو عنوان طلب بيطابق
  **بداية كلمة**، وفي أعضاء شركة واحدة بيطابق أي جزء. لما تغيّر فلتر ابدأ من غير `cursor`.
  المسارات وفلاترها كلها في `routes.md`.

### توقيت المنصة (ADR-0047)

`PLATFORM_TIME_ZONE` (الافتراضي `Africa/Cairo`) بيتستخدم في حاجتين بس: عدّ الأيام التقويمية وحدود الشهور.
التخزين زي ما هو (UTC). الواجهة ما تحسبش «باقي كام يوم» بنفسها: استخدم `daysRemaining` اللي جاي من الخادم،
عشان شاشة الشركة ولوحة الموظفين والتصدير والتذكير يقولوا نفس الرقم.

### كائن التجديد `Renewal`

بييجي مع كل اشتراك في أي مكان (شركة أو موظفين).

```json
{ "endsAt": "2026-10-23T10:00:00.000Z", "daysRemaining": 3, "state": "active", "band": "within_7" }
```

| الحقل | النوع | المعنى |
|---|---|---|
| `endsAt` | نص تاريخ أو `null` | نهاية التجربة لو الاشتراك تجريبي، غير كده نهاية الفترة. `null` لو مفيش تاريخ. |
| `daysRemaining` | عدد صحيح أو `null` | أيام تقويمية بتوقيت المنصة من النهارده ليوم `endsAt`. `0` = بينتهي النهارده، سالب = انتهى من كذا يوم. `null` بس لما `endsAt` يبقى `null`. |
| `state` | `trial` \| `active` \| `past_due` \| `canceled` \| `expired` \| `no_end_date` | `trial`/`active`: شغال وتاريخه لسه جاي. `no_end_date`: شغال من غير تاريخ. `expired`: منتهي (حتى لو الحالة المخزنة لسه شغال والتاريخ عدّى). `past_due` و`canceled`: الحالة المخزنة. |
| `band` | `overdue` \| `within_7` \| `within_14` \| `within_30` \| `later` \| `none` | درجة الاستعجال: `none` للملغي أو اللي من غير تاريخ؛ `overdue` للمنتهي أو المتأخر؛ بعدها حسب `daysRemaining` (≤7، ≤14، ≤30، أكتر). |

## ناحية الشركة

### `GET /subscriptions` (موجود من قبل)

كل عنصر `CompanySubscription` زاد عليه حقل **إجباري** `renewal: Renewal`. مفيش تغيير تاني.

### `GET /company/profile` → `CompanyProfile`

مين: أي دور في الشركة (`tenant:read`). من غير أي باراميتر: الشركة هي شركة الجلسة، فمفيش طريقة تسأل عن شركة
تانية. **ملاحظة الموظفين عمرها ما بتيجي هنا.**

```json
{
  "data": {
    "name": "شركة ألفا للشحن",
    "status": "active",
    "createdAt": "2026-09-01T08:00:00.000Z",
    "contact": {
      "email": "info@alpha.test",
      "phone": "+201001234567",
      "city": "القاهرة",
      "address": null,
      "commercialRegistrationNo": null
    },
    "seats": { "used": 4, "limit": 5 },
    "subscriptions": [ { "...": "CompanySubscription", "renewal": { "...": "Renewal" } } ]
  }
}
```

- `seats.limit: null` = من غير حد. `seats.used` = الأعضاء المفعّلين + المدعوين.
- `status`: `active` | `suspended` | `closed` (شركة معلّقة أصلاً مش هتوصل هنا: `401`).

### `PATCH /company/profile` → `CompanyProfile`

مين: مالك الشركة ومديرها (`tenant:update`). Body `CompanyContactPatch`: ابعت الحقول اللي عايز تغيرها بس.

| الحقل | القاعدة |
|---|---|
| `email` | شكل بريد، لحد 320 حرف، بيتخزن lowercase. |
| `phone` | 7 لـ 15 رقم مع `+` اختيارية في الأول. المسافات والشرط والأقواس والنقط بتتشال، والأرقام العربية (٠-٩) بتتحول. |
| `city` | لحد 100 حرف. |
| `address` | لحد 300 حرف. |
| `commercialRegistrationNo` | لحد 50: حروف وأرقام و`-` و`/` ومسافة، وبيبدأ بحرف أو رقم. |

- `null` أو نص فاضي أو مسافات بس = امسح الحقل (بيتخزن `NULL`). حقل مش مبعوت = سيبه زي ما هو.
- `400` لو: شكل غلط، حروف تحكم، حقل مش من دول (`name`، `status`، `staffNote`، `tenantId`...)، أو body فاضي.
- بيتسجل في سجل التدقيق `tenant.contact_updated` بأسماء الحقول اللي اتغيرت بس (من غير القيم). لو مفيش
  حاجة اتغيرت فعلاً: `200` ومن غير سطر تدقيق.

## ناحية الموظفين

الصلاحيات: «قراءة اللوحة» = `platform:tenants:read` + `platform:subscriptions:read` مع بعض (مالك، مدير،
دعم). مستخدم شركة دايماً `403` قبل ما المدخلات تتقري.

### `GET /admin/dashboard` → `PlatformDashboard`

مين: مالك، مدير، دعم. من غير باراميترات. 4 استعلامات ثابتة.

```json
{
  "data": {
    "generatedAt": "2026-10-20T10:00:00.000Z",
    "timeZone": "Africa/Cairo",
    "today": "2026-10-20",
    "companies": { "active": 4, "suspended": 1, "closed": 0, "total": 5, "newLast30Days": 5 },
    "subscriptions": { "trialing": 1, "active": 2, "past_due": 0, "canceled": 0, "expired": 1, "total": 4 },
    "renewals": { "overdue": 1, "within7": 1, "within14": 2, "within30": 3, "overdueLookbackDays": 90 },
    "trialsEnding": { "within7": 0, "within14": 1, "within30": 1 },
    "seatsInUse": 6
  }
}
```

- `renewals.within7/14/30` **تراكمية** (14 فيها الـ 7): اشتراكات شغالة (تجريبي أو مدفوع) بتنتهي خلال المدة.
- `renewals.overdue`: انتهت خلال آخر `overdueLookbackDays` يوم (90) ومش ملغية.
- `trialsEnding`: التجريبي من نفس الأرقام.
- `seatsInUse`: أعضاء الشركات المفعّلين + المدعوين في المنصة كلها.
- `GET /admin/overview` القديم لسه موجود زي ما هو.

### `GET /admin/renewals` → `RenewalItem[]` + `CursorMeta`

مين: مالك، مدير، دعم. الأقرب انتهاءً أولاً.

| باراميتر | القيم | الافتراضي |
|---|---|---|
| `within` | `7` \| `14` \| `30` \| `all` | `30` |
| `includeOverdue` | `true` \| `false` | `false` |
| `productCode` | كود نظام (مثلاً `stark`) | الكل |
| `status` | `trialing` \| `active` \| `past_due` \| `canceled` \| `expired` | كل الحالات ما عدا `canceled` |
| `q` | بحث في اسم الشركة (بداية كلمة) | من غير بحث |
| `limit`، `cursor` | شوف القواعد العامة | 50 |

```json
{
  "data": [
    {
      "subscriptionId": "0192…",
      "tenantId": "0192…",
      "tenantName": "شركة ألفا للشحن",
      "tenantStatus": "active",
      "productCode": "stark",
      "productName": "Stark",
      "planCode": "basic",
      "status": "active",
      "entitled": true,
      "renewal": { "endsAt": "2026-10-23T10:00:00.000Z", "daysRemaining": 3, "state": "active", "band": "within_7" },
      "price": { "priceMinor": 49900, "currency": "EGP", "billingPeriod": "monthly" }
    }
  ],
  "meta": { "limit": 50, "nextCursor": null }
}
```

- `price: null` لما الباقة ملهاش إصدار سعر سليم. **ما تعرضش صفر ولا عملة من عندك.** `priceMinor` بأصغر
  وحدة للعملة (قروش).
- من غير `includeOverdue` القايمة بتبدأ من دلوقتي. معاه بتبدأ من 90 يوم فاتوا.
- `productCode` مش موجود: قايمة فاضية (مش `404`).

### `GET /admin/renewals/calendar?month=YYYY-MM` → `RenewalCalendar`

مين: مالك، مدير، دعم. `month` اختياري (الافتراضي الشهر الحالي بتوقيت المنصة). شهر مش حقيقي: `400`.

```json
{
  "data": {
    "month": "2026-10",
    "timeZone": "Africa/Cairo",
    "itemsPerDay": 5,
    "total": 3,
    "days": [
      { "date": "2026-10-01", "count": 0, "trials": 0, "items": [] },
      { "date": "2026-10-23", "count": 1, "trials": 0, "items": [ { "...": "RenewalItem" } ] }
    ]
  }
}
```

- `days` فيها **كل** أيام الشهر بالترتيب، حتى الفاضية.
- `count` دايماً مظبوط. `items` أول 5 بس في اليوم (الأبدر أولاً)؛ لو `count > items.length` هات اليوم كله من
  `GET /admin/renewals/calendar/day`.
- الملغي مش محسوب. اليوم محسوب بتوقيت المنصة (يوم تغيير الساعة 23 أو 25 ساعة محسوب يوم كامل).

### `GET /admin/renewals/calendar/day?date=YYYY-MM-DD` → `RenewalCalendarDayItems`

مين: مالك، مدير، دعم. `date` مطلوب ولازم يكون يوم حقيقي (`2026-02-30`: `400`). كل اشتراكات اليوم ده بنفس قاعدة
التقويم (الملغي مش محسوب، واليوم بتوقيت المنصة)، الأبدر أولاً، لحد `limit` (200). لوحة اليوم في التقويم
بتستخدمه لما اليوم فيه أكتر من 5.

```json
{ "data": { "date": "2026-10-23", "timeZone": "Africa/Cairo", "limit": 200, "items": [ { "...": "RenewalItem" } ] } }
```

- جملتين SQL ثابتين مهما كان اليوم مزحوم (الأرقام من فهرس تاريخ النهاية، ثم التفاصيل).
- لو `items.length === limit` ممكن يكون في أكتر: الباقي من `GET /admin/renewals`.
- الرد بيتخزّن نفس مدة التقويم القصيرة.

### `GET /admin/renewals/forecast` → `RenewalForecast`

مين: مالك، مدير، دعم. من غير باراميترات. اللي بينتهي خلال 30 يوم (باقي النهارده + 30 يوم؛ شوف «تعريف الأرقام») متقسم أسابيع من النهارده.

```json
{
  "data": {
    "timeZone": "Africa/Cairo",
    "days": 30,
    "from": "2026-10-20",
    "to": "2026-11-19",
    "weeks": [
      {
        "index": 1,
        "from": "2026-10-20",
        "to": "2026-10-26",
        "trial": { "count": 0, "unpriced": 0, "amounts": [] },
        "paid": {
          "count": 2,
          "unpriced": 0,
          "amounts": [
            { "currency": "EGP", "count": 1, "amountMinor": 49900 },
            { "currency": "USD", "count": 1, "amountMinor": 2000 }
          ]
        }
      }
    ],
    "totals": { "trial": { "...": "ForecastGroup" }, "paid": { "...": "ForecastGroup" } }
  }
}
```

- 5 أسابيع: أربعة كاملين وآخر واحد 3 أيام. `index` بيبدأ من 1.
- `amounts`: مجموع أسعار الباقات الحالية للاشتراكات اللي بتنتهي، **كل عملة لوحدها** ومرتبة بكود العملة.
  مفيش تحويل عملات ومفيش مجموع كلي. `unpriced`: اشتراكات محسوبة في `count` بس مش في أي مبلغ عشان باقتها
  ملهاش سعر سليم.
- `trial` = تجارب بتنتهي (فرصة تحويل). `paid` = اشتراكات مدفوعة مستحقة التجديد. ده **توقع** لو كله جدد
  بنفس السعر، مش إيراد فعلي: مفيش دفع أونلاين في النظام.

### تعريف الأرقام: مين بيعدّ إيه (ADR-0054)

«خلال N يوم» في كل حتة معناها `daysRemaining <= N`: من **بعد** دلوقتي لحد **آخر** اليوم رقم N بتوقيت
المنصة (باقي النهارده + N يوم كاملين). اللي نهايته دلوقتي بالظبط أو قبل كده مش جوه النافذة (ده متأخر).
كله محسوب على `currentPeriodEnd`؛ اشتراك من غير تاريخ نهاية مش في أي رقم.

| الرقم | النافذة | الحالات المحسوبة | تجريبي ومدفوع | المتأخر |
|---|---|---|---|---|
| `dashboard.renewals.within7/14/30` | (دلوقتي، آخر يوم N] ، تراكمية | `trialing` + `active` | الاتنين مع بعض | لأ |
| `dashboard.trialsEnding.within7/14/30` | نفسها | `trialing` بس | تجريبي بس | لأ |
| `dashboard.renewals.overdue` | (دلوقتي − 90 يوم، دلوقتي] | كله ما عدا `canceled` | الاتنين | هو ده المتأخر |
| `forecast.totals.trial.count + paid.count` | (دلوقتي، آخر يوم 30] | `trialing` + `active` | متفرقين: `trial` و`paid` | لأ |
| `GET /admin/renewals?within=N` (عدد السطور) | (دلوقتي، آخر يوم N] | كله ما عدا `canceled` (أو `status` لو اتبعت) | الاتنين | بس مع `includeOverdue=true` (آخر 90 يوم) |
| `calendar.total` | الشهر الميلادي كله بتوقيت المنصة، **من أول يوم فيه** | كله ما عدا `canceled` | الاتنين (`trials` لوحدها جوه كل يوم) | أيام الشهر اللي فاتت محسوبة |

العلاقات (متثبتة في بلوك «count definitions» في `dashboard-admin.integration.test.ts`):

- `forecast.totals.trial.count + forecast.totals.paid.count == dashboard.renewals.within30`.
- `forecast.totals.trial.count == dashboard.trialsEnding.within30`.
- قايمة التجديدات `within=30` = رقم المؤشرات **+** الاشتراكات اللي حالتها `past_due` أو `expired` ونهايتها
  لسه جاية جوه النافذة (القايمة للمتابعة، فبتعرض كل اللي مش ملغي). `?within=30&status=active` +
  `?within=30&status=trialing` = رقم المؤشرات بالظبط.
- التقويم **مش** نافذة 30 يوم: شهر ميلادي. رقمه بيختلف عن الاتنين التانيين بطبيعته (فيه أيام فاتت من
  الشهر، ومفيهوش اللي بعد آخر الشهر)، وبيعدّ كل اللي مش ملغي زي القايمة.

**عدم تطابق حقيقي اتصلّح في الجولة دي:** التوقع كان بيقف عند `daysRemaining <= 29` (30 يوم تقويمي
والنهارده منهم) والمؤشرات والقايمة عند `<= 30`، فاشتراك بينتهي في اليوم رقم 30 كان بيتعدّ في المؤشرات ومش
في التوقع. دلوقتي التوقع بيغطي لحد اليوم 30: `to` بقى النهارده + 30، والأسبوع الخامس 3 أيام بدل 2.
`days` لسه `30`.

### `GET /admin/tenants` → `AdminTenantListItem[]` + `AdminTenantsMeta` (ADR-0054)

مين: مالك، مدير، دعم (محتاج `platform:tenants:read` + `platform:subscriptions:read` مع بعض، زي باقي اللوحة).

| باراميتر | القيم | الافتراضي |
|---|---|---|
| `status` | `active` \| `suspended` \| `closed` | الكل |
| `q` | بحث في اسم الشركة (بداية كلمة) | من غير بحث |
| `sort` | `created` (الأحدث أولاً) \| `renewal` (الأقرب تجديداً أولاً، واللي ملهاش تجديد في الآخر) | `created` |
| `limit` | 1 لـ 100 | **20** |
| `cursor` | `meta.nextCursor` بتاع الصفحة اللي قبلها، زي ما هو | أول صفحة |
| `offset` | الترقيم القديم بالرقم، مع `sort=created` بس | 0 |

```json
{
  "data": [
    {
      "id": "0192…",
      "name": "شركة ألفا للشحن",
      "status": "active",
      "closedAt": null,
      "createdAt": "2026-10-01T08:00:00.000Z",
      "userCount": 6,
      "subscriptionCount": 2,
      "plans": [
        { "productCode": "caprina", "productName": "Caprina", "planCode": "basic", "status": "trialing", "entitled": true },
        { "productCode": "stark", "productName": "Stark", "planCode": "pro", "status": "active", "entitled": true }
      ],
      "nearestRenewal": {
        "subscriptionId": "0192…",
        "productCode": "stark",
        "productName": "Stark",
        "planCode": "pro",
        "endsAt": "2026-10-23T10:00:00.000Z",
        "daysRemaining": 3,
        "state": "active",
        "band": "within_7"
      }
    }
  ],
  "meta": { "limit": 20, "offset": 0, "sort": "created", "total": 5, "nextCursor": null }
}
```

- الحقول القديمة (`id`، `name`، `status`، `closedAt`، `createdAt`، `userCount`) زي ما هي. الجديد:
  `subscriptionCount`، `plans`، `nearestRenewal`.
- `plans`: سطر لكل اشتراك (حتى الملغي والمنتهي) مرتبين باسم النظام؛ `[]` لما مفيش. `subscriptionCount` هو
  طولها.
- `nearestRenewal`: **أول سطر للشركة في `GET /admin/renewals?within=all&includeOverdue=true`** بنفس قاعدة
  الخادم ونفس كائن `Renewal`. يعني اشتراك مش ملغي، نهايته بعد (دلوقتي − 90 يوم)، والأبدر نهاية. ممكن
  يبقى متأخر (`daysRemaining` سالب، `band: "overdue"`). `null` لما الشركة ملهاش اشتراك، أو كلهم ملغيين،
  أو انتهوا من أكتر من 90 يوم، أو من غير تاريخ نهاية.
- **مفيش `planName`:** الباقات في قاعدة البيانات ملهاش اسم، ليها `code` بس. الواجهة بتترجم `planCode`
  زي ما بتعمل في باقي الشاشات.
- `sort=renewal`: نفس ترتيب قايمة التجديدات (تاريخ النهاية وبعدين معرّف الاشتراك)، وبعدهم الشركات اللي
  `nearestRenewal` بتاعها `null` بترتيب معرّف الشركة. الترقيم بالـ `cursor` بس (`offset` معاه: `400`).
- `meta.total`: عدد الشركات المطابقة للفلاتر، ثابت في كل الصفحات. `nextCursor: null` آخر صفحة.
  `cursor` مع `offset` أكبر من صفر: `400`. `cursor` طالع من ترتيب تاني: `400`.
- عدد الاستعلامات ثابت لأي حجم صفحة: 5 (6 مع `sort=renewal`).

### `GET /admin/tenants/:id` → `AdminCompanyProfile`

مين: مالك، مدير، دعم. `404` لو الشركة مش موجودة، `400` لو الـ id مش UUID.

```json
{
  "data": {
    "id": "0192…",
    "name": "شركة ألفا للشحن",
    "status": "active",
    "closedAt": null,
    "createdAt": "2026-09-01T08:00:00.000Z",
    "contact": { "email": null, "phone": null, "city": null, "address": null, "commercialRegistrationNo": null },
    "staffNote": null,
    "members": { "active": 4, "invited": 0, "disabled": 1, "total": 5 },
    "seats": { "used": 4, "limit": 5 },
    "subscriptions": [ { "id": "0192…", "createdAt": "…", "...": "CompanySubscription + renewal" } ],
    "lastMemberActivityAt": null,
    "health": {
      "level": "at_risk",
      "reasons": [
        { "code": "renewal_within_7", "severity": "at_risk" },
        { "code": "no_recent_sign_in", "severity": "at_risk" }
      ]
    }
  }
}
```

- `subscriptions[].id` هو اللي بتبعته لمسارات `/admin/subscriptions/:id/...`.
- `lastMemberActivityAt`: أحدث دخول أو تجديد جلسة لأي عضو. `null` = مفيش أي جلسة متسجلة (الجلسات بتتمسح
  بعد أسبوع من انتهائها، يعني «محدش دخل من مدة طويلة»).
- آخر نشاط التدقيق للشركة: المسار الموجود `GET /admin/audit-logs?tenantId=<id>` (**مالك ومدير بس**؛ الدعم
  هياخد `403`، فاخفي التبويب عنه).

#### مؤشر صحة الشركة `health` (ADR-0050)

`level` = أسوأ `severity` في الأسباب، و`good` لما `reasons` فاضية. الأسباب مرتبة الأسوأ أولاً.

| `code` | `severity` | بيظهر لما |
|---|---|---|
| `company_suspended` | `critical` | الشركة معلّقة |
| `company_closed` | `critical` | الشركة مقفولة |
| `no_entitled_subscription` | `critical` | عندها اشتراكات ومفيش ولا واحد بيدي صلاحية استخدام دلوقتي |
| `renewal_overdue` | `at_risk` | اشتراك (مش ملغي) انتهى أو متأخر |
| `renewal_within_7` | `at_risk` | اشتراك بينتهي خلال 7 أيام |
| `no_recent_sign_in` | `at_risk` | محدش من الأعضاء دخل من 14 يوم (أو مفيش أي جلسة متسجلة) |
| `no_subscription` | `attention` | مفيش أي اشتراك |
| `renewal_within_14` | `attention` | اشتراك بينتهي خلال 8 لـ 14 يوم |
| `seats_full` | `attention` | المقاعد المستخدمة = الحد |
| `seats_nearly_full` | `attention` | المقاعد المستخدمة 90% من الحد أو أكتر |

الواجهة تترجم الـ `code`؛ الخادم ما بيبعتش نص.

### `GET /admin/tenants/:id/members` → `AdminCompanyMember[]` + `CursorMeta`

مين: مالك، مدير، دعم (محتاج كمان `platform:users:read`). الأقدم أولاً.

```json
{ "id": "…", "email": "boss@alpha.test", "fullName": null, "role": "owner", "status": "active",
  "createdAt": "…", "lastSeenAt": null }
```

`role`: `owner` | `admin` | `member` | `read_only`. `status`: `active` | `invited` | `disabled`.
`lastSeenAt`: أحدث دخول أو تجديد جلسة، أو `null`.

### `GET /admin/tenants/:id/events` → `AdminCompanyEvent[]` + `CursorMeta`

مين: مالك، مدير، دعم. سجل أحداث اشتراكات الشركة، الأحدث أولاً.

```json
{ "id": "…", "subscriptionId": "…", "productCode": "stark", "type": "subscription.renewed",
  "fromStatus": "active", "toStatus": "active", "actorUserId": "…", "actorEmail": "admin@axor.test",
  "createdAt": "…" }
```

`fromStatus: null` لأول حدث. `actorUserId` و`actorEmail` `null` لما النظام هو اللي عمل الحدث (مهمة
الانتهاء). الأنواع الجديدة: `subscription.renewed`، `subscription.plan_changed`.

### `PATCH /admin/tenants/:id` → `AdminCompanyProfile`

مين: مالك ومدير (`platform:tenants:manage`). Body `AdminCompanyPatch`: نفس حقول التواصل بتاعة الشركة +
`staffNote` (لحد 2000 حرف، مسموح فيها سطور جديدة). نفس قواعد المسح. الاسم والحالة مش من هنا (التعليق
وإعادة التفعيل مساراتهم الموجودة ومعاهم تأكيد كلمة المرور). تدقيق: `tenant.profile_updated` بأسماء الحقول بس.

### `GET /admin/subscriptions` → `AdminSubscription[]` والإجراءات المسموحة لكل حالة

مين: مالك، مدير، دعم (`platform:subscriptions:read`). `status`، `limit`، `offset` زي ما هم. كل عنصر، وكل رد
من إجراءات `/admin/subscriptions/:id/...`، فيه دلوقتي **`renewal`**: نفس كائن `Renewal` اللي الشركة بتشوفه
في `GET /subscriptions` (`endsAt`، `daysRemaining`، `state`، `band`). الحقول القديمة زي ما هي.

الإجراءات (مالك ومدير بس، `platform:subscriptions:manage`) وإيه اللي الخادم بيقبله في كل حالة:

| الإجراء | `trialing` | `active` | `past_due` | `expired` | `canceled` |
|---|---|---|---|---|---|
| `POST …/renew` (تجديد: أيام أو تاريخ) | مسموح ← `active` | مسموح | مسموح ← `active` | مسموح ← `active` | مسموح ← `active` |
| `POST …/activate` (تفعيل: تاريخ نهاية بالظبط) | مسموح ← `active` | **مسموح، ومش «مفيش حاجة حصلت»** (شوف تحت) | مسموح ← `active` | مسموح ← `active` | مسموح ← `active` |
| `POST …/extend-trial` (تمديد التجربة) | مسموح | `409` | `409` | `409` | `409` |
| `POST …/change-plan` (تغيير الباقة) | مسموح | مسموح | مسموح | `409` | `409` |
| `POST …/cancel` (إلغاء) | مسموح ← `canceled` | مسموح ← `canceled` | مسموح ← `canceled` | `409` | `409` |

- **«تفعيل» على اشتراك `active`:** الخادم بيقبله عن قصد (من قبل ما مسار التجديد يتضاف، وده كان طريق
  التجديد). اللي بيحصل فعلاً: `currentPeriodEnd` بيتحط **بالتاريخ المبعوت بالظبط**، حتى لو أبدر من
  النهاية الحالية (يعني ممكن **يقصّر** المدة)، من غير `expectedPeriodEnd` ومن غير `Idempotency-Key`. بيتسجل
  تدقيق `subscription.activated` وحدث `subscription.renewed`. ده مش bug في الخادم، بس **الواجهة ما تعرضش
  «تفعيل» على اشتراك `active` أو `trialing`**: تعرض «تجديد» (`/renew`) اللي بيضيف على النهاية الحالية
  وبيحمي من الضغطتين. «تفعيل» يتعرض للـ `past_due` و`expired` و`canceled` بس.
- `change-plan` لنفس الباقة: `409`. `activate`/`renew` بتاريخ في الماضي أو أبعد من 5 سنين: `400`.
- الحالة لوحدها مش كفاية للعرض: اشتراك `active` نهايته عدّت (قبل ما مهمة الانتهاء تشتغل) `renewal.state`
  بتاعه `expired`. اعتمد على `renewal.state` في النص و`status` في إتاحة الأزرار حسب الجدول.

### `POST /admin/subscriptions/:id/renew` → `AdminSubscription` (ADR-0052)

مين: مالك ومدير (`platform:subscriptions:manage`). Body `RenewSubscriptionRequest`:

```json
{ "days": 30, "expectedPeriodEnd": "2026-10-23T10:00:00.000Z" }
```

- **واحد بس** من `days` (1 لـ 1830) أو `until` (تاريخ ISO). الاتنين أو ولا واحد: `400`.
- `days`: لو الاشتراك لسه شغال وتاريخه جاي بتتضاف على **النهاية الحالية**؛ لو منتهي/ملغي/متأخر بتتحسب من
  **دلوقتي**.
- النتيجة لازم تبقى في المستقبل ومش أبعد من 5 سنين، غير كده `400`.
- الحالة بعد التجديد `active` دايماً (التجريبي بيبقى مدفوع، والمنتهي والملغي بيرجعوا).
- `expectedPeriodEnd` (اختياري، يقبل `null`): تاريخ النهاية اللي كان معروض على الشاشة. لو اتغير في القاعدة:
  `409 CONFLICT` ومفيش حاجة بتتغير. **ابعته دايماً** عشان موظفين اتنين ما يجددوش نفس الاشتراك مرتين.
- `Idempotency-Key` (هيدر اختياري، ADR-0026): نفس المفتاح بنفس الطلب بيرجع أول رد من غير ما يزود وقت تاني.
  نفس المفتاح بطلب مختلف: `422 IDEMPOTENCY_KEY_REUSED`. الأول لسه شغال: `409 IDEMPOTENCY_IN_PROGRESS`.
- تدقيق + حدث `subscription.renewed` (فيهم النهاية القديمة والجديدة).

### `POST /admin/subscriptions/:id/change-plan` → `AdminSubscription` (ADR-0052)

مين: مالك ومدير. Body `{ "planCode": "pro" }`.

- لباقة تانية في **نفس النظام**، حالتها `active` وليها إصدار سعر سليم، غير كده `404`.
- الاشتراك لازم يكون شغال (`trialing`/`active`/`past_due`)، غير كده `409`. نفس الباقة: `409`.
- تاريخ النهاية والحالة ما بيتغيروش. أي إصدار مثبّت بيتشال والاشتراك بيمشي على الإصدار الحالي للباقة
  الجديدة. مفيش حساب فرق سعر (مفيش دفع). حدود المقاعد بتتغير فوراً.
- تدقيق + حدث `subscription.plan_changed`.

### `GET /admin/audit-logs` → `AuditEntry[]`: اسم الهدف `targetLabel`

المسار موجود من قبل (مالك ومدير بس). كل عنصر فيه دلوقتي **`targetLabel: string | null`** جنب `targetType`
و`targetId` الخام، عشان الشاشة تعرض «شركة: شركة ألفا للشحن» بدل `tenant:0192…`:

| `targetType` | `targetLabel` |
|---|---|
| `tenant` | اسم الشركة |
| `user` | بريد المستخدم (عضو شركة أو موظف منصة) |
| `subscription` | اسم النظام اللي الاشتراك عليه (والشركة في `tenantName`) |
| `product` | اسم النظام |
| `plan` | كود الباقة (الباقات ملهاش اسم) |
| `activity`، `site_setting`، `export`، أو من غير هدف | `null` |

`null` كمان لما الصف اللي الهدف بيشاور عليه اتمسح. الواجهة تعرض `targetLabel` لو موجود، وإلا نوع الهدف
بالعربي بس، والـ id الخام نص ثانوي. الأسماء بتيجي في نفس استعلام الصفوف (عدد الاستعلامات لسه 2 لأي حجم صفحة).

### `GET /admin/search?q=` → `AdminSearchResult`

مين: مالك، مدير، دعم. `q` من 2 لـ 100 حرف. حد خاص: 60 طلب في الدقيقة. استنى 250ms بعد آخر حرف قبل ما تبعت.

```json
{
  "data": {
    "companies": [ { "id": "…", "name": "beta", "status": "active" } ],
    "users": [ { "id": "…", "email": "boss@beta.test", "fullName": null, "status": "active",
                 "role": "owner", "tenantId": "…", "tenantName": "beta" } ]
  }
}
```

- `companies`: نفس بحث الأسماء الموجود (بداية الكلمات)، 8 بحد أقصى.
- `users`: مستخدمي الشركات اللي بريدهم **بيبدأ** بالنص (3 حروف على الأقل)، 8 بحد أقصى. موظفو المنصة مش
  بيظهروا هنا. المصفوفة فاضية لو الدور ملوش `platform:users:read`.

### `GET /admin/permissions` → `PermissionMatrix`

مين: مالك، مدير، دعم. جدول الأدوار والصلاحيات الحقيقي من الخادم، للعرض بس:
`{ "tenant": { "owner": [...], "admin": [...], "member": [...], "read_only": [...] }, "platform": { "owner": [...], "admin": [...], "support": [...] } }`.

### `GET /admin/settings` → `PlatformSettings`

مين: مالك ومدير (`platform:settings:read`). إعدادات فعلية **غير سرية**، قراءة بس:

```json
{
  "data": {
    "environment": "production",
    "timeZone": "Africa/Cairo",
    "instances": 1,
    "sharedState": "database",
    "accountEmail": { "enabled": false, "transport": "console" },
    "renewalReminders": { "enabled": false, "leadDays": [14, 7, 3, 1] },
    "sessions": { "accessTokenTtlSeconds": 900, "refreshTokenTtlDays": 30 },
    "trials": { "source": "plan_version" }
  }
}
```

`trials.source = "plan_version"`: مفيش إعداد عام لمدة التجربة؛ المدة جاية من إصدار الباقة. الأرقام فوق مثال.

### التصدير CSV

مين: مالك ومدير (`platform:export`). حد خاص: 10 طلبات في الدقيقة.

- `GET /admin/exports/companies.csv?status=active|suspended|closed` (الفلتر اختياري). الأعمدة:
  معرّف الشركة، اسم الشركة، حالة الشركة، تاريخ الإنشاء، بريد التواصل، هاتف التواصل، المدينة، العنوان، رقم
  السجل التجاري، عدد الأعضاء.
- `GET /admin/exports/renewals.csv` بنفس فلاتر `GET /admin/renewals` (`within`، `includeOverdue`،
  `productCode`، `status`) من غير `limit`/`cursor`. الأعمدة:
  معرّف الشركة، اسم الشركة، حالة الشركة، النظام، الباقة، حالة الاشتراك، وضع التجديد (`renewal.state`)، فئة
  التجديد (`renewal.band`)، وقت الانتهاء (UTC)، تاريخ الانتهاء (بتوقيت المنصة)، الأيام المتبقية، السعر (أصغر
  وحدة)، العملة، دورة الفوترة، معرّف الاشتراك.
- **صف العناوين بالعربي** (من الجولة دي؛ كان بالإنجليزي `id,name,…`). ترتيب الأعمدة ما اتغيرش. **الخلايا
  نفسها لسه أكواد** (`active`، `within_7`، `monthly`) وتواريخ ISO عشان الملف يتفلتر ويتقري ببرنامج.
- الملف UTF-8 وأوله BOM (`EF BB BF`) عشان Excel يفتح العربي صح، سطور CRLF. أي خلية بتبدأ بـ `=` `+` `-`
  `@` بيتحط قدامها `'` (حماية من تنفيذ المعادلات).

الرد `text/csv; charset=utf-8` مع **BOM** (Excel بيفتح العربي صح)، `content-disposition: attachment`،
وهيدرين: `x-export-total` (عدد الصفوف المطابقة) و`x-export-truncated` (`true` لو أكتر من 50,000 صف واتقص).
الخانة الفاضية = قيمة مش موجودة. أي خانة نصية بتبدأ بـ `=` `+` `-` `@` بيتحط قبلها `'` (حماية من معادلات
Excel)، فرقم تليفون زي `+2010…` هيظهر `'+2010…`. ملاحظة الموظفين مش في التصدير. كل تصدير بيتسجل في التدقيق
(`export.companies` / `export.renewals`) **قبل** ما أول صف يخرج.

في الواجهة: نزّل بـ `fetch` مع الهيدر وحوّل لـ Blob (رابط `<a href>` مش هيبعت التوكن).

### موظفو المنصة (ADR-0048)

**كله للمالك بس** (`platform:users:manage`)، حتى القايمة. كل كتابة محتاجة `currentPassword` (كلمة مرور
المالك نفسه تاني، ADR-0034) وبتتسجل في التدقيق. كلمة مرور غلط: `400 INVALID_CURRENT_PASSWORD`.

| المسار | Body | الرد |
|---|---|---|
| `GET /admin/platform-users` | - | `PlatformUser[]` (من غير ترقيم؛ بحد أقصى 500) |
| `POST /admin/platform-users` | `CreatePlatformUserRequest` | `201` + `PlatformUser` |
| `PATCH /admin/platform-users/:id/role` | `{ "role", "currentPassword" }` | `PlatformUser` |
| `POST /admin/platform-users/:id/disable` | `{ "currentPassword" }` | `PlatformUser` |
| `POST /admin/platform-users/:id/enable` | `{ "currentPassword" }` | `PlatformUser` |

```json
{ "id": "…", "email": "support@axor.test", "fullName": null, "role": "support", "status": "active",
  "createdAt": "…", "lastSeenAt": null, "mustChangePassword": true }
```

- **الحساب الجديد لازم يغير كلمة المرور الأولية قبل أي حاجة** (ADR-0048). `mustChangePassword: true` بتظهر
  هنا، وفي `user` بتاع `POST /auth/login` و`/auth/refresh`، وفي `GET /auth/me` (النوع `SessionUser`).
  طول ما هي `true` كل المسارات المحمية بترد `403` بالكود `PASSWORD_CHANGE_REQUIRED`، ما عدا
  `GET /auth/me` و`POST /auth/change-password` (والخروج وتجديد الجلسة، اللي بيشتغلوا بالكوكي).
  `POST /auth/change-password` بكلمة مختلفة عن الأولية بيشيلها وبيرجع جلسة جديدة بالدور الفعلي.
  الواجهة: لو `mustChangePassword` أو الكود ده، وجّه لشاشة تغيير كلمة المرور.

- إنشاء: `{ "email", "fullName"?, "role": "owner"|"admin"|"support", "password", "currentPassword" }`.
  `password` كلمة مرور أولية بيحطها المالك ولازم تعدّي سياسة كلمات المرور (`400` مع `details` لو ضعيفة).
  عمرها ما بترجع في أي رد ولا بتتسجل. بريد مستخدم قبل كده (موظف أو مستخدم شركة): `409`.
- `409 CONFLICT` لما: المالك بيغير دور أو حالة **نفسه**؛ التغيير هيسيب المنصة من غير مالك مفعّل (آخر مالك
  ما ينفعش ينزل أو يتعطل)؛ تعطيل حساب مش مفعّل؛ تفعيل حساب مش معطّل.
- التعطيل بيخرّج الموظف من كل أجهزته فوراً (طلبه الجاي `401`).
- `:id` بتاع مستخدم شركة: `404` (المسارات دي ما بتشوفش غير الموظفين).
- نفس الدور تاني: `200` من غير تغيير ومن غير سطر تدقيق.

## تذكير التجديد بالبريد (ADR-0051)

مش مسار: مهمة دورية كل ساعة، **مقفولة افتراضياً** (`RENEWAL_REMINDERS_ENABLED=false`). أيام التذكير
`RENEWAL_REMINDER_LEAD_DAYS` (الافتراضي `14,7,3,1`). الحالة الفعلية باينة في `GET /admin/settings`. مفيش
ناقل بريد حقيقي في المشروع: الرسالة بتتطبع في الطرفية بس، والإعداد مرفوض في الإنتاج مع الناقل ده.

## حدود المعدل

| المجموعة | الحد في الدقيقة لكل عنوان |
|---|---|
| `/company/profile` | 60 |
| مسارات اللوحة (`/admin/dashboard`، `renewals`، `tenants/:id…`، `permissions`، `settings`) | 120 |
| `/admin/search` | 60 |
| `/admin/exports/*` | 10 |
| `/admin/platform-users*` | 30 |

الأرقام بتتقسم على `API_INSTANCES` (ADR-0044).
